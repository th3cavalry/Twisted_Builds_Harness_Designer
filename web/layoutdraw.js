// SPDX-License-Identifier: GPL-3.0-or-later
// How the layout looks: bundles of real wires, sleeving over them, connectors on their ends.
// Everything is in drawing units; text keeps its size on screen.
import { paint } from './kit.js';

export const PITCH = 2.6;
// The branches whose wires are drawn in reverse order, so that each color stays on its side where one branch goes on into the
// next. A branch is stored from one end to the other, and two that meet can be stored head to head.
export function turned(segments) {
  const at = new Map();
  for (const g of segments) for (const n of [g.a, g.b]) at.set(n, [...(at.get(n) || []), g]);
  const way = new Map();
  for (const first of [...segments].sort((a, b) => b.wires.length - a.wires.length)) {
    if (way.has(first.id)) continue;
    way.set(first.id, false);
    const line = [first];
    while (line.length) {
      const here = line.shift();
      for (const n of [here.a, here.b]) for (const next of at.get(n)) {
        if (way.has(next.id)) continue;
        way.set(next.id, (here.a === n) === (next.a === n) ? !way.get(here.id) : way.get(here.id));
        line.push(next);
      }
    }
  }
  return new Set([...way].filter(([, turn]) => turn).map(([id]) => id));
}

export const widthFor = (wires) => Math.min(22, Math.max(5, wires * PITCH));

// ---- curves (quadratic, as the engine stores them) ----
export function controlOf(a, b, bend) {
  if (!bend) return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const d = [b[0] - a[0], b[1] - a[1]];
  return [a[0] + bend[0] * d[0] - bend[1] * d[1], a[1] + bend[0] * d[1] + bend[1] * d[0]];
}
export const pointAt = (a, c, b, t) => [0, 1].map((i) => (1 - t) ** 2 * a[i] + 2 * (1 - t) * t * c[i] + t * t * b[i]);
export function directionAt(a, c, b, t) {
  const d = [0, 1].map((i) => 2 * (1 - t) * (c[i] - a[i]) + 2 * t * (b[i] - c[i]));
  const long = Math.hypot(...d);
  if (long > 1e-6) return [d[0] / long, d[1] / long];
  const whole = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / whole, (b[1] - a[1]) / whole];
}
// Points along the curve with the way they face and the distance so far.
export function samples(a, c, b, count) {
  const list = [];
  let along = 0;
  for (let i = 0; i <= count; i++) {
    const p = pointAt(a, c, b, i / count);
    if (i) along += Math.hypot(p[0] - list[i - 1].p[0], p[1] - list[i - 1].p[1]);
    list.push({ p, d: directionAt(a, c, b, i / count), along });
  }
  return list;
}
export function nearest(list, p) {
  let best = { away: Infinity, t: 0 };
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1].p, list[i].p];
    const d = [b[0] - a[0], b[1] - a[1]];
    const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1)));
    const away = Math.hypot(p[0] - a[0] - u * d[0], p[1] - a[1] - u * d[1]);
    if (away < best.away) best = { away, t: (i - 1 + u) / (list.length - 1) };
  }
  return best;
}

export const palette = (dark) => dark
  ? { sheet: '#1b1e22', dots: '#2f343b', ink: '#eceff2', quiet: '#a3adb6', pill: '#2a2e34', blue: '#7aa7f7', glow: '#3b6fd0', warn: '#f2b84b', warnPill: '#4a3a16', edge: '#0009', body: ['#5a636d', '#434b54', '#30363d'], rim: '#14171a', tape: '#0f1114', tapeLight: '#3a4048', loom: ['#3a4047', '#14171a'], shadow: '#0007', note: '#38331f', noteInk: '#f1e7c4' }
  : { sheet: '#fbfcfc', dots: '#dde2e6', ink: '#20262b', quiet: '#58626b', pill: '#ffffff', blue: '#1f5fd6', glow: '#7ba7f5', warn: '#a35400', warnPill: '#fff0d8', edge: '#0006', body: ['#6b757f', '#4b545d', '#343b42'], rim: '#22272c', tape: '#1c2024', tapeLight: '#4b535b', loom: ['#4a5159', '#1b1f23'], shadow: '#1a253026', note: '#fff6d6', noteInk: '#4a3e12' };

