// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include "model/Harness.h"

#include <QJsonArray>
#include <QJsonObject>

#include <optional>

// Checks of our own beside the original's (calc::findProblems()): the voltage a wire loses on the
// way, crossed wires, and parts nothing is connected to. No browser code.
namespace tbh::app::web {

// The current a wire carries and the harness's voltage are kept in the file's own fields, which the
// original keeps when it does not know them.
inline constexpr QLatin1StringView kLoadAmps{"loadAmps"};     // Wire::extra
inline constexpr QLatin1StringView kSystemVolts{"systemVolts"}; // Settings::extra, 12 when absent
inline constexpr double kMostDropPercent = 3;

// Copper cross-section, mm2: AWG n is pi/4 * (0.127 * 92^((36 - n) / 39))^2.
double copperAreaMm2(const Gauge &gauge);
// Volts lost along `lengthMm` of copper at 20 degrees C (0.01724 ohm mm2 / m), one way.
double voltageDrop(const Gauge &gauge, double lengthMm, double amps);
double systemVolts(const Harness &harness);
// The thinnest common size (same system as `like`) that loses no more than `percent` of `volts`.
std::optional<Gauge> gaugeForDrop(const Gauge &like, double lengthMm, double amps, double volts, double percent);

// For the wire's panel: {} without a current. {"text", "ok", "better"} or {"text", "waiting"}.
QJsonObject dropData(const Harness &harness, const Wire &wire, double lengthMm, bool lengthKnown);

// [{"pick": {"kind", "id"}, "text", "error"}]
QJsonArray ownProblems(const Harness &harness);

} // namespace tbh::app::web
