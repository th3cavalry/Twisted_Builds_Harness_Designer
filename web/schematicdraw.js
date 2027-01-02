// SPDX-License-Identifier: GPL-3.0-or-later
// How the schematic looks. A connector is a housing with its cavities listed, each filled by the wire
// in it; wires are insulation, ends are bare copper. All in drawing units, so text grows with the zoom.
import { paint } from './kit.js';

import { ampsText, fuseColor, pinHint } from './components.js';
export const HEAD = 46;
export const ROW = 20;
export const LEAD = 14;
const FONT = 'Barlow';

export const palette = (dark) => dark
  ? { dark: true, sheet: '#1b1e22', dots: '#2f343b', ink: '#eceff2', quiet: '#a3adb6', faint: '#59626b', card: '#262a30', line: '#363c44', blue: '#7aa7f7', glow: '#3b6fd0', wash: '#2c3d5e', warn: '#f2b84b', shell: ['#5b646e', '#3d454d'], part: '#333941', shellInk: '#ffffff', shellQuiet: '#c9d0d6', rim: '#0c0e10', edge: '#00000080', shadow: '#0009', note: '#38331f', noteInk: '#f1e7c4', frame: '#8b96a1', frameFill: '#ffffff07', pill: '#2f343b' }
  : { sheet: '#fbfcfc', dots: '#dde2e6', ink: '#20262b', quiet: '#58626b', faint: '#a9b2ba', card: '#ffffff', line: '#e3e8eb', blue: '#1f5fd6', glow: '#7ba7f5', wash: '#e3edfe', warn: '#a35400', shell: ['#59636d', '#3b434b'], part: '#e6eaed', shellInk: '#ffffff', shellQuiet: '#cfd6db', rim: '#22272c', edge: '#0000004d', shadow: '#1a253030', note: '#fff6d6', noteInk: '#4a3e12', frame: '#7f8b95', frameFill: '#1f5fd606', pill: '#ffffff' };

const COPPER = ['#e9b48c', '#c77b45', '#8a4e2b'];
export const wireColor = (w) => paint(w?.base) || '#8c8c8c';
// Black or white, whichever reads on this color.
const light = (color) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return r * 0.3 + g * 0.59 + b * 0.11;
};
const inkOn = (color) => (light(color) > 150 ? '#16191c' : '#ffffff');
// A black wire on a dark sheet gets a light edge.
const rimOf = (color, c) => (c.dark && light(color) < 62 ? '#7d8892' : c.rim);
const box = (ctx, x, y, w, h, r, fill) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
};
const stroke = (ctx, color, width, path, cap = 'butt') => {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = cap;
  ctx.lineJoin = 'round';
  path ? ctx.stroke(path) : ctx.stroke();
};
// Text cut to a width, with an ellipsis. Kept, since the same few hundred are drawn every frame.
const cuts = new Map();
function fit(ctx, text, width, font) {
  const key = `${font}|${Math.round(width)}|${text}`;
  let cut = cuts.get(key);
  if (cut === undefined) {
    if (cuts.size > 4000) cuts.clear();
    ctx.font = font;
    cut = text;
    if (ctx.measureText(cut).width > width) {
      while (cut && ctx.measureText(`${cut}\u2026`).width > width) cut = cut.slice(0, -1);
      cut = `${cut.trimEnd()}\u2026`;
    }
    cuts.set(key, cut);
  }
  return cut;
}
function write(ctx, text, x, y, font, color, width = 1e4, align = 'left') {
  const cut = fit(ctx, text, width, font);
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(cut, x, y);
  ctx.textAlign = 'left';
}

// ---- lines ----
// The engine's lines: 0 moves, 1 draws straight, 2 curves (see WebSchematic.cpp).
export function toPath(list) {
  const path = new Path2D();
  for (let i = 0; i < list.length;) {
    if (list[i] === 2) {
      path.bezierCurveTo(...list.slice(i + 1, i + 7));
      i += 7;
    } else {
      path[list[i] ? 'lineTo' : 'moveTo'](list[i + 1], list[i + 2]);
      i += 3;
    }
  }
  return path;
}
// The same as points close enough together to measure to.
export function toPoints(list) {
  const points = [];
  for (let i = 0; i < list.length;) {
    if (list[i] === 2) {
      const [a, b, c, d] = [points.at(-1), [list[i + 1], list[i + 2]], [list[i + 3], list[i + 4]], [list[i + 5], list[i + 6]]];
      for (let t = 0.25; t <= 1; t += 0.25) points.push([0, 1].map((k) => (1 - t) ** 3 * a[k] + 3 * (1 - t) ** 2 * t * b[k] + 3 * (1 - t) * t * t * c[k] + t ** 3 * d[k]));
      i += 7;
    } else {
      points.push([list[i + 1], list[i + 2]]);
      i += 3;
    }
  }
  return points;
}
export function awayFrom(points, p) {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const d = [b[0] - a[0], b[1] - a[1]];
    const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1)));
    best = Math.min(best, Math.hypot(p[0] - a[0] - u * d[0], p[1] - a[1] - u * d[1]));
  }
  return best;
}

