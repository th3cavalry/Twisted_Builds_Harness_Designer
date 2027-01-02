// SPDX-License-Identifier: GPL-3.0-or-later
// The data the web page's own screens show and change (ui/WebData.h).
#include "Document.h"
#include "model/Components.h"
#include "SelectionModel.h"
#include "ui/WebChecks.h"
#include "ui/WebData.h"
#include "ui/WebLayout.h"
#include "ui/WebSchematic.h"
#include "ui/WebSizing.h"
#include "schematic/SchematicView.h"

#include <QStandardPaths>
#include <QTemporaryDir>
#include <QTest>
#include <QUndoStack>

using namespace tbh;
using namespace tbh::app;
using namespace Qt::StringLiterals;

namespace {

Connector connector(const QString &id, int pins)
{
    Connector c;
    c.id = id;
    c.label = id.toUpper();
    for (int i = 1; i <= pins; ++i)
        c.pins.push_back(Pin{id + QString::number(i), QString::number(i), {}, {}, {}, false, {}, {}, {}});
    return c;
}

// A (3 pins) -- 254 mm (10 in) -- B (2 pins); w1 joins pin 1 of each. Splice S1 is not in the layout.
Harness small()
{
    Harness h;
    h.info.units = Units::Inches;
    h.settings.lengthRoundingIncrementMm = 0;
    h.connectors = {connector(u"a"_s, 3), connector(u"b"_s, 2)};
    Splice s;
    s.id = u"s1"_s;
    s.label = u"S1"_s;
    h.splices = {s};
    Wire w;
    w.id = u"w1"_s;
    w.name = u"IGN"_s;
    w.circuitId = u"C001"_s;
    w.endA = PinRef{u"a"_s, u"a1"_s};
    w.endB = PinRef{u"b"_s, u"b1"_s};
    w.baseColor = u"RED"_s;
    w.gauge = {18, GaugeSystem::Awg};
    w.extra = {{u"later"_s, 1}};
    h.wires = {w};
    h.layoutNodes = {LayoutNode{u"n1"_s, LayoutNodeType::Connector, u"a"_s, {}, {}, {}},
                     LayoutNode{u"n2"_s, LayoutNodeType::Connector, u"b"_s, {}, {}, {}}};
    LayoutSegment g;
    g.id = u"g1"_s;
    g.nodeA = u"n1"_s;
    g.nodeB = u"n2"_s;
    g.lengthMm = 254;
    h.layoutSegments = {g};
    return h;
}

} // namespace

class TestWebData : public QObject
{
    Q_OBJECT

    Document *m_document = nullptr;
    SelectionModel *m_selection = nullptr;

    HarnessModel *model() { return m_document->model(); }
    QJsonObject change(QJsonObject o) { return web::edit(m_document, m_selection, o); }
    QJsonObject set(const QString &kind, const QString &id, const QJsonObject &values, const QJsonObject &lengths = {})
    {
        return change({{u"op"_s, u"set"_s}, {u"kind"_s, kind}, {u"ids"_s, QJsonArray{id}}, {u"set"_s, values}, {u"lengths"_s, lengths}});
    }
    QJsonObject pick(const QString &kind, const QString &id)
    {
        change({{u"op"_s, u"select"_s}, {u"kind"_s, kind}, {u"id"_s, id}});
        return web::selectionData(m_document, m_selection);
    }

private slots:
    void initTestCase()
    {
        QCoreApplication::setOrganizationName(u"tbh-tests"_s);
        QCoreApplication::setApplicationName(u"webdata"_s);
        QStandardPaths::setTestModeEnabled(true);
    }
    void init()
    {
        m_document = new Document(this);
        m_selection = new SelectionModel(m_document->model(), m_document);
        model()->reset(small());
    }
    void cleanup() { delete m_document; }

    void showsWhatIsSelected()
    {
        QCOMPARE(web::selectionData(m_document, m_selection)[u"kind"].toString(), u"harness"_s);
        const QJsonObject wire = pick(u"wire"_s, u"w1"_s);
        QCOMPARE(wire[u"kind"].toString(), u"wire"_s);
        QCOMPARE(wire[u"items"][0][u"name"].toString(), u"IGN"_s);
        QCOMPARE(wire[u"summary"][u"length"].toString(), u"10 in"_s); // 254 mm / 25.4
        const QJsonObject connector = pick(u"connector"_s, u"a"_s);
        QCOMPARE(connector[u"items"][0][u"pins"].toArray().size(), 3);
        QVERIFY(!connector[u"items"][0][u"pins"][0][u"wired"].toString().isEmpty());
        QCOMPARE(connector[u"items"][0][u"pins"][0][u"wires"][0][u"base"].toString(), u"RED"_s);
    }

    void changesOneThingAsOneStep()
    {
        QCOMPARE(set(u"wire"_s, u"w1"_s, {{u"baseColor"_s, u"BLU"_s}, {u"gauge"_s, QJsonObject{{u"value"_s, 16}, {u"system"_s, u"awg"_s}}}}), QJsonObject());
        const Wire after = *model()->find<Wire>(u"w1"_s);
        QCOMPARE(after.baseColor, u"BLU"_s);
        QCOMPARE(after.gauge.value, 16.0);
        QCOMPARE(after.name, u"IGN"_s);              // the rest stays
        QCOMPARE(after.extra[u"later"].toInt(), 1); // and so does what a newer version wrote
        QCOMPARE(m_document->undoStack()->count(), 1);
        change({{u"op"_s, u"undo"_s}});
        QCOMPARE(model()->harness(), small());
        // Nothing changed: no undo step to skip over.
        set(u"wire"_s, u"w1"_s, {{u"baseColor"_s, u"RED"_s}});
        QVERIFY(!m_document->undoStack()->canUndo());
    }

    void readsLengthsAsTyped()
    {
        QCOMPARE(set(u"segment"_s, u"g1"_s, {}, {{u"lengthMm"_s, u"12 1/2"_s}}), QJsonObject());
        QCOMPARE(model()->find<LayoutSegment>(u"g1"_s)->lengthMm, 317.5); // 12.5 * 25.4
        QVERIFY(set(u"segment"_s, u"g1"_s, {}, {{u"lengthMm"_s, u"long"_s}}).contains(u"error"));
        QCOMPARE(model()->find<LayoutSegment>(u"g1"_s)->lengthMm, 317.5);
        set(u"wire"_s, u"w1"_s, {}, {{u"lengthOverrideMm"_s, u"20"_s}});
        QCOMPARE(*model()->find<Wire>(u"w1"_s)->lengthOverrideMm, 508.0); // 20 * 25.4
        set(u"wire"_s, u"w1"_s, {}, {{u"lengthOverrideMm"_s, QString()}});
        QVERIFY(!model()->find<Wire>(u"w1"_s)->lengthOverrideMm);
    }

    void changesHarnessAndNestedSettings()
    {
        set(u"harness"_s, {}, {{u"name"_s, u"Swap"_s}, {u"settings.serviceLoopPercent"_s, 3}},
            {{u"settings.stripAllowanceMm.pin"_s, u"1/2"_s}});
        QCOMPARE(model()->harness().info.name, u"Swap"_s);
        QCOMPARE(model()->harness().settings.serviceLoopPercent, 3.0);
        QCOMPARE(model()->harness().settings.stripAllowanceMm.at(EndType::Pin), 12.7); // 0.5 * 25.4
        set(u"splice"_s, u"s1"_s, {{u"covering"_s, QJsonObject{{u"kind"_s, u"tape"_s}, {u"lengthMm"_s, 25.4}}}});
        QCOMPARE(model()->find<Splice>(u"s1"_s)->covering.kind, SpliceCoveringKind::Tape);
        set(u"splice"_s, u"s1"_s, {}, {{u"covering.lengthMm"_s, u"2"_s}});
        QCOMPARE(model()->find<Splice>(u"s1"_s)->covering.lengthMm, 50.8); // 2 * 25.4
        set(u"splice"_s, u"s1"_s, {{u"covering"_s, QJsonValue::Null}});
        QCOMPARE(model()->find<Splice>(u"s1"_s)->covering.kind, SpliceCoveringKind::None);
    }

    void editsPinsAndWiring()
    {
        auto cell = [](int row, const QString &field, const QString &text) {
            return QJsonObject{{u"row"_s, row}, {u"field"_s, field}, {u"text"_s, text}};
        };
        QJsonObject pins{{u"op"_s, u"pins"_s}, {u"id"_s, u"a"_s}};
        pins[u"cells"] = QJsonArray{cell(1, u"circuitText"_s, u"12V+"_s), cell(1, u"wired"_s, u"S1"_s), cell(2, u"plugPartNumber"_s, u"114017"_s)};
        QCOMPARE(change(pins), QJsonObject());
        QCOMPARE(model()->harness().wires.size(), size_t(2));
        const Connector a = *model()->find<Connector>(u"a"_s);
        QCOMPARE(a.pins[1].circuitText, u"12V+"_s);
        QVERIFY(a.pins[2].isCavityPlug);
        QCOMPARE(m_document->undoStack()->count(), 1);
        pins[u"cells"] = QJsonArray{cell(1, u"wired"_s, u"NOPE : 4"_s)};
        QVERIFY(change(pins).contains(u"error"));
        // Taking a wire away asks first.
        pins[u"cells"] = QJsonArray{cell(0, u"wired"_s, QString())};
        QVERIFY(change(pins).contains(u"ask"));
        QCOMPARE(model()->harness().wires.size(), size_t(2));
        pins[u"sure"] = true;
        QCOMPARE(change(pins), QJsonObject());
        QCOMPARE(model()->harness().wires.size(), size_t(1));
    }

