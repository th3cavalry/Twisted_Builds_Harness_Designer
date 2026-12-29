// SPDX-License-Identifier: GPL-3.0-or-later
// The layout: the harness as it lies on the board. Drawn here, changed by the engine (WebLayout.cpp).
import { el, icon, say, lengthText } from './kit.js';
import * as art from './layoutdraw.js';

const GRID = 10;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const plus = (p, q, k = 1) => [p[0] + k * q[0], p[1] + k * q[1]];
const gap = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const unit = (v) => {
  const l = Math.hypot(...v);
  return l > 1e-6 ? [v[0] / l, v[1] / l] : [1, 0];
};
const EMPTY = { wires: [], nodes: [], segments: [], accessories: [], notes: [], unplaced: [], show: {}, picked: { nodes: [], segments: [], accessories: [], notes: [] }, units: 'in' };
const KINDS = ['nodes', 'segments', 'accessories', 'notes'];

export const TOOLS = [
  { id: 'select', text: 'Select', keys: 'V' }, { id: 'branch', text: 'Branch', keys: 'B', title: 'Draw a branch: drag from one end to the other' }, { line: true },
  { id: 'point', text: 'Point', keys: 'P', title: 'Add a point where branches meet' }, { id: 'label', text: 'Label', keys: 'L', title: 'Put a label on a branch' },
  { id: 'tie', text: 'Zip tie', keys: 'T', title: 'Put a zip tie on a branch' }, { id: 'note', text: 'Note', keys: 'N', title: 'Write a note on the drawing' }, { line: true },
  { id: 'fit', text: 'Zoom to fit', keys: 'F' },
];
const HINTS = {
  branch: 'Drag from a connector or point to where the branch ends', point: 'Tap where branches will meet', label: 'Tap a branch where the label goes',
  tie: 'Tap a branch where the tie goes', note: 'Tap where the note goes',
};