// ---- a bundle ----
function trace(ctx, list, offset = 0, from = 0, to = 1) {
  ctx.beginPath();
  const last = list.length - 1;
  for (let i = Math.floor(from * last); i <= Math.ceil(to * last); i++) {
    const { p, d } = list[i];
    const off = typeof offset === 'function' ? offset(list[i].along) : offset;
    ctx.lineTo(p[0] - d[1] * off, p[1] + d[0] * off);
  }
}
const line = (ctx, color, width, cap = 'butt') => {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = cap;
  ctx.lineJoin = 'round';
  ctx.stroke();
};

// `g`: { list, width, wires: [{ base, stripe, dim, twist }], sleeve, xray 0..1, chosen, hover, bareA, bareB }
export function drawBundle(ctx, g, c, zoom, single) {
  const { list, width } = g;
  const total = list.at(-1).along || 1;
  if (g.chosen || g.hover) {
    trace(ctx, list);
    line(ctx, g.chosen ? c.glow : c.dots, width + (g.chosen ? 9 : 7) / Math.sqrt(zoom), 'round');
  }
  ctx.save();
  ctx.translate(0, 1.6);
  trace(ctx, list);
  line(ctx, c.shadow, width + 1.5, 'round');
  ctx.restore();
  trace(ctx, list);
  line(ctx, single ? c.quiet : c.rim, width + 1.1);
  if (!single && g.wires.length) {
    const each = width / g.wires.length;
    const wave = Math.max(9, each * 7);
    const found = []; // what is being followed: drawn last, and wide enough to see
    g.wires.forEach((w, i) => {
      // Twisted wires trade places along the way.
      const mates = w.twist === undefined ? 1 : g.wires.filter((x) => x.twist === w.twist).length;
      const first = mates > 1 ? g.wires.findIndex((x) => x.twist === w.twist) : i;
      const middle = (first + mates / 2) * each - width / 2;
      const still = (i + 0.5) * each - width / 2;
      const offset = mates > 1 ? (s) => middle + ((mates - 1) / 2) * each * Math.cos((s / wave) * Math.PI + ((i - first) * 2 * Math.PI) / mates) : still;
      trace(ctx, list, offset);
      ctx.globalAlpha *= w.dim ? 0.2 : 1;
      line(ctx, paint(w.base) || '#8c8c8c', each * 1.02);
      if (paint(w.stripe)) line(ctx, paint(w.stripe), each * 0.34);
      ctx.globalAlpha /= w.dim ? 0.2 : 1;
      if (g.xray && !w.dim) found.push([w, offset]);
    });
    g.found = found.length < g.wires.length ? found : [];
    g.each = each;
    // A shield or jacket over its cable's wires, cut back at the ends so they show.
    g.wires.forEach((w, i) => {
      const cover = g.covers?.[w.cable];
      if (!cover || g.wires.findIndex((x) => x.cable === w.cable) !== i) return;
      const mates = g.wires.filter((x) => x.cable === w.cable);
      const wide = mates.length * each * 1.06;
      const middle = (i + mates.length / 2) * each - width / 2;
      const from = Math.min(0.3, (g.bareA ? g.bareA + 16 : 0) / total);
      const to = 1 - Math.min(0.3, (g.bareB ? g.bareB + 16 : 0) / total);
      ctx.save();
      ctx.globalAlpha *= (1 - 0.7 * g.xray) * (mates.every((x) => x.dim) ? 0.3 : 1);
      trace(ctx, list, middle, from, to);
      line(ctx, '#0006', wide + 0.7);
      line(ctx, cover === 'shield' ? '#aeb7be' : '#30363c', wide);
      if (cover === 'shield' && wide * zoom > 4) {
        // Woven wire: short strands crossing both ways.
        ctx.beginPath();
        for (let s = from * total; s < to * total - 2; s += Math.max(1.6, wide * 0.36)) {
          const p = along(list, s);
          const [x, y] = [p.p[0] - p.d[1] * middle, p.p[1] + p.d[0] * middle];
          for (const side of [1, -1]) {
            ctx.moveTo(x - (p.d[0] + p.d[1] * side) * wide * 0.42, y - (p.d[1] - p.d[0] * side) * wide * 0.42);
            ctx.lineTo(x + (p.d[0] + p.d[1] * side) * wide * 0.42, y + (p.d[1] - p.d[0] * side) * wide * 0.42);
          }
        }
        line(ctx, '#6d777f', 0.35);
      }
      trace(ctx, list, middle - wide * 0.2, from, to);
      line(ctx, '#ffffff59', wide * 0.2);
      ctx.restore();
    });
    if (width * zoom > 9 && g.wires.length > 1) {
      for (let i = 1; i < g.wires.length; i++) {
        if (g.wires[i].cable !== undefined && g.wires[i].cable === g.wires[i - 1].cable) continue;
        trace(ctx, list, i * each - width / 2);
        line(ctx, '#0004', 0.35);
      }
    }
  }
  if (g.sleeve && !single) {
    // Bare for the last bit at each connector, as it is built.
    const from = Math.min(0.28, g.bareA / total);
    const to = 1 - Math.min(0.28, g.bareB / total);
    const wide = width + 3.4;
    ctx.save();
    ctx.globalAlpha *= 1 - 0.78 * g.xray;
    trace(ctx, list, 0, from, to);
    line(ctx, c.rim, wide + 1);
    line(ctx, c.loom[1], wide);
    if (g.sleeve === 'braid' && zoom * width > 7) {
      const step = Math.max(3.2, width * 0.42);
      ctx.beginPath();
      for (let s = from * total; s < to * total - step; s += step) {
        const [p, q] = [along(list, s), along(list, s + step)];
        for (const side of [1, -1]) {
          ctx.moveTo(p.p[0] - p.d[1] * side * wide * 0.44, p.p[1] + p.d[0] * side * wide * 0.44);
          ctx.lineTo(q.p[0] + q.d[1] * side * wide * 0.44, q.p[1] - q.d[0] * side * wide * 0.44);
        }
      }
      line(ctx, c.loom[0], 0.9);
    } else if (g.sleeve === 'loom' && zoom * width > 7) {
      ctx.beginPath();
      for (let s = from * total; s < to * total; s += 2.6) {
        const p = along(list, s);
        ctx.moveTo(p.p[0] - p.d[1] * wide * 0.5, p.p[1] + p.d[0] * wide * 0.5);
        ctx.lineTo(p.p[0] + p.d[1] * wide * 0.5, p.p[1] - p.d[0] * wide * 0.5);
      }
      line(ctx, c.loom[0], 1);
    }
    // Round, not flat: light along the top, dark below.
    trace(ctx, list, -wide * 0.2, from, to);
    line(ctx, g.sleeve === 'shrink' ? '#ffffff3a' : '#ffffff1c', wide * 0.2);
    ctx.restore();
  }
  for (const [w, offset] of g.found || []) {
    const wide = Math.max(g.each, Math.min(width * 0.5, 4.5 / zoom));
    ctx.save();
    ctx.globalAlpha *= g.xray;
    trace(ctx, list, typeof offset === 'function' ? offset : Math.max(wide / 2 - width / 2, Math.min(width / 2 - wide / 2, offset)));
    line(ctx, '#ffffffd0', wide + 1.6 / zoom);
    line(ctx, paint(w.base) || '#8c8c8c', wide);
    if (paint(w.stripe)) line(ctx, paint(w.stripe), wide * 0.34);
    ctx.restore();
  }
  trace(ctx, list, -width * 0.24);
  line(ctx, '#ffffff26', width * 0.2);
  trace(ctx, list, width * 0.4);
  line(ctx, '#00000026', width * 0.2);
}
export function along(list, s) {
  let i = 1;
  while (i < list.length - 1 && list[i].along < s) i++;
  const [a, b] = [list[i - 1], list[i]];
  const u = Math.max(0, Math.min(1, (s - a.along) / (b.along - a.along || 1)));
  return { p: [a.p[0] + u * (b.p[0] - a.p[0]), a.p[1] + u * (b.p[1] - a.p[1])], d: b.d };
}

