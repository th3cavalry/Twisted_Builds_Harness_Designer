// SPDX-License-Identifier: GPL-3.0-or-later
// A picture of a harness as the Layout view draws it: wire colors, braid, taped joints, connectors.
// `design` is what readDesign() in tbh.js gives.
import * as art from './layoutdraw.js';

const MOST = 16; // wires drawn side by side in one bundle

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

const unit = ([x, y]) => {
  const long = Math.hypot(x, y) || 1;
  return [x / long, y / long];
};

// Bundles and the things on their ends, in drawing units. `near` pulls the parts together, so a small picture
// shows them larger; `dressed` puts braid on every bundle, whatever the design says.
function sceneOf(design, near, dressed) {
  const { layout, connectors, wires } = design;
  if (!layout.segments.length || !wires.length) return loose(wires, connectors);
  const at = new Map(layout.nodes.map((n) => [n.id, { ...n, at: [n.x * near, n.y * near], legs: [] }]));
  const through = bundles(design);
  const turned = art.turned(layout.segments.map((s) => ({ id: s.id, a: s.a, b: s.b, wires: through.get(s.id) })));
  const segments = layout.segments.map((s) => {
    const [a, b] = [at.get(s.a), at.get(s.b)];
    const mid = art.controlOf(a.at, b.at, s.bend);
    // The same order everywhere, so a color keeps its side of the bundle.
    const all = through.get(s.id).slice().sort((p, q) => (p.base + p.id < q.base + q.id ? -1 : 1));
    const step = Math.ceil(all.length / MOST) || 1;
    const some = all.filter((_, i) => i % step === 0);
    if (turned.has(s.id)) some.reverse();
    const width = art.widthFor(all.length);
    a.legs.push({ d: art.directionAt(a.at, mid, b.at, 0), width });
    b.legs.push({ d: art.directionAt(a.at, mid, b.at, 1).map((v) => -v), width });
    const bare = (n) => (n.type === 'connector' ? 13 : n.type === 'branch' ? 0 : 9);
    return { list: art.samples(a.at, mid, b.at, s.bend ? 32 : 12), width, wires: some.length ? some : [{ base: 'GRY' }], xray: 0, bareA: bare(a), bareB: bare(b), sleeve: s.sleeved || (dressed && all.length > 2) ? 'braid' : '' };
  });
  const nodes = [...at.values()].filter((n) => n.legs.length).map((n) => {
    const sum = n.legs.reduce(([x, y], l) => [x + l.d[0], y + l.d[1]], [0, 0]);
    return { ...n, dirs: n.legs, legs: n.legs.length, out: n.type === 'splice' ? n.legs[0].d : unit([-sum[0], -sum[1]]), width: Math.max(...n.legs.map((l) => l.width)) };
  });
  return { segments, nodes };
}

// Nothing laid out yet: the wires in one bundle, or the connectors in a row.
function loose(wires, connectors) {
  const [a, b] = [[0, 0], [170, 0]];
  const some = connectors.slice(0, 6);
  if (!wires.length) return { segments: [], nodes: some.map((n, i) => ({ type: 'connector', at: [(i % 3) * 60, Math.floor(i / 3) * 62], out: [1, 0], pins: n.pins.length, width: 8 })) };
  const width = art.widthFor(wires.length);
  const pins = (n) => n?.pins.length || wires.length;
  return {
    segments: [{ list: art.samples(a, [85, 0], b, 12), width, wires: wires.slice(0, MOST), xray: 0, bareA: 0, bareB: 0 }],
    nodes: [{ type: 'connector', at: a, out: [-1, 0], pins: pins(some[0]), width }, { type: 'connector', at: b, out: [1, 0], pins: pins(some[1]), width }],
  };
}

// `lens`: every bundle is braided, and a round window shows the wires inside, where the pointer is.
export function harnessPicture(design, { near = 0.55, lens = false } = {}) {
  const box = document.createElement('div');
  box.className = 'picture';
  box.setAttribute('role', 'img');
  const canvas = document.createElement('canvas');
  box.append(canvas);
  const scene = sceneOf(design, near, lens);
  if (!scene.nodes.length) {
    box.textContent = 'Nothing drawn yet';
    box.classList.add('blank');
    return box;
  }
  box.setAttribute('aria-label', 'The harness, drawn with its wire colors');
  const ends = scene.nodes.map((n) => n.at);
  const [xs, ys] = [0, 1].map((i) => ends.map((p) => p[i]));
  const [left, right, top, bottom] = [Math.min(...xs) - 45, Math.max(...xs) + 45, Math.min(...ys) - 40, Math.max(...ys) + 40];
  let eye = null; // where the window is, in shares of the picture

  const paint = () => {
    const [w, h, r] = [canvas.clientWidth, canvas.clientHeight, devicePixelRatio || 1];
    if (!w || !h) return;
    canvas.width = w * r;
    canvas.height = h * r;
    const ctx = canvas.getContext('2d');
    const dark = window.theme?.isDark();
    // Small and far away, black braid needs more light to show on a dark page.
    const c = { ...art.palette(dark), ...(dark && { loom: ['#7b8691', '#343b42'], rim: '#59636d', tape: '#262b30', tapeLight: '#59636d' }) };
    const z = Math.min(w / (right - left), h / (bottom - top), 2.2);
    const all = (more) => {
      ctx.save();
      ctx.setTransform(r * z, 0, 0, r * z, (w / 2 - ((left + right) / 2) * z) * r, (h / 2 - ((top + bottom) / 2) * z) * r);
      for (const g of scene.segments) art.drawBundle(ctx, { ...g, ...more }, c, z);
      for (const n of scene.nodes) if (!more || n.type !== 'branch') art.drawNode(ctx, n, c, z);
      ctx.restore();
    };
    all();
    if (!lens || !eye) return;
    const [x, y, size] = [eye[0] * w, eye[1] * h, Math.min(74, w * 0.13)];
    ctx.save();
    ctx.scale(r, r);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, 7);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = getComputedStyle(box).backgroundColor;
    ctx.fillRect(x - size, y - size, 2 * size, 2 * size);
    all({ sleeve: '' });
    ctx.restore();
    ctx.beginPath();
    ctx.arc(x, y, size, 0, 7);
    ctx.strokeStyle = c.blue;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  };
  new ResizeObserver(paint).observe(box);
  addEventListener('themechange', paint);
  if (lens && scene.segments.length) {
    // Once along the harness by itself, then it follows the pointer.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const path = scene.segments.reduce((most, g) => (g.width * g.list.at(-1).along > most.width * most.list.at(-1).along ? g : most)).list;
    const share = (p) => {
      const [w, h] = [canvas.clientWidth, canvas.clientHeight];
      const z = Math.min(w / (right - left), h / (bottom - top), 2.2);
      return [0.5 + ((p[0] - (left + right) / 2) * z) / w, 0.5 + ((p[1] - (top + bottom) / 2) * z) / h];
    };
    let [begun, taken] = [0, false];
    const step = (now) => {
      if (taken) return;
      begun ||= now;
      const t = still ? 1 : Math.min(1, (now - begun) / 1800);
      eye = share(path[Math.round((1 - (1 - t) ** 3) * (path.length - 1) * 0.6)].p);
      paint();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    canvas.onpointermove = (event) => {
      taken = true;
      const b = canvas.getBoundingClientRect();
      eye = [(event.clientX - b.left) / b.width, (event.clientY - b.top) / b.height];
      requestAnimationFrame(paint);
    };
  }
  return box;
}
