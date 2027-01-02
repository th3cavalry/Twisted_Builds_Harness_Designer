// SPDX-License-Identifier: GPL-3.0-or-later
#include "ui/WebChecks.h"
#include "ui/WebSizing.h"

#include "calc/WireLength.h"
#include "model/Components.h"
#include "model/Queries.h"

#include <QCoreApplication>
#include <QLocale>

#include <algorithm>
#include <cmath>
#include <numbers>

using namespace Qt::StringLiterals;

namespace tbh::app::web {

namespace {

class Tr
{
    Q_DECLARE_TR_FUNCTIONS(WebChecks)
};

QString number(double v, int decimals)
{
    QString text = QLocale::c().toString(v, 'f', decimals);
    while (decimals && text.endsWith(u'0'))
        text.chop(1);
    return text.endsWith(u'.') ? text.chopped(1) : text;
}
QString nameOf(const Harness &h, const Wire &w) { return w.name.isEmpty() ? describeWire(h, w) : w.name; }
QJsonObject problem(const QString &kind, const QString &id, const QString &text)
{
    return {{u"pick"_s, QJsonObject{{u"kind"_s, kind}, {u"id"_s, id}}}, {u"text"_s, text}, {u"error"_s, false}};
}
const Pin *pinAt(const Harness &h, const WireEnd &end, const Connector **connector)
{
    const auto *ref = std::get_if<PinRef>(&end);
    if (!ref)
        return nullptr;
    for (const Connector &c : h.connectors) {
        if (c.id != ref->connectorId)
            continue;
        *connector = &c;
        for (const Pin &p : c.pins) {
            if (p.id == ref->pinId)
                return &p;
        }
    }
    return nullptr;
}
bool sameText(const QString &a, const QString &b) { return a.trimmed().compare(b.trimmed(), Qt::CaseInsensitive) == 0; }

} // namespace

double copperAreaMm2(const Gauge &gauge)
{
    if (gauge.system == GaugeSystem::Mm2)
        return gauge.value;
    const double across = 0.127 * std::pow(92.0, (36.0 - gauge.value) / 39.0);
    return std::numbers::pi / 4 * across * across;
}

double voltageDrop(const Gauge &gauge, double lengthMm, double amps)
{
    const double area = copperAreaMm2(gauge);
    return area > 0 ? amps * 0.01724 * lengthMm / 1000 / area : 0;
}

double systemVolts(const Harness &harness)
{
    const double volts = harness.settings.extra[kSystemVolts].toDouble();
    return volts > 0 ? volts : 12;
}

std::optional<Gauge> gaugeForDrop(const Gauge &like, double lengthMm, double amps, double volts, double percent)
{
    static constexpr double awg[] = {24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2, 1, 0};
    static constexpr double metric[] = {0.35, 0.5, 0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50};
    const auto fits = [&](double value) { return voltageDrop({value, like.system}, lengthMm, amps) <= volts * percent / 100; };
    if (like.system == GaugeSystem::Awg) {
        const auto *it = std::find_if(std::begin(awg), std::end(awg), fits);
        return it == std::end(awg) ? std::nullopt : std::optional(Gauge{*it, like.system});
    }
    const auto *it = std::find_if(std::begin(metric), std::end(metric), fits);
    return it == std::end(metric) ? std::nullopt : std::optional(Gauge{*it, like.system});
}

QJsonObject dropData(const Harness &harness, const Wire &wire, double lengthMm, bool lengthKnown)
{
    const double amps = wire.extra[kLoadAmps].toDouble();
    if (amps <= 0)
        return {};
    if (copperAreaMm2(wire.gauge) <= 0)
        return {{u"text"_s, Tr::tr("Needs the wire's size.")}, {u"waiting"_s, true}};
    if (!lengthKnown || lengthMm <= 0)
        return {{u"text"_s, Tr::tr("Needs the wire's length from the layout.")}, {u"waiting"_s, true}};
    const double volts = systemVolts(harness);
    const double lost = voltageDrop(wire.gauge, lengthMm, amps);
    const double percent = lost / volts * 100;
    QJsonObject o{{u"text"_s, Tr::tr("Loses %1 V of %2 V on the way, %3%").arg(number(lost, 2), number(volts, 1), number(percent, 1))},
                  {u"ok"_s, percent <= kMostDropPercent}};
    if (percent > kMostDropPercent) {
        if (const auto better = gaugeForDrop(wire.gauge, lengthMm, amps, volts, kMostDropPercent)) {
            const double then = voltageDrop(*better, lengthMm, amps);
            o[u"better"] = QJsonObject{{u"system"_s, better->system == GaugeSystem::Awg ? u"awg"_s : u"mm2"_s}, {u"value"_s, better->value},
                                       {u"text"_s, Tr::tr("%1 would lose %2 V").arg(gaugeText(*better), number(then, 2))}};
        }
    }
    return o;
}

QJsonArray ownProblems(const Harness &h)
{
    QJsonArray list;
    const QHash<QString, SizeAdvice> sizes = sizeAdvice(h);
    for (const Wire &w : h.wires) {
        const auto advice = sizes.constFind(w.id);
        if (advice == sizes.cend())
            continue;
        if (const QString text = sizeProblem(h, w, *advice); !text.isEmpty())
            list.append(problem(u"wire"_s, w.id, text));
    }

    // A fuse has to give way before the thinnest wire behind it, or the relay, does.
    for (const Connector &c : h.connectors) {
        const Component fuse = componentOf(c);
        if (fuse.type != Component::Type::Fuse || fuse.amps <= 0)
            continue;
        const Protected behind = protectedBy(h, c);
        for (const Wire *w : behind.wires) {
            const double most = w->extra[kMaxAmps].toDouble();
            if (most > 0 && fuse.amps > most) {
                QJsonObject o = problem(u"wire"_s, w->id, Tr::tr("%1 may carry %2, but %3 is %4. The wire could burn before the fuse blows.")
                                                              .arg(nameOf(h, *w), ampsText(most), c.label, ampsText(fuse.amps)));
                o[u"error"] = true;
                list.append(o);
            }
        }
        // What goes through it: the most on any wire on its pins.
        double through = 0;
        for (const Wire &w : h.wires) {
            const auto onIt = [&](const WireEnd &end) { const auto *pin = std::get_if<PinRef>(&end); return pin && pin->connectorId == c.id; };
            if (sizes.contains(w.id) && (onIt(w.endA) || onIt(w.endB)))
                through = std::max(through, sizes[w.id].load.amps);
        }
        if (through > fuse.amps)
            list.append(problem(u"connector"_s, c.id, Tr::tr("%1 is %2, but %3 goes through it.").arg(c.label, ampsText(fuse.amps), ampsText(through))));
        for (const Connector *relay : behind.relays) {
            const double most = componentOf(*relay).amps;
            if (most > 0 && fuse.amps > most)
                list.append(problem(u"connector"_s, relay->id, Tr::tr("%1 is rated %2, but %3 is %4.").arg(relay->label, ampsText(most), c.label, ampsText(fuse.amps))));
        }
    }

    // Two wires that trade places: each pin's circuit is named at the other wire's far end.
    struct Run
    {
        const Wire *wire;
        const Connector *a;
        const Pin *pinA;
        const Connector *b;
        const Pin *pinB;
    };
    std::vector<Run> runs;
    for (const Wire &w : h.wires) {
        Run r{&w, nullptr, nullptr, nullptr, nullptr};
        r.pinA = pinAt(h, w.endA, &r.a);
        r.pinB = pinAt(h, w.endB, &r.b);
        if (!r.pinA || !r.pinB || r.a == r.b || r.pinA->circuitText.trimmed().isEmpty() || r.pinB->circuitText.trimmed().isEmpty())
            continue;
        if (r.a > r.b) {
            std::swap(r.a, r.b);
            std::swap(r.pinA, r.pinB);
        }
        if (!sameText(r.pinA->circuitText, r.pinB->circuitText))
            runs.push_back(r);
    }
    for (size_t i = 0; i < runs.size(); ++i) {
        for (size_t j = i + 1; j < runs.size(); ++j) {
            const Run &p = runs[i], &q = runs[j];
            if (p.a == q.a && p.b == q.b && sameText(p.pinA->circuitText, q.pinB->circuitText) && sameText(q.pinA->circuitText, p.pinB->circuitText))
                list.append(problem(u"wire"_s, p.wire->id, Tr::tr("%1 and %2 look swapped between %3 and %4.")
                                                               .arg(p.pinA->circuitText.trimmed(), q.pinA->circuitText.trimmed(), p.a->label, p.b->label)));
        }
    }

    for (const Connector &c : h.connectors) {
        QSet<QString> seen;
        QStringList twice;
        for (const Pin &p : c.pins) {
            const QString label = p.label.trimmed().toUpper();
            if (!label.isEmpty() && seen.contains(label) && !twice.contains(p.label.trimmed()))
                twice << p.label.trimmed();
            seen.insert(label);
        }
        if (!twice.isEmpty())
            list.append(problem(u"connector"_s, c.id, Tr::tr("%1 has more than one pin %2.").arg(c.label, twice.join(u", "_s))));
    }

    QHash<QString, int> ends; // splice or free end id -> wires on it
    for (const Wire &w : h.wires) {
        for (const WireEnd *end : {&w.endA, &w.endB})
            ++ends[wireEndItemId(*end)];
    }
    for (const Splice &s : h.splices) {
        if (const int count = ends.value(s.id); count < 2)
            list.append(problem(u"splice"_s, s.id, count ? Tr::tr("%1 has only one wire on it.").arg(s.label) : Tr::tr("%1 has no wires on it.").arg(s.label)));
    }
    for (const FreeEnd &f : h.freeEnds) {
        if (!ends.value(f.id))
            list.append(problem(u"freeEnd"_s, f.id, Tr::tr("%1 has no wire on it.").arg(f.label.isEmpty() ? freeEndKindName(f.kind) : f.label)));
    }
    return list;
}

} // namespace tbh::app::web