// ---- the things at the ends ----
export function nodeSize(n) {
  if (n.type === 'connector') return { half: Math.min(24, 9 + (n.pins || 0) * 0.42), long: 26 };
  if (n.type === 'splice') return { half: Math.max(5, n.width / 2 + 2.4), long: 18 };
  if (n.type === 'branch') return { half: Math.max(5, n.width / 2 + 2), long: 2 * Math.max(5, n.width / 2 + 2) };
  return { half: 9, long: 20 };
}
const box = (ctx, x, y, w, h, r, fill) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
};
// `n.out`: the way it faces, away from its branches.
export function drawNode(ctx, n, c, zoom) {
  const { half, long } = nodeSize(n);
  ctx.save();
  ctx.translate(...n.at);
  if (n.type === 'connector') {
    ctx.rotate(Math.atan2(n.out[1], n.out[0]));
    if (n.chosen || n.hover) {
      box(ctx, -7, -half - 3.5, long + 10.5, 2 * half + 7, 7, n.chosen ? c.glow : c.dots);
    }
    ctx.save();
    ctx.shadowColor = c.shadow;
    ctx.shadowBlur = 5 * zoom;
    ctx.shadowOffsetY = 2 * zoom;
    const shade = ctx.createLinearGradient(0, -half, 0, half);
    shade.addColorStop(0, c.body[0]);
    shade.addColorStop(0.5, c.body[1]);
    shade.addColorStop(1, c.body[2]);
    // The back where the wires go in, then the housing, then its face.
    const back = Math.max(n.width / 2 + 2.5, half * 0.62);
    box(ctx, -4, -back, 8, 2 * back, 2, c.body[2]);
    box(ctx, 2, -half, long - 5, 2 * half, 3, shade);
    ctx.restore();
    box(ctx, long - 5, -half + 1.6, 5, 2 * half - 3.2, 1.6, c.body[2]);
    box(ctx, 7, -half - 2.4, 9, 3.4, 1.2, c.body[1]); // the latch
    if (zoom > 0.55) {
      ctx.fillStyle = '#0003';
      for (let y = -half + 3.5; y <= half - 3; y += 3.2) ctx.fillRect(4.2, y, 2, 1.5);
      ctx.fillStyle = '#ffffff24';
      ctx.fillRect(3.5, -half + 1, long - 8.5, 1.1);
    }
  } else if (n.type === 'splice') {
    ctx.rotate(Math.atan2(n.out[1], n.out[0]));
    if (n.chosen || n.hover) box(ctx, -long / 2 - 4, -half - 4, long + 8, 2 * half + 8, 7, n.chosen ? c.glow : c.dots);
    const metal = ctx.createLinearGradient(0, -half, 0, half);
    for (const [at, color] of n.covered ? [[0, c.tapeLight], [0.35, c.tape], [1, c.tape]] : [[0, '#e9b48c'], [0.3, '#d08a58'], [1, '#8a4e2b']]) metal.addColorStop(at, color);
    box(ctx, -long / 2, -half, long, 2 * half, n.covered ? 4 : 2.4, metal);
    ctx.strokeStyle = c.edge;
    ctx.lineWidth = 0.6;
    ctx.stroke();
    if (!n.covered) {
      ctx.fillStyle = '#0003';
      for (const x of [-4.6, 2.6]) ctx.fillRect(x, -half + 0.4, 2, 2 * half - 0.8);
    }
  } else if (n.type === 'branch') {
    if (n.chosen || n.hover) {
      ctx.beginPath();
      ctx.arc(0, 0, half + 4, 0, 7);
      ctx.fillStyle = n.chosen ? c.glow : c.dots;
      ctx.fill();
    }
    if (n.legs) {
      // Tape around the joint and a little way up each branch.
      const wraps = n.dirs.map((l) => ({ ...l, wide: l.width + 3, far: n.legs > 2 ? half * 0.75 + l.width * 0.45 + 3 : l.width * 0.4 + 2.5 }));
      ctx.lineCap = 'butt';
      for (const [color, more] of [[c.rim, 1], [c.tape, 0]]) {
        for (const w of wraps) {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(w.d[0] * (w.far + more / 2), w.d[1] * (w.far + more / 2));
          ctx.strokeStyle = color;
          ctx.lineWidth = w.wide + more;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(...wraps.map((w) => w.wide)) / 2 + more / 2, 0, 7);
        ctx.fillStyle = color;
        ctx.fill();
      }
      if (zoom > 0.6) {
        for (const w of wraps) {
          ctx.save();
          ctx.rotate(Math.atan2(w.d[1], w.d[0]));
          // Each turn of tape laps the last.
          for (let x = w.far - 0.4; x > half * 0.3; x -= 3.2) {
            ctx.beginPath();
            ctx.moveTo(x, -w.wide / 2);
            ctx.lineTo(x - 1.6, w.wide / 2);
            line(ctx, c.tapeLight, 0.55);
          }
          ctx.fillStyle = '#ffffff14';
          ctx.fillRect(0, -w.wide * 0.32, w.far, w.wide * 0.18);
          ctx.restore();
        }
      }
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, 7);
      ctx.fillStyle = c.sheet;
      ctx.fill();
      ctx.strokeStyle = c.quiet;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  } else {
    ctx.rotate(Math.atan2(n.out[1], n.out[0]));
    if (n.chosen || n.hover) box(ctx, -6, -half - 3, long + 10, 2 * half + 6, 8, n.chosen ? c.glow : c.dots);
    const copper = '#c77b45';
    if (n.type === 'eyelet') {
      box(ctx, -5, -3.6, 11, 7.2, 1.6, '#aab3bb');
      ctx.beginPath();
      ctx.arc(12, 0, 6.2, 0, 7);
      line(ctx, '#aab3bb', 4.4);
      ctx.strokeStyle = '#0003';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    } else if (n.type === 'cut') {
      for (const x of [-2.6, 2.6]) {
        ctx.beginPath();
        ctx.moveTo(x - 2.5, 8);
        ctx.lineTo(x + 2.5, -8);
        line(ctx, c.warn, 1.8, 'round');
      }
    } else {
      for (const y of [-3.4, -1.2, 1.2, 3.4]) {
        ctx.beginPath();
        ctx.moveTo(-2, y * 0.35);
        ctx.quadraticCurveTo(6, y * 0.5, 13, y);
        line(ctx, copper, 1.3, 'round');
      }
    }
  }
  ctx.restore();
}