    void asksBeforeAPinWithAWireGoes()
    {
        Harness h = small();
        std::get<PinRef>(h.wires[0].endA).pinId = u"a3"_s;
        model()->reset(h);
        QJsonObject count{{u"op"_s, u"pinCount"_s}, {u"id"_s, u"a"_s}, {u"count"_s, 2}};
        QVERIFY(change(count)[u"ask"].toString().contains(u"IGN"_s));
        QCOMPARE(model()->find<Connector>(u"a"_s)->pins.size(), size_t(3));
        count[u"sure"] = true;
        change(count);
        QCOMPARE(model()->find<Connector>(u"a"_s)->pins.size(), size_t(2));
        QVERIFY(model()->harness().wires.empty());
    }

    void housingFromTheLibraryFillsPins()
    {
        Library library;
        ConnectorPart part;
        part.partNumber = u"DT06-4S"_s;
        part.manufacturer = u"TE"_s;
        part.family = u"Deutsch DT"_s;
        part.cavityLabels = {u"A"_s, u"B"_s, u"C"_s, u"D"_s};
        library.connectorParts = {part};
        model()->setUserLibrary(library);
        set(u"connector"_s, u"a"_s, {{u"partNumber"_s, u"DT06-4S"_s}});
        const Connector a = *model()->find<Connector>(u"a"_s);
        QCOMPARE(a.manufacturer, u"TE"_s);
        QCOMPARE(a.pins.size(), size_t(4));
        QCOMPARE(a.pins[3].label, u"D"_s);
        QCOMPARE(model()->harness().wires.size(), size_t(1)); // pin 1 is now A, still wired
        QCOMPARE(web::choices(m_document, {{u"what"_s, u"housings"_s}}).size(), 1);
        const QJsonObject offered = web::choices(m_document, {{u"what"_s, u"housings"_s}})[0].toObject();
        QCOMPARE(offered[u"labels"].toArray().size(), 4); // what a new module's plug is made from
        QCOMPARE(offered[u"maker"].toString(), u"TE"_s);
    }

    void drawsTheLayout()
    {
        const QJsonObject o = web::layoutData(m_document, m_selection);
        QCOMPARE(o[u"nodes"].toArray().size(), 2);
        QCOMPARE(o[u"segments"][0][u"length"].toString(), u"10 in"_s);
        QCOMPARE(o[u"segments"][0][u"wires"].toArray(), QJsonArray{0});
        QCOMPARE(o[u"unplaced"].toArray().size(), 1);
        QCOMPARE(o[u"unplaced"][0][u"ref"].toString(), u"s1"_s);
    }

    void placesASpliceInsideABranch()
    {
        change({{u"op"_s, u"layout.move"_s}, {u"nodes"_s, QJsonObject{{u"n2"_s, QJsonArray{200, 0}}}}});
        change({{u"op"_s, u"layout.place"_s}, {u"refs"_s, QJsonArray{QJsonObject{{u"ref"_s, u"s1"_s}, {u"at"_s, QJsonArray{50, 80}}}}}});
        const QString splice = *m_selection->selection().layoutNodes.begin();
        const QJsonObject reply = change({{u"op"_s, u"layout.move"_s}, {u"nodes"_s, QJsonObject{{splice, QJsonArray{50, 2}}}}, {u"segment"_s, u"g1"_s}});
        QCOMPARE(reply[u"distance"].toString(), splice); // asks how far along
        QCOMPARE(model()->harness().layoutSegments.size(), size_t(2));
        QCOMPARE(model()->find<LayoutNode>(splice)->position, QPointF(50, 0)); // onto the line
        QCOMPARE(change({{u"op"_s, u"layout.distance"_s}, {u"id"_s, splice}, {u"text"_s, u"3"_s}}), QJsonObject());
        QCOMPARE(model()->find<LayoutSegment>(u"g1"_s)->lengthMm, 76.2); // 3 * 25.4
        QCOMPARE(model()->harness().layoutSegments[0].lengthMm + model()->harness().layoutSegments[1].lengthMm, 254.0);
        QVERIFY(change({{u"op"_s, u"layout.distance"_s}, {u"id"_s, splice}, {u"text"_s, u"30"_s}}).contains(u"error"));
    }

    void branchesOffABranch()
    {
        change({{u"op"_s, u"layout.move"_s}, {u"nodes"_s, QJsonObject{{u"n2"_s, QJsonArray{200, 0}}}}});
        change({{u"op"_s, u"layout.point"_s}, {u"at"_s, QJsonArray{100, 90}}});
        const QString point = *m_selection->selection().layoutNodes.begin();
        const int before = m_document->undoStack()->count();
        const QJsonObject reply = change({{u"op"_s, u"layout.branch"_s}, {u"from"_s, point}, {u"segment"_s, u"g1"_s}, {u"at"_s, QJsonArray{100, 3}}});
        QCOMPARE(m_document->undoStack()->count(), before + 1);
        QCOMPARE(model()->harness().layoutNodes.size(), size_t(4));
        QCOMPARE(model()->harness().layoutSegments.size(), size_t(3));
        const QString added = reply[u"length"].toString();
        change({{u"op"_s, u"layout.length"_s}, {u"id"_s, added}, {u"text"_s, u"4 1/2"_s}});
        QCOMPARE(model()->find<LayoutSegment>(added)->lengthMm, 114.3); // 4.5 * 25.4
        // Dropped back onto the point in the trunk, the two points become one.
        const LayoutSegment s = *model()->find<LayoutSegment>(added);
        change({{u"op"_s, u"layout.move"_s}, {u"nodes"_s, QJsonObject{{s.nodeA, QJsonArray{100, 0}}}}, {u"point"_s, s.nodeB}});
        QCOMPARE(model()->harness().layoutNodes.size(), size_t(3));
    }

    // Started on nothing, a branch makes its own first point: one step to undo.
    void branchesFromAnywhere()
    {
        change({{u"op"_s, u"layout.move"_s}, {u"nodes"_s, QJsonObject{{u"n2"_s, QJsonArray{200, 0}}}}});
        const size_t nodes = model()->harness().layoutNodes.size();
        const size_t segments = model()->harness().layoutSegments.size();
        const int before = m_document->undoStack()->count();
        const QString added = change({{u"op"_s, u"layout.branch"_s}, {u"start"_s, QJsonArray{50, 90}}, {u"to"_s, u"n2"_s}, {u"at"_s, QJsonArray{200, 0}}})[u"length"].toString();
        QCOMPARE(m_document->undoStack()->count(), before + 1);
        QCOMPARE(model()->harness().layoutNodes.size(), nodes + 1);
        const LayoutSegment *s = model()->find<LayoutSegment>(added);
        QVERIFY(s && s->nodeB == u"n2"_s);
        QCOMPARE(model()->find<LayoutNode>(s->nodeA)->position, QPointF(50, 90));
        m_document->undoStack()->undo();
        QCOMPARE(model()->harness().layoutNodes.size(), nodes);
        // Out of the middle of a branch, to nowhere in particular.
        change({{u"op"_s, u"layout.branch"_s}, {u"start"_s, QJsonArray{100, 3}}, {u"startSegment"_s, u"g1"_s}, {u"at"_s, QJsonArray{100, 90}}});
        QCOMPARE(model()->harness().layoutNodes.size(), nodes + 2);
        QCOMPARE(model()->harness().layoutSegments.size(), segments + 2);
        // Into the branch it comes out of is no branch.
        QVERIFY(change({{u"op"_s, u"layout.branch"_s}, {u"start"_s, QJsonArray{20, 0}}, {u"startSegment"_s, u"g1"_s}, {u"segment"_s, u"g1"_s}, {u"at"_s, QJsonArray{60, 0}}}).isEmpty());
        QCOMPARE(model()->harness().layoutNodes.size(), nodes + 2);
    }

    void labelsTiesNotesAndBends()
    {
        change({{u"op"_s, u"layout.move"_s}, {u"nodes"_s, QJsonObject{{u"n2"_s, QJsonArray{200, 0}}}}});
        change({{u"op"_s, u"layout.accessory"_s}, {u"segment"_s, u"g1"_s}, {u"along"_s, 0.5}, {u"kind"_s, u"tie"_s}});
        QCOMPARE(model()->harness().accessories[0].offsetMm, 127.0); // half of 254
        change({{u"op"_s, u"layout.slide"_s}, {u"id"_s, model()->harness().accessories[0].id}, {u"along"_s, 0.25}});
        QCOMPARE(model()->harness().accessories[0].offsetMm, 63.5); // a quarter of 254
        change({{u"op"_s, u"layout.bend"_s}, {u"id"_s, u"g1"_s}, {u"through"_s, QJsonArray{100, 40}}});
        QCOMPARE(*model()->find<LayoutSegment>(u"g1"_s)->bend, QPointF(0.5, 0.4)); // control at (100, 80)
        change({{u"op"_s, u"layout.bend"_s}, {u"id"_s, u"g1"_s}});
        QVERIFY(!model()->find<LayoutSegment>(u"g1"_s)->bend);
        change({{u"op"_s, u"layout.note"_s}, {u"at"_s, QJsonArray{10, 20}}, {u"text"_s, u"Heat here"_s}});
        QCOMPARE(web::selectionData(m_document, m_selection)[u"kind"].toString(), u"note"_s);
        change({{u"op"_s, u"layout.delete"_s}});
        QVERIFY(model()->harness().notes.empty());
    }

