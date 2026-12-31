// SPDX-License-Identifier: GPL-3.0-or-later
// Concentric twisting: a bundle laid up in layers around a core, each wound the other way from the one
// under it. The wires that run furthest go in the middle, so the ones that leave first are on the outside.
import { colorName, dot, el, lengthText, paint } from './kit.js';

// How far across a few equal circles are together, in their own diameters.
const TOGETHER = [0, 1, 2, 2.155, 2.414, 2.701, 3, 3];
// Round a core `inner` across, the angle a wire `d` across takes in a layer whose thickest is `most`.
const angleOf = (d, inner, most) => 2 * Math.asin(Math.min(1, d / (inner + most)));

// wires: [{ id, od, mm, to, cable, ... }]. Conductors of one cable stay together.
// Gives { core, layers: [{ items, fillers, filler, way, across }], across, fillers }; an item is { wires, od, mm }.
export function plan(wires) {
  const cables = new Map();
  const items = [];
  for (const w of wires) {
    if (!w.cable) {
      items.push({ wires: [w], od: w.od, mm: w.mm || 0, to: w.to || '' });
      continue;
    }
    if (!cables.has(w.cable.id)) {
      const item = { wires: [], shield: w.cable.shielded, od: 0, mm: 0, to: w.to || '' };
      cables.set(w.cable.id, item);
      items.push(item);
    }
    const item = cables.get(w.cable.id);
    item.wires.push(w);
    item.mm = Math.max(item.mm, w.mm || 0);
    const n = item.wires.length;
    // Half a millimeter for the shield over them.
    item.od = Math.max(...item.wires.map((x) => x.od)) * (TOGETHER[n] ?? 1.15 * Math.sqrt(n)) + (item.shield ? 0.5 : 0);
  }
  if (!items.length) return null;
  // Far thicker than the rest: in the core too, or its layer would be mostly air.
  const middle = items.map((i) => i.od).sort((a, b) => a - b)[items.length >> 1];
  const thick = (i) => (i.od > middle * 1.45 ? 1 : 0);
  items.sort((a, b) => thick(b) - thick(a) || b.mm - a.mm || b.od - a.od);
  let best = null;
  for (let k = 1; k <= Math.min(4, items.length); k++) {
    const lay = layUp(items, k);
    // Few fillers first, then a slim bundle.
    if (!best || lay.score < best.score - 1e-9) best = lay;
  }
  return best;
}
function layUp(items, k) {
  const core = items.slice(0, k);
  let across = Math.max(...core.map((i) => i.od)) * TOGETHER[k];
  const rest = items.slice(k);
  const layers = [];
  while (rest.length) {
    const inner = across;
    const layer = [];
    let most = 0;
    // As many as go round, in order.
    while (rest.length) {
      const next = Math.max(most, rest[0].od);
      const used = [...layer, rest[0]].reduce((sum, i) => sum + angleOf(i.od, inner, next), 0);
      if (used > 2 * Math.PI + 1e-6 && layer.length) break;
      most = next;
      layer.push(rest.shift());
    }
    const free = 2 * Math.PI - layer.reduce((sum, i) => sum + angleOf(i.od, inner, most), 0);
    const filler = Math.min(...layer.map((i) => i.od));
    const fillers = Math.max(0, Math.floor(free / angleOf(filler, inner, most) + 1e-6));
    // Wires for one place side by side.
    layer.sort((a, b) => a.to.localeCompare(b.to, undefined, { numeric: true }));
    across = inner + 2 * most;
    layers.push({ items: layer, fillers, filler, inner, most, way: layers.length % 2 ? 'left' : 'right', across });
  }
  const fillers = layers.reduce((sum, l) => sum + l.fillers, 0);
  return { core, layers, across, fillers, score: fillers * 0.35 * Math.min(...items.map((i) => i.od)) + across };
}

