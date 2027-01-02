// SPDX-License-Identifier: GPL-3.0-or-later
// Names to offer: what a wire is for, and what a connector is. One that ends in # comes with the next free number.
const FUNCTIONS = {
  'Fuel and spark': ['Injector #', 'Ignition coil #', 'Fuel pump', 'Fuel pump relay', 'Fuel pressure', 'Fuel temperature', 'Flex fuel', 'Fuel level'],
  'Engine position': ['Crank signal', 'Crank signal +', 'Crank signal -', 'Cam signal', 'Cam signal +', 'Cam signal -', 'Cam control (VVT)', 'Tach'],
  Air: ['TPS', 'MAP', 'MAF', 'IAT (air temperature)', 'IAC (idle valve)', 'Throttle motor +', 'Throttle motor -', 'Pedal position 1', 'Pedal position 2', 'Boost solenoid', 'Turbo speed', 'EGR valve'],
  'Engine sensors': ['CLT (coolant temperature)', 'Oil pressure', 'Oil temperature', 'Knock sensor #', 'O2 sensor signal', 'O2 heater', 'Wideband signal', 'EGT #'],
  Diesel: ['Glow plug #', 'Rail pressure sensor', 'Rail pressure valve', 'Suction control valve'],
  'Power and ground': ['Battery +12V', 'Ignition +12V', 'Start signal', 'Sensor +5V', 'Sensor ground', 'Ground', 'Alternator charge light', 'Alternator field'],
  Network: ['CAN high', 'CAN low', 'LIN', 'K-line', 'Wake-up', 'Shield'],
  Gearbox: ['Shift solenoid #', 'Line pressure solenoid', 'Lockup solenoid', 'Input speed', 'Output speed', 'Park/neutral', 'Reverse light', 'Shift up', 'Shift down'],
  Body: ['Fan relay', 'Fan control', 'A/C request', 'A/C clutch', 'Brake switch', 'Clutch switch', 'Vehicle speed', 'Wheel speed #', 'Horn', 'High beam', 'Low beam', 'Parking light', 'Left turn', 'Right turn', 'Brake light', 'Wiper', 'Spare #'],
};
const CONNECTORS = {
  Engine: ['ECU plug #', 'DDE plug #', 'DME plug #', 'INJ-#', 'Coil #', 'Glow plug module', 'Crank sensor', 'Cam sensor', 'Throttle body', 'Pedal', 'MAP sensor', 'MAF sensor', 'Air temp sensor', 'Coolant sensor', 'Oil pressure sensor', 'Knock sensor #', 'O2 sensor #', 'Fuel pump', 'Fuel rail sensor', 'Idle valve', 'Alternator', 'Starter', 'Turbo actuator', 'EGR valve'],
  Gearbox: ['TCU plug #', 'Transmission', 'Gear selector', 'Transfer case', 'Reverse switch', 'Vehicle speed sensor'],
  Chassis: ['ABS', 'Steering servo', 'Brake booster', 'Wheel speed sensor #', 'Air suspension', 'Fan', 'A/C compressor', 'Headlight left', 'Headlight right', 'Tail light left', 'Tail light right', 'Wiper motor'],
  Cabin: ['Dash', 'Instrument cluster', 'Ignition switch', 'Brake switch', 'Clutch switch', 'OBD port', 'Keypad', 'Radio', 'Airbag module'],
  Power: ['Fuse box', 'Relay #', 'PDM plug #', 'Junction box', 'Battery', 'Bulkhead plug #', 'CAN gateway'],
};

// The next number that nothing called this has.
export function nextFree(pattern, used) {
  if (!pattern.endsWith('#')) return pattern;
  const stem = pattern.slice(0, -1);
  const taken = new Set(used.filter((u) => u.toLowerCase().startsWith(stem.toLowerCase())).map((u) => u.slice(stem.length).trim()));
  let n = 1;
  while (taken.has(String(n))) n++;
  return stem + n;
}
// For kit.js's suggest(): what the harness already uses comes first. `own` is the name being changed.
function offer(groups, used, own) {
  const others = [...new Set(used.map((u) => u.trim()).filter(Boolean))];
  const known = new Set(others.map((u) => u.toLowerCase()));
  const list = Object.entries(groups).flatMap(([group, names]) => names.map((n) => ({ value: nextFree(n, others.filter((u) => u !== own)), detail: group })));
  return [...list.filter((c) => !known.has(c.value.toLowerCase())), ...others.map((value) => ({ value, detail: 'In this harness' }))];
}
export const functionChoices = (used, own = '') => offer(FUNCTIONS, used, own);
export const connectorChoices = (used, own = '') => offer(CONNECTORS, used, own).filter((c) => c.detail !== 'In this harness'); // two plugs do not share a name

// One name for several wires: "Injector 1" for four is Injector 1 to 4, and "Ground" is the same on all.
export function nameAll(text, count) {
  const m = /^(.*?)(\d+)$/.exec(text.trim());
  // A number that belongs to the name, as in +12 or Terminal 87, is not counted up.
  if (!m || count < 2 || /[+-]$|\b(terminal|term|kl|kl\.)\s*$/i.test(m[1]) || !/[a-z]/i.test(m[1])) return Array(count).fill(text.trim());
  return Array.from({ length: count }, (_, i) => `${m[1]}${Number(m[2]) + i}`);
}
// Wires in the order of their pins on the plug that most of them share: eight injectors count along the ECU's plug.
// connectors: [{ id, label, rows: [{ pin, row }] }].
export function byPins(wires, connectors) {
  const places = new Map(connectors.flatMap((c) => c.rows.map((r) => [`${c.id} ${r.pin}`, r.row])));
  const pinsOf = (w) => [w.endA, w.endB].filter((e) => e?.type === 'pin');
  const shared = new Map();
  for (const w of wires) for (const id of new Set(pinsOf(w).map((e) => e.connectorId))) shared.set(id, (shared.get(id) || 0) + 1);
  const [main] = [...shared].sort((a, b) => b[1] - a[1])[0] || [];
  const at = (w) => {
    const end = pinsOf(w).find((e) => e.connectorId === main);
    return end ? places.get(`${end.connectorId} ${end.pinId}`) ?? 9999 : 9999;
  };
  return [...wires].sort((a, b) => at(a) - at(b));
}

// "Elite 2500 A" in the box of a "Haltech Elite 2500" is plug A.
export function shortName(label, box) {
  const words = (box || '').trim().split(/\s+/);
  for (let i = 0; i < words.length; i++) { // all of the box's name, or its last words
    const start = words.slice(i).join(' ').toLowerCase();
    const rest = label.slice(start.length);
    if (start && label.toLowerCase().startsWith(start) && /^[\s:,.-]+\S/.test(rest)) return rest.replace(/^[\s:,.-]+/, '');
  }
  return label;
}
