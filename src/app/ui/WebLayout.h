// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include <QJsonObject>

namespace tbh::app {
class Document;
class SelectionModel;
}

// The page's own layout view: what it draws and what it changes. Like WebData, no browser code.
namespace tbh::app::web {

QJsonObject layoutData(Document *document, const SelectionModel *selection);
// Changes whose "op" starts with "layout.": see WebLayout.cpp. Answers as edit() does, and may
// add {"length": segment id} or {"distance": node id}: the page then asks for that number.
QJsonObject layoutEdit(Document *document, SelectionModel *selection, const QJsonObject &change);

} // namespace tbh::app::web