// The plan cut through.
export function drawing(p) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const reach = p.across / 2 + 0.6;
  svg.setAttribute('viewBox', `${-reach} ${-reach} ${2 * reach} ${2 * reach}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'The twisted bundle in cross-section');
  const circle = (x, y, r, fill, cls) => {
    const c = document.createElementNS(NS, 'circle');
    for (const [k, v] of Object.entries({ cx: x, cy: y, r, fill, class: cls })) c.setAttribute(k, v);
    svg.append(c);
  };
  const wire = (w, x, y, r) => {
    circle(x, y, r * 0.96, paint(w.base) || '#8c8c8c', 'insulation');
    if (paint(w.stripe)) circle(x, y, r * 0.7, paint(w.stripe), 'insulation');
    circle(x, y, r * 0.48, '#c77b45', 'copper');
  };
  const item = (i, x, y, turn) => {
    if (i.wires.length === 1) return wire(i.wires[0], x, y, i.od / 2);
    circle(x, y, i.od / 2, i.shield ? '#aeb7be' : '#8882', i.shield ? 'insulation' : 'jacket');
    const r = Math.max(...i.wires.map((w) => w.od)) / 2;
    const out = i.wires.length === 1 ? 0 : i.od / 2 - r - (i.shield ? 0.25 : 0);
    i.wires.forEach((w, n) => {
      const a = turn + (n * 2 * Math.PI) / i.wires.length;
      wire(w, x + out * Math.cos(a), y + out * Math.sin(a), r);
    });
  };
  circle(0, 0, p.across / 2 + 0.25, 'none', 'jacket');
  const coreOut = p.core.length < 2 ? 0 : (Math.max(...p.core.map((i) => i.od)) * TOGETHER[p.core.length]) / 2 - Math.max(...p.core.map((i) => i.od)) / 2;
  p.core.forEach((i, n) => item(i, coreOut * Math.cos((n * 2 * Math.PI) / p.core.length), coreOut * Math.sin((n * 2 * Math.PI) / p.core.length), (n * 2 * Math.PI) / p.core.length));
  for (const l of p.layers) {
    const all = [...l.items, ...Array.from({ length: l.fillers }, () => ({ filler: true, od: l.filler }))];
    const used = all.reduce((sum, i) => sum + angleOf(i.od, l.inner, l.most), 0);
    const spare = Math.max(0, 2 * Math.PI - used) / all.length;
    let a = -Math.PI / 2;
    for (const i of all) {
      const half = angleOf(i.od, l.inner, l.most) / 2 + spare / 2;
      a += half;
      const r = l.inner / 2 + i.od / 2;
      i.filler ? circle(r * Math.cos(a), r * Math.sin(a), i.od * 0.48, 'transparent', 'filler') : item(i, r * Math.cos(a), r * Math.sin(a), a);
      a += half;
    }
  }
  return svg;
}

// The whole plan in a window of its own, to read at the bench or print.
export function showPlan(p, name, units) {
  const size = (mm) => `${lengthText(mm, units, units === 'in' ? 3 : 1)} ${units}`;
  const wireRow = (w) => el('li', {}, dot(w.base, w.stripe), el('span', {}, w.text), el('small', {}, colorName(w.base, w.stripe)));
  const block = (title, note, items) => el('section', {}, el('h3', {}, title), note ? el('p', {}, note) : null, el('ul', {}, items.flatMap((i) => i.wires.map(wireRow))));
  const box = el('dialog.twist', { 'aria-label': 'Concentric twist plan' },
    el('header', {}, el('div', {}, el('h2', {}, 'Concentric twist'), el('p', {}, `${name}, ${size(p.across)} across before sleeving`)), el('div.buttons.noprint', {}, el('button', { type: 'button', onclick: () => {
      document.body.classList.add('printing');
      print();
      document.body.classList.remove('printing');
    } }, 'Print'), el('button.main', { type: 'button', onclick: () => box.close() }, 'Done'))),
    el('div.lay', {}, el('div', {}, drawing(p), el('p', {}, 'Seen from the end. Thick wires and the ones that run furthest are in the middle; those that leave first are outside.')),
      el('div.steps', {}, block(p.core.length > 1 ? 'Core, twisted together' : 'Core', null, p.core), p.layers.map((l, i) => block(`Layer ${i + 1}, wound to the ${l.way}`, [`${size(l.across)} across`, l.fillers ? `add ${l.fillers} filler${l.fillers > 1 ? 's' : ''} about ${size(l.filler)} across` : ''].filter(Boolean).join(', '), l.items)))),
    el('p.fine', {}, 'Sizes come from the wire types you chose, or from the gauge where none is set. Try a short test piece before you cut.'));
  box.onclose = () => box.remove();
  document.body.append(box);
  box.showModal();
}

;if (globalThis.pageFiles) pageFiles.seen["twist.js"] = "c011a49";