    void makesCables()
    {
        Harness h = small();
        Wire w = h.wires[0];
        w.id = u"w2"_s;
        w.circuitId = u"C002"_s;
        w.endA = PinRef{u"a"_s, u"a2"_s};
        w.endB = PinRef{u"b"_s, u"b2"_s};
        h.wires.push_back(w);
        model()->reset(h);
        const QJsonArray both{u"w1"_s, u"w2"_s};
        const int before = m_document->undoStack()->count();
        change({{u"op"_s, u"makeCable"_s}, {u"wires"_s, both}, {u"preset"_s, u"can"_s}});
        QCOMPARE(m_document->undoStack()->count(), before + 1);
        QCOMPARE(model()->harness().cables[0].label, u"CAN 1"_s);
        QCOMPARE(*model()->harness().cables[0].layLengthMm, 25.4);
        QVERIFY(change({{u"op"_s, u"makeCable"_s}, {u"wires"_s, both}}).contains(u"error")); // already in one
        const auto reminders = [&] {
            const QJsonArray list = web::selectionData(m_document, m_selection)[u"problems"].toArray();
            return std::count_if(list.begin(), list.end(), [](const QJsonValue &p) { return !p[u"cable"].isUndefined(); });
        };
        QVERIFY(web::selectionData(m_document, m_selection)[u"can"].toBool());
        QCOMPARE(reminders(), 1);
        const QString id = model()->harness().cables[0].id;
        set(u"cable"_s, id, {{u"canEnds"_s, u"modules"_s}});
        QCOMPARE(reminders(), 0);
        QCOMPARE(web::selectionData(m_document, m_selection)[u"items"][0][u"canEnds"].toString(), u"modules"_s);
        change({{u"op"_s, u"shield"_s}, {u"id"_s, id}});
        QVERIFY(model()->harness().cables[0].shielded());
        QCOMPARE(web::layoutData(m_document, m_selection)[u"cables"][0].toString(), u"shield"_s);
        change({{u"op"_s, u"shield"_s}, {u"id"_s, id}});
        QVERIFY(!model()->harness().cables[0].shielded());
        change({{u"op"_s, u"ungroup"_s}, {u"id"_s, id}});
        QVERIFY(model()->harness().cables.empty());
        QCOMPARE(model()->harness().wires.size(), size_t(2));
        change({{u"op"_s, u"makeCable"_s}, {u"wires"_s, both}, {u"preset"_s, u"shielded"_s}});
        QVERIFY(model()->harness().cables[0].shielded());
        change({{u"op"_s, u"undo"_s}});
        QVERIFY(model()->harness().cables.empty()); // one step
        QCOMPARE(model()->harness().wires.size(), size_t(2));
    }

    void joinsEnds()
    {
        model()->reset(small());
        const auto pin = [](const QString &c, const QString &p) { return QJsonObject{{u"pin"_s, QJsonArray{c, p}}}; };
        const QJsonObject splice{{u"splice"_s, u"s1"_s}};
        const int before = m_document->undoStack()->count();
        const QJsonArray wires{QJsonObject{{u"from"_s, pin(u"a"_s, u"a2"_s)}, {u"to"_s, splice}, {u"name"_s, u"CAN high"_s}, {u"base"_s, u"BLU"_s}, {u"stripe"_s, u"RED"_s}},
                               QJsonObject{{u"from"_s, pin(u"b"_s, u"b2"_s)}, {u"to"_s, splice}}};
        QVERIFY(change({{u"op"_s, u"join"_s}, {u"wires"_s, wires}}).isEmpty());
        QCOMPARE(model()->harness().wires.size(), size_t(3)); // small() has one
        QCOMPARE(m_document->undoStack()->count(), before + 1); // one step for both
        const Wire &made = model()->harness().wires[1];
        QCOMPARE(made.name, u"CAN high"_s);
        QCOMPARE(made.baseColor, u"BLU"_s);
        QCOMPARE(made.gauge.value, 0.0); // not known
        QVERIFY(made.endB == WireEnd(SpliceRef{u"s1"_s}));
        change({{u"op"_s, u"undo"_s}});
        QCOMPARE(model()->harness().wires.size(), size_t(1));
        // An end that is gone, or a wire to itself, adds nothing.
        for (const QJsonObject &to : {pin(u"a"_s, u"zz"_s), pin(u"a"_s, u"a2"_s), QJsonObject()}) {
            const QJsonArray bad{wires[0], QJsonObject{{u"from"_s, pin(u"a"_s, u"a2"_s)}, {u"to"_s, to}}};
            QVERIFY(change({{u"op"_s, u"join"_s}, {u"wires"_s, bad}}).contains(u"error"));
            QCOMPARE(model()->harness().wires.size(), size_t(1));
        }
    }

    void updatesBlocks()
    {
        Harness h = small();
        h.connectors[0].pins[0].circuitText = u"IGN"_s; // wire w1 is named IGN
        h.connectors[0].extra = {{u"later"_s, 1}};
        model()->reset(h);
        const int before = m_document->undoStack()->count();
        const QJsonObject from{{u"id"_s, u"x"_s}, {u"revision"_s, 2}};
        change({{u"op"_s, u"updateBlock"_s},
                {u"connectors"_s, QJsonArray{QJsonObject{{u"id"_s, u"a"_s}, {u"block"_s, from}, {u"pins"_s, QJsonArray{QJsonObject{{u"id"_s, u"a1"_s}, {u"circuitText"_s, u"KL15"_s}}}}},
                                             QJsonObject{{u"id"_s, u"gone"_s}}}},
                {u"splices"_s, QJsonArray{QJsonObject{{u"id"_s, u"s1"_s}, {u"block"_s, from}}}}});
        QCOMPARE(m_document->undoStack()->count(), before + 1);
        const Connector &c = model()->harness().connectors[0];
        QCOMPARE(c.pins[0].circuitText, u"KL15"_s);
        QCOMPARE(c.extra[u"block"][u"revision"].toInt(), 2);
        QCOMPARE(c.extra[u"later"].toInt(), 1);
        QCOMPARE(model()->harness().wires[0].name, u"KL15"_s); // it followed the pin
        QCOMPARE(model()->harness().splices[0].extra[u"block"][u"revision"].toInt(), 2);
        change({{u"op"_s, u"undo"_s}});
        QCOMPARE(model()->harness().connectors[0].pins[0].circuitText, u"IGN"_s);
        QVERIFY(!model()->harness().connectors[0].extra.contains(u"block"));
    }

