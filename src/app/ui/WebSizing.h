// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include "model/Harness.h"

#include <QHash>
#include <QJsonObject>
#include <QStringList>

#include <optional>

// How thick a wire should be: from what the parts on it draw, how far it runs, the fuse in front of it and how
// warm it may get. No browser code.
namespace tbh::app::web {

inline constexpr QLatin1StringView kDrawsAmps{"drawsAmps"};     // Connector::extra: what the part behind this plug draws
// Settings::extra, for the heat chart. The defaults are the careful ones.
inline constexpr QLatin1StringView kWirePlace{"wirePlace"};     // "engine" (default) or "cabin"
inline constexpr QLatin1StringView kWireBundle{"wireBundle"};   // wires that carry current in one loom, from: 1, 3, 4 (default), 7, 25
inline constexpr QLatin1StringView kInsulation{"insulationC"};  // 80 (default), 105 or 125
inline constexpr QLatin1StringView kDropPercent{"dropPercent"}; // there and back, 3 when absent

// What a wire may carry before it gets too warm, from 33 CFR 183.425, table 5, with its factors for engine spaces
// (note 1) and bundles (note 2). Metric sizes count as the AWG size they are at least as thick as. Nothing for
// wires thinner than 18 AWG: the table starts there.
std::optional<double> heatLimit(const Gauge &gauge, const Settings &settings);

struct WireLoad
{
    double amps = 0;
    bool typed = false;  // on the wire itself (Wire::extra "loadAmps"), which goes before what is worked out
    QStringList from;    // labels of the parts that draw it
    QStringList parts;   // and their ids
    QStringList way;     // wires there and back to the part whose way is longest, this one included
    double wayMm = 0;
    bool wayKnown = true;
};
// The wires whose current is certain: every way between a part and its supply, or its ground, goes through them.
QHash<QString, WireLoad> wireLoads(const Harness &harness);
// Why the current of this part cannot be followed, or empty.
QString drawTrouble(const Harness &harness, const Connector &part);

struct SizeAdvice
{
    enum class Reason { None, Heat, Fuse, Drop };
    WireLoad load;
    std::optional<double> limit; // amps, of the size it has now
    bool limitTyped = false;     // from the wire's own "maxAmps"
    QString fuse;                // the smallest fuse in front of it
    double fuseAmps = 0;
    bool lengthKnown = false;    // of the whole way; without it only heat and the fuse are looked at
    double lost = 0;             // volts, in this wire
    double wayLost = 0;          // volts, there and back
    bool dropTooMuch = false;    // for its part of the way, whatever else is wrong
    Reason reason = Reason::None; // what the size it has now is too thin for
    std::optional<Gauge> use;    // the thinnest that does; empty if none up to 1/0 does
};
QHash<QString, SizeAdvice> sizeAdvice(const Harness &harness);

QJsonObject sizeData(const Harness &harness, const Wire &wire, const SizeAdvice &advice);
// {"text", "pick"} of every wire that is too thin.
QString sizeProblem(const Harness &harness, const Wire &wire, const SizeAdvice &advice);

} // namespace tbh::app::web
