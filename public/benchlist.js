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

// What to probe with a meter: for each set of ends that are joined, one probe stays on the first and the other goes to
// each of the rest. Wires join at splices and where they share a pin or a stud.
export function testsOf({ wires, places }) {
  const parent = new Map();
  const root = (key) => {
    while (parent.get(key) !== key) key = parent.get(key);
    return key;
  };
  for (const w of wires) {
    for (const key of w.ends) if (!parent.has(key)) parent.set(key, key);
    parent.set(root(w.ends[1]), root(w.ends[0]));
  }
  const nets = new Map();
  for (const w of wires) {
    const id = root(w.ends[0]);
    if (!nets.has(id)) nets.set(id, { names: new Set(), ends: new Set(), colors: new Set() });
    const net = nets.get(id);
    if (w.name) net.names.add(w.name);
    if (w.color) net.colors.add(w.color);
    // Nobody can reach a splice under its heat shrink.
    for (const key of w.ends) if (!key.startsWith('splice ')) net.ends.add(key);
  }
  const text = (key) => places.get(key) || '?';
  return [...nets.values()].filter((n) => n.ends.size > 1).map((n) => {
    // Pins first: a flying lead or stud is the easier one to move to.
    const [first, ...rest] = [...n.ends].sort((a, b) => b.startsWith('pin ') - a.startsWith('pin ') || text(a).localeCompare(text(b), 'en', { numeric: true }));
    return { name: [...n.names].slice(0, 3).join(', '), color: [...n.colors].join(', '), from: { key: first, text: text(first) }, to: rest.map((key) => ({ key, text: text(key) })) };
  }).sort((a, b) => a.from.text.localeCompare(b.from.text, 'en', { numeric: true }));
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

;if (globalThis.pageFiles) pageFiles.seen["benchlist.js"] = "14ee080";
