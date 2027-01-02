// SPDX-License-Identifier: GPL-3.0-or-later
#include "ui/WebSizing.h"

#include "calc/WireLength.h"
#include "model/Components.h"
#include "model/Queries.h"
#include "ui/WebChecks.h"

#include <QCoreApplication>
#include <QJsonArray>
#include <QRegularExpression>
#include <QSet>

#include <algorithm>
#include <cmath>

using namespace Qt::StringLiterals;

namespace tbh::app::web {

namespace {

class Tr
{
    Q_DECLARE_TR_FUNCTIONS(WebSizing)
};

// 33 CFR 183.425, table 5: AWG (0 is 1/0), then amps with insulation for 80, 105 and 125 degrees C.
struct Row
{
    double awg, c80, c105, c125;
};
constexpr Row kTable[] = {{18, 15, 20, 25},    {16, 20, 25, 30},    {14, 25, 35, 40},    {12, 35, 45, 50},
                          {10, 50, 60, 70},    {8, 70, 80, 90},     {6, 100, 120, 125},  {4, 130, 160, 170},
                          {2, 175, 210, 225},  {1, 210, 245, 265},  {0, 245, 285, 305}};
constexpr double kAwgSizes[] = {24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2, 1, 0};
constexpr double kMetricSizes[] = {0.35, 0.5, 0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50};

double numberIn(const QJsonObject &o, QLatin1StringView key, double other)
{
    const double v = o[key].toVariant().toDouble(); // the page's lists keep text
    return v > 0 ? v : other;
}
QString shortNumber(double v, int decimals)
{
    QString text = QString::number(v, 'f', decimals);
    while (text.contains(u'.') && (text.endsWith(u'0') || text.endsWith(u'.')))
        text.chop(1);
    return text;
}
QString nameOf(const Harness &h, const Wire &w) { return w.name.isEmpty() ? describeWire(h, w) : w.name; }

// The harness as points joined by wires, and by fuses and the contacts of relays.
struct Net
{
    struct Edge
    {
        int to;
        int wire; // -1: inside a fuse or relay
    };
    QHash<QString, int> index;
    std::vector<std::vector<Edge>> edges;
    std::vector<int> rank; // 2: surely where current comes from or goes to, 1: perhaps, 0: neither

