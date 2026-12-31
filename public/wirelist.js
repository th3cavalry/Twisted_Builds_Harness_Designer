// SPDX-License-Identifier: GPL-3.0-or-later
// Whole harnesses from tables: a list of pins of several connectors, or of wires from one place
// to another. Also WireViz files. Results are entries as in a .tbh file (docs/file-format.md).

const MAX_CONNECTORS = 300;
const MAX_WIRES = 5000;

// Color codes to the app's. German two-letter codes (DIN 47100, as BMW and others print them)
// and English ones disagree on GR and BL, so a list is read as one or the other.
const ENGLISH = {
  bk: 'BLK', blk: 'BLK', black: 'BLK', bn: 'BRN', br: 'BRN', brn: 'BRN', brown: 'BRN', rd: 'RED', red: 'RED', og: 'ORN', or: 'ORN', org: 'ORN',
  orn: 'ORN', orange: 'ORN', ye: 'YEL', yel: 'YEL', ylw: 'YEL', yellow: 'YEL', gn: 'GRN', grn: 'GRN', green: 'GRN', bu: 'BLU', blu: 'BLU',
  blue: 'BLU', vt: 'VIO', vi: 'VIO', vio: 'VIO', violet: 'VIO', purple: 'VIO', pu: 'VIO', ppl: 'VIO', gy: 'GRY', gry: 'GRY', gray: 'GRY', grey: 'GRY',
  wh: 'WHT', wht: 'WHT', white: 'WHT', pk: 'PNK', pnk: 'PNK', pink: 'PNK', tn: 'TAN', tan: 'TAN', lb: 'LT BLU', 'lt blu': 'LT BLU', 'dk blu': 'DK BLU',
  'lt grn': 'LT GRN', 'dk grn': 'DK GRN',
};
const GERMAN = { ...ENGLISH, sw: 'BLK', br: 'BRN', rt: 'RED', ge: 'YEL', gn: 'GRN', bl: 'BLU', gr: 'GRY', ws: 'WHT', rs: 'PNK', vi: 'VIO', or: 'ORN' };
const ONLY_GERMAN = /^(sw|ge|ws|rt|rs)$/i;

export function colorReader(values) {
  const parts = (value) => value.trim().split(/\s*[/\-+]\s*/).filter(Boolean);
  const codes = values.flatMap(parts).some((code) => ONLY_GERMAN.test(code)) ? GERMAN : ENGLISH;
  return (value) => {
    const [base = '', stripe = ''] = parts(value || '');
    // An unknown code is kept as printed rather than guessed at.
    const read = (code) => codes[code.toLowerCase()] || code.toUpperCase();
    return { baseColor: read(base), stripeColor: read(stripe), known: [base, stripe].every((c) => !c || codes[c.toLowerCase()]) };
  };
}

// Sizes: a unit in the cell or the header decides; else what the whole column looks like.
export function sizeReader(values, header = '') {
  const numberIn = (value) => parseFloat(String(value).replace(',', '.'));
  const unitIn = (value) => (/awg|\bga\b/i.test(value) ? 'awg' : /mm/i.test(value) ? 'mm2' : '');
  const plain = values.filter((v) => v && !unitIn(v)).map(numberIn).filter((v) => v >= 0);
  const guess = unitIn(header) || (plain.some((v) => v % 1 !== 0) ? 'mm2' : plain.some((v) => v >= 12) ? 'awg' : '');
  return (value) => {
    const amount = numberIn(value);
    const system = unitIn(value || '') || guess;
    return value && amount >= 0 && system ? { system, value: amount } : null;
  };
}

