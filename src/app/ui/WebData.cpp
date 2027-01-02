// SPDX-License-Identifier: GPL-3.0-or-later
#include "ui/WebData.h"
#include "ui/WebChecks.h"
#include "ui/WebSizing.h"
#include "ui/WebLayout.h"
#include "ui/WebSchematic.h"

#include "Document.h"
#include "Preferences.h"
#include "SelectionModel.h"
#include "bom/Bom.h"
#include "bom/BomCsv.h"
#include "bom/BuildSheets.h"
#include "calc/Bundle.h"
#include "calc/WireLength.h"
#include "commands/EditOps.h"
#include "commands/HarnessCommands.h"
#include "commands/UndoBatch.h"
#include "io/FileFormat.h"
#include "io/HarnessJson.h"
#include "model/Library.h"
#include "model/Components.h"
#include "model/Queries.h"
#include "schematic/SchematicView.h"
#include "ui/ConnectorEdits.h"
#include "ui/Format.h"

#include <QCoreApplication>
#include <QJsonArray>
#include <QJsonDocument>

#include <QRegularExpression>
#include <QTemporaryFile>
#include <QUndoStack>

#include <QSet>

#include <algorithm>
#include <cmath>

using namespace Qt::StringLiterals;

namespace tbh::app::web {

namespace {

class Tr
{
    Q_DECLARE_TR_FUNCTIONS(WebData)
};

// Where the file format keeps each kind of item: its entry and, if that is an object, the key.
struct Place
{
    QLatin1StringView entry;
    QLatin1StringView key;
};
template<typename T>
constexpr Place placeOf();
template<>
constexpr Place placeOf<Connector>() { return {io::kConnectorsEntry, {}}; }
template<>
constexpr Place placeOf<Wire>() { return {io::kWiresEntry, {}}; }
template<>
constexpr Place placeOf<Cable>() { return {io::kCablesEntry, {}}; }
template<>
constexpr Place placeOf<Splice>() { return {io::kSplicesEntry, {}}; }
template<>
constexpr Place placeOf<FreeEnd>() { return {io::kFreeEndsEntry, {}}; }
template<>
constexpr Place placeOf<LayoutSegment>() { return {io::kLayoutEntry, "segments"_L1}; }
template<>
constexpr Place placeOf<LayoutNode>() { return {io::kLayoutEntry, "nodes"_L1}; }
template<>
constexpr Place placeOf<LayoutAccessory>() { return {io::kLayoutEntry, "accessories"_L1}; }
template<>
constexpr Place placeOf<BomExtra>() { return {io::kBomEntry, "extras"_L1}; }

std::vector<Connector> &listOf(Harness &h, const Connector *) { return h.connectors; }
std::vector<Wire> &listOf(Harness &h, const Wire *) { return h.wires; }
std::vector<Cable> &listOf(Harness &h, const Cable *) { return h.cables; }
std::vector<Splice> &listOf(Harness &h, const Splice *) { return h.splices; }
std::vector<FreeEnd> &listOf(Harness &h, const FreeEnd *) { return h.freeEnds; }
std::vector<LayoutSegment> &listOf(Harness &h, const LayoutSegment *) { return h.layoutSegments; }
std::vector<LayoutNode> &listOf(Harness &h, const LayoutNode *) { return h.layoutNodes; }
std::vector<LayoutAccessory> &listOf(Harness &h, const LayoutAccessory *) { return h.accessories; }
std::vector<BomExtra> &listOf(Harness &h, const BomExtra *) { return h.bomExtras; }

QJsonArray itemsIn(const io::ZipEntries &entries, Place place)
{
    const auto it = entries.find(QString(place.entry));
    if (it == entries.end())
        return {};
    const QJsonDocument doc = QJsonDocument::fromJson(it->second);
    return place.key.isEmpty() ? doc.array() : doc.object().value(place.key).toArray();
}

// An item with the names the file format gives its fields.
template<typename T>
QJsonObject toJson(const T &item)
{
    Harness alone;
    listOf(alone, static_cast<const T *>(nullptr)).push_back(item);
    return itemsIn(io::serializeHarness(alone), placeOf<T>()).first().toObject();
}

QJsonObject harnessJson(const Harness &h)
{
    Harness alone;
    alone.info = h.info;
    alone.settings = h.settings;
    return QJsonDocument::fromJson(io::serializeHarness(alone)[QString(io::kHarnessEntry)]).object();
}

QJsonObject wireColors(const Wire &w)
{
    return {{u"id"_s, w.id}, {u"base"_s, w.baseColor}, {u"stripe"_s, w.stripeColor}};
}

QString sleevingName(const Sleeving &s) { return s.family + u' ' + s.sizeLabel; }

QJsonObject freeEndData(Document *document, const FreeEnd &f)
{
    QJsonObject o = toJson(f);
    o[u"title"] = describeFreeEnd(f);
    o[u"warnings"] = QJsonArray::fromStringList(document->partWarnings()->freeEndMessages(f.id));
    return o;
}

QJsonObject connectorData(Document *document, const Connector &c);

QJsonObject wireEndData(Document *document, const WireEnd &end)
{
    QJsonObject o{{u"text"_s, describeWireEnd(document->model()->harness(), end)}};
    if (const auto *pin = std::get_if<PinRef>(&end)) {
        o[u"kind"] = u"connector"_s;
        o[u"id"] = pin->connectorId;
        // The page shows where the wire goes on the connector's face.
        if (const Connector *c = document->model()->find<Connector>(pin->connectorId)) {
            o[u"connector"] = connectorData(document, *c);
            const auto at = std::find_if(c->pins.begin(), c->pins.end(), [pin](const Pin &p) { return p.id == pin->pinId; });
            o[u"pin"] = at != c->pins.end() ? at->label : QString();
        }
    } else if (const auto *splice = std::get_if<SpliceRef>(&end)) {
        o[u"kind"] = u"splice"_s;
        o[u"id"] = splice->spliceId;
    } else {
        o[u"kind"] = u"freeEnd"_s;
        o[u"id"] = std::get<FreeEndRef>(end).freeEndId;
    }
    return o;
}

QJsonArray pointsData(const Harness &h, const WireEnd &end)
{
    QJsonArray rows;
    for (const ConnectionPointRow &row : connectionPointRows(h, end)) {
        QJsonObject o{{u"number"_s, row.number}, {u"circuitId"_s, row.circuitId}, {u"circuit"_s, row.circuit},
                      {u"wired"_s, row.wiredTo}, {u"sheet"_s, row.otherSheet}};
        for (const Wire &w : h.wires) {
            if (w.id == row.wireId)
                o[u"wire"] = wireColors(w);
        }
        rows.append(o);
    }
    return rows;
}

QJsonObject connectorData(Document *document, const Connector &c)
{
    const Harness &h = document->model()->harness();
    const Library &library = document->model()->library();
    const ConnectorPart *housing = library.connectorPart(c.partNumber);
    QJsonObject o = toJson(c);
    QHash<QString, QJsonArray> wires;
    for (const Wire &w : h.wires) {
        for (const WireEnd *end : {&w.endA, &w.endB}) {
            const auto *pin = std::get_if<PinRef>(end);
            if (pin && pin->connectorId == c.id)
                wires[pin->pinId].append(wireColors(w));
        }
    }
    QJsonArray pins = o[u"pins"].toArray();
    for (qsizetype i = 0; i < pins.size(); ++i) {
        const Pin &pin = c.pins[size_t(i)];
        QJsonObject row = pins[i].toObject();
        row[u"wired"] = pinConnectionsText(h, PinRef{c.id, pin.id});
        row[u"wires"] = wires.value(pin.id);
        if (housing)
            row[u"size"] = housing->cavitySizeFor(pin.label, int(i));
        QJsonObject warnings;
        for (const auto &[kind, key] : {std::pair{PinPartKind::Terminal, u"terminalPartNumber"_s},
                                        std::pair{PinPartKind::Seal, u"sealPartNumber"_s},
                                        std::pair{PinPartKind::Plug, u"plugPartNumber"_s}}) {
            const QStringList messages = document->partWarnings()->pinPartMessages(c.id, pin.id, kind);
            if (!messages.isEmpty())
                warnings[key] = messages.join(u' ');
        }
        row[u"warnings"] = warnings;
        pins[i] = row;
    }
    o[u"pins"] = pins;
    if (componentOf(c).type == Component::Type::None && c.extra[kDrawsAmps].toDouble() > 0) { // what its wires should be
        QJsonArray way;
        const QHash<QString, SizeAdvice> sizes = sizeAdvice(h);
        for (const Wire &w : h.wires) {
            if (!sizes.contains(w.id) || !sizes[w.id].load.parts.contains(c.id))
                continue;
            QJsonObject wire = wireColors(w);
            wire[u"text"] = w.name.isEmpty() ? describeWire(h, w) : w.name;
            wire[u"now"] = copperAreaMm2(w.gauge) > 0 ? gaugeText(w.gauge) : QString();
            wire[u"size"] = sizeData(h, w, sizes[w.id]);
            way.append(wire);
        }
        o[u"feeds"] = way;
        o[u"drawTrouble"] = drawTrouble(h, c);
    }
    if (componentOf(c).type == Component::Type::Fuse) {
        QJsonArray wires;
        for (const Wire *w : protectedBy(h, c).wires) {
            QJsonObject wire = wireColors(*w);
            wire[u"text"] = w->name.isEmpty() ? describeWire(h, *w) : w->name;
            wire[u"limit"] = w->extra[kMaxAmps].toDouble();
            wires.append(wire);
        }
        o[u"protects"] = wires;
    }
    o[u"supplied"] = c.premade.isSet() ? c.premade.partNumber : QString();
    o[u"inLibrary"] = housing != nullptr;
    // `face` is the page's: where the pins sit (web/faces.js). One drawing does for every connector of a part number.
    if (!c.extra[u"face"].isObject() && !c.partNumber.trimmed().isEmpty()) {
        for (const Connector &other : h.connectors) {
            if (other.partNumber.trimmed() == c.partNumber.trimmed() && other.extra[u"face"].isObject()) {
                o[u"sameFace"] = other.extra[u"face"];
                break;
            }
        }
    }
    return o;
}

QJsonObject wiresSummary(Document *document, const std::vector<Wire> &wires)
{
    const Harness &h = document->model()->harness();
    const Library &library = document->model()->library();
    const calc::LayoutGraph graph(h);
    QJsonObject o;
    if (wires.size() == 1) {
        const Wire &w = wires.front();
        const calc::WireLength length = calc::wireLength(h, graph, w);
        const WireLengthText text = describeWireLength(h, w, length);
        o[u"length"] = text.headline;
        o[u"lengthDetail"] = text.detail;
        o[u"lengthKnown"] = length.isKnown();
        if (const QJsonObject drop = dropData(h, w, length.cutMm, length.isKnown()); !drop.isEmpty())
            o[u"drop"] = drop;
        if (const QHash<QString, SizeAdvice> sizes = sizeAdvice(h); sizes.contains(w.id))
            o[u"size"] = sizeData(h, w, sizes[w.id]);
        for (const Connector &c : h.connectors) { // the fuses it is behind, the smallest first
            const Component fuse = componentOf(c);
            if (fuse.type != Component::Type::Fuse)
                continue;
            const std::vector<const Wire *> behind = protectedBy(h, c).wires;
            const bool here = std::any_of(behind.begin(), behind.end(), [&](const Wire *x) { return x->id == w.id; });
            if (here && (!o.contains(u"fuse") || fuse.amps < o[u"fuse"][u"amps"].toDouble()))
                o[u"fuse"] = QJsonObject{{u"id"_s, c.id}, {u"label"_s, c.label}, {u"amps"_s, fuse.amps}};
        }
        const calc::WireDiameter od = calc::wireOuterDiameter(library, w);
        const WireType *type = library.wireType(w.wireTypeId);
        o[u"diameter"] = formatLength(od.odMm, h.info.units);
        if (!copperAreaMm2(w.gauge) && w.wireTypeId.isEmpty())
            o[u"diameter"] = QString(); // the size is not known, as on a factory harness drawn from a pin table
        o[u"diameterNote"] = od.estimated                  ? Tr::tr("estimated from the gauge")
                             : type && type->approximate ? Tr::tr("approximate library value")
                                                         : QString();
        o[u"endA"] = wireEndData(document, w.endA);
        o[u"endB"] = wireEndData(document, w.endB);
        o[u"title"] = describeWire(h, w);
        o[u"trimmable"] = w.premade.isSet() && (!w.crimpA || !w.crimpB);
    } else {
        double total = 0;
        int unknown = 0;
        for (const Wire &w : wires) {
            const calc::WireLength length = calc::wireLength(h, graph, w);
            length.isKnown() ? total += length.cutMm : ++unknown;
        }
        o[u"length"] = Tr::tr("%1 total").arg(formatLength(total, h.info.units));
        o[u"lengthKnown"] = unknown == 0;
        if (unknown)
            o[u"lengthDetail"] = Tr::tr("%n selected wire(s) without a length and not counted.", nullptr, unknown);
    }
    QJsonArray types;
    for (const WireType &t : library.wireTypes)
        types.append(QJsonObject{{u"value"_s, t.id}, {u"text"_s, t.approximate ? Tr::tr("%1 (approx.)").arg(t.name) : t.name}});
    o[u"wireTypes"] = types;
    return o;
}

QString endName(const Harness &h, const QString &nodeId)
{
    for (const LayoutNode &n : h.layoutNodes) {
        if (n.id == nodeId) {
            const QString label = layoutRefLabel(h, n.refId);
            return label.isEmpty() ? Tr::tr("branch point") : label;
        }
    }
    return {};
}

QJsonObject segmentsSummary(Document *document, const std::vector<LayoutSegment> &segments)
{
    const Harness &h = document->model()->harness();
    const Library &library = document->model()->library();
    const Units units = h.info.units;
    const calc::LayoutGraph graph(h);
    const auto usage = calc::wiresBySegment(h, graph);
    const double margin = h.settings.sleevingDiameterMarginPercent;
    QJsonObject o;
    double total = 0, largest = 0;
    int unmeasured = 0, estimated = 0;
    std::vector<double> bundles;
    QString sleevingId = segments.front().sleevingId;
    bool same = true;
    QJsonArray wires;
    for (const LayoutSegment &s : segments) {
        total += s.lengthMm;
        unmeasured += s.lengthMm <= 0;
        same = same && s.sleevingId == sleevingId;
        const std::vector<QString> ids = usage.value(s.id);
        const calc::BundleDiameter bundle = calc::bundleDiameter(h, library, ids);
        bundles.push_back(bundle.diameterMm);
        largest = std::max(largest, bundle.diameterMm);
        estimated += int(bundle.estimatedWireIds.size());
        if (segments.size() == 1) {
            for (const Wire &w : h.wires) {
                if (std::find(ids.begin(), ids.end(), w.id) == ids.end())
                    continue;
                QJsonObject wire = wireColors(w);
                wire[u"text"] = describeWire(h, w);
                // For laying the bundle up in layers (web/twist.js).
                wire[u"od"] = calc::wireOuterDiameter(library, w).odMm;
                wire[u"mm"] = calc::wireLength(h, graph, w).baseMm;
                QStringList ends{describeWireEnd(h, w.endA).section(u" : "_s, 0, 0), describeWireEnd(h, w.endB).section(u" : "_s, 0, 0)};
                ends.sort();
                wire[u"to"] = ends.join(u' ');
                for (const Cable &c : h.cables) {
                    if (std::find(c.wireIds.begin(), c.wireIds.end(), w.id) != c.wireIds.end()) {
                        wire[u"cable"] = QJsonObject{{u"id"_s, c.id}, {u"shielded"_s, c.shielded()}};
                        break;
                    }
                }
                wires.append(wire);
            }
        }
    }
    o[u"wires"] = wires;
    o[u"total"] = formatLength(total, units);
    o[u"unmeasured"] = unmeasured;
    o[u"bundle"] = largest > 0 ? formatLength(largest, units) : QString();
    o[u"estimated"] = estimated;
    if (segments.size() == 1) {
        o[u"from"] = endName(h, segments.front().nodeA);
        o[u"to"] = endName(h, segments.front().nodeB);
        o[u"factoryOnly"] = calc::factoryOnlyParts(h, usage).segmentIds.contains(segments.front().id);
        o[u"layers"] = int(segments.front().protectionLayers.size());
    }
    if (!same)
        sleevingId.clear();
    o[u"sameSleeving"] = same;
    o[u"sleevingId"] = sleevingId;
    if (const Sleeving *assigned = library.sleeving(sleevingId)) {
        o[u"sleeving"] = sleevingName(*assigned);
        int small = 0, loose = 0;
        for (double d : bundles) {
            const calc::SleevingFit fit = calc::checkSleeving(*assigned, d, margin);
            small += fit == calc::SleevingFit::TooSmall;
            loose += fit == calc::SleevingFit::ShrinkTooLoose;
        }
        o[u"fitOk"] = !small && !loose;
        o[u"fit"] = small   ? Tr::tr("Too small for this bundle.")
                    : loose ? Tr::tr("Goes over the bundle but will not shrink tight on it.")
                            : Tr::tr("Fits this bundle.");
    }
    // One suggestion per kind of sleeving, for the largest bundle.
    QJsonArray suggestions;
    if (largest > 0) {
        for (const QString &family : library.sleevingFamilies()) {
            const calc::SleevingRecommendation r = calc::recommendSleeving(library, family, largest, margin);
            if (r.sleeving && r.fit == calc::SleevingFit::Fits)
                suggestions.append(QJsonObject{{u"value"_s, r.sleeving->id}, {u"family"_s, family},
                                               {u"text"_s, sleevingName(*r.sleeving)}});
        }
    }
    o[u"suggestions"] = suggestions;
    return o;
}

// What a splice's heat shrink comes to.
QString coveringNote(const Harness &h, const Library &library, const Splice &s, bool *ok)
{
    *ok = true;
    if (s.covering.kind != SpliceCoveringKind::HeatShrink)
        return {};
    const calc::SpliceCoveringPick pick = calc::spliceCoveringPart(h, library, s);
    if (!pick.wireCount)
        return Tr::tr("Nothing to fit yet: no wires at the splice.");
    *ok = pick.sleeving && pick.fit == calc::SleevingFit::Fits && !pick.tooShort;
    if (!pick.sleeving)
        return Tr::tr("No heat shrink in the parts library fits %1.").arg(formatLength(pick.bundleMm, h.info.units));
    QString text = pick.automatic ? Tr::tr("Picked %1.").arg(sleevingName(*pick.sleeving)) : QString();
    if (pick.fit != calc::SleevingFit::Fits)
        text = pick.fit == calc::SleevingFit::TooSmall
                   ? Tr::tr("%1 is too small for this splice.").arg(sleevingName(*pick.sleeving))
                   : Tr::tr("%1 will not shrink tight on this splice.").arg(sleevingName(*pick.sleeving));
    if (pick.tooShort)
        text += u' ' + Tr::tr("It is shorter than the splice.");
    return text.trimmed();
}

template<typename T>
std::vector<T> selected(const HarnessModel *model, const QSet<QString> &ids)
{
    std::vector<T> items;
    Harness h = model->harness();
    for (const T &item : listOf(h, static_cast<const T *>(nullptr))) {
        if (ids.contains(item.id))
            items.push_back(item);
    }
    return items;
}

template<typename T>
QJsonArray toJsonArray(const std::vector<T> &items)
{
    QJsonArray array;
    for (const T &item : items)
        array.append(toJson(item));
    return array;
}

// A twisted pair named as a CAN bus, by its own name or its wires'.
bool isCanPair(const HarnessModel *model, const Cable &c)
{
    static const QRegularExpression name(u"\\bCAN([ _+-]|[HL]\\b|\\d|$)"_s);
    if (!c.twisted || c.wireIds.size() != 2)
        return false;
    return name.match(c.label).hasMatch() || std::any_of(c.wireIds.begin(), c.wireIds.end(), [&](const QString &id) {
        const Wire *w = model->find<Wire>(id);
        return w && name.match(w->name).hasMatch();
    });
}
// Where a CAN pair's end resistors are: "modules", "harness", or empty until someone has said.
// Kept with the cable; the original keeps fields it does not know.
constexpr auto kCanEnds = "canEnds"_L1;

QString nextCanLabel(const Harness &h)
{
    int highest = 0;
    static const QRegularExpression pattern(u"^CAN (\\d+)$"_s);
    for (const Cable &c : h.cables) {
        if (const auto match = pattern.match(c.label); match.hasMatch())
            highest = std::max(highest, match.captured(1).toInt());
    }
    return u"CAN %1"_s.arg(highest + 1);
}

// Beside the wires on the schematic, when it is there.
bool addShield(Document *document, const QString &cableId)
{
    if (auto *view = document->parent() ? document->parent()->findChild<SchematicView *>() : nullptr)
        return view->addShieldWire(cableId);
    auto command = tbh::app::addShieldWire(document->model(), cableId, {}, {200, 0}, {});
    if (!command)
        return false;
    document->undoStack()->push(command.release());
    return true;
}

// {"wires": [...], "preset": "can", "shielded" or ""}
QJsonObject groupWires(Document *document, SelectionModel *selection, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    const QString preset = change[u"preset"].toString();
    std::vector<QString> ids;
    for (const QJsonValue &id : change[u"wires"].toArray())
        ids.push_back(id.toString());
    for (const Cable &c : model->harness().cables) {
        if (std::any_of(ids.begin(), ids.end(), [&](const QString &id) { return c.contains(id); }))
            return {{u"error"_s, Tr::tr("One of these wires is already in the cable \"%1\".").arg(c.label)}};
    }
    QString cableId;
    auto command = makeCable(model, ids, preset == "can"_L1 ? nextCanLabel(model->harness()) : nextCableLabel(model->harness()), &cableId);
    if (!command)
        return {{u"error"_s, Tr::tr("Select two or more wires to make a cable.")}};
    UndoBatch batch(document->undoStack(), Tr::tr("Make cable"));
    batch.push(std::move(command));
    if (preset == "can"_L1) {
        // One twist an inch: about 39 a meter. Truck makers ask for 33 a meter (Volvo, Mack) or
        // one an inch (Eaton). A starting point the person can change.
        Cable cable = *model->find<Cable>(cableId);
        cable.layLengthMm = 25.4;
        batch.push(std::make_unique<UpdateEntityCommand<Cable>>(model, cable, QString()));
    }
    if (preset == "shielded"_L1)
        addShield(document, cableId);
    Selection s;
    s.cables.insert(cableId);
    selection->setSelection(s);
    return {};
}

// An end given as {"pin": [connector, pin]}, {"splice": id} or {"freeEnd": id}, if it is there.
std::optional<WireEnd> endOf(const HarnessModel *model, const QJsonObject &from)
{
    const QString pin = from[u"pin"][1].toString(), splice = from[u"splice"].toString(), freeEnd = from[u"freeEnd"].toString();
    if (const Connector *c = model->find<Connector>(from[u"pin"][0].toString())) {
        if (std::any_of(c->pins.begin(), c->pins.end(), [&](const Pin &p) { return p.id == pin; }))
            return PinRef{c->id, pin};
    } else if (model->find<Splice>(splice)) {
        return SpliceRef{splice};
    } else if (model->find<FreeEnd>(freeEnd)) {
        return FreeEndRef{freeEnd};
    }
    return std::nullopt;
}

// Joins a block to what is around it, as one undo step:
// {"wires": [{"from": end, "to": end, "name", "base", "stripe"}]}. The wires' size is not known.
QJsonObject joinEnds(Document *document, SelectionModel *selection, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    std::vector<Wire> wires;
    for (const QJsonValue &v : change[u"wires"].toArray()) {
        const auto from = endOf(model, v[u"from"].toObject()), to = endOf(model, v[u"to"].toObject());
        if (!from || !to || *from == *to)
            return {{u"error"_s, Tr::tr("One of these ends is no longer there.")}};
        Wire wire;
        wire.id = newId();
        wire.endA = *from;
        wire.endB = *to;
        wire.name = v[u"name"].toString();
        wire.baseColor = v[u"base"].toString();
        wire.stripeColor = v[u"stripe"].toString();
        wire.gauge = {0, GaugeSystem::Mm2};
        wires.push_back(wire);
    }
    if (wires.empty())
        return {};
    UndoBatch batch(document->undoStack(), Tr::tr("Join"));
    Selection s;
    for (Wire &wire : wires) {
        s.wires.insert(wire.id);
        batch.push(addWire(model, std::move(wire), {}, Tr::tr("Add wire")));
    }
    selection->setSelection(s);
    return {};
}

// Says what wires are for, as one undo step: {"wires": [{"id", "name"}]}. Pins that carried the old name follow it along
// the circuit, and the wires' own pins without a text get it. It does not fill in further along: a shared supply is not
// "Injector 1" because one of its wires is.
std::unique_ptr<QUndoCommand> nameWiresCommand(HarnessModel *model, const QJsonArray &wires)
{
    Harness after = model->harness();
    for (const QJsonValue &v : wires) {
        const QString id = v[u"id"].toString();
        const QString name = v[u"name"].toString().trimmed();
        const auto wire = std::find_if(after.wires.begin(), after.wires.end(), [&id](const Wire &w) { return w.id == id; });
        if (wire == after.wires.end())
            continue;
        const QString old = wire->name;
        wire->name = name;
        renameCircuitText(after, {id}, old, name);
        if (name.isEmpty())
            continue;
        for (const WireEnd *end : {&wire->endA, &wire->endB}) {
            const auto *ref = std::get_if<PinRef>(end);
            if (!ref)
                continue;
            for (Connector &c : after.connectors) {
                for (Pin &pin : c.pins) {
                    if (c.id == ref->connectorId && pin.id == ref->pinId && pin.circuitText.trimmed().isEmpty())
                        pin.circuitText = name;
                }
            }
        }
    }
    const QString text = Tr::tr("Name wire");
    auto macro = std::make_unique<QUndoCommand>(text);
    for (const Connector &c : after.connectors) {
        if (*model->find<Connector>(c.id) != c)
            new UpdateEntityCommand<Connector>(model, c, {}, macro.get());
    }
    for (const Wire &w : after.wires) {
        if (*model->find<Wire>(w.id) != w)
            new UpdateEntityCommand<Wire>(model, w, {}, macro.get());
    }
    return macro->childCount() > 0 ? std::move(macro) : nullptr;
}

// Brings a placed block up to a newer version, as one undo step:
// {"connectors": [{"id", "block": {...}, "pins": [{"id", "circuitText", "notes"}]}], "splices": [{"id", "block"}], "freeEnds": [...]}
// `block` says where the item came from (web/blocks.js). A pin's new text also goes to the wires that had the old one.
QJsonObject updateBlock(Document *document, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    constexpr auto kBlock = "block"_L1;
    UndoBatch batch(document->undoStack(), Tr::tr("Update module"));
    for (const QJsonValue &v : change[u"connectors"].toArray()) {
        const Connector *there = model->find<Connector>(v[u"id"].toString());
        if (!there)
            continue;
        Connector c = *there;
        if (v[kBlock].isObject())
            c.extra[kBlock] = v[kBlock];
        for (const QJsonValue &p : v[u"pins"].toArray()) {
            const auto pin = std::find_if(c.pins.begin(), c.pins.end(), [&](const Pin &x) { return x.id == p[u"id"].toString(); });
            if (pin == c.pins.end())
                continue;
            pin->circuitText = p[u"circuitText"].toString(pin->circuitText);
            pin->notes = p[u"notes"].toString(pin->notes);
        }
        if (auto command = updateConnector(model, c, Tr::tr("Update module")))
            batch.push(std::move(command));
    }
    for (const QJsonValue &v : change[u"splices"].toArray()) {
        if (const Splice *there = model->find<Splice>(v[u"id"].toString())) {
            Splice s = *there;
            s.extra[kBlock] = v[kBlock];
            batch.push(std::make_unique<UpdateEntityCommand<Splice>>(model, s, QString()));
        }
    }
    for (const QJsonValue &v : change[u"freeEnds"].toArray()) {
        if (const FreeEnd *there = model->find<FreeEnd>(v[u"id"].toString())) {
            FreeEnd f = *there;
            f.extra[kBlock] = v[kBlock];
            batch.push(std::make_unique<UpdateEntityCommand<FreeEnd>>(model, f, QString()));
        }
    }
    return {};
}

// A size of 0 mm2 is one nobody knows yet, as on a harness drawn from a pin table (0 AWG is a real size).
QString sizeText(const Gauge &gauge)
{
    return gauge.system == GaugeSystem::Mm2 && gauge.value <= 0 ? QString() : gaugeText(gauge);
}

QJsonArray problemsData(const Document *document, const HarnessModel *model)
{
    Q_UNUSED(document);
    QJsonArray list;
    // Before anything is laid out, one line says what a line per wire and connector would.
    const Harness &h = model->harness();
    const bool bare = h.layoutNodes.empty() && !h.connectors.empty();
    if (bare)
        list.append(QJsonObject{{u"kind"_s, int(calc::Problem::Kind::ConnectorNotInLayout)}, {u"id"_s, h.connectors.front().id},
                                {u"text"_s, Tr::tr("Nothing is laid out yet, so the wires have no lengths.")}, {u"error"_s, false}});
    for (const calc::Problem &p : calc::findProblems(model->harness(), model->library(), preferences::problemOptions())) {
        if (p.kind == calc::Problem::Kind::PartMismatch && !preferences::checkParts())
            continue;
        if (bare && (p.kind == calc::Problem::Kind::UnroutedWire || p.kind == calc::Problem::Kind::ConnectorNotInLayout))
            continue;
        list.append(QJsonObject{{u"kind"_s, int(p.kind)}, {u"id"_s, p.itemId}, {u"text"_s, p.message}, {u"error"_s, p.error}});
    }
    // A pin that only does something with later firmware than the module has: web/blocks.js writes that in its notes.
    static const QRegularExpression later(u"^With firmware (.+?) or later: (.*)$"_s, QRegularExpression::MultilineOption);
    for (const Connector &c : h.connectors) {
        const QJsonObject block = c.extra[u"block"].toObject();
        if (!block.contains("firmware"_L1))
            continue;
        for (const Pin &pin : c.pins) {
            const QRegularExpressionMatch m = later.match(pin.notes);
            if (!m.hasMatch())
                continue;
            const PinRef here{c.id, pin.id};
            const auto onPin = [&here](const WireEnd &end) { const auto *ref = std::get_if<PinRef>(&end); return ref && *ref == here; };
            if (std::none_of(h.wires.begin(), h.wires.end(), [&onPin](const Wire &w) { return onPin(w.endA) || onPin(w.endB); }))
                continue;
            list.append(QJsonObject{{u"text"_s, Tr::tr("%1 pin %2 has a wire, but does nothing before firmware %3 (%4). If yours has it, pick it in the panel of the connector.")
                                                    .arg(c.label, pin.label, m.captured(1), m.captured(2))},
                                    {u"error"_s, false}, {u"pick"_s, QJsonObject{{u"kind"_s, u"connector"_s}, {u"id"_s, c.id}}}});
        }
    }
    // One question for each bus: pairs that meet at a splice or pin are the same one.
    QSet<QString> settled; // the points of buses that are answered or asked about
    std::vector<std::pair<const Cable *, QSet<QString>>> pairs;
    for (const Cable &c : h.cables) {
        if (!isCanPair(model, c))
            continue;
        QSet<QString> points;
        for (const Wire &w : h.wires) {
            if (std::find(c.wireIds.begin(), c.wireIds.end(), w.id) == c.wireIds.end())
                continue;
            for (const WireEnd *end : {&w.endA, &w.endB}) {
                if (const auto *pin = std::get_if<PinRef>(end))
                    points.insert(pin->connectorId + u' ' + pin->pinId);
                else if (const auto *splice = std::get_if<SpliceRef>(end))
                    points.insert(splice->spliceId);
            }
        }
        pairs.emplace_back(&c, points);
    }
    const auto settle = [&pairs, &settled](const QSet<QString> &points) {
        settled += points;
        for (bool more = true; more;) {
            more = false;
            for (const auto &[c, own] : pairs) {
                if (settled.intersects(own) && !settled.contains(own)) {
                    settled += own;
                    more = true;
                }
            }
        }
    };
    for (const auto &[c, points] : pairs) {
        if (!c->extra[kCanEnds].toString().isEmpty())
            settle(points);
    }
    for (const auto &[c, points] : pairs) {
        if (!c->extra[kCanEnds].toString().isEmpty() || settled.intersects(points))
            continue;
        settle(points);
        list.append(QJsonObject{{u"cable"_s, c->id}, {u"text"_s, Tr::tr("%1: say where the 120 ohm resistors at the two ends of the bus are.").arg(c->label.isEmpty() ? Tr::tr("CAN pair") : c->label)}, {u"error"_s, false}});
    }
    for (const QJsonValue &p : ownProblems(model->harness()))
        list.append(p);
    return list;
}

QString categoryName(bom::PartCategory c)
{
    switch (c) {
    case bom::PartCategory::Premade: return Tr::tr("Pre-made");
    case bom::PartCategory::Connector: return Tr::tr("Connectors");
    case bom::PartCategory::Backshell: return Tr::tr("Backshells");
    case bom::PartCategory::Boot: return Tr::tr("Boots");
    case bom::PartCategory::Accessory: return Tr::tr("Accessories");
    case bom::PartCategory::Terminal: return Tr::tr("Terminals");
    case bom::PartCategory::Seal: return Tr::tr("Seals");
    case bom::PartCategory::CavityPlug: return Tr::tr("Cavity plugs");
    case bom::PartCategory::Splice: return Tr::tr("Splices");
    case bom::PartCategory::Label: return Tr::tr("Labels");
    case bom::PartCategory::Tie: return Tr::tr("Ties and strain relief");
    }
    return {};
}

QJsonObject failed(const QString &text) { return {{u"error"_s, text}}; }

// Sets or, with null, removes "key" or "outer.key".
void setPath(QJsonObject &o, const QString &path, const QJsonValue &value)
{
    const qsizetype dot = path.indexOf(u'.');
    if (dot < 0) {
        value.isNull() ? o.remove(path) : void(o[path] = value);
        return;
    }
    QJsonObject inner = o[path.left(dot)].toObject();
    setPath(inner, path.mid(dot + 1), value);
    o[path.left(dot)] = inner;
}

// `change` has "set" (values as in the file) and "lengths" (as typed, in the harness's units).
QJsonObject patched(QJsonObject item, const QJsonObject &change, Units units, QString *error)
{
    const QJsonObject set = change[u"set"].toObject();
    for (auto it = set.begin(); it != set.end(); ++it)
        setPath(item, it.key(), it.value());
    const QJsonObject lengths = change[u"lengths"].toObject();
    for (auto it = lengths.begin(); it != lengths.end(); ++it) {
        const QString text = it.value().toString().trimmed();
        if (text.isEmpty()) {
            setPath(item, it.key(), QJsonValue::Null);
            continue;
        }
        const std::optional<double> mm = parseLength(text, units);
        if (!mm) {
            *error = notALengthText(text, units);
            return {};
        }
        setPath(item, it.key(), *mm);
    }
    return item;
}

// The harness as it would be with the change made to the items `ids` of kind T.
template<typename T>
std::optional<Harness> changedHarness(const Harness &h, const QStringList &ids, const QJsonObject &change, QString *error)
{
    io::ZipEntries entries = io::serializeHarness(h);
    const Place place = placeOf<T>();
    QJsonArray items = itemsIn(entries, place);
    for (qsizetype i = 0; i < items.size(); ++i) {
        const QJsonObject item = items[i].toObject();
        if (!ids.contains(item[u"id"].toString()))
            continue;
        const QJsonObject updated = patched(item, change, h.info.units, error);
        if (!error->isEmpty())
            return std::nullopt;
        items[i] = updated;
    }
    QByteArray &entry = entries[QString(place.entry)];
    if (place.key.isEmpty()) {
        entry = QJsonDocument(items).toJson(QJsonDocument::Compact);
    } else {
        QJsonObject whole = QJsonDocument::fromJson(entry).object();
        whole[place.key] = items;
        entry = QJsonDocument(whole).toJson(QJsonDocument::Compact);
    }
    return io::deserializeHarness(entries, error);
}

template<typename T>
QJsonObject changeItems(Document *document, const QJsonObject &change, const QString &undoText)
{
    HarnessModel *model = document->model();
    QStringList ids;
    for (const QJsonValue &id : change[u"ids"].toArray())
        ids << id.toString();
    QString error;
    std::optional<Harness> after = changedHarness<T>(model->harness(), ids, change, &error);
    if (!after)
        return failed(error);
    std::vector<T> updated;
    for (const T &item : listOf(*after, static_cast<const T *>(nullptr))) {
        const T *current = ids.contains(item.id) ? model->find<T>(item.id) : nullptr;
        if (current && item != *current)
            updated.push_back(item);
    }
    if (updated.empty())
        return {};
    UndoBatch batch(document->undoStack(), undoText);
    if constexpr (std::is_same_v<T, Wire>) {
        batch.push(updateWires(model, updated, undoText));
        const Wire &w = updated.front();
        document->setWireStyle({w.baseColor, w.stripeColor, w.gauge, w.wireTypeId});
    } else {
        for (const T &item : updated) {
            if constexpr (std::is_same_v<T, FreeEnd>)
                batch.push(updateFreeEnd(model, item, undoText));
            else
                batch.push(std::make_unique<UpdateEntityCommand<T>>(model, item, undoText));
        }
    }
    return {};
}

// A set of changes made in the page's spreadsheet (web/sheet.js), as one undo step. New things come with their ids:
// {"connectors": [{"id", "label", "pins"}], "splices", "freeEnds": [as in the file], "pins": [{"connector", "id", "label"}],
//  "wires": [{"id", "set": {as in the file, with "endA" and "endB"}, "lengths": {}}], "names": [{"id", "name"}], "remove": [wire ids],
//  "tidy": true to arrange the schematic after it}
// A wire with an unknown id is a new one.
QJsonObject changeTable(Document *document, SelectionModel *selection, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    const Harness &h = model->harness();
    io::ZipEntries entries = io::serializeHarness(h);
    const auto list = [&entries](const QString &entry) { return QJsonDocument::fromJson(entries[entry]).array(); };
    const auto store = [&entries](const QString &entry, const QJsonArray &items) { entries[entry] = QJsonDocument(items).toJson(QJsonDocument::Compact); };
    QSet<QString> grown; // connectors that get a pin
    for (const QString &kind : {u"connectors"_s, u"splices"_s, u"freeEnds"_s}) {
        QJsonArray items = list(kind + u".json"_s);
        for (const QJsonValue &v : change[kind].toArray())
            items.append(v);
        if (kind == "connectors"_L1) {
            for (const QJsonValue &v : change[u"pins"].toArray()) {
                for (qsizetype i = 0; i < items.size(); ++i) {
                    QJsonObject c = items[i].toObject();
                    if (c[u"id"] != v[u"connector"])
                        continue;
                    QJsonArray pins = c[u"pins"].toArray();
                    pins.append(QJsonObject{{u"id"_s, v[u"id"]}, {u"label"_s, v[u"label"]}});
                    c[u"pins"] = pins;
                    items[i] = c;
                    grown.insert(c[u"id"].toString());
                }
            }
        }
        store(kind + u".json"_s, items);
    }
    QJsonArray wires = list(u"wires.json"_s);
    QString error;
    for (const QJsonValue &v : change[u"wires"].toArray()) {
        qsizetype at = 0;
        while (at < wires.size() && wires[at].toObject()[u"id"] != v[u"id"])
            ++at;
        const QJsonObject blank{{u"id"_s, v[u"id"]}, {u"gauge"_s, QJsonObject{{u"value"_s, 0}, {u"system"_s, u"mm2"_s}}}};
        const QJsonObject updated = patched(at < wires.size() ? wires[at].toObject() : blank, v.toObject(), h.info.units, &error);
        if (!error.isEmpty())
            return failed(error);
        if (at < wires.size())
            wires[at] = updated;
        else
            wires.append(updated);
    }
    store(u"wires.json"_s, wires);
    std::optional<Harness> after = io::deserializeHarness(entries, &error);
    if (!after)
        return failed(error);

    const QString text = Tr::tr("Edit spreadsheet");
    // New things go below what is drawn, four to a row.
    qreal top = 0;
    for (const auto &[id, placement] : h.schematic.placements) {
        // As it will be: a plug that gets pins is taller.
        const auto it = std::find_if(after->connectors.begin(), after->connectors.end(), [&id](const Connector &x) { return x.id == id; });
        const Connector *c = it == after->connectors.end() ? nullptr : &*it;
        if (placement.sheetId.isEmpty() && (c || model->find<Splice>(id) || model->find<FreeEnd>(id)))
            top = std::max(top, placement.position.y() + 140 + (c ? 24 * qreal(c->pins.size()) : 0));
    }
    int column = 0;
    qreal tallest = 0;
    const auto place = [&](qreal height) {
        if (column == 4) {
            column = 0;
            top += tallest + 80;
            tallest = 0;
        }
        tallest = std::max(tallest, height);
        SchematicPlacement placement;
        placement.position = QPointF(480 * column++, top);
        return placement;
    };
    UndoBatch batch(document->undoStack(), text);
    for (const Connector &c : after->connectors) {
        if (!model->find<Connector>(c.id))
            batch.push(std::make_unique<AddEntityCommand<Connector>>(model, c, Placements{{c.id, place(60 + 24 * qreal(c.pins.size()))}}, text));
        else if (grown.contains(c.id))
            batch.push(std::make_unique<UpdateEntityCommand<Connector>>(model, c, text));
    }
    for (const Splice &s : after->splices) {
        if (!model->find<Splice>(s.id))
            batch.push(std::make_unique<AddEntityCommand<Splice>>(model, s, Placements{{s.id, place(60)}}, text));
    }
    for (const FreeEnd &f : after->freeEnds) {
        if (!model->find<FreeEnd>(f.id))
            batch.push(std::make_unique<AddEntityCommand<FreeEnd>>(model, f, Placements{{f.id, place(60)}}, text));
    }
    std::vector<Wire> updated;
    for (const Wire &w : after->wires) {
        const Wire *there = model->find<Wire>(w.id);
        if (there && *there != w)
            updated.push_back(w);
    }
    if (!updated.empty())
        batch.push(updateWires(model, updated, text));
    QJsonArray names = change[u"names"].toArray();
    for (const Wire &w : after->wires) {
        if (model->find<Wire>(w.id))
            continue;
        batch.push(addWire(model, w, {}, text));
        if (!w.name.isEmpty())
            names.append(QJsonObject{{u"id"_s, w.id}, {u"name"_s, w.name}}); // so that its pins say it too
    }
    batch.push(nameWiresCommand(model, names));
    QSet<QString> gone;
    for (const QJsonValue &v : change[u"remove"].toArray()) {
        if (model->find<Wire>(v.toString()))
            gone.insert(v.toString());
    }
    if (!gone.isEmpty())
        batch.push(removeItems(model, {}, {}, {}, gone));
    if (change[u"tidy"].toBool() && batch.pushedAny())
        schematicEdit(document, selection, {{u"op"_s, u"schematic.tidy"_s}});
    return {};
}

QJsonObject changeHarness(Document *document, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    const Harness &h = model->harness();
    QString error;
    const QJsonObject updated = patched(harnessJson(h), change, h.info.units, &error);
    if (!error.isEmpty())
        return failed(error);
    io::ZipEntries entries = io::serializeHarness(Harness{});
    entries[QString(io::kHarnessEntry)] = QJsonDocument(updated).toJson();
    const std::optional<Harness> after = io::deserializeHarness(entries, &error);
    if (!after)
        return failed(error);
    Settings settings = after->settings;
    // The standard rounding follows the units (1/16 in, 1 mm); one the user chose stays.
    const double before = calc::standardRoundingMm(h.info.units);
    if (after->info.units != h.info.units && std::abs(settings.lengthRoundingIncrementMm - before) < 1e-9)
        settings.lengthRoundingIncrementMm = calc::standardRoundingMm(after->info.units);
    UndoBatch batch(document->undoStack(), Tr::tr("Edit harness"));
    if (after->info != h.info)
        batch.push(std::make_unique<SetHarnessInfoCommand>(model, after->info));
    if (settings != h.settings)
        batch.push(std::make_unique<SetHarnessSettingsCommand>(model, settings));
    return {};
}

// A housing from the parts library brings its maker, description and pins.
QJsonObject useHousing(Document *document, const Connector &current, const ConnectorPart &housing, bool sure)
{
    HarnessModel *model = document->model();
    Connector edited = current;
    edited.partNumber = housing.partNumber;
    if (!housing.manufacturer.isEmpty())
        edited.manufacturer = housing.manufacturer;
    QStringList details{housing.family.trimmed(), housing.description.trimmed()};
    details.removeAll(QString());
    if (!details.isEmpty())
        edited.description = details.join(u", "_s);
    if (housing.gender != Gender::None)
        edited.gender = housing.gender;
    std::vector<Pin> pins = resizedPins(current.pins, int(housing.cavityLabels.size()));
    for (size_t i = 0; i < pins.size(); ++i)
        pins[i].label = housing.cavityLabels[qsizetype(i)];
    const std::vector<QString> lost = wiresLostByPinChange(model->harness(), current, pins);
    if (!lost.empty() && !sure)
        return askAbout(model->harness(), lost);
    const QString id = current.id;
    const bool pinsChange = pins != current.pins;
    UndoBatch batch(document->undoStack(), Tr::tr("Use housing %1").arg(housing.partNumber));
    if (edited != current)
        batch.push(std::make_unique<UpdateEntityCommand<Connector>>(model, edited, QString()));
    if (pinsChange)
        batch.push(setConnectorPins(model, id, std::move(pins), QString()));
    return {};
}

QJsonObject changePins(Document *document, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    const Connector *current = model->find<Connector>(change[u"id"].toString());
    if (!current)
        return {};
    Connector updated = *current;
    PinConnections connections;
    for (const QJsonValue &value : change[u"cells"].toArray()) {
        const QJsonObject cell = value.toObject();
        const int row = cell[u"row"].toInt(-1);
        if (row < 0 || row >= int(updated.pins.size()))
            continue;
        Pin &pin = updated.pins[size_t(row)];
        const QString field = cell[u"field"].toString();
        const QString text = cell[u"text"].toString();
        const bool fixed = updated.premade.isSet(); // its contacts come with it
        if (field == "label"_L1) {
            pin.label = text;
        } else if (field == "circuitText"_L1) {
            pin.circuitText = text;
        } else if (field == "terminalPartNumber"_L1 && !fixed) {
            pin.terminalPartNumber = text;
        } else if (field == "sealPartNumber"_L1 && !fixed) {
            pin.sealPartNumber = text;
        } else if (field == "isCavityPlug"_L1) {
            pin.isCavityPlug = !text.isEmpty();
            if (!pin.isCavityPlug)
                pin.plugPartNumber.clear(); // an open cavity has no plug
        } else if (field == "plugPartNumber"_L1) {
            pin.plugPartNumber = text;
            if (!text.trimmed().isEmpty())
                pin.isCavityPlug = true;
        } else if (field == "notes"_L1) {
            pin.notes = text;
        } else if (field == "wired"_L1) {
            const PinRef ref{updated.id, pin.id};
            if (text != pinConnectionsText(model->harness(), ref))
                connections.emplace_back(ref, text);
        }
    }
    QStringList unknown;
    std::vector<QString> removed;
    for (const auto &[pin, text] : connections) {
        const PinConnectionPlan plan = planPinConnections(model->harness(), pin, text);
        unknown << plan.unknown;
        removed.insert(removed.end(), plan.removals.begin(), plan.removals.end());
    }
    if (!unknown.isEmpty())
        return failed(Tr::tr("Nothing here is called \"%1\". Type a connector and pin, such as ECU : 12, or a splice.")
                          .arg(unknown.join(u"\", \""_s)));
    if (!removed.empty() && !change[u"sure"].toBool())
        return askAbout(model->harness(), removed);
    UndoBatch batch(document->undoStack(), Tr::tr("Edit pins"));
    // The connector first: new wires may then fill empty circuit text on its pins.
    batch.push(updateConnector(model, updated, Tr::tr("Edit pins")));
    applyPinConnections(document, connections, batch);
    return {};
}

} // namespace

QJsonObject selectionData(Document *document, const SelectionModel *selection)
{
    const HarnessModel *model = document->model();
    const Harness &h = model->harness();
    const Selection &s = selection->selection();
    QJsonObject o{{u"units"_s, unitsSymbol(h.info.units)}, {u"problems"_s, problemsData(document, model)},
                  {u"undo"_s, document->undoStack()->canUndo()}, {u"redo"_s, document->undoStack()->canRedo()},
                  {u"undoText"_s, document->undoStack()->undoText()}, {u"redoText"_s, document->undoStack()->redoText()}};
    const qsizetype total = s.connectors.size() + s.splices.size() + s.freeEnds.size() + s.wires.size()
                            + s.layoutNodes.size() + s.layoutSegments.size() + s.accessories.size();
    auto give = [&o](const QString &kind, const QJsonArray &items) {
        o[u"kind"] = kind;
        o[u"items"] = items;
    };
    if (s.isEmpty()) {
        give(u"harness"_s, {harnessJson(h)});
        o[u"counts"] = QJsonObject{{u"connectors"_s, int(h.connectors.size())}, {u"wires"_s, int(h.wires.size())},
                                   {u"splices"_s, int(h.splices.size())}, {u"branches"_s, int(h.layoutSegments.size())}};
    } else if (s.cables.size() == 1 && total == 0) {
        const std::vector<Cable> cables = selected<Cable>(model, s.cables);
        if (!cables.empty()) {
            const Cable &c = cables.front();
            give(u"cable"_s, toJsonArray(cables));
            QJsonArray wires;
            for (const QString &id : c.wireIds) {
                if (const Wire *w = model->find<Wire>(id)) {
                    QJsonObject wire = wireColors(*w);
                    wire[u"text"] = describeWire(h, *w);
                    wires.append(wire);
                }
            }
            o[u"wires"] = wires;
            o[u"can"] = isCanPair(model, c);
            const std::optional<double> run = calc::cableRunLengthMm(calc::LayoutGraph(h), h, c);
            o[u"length"] = run ? formatLength(*run, h.info.units) : QString();
        }
    } else if (!s.layoutSegments.isEmpty() && total == s.layoutSegments.size() + s.layoutNodes.size()) {
        const std::vector<LayoutSegment> segments = selected<LayoutSegment>(model, s.layoutSegments);
        if (!segments.empty()) {
            give(u"segment"_s, toJsonArray(segments));
            o[u"summary"] = segmentsSummary(document, segments);
        }
    } else if (s.accessories.size() == 1 && total == 1) {
        const std::vector<LayoutAccessory> items = selected<LayoutAccessory>(model, s.accessories);
        if (!items.empty()) {
            give(u"accessory"_s, toJsonArray(items));
            if (const LayoutSegment *segment = model->find<LayoutSegment>(items.front().segmentId)) {
                o[u"from"] = endName(h, segment->nodeA);
                o[u"length"] = segment->lengthMm > 0 ? formatLength(segment->lengthMm, h.info.units) : QString();
            }
        }
    } else if (s.layoutNodes.size() == 1 && total == 1) {
        const std::vector<LayoutNode> nodes = selected<LayoutNode>(model, s.layoutNodes);
        if (!nodes.empty()) {
            give(u"node"_s, toJsonArray(nodes));
            QSet<QString> taken;
            for (const LayoutNode &n : h.layoutNodes) {
                if (n.id != nodes.front().id)
                    taken.insert(n.refId);
                for (const QString &id : n.sharedRefIds)
                    taken.insert(id);
            }
            QJsonArray refs;
            for (const LayoutRef &ref : layoutRefs(h)) {
                if (!taken.contains(ref.refId))
                    refs.append(QJsonObject{{u"value"_s, ref.refId}, {u"text"_s, ref.label}});
            }
            o[u"refs"] = refs;
            o[u"segments"] = int(std::count_if(h.layoutSegments.begin(), h.layoutSegments.end(), [&](const LayoutSegment &x) {
                return x.nodeA == nodes.front().id || x.nodeB == nodes.front().id;
            }));
        }
    } else if (s.connectors.size() == 1 && total == 1) {
        if (const Connector *c = model->find<Connector>(*s.connectors.begin()))
            give(u"connector"_s, {connectorData(document, *c)});
    } else if (s.splices.size() == 1 && total == 1) {
        if (const Splice *splice = model->find<Splice>(*s.splices.begin())) {
            give(u"splice"_s, {toJson(*splice)});
            bool ok = true;
            o[u"coveringNote"] = coveringNote(h, model->library(), *splice, &ok);
            o[u"coveringOk"] = ok;
            o[u"points"] = pointsData(h, SpliceRef{splice->id});
        }
    } else if (s.freeEnds.size() == 1 && total == 1) {
        if (const FreeEnd *f = model->find<FreeEnd>(*s.freeEnds.begin())) {
            give(u"freeEnd"_s, {freeEndData(document, *f)});
            o[u"points"] = pointsData(h, FreeEndRef{f->id});
        }
    } else if (!s.wires.isEmpty() && total == s.wires.size()) {
        const std::vector<Wire> wires = selected<Wire>(model, s.wires);
        if (!wires.empty()) {
            give(u"wire"_s, toJsonArray(wires));
            o[u"summary"] = wiresSummary(document, wires);
            QJsonArray cables;
            for (const Cable &c : h.cables) {
                if (std::any_of(wires.begin(), wires.end(), [&](const Wire &w) { return c.contains(w.id); }))
                    cables.append(QJsonObject{{u"kind"_s, u"cable"_s}, {u"id"_s, c.id}, {u"text"_s, c.label.isEmpty() ? Tr::tr("Unnamed cable") : c.label}});
            }
            o[u"cables"] = cables;
        }
    }
    if (s.notes.size() == 1 && total == 0 && s.cables.isEmpty()) {
        if (const Note *note = model->find<Note>(*s.notes.begin()))
            give(u"note"_s, {QJsonObject{{u"id"_s, note->id}, {u"text"_s, note->text}, {u"flag"_s, note->flag}, {u"layout"_s, note->canvas == NoteCanvas::Layout}}});
    }
    o[u"basis"] = QJsonObject{{kWirePlace, model->harness().settings.extra[kWirePlace]}, {kWireBundle, model->harness().settings.extra[kWireBundle]},
                              {kInsulation, model->harness().settings.extra[kInsulation]}}; // of the sizes it advises
    if (!o.contains(u"kind")) {
        o[u"kind"] = u"mixed"_s;
        o[u"count"] = int(total + s.cables.size() + s.notes.size());
        // The plugs of one module: shown as the one thing they are.
        QJsonArray plugs;
        QSet<QString> copies;
        QString name;
        for (const Connector &c : model->harness().connectors) {
            if (!s.connectors.contains(c.id))
                continue;
            const QJsonObject block = c.extra[u"block"].toObject();
            copies.insert(block[u"copy"].toString());
            name = block[u"name"].toString();
            int wired = 0;
            for (const Pin &pin : c.pins)
                wired += !wiresOnPins(model->harness(), c.id, {pin.id}).empty();
            plugs.append(QJsonObject{{u"id"_s, c.id}, {u"label"_s, c.label}, {u"pins"_s, int(c.pins.size())}, {u"wired"_s, wired}});
        }
        if (copies.size() == 1 && !copies.contains(QString()) && plugs.size() > 1 && plugs.size() == total + s.cables.size() + s.notes.size())
            o[u"device"] = QJsonObject{{u"name"_s, name}, {u"plugs"_s, plugs}};
    }
    return o;
}

// Everything the page's spreadsheet shows.
QJsonObject tableData(Document *document)
{
    const Harness &h = document->model()->harness();
    const calc::LayoutGraph graph(h);
    const auto end = [](const WireEnd &e) {
        if (const auto *pin = std::get_if<PinRef>(&e))
            return QJsonArray{pin->connectorId, pin->pinId};
        if (const auto *splice = std::get_if<SpliceRef>(&e))
            return QJsonArray{splice->spliceId};
        return QJsonArray{std::get<FreeEndRef>(e).freeEndId};
    };
    QHash<QString, QString> cables;
    for (const Cable &c : h.cables) {
        for (const QString &id : c.wireIds)
            cables[id] = cables.contains(id) ? cables[id] + u", "_s + c.label : c.label;
    }
    QJsonArray wires;
    for (const Wire &w : h.wires) {
        const calc::WireLength length = calc::wireLength(h, graph, w);
        wires.append(QJsonObject{{u"id"_s, w.id}, {u"circuit"_s, w.circuitId}, {u"name"_s, w.name}, {u"a"_s, end(w.endA)}, {u"b"_s, end(w.endB)},
                                 {u"base"_s, w.baseColor}, {u"stripe"_s, w.stripeColor}, {u"size"_s, sizeText(w.gauge)},
                                 {u"length"_s, length.isKnown() ? formatLength(length.cutMm, h.info.units) : QString()}, {u"byHand"_s, w.lengthOverrideMm.has_value()},
                                 {u"cable"_s, cables.value(w.id)}, {u"factory"_s, w.factory}, {u"supplied"_s, w.premade.isSet()}});
    }
    QJsonArray connectors;
    for (const Connector &c : h.connectors) {
        QJsonArray pins;
        for (const Pin &p : c.pins)
            pins.append(QJsonObject{{u"id"_s, p.id}, {u"label"_s, p.label}, {u"circuitText"_s, p.circuitText}, {u"terminalPartNumber"_s, p.terminalPartNumber},
                                    {u"sealPartNumber"_s, p.sealPartNumber}, {u"plugPartNumber"_s, p.plugPartNumber}, {u"notes"_s, p.notes}});
        connectors.append(QJsonObject{{u"id"_s, c.id}, {u"label"_s, c.label}, {u"factoryCode"_s, c.extra[u"factoryCode"].toString()}, {u"partNumber"_s, c.partNumber},
                                      {u"manufacturer"_s, c.manufacturer}, {u"description"_s, c.description}, {u"notes"_s, c.notes}, {u"pins"_s, pins}});
    }
    QJsonArray splices, freeEnds;
    for (const Splice &s : h.splices)
        splices.append(QJsonObject{{u"id"_s, s.id}, {u"label"_s, s.label}});
    for (const FreeEnd &f : h.freeEnds)
        freeEnds.append(QJsonObject{{u"id"_s, f.id}, {u"label"_s, f.label}});
    return {{u"units"_s, unitsSymbol(h.info.units)}, {u"wires"_s, wires}, {u"connectors"_s, connectors}, {u"splices"_s, splices}, {u"freeEnds"_s, freeEnds}};
}

QJsonObject partsData(Document *document)
{
    const HarnessModel *model = document->model();
    const Harness &h = model->harness();
    const Units units = h.info.units;
    const bom::Bom b = bom::buildBom(h, model->library());
    auto length = [&](double mm) { return formatLength(mm, units); };

    QJsonArray cut;
    for (const bom::CutLine &c : bom::cutListInCuttingOrder(b.cutList)) {
        QJsonObject o{{u"id"_s, c.wireId}, {u"circuit"_s, c.circuitId}, {u"name"_s, c.name}, {u"endA"_s, c.endA},
                      {u"endB"_s, c.endB}, {u"base"_s, c.baseColor}, {u"stripe"_s, c.stripeColor},
                      {u"gauge"_s, sizeText(c.gauge)}, {u"type"_s, c.wireTypeName}, {u"cable"_s, bom::cutLineCableText(c)},
                      {u"notes"_s, QJsonArray::fromStringList(c.pinNotes)}, {u"manual"_s, c.overridden}};
        if (c.cutMm) {
            o[u"mm"] = *c.cutMm;
            o[u"length"] = length(*c.cutMm);
        } else {
            o[u"missing"] = c.segmentWithoutLength ? Tr::tr("A branch on its route has no length yet")
                                                   : Tr::tr("Not connected through the layout yet");
        }
        if (const CutMark *mark = model->cutMark(c.wireId)) {
            o[u"done"] = true;
            // Compared to a hundredth of a millimetre: lengths are stored as typed.
            if (mark->cutMm.has_value() != c.cutMm.has_value() || (c.cutMm && std::abs(*c.cutMm - *mark->cutMm) > 0.01))
                o[u"was"] = mark->cutMm ? length(*mark->cutMm) : Tr::tr("no length");
        }
        cut.append(o);
    }
    QJsonArray wires;
    double wireMm = 0;
    for (const bom::WireLine &w : b.wires) {
        wireMm += w.lengthWithWasteMm;
        wires.append(QJsonObject{{u"base"_s, w.baseColor}, {u"stripe"_s, w.stripeColor}, {u"gauge"_s, sizeText(w.gauge)},
                                 {u"type"_s, w.wireTypeName}, {u"pieces"_s, w.pieces}, {u"unknown"_s, w.piecesWithoutLength},
                                 {u"mm"_s, w.lengthWithWasteMm}, {u"length"_s, length(w.lengthMm)},
                                 {u"buy"_s, length(w.lengthWithWasteMm)}});
    }
    QJsonArray supplied;
    for (const bom::SuppliedLine &s : b.supplied)
        supplied.append(QJsonObject{{u"id"_s, s.wireId}, {u"circuit"_s, s.circuitId}, {u"name"_s, s.name}, {u"endA"_s, s.endA},
                                    {u"endB"_s, s.endB}, {u"base"_s, s.baseColor}, {u"stripe"_s, s.stripeColor},
                                    {u"gauge"_s, sizeText(s.gauge)}, {u"part"_s, s.partNumber},
                                    {u"length"_s, s.suppliedMm ? length(*s.suppliedMm) : QString()},
                                    {u"trim"_s, s.trimToMm ? length(*s.trimToMm) : QString()}});
    QJsonArray coverings;
    for (const bom::SpliceCoveringLine &c : b.spliceCoverings)
        coverings.append(QJsonObject{{u"id"_s, c.spliceId}, {u"splice"_s, c.spliceLabel}, {u"kind"_s, bom::coveringKindName(c.kind)},
                                     {u"part"_s, c.part}, {u"ok"_s, c.resolved}, {u"length"_s, length(c.lengthMm)}});
    QJsonArray cables;
    for (const bom::CableLine &c : b.cables)
        cables.append(QJsonObject{{u"kind"_s, bom::cableKindName(c.kind)}, {u"part"_s, c.partNumber}, {u"pieces"_s, c.pieces},
                                  {u"unknown"_s, c.piecesWithoutLength}, {u"length"_s, length(c.lengthMm)},
                                  {u"buy"_s, length(c.lengthWithWasteMm)}, {u"used"_s, c.references.join(u", "_s)}});
    QJsonArray sleeving;
    for (const bom::SleevingLine &s : b.sleeving) {
        QStringList notes;
        if (!s.known)
            notes << (s.sleevingId.isEmpty() ? Tr::tr("No heat shrink in the parts library fits") : Tr::tr("Not in the parts library"));
        if (!s.splices.isEmpty())
            notes << Tr::tr("Includes splices %1").arg(s.splices.join(u", "_s));
        if (!s.manualCuts.empty())
            notes << Tr::tr("Includes lengths typed in by hand");
        sleeving.append(QJsonObject{{u"family"_s, s.family}, {u"size"_s, s.sizeLabel}, {u"ok"_s, s.known}, {u"pieces"_s, s.pieces},
                                    {u"length"_s, length(s.lengthMm)}, {u"buy"_s, length(s.lengthWithWasteMm)},
                                    {u"note"_s, notes.join(u". "_s)}});
    }
    QJsonArray parts;
    int partCount = 0;
    for (const bom::PartLine &p : b.parts) {
        partCount += p.quantity;
        parts.append(QJsonObject{{u"category"_s, categoryName(p.category)}, {u"part"_s, p.partNumber},
                                 {u"description"_s, p.description}, {u"quantity"_s, p.quantity},
                                 {u"used"_s, QJsonArray::fromStringList(p.references)}});
    }
    QJsonArray extras;
    for (const BomExtra &e : b.extras)
        extras.append(QJsonObject{{u"id"_s, e.id}, {u"partNumber"_s, e.partNumber}, {u"description"_s, e.description},
                                  {u"quantity"_s, e.quantity}, {u"unit"_s, e.unit}, {u"notes"_s, e.notes}});
    return {{u"cut"_s, cut}, {u"wires"_s, wires}, {u"supplied"_s, supplied}, {u"coverings"_s, coverings},
            {u"cables"_s, cables}, {u"sleeving"_s, sleeving}, {u"parts"_s, parts}, {u"extras"_s, extras},
            {u"flagged"_s, b.flaggedCount()}, {u"partCount"_s, partCount}, {u"wireTotal"_s, length(wireMm)},
            {u"csv"_s, bom::bomToCsv(b, units)}, {u"units"_s, unitsSymbol(units)}};
}

QJsonObject partsOfFile(Document *open, const QByteArray &file)
{
    QTemporaryFile copy;
    if (!copy.open() || copy.write(file) != file.size())
        return {{u"error"_s, copy.errorString()}};
    copy.close();
    Document other;
    other.model()->setUserLibrary(open->model()->userLibrary());
    QString error;
    if (!other.open(copy.fileName(), &error))
        return {{u"error"_s, error}};
    return partsData(&other);
}

QJsonArray choices(Document *document, const QJsonObject &request)
{
    const HarnessModel *model = document->model();
    const Harness &h = model->harness();
    const Library &library = model->library();
    const QString what = request[u"what"].toString();
    const Connector *c = model->find<Connector>(request[u"id"].toString());
    QJsonArray list;
    auto add = [&](const QString &value, QStringList details, bool best = false, bool approximate = false, QJsonObject more = {}) {
        if (approximate)
            details << Tr::tr("approximate");
        details.removeAll(QString());
        more.insert(u"value"_s, value);
        more.insert(u"detail"_s, details.join(u", "_s));
        more.insert(u"best"_s, best);
        list.append(more);
    };
    if (what == "housings"_L1) {
        for (const ConnectorPart &p : library.connectorParts) { // the rest is what web/newmodule.js makes a plug from
            add(p.partNumber, {p.family, p.description}, false, p.approximate,
                {{u"labels"_s, QJsonArray::fromStringList(p.cavityLabels)}, {u"maker"_s, p.manufacturer},
                 {u"gender"_s, p.gender == Gender::Male ? u"male"_s : p.gender == Gender::Female ? u"female"_s : u"none"_s}});
        }
    } else if (what == "boots"_L1 && c) {
        for (const bool made : {true, false}) {
            for (const BootPart &p : library.bootParts) {
                const bool fits = !c->partNumber.isEmpty() && p.connectors.contains(c->partNumber.trimmed());
                if (fits == made)
                    add(p.partNumber, {p.family, p.description, fits ? Tr::tr("made for this housing") : QString()}, fits, p.approximate);
            }
        }
    } else if (what == "wired"_L1 && c) {
        const int row = request[u"row"].toInt();
        const WireEnd self = row >= 0 && row < int(c->pins.size()) ? WireEnd(PinRef{c->id, c->pins[size_t(row)].id}) : WireEnd(SpliceRef{});
        for (const WireEndChoice &choice : wireEndChoices(h)) {
            if (choice.end != self)
                add(choice.text, {});
        }
    } else if (what == "pinParts"_L1 && c) {
        const QString field = request[u"field"].toString();
        const int row = request[u"row"].toInt();
        const PinPartKind kind = field == "sealPartNumber"_L1   ? PinPartKind::Seal
                                 : field == "plugPartNumber"_L1 ? PinPartKind::Plug
                                                                : PinPartKind::Terminal;
        const ConnectorPart *housing = library.connectorPart(c->partNumber);
        const QString size = housing && row >= 0 && row < int(c->pins.size()) ? housing->cavitySizeFor(c->pins[size_t(row)].label, row)
                                                                              : QString();
        for (const PartChoice &p : pinPartChoices(library, c->partNumber, kind, size))
            add(p.partNumber, {p.part ? p.part->description : QString(), p.madeForHousing ? Tr::tr("made for this housing") : QString()},
                p.madeForHousing, p.part && p.part->approximate);
    } else if (what == "functions"_L1) {
        // Every name in use on a wire or pin, for the page's own suggestions.
        QSet<QString> seen;
        const auto once = [&](const QString &text) {
            if (!text.trimmed().isEmpty() && !seen.contains(text)) {
                seen.insert(text);
                add(text, {});
            }
        };
        for (const Wire &w : h.wires)
            once(w.name);
        for (const Connector &c : h.connectors) {
            for (const Pin &p : c.pins)
                once(p.circuitText);
        }
    } else if (what == "circuits"_L1) {
        for (const QString &text : preferences::circuitSuggestionsFor(h))
            add(text, {});
    } else if (what == "sleeving"_L1) {
        const bool shrinkOnly = request[u"shrink"].toBool();
        for (const Sleeving &s : library.sleevings) {
            if (!shrinkOnly || s.kind == SleevingKind::HeatShrink)
                list.append(QJsonObject{{u"value"_s, s.id}, {u"family"_s, s.family},
                                        {u"text"_s, Tr::tr("%1, %2 inside").arg(s.sizeLabel, formatLength(s.innerDiameterMm, h.info.units))}});
        }
    }
    return list;
}

static QJsonObject doEdit(Document *document, SelectionModel *selection, const QJsonObject &change);

QJsonObject edit(Document *document, SelectionModel *selection, const QJsonObject &change)
{
    // What can change how tall a plug is, or take one away.
    static const QSet<QString> kTouching{u"set"_s, u"pins"_s, u"pinCount"_s, u"component"_s, u"table"_s, u"takeOut"_s, u"schematic.display"_s, u"schematic.showPins"_s, u"schematic.delete"_s};
    if (!kTouching.contains(change[u"op"].toString()))
        return doEdit(document, selection, change);
    return keepDevices(document, selection, [&] { return doEdit(document, selection, change); });
}

static QJsonObject doEdit(Document *document, SelectionModel *selection, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    const QString op = change[u"op"].toString();
    const QString kind = change[u"kind"].toString();
    const QString id = change[u"id"].toString();
    const bool sure = change[u"sure"].toBool();
    if (op.startsWith("layout."_L1))
        return layoutEdit(document, selection, change);
    if (op.startsWith("schematic."_L1))
        return schematicEdit(document, selection, change);
    if (op == "set"_L1) {
        if (kind == "harness"_L1)
            return changeHarness(document, change);
        if (kind == "connector"_L1) {
            // A housing the library knows fills in the rest.
            const QJsonArray ids = change[u"ids"].toArray();
            const Connector *c = ids.size() == 1 ? model->find<Connector>(ids.first().toString()) : nullptr;
            const QString part = change[u"set"].toObject()[u"partNumber"].toString().trimmed();
            if (c && !part.isEmpty() && part != c->partNumber.trimmed()) {
                if (const ConnectorPart *housing = model->library().connectorPart(part))
                    return useHousing(document, Connector(*c), ConnectorPart(*housing), sure);
            }
            return changeItems<Connector>(document, change, Tr::tr("Edit connector"));
        }
        if (kind == "wire"_L1)
            return changeItems<Wire>(document, change, Tr::tr("Edit wire"));
        if (kind == "splice"_L1)
            return changeItems<Splice>(document, change, Tr::tr("Edit splice"));
        if (kind == "freeEnd"_L1)
            return changeItems<FreeEnd>(document, change, Tr::tr("Edit free end"));
        if (kind == "cable"_L1)
            return changeItems<Cable>(document, change, Tr::tr("Edit cable"));
        if (kind == "segment"_L1)
            return changeItems<LayoutSegment>(document, change, Tr::tr("Edit branch"));
        if (kind == "accessory"_L1)
            return changeItems<LayoutAccessory>(document, change, Tr::tr("Edit label or tie"));
        if (kind == "extra"_L1)
            return changeItems<BomExtra>(document, change, Tr::tr("Edit BOM item"));
    } else if (op == "nameWires"_L1) {
        if (auto command = nameWiresCommand(model, change[u"wires"].toArray()))
            document->undoStack()->push(command.release());
    } else if (op == "table"_L1) {
        return changeTable(document, selection, change);
    } else if (op == "pins"_L1) {
        return changePins(document, change);
    } else if (op == "sizeWires"_L1) { // {"ids"}: each that is too thin, or has no size yet, as thick as it should be
        const QHash<QString, SizeAdvice> sizes = sizeAdvice(model->harness());
        std::vector<Wire> updated;
        for (const QJsonValue &one : change[u"ids"].toArray()) {
            const Wire *w = model->find<Wire>(one.toString());
            const auto advice = w ? sizes.constFind(w->id) : sizes.cend();
            if (advice == sizes.cend() || !advice->use || (copperAreaMm2(w->gauge) > 0 && advice->reason == SizeAdvice::Reason::None))
                continue;
            updated.push_back(*w);
            updated.back().gauge = *advice->use;
        }
        if (!updated.empty())
            document->undoStack()->push(updateWires(model, updated, Tr::tr("Set wire sizes")).release());
    } else if (op == "component"_L1) { // {"id", "set": {"amps", "size", "partNumber"}, "pins": 4 or 5 of a relay}
        const Connector *c = model->find<Connector>(id);
        if (!c || componentOf(*c).type == Component::Type::None)
            return {};
        Connector updated = *c;
        QJsonObject part = c->extra[kComponent].toObject();
        const QJsonObject values = change[u"set"].toObject();
        for (auto it = values.begin(); it != values.end(); ++it)
            part[it.key()] = it.value();
        updated.extra[kComponent] = part;
        const int count = change[u"pins"].toInt();
        if ((count == 4 || count == 5) && componentOf(*c).type == Component::Type::Relay && size_t(count) != c->pins.size()) {
            updated.pins = resizedPins(c->pins, count);
            if (count == 5)
                updated.pins.back().label = u"87a"_s;
            const std::vector<QString> lost = wiresLostByPinChange(model->harness(), *c, updated.pins);
            if (!lost.empty() && !sure)
                return askAbout(model->harness(), lost);
        }
        UndoBatch batch(document->undoStack(), Tr::tr("Edit %1").arg(c->label));
        const std::vector<Pin> pins = updated.pins;
        updated.pins = c->pins;
        if (updated != *c)
            batch.push(std::make_unique<UpdateEntityCommand<Connector>>(model, updated, QString()));
        if (pins != updated.pins)
            batch.push(setConnectorPins(model, id, pins, QString()));
    } else if (op == "pinCount"_L1) {
        const Connector *c = model->find<Connector>(id);
        if (!c)
            return {};
        std::vector<Pin> pins = resizedPins(c->pins, std::clamp(change[u"count"].toInt(), kMinPins, kMaxPins));
        const std::vector<QString> lost = wiresLostByPinChange(model->harness(), *c, pins);
        if (!lost.empty() && !sure)
            return askAbout(model->harness(), lost);
        if (pins != c->pins)
            document->undoStack()->push(setConnectorPins(model, id, std::move(pins), Tr::tr("Change pin count")).release());
    } else if (op == "nodeRef"_L1) {
        const LayoutNode *current = model->find<LayoutNode>(id);
        if (!current)
            return {};
        LayoutNode updated = *current;
        updated.refId = change[u"ref"].toString();
        updated.type = LayoutNodeType::Branch;
        for (const LayoutRef &ref : layoutRefs(model->harness())) {
            if (ref.refId == updated.refId)
                updated.type = ref.nodeType;
        }
        if (updated.type == LayoutNodeType::Branch || updated.type == LayoutNodeType::Connector)
            updated.sharedRefIds.clear(); // only splice and free end points share their point
        if (updated != *current)
            document->undoStack()->push(new UpdateEntityCommand<LayoutNode>(model, updated, Tr::tr("Edit layout point")));
    } else if (op == "cut"_L1) {
        std::optional<CutMark> mark;
        if (change[u"on"].toBool()) {
            const Wire *w = model->find<Wire>(id);
            if (!w)
                return {};
            const calc::WireLength length = calc::wireLength(model->harness(), calc::LayoutGraph(model->harness()), *w);
            mark = CutMark{id, length.isKnown() ? std::optional(length.cutMm) : std::nullopt};
        }
        model->setCutMark(id, mark);
    } else if (op == "clearCuts"_L1) {
        model->clearCutMarks();
    } else if (op == "addExtra"_L1) {
        document->undoStack()->push(new AddEntityCommand<BomExtra>(
            model, BomExtra{newId(), {}, change[u"description"].toString(), 1.0, u"ea"_s, {}, {}}, {}, Tr::tr("Add BOM item")));
    } else if (op == "removeExtra"_L1) {
        if (model->find<BomExtra>(id))
            document->undoStack()->push(new RemoveEntityCommand<BomExtra>(model, id, Tr::tr("Remove BOM item")));
    } else if (op == "undo"_L1) {
        document->undoStack()->undo();
    } else if (op == "redo"_L1) {
        document->undoStack()->redo();
    } else if (op == "makeCable"_L1) {
        return groupWires(document, selection, change);
    } else if (op == "updateBlock"_L1) {
        return updateBlock(document, change);
    } else if (op == "takeOut"_L1) { // from every sheet, with the wires on them
        const auto ids = [&](const QString &list) {
            QSet<QString> set;
            for (const QJsonValue &v : change[list].toArray())
                set.insert(v.toString());
            return set;
        };
        document->undoStack()->push(removeItems(model, ids(u"connectors"_s), ids(u"splices"_s), ids(u"freeEnds"_s), {}, {}, {}).release());
    } else if (op == "join"_L1) {
        return joinEnds(document, selection, change);
    } else if (op == "ungroup"_L1) { // the wires stay
        document->undoStack()->push(removeItems(model, {}, {}, {}, {}, {}, {id}).release());
    } else if (op == "shield"_L1) {
        const Cable *cable = model->find<Cable>(id);
        if (cable && cable->shielded())
            document->undoStack()->push(removeShieldWire(model, id).release());
        else if (cable && addShield(document, id)) {
            Selection s;
            s.cables.insert(id);
            selection->setSelection(s);
        }
    } else if (op == "select"_L1) {
        Selection s;
        if (kind == "wire"_L1)
            s.wires.insert(id);
        else if (kind == "connector"_L1)
            s.connectors.insert(id);
        else if (kind == "splice"_L1)
            s.splices.insert(id);
        else if (kind == "freeEnd"_L1)
            s.freeEnds.insert(id);
        else if (kind == "cable"_L1)
            s.cables.insert(id);
        selection->setSelection(s);
    } else {
        return failed(Tr::tr("Unknown change \"%1\".").arg(op));
    }
    return {};
}

// Asks before wires go that the person did not pick themselves.
QJsonObject askAbout(const Harness &h, const std::vector<QString> &wireIds)
{
    QStringList lines;
    for (const Wire &w : h.wires) {
        if (std::find(wireIds.begin(), wireIds.end(), w.id) != wireIds.end() && lines.size() < 12)
            lines << describeWire(h, w);
    }
    if (int(wireIds.size()) > lines.size())
        lines << Tr::tr("and %n more", nullptr, int(wireIds.size()) - int(lines.size()));
    return {{u"ask"_s, Tr::tr("This deletes %n wire(s):", nullptr, int(wireIds.size())) + u'\n' + lines.join(u'\n')}};
}

} // namespace tbh::app::web
