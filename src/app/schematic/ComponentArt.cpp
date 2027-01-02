// SPDX-License-Identifier: GPL-3.0-or-later
#include "schematic/ComponentArt.h"

#include "model/Components.h"
#include "schematic/SchematicItems.h"
#include "schematic/SchematicScene.h"

#include <QPainter>

namespace tbh::app {

void paintComponents(QPainter &painter, const SchematicScene &scene)
{
    painter.save();
    painter.setRenderHint(QPainter::Antialiasing);
    for (const Connector &c : scene.model()->harness().connectors) {
        const Component part = componentOf(c);
        const ConnectorItem *item = part.type == Component::Type::None ? nullptr : scene.connectorItem(c.id);
        if (!item || !item->isVisible())
            continue;
        const std::vector<int> pins = componentPins(c);
        const auto y = [&](int role) { return item->rowRect(pins[size_t(role)]).center().y(); };
        const QRectF body = item->bodyRect();
        const bool relay = part.type == Component::Type::Relay;
        const int rows = int(c.pins.size());
        bool all = !pins.empty();
        for (int row = 0; all && row < rows; ++row)
            all = !item->rowRect(row).isNull();
        painter.save();
        painter.translate(item->pos());
        painter.setPen(QPen(QColor(0x1d, 0x20, 0x24), 1.6));
        QFont font = painter.font();
        font.setPixelSize(12);
        font.setBold(true);
        painter.setFont(font);
        const qreal right = body.right();
        if (const QString amps = ampsText(part.amps); !amps.isEmpty())
            painter.drawText(QRectF(right - 90, body.top(), 82, ConnectorItem::kHeaderHeight), Qt::AlignRight | Qt::AlignVCenter, amps);
        if (all) {
            const qreal x = right - 44;
            painter.setBrush(Qt::white);
            const auto across = [&](int row, qreal from) { painter.drawLine(QPointF(from, y(row)), QPointF(right - 4, y(row))); };
            across(0, x);
            across(1, x);
            painter.drawLine(QPointF(x, y(0)), QPointF(x, y(1)));
            const QPointF middle(x, (y(0) + y(1)) / 2);
            painter.drawRect(QRectF(middle.x() - 11, middle.y() - 6, 22, 12));
            if (relay) {
                painter.drawLine(middle + QPointF(-11, 6), middle + QPointF(11, -6));
                for (int row = kCommon; row < rows; ++row)
                    across(row, row == kCommon ? right - 66 : right - 26);
                const QPointF pivot(right - 66, y(kCommon));
                painter.drawLine(pivot, rows == 5 ? QPointF(right - 28, y(kClosed)) : QPointF(right - 32, y(kOpen) - (y(kOpen) > y(kCommon) ? 8 : -8)));
                painter.setBrush(painter.pen().color());
                for (int row = kCommon; row < rows; ++row)
                    painter.drawEllipse(QPointF(row == kCommon ? right - 66 : right - 26, y(row)), 2.2, 2.2);
            } else {
                painter.drawLine(middle - QPointF(0, 6), middle + QPointF(0, 6));
            }
        }
        painter.restore();
    }
    painter.restore();
}

} // namespace tbh::app
