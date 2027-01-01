// SPDX-License-Identifier: GPL-3.0-or-later
#include "WebBridge.h"

#include "MainWindow.h"
#include "Document.h"
#include "PartWarnings.h"
#include "ProblemsPanel.h"
#include "SelectionModel.h"
#include "WebData.h"
#include "WebLayout.h"
#include "WebSchematic.h"
#include "WebShell.h"
#include "bom/BomView.h"
#include "theme/Theme.h"

#include <QApplication>
#include <QJsonDocument>
#include <QTimer>
#include <QUndoStack>
#include <emscripten.h>
#include <emscripten/bind.h>
#include <emscripten/val.h>
#include <string>
#include <vector>

namespace tbh::app::web {
namespace {

MainWindow *g_window = nullptr;
Theme *g_theme = nullptr;
bool g_originalLook = false;
int g_harnesses = 0; // how many harnesses were opened or started, so that the page can tell when it is another one

Document *document() { return g_window->findChild<Document *>(); }
SelectionModel *selection() { return g_window->findChild<SelectionModel *>(); }
QJsonObject parsed(const std::string &json) { return QJsonDocument::fromJson(QByteArray::fromStdString(json)).object(); }
std::string text(const QJsonDocument &json) { return json.toJson(QJsonDocument::Compact).toStdString(); }

// The page's own screens: see WebData.h.
std::string selectionJson() { return text(QJsonDocument(selectionData(document(), selection()))); }
std::string tableJson() { return text(QJsonDocument(tableData(document()))); }
std::string partsJson() { return text(QJsonDocument(partsData(document()))); }
std::string partsOfJson(const emscripten::val &data)
{
    const std::vector<unsigned char> bytes = emscripten::convertJSArrayToNumberVector<unsigned char>(data);
    return text(QJsonDocument(partsOfFile(document(), QByteArray(reinterpret_cast<const char *>(bytes.data()), qsizetype(bytes.size())))));
}
std::string schematicJson() { return text(QJsonDocument(schematicData(document(), selection()))); }
std::string layoutJson() { return text(QJsonDocument(layoutData(document(), selection()))); }
std::string choicesJson(const std::string &request) { return text(QJsonDocument(choices(document(), parsed(request)))); }
std::string editJson(const std::string &change) { return text(QJsonDocument(edit(document(), selection(), parsed(change)))); }
void showWire(const std::string &id)
{
    if (auto *bom = g_window->findChild<BomView *>())
        emit bom->wireActivated(QString::fromStdString(id));
}
void showProblem(int kind, const std::string &id)
{
    if (auto *problems = g_window->findChild<ProblemsPanel *>())
        emit problems->problemActivated(calc::Problem::Kind(kind), QString::fromStdString(id));
}

// Tells the page, once per turn of the event loop, that what it shows may have changed.
void watchChanges()
{
    auto *timer = new QTimer(g_window);
    timer->setSingleShot(true);
    timer->setInterval(0);
    QObject::connect(timer, &QTimer::timeout, g_window, [] { EM_ASM({ window.dispatchEvent(new Event('tbhchange')); }); });
    const auto changed = [timer] { timer->start(); };
    HarnessModel *model = document()->model();
    QObject::connect(model, &HarnessModel::harnessReset, timer, [] { ++g_harnesses; });
    for (auto signal : {&HarnessModel::harnessReset, &HarnessModel::infoChanged, &HarnessModel::settingsChanged,
                        &HarnessModel::libraryChanged, &HarnessModel::cutMarksChanged})
        QObject::connect(model, signal, timer, changed);
    for (auto signal : {&HarnessModel::entityAdded, &HarnessModel::entityChanged, &HarnessModel::entityRemoved})
        QObject::connect(model, signal, timer, changed);
    QObject::connect(model, &HarnessModel::placementChanged, timer, changed);
    QObject::connect(selection(), &SelectionModel::selectionChanged, timer, changed);
    QObject::connect(document()->partWarnings(), &PartWarnings::changed, timer, changed);
    QObject::connect(document()->undoStack(), &QUndoStack::indexChanged, timer, changed);
    QObject::connect(document(), &Document::modifiedChanged, timer, changed);
}

// {name, revision, data: Uint8Array}; data is empty if the copy failed.
emscripten::val snapshot()
{
    int revision = 0;
    const QByteArray bytes = g_window->webSnapshot(&revision);
    emscripten::val data = emscripten::val::global("Uint8Array").new_(emscripten::typed_memory_view(
        size_t(bytes.size()), reinterpret_cast<const unsigned char *>(bytes.constData())));
    emscripten::val result = emscripten::val::object();
    result.set("name", g_window->webDesignName().toStdString());
    result.set("revision", revision);
    result.set("data", data);
    return result;
}

void markSaved(const std::string &name, int revision)
{
    g_window->webMarkSaved(QString::fromStdString(name), revision);
}

// Queued, so any dialog runs from Qt's own event loop and not inside this call.
void open(const std::string &name, const emscripten::val &data)
{
    const std::vector<unsigned char> bytes = emscripten::convertJSArrayToNumberVector<unsigned char>(data);
    const QByteArray content(reinterpret_cast<const char *>(bytes.data()), qsizetype(bytes.size()));
    const QString title = QString::fromStdString(name);
    QTimer::singleShot(0, g_window, [title, content] { g_window->webOpen(title, content); });
}

// Returns an error message, or "".
std::string addConnectors(const std::string &json)
{
    return g_window->webAddConnectors(QByteArray::fromStdString(json)).toStdString();
}

void setDark(bool dark)
{
    g_theme->setMode(dark ? Theme::Mode::Dark : Theme::Mode::Light);
    if (g_originalLook)
        takeAppColors(g_window);
    else
        styleShell(g_window, dark);
}

// The original Twisted Builds window instead of what the page draws.
void original(bool on, bool dark)
{
    if (on != g_originalLook)
        shellOriginal(g_window, on);
    g_originalLook = on;
    setDark(dark);
    shellFit(g_window);
}

void start(const emscripten::val &font, bool dark)
{
    const std::vector<unsigned char> bytes = emscripten::convertJSArrayToNumberVector<unsigned char>(font);
    startShell(g_window, QByteArray(reinterpret_cast<const char *>(bytes.data()), qsizetype(bytes.size())));
    setDark(dark);
    shellFit(g_window);
    watchChanges();
}
// False while a dialog or menu of the app is open.
bool ready() { return !QApplication::activePopupWidget() && !QApplication::activeModalWidget(); }
void dismiss()
{
    if (QWidget *popup = QApplication::activePopupWidget())
        popup->close();
}
void fit() { shellFit(g_window); }
int harnesses() { return g_harnesses; }
std::string keep() { return g_window->webKeep().toStdString(); }
std::string name() { return g_window->webDesignName().toStdString(); }
std::string state(bool withMenus) { return shellState(g_window, withMenus).toStdString(); }
void press(int id) { shellPress(g_window, id); }
void tab(int index) { shellTab(g_window, index); }
void panel(const std::string &name, bool shown) { shellPanel(g_window, QByteArray::fromStdString(name), shown); }
void find(const std::string &text) { shellFind(g_window, QByteArray::fromStdString(text)); }

} // namespace

void installBridge(MainWindow *window, Theme *theme)
{
    g_window = window;
    g_theme = theme;
}

} // namespace tbh::app::web

