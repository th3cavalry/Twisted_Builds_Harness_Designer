// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include <QJsonObject>

#include <functional>

namespace tbh::app {
class Document;
class SelectionModel;
}

// The page's own schematic: what it draws and what it changes. The original's view stays behind it
// and keeps its rules: where wires run, what a drop connects to, what moves with an outline.
// Like WebData, no browser code.
namespace tbh::app::web {

QJsonObject schematicData(Document *document, SelectionModel *selection);
// Changes whose "op" starts with "schematic.": see WebSchematic.cpp. Answers as edit() does. While
// something is dragged they answer with where things are now: {"at": ..., "wires": ..., "cables": ...}.
QJsonObject schematicEdit(Document *document, SelectionModel *selection, const QJsonObject &change);

// What an edit from the page does to the boxes of modules (schematic/Devices.h): plugs that stood together
// still do when one of them grows, folds up or goes. `edit` makes the change; both are one undo step.
QJsonObject keepDevices(Document *document, SelectionModel *selection, const std::function<QJsonObject()> &edit);
// Puts the plugs of each module among the selected connectors together, with those of it that are there already.
void stackSelected(Document *document, SelectionModel *selection);

} // namespace tbh::app::web
