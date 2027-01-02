// SPDX-License-Identifier: GPL-3.0-or-later
#include "ui/WebSchematic.h"

#include "Document.h"
#include "PartWarnings.h"
#include "Preferences.h"
#include "SelectionModel.h"
#include "calc/Highlight.h"
#include "calc/WireLength.h"
#include "commands/EditOps.h"
#include "commands/UndoBatch.h"
#include "model/Components.h"
#include "model/Queries.h"
#include "schematic/Devices.h"
#include "schematic/SchematicScene.h"
#include "schematic/SchematicView.h"
#include "schematic/WireLanes.h"
#include "ui/ConnectorEdits.h"
#include "ui/Format.h"
#include "ui/NoteItem.h"
#include "ui/WebData.h"

#include <QCoreApplication>
#include <QGraphicsPathItem>
#include <QJsonArray>
#include <QSettings>
#include <QUndoStack>

#include <algorithm>
#include <climits>
#include <cmath>

using namespace Qt::StringLiterals;

namespace tbh::app {

// Friend of SchematicView: does from the page what the mouse does there.
class WebSchematic
{
    Q_DECLARE_TR_FUNCTIONS(WebSchematic)

public:
    WebSchematic(Document *document, SelectionModel *selection, SchematicView *view)
        : m_document(document)
        , m_model(document->model())
        , m_selection(selection)
        , m_view(view)
        , m_scene(view->schematicScene())
    {
    }
    QJsonObject data() const;
    QJsonObject edit(const QJsonObject &change);
    bool restack(const std::vector<Device> &before);
    std::vector<Device> together() const { return devices(*m_scene); }
    void stackSelected();

private:
    QJsonObject where() const;
    QJsonObject wireShapes() const;
    QJsonObject cableShapes() const;
    QJsonObject connectorData(const ConnectorItem *item, const calc::HighlightSet *related) const;

    void drag(const QPointF &by);
    bool begin(const QJsonObject &from, const QPointF &at);
    QJsonObject aim(const QJsonObject &from, const QPointF &at);
    void connect(const QJsonObject &from, const QPointF &at);
    QJsonObject add(const QJsonObject &change);
    QJsonObject cut(const QString &id, const QJsonObject &change);
    QJsonObject remove(bool sure);
    QJsonObject sheets(const QString &op, const QJsonObject &change);
    void arrange();
    bool putTogether(const std::vector<Device> &devices, const QString &text);
    void apart(const QStringList &plugs);

