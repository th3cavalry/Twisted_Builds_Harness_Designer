// SPDX-License-Identifier: GPL-3.0-or-later
#include "model/Components.h"

#include <QCoreApplication>
#include <QJsonObject>
#include <QSet>

#include <algorithm>
#include <numeric>

using namespace Qt::StringLiterals;

namespace tbh {

namespace {

class Tr
{
    Q_DECLARE_TR_FUNCTIONS(Components)
};

QString keyOf(const WireEnd &end)
{
    if (const auto *pin = std::get_if<PinRef>(&end))
        return pin->connectorId + u'/' + pin->pinId;
    if (const auto *splice = std::get_if<SpliceRef>(&end))
        return splice->spliceId;
    return std::get<FreeEndRef>(end).freeEndId;
}

} // namespace

Component componentOf(const Connector &connector)
{
    const QJsonObject o = connector.extra[kComponent].toObject();
    const QString type = o[u"type"].toString();
    Component c;
    c.type = type == "relay"_L1 ? Component::Type::Relay : type == "fuse"_L1 ? Component::Type::Fuse : Component::Type::None;
    c.amps = std::max(0.0, o[u"amps"].toDouble());
    c.size = o[u"size"].toString().trimmed();
    c.partNumber = o[u"partNumber"].toString().trimmed();
    return c;
}

std::vector<int> componentPins(const Connector &connector)
{
    const Component::Type type = componentOf(connector).type;
    const int count = int(connector.pins.size());
    if (type == Component::Type::None || (type == Component::Type::Fuse ? count != 2 : count != 4 && count != 5))
        return {};
    std::vector<int> pins(size_t(count), -1);
    if (type == Component::Type::Relay) {
        static const QStringList kNames{u"85"_s, u"86"_s, u"30"_s, u"87"_s, u"87a"_s};
        for (int i = 0; i < count; ++i) {
            const qsizetype role = kNames.indexOf(connector.pins[size_t(i)].label.trimmed().toLower());
            if (role >= 0 && role < count)
                pins[size_t(role)] = i;
        }
    }
    if (std::find(pins.begin(), pins.end(), -1) != pins.end())
        std::iota(pins.begin(), pins.end(), 0);
    return pins;
}

QString ampsText(double amps) { return amps > 0 ? QString::number(amps, 'g', 6) + u" A"_s : QString(); }

QString componentText(const Connector &connector)
{
    const Component c = componentOf(connector);
    if (c.type == Component::Type::None)
        return {};
    QStringList parts = c.type == Component::Type::Fuse ? QStringList{Tr::tr("Fuse"), c.size}
                                                        : QStringList{Tr::tr("Relay"), Tr::tr("%1-pin").arg(connector.pins.size())};
    parts << ampsText(c.amps);
    parts.removeAll(QString());
    return parts.join(u", "_s);
}

Protected protectedBy(const Harness &h, const Connector &fuse)
{
    Protected found;
    const std::vector<int> own = componentPins(fuse);
    if (own.size() != 2)
        return found;
    QStringList todo{fuse.id + u'/' + fuse.pins[size_t(own[kLoad])].id};
    QSet<QString> seen(todo.begin(), todo.end());
    QSet<QString> wires;
    const auto go = [&](const QString &key) {
        if (!seen.contains(key)) {
            seen.insert(key);
            todo << key;
        }
    };
    while (!todo.isEmpty()) {
        const QString key = todo.takeLast();
        for (const Wire &w : h.wires) {
            const QString a = keyOf(w.endA), b = keyOf(w.endB);
            if ((a != key && b != key) || wires.contains(w.id))
                continue;
            wires.insert(w.id);
            found.wires.push_back(&w);
            const WireEnd &far = a == key ? w.endB : w.endA;
            if (const auto *pin = std::get_if<PinRef>(&far)) {
                const auto box = std::find_if(h.connectors.begin(), h.connectors.end(), [&](const Connector &c) { return c.id == pin->connectorId; });
                if (box == h.connectors.end() || componentOf(*box).type == Component::Type::Fuse)
                    continue;
                go(keyOf(far)); // other wires on the same pin
                if (componentOf(*box).type != Component::Type::Relay)
                    continue;
                QStringList contacts;
                const std::vector<int> pins = componentPins(*box);
                for (size_t role = kCommon; role < pins.size(); ++role)
                    contacts << box->pins[size_t(pins[role])].id;
                if (!contacts.contains(pin->pinId))
                    continue; // the coil
                if (std::find(found.relays.begin(), found.relays.end(), &*box) == found.relays.end())
                    found.relays.push_back(&*box);
                for (const QString &id : std::as_const(contacts))
                    go(box->id + u'/' + id);
            } else {
                go(keyOf(far));
            }
        }
    }
    return found;
}

} // namespace tbh