export function drawTie(ctx, at, d, width, c, chosen, hover) {
  ctx.save();
  ctx.translate(...at);
  ctx.rotate(Math.atan2(d[1], d[0]));
  const half = width / 2 + 2.6;
  if (chosen || hover) box(ctx, -5.5, -half - 6, 11, 2 * half + 9, 4, chosen ? c.glow : c.dots);
  box(ctx, -1.7, -half, 3.4, 2 * half, 1, c.tape);
  box(ctx, -2.7, -half - 3, 5.4, 4.4, 1, c.tape);
  box(ctx, -1.1, -half + 1, 0.8, 2 * half - 2, 0, '#ffffff40');
  ctx.restore();
}
export function drawWrap(ctx, at, d, width, c, chosen, hover) {
  ctx.save();
  ctx.translate(...at);
  ctx.rotate(Math.atan2(d[1], d[0]));
  const half = width / 2 + 2.4;
  if (chosen || hover) box(ctx, -11, -half - 3.5, 22, 2 * half + 7, 5, chosen ? c.glow : c.dots);
  box(ctx, -7.5, -half, 15, 2 * half, 1.4, '#fdfdfb');
  ctx.strokeStyle = '#0005';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.fillStyle = '#20262b99';
  for (const y of [-0.42, 0, 0.42]) ctx.fillRect(-5, y * half - 0.5, y ? 10 : 7, 1);
  ctx.restore();
}
