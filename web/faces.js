// SPDX-License-Identifier: GPL-3.0-or-later
// Where each pin sits in a connector. A face is typed as rows, the way they look: "1 2 3" above "6 5 4".
//   .        an empty place         (12)   a big cavity, two places wide
//   A row with fewer places than the longest is centered.
//   o 1 2 3  a ring, clockwise from the top; the next "o" row goes inside it.
// It is kept with the connector in the harness file as { rows, side, latch }, where side is the one it was typed
// from: 'wire' (where the wires go in) or 'mating' (the front). The other side is its mirror image.
export const LATCHES = { top: 'At the top', bottom: 'At the bottom', left: 'At the left', right: 'At the right', ends: 'At both ends', '': 'None or not known' };

export function parseFace(rows) {
  const lines = String(rows || '').split(/\n/).map((l) => l.trim().split(/[\s,;|]+/).filter(Boolean)).filter((l) => l.length);
  const cells = [];
  const add = (label, x, y, size = 1) => cells.push({ label, x, y, size });
  if (lines.length && lines.every((l) => /^o$/i.test(l[0]))) {
    const rings = lines.map((l) => l.slice(1)).filter((l) => l.length);
    // From the inside out, each ring as wide as its pins and the ring inside it need.
    let radius = 0;
    const sizes = [...rings].reverse().map((ring, i) => {
      const own = ring.length === 1 ? 0 : 0.5 / Math.sin(Math.PI / ring.length);
      radius = i === 0 ? own : Math.max(own, radius + 1);
      return radius;
    }).reverse();
    rings.forEach((ring, i) => ring.forEach((label, n) => {
      const a = (2 * Math.PI * n) / ring.length;
      if (label !== '.') add(label, sizes[i] * Math.sin(a), -sizes[i] * Math.cos(a));
    }));
    const r = (sizes[0] || 0) + 0.5;
    for (const c of cells) [c.x, c.y] = [c.x + r, c.y + r];
    return { cells, w: 2 * r, h: 2 * r, round: true };
  }
  const read = lines.map((l) => l.map((t) => (/^\(.+\)$/.test(t) ? { label: t.slice(1, -1), size: 2 } : { label: t, size: 1 })));
  const widths = read.map((l) => l.reduce((sum, c) => sum + c.size, 0));
  const w = Math.max(0, ...widths);
  let y = 0;
  read.forEach((line, i) => {
    const tall = line.some((c) => c.size > 1) ? 1.5 : 1;
    let x = (w - widths[i]) / 2;
    for (const c of line) {
      if (c.label !== '.') add(c.label, x + c.size / 2, y + tall / 2, c.size > 1 ? 1.5 : 1);
      x += c.size;
    }
    y += tall;
  });
  return { cells, w, h: y, round: false };
}

const across = { left: 'right', right: 'left' };
// The face as seen from `side`: { cells, w, h, round, latch }.
export function seenFrom(face, side) {
  const drawn = parseFace(face.rows);
  const mirrored = (face.side || 'wire') !== side;
  return {
    ...drawn, latch: mirrored ? across[face.latch] || face.latch || '' : face.latch || '',
    cells: mirrored ? drawn.cells.map((c) => ({ ...c, x: drawn.w - c.x })) : drawn.cells,
  };
}

// Pins that the face leaves out, places without a pin, and labels used twice.
export function faceTrouble(rows, labels) {
  const placed = parseFace(rows).cells.map((c) => c.label);
  return {
    missing: labels.filter((l) => !placed.includes(l)), unknown: [...new Set(placed.filter((l) => !labels.includes(l)))],
    twice: [...new Set(placed.filter((l, i) => placed.indexOf(l) !== i))],
  };
}

