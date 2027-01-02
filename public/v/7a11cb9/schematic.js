// SPDX-License-Identifier: GPL-3.0-or-later
// The schematic: what connects to what. Drawn here; the engine (WebSchematic.cpp) knows where wires run.
import { COLORS, dot, el, icon, say, lengthText } from './kit.js';
import * as art from './schematicdraw.js';
import { popMenu, typer } from './floating.js';
import { startScreen } from './start.js';
import { AMPS, ampsText, readAmps } from './components.js';
import { connectorChoices, functionChoices, shortName } from './names.js';

const { HEAD, ROW, LEAD } = art;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const gap = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const plus = (p, q, k = 1) => [p[0] + k * q[0], p[1] + k * q[1]];
const snap = (p) => p.map((v) => Math.round(v / 10) * 10);
const inside = (r, p, more = 0) => p[0] >= r[0] - more && p[0] <= r[0] + r[2] + more && p[1] >= r[1] - more && p[1] <= r[1] + r[3] + more;
const KINDS = ['connectors', 'splices', 'freeEnds', 'wires', 'cables', 'notes'];
const EMPTY = { at: {}, shapes: {}, bundles: {}, sheets: [], connectors: [], splices: [], freeEnds: [], wires: [], cables: [], notes: [], devices: [], scattered: [], elsewhere: [], units: 'in', picked: { connectors: [], pins: [], splices: [], freeEnds: [], wires: [], cables: [], notes: [] } };
const NAMED = { connectors: 'connector', splices: 'splice', freeEnds: 'freeEnd', wires: 'wire', cables: 'cable' };

export const TOOLS = [
  { id: 'select', text: 'Select', keys: 'V' }, { id: 'wire', text: 'Wire', keys: 'W', title: 'Draw wires: from one pin to another' }, { line: true },
  { id: 'connector', text: 'Connector', keys: 'C' }, { id: 'splice', text: 'Splice', keys: 'S' }, { id: 'lead', text: 'Flying lead', keys: 'L' },
  { id: 'eyelet', text: 'Eyelet', keys: 'E' }, { id: 'ground', text: 'Ground', keys: 'G' }, { line: true },
  { id: 'fuse', text: 'Fuse', keys: 'U' }, { id: 'relay', text: 'Relay', keys: 'R' }, { line: true },
  { id: 'note', text: 'Note', keys: 'N' }, { id: 'outline', text: 'Outline', keys: 'O', title: 'Draw a box around parts that belong together', off: true }, { line: true }, // `off`: in the menus only
  { id: 'tidy', text: 'Tidy up', title: 'Set this sheet out afresh, with straight, short wires' }, { id: 'find', text: 'Find', keys: 'Ctrl+F' }, { id: 'fit', text: 'Zoom to fit', keys: 'F' },
];
const HINTS = {
  wire: 'Tap a pin, then where its wire goes', connector: 'Tap where the connector goes', splice: 'Tap where the splice goes', lead: 'Tap where the loose end goes',
  fuse: 'Tap where the fuse goes', relay: 'Tap where the relay goes', eyelet: 'Tap where the eyelet goes', ground: 'Tap where the ground goes', note: 'Tap where the note goes', outline: 'Drag a box around the parts',
};