// `w`: the wire with { path, points, a, b, leads, tag, blocked, chosen, hover }.
export function drawWire(ctx, w, c, zoom) {
  const color = wireColor(w);
  const wide = Math.max(3, 1.5 / zoom); // still a line from far away
  ctx.save();
  if (w.leads) { // a cable draws the rest
    ctx.beginPath();
    for (const end of [w.a, w.b]) {
      if (!end) continue;
      ctx.rect(end[2] < 0 ? end[0] - w.leads : end[0], end[1] - 9, w.leads, 18);
    }
    ctx.clip();
  }
  if (w.factory) ctx.setLineDash([12, 6]);
  if (w.chosen || w.hover) {
    ctx.save();
    ctx.setLineDash([]);
    stroke(ctx, w.chosen ? c.glow : c.dots, wide + 6 / Math.min(1, zoom + 0.2), w.path, 'round');
    ctx.restore();
  }
  stroke(ctx, c.sheet, wide + 4.4, w.path); // where two cross, the upper one is whole
  stroke(ctx, w.factory ? c.faint : rimOf(color, c), wide + 1.1, w.path);
  if (w.shield) {
    stroke(ctx, '#aeb7be', wide, w.path);
    ctx.setLineDash([1.2, 1.6]);
    stroke(ctx, '#6d777f', wide, w.path);
  } else {
    stroke(ctx, color, wide, w.path);
    if (paint(w.stripe)) stroke(ctx, paint(w.stripe), wide * 0.36, w.path);
  }
  if (w.blocked) {
    ctx.setLineDash([5, 6]);
    stroke(ctx, c.warn, wide * 0.5, w.path);
  }
  ctx.restore();
  if (w.tag) drawTag(ctx, w, c, zoom);
}
// The wire goes on, on another sheet.
function drawTag(ctx, w, c, zoom) {
  const [x, y, wide, tall] = w.tag.box;
  const right = x >= (w.a || w.b)[0];
  ctx.beginPath();
  const point = tall / 2;
  const at = right ? [[x, y], [x + wide - point, y], [x + wide, y + tall / 2], [x + wide - point, y + tall], [x, y + tall]] : [[x + wide, y], [x + point, y], [x, y + tall / 2], [x + point, y + tall], [x + wide, y + tall]];
  at.forEach((p) => ctx.lineTo(...p));
  ctx.closePath();
  ctx.fillStyle = w.chosen ? c.wash : c.card;
  ctx.fill();
  stroke(ctx, w.chosen || w.hover ? c.blue : c.faint, 1);
  if (zoom * 11 > 4.5) write(ctx, w.tag.text, x + wide / 2 + (right ? -point : point) / 2, y + tall / 2 + 0.5, `500 11px ${FONT}`, c.ink, wide - point - 8, 'center');
}

