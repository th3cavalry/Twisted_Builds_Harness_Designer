// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include "model/Harness.h"

#include <vector>

namespace tbh {

// A relay or a fuse is a connector (its socket or holder) that says so in the file's own field "component":
// {"type": "relay" or "fuse", "amps", "size", "partNumber"}.
struct Component
{
    enum class Type { None, Relay, Fuse };
    Type type = Type::None;
    double amps = 0;    // 0: not chosen yet
    QString size;       // of a fuse: "Mini"
    QString partNumber; // of the relay or fuse itself; the connector's own is the socket's
};
inline constexpr QLatin1StringView kComponent{"component"}; // Connector::extra
inline constexpr QLatin1StringView kMaxAmps{"maxAmps"};     // Wire::extra: the most it may carry, by its maker

enum RelayPin { kCoilGround, kCoilFeed, kCommon, kOpen, kClosed }; // 85, 86, 30, 87, 87a
enum FusePin { kFeed, kLoad };

Component componentOf(const Connector &connector);
// Which pin does what: pin indexes in the order of RelayPin or FusePin. A relay's go by the numbers on it, in any
// order; with other numbers, and for a fuse, the pins are taken as they come. Empty if the count does not fit.
std::vector<int> componentPins(const Connector &connector);
// "15 A" and "7.5 A"; empty for 0.
QString ampsText(double amps);
// "Fuse, Mini, 15 A" or "Relay, 5-pin, 40 A"; empty for other connectors.
QString componentText(const Connector &connector);

// What a fuse protects: the wires from its load pin on, through splices, shared pins and the contacts of
// relays, up to the next fuse or any other plug.
struct Protected
{
    std::vector<const Wire *> wires;
    std::vector<const Connector *> relays;
};
Protected protectedBy(const Harness &harness, const Connector &fuse);

} // namespace tbh