    void editsAsASpreadsheet()
    {
        model()->reset(small());
        QJsonObject t = web::tableData(m_document);
        QCOMPARE(t[u"wires"].toArray().size(), 1);
        QCOMPARE(t[u"wires"][0][u"a"].toArray(), (QJsonArray{u"a"_s, u"a1"_s}));
        QCOMPARE(t[u"wires"][0][u"size"].toString(), u"18 AWG"_s);
        QCOMPARE(t[u"wires"][0][u"length"].toString(), u"10 in"_s);
        QCOMPARE(t[u"connectors"][0][u"pins"].toArray().size(), 3);
        const auto pinEnd = [](const QString &c, const QString &p) { return QJsonObject{{u"type"_s, u"pin"_s}, {u"connectorId"_s, c}, {u"pinId"_s, p}}; };
        // A new plug, a pin more on B, two new wires, w1 moved and renamed: one step.
        const int before = m_document->undoStack()->count();
        const QJsonObject done = change({
            {u"op"_s, u"table"_s},
            {u"connectors"_s, QJsonArray{QJsonObject{{u"id"_s, u"n"_s}, {u"label"_s, u"Fan"_s}, {u"pins"_s, QJsonArray{QJsonObject{{u"id"_s, u"n-1"_s}, {u"label"_s, u"1"_s}}}}}}},
            {u"freeEnds"_s, QJsonArray{QJsonObject{{u"id"_s, u"f"_s}, {u"kind"_s, u"eyelet"_s}, {u"label"_s, u"Ground"_s}}}},
            {u"pins"_s, QJsonArray{QJsonObject{{u"connector"_s, u"b"_s}, {u"id"_s, u"b9"_s}, {u"label"_s, u"9"_s}}}},
            {u"wires"_s, QJsonArray{QJsonObject{{u"id"_s, u"w1"_s}, {u"set"_s, QJsonObject{{u"endB"_s, pinEnd(u"b"_s, u"b9"_s)}}}},
                                    QJsonObject{{u"id"_s, u"w2"_s}, {u"set"_s, QJsonObject{{u"name"_s, u"Fan +"_s}, {u"endA"_s, pinEnd(u"a"_s, u"a2"_s)}, {u"endB"_s, pinEnd(u"n"_s, u"n-1"_s)}}}, {u"lengths"_s, QJsonObject{{u"lengthOverrideMm"_s, u"4"_s}}}},
                                    QJsonObject{{u"id"_s, u"w3"_s}, {u"set"_s, QJsonObject{{u"endA"_s, pinEnd(u"a"_s, u"a3"_s)}, {u"endB"_s, QJsonObject{{u"type"_s, u"free"_s}, {u"freeEndId"_s, u"f"_s}}}}}}}},
            {u"names"_s, QJsonArray{QJsonObject{{u"id"_s, u"w1"_s}, {u"name"_s, u"Key"_s}}}}});
        QCOMPARE(done, QJsonObject());
        QCOMPARE(m_document->undoStack()->count(), before + 1);
        const Harness &h = model()->harness();
        QCOMPARE(h.connectors.size(), size_t(3));
        QCOMPARE(h.connectors[1].pins.back().label, u"9"_s);
        QCOMPARE(h.wires.size(), size_t(3));
        QCOMPARE(h.wires[0].name, u"Key"_s);
        QVERIFY(h.wires[0].endB == WireEnd(PinRef{u"b"_s, u"b9"_s}));
        QCOMPARE(h.wires[0].extra[u"later"].toInt(), 1);
        QCOMPARE(h.wires[1].lengthOverrideMm.value_or(0), 101.6); // 4 in
        QVERIFY(!h.wires[1].circuitId.isEmpty());
        QCOMPARE(h.connectors[0].pins[1].circuitText, u"Fan +"_s);
        QVERIFY(h.schematic.placements.contains(u"n"_s));
        // Nothing half done when something is wrong.
        QVERIFY(change({{u"op"_s, u"table"_s}, {u"wires"_s, QJsonArray{QJsonObject{{u"id"_s, u"w9"_s}, {u"set"_s, QJsonObject{{u"endA"_s, pinEnd(u"a"_s, u"zz"_s)}, {u"endB"_s, pinEnd(u"n"_s, u"n-1"_s)}}}}}}}).contains(u"error"));
        QCOMPARE(m_document->undoStack()->count(), before + 1);
        change({{u"op"_s, u"table"_s}, {u"remove"_s, QJsonArray{u"w2"_s, u"w3"_s}}});
        QCOMPARE(model()->harness().wires.size(), size_t(1));
        change({{u"op"_s, u"undo"_s}});
        change({{u"op"_s, u"undo"_s}});
        QCOMPARE(model()->harness().connectors.size(), size_t(2));
        QCOMPARE(model()->harness().wires[0].name, u"IGN"_s);
    }

    void warnsOfLaterFirmware()
    {
        const auto warnings = [this] {
            int n = 0;
            for (const QJsonValue &p : web::selectionData(m_document, m_selection)[u"problems"].toArray())
                n += p[u"text"].toString().contains(u"does nothing before firmware 2.0 (DPO 1)"_s);
            return n;
        };
        Harness h = small();
        h.connectors[0].pins[0].notes = u"Not listed by the maker\nWith firmware 2.0 or later: DPO 1"_s; // has wire w1
        h.connectors[0].pins[1].notes = h.connectors[0].pins[0].notes;                                      // has none
        model()->reset(h);
        QCOMPARE(warnings(), 0); // a note a person wrote, not a module's
        h.connectors[0].extra = {{u"block"_s, QJsonObject{{u"id"_s, u"x"_s}, {u"firmware"_s, QString()}}}};
        model()->reset(h);
        QCOMPARE(warnings(), 1);
    }

    void takesOut()
    {
        model()->reset(small());
        change({{u"op"_s, u"takeOut"_s}, {u"connectors"_s, QJsonArray{u"a"_s}}});
        QCOMPARE(model()->harness().connectors.size(), size_t(1));
        QVERIFY(model()->harness().wires.empty()); // its one wire was on a
        QCOMPARE(model()->harness().splices.size(), size_t(1));
        change({{u"op"_s, u"undo"_s}});
        QCOMPARE(model()->harness().wires.size(), size_t(1));
    }

    void leavesUnknownsBlank()
    {
        // A harness drawn from a pin table: no size on the wire, nothing laid out.
        Harness h = small();
        h.wires[0].gauge = {0, GaugeSystem::Mm2};
        h.layoutNodes.clear();
        h.layoutSegments.clear();
        model()->reset(h);
        pick(u"wire"_s, u"w1"_s);
        QJsonObject data = web::selectionData(m_document, m_selection);
        QCOMPARE(data[u"problems"].toArray().first()[u"text"].toString(), u"Nothing is laid out yet, so the wires have no lengths."_s);
        for (const QJsonValue &p : data[u"problems"].toArray())
            QVERIFY(!p[u"text"].toString().contains(u"not routed"_s));
        QCOMPARE(data[u"summary"][u"diameter"].toString(), QString());
        // No size, so no verdict: a drop of 0 V would read as a pass.
        set(u"wire"_s, u"w1"_s, {{u"loadAmps"_s, 40}});
        const QJsonObject drop = web::selectionData(m_document, m_selection)[u"summary"][u"drop"].toObject();
        QCOMPARE(drop[u"text"].toString(), u"Needs the wire's size."_s);
        QVERIFY(!drop.contains(u"ok"));
    }

    void namesWires()
    {
        // A1 -- S1 -- B1 and S1 -- C1: naming A1's wire fills A1 only; B1 and C1 are other branches of a shared splice.
        Harness h;
        for (const QString &id : {u"A"_s, u"B"_s, u"C"_s, u"D"_s}) {
            Connector c;
            c.id = c.label = id;
            Pin p;
            p.id = p.label = u"1"_s;
            c.pins.push_back(p);
            h.connectors.push_back(c);
        }
        Splice s;
        s.id = s.label = u"S1"_s;
        h.splices.push_back(s);
        for (const QString &id : {u"A"_s, u"B"_s, u"C"_s}) {
            Wire w;
            w.id = u"w"_s + id;
            w.endA = PinRef{id, u"1"_s};
            w.endB = SpliceRef{s.id};
            h.wires.push_back(w);
        }
        Wire direct;
        direct.id = u"wD"_s;
        direct.endA = PinRef{u"D"_s, u"1"_s};
        direct.endB = PinRef{u"D"_s, u"1"_s};
        model()->reset(h);
        const auto pin = [this](const QString &id) { return model()->find<Connector>(id)->pins.front().circuitText; };
        const auto name = [this](const QString &id) { return model()->find<Wire>(id)->name; };
        const auto call = [this](std::initializer_list<std::pair<QString, QString>> names) {
            QJsonArray wires;
            for (const auto &[id, text] : names)
                wires.append(QJsonObject{{u"id"_s, id}, {u"name"_s, text}});
            change({{u"op"_s, u"nameWires"_s}, {u"wires"_s, wires}});
        };
        call({{u"wA"_s, u"Injector 1"_s}});
        QCOMPARE(name(u"wA"_s), u"Injector 1"_s);
        QCOMPARE(pin(u"A"_s), u"Injector 1"_s);
        QCOMPARE(pin(u"B"_s), QString());
        QCOMPARE(name(u"wB"_s), QString());
        // Another name: its pin follows. Several at once are one undo step.
        call({{u"wA"_s, u"TPS"_s}, {u"wB"_s, u"MAP"_s}});
        QCOMPARE(pin(u"A"_s), u"TPS"_s);
        QCOMPARE(pin(u"B"_s), u"MAP"_s);
        change({{u"op"_s, u"undo"_s}});
        QCOMPARE(pin(u"A"_s), u"Injector 1"_s);
        QCOMPARE(name(u"wB"_s), QString());
        // A pin that says something else keeps it.
        change({{u"op"_s, u"pins"_s}, {u"id"_s, u"C"_s}, {u"cells"_s, QJsonArray{QJsonObject{{u"row"_s, 0}, {u"field"_s, u"circuitText"_s}, {u"text"_s, u"Sensor 5V"_s}}}}});
        call({{u"wC"_s, u"Feed"_s}});
        QCOMPARE(name(u"wC"_s), u"Feed"_s);
        QCOMPARE(pin(u"C"_s), u"Feed"_s); // it was the wire's own name too, filled in from the pin
    }

