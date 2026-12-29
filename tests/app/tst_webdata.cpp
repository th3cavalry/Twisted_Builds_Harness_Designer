// SPDX-License-Identifier: GPL-3.0-or-later
// The data the web page's own screens show and change (ui/WebData.h).
#include "Document.h"
#include "SelectionModel.h"
#include "ui/WebData.h"

#include <QStandardPaths>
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
};

QTEST_MAIN(TestWebData)
#include "tst_webdata.moc"
