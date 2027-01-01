// SPDX-License-Identifier: GPL-3.0-or-later
#include "ui/WebLayout.h"

#include "Document.h"
#include "SelectionModel.h"
#include "calc/Bundle.h"
#include "calc/Highlight.h"
#include "calc/WireLength.h"
#include "commands/EditOps.h"
#include "commands/UndoBatch.h"
#include "layout/LayoutItems.h"
#include "layout/LayoutView.h"
#include "model/Queries.h"
#include "ui/Format.h"

#include <QCoreApplication>
#include <QJsonArray>
#include <QSettings>
#include <QUndoStack>

#include <algorithm>
#include <cmath>

using namespace Qt::StringLiterals;

namespace tbh::app::web {

namespace {

class Tr
{
    Q_DECLARE_TR_FUNCTIONS(WebLayout)
};

QJsonObject failed(const QString &text) { return {{u"error"_s, text}}; }
QPointF pointOf(const QJsonValue &v) { return {v[0].toDouble(), v[1].toDouble()}; }
QJsonArray listOf(const QPointF &p) { return {p.x(), p.y()}; }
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

// The original's own view, for its rules on splices. Not there in tests.
LayoutView *originalView(Document *document)
{
    return document->parent() ? document->parent()->findChild<LayoutView *>() : nullptr;
}

QString nodeTypeName(LayoutNodeType type)
{
    switch (type) {
    case LayoutNodeType::Connector: return u"connector"_s;
    case LayoutNodeType::Branch: return u"branch"_s;
    case LayoutNodeType::Splice: return u"splice"_s;
    case LayoutNodeType::FlyingLead: return u"flyingLead"_s;
    case LayoutNodeType::Eyelet: return u"eyelet"_s;
    }
    return {};
}

QString sleevingLook(const Sleeving &s)
{
    switch (s.kind) {
    case SleevingKind::Braided:
    case SleevingKind::NonExpandingBraid: return u"braid"_s;
    case SleevingKind::SplitLoom: return u"loom"_s;
    case SleevingKind::HeatShrink: return u"shrink"_s;
    case SleevingKind::Other: return u"other"_s;
    }
    return {};
}

std::vector<const LayoutSegment *> segmentsAt(const Harness &h, const QString &nodeId)
{
    std::vector<const LayoutSegment *> found;
    for (const LayoutSegment &s : h.layoutSegments) {
        if (s.nodeA == nodeId || s.nodeB == nodeId)
            found.push_back(&s);
    }
    return found;
}

// For a splice inside a bundle: the segment its distance is measured along (from a connector
// when an end is one), or null.
const LayoutSegment *measuredFrom(const HarnessModel *model, const LayoutNode &node)
{
    const Harness &h = model->harness();
    std::vector<const LayoutSegment *> run = segmentsAt(h, node.id);
    if (run.size() != 2 || !isLoomPoint(h, node))
        return nullptr;
    const auto isConnector = [&](const LayoutSegment *s) {
        const LayoutNode *far = model->find<LayoutNode>(s->nodeA == node.id ? s->nodeB : s->nodeA);
        return far && far->type == LayoutNodeType::Connector;
    };
    return !isConnector(run[0]) && isConnector(run[1]) ? run[1] : run[0];
}

SegmentSplit splitOf(const HarnessModel *model, const LayoutSegment &s, const QPointF &near)
{
    return splitNear(model->find<LayoutNode>(s.nodeA)->position, model->find<LayoutNode>(s.nodeB)->position, s.bend, near);
}

void select(SelectionModel *selection, EntityKind kind, const QString &id)
{
    Selection s;
    s.ids(kind).insert(id);
    selection->setSelection(s);
}

// Puts a splice (or cut) with no segments, or only a stub off the loom, inside a segment, as
// LayoutView::placeSpliceInSegment(). Pushes into `batch`; false when it does not qualify.
bool spliceIntoSegment(Document *document, UndoBatch &batch, const QString &nodeId, const QString &segmentId,
                       const QPointF &near, bool *askDistance)
{
    HarnessModel *model = document->model();
    const Harness &h = model->harness();
    const LayoutNode *node = model->find<LayoutNode>(nodeId);
    const LayoutSegment *target = model->find<LayoutSegment>(segmentId);
    if (!node || !target || !isLoomPoint(h, *node) || target->nodeA == nodeId || target->nodeB == nodeId)
        return false;
    const QString stubId = stubOfSplice(h, nodeId);
    if (!segmentsAt(h, nodeId).empty() && stubId.isEmpty())
        return false;
    const SegmentSplit split = splitOf(model, *target, near);
    // The stub's length is a distance along the bundle only when the bundle starts where it did.
    const LayoutSegment *stub = model->find<LayoutSegment>(stubId);
    const QString far = !stub ? QString() : stub->nodeA == nodeId ? stub->nodeB : stub->nodeA;
    const bool fromNodeA = far == target->nodeA;
    const double stubMm = stub && (fromNodeA || far == target->nodeB) ? stub->lengthMm : 0;
    LayoutNode moved = *node;
    moved.position = split.point;
    batch.push(std::make_unique<UpdateEntityCommand<LayoutNode>>(model, moved, QString()));
    if (!stubId.isEmpty())
        batch.push(removeLayoutItems(model, {}, {stubId}));
    QString newSegmentId;
    batch.push(splitSegmentAt(model, segmentId, nodeId, split.fraction, split.bendA, split.bendB, &newSegmentId));
    *askDistance = true;
    if (stubMm > 0) {
        const QString fromId = fromNodeA ? segmentId : newSegmentId;
        batch.push(setDistanceAlongRun(model, nodeId, fromId, stubMm));
        *askDistance = model->find<LayoutSegment>(fromId)->lengthMm != stubMm;
    }
    return true;
}

// {"nodes": {id: [x, y]}, "notes": {...}, "point": id dropped on, "segment": id dropped on}
QJsonObject move(Document *document, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    auto macro = std::make_unique<QUndoCommand>(Tr::tr("Move"));
    const QJsonObject nodes = change[u"nodes"].toObject();
    QString only;
    for (auto it = nodes.begin(); it != nodes.end(); ++it) {
        const LayoutNode *node = model->find<LayoutNode>(it.key());
        if (!node || node->position == pointOf(it.value()))
            continue;
        LayoutNode updated = *node;
        updated.position = pointOf(it.value());
        new UpdateEntityCommand<LayoutNode>(model, updated, {}, macro.get());
        only = it.key();
    }
    const QJsonObject notes = change[u"notes"].toObject();
    for (auto it = notes.begin(); it != notes.end(); ++it) {
        const Note *note = model->find<Note>(it.key());
        if (!note || note->position == pointOf(it.value()))
            continue;
        Note updated = *note;
        updated.position = pointOf(it.value());
        new UpdateEntityCommand<Note>(model, updated, {}, macro.get());
    }
    if (macro->childCount() == 0)
        return {};
    const QString point = change[u"point"].toString();
    const QString segment = change[u"segment"].toString();
    const LayoutNode *dropped = model->find<LayoutNode>(only);
    const LayoutNode *other = model->find<LayoutNode>(point);
    if (macro->childCount() == 1 && dropped && other && point != only) {
        LayoutView *view = originalView(document);
        if (view && (view->placeSpliceOnPoint(only, point, &macro) || view->joinCutEnds(only, point, &macro)
                     || view->joinCutEnds(point, only, &macro)))
            return {};
        const bool droppedIsBranch = model->find<LayoutNode>(only)->type == LayoutNodeType::Branch;
        if (droppedIsBranch || other->type == LayoutNodeType::Branch) {
            UndoBatch batch(document->undoStack(), Tr::tr("Join points"));
            batch.push(std::move(macro));
            batch.push(droppedIsBranch ? mergeBranchInto(model, only, point) : mergeBranchInto(model, point, only));
            return {};
        }
    }
    if (macro->childCount() == 1 && dropped && !segment.isEmpty() && isLoomPoint(model->harness(), *dropped)) {
        UndoBatch batch(document->undoStack(), Tr::tr("Place splice in bundle"));
        const QPointF near = pointOf(nodes[only]);
        bool ask = false;
        if (spliceIntoSegment(document, batch, only, segment, near, &ask))
            return ask ? QJsonObject{{u"distance"_s, only}} : QJsonObject();
        batch.push(std::move(macro));
        return {};
    }
    document->undoStack()->push(macro.release());
    return {};
}

// Adds a branch point at `at`, or in the segment near it if one is given. Returns its id.
QString addPoint(HarnessModel *model, UndoBatch &batch, const QPointF &at, const QString &segmentId)
{
    LayoutNode node{newId(), LayoutNodeType::Branch, {}, at, {}, {}};
    const QString id = node.id;
    const LayoutSegment *onto = model->find<LayoutSegment>(segmentId);
    const SegmentSplit split = onto ? splitOf(model, *onto, at) : SegmentSplit{};
    const QString ontoId = onto ? onto->id : QString();
    if (onto)
        node.position = split.point;
    batch.push(std::make_unique<AddEntityCommand<LayoutNode>>(model, std::move(node), Placements{}, QString()));
    if (!ontoId.isEmpty())
        batch.push(splitSegmentAt(model, ontoId, id, split.fraction, split.bendA, split.bendB));
    return id;
}

// A new branch from node "from", or from a new point at "start" (in segment "startSegment" if one is given), to node "to", into
// segment "segment" near "at", or to a new point at "at".
QJsonObject branch(Document *document, SelectionModel *selection, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    QString from = change[u"from"].toString();
    QString to = change[u"to"].toString();
    const QPointF at = pointOf(change[u"at"]);
    const bool fresh = from.isEmpty() && change[u"start"].isArray();
    const QString startsIn = change[u"startSegment"].toString();
    if ((!fresh && (!model->find<LayoutNode>(from) || from == to)) || (!startsIn.isEmpty() && startsIn == change[u"segment"].toString()) || (!to.isEmpty() && !model->find<LayoutNode>(to)))
        return {};
    UndoBatch batch(document->undoStack(), Tr::tr("Add branch"));
    if (fresh)
        from = addPoint(model, batch, pointOf(change[u"start"]), startsIn);
    const LayoutSegment *onto = model->find<LayoutSegment>(change[u"segment"].toString());
    if (to.isEmpty() && onto) {
        bool ask = false;
        if (!fresh && spliceIntoSegment(document, batch, from, onto->id, at, &ask)) {
            select(selection, EntityKind::LayoutNode, from);
            return ask ? QJsonObject{{u"distance"_s, from}} : QJsonObject();
        }
        to = addPoint(model, batch, at, onto->id);
    } else if (to.isEmpty()) {
        to = addPoint(model, batch, at, {});
    }
    LayoutSegment segment{newId(), from, to, 0.0, {}, {}, SleevingCoverage::Full, std::nullopt, {}, false, {}};
    const QString id = segment.id;
    batch.push(std::make_unique<AddEntityCommand<LayoutSegment>>(model, std::move(segment), Placements{}, QString()));
    select(selection, EntityKind::LayoutSegment, id);
    return {{u"length"_s, id}};
}

// {"refs": [{"ref": id, "at": [x, y]}], "segment": the branch a lone splice was dropped on}
QJsonObject place(Document *document, SelectionModel *selection, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    QHash<QString, LayoutNodeType> types;
    for (const LayoutRef &ref : layoutRefs(model->harness()))
        types.insert(ref.refId, ref.nodeType);
    const auto holderOf = [&](const QString &refId) -> const LayoutNode * {
        for (const LayoutNode &n : model->harness().layoutNodes) {
            if (n.refId == refId || std::find(n.sharedRefIds.begin(), n.sharedRefIds.end(), refId) != n.sharedRefIds.end())
                return &n;
        }
        return nullptr;
    };
    UndoBatch batch(document->undoStack(), Tr::tr("Place in layout"));
    QJsonObject reply;
    Selection s;
    for (const QJsonValue &value : change[u"refs"].toArray()) {
        const QString ref = value[u"ref"].toString();
        if (!types.contains(ref) || holderOf(ref))
            continue;
        // Both cut ends of a cut share one point.
        const FreeEnd *free = findFreeEnd(model->harness(), ref);
        const FreeEnd *pair = free && free->kind == FreeEndKind::Cut ? findFreeEnd(model->harness(), free->pairedCutId) : nullptr;
        if (pair && pair->kind != FreeEndKind::Cut)
            pair = nullptr;
        const LayoutNode *holder = pair ? holderOf(pair->id) : nullptr;
        if (holder) {
            LayoutNode joined = *holder;
            joined.sharedRefIds.push_back(ref);
            s.layoutNodes.insert(joined.id);
            batch.push(std::make_unique<UpdateEntityCommand<LayoutNode>>(model, joined, QString()));
            continue;
        }
        LayoutNode node{newId(), types.value(ref), ref, pointOf(value[u"at"]), {}, {}};
        if (pair)
            node.sharedRefIds = {pair->id};
        s.layoutNodes.insert(node.id);
        const QString nodeId = node.id;
        const QPointF at = node.position;
        batch.push(std::make_unique<AddEntityCommand<LayoutNode>>(model, std::move(node), Placements{}, QString()));
        bool ask = false;
        if (spliceIntoSegment(document, batch, nodeId, change[u"segment"].toString(), at, &ask) && ask)
            reply = {{u"distance"_s, nodeId}};
    }
    selection->setSelection(s);
    return reply;
}

QJsonObject addAccessory(Document *document, SelectionModel *selection, const QString &segmentId, double along, AccessoryKind kind)
{
    HarnessModel *model = document->model();
    const LayoutSegment *segment = model->find<LayoutSegment>(segmentId);
    if (!segment)
        return {};
    LayoutAccessory accessory;
    accessory.id = newId();
    accessory.kind = kind;
    accessory.segmentId = segmentId;
    accessory.offsetMm = std::round(std::clamp(along, 0.0, 1.0) * segment->lengthMm * 10) / 10;
    // The same label stock or tie as the last one, so a run of them needs no retyping.
    const auto &existing = model->harness().accessories;
    for (auto it = existing.rbegin(); it != existing.rend(); ++it) {
        if (it->kind == kind) {
            accessory.partNumber = it->partNumber;
            break;
        }
    }
    const QString id = accessory.id;
    document->undoStack()->push(new AddEntityCommand<LayoutAccessory>(model, std::move(accessory), {}, kind == AccessoryKind::Label ? Tr::tr("Add label") : Tr::tr("Add tie")));
    select(selection, EntityKind::LayoutAccessory, id);
    return {{u"added"_s, id}};
}

} // namespace

QJsonObject layoutData(Document *document, const SelectionModel *selection)
{
    const HarnessModel *model = document->model();
    const Harness &h = model->harness();
    const Library &library = model->library();
    const Units units = h.info.units;
    const calc::LayoutGraph graph(h);
    const auto usage = calc::wiresBySegment(h, graph);
    const calc::FactoryParts factory = calc::factoryOnlyParts(h, usage);
    const Selection &s = selection->selection();

    const QSettings settings; // the View menu's switches
    std::optional<calc::HighlightSet> related;
    if (settings.value(u"view/highlight"_s, true).toBool() && (!s.connectors.isEmpty() || !s.splices.isEmpty() || !s.freeEnds.isEmpty() || !s.wires.isEmpty() || !s.layoutNodes.isEmpty()
        || !s.layoutSegments.isEmpty() || !s.cables.isEmpty()))
        related = calc::relatedItems(h, graph, {s.connectors, s.pins, s.splices, s.freeEnds, s.wires, s.layoutNodes, s.layoutSegments, s.cables});

    QHash<QString, int> twist; // conductor wire id -> its cable, twisted or not
    QJsonArray cables;
    for (size_t c = 0; c < h.cables.size(); ++c) {
        const Cable &cable = h.cables[c];
        for (const QString &id : cable.wireIds)
            twist.insert(id, int(c));
        // What is seen from outside: a bought cable's jacket, or the shield put on here.
        cables.append(cable.source == CableSource::Bought ? u"jacket"_s : cable.shielded() ? u"shield"_s : QString());
    }
    QHash<QString, int> wireIndex;
    QJsonArray wires;
    for (const Wire &w : h.wires) {
        wireIndex.insert(w.id, int(wires.size()));
        QJsonObject o{{u"id"_s, w.id}, {u"base"_s, w.baseColor}, {u"stripe"_s, w.stripeColor}, {u"name"_s, w.name}};
        if (w.factory)
            o[u"factory"] = true;
        if (twist.contains(w.id)) {
            o[u"cable"] = twist.value(w.id);
            if (h.cables[size_t(twist.value(w.id))].twisted)
                o[u"twist"] = twist.value(w.id);
        }
        if (related && !related->wires.contains(w.id))
            o[u"dim"] = true;
        wires.append(o);
    }

    QHash<QString, QString> labels;
    QJsonArray unplaced;
    QSet<QString> placed;
    for (const LayoutNode &n : h.layoutNodes) {
        placed.insert(n.refId);
        for (const QString &id : n.sharedRefIds)
            placed.insert(id);
    }
    for (const LayoutRef &ref : layoutRefs(h)) {
        labels.insert(ref.refId, ref.label);
        if (!placed.contains(ref.refId))
            unplaced.append(QJsonObject{{u"ref"_s, ref.refId}, {u"type"_s, nodeTypeName(ref.nodeType)}, {u"label"_s, ref.label}});
    }

    QJsonArray nodes;
    for (const LayoutNode &n : h.layoutNodes) {
        QStringList names{labels.value(n.refId)};
        for (const QString &id : n.sharedRefIds)
            names << labels.value(id);
        names.removeAll(QString());
        QJsonObject o{{u"id"_s, n.id}, {u"type"_s, nodeTypeName(n.type)}, {u"at"_s, listOf(n.position)}, {u"label"_s, names.join(u", "_s)}};
        if (const Connector *c = model->find<Connector>(n.refId))
            o[u"pins"] = int(c->pins.size());
        if (const Splice *splice = model->find<Splice>(n.refId); splice && splice->covering.kind != SpliceCoveringKind::None)
            o[u"covered"] = true;
        const FreeEnd *free = findFreeEnd(h, n.refId);
        if (free && free->kind == FreeEndKind::Cut) {
            o[u"label"] = Tr::tr("Cut");
            o[u"type"] = u"cut"_s;
            if (const auto at = calc::nearestFactoryConnector(h, graph, n.id)) {
                if (const Connector *c = model->find<Connector>(at->connectorId))
                    o[u"sub"] = Tr::tr("%1 from %2").arg(formatLength(at->distanceMm, units), c->label);
            }
        } else if (const auto at = calc::splicePositionInRun(h, n.id)) {
            const LayoutNode *from = model->find<LayoutNode>(at->fromNodeId);
            const QString name = from ? labels.value(from->refId) : QString();
            o[u"sub"] = Tr::tr("%1 from %2").arg(formatLength(at->distanceMm, units), name.isEmpty() ? Tr::tr("the branch point") : name);
        }
        if (const LayoutSegment *along = measuredFrom(model, n)) {
            const LayoutNode *far = model->find<LayoutNode>(along->nodeA == n.id ? along->nodeB : along->nodeA);
            const QString name = far ? labels.value(far->refId) : QString();
            o[u"measure"] = QJsonObject{{u"from"_s, name.isEmpty() ? Tr::tr("the branch point") : name}, {u"mm"_s, along->lengthMm}};
        }
        if (factory.nodeIds.contains(n.id))
            o[u"factory"] = true;
        if (related && !related->layoutNodes.contains(n.id))
            o[u"dim"] = true;
        nodes.append(o);
    }

    QJsonArray segments;
    for (const LayoutSegment &g : h.layoutSegments) {
        QJsonObject o{{u"id"_s, g.id}, {u"a"_s, g.nodeA}, {u"b"_s, g.nodeB}, {u"label"_s, g.label}, {u"mm"_s, g.lengthMm},
                      {u"length"_s, g.lengthMm > 0 ? formatLength(g.lengthMm, units) : QString()}};
        if (g.bend)
            o[u"bend"] = listOf(*g.bend);
        if (const Sleeving *sleeving = library.sleeving(g.sleevingId)) {
            o[u"sleeve"] = sleevingLook(*sleeving);
            o[u"size"] = sleeving->sizeLabel;
        }
        // A twisted cable's conductors side by side, where its first one comes.
        QJsonArray through;
        const std::vector<QString> ids = usage.value(g.id);
        QSet<QString> done;
        for (const QString &id : ids) {
            if (done.contains(id))
                continue;
            for (const QString &other : ids) {
                if (done.contains(other) || (other != id && (!twist.contains(id) || twist.value(other, -1) != twist.value(id))))
                    continue;
                done.insert(other);
                through.append(wireIndex.value(other));
            }
        }
        o[u"wires"] = through;
        if (!ids.empty()) {
            const calc::BundleDiameter bundle = calc::bundleDiameter(h, library, ids);
            // "~" marks a diameter from estimated wire sizes.
            o[u"across"] = (bundle.estimatedWireIds.empty() ? QString() : u"~"_s) + formatLength(bundle.diameterMm, units);
        }
        if (factory.segmentIds.contains(g.id))
            o[u"factory"] = true;
        if (related && !related->layoutSegments.contains(g.id))
            o[u"dim"] = true;
        segments.append(o);
    }

    QJsonArray accessories;
    for (const LayoutAccessory &a : h.accessories) {
        const LayoutSegment *g = model->find<LayoutSegment>(a.segmentId);
        accessories.append(QJsonObject{{u"id"_s, a.id}, {u"kind"_s, a.kind == AccessoryKind::Label ? u"label"_s : u"tie"_s}, {u"segment"_s, a.segmentId},
                                       {u"along"_s, g && g->lengthMm > 0 ? std::clamp(a.offsetMm / g->lengthMm, 0.0, 1.0) : 0.5}, {u"text"_s, a.text}});
    }
    QJsonArray notes;
    const QHash<QString, int> flags = flagNoteNumbers(h);
    for (const Note &n : h.notes) {
        if (n.canvas == NoteCanvas::Layout)
            notes.append(QJsonObject{{u"id"_s, n.id}, {u"at"_s, listOf(n.position)}, {u"text"_s, n.text}, {u"flag"_s, n.flag ? flags.value(n.id) : 0}});
    }
    return {{u"units"_s, unitsSymbol(units)}, {u"wires"_s, wires}, {u"cables"_s, cables}, {u"nodes"_s, nodes}, {u"segments"_s, segments}, {u"accessories"_s, accessories},
            {u"notes"_s, notes}, {u"unplaced"_s, unplaced},
            {u"show"_s, QJsonObject{{u"across"_s, settings.value(u"view/bundleDiameters"_s, true).toBool()},
                                    {u"factory"_s, settings.value(u"view/factoryHarness"_s, true).toBool()},
                                    {u"single"_s, settings.value(u"view/layoutWires"_s).toString() == "single"_L1}}},
            {u"picked"_s, QJsonObject{{u"nodes"_s, arrayOf(s.layoutNodes)}, {u"segments"_s, arrayOf(s.layoutSegments)},
                                      {u"accessories"_s, arrayOf(s.accessories)}, {u"notes"_s, arrayOf(s.notes)}}}};
}

QJsonObject layoutEdit(Document *document, SelectionModel *selection, const QJsonObject &change)
{
    HarnessModel *model = document->model();
    QUndoStack *stack = document->undoStack();
    const Units units = model->harness().info.units;
    const QString op = change[u"op"].toString().mid(7);
    const QString id = change[u"id"].toString();
    if (op == "select"_L1) {
        Selection s;
        s.layoutNodes = setOf(change[u"nodes"]);
        s.layoutSegments = setOf(change[u"segments"]);
        s.accessories = setOf(change[u"accessories"]);
        s.notes = setOf(change[u"notes"]);
        selection->setSelection(s);
    } else if (op == "move"_L1) {
        return move(document, change);
    } else if (op == "branch"_L1) {
        return branch(document, selection, change);
    } else if (op == "place"_L1) {
        return place(document, selection, change);
    } else if (op == "point"_L1) { // a branch point, in a segment if one is given
        UndoBatch batch(stack, Tr::tr("Add branch point"));
        const QString nodeId = addPoint(model, batch, pointOf(change[u"at"]), change[u"segment"].toString());
        select(selection, EntityKind::LayoutNode, nodeId);
        return {{u"point"_s, nodeId}};
    } else if (op == "bend"_L1) { // "through": the middle of the curve, or null for straight
        const LayoutSegment *current = model->find<LayoutSegment>(id);
        if (!current)
            return {};
        LayoutSegment updated = *current;
        updated.bend = change[u"through"].isArray()
                           ? bendThroughMidpoint(model->find<LayoutNode>(current->nodeA)->position,
                                                 model->find<LayoutNode>(current->nodeB)->position, pointOf(change[u"through"]))
                           : std::nullopt;
        if (updated != *current)
            stack->push(new UpdateEntityCommand<LayoutSegment>(model, updated, updated.bend ? Tr::tr("Curve branch") : Tr::tr("Straighten branch")));
    } else if (op == "length"_L1) {
        const LayoutSegment *current = model->find<LayoutSegment>(id);
        const QString text = change[u"text"].toString().trimmed();
        const std::optional<double> mm = text.isEmpty() ? std::optional(0.0) : parseLength(text, units);
        if (!mm)
            return failed(notALengthText(text, units));
        if (!current)
            return {};
        // A splice drawn as a stub off the loom goes that far along it.
        LayoutView *view = originalView(document);
        if (view && *mm > 0 && !spliceOfStub(model->harness(), id).isEmpty() && view->placeSpliceAlongLoom(id, *mm))
            return {};
        LayoutSegment updated = *current;
        updated.lengthMm = *mm;
        if (updated != *current)
            stack->push(new UpdateEntityCommand<LayoutSegment>(model, updated, Tr::tr("Set branch length")));
    } else if (op == "distance"_L1) { // how far along its bundle a splice sits
        const LayoutNode *node = model->find<LayoutNode>(id);
        const LayoutSegment *from = node ? measuredFrom(model, *node) : nullptr;
        const QString text = change[u"text"].toString().trimmed();
        if (!from || text.isEmpty())
            return {};
        const std::optional<double> mm = parseLength(text, units);
        if (!mm)
            return failed(notALengthText(text, units));
        if (std::abs(from->lengthMm - *mm) < 0.005)
            return {};
        auto command = setDistanceAlongRun(model, id, from->id, *mm);
        if (!command)
            return failed(Tr::tr("The splice has to sit inside the bundle: enter less than the bundle's length."));
        stack->push(command.release());
    } else if (op == "accessory"_L1) {
        return addAccessory(document, selection, change[u"segment"].toString(), change[u"along"].toDouble(),
                            change[u"kind"].toString() == "tie"_L1 ? AccessoryKind::Tie : AccessoryKind::Label);
    } else if (op == "tieAt"_L1) { // on the fullest branch at a point, at the point's end
        const auto usage = calc::wiresBySegment(model->harness(), calc::LayoutGraph(model->harness()));
        const LayoutSegment *best = nullptr;
        for (const LayoutSegment *g : segmentsAt(model->harness(), id)) {
            if (!best || usage.value(g->id).size() > usage.value(best->id).size())
                best = g;
        }
        return best ? addAccessory(document, selection, best->id, best->nodeA == id ? 0 : 1, AccessoryKind::Tie) : QJsonObject();
    } else if (op == "slide"_L1) {
        const LayoutAccessory *current = model->find<LayoutAccessory>(id);
        const LayoutSegment *g = current ? model->find<LayoutSegment>(current->segmentId) : nullptr;
        if (!g)
            return {};
        LayoutAccessory updated = *current;
        updated.offsetMm = std::round(std::clamp(change[u"along"].toDouble(), 0.0, 1.0) * g->lengthMm * 10) / 10;
        if (updated != *current)
            stack->push(new UpdateEntityCommand<LayoutAccessory>(model, updated, Tr::tr("Move label or tie")));
    } else if (op == "note"_L1) {
        const QString text = change[u"text"].toString().trimmed();
        if (id.isEmpty() && !text.isEmpty()) {
            Note note;
            note.id = newId();
            note.canvas = NoteCanvas::Layout;
            note.text = text;
            note.position = pointOf(change[u"at"]);
            const QString noteId = note.id;
            stack->push(new AddEntityCommand<Note>(model, std::move(note), {}, Tr::tr("Add note")));
            select(selection, EntityKind::Note, noteId);
        } else if (auto command = setNoteText(model, id, text)) {
            stack->push(command.release());
        }
    } else if (op == "flag"_L1) {
        const Note *note = model->find<Note>(id);
        if (!note || note->flag == change[u"on"].toBool())
            return {};
        Note updated = *note;
        updated.flag = !note->flag;
        stack->push(new UpdateEntityCommand<Note>(model, updated, updated.flag ? Tr::tr("Flag note") : Tr::tr("Unflag note")));
    } else if (op == "delete"_L1) {
        const Selection s = selection->selection();
        if (!s.layoutNodes.isEmpty() || !s.layoutSegments.isEmpty() || !s.notes.isEmpty() || !s.accessories.isEmpty())
            stack->push(removeLayoutItems(model, s.layoutNodes, s.layoutSegments, s.notes, s.accessories).release());
    } else {
        return failed(Tr::tr("Unknown change \"%1\".").arg(op));
    }
    return {};
}

} // namespace tbh::app::web