    void asksOncePerCanBus()
    {
        // Three pairs meet at the splices H and L: one bus, one question. A fourth pair apart from them is another.
        Harness h;
        const auto connector = [&h](const QString &id) {
            Connector c;
            c.id = id;
            c.label = id;
            for (const QString &label : {u"CAN high"_s, u"CAN low"_s}) {
                Pin p;
                p.id = label.right(3).trimmed();
                p.label = p.id;
                p.circuitText = label;
                c.pins.push_back(p);
            }
            h.connectors.push_back(c);
        };
        for (const QString &id : {u"A"_s, u"B"_s, u"C"_s, u"D"_s, u"E"_s})
            connector(id);
        for (const QString &id : {u"H"_s, u"L"_s}) {
            Splice s;
            s.id = s.label = id;
            h.splices.push_back(s);
        }
        const auto pair = [&h](const QString &id, const QString &from, const QString &to) {
            Cable cable;
            cable.id = cable.label = id;
            cable.twisted = true;
            for (int i = 0; i < 2; ++i) {
                const Pin &pin = h.connectors[0].pins[size_t(i)];
                Wire w;
                w.id = id + QString::number(i);
                w.name = pin.circuitText;
                w.endA = PinRef{from, pin.id};
                w.endB = to.isEmpty() ? WireEnd(SpliceRef{h.splices[size_t(i)].id}) : WireEnd(PinRef{to, pin.id});
                h.wires.push_back(w);
                cable.wireIds.push_back(w.id);
            }
            h.cables.push_back(cable);
        };
        pair(u"one"_s, u"A"_s, {});
        pair(u"two"_s, u"B"_s, {});
        pair(u"three"_s, u"C"_s, {});
        pair(u"apart"_s, u"D"_s, u"E"_s);
        model()->reset(h);
        const auto asked = [this] {
            QStringList list;
            for (const QJsonValue &p : web::selectionData(m_document, m_selection)[u"problems"].toArray())
                if (p[u"text"].toString().contains(u"120 ohm"_s))
                    list << p[u"cable"].toString();
            return list;
        };
        QCOMPARE(asked(), (QStringList{u"one"_s, u"apart"_s}));
        set(u"cable"_s, u"three"_s, {{u"canEnds"_s, u"modules"_s}}); // answered on any of them
        QCOMPARE(asked(), QStringList{u"apart"_s});
    }

    void sharesConnectorFaces()
    {
        // A second plug with J1's part number shows the face drawn for J1; a wire's ends bring their connector and pin.
        Harness h = model()->harness();
        QVERIFY(h.connectors.size() >= 2);
        h.connectors[0].partNumber = h.connectors[1].partNumber = u"TEST-1"_s;
        const QString first = h.connectors[0].id, second = h.connectors[1].id;
        model()->reset(h);
        const QJsonObject face{{u"rows"_s, u"1 2"_s}, {u"side"_s, u"wire"_s}, {u"latch"_s, u"top"_s}};
        set(u"connector"_s, first, {{u"face"_s, face}});
        pick(u"connector"_s, first);
        QJsonObject item = web::selectionData(m_document, m_selection)[u"items"].toArray().first().toObject();
        QCOMPARE(item[u"face"].toObject(), face);
        QVERIFY(!item.contains(u"sameFace"));
        // The car maker's own code for the plug is kept beside its name.
        set(u"connector"_s, first, {{u"factoryCode"_s, u"X20008"_s}});
        QCOMPARE(model()->find<Connector>(first)->extra[u"factoryCode"].toString(), u"X20008"_s);
        pick(u"connector"_s, second);
        item = web::selectionData(m_document, m_selection)[u"items"].toArray().first().toObject();
        QCOMPARE(item[u"sameFace"].toObject(), face);
        const Wire wire = model()->harness().wires.front();
        const auto *pin = std::get_if<PinRef>(&wire.endA);
        QVERIFY(pin);
        const Connector *at = model()->find<Connector>(pin->connectorId);
        QString label;
        for (const Pin &p : at->pins)
            if (p.id == pin->pinId)
                label = p.label;
        pick(u"wire"_s, wire.id);
        const QJsonObject end = web::selectionData(m_document, m_selection)[u"summary"][u"endA"].toObject();
        QCOMPARE(end[u"pin"].toString(), label);
        QCOMPARE(end[u"connector"][u"id"].toString(), at->id);
        // Taking the drawing away leaves no trace, and Undo brings it back.
        set(u"connector"_s, first, {{u"face"_s, QJsonValue::Null}});
        QVERIFY(!model()->find<Connector>(first)->extra.contains(u"face"));
        change({{u"op"_s, u"undo"_s}});
        QCOMPARE(model()->find<Connector>(first)->extra[u"face"].toObject(), face);
    }

    void worksOutVoltageDrop()
    {
        // 18 AWG: 0.127 * 92^(18/39) = 1.0237 mm across, 0.8231 mm2. 1 m at 10 A: 10 * 0.01724 / 0.8231 = 0.2095 V.
        const Gauge awg18{18, GaugeSystem::Awg};
        QVERIFY(std::abs(web::copperAreaMm2(awg18) - 0.8231) < 0.0005);
        QVERIFY(std::abs(web::voltageDrop(awg18, 1000, 10) - 0.2095) < 0.0005);
        QVERIFY(std::abs(web::voltageDrop({2.5, GaugeSystem::Mm2}, 5000, 20) - 0.6896) < 0.0005); // 20 * 0.01724 * 5 / 2.5
        // 5 m at 20 A within 3% of 12 V (0.36 V) needs 20 * 0.01724 * 5 / 0.36 = 4.79 mm2: 10 AWG is 5.26, 12 AWG 3.31.
        QCOMPARE(web::gaugeForDrop(awg18, 5000, 20, 12, 3)->value, 10.0);
        QCOMPARE(web::gaugeForDrop({1, GaugeSystem::Mm2}, 5000, 20, 12, 3)->value, 6.0);

        // w1 is 10 in (254 mm) of 18 AWG; at 40 A: 40 * 0.01724 * 0.254 / 0.8231 = 0.2128 V, 1.8% of 12 V.
        pick(u"wire"_s, u"w1"_s);
        QVERIFY(!web::selectionData(m_document, m_selection)[u"summary"].toObject().contains(u"drop"));
        set(u"wire"_s, u"w1"_s, {{u"loadAmps"_s, 40}});
        QJsonObject drop = web::selectionData(m_document, m_selection)[u"summary"][u"drop"].toObject();
        QCOMPARE(drop[u"text"].toString(), u"Loses 0.21 V of 12 V on the way, 1.8%"_s);
        QVERIFY(drop[u"ok"].toBool());
        // At 5 V the same 0.2128 V is 4.3%: too much. 0.15 V allows 40 * 0.01724 * 0.254 / 0.15 = 1.17 mm2: 16 AWG is 1.31.
        change({{u"op"_s, u"set"_s}, {u"kind"_s, u"harness"_s}, {u"set"_s, QJsonObject{{u"settings.systemVolts"_s, 5}}}});
        drop = web::selectionData(m_document, m_selection)[u"summary"][u"drop"].toObject();
        QVERIFY(!drop[u"ok"].toBool());
        QCOMPARE(drop[u"better"][u"value"].toInt(), 16);
        QCOMPARE(model()->harness().wires[0].extra[u"later"].toInt(), 1); // what others keep there stays
    }

    void findsMistakes()
    {
        const auto texts = [&] {
            QStringList list;
            for (const QJsonValue &p : web::ownProblems(model()->harness()))
                list << p[u"text"].toString();
            return list;
        };
        QCOMPARE(texts(), QStringList{u"S1 has no wires on it."_s});
        Harness h = small();
        h.splices.clear();
        h.connectors[0].pins[0].circuitText = u"CAN H"_s;
        h.connectors[0].pins[1].circuitText = u"CAN L"_s;
        h.connectors[1].pins[0].circuitText = u"can l"_s;
        h.connectors[1].pins[1].circuitText = u"CAN H"_s;
        Wire second = h.wires[0];
        second.id = u"w2"_s;
        second.circuitId = u"C002"_s;
        second.endA = PinRef{u"a"_s, u"a2"_s};
        second.endB = PinRef{u"b"_s, u"b2"_s};
        h.wires.push_back(second);
        h.connectors[0].pins[2].label = u"1"_s;
        model()->reset(h);
        const QStringList found = texts();
        QCOMPARE(found.size(), 2);
        QVERIFY(found[0].contains(u"look swapped"_s));
        QCOMPARE(found[1], u"A has more than one pin 1."_s);
        // Named differently, but not as each other: a choice, not a mistake.
        h.connectors[1].pins[1].circuitText = u"CAN bus high"_s;
        model()->reset(h);
        QCOMPARE(texts().size(), 1);
    }

