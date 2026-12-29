// SPDX-License-Identifier: GPL-3.0-or-later
#include "WebBridge.h"

#include "MainWindow.h"
#include "WebShell.h"

#include <QTimer>
#include <emscripten/bind.h>
#include <emscripten/val.h>
#include <string>
#include <vector>

namespace tbh::app::web {
namespace {

MainWindow *g_window = nullptr;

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

void start(const emscripten::val &font, bool dark)
{
    const std::vector<unsigned char> bytes = emscripten::convertJSArrayToNumberVector<unsigned char>(font);
    startShell(g_window, QByteArray(reinterpret_cast<const char *>(bytes.data()), qsizetype(bytes.size())), dark);
}
std::string name() { return g_window->webDesignName().toStdString(); }
std::string state(bool withMenus) { return shellState(g_window, withMenus).toStdString(); }
void press(int id) { shellPress(g_window, id); }
void tab(int index) { shellTab(g_window, index); }
void panel(const std::string &name, bool shown) { shellPanel(g_window, QByteArray::fromStdString(name), shown); }
void find(const std::string &text) { shellFind(g_window, QByteArray::fromStdString(text)); }

} // namespace

void installBridge(MainWindow *window)
{
    g_window = window;
}

} // namespace tbh::app::web

EMSCRIPTEN_BINDINGS(tbh_web)
{
    emscripten::function("tbhSnapshot", &tbh::app::web::snapshot);
    emscripten::function("tbhMarkSaved", &tbh::app::web::markSaved);
    emscripten::function("tbhOpen", &tbh::app::web::open);
    emscripten::function("tbhAddConnectors", &tbh::app::web::addConnectors);
    emscripten::function("tbhShell", &tbh::app::web::start);
    emscripten::function("tbhName", &tbh::app::web::name);
    emscripten::function("tbhState", &tbh::app::web::state);
    emscripten::function("tbhPress", &tbh::app::web::press);
    emscripten::function("tbhTab", &tbh::app::web::tab);
    emscripten::function("tbhPanel", &tbh::app::web::panel);
    emscripten::function("tbhFind", &tbh::app::web::find);
}
