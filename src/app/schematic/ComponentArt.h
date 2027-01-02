// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

class QPainter;

namespace tbh::app {

class SchematicScene;

// The symbols of the relays and fuses on the sheet, over their connectors: for paper. The page draws its own
// (web/schematicdraw.js).
void paintComponents(QPainter &painter, const SchematicScene &scene);

} // namespace tbh::app