export function startSchematic(box, engine, { changed }) {
  const canvas = el('canvas', { tabindex: 0, 'aria-label': 'Schematic drawing. Use the bracket keys to step through its parts.' });
  const tabs = el('nav.sheets', { 'aria-label': 'Sheets' });
  const finder = el('section.finder', { hidden: true, 'aria-label': 'Find' });
  const hint = el('p.hint', { role: 'status' });
  const colors = el('section.colors', { hidden: true, 'aria-label': 'Color of the next wire' });
  const chip = el('p.chip', { hidden: true });
  const empty = el('div.empty', { hidden: true });
  const live = el('p.unseen', { role: 'status' });
  box.append(canvas, tabs, finder, hint, colors, chip, empty, live);
  const ctx = canvas.getContext('2d');

  let data = EMPTY;
  let open = false;
  let mode = 'select';
  const cam = { x: 0, y: 0, z: 1 };
  let goal = null; // where the camera is going
  let size = [1, 1];
  let fitted = false; // the person has not moved the view yet
  let glides = new Map(); // key -> the numbers drawn now, on their way to the engine's
  let shade = new Map(); // id -> how solid it is drawn now
  let act = null; // what the pointer is doing
  let hover = null;
  let wireFrom = null; // the wire tool's first end
  let pointer = null; // drawing position of the pointer
  let looks = new Map(); // sheet id -> the camera when it was last looked at
  let found = null; // pins found: connector id -> Set of pin ids
  let blank = false; // somebody chose to start from nothing
  let mine = false; // the selection changed because of something done here
  let lastPins = 4;
  let c = art.palette(theme.isDark());

  // ---- positions ----
  const toScreen = (p) => [(p[0] - cam.x) * cam.z + size[0] / 2, (p[1] - cam.y) * cam.z + size[1] / 2];
  const toDrawing = (p) => [(p[0] - size[0] / 2) / cam.z + cam.x, (p[1] - size[1] / 2) / cam.z + cam.y];
  const spot = (event) => {
    const r = canvas.getBoundingClientRect();
    return [event.clientX - r.left, event.clientY - r.top];
  };
  const back = () => canvas.focus({ preventScroll: true });
  const picked = (kind, id) => data.picked[kind].includes(id);
  const chosen = () => KINDS.flatMap((kind) => data.picked[kind].map((id) => ({ kind, id })));
  // The plugs of the box that this connector is in, or only itself.
  const mates = (id) => data.devices.find((d) => d.plugs.includes(id))?.plugs || [id];
  const asItems = (ids) => ids.map((id) => ({ kind: 'connectors', id }));
  const movable = (kind) => kind !== 'wires' && kind !== 'cables';

  // ---- what is drawn ----
  let scene = { devices: [], connectors: [], ends: [], wires: [], cables: [], notes: [], frames: [] };
  let moving = false;
  let ease = 1;
  // Lines and places glide to where the engine says they are, all at one pace so that they stay together.
  function glide(key, target) {
    const was = glides.get(key);
    if (!was || was.length !== target.length || ease === 1) {
      glides.set(key, target);
      return target;
    }
    if (was === target) return target;
    let far = 0;
    const next = was.map((v, i) => {
      far = Math.max(far, Math.abs(target[i] - v));
      return v + (target[i] - v) * ease;
    });
    if (far < 0.15) {
      glides.set(key, target);
      return target;
    }
    moving = true;
    glides.set(key, next);
    return next;
  }
  // As glide(), for a line: the marks between its numbers stay as they are.
  function glideLine(key, target) {
    const was = glides.get(key);
    if (was && was.length === target.length && was !== target) {
      for (let i = 0; i < target.length; i += target[i] === 2 ? 7 : 3) if (was[i] !== target[i]) {
        glides.set(key, target);
        return target;
      }
    }
    return glide(key, target);
  }
  const kept = new WeakMap(); // a line's numbers -> its path and points
  const lineOf = (list) => {
    let line = kept.get(list);
    if (!line) kept.set(list, (line = { path: art.toPath(list), points: art.toPoints(list) }));
    return line;
  };
  let wireById = new Map();
  function build() {
    moving = false;
    const wires = [];
    wireById = new Map();
    const tips = new Map(); // "x,y" of a wire's end -> the wire
    for (const w of data.wires) {
      const shape = data.shapes[w.id];
      const item = { ...w, chosen: picked('wires', w.id), hover: hover?.kind === 'wires' && hover.id === w.id };
      wireById.set(w.id, item);
      if (!shape) continue;
      Object.assign(item, lineOf(glideLine(`w${w.id}`, shape.path)), { leads: shape.leads, blocked: shape.blocked, run: shape.run });
      for (const end of ['a', 'b']) if (shape[end]) {
        item[end] = glide(`${end}${w.id}`, shape[end]);
        tips.set(`${Math.round(shape[end][0])},${Math.round(shape[end][1])}`, item);
      }
      item.ends = [item.a, item.b].filter(Boolean);
      if (shape.tag) item.tag = { text: shape.tag.text, box: glide(`t${w.id}`, shape.tag.box) };
      wires.push(item);
    }
    const placeOf = (id) => glide(id, data.at[id]);
    const target = act?.reply?.onto;
    const connectors = data.connectors.filter((n) => data.at[n.id]).map((n) => ({
      ...n, ...(picked('connectors', n.id) && !data.picked.pins.length && { rows: n.rows.map((r) => ({ ...r, dim: false })) }), // the pins of what is chosen stay readable
      at: placeOf(n.id), chosen: picked('connectors', n.id) && !data.picked.pins.some((p) => p.startsWith(`${n.id}/`)), here: picked('connectors', n.id),
      hover: hover?.id === n.id ? hover : null, target: target?.id === n.id ? target.row : null, found: found?.get(n.id),
      pins: new Set([...data.picked.pins.filter((p) => p.startsWith(`${n.id}/`)).map((p) => p.slice(n.id.length + 1)), ...(wireFrom?.pin?.[0] === n.id ? [wireFrom.pin[1]] : [])]),
      wiresOf: (r) => r.wires.map((id) => wireById.get(id)).filter(Boolean),
    }));
    const ends = [...data.splices.map((n) => ({ ...n, type: 'splice', group: 'splices', reach: 20 })), ...data.freeEnds.map((n) => ({ ...n, type: 'freeEnd', group: 'freeEnds', reach: 26 }))].filter((n) => data.at[n.id]).map((n) => {
      const [x, y] = data.at[n.id].map(Math.round);
      const [left, right] = [tips.get(`${x - n.reach},${y}`), tips.get(`${x + n.reach},${y}`)];
      const middle = tips.get(`${x},${y}`);
      return { ...n, at: placeOf(n.id), busy: { left: !!left, right: !!right }, wire: left || right || middle, faces: right && !left ? 1 : left || right ? -1 : undefined, chosen: picked(n.group, n.id) || [wireFrom?.splice, wireFrom?.freeEnd].includes(n.id), hover: hover?.id === n.id, target: target?.id === n.id };
    });
    const cables = data.cables.filter((b) => data.bundles[b.id]).map((b) => {
      const shape = data.bundles[b.id];
      return { ...b, radius: shape.radius, labels: shape.labels?.map((r, i) => glide(`l${i}${b.id}`, r)), tags: shape.tags.map((p, i) => glide(`g${i}${b.id}`, p)), chosen: picked('cables', b.id), hover: hover?.id === b.id,
        ...(shape.path ? lineOf(glideLine(`c${b.id}`, shape.path)) : {}), lanes: (shape.lanes || []).map((lane, i) => ({ points: glide(`s${i}${b.id}`, lane.points), wire: wireById.get(lane.wire) })) };
    });
    // A strand's third numbers say which wire is on top: never in between.
    for (const b of cables) for (const lane of b.lanes) if (moving) lane.points = lane.points.map((v, i) => (i % 3 === 2 ? Math.round(v) : v));
    const all = data.notes.filter((n) => data.at[n.id]).map((n) => ({ ...n, at: placeOf(n.id), size: act?.kind === 'size' && act.id === n.id ? act.size : art.noteSize(ctx, n), chosen: picked('notes', n.id), hover: hover?.id === n.id }));
    const devices = data.devices.map((d) => {
      const plugs = d.plugs.map((id) => connectors.find((n) => n.id === id)).filter(Boolean);
      const { head, margin } = art.DEVICE;
      const last = plugs.at(-1);
      const whole = plugs.every((n) => n.chosen);
      for (const n of plugs) {
        n.inside = true;
        n.short = shortName(n.label, d.name);
        if (whole) n.chosen = false; // the box lights up instead
      }
      return { ...d, id: `device ${d.plugs[0]}`, at: plus(plugs[0].at, [-margin, -head]), size: [plugs[0].size[0] + 2 * margin, last.at[1] + last.size[1] + margin + head - plugs[0].at[1]],
        chosen: whole, hover: hover?.kind === 'device' && hover.plugs.includes(d.plugs[0]), dim: plugs.every((n) => n.dim) };
    });
    scene = { devices, connectors, ends, wires, cables, notes: all.filter((n) => !n.frame), frames: all.filter((n) => n.frame) };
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
    let again = false;
    if (act?.dirty) follow(dt) && (again = true);
    ease = still.matches ? 1 : 1 - Math.exp(-dt / (act ? 26 : 55));
    if (goal) {
      const pace = still.matches ? 1 : 1 - Math.exp(-dt / 55);
      for (const k of ['x', 'y', 'z']) cam[k] += (goal[k] - cam[k]) * pace;
      if (Math.abs(goal.z / cam.z - 1) < 0.002 && gap([goal.x, goal.y], [cam.x, cam.y]) * cam.z < 0.4) {
        Object.assign(cam, goal);
        goal = null;
      } else again = true;
    }
    build();
    again ||= moving;
    const solid = (item) => {
      const target = item.dim && act?.kind !== 'wire' && mode !== 'wire' ? 0.2 : 1; // all of it, to see where a wire can go
      const was = shade.get(item.id) ?? target;
      const next = Math.abs(was - target) < 0.01 ? target : was + (target - was) * Math.max(ease, 0.2);
      shade.set(item.id, next);
      again ||= next !== target;
      return next;
    };
    const ratio = devicePixelRatio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = c.sheet;
    ctx.fillRect(0, 0, ...size);
    dots();
    ctx.translate(size[0] / 2, size[1] / 2);
    ctx.scale(cam.z, cam.z);
    ctx.translate(-cam.x, -cam.y);
    const [x0, y0] = toDrawing([0, 0]);
    const [x1, y1] = toDrawing(size);
    const seen = (at, w, h, more = 40) => at[0] + w + more > x0 && at[0] - more < x1 && at[1] + h + more > y0 && at[1] - more < y1;
    const put = (item, how, ...rest) => {
      ctx.globalAlpha = solid(item);
      how(ctx, item, c, cam.z, ...rest);
    };
    for (const n of scene.frames) put(n, art.drawFrame);
    const order = (w) => (w.chosen ? 3 : w.hover ? 2 : w.dim ? 0 : 1);
    for (const w of [...scene.wires].sort((a, b) => order(a) - order(b))) put(w, art.drawWire);
    for (const b of scene.cables) put(b, art.drawCable);
    for (const n of scene.devices) if (seen(n.at, ...n.size)) put(n, art.drawDevice);
    for (const n of scene.ends) if (seen(n.at, 0, 0, 90)) put(n, art.drawEnd);
    for (const n of scene.connectors) if (seen(n.at, ...n.size)) put(n, art.drawConnector);
    for (const n of scene.notes) if (seen(n.at, ...n.size)) put(n, art.drawNote);
    ctx.globalAlpha = 1;
    preview();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    over();
    typing.put();
    if (again) draw();
  }
  function dots() {
    let step = 20;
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
  // The wire being drawn, or the thing about to be put down.
  function preview() {
    if (act?.kind === 'wire' && act.reply) {
      for (const list of act.reply.paths || []) {
        ctx.save();
        ctx.strokeStyle = act.reply.why ? c.warn : c.blue;
        ctx.lineWidth = Math.max(3, 2 / cam.z);
        ctx.lineCap = 'round';
        if (!act.reply.onto) ctx.setLineDash([7, 6]);
        ctx.stroke(art.toPath(list));
        ctx.restore();
      }
    }
    if (act?.kind === 'frame' && act.moved) art.drawFrame(ctx, { at: act.box.slice(0, 2), size: act.box.slice(2), text: '', chosen: false, hover: true }, c, cam.z);
    if (!pointer || act || typing.open) return;
    ctx.globalAlpha = 0.55;
    const at = snap(pointer);
    if (mode === 'connector') {
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = c.blue;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(...connectorSpot(at), 300, HEAD + ROW * lastPins, 9);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (['splice', 'lead', 'eyelet', 'ground'].includes(mode)) {
      art.drawEnd(ctx, { at, type: mode === 'splice' ? 'splice' : 'freeEnd', kind: mode === 'lead' ? 'flyingLead' : 'eyelet', symbol: mode === 'ground' ? 'ground' : '', busy: {} }, c, cam.z);
    }
    ctx.globalAlpha = 1;
  }
  const connectorSpot = (at) => snap([at[0] - 150, at[1] - 20]);

  // Grips, guides and the selection box: screen size.
  let grips = [];
  function over() {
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
      const w = all[0].kind === 'wires' && scene.wires.find((x) => x.id === all[0].id);
      if (w) for (const end of ['a', 'b']) if (w[end]) {
        const p = toScreen(w[end]);
        circle(p, 5.5, c.sheet, c.blue);
        grips.push({ p, does: 'end', id: w.id, endB: end === 'b' });
      }
      const f = all[0].kind === 'notes' && scene.frames.find((x) => x.id === all[0].id);
      if (f) grips.push({ p: toScreen(plus(f.at, f.size)), does: 'size', id: f.id });
    }
    // The name of the wire in question, by its longest level stretch.
    const w = scene.wires.find((x) => x.chosen) && all.length === 1 ? scene.wires.find((x) => x.chosen) : !act && hover?.kind === 'wires' ? scene.wires.find((x) => x.id === hover.id) : null;
    if (w && !act && !typing.open) {
      const text = [w.name || 'Unnamed wire', /^0 mm/.test(w.gauge) ? '' : w.gauge].filter(Boolean).join('  ');
      let best = null;
      w.points.forEach((p, i, list) => {
        const q = list[i + 1];
        if (!q || Math.abs(p[1] - q[1]) > 1) return;
        const [a, b] = [toScreen(p), toScreen(q)];
        const [from, to] = [Math.max(0, Math.min(a[0], b[0])), Math.min(size[0], Math.max(a[0], b[0]))];
        if (a[1] > 40 && a[1] < size[1] - 40 && (!best || to - from > best.long)) best = { long: to - from, at: [(from + to) / 2, a[1]] };
      });
      if (best && best.long > 40) {
        ctx.font = '600 12.5px Barlow';
        const wide = ctx.measureText(text).width + 18;
        ctx.beginPath();
        ctx.roundRect(best.at[0] - wide / 2, best.at[1] - 32, wide, 22, 11);
        ctx.fillStyle = c.pill;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = c.line;
        ctx.stroke();
        ctx.fillStyle = w.name ? c.ink : c.quiet;
        ctx.textBaseline = 'middle';
        ctx.fillText(text, best.at[0] - wide / 2 + 9, best.at[1] - 20.5);
      }
    }
    for (const [from, to] of act?.guides || []) {
      ctx.beginPath();
      ctx.moveTo(...toScreen(from));
      ctx.lineTo(...toScreen(to));
      ctx.strokeStyle = c.blue;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (act?.kind === 'box') {
      const r = boxOf(act.from, act.to);
      ctx.fillStyle = theme.isDark() ? '#7aa7f722' : '#1f5fd614';
      ctx.strokeStyle = c.blue;
      ctx.lineWidth = 1;
      ctx.fillRect(...r);
      ctx.strokeRect(r[0] + 0.5, r[1] + 0.5, r[2], r[3]);
    }
  }
  const boxOf = (p, q) => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])];

  // ---- what is under the pointer ----
  function under(p, touch = false) {
    const grip = grips.find((h) => gap(h.p, p) < (touch ? 22 : 11));
    if (grip) return { grip };
    const q = toDrawing(p);
    const slack = (touch ? 12 : 4) / cam.z;
    for (const n of scene.connectors.toReversed()) {
      const [x, y] = plus(q, n.at, -1);
      const [w, h] = n.size;
      if (y < -4 || y > h || x < -LEAD - slack || x > w + LEAD + slack) continue;
      if (y < HEAD) {
        if (x < 0 || x > w) continue;
        const parts = art.headParts(n);
        const part = inside(parts.fold, [x, y], 5) ? 'fold' : n.component ? (x > w - 84 ? 'amps' : null) : n.chosen ? ['less', 'more', 'count'].find((k) => inside(parts[k], [x, y], touch ? 5 : 2)) : null;
        return { kind: 'connectors', id: n.id, part: part || 'head', n };
      }
      const r = n.rows.find((v) => y >= v.y - ROW / 2 && y < v.y + ROW / 2);
      if (!r || (x < 0 && !n.left) || (x > w && !n.right)) continue;
      return { kind: 'connectors', id: n.id, part: 'row', row: r.row, pin: r.pin, r, n, column: x < 62 ? 'label' : 'circuitText', edge: x < 0 || x > w || (touch && (x < 58 || x > w - 20)) };
    }
    for (const n of scene.ends) {
      const [x, y] = plus(q, n.at, -1);
      if (Math.abs(x) > 27 + slack || Math.abs(y) > 11 + slack) continue;
      return { kind: n.group, id: n.id, n, lead: x < -12 && !n.busy.left ? 'left' : x > 12 && !n.busy.right ? 'right' : null };
    }
    const note = scene.notes.findLast((n) => inside([...n.at, ...n.size], q));
    if (note) return { kind: 'notes', id: note.id, n: note };
    const device = scene.devices.find((n) => inside([...n.at, ...n.size], q));
    if (device) return { kind: 'device', id: device.id, plugs: device.plugs, n: device };
    for (const w of scene.wires) if (w.tag && inside(w.tag.box, q, slack)) return { kind: 'wires', id: w.id, tag: true, w };
    for (const b of scene.cables) if (b.tags?.some((t) => inside(art.tagBox(ctx, b, t), q, slack)) || (b.points && art.awayFrom(b.points, q) < b.radius + 3 + slack)) return { kind: 'cables', id: b.id, b };
    let best = null;
    for (const w of scene.wires) {
      if (w.leads) continue;
      const off = art.awayFrom(w.points, q) - (w.chosen ? 1 : 0);
      if (off < 2 + slack && (!best || off < best.off)) best = { off, w };
    }
    if (best) return { kind: 'wires', id: best.w.id, w: best.w };
    const frame2 = scene.frames.findLast((n) => inside([...n.at, ...n.size], q, 5 + slack) && (!inside([n.at[0] + 6, n.at[1] + 6, n.size[0] - 12, n.size[1] - 12], q, -slack) || (n.text && q[1] < n.at[1] + 14 && q[0] < n.at[0] + 200)));
    return frame2 ? { kind: 'notes', id: frame2.id, n: frame2, frame: true } : null;
  }
  // Where a wire dropped here goes: onto the pin or lead close by, if there is one.
  function dropPoint(p, touch) {
    const q = toDrawing(p);
    const near = (touch ? 26 : 10) / cam.z;
    let best = null;
    const offer = (at, off) => off < near && (!best || off < best.off) && (best = { at, off });
    for (const n of scene.connectors) {
      const [x, y] = plus(q, n.at, -1);
      for (const r of n.rows) {
        const off = Math.hypot(Math.max(-LEAD - x, 0, x - n.size[0] - LEAD), Math.max(Math.abs(y - r.y) - ROW / 2, 0));
        offer([n.at[0] + Math.max(4, Math.min(n.size[0] - 4, x)), n.at[1] + r.y], off);
      }
    }
    for (const n of scene.ends) {
      const [x, y] = plus(q, n.at, -1);
      const side = x < -9 ? -1 : x > 9 ? 1 : 0;
      offer([n.at[0] + side * (n.reach - 4), n.at[1]], Math.hypot(Math.max(Math.abs(x) - n.reach, 0), Math.max(Math.abs(y) - 8, 0)));
    }
    return best?.at || q;
  }
  const startOf = (hit) => {
    if (hit?.part === 'row') return { pin: [hit.id, hit.pin] };
    if (hit?.kind === 'splices') return { splice: hit.id, lead: hit.lead };
    if (hit?.kind === 'freeEnds') return { freeEnd: hit.id, lead: hit.lead };
    return null;
  };

  // ---- changes ----
  const send = async (op, change = {}) => {
    mine = true;
    const reply = await engine.ask({ ...change, op: `schematic.${op}` });
    update();
    if (reply?.note) say(reply.note);
    return reply;
  };
  const now = (op, change = {}) => engine.now({ ...change, op: `schematic.${op}` });
  const edit = async (change) => {
    mine = true;
    const done = await engine.change(change);
    update();
    return done;
  };
  // Takes over where things are while they are dragged.
  const take = (reply) => {
    if (reply?.at) data.at = reply.at;
    if (reply?.wires) data.shapes = reply.wires;
    if (reply?.cables) data.bundles = reply.cables;
  };
  // `list`: { kind, id, pin }
  const select = (list) => {
    const change = { pins: list.filter((x) => x.pin).map((x) => `${x.id}/${x.pin}`) };
    for (const kind of KINDS) change[kind] = [...new Set(list.filter((x) => x.kind === kind).map((x) => x.id))];
    return send('select', change);
  };
  const setMode = (next) => {
    if (next === 'fit') return fit();
    if (next === 'find') return openFinder();
    if (next === 'tidy') return void send('tidy').then(() => {
      fit();
      say('Undo brings the old places back.');
    });
    if (next === 'outline' && chosen().some((x) => movable(x.kind))) return outlineChosen();
    mode = next;
    wireFrom = null;
    if (act?.kind === 'wire') act = null;
    chip.hidden = true;
    hint.textContent = HINTS[mode] || '';
    canvas.classList.toggle('placing', mode !== 'select');
    drawColors();
    changed();
    draw();
  };

  // ---- the next wire's colors ----
  let striping = false;
  function drawColors() {
    colors.hidden = mode !== 'wire';
    box.classList.toggle('wiring', mode === 'wire');
    if (colors.hidden || !data.next) return;
    const { base, stripe, gauge } = data.next;
    const now2 = striping ? stripe : base;
    const pick = (code) => {
      now('next', { [striping ? 'stripe' : 'base']: code });
      update();
      back();
    };
    const button = (code, name, color) => {
      const b = el('button', { type: 'button', title: name, 'aria-label': `${striping ? 'Stripe' : 'Wire'}: ${name}`, 'aria-pressed': code.toUpperCase() === (now2 || '').toUpperCase(), class: code ? null : 'none', onclick: () => pick(code) });
      b.style.setProperty('--c', color);
      return b;
    };
    colors.replaceChildren(el('div.which', {}, ...[[false, 'Wire'], [true, 'Stripe']].map(([v, text]) => el('button', { type: 'button', 'aria-pressed': striping === v, onclick: () => {
      striping = v;
      drawColors();
    } }, v ? null : dot(base, stripe), text))), el('div.swatches', {}, striping ? button('', 'No stripe', 'transparent') : null, Object.entries(COLORS).map(([code, [name, color]]) => button(code, name, color))), el('span', {}, gauge));
  }

  // ---- typing on the drawing ----
  const typing = typer(box, { place: toScreen, size: () => size, back });
  // Moves the view so that this can be read and typed in.
  function bring(rect, least = 0) {
    const z = Math.max((goal || cam).z, least);
    const from = goal || cam;
    const half = [size[0] / 2 / z, size[1] / 2 / z];
    const [mx, my] = [Math.min(60 / z, half[0] / 3), Math.min(110 / z, half[1] / 3)];
    const clamp = (at, near, low, high, m) => (high - low > 2 * (near - m) ? (low + high) / 2 : Math.max(high - near + m, Math.min(low + near - m, at)));
    const next = { z, x: clamp(from.x, half[0], rect[0], rect[0] + rect[2], mx), y: clamp(from.y, half[1], rect[1], rect[1] + rect[3], my) };
    if (next.z === from.z && gap([next.x, next.y], [from.x, from.y]) < 1) return;
    goal = next;
    fitted = false;
    draw();
  }
  function typeCell(id, row, field) {
    const n = data.connectors.find((x) => x.id === id);
    const i = n?.rows.findIndex((r) => r.row === row) ?? -1;
    if (i < 0) return;
    const r = n.rows[i];
    const at = data.at[id];
    const left = field === 'label' ? 4 : 59;
    bring([at[0], at[1] + r.y - ROW, 300, 2 * ROW], size[0] < 700 ? Math.min(1.1, (size[0] - 24) / 330) : 0.9);
    const go = (by) => n.rows[i + by] && (() => typeCell(id, n.rows[i + by].row, field));
    typing.type({
      at: () => plus(glides.get(id) || at, [left, r.y]), value: field === 'label' ? r.label : r.text, label: field === 'label' ? `Pin ${r.label} number` : `Circuit on pin ${r.label}`,
      cell: { width: () => (field === 'label' ? 80 : 236) * cam.z }, choices: field === 'label' ? null : () => functionChoices(engine.choices({ what: 'functions' }).map((c) => c.value)),
      next: go(1), up: go(-1), done: (text) => edit({ op: 'pins', id, cells: [{ row, field, text }] }),
    });
  }
  function typeName(kind, id) {
    const n = data[kind].find((x) => x.id === id);
    if (!n) return;
    if (kind === 'notes') return typeNote(id);
    const wire = kind === 'wires';
    typing.type({
      at: () => {
        if (kind === 'connectors') return plus(glides.get(id) || data.at[id], [150, 23]);
        if (data.at[id]) return plus(data.at[id], [0, -22]);
        const list = scene.wires.find((x) => x.id === id)?.points || scene.cables.find((x) => x.id === id)?.points || [[cam.x, cam.y]];
        return list[list.length >> 1];
      },
      value: (wire ? n.name : n.label) || '', label: wire ? 'What is it for?' : 'Name',
      choices: wire ? () => functionChoices(engine.choices({ what: 'functions' }).map((c) => c.value), n.name)
        : kind === 'connectors' ? () => connectorChoices(data.connectors.map((c) => c.label), n.label) : null,
      done: (text) => wire ? edit({ op: 'nameWires', wires: [{ id, name: text }] }) : edit({ op: 'set', kind: NAMED[kind], ids: [id], set: { [wire ? 'name' : 'label']: text } }),
    });
  }
  function typeCount(id) {
    const n = data.connectors.find((x) => x.id === id);
    typing.type({ at: () => plus(data.at[id], [250, 23]), value: String(n.count), unitText: 'pins', label: 'How many pins', done: (text) => /^\d+$/.test(text.trim()) && edit({ op: 'pinCount', id, count: Number(text) }) });
  }
  function typeAmps(id, then) {
    const n = data.connectors.find((x) => x.id === id);
    if (!n?.component) return;
    typing.type({ at: () => plus(data.at[id], [150, 23]), value: n.component.amps || '', unitText: 'A', label: n.component.type === 'fuse' ? 'Fuse size' : 'Relay rating', choices: () => AMPS.map((v) => ({ value: String(v) })),
      done: async (text) => {
        const amps = readAmps(text);
        if (amps) await edit({ op: 'component', id, set: { amps } });
        else if (text.trim()) say('Type the amps as a number, such as 15.', true);
        if (then) setTimeout(() => typing.open || then(), 60);
      } });
  }
  function typeNote(id, at) {
    const n = data.notes.find((x) => x.id === id);
    typing.type({ at: () => (n ? plus(data.at[id], n.frame ? [90, 0] : [100, 20]) : at), value: n?.text || '', label: n?.frame ? 'Title' : 'Note', area: !n?.frame, done: (text) => send('note', { id: id || '', at, text }) });
  }
  function typeShownPins(id) {
    const n = data.connectors.find((x) => x.id === id);
    typing.type({ at: () => plus(data.at[id], [150, 23]), value: n.only || '', cell: { width: () => 260, title: true }, label: 'Pins on this sheet, such as 1-25, 61', done: (text) => send('showPins', { id, text }) });
  }
  async function outlineChosen() {
    const boxes = [...scene.connectors, ...scene.notes, ...scene.ends.map((n) => ({ ...n, at: plus(n.at, [-60, -30]), size: [120, 60] }))].filter((n) => n.chosen || n.here).map((n) => [...n.at, ...n.size]);
    const [x0, y0] = [0, 1].map((i) => Math.min(...boxes.map((b) => b[i])) - 20);
    const [x1, y1] = [0, 1].map((i) => Math.max(...boxes.map((b) => b[i] + b[i + 2])) + 20);
    const reply = await send('outline', { at: [x0, y0 - 10], size: [x1 - x0, y1 - y0 + 10] });
    if (reply?.added) typeNote(reply.added);
  }
  async function put(kind, q) {
    if (kind === 'note') return typeNote('', snap(q));
    if (kind === 'relay' || kind === 'fuse') {
      const id = (await send('add', { kind, at: connectorSpot(q) }))?.added;
      return id && (kind === 'fuse' ? typeAmps(id, () => typeName('connectors', id)) : typeName('connectors', id));
    }
    if (kind !== 'connector') return send('add', { kind, at: snap(q) });
    const at = connectorSpot(q);
    const add = (text) => {
      lastPins = Math.max(1, Math.min(999, parseInt(text, 10) || lastPins));
      // Then what it is. Escape keeps the plain name.
      return send('add', { kind, at, pins: lastPins }).then((reply) => setTimeout(() => {
        const made = data.picked.connectors.at(-1);
        if (made && !typing.open) typeName('connectors', made);
        return reply;
      }, 60));
    };
    // Enter takes the number as it is, too.
    let done = false;
    typing.type({ at: () => plus(at, [150, 23]), value: '', unitText: 'pins', label: 'How many pins', done: (text) => ((done = true), add(text)) });
    const input = box.querySelector('.typing input');
    input.placeholder = lastPins;
    input.inputMode = 'numeric';
    input.addEventListener('keydown', (event) => event.key === 'Enter' && setTimeout(() => done || add('')), true);
  }

  // ---- finding ----
  let results = [];
  let resultAt = -1;
  function openFinder() {
    if (finder.hidden) {
      const input = el('input', { type: 'search', placeholder: 'Connector, pin or circuit', 'aria-label': 'Find a connector, pin or circuit', oninput: () => search(input.value), onkeydown: (event) => {
        event.stopPropagation();
        if (event.key === 'Escape') closeFinder();
        else if (['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
          event.preventDefault();
          if (results.length) show(results[(resultAt = (resultAt + (event.key === 'ArrowUp' || event.shiftKey ? -1 : 1) + results.length) % results.length)]);
        }
      } });
      finder.replaceChildren(el('header', {}, icon('search'), input, el('button.quiet', { type: 'button', 'aria-label': 'Close', onclick: closeFinder }, icon('close'))), el('ul'));
      finder.hidden = false;
    }
    finder.querySelector('input').focus();
    finder.querySelector('input').select();
  }
  function closeFinder() {
    finder.hidden = true;
    found = null;
    results = [];
    now('find', { text: '' });
    back();
    draw();
  }
  function search(text) {
    results = now('find', { text: text.trim() })?.found || [];
    resultAt = -1;
    found = new Map();
    for (const r of results) if (r.pinId) found.set(r.id, (found.get(r.id) || new Set()).add(r.pinId));
    listResults(text);
    draw();
  }
  function listResults(text) {
    const many = data.sheets.length > 1;
    finder.querySelector('ul').replaceChildren(...(text.trim() && !results.length ? [el('li.none', {}, 'Nothing found')] : results.slice(0, 80).map((r, i) => el('li', {}, el('button', { type: 'button', 'aria-current': i === resultAt || null, onclick: () => {
      resultAt = i;
      show(r);
    } }, el('strong', {}, r.pin ? `${r.label} : ${r.pin}` : r.label), el('span', {}, r.text), many ? el('small', {}, r.sheetName) : null)))));
    finder.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }
  async function show(r) {
    await send('reveal', { id: r.id, sheet: r.sheet, row: r.row });
    await select([{ kind: 'connectors', id: r.id, pin: r.pinId || null }]);
    const n = data.connectors.find((x) => x.id === r.id);
    const y = n?.rows.find((v) => v.row === r.row)?.y;
    if (n) bring(y === undefined ? [...data.at[r.id], ...n.size] : [data.at[r.id][0], data.at[r.id][1] + y - 60, 300, 120], 0.8);
    listResults(finder.querySelector('input')?.value || '');
  }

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
    const z = Math.max(0.06, Math.min(5, from.z * factor));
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
  const giveUp = () => {
    if (act?.kind === 'drag') take(now('undrag')), update();
    if (act?.kind === 'run') now('undrag'), update();
    act = null;
    chip.hidden = true;
    draw();
  };
  canvas.onpointerdown = (event) => {
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    const p = spot(event);
    const touch = event.pointerType === 'touch';
    if (touch) fingers.set(event.pointerId, p);
    if (fingers.size === 2) {
      clearTimeout(pressTimer);
      giveUp();
      pinch = [...fingers.values()];
      return;
    }
    if (fingers.size > 2 || act) return;
    if (event.button === 1 || (space && !event.button)) {
      moveCamera();
      act = { kind: 'pan', from: p, cam: { ...cam } };
      return;
    }
    if (event.button) return;
    const hit = under(p, touch);
    const start = { p, touch, hit, moved: false, shift: event.shiftKey, more: event.shiftKey || event.ctrlKey || event.metaKey };
    if (mode === 'outline') return void (act = { ...start, kind: 'frame', at: toDrawing(p), box: [...toDrawing(p), 0, 0] });
    if (mode !== 'select') return void (act = { ...start, kind: 'tap' });
    act = { ...start, kind: 'press' };
    if (touch) pressTimer = setTimeout(() => {
      if (act?.kind !== 'press' || act.moved) return;
      act = null;
      navigator.vibrate?.(8);
      openMenu(p, hit, true);
    }, 480);
  };

  canvas.onpointermove = (event) => {
    const p = spot(event);
    const touch = event.pointerType === 'touch';
    pointer = touch ? null : toDrawing(p);
    if (fingers.has(event.pointerId)) fingers.set(event.pointerId, p);
    if (pinch) {
      const at = [...fingers.values()];
      if (at.length < 2) return;
      const middle = (l) => [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2];
      const [was, is] = [middle(pinch), middle(at)];
      zoomAt(was, gap(...at) / (gap(...pinch) || 1));
      cam.x -= (is[0] - was[0]) / cam.z;
      cam.y -= (is[1] - was[1]) / cam.z;
      pinch = at;
      return draw();
    }
    if (!act) {
      if (touch) return;
      if (wireFrom) {
        act = { kind: 'wire', from: wireFrom, p, dirty: true, tapped: true };
        return draw();
      }
      const hit = under(p);
      const next = hit?.grip ? null : hit;
      if (next?.id !== hover?.id || next?.row !== hover?.row || next?.part !== hover?.part) {
        hover = next;
        draw();
      } else if (mode !== 'select') draw();
      const w = hit?.kind === 'wires' && scene.wires.find((x) => x.id === hit.id);
      canvas.title = hit?.r?.warn || (hit?.n?.group && hit.n.warn) || (w && w.blocked ? 'No way around the connectors: move something to clear its path' : '');
      canvas.style.cursor = mode !== 'select' ? '' : hit?.grip ? (hit.grip.does === 'size' ? 'nwse-resize' : 'grab') : hit?.part === 'row' || hit?.lead ? 'crosshair' : w && !hit.tag && w.run !== undefined && w.chosen ? 'ew-resize' : hit ? 'pointer' : '';
      return;
    }
    if (act.kind === 'wire' && act.tapped) {
      act.p = p;
      act.dirty = true;
      return draw();
    }
    if (!act.moved && act.p && gap(act.p, p) < (touch ? 9 : 4)) return;
    if (!act.moved) {
      clearTimeout(pressTimer);
      act.moved = true;
      if (act.kind === 'press') begin(act, touch, event);
      else if (act.kind === 'tap') {
        const from = mode === 'wire' && startOf(act.hit);
        act = from ? { kind: 'wire', from, moved: true, touch } : { kind: 'pan', from: act.p, cam: { ...cam }, moved: true };
      }
    }
    if (act.kind === 'pan') {
      moveCamera();
      cam.x = act.cam.x - (p[0] - act.from[0]) / cam.z;
      cam.y = act.cam.y - (p[1] - act.from[1]) / cam.z;
    } else if (act.kind === 'box') act.to = p;
    else if (act.kind === 'frame') act.box = boxOf(snap(act.at), snap(toDrawing(p)));
    else {
      act.p = p;
      act.alt = event.altKey;
      act.dirty = true;
    }
    draw();
  };
  function begin(from, touch, event) {
    const { hit, p } = from;
    const pan = () => (act = { kind: 'pan', from: p, cam: { ...cam }, moved: true });
    if (hit?.grip) {
      if (hit.grip.does === 'end') act = { kind: 'wire', from: { wire: hit.grip.id, endB: hit.grip.endB }, moved: true, touch };
      else act = { kind: 'size', id: hit.grip.id, moved: true, size: data.notes.find((n) => n.id === hit.grip.id).frame };
      return;
    }
    const pinPicked = hit?.pin && data.picked.pins.includes(`${hit.id}/${hit.pin}`);
    if (hit?.part === 'row' && (!touch || hit.edge || pinPicked)) act = { kind: 'wire', from: startOf(hit), moved: true, touch };
    else if (hit?.lead) act = { kind: 'wire', from: startOf(hit), moved: true, touch };
    else if (hit && movable(hit.kind) && !(touch && hit.part === 'row')) {
      // Whatever plug of a box is dragged, the whole box comes along.
      const box2 = hit.kind === 'device' ? hit.plugs : hit.kind === 'connectors' ? mates(hit.id) : null;
      const list = box2 ? asItems(box2) : [hit];
      if (!list.every((x) => picked(x.kind, x.id))) select(list.some((x) => picked(x.kind, x.id)) ? [...chosen().filter((x) => !list.some((y) => y.id === x.id)), ...list] : list);
      const id = list[0].id;
      act = { kind: 'drag', id, grab: toDrawing(p), start: data.at[id], moved: true, touch };
      act.others = [...scene.connectors, ...scene.ends].filter((n) => !picked(n.group || 'connectors', n.id) && !list.some((x) => x.id === n.id)).map((n) => ({ at: data.at[n.id], connector: !n.group }));
      act.connector = !!box2;
      hover = null;
    } else if (hit?.kind === 'wires' && hit.w.run !== undefined && !hit.tag && (!touch || picked('wires', hit.id))) {
      if (!picked('wires', hit.id)) select([hit]);
      act = { kind: 'run', id: hit.id, x: hit.w.run, grab: toDrawing(p)[0], moved: true };
    } else if (touch || space) pan();
    else act = { ...from, kind: 'box', from: p, to: p, moved: true };
    void event;
  }
  // Once a frame while something is dragged. True to go on, at the edge where the view moves along.
  function follow(dt) {
    act.dirty = false;
    let edge = false;
    if (['wire', 'drag'].includes(act.kind) && act.moved) {
      const m = act.touch ? 34 : 24;
      const push = [0, 1].map((i) => (act.p[i] < m ? act.p[i] - m : act.p[i] > size[i] - m ? act.p[i] - size[i] + m : 0));
      if (push[0] || push[1]) {
        moveCamera();
        cam.x += (push[0] * dt * 0.022) / cam.z;
        cam.y += (push[1] * dt * 0.022) / cam.z;
        act.dirty = edge = true;
      }
    }
    const q = toDrawing(act.p);
    if (act.kind === 'wire') {
      act.at = dropPoint(act.p, act.touch);
      act.reply = now('aim', { from: act.from, at: act.at });
      tell();
    } else if (act.kind === 'drag') {
      let by = plus(q, act.grab, -1);
      act.guides = [];
      if (!act.alt) {
        // In line with something else, else on the grid.
        const want = plus(act.start, by);
        const end = snap(want);
        for (const i of [0, 1]) {
          const near = act.others.filter((o) => o.connector === act.connector && Math.abs(o.at[i] - want[i]) < 7 / cam.z).sort((a, b) => Math.abs(a.at[i] - want[i]) - Math.abs(b.at[i] - want[i]))[0];
          if (near) {
            end[i] = near.at[i];
            act.guides.push([near.at, i]);
          }
        }
        act.guides = act.guides.map(([at, i]) => [at, i ? [end[0], at[1]] : [at[0], end[1]]]);
        by = plus(end, act.start, -1);
      }
      if (!act.by || gap(act.by, by) > 0.01) take(now('drag', { by }));
      act.by = by;
    } else if (act.kind === 'run') {
      const x = Math.round((act.x + q[0] - act.grab) / 10) * 10;
      if (x !== act.last) take(now('run', { id: act.id, x }));
      act.last = x;
    } else if (act.kind === 'size') {
      const at = data.at[act.id];
      const end = snap(q);
      act.size = [Math.max(60, end[0] - at[0]), Math.max(40, end[1] - at[1])];
    }
    return edge;
  }
  // Says what the wire would land on: a finger hides it.
  function tell() {
    const r = act.reply;
    const onto = r?.name;
    chip.hidden = !r || (!onto && !r.why);
    chip.className = r?.why ? 'chip bad' : 'chip';
    chip.textContent = r?.why || onto || '';
    chip.style.left = `${Math.max(90, Math.min(size[0] - 90, act.p[0]))}px`;
    chip.style.top = `${Math.max(44, act.p[1] - (act.touch ? 62 : 30))}px`;
  }

  const release = (event) => {
    clearTimeout(pressTimer);
    fingers.delete(event.pointerId);
    if (pinch) {
      if (fingers.size < 2) pinch = null;
      return;
    }
    if (act?.kind === 'wire' && act.tapped) return void tapWire(spot(event), event.pointerType === 'touch');
    if (event.type === 'pointercancel') return giveUp();
    if (act?.dirty) follow(0);
    const was = act;
    if (!was) return;
    act = null;
    chip.hidden = true;
    const p = spot(event);
    if (was.kind === 'tap') mode === 'wire' ? tapWire(p, was.touch) : tapPlace(p);
    else if (was.kind === 'press') tapped(was, p);
    else if (was.kind === 'wire') {
      if (was.at) send('connect', { from: was.from, at: was.at });
    } else if (was.kind === 'drag') send('drop');
    else if (was.kind === 'run') send('run', { id: was.id, done: true });
    else if (was.kind === 'size') send('outline', { id: was.id, at: data.at[was.id], size: was.size });
    else if (was.kind === 'frame') {
      const [x, y, w, h] = was.moved && was.box[2] > 20 && was.box[3] > 20 ? was.box : [...snap(plus(was.at, [-160, -100])), 320, 200];
      setMode('select');
      send('outline', { at: [x, y], size: [w, h] }).then((reply) => reply?.added && typeNote(reply.added));
    } else if (was.kind === 'box') {
      const r = boxOf(toDrawing(was.from), toDrawing(was.to));
      const holds = (at, w = 0, h = 0) => inside(r, at) && inside(r, plus(at, [w, h]));
      const list = [...scene.connectors.filter((n) => holds(n.at, ...n.size)).map((n) => ({ kind: 'connectors', id: n.id })), ...scene.ends.filter((n) => holds(n.at)).map((n) => ({ kind: n.group, id: n.id })),
        ...scene.wires.filter((w) => w.points.every((q) => holds(q))).map((w) => ({ kind: 'wires', id: w.id })), ...[...scene.notes, ...scene.frames].filter((n) => holds(n.at, ...n.size)).map((n) => ({ kind: 'notes', id: n.id }))];
      // A box inside one connector picks its pins.
      const n = !list.length && scene.connectors.find((x) => inside([...x.at, ...x.size], r) && inside([...x.at, ...x.size], [r[0] + r[2], r[1] + r[3]]));
      if (n) list.push(...n.rows.filter((v) => n.at[1] + v.y > r[1] && n.at[1] + v.y < r[1] + r[3]).map((v) => ({ kind: 'connectors', id: n.id, pin: v.pin })));
      select(was.more ? [...allChosen(), ...list] : list);
    }
    draw();
  };
  canvas.onpointerup = canvas.onpointercancel = release;
  canvas.onpointerleave = () => {
    if (act?.tapped) return;
    hover = null;
    pointer = null;
    draw();
  };
  // Everything chosen, pins one by one.
  const allChosen = () => chosen().flatMap((x) => {
    const pins = x.kind === 'connectors' ? data.picked.pins.filter((v) => v.startsWith(`${x.id}/`)) : [];
    return pins.length ? pins.map((v) => ({ ...x, pin: v.slice(x.id.length + 1) })) : [x];
  });
  function tapPlace(p) {
    const kind = mode;
    setMode('select');
    put(kind, toDrawing(p));
  }
  function tapWire(p, touch) {
    if (!wireFrom) {
      const hit = under(p, touch);
      wireFrom = startOf(hit);
      if (!wireFrom) return say('Start on a pin, a splice or a loose end.');
      hint.textContent = 'Now tap where it goes. An empty place leaves a loose end.';
      if (!touch) act = { kind: 'wire', from: wireFrom, p, dirty: true, tapped: true };
      return draw();
    }
    const from = wireFrom;
    wireFrom = null;
    act = null;
    chip.hidden = true;
    hint.textContent = HINTS.wire;
    send('connect', { from, at: dropPoint(p, touch) });
  }
  function tapped({ hit, more, shift }, p) {
    const twice = performance.now() - lastTap.time < 380 && gap(lastTap.p, p) < 24 && lastTap.id === hit?.id;
    lastTap = { time: performance.now(), p, id: hit?.id };
    if (!hit) return more ? null : select([]);
    if (hit.grip) return;
    const { kind, id } = hit;
    if (hit.part === 'fold') return send('display', { id, collapsed: !hit.n.collapsed });
    if (hit.part === 'less' || hit.part === 'more') return edit({ op: 'pinCount', id, count: hit.n.count + (hit.part === 'more' ? 1 : -1) });
    if (hit.part === 'count') return typeCount(id);
    if (hit.part === 'amps' && (hit.n.chosen || twice)) return typeAmps(id);
    if (hit.tag && twice) return send('follow', { id });
    if (hit.part === 'row') {
      const one = { kind, id, pin: hit.pin };
      if (twice) return typeCell(id, hit.row, hit.column);
      if (shift && data.picked.pins.some((v) => v.startsWith(`${id}/`))) { // from the first chosen to here
        const rows = hit.n.rows;
        const from = rows.findIndex((r) => data.picked.pins.includes(`${id}/${r.pin}`));
        const to = rows.findIndex((r) => r.pin === hit.pin);
        return select(rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((r) => ({ kind, id, pin: r.pin })));
      }
      if (!more) return select([one]);
      const list = allChosen().filter((x) => x.pin);
      return select(list.some((x) => x.id === id && x.pin === hit.pin) ? list.filter((x) => x.id !== id || x.pin !== hit.pin) : [...list, one]);
    }
    if (kind === 'device') return select(more ? [...chosen().filter((x) => !hit.plugs.includes(x.id)), ...(hit.plugs.every((v) => picked('connectors', v)) ? [] : asItems(hit.plugs))] : asItems(hit.plugs));
    if (more) return select(picked(kind, id) ? chosen().filter((x) => x.id !== id) : [...chosen(), { kind, id }]);
    if (twice) return openItem({ kind, id });
    select([{ kind, id }]);
  }
  const openItem = (x) => x && typeName(x.kind, x.id);
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    const p = spot(event);
    const n = !event.ctrlKey && scene.connectors.find((x) => x.shown > x.rows.length && x.rows.length && inside([x.at[0], x.at[1] + HEAD, x.size[0], x.size[1] - HEAD], toDrawing(p)));
    if (n && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      now('scroll', { id: n.id, rows: Math.sign(event.deltaY) * Math.max(1, Math.round(Math.abs(event.deltaMode ? event.deltaY : event.deltaY / 34))) });
      return update();
    }
    // Two fingers on a trackpad move the drawing; a mouse wheel or a pinch zooms.
    if (!event.ctrlKey && event.deltaMode === 0 && (event.deltaX || Math.abs(event.deltaY) < 40)) {
      moveCamera();
      cam.x += event.deltaX / cam.z;
      cam.y += event.deltaY / cam.z;
      return draw();
    }
    const amount = event.deltaMode ? event.deltaY * 30 : event.deltaY;
    zoomAt(p, Math.exp(-amount * (event.ctrlKey ? 0.01 : 0.0022)), !event.ctrlKey);
  }, { passive: false });
  canvas.onmousedown = (event) => event.button === 1 && event.preventDefault();

  // ---- the right-click (or long press) menu ----
  const showMenu = popMenu(box, { size: () => size, back });
  // A second list in the same place.
  const deeper = (text, items, p) => ({ text: `${text}\u2026`, run: () => showMenu(items, p) });
  function openMenu(p, hit, held) {
    const menu = (items, at) => showMenu(items, at, held);
    if (hit?.grip) hit = hit.grip.does === 'end' ? { kind: 'wires', id: hit.grip.id, w: scene.wires.find((w) => w.id === hit.grip.id) } : null;
    const q = toDrawing(p);
    if (hit?.kind === 'device') !hit.n.chosen && select(asItems(hit.plugs));
    else if (hit && !picked(hit.kind, hit.id)) select([{ kind: hit.kind, id: hit.id, pin: hit.pin }]);
    const all = chosen();
    const remove = { text: all.length > 1 ? `Delete ${all.length} items` : 'Delete', keys: 'Del', bad: true, run: () => send('delete') };
    const others = data.sheets.filter((s) => s.id !== data.sheet);
    const sheet = (op) => [...others.map((s) => ({ text: s.name, run: () => send(op, { id: s.id }) })), others.length ? '-' : null, { text: 'A new sheet', run: () => send(op, {}) }];
    const some = all.some((x) => movable(x.kind));
    const copy = all.some((x) => movable(x.kind) && x.kind !== 'notes') ? [{ text: 'Copy', keys: 'Ctrl+C', run: () => now('copy') }, { text: 'Duplicate', keys: 'Ctrl+D', run: () => send('duplicate') }] : [];
    const move = some ? [deeper('Move to sheet', sheet('moveTo'), p), copy.length ? deeper('Also show on sheet', sheet('showOn'), p) : null] : [];
    const group = data.picked.wires.length > 1 ? [{ text: 'Twist them into a pair or cable', run: () => edit({ op: 'makeCable', wires: data.picked.wires, preset: '' }) }, '-'] : [];
    if (!hit) return menu([...TOOLS.slice(3, TOOLS.findIndex((t) => t.id === 'tidy')).filter((t) => !t.off && !t.line).map((t) => ({ text: `Add ${/^[aeiou]/i.test(t.text) ? 'an' : 'a'} ${t.text.toLowerCase()}`, run: () => put(t.id, q) })), '-',
      { text: 'Paste', keys: 'Ctrl+V', run: () => send('paste') }, data.elsewhere.length ? deeper('Show something from another sheet', data.elsewhere.slice(0, 40).map((x) => ({ text: x.label || 'Unnamed', run: () => (now('look', { at: q }), send('existing', { id: x.id })) })), p) : null, '-',
      { text: 'Select all', keys: 'Ctrl+A', run: selectAll }, { text: 'Zoom to fit', keys: 'F', run: () => fit() }], p);
    const pullApart = (id) => ({ text: 'Pull the plugs apart', run: () => send('apart', { id }).then(() => say('Each plug can be moved by itself now. Right-click one to put them together again.')) });
    if (hit.kind === 'device') {
      const shut = hit.plugs.every((id) => data.connectors.find((n) => n.id === id)?.collapsed);
      return menu([{ text: shut ? 'Unfold the plugs' : 'Fold up the plugs', run: async () => {
        for (const id of hit.plugs) await send('display', { id, collapsed: !shut });
      } }, pullApart(hit.plugs[0]), '-', ...copy, ...move, '-', { ...remove, text: `Delete ${hit.n.name || 'the module'}` }], p);
    }
    if (hit.kind === 'connectors') {
      const n = data.connectors.find((x) => x.id === hit.id);
      const pins = [['both', 'Pins on both sides'], ['left', 'Pins on the left'], ['right', 'Pins on the right']].map(([side, text]) => ({ text, on: n.side === side, run: () => send('side', { id: n.id, side }) }));
      const sized = n.component && { text: n.component.type === 'fuse' ? 'Set the fuse size' : 'Set the relay rating', run: () => typeAmps(n.id) };
      return menu([sized, hit.part === 'row' ? { text: `Edit pin ${hit.r.label}'s circuit`, run: () => typeCell(n.id, hit.row, 'circuitText') } : { text: 'Rename', run: () => typeName('connectors', n.id) },
        hit.part === 'row' ? { text: 'Draw a wire from here', run: () => {
          setMode('wire');
          wireFrom = startOf(hit);
          hint.textContent = 'Now tap where it goes. An empty place leaves a loose end.';
        } } : null, { text: n.collapsed ? 'Unfold' : 'Fold up', run: () => send('display', { id: n.id, collapsed: !n.collapsed }) },
        deeper('Pins', [...pins, '-', { text: 'Last pin on top', on: !!n.reversed, run: () => send('reverse', { id: n.id, on: !n.reversed }) }, '-', { text: 'Only pins with wires', run: () => send('showPins', { id: n.id, wired: true }) }, { text: 'Choose pins for this sheet', run: () => typeShownPins(n.id) }, n.only !== undefined ? { text: 'All pins', run: () => send('showPins', { id: n.id }) } : null], p),
        mates(n.id).length > 1 ? pullApart(n.id) : data.scattered.some((ids) => ids.includes(n.id)) ? { text: 'Put its plugs together in one box', run: () => send('stack', { id: n.id }) } : null,
        '-', ...copy, ...move, '-', remove], p);
    }
    if (hit.kind === 'wires') {
      const w = data.wires.find((x) => x.id === hit.id);
      const about = data.shapes[w.id]?.tag ? null : now('cut', { id: w.id, about: true });
      const cut = (fromB) => typing.type({ at: () => q, value: lengthText(about.mm / 2, data.units), unitText: data.units, label: `Distance from ${about.ends[fromB ? 1 : 0]}`, done: (text) => send('cut', { id: w.id, at: q, fromB, text }) });
      return menu([...group, { text: 'Say what it is for', run: () => typeName('wires', w.id) }, hit.tag ? { text: 'Go to its other end', run: () => send('follow', { id: w.id }) } : null,
        deeper('Shape', [['square', 'Square, rounded corners'], ['angle', 'Angled corners'], ['direct', 'Straight across']].map(([style, text]) => ({ text, on: w.style === style, run: () => send('style', { id: w.id, style }) })), p), '-',
        about?.ends ? { text: `Cut it, measured from ${about.ends[0]}`, run: () => cut(false) } : hit.tag ? null : { text: 'Cut it here', run: () => send('cut', { id: w.id, at: q }) }, about?.ends ? { text: `Cut it, measured from ${about.ends[1]}`, run: () => cut(true) } : null, '-', remove], p);
    }
    if (hit.kind === 'cables') {
      const b = data.cables.find((x) => x.id === hit.id);
      return menu([{ text: 'Rename', run: () => typeName('cables', b.id) }, { text: b.shielded ? 'Remove the shield' : 'Add a shield', run: () => edit({ op: 'shield', id: b.id }) }, { text: 'Ungroup', run: () => edit({ op: 'ungroup', id: b.id }) }], p);
    }
    if (hit.kind === 'notes') return menu([{ text: hit.frame ? 'Edit title' : 'Edit note', run: () => typeNote(hit.id) }, move[0], '-', remove], p);
    const cutEnd = hit.n?.kind === 'cut';
    menu([{ text: 'Rename', run: () => typeName(hit.kind, hit.id) }, { text: 'Draw a wire from here', run: () => {
      setMode('wire');
      wireFrom = startOf({ ...hit, lead: null });
      hint.textContent = 'Now tap where it goes. An empty place leaves a loose end.';
    } }, cutEnd ? { text: 'Turn into a splice', run: () => send('spliceCut', { id: hit.id }) } : null, '-', ...copy, ...move, '-', remove], p);
  }
  canvas.oncontextmenu = (event) => {
    event.preventDefault();
    if (event.pointerType === 'touch' || fingers.size) return; // the long press did it
    if (mode !== 'select') return setMode('select');
    const n = event.button === 2 ? null : [...scene.connectors, ...scene.ends].find((x) => x.chosen);
    const p = n ? toScreen(plus(n.at, n.group ? [0, 0] : [150, 23])) : spot(event);
    openMenu(p, under(p));
  };

  // ---- sheets ----
  let sameTabs = '';
  function drawTabs() {
    const key = JSON.stringify([data.sheets, data.sheet]);
    if (key === sameTabs) return;
    sameTabs = key;
    const at = data.sheets.findIndex((s) => s.id === data.sheet);
    const options = (s, i, b) => {
      const r = b.getBoundingClientRect();
      const o = box.getBoundingClientRect();
      showMenu([{ text: 'Rename', run: () => rename(s, b) }, i ? { text: 'Move left', run: () => send('orderSheet', { id: s.id, to: i - 1 }) } : null, i < data.sheets.length - 1 ? { text: 'Move right', run: () => send('orderSheet', { id: s.id, to: i + 1 }) } : null,
        data.sheets.length > 1 ? '-' : null, data.sheets.length > 1 ? { text: 'Remove, keeping its parts', bad: true, run: () => send('removeSheet', { id: s.id }) } : null], [r.left - o.left, r.bottom - o.top + 6]);
    };
    const rename = (s, b) => {
      const input = el('input', { 'aria-label': 'Sheet name' });
      input.value = s.name;
      const close = (keep) => {
        input.onblur = null;
        sameTabs = '';
        if (keep && input.value.trim() !== s.name) send('renameSheet', { id: s.id, text: input.value });
        else drawTabs();
        back();
      };
      input.onblur = () => close(true);
      input.onkeydown = (event) => {
        event.stopPropagation();
        if (event.key === 'Enter') close(true);
        if (event.key === 'Escape') close(false);
      };
      b.replaceWith(input);
      input.focus();
      input.select();
    };
    tabs.replaceChildren(...data.sheets.map((s, i) => {
      const b = el('button', { type: 'button', 'aria-current': i === at ? 'page' : null, title: i === at ? 'Rename, move or remove' : null, onclick: () => (s.id === data.sheet ? options(s, i, b) : goSheet(s.id)), oncontextmenu: (event) => {
        event.preventDefault();
        options(s, i, b);
      } }, s.name);
      return b;
    }), el('button.quiet', { type: 'button', 'aria-label': 'Add a sheet', title: 'Add a sheet', onclick: () => send('addSheet') }, icon('plus')));
  }
  const goSheet = (id) => send('sheet', { id }).then(back);

  // ---- keys ----
  const selectAll = () => select([...scene.connectors.map((n) => ({ kind: 'connectors', id: n.id })), ...scene.ends.map((n) => ({ kind: n.group, id: n.id })), ...scene.wires.map((w) => ({ kind: 'wires', id: w.id })), ...[...scene.notes, ...scene.frames].map((n) => ({ kind: 'notes', id: n.id }))]);
  canvas.onkeydown = (event) => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const middle = [size[0] / 2, size[1] / 2];
    if (event.ctrlKey || event.metaKey) {
      if (key === 'a') selectAll();
      else if (key === 'c') now('copy');
      else if (key === 'x') now('copy'), send('delete');
      else if (key === 'v') send('paste');
      else if (key === 'd') send('duplicate');
      else if (key === 'f') openFinder();
      else if (key === '0') fit();
      else if (key === '=' || key === '+') zoomAt(middle, 1.25, true);
      else if (key === '-') zoomAt(middle, 0.8, true);
      else return;
    } else if (key === ' ') {
      space = true;
      canvas.style.cursor = 'grab';
    } else if (key === 'Delete' || key === 'Backspace') chosen().length && send('delete');
    else if (key === 'Escape') {
      if (act && !act.tapped) giveUp();
      else if (wireFrom) setMode('wire');
      else if (mode !== 'select') setMode('select');
      else if (!finder.hidden) closeFinder();
      else select([]);
    } else if (key === 'Enter' || key === 'F2') {
      const pin = data.picked.pins[0];
      const n = pin && data.connectors.find((x) => pin.startsWith(`${x.id}/`));
      const r = n?.rows.find((v) => pin === `${n.id}/${v.pin}`);
      r ? typeCell(n.id, r.row, 'circuitText') : openItem(chosen()[0]);
    } else if (arrows[key]) {
      const by = arrows[key].map((v) => v * (event.shiftKey ? 100 : 10));
      const pin = data.picked.pins.length === 1 && data.picked.pins[0];
      const n = pin && data.connectors.find((x) => pin.startsWith(`${x.id}/`));
      if (n && by[1]) { // from pin to pin
        const next = n.rows[n.rows.findIndex((r) => pin === `${n.id}/${r.pin}`) + Math.sign(by[1])];
        if (next) {
          live.textContent = `Pin ${next.label}, ${next.text || 'no circuit'}`;
          select([{ kind: 'connectors', id: n.id, pin: next.pin }]);
          bring([data.at[n.id][0], data.at[n.id][1] + next.y - 30, 300, 60]);
        }
      } else if (chosen().some((x) => movable(x.kind))) {
        const whole = chosen().flatMap((x) => (x.kind === 'connectors' ? asItems(mates(x.id)) : [x]));
        if (whole.length > chosen().length) select(whole.filter((x, i) => whole.findIndex((y) => y.id === x.id) === i));
        send('nudge', { by });
      }
      else {
        moveCamera();
        cam.x += (by[0] * 4) / cam.z;
        cam.y += (by[1] * 4) / cam.z;
        draw();
      }
    } else if (key === '[' || key === ']') {
      const all = [...scene.connectors.map((n) => ({ kind: 'connectors', id: n.id, text: `Connector ${n.label}, ${n.count} pins` })), ...scene.ends.map((n) => ({ kind: n.group, id: n.id, text: n.label || n.name || 'Splice' })), ...scene.wires.map((w) => ({ kind: 'wires', id: w.id, text: `Wire ${w.name || w.circuit}` }))];
      if (!all.length) return;
      const at = all.findIndex((x) => picked(x.kind, x.id));
      const next = all[(at + (key === ']' ? 1 : -1) + all.length + (at < 0 && key === '[' ? 1 : 0)) % all.length];
      live.textContent = next.text;
      select([next]).then(() => reveal());
    } else if (key === 'PageDown' || key === 'PageUp') {
      const next = data.sheets[data.sheets.findIndex((s) => s.id === data.sheet) + (key === 'PageDown' ? 1 : -1)];
      if (next) goSheet(next.id);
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
  const places = (only = () => true) => [...data.devices.filter((d) => d.plugs.every((id) => data.at[id] && only('connectors', id))).map((d) => [data.at[d.plugs[0]][0] - 20, data.at[d.plugs[0]][1] - art.DEVICE.head - 8, 340, 60]), ...data.connectors.filter((n) => data.at[n.id] && only('connectors', n.id)).map((n) => [data.at[n.id][0] - 20, data.at[n.id][1] - 8, n.size[0] + 40, n.size[1] + 16]),
    ...data.splices.filter((n) => only('splices', n.id)).concat(data.freeEnds.filter((n) => only('freeEnds', n.id))).filter((n) => data.at[n.id]).map((n) => [data.at[n.id][0] - 45, data.at[n.id][1] - 34, 90, 60]),
    ...data.notes.filter((n) => data.at[n.id] && only('notes', n.id)).map((n) => [...data.at[n.id], ...art.noteSize(ctx, n)]),
    ...data.wires.filter((w) => data.shapes[w.id] && only('wires', w.id)).map((w) => {
      const points = [...art.toPoints(data.shapes[w.id].path), ...(data.shapes[w.id].tag ? [data.shapes[w.id].tag.box.slice(0, 2), plus(data.shapes[w.id].tag.box, data.shapes[w.id].tag.box.slice(2))] : [])];
      return bounds(points.map((p) => [...p, 0, 0]));
    })];
  const bounds = (list) => {
    const [x0, y0] = [0, 1].map((i) => Math.min(...list.map((r) => r[i])));
    return [x0, y0, Math.max(...list.map((r) => r[0] + r[2])) - x0, Math.max(...list.map((r) => r[1] + r[3])) - y0];
  };
  function fit(at = false) {
    const list = places();
    const small = size[0] < 700;
    if (!list.length) return Object.assign(cam, { x: 0, y: 0, z: small ? 0.9 : 1.2 }), draw();
    const r = bounds(list);
    const margin = small ? [16, 62, 16, 110] : [56, 74, 56, 116]; // left, top, right, bottom
    const z = Math.max(0.06, Math.min(small ? 1.1 : 1.35, (size[0] - margin[0] - margin[2]) / r[2], (size[1] - margin[1] - margin[3]) / r[3]));
    goal = { z, x: r[0] + r[2] / 2 - (margin[0] - margin[2]) / 2 / z, y: r[1] + r[3] / 2 - (margin[1] - margin[3]) / 2 / z };
    if (at === true) {
      Object.assign(cam, goal);
      goal = null;
    }
    fitted = true;
    draw();
  }
  // Looks at what is chosen, if it is out of view: chosen in the panel, the parts list or the layout.
  function reveal() {
    const list = places((kind, id) => picked(kind, id));
    if (!list.length) return;
    const r = bounds(list);
    const [a, b] = [toScreen(r), toScreen([r[0] + r[2], r[1] + r[3]])];
    if (b[0] > 40 && a[0] < size[0] - 40 && b[1] > 60 && a[1] < size[1] - 110) return;
    const z = Math.min(Math.max(cam.z, 0.7), (size[0] - 80) / r[2], (size[1] - 200) / r[3]);
    goal = { z, x: r[0] + r[2] / 2, y: r[1] + r[3] / 2 };
    fitted = false;
    draw();
  }

  // ---- staying up to date ----
  let asked = 0;
  function update() {
    if (!open || act?.kind === 'drag' || act?.kind === 'run') return;
    const next = engine.schematic();
    if (!next?.sheets) return;
    const first = data === EMPTY;
    const had = Object.keys(data.at).length;
    const moved = !first && next.sheet !== data.sheet;
    const chosenNow = JSON.stringify(next.picked) !== JSON.stringify(data.picked);
    if (moved) looks.set(data.sheet, { cam: { ...(goal || cam) }, fitted });
    const colorsBefore = JSON.stringify(data.next);
    data = next;
    drawTabs();
    if (JSON.stringify(data.next) !== colorsBefore) drawColors();
    const nothing = !Object.keys(data.at).length;
    if (nothing && had) { // another new harness offers the choices again; one that was emptied does not
      const { undo, redo } = engine.selection() || {};
      if (!undo && !redo) blank = false;
    }
    empty.hidden = !nothing || (blank && !data.elsewhere.length);
    if (nothing) empty.replaceChildren(...(data.elsewhere.length ? [el('h2', {}, 'An empty sheet'), el('p', {}, 'Add parts here, or right-click to show some from another sheet.')]
      : [startScreen(() => {
        blank = true;
        empty.hidden = true;
        canvas.focus({ preventScroll: true });
      })]));
    empty.classList.toggle('start', nothing && !data.elsewhere.length);
    if (moved) {
      glides = new Map();
      const look = looks.get(data.sheet);
      goal = null;
      if (look && !look.fitted) Object.assign(cam, look.cam), (fitted = false);
      else fit(true);
      if (chosenNow || !mine) reveal();
    } else if (first) fit(true);
    else if (!had && (Object.keys(data.at).length > 1 || (!mine && !nothing))) fit(); // a module or a list; one part placed by hand stays where it was put
    else if (chosenNow && !mine) reveal();
    mine = false;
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
  }).observe(box);

  return {
    get mode() {
      return mode;
    },
    setMode,
    update,
    focus: back,
    show(on) {
      if (on === open) return;
      open = on;
      box.hidden = !on;
      if (!on) {
        typing.close(true);
        showMenu(null);
        if (!finder.hidden) closeFinder();
        return;
      }
      size = [box.clientWidth, box.clientHeight];
      setMode('select');
      update();
      back();
    },
    // Another file: look at all of it.
    reset() {
      data = EMPTY;
      glides = new Map();
      shade = new Map();
      looks = new Map();
      sameTabs = '';
      update();
    },
    // The menu commands that mean this view. True if it was one. The others may put something in the
    // middle of the original's view: it looks where this one does.
    menu(text) {
      const middle = [size[0] / 2, size[1] / 2];
      const does = { 'Zoom In': () => zoomAt(middle, 1.25, true), 'Zoom Out': () => zoomAt(middle, 0.8, true), 'Zoom to Fit': () => fit(), 'Select All': selectAll, 'Add Connector': () => setMode('connector'), 'Add Splice': () => setMode('splice'),
        'Add Flying Lead': () => setMode('lead'), 'Add Eyelet': () => setMode('eyelet'), 'Add Ground': () => setMode('ground'), 'Add Note': () => setMode('note'), 'Add Outline': () => setMode('outline'), Wire: () => setMode('wire'), Select: () => setMode('select'),
        'Find Connector or Pin...': openFinder, Rename: () => openItem(chosen()[0]), Delete: () => send('delete'), Copy: () => now('copy'), Paste: () => send('paste'), Duplicate: () => send('duplicate') }[text];
      if (does) does();
      else now('look', { at: [cam.x, cam.y] });
      return !!does;
    },
  };
}