// `b`: { path, lanes: [{ points, wire }], radius, labels, tags, twisted, shielded, bought, chosen, hover, label }
export function drawCable(ctx, b, c, zoom) {
  if (b.path) {
    const wide = 2 * b.radius + 3;
    if (b.chosen || b.hover) stroke(ctx, b.chosen ? c.glow : c.dots, wide + 12, b.path, 'round');
    if (b.shielded || b.bought) { // the shield or jacket, laid open to show the wires in it
      stroke(ctx, c.sheet, wide + 7, b.path);
      stroke(ctx, b.shielded ? '#7f8a93' : '#15181b', wide + 5.6, b.path);
      stroke(ctx, b.shielded ? '#c3cad0' : '#3a4147', wide + 4, b.path);
      stroke(ctx, b.shielded ? '#dfe4e8' : '#4d555c', wide * 0.5, b.path);
    }
    const run = (lane, front) => {
      const list = lane.points;
      const path = new Path2D();
      let on = false;
      for (let i = 0; i < list.length; i += 3) {
        if (!!list[i + 2] !== front) {
          if (on) path.lineTo(list[i], list[i + 1]);
          on = false;
          continue;
        }
        if (!on) path.moveTo(...(i ? [list[i - 3], list[i - 2]] : [list[i], list[i + 1]]));
        path.lineTo(list[i], list[i + 1]);
        on = true;
      }
      return path;
    };
    for (const front of b.twisted ? [false, true] : [true]) {
      for (const lane of b.lanes) {
        const path = b.twisted ? run(lane, front) : toPath(lane.points.flatMap((v, i, all) => (i % 3 ? [] : [i ? 1 : 0, v, all[i + 1]])));
        ctx.save();
        if (lane.wire?.dim && !b.dim) ctx.globalAlpha *= 0.2;
        if (b.twisted) stroke(ctx, b.shielded ? '#cfd6db' : b.bought ? '#424a50' : c.sheet, 6.2, path);
        stroke(ctx, rimOf(wireColor(lane.wire), c), 4.1, path);
        stroke(ctx, wireColor(lane.wire), 3, path);
        if (paint(lane.wire?.stripe)) stroke(ctx, paint(lane.wire.stripe), 1.1, path);
        ctx.restore();
      }
    }
    if (b.label && zoom * 11 > 5) for (const [x, y, w, h] of b.labels || []) {
      ctx.font = `600 11px ${FONT}`;
      const long = ctx.measureText(b.label).width + 12;
      box(ctx, x + w / 2 - long / 2, y + h - 15, long, 15, 7.5, b.chosen ? c.wash : c.pill);
      stroke(ctx, c.line, 0.8);
      write(ctx, b.label, x + w / 2, y + h - 7, `600 11px ${FONT}`, b.chosen ? c.blue : c.ink, 200, 'center');
    }
  }
  for (const [x, y] of b.tags || []) {
    const r = tagBox(ctx, b, [x, y]);
    box(ctx, ...r, 6, b.chosen ? c.wash : c.pill);
    ctx.save();
    if (b.shielded) ctx.setLineDash([3, 2]);
    stroke(ctx, b.chosen || b.hover ? c.blue : c.faint, 1);
    ctx.restore();
    if (zoom * 9.5 > 4.5) write(ctx, b.label || 'Cable', x, y + 0.5, `600 9.5px ${FONT}`, c.ink, 90, 'center');
  }
}
export function tagBox(ctx, b, [x, y]) {
  ctx.font = `600 9.5px ${FONT}`;
  const w = Math.min(90, ctx.measureText(b.label || 'Cable').width) + 10;
  return [x - w / 2, y - 7, w, 14];
}