// Rows for a plain rectangular connector. order: 'same' (each row left to right) or 'loop' (there and back).
export function plainRows(labels, count, order) {
  const n = Math.max(1, Math.min(count, labels.length));
  const long = Math.ceil(labels.length / n);
  return Array.from({ length: n }, (_, i) => labels.slice(i * long, (i + 1) * long)).filter((r) => r.length)
    .map((r, i) => (order === 'loop' && i % 2 ? [...Array(long - r.length).fill('.'), ...[...r].reverse()] : [...r, ...Array(long - r.length).fill('.')]).join(' ')).join('\n');
}

// Faces read off makers' drawings: TE's DT04-08PX, DT06-3S and DTM06-12SX, Turck's Deutsch DT cordsets, and the
// wire-side views in Haltech's HT-186200 guide (Superseal 1.0, DTM and DTP plugs). Only arrangements seen there are here.
const DEUTSCH = { // plugs (06, sockets) from the wire side; a receptacle (04) numbers the mirror image
  2: { rows: '1 2', latch: 'top' }, 4: { rows: '4 1\n3 2', latch: 'top' }, 6: { rows: '6 1\n5 2\n4 3', latch: 'top' },
  8: { rows: '1 2 3 4\n8 7 6 5', latch: 'ends' }, 12: { rows: '1 2 3 4 5 6\n12 11 10 9 8 7', latch: 'ends' },
};
export const SUPERSEAL = {
  34: { rows: '1 2 3 4 5 6 7 8 9\n10 11 12 13 14 15 16 17\n18 19 20 21 22 23 24 25\n26 27 28 29 30 31 32 33 34', side: 'wire', latch: 'top' },
  26: { rows: '1 2 3 4 5 6 7\n8 9 10 11 12 13\n14 15 16 17 18 19\n20 21 22 23 24 25 26', side: 'wire', latch: 'top' },
};
// Aptiv (Delphi) from the mating side, off its own drawings. Where a drawing carries no letters (12162144, 12015798), its
// mate's does: a socket housing's front is the mirror image of the front of the pin housing it plugs into.
const APTIV = [
  ['Metri-Pack 150, 2-way (sockets)', '12052641 12052644', 'A B', 'top'], ['Metri-Pack 150, 2-way (pins)', '12162000 12162343', 'A B', 'bottom'],
  ['Metri-Pack 150, 3-way (sockets)', '12110293', 'A B C', 'bottom'], ['Metri-Pack 150, 3-way (pins)', '12129615', 'C B A', 'bottom'],
  ['Metri-Pack 150, 4-way (sockets)', '12162144', 'A B C D', 'top'], ['Metri-Pack 150, 4-way (pins)', '12162102', 'A B C D', 'bottom'],
  ['Metri-Pack 150, 6-way (sockets)', '12052848', 'A B C\nF E D', 'bottom'], ['Metri-Pack 150, 6-way (pins)', '12124107', 'C B A\nD E F', 'bottom'],
  ['Metri-Pack 150, 8-way (sockets)', '12047937', 'A B C D\nH G F E', 'bottom'], ['Metri-Pack 150, 8-way (pins)', '12047931', 'D C B A\nE F G H', 'bottom'],
  ['Metri-Pack 280, 2-way (sockets)', '15300027 12162694', 'A B', 'bottom'], ['Metri-Pack 280, 2-way (pins)', '15300002', 'B A', 'bottom'],
  ['Weather Pack, 2-way tower', '12015792', 'B A', 'bottom'], ['Weather Pack, 2-way shroud', '12010973', 'B A', 'top'],
  ['Weather Pack, 3-way tower', '12015793', 'C B A', 'bottom'], ['Weather Pack, 3-way shroud', '12010717', 'C B A', 'top'],
  ['Weather Pack, 4-way tower, in a row', '12015797', 'D C B A', 'bottom'], ['Weather Pack, 4-way shroud, in a row', '12010974', 'D C B A', 'top'],
  ['Weather Pack, 4-way tower, square', '12015798', 'B A\nC D', 'top'], ['Weather Pack, 4-way shroud, square', '12015024', 'A B\nD C', 'top'],
  ['Weather Pack, 6-way tower', '12015799', 'F E D C B A', 'bottom'], ['Weather Pack, 6-way shroud', '12010975', 'F E D C B A', 'top'],
  ['GT 150, 4-way (sockets)', '15354716 15439568', 'D C B A', 'top'],
];
// TE's AMPSEAL family drawing, C-2293782: the numbers are on the 23-way's cover, and all four sizes are three rows, the
// middle one a pin short. Superseal 1.5: 1 to N molded beside the latch (C-282080 to C-282090, C-282104 to C-282108).
// Bosch Kompakt 1: drawing A 928 000 452, sheets 4 and 10; the 3-way's numbers can't be read on ours, so it isn't here.
const count = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i).join(' ');
const ampseal = (n) => { // 8: 3 2 3, 14: 5 4 5, 23: 8 7 8, 35: 12 11 12
  const top = (n + 1) / 3;
  return [count(1, top), count(top + 1, 2 * top - 1), count(2 * top, n)].join('\n');
};
const down = (n) => count(1, n).split(' ').reverse().join(' ');
const PLUGS = [
  ...APTIV.map(([name, parts, rows, latch]) => ({ name, parts, rows, latch, side: 'mating', source: 'Aptiv\'s drawing' })),
  ...[[8, '776286'], [14, '776273'], [23, '770680'], [35, '776164']].map(([n, part]) => ({ name: `AMPSEAL, ${n}-way plug`, parts: `${part}1 ${part}2 ${part}3 ${part}4 ${part}5 ${part}6`,
    rows: ampseal(n), latch: 'top', side: 'wire', source: n === 23 ? 'TE\'s drawing' : 'TE\'s drawing of the family, which shows the numbers on the 23-way' })),
  ...[[2, '282080', '282104'], [3, '282087', '282105'], [4, '282088', '282106'], [5, '282089', '282107'], [6, '282090', '282108']].flatMap(([n, plug, cap]) => [
    { name: `Superseal 1.5, ${n}-way plug (sockets)`, parts: `${plug}1 ${plug}2`, rows: count(1, n), latch: 'top', side: 'mating', source: 'TE\'s drawing' },
    { name: `Superseal 1.5, ${n}-way cap (tabs)`, parts: `${cap}1 ${cap}2 ${cap}3`, rows: down(n), latch: 'top', side: 'mating', source: 'TE\'s drawing' }]),
  { name: 'Bosch Kompakt 1, 2-way', parts: '1928403137', rows: '1 2', latch: 'bottom', side: 'wire', source: 'Bosch\'s drawing' },
  { name: 'Bosch Kompakt 1, 4-way', parts: '1928403112', rows: '1 2 3 4', latch: 'bottom', side: 'wire', source: 'Bosch\'s drawing' },
];
const PLUG_OF = new Map(PLUGS.flatMap((p) => p.parts.split(' ').map((part) => [part, p])));
const cavities = (rows) => rows.split(/\s+/);

