// SPDX-License-Identifier: GPL-3.0-or-later
// Browser build only: lets the web page copy the harness out and open one. No networking here.
#pragma once

namespace tbh::app {
class MainWindow;
class Theme;
}

namespace tbh::app::web {
void installBridge(MainWindow *window, Theme *theme);
}