// ---- connectors ----
// The symbol at the right of a relay or fuse: what its pins have to do with each other. `y(i)`: the height of the pin with job i.
function drawSymbol(ctx, n, c) {
  const [w] = n.size;
  const { type } = n.component;
  const ys = new Map(n.rows.map((r) => [r.row, r.y]));
  const { pins } = n.component;
  const count = pins.length;
  if (!count || ys.size !== count) return;
  const y = (i) => ys.get(pins[i]);
  const line = (...points) => {
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    stroke(ctx, c.quiet, 1.6, null, 'round');
  };
  const x = w - 46;
  const middle = (y(0) + y(1)) / 2;
  line([w - 5, y(0)], [x, y(0)], [x, y(1)], [w - 5, y(1)]);
  if (type === 'fuse') {
    const color = fuseColor(n.component);
    box(ctx, x - 20, middle - 9, 40, 18, 4, color || c.card);
    stroke(ctx, color ? c.edge : c.quiet, 1.2);
    write(ctx, n.component.amps ? String(n.component.amps) : '?', x, middle + 0.6, `700 12.5px ${FONT}`, color ? inkOn(color) : c.ink, 36, 'center');
    return;
  }
  box(ctx, x - 13, middle - 7, 26, 14, 2, c.card);
  stroke(ctx, c.quiet, 1.5);
  line([x - 13, middle + 7], [x + 13, middle - 7]);
  const [hinge, tip] = [w - 70, w - 27];
  line([w - 5, y(2)], [hinge, y(2)]);
  for (let i = 3; i < count; i++) line([w - 5, y(i)], [tip, y(i)]);
  // At rest: on 87a, or open.
  const end = count === 5 ? [tip - 2, y(4)] : [tip - 5, y(3) - Math.sign(y(3) - y(2)) * 8];
  line([hinge, y(2)], end);
  ctx.setLineDash([3, 3]);
  line([x, middle + Math.sign(y(1) - y(0)) * 8], [x, y(2) + ((x - hinge) / (end[0] - hinge)) * (end[1] - y(2))]);
  ctx.setLineDash([]);
  for (const p of [[hinge, y(2)], ...Array.from({ length: count - 3 }, (_, i) => [tip, y(i + 3)])]) {
    ctx.beginPath();
    ctx.arc(...p, 2.6, 0, 7);
    ctx.fillStyle = c.quiet;
    ctx.fill();
  }
}
export function headParts(n) {
  const [w] = n.size;
  return { fold: [8, 13, 20, 20], less: [w - 92, 11, 24, 24], more: [w - 32, 11, 24, 24], count: [w - 68, 11, 36, 24] };
}
// `n`: the connector with { at, size, rows, chosen, hover: null | { part, row }, target: a row, wiresOf(row), pins: Set of chosen pin ids, found }
export function drawConnector(ctx, n, c, zoom) {
  const [w, h] = n.size;
  ctx.save();
  ctx.translate(...n.at);
  if (ctx.globalAlpha < 1) { // faint, but what is under it does not show through
    const was = ctx.globalAlpha;
    ctx.globalAlpha = 1;
    box(ctx, 0, 0, w, h, 9, c.sheet);
    ctx.globalAlpha = was;
  }
  if (n.chosen || (n.hover && n.hover.part !== 'row')) box(ctx, -5, -5, w + 10, h + 10, 14, n.chosen ? c.glow : c.dots);
  if (n.factory) ctx.globalAlpha *= 0.62;
  ctx.save();
  ctx.shadowColor = c.shadow;
  ctx.shadowBlur = 12 * zoom;
  ctx.shadowOffsetY = 3 * zoom;
  if (n.inside) ctx.shadowColor = 'transparent';
  box(ctx, 0, 0, w, h, 9, c.card);
  ctx.restore();
  // The housing: its latch, then the shell. A plug of a module is a part of its box, in quieter colors.
  if (n.inside) c = { ...c, shellInk: c.ink, shellQuiet: c.quiet };
  const shade = ctx.createLinearGradient(0, 0, 0, HEAD);
  shade.addColorStop(0, c.shell[0]);
  shade.addColorStop(1, c.shell[1]);
  if (!n.inside) box(ctx, w / 2 - 24, -4, 48, 8, 3, c.shell[1]);
  box(ctx, 0, 0, w, HEAD, h > HEAD ? [9, 9, 0, 0] : 9, n.inside ? c.part : shade);
  ctx.fillStyle = '#ffffff2e';
  if (!n.inside) ctx.fillRect(9, 0.8, w - 18, 1);
  const far = zoom * 12 < 5.5; // rows could not be read: one large name instead
  const under = [n.code, n.part].filter(Boolean).join(', ') || n.about;
  if (!far) {
    const p = headParts(n);
    // Fold and unfold.
    ctx.beginPath();
    const [fx, fy] = [p.fold[0] + 10, p.fold[1] + 10];
    n.collapsed ? (ctx.moveTo(fx - 2.5, fy - 4.5), ctx.lineTo(fx + 2.5, fy), ctx.lineTo(fx - 2.5, fy + 4.5)) : (ctx.moveTo(fx - 4.5, fy - 2.5), ctx.lineTo(fx, fy + 2.5), ctx.lineTo(fx + 4.5, fy - 2.5));
    stroke(ctx, c.shellQuiet, 1.8, null, 'round');
    const room = w - 34 - (n.chosen ? 100 : 76) - (n.warn ? 18 : 0);
    write(ctx, n.short || n.label || 'Unnamed', 32, under ? 16.5 : 24, `600 17px ${FONT}`, c.shellInk, room);
    if (under) write(ctx, under, 32, 34, `400 12px ${FONT}`, c.shellQuiet, room);
    if (n.component) write(ctx, ampsText(n.component.amps) || (n.component.type === 'fuse' ? 'Set amps' : `${n.count}-pin`), w - 12, 23.5, `600 ${n.component.amps ? 17 : 13}px ${FONT}`, n.component.amps ? c.shellInk : c.shellQuiet, 76, 'right');
    else if (n.chosen) {
      for (const [r, sign] of [[p.less, 0], [p.more, 1]]) {
        box(ctx, ...r, 7, n.inside ? (n.hover?.part === (sign ? 'more' : 'less') ? c.faint : c.card) : n.hover?.part === (sign ? 'more' : 'less') ? '#ffffff40' : '#ffffff1f');
        const [x, y] = [r[0] + 12, r[1] + 12];
        ctx.beginPath();
        ctx.moveTo(x - 4.5, y);
        ctx.lineTo(x + 4.5, y);
        if (sign) ctx.moveTo(x, y - 4.5), ctx.lineTo(x, y + 4.5);
        stroke(ctx, c.shellInk, 1.7, null, 'round');
      }
      write(ctx, String(n.count), p.count[0] + 18, 23.5, `600 14px ${FONT}`, c.shellInk, 40, 'center');
    } else write(ctx, `${n.count} pin${n.count === 1 ? '' : 's'}`, w - 12, 23.5, `400 12px ${FONT}`, c.shellQuiet, 70, 'right');
    if (n.warn) mark(ctx, w - (n.chosen ? 106 : 84), 23, 7, c);
  }
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, 9);
  ctx.clip();
  for (const r of n.rows) {
    const top = r.y - ROW / 2;
    const own = n.pins.has(r.pin);
    if (own || n.target === r.row || (n.hover?.row === r.row && !far) || n.found?.has(r.pin)) {
      ctx.fillStyle = n.found?.has(r.pin) ? '#f2d21b55' : own || n.target === r.row ? c.wash : c.line;
      ctx.fillRect(0, top, w, ROW);
    }
    if (far) continue;
    if (r !== n.rows[0]) {
      ctx.fillStyle = c.line;
      ctx.fillRect(0, top - 0.4, w, 0.8);
    }
    ctx.save();
    if (r.dim && !n.dim) ctx.globalAlpha *= 0.35;
    const wires = n.wiresOf(r);
    // The cavity, filled by the wire in it.
    const [x, y, wide, tall] = [9, top + 2.5, 46, ROW - 5];
    if (wires.length) {
      ctx.save();
      box(ctx, x, y, wide, tall, 4);
      ctx.clip();
      wires.slice(0, 3).forEach((v, i, all) => {
        const each = wide / all.length;
        ctx.fillStyle = wireColor(v);
        ctx.fillRect(x + i * each, y, each + 0.5, tall);
        if (paint(v.stripe)) {
          ctx.fillStyle = paint(v.stripe);
          ctx.fillRect(x + i * each, y + tall - 4.2, each + 0.5, 3);
        }
      });
      ctx.restore();
      box(ctx, x, y, wide, tall, 4);
      stroke(ctx, c.edge, 0.7);
      const striped = paint(wires[0].stripe) && wires.length < 2;
      write(ctx, r.label, x + wide / 2, y + tall / 2 + (striped ? -1.4 : 0.6), `600 ${striped ? 10.5 : 11.5}px ${FONT}`, inkOn(wireColor(wires[Math.min(1, wires.length - 1)])), wide - 5, 'center');
    } else {
      box(ctx, x, y, wide, tall, 4, r.plugged ? c.line : null);
      stroke(ctx, c.faint, 0.8);
      write(ctx, r.label, x + wide / 2, y + tall / 2 + 0.6, `500 11.5px ${FONT}`, c.quiet, wide - 5, 'center');
    }
    write(ctx, r.text || (r.plugged ? 'Plugged' : n.component ? pinHint(n.component, n.component.pins.indexOf(r.row)) : ''), 64, r.y + 0.6, `${r.text ? 500 : 400} 13px ${FONT}`, r.text ? c.ink : n.component ? c.quiet : c.faint, w - 76 - (r.warn ? 20 : 0) - (n.component ? 82 : 0));
    if (r.warn) mark(ctx, w - 15, r.y, 6, c);
    ctx.restore();
  }
  if (n.component && !far && !n.collapsed) drawSymbol(ctx, n, c);
  if (n.shown > n.rows.length && n.rows.length) { // more rows than fit: how far down this is
    const all = n.rows.length * ROW;
    box(ctx, w - 5, HEAD + (n.first / n.shown) * all + 2, 3, Math.max(12, (n.rows.length / n.shown) * all - 4), 1.5, c.faint);
  }
  ctx.restore();
  if (far) {
    // The name over two lines if that lets it be read, beside the colors of its wires.
    const tall = h > HEAD * 1.5 ? h - HEAD : HEAD;
    const left = h > HEAD * 1.5 ? 34 : 8;
    const room = w - left - 10;
    const fontOf = (size) => `600 ${size}px ${FONT}`;
    const words = [n.short || n.label || 'Unnamed', n.component ? ampsText(n.component.amps) : ''].join(' ').trim().split(/\s+/);
    const wanted = Math.min(13.5 / zoom, 90);
    ctx.font = fontOf(wanted);
    let lines = [words.join(' ')];
    if (words.length > 1 && ctx.measureText(lines[0]).width > room && tall > wanted * 2.3) {
      let best = Infinity;
      for (let i = 1; i < words.length; i++) {
        const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
        const long = Math.max(...two.map((t) => ctx.measureText(t).width));
        if (long < best) [best, lines] = [long, two];
      }
    }
    const long = Math.max(...lines.map((t) => ctx.measureText(t).width));
    const size = Math.min(wanted, (tall * 0.84) / lines.length, wanted * Math.max(0.72, Math.min(1, room / long)));
    const middle = h > HEAD * 1.5 ? HEAD + tall / 2 : h / 2;
    lines.forEach((t, i) => write(ctx, t, left + room / 2, middle + (i - (lines.length - 1) / 2) * size * 1.12, fontOf(size), h > HEAD * 1.5 ? c.ink : c.shellInk, room, 'center'));
    for (const r of n.rows) {
      const wires = n.wiresOf(r);
      ctx.fillStyle = wires.length ? wireColor(wires[0]) : c.line;
      ctx.globalAlpha *= r.dim && !n.dim ? 0.3 : 1;
      ctx.fillRect(7, r.y - 6.5, 18, 13);
      ctx.globalAlpha /= r.dim && !n.dim ? 0.3 : 1;
    }
  }
  {
    // Bare terminals, where a wire can start.
    for (const r of n.rows) {
      for (const side of [n.left && -1, n.right && 1]) {
        if (!side) continue;
        const on = n.wiresOf(r).some((v) => v.ends?.some((e) => Math.abs(e[1] - n.at[1] - r.y) < 1 && e[2] === side && Math.abs(e[0] - n.at[0] - w / 2 - side * (w / 2 + LEAD)) < 1));
        const x = side < 0 ? 0 : w;
        if (on) {
          box(ctx, side < 0 ? -LEAD : w, r.y - 2.2, LEAD, 4.4, 1, COPPER[1]);
          ctx.fillStyle = '#ffffff55';
          ctx.fillRect(side < 0 ? -LEAD : w, r.y - 1.5, LEAD, 1.1);
        } else if (!far) {
          const lit = n.hover?.row === r.row || n.target === r.row;
          ctx.beginPath();
          ctx.moveTo(x, r.y);
          ctx.lineTo(x + side * (lit ? LEAD - 2 : 5), r.y);
          stroke(ctx, lit ? c.blue : c.faint, lit ? 2.4 : 1.6, null, 'round');
        }
      }
    }
  }
  ctx.restore();
}
export function mark(ctx, x, y, r, c) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fillStyle = c.warn;
  ctx.fill();
  ctx.fillStyle = c.card;
  ctx.fillRect(x - r * 0.13, y - r * 0.6, r * 0.26, r * 0.75);
  ctx.fillRect(x - r * 0.15, y + r * 0.35, r * 0.3, r * 0.28);
}

