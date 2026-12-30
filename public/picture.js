// SPDX-License-Identifier: GPL-3.0-or-later
// A picture of a harness: its layout, with every wire in its own color. `design` is what
// readDesign() in tbh.js gives.
const SVG = 'http://www.w3.org/2000/svg';
const COLORS = {
  BLK: 'light-dark(#2b3035, #717c87)', BRN: '#7b4a24', RED: '#d62728', ORN: '#ff8c1a', YEL: '#f2d21b', GRN: '#2ca02c', BLU: '#1f5fd6', VIO: '#8e44ad', GRY: '#8c8c8c',
  WHT: '#cfd6db', PNK: '#f48fb1', TAN: '#d2b48c', 'LT GRN': '#90ee90', 'DK GRN': '#1b5e20', 'LT BLU': '#81c3f5', 'DK BLU': 'light-dark(#0d2b6b, #3a5fb0)',
};
const MOST = 16; // wires drawn side by side in one bundle

const make = (tag, attributes) => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
};
const colorOf = (wire) => COLORS[wire.base?.toUpperCase()] || (/^#[0-9a-f]{6}$/i.test(wire.base) ? wire.base : COLORS.GRY);

// Which wires run through each segment: the way from one end's place to the other's.
function bundles({ wires, layout }) {
  const nodeOf = new Map();
  for (const node of layout.nodes) for (const ref of node.refs) nodeOf.set(ref, node.id);
  const links = new Map(layout.nodes.map((n) => [n.id, []]));
  for (const s of layout.segments) {
    links.get(s.a).push([s.b, s.id]);
    links.get(s.b).push([s.a, s.id]);
  }
  const through = new Map(layout.segments.map((s) => [s.id, []]));
  for (const wire of wires) {
    const [from, to] = wire.ends.map((end) => nodeOf.get(end.split(' ')[1]));
    if (!from || !to || from === to) continue;
    const before = new Map([[from, null]]);
    const queue = [from];
    while (queue.length && !before.has(to)) {
      const at = queue.shift();
      for (const [next, segment] of links.get(at)) if (!before.has(next)) before.set(next, [at, segment]) && queue.push(next);
    }
    for (let at = to; before.get(at); at = before.get(at)[0]) through.get(before.get(at)[1]).push(wire);
  }
  return through;
}

export function harnessPicture(design) {
  const svg = make('svg', { class: 'picture', role: 'img', 'aria-label': 'The harness, drawn with its wire colors', preserveAspectRatio: 'xMidYMid meet' });
  const { layout, connectors, wires } = design;
  if (!layout.segments.length || !wires.length) {
    // Nothing laid out yet: the wires side by side, or the connectors as blocks.
    const some = wires.slice(0, 28);
    svg.setAttribute('viewBox', '0 0 300 170');
    if (some.length) some.forEach((wire, i) => {
      const y = 85 + (i - (some.length - 1) / 2) * Math.min(9, 130 / some.length);
      const end = 85 + ((i * 7) % some.length - (some.length - 1) / 2) * Math.min(9, 130 / some.length);
      svg.append(make('path', { d: `M30 ${y}h70c50 0 50 ${end - y} 100 ${end - y}h70`, stroke: colorOf(wire), 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }));
    });
    else connectors.slice(0, 12).forEach((c, i) => svg.append(make('rect', { x: 45 + (i % 4) * 56, y: 32 + Math.floor(i / 4) * 40, width: 42, height: 26, rx: 3, fill: '#8c99a5' })));
    return svg;
  }
  const at = new Map(layout.nodes.map((n) => [n.id, n]));
  const xs = layout.nodes.map((n) => n.x);
  const ys = layout.nodes.map((n) => n.y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [width, height] = [Math.max(...xs) - left || 1, Math.max(...ys) - top || 1];
  const size = Math.max(width, height * 1.8);
  const lane = size / 330;
  const pad = size * 0.06;
  svg.setAttribute('viewBox', [left - pad, top - pad, width + 2 * pad, height + 2 * pad].join(' '));
  const through = bundles(design);
  for (const s of layout.segments) {
    const [a, b] = [at.get(s.a), at.get(s.b)];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const [nx, ny] = [-(b.y - a.y) / length, (b.x - a.x) / length];
    // The same order everywhere, so a color keeps its side of the bundle.
    const list = through.get(s.id).slice().sort((p, q) => (p.base + p.id < q.base + q.id ? -1 : 1));
    const step = Math.ceil(list.length / MOST) || 1;
    const lanes = list.filter((_, i) => i % step === 0);
    if (!lanes.length) lanes.push({ base: 'GRY' });
    lanes.forEach((wire, i) => {
      const off = (i - (lanes.length - 1) / 2) * lane;
      svg.append(make('line', { x1: a.x + nx * off, y1: a.y + ny * off, x2: b.x + nx * off, y2: b.y + ny * off, stroke: colorOf(wire), 'stroke-width': lane * 1.08, 'stroke-linecap': 'round' }));
    });
  }
  for (const node of layout.nodes) {
    if (node.type !== 'connector') continue;
    const side = lane * (5 + Math.min(9, Math.sqrt(node.pins) * 1.5));
    svg.append(make('rect', { x: node.x - side / 2, y: node.y - side * 0.36, width: side, height: side * 0.72, rx: lane * 1.2, fill: 'light-dark(#20262b, #dfe5ea)' }));
  }
  return svg;
}

;if (globalThis.pageFiles) pageFiles.seen["picture.js"] = "4b67c0a";
