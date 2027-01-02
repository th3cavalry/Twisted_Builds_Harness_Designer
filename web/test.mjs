// SPDX-License-Identifier: GPL-3.0-or-later
// Run with: node web/test.mjs
import { KINDS_OF_MODULE, BUILT_IN, bring, changed, compare, cutOut, inWords, joins, used, matches, regain, signalOf, toInsert, addFirmware, checkedFirmware, keepFirmware, withFirmware, withoutFirmware } from './blocks.js';
import { checkedConnector, differences, isSafety, makeName } from './cars.js';
import { KINDS, MODULES, findModules } from './modules.js';
import { plan } from './twist.js';
import { makeEnd, readColor, readEnd, readSize } from './sheet.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The page loads pinlist.js as a module; without a package.json, node needs telling.
const lists = await import(`data:text/javascript,${encodeURIComponent(readFileSync(new URL('./pinlist.js', import.meta.url), 'utf8'))}`);
const { splitRows, guessColumns, toPins, connectorJson, rowsFromPieces, pageNumbers } = lists;
const read = (text) => {
  const rows = splitRows(text);
  const { header, columns } = guessColumns(rows);
  return { columns, ...toPins(rows, header, columns) };
};

// A spreadsheet copy with a header, a wrapped row, and the header again on the next page.
let r = read('Pin\tSignal\tColor\tSize\tType\n1\tInjector 1\tRD/WS\t0.75\tA\n2\tRail pressure\tSW/BL\t0.5\tE\n\tsensor\t\t\t\nPin\tSignal\tColor\tSize\tType\n4\tGround\tBR\t2.5\tM\n');
assert.deepEqual(r.columns, ['pin', 'circuit', 'color', 'size', 'notes']);
assert.deepEqual(r.pins[1], { label: '2', circuit: 'Rail pressure sensor', color: 'SW/BL', size: '0.5', notes: 'E' });
assert.equal(r.pins.length, 3);
assert.deepEqual(r.warnings, ['Not in the list: pin 3.']);

// CSV without a header, quoted cells, columns in another order.
r = read('"Crank, signal",BLK,A1\n"Say ""hi""",RED/WHT,A2\nCam signal,GRN,A3');
assert.deepEqual(r.columns, ['circuit', 'color', 'pin']);
assert.deepEqual(r.pins.map((p) => p.circuit), ['Crank, signal', 'Say "hi"', 'Cam signal']);
assert.deepEqual(r.warnings, []);

// Plain typed lines, and two circuits on one pin.
r = read('1: Battery +\n2 - Ground\n2 Shield');
assert.deepEqual(r.pins.map((p) => [p.label, p.circuit]), [['1', 'Battery +'], ['2', 'Ground'], ['2', 'Shield']]);
assert.deepEqual(r.warnings, ['Listed more than once: pin 2.']);
assert.deepEqual(read('').pins, []);
assert.deepEqual(read('A-1;CAN high;18 AWG\nA-2;CAN low;18 AWG').columns, ['pin', 'circuit', 'size']);

const [c] = JSON.parse(connectorJson({ label: 'X1', pins: [{ label: '1', circuit: 'a', color: 'RED', size: '0.5', notes: 'n' }, { label: '2' }] }));
assert.deepEqual(c.pins[0], { id: 'pin-0', label: '1', circuitText: 'a', notes: 'RED 0.5; n' });
assert.equal(c.pins[1].notes, '');

// PDF pieces: words of one cell joined, an empty cell kept empty, the page title above.
const piece = (str, x, y) => ({ str, x, y, width: str.length * 5, height: 10 });
assert.deepEqual(
  rowsFromPieces([
    piece('DDE plug', 50, 900), piece('1', 50, 800), piece('Injector', 100, 800), piece('1', 143, 800), piece('RD', 300, 800),
    piece('2', 50, 780), piece('Ground', 100, 780.4), piece('3', 50, 760), piece('BL', 300, 760),
  ]),
  [['DDE plug', '', ''], ['1', 'Injector 1', 'RD'], ['2', 'Ground', ''], ['3', '', 'BL']],
);
assert.deepEqual(pageNumbers('2-4, 9, x', 5), [2, 3, 4]);
// Bench page lists.
const { csv, labelsOf, labelLines, pinRows } = await import(`data:text/javascript,${encodeURIComponent(readFileSync(new URL('./benchlist.js', import.meta.url), 'utf8'))}`);
const w1 = { circuitId: 'C001', name: '+12V', color: 'RED', size: '18 AWG', to: 'S1' };
const j1 = { id: 'a', label: 'J1', pins: [{ id: '1', label: 'A1', circuit: 'x', notes: '', wires: [w1] }, { id: '2', label: 'A2', circuit: '', notes: '', wires: [] }] };
assert.deepEqual(labelsOf([j1]).map(labelLines), [['C001 +12V', 'J1 : A1 \u2192 S1', 'RED 18 AWG']]);
assert.equal(labelsOf([j1], { skip: (key) => key === 'a 1' }).length, 0);
assert.equal(labelsOf([j1], { only: 'b' }).length, 0);
assert.deepEqual(pinRows([j1], { 'a 1': { plan: 'keep', done: true } })[1], ['J1', 'A1', 'x', 'RED', '18 AWG', 'S1', 'keep', 'yes', '']);
assert.equal(csv([['+12V', '=1+1', 'a"b,c', '-cmd|x']]), '\uFEFF+12V,\'=1+1,"a""b,c",\'-cmd|x\r\n');
// Fuse checks. Expected values are read off FAA AC 43.13-1B tables 11-3 and 11-9.
const load = (file) => import(`data:text/javascript,${encodeURIComponent(readFileSync(new URL(file, import.meta.url), 'utf8'))}`);
const { tableSize, circuitsOf, checkCircuit } = await load('./fuses.js');
const awg = (value) => ({ system: 'awg', value });
const mm2 = (value) => ({ system: 'mm2', value });
assert.deepEqual([18, 19, 24, 0].map((v) => tableSize(awg(v))), [18, 20, null, 0]);
// 0.5 mm2 = 987 circular mils: over 22 AWG's 755, under 20 AWG's 1216. 0.35 mm2 = 691: under all.
assert.deepEqual([0.35, 0.5, 0.75, 1, 1.5, 2.5, 4, 6].map((v) => tableSize(mm2(v))), [null, 22, 20, 18, 16, 14, 12, 10]);
assert.equal(tableSize(undefined), null);
const wireOf = (id, gauge, size, ...ends) => ({ id, name: id, gauge, size, ends });
const feed = wireOf('feed', awg(14), '14 AWG', 'pin a 1', 'splice s');
const tap = wireOf('tap', awg(20), '20 AWG', 'splice s', 'pin b 1');
const ground = [wireOf('g1', awg(18), '18 AWG', 'pin c 1', 'free g'), wireOf('g2', awg(18), '18 AWG', 'pin d 1', 'free g')];
assert.deepEqual(circuitsOf([feed, tap, ...ground]).map((c) => c.map((w) => w.id)), [['feed', 'tap'], ['g1'], ['g2']]);
let warned = checkCircuit([feed, tap], 15, { tap: 2 }); // 15 A is right for 14 AWG, not for the 20 AWG tap (5 A)
assert.equal(warned.length, 1);
assert.match(warned[0], /^tap: a 15 A fuse is bigger than the 5 A/);
assert.deepEqual(checkCircuit([feed], 15, { feed: 10 }), []);
assert.match(checkCircuit([wireOf('x', awg(10), '10 AWG')], 20, { x: 16 })[0], /over 75%/); // 15 A is 75% of 20
assert.match(checkCircuit([wireOf('x', awg(10), '10 AWG')], 20, { x: 21 }).at(-1), /more than the 20 A fuse/);
assert.match(checkCircuit([tap], 0, { tap: 1 })[0], /No fuse/);
assert.match(checkCircuit([wireOf('x', mm2(0.35), '0.35 mm2')], 5, {})[0], /thinner than the table/);
assert.deepEqual(checkCircuit([feed], 0, {}), []);