// ---- splices and loose ends ----
// `n`: { at, type: 'splice' | 'freeEnd', kind, label, name, symbol, covered, faces: 1 | -1 (the side its wire comes in), wire, busy: { left, right }, chosen, hover, target }
export function drawEnd(ctx, n, c, zoom) {
  ctx.save();
  ctx.translate(...n.at);
  if (n.chosen || n.hover || n.target) box(ctx, -18, -13, 36, 26, 10, n.chosen || n.target ? c.glow : c.dots);
  // Handles that start a wire, on the sides that have none.
  if (zoom > 0.4) for (const [side, busy] of [[-1, n.busy.left], [1, n.busy.right]]) {
    if (busy) continue;
    ctx.beginPath();
    ctx.moveTo(side * 11, 0);
    ctx.lineTo(side * (n.hover || n.chosen ? 26 : 17), 0);
    stroke(ctx, n.hover || n.chosen ? c.blue : c.faint, n.hover || n.chosen ? 2.4 : 1.6, null, 'round');
  }
  const metal = ctx.createLinearGradient(0, -6, 0, 6);
  COPPER.forEach((color, i) => metal.addColorStop([0, 0.45, 1][i], color));
  if (n.type === 'splice') {
    // A crimped barrel, or what covers it.
    for (const side of [-1, 1]) if (n.busy[side < 0 ? 'left' : 'right']) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(side * 20, 0);
      stroke(ctx, COPPER[1], 2.6);
    }
    if (n.covered) {
      const dark = ctx.createLinearGradient(0, -7, 0, 7);
      dark.addColorStop(0, '#4b535b');
      dark.addColorStop(0.4, '#1c2024');
      box(ctx, -12, -6.5, 24, 13, 6, dark);
    } else {
      box(ctx, -10, -5.5, 20, 11, 2.4, metal);
      ctx.fillStyle = '#0003';
      for (const x of [-5.5, 3.5]) ctx.fillRect(x, -5, 2, 10);
    }
    stroke(ctx, c.edge, 0.7);
  } else {
    ctx.save();
    if (n.faces > 0) ctx.scale(-1, 1); // drawn with its wire coming in from the left
    const coat = n.wire ? wireColor(n.wire) : c.faint;
    const lead = () => {
      ctx.beginPath();
      ctx.moveTo(-26, 0);
      ctx.lineTo(-10, 0);
      stroke(ctx, rimOf(n.wire ? coat : '#888888', c), 4.1);
      stroke(ctx, coat, 3);
    };
    if (n.busy.left || n.busy.right) lead();
    if (n.kind === 'flyingLead' || n.kind === 'bare') {
      box(ctx, -12, -4, 13, 8, 2, coat);
      stroke(ctx, c.edge, 0.7);
      if (n.kind === 'bare') box(ctx, 1, -1.8, 12, 3.6, 1, COPPER[1]);
      else for (const y of [-4.4, -1.5, 1.5, 4.4]) {
        ctx.beginPath();
        ctx.moveTo(1, y * 0.4);
        ctx.quadraticCurveTo(7, y * 0.5, 13, y);
        stroke(ctx, COPPER[1], 1.4, null, 'round');
      }
    } else if (n.kind === 'cut') {
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.lineTo(-4, 0);
      stroke(ctx, coat, 3);
      for (const x of [-1, 5]) {
        ctx.beginPath();
        ctx.moveTo(x - 3, 8);
        ctx.lineTo(x + 3, -8);
        stroke(ctx, c.warn, 2, null, 'round');
      }
    } else {
      box(ctx, -13, -4, 12, 8, 1.6, '#aab3bb');
      ctx.fillStyle = '#0003';
      ctx.fillRect(-9, -3.6, 1.6, 7.2);
      ctx.beginPath();
      ctx.arc(5, 0, 6.6, 0, 7);
      stroke(ctx, '#8e989f', 5);
      stroke(ctx, '#aab3bb', 4);
    }
    ctx.restore();
  }
  const x0 = n.type === 'splice' || n.faces === undefined ? 0 : n.faces > 0 ? -5 : 5;
  if (n.symbol) symbol(ctx, n.symbol, x0, n.type === 'splice' ? 6 : 9, c);
  const name = n.symbol === 'power' && n.type !== 'splice' ? n.label : n.label || n.name;
  if (name && zoom * 12 > 6.5) {
    const font = `600 12px ${FONT}`;
    ctx.font = font;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = c.sheet;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const y = n.symbol === 'power' ? -36 : -21;
    ctx.strokeText(fit(ctx, name, 118, font), 0, y);
    write(ctx, name, 0, y, font, n.label ? c.ink : c.quiet, 118, 'center');
    if (n.warn) mark(ctx, Math.min(59, ctx.measureText(name).width / 2) + 11, y, 6, c);
  }
  if (n.list && zoom * 10.5 > 5) n.list.lines.forEach((text, i) => write(ctx, text, n.list.at[0] + 4, n.list.at[1] + 9 + i * 14, `400 10.5px ${FONT}`, c.quiet));
  ctx.restore();
}
function symbol(ctx, kind, x, y, c) {
  ctx.beginPath();
  if (kind === 'power') {
    ctx.moveTo(x, -y);
    ctx.lineTo(x, -y - 14);
    ctx.moveTo(x - 6, -y - 8);
    ctx.lineTo(x, -y - 14);
    ctx.lineTo(x + 6, -y - 8);
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + 7);
    ctx.moveTo(x - 10, y + 7);
    ctx.lineTo(x + 10, y + 7);
    if (kind === 'ground') {
      ctx.moveTo(x - 6.4, y + 11);
      ctx.lineTo(x + 6.4, y + 11);
      ctx.moveTo(x - 2.6, y + 15);
      ctx.lineTo(x + 2.6, y + 15);
    } else for (const v of [-10, -2, 6]) {
      ctx.moveTo(x + v + 4, y + 7);
      ctx.lineTo(x + v, y + 14);
    }
  }
  stroke(ctx, c.ink, 1.8, null, 'round');
}

