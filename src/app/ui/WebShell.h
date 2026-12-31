// SPDX-License-Identifier: GPL-3.0-or-later
// Browser build only: lets the web page draw the menus, tools and tabs itself. The page asks what
// there is and presses things by id, so anything added to the app's menus shows up there too.
#pragma once

#include <QByteArray>

class QApplication;
class QMainWindow;

namespace tbh::app::web {

// Hides the window's own menu bar, toolbars, tabs and status bar, and gives the rest a plainer look.
void startShell(QMainWindow *window, const QByteArray &font);
// Back to the app's own window as Twisted Builds made it, or away from it again. The page restyles it after that.
void shellOriginal(QMainWindow *window, bool on);
// After the theme changed while the original window is showing.
void takeAppColors(QMainWindow *window);
// The plainer look itself, in the page's light or dark colors.
void styleShell(QMainWindow *window, bool dark);
void keepDialogsOnScreen(QApplication *app);
// Makes the window fill the page again after the page gave it more or less room.
void shellFit(QMainWindow *window);
// JSON: {"menus": [{"text", "items": [...]}], "tools": [...], "tabs": [...], "tab", "problems", "status"}.
// Items: {"id", "text", "keys", "on", "checked", "items", "line"}.
QByteArray shellState(QMainWindow *window, bool withMenus);
// Presses the menu item or tool with that id.
void shellPress(QMainWindow *window, int id);
void shellTab(QMainWindow *window, int index);
// Shows or hides a side panel: "projectDock", "propertiesDock" or "problemsDock".
void shellPanel(QMainWindow *window, const QByteArray &name, bool shown);
// Finds a connector, pin or circuit, as the search box in the app's own toolbar.
void shellFind(QMainWindow *window, const QByteArray &text);

} // namespace tbh::app::web
