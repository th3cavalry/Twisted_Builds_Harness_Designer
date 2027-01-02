// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include <QPointF>
#include <QRectF>
#include <QSet>
#include <QStringList>

#include <map>
#include <vector>

namespace tbh::app {

class SchematicScene;

// A module with several plugs, such as an ECU, is one box on the schematic: its plugs one below the other
// under its name. Each plug stays a connector of its own; `block` in its extra fields says which module it
// came from (web/blocks.js). Nothing else is stored: plugs that stand together are drawn together.
struct Device
{
    QString copy; // which one, where a harness has the same module twice
    QString name;
    QStringList plugs; // connector ids, top to bottom
    QRectF area;       // the whole box
};
constexpr qreal kDeviceHead = 44;  // the name, above the first plug
constexpr qreal kDeviceMargin = 8; // around the plugs

// The plugs on this sheet that stand one below the other.
std::vector<Device> devices(const SchematicScene &scene);
// Plugs of one module on this sheet, wherever they are. Of `ids` only, if given; the area is left out.
std::vector<Device> scatteredDevices(const SchematicScene &scene, const QSet<QString> *ids = nullptr);
// Where the plugs go to stand together, the first at `at`. Those that are there already are included.
std::map<QString, QPointF> stacked(const SchematicScene &scene, const QStringList &plugs, const QPointF &at);

} // namespace tbh::app