// ---- notes and outlines ----
export function noteLines(ctx, text) {
  ctx.font = `400 13px ${FONT}`;
  return text.split('\n').flatMap((paragraph) => {
    const out = [''];
    for (const word of paragraph.split(' ')) {
      const next = out.at(-1) ? `${out.at(-1)} ${word}` : word;
      if (ctx.measureText(next).width > 200 && out.at(-1)) out.push(word);
      else out[out.length - 1] = next;
    }
    return out;
  });
}
export function noteSize(ctx, n) {
  if (n.frame) return n.frame;
  const lines = noteLines(ctx, n.text);
  return [Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20, lines.length * 17 + 13];
}
export function drawNote(ctx, n, c, zoom) {
  ctx.save();
  ctx.translate(...n.at);
  const [w, h] = n.size;
  if (n.chosen || n.hover) box(ctx, -3.5, -3.5, w + 7, h + 7, 9, n.chosen ? c.glow : c.dots);
  box(ctx, 0, 0, w, h, 6, c.note);
  if (zoom * 13 > 4.5) noteLines(ctx, n.text).forEach((l, i) => write(ctx, l, 10, 15.5 + i * 17, `400 13px ${FONT}`, c.noteInk));
  ctx.restore();
}
// The box of a module with several plugs, under the plugs: its name, and a body that holds them.
export const DEVICE = { head: 44, margin: 8 };
export function drawDevice(ctx, n, c, zoom) {
  const [w, h] = n.size;
  const { head } = DEVICE;
  ctx.save();
  ctx.translate(...n.at);
  if (n.chosen || n.hover) box(ctx, -5, -5, w + 10, h + 10, 17, n.chosen ? c.glow : c.dots);
  ctx.save();
  ctx.shadowColor = c.shadow;
  ctx.shadowBlur = 14 * zoom;
  ctx.shadowOffsetY = 4 * zoom;
  const shade = ctx.createLinearGradient(0, 0, 0, head);
  shade.addColorStop(0, c.shell[0]);
  shade.addColorStop(1, c.shell[1]);
  box(ctx, 0, 0, w, h, 13, c.shell[1]);
  ctx.restore();
  box(ctx, 0, 0, w, head, [13, 13, 0, 0], shade);
  ctx.fillStyle = '#ffffff2e';
  ctx.fillRect(13, 0.8, w - 26, 1);
  const size = Math.min(34, Math.max(19, 13.5 / zoom));
  const far = zoom * 12 < 5.5;
  write(ctx, n.name || 'Module', 16, head / 2 + 1, `600 ${size}px ${FONT}`, c.shellInk, w - (far ? 32 : 100));
  if (!far) write(ctx, `${n.plugs.length} plugs`, w - 16, head / 2 + 1, `400 13px ${FONT}`, c.shellQuiet, 80, 'right');
  ctx.restore();
}
export function drawFrame(ctx, n, c, zoom) {
  ctx.save();
  ctx.translate(...n.at);
  const [w, h] = n.size;
  box(ctx, 0, 0, w, h, 12, c.frameFill);
  ctx.setLineDash([7, 5]);
  stroke(ctx, n.chosen ? c.blue : n.hover ? c.ink : c.frame, n.chosen ? 2 : 1.4);
  ctx.setLineDash([]);
  if (n.text) {
    const font = `600 ${Math.min(22, Math.max(14, 11 / zoom))}px ${FONT}`;
    ctx.font = font;
    const long = Math.min(w - 24, ctx.measureText(n.text).width);
    ctx.fillStyle = c.sheet;
    ctx.fillRect(12, -3, long + 12, 6);
    write(ctx, n.text, 18, 0, font, n.chosen ? c.blue : c.quiet, w - 30);
  }
  if (n.chosen) {
    ctx.beginPath();
    ctx.arc(w, h, 6 / Math.min(1, zoom), 0, 7);
    ctx.fillStyle = c.sheet;
    ctx.fill();
    stroke(ctx, c.blue, 2);
  }
  ctx.restore();
}
