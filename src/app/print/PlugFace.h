// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

// A connector's face on the pinout sheets: every cavity where it sits in the plug, in its
// wire's color. Where the cavities are comes from the web page (web/faces.js); the desktop
// app has none and prints its sheets as before.

#include <QHash>
#include <QJsonObject>
#include <QPointF>
#include <QSizeF>
#include <QString>

#include <utility>
#include <vector>

class QPainter;

namespace tbh::app {

struct PlugFace
{
    struct Cell
    {
        QString label;
        QPointF at; // middle, in cavities from the top left
        qreal size = 1;
    };
    std::vector<Cell> cells;
    qreal width = 0; // in cavities
    qreal height = 0;
    bool round = false;
    QString latch; // "top", "bottom", "left", "right", "ends" or none
};

// {connector id: {"cells": [[label, x, y, size]], "w", "h", "round", "latch"}}. Anything that
// is not a face is left out.
QHash<QString, PlugFace> plugFacesFrom(const QJsonObject &json);

// How large the face prints in a space `room` wide and high at most, with cavities `cell`
// apart where that fits (device units).
QSizeF plugFaceSize(const PlugFace &face, const QSizeF &room, qreal cell);

// Paints the face at `topLeft`, `size` as plugFaceSize() gave it. `wires`: pin label ->
// {base color, stripe}. `hairline`: the width of a thin line.
void paintPlugFace(QPainter &painter, const PlugFace &face, const QPointF &topLeft, const QSizeF &size,
                   const QHash<QString, std::pair<QString, QString>> &wires, qreal hairline);

} // namespace tbh::app