// The face as the connector labels it: some people number the pins of a plug that has letters molded in.
function asLabeled({ rows, latch, side, source }, labels) {
  const inOrder = [...cavities(rows)].sort();
  const numbered = /[A-Z]/.test(rows) && labels.length === inOrder.length && labels.every((l) => /^\d+$/.test(l) && l >= 1 && l <= inOrder.length);
  return numbered ? { rows: rows.replace(/[A-Z]/g, (l) => inOrder.indexOf(l) + 1), latch, side, source: `${source}, where 1 is molded A, 2 is B and so on` } : { rows, latch, side, source };
}

const SUPERSEAL_PLUGS = { '4-1437290-0': 34, '4-1437290-1': 34, '3-1437290-7': 26, '1473416-1': 26 };
export function builtInFace(partNumber, labels = []) {
  const part = String(partNumber || '').trim().toUpperCase();
  if (SUPERSEAL_PLUGS[part]) return { ...SUPERSEAL[SUPERSEAL_PLUGS[part]], source: 'Haltech\'s wire-side drawing' };
  const listed = PLUG_OF.get(part.replace(/[\s.-]/g, ''));
  if (listed) return asLabeled(listed, labels);
  const m = /^DT([MP]?)0([46])-0?(\d+)([PS])/.exec(part);
  if (!m || (m[2] === '6') !== (m[4] === 'S')) return null;
  const [, series, , ways] = m;
  if (series === 'P' && ways !== '4') return null; // the 2-way was not on any drawing we have
  const three = series === 'M' ? { rows: '1 2 3', latch: 'top' } : { rows: labels.includes('A') ? 'B A\nC' : '2 1\n3', latch: 'top' };
  const face = ways === '3' ? three : DEUTSCH[ways];
  // Seen from the front, a receptacle shows what its plug shows from the back.
  return face && { ...face, side: m[2] === '6' ? 'wire' : 'mating', source: ways === '3' && series !== 'M' && !labels.includes('A') ? 'the makers\' drawings, where 1, 2 and 3 are molded A, B and C' : 'the makers\' drawings' };
}

