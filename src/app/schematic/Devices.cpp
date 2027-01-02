// SPDX-License-Identifier: GPL-3.0-or-later
#include "schematic/Devices.h"

#include "schematic/SchematicItems.h"
#include "schematic/SchematicScene.h"

#include <QJsonObject>

#include <algorithm>
#include <cmath>

namespace tbh::app {

namespace {

struct Plug
{
    QString id, copy, name;
    int item = 0;
    bool box = false; // said to be one box when it was added
    QRectF body;
};
std::vector<Plug> plugsOn(const SchematicScene &scene)
{
    std::vector<Plug> plugs;
    for (const Connector &c : scene.model()->harness().connectors) {
        const QJsonObject block = c.extra[u"block"].toObject();
        const QString copy = block[u"copy"].toString();
        const ConnectorItem *item = copy.isEmpty() ? nullptr : scene.connectorItem(c.id);
        if (item && item->isVisible())
            plugs.push_back({c.id, copy, block[u"name"].toString(), block[u"item"].toInt(), block[u"box"].toBool(),
                             item->bodyRect().translated(item->pos())});
    }
    return plugs;
}
// A whole harness that was added as a module has connectors wired to each other: those are no box.
// (Modules added before "box" was written say nothing, so their wires tell.)
bool isBox(const Harness &h, const std::vector<Plug> &plugs)
{
    if (std::any_of(plugs.begin(), plugs.end(), [](const Plug &p) { return p.box; }))
        return true;
    const auto has = [&](const WireEnd &end) {
        const auto *pin = std::get_if<PinRef>(&end);
        return pin && std::any_of(plugs.begin(), plugs.end(), [&](const Plug &p) { return p.id == pin->connectorId; });
    };
    return std::none_of(h.wires.begin(), h.wires.end(), [&](const Wire &w) { return has(w.endA) && has(w.endB); });
}
std::map<QString, std::vector<Plug>> byModule(const SchematicScene &scene)
{
    std::map<QString, std::vector<Plug>> modules;
    for (const Plug &p : plugsOn(scene))
        modules[p.copy].push_back(p);
    std::erase_if(modules, [&](const auto &m) { return m.second.size() < 2 || !isBox(scene.model()->harness(), m.second); });
    return modules;
}

} // namespace

std::vector<Device> devices(const SchematicScene &scene)
{
    std::vector<Device> found;
    for (auto &[copy, plugs] : byModule(scene)) {
        std::stable_sort(plugs.begin(), plugs.end(), [](const Plug &p, const Plug &q) {
            return std::abs(p.body.left() - q.body.left()) > 1 ? p.body.left() < q.body.left() : p.body.top() < q.body.top();
        });
        for (size_t i = 0; i < plugs.size();) {
            size_t end = i + 1;
            while (end < plugs.size() && std::abs(plugs[end].body.left() - plugs[i].body.left()) < 1
                   && std::abs(plugs[end].body.top() - plugs[end - 1].body.bottom() - 8) < 9)
                ++end;
            if (end - i > 1) {
                Device d{copy, plugs[i].name, {}, {}};
                for (size_t n = i; n < end; ++n) {
                    d.plugs << plugs[n].id;
                    d.area |= plugs[n].body;
                }
                d.area.adjust(-kDeviceMargin, -kDeviceHead, kDeviceMargin, kDeviceMargin);
                found.push_back(std::move(d));
            }
            i = end;
        }
    }
    return found;
}

std::vector<Device> scatteredDevices(const SchematicScene &scene, const QSet<QString> *ids)
{
    std::vector<Device> found;
    for (auto &[copy, plugs] : byModule(scene)) {
        if (ids)
            std::erase_if(plugs, [&](const Plug &p) { return !ids->contains(p.id); });
        std::stable_sort(plugs.begin(), plugs.end(), [](const Plug &p, const Plug &q) { return p.item < q.item; });
        // The same plug twice: the module was duplicated, and nothing says which plug goes with which.
        if (plugs.size() < 2 || std::adjacent_find(plugs.begin(), plugs.end(), [](const Plug &p, const Plug &q) { return p.item == q.item; }) != plugs.end())
            continue;
        Device d{copy, plugs.front().name, {}, {}};
        for (const Plug &p : plugs)
            d.plugs << p.id;
        found.push_back(std::move(d));
    }
    return found;
}

std::map<QString, QPointF> stacked(const SchematicScene &scene, const QStringList &plugs, const QPointF &at)
{
    std::map<QString, QPointF> places;
    QPointF next = at;
    for (const QString &id : plugs) {
        const ConnectorItem *item = scene.connectorItem(id);
        if (!item)
            continue;
        places[id] = next;
        next.ry() += std::ceil((item->bodyRect().height() + 4) / 10) * 10; // on the grid
    }
    return places;
}

} // namespace tbh::app