    void drawsAndEditsTheSchematic()
    {
        // With the original's view behind it, as in the app.
        QWidget window;
        delete m_document;
        m_document = new Document(&window);
        m_selection = new SelectionModel(m_document->model(), m_document);
        auto *view = new SchematicView(m_document, m_selection, &window);
        model()->reset(small());
        const auto drawn = [&] { return web::schematicData(m_document, m_selection); };
        const auto edit = [&](const QString &op, QJsonObject o) {
            o[u"op"] = QString(u"schematic."_s + op);
            return change(o);
        };
        QJsonObject o = drawn();
        QCOMPARE(o[u"connectors"].toArray().size(), 2);
        QCOMPARE(o[u"wires"].toArray().size(), 1);
        QVERIFY(o[u"shapes"][u"w1"][u"path"].toArray().size() >= 6);
        const QJsonObject c = o[u"connectors"][0].toObject();
        const QString cid = c[u"id"].toString();
        const QJsonArray start = o[u"at"][cid].toArray();

        // A drag answers with where things are, and is one step once dropped.
        edit(u"select"_s, {{u"connectors"_s, QJsonArray{cid}}});
        const int steps = m_document->undoStack()->count();
        const QJsonObject moved = edit(u"drag"_s, {{u"by"_s, QJsonArray{53, 0}}});
        QCOMPARE(moved[u"at"][cid][0].toDouble(), std::round((start[0].toDouble() + 53) / 10) * 10); // on the grid
        QVERIFY(moved[u"wires"][u"w1"][u"path"] != o[u"shapes"][u"w1"][u"path"]);
        edit(u"drag"_s, {{u"by"_s, QJsonArray{100, 40}}});
        QCOMPARE(m_document->undoStack()->count(), steps);
        edit(u"drop"_s, {});
        QCOMPARE(m_document->undoStack()->count(), steps + 1);
        QCOMPARE(drawn()[u"at"][cid][1].toDouble(), start[1].toDouble() + 40);
        edit(u"drag"_s, {{u"by"_s, QJsonArray{100, 0}}});
        edit(u"undrag"_s, {});
        QCOMPARE(m_document->undoStack()->count(), steps + 1); // given up: as it was
        QCOMPARE(drawn()[u"at"][cid][0].toDouble(), start[0].toDouble() + 100);

        // A new connector, and a wire from its pin to empty space.
        const QString added = edit(u"add"_s, {{u"kind"_s, u"connector"_s}, {u"at"_s, QJsonArray{0, 1000}}, {u"pins"_s, 4}})[u"added"].toString();
        QCOMPARE(model()->find<Connector>(added)->pins.size(), size_t(4));
        const QString pin = model()->find<Connector>(added)->pins[1].id;
        const QJsonObject from{{u"pin"_s, QJsonArray{added, pin}}};
        const QJsonObject aimed = edit(u"aim"_s, {{u"from"_s, from}, {u"at"_s, QJsonArray{600, 1100}}});
        QCOMPARE(aimed[u"paths"].toArray().size(), 1);
        QVERIFY(!aimed.contains(u"onto"));
        QCOMPARE(model()->harness().wires.size(), size_t(1)); // aiming changes nothing
        edit(u"connect"_s, {{u"from"_s, from}, {u"at"_s, QJsonArray{600, 1100}}});
        QCOMPARE(model()->harness().wires.size(), size_t(2));
        const QString wire = model()->harness().wires.back().id;
        QCOMPARE(m_selection->selection().wires, QSet<QString>{wire});

        // Its loose end onto pin 4 of the same connector: row 3 is at 46 + 3.5 * 20 = 116.
        const QJsonObject end{{u"wire"_s, wire}, {u"endB"_s, true}};
        QCOMPARE(edit(u"aim"_s, {{u"from"_s, end}, {u"at"_s, QJsonArray{20, 1116}}})[u"onto"][u"row"].toInt(), 3);
        edit(u"connect"_s, {{u"from"_s, end}, {u"at"_s, QJsonArray{20, 1116}}});
        QCOMPARE(std::get<PinRef>(model()->find<Wire>(wire)->endB).pinId, model()->find<Connector>(added)->pins[3].id);

        // Deleting the connector asks about the wire on it first.
        edit(u"select"_s, {{u"connectors"_s, QJsonArray{added}}});
        QVERIFY(edit(u"delete"_s, {}).contains(u"ask"));
        QVERIFY(model()->find<Connector>(added));
        edit(u"delete"_s, {{u"sure"_s, true}});
        QVERIFY(!model()->find<Connector>(added));

        // Set out afresh: beside each other, w1 level from pin 1 to pin 1. One step.
        const int count = m_document->undoStack()->count();
        edit(u"tidy"_s, {});
        QCOMPARE(m_document->undoStack()->count(), count + 1);
        o = drawn();
        QCOMPARE(o[u"at"][u"a"][1].toDouble(), o[u"at"][u"b"][1].toDouble());
        QVERIFY(std::abs(o[u"at"][u"a"][0].toDouble() - o[u"at"][u"b"][0].toDouble()) >= 390); // 300 wide and 90 between
        QVERIFY(o[u"at"][u"s1"][1].toDouble() > o[u"at"][u"a"][1].toDouble() + 46 + 3 * 20); // the loose splice below

        // Sheets.
        edit(u"addSheet"_s, {});
        o = drawn();
        QCOMPARE(o[u"sheets"].toArray().size(), 2);
        QCOMPARE(o[u"sheet"].toString(), o[u"sheets"][1][u"id"].toString());
        QCOMPARE(o[u"connectors"].toArray().size(), 0);
        QVERIFY(o[u"elsewhere"].toArray().size() >= 2);
        edit(u"existing"_s, {{u"id"_s, cid}});
        QCOMPARE(drawn()[u"connectors"].toArray().size(), 1);
        QCOMPARE(edit(u"find"_s, {{u"text"_s, model()->find<Connector>(cid)->label}})[u"found"].toArray().size(), 2); // on both
        delete view;
        delete m_document;
        m_document = new Document(this); // for cleanup()
    }

    void cutListAndMarks()
    {
        QJsonObject parts = web::partsData(m_document);
        QCOMPARE(parts[u"cut"][0][u"length"].toString(), u"10 in"_s);
        QVERIFY(!parts[u"cut"][0][u"done"].toBool());
        change({{u"op"_s, u"cut"_s}, {u"id"_s, u"w1"_s}, {u"on"_s, true}});
        QVERIFY(web::partsData(m_document)[u"cut"][0][u"done"].toBool());
        QVERIFY(m_document->isModified());
        set(u"segment"_s, u"g1"_s, {}, {{u"lengthMm"_s, u"11"_s}});
        parts = web::partsData(m_document);
        QCOMPARE(parts[u"cut"][0][u"was"].toString(), u"10 in"_s);
        QVERIFY(parts[u"csv"].toString().contains(u"IGN"_s));
        change({{u"op"_s, u"addExtra"_s}, {u"description"_s, u"Tape"_s}});
        const QString id = web::partsData(m_document)[u"extras"][0][u"id"].toString();
        set(u"extra"_s, id, {{u"quantity"_s, 2.5}});
        QCOMPARE(model()->harness().bomExtras[0].quantity, 2.5);
        change({{u"op"_s, u"removeExtra"_s}, {u"id"_s, id}});
        QVERIFY(model()->harness().bomExtras.empty());
    }

