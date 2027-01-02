// SPDX-License-Identifier: GPL-3.0-or-later
// Small harnesses to start from. They use no vehicle's data: pin numbers are ours, except the relay's, which are printed
// on the relay (30, 85, 86, 87). Wire sizes are left open, because they depend on what the person connects.
import { Harness } from './wirelist.js';

const wire = (h, a, b, name, base, stripe = '') => h.wire(a, b, { name, color: { baseColor: base, stripeColor: stripe }, gauge: { system: 'mm2', value: 0 } });
const plug = (h, name, pins, about = {}) => {
  const ends = pins.map(([label, circuit]) => h.pin(name, String(label), { circuit }));
  Object.assign(h.connector(name).item, about);
  return ends;
};

// Two wires at a time, twisted: a CAN pair's own cable.
const twist = (label, wires) => ({ id: `cable-${label}`, label, wireIds: wires, twisted: true, layLengthMm: 25.4, shieldWireId: '', source: 'built', partNumber: '', shieldPartNumber: '', notes: '' });

function relay() {
  const h = new Harness();
  const [fuseIn, fuseOut] = plug(h, 'Fuse', [[1, 'From battery'], [2, 'To relay']], { component: { type: 'fuse' }, description: 'Inline fuse holder, close to the battery', notes: 'Choose the fuse for the load, and wires that can carry more than the fuse.' });
  const [r85, r86, r30, r87] = plug(h, 'Relay', [[85, 'Coil, switched to ground'], [86, 'Coil, switched +12V'], [30, 'Power in'], [87, 'Power out']], { component: { type: 'relay' }, description: 'Four-pin relay socket' });
  const [plus, minus] = plug(h, 'Fan or pump', [[1, '+12V'], [2, 'Ground']], { description: 'The load\'s plug' });
  wire(h, h.loose('Battery +'), fuseIn, 'Battery feed', 'RED');
  Object.assign(h.freeEnds.at(-1), { kind: 'eyelet' });
  wire(h, fuseOut, r30, 'Fused battery feed', 'RED');
  wire(h, r87, plus, 'Relay output', 'RED', 'WHT');
  wire(h, minus, h.loose('Ground'), 'Load ground', 'BLK');
  wire(h, r86, h.loose('Ignition +12V'), 'Switched +12V', 'YEL');
  wire(h, r85, h.loose('Switch or ECU output'), 'Relay control', 'WHT');
  const made = h.finish();
  const { pins } = made.connectors.find((c) => c.component?.type === 'relay');
  pins.push(...['85', '86', '30', '87'].map((label) => pins.find((p) => p.label === label)).filter(Boolean)); // the coil first, as the symbol is drawn
  pins.splice(0, 4);
  return made;
}

function can() {
  const h = new Harness();
  const names = ['ECU', 'Dash', 'Third module'];
  const ends = names.map((n) => plug(h, n, [[1, 'CAN high'], [2, 'CAN low'], [3, 'Switched +12V'], [4, 'Ground']], { partNumber: 'DTM06-4S', manufacturer: 'TE / Deutsch', gender: 'female' }));
  const cables = [];
  const [high, low] = ['Splice CAN high', 'Splice CAN low'].map((n) => () => h.loose(n));
  ends.forEach(([hi, lo, plus, minus], i) => {
    wire(h, hi, high(), 'CAN high', 'YEL');
    wire(h, lo, low(), 'CAN low', 'GRN');
    cables.push(twist(`CAN ${names[i]}`, h.wires.slice(-2).map((w) => w.id)));
    wire(h, plus, h.loose('Fused ignition +12V'), 'Switched +12V', 'RED');
    wire(h, minus, h.loose('Chassis ground'), 'Ground', 'BLK');
  });
  h.connector('ECU').item.notes = 'The bus needs a 120 ohm resistor at each of its two ends, often inside a module. Keep the branch to a module in the middle short.';
  return { ...h.finish(), cables };
}

// A plug at the firewall or valley with one signal for each injector, and power on the rest.
function injectors(count, ways) {
  return () => {
    const h = new Harness();
    const all = Array.from({ length: ways }, (_, i) => [i + 1, i < count ? `Injector ${i + 1}` : 'Injector +12V']);
    const main = plug(h, 'Injector plug', all, { partNumber: `DTM04-${ways === 6 ? '6P' : `${String(ways).padStart(2, '0')}PA`}`, manufacturer: 'TE / Deutsch', gender: 'male', notes: 'Pin order is ours: match it to the plug it meets.' });
    for (const end of main.slice(count)) wire(h, end, h.loose('Splice +12V'), 'Injector +12V', 'RED');
    for (let i = 0; i < count; i++) {
      const [plus, signal] = plug(h, `INJ-${i + 1}`, [[1, 'Injector +12V'], [2, `Injector ${i + 1}`]], { description: 'Injector plug' });
      wire(h, h.loose('Splice +12V'), plus, 'Injector +12V', 'RED');
      wire(h, main[i], signal, `Injector ${i + 1}`, 'BLU');
    }
    return h.finish();
  };
}

function sensors() {
  const h = new Harness();
  const [five, zero, tps, map, clt, iat] = plug(h, 'ECU', [[1, 'Sensor +5V'], [2, 'Sensor ground'], [3, 'Throttle position'], [4, 'MAP'], [5, 'Coolant temperature'], [6, 'Air temperature']],
    { description: 'Stand-in: swap it for your ECU from Library > Modules', notes: 'Pin numbers here are ours, not your ECU\'s.' });
  wire(h, five, h.loose('Splice +5V'), 'Sensor +5V', 'ORN');
  wire(h, zero, h.loose('Splice sensor ground'), 'Sensor ground', 'BLK', 'WHT');
  for (const [name, signal, text, color, three] of [['Throttle sensor', tps, 'Throttle position', 'WHT', true], ['MAP sensor', map, 'MAP', 'GRN', true], ['Coolant sensor', clt, 'Coolant temperature', 'YEL'], ['Air temp sensor', iat, 'Air temperature', 'TAN']]) {
    const pins = plug(h, name, three ? [[1, 'Sensor +5V'], [2, text], [3, 'Sensor ground']] : [[1, text], [2, 'Sensor ground']], { notes: 'Check your sensor\'s own pin order: these numbers are ours.' });
    if (three) wire(h, h.loose('Splice +5V'), pins[0], 'Sensor +5V', 'ORN');
    wire(h, signal, pins[three ? 1 : 0], text, color);
    wire(h, h.loose('Splice sensor ground'), pins[three ? 2 : 1], 'Sensor ground', 'BLK', 'WHT');
  }
  return h.finish();
}

export const TEMPLATES = [
  { id: 'relay', name: 'Fan or pump on a relay', about: 'Fuse, relay, load, switch and ground', make: relay },
  { id: 'can', name: 'CAN bus with three modules', about: 'Twisted pairs, with power and ground', make: can },
  { id: 'sensors', name: 'Engine sensors', about: 'Throttle, MAP and two temperatures, sharing 5 V and ground', make: sensors },
  { id: 'injectors-4', name: 'Injectors, 4 cylinders', about: 'One plug to four injectors', make: injectors(4, 6) },
  { id: 'injectors-6', name: 'Injectors, 6 cylinders', about: 'One plug to six injectors', make: injectors(6, 8) },
  { id: 'injectors-8', name: 'Injectors, 8 cylinders', about: 'One plug to eight injectors', make: injectors(8, 12) },
];