const MM = { mm: 1, cm: 10, m: 1000, in: 25.4, inch: 25.4, inches: 25.4, '"': 25.4, ft: 304.8, feet: 304.8 };
export function lengthReader(header = '') {
  const unitIn = (text) => /(mm|cm|inches|inch|in|feet|ft|m|")[\])]?\s*$/i.exec(text)?.[1].toLowerCase();
  const usual = /[[(]|\s(mm|cm|m|in|inch|inches|ft|feet)$/i.test(header) ? unitIn(header) : undefined;
  return (value) => {
    const amount = parseFloat(String(value || '').replace(',', '.'));
    const unit = unitIn(String(value || '').replace(/^[\d.,\s]+/, '')) || usual;
    return amount > 0 && unit ? amount * MM[unit] : null;
  };
}

// "X1:12", "X1/12" or "X1 pin 12" when a place and its pin share a cell.
function splitPlace(name, pin) {
  if (pin || !name) return [name, pin];
  const both = /^(.+?)\s*(?:[:/]\s*|\s(?:pin|cavity)\s+)([\w+-]{1,8})$/i.exec(name);
  return both ? [both[1].trim(), both[2]] : [name, ''];
}

const isSplice = (name) => /^(s|sp|splice)[-_ ]?\d+\w?$/i.test(name) || /\bsplice\b/i.test(name);
const isGround = (name) => /^(gnd|ground|masse|kl\.? ?31)\b|\bgnd\b|\bground\b/i.test(name);

export class Harness {
  constructor() {
    this.places = new Map(); // name in lower case -> { kind, item, pins }
    this.connectors = [];
    this.wires = [];
    this.splices = [];
    this.freeEnds = [];
  }
  connector(name) {
    const key = name.toLowerCase();
    if (!this.places.has(key)) {
      const item = { id: `c${this.connectors.length}`, label: name, partNumber: '', manufacturer: '', description: '', gender: 'none', notes: '', pins: [] };
      this.connectors.push(item);
      this.places.set(key, { item, pins: new Map() });
    }
    return this.places.get(key);
  }
  pin(name, label, about = {}) {
    const { item, pins } = this.connector(name);
    const key = label.toLowerCase();
    if (!pins.has(key)) {
      const pin = { id: `${item.id}p${item.pins.length}`, label, circuitText: '', notes: '' };
      pins.set(key, pin);
      item.pins.push(pin);
    }
    const pin = pins.get(key);
    if (about.circuit && !pin.circuitText) pin.circuitText = about.circuit;
    if (about.notes && !pin.notes.split('; ').includes(about.notes)) pin.notes = [pin.notes, about.notes].filter(Boolean).join('; ');
    return { type: 'pin', connectorId: item.id, pinId: pin.id };
  }
  // A wire's end without a pin: a splice when named like one, else an eyelet or flying lead.
  loose(name) {
    if (name && isSplice(name)) {
      let splice = this.splices.find((s) => s.label.toLowerCase() === name.toLowerCase());
      if (!splice) this.splices.push((splice = { id: `s${this.splices.length}`, label: name, partNumber: '' }));
      return { type: 'splice', spliceId: splice.id };
    }
    const end = { id: `f${this.freeEnds.length}`, kind: isGround(name) ? 'eyelet' : 'flyingLead', label: name, terminalPartNumber: '' };
    this.freeEnds.push(end);
    return { type: 'free', freeEndId: end.id };
  }
  wire(endA, endB, { name = '', color, gauge, lengthMm }) {
    this.wires.push({
      id: `w${this.wires.length}`, name, endA, endB, baseColor: color?.baseColor || '', stripeColor: color?.stripeColor || '',
      gauge: gauge || { system: 'mm2', value: 0 }, // the app shows this as Not known
      routeSegmentIds: [], wireTypeId: '',
      ...(lengthMm && { lengthOverrideMm: lengthMm }),
    });
  }
  // In pin order where pins are plain numbers; a list of wires names them in any order.
  finish(warnings = []) {
    for (const c of this.connectors) {
      if (c.pins.every((p) => /^\d+$/.test(p.label))) c.pins.sort((a, b) => a.label - b.label);
      if (c.pins.length > 999) warnings.push(`${c.label} has ${c.pins.length} pins; the app allows 999.`);
    }
    if (this.connectors.length > MAX_CONNECTORS) warnings.push(`${this.connectors.length} connectors is more than can be added at once (${MAX_CONNECTORS}).`);
    if (this.wires.length > MAX_WIRES) warnings.push(`${this.wires.length} wires is more than can be added at once (${MAX_WIRES}).`);
    const noSize = this.wires.filter((w) => !w.gauge.value).length;
    if (noSize) warnings.push(`${noSize} wire${noSize === 1 ? ' has' : 's have'} no clear size. ${noSize === 1 ? 'Its' : 'Their'} size will say Not known until you set it.`);
    const { connectors, wires, splices, freeEnds } = this;
    const tooBig = connectors.length > MAX_CONNECTORS || wires.length > MAX_WIRES || connectors.some((c) => c.pins.length > 999);
    return { connectors, wires, splices, freeEnds, warnings, tooBig };
  }
}

// Whether the columns describe more than one connector's pins.
export const isWholeHarness = (columns) => columns.includes('connector');

export function toHarness(rows, header, columns) {
  const harness = new Harness();
  const warnings = [];
  const body = rows.map((row, at) => ({ row, at })).slice(header + 1).filter(({ row }) => header < 0 || row.join('\t') !== rows[header].join('\t'));
  const column = (field) => body.map(({ row }) => row[columns.indexOf(field)] || '');
  const odd = []; // [{ at: index in rows, why }], for the person to look at
  const pinWires = new Map();
  const title = (field) => (header >= 0 && columns.includes(field) ? rows[header][columns.indexOf(field)] : '');
  const readColor = colorReader(column('color'));
  const readSize = sizeReader(column('size'), title('size'));
  const readLength = lengthReader(title('length'));
  const unknown = new Set();
  let above = '';
  let skipped = 0;
  let noUnit = 0;
  for (const { row, at } of body) {
    const get = (field) => row.filter((cell, i) => columns[i] === field && cell).join(', ');
    let [from, pin] = splitPlace(get('connector'), get('pin'));
    const [to, toPin] = splitPlace(get('toConnector'), get('toPin'));
    if (!from && pin) from = above; // merged or left-out cells: the same connector as above
    if (from) above = from;
    const about = { circuit: get('circuit'), notes: get('notes') };
    if (!from || (!pin && !to)) {
      skipped++;
      odd.push({ at, why: from ? 'Left out: no pin' : 'Left out: no connector' });
      continue;
    }
    const color = readColor(get('color'));
    if (!color.known) {
      unknown.add(get('color'));
      odd.push({ at, why: `Color not known: ${get('color')}` });
    }
    const start = pin ? harness.pin(from, pin, about) : harness.loose(from);
    if (!to) {
      // Only a pin: what is known about its wire goes in the notes.
      const wire = [get('color'), get('size'), get('length')].filter(Boolean).join(' ');
      if (pin && wire) harness.pin(from, pin, { notes: wire });
      continue;
    }
    const lengthMm = readLength(get('length'));
    if (get('length') && !lengthMm) noUnit++;
    for (const place of [pin && `${from} pin ${pin}`, toPin && `${to} pin ${toPin}`].filter(Boolean)) {
      const key = place.toLowerCase();
      pinWires.set(key, [...(pinWires.get(key) || []), { at, place }]);
    }
    const end = toPin ? harness.pin(to, toPin, { circuit: about.circuit }) : harness.loose(to);
    harness.wire(start, end, { name: about.circuit, color, gauge: readSize(get('size')), lengthMm });
  }
  const shared = [...pinWires.values()].filter((list) => list.length > 1);
  for (const list of shared) for (const { at, place } of list) odd.push({ at, why: `${place} has ${list.length} wires` });
  if (shared.length) warnings.push(`More than one wire in: ${shared.slice(0, 6).map(([first]) => first.place).join(', ')}${shared.length > 6 ? ` and ${shared.length - 6} more` : ''}. Right for a double crimp; otherwise a typing slip.`);
  if (skipped) warnings.push(`${skipped} row${skipped === 1 ? '' : 's'} without a connector and pin left out.`);
  if (unknown.size) warnings.push(`Colors kept as written: ${[...unknown].slice(0, 8).join(', ')}.`);
  if (noUnit) warnings.push(`${noUnit} length${noUnit === 1 ? '' : 's'} left out: the unit is not given. Put it in the column's title, such as Length (mm).`);
  return { ...harness.finish(warnings), odd };
}

// WireViz (.yml): connectors, cables and connections. `data` is the parsed YAML.
export function fromWireViz(data) {
  if (!data || typeof data !== 'object' || !data.connections) throw new Error('That file has no WireViz connections.');
  const harness = new Harness();
  const warnings = [];
  const list = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]).map(String);
  const connectors = data.connectors || {};
  const cables = data.cables || {};
  const pinsOf = (c) => (c.pins ? list(c.pins) : Array.from({ length: Number(c.pincount) || list(c.pinlabels).length || 1 }, (_, i) => String(i + 1)));
  for (const [name, c] of Object.entries(connectors)) {
    if (c?.style === 'simple') continue; // a ferrule or bare end, made where it is used
    const labels = list(c?.pinlabels);
    pinsOf(c || {}).forEach((pin, i) => harness.pin(name, pin, { circuit: labels[i] || '' }));
    const { item } = harness.connector(name);
    item.partNumber = String(c?.mpn || c?.pn || '');
    item.manufacturer = String(c?.manufacturer || '');
    item.description = [c?.type, c?.subtype].filter(Boolean).join(', ');
    item.gender = /female/i.test(c?.subtype || '') ? 'female' : /male/i.test(c?.subtype || '') ? 'male' : 'none';
    item.notes = String(c?.notes || '');
  }
  // "1-4" counts up or down.
  const spread = (value) => list(value).flatMap((v) => {
    const range = /^(\d+)-(\d+)$/.exec(v);
    if (!range) return [v];
    const [a, b] = [Number(range[1]), Number(range[2])];
    return Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => String(a < b ? a + i : a - i));
  });
  const colorsOf = (cable) => list(cable.colors);
  const readColor = colorReader(Object.values(cables).flatMap((c) => colorsOf(c || {})).map((c) => (/^[A-Z]{4}$/.test(c) ? `${c.slice(0, 2)}/${c.slice(2)}` : c)));
  let other = 0;
  for (const set of data.connections) {
    if (!Array.isArray(set)) continue;
    const steps = set.map((step) => {
      if (typeof step === 'string') return { name: step.split('.')[0], ids: null };
      if (Array.isArray(step)) return { name: String(step[0]).split('.')[0], ids: null };
      const [name, ids] = Object.entries(step)[0] || [''];
      return { name: name.split('.')[0], ids: spread(ids) };
    });
    const count = Math.max(1, ...steps.map((s) => s.ids?.length || 0));
    for (let s = 1; s < steps.length - 1; s++) {
      const cable = cables[steps[s].name];
      if (!cable) continue;
      for (let i = 0; i < count; i++) {
        const strand = steps[s].ids?.[i];
        if (!strand) continue;
        const end = ({ name, ids }) => {
          const c = connectors[name];
          if (!c || c.style === 'simple' || !ids) return harness.loose(c?.type ? `${name} ${c.type}` : name);
          const wanted = ids[Math.min(i, ids.length - 1)];
          // A pin can be named by its label.
          const at = list(c.pinlabels).indexOf(wanted);
          const pins = pinsOf(c);
          return harness.pin(name, pins.includes(wanted) || at < 0 ? wanted : pins[at]);
        };
        const shield = strand.toLowerCase() === 's';
        const raw = shield ? '' : colorsOf(cable)[Number(strand) - 1] || '';
        const color = readColor(/^[A-Z]{4}$/.test(raw) ? `${raw.slice(0, 2)}/${raw.slice(2)}` : raw);
        const length = lengthReader('(m)')(String(cable.length ?? ''));
        harness.wire(end(steps[s - 1]), end(steps[s + 1]), {
          name: list(cable.wirelabels)[Number(strand) - 1] || (shield ? `${steps[s].name} shield` : ''),
          color, gauge: sizeReader([], cable.gauge_unit || 'mm2')(String(cable.gauge ?? '')), lengthMm: length,
        });
      }
    }
    if (!steps.slice(1, -1).some((s) => cables[s.name])) other++;
  }
  if (Object.values(cables).some((c) => c?.color_code && !c.colors)) warnings.push('Cables that use a color_code are added without wire colors.');
  if (other) warnings.push(`${other} connection${other === 1 ? '' : 's'} without a cable (mated connectors, for example) left out.`);
  return harness.finish(warnings);
}

;if (globalThis.pageFiles) pageFiles.seen["wirelist.js"] = "14ee080";
