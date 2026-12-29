// SPDX-License-Identifier: GPL-3.0-or-later
// Run with: node web/test.mjs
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
console.log('all page tests passed');