    // Battery -> fuse -> splice -> relay contacts -> pump, and the splice also feeds a lamp.
    void checksAFuseAgainstWhatIsBehindIt()
    {
        QWidget window;
        delete m_document;
        m_document = new Document(&window);
        m_selection = new SelectionModel(m_document->model(), m_document);
        new SchematicView(m_document, m_selection, &window);
        model()->reset(Harness{});
        const QString fuse = change({{u"op"_s, u"schematic.add"_s}, {u"kind"_s, u"fuse"_s}, {u"at"_s, QJsonArray{0, 0}}})[u"added"].toString();
        const QString relay = change({{u"op"_s, u"schematic.add"_s}, {u"kind"_s, u"relay"_s}, {u"at"_s, QJsonArray{600, 0}}})[u"added"].toString();
        QCOMPARE(model()->find<Connector>(fuse)->label, u"Fuse 1"_s);
        QCOMPARE(model()->find<Connector>(relay)->pins[2].label, u"30"_s);
        const auto edit = [&](const QString &id, QJsonObject o) { return change({{u"op"_s, u"component"_s}, {u"id"_s, id}, {u"set"_s, o}}); };
        edit(fuse, {{u"amps"_s, 7.5}, {u"size"_s, u"Mini"_s}});
        QCOMPARE(componentText(*model()->find<Connector>(fuse)), u"Fuse, Mini, 7.5 A"_s);

        Connector sorted = connector(u"x"_s, 4); // by the numbers on it, whatever their order
        for (size_t i = 0; i < 4; ++i)
            sorted.pins[i].label = QStringList{u"30"_s, u"85"_s, u"86"_s, u"87"_s}[qsizetype(i)];
        sorted.extra[kComponent] = QJsonObject{{u"type"_s, u"relay"_s}};
        QCOMPARE(componentPins(sorted), (std::vector<int>{1, 2, 0, 3}));

        // The fifth pin, and back: with a wire on it that is asked about.
        change({{u"op"_s, u"component"_s}, {u"id"_s, relay}, {u"pins"_s, 5}});
        QCOMPARE(model()->find<Connector>(relay)->pins.back().label, u"87a"_s);
        QCOMPARE(componentText(*model()->find<Connector>(relay)), u"Relay, 5-pin"_s);

        Harness h = model()->harness();
        const auto pin = [&](const QString &id, size_t i) { return WireEnd(PinRef{id, model()->find<Connector>(id)->pins[i].id}); };
        h.connectors.push_back(connector(u"pump"_s, 2));
        Splice s;
        s.id = s.label = u"s"_s;
        h.splices = {s};
        for (const QString &id : {u"battery"_s, u"lamp"_s, u"switch"_s}) {
            FreeEnd f;
            f.id = f.label = id;
            h.freeEnds.push_back(f);
        }
        const auto wire = [&](const QString &id, const WireEnd &a, const WireEnd &b) {
            Wire w;
            w.id = w.name = id;
            w.endA = a;
            w.endB = b;
            h.wires.push_back(w);
        };
        wire(u"feed"_s, FreeEndRef{u"battery"_s}, pin(fuse, 0));
        wire(u"main"_s, pin(fuse, 1), SpliceRef{u"s"_s});
        wire(u"tap"_s, SpliceRef{u"s"_s}, FreeEndRef{u"lamp"_s});
        wire(u"in"_s, pin(relay, 2), SpliceRef{u"s"_s});
        wire(u"out"_s, pin(relay, 3), PinRef{u"pump"_s, u"pump1"_s});
        wire(u"coil"_s, pin(relay, 0), FreeEndRef{u"switch"_s});
        wire(u"ground"_s, PinRef{u"pump"_s, u"pump2"_s}, pin(relay, 4)); // behind it too, by the closed contact
        model()->reset(h);
        const Protected behind = protectedBy(model()->harness(), *model()->find<Connector>(fuse));
        QStringList names;
        for (const Wire *w : behind.wires)
            names << w->name;
        names.sort();
        QCOMPARE(names, (QStringList{u"ground"_s, u"in"_s, u"main"_s, u"out"_s, u"tap"_s})); // not the feed, not the coil
        QCOMPARE(behind.relays.size(), size_t(1));

        const auto told = [&] {
            QStringList list;
            for (const QJsonValue &p : web::ownProblems(model()->harness()))
                if (p[u"text"].toString().contains(u"Fuse 1"_s))
                    list << p[u"text"].toString();
            return list;
        };
        QCOMPARE(told(), QStringList()); // no limits known, so nothing is claimed
        set(u"wire"_s, u"tap"_s, {{u"maxAmps"_s, 5}});
        QCOMPARE(told(), QStringList{u"tap may carry 5 A, but Fuse 1 is 7.5 A. The wire could burn before the fuse blows."_s});
        edit(fuse, {{u"amps"_s, 5}});
        QCOMPARE(told(), QStringList()); // as much as it may carry is fine
        edit(relay, {{u"amps"_s, 4}});
        QCOMPARE(told(), QStringList{u"Relay 1 is rated 4 A, but Fuse 1 is 5 A."_s});
        QCOMPARE(pick(u"wire"_s, u"out"_s)[u"summary"][u"fuse"][u"label"].toString(), u"Fuse 1"_s);
        QVERIFY(!pick(u"wire"_s, u"feed"_s)[u"summary"].toObject().contains(u"fuse"_s));
        QCOMPARE(pick(u"connector"_s, fuse)[u"items"][0][u"protects"].toArray().size(), 5);
        QVERIFY(!change({{u"op"_s, u"component"_s}, {u"id"_s, relay}, {u"pins"_s, 4}})[u"ask"].toString().isEmpty());

        // The parts list has the holder and the fuse, each size on its own line.
        const QString second = change({{u"op"_s, u"schematic.add"_s}, {u"kind"_s, u"fuse"_s}, {u"at"_s, QJsonArray{0, 600}}})[u"added"].toString();
        edit(second, {{u"amps"_s, 10}});
        QStringList lines;
        for (const QJsonValue &p : web::partsData(m_document)[u"parts"].toArray())
            lines << u"%1 %2"_s.arg(p[u"quantity"].toInt()).arg(p[u"description"].toString());
        for (const QString &line : {u"2 Fuse holder"_s, u"1 Relay socket"_s, u"1 Fuse, Mini, 5 A"_s, u"1 Fuse, 10 A"_s, u"1 Relay, 5-pin, 4 A"_s})
            QVERIFY2(lines.contains(line), qPrintable(lines.join(u", "_s)));
        delete m_document; // before its window
        m_document = new Document(this); // for cleanup()
    }

    // Battery -feed- fuse -main- relay -out- fan -gnd- ground. 1, 0.5, 3 and 1.5 m: 6 m there and back.
    void sizesTheWiresOfAPart()
    {
        Settings settings;
        const auto awg = [](double v) { return Gauge{v, GaugeSystem::Awg}; };
        // 33 CFR 183.425, 80 C: 18 AWG 15 A, in an engine space * 0.78, with 4 to 6 wires * 0.6.
        QVERIFY(std::abs(*web::heatLimit(awg(18), settings) - 7.02) < 1e-9);
        QVERIFY(std::abs(*web::heatLimit(awg(10), settings) - 23.4) < 1e-9); // 50 * 0.78 * 0.6
        QVERIFY(!web::heatLimit(awg(20), settings));
        QVERIFY(std::abs(*web::heatLimit({2.5, GaugeSystem::Mm2}, settings) - 11.7) < 1e-9); // at least 14 AWG: 25 * 0.78 * 0.6
        QVERIFY(!web::heatLimit({0.75, GaugeSystem::Mm2}, settings));
        settings.extra = {{u"wirePlace"_s, u"cabin"_s}, {u"wireBundle"_s, u"1"_s}, {u"insulationC"_s, u"105"_s}};
        QCOMPARE(*web::heatLimit(awg(18), settings), 20.0);

        Harness h;
        h.info.units = Units::Inches;
        Connector fuse = connector(u"fuse"_s, 2), relay = connector(u"relay"_s, 4), fan = connector(u"fan"_s, 2);
        fuse.extra[kComponent] = QJsonObject{{u"type"_s, u"fuse"_s}};
        relay.extra[kComponent] = QJsonObject{{u"type"_s, u"relay"_s}}; // coil 1 and 2, then 3 to 4
        fan.extra[u"drawsAmps"] = 15;
        h.connectors = {fuse, relay, fan};
        for (const QString &id : {u"battery"_s, u"ground"_s}) {
            FreeEnd f;
            f.id = f.label = id;
            f.kind = FreeEndKind::Eyelet;
            h.freeEnds.push_back(f);
        }
        const auto wire = [&](const QString &id, const WireEnd &a, const WireEnd &b, double mm) {
            Wire w;
            w.id = w.name = id;
            w.endA = a;
            w.endB = b;
            w.gauge = {18, GaugeSystem::Awg};
            w.lengthOverrideMm = mm;
            h.wires.push_back(w);
        };
        wire(u"feed"_s, FreeEndRef{u"battery"_s}, PinRef{u"fuse"_s, u"fuse1"_s}, 1000);
        wire(u"main"_s, PinRef{u"fuse"_s, u"fuse2"_s}, PinRef{u"relay"_s, u"relay3"_s}, 500);
        wire(u"out"_s, PinRef{u"relay"_s, u"relay4"_s}, PinRef{u"fan"_s, u"fan1"_s}, 3000);
        wire(u"gnd"_s, PinRef{u"fan"_s, u"fan2"_s}, FreeEndRef{u"ground"_s}, 1500);
        wire(u"coil"_s, PinRef{u"relay"_s, u"relay1"_s}, FreeEndRef{u"ground"_s}, 1500);
        model()->reset(h);
        QHash<QString, web::WireLoad> loads = web::wireLoads(model()->harness());
        QCOMPARE(loads.size(), 4); // not the coil's
        for (const QString &id : {u"feed"_s, u"main"_s, u"out"_s, u"gnd"_s}) {
            QCOMPARE(loads[id].amps, 15.0);
            QCOMPARE(loads[id].wayMm, 6000.0);
        }
        QCOMPARE(web::drawTrouble(model()->harness(), *model()->find<Connector>(u"fan"_s)), QString());

        // 18 AWG may carry 7.02 A. 12 AWG would do for heat (35 * 0.78 * 0.6 = 16.4 A), but 3% of 12 V is 0.36 V over
        // 6 m: 15 * 0.01724 * 6 / 0.36 = 4.31 mm2, and 12 AWG is 3.31, 10 AWG 5.26.
        web::SizeAdvice a = web::sizeAdvice(model()->harness())[u"out"_s];
        QVERIFY(a.reason == web::SizeAdvice::Reason::Heat);
        QCOMPARE(a.use->value, 10.0);
        QVERIFY(std::abs(a.wayLost - 1.885) < 0.001); // 15 * 0.01724 * 6 / 0.8231
        // Without lengths only heat counts.
        Harness unlaid = h;
        for (Wire &w : unlaid.wires)
            w.lengthOverrideMm = std::nullopt;
        QCOMPARE(web::sizeAdvice(unlaid)[u"out"_s].use->value, 12.0);
        // A 30 A fuse lets 30 A through what is behind it: 8 AWG, 70 * 0.78 * 0.6 = 32.8 A. The feed is before it.
        unlaid.connectors[0].extra[kComponent] = QJsonObject{{u"type"_s, u"fuse"_s}, {u"amps"_s, 30}};
        QCOMPARE(web::sizeAdvice(unlaid)[u"out"_s].use->value, 8.0);
        QCOMPARE(web::sizeAdvice(unlaid)[u"feed"_s].use->value, 12.0);
        unlaid.wires[2].gauge.value = 12;
        QVERIFY(web::sizeAdvice(unlaid)[u"out"_s].reason == web::SizeAdvice::Reason::Fuse);

        // All of them at once, as one step; then nothing is left to say.
        const QJsonObject panel = pick(u"connector"_s, u"fan"_s)[u"items"][0].toObject();
        QCOMPARE(panel[u"feeds"].toArray().size(), 4);
        const auto thin = [&] {
            int count = 0;
            for (const QJsonValue &p : web::ownProblems(model()->harness()))
                count += p[u"text"].toString().contains(u"AWG"_s);
            return count;
        };
        QCOMPARE(thin(), 4);
        const int steps = m_document->undoStack()->index();
        change({{u"op"_s, u"sizeWires"_s}, {u"ids"_s, QJsonArray{u"feed"_s, u"main"_s, u"out"_s, u"gnd"_s, u"coil"_s}}});
        QCOMPARE(m_document->undoStack()->index(), steps + 1);
        QCOMPARE(model()->find<Wire>(u"gnd"_s)->gauge.value, 10.0);
        QCOMPARE(model()->find<Wire>(u"coil"_s)->gauge.value, 18.0);
        QCOMPARE(thin(), 0);

        // A lamp of 5 A off the relay by a splice: the shared wires carry both. Two grounds still leave its own wire sure.
        h = model()->harness();
        Splice s;
        s.id = s.label = u"s"_s;
        h.splices = {s};
        Connector lamp = connector(u"lamp"_s, 2);
        lamp.extra[u"drawsAmps"] = 5;
        h.connectors.push_back(lamp);
        h.wires[2].endB = SpliceRef{u"s"_s};
        wire(u"fan+"_s, SpliceRef{u"s"_s}, PinRef{u"fan"_s, u"fan1"_s}, 100);
        wire(u"lamp+"_s, SpliceRef{u"s"_s}, PinRef{u"lamp"_s, u"lamp1"_s}, 100);
        loads = web::wireLoads(h);
        QCOMPARE(loads[u"out"_s].amps, 20.0);
        QCOMPARE(loads[u"feed"_s].amps, 20.0);
        QCOMPARE(loads[u"fan+"_s].amps, 15.0);
        QCOMPARE(loads[u"lamp+"_s].amps, 5.0);
        QCOMPARE(loads[u"gnd"_s].amps, 15.0);
        // A second wire beside another shares its current in a way nobody knows: neither is given any.
        wire(u"out2"_s, PinRef{u"relay"_s, u"relay4"_s}, SpliceRef{u"s"_s}, 3000);
        loads = web::wireLoads(h);
        QVERIFY(!loads.contains(u"out"_s) && !loads.contains(u"out2"_s));
        QCOMPARE(loads[u"feed"_s].amps, 20.0);
        // What was typed on the wire goes first.
        h.wires[0].extra[u"loadAmps"] = 18;
        QCOMPARE(web::wireLoads(h)[u"feed"_s].amps, 18.0);
    }