// Full-size board: a 300 mm trunk with a 100 mm branch drawn straight down in its middle.
const { placeBoard, straightTrunk, crossings, turnBranch, sheetsFor, boardPdf } = await load('./board.js');
const nodeAt = (id, x, y, type = 'connector') => ({ id, type, x, y, label: id.toUpperCase(), pins: 2, partNumber: '' });
const segment = (id, a, b, lengthMm) => ({ id, a, b, lengthMm, label: '' });
const layout = {
  units: 'mm', accessories: [],
  nodes: [nodeAt('a', 0, 0), nodeAt('m', 10, 0, 'branch'), nodeAt('b', 20, 0), nodeAt('c', 10, 5)],
  segments: [segment('am', 'a', 'm', 100), segment('mb', 'm', 'b', 200), segment('mc', 'm', 'c', 50)],
};
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ${b}`);
let board = placeBoard(layout);
const spot = (id) => board.nodes.find((x) => x.id === id);
near(Math.abs(spot('a').x - spot('b').x), 300);
near(spot('c').y - spot('m').y, 50);
near(board.size.width, 300);
near(board.size.height, 50);
board = placeBoard(layout, turnBranch(board, 'mc', -Math.PI / 2));
near(spot('c').y - spot('m').y, -50);
board = placeBoard(layout, straightTrunk(layout), Math.PI / 2);
near(board.size.height, 300);
board = placeBoard({ ...layout, segments: [...layout.segments, segment('bc', 'b', 'c', 10)] });
assert.equal(board.loops.length, 1, 'a loop is reported, not drawn wrong');
assert.equal(placeBoard({ ...layout, segments: [segment('am', 'a', 'm', 0)] }).missing.length, 1);
assert.equal(crossings({ nodes: [nodeAt('p', 0, 0), nodeAt('q', 10, 10), nodeAt('r', 0, 10), nodeAt('s', 10, 0)],
  segments: [{ from: 'p', to: 'q' }, { from: 'r', to: 's' }] }), 1);
// Letter: 279.4 - 20 = 259.4 mm wide view, 12 mm overlap. 300 + 90 mm wide needs 2 columns, one row.
board = placeBoard(layout);
assert.deepEqual([sheetsFor(board, { sheet: 'letter' }).columns, sheetsFor(board, { sheet: 'letter' }).rows], [2, 1]);
assert.equal(sheetsFor(board, { roll: 610 }).sheets.length, 1);
const pdf = boardPdf(board, layout, { sheet: 'letter' }, 'A (test) \u2192');
assert.ok(pdf.includes('/MediaBox [0 0 792 612]') && pdf.includes('A \\(test\\) ->'));
// An AI's answer: JSON, a Markdown table, or a table with chat around it.
const { parseReading, doubts } = lists;
const want = { pin: '1', circuit: 'CAN high', color: 'RD/WS', size: '0.5', notes: '' };
assert.deepEqual(parseReading('Sure! {"rows": [{"pin": 1, "circuit": "CAN high", "color": "RD/WS", "size": "0.5", "extra": 9}]}'), [want]);
assert.deepEqual(parseReading('Here:\n\n| Pin | Signal | Color | Size | Notes |\n|---|:-:|---|---|---|\n| 1 | CAN high | RD/WS | 0.5 | |\n'), [want]);
assert.deepEqual(parseReading('Here is the table:\n```text\nPin\tSignal\tColor\tSize\tNotes\n1\tCAN high\tRD/WS\t0.5\t\n```\nAnything else?'), [want]);
assert.deepEqual(parseReading('I cannot read that.').length, 0);
assert.deepEqual(doubts(want, [want]), []);
assert.deepEqual(doubts({ ...want, color: 'RDWX9', size: '0.57' }, [want, want]), ['pin', 'color', 'size']);
// Whole harnesses. From | Pin | To | Pin, merged cells, German colors, metric sizes.
const { toHarness, isWholeHarness, colorReader, sizeReader, lengthReader, fromWireViz } = await load('./wirelist.js');
const harnessOf = (text) => {
  const rows = splitRows(text);
  const { header, columns } = guessColumns(rows);
  assert.ok(isWholeHarness(columns), columns.join());
  return toHarness(rows, header, columns);
};
let h = harnessOf('From\tPin\tTo\tPin\tSignal\tColor\tSize\tLength (cm)\nX1\t2\tX2\t1\tRail\tSW/GE\t0,5\t120\n\t1\tX2\t2\tGround\tBR\t2.5\t\nX1\t3\tS1\t\tFeed\tRT\t1\t10 mm\nX2\t3\tS1\t\tFeed\tRT\t1\t\nX2\t4\tGND stud\t\tEarth\tBR\t4\t\n');
assert.deepEqual(h.connectors.map((c) => [c.label, c.pins.map((p) => p.label)]), [['X1', ['1', '2', '3']], ['X2', ['1', '2', '3', '4']]]);
assert.deepEqual([h.wires.length, h.splices.map((s) => s.label), h.freeEnds.map((f) => [f.kind, f.label])], [5, ['S1'], [['eyelet', 'GND stud']]]);
let [w] = h.wires;
assert.deepEqual([w.baseColor, w.stripeColor, w.gauge, w.lengthOverrideMm, w.name], ['BLK', 'YEL', { system: 'mm2', value: 0.5 }, 1200, 'Rail']);
assert.equal(h.connectors[0].pins.find((p) => p.id === w.endA.pinId).label, '2', 'sorting pins keeps the wire on its pin');
assert.equal(h.wires[2].lengthOverrideMm, 10);
assert.deepEqual(h.warnings, []);
// A connector column without wires; places and pins in one cell; an unclear size and length.
h = harnessOf('Connector,Pin,Circuit,Color\nJ1,1,A,RED\nJ1,2,B,BL\nJ2,1,C,');
assert.deepEqual([h.connectors.length, h.wires.length, h.connectors[0].pins[1].notes], [2, 0, 'BL']);
assert.deepEqual(h.warnings, ['Colors kept as written: BL.']);
h = harnessOf('From;To;Gauge;Length\nJ1:4;J2 pin 7;6;20');
assert.deepEqual([h.connectors.map((c) => c.pins[0].label), h.wires[0].gauge.value], [['4', '7'], 0]);
assert.equal(h.warnings.length, 2);
assert.deepEqual(['GR', 'BL/WS'].map((c) => colorReader(['SW'])(c).baseColor), ['GRY', 'BLU']);
assert.deepEqual([sizeReader(['18', '6'])('6'), sizeReader(['6'], 'AWG')('6'), sizeReader(['0.5', '6'])('6')], [{ system: 'awg', value: 6 }, { system: 'awg', value: 6 }, { system: 'mm2', value: 6 }]);
assert.deepEqual([lengthReader('Length (in)')('2'), lengthReader('Length')('2 ft'), lengthReader('Length')('2')], [50.8, 609.6, null]);
// One connector's list with a "To" column stays a plain pin list.
assert.deepEqual(guessColumns(splitRows('Pin\tSignal\tTo\n1\tA\tFuse F12\n2\tB\tGround')).columns, ['pin', 'circuit', 'notes']);
// WireViz, as its loader gives it.
h = fromWireViz({
  connectors: { X1: { type: 'D-Sub', subtype: 'female', pinlabels: ['GND', 'RX', 'TX'] }, X2: { pincount: 3 }, F: { style: 'simple', type: 'Ferrule' } },
  cables: { W1: { gauge: '0.25 mm2', length: 0.2, colors: ['WH', 'BN', 'GNYE'], wirecount: 3, shield: true } },
  connections: [[{ X1: ['GND', 'RX'] }, { W1: ['1-2'] }, { X2: [3, 1] }], [{ X1: [3] }, { W1: [3] }, 'F'], [{ X1: 1 }, { W1: 's' }]],
});
assert.deepEqual(h.wires.map((x) => [x.baseColor, x.stripeColor, x.gauge.value, x.lengthOverrideMm]), [['WHT', '', 0.25, 200], ['BRN', '', 0.25, 200], ['GRN', 'YEL', 0.25, 200]]);
assert.equal(h.connectors[0].pins[0].circuitText, 'GND');
assert.equal(h.freeEnds[0].label, 'F Ferrule');
// Concentric twist: equal wires go 1 + 6 + 12 round, each layer adding two diameters.
const same = (n, more = {}) => Array.from({ length: n }, (_, i) => ({ id: i, od: 2, mm: 100, to: 'X', ...more }));
const lay = (wires) => {
  const p = plan(wires);
  return [p.core.length, ...p.layers.map((l) => l.items.length), p.fillers, Number(p.across.toFixed(2))];
};
assert.deepEqual(lay(same(7)), [1, 6, 0, 6]);
assert.deepEqual(lay(same(19)), [1, 6, 12, 0, 10]);
// Ten: 3 in the core are 4.31 across, 2 * asin(2 / 6.31) = 36.95 degrees a wire, so 9 go round: 7 wires and 2 fillers.
// Or 2 (4 across): 2 * asin(2 / 6) = 38.94 degrees, 9 round: 8 and 1. That one.
assert.deepEqual(lay(same(10)), [2, 8, 1, 8]);
// The wire that runs furthest is the core; a pair stays together, two wires across.
const mixed = plan([...same(6), { id: 'far', od: 2, mm: 900 }]);
assert.equal(mixed.core[0].wires[0].id, 'far');
const pair = plan([...same(5), { id: 'h', od: 1.5, mm: 500, cable: { id: 'c' } }, { id: 'l', od: 1.5, mm: 500, cable: { id: 'c' } }]);
assert.deepEqual([pair.core[0].wires.length, pair.core[0].od], [2, 3]);
assert.deepEqual(plan([]), null);
// Modules: plug sizes as the makers state them, no repeated pins or ids, and a source for each.
const sizes = Object.fromEntries(MODULES.map((m) => [m.id, m.connectors.map((c) => c.pins.length)]));
assert.deepEqual(sizes, {
  'ecumaster-emu-pro-16': [34, 26, 34, 26], 'ecumaster-emu-black': [39, 24], 'haltech-elite-1500': [34, 26],
  'hptuners-core-ecu': [34, 26, 34, 26], 'maxxecu-gen2-race': [34, 34, 34, 34], 'holley-terminator-x': [34, 26], 'turbolamik-tcu': [90], 'ecumaster-pmu-16': [39, 1], 'bussmann-15303-1': [20, 2],
  'autosportlabs-esp32-can-x2': [4, 4, 20, 20], 'autosportlabs-esp32-can-x2-revc': [6, 20, 20],
  'ecumaster-emu-pro-8': [34, 26, 34], 'haltech-elite-2500': [34, 26], 'haltech-nexus-r5': [34, 26, 34, 26, 4], 'haltech-pd16': [34, 4], 'aem-infinity-506-508': [80],
  'ampefi-ms3pro-evo-plus': [35, 35, 23], 'ecumaster-pmu-24': [39, 1], 'ecumaster-adu': [35],
  'motec-m130': [34, 26], 'motec-m150': [34, 26, 34, 26], 'link-g4x-furyx': [34, 34], 'link-g4x-xtremex': [34, 34], 'link-g4x-stormx': [34, 34],
  'link-g5-voodoo-pro': [34, 34, 26], 'link-g5-voodoo-neo-4': [34, 34, 4], 'link-g5-voodoo-neo-6': [34, 34, 4], 'fueltech-ft700': [34, 34, 26, 26, 14],
  'microsquirt-v3': [35], 'speeduino-v04': [40],
  'motec-pdm15': [34, 26, 1], 'motec-pdm30': [34, 26, 1], 'motec-c125': [34], 'motec-c1212': [34], 'aim-pdm08': [35, 1], 'aim-pdm32': [35, 35, 1],
  'link-razor-pdm': [26], 'maxxecu-pdm20': [34, 26, 1], 'ecumaster-gdi-driver': [26, 26], 'emtron-sl8': [34, 34], 'haltech-ic-7': [34],
  'lilygo-t-2can': [2, 4, 4], 'lilygo-t-can485': [2, 3, 3], 'waveshare-esp32-s3-rs485-can': [2, 2, 2], 'waveshare-esp32-s3-can-2ch': [2, 2, 2], 'rejsacan-v3': [2, 2], 'rejsacan-v6': [6],
  'meatpi-wican-usb': [4], 'meatpi-wican-obd': [16], 'meatpi-wican-pro': [16], 'macchina-a0': [16],
});
for (const m of MODULES) {
  assert.ok(KINDS[m.kind] && m.source[1].startsWith('https://'), m.id);
  for (const c of m.connectors) assert.equal(new Set(c.pins.map((p) => p.label)).size, c.pins.length, c.label);
}
// Where a module's plug has a drawing, every pin is on it once.
{
  const { faceOf, faceTrouble } = await import('./faces.js');
  let drawn = 0;
  for (const m of MODULES) for (const c of m.connectors) {
    const face = faceOf(c);
    if (!face) continue;
    drawn++;
    assert.deepEqual(faceTrouble(face.rows, c.pins.map((p) => p.label)), { missing: [], unknown: [], twice: [] }, c.label);
  }
  assert.equal(drawn, 61); // every Superseal 1.0 plug of the MoTeC, Link and FuelTech modules, the MicroSquirt's AMPSEAL, and 20 of the older ones
}
// On paper: from the wire side, one drawing for every plug of a part number, and only with a place for every pin.
{
  const { facesToPrint } = await import('./faces.js');
  const pins = (...labels) => labels.map((label) => ({ label }));
  const typed = { rows: '1 2', side: 'mating', latch: 'left' };
  const f = facesToPrint([
    { id: 'a', partNumber: 'X-1', face: typed, pins: pins('1', '2') }, { id: 'b', partNumber: 'X-1 ', pins: pins('1', '2') },
    { id: 'c', partNumber: 'X-1', pins: pins('1', '2', '3') }, { id: 'd', partNumber: '', pins: pins('1') }, { id: 'e', partNumber: 'DTM06-4S', pins: pins('1', '2', '3', '4') },
  ]);
  assert.deepEqual(Object.keys(f), ['a', 'b', 'e']);
  // Typed from the front, 1 is at the left; from the wire side it is at the right, and so is the latch.
  assert.deepEqual(f.a, { cells: [['1', 1.5, 0.5, 1], ['2', 0.5, 0.5, 1]], w: 2, h: 1, round: false, latch: 'right' });
  assert.deepEqual(f.e.cells.map((c) => c[0]), ['4', '1', '3', '2']);
}
// Spot checks against the makers' pages.
const pinOf = (id, plug, label) => MODULES.find((m) => m.id === id).connectors[plug].pins.find((p) => p.label === label);
for (const [id, plug, label, circuit] of [
  ['haltech-elite-2500', 0, '26', 'ECU injector power input (required)'], ['haltech-elite-2500', 0, '31', 'Stepper 1 P1 / DPO'], ['haltech-elite-2500', 1, '11', '+13.8V ECU supply'], ['haltech-elite-2500', 1, '23', 'CAN high'],
  ['haltech-nexus-r5', 0, 'A13', 'Ignition switch 1'], ['haltech-nexus-r5', 0, 'A27', 'Ignition 1'], ['haltech-nexus-r5', 1, 'B14', 'Injector 17'], ['haltech-nexus-r5', 1, 'B20', 'Injector 18'], ['haltech-nexus-r5', 2, 'C21', 'CAN 2 high'], ['haltech-nexus-r5', 2, 'C28', 'MAP'], ['haltech-nexus-r5', 3, 'D9', 'Signal ground B'], ['haltech-nexus-r5', 3, 'D15', '+5V sensor supply'], ['haltech-nexus-r5', 3, 'D26', 'AVI 23'],
  ['haltech-pd16', 0, 'A12', 'Sensor +5V'], ['haltech-pd16', 0, 'A19', 'SPI 4'], ['haltech-pd16', 0, 'A23', 'CAN high'], ['haltech-pd16', 0, 'A26', 'Ignition switch power'], ['haltech-pd16', 0, 'A29', ''], ['haltech-pd16', 0, 'A31', 'Battery ground'],
  ['aem-infinity-506-508', 0, 'C1-10', '+12V permanent (CPU)'], ['aem-infinity-506-508', 0, 'C1-35', 'CAN A high'], ['aem-infinity-506-508', 0, 'C1-47', 'Main relay control (switched ground)'], ['aem-infinity-506-508', 0, 'C1-48', 'Ignition switch in'], ['aem-infinity-506-508', 0, 'C1-63', '+12V in (main relay)'], ['aem-infinity-506-508', 0, 'C1-78', 'Injector 1'],
  ['ampefi-ms3pro-evo-plus', 0, '18', 'Sensor return'], ['ampefi-ms3pro-evo-plus', 0, '34', 'CAN high'], ['ampefi-ms3pro-evo-plus', 1, '16', 'Spark H'], ['ampefi-ms3pro-evo-plus', 1, '27', 'Spark A'], ['ampefi-ms3pro-evo-plus', 2, '15', '+5V reference 2'], ['ampefi-ms3pro-evo-plus', 2, '22', '+5V reference 1'],
  ['ecumaster-pmu-24', 0, '25', 'Ground'], ['ecumaster-pmu-24', 0, '36', 'CAN 1 low'], ['ecumaster-adu', 0, '12', 'Battery +12V'], ['ecumaster-adu', 0, '22', 'Power ground'], ['ecumaster-emu-pro-8', 2, 'C29', 'Analog GND'],
]) assert.equal(pinOf(id, plug, label).circuit, circuit, `${id} ${label}`);
assert.equal(pinOf('ampefi-ms3pro-evo-plus', 0, '2').notes, "Maker's loom: light green/blue");
assert.equal(pinOf('ecumaster-emu-pro-16', 3, 'D14').circuit, 'H-bridge 4A / Ignition 11');
assert.equal(pinOf('ecumaster-emu-black', 0, '13').circuit, 'Battery +12V');
assert.equal(pinOf('ecumaster-pmu-16', 0, '25').circuit, 'Ground');
assert.equal(pinOf('turbolamik-tcu', 0, '67').circuit, 'CAN 2 high, engine ECU');
assert.equal(pinOf('turbolamik-tcu', 0, '80').circuit, '');
assert.equal(pinOf('hptuners-core-ecu', 3, 'D24').circuit, 'CAN A P');
assert.deepEqual(pinOf('haltech-elite-1500', 1, '23'), { label: '23', circuit: 'CAN high', notes: "Maker's loom: white" });
assert.equal(pinOf('maxxecu-gen2-race', 0, '16').circuit, 'CAN high');
assert.equal(pinOf('maxxecu-gen2-race', 0, '25').circuit, '+12V supply 1, main');
assert.equal(pinOf('maxxecu-gen2-race', 1, '32').circuit, 'AIN 16');
assert.equal(pinOf('maxxecu-gen2-race', 2, '29').circuit, 'Injector 7');
assert.equal(pinOf('maxxecu-gen2-race', 3, '30').circuit, 'CAN 2 high');
assert.equal(pinOf('holley-terminator-x', 0, 'A32').circuit, 'CAN high');
assert.equal(pinOf('holley-terminator-x', 1, 'B14').circuit, 'Ground');
assert.equal(pinOf('autosportlabs-esp32-can-x2-revc', 0, '6').circuit, '+12V in');
assert.deepEqual(findModules('ecumaster', 'power').map((m) => m.id), ['ecumaster-pmu-16', 'ecumaster-pmu-24']);
assert.deepEqual(findModules('4-1437290-1').map((m) => m.id), ['ecumaster-emu-pro-16', 'maxxecu-gen2-race', 'ecumaster-emu-pro-8']);
// Blocks: what a name means.
const means = (text) => { const v = signalOf(text); return v && [v.kind, v.level, v.bus].filter(Boolean).join(' '); };
for (const [text, is] of Object.entries({
  'Main relay control (switched ground)': null, 'Ignition switch in': 'switched power', 'Power ground': 'ground',
  'PT-CAN high, selector': 'can high pt', 'CAN 2 low, engine ECU': 'can low pt', 'K-CAN low, cluster': 'can low k', 'CAN 1 high (PC)': 'can high 1',
  'CAN A P': 'can high a', 'NOx after SCR, CAN high': 'can high nox', 'Wake-up, DDE': 'wake-up', 'Park/neutral': 'park or neutral', 'TCU ground': 'ground',
  'Battery +12V, 15 A fuse': 'battery power', 'Ignition +12V': 'switched power', 'LIN, selector to transmission': 'LIN',
  // Not something blocks share, or an input that is switched to ground.
  'Injector 1': null, 'Sensor ground': null, 'A9 hand brake in, ground': null, 'A11 shift up, ground': null, 'Crankshaft ground, signal': null, '': null,
})) assert.equal(means(text), is, text);

// An engine and a gearbox on one bus. The gearbox goes out, another comes in, and only the bus is filled in.
const P = (c, n) => ({ type: 'pin', connectorId: c, pinId: `${c}${n}` });
const plug = (id, ...pins) => ({ id, label: id.toUpperCase(), pins: pins.map((circuitText, n) => ({ id: `${id}${n}`, label: String(n + 1), circuitText })) });
const run = (id, name, endA, endB, baseColor = '') => ({ id, name, endA, endB, baseColor, stripeColor: '', routeSegmentIds: ['x'] });
const S = (id) => ({ type: 'splice', spliceId: id });
const car = {
  connectors: [plug('dde', 'PT-CAN high', 'PT-CAN low', 'Injector 1'), plug('box', 'PT-CAN high', 'PT-CAN low', 'Transmission supply', 'LIN'), plug('sel', 'LIN'), plug('fuse', 'F13, 15 A'), plug('radio', 'K-CAN high')],
  splices: [{ id: 'h', label: 'PT-CAN high' }, { id: 'l', label: 'PT-CAN low' }, { id: 'lin', label: 'LIN' }], freeEnds: [], cables: [{ id: 'c', wireIds: ['w5', 'w6'] }, { id: 'c2', wireIds: ['w1', 'w3'] }],
  wires: [run('w1', 'PT-CAN high', P('dde', 0), S('h')), run('w2', 'PT-CAN low', P('dde', 1), S('l')), run('w3', 'PT-CAN high', P('box', 0), S('h'), 'BLK'), run('w4', 'PT-CAN low', S('l'), P('box', 1), 'YEL'),
    run('w5', 'LIN', P('box', 3), S('lin')), run('w6', 'LIN', P('sel', 0), S('lin')), run('w7', 'Transmission supply, 15 A', P('fuse', 0), P('box', 2), 'RED')],
};
const out = cutOut(car, { connectors: ['box', 'sel'], splices: [], freeEnds: [] });
assert.deepEqual(out.connectors.map((c) => c.id), ['box', 'sel']);
assert.deepEqual([out.splices.map((x) => x.id), out.wires.map((x) => x.id), out.cables.map((x) => x.id)], [['lin'], ['w5', 'w6'], ['c']], 'the splice only they use comes along');
assert.deepEqual(out.wires[0].routeSegmentIds, []);
assert.deepEqual(out.ports.map((p) => [p.name, p.base]), [['PT-CAN high', 'BLK'], ['PT-CAN low', 'YEL'], ['Transmission supply, 15 A', 'RED']]);
const lamik = BUILT_IN.find((b) => b.id === 'turbolamik-tcu');
const put = toInsert(lamik, 'copy1');
const gone = new Set(['box', 'sel']);
const swapped = {
  connectors: [...car.connectors.filter((c) => !gone.has(c.id)), ...put.connectors.map((c) => ({ ...c, id: 'new', pins: c.pins.map((p) => ({ ...p, id: `new-${p.label}` })) }))],
  splices: car.splices.slice(0, 2), freeEnds: [], wires: car.wires.slice(0, 2),
};
const asked = matches(swapped, lamik, 'copy1', out.ports);
const line = (name) => asked.find((m) => m.port.name === name);
assert.equal(line('CAN 2 high, engine ECU').fits[0].label, 'Splice PT-CAN high');
assert.equal(line('CAN 2 high, engine ECU').choice, 0);
assert.ok(line('CAN 2 high, engine ECU').fits.every((f) => !f.label.startsWith('RADIO')), 'another bus is not offered');
assert.equal(line('CAN 1 high, gear selector').choice, -1, 'the selector bus is not put on the engine bus by itself');
assert.equal(line('Battery +12V, 15 A fuse').fits[0].label, 'FUSE pin 1, F13, 15 A', 'the feed that was left hanging comes first');
assert.equal(line('Battery +12V, 15 A fuse').choice, -1, 'power is never filled in');
assert.deepEqual(asked.filter((m) => m.choice >= 0).map((m) => m.port.name).sort(), ['CAN 2 high, engine ECU', 'CAN 2 low, engine ECU']);
assert.deepEqual(joins(asked.map((m) => [m, m.choice])), [
  { from: { pin: ['new', 'new-66'] }, to: { splice: 'l' }, name: 'CAN 2 low, engine ECU', base: 'YEL', stripe: '' },
  { from: { pin: ['new', 'new-67'] }, to: { splice: 'h' }, name: 'CAN 2 high, engine ECU', base: 'BLK', stripe: '' },
]);
// Two powertrain buses that are not joined: no telling which.
const twoBuses = { ...swapped, splices: [...swapped.splices, { id: 'h2', label: 'PT-CAN high' }], wires: [...swapped.wires, run('w9', 'PT-CAN high', P('fuse', 0), S('h2'))] };
assert.equal(matches(twoBuses, lamik, 'copy1').find((m) => m.port.name === 'CAN 2 high, engine ECU').choice, -1);
// Versions: what the author changed goes into a placed copy, except where the person changed that pin.
const v1 = { connectors: [plug('box', 'CAN high', 'CAN low', 'Reverse', 'LIN'), plug('sel', 'LIN')], splices: [{ id: 's', label: 'LIN' }], freeEnds: [], wires: [run('w5', 'LIN', P('box', 3), S('s'), 'BLU')] };
const v2 = structuredClone(v1);
Object.assign(v2.connectors[0].pins[0], { circuitText: 'CAN low' });
Object.assign(v2.connectors[0].pins[1], { circuitText: 'CAN high', notes: 'was swapped' });
Object.assign(v2.connectors[0].pins[2], { circuitText: 'Reverse light' });
v2.connectors[0].pins.push({ id: 'box9', label: '9', circuitText: 'Wake-up' });
v2.connectors.unshift(plug('extra', 'Fan'));
v2.wires[0].baseColor = 'WHT';
const differ = compare(v1, v2);
assert.deepEqual(differ.pins.map((p) => [p.plug, p.pin, p.field, p.now]), [[0, 0, 'circuitText', 'CAN low'], [0, 1, 'circuitText', 'CAN high'], [0, 1, 'notes', 'was swapped'], [0, 2, 'circuitText', 'Reverse light']]);
assert.deepEqual(differ.other, ['BOX has a new pin 9: Wake-up.', 'New plug EXTRA, 1 pins.', 'The wire from BOX pin 4 to LIN was BLU and is now WHT.']);
assert.deepEqual([differ.plug, differ.splice], [[1, 2], [0]]);
assert.equal(inWords(v1, differ)[0], 'BOX pin 1: "CAN high" is now "CAN low".');
assert.deepEqual(inWords(v1, compare(v1, v1)), []);
const mark = (item) => ({ id: 'B', name: 'Box', revision: 1, copy: 'c1', item });
const mineNow = {
  connectors: [{ ...structuredClone(v1.connectors[0]), id: 'n1', label: 'BOX-2', block: mark(0) }, { ...structuredClone(v1.connectors[1]), id: 'n2', block: mark(1) }, plug('other', 'CAN high')],
  splices: [{ id: 'n3', label: 'LIN', block: mark(0) }], freeEnds: [], wires: [],
};
mineNow.connectors[0].pins[2].circuitText = 'My own name';
assert.deepEqual(used(mineNow), [{ id: 'B', name: 'Box', revision: 1, copy: 'c1' }]);
const brought = bring(mineNow, 'c1', v1, { id: 'B', name: 'Box', revision: 2 }, differ);
assert.deepEqual(brought.change.connectors[0], { id: 'n1', block: { ...mark(1), revision: 2 }, pins: [{ id: 'box0', circuitText: 'CAN low' }, { id: 'box1', circuitText: 'CAN high', notes: 'was swapped' }] });
assert.deepEqual([brought.change.connectors[1].block.item, brought.change.connectors.length, brought.change.splices], [2, 2, [{ id: 'n3', block: { ...mark(0), revision: 2 } }]]);
assert.deepEqual(brought.kept, ['BOX-2 pin 3: you have "My own name", the module now says "Reverse light".']);
for (const b of BUILT_IN) assert.ok(KINDS_OF_MODULE[b.kind] && b.data.connectors.length, b.id);
// Every place on a module's plug picture is one of its pins, and every pin has its place.
for (const m of MODULES) for (const c of m.connectors.filter((x) => x.face)) {
  assert.deepEqual(c.face.rows.trim().split(/\s+/).sort(), c.pins.map((x) => x.label).sort(), c.label);
}
{ // As printed by the makers.
  assert.match(MODULES.find((m) => m.id === 'link-g4x-furyx').connectors[0].face.source, /^Link/);
  assert.match(MODULES.find((m) => m.id === 'microsquirt-v3').connectors[0].face.source, /^TE/);
  const pin = (id, plug, label) => MODULES.find((m) => m.id === id).connectors.find((c) => c.label.endsWith(` ${plug}`)).pins.find((x) => x.label === label);
  assert.equal(pin('motec-m130', 'A', 'A26').circuit, 'Battery positive');
  assert.equal(pin('motec-m130', 'B', 'B17').circuit, 'CAN 1 high');
  assert.equal(pin('motec-m150', 'A', 'A30').circuit, 'CAN 2 high');
  assert.equal(pin('motec-m150', 'D', 'D26').circuit, 'Ethernet receive -');
  assert.deepEqual([pin('link-g4x-furyx', 'B', 'B27').circuit, pin('link-g4x-furyx', 'B', 'B27').notes], ['Digital 10 / CAN 2 high', "Maker's loom: gray/violet"]);
  assert.equal(pin('link-g4x-stormx', 'B', 'B5').notes, 'Not listed by the maker');
  assert.equal(pin('link-g4x-stormx', 'B', 'B33').circuit, 'Analog volt 5');
  assert.equal(pin('link-g5-voodoo-pro', 'E', 'E22').circuit, 'Aux 14 / Lambda 2 heater');
  assert.equal(pin('link-g5-voodoo-neo-6', 'A', 'A29').circuit, 'Injector 10 / Digital 8');
  assert.equal(pin('link-g5-voodoo-neo-4', 'B', 'B30').circuit, 'Aux 11');
  assert.deepEqual([pin('fueltech-ft700', 'A', 'A34').circuit, pin('fueltech-ft700', 'B', 'B29').circuit, pin('fueltech-ft700', 'D', 'D26').circuit], ['+12V from relay', 'Sensor ground', 'O2 2 heater negative']);
  assert.equal(pin('fueltech-ft700', 'B', 'B1').notes, "Maker's loom: red, shielded");
  assert.equal(pin('microsquirt-v3', '35-pin', '28').circuit, '+5V for TPS');
  assert.deepEqual(['A17', 'A25', 'A34'].map((l) => pin('motec-pdm30', 'A', l).circuit), ['20 A output 5', '8 A output 20', 'Digital in 10']);
  assert.deepEqual([pin('motec-pdm15', 'A', 'A25').circuit, pin('motec-pdm15', 'B', 'B18').circuit, pin('motec-pdm30', 'B', 'B19').circuit], ['', 'Battery negative', '8 A output 30']);
  assert.deepEqual(['9', '19', '27', '33'].map((l) => pin('motec-c125', '34-pin', l).circuit), ['Sensor 0V', 'CAN 1 high', 'CAN 2 high / RS232 receive', 'Battery positive']);
  assert.deepEqual(['15', '23', '25'].map((l) => pin('aim-pdm08', '35-pin', l).circuit), ['CAN AiM low', 'Power out 8', 'Ignition switch']);
  assert.deepEqual([pin('aim-pdm32', 'Black', '22').circuit, pin('aim-pdm32', 'Black', '30').circuit, pin('aim-pdm32', 'Gray', '23').circuit, pin('aim-pdm32', 'Gray', '33').circuit], ['CAN AiM high', 'CAN ECU high / RS232 TX', 'Ignition switch', 'Channel in 8']);
  assert.deepEqual(['15', '16', '21', '24', '26'].map((l) => pin('link-razor-pdm', '26-pin', l).circuit), ['ADIO 2', 'ADIO 4', 'ADIO 1', 'ADIO 7', 'High power out 4']);
  assert.deepEqual([pin('maxxecu-pdm20', '1', '9').circuit, pin('maxxecu-pdm20', '1', '25').circuit, pin('maxxecu-pdm20', '1', '33').circuit, pin('maxxecu-pdm20', '2', '18').circuit, pin('maxxecu-pdm20', '2', '26').circuit], ['Out 19', 'Out 8', 'Out 18', 'CAN low', 'Out 17']);
  assert.deepEqual([pin('ecumaster-gdi-driver', 'A', 'A13').circuit, pin('ecumaster-gdi-driver', 'B', 'B24').circuit], ['Pump 1 high side', 'CAN high']);
  assert.deepEqual([pin('emtron-sl8', 'A', 'A34').circuit, pin('emtron-sl8', 'B', 'B19').circuit, pin('emtron-sl8', 'B', 'B27').circuit], ['Aux 9 and 10 supply', 'Analog volt 6', 'CAN 1 high']);
  assert.deepEqual(['A5', 'A16', 'A17', 'A21', 'A25', 'A30', 'A33', 'A34'].map((l) => pin('haltech-ic-7', '34-pin', l).circuit), ['+5V sensor supply (200 mA)', '', 'AVI 9 (parking light, 12 V)', 'AVI 4 (fuel level)', 'AVI 8 (high beam, 12 V)', 'Sensor ground', 'DPI 1 (vehicle speed)', 'Tacho in']);
  assert.equal(pin('speeduino-v04', 'IDC40', '25').circuit, 'Crank / VR1 +');
}
// Connector faces.
{
  const { parseFace, seenFrom, faceTrouble, plainRows, builtInFace, faceOf } = await import('./faces.js');
  const grid = (f) => { // the labels as rows, top to bottom, left to right
    const rows = new Map();
    for (const c of [...f.cells].sort((a, b) => a.y - b.y || a.x - b.x)) rows.set(c.y, [...(rows.get(c.y) || []), c.label]);
    return [...rows.values()].map((r) => r.join(' ')).join('/');
  };
  // Three places wide; the one-pin row sits in the middle (x = 1.5).
  const f = parseFace('1 . 3\n\n(4)\n5');
  assert.deepEqual(f.cells.map((c) => [c.label, c.x, c.y, c.size]), [['1', 0.5, 0.5, 1], ['3', 2.5, 0.5, 1], ['4', 1.5, 1.75, 1.5], ['5', 1.5, 3, 1]]);
  assert.deepEqual([f.w, f.h], [3, 3.5]);
  // Four pins in a ring: radius 0.5 / sin(45 deg) = 0.7071; the first at the top, then clockwise.
  const ring = parseFace('o 1 2 3 4');
  assert.deepEqual(ring.cells.map((c) => [c.x.toFixed(2), c.y.toFixed(2)]), [['1.21', '0.50'], ['1.91', '1.21'], ['1.21', '1.91'], ['0.50', '1.21']]);
  assert.equal(parseFace('o 1 2 3 4 5 6\no 7').cells[6].x.toFixed(3), '1.500'); // six around one: radius 1, middle at 1.5
  assert.equal(grid(seenFrom({ rows: '1 2 3\n6 5 4', side: 'wire', latch: 'left' }, 'mating')), '3 2 1/4 5 6');
  assert.equal(seenFrom({ rows: '1 2', side: 'wire', latch: 'left' }, 'mating').latch, 'right');
  assert.equal(seenFrom({ rows: '1 2', side: 'mating', latch: 'top' }, 'mating').latch, 'top');
  assert.deepEqual(faceTrouble('1 2 2 9', ['1', '2', '3']), { missing: ['3'], unknown: ['9'], twice: ['2'] });
  assert.equal(plainRows(['1', '2', '3', '4', '5'], 2, 'loop'), '1 2 3\n. 5 4');
  assert.equal(plainRows(['1', '2', '3', '4', '5', '6'], 2, 'same'), '1 2 3\n4 5 6');
  // Against the drawings: TE's DT04-08PX from the wire side reads 4 3 2 1 over 5 6 7 8.
  const wire = (part, labels) => grid(seenFrom(builtInFace(part, labels), 'wire'));
  const front = (part, labels) => grid(seenFrom(builtInFace(part, labels), 'mating'));
  assert.equal(wire('DT04-08PA'), '4 3 2 1/5 6 7 8');
  assert.equal(wire('DTM06-12SA'), '1 2 3 4 5 6/12 11 10 9 8 7');
  assert.equal(wire('DT06-3S', ['A', 'B', 'C']), 'B A/C'); // TE's DT06-3S-XXXX
  assert.equal(front('DT04-3P', ['A', 'B', 'C']), 'B A/C'); // Turck, male 3 pin
  assert.equal(front('DT06-4S'), '1 4/2 3'); // Turck, female 4 pin
  assert.equal(front('DT04-6P'), '6 1/5 2/4 3'); // Turck, male 6 pin
  assert.equal(front('DT06-2S'), '2 1');
  assert.equal(wire('DTM06-3S-E007'), '1 2 3');
  assert.equal(wire('4-1437290-0').split('/')[1], '10 11 12 13 14 15 16 17');
  assert.equal(builtInFace('DTP06-2S'), null);
  assert.equal(builtInFace('DT06-2P'), null);
  for (const [part, n] of [['3-1437290-7', 26], ['4-1437290-1', 34], ['DT06-12SB', 12]])
    assert.deepEqual(faceTrouble(builtInFace(part).rows, Array.from({ length: n }, (_, i) => `${i + 1}`)), { missing: [], unknown: [], twice: [] });
  assert.equal(faceOf({ partNumber: 'DT06-2S', pins: [], face: { rows: '2 1' } }).from, 'own');
  assert.equal(faceOf({ partNumber: 'none', pins: [] }), null);
  const { knownFaces } = await import('./faces.js');
  const four = knownFaces(['1', '2', '3', '4']);
  assert.deepEqual(four.slice(0, 6).map(([n]) => n.split(' ')[1]), ['DT', 'DT', 'DTM', 'DTM', 'DTP', 'DTP']); // both halves
  assert.ok(four.some(([n]) => n === 'Bosch Kompakt 1, 4-way'));
  assert.deepEqual(knownFaces(Array(26).fill('1')).map(([n]) => n), ['Superseal 1.0, 26-way ECU plug']);
  assert.deepEqual(knownFaces(Array(7).fill('1')), []);
  // Two halves that plug together are each other's mirror image from the front, once their latches point the same way
  // (turned half a turn if they don't).
  const turned = (g) => g.split('/').reverse().map((r) => r.split(' ').reverse().join(' ')).join('/');
  const mirrored = (g) => g.split('/').map((r) => r.split(' ').reverse().join(' ')).join('/');
  for (const [a, b] of [['12052641', '12162000'], ['12110293', '12129615'], ['12162144', '12162102'], ['12052848', '12124107'], ['12047937', '12047931'], ['15300027', '15300002'],
    ['12015792', '12010973'], ['12015793', '12010717'], ['12015797', '12010974'], ['12015798', '12015024'], ['12015799', '12010975'],
    ['282080-1', '282104-1'], ['282087-1', '282105-1'], ['282088-1', '282106-1'], ['282089-1', '282107-1'], ['282090-1', '282108-1']]) {
    const [x, y] = [builtInFace(a), builtInFace(b)];
    assert.equal(x.latch === y.latch ? front(b) : turned(front(b)), mirrored(front(a)), `${a} and ${b}`);
  }
  // As read off the drawings.
  assert.equal(wire('770680-1'), '1 2 3 4 5 6 7 8/9 10 11 12 13 14 15/16 17 18 19 20 21 22 23');
  assert.equal(wire('776164-1').split('/')[1], '13 14 15 16 17 18 19 20 21 22 23');
  assert.equal(wire('776286-1'), '1 2 3/4 5/6 7 8');
  assert.equal(wire('776273-1'), '1 2 3 4 5/6 7 8 9/10 11 12 13 14');
  assert.equal(wire('282106-1'), '1 2 3 4'); // the cap, latch up, from the back
  assert.equal(wire('15354716'), 'A B C D');
  assert.equal(wire('1 928 403 112'), '1 2 3 4');
  assert.equal(front('12052848', ['1', '2', '3', '4', '5', '6']), '1 2 3/6 5 4'); // numbered by hand
  assert.match(builtInFace('12052848', ['1', '2', '3', '4', '5', '6']).source, /1 is molded A/);
  assert.equal(front('12052848', ['A', 'B', 'C', 'D', 'E', 'F']), 'A B C/F E D');
}

// Templates: every wire end exists, nothing repeats, and no size is made up.
{
  const { TEMPLATES } = await import('./templates.js');
  for (const t of TEMPLATES) {
    const d = t.make();
    assert.deepEqual([t.id, d.tooBig], [t.id, false]);
    const ends = new Set([...d.connectors.flatMap((c) => c.pins.map((p) => `${c.id} ${p.id}`)), ...d.splices.map((x) => x.id), ...d.freeEnds.map((x) => x.id)]);
    for (const w of d.wires) {
      for (const e of [w.endA, w.endB]) assert.ok(ends.has(e.type === 'pin' ? `${e.connectorId} ${e.pinId}` : e.spliceId || e.freeEndId), t.id);
      assert.deepEqual(w.gauge, { system: 'mm2', value: 0 });
    }
    const used = d.wires.flatMap((w) => [w.endA, w.endB]).filter((e) => e.type === 'pin').map((e) => `${e.connectorId} ${e.pinId}`);
    assert.equal(new Set(used).size, used.length, t.id); // one wire in each pin
    assert.equal(used.length, d.connectors.reduce((n, c) => n + c.pins.length, 0), t.id); // and none left open
  }
  const eight = TEMPLATES.find((t) => t.id === 'injectors-8').make(); // 4 feeds + 8 powers + 8 signals
  assert.deepEqual([eight.connectors.length, eight.wires.length, eight.splices.length], [9, 20, 1]);
  assert.equal(TEMPLATES.find((t) => t.id === 'can').make().cables.length, 3);
}

// Continuity: A1 joins B1 and C1 through a splice; D1 to a stud; a lone splice end cannot be reached.
{
  const { testsOf } = await import('./benchlist.js');
  const places = new Map([['pin a 1', 'A : 1'], ['pin b 1', 'B : 1'], ['pin c 1', 'C : 1'], ['pin d 1', 'D : 1'], ['free g', 'Eyelet Ground'], ['splice s', 'S1'], ['splice t', 'S2']]);
  const run2 = (name, a, b) => ({ name, color: 'RED', ends: [a, b] });
  const tests = testsOf({ places, wires: [run2('feed', 'pin c 1', 'splice s'), run2('feed', 'splice s', 'pin a 1'), run2('tap', 'pin b 1', 'splice s'), run2('ground', 'free g', 'pin d 1'), run2('odd', 'splice t', 'splice t')] });
  assert.deepEqual(tests.map((t) => [t.from.text, t.to.map((e) => e.text), t.name]), [['A : 1', ['B : 1', 'C : 1'], 'feed, tap'], ['D : 1', ['Eyelet Ground'], 'ground']]);
}

// The blank sheet reads back as what its rows say, and odd rows are pointed at.
{
  const { BLANK_SHEET, splitRows: split, guessColumns: guess } = await import('./pinlist.js');
  const { toHarness: whole } = await import('./wirelist.js');
  const rows = split(BLANK_SHEET);
  const { header, columns } = guess(rows);
  assert.deepEqual(columns, ['connector', 'pin', 'toConnector', 'toPin', 'circuit', 'color', 'size', 'length', 'notes']);
  const h = whole(rows, header, columns);
  assert.deepEqual([h.connectors.length, h.wires.length, h.splices.length, h.odd.length], [2, 2, 1, 0]);
  assert.deepEqual([Number(h.wires[0].lengthOverrideMm.toFixed(3)), h.wires[0].gauge], [1219.2, { system: 'awg', value: 20 }]); // 48 in
  // Row 0 is the title. Row 2 names pin 1 again, row 3 has no pin and nowhere to go, row 4 a color nobody knows.
  const odd = whole(split('Connector,Pin,To connector,To pin,Color\nECU,1,A,1,RED\nECU,1,B,1,RED\nECU,,,,RED\nECU,4,B,2,QQQ'), 0, ['connector', 'pin', 'toConnector', 'toPin', 'color']);
  assert.deepEqual(odd.odd.map((o) => o.at).sort(), [1, 2, 3, 4]);
  assert.match(odd.warnings[0], /^More than one wire in: ECU pin 1\./);
  assert.match(odd.warnings.at(-1), /2 wires|3 wires have no clear size.*Not known/);
}

// Export: the wire list reads back as the same harness.
{
  const { sheetsOf, workbook, zip } = await import('./workbook.js');
  const { toHarness: whole } = await import('./wirelist.js');
  const { guessColumns: guess } = await import('./pinlist.js');
  const { readText } = await import('../server/tbh.js');
  const { TEMPLATES } = await import('./templates.js');
  const parts = (d) => ({ cut: d.wires.map((w) => ({ id: w.id, mm: 254, done: false })), parts: [], wires: [], sleeving: [], cables: [], extras: [] });
  for (const t of TEMPLATES) {
    const d = t.make();
    const [{ rows }] = sheetsOf(d, parts(d));
    const text = rows.map((r) => r.map(String)); // as a spreadsheet gives them back
    const { header, columns } = guess(text);
    const back = whole(text, header, columns);
    const count = (x) => [x.connectors.length, x.wires.length, x.splices.length, x.freeEnds.length, x.connectors.reduce((n, c) => n + c.pins.length, 0)];
    assert.deepEqual([t.id, count(back)], [t.id, count(d)]);
    assert.deepEqual(back.wires.map((w) => [w.name, w.baseColor, w.stripeColor, Number(w.lengthOverrideMm.toFixed(6))]), d.wires.map((w) => [w.name, w.baseColor, w.stripeColor, 254]));
  }
  // Two plugs called J1 stay two, a splice called LIN stays a splice, and an open pin keeps its place.
  const pin = (id, label, circuitText = '') => ({ id, label, circuitText, notes: '' });
  const d = { connectors: [{ id: 'a', label: 'J1', pins: [pin('p', '1'), pin('q', '2', 'spare')] }, { id: 'b', label: 'J1', pins: [pin('p', '1')] }], splices: [{ id: 's', label: 'LIN' }], freeEnds: [],
    wires: [['a'], ['b']].map(([c], i) => ({ id: `w${i}`, name: 'LIN', endA: { type: 'splice', spliceId: 's' }, endB: { type: 'pin', connectorId: c, pinId: 'p' }, baseColor: 'LT BLU', stripeColor: 'WHT', gauge: { system: 'mm2', value: 0.5 } })) };
  const [{ rows }] = sheetsOf(d, parts(d), 'mm');
  assert.deepEqual(rows.slice(1), [['J1', '1', 'Splice LIN', '', 'LIN', 'LT BLU/WHT', '0.5 mm2', 254, ''], ['J1 (2)', '1', 'Splice LIN', '', 'LIN', 'LT BLU/WHT', '0.5 mm2', 254, ''], ['J1', '2', '', '', 'spare', '', '', '', '']]);
  const file = workbook([{ name: 'A & B', rows: [['x'], ['=1+1 <b>'], [5]] }]);
  assert.match(await readText(file, 'xl/workbook.xml'), /name="A &amp; B"/);
  assert.match(await readText(file, 'xl/worksheets/sheet1.xml'), /<c r="A2" t="inlineStr"><is><t xml:space="preserve">=1\+1 &lt;b&gt;<\/t><\/is><\/c>.*<c r="A3"><v>5<\/v>/);
  assert.equal(new DataView(zip([['a', '123456789']]).buffer).getUint32(14, true), 0xcbf43926); // the CRC-32 check value
}

// Names: the next free number, counting up over several wires, and numbers that are not counters.
{
  const { byPins, nextFree, functionChoices, connectorChoices, nameAll } = await import('./names.js');
  const on = (id, pin, far) => ({ id, endA: { type: 'pin', connectorId: far, pinId: 'x' }, endB: { type: 'pin', connectorId: 'ecu', pinId: pin } });
  const plugs = [{ id: 'ecu', rows: [{ pin: 'a', row: 0 }, { pin: 'b', row: 1 }, { pin: 'c', row: 2 }] }, { id: 'i1', rows: [{ pin: 'x', row: 0 }] }, { id: 'i2', rows: [{ pin: 'x', row: 0 }] }];
  assert.deepEqual(byPins([on('w3', 'c', 'i1'), on('w1', 'a', 'i2'), on('w2', 'b', 'i1')], plugs).map((w) => w.id), ['w1', 'w2', 'w3']);
  assert.equal(nextFree('Injector #', ['Injector 1', 'injector 2', 'Injector 4']), 'Injector 3');
  assert.equal(nextFree('INJ-#', ['INJ-1']), 'INJ-2');
  assert.equal(nextFree('TPS', ['TPS']), 'TPS');
  assert.deepEqual(nameAll('Injector 1', 3), ['Injector 1', 'Injector 2', 'Injector 3']);
  assert.deepEqual(nameAll('Ground', 2), ['Ground', 'Ground']);
  assert.deepEqual(nameAll('Battery +12', 2), ['Battery +12', 'Battery +12']);
  assert.deepEqual(nameAll('Terminal 87', 2), ['Terminal 87', 'Terminal 87']);
  assert.deepEqual(nameAll('Injector 5', 1), ['Injector 5']);
  const some = functionChoices(['Injector 1', 'TPS', 'My switch']);
  assert.equal(some[0].value, 'Injector 2');
  assert.equal(some.filter((c) => c.value === 'TPS').length, 1);
  assert.equal(some.at(-1).value, 'My switch');
  assert.equal(new Set(functionChoices([]).map((c) => c.value)).size, functionChoices([]).length);
  assert.ok(!connectorChoices(['ABS', 'DDE plug 1']).some((c) => c.value === 'ABS' || c.value === 'DDE plug 1'));
  assert.ok(connectorChoices(['DDE plug 1']).some((c) => c.value === 'DDE plug 2'));
}

// What makes a fork "modified": the wiring, not what things are called or how they are described.
{
  const pin = (id, label, circuitText, notes = '') => ({ id, label, circuitText, notes });
  const base = {
    connectors: [{ id: 'a', label: 'ECU', partNumber: '1 234-5', pins: [pin('1', '1', 'CAN High'), pin('2', '2', 'Ground')] }, { id: 'b', label: 'TCU', partNumber: '', pins: [pin('1', 'A', 'CAN high')] }],
    splices: [{ id: 's', label: 'S1' }], freeEnds: [], cables: [], ports: [],
    wires: [{ id: 'w', baseColor: 'RED', gauge: { value: 0.5, system: 'mm2' }, endA: { type: 'pin', connectorId: 'a', pinId: '1' }, endB: { type: 'pin', connectorId: 'b', pinId: '1' } },
      { id: 'x', baseColor: 'BRN', endA: { type: 'pin', connectorId: 'a', pinId: '2' }, endB: { type: 'splice', spliceId: 's' } }],
  };
  const edited = (change) => {
    const copy = structuredClone(base);
    change(copy);
    return copy;
  };
  for (const [what, same] of Object.entries({
    nothing: () => {}, 'plug name': (d) => (d.connectors[0].label = 'My ECU'), note: (d) => (d.connectors[0].pins[0].notes = 'check'),
    'capitals and spaces': (d) => (d.connectors[0].pins[0].circuitText = 'can  HIGH'), 'part number spacing': (d) => (d.connectors[0].partNumber = '12345'),
    'splice name': (d) => (d.splices[0].label = 'Ground'), 'wire name': (d) => (d.wires[0].name = 'bus'), order: (d) => d.wires.reverse(),
    'a wire drawn the other way': (d) => ([d.wires[0].endA, d.wires[0].endB] = [d.wires[0].endB, d.wires[0].endA]), place: (d) => (d.connectors[0].x = 5),
  })) assert.equal(changed(base, edited(same)), false, what);
  for (const [what, other] of Object.entries({
    'what a pin does': (d) => (d.connectors[0].pins[0].circuitText = 'CAN Low'), 'pin number': (d) => (d.connectors[0].pins[0].label = '3'), 'part number': (d) => (d.connectors[0].partNumber = '12346'),
    'a pin less': (d) => d.connectors[0].pins.pop() && d.wires.pop(), 'a plug more': (d) => d.connectors.push({ id: 'c', label: 'C', pins: [] }), color: (d) => (d.wires[0].baseColor = 'BLU'),
    size: (d) => (d.wires[0].gauge.value = 0.75), 'a wire less': (d) => d.wires.pop(), 'a wire moved': (d) => (d.wires[0].endA.pinId = '2'),
  })) assert.equal(changed(base, edited(other)), true, what);

  // Put in a harness it gets new ids. Cut out again, it is known by its marks, whatever its plugs are called by then.
  const there = structuredClone(base);
  there.connectors.forEach((c, i) => Object.assign(c, { id: `n${i}`, label: `Mine ${i}`, block: { id: 'M', item: i }, pins: c.pins.map((q) => ({ ...q, id: `q${i}${q.id}` })) }));
  there.splices[0] = { id: 'ns', label: 'other', block: { id: 'M', item: 0 } };
  there.wires[0].endA = { type: 'pin', connectorId: 'n0', pinId: 'q01' };
  there.wires[0].endB = { type: 'pin', connectorId: 'n1', pinId: 'q11' };
  there.wires[1].endA = { type: 'pin', connectorId: 'n0', pinId: 'q02' };
  there.wires[1].endB = { type: 'splice', spliceId: 'ns' };
  assert.equal(changed(base, there), true);
  assert.equal(changed(base, regain(there, base, 'M')), false);
  assert.equal(changed(base, regain(there, base, 'another')), true);
  assert.deepEqual(inWords(base, compare(base, regain(there, base, 'M'))), ['Plug ECU is now called Mine 0.', 'Plug TCU is now called Mine 1.'], 'and no wires seem to have moved');
}
for (const b of BUILT_IN) assert.equal(changed(b.data, structuredClone(b.data)), false, b.id);
console.log('all page tests passed');

// Shop links.
{
  const { searches } = await import('./suppliers.js');
  assert.deepEqual(searches(' DT06-2S ').map((s) => s.url), ['https://www.digikey.com/en/products/result?keywords=DT06-2S', 'https://www.mouser.com/c/?q=DT06-2S', 'https://www.waytekwire.com/search?query=DT06-2S']);
  assert.ok(searches('A&B #1').every((s) => s.url.endsWith('A%26B%20%231')), 'text cannot change the address');
  for (const no of ['', null, 'TBD', 'plug']) assert.deepEqual(searches(no), []);
}

// What changed between two versions of a harness.
{
  const { changesBetween, changesAsText } = await import('./changes.js');
  const pin = (id, label, circuitText = '') => ({ id, label, circuitText });
  const wire = (id, a, b, baseColor, value = 18) => ({ id, name: `W ${id}`, baseColor, gauge: { value, system: 'awg' }, endA: { type: 'pin', connectorId: a[0], pinId: a[1] }, endB: { type: 'pin', connectorId: b[0], pinId: b[1] } });
  const cut = (id, mm, more) => ({ id, mm, length: `${mm} mm`, type: 'TXL', cable: '', ...more });
  const version = (cuts = {}) => ({
    lists: { connectors: [{ id: 'a', label: 'ECU', partNumber: 'DT06-2S', pins: [pin('1', '1', 'Fuel pump'), pin('2', '2')] }, { id: 'b', label: 'Pump', partNumber: 'DT04-2P', pins: [pin('1', '1'), pin('2', '2')] }],
      wires: [wire('x', ['a', '1'], ['b', '1'], 'RED'), wire('y', ['a', '2'], ['b', '2'], 'BLK')], splices: [], freeEnds: [] },
    parts: { units: 'in', cut: [cut('x', 254, cuts.x), cut('y', 254, cuts.y)], wires: [{ base: 'RED', stripe: '', gauge: '18 AWG', type: 'TXL', mm: 279.4 }], parts: [{ category: 'Connectors', part: 'DT06-2S', description: 'Plug', quantity: 1 }], extras: [], sleeving: [], cables: [] },
  });
  const of = (result, title) => result.groups.find((g) => g.title === title)?.items || [];
  assert.equal(changesBetween(version(), version()).count, 0);
  // Drawn the other way round is the same wire.
  const turned = version();
  [turned.lists.wires[0].endA, turned.lists.wires[0].endB] = [turned.lists.wires[0].endB, turned.lists.wires[0].endA];
  assert.equal(changesBetween(version(), turned).count, 0);
  // A renamed plug is a rename, not a moved wire.
  const renamed = version();
  renamed.lists.connectors[1].label = 'Lift pump';
  let r = changesBetween(version(), renamed);
  assert.equal(r.count, 1);
  assert.deepEqual(of(r, 'Plugs and pins')[0].lines, ['Name: Pump is now Lift pump']);
  // 254 mm = 10 in, 304.8 mm = 12 in, 228.6 mm = 9 in; a hair of rounding is no change.
  const longer = version({ x: { mm: 304.8, done: true, was: '10 in' }, y: { mm: 254.1 } });
  r = changesBetween(version({ x: { done: true } }), longer);
  assert.equal(r.count, 1);
  assert.deepEqual(of(r, 'Wires with a new length')[0].lines, ['10 in is now 12 in: 2 in longer, so cut a new one', 'You already cut it, at 10 in.']);
  assert.match(of(changesBetween(version(), version({ x: { mm: 228.6 } })), 'Wires with a new length')[0].lines[0], /1 in shorter, so trim it/);
  // Everything else at once.
  const other = version();
  other.lists.wires[1].endB.pinId = '1';
  other.lists.wires[0].baseColor = 'YEL';
  other.lists.wires[0].gauge.value = 16;
  other.lists.wires.push(wire('z', ['a', '1'], ['b', '2'], 'GRN'));
  other.lists.connectors[0].partNumber = 'DTM06-2S';
  other.lists.connectors[0].pins[0].circuitText = 'Lift pump';
  other.parts.cut.push(cut('z', 508));
  other.parts.parts = [{ category: 'Connectors', part: 'DTM06-2S', description: 'Plug', quantity: 1 }];
  other.parts.wires[0].mm = 558.8; // 22 in, was 11 in
  r = changesBetween(version(), other);
  assert.deepEqual(of(r, 'Wires to add').map((i) => i.lines), [['ECU pin 1 to Pump pin 2, 18 AWG, TXL, 20 in']]);
  assert.deepEqual(of(r, 'Wires that changed in other ways').map((i) => i.lines), [['Color: RED is now YEL', 'Size: 18 AWG is now 16 AWG'], ['Move an end: from Pump pin 2 to Pump pin 1']]);
  assert.deepEqual(of(r, 'Plugs and pins')[0].lines, ['Part number: DT06-2S is now DTM06-2S', 'Pin 1: Fuel pump is now Lift pump']);
  assert.deepEqual(of(r, 'What to buy').map((i) => [i.title, i.lines.at(-1)]), [['DT06-2S', '1 fewer: 1 before, 0 now'], ['DTM06-2S', '1 more: 0 before, 1 now'], ['RED, 18 AWG', '0.9 ft more, waste included: 0.9 ft before, 1.8 ft now, TXL']]);
  r = changesBetween(other, version());
  assert.equal(of(r, 'Wires to take out').length, 1);
  assert.match(changesAsText('Pump', r), /^Pump\n\nWires to take out\n- W z, GRN: /);
  // One branch grew, and is named.
  const [short, grown] = [version(), version()];
  for (const [v, lengthMm] of [[short, 50.8], [grown, 101.6]]) v.lists.layout = { nodes: [{ id: 'n1', refId: 'a' }, { id: 'n2' }], segments: [{ id: 's', nodeA: 'n1', nodeB: 'n2', lengthMm }] };
  assert.deepEqual(of(changesBetween(short, grown), 'Branches with a new length').map((i) => [i.title, ...i.lines]), [['ECU to a branch point', '2 in is now 4 in']]);
  // Drawn again from scratch: other ids, the same harness.
  const again = JSON.parse(JSON.stringify(version()).replace(/"(connectorId|id)":"([abxy])"/g, '"$1":"new $2"'));
  assert.equal(changesBetween(version(), again).count, 0);
  // Two wires alike between the same pins are not mixed up when one goes.
  const pairOf = version();
  pairOf.lists.wires.push({ ...pairOf.lists.wires[0], id: 'x2' });
  r = changesBetween(pairOf, version());
  assert.equal(of(r, 'Wires to take out').length, 1);
}

// Firmware: a later version keeps what an earlier one added, and an empty pin says what is to come.
{
  const dash = BUILT_IN.find((m) => m.id === 'haltech-ic-7').data;
  const at = (data, label) => data.connectors[0].pins.find((p) => p.label === label);
  assert.equal(at(withFirmware(dash, ''), 'A26').notes, 'Not listed by the maker\nWith firmware Phase One or later: DPO 1');
  assert.deepEqual([at(withFirmware(dash, 'Phase One'), 'A26').circuitText, at(withFirmware(dash, 'Phase One'), 'A26').notes], ['DPO 1', '']);
  assert.equal(at(withFirmware(dash, 'Phase One'), 'A25').circuitText, 'AVI 8 (high beam, 12 V)');
  const ref = (label) => ({ connectorId: 'module-0', pinId: at(dash, label).id });
  const two = { ...dash, firmware: addFirmware(dash.firmware, { name: 'Phase Two', source: 's', pins: [{ ...ref('A26'), text: 'PWM 1' }, { ...ref('A25'), text: 'High beam or AVI 8' }] }) };
  assert.deepEqual(two.firmware.map((f) => f.name), ['Phase One', 'Phase Two']);
  assert.deepEqual(['A26', 'A27', 'A25'].map((l) => at(withFirmware(two, 'Phase Two'), l).circuitText), ['PWM 1', 'DPO 2', 'High beam or AVI 8']);
  assert.equal(at(withFirmware(two, 'Phase One'), 'A25').notes, '', 'a pin that works already has no warning');
  assert.equal(addFirmware(two.firmware, { name: 'Beta', source: '', pins: [] }, '')[0].name, 'Beta');
  assert.equal(addFirmware(two.firmware, { name: 'phase one', source: 'x', pins: [{ ...ref('A5'), text: 'y' }] }).length, 2, 'the same version once');
  // Out of a harness and back into the module, the baseline is what it was, but for what a person wrote.
  const cut = withFirmware(two, 'Phase One');
  at(cut, 'A28').circuitText = 'Fan';
  const back = withoutFirmware(cut, two, 'Phase One');
  assert.deepEqual(['A26', 'A27', 'A28'].map((l) => at(back, l).circuitText), ['', '', 'Fan']);
  assert.equal(at(back, 'A26').notes, 'Not listed by the maker');
  // Picking another firmware changes the pins of the copy, not those a person named.
  const block = { id: 'm', name: 'Dash', revision: 1, firmware: '', data: withFirmware(dash, '') };
  const design = structuredClone(toInsert(block, 'copy'));
  assert.deepEqual([design.connectors[0].block.firmware, design.connectors[0].block.firmwares], ['', ['Phase One']]);
  at(design, 'A27').circuitText = 'My fan';
  const next = { ...block, firmware: 'Phase One', data: withFirmware(dash, 'Phase One') };
  const { change, kept } = bring(design, 'copy', block.data, next, compare(block.data, next.data));
  assert.equal(change.connectors[0].block.firmware, 'Phase One');
  assert.ok(change.connectors[0].pins.some((p) => p.circuitText === 'DPO 1' && p.notes === ''));
  assert.equal(kept.length, 1);
  assert.match(inWords(dash, compare(dash, two)).join(), /Firmware Phase Two: pin A26: PWM 1/);
  assert.equal(changed(dash, two), false);
  assert.equal(checkedFirmware([{ name: 'a', pins: [] }, { name: 'A', pins: [] }], dash), null);
  assert.deepEqual(keepFirmware({ ...dash, firmware: undefined }, two).firmware.map((f) => f.name), ['Phase One', 'Phase Two']);
}
// Factory connectors.
{
  assert.deepEqual(['chevy', 'VW', ' mercedes ', 'land rover', 'bmw', 'Zastava'].map(makeName), ['Chevrolet', 'Volkswagen', 'Mercedes-Benz', 'Land Rover', 'BMW', 'Zastava']);
  assert.deepEqual(['Left airbag', 'SRS module', 'Seat belt pretensioner', 'HV battery', 'Headlight', 'Horn'].map((t) => isSafety(t)), [true, true, true, true, false, false]);
  const c = { name: 'Horn', known: 'manual', source: 'Workshop manual', fits: [{ make: 'ford', model: 'F-150', from: 2010 }], pins: [{ label: '1', circuit: 'Horn +' }] };
  const { connector } = checkedConnector(c);
  assert.deepEqual(connector.fits[0], { make: 'Ford', model: 'F-150', from: 2010, to: 2010, engine: '', trans: '', drive: '', market: '' });
  assert.deepEqual(differences(connector, checkedConnector({ ...c, pins: [{ label: '1', circuit: 'Horn +', base: 'GRN' }, { label: '2', circuit: 'Ground' }] }).connector), ['Pin 1: "Horn +" becomes "Horn +, GRN".', 'New pin 2: Ground.']);
}

// The spreadsheet: what a name and a pin mean, and what has to be made for them.
{
  const data = () => ({ connectors: [{ id: 'a', label: 'ECU', pins: [{ id: 'a1', label: '1' }, { id: 'a2', label: '2' }] }], splices: [{ id: 's', label: 'S1' }], freeEnds: [{ id: 'g', label: 'Ground' }, { id: 'l', label: 'Battery +' }] });
  const pinAt = (c, p) => ({ end: { type: 'pin', connectorId: c, pinId: p } });
  assert.deepEqual(readEnd('ecu', '2', data()), pinAt('a', 'a2'));
  assert.deepEqual(readEnd('ECU:1', '', data()), pinAt('a', 'a1'));
  assert.deepEqual(readEnd('s1', '', data()), { end: { type: 'splice', spliceId: 's' } });
  assert.deepEqual(readEnd('battery +', '', data()), { end: { type: 'free', freeEndId: 'l' } });
  assert.equal(readEnd('Ground', '', data()).make, 'ground', 'each ground is its own eyelet');
  assert.deepEqual(readEnd('Ground', '', data(), ['g']), { end: { type: 'free', freeEndId: 'g' } }, 'but the one it is on stays');
  assert.equal(readEnd('S7', '', data()).make, 'splice');
  assert.match(readEnd('ECU', '', data()).wait, /Which pin of ECU/);
  assert.deepEqual(readEnd('Horn', '', data()).offer, ['splice', 'lead']);
  assert.match(readEnd('S1', '3', data()).wait, /has no pins/);
  // Two rows that name the same new plug make it once, with both pins.
  const known = data();
  const change = {};
  const one = makeEnd(readEnd('Fan', '1', known), change, known);
  const two = makeEnd(readEnd('fan', '2', known), change, known);
  assert.equal(one.connectorId, two.connectorId);
  assert.deepEqual([change.connectors.length, change.connectors[0].pins.map((p) => p.label), change.pins], [1, ['1', '2'], undefined]);
  makeEnd(readEnd('ECU', '9', known), change, known);
  assert.deepEqual([change.pins.length, change.pins[0].connector, change.pins[0].label], [1, 'a', '9']);
  assert.ok(readEnd('ECU', '9', known).end);
  assert.deepEqual(['Red', 'RD/WH', 'red with a white stripe', 'Dark green', ''].map((t) => [readColor(t).baseColor, readColor(t).stripeColor]), [['RED', ''], ['RED', 'WHT'], ['RED', 'WHT'], ['DK GRN', ''], ['', '']]);
  assert.equal(readColor('Mauve').known, false);
  assert.deepEqual([readSize('18', 'in'), readSize('0.5', 'in'), readSize('1 mm2', 'in'), readSize('4', 'mm'), readSize('', 'in')].map((g) => `${g.value} ${g.system}`), ['18 awg', '0.5 mm2', '1 mm2', '4 mm2', '0 mm2']);
}

// Wire colors keep their side through a branch point, whichever way each branch was drawn.
{
  const { turned } = await import('./layoutdraw.js');
  const g = (id, a, b, n = 2) => ({ id, a, b, wires: Array(n).fill(0) });
  assert.deepEqual([...turned([g('1', 'a', 'p', 3), g('2', 'p', 'b')])], []); // one goes on into the other
  assert.deepEqual([...turned([g('1', 'a', 'p', 3), g('2', 'b', 'p')])], ['2']); // head to head
  assert.deepEqual([...turned([g('1', 'p', 'a', 3), g('2', 'p', 'b')])], ['2']); // tail to tail
  assert.deepEqual([...turned([g('1', 'a', 'p', 3), g('2', 'b', 'p'), g('3', 'b', 'c')])], ['2']); // and on past it
  assert.deepEqual([...turned([g('1', 'a', 'b'), g('2', 'b', 'c'), g('3', 'c', 'a'), g('4', 'x', 'y')])], []); // a loop ends
}

// A new module from its plugs.
{
  const { moduleData, nextLabel, plugName, trouble } = await import('./newmodule.js');
  assert.deepEqual([[], ['1', '2'], ['A', 'B'], ['X1', 'X2'], ['Z'], ['3', '9', '4']].map(nextLabel), ['1', '3', 'C', '3', '2', '10']);
  assert.equal(plugName('My ECU ', 'A'), 'My ECU A');
  assert.equal(plugName('My ECU', 'my ecu plug 2'), 'my ecu plug 2');
  const plug = (id, label, pins) => ({ id, label, part: '', pins: pins.map((l) => ({ id: l, label: l, circuit: l === '1' ? 'CAN high' : '', notes: '' })) });
  assert.match(trouble({ name: ' ', plugs: [] }).text, /name/);
  assert.match(trouble({ name: 'E', plugs: [] }).text, /Add a plug/);
  assert.deepEqual(trouble({ name: 'E', plugs: [plug('p', 'A', [])] }), { text: 'Plug A has no pins yet.', plug: 'p' });
  assert.match(trouble({ name: 'E', plugs: [plug('p', 'A', ['1', '1'])] }).text, /pin 1 twice/);
  assert.match(trouble({ name: 'E', plugs: [plug('p', 'A', ['1']), plug('q', 'a', ['1'])] }).text, /Two plugs/);
  const two = { name: 'My ECU', plugs: [plug('p', 'A', ['1', '2']), plug('q', 'B', ['1'])] };
  assert.equal(trouble(two), null);
  const data = moduleData(two);
  assert.deepEqual(data.connectors.map((c) => [c.label, c.pins.length]), [['My ECU A', 2], ['My ECU B', 1]]);
  assert.deepEqual(data.ports.map((p) => p.name), ['CAN high', 'CAN high']);
  const { checkedParts } = await import('../server/library.js');
  assert.ok(checkedParts(data));
}

// A plug's name inside its module's box.
{
  const { shortName } = await import('./names.js');
  assert.deepEqual([['test A', 'test'], ['Elite 2500 34-pin', 'Haltech Elite 2500'], ['Main plug', 'My ECU'], ['test', 'test'], ['testing', 'test'], ['X1', '']].map((v) => shortName(...v)), ['A', '34-pin', 'Main plug', 'test', 'testing', 'X1']);
}

// Relays and fuses.
{
  const { componentText, fuseColor, pinHint, readAmps } = await import('./components.js');
  assert.deepEqual(['15', '7,5 A', ' 30 amps', '0', 'big', '', '5000'].map(readAmps), [15, 7.5, 30, null, null, null, null]);
  assert.equal(componentText({ component: { type: 'fuse', amps: 7.5, size: 'Mini' }, pins: [] }), 'Fuse, Mini, 7.5 A');
  assert.equal(componentText({ component: { type: 'relay' }, pins: [1, 2, 3, 4, 5] }), 'Relay, 5-pin');
  assert.equal(componentText({ pins: [] }), '');
  assert.ok(fuseColor({ amps: 15 }) && fuseColor({ amps: 15, size: 'Mini' }));
  assert.equal(fuseColor({ amps: 15, size: 'MEGA' }), null);
  assert.deepEqual([0, 2, 4].map((i) => pinHint({ type: 'relay' }, i)), ['Coil ground', 'Power in', 'Power when off']);
  const { TEMPLATES } = await import('./templates.js');
  const made = TEMPLATES.find((t) => t.id === 'relay').make();
  assert.deepEqual(made.connectors.map((c) => c.component?.type), ['fuse', 'relay', undefined]);
  assert.deepEqual(made.connectors[1].pins.map((p) => p.label), ['85', '86', '30', '87']);
  const { pinJobs } = await import('./components.js');
  assert.deepEqual(pinJobs({ component: { type: 'relay' }, pins: ['30', '85', '86', '87'].map((label) => ({ label })) }), [2, 0, 1, 3]);
  assert.deepEqual(pinJobs({ component: { type: 'relay' }, pins: ['1', '2', '3', '5'].map((label) => ({ label })) }), [0, 1, 2, 3]);
}