export function startLayout(box, engine, { changed }) {
  const canvas = el('canvas', { tabindex: 0, 'aria-label': 'Layout drawing. Use the bracket keys to step through its parts.' });
  const tray = el('section.tray', { 'aria-label': 'Not in the layout yet' });
  const hint = el('p.hint', { role: 'status' });
  const empty = el('div.empty');
  const live = el('p.unseen', { role: 'status' });
  box.append(canvas, tray, hint, empty, live);
  const ctx = canvas.getContext('2d');

  let data = EMPTY;
  let open = false;
  let mode = 'select';
  const cam = { x: 0, y: 0, z: 1 };
  let goal = null; // where the camera is going
  let size = [1, 1];
  let fitted = false; // the person has not moved the view yet
  let placed = new Map(); // node or note id -> where it is drawn now
  let shade = new Map(); // id -> how solid it is drawn now
  let held = null; // positions while something is dragged
  let act = null; // what the pointer is doing
  let hover = null;
  let drawFrom = null; // the branch tool's first end
  let pointer = null; // drawing position of the pointer
  let asked = 0;
  let c = art.palette(theme.isDark());

  // ---- positions ----
  const toScreen = (p) => [(p[0] - cam.x) * cam.z + size[0] / 2, (p[1] - cam.y) * cam.z + size[1] / 2];
  const toDrawing = (p) => [(p[0] - size[0] / 2) / cam.z + cam.x, (p[1] - size[1] / 2) / cam.z + cam.y];
  const spot = (event) => {
    const r = canvas.getBoundingClientRect();
    return [event.clientX - r.left, event.clientY - r.top];
  };
  const snap = (p) => p.map((v) => Math.round(v / GRID) * GRID);
  const byId = (kind) => new Map(data[kind].map((x) => [x.id, x]));
  let nodes = new Map();
  let segments = new Map();
  const picked = (kind, id) => data.picked[kind].includes(id);
  const chosen = () => KINDS.flatMap((kind) => data.picked[kind].map((id) => ({ kind, id })));

  // What is drawn, worked out from the data and the positions of the moment.
  let scene = { segments: [], nodes: [], accessories: [], notes: [] };
  function build() {
    const at = (id) => held?.get(id) || placed.get(id) || nodes.get(id)?.at || [0, 0];
    const hidden = (x) => x.factory && !data.show.factory;
    const legs = new Map(data.nodes.map((n) => [n.id, []]));
    const segs = data.segments.filter((g) => !hidden(g) && nodes.has(g.a) && nodes.has(g.b)).map((g) => {
      const [a, b] = [at(g.a), at(g.b)];
      const bend = act?.kind === 'bend' && act.id === g.id ? act.bend : g.bend;
      const mid = art.controlOf(a, b, bend);
      const width = art.widthFor(g.wires.length);
      const list = art.samples(a, mid, b, bend ? 32 : 12);
      legs.get(g.a).push({ d: art.directionAt(a, mid, b, 0), width });
      legs.get(g.b).push({ d: art.directionAt(a, mid, b, 1).map((v) => -v), width });
      const end = (id) => (nodes.get(id).type === 'connector' ? 13 : nodes.get(id).type === 'branch' ? 0 : 9);
      return { ...g, from: a, to: b, mid, list, width, wires: g.wires.map((i) => data.wires[i]), covers: data.cables, bareA: end(g.a), bareB: end(g.b), chosen: picked('segments', g.id), hover: hover?.id === g.id };
    });
    const list = data.nodes.filter((n) => !hidden(n)).map((n) => {
      const mine = legs.get(n.id);
      const sum = mine.reduce((s, l) => plus(s, l.d), [0, 0]);
      let out = mine.length ? unit([-sum[0], -sum[1]]) : [1, 0];
      if (n.type === 'splice' && mine.length) out = mine[0].d;
      else if (mine.length > 1 && Math.hypot(...sum) < 0.1) out = [-mine[0].d[1], mine[0].d[0]];
      return { ...n, at: at(n.id), out, legs: mine.length, dirs: mine, width: Math.max(0, ...mine.map((l) => l.width)), chosen: picked('nodes', n.id), hover: hover?.id === n.id };
    });
    const bySeg = new Map(segs.map((g) => [g.id, g]));
    const extras = data.accessories.filter((a) => bySeg.has(a.segment)).map((a) => {
      const g = bySeg.get(a.segment);
      const t = act?.kind === 'slide' && act.id === a.id ? act.along : a.along;
      return { ...a, along: t, width: g.width + (g.sleeve ? 3.4 : 0), at: art.pointAt(g.from, g.mid, g.to, t), d: art.directionAt(g.from, g.mid, g.to, t), dim: g.dim, chosen: picked('accessories', a.id), hover: hover?.id === a.id };
    });
    const notes = data.notes.map((n) => ({ ...n, at: at(n.id), chosen: picked('notes', n.id), hover: hover?.id === n.id }));
    scene = { segments: segs, nodes: list, accessories: extras, notes };
  }

  // ---- drawing ----
  let waiting = 0;
  const draw = () => {
    if (!waiting && open) waiting = requestAnimationFrame(frame);
  };
  let lastFrame = 0;
  function frame(now) {
    waiting = 0;
    const dt = Math.min(50, now - lastFrame || 16);
    lastFrame = now;
    const ease = still.matches ? 1 : 1 - Math.exp(-dt / 55);
    let moving = false;
    if (goal) {
      for (const k of ['x', 'y', 'z']) cam[k] += (goal[k] - cam[k]) * ease;
      if (Math.abs(goal.z / cam.z - 1) < 0.002 && Math.hypot(goal.x - cam.x, goal.y - cam.y) * cam.z < 0.4) {
        Object.assign(cam, goal);
        goal = null;
      } else moving = true;
    }
    // Things glide to where the engine says they are, after an undo for example.
    for (const item of [...data.nodes, ...data.notes]) {
      const was = placed.get(item.id);
      if (!was) placed.set(item.id, item.at);
      else if (gap(was, item.at) < 0.2) placed.set(item.id, item.at);
      else {
        placed.set(item.id, plus(was, plus(item.at, was, -1), ease));
        moving = true;
      }
    }
    const solid = (id, dim, factory) => {
      const target = (dim ? 0.2 : 1) * (factory ? 0.5 : 1);
      const was = shade.get(id) ?? target;
      const next = Math.abs(was - target) < 0.01 ? target : was + (target - was) * ease;
      shade.set(id, next);
      moving ||= next !== target;
      return next;
    };
    build();
    const ratio = devicePixelRatio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = c.sheet;
    ctx.fillRect(0, 0, ...size);
    dots();
    ctx.translate(size[0] / 2, size[1] / 2);
    ctx.scale(cam.z, cam.z);
    ctx.translate(-cam.x, -cam.y);
    // With something chosen, sleeving turns to glass where its wires run.
    const looking = data.wires.some((w) => w.dim);
    for (const g of scene.segments) {
      ctx.globalAlpha = solid(g.id, g.dim, g.factory);
      const was = shade.get(`x${g.id}`) ?? 0;
      const want = looking && !g.dim ? 1 : 0;
      const xray = Math.abs(was - want) < 0.01 ? want : was + (want - was) * ease;
      shade.set(`x${g.id}`, xray);
      moving ||= xray !== want;
      art.drawBundle(ctx, { ...g, xray }, c, cam.z, data.show.single);
    }
    if (act?.kind === 'branch') preview();
    for (const n of scene.nodes.filter((x) => x.type === 'branch')) {
      ctx.globalAlpha = solid(n.id, n.dim, n.factory);
      art.drawNode(ctx, n, c, cam.z);
    }
    for (const a of scene.accessories) {
      ctx.globalAlpha = solid(a.id, a.dim);
      (a.kind === 'tie' ? art.drawTie : art.drawWrap)(ctx, a.at, a.d, a.width, c, a.chosen, a.hover);
    }
    for (const n of scene.nodes.filter((x) => x.type !== 'branch')) {
      ctx.globalAlpha = solid(n.id, n.dim, n.factory);
      art.drawNode(ctx, n, c, cam.z);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    texts();
    handles();
    if (moving) draw();
  }
  function dots() {
    let step = cam.z > 2.4 ? GRID : GRID * 2;
    while (step * cam.z < 16) step *= 2;
    const [left, top] = toDrawing([0, 0]);
    ctx.fillStyle = c.dots;
    for (let x = Math.floor(left / step) * step; ; x += step) {
      const [sx] = toScreen([x, 0]);
      if (sx > size[0]) break;
      for (let y = Math.floor(top / step) * step; ; y += step) {
        const sy = toScreen([0, y])[1];
        if (sy > size[1]) break;
        ctx.fillRect(sx - 0.75, sy - 0.75, 1.5, 1.5);
      }
    }
  }
  function preview() {
    ctx.beginPath();
    ctx.moveTo(...act.start);
    ctx.lineTo(...act.end);
    ctx.strokeStyle = c.blue;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.65;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Text in screen size. Kept off other text: what matters most is written first.
  let captions = [];
  function texts() {
    const taken = [];
    captions = [];
    // Text goes beside a bundle if there is room, over it if not.
    const wires = scene.segments.map((g) => ({ r: (g.width / 2) * cam.z + 2, points: g.list.map((s) => toScreen(s.p)) }));
    const crosses = (r) => wires.some(({ r: w, points }) => points.some((a, i) => {
      const b = points[i + 1];
      if (!b) return false;
      for (let t = 0, n = Math.ceil(gap(a, b) / 9); t <= n; t++) {
        const [x, y] = [a[0] + ((b[0] - a[0]) * t) / (n || 1), a[1] + ((b[1] - a[1]) * t) / (n || 1)];
        if (x > r[0] - w && x < r[0] + r[2] + w && y > r[1] - w && y < r[1] + r[3] + w) return true;
      }
      return false;
    }));
    const pick = (spots, rect, clean = false) => {
      const open2 = spots.filter((s) => free(rect(s)));
      return open2.find((s) => !crosses(rect(s))) || (clean ? null : open2[0]);
    };
    const free = (r) => taken.every((t) => r[0] + r[2] < t[0] || t[0] + t[2] < r[0] || r[1] + r[3] < t[1] || t[1] + t[3] < r[1]);
    const measure = (text, font) => {
      ctx.font = font;
      return ctx.measureText(text).width;
    };
    const write = (text, x, y, font, color) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y);
    };
    for (const n of scene.notes) taken.push(note(n));
    const small = cam.z < 0.45;
    // Connectors keep clear of text too.
    for (const n of scene.nodes) {
      const [x, y] = toScreen(n.at);
      const { half, long } = art.nodeSize(n);
      const r = n.type === 'connector' ? Math.max(half, long / 2) + 4 : half;
      const mid = n.type === 'connector' ? plus([x, y], n.out, (long / 2) * cam.z) : [x, y];
      n.box = [mid[0] - r * cam.z, mid[1] - r * cam.z, 2 * r * cam.z, 2 * r * cam.z];
      if (n.type !== 'branch') taken.push(n.box);
    }
    const first = (n) => (n.chosen || n.hover ? 2 : n.type === 'connector' ? 1 : 0);
    const names = scene.nodes.filter((n) => n.type !== 'branch' && n.label).sort((a, b) => first(b) - first(a));
    for (const n of names) {
      const font = `600 ${small ? 12 : 13.5}px Barlow`;
      const under = small ? '' : n.sub || '';
      const wide = Math.max(measure(n.label, font), under ? measure(under, '400 12px Barlow') : 0);
      const tall = under ? 31 : 16;
      const { half, long } = art.nodeSize(n);
      const [x, y] = toScreen(n.at);
      const side = Math.abs(n.out[0]) > 0.5;
      const spots = n.type === 'connector'
        ? [n.out[0] > 0.5 ? [x + (long * n.out[0]) * cam.z + 9, y + n.out[1] * long * cam.z - tall / 2] : n.out[0] < -0.5 ? [x + long * n.out[0] * cam.z - 9 - wide, y + n.out[1] * long * cam.z - tall / 2]
          : [x - wide / 2, n.out[1] > 0 ? y + long * cam.z + 8 : y - long * cam.z - 8 - tall]]
        : [];
      const far = (side && n.type !== 'connector' ? half : Math.max(half, 10)) * cam.z + 8;
      const near = far * 0.75;
      spots.push([x - wide / 2, y - far - tall], [x - wide / 2, y + far], [x + far + 6, y - tall / 2], [x - far - 6 - wide, y - tall / 2],
        [x + near, y - near - tall], [x + near, y + near], [x - near - wide, y - near - tall], [x - near - wide, y + near]);
      const p = pick(spots, (s) => [s[0], s[1], wide, tall], small && n.type !== 'connector') || ((n.chosen || n.hover) && spots[0]);
      if (!p) continue;
      taken.push([p[0] - 3, p[1] - 1, wide + 6, tall + 2]);
      ctx.globalAlpha = Math.max(0.35, shade.get(n.id) ?? 1);
      halo(n.label, p[0], p[1] + 8, font);
      write(n.label, p[0], p[1] + 8, font, c.ink);
      if (under) {
        halo(under, p[0], p[1] + 23, '400 12px Barlow');
        write(under, p[0], p[1] + 23, '400 12px Barlow', c.quiet);
        if (n.measure) captions.push({ rect: [p[0], p[1] + 15, wide, 16], kind: 'nodes', id: n.id, does: 'distance' });
      }
    }
    for (const a of scene.accessories.filter((x) => x.kind === 'label' && x.text && (!small || x.chosen))) {
      const font = '500 12px Barlow';
      const wide = measure(a.text, font);
      const [x, y] = toScreen(a.at);
      const away = (a.width / 2 + 6) * cam.z + 9;
      const n = Math.abs(a.d[0]) > 0.5 ? [0, 1] : [1, 0];
      const p = [[x + n[0] * away - (n[0] ? 0 : wide / 2), y + n[1] * away - 9], [x - n[0] * (away + wide) - (n[0] ? 0 : wide / 2), y - n[1] * away - 9]].find((s) => free([s[0] - 6, s[1], wide + 12, 18]));
      if (!p) continue;
      taken.push([p[0] - 6, p[1], wide + 12, 18]);
      pill([p[0] - 6, p[1], wide + 12, 18], 3, '#fdfdfb', '#0003');
      write(a.text, p[0], p[1] + 9.5, font, '#20262b');
    }
    // Lengths: missing ones first, since they are what is left to do.
    const rank = (g) => (g.chosen || g.hover ? 0 : g.length ? 2 : 1);
    for (const g of [...scene.segments].sort((a, b) => rank(a) - rank(b) || b.width - a.width)) {
      const must = rank(g) === 0;
      if (small && !must) continue;
      const [a, b] = [toScreen(g.from), toScreen(g.to)];
      const roomy = gap(a, b) > 150;
      const main = g.length ? `${g.length}${/[a-z"]$/i.test(g.length) ? '' : ` ${data.units}`}` : 'Set length';
      const extra = [g.label, must || roomy ? g.size : '', data.show.across && (must || roomy) && g.across ? `\u2300 ${g.across}` : ''].filter(Boolean).join('  ');
      const fontA = '600 12.5px Barlow';
      const wa = measure(main, fontA);
      const wb = extra ? measure(extra, '400 12px Barlow') + 9 : 0;
      const w = wa + wb + 16;
      const middle = toScreen(art.pointAt(g.from, g.mid, g.to, 0.5));
      const d = art.directionAt(g.from, g.mid, g.to, 0.5);
      const n = [-d[1], d[0]];
      const away = (g.width / 2 + 3) * cam.z + 15 + Math.abs(n[0]) * (w / 2 - 8);
      const spots = [1, -1].flatMap((s) => [0, 0.16, -0.16].map((t) => {
        const m = t ? toScreen(art.pointAt(g.from, g.mid, g.to, 0.5 + t)) : middle;
        const up = n[1] > 0 || (Math.abs(n[1]) < 0.01 && n[0] > 0) ? -s : s;
        return [m[0] + n[0] * away * up - w / 2, m[1] + n[1] * away * up - 11];
      }));
      const p = pick(spots, (s) => [s[0], s[1], w, 22]) || (must && spots[0]);
      if (!p) continue;
      const r = [p[0], p[1], w, 22];
      taken.push(r);
      ctx.globalAlpha = Math.max(0.35, shade.get(g.id) ?? 1);
      pill(r, 11, g.length ? c.pill : c.warnPill, g.length ? c.dots : 'transparent');
      write(main, p[0] + 8, p[1] + 11.5, fontA, g.length ? c.ink : c.warn);
      if (extra) write(extra, p[0] + 17 + wa, p[1] + 11.5, '400 12px Barlow', c.quiet);
      captions.push({ rect: r, kind: 'segments', id: g.id, does: 'length' });
    }
    ctx.globalAlpha = 1;
  }
  function halo(text, x, y, font) {
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = c.sheet;
    ctx.strokeText(text, x, y);
  }
  function pill([x, y, w, h], r, fill, edge) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = edge;
    ctx.stroke();
  }
  function note(n) {
    const [x, y] = toScreen(n.at);
    const font = '400 13px Barlow';
    ctx.font = font;
    const lines = n.text.split('\n').flatMap((paragraph) => {
      const out = [''];
      for (const word of paragraph.split(' ')) {
        const next = out.at(-1) ? `${out.at(-1)} ${word}` : word;
        if (ctx.measureText(next).width > 210 && out.at(-1)) out.push(word);
        else out[out.length - 1] = next;
      }
      return out;
    });
    const left = n.flag ? 27 : 0;
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20 + left;
    const h = lines.length * 17 + 14;
    if (n.chosen || n.hover) pill([x - 3, y - 3, w + 6, h + 6], 9, n.chosen ? c.glow : c.dots, 'transparent');
    pill([x, y, w, h], 6, c.note, 'transparent');
    if (n.flag) {
      ctx.beginPath();
      ctx.arc(x + 17, y + h / 2, 10, 0, 7);
      ctx.fillStyle = c.noteInk;
      ctx.fill();
      ctx.fillStyle = c.note;
      ctx.font = '600 12.5px Barlow';
      ctx.textAlign = 'center';
      ctx.fillText(n.flag, x + 17, y + h / 2 + 0.5);
      ctx.textAlign = 'left';
      ctx.font = font;
    }
    ctx.fillStyle = c.noteInk;
    ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, x + 10 + left, y + 16 + i * 17));
    n.rect = [x, y, w, h];
    return n.rect;
  }

  // Grips on what is chosen: a plus that pulls out a branch, a dot that curves one.
  let grips = [];
  function handles() {
    grips = [];
    const all = chosen();
    const circle = (p, r, fill, edge) => {
      ctx.beginPath();
      ctx.arc(...p, r, 0, 7);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = edge;
      ctx.stroke();
    };
    if (mode === 'select' && all.length === 1 && !act) {
      const n = scene.nodes.find((x) => x.id === all[0].id);
      const g = scene.segments.find((x) => x.id === all[0].id);
      if (n) {
        // On the side with the most room between the branches.
        const mine = scene.segments.flatMap((s) => (s.a === n.id ? [art.directionAt(s.from, s.mid, s.to, 0)] : s.b === n.id ? [art.directionAt(s.from, s.mid, s.to, 1).map((v) => -v)] : []));
        const inward = [-n.out[0], -n.out[1]];
        let way = n.type === 'connector' ? (mine.length ? [-n.out[1], n.out[0]] : inward) : [0, 1];
        if (mine.length && n.type !== 'connector') {
          let best = -1;
          for (let a = 0; a < 16; a++) {
            const v = [Math.cos((a * Math.PI) / 8), Math.sin((a * Math.PI) / 8)];
            const room = Math.min(...mine.map((m) => 1 - (m[0] * v[0] + m[1] * v[1])));
            if (room > best + 1e-6) [best, way] = [room, v];
          }
        }
        const { half } = art.nodeSize(n);
        const p = plus(toScreen(n.at), way, (half + 4) * cam.z + 20);
        ctx.beginPath();
        ctx.moveTo(...plus(toScreen(n.at), way, (half + 2) * cam.z));
        ctx.lineTo(...p);
        ctx.strokeStyle = c.blue;
        ctx.lineWidth = 2;
        ctx.stroke();
        circle(p, 11, c.blue, c.sheet);
        ctx.beginPath();
        ctx.moveTo(p[0] - 5, p[1]);
        ctx.lineTo(p[0] + 5, p[1]);
        ctx.moveTo(p[0], p[1] - 5);
        ctx.lineTo(p[0], p[1] + 5);
        ctx.strokeStyle = c.sheet;
        ctx.stroke();
        grips.push({ p, does: 'branch', id: n.id });
      } else if (g) {
        const p = toScreen(art.pointAt(g.from, g.mid, g.to, 0.5));
        circle(p, 7, c.sheet, c.blue);
        grips.push({ p, does: 'bend', id: g.id });
      }
    }
    const target = act?.target;
    if (target?.node) {
      const n = scene.nodes.find((x) => x.id === target.node);
      if (n) {
        ctx.beginPath();
        ctx.arc(...toScreen(n.type === 'connector' ? plus(n.at, n.out, 10) : n.at), (art.nodeSize(n).half + 9) * cam.z + 4, 0, 7);
        ctx.strokeStyle = c.blue;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    } else if (target?.segment) {
      circle(toScreen(target.at), 8, c.sheet, c.blue);
    }
    if (drawFrom && !act) {
      const n = scene.nodes.find((x) => x.id === drawFrom);
      if (n && pointer) {
        ctx.beginPath();
        ctx.moveTo(...toScreen(n.at));
        ctx.lineTo(...toScreen(pointer));
        ctx.setLineDash([5, 6]);
        ctx.strokeStyle = c.blue;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    for (const guide of act?.guides || []) {
      ctx.beginPath();
      ctx.moveTo(...toScreen(guide[0]));
      ctx.lineTo(...toScreen(guide[1]));
      ctx.strokeStyle = c.blue;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (act?.kind === 'box') {
      const [x, y] = [Math.min(act.from[0], act.to[0]), Math.min(act.from[1], act.to[1])];
      ctx.fillStyle = theme.isDark() ? '#7aa7f722' : '#1f5fd614';
      ctx.strokeStyle = c.blue;
      ctx.lineWidth = 1;
      ctx.fillRect(x, y, Math.abs(act.to[0] - act.from[0]), Math.abs(act.to[1] - act.from[1]));
      ctx.strokeRect(x + 0.5, y + 0.5, Math.abs(act.to[0] - act.from[0]), Math.abs(act.to[1] - act.from[1]));
    }
  }

  // ---- what is under the pointer ----
  const inside = (r, p, more = 0) => p[0] >= r[0] - more && p[0] <= r[0] + r[2] + more && p[1] >= r[1] - more && p[1] <= r[1] + r[3] + more;
  function nodeUnder(p, touch, skip = []) {
    const q = toDrawing(p);
    const slack = (touch ? 13 : 4) / cam.z;
    let best = null;
    for (const n of scene.nodes) {
      if (skip.includes(n.id)) continue;
      const { half, long } = art.nodeSize(n);
      const v = plus(q, n.at, -1);
      const [along, across] = [v[0] * n.out[0] + v[1] * n.out[1], -v[0] * n.out[1] + v[1] * n.out[0]];
      const span = n.type === 'connector' ? [-4, long] : n.type === 'splice' ? [-long / 2, long / 2] : n.type === 'branch' ? [-half, half] : [-5, long];
      const off = Math.hypot(Math.max(span[0] - along, 0, along - span[1]), Math.max(Math.abs(across) - half, 0));
      if (off <= slack && (!best || off < best.off)) best = { off, n };
    }
    return best?.n || null;
  }
  function segmentUnder(p, touch, skip = []) {
    const q = toDrawing(p);
    let best = null;
    for (const g of scene.segments) {
      if (skip.includes(g.id)) continue;
      const near = art.nearest(g.list, q);
      const off = near.away - g.width / 2;
      if (off <= (touch ? 14 : 5) / cam.z && (!best || off < best.off)) best = { off, g, t: near.t };
    }
    return best;
  }
  function under(p, touch = false) {
    const grip = grips.find((h) => gap(h.p, p) < (touch ? 24 : 14));
    if (grip) return { grip };
    const caption = captions.find((k) => inside(k.rect, p, touch ? 5 : 0));
    if (caption) return { ...caption, caption: true };
    const n = nodeUnder(p, touch);
    if (n && n.type !== 'branch') return { kind: 'nodes', id: n.id, n };
    const q = toDrawing(p);
    const extra = scene.accessories.find((a) => gap(a.at, q) < Math.max(a.width / 2 + 5, (touch ? 18 : 8) / cam.z));
    if (extra) return { kind: 'accessories', id: extra.id, a: extra };
    if (n) return { kind: 'nodes', id: n.id, n };
    const text = scene.notes.findLast((x) => inside(x.rect || [0, 0, -1, -1], p));
    if (text) return { kind: 'notes', id: text.id };
    const g = segmentUnder(p, touch);
    return g ? { kind: 'segments', id: g.g.id, t: g.t } : null;
  }

  // ---- changes ----
  const send = async (change) => {
    const reply = await engine.ask({ ...change, op: `layout.${change.op}` });
    update();
    if (reply?.length) typeLength(reply.length);
    if (reply?.distance) typeDistance(reply.distance);
    return reply;
  };
  const select = (list) => {
    const change = { op: 'select' };
    for (const kind of KINDS) change[kind] = list.filter((x) => x.kind === kind).map((x) => x.id);
    return send(change);
  };
  const setMode = (next) => {
    if (next === 'fit') return fit();
    mode = next;
    drawFrom = null;
    hint.textContent = HINTS[mode] || '';
    canvas.classList.toggle('placing', mode !== 'select');
    changed();
    draw();
  };

  // ---- typing on the drawing ----
  let typing = null;
  function type({ at, value, unitText, label, area, done, next }) {
    typing?.close(true);
    const input = el(area ? 'textarea' : 'input', { 'aria-label': label, inputmode: unitText ? 'text' : null, rows: area ? 3 : null });
    input.value = value;
    const node = el(area ? 'div.typing.area' : 'div.typing', {}, unitText ? el('small', {}, label) : null, input, unitText ? el('span', {}, unitText) : null);
    const put = () => {
      const [x, y] = toScreen(at());
      node.style.left = `${Math.max(80, Math.min(size[0] - 80, x))}px`;
      node.style.top = `${Math.max(40, Math.min(size[1] - 60, y))}px`;
    };
    const close = async (keep, follow) => {
      if (typing?.node !== node) return;
      typing = null;
      node.remove();
      canvas.focus({ preventScroll: true });
      if (keep && input.value.trim() !== value.trim()) await done(input.value);
      if (follow) next?.();
    };
    input.onkeydown = (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') close(false);
      else if ((event.key === 'Enter' && !(area && event.shiftKey)) || (event.key === 'Tab' && next)) {
        event.preventDefault();
        close(true, event.key === 'Tab');
      }
    };
    input.onblur = () => close(true);
    typing = { node, close, put };
    box.append(node);
    put();
    input.focus();
    input.select();
  }
  function typeLength(id) {
    const g = segments.get(id);
    if (!g) return;
    type({
      at: () => {
        const s = scene.segments.find((x) => x.id === id);
        return s ? art.pointAt(s.from, s.mid, s.to, 0.5) : [cam.x, cam.y];
      },
      value: lengthText(g.mm || undefined, data.units), unitText: data.units, label: 'Length', done: (text) => send({ op: 'length', id, text }),
      // Tab goes on to the next branch without a length.
      next: () => {
        const open2 = data.segments.filter((s) => !s.mm && s.id !== id);
        if (!open2.length) return;
        select([{ kind: 'segments', id: open2[0].id }]);
        typeLength(open2[0].id);
      },
    });
  }
  function typeDistance(id) {
    const n = nodes.get(id);
    if (!n?.measure) return;
    type({ at: () => scene.nodes.find((x) => x.id === id)?.at || n.at, value: lengthText(n.measure.mm || undefined, data.units), unitText: data.units, label: `Distance from ${n.measure.from}`, done: (text) => send({ op: 'distance', id, text }) });
  }
  function typeNote(id, at) {
    const n = data.notes.find((x) => x.id === id);
    type({ at: () => n?.at || at, value: n?.text || '', label: 'Note', area: true, done: (text) => send({ op: 'note', id: id || '', at, text }) });
  }
  function typeLabel(id) {
    const a = data.accessories.find((x) => x.id === id);
    if (a) type({ at: () => scene.accessories.find((x) => x.id === id)?.at || [cam.x, cam.y], value: a.text, label: 'Label text', done: async (text) => {
      await engine.change({ op: 'set', kind: 'accessory', ids: [id], set: { text } });
      update();
    } });
  }
  const openItem = (hit) => {
    if (!hit) return;
    if (hit.kind === 'segments') typeLength(hit.id);
    else if (hit.kind === 'notes') typeNote(hit.id);
    else if (hit.kind === 'accessories' && data.accessories.find((a) => a.id === hit.id)?.kind === 'label') typeLabel(hit.id);
    else if (hit.kind === 'nodes') typeDistance(hit.id);
  };
  const addExtra = async (segment, along, kind) => {
    const reply = await send({ op: 'accessory', segment, along, kind });
    if (kind === 'label' && reply?.added) typeLabel(reply.added);
  };

  // ---- pointer ----
  const fingers = new Map();
  let pinch = null;
  let space = false;
  let pressTimer = 0;
  let lastTap = { time: 0 };
  const moveCamera = () => {
    goal = null;
    fitted = false;
  };
  function zoomAt(p, factor, smooth = false) {
    const from = goal || cam;
    const z = Math.max(0.08, Math.min(8, from.z * factor));
    const q = [(p[0] - size[0] / 2) / from.z + from.x, (p[1] - size[1] / 2) / from.z + from.y];
    const next = { z, x: q[0] - (p[0] - size[0] / 2) / z, y: q[1] - (p[1] - size[1] / 2) / z };
    fitted = false;
    if (smooth && !still.matches) goal = next;
    else {
      goal = null;
      Object.assign(cam, next);
    }
    draw();
  }
  function placeWith(p, touch) {
    const q = toDrawing(p);
    const g = segmentUnder(p, touch);
    if (mode === 'point') send({ op: 'point', at: snap(q), segment: g?.g.id });
    else if (mode === 'note') typeNote('', snap(q));
    else if (!g) return say('Tap on a branch to put it there.');
    else addExtra(g.g.id, g.t, mode);
    setMode('select');
  }
  // Where a branch being drawn would end.
  function endOf(p, from, touch) {
    const n = nodeUnder(p, true, [from]);
    if (n) return { end: n.at, target: { node: n.id } };
    const g = segmentUnder(p, touch);
    if (g && g.g.a !== from && g.g.b !== from) {
      const at = art.pointAt(g.g.from, g.g.mid, g.g.to, g.t);
      return { end: at, target: { segment: g.g.id, at } };
    }
    return { end: snap(toDrawing(p)), target: null };
  }
  const finishBranch = (from, { end, target }) => send({ op: 'branch', from, to: target?.node, segment: target?.segment, at: end });

  canvas.onpointerdown = (event) => {
    const p = spot(event);
    const touch = event.pointerType === 'touch';
    typing?.close(true);
    menu(null);
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    if (touch) {
      fingers.set(event.pointerId, p);
      if (fingers.size === 2) {
        clearTimeout(pressTimer);
        held = null;
        act = null;
        pinch = [...fingers.values()];
        moveCamera();
        return draw();
      }
      if (fingers.size > 2) return;
    }
    if (event.button === 1 || (event.button === 0 && space)) {
      event.preventDefault();
      moveCamera();
      act = { kind: 'pan', from: p, cam: { ...cam } };
      return;
    }
    if (event.button) return;
    const hit = under(p, touch);
    const start = { p, touch, hit, moved: false, shift: event.shiftKey || event.ctrlKey || event.metaKey };
    if (mode === 'branch' && !hit?.grip) {
      const n = nodeUnder(p, true);
      if (n && !drawFrom) act = { ...start, kind: 'branch', from: n.id, start: n.at, end: n.at };
      else act = { ...start, kind: 'tap' };
      return;
    }
    if (mode !== 'select') {
      act = { ...start, kind: 'tap' };
      return;
    }
    if (hit?.grip) {
      const n = scene.nodes.find((x) => x.id === hit.grip.id);
      act = hit.grip.does === 'branch' ? { ...start, kind: 'branch', from: n.id, start: n.at, end: toDrawing(p), grip: true } : { ...start, kind: 'bend', id: hit.grip.id, bend: segments.get(hit.grip.id).bend };
      return draw();
    }
    act = { ...start, kind: 'press' };
    if (touch) pressTimer = setTimeout(() => {
      if (act?.kind !== 'press' || act.moved) return;
      act = null;
      navigator.vibrate?.(8);
      openMenu(p, hit);
    }, 480);
  };

  canvas.onpointermove = (event) => {
    const p = spot(event);
    const touch = event.pointerType === 'touch';
    pointer = toDrawing(p);
    if (fingers.has(event.pointerId)) fingers.set(event.pointerId, p);
    if (pinch) {
      const now = [...fingers.values()];
      if (now.length < 2) return;
      const middle = (l) => [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2];
      const [was, is] = [middle(pinch), middle(now)];
      zoomAt(was, gap(...now) / (gap(...pinch) || 1));
      cam.x -= (is[0] - was[0]) / cam.z;
      cam.y -= (is[1] - was[1]) / cam.z;
      pinch = now;
      return draw();
    }
    if (!act) {
      if (touch) return;
      const hit = under(p);
      const next = hit?.grip ? null : hit;
      if (next?.id !== hover?.id) {
        hover = next;
        draw();
      }
      canvas.style.cursor = hit?.grip ? (hit.grip.does === 'bend' ? 'move' : 'crosshair') : hit?.caption ? 'text' : hit && mode === 'select' ? 'pointer' : '';
      if (drawFrom) draw();
      return;
    }
    if (!act.moved && act.p && gap(act.p, p) < (touch ? 9 : 4)) return;
    if (!act.moved) {
      act.moved = true;
      clearTimeout(pressTimer);
      if (act.kind === 'press') begin(act, touch);
      if (act.kind === 'tap') act = { kind: 'pan', from: act.p, cam: { ...cam }, moved: true };
    }
    const q = toDrawing(p);
    if (act.kind === 'pan') {
      moveCamera();
      cam.x = act.cam.x - (p[0] - act.from[0]) / cam.z;
      cam.y = act.cam.y - (p[1] - act.from[1]) / cam.z;
    } else if (act.kind === 'box') act.to = p;
    else if (act.kind === 'drag') drag(p, q, event);
    else if (act.kind === 'branch') Object.assign(act, endOf(p, act.from, touch));
    else if (act.kind === 'slide') act.along = art.nearest(scene.segments.find((g) => g.id === act.segment).list, q).t;
    else if (act.kind === 'bend') {
      // The curve goes through the pointer halfway; close to straight is straight.
      const g = scene.segments.find((x) => x.id === act.id);
      const [a, b] = [g.from, g.to];
      const d = plus(b, a, -1);
      const far = d[0] ** 2 + d[1] ** 2;
      const v = [0, 1].map((i) => 2 * q[i] - (a[i] + b[i]) / 2 - a[i]);
      act.through = q;
      act.bend = far < 1 || gap(q, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) < 4 ? null : [(v[0] * d[0] + v[1] * d[1]) / far, (-v[0] * d[1] + v[1] * d[0]) / far];
    }
    draw();
  };
  function begin(from, touch) {
    const { hit, p } = from;
    const can = hit && (hit.kind === 'nodes' || hit.kind === 'notes');
    if (hit?.kind === 'accessories') {
      const a = data.accessories.find((x) => x.id === hit.id);
      act = { ...from, kind: 'slide', id: a.id, segment: a.segment, along: a.along };
      if (!a || !segments.get(a.segment)?.mm) act = { ...from, kind: 'pan', from: p, cam: { ...cam } };
    } else if (can) {
      const whole = picked(hit.kind, hit.id);
      const ids = whole ? chosen().filter((x) => x.kind === 'nodes' || x.kind === 'notes') : [hit];
      const start = new Map(ids.map(({ id }) => [id, nodes.get(id)?.at || data.notes.find((x) => x.id === id).at]));
      act = { ...from, kind: 'drag', ids, start, grab: toDrawing(p), whole };
      held = new Map(start);
      hover = null;
    } else if (touch || space) act = { kind: 'pan', from: p, cam: { ...cam }, moved: true };
    else act = { ...from, kind: 'box', from: p, to: p };
  }
  // Snaps to the other items' centers, then to the grid; Alt turns both off.
  function drag(p, q, event) {
    let by = plus(q, act.grab, -1);
    act.guides = [];
    act.target = null;
    const [first] = act.ids;
    const base = act.start.get(first.id);
    if (!event.altKey) {
      const want = plus(base, by);
      const others = scene.nodes.filter((n) => !act.start.has(n.id));
      const end = snap(want);
      for (const i of [0, 1]) {
        const line = others.filter((n) => Math.abs(n.at[i] - want[i]) < 6 / cam.z).sort((a, b) => Math.abs(a.at[i] - want[i]) - Math.abs(b.at[i] - want[i]))[0];
        if (line) {
          end[i] = line.at[i];
          act.guides.push([line.at, i]);
        }
      }
      by = plus(end, base, -1);
      act.guides = act.guides.map(([at, i]) => [at, i ? [end[0], at[1]] : [at[0], end[1]]]);
    }
    for (const [id, at] of act.start) held.set(id, plus(at, by));
    if (act.ids.length === 1 && first.kind === 'nodes') {
      const me = nodes.get(first.id);
      const onto = scene.nodes.find((n) => n.id !== first.id && gap(n.at, held.get(first.id)) < 12);
      const splice = (t) => t === 'splice' || t === 'cut';
      const joins = onto && (me.type === 'branch' || onto.type === 'branch' || (splice(me.type) && splice(onto.type)));
      if (joins) act.target = { node: onto.id };
      else if (splice(me.type)) {
        const mine = data.segments.filter((g) => g.a === first.id || g.b === first.id);
        const g = mine.length < 2 && segmentUnder(p, true, mine.map((x) => x.id));
        if (g) act.target = { segment: g.g.id, at: art.pointAt(g.g.from, g.g.mid, g.g.to, g.t) };
      }
      if (act.target) act.guides = [];
    }
  }

  const release = (event) => {
    clearTimeout(pressTimer);
    fingers.delete(event.pointerId);
    if (pinch) {
      if (fingers.size < 2) pinch = null;
      return;
    }
    const was = act;
    act = null;
    if (!was || event.type === 'pointercancel') {
      held = null;
      return draw();
    }
    const p = spot(event);
    if (was.kind === 'tap' && !was.moved) {
      if (mode !== 'branch') placeWith(p, was.touch);
      else if (drawFrom) {
        finishBranch(drawFrom, endOf(p, drawFrom, was.touch));
        setMode('select');
      } else say('Start on a connector, a splice or a point.');
    } else if (was.kind === 'branch') {
      if (was.moved && gap(was.start, was.end) > 8) {
        finishBranch(was.from, was);
        setMode('select');
      } else if (mode === 'branch') {
        drawFrom = was.from; // tap one end, then the other
        hint.textContent = 'Now tap where it ends';
      }
    } else if (was.kind === 'press') tapped(was, p);
    else if (was.kind === 'drag') {
      const end = { nodes: {}, notes: {} };
      for (const { kind, id } of was.ids) {
        end[kind][id] = held.get(id);
        placed.set(id, held.get(id));
      }
      if (!was.whole) select([was.hit]);
      send({ op: 'move', ...end, point: was.target?.node, segment: was.target?.segment });
      held = null;
    } else if (was.kind === 'slide') {
      select([was.hit]);
      send({ op: 'slide', id: was.id, along: was.along });
    } else if (was.kind === 'bend' && was.moved) send({ op: 'bend', id: was.id, through: was.bend ? was.through : null });
    else if (was.kind === 'box') {
      const r = [Math.min(was.from[0], was.to[0]), Math.min(was.from[1], was.to[1]), Math.abs(was.to[0] - was.from[0]), Math.abs(was.to[1] - was.from[1])];
      const has = (at) => inside(r, toScreen(at));
      const found = [...scene.nodes.filter((n) => has(n.at)).map((n) => ({ kind: 'nodes', id: n.id })), ...scene.segments.filter((g) => has(g.from) && has(g.to)).map((g) => ({ kind: 'segments', id: g.id })),
        ...scene.accessories.filter((a) => has(a.at)).map((a) => ({ kind: 'accessories', id: a.id })), ...scene.notes.filter((n) => has(n.at)).map((n) => ({ kind: 'notes', id: n.id }))];
      select(was.shift ? [...chosen(), ...found.filter((f) => !picked(f.kind, f.id))] : found);
    }
    draw();
  };
  canvas.onpointerup = canvas.onpointercancel = release;
  canvas.onpointerleave = () => {
    hover = null;
    pointer = null;
    draw();
  };
  function tapped({ hit, shift }, p) {
    const twice = performance.now() - lastTap.time < 380 && gap(lastTap.p, p) < 24 && lastTap.id === hit?.id;
    lastTap = { time: performance.now(), p, id: hit?.id };
    if (!hit) return shift ? null : select([]);
    if (shift) return select(picked(hit.kind, hit.id) ? chosen().filter((x) => x.id !== hit.id) : [...chosen(), hit]);
    select([hit]);
    if (hit.caption) hit.does === 'distance' ? typeDistance(hit.id) : typeLength(hit.id);
    else if (twice) openItem(hit);
  }
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    // Two fingers on a trackpad move the drawing; a mouse wheel or a pinch zooms.
    const pad = !event.ctrlKey && event.deltaMode === 0 && (event.deltaX || Math.abs(event.deltaY) < 40);
    if (pad) {
      moveCamera();
      cam.x += event.deltaX / cam.z;
      cam.y += event.deltaY / cam.z;
      return draw();
    }
    const amount = event.deltaMode ? event.deltaY * 30 : event.deltaY;
    zoomAt(spot(event), Math.exp(-amount * (event.ctrlKey ? 0.01 : 0.0022)), !event.ctrlKey);
  }, { passive: false });
  canvas.onmousedown = (event) => event.button === 1 && event.preventDefault();

  // ---- the right-click (or long press) menu ----
  let list = null;
  function menu(items, p) {
    list?.remove();
    list = null;
    if (!items) return;
    list = el('div.pop', { role: 'menu' }, items.filter(Boolean).map((i) => (i === '-' ? el('hr') : el('button', { type: 'button', role: 'menuitem', class: i.bad ? 'bad' : null, onclick: () => {
      menu(null);
      i.run();
    } }, i.text))));
    list.onkeydown = (event) => {
      const all = [...list.querySelectorAll('button')];
      const at = all.indexOf(document.activeElement);
      if (event.key === 'Escape') {
        menu(null);
        canvas.focus();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') all[(at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    box.append(list);
    list.style.left = `${Math.max(8, Math.min(p[0], size[0] - list.offsetWidth - 8))}px`;
    list.style.top = `${Math.max(8, Math.min(p[1], size[1] - list.offsetHeight - 8))}px`;
    list.querySelector('button').focus();
  }
  function openMenu(p, hit) {
    if (hit?.grip) hit = null;
    if (hit && !picked(hit.kind, hit.id)) select([hit]);
    const q = snap(toDrawing(p));
    const remove = { text: chosen().length > 1 ? `Delete ${chosen().length} items` : 'Delete', bad: true, run: () => send({ op: 'delete' }) };
    if (!hit) return menu([{ text: 'Add a note here', run: () => typeNote('', q) }, { text: 'Add a point here', run: () => send({ op: 'point', at: q }) }, data.unplaced.length ? { text: `Place all ${data.unplaced.length}`, run: placeAll } : null, '-', { text: 'Select all', run: selectAll }, { text: 'Zoom to fit', run: () => fit() }], p);
    if (hit.kind === 'segments') {
      const g = scene.segments.find((x) => x.id === hit.id);
      const t = art.nearest(g.list, toDrawing(p)).t;
      return menu([{ text: g.length ? 'Change length' : 'Set length', run: () => typeLength(g.id) }, '-', { text: 'Add a label here', run: () => addExtra(g.id, t, 'label') }, { text: 'Add a zip tie here', run: () => addExtra(g.id, t, 'tie') },
        { text: 'Add a point here', run: () => send({ op: 'point', at: toDrawing(p), segment: g.id }) }, g.bend ? { text: 'Straighten', run: () => send({ op: 'bend', id: g.id }) } : null, '-', remove], p);
    }
    if (hit.kind === 'nodes') {
      const n = scene.nodes.find((x) => x.id === hit.id);
      return menu([n.measure ? { text: 'Change distance', run: () => typeDistance(n.id) } : null, { text: 'Draw a branch from here', run: () => {
        setMode('branch');
        drawFrom = n.id;
        hint.textContent = 'Now tap where it ends';
      } }, n.legs ? { text: 'Add a zip tie here', run: () => send({ op: 'tieAt', id: n.id }) } : null, '-', { ...remove, text: n.type === 'branch' || chosen().length > 1 ? remove.text : 'Take out of the layout' }], p);
    }
    if (hit.kind === 'notes') {
      const n = data.notes.find((x) => x.id === hit.id);
      return menu([{ text: 'Edit note', run: () => typeNote(n.id) }, { text: n.flag ? 'Remove its number' : 'Give it a number', run: () => send({ op: 'flag', id: n.id, on: !n.flag }) }, '-', remove], p);
    }
    const a = data.accessories.find((x) => x.id === hit.id);
    menu([a.kind === 'label' ? { text: 'Edit text', run: () => typeLabel(a.id) } : null, a.kind === 'label' ? '-' : null, remove], p);
  }
  canvas.oncontextmenu = (event) => {
    event.preventDefault();
    if (event.pointerType === 'touch' || fingers.size) return; // the long press did it
    if (mode !== 'select') return setMode('select');
    // From the keyboard it opens on what is chosen.
    const n = event.button === 2 ? null : scene.nodes.find((x) => x.chosen);
    const p = n ? toScreen(n.at) : spot(event);
    openMenu(p, under(p));
  };
  document.addEventListener('pointerdown', (event) => list && !list.contains(event.target) && menu(null), true);

  // ---- keys ----
  const selectAll = () => select([...scene.nodes.map((n) => ({ kind: 'nodes', id: n.id })), ...scene.segments.map((g) => ({ kind: 'segments', id: g.id })), ...scene.accessories.map((a) => ({ kind: 'accessories', id: a.id })), ...scene.notes.map((n) => ({ kind: 'notes', id: n.id }))]);
  canvas.onkeydown = (event) => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (event.ctrlKey || event.metaKey) {
      if (key === 'a') selectAll();
      else if (key === '0') fit();
      else if (key === '=' || key === '+') zoomAt([size[0] / 2, size[1] / 2], 1.25, true);
      else if (key === '-') zoomAt([size[0] / 2, size[1] / 2], 0.8, true);
      else return;
    } else if (key === ' ') {
      space = true;
      canvas.style.cursor = 'grab';
    } else if (key === 'Delete' || key === 'Backspace') chosen().length && send({ op: 'delete' });
    else if (key === 'Escape') {
      if (act) {
        act = null;
        held = null;
        draw();
      } else if (mode !== 'select') setMode('select');
      else select([]);
    } else if (key === 'Enter') openItem(chosen()[0]);
    else if (arrows[key]) {
      const by = arrows[key].map((v) => v * (event.shiftKey ? 100 : 10));
      const end = { nodes: {}, notes: {} };
      for (const { kind, id } of chosen()) if (end[kind]) end[kind][id] = plus(nodes.get(id)?.at || data.notes.find((n) => n.id === id).at, by);
      if (Object.keys(end.nodes).length + Object.keys(end.notes).length) send({ op: 'move', ...end });
      else {
        moveCamera();
        cam.x += (by[0] * 4) / cam.z;
        cam.y += (by[1] * 4) / cam.z;
        draw();
      }
    } else if (key === '[' || key === ']') {
      const all = [...scene.nodes.map((n) => ({ kind: 'nodes', id: n.id, text: n.label || 'Point' })), ...scene.segments.map((g) => ({ kind: 'segments', id: g.id, text: `Branch, ${g.length || 'no length'}` }))];
      if (!all.length) return;
      const at = all.findIndex((x) => picked(x.kind, x.id));
      const next = all[(at + (key === ']' ? 1 : -1) + all.length + (at < 0 && key === '[' ? 1 : 0)) % all.length];
      live.textContent = next.text;
      select([next]);
    } else {
      const tool = TOOLS.find((t) => t.keys?.toLowerCase() === key);
      if (!tool || event.altKey) return;
      setMode(tool.id);
    }
    event.preventDefault();
  };
  canvas.onkeyup = (event) => {
    if (event.key !== ' ') return;
    space = false;
    canvas.style.cursor = '';
  };
  canvas.onblur = () => (space = false);

  // ---- the view ----
  function fit(now = false) {
    const points = [...data.nodes, ...data.notes].map((n) => n.at);
    const margin = size[0] < 700 ? [54, 100, 54, 120] : [data.unplaced.length ? 280 : 110, 70, 110, 120]; // left, top, right, bottom
    if (!points.length) return Object.assign(cam, { x: 0, y: 0, z: size[0] < 700 ? 1.2 : 1.7 }), draw();
    const [x0, x1] = [Math.min(...points.map((p) => p[0])) - 26, Math.max(...points.map((p) => p[0])) + 26];
    const [y0, y1] = [Math.min(...points.map((p) => p[1])) - 26, Math.max(...points.map((p) => p[1])) + 26];
    // Room for the names at both sides.
    ctx.font = '600 13.5px Barlow';
    const reach = (edge) => Math.max(0, ...data.nodes.filter((n) => n.label && Math.abs(n.at[0] - edge) < (x1 - x0) * 0.12).map((n) => ctx.measureText(n.label).width));
    const most = size[0] * 0.18;
    margin[0] = Math.max(margin[0], 34 + Math.min(most, reach(x0)));
    margin[2] = Math.max(margin[2], 34 + Math.min(most, reach(x1)));
    const z = Math.max(0.1, Math.min(2.6, (size[0] - margin[0] - margin[2]) / (x1 - x0), (size[1] - margin[1] - margin[3]) / (y1 - y0)));
    goal = { z, x: (x0 + x1) / 2 - (margin[0] - margin[2]) / 2 / z, y: (y0 + y1) / 2 - (margin[1] - margin[3]) / 2 / z };
    if (now) {
      Object.assign(cam, goal);
      goal = null;
    }
    fitted = true;
    draw();
  }

  // ---- what is still to place ----
  function freeSpots(count) {
    const step = [120, 80];
    const across = Math.max(1, Math.ceil(Math.sqrt(count * 1.6)));
    const used = data.nodes.map((n) => n.at);
    const [x, y] = [(goal || cam).x, (goal || cam).y];
    const spots = [];
    for (let ring = 0; spots.length < count && ring < 40; ring++)
      for (let row = -ring; row <= ring && spots.length < count; row++)
        for (let col = -Math.max(ring, across >> 1); col <= Math.max(ring, across >> 1) && spots.length < count; col++) {
          const p = snap([x + col * step[0], y + row * step[1]]);
          if (used.every((u) => Math.abs(u[0] - p[0]) > 60 || Math.abs(u[1] - p[1]) > 50)) {
            used.push(p);
            spots.push(p);
          }
        }
    return spots;
  }
  async function place(items) {
    const spots = freeSpots(items.length);
    await send({ op: 'place', refs: items.map((u, i) => ({ ref: u.ref, at: spots[i] || snap([cam.x, cam.y]) })) });
    if (items.length > 1) fit();
    canvas.focus({ preventScroll: true });
  }
  const placeAll = () => place(data.unplaced);
  let trayOpen = true;
  function drawTray() {
    tray.hidden = !data.unplaced.length;
    const names = { connector: 'connector', splice: 'splice' };
    tray.replaceChildren(el('header', {}, el('button.fold-tray', { type: 'button', 'aria-expanded': trayOpen, onclick: () => {
      trayOpen = !trayOpen;
      drawTray();
    } }, el('strong', {}, `${data.unplaced.length} to place`), icon('go')), data.unplaced.length > 1 ? el('button.small', { type: 'button', onclick: placeAll }, 'Place all') : null),
    trayOpen ? el('p', {}, 'Drag onto the board, or tap') : null,
    trayOpen ? el('ul', {}, data.unplaced.map((u) => {
      const b = el('button', { type: 'button' }, icon(names[u.type] || 'freeEnd'), el('span', {}, u.label || 'Unnamed'));
      b.onclick = () => b.dragged || place([u]);
      b.onpointerdown = (event) => {
        if (event.button || (event.pointerType === 'touch' && size[0] < 700)) return; // on a phone the list scrolls
        const from = [event.clientX, event.clientY];
        let ghost = null;
        b.dragged = false;
        b.setPointerCapture(event.pointerId);
        b.onpointermove = (e) => {
          if (!ghost && gap(from, [e.clientX, e.clientY]) < 6) return;
          if (!ghost) box.append((ghost = el('div.ghost', {}, icon(names[u.type] || 'freeEnd'), u.label)));
          b.dragged = true;
          const p = spot(e);
          ghost.style.translate = `${p[0]}px ${p[1]}px`;
          const g = u.type === 'splice' && segmentUnder(p, true);
          act = { kind: 'tray', target: g ? { segment: g.g.id, at: art.pointAt(g.g.from, g.g.mid, g.g.to, g.t) } : null };
          draw();
        };
        b.onpointerup = b.onpointercancel = (e) => {
          b.onpointermove = b.onpointerup = b.onpointercancel = null;
          const target = act?.target;
          act = null;
          if (!ghost) return;
          ghost.remove();
          canvas.focus({ preventScroll: true });
          const p = spot(e);
          if (e.type === 'pointerup' && !inside([tray.offsetLeft, tray.offsetTop, tray.offsetWidth, tray.offsetHeight], p) && inside([0, 0, ...size], p))
            send({ op: 'place', refs: [{ ref: u.ref, at: target ? target.at : snap(toDrawing(p)) }], segment: target?.segment });
          draw();
        };
      };
      return el('li', {}, b);
    })) : null);
    const nothing = !data.nodes.length;
    empty.hidden = !nothing;
    if (nothing) empty.replaceChildren(...(data.unplaced.length ? [el('h2', {}, 'Lay it out like it sits in the car'), el('p', {}, 'Place your connectors, join them with branches, then type in the lengths you measured. The cut list follows.'), el('button.main', { type: 'button', onclick: placeAll }, 'Place everything')]
      : [el('h2', {}, 'Nothing to lay out yet'), el('p', {}, 'Add connectors and wires on the schematic, or import a wire list. They show up here, ready to place.')]));
  }

  // ---- staying up to date ----
  let sameTray = '';
  function update() {
    if (!open) return;
    const next = engine.layout();
    if (!next) return;
    const first = data === EMPTY;
    const had = data.nodes.length;
    data = next;
    nodes = byId('nodes');
    segments = byId('segments');
    for (const map of [placed]) for (const id of map.keys()) if (!nodes.has(id) && !data.notes.some((n) => n.id === id)) map.delete(id);
    const trayNow = JSON.stringify([data.unplaced, !data.nodes.length]);
    if (trayNow !== sameTray) {
      sameTray = trayNow;
      drawTray();
    }
    if (first) fit(true);
    else if ((had && !next.nodes.length) || (!had && next.nodes.length > 1)) fit();
    build();
    draw();
  }
  addEventListener('tbhchange', () => {
    clearTimeout(asked);
    asked = setTimeout(update);
  });
  addEventListener('themechange', () => {
    c = art.palette(theme.isDark());
    draw();
  });
  new ResizeObserver(() => {
    if (!open || !box.clientWidth) return;
    size = [box.clientWidth, box.clientHeight];
    const ratio = devicePixelRatio || 1;
    canvas.width = Math.round(size[0] * ratio);
    canvas.height = Math.round(size[1] * ratio);
    if (fitted) fit(true);
    if (waiting) cancelAnimationFrame(waiting);
    waiting = 0;
    frame(performance.now()); // at once: a cleared canvas would flash
    typing?.put();
  }).observe(box);

  return {
    get mode() {
      return mode;
    },
    setMode,
    update,
    focus: () => canvas.focus({ preventScroll: true }),
    show(on) {
      if (on === open) return;
      open = on;
      box.hidden = !on;
      if (!on) {
        typing?.close(true);
        menu(null);
        return;
      }
      size = [box.clientWidth, box.clientHeight];
      setMode('select');
      update();
      canvas.focus({ preventScroll: true });
    },
    // Another file: look at all of it.
    reset() {
      data = EMPTY;
      placed = new Map();
      shade = new Map();
      update();
    },
    // The menu commands that mean this view. True if it was one.
    menu(text) {
      const middle = [size[0] / 2, size[1] / 2];
      const does = { 'Zoom In': () => zoomAt(middle, 1.25, true), 'Zoom Out': () => zoomAt(middle, 0.8, true), 'Zoom to Fit': () => fit(), 'Select All': selectAll, 'Add Branch Point': () => setMode('point'), 'Add Note': () => setMode('note') }[text];
      does?.();
      return !!does;
    },
  };
}

;if (globalThis.pageFiles) pageFiles.seen["layout.js"] = "9f9007c";