    Document *m_document;
    HarnessModel *m_model;
    SelectionModel *m_selection;
    SchematicView *m_view;
    SchematicScene *m_scene;
};

namespace {

QJsonObject failed(const QString &text) { return {{u"error"_s, text}}; }
QPointF pointOf(const QJsonValue &v) { return {v[0].toDouble(), v[1].toDouble()}; }
double tidy(double v) { return std::round(v * 100) / 100; }
QJsonArray listOf(const QPointF &p) { return {tidy(p.x()), tidy(p.y())}; }
QJsonArray listOf(const QRectF &r) { return {tidy(r.x()), tidy(r.y()), tidy(r.width()), tidy(r.height())}; }
QSet<QString> setOf(const QJsonValue &v)
{
    QSet<QString> ids;
    for (const QJsonValue &id : v.toArray())
        ids.insert(id.toString());
    return ids;
}
QJsonArray arrayOf(const QSet<QString> &ids)
{
    QJsonArray array;
    for (const QString &id : ids)
        array.append(id);
    return array;
}
// [0, x, y] moves, [1, x, y] draws a line, [2, x, y, x, y, x, y] a curve; one after the other.
QJsonArray listOf(const QPainterPath &path)
{
    QJsonArray list;
    const auto put = [&](const QPainterPath::Element &e) {
        list.append(tidy(e.x));
        list.append(tidy(e.y));
    };
    for (int i = 0; i < path.elementCount(); ++i) {
        const QPainterPath::Element e = path.elementAt(i);
        list.append(e.isMoveTo() ? 0 : e.isLineTo() ? 1 : 2);
        put(e);
        if (e.isCurveTo()) {
            put(path.elementAt(i + 1));
            put(path.elementAt(i + 2));
            i += 2;
        }
    }
    return list;
}
QString kindName(FreeEndKind kind)
{
    switch (kind) {
    case FreeEndKind::FlyingLead: return u"flyingLead"_s;
    case FreeEndKind::Eyelet: return u"eyelet"_s;
    case FreeEndKind::RingTerminal: return u"ring"_s;
    case FreeEndKind::Bare: return u"bare"_s;
    case FreeEndKind::Cut: return u"cut"_s;
    }
    return {};
}
QString symbolName(SchematicSymbol symbol)
{
    switch (symbol) {
    case SchematicSymbol::None: return {};
    case SchematicSymbol::Ground: return u"ground"_s;
    case SchematicSymbol::ChassisGround: return u"chassis"_s;
    case SchematicSymbol::Power: return u"power"_s;
    }
    return {};
}
QString styleName(SchematicRouteStyle style)
{
    return style == SchematicRouteStyle::Square ? u"square"_s : style == SchematicRouteStyle::Angle45 ? u"angle"_s : u"direct"_s;
}
WireLead leadOf(const QJsonValue &v)
{
    return v.toString() == "left"_L1 ? WireLead::Left : v.toString() == "right"_L1 ? WireLead::Right : WireLead::Auto;
}
QJsonValue connectionsOf(const PlacedItem *item)
{
    for (const QGraphicsItem *child : item->childItems()) {
        if (child->type() != ConnectionListItemType)
            continue;
        const auto *list = static_cast<const ConnectionListItem *>(child);
        if (!list->lines().isEmpty())
            return QJsonObject{{u"lines"_s, QJsonArray::fromStringList(list->lines())}, {u"at"_s, listOf(list->boundingRect().topLeft())}};
    }
    return {};
}

} // namespace

// ---- what is drawn -------------------------------------------------------------------

QJsonObject WebSchematic::wireShapes() const
{
    QJsonObject wires;
    for (const Wire &w : m_model->harness().wires) {
        const WireItem *item = m_scene->wireItem(w.id);
        if (!item || !item->isVisible())
            continue;
        QJsonObject o{{u"path"_s, listOf(item->path())}};
        const auto end = [&](bool endB) {
            const Anchor &a = endB ? item->anchorB() : item->anchorA();
            return QJsonArray{tidy(a.point.x()), tidy(a.point.y()), a.direction};
        };
        if (item->isOffSheet()) {
            const bool aHere = m_scene->isEndOnCurrentSheet(w, false);
            o[aHere ? u"a" : u"b"] = end(false); // the one end drawn is always its first
            o[u"tag"] = QJsonObject{{u"text"_s, item->tag()}, {u"box"_s, listOf(item->tagRect())}};
        } else {
            o[u"a"] = end(false);
            o[u"b"] = end(true);
            if (item->legsWithRunAt(item->runX()))
                o[u"run"] = tidy(item->runX());
        }
        if (item->leadsOnly() > 0)
            o[u"leads"] = item->leadsOnly();
        if (item->isBlocked())
            o[u"blocked"] = true;
        wires[w.id] = o;
    }
    return wires;
}

QJsonObject WebSchematic::cableShapes() const
{
    QJsonObject cables;
    for (const Cable &c : m_model->harness().cables) {
        const CableItem *item = m_scene->cableItem(c.id);
        if (!item || !item->isVisible() || (!item->bundle() && item->tags().empty()))
            continue;
        QJsonObject o;
        if (const auto &b = item->bundle()) {
            QJsonArray lanes;
            for (size_t i = 0; i < b->lanes.size(); ++i) {
                const TwistStrand &strand = b->strands[i];
                QJsonArray points; // x, y, in front: one after the other
                for (size_t p = 0; p < strand.points.size(); ++p) {
                    points.append(tidy(strand.points[p].x()));
                    points.append(tidy(strand.points[p].y()));
                    points.append(strand.front[p] ? 1 : 0);
                }
                lanes.append(QJsonObject{{u"wire"_s, b->lanes[i].wireId}, {u"points"_s, points}});
            }
            QJsonArray labels;
            for (const QRectF &r : item->labelRects())
                labels.append(listOf(r));
            o[u"path"] = listOf(b->path);
            o[u"lanes"] = lanes;
            o[u"radius"] = b->radius;
            o[u"labels"] = labels;
        }
        QJsonArray tags;
        for (const QPointF &p : item->tags())
            tags.append(listOf(p));
        o[u"tags"] = tags;
        cables[c.id] = o;
    }
    return cables;
}

QJsonObject WebSchematic::where() const
{
    const Harness &h = m_model->harness();
    QJsonObject at;
    const auto put = [&](const QString &id, const QGraphicsItem *item) {
        if (item && item->isVisible())
            at[id] = listOf(item->pos());
    };
    for (const Connector &c : h.connectors)
        put(c.id, m_scene->connectorItem(c.id));
    for (const Splice &s : h.splices)
        put(s.id, m_scene->spliceItem(s.id));
    for (const FreeEnd &f : h.freeEnds)
        put(f.id, m_scene->freeEndItem(f.id));
    for (const Note &n : h.notes)
        put(n.id, m_scene->noteItem(n.id));
    return {{u"at"_s, at}, {u"wires"_s, wireShapes()}, {u"cables"_s, cableShapes()}};
}

QJsonObject WebSchematic::connectorData(const ConnectorItem *item, const calc::HighlightSet *related) const
{
    const Harness &h = m_model->harness();
    const Connector &c = *m_model->find<Connector>(item->id());
    QHash<QString, QJsonArray> wired; // pin id -> its wires
    for (const Wire &w : h.wires) {
        for (const WireEnd *end : {&w.endA, &w.endB}) {
            if (const auto *pin = std::get_if<PinRef>(end); pin && pin->connectorId == c.id)
                wired[pin->pinId].append(w.id);
        }
    }
    const PartWarnings *warnings = m_document->partWarnings();
    QJsonArray rows;
    bool trouble = false;
    for (int row = 0; row < int(c.pins.size()); ++row) {
        const Pin &pin = c.pins[size_t(row)];
        const QStringList messages = warnings->pinMessages(c.id, pin.id);
        trouble = trouble || !messages.isEmpty();
        const QRectF rect = item->rowRect(row);
        if (rect.isNull())
            continue;
        QJsonObject o{{u"row"_s, row}, {u"pin"_s, pin.id}, {u"label"_s, pin.label}, {u"text"_s, pin.circuitText},
                      {u"y"_s, rect.center().y()}, {u"wires"_s, wired.value(pin.id)}};
        if (pin.isCavityPlug)
            o[u"plugged"] = true;
        if (!messages.isEmpty())
            o[u"warn"] = messages.join(u'\n');
        if (related && !related->pins.contains(calc::pinKey(c.id, pin.id)))
            o[u"dim"] = true;
        rows.append(o);
    }
    const QRectF body = item->bodyRect();
    QJsonObject o{{u"id"_s, c.id}, {u"label"_s, c.label}, {u"part"_s, c.partNumber}, {u"about"_s, c.description},
                  {u"size"_s, QJsonArray{body.width(), body.height()}}, {u"rows"_s, rows}, {u"count"_s, int(c.pins.size())},
                  {u"shown"_s, item->shownRowCount()}, {u"first"_s, item->isScrollMode() ? item->firstVisibleRow() : 0},
                  {u"most"_s, item->maxVisibleRows()}, {u"left"_s, item->hasLeads(false)}, {u"right"_s, item->hasLeads(true)},
                  {u"side"_s, c.schematicPinSide == PinSide::Left ? u"left"_s : c.schematicPinSide == PinSide::Right ? u"right"_s : u"both"_s}};
    if (const Component part = componentOf(c); part.type != Component::Type::None)
        o[u"component"] = QJsonObject{{u"type"_s, part.type == Component::Type::Fuse ? u"fuse"_s : u"relay"_s}, {u"amps"_s, part.amps}, {u"size"_s, part.size},
                                       {u"pins"_s, [&] { QJsonArray rows; for (int i : componentPins(c)) rows.append(i); return rows; }()}};
    if (const QString code = c.extra[u"factoryCode"].toString(); !code.isEmpty())
        o[u"code"] = code;
    if (c.gender != Gender::None)
        o[u"gender"] = c.gender == Gender::Male ? u"male"_s : u"female"_s;
    if (item->isCollapsed())
        o[u"collapsed"] = true;
    if (c.schematicReverseRows)
        o[u"reversed"] = true;
    if (item->isFiltered()) {
        const SchematicPlacement *placement = m_model->placement(c.id);
        const QStringList *shown = placement ? placement->shownPinsOn(m_scene->currentSheet()) : nullptr;
        o[u"only"] = shown ? shownPinsText(c, *shown) : QString();
    }
    if (c.factory)
        o[u"factory"] = true;
    if (trouble)
        o[u"warn"] = true;
    if (related && !related->connectors.contains(c.id))
        o[u"dim"] = true;
    return o;
}

QJsonObject WebSchematic::data() const
{
    const Harness &h = m_model->harness();
    const Selection &s = m_selection->selection();
    std::optional<calc::HighlightSet> related;
    if (QSettings().value(u"view/highlight"_s, true).toBool()
        && (!s.connectors.isEmpty() || !s.splices.isEmpty() || !s.freeEnds.isEmpty() || !s.wires.isEmpty() || !s.layoutNodes.isEmpty()
            || !s.layoutSegments.isEmpty() || !s.cables.isEmpty()))
        related = calc::relatedItems(h, calc::LayoutGraph(h),
                                     {s.connectors, s.pins, s.splices, s.freeEnds, s.wires, s.layoutNodes, s.layoutSegments, s.cables});
    const calc::HighlightSet *lit = related ? &*related : nullptr;
    const auto seen = [](const QGraphicsItem *item) { return item && item->isVisible(); };

    QJsonArray connectors, splices, freeEnds, wires, cables, notes, elsewhere;
    const auto absent = [&](const QString &id, const QString &label, const QString &type) {
        elsewhere.append(QJsonObject{{u"id"_s, id}, {u"label"_s, label}, {u"type"_s, type}});
    };
    for (const Connector &c : h.connectors) {
        const ConnectorItem *item = m_scene->connectorItem(c.id);
        if (seen(item))
            connectors.append(connectorData(item, lit));
        else
            absent(c.id, c.label, u"connector"_s);
    }
    for (const Splice &splice : h.splices) {
        const SpliceItem *item = m_scene->spliceItem(splice.id);
        if (!seen(item)) {
            absent(splice.id, splice.label, u"splice"_s);
            continue;
        }
        QJsonObject o{{u"id"_s, splice.id}, {u"label"_s, splice.label}, {u"symbol"_s, symbolName(splice.symbol)}};
        if (splice.covering.kind != SpliceCoveringKind::None)
            o[u"covered"] = true;
        if (const QJsonValue list = connectionsOf(item); list.isObject())
            o[u"list"] = list;
        if (lit && !lit->splices.contains(splice.id))
            o[u"dim"] = true;
        splices.append(o);
    }
    for (const FreeEnd &f : h.freeEnds) {
        const FreeEndItem *item = m_scene->freeEndItem(f.id);
        if (!seen(item)) {
            absent(f.id, f.label.isEmpty() ? freeEndKindName(f.kind) : f.label, u"freeEnd"_s);
            continue;
        }
        QJsonObject o{{u"id"_s, f.id}, {u"kind"_s, kindName(f.kind)}, {u"label"_s, f.label}, {u"name"_s, freeEndKindName(f.kind)},
                      {u"symbol"_s, symbolName(f.symbol)}};
        if (const QJsonValue list = connectionsOf(item); list.isObject())
            o[u"list"] = list;
        if (const QStringList messages = m_document->partWarnings()->freeEndMessages(f.id); !messages.isEmpty())
            o[u"warn"] = messages.join(u'\n');
        if (lit && !lit->freeEnds.contains(f.id))
            o[u"dim"] = true;
        freeEnds.append(o);
    }
    QSet<QString> shields;
    for (const Cable &c : h.cables) {
        shields.insert(c.shieldWireId);
        if (!seen(m_scene->cableItem(c.id)))
            continue;
        QJsonObject o{{u"id"_s, c.id}, {u"label"_s, c.label}, {u"twisted"_s, c.twisted}, {u"shielded"_s, c.shielded()},
                      {u"bought"_s, c.source == CableSource::Bought}};
        if (lit && !lit->cables.contains(c.id))
            o[u"dim"] = true;
        cables.append(o);
    }
    for (const Wire &w : h.wires) {
        QJsonObject o{{u"id"_s, w.id}, {u"base"_s, w.baseColor}, {u"stripe"_s, w.stripeColor}, {u"name"_s, w.name},
                      {u"circuit"_s, w.circuitId}, {u"gauge"_s, gaugeText(w.gauge)}, {u"style"_s, styleName(w.schematicRouteStyle)}};
        if (!seen(m_scene->wireItem(w.id)))
            o[u"away"] = true; // not drawn here, but a pin here may show its color
        if (w.factory)
            o[u"factory"] = true;
        if (shields.contains(w.id))
            o[u"shield"] = true;
        if (lit && !lit->wires.contains(w.id))
            o[u"dim"] = true;
        wires.append(o);
    }
    for (const Note &n : h.notes) {
        if (n.canvas != NoteCanvas::Schematic || !seen(m_scene->noteItem(n.id)))
            continue;
        QJsonObject o{{u"id"_s, n.id}, {u"text"_s, n.text}};
        if (n.frameSize)
            o[u"frame"] = QJsonArray{n.frameSize->width(), n.frameSize->height()};
        notes.append(o);
    }
    QJsonArray sheets;
    for (int i = 0; i < int(h.schematic.sheets.size()); ++i)
        sheets.append(QJsonObject{{u"id"_s, h.schematic.sheets[size_t(i)].id}, {u"name"_s, sheetDisplayName(h.schematic, i)}});

    QJsonObject o = where();
    o[u"shapes"] = o.take(u"wires");
    o[u"bundles"] = o.take(u"cables");
    QJsonArray boxes, scattered; // modules with several plugs; the second, those that could be put together
    QSet<QString> joined;
    for (const Device &d : together()) {
        boxes.append(QJsonObject{{u"copy"_s, d.copy}, {u"name"_s, d.name}, {u"plugs"_s, QJsonArray::fromStringList(d.plugs)}});
        joined.unite(QSet<QString>(d.plugs.begin(), d.plugs.end()));
    }
    for (const Device &d : scatteredDevices(*m_scene)) {
        if (!std::all_of(d.plugs.begin(), d.plugs.end(), [&](const QString &id) { return joined.contains(id); }))
            scattered.append(QJsonArray::fromStringList(d.plugs));
    }
    const QJsonObject rest{
        {u"next"_s, QJsonObject{{u"base"_s, m_document->wireStyle().baseColor}, {u"stripe"_s, m_document->wireStyle().stripeColor}, {u"gauge"_s, gaugeText(m_document->wireStyle().gauge)}}},
        {u"units"_s, unitsSymbol(h.info.units)}, {u"sheets"_s, sheets}, {u"sheet"_s, m_scene->currentSheet()},
        {u"connectors"_s, connectors}, {u"splices"_s, splices}, {u"freeEnds"_s, freeEnds}, {u"wires"_s, wires},
        {u"cables"_s, cables}, {u"notes"_s, notes}, {u"devices"_s, boxes}, {u"scattered"_s, scattered}, {u"elsewhere"_s, elsewhere}, {u"lit"_s, lit != nullptr},
        {u"picked"_s, QJsonObject{{u"connectors"_s, arrayOf(s.connectors)}, {u"pins"_s, arrayOf(s.pins)}, {u"splices"_s, arrayOf(s.splices)},
                                  {u"freeEnds"_s, arrayOf(s.freeEnds)}, {u"wires"_s, arrayOf(s.wires)}, {u"cables"_s, arrayOf(s.cables)},
                                  {u"notes"_s, arrayOf(s.notes)}}}};
    for (auto it = rest.begin(); it != rest.end(); ++it)
        o[it.key()] = it.value();
    return o;
}

// ---- drawing wires -------------------------------------------------------------------

void WebSchematic::drag(const QPointF &by)
{
    if (m_view->m_pressPositions.empty() && m_view->m_notePressPositions.empty())
        m_view->rememberPressPositions();
    for (const auto &[key, pos] : m_view->m_pressPositions) // the selection and what its outlines hold
        if (PlacedItem *item = m_scene->placedItem(key))
            item->setPos(pos + by);
    for (const auto &[id, pos] : m_view->m_notePressPositions)
        if (NoteItem *item = m_scene->noteItem(id))
            item->setPos(pos + by);
}

// `from`: {"pin": [connector, pin]}, {"splice": id, "lead": "left"} or {"freeEnd": id, ...} for a new
// wire, or {"wire": id, "endB": true} for an end that moves.
bool WebSchematic::begin(const QJsonObject &from, const QPointF &at)
{
    m_view->cancelWire();
    if (from.contains(u"wire")) {
        const QString id = from[u"wire"].toString();
        if (!m_model->find<Wire>(id))
            return false;
        m_view->m_reattachWire = id;
        m_view->m_reattachEndB = from[u"endB"].toBool();
    } else if (from.contains(u"pin")) {
        const PinRef pin{from[u"pin"][0].toString(), from[u"pin"][1].toString()};
        const ConnectorItem *item = m_scene->connectorItem(pin.connectorId);
        if (!item || item->rowOfPin(pin.pinId) < 0)
            return false;
        m_view->beginWire(pin, {});
        m_view->m_groupStarts = m_view->groupStarts(pin);
    } else if (const QString splice = from[u"splice"].toString(); m_model->find<Splice>(splice)) {
        m_view->beginWire(SpliceRef{splice}, {}, leadOf(from[u"lead"]));
    } else if (const QString freeEnd = from[u"freeEnd"].toString(); m_model->find<FreeEnd>(freeEnd)) {
        m_view->beginWire(FreeEndRef{freeEnd}, {}, leadOf(from[u"lead"]));
    } else {
        return false;
    }
    Q_UNUSED(at)
    return true;
}

// Where the wire would run if it were dropped at `at`, and on what.
QJsonObject WebSchematic::aim(const QJsonObject &from, const QPointF &at)
{
    if (!begin(from, at))
        return {};
    const SchematicView::DropTarget target = m_view->targetAt(at);
    QJsonArray paths;
    QJsonObject reply;
    if (!m_view->m_reattachWire.isEmpty()) {
        const Wire *wire = m_model->find<Wire>(m_view->m_reattachWire);
        const Anchor other = m_scene->endAnchor(*wire, !m_view->m_reattachEndB);
        Anchor end{at, 0};
        if (target.connector)
            end = target.connector->pinAnchor(target.row, other.point);
        else if (target.splice)
            end = target.splice->anchor(target.lead);
        else if (target.freeEnd)
            end = target.freeEnd->anchor(other.point, target.lead);
        paths.append(listOf(WireItem::routePath(other, end)));
    } else if (!m_view->m_groupStarts.empty()) {
        const SchematicView::GroupDrop drop = m_view->groupDrop(at);
        for (size_t k = 0; k < m_view->m_groupStarts.size(); ++k) {
            const Anchor end = drop.anchors.empty() ? Anchor{at, 0} : drop.anchors[k];
            paths.append(listOf(WireItem::routePath(m_view->pinStartAnchor(m_view->m_groupStarts[k], end.point), end)));
        }
        if (!drop.why.isEmpty())
            reply[u"why"] = drop.why;
    } else {
        Anchor end{at, 0};
        if (target.connector)
            end = target.connector->pinAnchor(target.row, m_view->startAnchor(at).point);
        else if (target.splice)
            end = target.splice->anchor(target.lead);
        else if (target.freeEnd)
            end = target.freeEnd->anchor(m_view->startAnchor(at).point, target.lead);
        paths.append(listOf(WireItem::routePath(m_view->startAnchor(end.point), end)));
    }
    if (target.connector)
        reply[u"onto"] = QJsonObject{{u"id"_s, target.connector->id()}, {u"row"_s, target.row}};
    else if (target.splice || target.freeEnd)
        reply[u"onto"] = QJsonObject{{u"id"_s, target.splice ? target.splice->id() : target.freeEnd->id()}};
    if (target.end)
        reply[u"name"] = describeWireEnd(m_model->harness(), *target.end);
    reply[u"paths"] = paths;
    m_view->cancelWire();
    return reply;
}

void WebSchematic::connect(const QJsonObject &from, const QPointF &at)
{
    if (!begin(from, at))
        return;
    if (!m_view->m_reattachWire.isEmpty())
        m_view->finishReattach(at);
    else
        m_view->finishWire(at);
}

// ---- adding, cutting, deleting -------------------------------------------------------

QJsonObject WebSchematic::add(const QJsonObject &change)
{
    const QString kind = change[u"kind"].toString();
    const QPointF at = SchematicScene::snapped(pointOf(change[u"at"]));
    SchematicPlacement placement;
    placement.position = at;
    placement.sheetId = m_scene->currentSheet();
    QUndoStack *stack = m_document->undoStack();
    Selection s;
    QString id;
    if (kind == "connector"_L1) {
        Connector c;
        c.id = id = newId();
        c.label = m_view->uniqueLabel(u"J"_s, false);
        c.pins = resizedPins({}, std::clamp(change[u"pins"].toInt(1), kMinPins, kMaxPins));
        s.connectors.insert(id);
        stack->push(new AddEntityCommand<Connector>(m_model, std::move(c), {{id, placement}}, tr("Add connector")));
    } else if (kind == "relay"_L1 || kind == "fuse"_L1) {
        const bool relay = kind == "relay"_L1;
        Connector c;
        c.id = id = newId();
        c.label = m_view->uniqueLabel(relay ? tr("Relay ") : tr("Fuse "), false);
        c.description = relay ? tr("Relay socket") : tr("Fuse holder");
        c.pins = resizedPins({}, relay ? 4 : 2);
        if (relay) {
            constexpr const char *kNames[] = {"85", "86", "30", "87"}; // as RelayPin
            for (size_t i = 0; i < c.pins.size(); ++i)
                c.pins[i].label = QLatin1StringView(kNames[i]);
        }
        c.extra[kComponent] = QJsonObject{{u"type"_s, kind}};
        s.connectors.insert(id);
        stack->push(new AddEntityCommand<Connector>(m_model, std::move(c), {{id, placement}}, relay ? tr("Add relay") : tr("Add fuse")));
    } else if (kind == "splice"_L1) {
        Splice splice;
        splice.id = id = newId();
        splice.label = m_view->uniqueLabel(u"S"_s, true);
        splice.covering = preferences::newSpliceCovering();
        s.splices.insert(id);
        stack->push(new AddEntityCommand<Splice>(m_model, std::move(splice), {{id, placement}}, tr("Add splice")));
    } else {
        FreeEnd end;
        end.id = id = newId();
        end.kind = kind == "lead"_L1 ? FreeEndKind::FlyingLead : FreeEndKind::Eyelet;
        if (kind == "ground"_L1) {
            end.symbol = SchematicSymbol::Ground;
            end.label = u"GND"_s;
        }
        s.freeEnds.insert(id);
        stack->push(new AddEntityCommand<FreeEnd>(m_model, std::move(end), {{id, placement}},
                                                  kind == "ground"_L1 ? tr("Add ground") : kind == "lead"_L1 ? tr("Add flying lead") : tr("Add eyelet")));
    }
    m_selection->setSelection(s);
    return {{u"added"_s, id}};
}

// Without "text" the answer says what can be asked: {"ends": [name, name], "length": text} for a wire
// with a known way through the layout. With it, the cut goes that far along, from end B with "fromB".
QJsonObject WebSchematic::cut(const QString &id, const QJsonObject &change)
{
    const Wire *wire = m_model->find<Wire>(id);
    if (!wire)
        return {};
    const Harness &h = m_model->harness();
    const Units units = h.info.units;
    const calc::WireLength route = calc::wireLength(h, calc::LayoutGraph(h), *wire);
    const bool known = route.status == calc::RouteStatus::Ok && route.baseMm > 0;
    if (change[u"about"].toBool())
        return known ? QJsonObject{{u"ends"_s, QJsonArray{describeWireEnd(h, wire->endA), describeWireEnd(h, wire->endB)}},
                                   {u"mm"_s, route.baseMm}, {u"length"_s, formatLength(route.baseMm, units)}}
                     : QJsonObject();
    const QPointF at = pointOf(change[u"at"]);
    if (!known || !change.contains(u"text")) {
        m_view->cutWireAt(id, at, std::nullopt);
        return {};
    }
    const QString text = change[u"text"].toString();
    const auto mm = parseLength(text, units);
    if (!mm)
        return failed(notALengthText(text, units));
    if (!m_view->cutWireAt(id, at, SchematicView::CutPosition{change[u"fromB"].toBool(), *mm}))
        return failed(tr("The cut has to be between the wire's two ends, and not on a connector or splice along the way."));
    return {};
}

// As SchematicView::deleteSelection(), but the page does the asking.
QJsonObject WebSchematic::remove(bool sure)
{
    Selection s = m_selection->selection();
    const Harness &h = m_model->harness();
    const QString sheet = m_scene->currentSheet();
    // What other sheets show too only leaves this one.
    QSet<QString> shared, sharedWires;
    for (QSet<QString> *ids : {&s.connectors, &s.splices, &s.freeEnds}) {
        for (const QString &id : QSet<QString>(*ids)) {
            if (m_scene->isOnCurrentSheet(id) && h.schematic.sheetsOf(id).size() > 1) {
                shared.insert(id);
                ids->remove(id);
            }
        }
    }
    for (const QString &id : QSet<QString>(s.wires)) {
        const Wire *wire = m_model->find<Wire>(id);
        const WireSheets sheets = wire ? wireSheets(h, *wire) : WireSheets{};
        if (sheets.drawnOn(sheet) && sheets.sheets.size() > 1) {
            sharedWires.insert(id);
            s.wires.remove(id);
        }
    }
    for (const Cable &c : h.cables) {
        if (std::any_of(c.wireIds.begin(), c.wireIds.end(), [&](const QString &id) { return sharedWires.contains(id); }))
            s.cables.remove(c.id);
    }
    std::vector<QString> implied;
    for (const QString &id : wiresRemovedWith(h, s.connectors, s.splices, s.freeEnds, {})) {
        if (!s.wires.contains(id))
            implied.push_back(id);
    }
    if (!implied.empty() && !sure)
        return web::askAbout(h, implied);
    UndoBatch batch(m_document->undoStack(), tr("Delete"));
    batch.push(removeFromSheet(m_model, shared, sharedWires, sheet));
    if (!s.connectors.isEmpty() || !s.splices.isEmpty() || !s.freeEnds.isEmpty() || !s.wires.isEmpty() || !s.notes.isEmpty() || !s.cables.isEmpty())
        batch.push(removeItems(m_model, s.connectors, s.splices, s.freeEnds, s.wires, s.notes, s.cables));
    return shared.isEmpty() && sharedWires.isEmpty() ? QJsonObject() : QJsonObject{{u"note"_s, tr("Taken off this sheet. Other sheets still show it.")}};
}

// Sets the sheet out afresh: the connector with the most wires in the middle, those it is wired to in
// columns on both sides, each level with the pins it goes to. Connectors joined by a splice stay on one
// side; splices and loose ends go in the gaps between the columns. Notes and outlines stay.
void WebSchematic::arrange()
{
    struct Link
    {
        size_t to;
        qreal own, other; // heights of the two ends from the tops of their items
    };
    struct Item
    {
        QString id;
        QSizeF size;
        QPointF corner; // from the item's position to its top left
        std::map<QString, QPointF> plugs; // of a module's box: each from the top left
        bool box = false; // a connector
        std::vector<Link> links;
        std::vector<size_t> near; // connectors wired to it, straight or through a splice
        std::optional<int> column; // left of the middle is negative
        QPointF at; // new top left
    };
    const Harness &h = m_model->harness();
    std::vector<Item> items;
    QHash<QString, size_t> index;
    QRectF before;
    const auto put = [&](const QString &id, const PlacedItem *item, const QRectF &room, bool box) {
        if (!item || !item->isVisible())
            return;
        index.insert(id, items.size());
        items.push_back({id, room.size(), room.topLeft(), {}, box, {}, {}, {}, {}});
        before = before.united(room.translated(item->pos()));
    };
    // A module's plugs are set out as one box: those that stand together, and those that could.
    std::vector<Device> boxes = scatteredDevices(*m_scene);
    for (const Device &d : together()) {
        if (std::none_of(boxes.begin(), boxes.end(), [&](const Device &x) { return x.plugs.contains(d.plugs.front()); }))
            boxes.push_back(d);
    }
    for (const Device &d : boxes) {
        const QPointF first(kDeviceMargin, kDeviceHead);
        Item box{d.plugs.front(), {}, {}, stacked(*m_scene, d.plugs, first), true, {}, {}, {}, {}};
        QRectF area;
        for (const auto &[id, at] : box.plugs) {
            const ConnectorItem *item = m_scene->connectorItem(id);
            area |= item->bodyRect().translated(at);
            before = before.united(item->bodyRect().translated(item->pos()));
            index.insert(id, items.size());
        }
        box.size = QSizeF(area.right() + kDeviceMargin, area.bottom() + kDeviceMargin);
        items.push_back(std::move(box));
    }
    for (const Connector &c : h.connectors) {
        const ConnectorItem *item = m_scene->connectorItem(c.id);
        if (!index.contains(c.id))
            put(c.id, item, item ? item->bodyRect() : QRectF(), true);
    }
    const QRectF small(-45, -32, 90, 64); // with its name
    for (const Splice &s : h.splices)
        put(s.id, m_scene->spliceItem(s.id), small, false);
    for (const FreeEnd &f : h.freeEnds)
        put(f.id, m_scene->freeEndItem(f.id), small, false);
    if (items.size() < 2)
        return;
    const auto height = [&](const WireEnd &end, const Item &item) {
        const auto *pin = std::get_if<PinRef>(&end);
        if (!pin)
            return -item.corner.y();
        const ConnectorItem *box = m_scene->connectorItem(pin->connectorId);
        const QRectF row = box->rowRect(box->rowOfPin(pin->pinId));
        const auto inBox = item.plugs.find(pin->connectorId);
        return (row.isNull() ? ConnectorItem::kHeaderHeight / 2 : row.center().y()) + (inBox == item.plugs.end() ? 0 : inBox->second.y());
    };
    QStringList wires;
    std::map<QString, std::optional<SchematicPlacement>> changes;
    for (const Wire &w : h.wires) {
        const WireItem *item = m_scene->wireItem(w.id);
        const auto a = index.constFind(wireEndItemId(w.endA)), b = index.constFind(wireEndItemId(w.endB));
        if (!item || !item->isVisible() || item->isOffSheet() || a == index.cend() || b == index.cend())
            continue;
        wires << w.id;
        if (m_model->placement(w.id) && wireSheets(h, w).sheets.size() == 1)
            changes[w.id] = std::nullopt; // where its upright part was dragged to
        if (*a == *b)
            continue;
        const qreal ya = height(w.endA, items[*a]), yb = height(w.endB, items[*b]);
        items[*a].links.push_back({*b, ya, yb});
        items[*b].links.push_back({*a, yb, ya});
    }
    // Which connectors a splice or loose end brings together, through others like it.
    const auto boxesFrom = [&](size_t start) {
        std::vector<size_t> found, todo{start};
        std::vector<bool> seen(items.size());
        seen[start] = true;
        while (!todo.empty()) {
            const size_t i = todo.back();
            todo.pop_back();
            for (const Link &link : items[i].links) {
                if (seen[link.to])
                    continue;
                seen[link.to] = true;
                (items[link.to].box ? found : todo).push_back(link.to);
            }
        }
        return found;
    };
    for (size_t i = 0; i < items.size(); ++i) {
        if (items[i].box)
            items[i].near = boxesFrom(i);
    }

    constexpr qreal kGap = 34;
    qreal top = 0;
    std::vector<size_t> loose, order;
    for (size_t i = 0; i < items.size(); ++i)
        (items[i].box && !items[i].near.empty() ? order : loose).push_back(i);
    std::stable_sort(order.begin(), order.end(), [&](size_t p, size_t q) { return items[p].links.size() > items[q].links.size(); });
    for (size_t root : order) { // the busiest: the middle of each group wired together
        if (items[root].column)
            continue;
        items[root].column = 0;
        // Families: what hangs together without the middle. Each goes to one side, the tallest first.
        std::vector<std::vector<size_t>> families;
        std::vector<bool> seen(items.size());
        seen[root] = true;
        for (size_t start : items[root].near) {
            if (seen[start])
                continue;
            std::vector<size_t> family, todo{start};
            seen[start] = true;
            while (!todo.empty()) {
                const size_t i = todo.back();
                todo.pop_back();
                family.push_back(i);
                for (size_t to : items[i].near) {
                    if (!seen[to]) {
                        seen[to] = true;
                        todo.push_back(to);
                    }
                }
            }
            families.push_back(family);
        }
        const auto tallOf = [&](const std::vector<size_t> &family) {
            qreal sum = 0;
            for (size_t i : family) {
                const auto &near = items[i].near;
                if (std::find(near.begin(), near.end(), root) != near.end())
                    sum += items[i].size.height() + kGap;
            }
            return sum;
        };
        std::stable_sort(families.begin(), families.end(), [&](const auto &p, const auto &q) { return tallOf(p) > tallOf(q); });
        qreal tall[2] = {0, 0}; // left, right
        std::vector<int> side(items.size());
        for (const auto &family : families) {
            const int right = tall[1] <= tall[0];
            tall[right] += tallOf(family);
            for (size_t i : family)
                side[i] = right ? 1 : -1;
        }
        // Columns outward, each connector one further than the nearest it is wired to.
        std::vector<size_t> group{root}, now{root};
        QHash<int, std::vector<size_t>> columns;
        while (!now.empty()) {
            std::vector<size_t> next;
            for (size_t i : now) {
                for (size_t to : items[i].near) {
                    if (items[to].column)
                        continue;
                    items[to].column = side[to] * (std::abs(*items[i].column) + 1);
                    columns[*items[to].column].push_back(to);
                    group.push_back(to);
                    next.push_back(to);
                }
            }
            now = std::move(next);
        }
        // Splices and loose ends of the group, each in the gap between what it joins.
        const auto linkedColumns = [&](size_t i) {
            std::pair<int, int> range{INT_MAX, INT_MIN};
            for (size_t to : boxesFrom(i)) {
                range.first = std::min(range.first, *items[to].column);
                range.second = std::max(range.second, *items[to].column);
            }
            return range;
        };
        QHash<int, std::vector<size_t>> gaps; // n: between columns n and n + 1
        for (size_t i : loose) {
            if (items[i].box || items[i].links.empty())
                continue;
            const auto found = boxesFrom(i);
            if (found.empty() || std::find(group.begin(), group.end(), found.front()) == group.end())
                continue;
            const auto [low, high] = linkedColumns(i);
            const int gap = low == high ? (low < 0 ? low - 1 : low) : low + high >= 0 ? high - 1 : low;
            gaps[gap].push_back(i);
        }
        // Between two columns: room for the upright parts of the wires, and for what sits there.
        QHash<int, std::pair<qreal, qreal>> across{{0, {0, items[root].size.width()}}};
        for (int way : {1, -1}) {
            for (int column = way; columns.contains(column); column += way) {
                std::vector<size_t> here = columns[column];
                QHash<size_t, qreal> wanted;
                int between = 0;
                qreal wide = 0;
                for (size_t i : here) {
                    // Level with the pins it goes to nearer the middle, straight or through a splice.
                    qreal sum = 0;
                    int count = 0;
                    const auto level = [&](const Item &other, qreal own, qreal theirs) {
                        if (other.box && other.column && *other.column == column - way) {
                            sum += other.at.y() + theirs - own;
                            ++count;
                        }
                    };
                    for (const Link &link : items[i].links) {
                        level(items[link.to], link.own, link.other);
                        if (!items[link.to].box) {
                            for (const Link &further : items[link.to].links)
                                level(items[further.to], link.own, further.other);
                        }
                    }
                    wanted.insert(i, count ? sum / count : 0);
                    between += std::max(count, 1);
                    wide = std::max(wide, items[i].size.width());
                }
                std::stable_sort(here.begin(), here.end(), [&](size_t p, size_t q) {
                    return wanted[p] + items[p].size.height() / 2 < wanted[q] + items[q].size.height() / 2;
                });
                qreal y = 0, off = 0;
                for (size_t n = 0; n < here.size(); ++n) {
                    y = n ? std::max(wanted[here[n]], y) : wanted[here[n]];
                    items[here[n]].at.setY(y);
                    off += wanted[here[n]] - y;
                    y += items[here[n]].size.height() + kGap;
                }
                const qreal room = 90 + 10 * std::min(between, 26) + (gaps.contains(way > 0 ? column - 1 : column) ? 130 : 0);
                const auto [left, right] = across[column - way];
                const qreal x = way > 0 ? right + room : left - room - wide;
                across[column] = {x, x + wide};
                for (size_t i : here)
                    items[i].at = QPointF(way > 0 ? x : x + wide - items[i].size.width(), items[i].at.y() + off / qreal(here.size()));
            }
        }
        for (auto it = gaps.begin(); it != gaps.end(); ++it) {
            const bool open = !across.contains(it.key()) || !across.contains(it.key() + 1);
            const qreal middle = !open ? (across[it.key()].second + across[it.key() + 1].first) / 2
                                 : across.contains(it.key()) ? across[it.key()].second + 130
                                                             : across[it.key() + 1].first - 130;
            QHash<size_t, qreal> wanted;
            for (size_t i : it.value()) {
                // Level with one of its wires on the side with fewer of them, so that one runs straight.
                QHash<int, std::vector<qreal>> levels;
                for (const Link &link : items[i].links) {
                    if (items[link.to].box)
                        levels[*items[link.to].column].push_back(items[link.to].at.y() + link.other);
                }
                std::vector<qreal> best;
                for (const auto &found : levels) {
                    if (best.empty() || found.size() < best.size())
                        best = found;
                }
                std::sort(best.begin(), best.end());
                wanted.insert(i, best.empty() ? 0 : best[best.size() / 2] + items[i].corner.y());
            }
            std::stable_sort(it->begin(), it->end(), [&](size_t p, size_t q) { return wanted[p] < wanted[q]; });
            qreal y = -1e9;
            for (size_t i : it.value()) {
                y = std::max(y, wanted[i]);
                items[i].at = QPointF(middle + items[i].corner.x(), y);
                items[i].column = it.key();
                y += 50;
                group.push_back(i);
            }
        }
        QRectF taken;
        for (size_t i : group)
            taken = taken.united(QRectF(items[i].at, items[i].size));
        for (size_t i : group)
            items[i].at += QPointF(-taken.left(), top - taken.top());
        top += taken.height() + 90;
    }
    // What no connector is wired to, in a row below.
    qreal x = 0;
    for (size_t i : loose) {
        if (items[i].column)
            continue;
        items[i].at = QPointF(x, top);
        x += items[i].size.width() + 50;
    }
    for (const Item &item : items) {
        const QPointF at = SchematicScene::snapped(before.topLeft() + item.at - item.corner + (item.plugs.empty() ? QPointF() : QPointF(kDeviceMargin, kDeviceHead)));
        if (item.plugs.empty())
            changes[item.id] = m_view->placementAt(item.id, at);
        for (const auto &[id, from] : item.plugs)
            changes[id] = m_view->placementAt(id, at + from - QPointF(kDeviceMargin, kDeviceHead));
    }
    UndoBatch batch(m_document->undoStack(), tr("Tidy up"));
    batch.push(std::make_unique<SetPlacementsCommand>(m_model, changes, QString()));
    batch.push(newWireLanes(m_model, wires, QString()));
}

// Each module's plugs one below the other, the first where it is. False if they all are already.
bool WebSchematic::putTogether(const std::vector<Device> &devices, const QString &text)
{
    std::map<QString, std::optional<SchematicPlacement>> changes;
    for (const Device &d : devices) {
        const ConnectorItem *first = d.plugs.isEmpty() ? nullptr : m_scene->connectorItem(d.plugs.front());
        if (!first)
            continue;
        for (const auto &[id, at] : stacked(*m_scene, d.plugs, first->pos())) {
            if (m_scene->connectorItem(id)->pos() != at)
                changes[id] = m_view->placementAt(id, at);
        }
    }
    if (changes.empty())
        return false;
    m_document->undoStack()->push(new SetPlacementsCommand(m_model, changes, text));
    return true;
}
bool WebSchematic::restack(const std::vector<Device> &before)
{
    std::vector<Device> left;
    for (const Device &was : before) {
        Device d{was.copy, was.name, {}, {}};
        for (const QString &id : was.plugs) {
            const ConnectorItem *item = m_model->find<Connector>(id) ? m_scene->connectorItem(id) : nullptr;
            if (item && item->isVisible())
                d.plugs << id;
        }
        if (d.plugs.size() > 1)
            left.push_back(std::move(d));
    }
    return putTogether(left, tr("Keep the plugs together"));
}
// Further down, with room between them, so that each can be moved by itself.
void WebSchematic::apart(const QStringList &plugs)
{
    std::map<QString, std::optional<SchematicPlacement>> changes;
    QPointF at = m_scene->connectorItem(plugs.front())->pos();
    for (const QString &id : plugs) {
        changes[id] = m_view->placementAt(id, at);
        at.ry() += std::ceil((m_scene->connectorItem(id)->bodyRect().height() + 60) / 10) * 10;
    }
    m_document->undoStack()->push(new SetPlacementsCommand(m_model, changes, tr("Pull the plugs apart")));
}
void WebSchematic::stackSelected()
{
    const QSet<QString> &chosen = m_selection->selection().connectors;
    std::vector<Device> found;
    for (Device &d : scatteredDevices(*m_scene)) {
        if (!std::any_of(d.plugs.begin(), d.plugs.end(), [&](const QString &id) { return chosen.contains(id); }))
            continue;
        // Plugs that were there stay where they are; the new ones go below them.
        std::stable_partition(d.plugs.begin(), d.plugs.end(), [&](const QString &id) { return !chosen.contains(id); });
        found.push_back(std::move(d));
    }
    putTogether(found, tr("Put the plugs together"));
}

QJsonObject WebSchematic::sheets(const QString &op, const QJsonObject &change)
{
    QUndoStack *stack = m_document->undoStack();
    const auto push = [&](std::unique_ptr<QUndoCommand> command) {
        if (command)
            stack->push(command.release());
    };
    const QString id = change[u"id"].toString();
    if (op == "sheet"_L1) {
        m_scene->setCurrentSheet(id);
    } else if (op == "addSheet"_L1) {
        QString added;
        push(addSheet(m_model, &added));
        m_scene->setCurrentSheet(added);
    } else if (op == "renameSheet"_L1) {
        push(renameSheet(m_model, id, change[u"text"].toString()));
    } else if (op == "removeSheet"_L1) {
        push(removeSheet(m_model, id));
    } else if (op == "orderSheet"_L1) {
        push(moveSheet(m_model, id, change[u"to"].toInt()));
    } else { // "moveTo" and "showOn", an existing sheet or a new one
        QString sheet = id;
        const bool made = sheet.isEmpty();
        if (made)
            stack->beginMacro(op == "moveTo"_L1 ? tr("Move to new sheet") : tr("Show on new sheet"));
        if (made)
            push(addSheet(m_model, &sheet));
        if (op == "moveTo"_L1)
            m_view->moveSelectionToSheet(sheet);
        else
            m_view->showSelectionOnSheet(sheet);
        if (made)
            stack->endMacro();
    }
    return {};
}

QJsonObject WebSchematic::edit(const QJsonObject &change)
{
    const QString op = change[u"op"].toString().mid(10);
    const QString id = change[u"id"].toString();
    const QPointF at = pointOf(change[u"at"]);
    const QJsonObject from = change[u"from"].toObject();
    QUndoStack *stack = m_document->undoStack();
    if (op == "select"_L1) {
        Selection s;
        s.connectors = setOf(change[u"connectors"]);
        s.pins = setOf(change[u"pins"]);
        s.splices = setOf(change[u"splices"]);
        s.freeEnds = setOf(change[u"freeEnds"]);
        s.wires = setOf(change[u"wires"]);
        s.cables = setOf(change[u"cables"]);
        s.notes = setOf(change[u"notes"]);
        m_selection->setSelection(s);
    } else if (op == "look"_L1) { // the original's commands that add things use the middle of its view
        m_view->centerOn(at);
    } else if (op == "drag"_L1) {
        drag(pointOf(change[u"by"]));
        return where();
    } else if (op == "drop"_L1) {
        m_view->commitMoves();
    } else if (op == "undrag"_L1) {
        drag({});
        m_view->commitMoves(); // nothing moved: only forgets the start
        m_view->cancelRouteDrag();
    } else if (op == "nudge"_L1) {
        m_view->nudgeSelection(pointOf(change[u"by"]));
    } else if (op == "aim"_L1) {
        return aim(from, at);
    } else if (op == "connect"_L1) {
        connect(from, at);
    } else if (op == "run"_L1) { // the upright part of a wire, live until "done"
        WireItem *wire = m_scene->wireItem(id);
        if (!wire)
            return {};
        if (m_view->m_routeWire != id) {
            m_view->m_routeWire = id;
            m_view->m_routeStartX = wire->runX();
            m_view->m_routeDragging = true;
        }
        if (change[u"done"].toBool()) {
            m_view->finishRouteDrag();
            return {};
        }
        wire->setRunX(SchematicScene::snapped({change[u"x"].toDouble(), 0}).x());
        return {{u"wires"_s, wireShapes()}};
    } else if (op == "next"_L1) { // the colors of the next wire drawn
        WireStyle style = m_document->wireStyle();
        style.baseColor = change[u"base"].toString(style.baseColor);
        style.stripeColor = change[u"stripe"].toString(style.stripeColor);
        m_document->setWireStyle(style);
    } else if (op == "tidy"_L1) {
        arrange();
    } else if (op == "stack"_L1) { // the plugs of the module that this connector is of
        for (const Device &d : scatteredDevices(*m_scene)) {
            if (d.plugs.contains(id))
                putTogether({d}, tr("Put the plugs together"));
        }
    } else if (op == "apart"_L1) {
        for (const Device &d : together()) {
            if (d.plugs.contains(id))
                apart(d.plugs);
        }
    } else if (op == "straighten"_L1) { // back to the way a new wire runs
        if (m_model->placement(id))
            stack->push(new SetPlacementsCommand(m_model, {{id, std::nullopt}}, tr("Reset wire path")));
    } else if (op == "add"_L1) {
        return add(change);
    } else if (op == "note"_L1) {
        const QString text = change[u"text"].toString().trimmed();
        if (!id.isEmpty()) {
            if (auto command = setNoteText(m_model, id, text))
                stack->push(command.release());
        } else if (!text.isEmpty()) {
            Note note;
            note.id = newId();
            note.canvas = NoteCanvas::Schematic;
            note.text = text;
            note.position = SchematicScene::snapped(at);
            note.sheetId = m_scene->currentSheet();
            Selection s;
            s.notes.insert(note.id);
            stack->push(new AddEntityCommand<Note>(m_model, std::move(note), {}, tr("Add note")));
            m_selection->setSelection(s);
        }
    } else if (op == "outline"_L1) { // {"at", "size", "text"}, or "id" to change its size
        const QSizeF size = QRectF(SchematicScene::snapped(at), SchematicScene::snapped(at + pointOf(change[u"size"]))).size().expandedTo(NoteItem::kMinFrameSize);
        if (const Note *current = m_model->find<Note>(id)) {
            Note updated = *current;
            updated.frameSize = size;
            if (updated != *current)
                stack->push(new UpdateEntityCommand<Note>(m_model, updated, tr("Resize outline")));
            return {};
        }
        Note note;
        note.id = newId();
        note.canvas = NoteCanvas::Schematic;
        note.position = SchematicScene::snapped(at);
        note.frameSize = size;
        note.sheetId = m_scene->currentSheet();
        const QString added = note.id;
        Selection s;
        s.notes.insert(added);
        stack->push(new AddEntityCommand<Note>(m_model, std::move(note), {}, tr("Add outline")));
        m_selection->setSelection(s);
        return {{u"added"_s, added}};
    } else if (op == "display"_L1) {
        if (ConnectorItem *item = m_scene->connectorItem(id))
            m_view->setConnectorDisplay(id, change[u"collapsed"].toBool(item->isCollapsed()), change[u"rows"].toInt(item->maxVisibleRows()));
    } else if (op == "scroll"_L1) {
        ConnectorItem *item = m_scene->connectorItem(id);
        if (item && item->scrollRows(change[u"rows"].toInt()))
            m_scene->itemMoved(item);
    } else if (op == "side"_L1) {
        const QString side = change[u"side"].toString();
        m_view->setConnectorPinLayout(id, side == "left"_L1 ? PinSide::Left : side == "right"_L1 ? PinSide::Right : PinSide::Both, std::nullopt);
    } else if (op == "reverse"_L1) {
        m_view->setConnectorPinLayout(id, std::nullopt, change[u"on"].toBool());
    } else if (op == "showPins"_L1) { // "text", "wired" or neither for all
        const Connector *c = m_model->find<Connector>(id);
        if (!c)
            return {};
        const QString text = change[u"text"].toString().trimmed();
        if (change[u"wired"].toBool()) {
            m_view->setShownPins(id, wiredPinIds(m_model->harness(), *c));
        } else if (text.isEmpty()) {
            m_view->setShownPins(id, std::nullopt);
        } else {
            QString error;
            const auto pins = parseShownPins(*c, text, &error);
            if (!pins)
                return failed(error);
            m_view->setShownPins(id, *pins);
        }
    } else if (op == "style"_L1) {
        const QString style = change[u"style"].toString();
        m_view->setWireRouteStyle(id, style == "angle"_L1    ? SchematicRouteStyle::Angle45
                                      : style == "direct"_L1 ? SchematicRouteStyle::Direct
                                                             : SchematicRouteStyle::Square);
    } else if (op == "cut"_L1) {
        return cut(id, change);
    } else if (op == "spliceCut"_L1) {
        m_view->replaceWithSplice(id);
    } else if (op == "delete"_L1) {
        return remove(change[u"sure"].toBool());
    } else if (op == "copy"_L1) {
        m_view->copySelection();
    } else if (op == "paste"_L1) {
        m_view->paste();
    } else if (op == "duplicate"_L1) {
        m_view->duplicateSelection();
    } else if (op == "existing"_L1) {
        m_view->showExistingItem(id);
    } else if (op == "follow"_L1) { // a wire to the sheet with its other end
        m_view->goToOtherSheet(id);
    } else if (op == "find"_L1) {
        m_scene->setSearchText(change[u"text"].toString());
        const Schematic &schematic = m_model->harness().schematic;
        QJsonArray found;
        if (!change[u"text"].toString().isEmpty()) {
            for (const SchematicScene::SearchMatch &m : m_scene->searchMatches()) {
                const Connector *c = m_model->find<Connector>(m.connectorId);
                const Pin *pin = m.row >= 0 ? &c->pins[size_t(m.row)] : nullptr;
                found.append(QJsonObject{{u"id"_s, c->id}, {u"label"_s, c->label}, {u"row"_s, m.row}, {u"pin"_s, pin ? pin->label : QString()},
                                         {u"pinId"_s, pin ? pin->id : QString()}, {u"text"_s, pin ? pin->circuitText : c->partNumber},
                                         {u"sheet"_s, m.sheetId}, {u"sheetName"_s, sheetDisplayName(schematic, schematic.sheetIndex(m.sheetId))}});
            }
        }
        return {{u"found"_s, found}};
    } else if (op == "reveal"_L1) { // a pin on its sheet, scrolled to
        m_scene->setCurrentSheet(change[u"sheet"].toString());
        ConnectorItem *item = m_scene->connectorItem(id);
        const int row = change[u"row"].toInt(-1);
        if (item && row >= 0) {
            if (item->isCollapsed())
                m_view->setConnectorDisplay(id, false, item->maxVisibleRows());
            item->ensureRowVisible(row);
            m_scene->itemMoved(item);
        }
    } else if (op.endsWith("heet"_L1) || op == "moveTo"_L1 || op == "showOn"_L1) {
        return sheets(op, change);
    } else {
        return failed(tr("Unknown change \"%1\".").arg(op));
    }
    return {};
}

} // namespace tbh::app