    int point(const QString &key)
    {
        const auto it = index.constFind(key);
        if (it != index.cend())
            return *it;
        index.insert(key, int(edges.size()));
        edges.emplace_back();
        rank.push_back(0);
        return int(edges.size()) - 1;
    }
    void join(int a, int b, int wire)
    {
        edges[size_t(a)].push_back({b, wire});
        edges[size_t(b)].push_back({a, wire});
    }
    // Every point that can be reached without the wire `without`; `by` gets the edge each was reached by.
    std::vector<bool> reach(int from, int without = -2, std::vector<std::pair<int, int>> *by = nullptr) const
    {
        std::vector<bool> seen(edges.size());
        std::vector<int> todo{from};
        seen[size_t(from)] = true;
        if (by)
            by->assign(edges.size(), {-1, -1});
        for (size_t i = 0; i < todo.size(); ++i) {
            for (const Edge &e : edges[size_t(todo[i])]) {
                if (seen[size_t(e.to)] || (e.wire >= 0 && e.wire == without))
                    continue;
                seen[size_t(e.to)] = true;
                if (by)
                    (*by)[size_t(e.to)] = {todo[i], e.wire};
                todo.push_back(e.to);
            }
        }
        return seen;
    }
    // The wires that everything between `from` and its supply goes through.
    QSet<int> certain(int from) const
    {
        std::vector<std::pair<int, int>> by;
        const std::vector<bool> seen = reach(from, -2, &by);
        std::vector<int> ends;
        for (const int wanted : {2, 1}) {
            for (size_t i = 0; i < seen.size(); ++i) {
                if (seen[i] && int(i) != from && rank[i] == wanted)
                    ends.push_back(int(i));
            }
            if (!ends.empty())
                break;
        }
        QSet<int> wires;
        if (ends.empty())
            return wires;
        for (int at = ends.front(); at != from; at = by[size_t(at)].first) {
            const int wire = by[size_t(at)].second;
            if (wire < 0)
                continue;
            const std::vector<bool> left = reach(from, wire);
            if (std::none_of(ends.begin(), ends.end(), [&](int end) { return left[size_t(end)]; }))
                wires.insert(wire);
        }
        return wires;
    }
};

QString pinKey(const Connector &c, size_t pin) { return c.id + u'/' + c.pins[pin].id; }
QString keyOf(const WireEnd &end)
{
    const auto *pin = std::get_if<PinRef>(&end);
    return pin ? pin->connectorId + u'/' + pin->pinId : wireEndItemId(end);
}
double drawOf(const Connector &c)
{
    return componentOf(c).type == Component::Type::None ? std::max(0.0, c.extra[kDrawsAmps].toDouble()) : 0;
}

Net netOf(const Harness &h)
{
    static const QRegularExpression supply(u"batt|ground|gnd|chassis|earth|ignition|power|\\+\\s*1[24]\\s*v|1[24]\\s*v"_s, QRegularExpression::CaseInsensitiveOption);
    Net net;
    for (size_t i = 0; i < h.wires.size(); ++i)
        net.join(net.point(keyOf(h.wires[i].endA)), net.point(keyOf(h.wires[i].endB)), int(i));
    for (const FreeEnd &f : h.freeEnds) {
        if (f.kind == FreeEndKind::Cut || !net.index.contains(f.id))
            continue;
        const bool sure = f.kind == FreeEndKind::Eyelet || f.kind == FreeEndKind::RingTerminal || f.symbol != SchematicSymbol::None || supply.match(f.label).hasMatch();
        net.rank[size_t(net.index[f.id])] = sure ? 2 : 1;
    }
    for (const Connector &c : h.connectors) {
        const Component part = componentOf(c);
        const std::vector<int> pins = componentPins(c);
        const auto link = [&](int a, int b) { net.join(net.point(pinKey(c, size_t(pins[size_t(a)]))), net.point(pinKey(c, size_t(pins[size_t(b)]))), -1); };
        if (part.type == Component::Type::Fuse && !pins.empty()) {
            link(kFeed, kLoad);
        } else if (part.type == Component::Type::Relay && !pins.empty()) {
            for (size_t i = kOpen; i < pins.size(); ++i)
                link(kCommon, int(i));
        } else if (part.type == Component::Type::None && drawOf(c) <= 0) {
            for (size_t i = 0; i < c.pins.size(); ++i) {
                if (const auto it = net.index.constFind(pinKey(c, i)); it != net.index.cend())
                    net.rank[size_t(*it)] = 1;
            }
        }
    }
    return net;
}

// The pins that the current of a part goes in and out by; `trouble` if that cannot be told.
std::vector<size_t> terminals(const Harness &h, const Connector &c, QString *trouble = nullptr)
{
    QSet<QString> wired;
    for (const Wire &w : h.wires) {
        wired.insert(keyOf(w.endA));
        wired.insert(keyOf(w.endB));
    }
    std::vector<size_t> pins;
    for (size_t i = 0; i < c.pins.size(); ++i) {
        if (wired.contains(pinKey(c, i)))
            pins.push_back(i);
    }
    if (pins.size() < 3) {
        if (pins.empty() && trouble)
            *trouble = Tr::tr("Draw its wires first.");
        return pins;
    }
    static const QRegularExpression minus(u"ground|\\bgnd\\b|\\bearth\\b|^\\s*-\\s*$"_s, QRegularExpression::CaseInsensitiveOption);
    static const QRegularExpression plus(u"\\b1[24]\\s*v|power|\\bbatt|supply|^\\s*\\+\\s*$"_s, QRegularExpression::CaseInsensitiveOption);
    std::vector<size_t> found;
    for (const QRegularExpression &what : {plus, minus}) {
        std::vector<size_t> these;
        for (const size_t i : pins) {
            if (what.match(c.pins[i].circuitText).hasMatch() && !(&what != &minus && minus.match(c.pins[i].circuitText).hasMatch()))
                these.push_back(i);
        }
        if (these.size() == 1)
            found.push_back(these.front());
    }
    if (found.size() == 2 && found[0] != found[1])
        return found;
    if (trouble)
        *trouble = Tr::tr("It has more than two wires. Name one pin +12V and one Ground, or enter the current on the wires themselves.");
    return {};
}

} // namespace

std::optional<double> heatLimit(const Gauge &gauge, const Settings &settings)
{
    const double area = copperAreaMm2(gauge);
    const Row *row = nullptr;
    for (const Row &r : kTable) {
        if (area >= copperAreaMm2({r.awg, GaugeSystem::Awg}) * 0.999)
            row = &r;
    }
    if (!row)
        return std::nullopt;
    const double insulation = numberIn(settings.extra, kInsulation, 80);
    const double amps = insulation >= 125 ? row->c125 : insulation >= 105 ? row->c105 : row->c80;
    const double warm = settings.extra[kWirePlace].toString() == "cabin"_L1 ? 1 : insulation >= 125 ? 0.89 : insulation >= 105 ? 0.85 : 0.78;
    const double wires = numberIn(settings.extra, kWireBundle, 4);
    const double bundle = wires >= 25 ? 0.4 : wires >= 7 ? 0.5 : wires >= 4 ? 0.6 : wires >= 3 ? 0.7 : 1;
    return amps * warm * bundle;
}

QString drawTrouble(const Harness &h, const Connector &part)
{
    QString trouble;
    const std::vector<size_t> pins = terminals(h, part, &trouble);
    if (!trouble.isEmpty())
        return trouble;
    const Net net = netOf(h);
    for (const size_t pin : pins) {
        if (net.certain(net.index.value(pinKey(part, pin))).isEmpty())
            return Tr::tr("The wire on pin %1 leads to no supply or ground yet.").arg(part.pins[pin].label);
    }
    return {};
}

QHash<QString, WireLoad> wireLoads(const Harness &h)
{
    QHash<QString, WireLoad> loads;
    if (std::any_of(h.connectors.begin(), h.connectors.end(), [](const Connector &c) { return drawOf(c) > 0; })) {
        const Net net = netOf(h);
        const calc::LayoutGraph graph(h);
        for (const Connector &c : h.connectors) {
            const double amps = drawOf(c);
            if (amps <= 0)
                continue;
            QSet<int> wires;
            for (const size_t pin : terminals(h, c))
                wires.unite(net.certain(net.index.value(pinKey(c, pin))));
            QStringList way;
            double mm = 0;
            bool known = true;
            for (const int i : std::as_const(wires)) {
                const Wire &w = h.wires[size_t(i)];
                const calc::WireLength length = calc::wireLength(h, graph, w);
                known = known && length.isKnown();
                mm += length.isKnown() ? length.cutMm : 0;
                way << w.id;
            }
            for (const QString &id : std::as_const(way)) {
                WireLoad &load = loads[id];
                load.amps += amps;
                load.from << c.label;
                load.parts << c.id;
                if (load.way.isEmpty() || mm > load.wayMm) {
                    load.way = way;
                    load.wayMm = mm;
                }
                load.wayKnown = load.wayKnown && known;
            }
        }
    }
    for (const Wire &w : h.wires) {
        if (const double typed = w.extra[kLoadAmps].toDouble(); typed > 0) {
            WireLoad &load = loads[w.id];
            load.amps = typed;
            load.typed = true;
        }
    }
    return loads;
}

QHash<QString, SizeAdvice> sizeAdvice(const Harness &h)
{
    const QHash<QString, WireLoad> loads = wireLoads(h);
    QHash<QString, SizeAdvice> list;
    if (loads.isEmpty())
        return list;
    QHash<QString, const Connector *> fuses;
    for (const Connector &c : h.connectors) {
        const Component fuse = componentOf(c);
        if (fuse.type != Component::Type::Fuse || fuse.amps <= 0)
            continue;
        for (const Wire *w : protectedBy(h, c).wires) {
            const Connector *&smallest = fuses[w->id];
            if (!smallest || fuse.amps < componentOf(*smallest).amps)
                smallest = &c;
        }
    }
    const calc::LayoutGraph graph(h);
    const double volts = systemVolts(h);
    const double mayLose = volts * numberIn(h.settings.extra, kDropPercent, kMostDropPercent) / 100;
    QHash<QString, const Wire *> byId;
    for (const Wire &w : h.wires)
        byId.insert(w.id, &w);
    for (const Wire &w : h.wires) {
        const auto found = loads.constFind(w.id);
        if (found == loads.cend())
            continue;
        SizeAdvice a;
        a.load = *found;
        if (const Connector *fuse = fuses.value(w.id)) {
            a.fuse = fuse->label;
            a.fuseAmps = componentOf(*fuse).amps;
        }
        const double own = w.extra[kMaxAmps].toDouble();
        a.limitTyped = own > 0;
        a.limit = own > 0 ? std::optional(own) : heatLimit(w.gauge, h.settings);

        // The whole way may lose so much; each wire on it gets its part by length. A wire with only its own current
        // is a way of its own.
        const calc::WireLength length = calc::wireLength(h, graph, w);
        const bool way = !a.load.way.isEmpty();
        a.lengthKnown = length.isKnown() && length.cutMm > 0 && (!way || a.load.wayKnown);
        const double share = a.lengthKnown ? mayLose * (way ? length.cutMm / a.load.wayMm : 1) : 0;
        if (a.lengthKnown) {
            a.lost = voltageDrop(w.gauge, length.cutMm, a.load.amps);
            if (!way)
                a.wayLost = a.lost;
            for (const QString &id : std::as_const(a.load.way)) {
                const Wire &other = *byId[id];
                a.wayLost += voltageDrop(other.gauge, calc::wireLength(h, graph, other).cutMm, loads.value(id).amps);
            }
        }
        // Heat counts from 1 A, as in the rule the table is from. A fuse lets through what it is rated for.
        const double warmth = std::max(a.load.amps, a.fuseAmps);
        const auto cool = [&](const std::optional<double> &limit, double amps) { return amps < 1 || (limit && *limit >= amps - 1e-9); };
        const auto strong = [&](const Gauge &g) { return !a.lengthKnown || voltageDrop(g, length.cutMm, a.load.amps) <= share * 1.0001; };
        const bool sized = copperAreaMm2(w.gauge) > 0;
        a.dropTooMuch = sized && !strong(w.gauge);
        if (sized)
            a.reason = !cool(a.limit, a.load.amps) ? SizeAdvice::Reason::Heat
                       : !cool(a.limit, warmth)    ? SizeAdvice::Reason::Fuse
                       : a.dropTooMuch             ? SizeAdvice::Reason::Drop
                                                   : SizeAdvice::Reason::None;
        const bool metric = sized ? w.gauge.system == GaugeSystem::Mm2 : h.info.units != Units::Inches;
        const auto pick = [&](const auto &sizes) {
            for (const double size : sizes) {
                const Gauge g{size, metric ? GaugeSystem::Mm2 : GaugeSystem::Awg};
                if (cool(heatLimit(g, h.settings), warmth) && strong(g)) {
                    a.use = g;
                    return;
                }
            }
        };
        metric ? pick(kMetricSizes) : pick(kAwgSizes);
        list.insert(w.id, a);
    }
    return list;
}

QJsonObject sizeData(const Harness &h, const Wire &w, const SizeAdvice &a)
{
    const double volts = systemVolts(h);
    const bool sized = copperAreaMm2(w.gauge) > 0;
    QJsonArray facts;
    const auto fact = [&](const QString &text, bool ok) { facts.append(QJsonObject{{u"text"_s, text}, {u"ok"_s, ok}}); };
    using Reason = SizeAdvice::Reason;
    if (sized) {
        if (a.limit)
            fact(a.limitTyped ? Tr::tr("May carry %1, as you entered").arg(ampsText(*a.limit)) : Tr::tr("%1 may carry about %2 here").arg(gaugeText(w.gauge), shortNumber(*a.limit, 1) + u" A"_s),
                 a.reason != Reason::Heat);
        else if (std::max(a.load.amps, a.fuseAmps) >= 1)
            fact(Tr::tr("Thinner than 18 AWG, where the heat chart starts"), false);
        if (a.fuseAmps > 0)
            fact(a.reason == Reason::Fuse || a.reason == Reason::Heat ? Tr::tr("%1 lets through %2, more than it may carry").arg(a.fuse, ampsText(a.fuseAmps)) : Tr::tr("%1 (%2) blows first").arg(a.fuse, ampsText(a.fuseAmps)),
                 a.limit && *a.limit >= a.fuseAmps - 1e-9);
        if (a.lengthKnown) {
            const double percent = a.wayLost / volts * 100;
            fact(a.load.way.isEmpty() ? Tr::tr("Loses %1 V of %2 V on the way, %3%").arg(shortNumber(a.lost, 2), shortNumber(volts, 1), shortNumber(percent, 1))
                                      : Tr::tr("%1 V of %2 V is lost there and back, %3%; %4 V of it in this wire").arg(shortNumber(a.wayLost, 2), shortNumber(volts, 1), shortNumber(percent, 1), shortNumber(a.lost, 2)),
                 !a.dropTooMuch);
        }
    }
    QJsonObject o{{u"amps"_s, a.load.amps}, {u"typed"_s, a.load.typed}, {u"from"_s, QJsonArray::fromStringList(a.load.from)}, {u"facts"_s, facts},
                  {u"ok"_s, sized && a.reason == Reason::None}, {u"lengthKnown"_s, a.lengthKnown}};
    if (a.use)
        o[u"use"] = QJsonObject{{u"system"_s, a.use->system == GaugeSystem::Awg ? u"awg"_s : u"mm2"_s}, {u"value"_s, a.use->value}, {u"text"_s, gaugeText(*a.use)},
                                {u"same"_s, *a.use == w.gauge}, {u"thicker"_s, copperAreaMm2(*a.use) > copperAreaMm2(w.gauge)}};
    return o;
}

QString sizeProblem(const Harness &h, const Wire &w, const SizeAdvice &a)
{
    if (a.reason == SizeAdvice::Reason::None)
        return {};
    const QString use = a.use ? Tr::tr("Use %1.").arg(gaugeText(*a.use)) : Tr::tr("No size up to 1/0 is enough: split the load.");
    const QString now = gaugeText(w.gauge);
    switch (a.reason) {
    case SizeAdvice::Reason::Heat: return Tr::tr("%1 carries %2, too much for %3. %4").arg(nameOf(h, w), ampsText(a.load.amps), now, use);
    case SizeAdvice::Reason::Fuse: return Tr::tr("%1 is %2, too thin for the %3 that %4 lets through. %5").arg(nameOf(h, w), now, ampsText(a.fuseAmps), a.fuse, use);
    default: return Tr::tr("%1 is %2, too thin for its length: %3% of the voltage is lost on the way. %4").arg(nameOf(h, w), now, shortNumber(a.wayLost / systemVolts(h) * 100, 1), use);
    }
}

} // namespace tbh::app::web