// Ours with this many pins, for connectors without a part number: [[what it is, face]].
export function knownFaces(labels) {
  const n = labels.length;
  const list = [['Deutsch DT', 'DT'], ['Deutsch DTM', 'DTM'], ['Deutsch DTP', 'DTP']].flatMap(([name, series]) =>
    [['plug (06, sockets)', '06', 'S'], ['receptacle (04, pins)', '04', 'P']].map(([half, style, kind]) => [`${name} ${half}`, builtInFace(`${series}${style}-${n}${kind}`, labels)]));
  for (const [part, pins] of Object.entries(SUPERSEAL_PLUGS)) if (pins === n && part !== '1473416-1' && part !== '4-1437290-1') list.push([`Superseal 1.0, ${n}-way ECU plug`, builtInFace(part)]);
  for (const plug of PLUGS) if (cavities(plug.rows).length === n) list.push([plug.name, asLabeled(plug, labels)]);
  return list.filter(([, face]) => face);
}

// The face to show for a connector: its own, one drawn for the same part number in this harness, or ours.
export function faceOf(c) {
  if (c.face?.rows) return { ...c.face, from: 'own' };
  if (c.sameFace?.rows) return { ...c.sameFace, from: 'same' };
  const ours = builtInFace(c.partNumber, c.pins.map((p) => p.label));
  return ours && { ...ours, from: 'ours' };
}

// For the printed pinout sheets (print/PlugFace.h): each connector's cavities from the wire side. A pin that the face
// leaves out would go unnoticed on paper, so only faces with a place for every pin are printed.
export function facesToPrint(connectors) {
  const faces = {};
  for (const c of connectors) {
    const sameFace = c.partNumber && connectors.find((x) => x.partNumber.trim() === c.partNumber.trim() && x.face?.rows)?.face;
    const face = faceOf({ ...c, sameFace });
    const labels = c.pins.map((p) => p.label);
    if (!face) continue;
    const { missing, unknown, twice } = faceTrouble(face.rows, labels);
    if (missing.length || unknown.length || twice.length) continue;
    const f = seenFrom(face, 'wire');
    faces[c.id] = { cells: f.cells.map((x) => [x.label, x.x, x.y, x.size]), w: f.w, h: f.h, round: f.round, latch: f.latch };
  }
  return faces;
}