EMSCRIPTEN_BINDINGS(tbh_web)
{
    emscripten::function("tbhSnapshot", &tbh::app::web::snapshot);
    emscripten::function("tbhMarkSaved", &tbh::app::web::markSaved);
    emscripten::function("tbhOpen", &tbh::app::web::open);
    emscripten::function("tbhAddConnectors", &tbh::app::web::addConnectors);
    emscripten::function("tbhShell", &tbh::app::web::start);
    emscripten::function("tbhDark", &tbh::app::web::setDark);
    emscripten::function("tbhOriginal", &tbh::app::web::original);
    emscripten::function("tbhReady", &tbh::app::web::ready);
    emscripten::function("tbhDismiss", &tbh::app::web::dismiss);
    emscripten::function("tbhSelection", &tbh::app::web::selectionJson);
    emscripten::function("tbhParts", &tbh::app::web::partsJson);
    emscripten::function("tbhTable", &tbh::app::web::tableJson);
    emscripten::function("tbhPartsOf", &tbh::app::web::partsOfJson);
    emscripten::function("tbhSchematic", &tbh::app::web::schematicJson);
    emscripten::function("tbhLayout", &tbh::app::web::layoutJson);
    emscripten::function("tbhChoices", &tbh::app::web::choicesJson);
    emscripten::function("tbhEdit", &tbh::app::web::editJson);
    emscripten::function("tbhShowWire", &tbh::app::web::showWire);
    emscripten::function("tbhShowProblem", &tbh::app::web::showProblem);
    emscripten::function("tbhFit", &tbh::app::web::fit);
    emscripten::function("tbhKeep", &tbh::app::web::keep);
    emscripten::function("tbhName", &tbh::app::web::name);
    emscripten::function("tbhHarnesses", &tbh::app::web::harnesses);
    emscripten::function("tbhState", &tbh::app::web::state);
    emscripten::function("tbhPress", &tbh::app::web::press);
    emscripten::function("tbhTab", &tbh::app::web::tab);
    emscripten::function("tbhPanel", &tbh::app::web::panel);
    emscripten::function("tbhFind", &tbh::app::web::find);
}