    void drawsAModuleAsOneBox()
    {
        QWidget window;
        delete m_document;
        m_document = new Document(&window);
        m_selection = new SelectionModel(m_document->model(), m_document);
        new SchematicView(m_document, m_selection, &window);
        Harness h;
        // Plugs A (4 pins), B (6) and C (2) of one module, apart, and a lamp that A is wired to.
        for (const auto &[id, pins] : {std::pair{u"pa"_s, 4}, {u"pb"_s, 6}, {u"pc"_s, 2}}) {
            Connector c = connector(id, pins);
            c.extra[u"block"] = QJsonObject{{u"copy"_s, u"one"_s}, {u"name"_s, u"Test"_s}, {u"item"_s, int(h.connectors.size())}, {u"box"_s, true}};
            h.schematic.placements[id] = SchematicPlacement{QPointF(600 * qreal(h.connectors.size()), 0), false, 0, {}};
            h.connectors.push_back(c);
        }
        h.connectors.push_back(connector(u"lamp"_s, 2));
        h.schematic.placements[u"lamp"_s] = SchematicPlacement{QPointF(0, 900), false, 0, {}};
        Wire w;
        w.id = u"w"_s;
        w.endA = PinRef{u"pa"_s, u"pa1"_s};
        w.endB = PinRef{u"lamp"_s, u"lamp1"_s};
        h.wires = {w};
        model()->reset(h);
        const auto at = [&](const QString &id) { return model()->placement(id)->position; };
        const auto boxes = [&] { return web::schematicData(m_document, m_selection)[u"devices"].toArray(); };
        QCOMPARE(boxes().size(), 0);
        QCOMPARE(web::schematicData(m_document, m_selection)[u"scattered"].toArray().size(), 1);

        change({{u"op"_s, u"schematic.stack"_s}, {u"id"_s, u"pb"_s}});
        // A is 46 + 4 * 20 = 126 tall, so B starts at 130; B is 46 + 6 * 20 = 166, so C starts at 130 + 170.
        QCOMPARE(at(u"pa"_s), QPointF(0, 0));
        QCOMPARE(at(u"pb"_s), QPointF(0, 130));
        QCOMPARE(at(u"pc"_s), QPointF(0, 300));
        QCOMPARE(boxes().size(), 1);
        QCOMPARE(boxes()[0][u"name"].toString(), u"Test"_s);
        QCOMPARE(boxes()[0][u"plugs"].toArray(), (QJsonArray{u"pa"_s, u"pb"_s, u"pc"_s}));

        // A plug that grows pushes the next ones down, as one step.
        const int steps = m_document->undoStack()->index();
        change({{u"op"_s, u"pinCount"_s}, {u"id"_s, u"pa"_s}, {u"count"_s, 6}});
        QCOMPARE(at(u"pb"_s), QPointF(0, 170));
        QCOMPARE(at(u"pc"_s), QPointF(0, 340));
        QCOMPARE(m_document->undoStack()->index(), steps + 1);
        m_document->undoStack()->undo();
        QCOMPARE(at(u"pb"_s), QPointF(0, 130));
        QCOMPARE(model()->find<Connector>(u"pa"_s)->pins.size(), size_t(4));
        change({{u"op"_s, u"schematic.display"_s}, {u"id"_s, u"pa"_s}, {u"collapsed"_s, true}}); // 46 tall
        QCOMPARE(at(u"pb"_s), QPointF(0, 50));
        m_document->undoStack()->undo();

        // Without the middle one the others close up.
        change({{u"op"_s, u"schematic.select"_s}, {u"connectors"_s, QJsonArray{u"pb"_s}}});
        change({{u"op"_s, u"schematic.delete"_s}});
        QVERIFY(!model()->find<Connector>(u"pb"_s));
        QCOMPARE(at(u"pc"_s), QPointF(0, 130));
        m_document->undoStack()->undo();
        QCOMPARE(at(u"pc"_s), QPointF(0, 300));

        // Tidying keeps them together, and puts together what is apart.
        change({{u"op"_s, u"schematic.apart"_s}, {u"id"_s, u"pa"_s}});
        QCOMPARE(boxes().size(), 0);
        change({{u"op"_s, u"schematic.tidy"_s}});
        QCOMPARE(boxes().size(), 1);
        QCOMPARE(at(u"pb"_s) - at(u"pa"_s), QPointF(0, 130));
        QVERIFY(at(u"lamp"_s).x() > at(u"pa"_s).x() + 300 || at(u"lamp"_s).x() + 300 < at(u"pa"_s).x()); // beside the box

        // A duplicate is a box of its own, and stays one.
        change({{u"op"_s, u"schematic.select"_s}, {u"connectors"_s, QJsonArray{u"pa"_s, u"pb"_s, u"pc"_s}}});
        change({{u"op"_s, u"schematic.duplicate"_s}});
        QCOMPARE(boxes().size(), 2);
        change({{u"op"_s, u"schematic.tidy"_s}});
        QCOMPARE(boxes().size(), 2);
        m_document->undoStack()->undo();
        m_document->undoStack()->undo();

        // Connectors of a whole harness that came as a module are wired to each other: no box.
        Harness whole = model()->harness();
        for (Connector &c : whole.connectors) {
            QJsonObject block = c.extra[u"block"].toObject();
            block.remove(u"box"_s);
            c.extra[u"block"] = block;
        }
        whole.wires[0].endB = PinRef{u"pb"_s, u"pb1"_s};
        model()->reset(whole);
        QCOMPARE(boxes().size(), 0);
        delete m_document; // before its window
        m_document = new Document(this); // for cleanup()
    }

    void partsOfAnotherFile()
    {
        QTemporaryDir folder;
        const QString path = folder.filePath(u"earlier.tbh"_s);
        QString error;
        QVERIFY2(m_document->writeCopy(path, &error), qPrintable(error));
        QFile file(path);
        QVERIFY(file.open(QIODevice::ReadOnly));
        const QByteArray earlier = file.readAll();
        const int steps = m_document->undoStack()->count();
        set(u"segment"_s, u"g1"_s, {}, {{u"lengthMm"_s, u"11"_s}});
        QCOMPARE(web::partsOfFile(m_document, earlier)[u"cut"][0][u"length"].toString(), u"10 in"_s);
        QCOMPARE(web::partsData(m_document)[u"cut"][0][u"length"].toString(), u"11 in"_s); // the open one is left alone
        QCOMPARE(m_document->undoStack()->count(), steps + 1);
        QVERIFY(!web::partsOfFile(m_document, "nothing")[u"error"].toString().isEmpty());
    }
};

QTEST_MAIN(TestWebData)
#include "tst_webdata.moc"
