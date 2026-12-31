// SPDX-License-Identifier: GPL-3.0-or-later
#include "print/PlugFace.h"

#include "ui/WireColors.h"

#include <QFontMetricsF>
#include <QJsonArray>
#include <QPainter>
#include <QPainterPath>

#include <algorithm>
#include <cmath>

namespace tbh::app {
namespace {

constexpr qreal kHousing = 0.55; // around the cavities, in cavities
constexpr qreal kLatch = 0.45;   // sticks out of the housing
constexpr qreal kMargin = kHousing + kLatch;
constexpr int kMostCells = 999;

} // namespace

QHash<QString, PlugFace> plugFacesFrom(const QJsonObject &json)
{
    QHash<QString, PlugFace> faces;
    for (auto it = json.begin(); it != json.end(); ++it) {
        const QJsonObject o = it.value().toObject();
        PlugFace face{{}, o[u"w"].toDouble(), o[u"h"].toDouble(), o[u"round"].toBool(), o[u"latch"].toString()};
        const QJsonArray cells = o[u"cells"].toArray();
        if (cells.isEmpty() || cells.size() > kMostCells || face.width <= 0 || face.height <= 0)
            continue;
        for (const QJsonValue &v : cells) {
            const QJsonArray c = v.toArray();
            face.cells.push_back({c.at(0).toString(), {c.at(1).toDouble(), c.at(2).toDouble()}, c.at(3).toDouble(1)});
        }
        faces.insert(it.key(), std::move(face));
    }
    return faces;
}

QSizeF plugFaceSize(const PlugFace &face, const QSizeF &room, qreal cell)
{
    const QSizeF units(face.width + 2 * kMargin, face.height + 2 * kMargin);
    return units * std::min({cell, room.width() / units.width(), room.height() / units.height()});
}

void paintPlugFace(QPainter &p, const PlugFace &face, const QPointF &topLeft, const QSizeF &size,
                   const QHash<QString, std::pair<QString, QString>> &wires, qreal hairline)
{
    const qreal u = size.width() / (face.width + 2 * kMargin);
    auto at = [&](qreal x, qreal y) { return topLeft + QPointF((x + kMargin) * u, (y + kMargin) * u); };
    const QColor ink(Qt::black);
    p.save();
    p.setRenderHint(QPainter::Antialiasing);

    p.setPen(Qt::NoPen);
    p.setBrush(QColor(0x80, 0x80, 0x80));
    const qreal wide = std::min(1.6, face.width * 0.5 + 0.4);
    const qreal tall = std::min(1.6, face.height * 0.5 + 0.4);
    auto latch = [&](qreal x, qreal y, qreal w, qreal h) { p.drawRect(QRectF(at(x, y), QSizeF(w * u, h * u))); };
    const qreal in = kLatch + 0.2; // reaches under the housing
    if (face.latch == u"top")
        latch(face.width / 2 - wide / 2, -kMargin, wide, in);
    if (face.latch == u"bottom")
        latch(face.width / 2 - wide / 2, face.height + kHousing - 0.2, wide, in);
    if (face.latch == u"left" || face.latch == u"ends")
        latch(-kMargin, face.height / 2 - tall / 2, in, tall);
    if (face.latch == u"right" || face.latch == u"ends")
        latch(face.width + kHousing - 0.2, face.height / 2 - tall / 2, in, tall);

    p.setPen(QPen(ink, hairline * 1.5));
    p.setBrush(Qt::white);
    const QRectF shell(at(-kHousing, -kHousing), at(face.width + kHousing, face.height + kHousing));
    if (face.round)
        p.drawEllipse(shell);
    else
        p.drawRoundedRect(shell, 0.6 * u, 0.6 * u);

    for (const PlugFace::Cell &c : face.cells) {
        const QPointF middle = at(c.at.x(), c.at.y());
        const qreal r = 0.42 * c.size * u;
        const auto [base, stripe] = wires.value(c.label);
        const QColor fill = wireColor(base);
        const QColor band = wireColor(stripe);
        p.setPen(QPen(ink, hairline));
        p.setBrush(fill.isValid() ? QBrush(fill) : QBrush(Qt::white));
        p.drawEllipse(middle, r, r);
        if (fill.isValid() && band.isValid()) {
            p.setPen(QPen(band, r * 0.5, Qt::SolidLine, Qt::FlatCap));
            p.drawLine(middle + QPointF(-0.66 * r, 0.66 * r), middle + QPointF(0.66 * r, -0.66 * r));
        }
        QFont f = p.font();
        f.setBold(true);
        f.setPixelSize(std::max(1, int(std::lround(0.4 * u))));
        const qreal room = 1.6 * r;
        const qreal needs = QFontMetricsF(f, p.device()).horizontalAdvance(c.label);
        if (needs > room)
            f.setPixelSize(std::max(1, int(f.pixelSize() * room / needs)));
        p.setFont(f);
        const QFontMetricsF metrics(f, p.device());
        const QPointF baseline(middle.x() - metrics.horizontalAdvance(c.label) / 2, middle.y() + metrics.capHeight() / 2);
        if (fill.isValid() && band.isValid()) { // the number stays readable across the stripe
            QPainterPath outline;
            outline.addText(baseline, f, c.label);
            p.strokePath(outline, QPen(fill, 0.14 * u, Qt::SolidLine, Qt::RoundCap, Qt::RoundJoin));
        }
        p.setPen(fill.isValid() ? readableTextOn(fill) : ink);
        p.drawText(baseline, c.label);
    }
    p.restore();
}

} // namespace tbh::app
