// SPDX-License-Identifier: GPL-3.0-or-later
// What the bench page prints and exports, from readHarness() in tbh.js.

// Cells for a spreadsheet. A cell that a spreadsheet would run as a formula gets a leading '.
export function csv(rows) {
  const cell = (value) => {
    let text = String(value ?? '');
    if (/^[=@]/.test(text) || (/^[+-]/.test(text) && /[(|!]/.test(text))) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',') + '\r\n').join('');
}

export const pinKey = (connector, pin) => `${connector.id} ${pin.id}`;

// One label per wire end on a pin.
export function labelsOf(connectors, { only = '', skip = () => false } = {}) {
  const labels = [];
  for (const c of connectors) {
    if (only && c.id !== only) continue;
    for (const p of c.pins) {
      if (skip(pinKey(c, p))) continue;
      for (const w of p.wires) {
        labels.push({
          here: `${c.label} : ${p.label}`, there: w.to, circuitId: w.circuitId, circuit: w.name || p.circuit,
          color: w.color, size: w.size,
        });
      }
    }
  }
  return labels;
}

export const labelLines = (label) => [
  [label.circuitId, label.circuit].filter(Boolean).join(' '),
  `${label.here} \u2192 ${label.there}`,
  [label.color, label.size].filter(Boolean).join(' '),
].filter(Boolean);

export const labelRows = (labels) => [
  ['Label', 'Circuit ID', 'Circuit', 'This end', 'Other end', 'Color', 'Size'],
  ...labels.map((l) => [labelLines(l).slice(0, 2).join(' | '), l.circuitId, l.circuit, l.here, l.there, l.color, l.size]),
];

export const pinRows = (connectors, marks) => [
  ['Connector', 'Pin', 'Circuit', 'Color', 'Size', 'Goes to', 'Plan', 'Done', 'Notes'],
  ...connectors.flatMap((c) =>
    c.pins.map((p) => {
      const mark = marks[pinKey(c, p)] || {};
      const all = (field) => p.wires.map((w) => w[field]).filter(Boolean).join('; ');
      return [c.label, p.label, p.circuit || all('name'), all('color'), all('size'), all('to'), mark.plan || '', mark.done ? 'yes' : '', p.notes];
    }),
  ),
];

;if (globalThis.pageFiles) pageFiles.seen["benchlist.js"] = "282213f";
