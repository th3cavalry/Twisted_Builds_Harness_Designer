// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include "model/Harness.h"

#include <QJsonArray>
#include <QJsonObject>

namespace tbh::app {
class Document;
class SelectionModel;
}

// What the web page's own screens show and change, as JSON. No browser code here, so it is
// tested with the rest of the app.
namespace tbh::app::web {

// The selected items (or, with nothing selected, the harness) with what the app works out
// about them, and the problems found.
QJsonObject selectionData(Document *document, const SelectionModel *selection);
// The wires, plugs and pins as the page's spreadsheet shows them.
QJsonObject tableData(Document *document);
// The bill of materials and cut list.
QJsonObject partsData(Document *document);
// The same for a harness that is not the open one, worked out with the open one's parts library:
// `file` is a .tbh file. {"error": text} when it cannot be read.
QJsonObject partsOfFile(Document *open, const QByteArray &file);
// Things to pick from: {"what": "housings" | "boots" | "wired" | "pinParts" | "sleeving", ...}.
QJsonArray choices(Document *document, const QJsonObject &request);
// Does one change as one undo step. Returns {} when done, {"error": text}, or {"ask": text}
// when wires would be deleted: the page asks and sends the same change with "sure": true.
QJsonObject edit(Document *document, SelectionModel *selection, const QJsonObject &change);

// The question to ask before these wires are deleted along with something else: {"ask": text}.
QJsonObject askAbout(const Harness &harness, const std::vector<QString> &wireIds);

} // namespace tbh::app::web