namespace tbh::app::web {

namespace {
SchematicView *viewOf(Document *document)
{
    return document->parent() ? document->parent()->findChild<SchematicView *>() : nullptr;
}
} // namespace

QJsonObject keepDevices(Document *document, SelectionModel *selection, const std::function<QJsonObject()> &edit)
{
    SchematicView *view = viewOf(document);
    if (!view)
        return edit();
    WebSchematic schematic(document, selection, view);
    const std::vector<Device> before = schematic.together();
    if (before.empty())
        return edit();
    QUndoStack *stack = document->undoStack();
    const int index = stack->index();
    const Selection chosen = selection->selection();
    QJsonObject reply = edit();
    if (stack->index() == index || !schematic.restack(before))
        return reply;
    if (stack->index() != index + 2)
        return reply; // it joined the step before it
    // Both again, as one step.
    const QString text = stack->text(index);
    stack->undo();
    stack->undo();
    selection->setSelection(chosen);
    stack->beginMacro(text);
    reply = edit();
    schematic.restack(before);
    stack->endMacro();
    return reply;
}

void stackSelected(Document *document, SelectionModel *selection)
{
    if (SchematicView *view = viewOf(document))
        WebSchematic(document, selection, view).stackSelected();
}

QJsonObject schematicData(Document *document, SelectionModel *selection)
{
    SchematicView *view = viewOf(document);
    return view ? WebSchematic(document, selection, view).data() : QJsonObject();
}

QJsonObject schematicEdit(Document *document, SelectionModel *selection, const QJsonObject &change)
{
    SchematicView *view = viewOf(document);
    return view ? WebSchematic(document, selection, view).edit(change) : QJsonObject();
}

} // namespace tbh::app::web