const NS = 'http://www.w3.org/2000/svg';
const shape = (tag, attributes, ...children) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attributes)) if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v);
  node.append(...children.filter(Boolean));
  return node;
};
const dark = (css) => {
  const n = parseInt(css.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 140;
};

// pins: [{ label, text, wires: [{ base, stripe }], plugged }] with colors as CSS. picked: labels to point out.
export function drawFace(face, pins, { side = 'wire', picked = [], pick, name = 'Connector' } = {}) {
  const f = seenFrom(face, side);
  const m = 0.55; // housing around the cavities
  const tab = 0.45;
  const svg = shape('svg', { class: 'face', viewBox: `${-m - tab} ${-m - tab} ${f.w + 2 * (m + tab)} ${f.h + 2 * (m + tab)}`, role: pick ? 'group' : 'img', 'aria-label': `${name} from the ${side} side` });
  svg.style.setProperty('--cells', (f.w + 2 * (m + tab)).toFixed(2));
  const latch = (x, y, w, h) => svg.append(shape('rect', { class: 'latch', x, y, width: w, height: h, rx: 0.12 }));
  const wide = Math.min(1.6, f.w * 0.5 + 0.4);
  const tall = Math.min(1.6, f.h * 0.5 + 0.4);
  if (f.latch === 'top') latch(f.w / 2 - wide / 2, -m - tab, wide, tab + 0.2);
  if (f.latch === 'bottom') latch(f.w / 2 - wide / 2, f.h + m - 0.2, wide, tab + 0.2);
  if (['left', 'ends'].includes(f.latch)) latch(-m - tab, f.h / 2 - tall / 2, tab + 0.2, tall);
  if (['right', 'ends'].includes(f.latch)) latch(f.w + m - 0.2, f.h / 2 - tall / 2, tab + 0.2, tall);
  svg.append(f.round ? shape('circle', { class: 'shell', cx: f.w / 2, cy: f.h / 2, r: f.w / 2 + m }) : shape('rect', { class: 'shell', x: -m, y: -m, width: f.w + 2 * m, height: f.h + 2 * m, rx: 0.6 }));
  const byLabel = new Map(pins.map((p) => [p.label, p]));
  for (const c of f.cells) {
    const pin = byLabel.get(c.label);
    const wire = pin?.wires[0];
    const r = 0.42 * c.size;
    const on = picked.includes(c.label);
    const cell = shape('g', { class: ['cavity', !pin && 'nopin', pin && !wire && 'unwired', on && 'on'].filter(Boolean).join(' '), transform: `translate(${c.x} ${c.y})`,
      ...(pick && pin ? { tabindex: 0, role: 'button' } : {}) });
    const words = pin ? [`Pin ${c.label}`, pin.text].filter(Boolean).join(': ') : `The connector has no pin ${c.label}`;
    cell.append(shape('title', {}, words));
    if (pick && pin) cell.setAttribute('aria-label', words);
    cell.append(shape('circle', { r, class: 'hole', fill: wire?.base || null }));
    if (wire?.stripe) cell.append(shape('path', { d: `M${-0.7 * r} ${0.7 * r}L${0.7 * r} ${-0.7 * r}`, stroke: wire.stripe, 'stroke-width': r * 0.5, fill: 'none' }));
    if (on) cell.append(shape('circle', { r: r + 0.07, class: 'ring' }));
    const label = shape('text', { 'font-size': c.label.length > 3 ? 0.26 : c.label.length > 2 ? 0.32 : 0.4, 'text-anchor': 'middle', dy: '.35em' });
    label.textContent = c.label;
    if (wire?.base) {
      const light = dark(wire.base);
      label.setAttribute('fill', light ? '#fff' : '#16191c');
      label.setAttribute('stroke', wire.base);
      label.setAttribute('stroke-width', wire.stripe ? 0.14 : 0);
      label.setAttribute('paint-order', 'stroke');
    }
    cell.append(label);
    if (pick && pin) {
      cell.onclick = () => pick(pin);
      cell.onkeydown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        pick(pin);
      };
    }
    svg.append(cell);
  }
  return svg;
}

// The side the person looked at last, on this device.
export function viewSide(set) {
  try {
    if (set) localStorage.setItem('faceSide', set);
    return localStorage.getItem('faceSide') === 'mating' ? 'mating' : 'wire';
  } catch {
    return set || 'wire';
  }
}
