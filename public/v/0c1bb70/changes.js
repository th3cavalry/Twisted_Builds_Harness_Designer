// SPDX-License-Identifier: GPL-3.0-or-later
// What differs between two versions of a harness, for the person building it: wires to add, remove, recut or move, plugs and
// pins, and what to buy. Nothing here touches the page: web/changesview.js shows it, web/test.mjs checks it.
// A version is { lists, parts }: the lists of its .tbh file, and what the engine worked out for it (partsData() in WebData.cpp).

const KINDS = { flyingLead: 'Flying lead', eyelet: 'Eyelet', ringTerminal: 'Ring terminal', bare: 'Bare end', cut: 'Cut end' };
const SAME = 0.25; // mm: rounding, not a change
const text = (value) => String(value ?? '').trim();
const sizeOf = (gauge) => (gauge?.value ? (gauge.system === 'awg' ? `${gauge.value} AWG` : `${gauge.value} mm2`) : '');
const swap = (was, now) => `${was || 'none'} is now ${now || 'none'}`;

// Pairs of [before, after] with null where there is no twin. By id, which every save keeps, or else by `name` when just one
// is left on each side with it: a harness drawn again, or a part that was deleted and put back.
function pair(before, after, name = () => '') {
  const left = new Map(after.map((x) => [x.id, x]));
  const pairs = before.map((x) => {
    const twin = left.get(x.id);
    left.delete(x.id);
    return [x, twin || null];
  });
  const only = (list) => {
    const found = new Map();
    for (const x of list) if (name(x)) found.set(name(x), found.has(name(x)) ? null : x);
    return found;
  };
  const [was, now] = [only(pairs.filter(([, b]) => !b).map(([a]) => a)), only([...left.values()])];
  for (const p of pairs) {
    if (p[1] || was.get(name(p[0])) !== p[0]) continue;
    p[1] = now.get(name(p[0])) || null;
    if (p[1]) left.delete(p[1].id);
  }
  return [...pairs, ...[...left.values()].map((x) => [null, x])];
}

// Where each end is, in words, and as a key that is the same in both versions.
function placesOf({ connectors, splices, freeEnds }, keys) {
  const places = new Map();
  for (const c of connectors) for (const p of c.pins) places.set(`${c.id} ${p.id}`, `${c.label || 'Unnamed plug'} pin ${p.label}`);
  for (const s of splices) places.set(s.id, s.label || 'Unnamed splice');
  for (const f of freeEnds) places.set(f.id, [KINDS[f.kind] || 'Loose end', f.label].filter(Boolean).join(' '));
  const idOf = (end) => (end.type === 'pin' ? `${end.connectorId} ${end.pinId}` : end.spliceId || end.freeEndId || '');
  return { name: (end) => places.get(idOf(end || {})) || 'nothing', key: (end) => keys?.get(idOf(end || {})) || idOf(end || {}) };
}

// { groups: [{ title, note, items: [{ id, kind, title, look, lines, hot }] }], count }
export function changesBetween(before, after) {
  const { units } = after.parts;
  const long = (mm) => (units === 'in' ? `${Number((mm / 25.4).toFixed(2))} in` : units === 'cm' ? `${Number((mm / 10).toFixed(1))} cm` : `${Number(mm.toFixed(1))} mm`);
  // Wire is bought by the foot or meter.
  const far = (mm) => (units === 'in' ? `${Number((mm / 304.8).toFixed(1))} ft` : `${Number((mm / 1000).toFixed(1))} m`);
  const [a, b] = [before.lists, after.lists];

  const plugs = pair(a.connectors, b.connectors, (c) => text(c.label));
  const splices = pair(a.splices, b.splices, (s) => text(s.label));
  const freeEnds = pair(a.freeEnds, b.freeEnds, (f) => text(f.label));
  const pinsOf = new Map(plugs.filter(([x, y]) => x && y).map(([x, y]) => [y.id, pair(x.pins, y.pins, (p) => text(p.label))]));
  const keys = new Map(); // an end in the later version -> the same end in the earlier one
  for (const [x, y] of [...splices, ...freeEnds]) if (x && y) keys.set(y.id, x.id);
  for (const [x, y] of plugs) if (x && y) for (const [p, q] of pinsOf.get(y.id)) if (p && q) keys.set(`${y.id} ${q.id}`, `${x.id} ${p.id}`);
  const [was, now] = [placesOf(a), placesOf(b, keys)];

  // ---- wires ----
  const cutOf = (parts) => new Map(parts.cut.map((c) => [c.id, c]));
  const [oldCut, newCut] = [cutOf(before.parts), cutOf(after.parts)];
  const typeOf = (wire, cut) => cut.get(wire.id)?.type || '';
  const nameOf = (w) => text(w.name) || text(w.circuitId) || 'Unnamed wire';
  const lookOf = (w) => ({ base: w.baseColor || '', stripe: w.stripeColor || '' });
  const colorOf = (w) => [w.baseColor, w.stripeColor].filter(Boolean).join('/');
  const same = (places) => (w) => [places.key(w.endA), places.key(w.endB)].sort().concat(colorOf(w)).join('|');
  const [oldKey, newKey] = [same(was), same(now)];
  const inOld = new Set(a.wires);
  const wires = pair(a.wires, b.wires, (w) => (inOld.has(w) ? oldKey(w) : newKey(w)));
  const make = { gone: [], fresh: [], cut: [], other: [] };
  for (const [x, y] of wires) {
    const w = y || x;
    const [places, cut] = y ? [now, newCut] : [was, oldCut];
    const item = { id: y?.id || '', kind: 'wire', title: nameOf(w), look: lookOf(w), lines: [] };
    if (!x || !y) {
      const row = cut.get(w.id);
      item.lines.push([`${places.name(w.endA)} to ${places.name(w.endB)}`, sizeOf(w.gauge), typeOf(w, cut), row ? (row.mm ? long(row.mm) : 'no length yet') : ''].filter(Boolean).join(', '));
      if (x && row?.done) item.lines.push('It was ticked as cut.');
      (y ? make.fresh : make.gone).push(item);
      continue;
    }
    // A wire has no direction: its ends may have changed places.
    const turned = was.key(x.endA) === now.key(y.endB) && was.key(x.endB) === now.key(y.endA);
    for (const [p, q] of turned ? [] : [[x.endA, y.endA], [x.endB, y.endB]])
      if (was.key(p) !== now.key(q)) item.lines.push(`Move an end: from ${was.name(p)} to ${now.name(q)}`), (item.hot = true);
    const [c, d] = [oldCut.get(x.id), newCut.get(y.id)];
    let recut = false;
    if (c && d && !(Math.abs((c.mm || 0) - (d.mm || 0)) <= SAME)) {
      recut = true;
      const by = c.mm && d.mm ? d.mm - c.mm : 0;
      item.lines.push(!c.mm ? `Its length is now known: ${long(d.mm)}` : !d.mm ? `It has no length now. It was ${long(c.mm)}`
        : `${long(c.mm)} is now ${long(d.mm)}: ${by > 0 ? `${long(by)} longer, so cut a new one` : `${long(-by)} shorter, so trim it`}`);
      if (d.done && d.was) item.lines.push(`You already cut it, at ${d.was}.`), (item.hot = true);
      else if (c.done) item.lines.push('The earlier one was ticked as cut.');
    } else if (!c !== !d) item.lines.push(d ? 'It is now yours to cut' : 'It is no longer yours to cut: it belongs to the car or comes with a part');
    if (colorOf(x) !== colorOf(y)) item.lines.push(`Color: ${swap(colorOf(x), colorOf(y))}`);
    if (sizeOf(x.gauge) !== sizeOf(y.gauge)) item.lines.push(`Size: ${swap(sizeOf(x.gauge), sizeOf(y.gauge))}`);
    if (c && d && c.type !== d.type) item.lines.push(`Type of wire: ${swap(c.type, d.type)}`);
    if (c && d && (c.cable || '') !== (d.cable || '')) item.lines.push(`Cable: ${swap(c.cable, d.cable)}`);
    for (const [field, title] of [['name', 'Name'], ['circuitId', 'Circuit number']]) if (text(x[field]) !== text(y[field])) item.lines.push(`${title}: ${swap(text(x[field]), text(y[field]))}`);
    if (item.lines.length) (recut ? make.cut : make.other).push(item);
  }

  // ---- plugs, splices and loose ends ----
  const plugItems = [];
  for (const [x, y] of plugs) {
    const c = y || x;
    const item = { id: y?.id || '', kind: 'connector', title: c.label || 'Unnamed plug', lines: [] };
    if (!x || !y) item.lines.push(`${y ? 'New' : 'Gone'}${c.partNumber ? `: ${c.partNumber}` : ''}, ${c.pins.length} pin${c.pins.length === 1 ? '' : 's'}`);
    else {
      if (text(x.label) !== text(y.label)) item.lines.push(`Name: ${swap(text(x.label), text(y.label))}`);
      if (text(x.partNumber) !== text(y.partNumber)) item.lines.push(`Part number: ${swap(text(x.partNumber), text(y.partNumber))}`), (item.hot = true);
      for (const [p, q] of pinsOf.get(y.id)) {
        if (!p || !q) {
          item.lines.push(`Pin ${(p || q).label} is ${q ? 'new' : 'gone'}`);
          continue;
        }
        if (text(p.label) !== text(q.label)) item.lines.push(`Pin ${p.label} is now pin ${q.label}`), (item.hot = true);
        for (const [field, title] of [['circuitText', ''], ['notes', ' note'], ['terminalPartNumber', ' terminal'], ['sealPartNumber', ' seal'], ['plugPartNumber', ' cavity plug']])
          if (text(p[field]) !== text(q[field])) item.lines.push(`Pin ${q.label}${title}: ${swap(text(p[field]), text(q[field]))}`);
      }
    }
    if (item.lines.length) plugItems.push(item);
  }
  const points = [];
  for (const [list, kind, unnamed] of [[splices, 'splice', 'Unnamed splice'], [freeEnds, 'freeEnd', 'Loose end']]) {
    for (const [x, y] of list) {
      const title = [kind === 'freeEnd' ? KINDS[(y || x).kind] : 'Splice', (y || x).label].filter(Boolean).join(' ') || unnamed;
      const lines = !x ? ['New'] : !y ? ['Gone'] : text(x.label) !== text(y.label) ? [`Name: ${swap(text(x.label), text(y.label))}`] : [];
      if (lines.length) points.push({ id: y?.id || '', kind, title, lines });
    }
  }

  // ---- branches of the loom: often the one cause of many new wire lengths ----
  const branches = [];
  const spots = ({ layout, connectors, splices: s, freeEnds: f }) => {
    const labels = new Map([...connectors, ...s, ...f].map((x) => [x.id, text(x.label)]));
    const nodes = new Map((layout?.nodes || []).map((n) => [n.id, [n.refId, ...(n.sharedRefIds || [])].map((id) => labels.get(id)).filter(Boolean).join(' / ') || 'a branch point']));
    return (seg) => text(seg.label) || [nodes.get(seg.nodeA), nodes.get(seg.nodeB)].map((n) => n || 'a branch point').join(' to ');
  };
  const spot = spots(b);
  for (const [x, y] of pair(a.layout?.segments || [], b.layout?.segments || [])) {
    if (!x || !y || Math.abs((x.lengthMm || 0) - (y.lengthMm || 0)) <= SAME) continue;
    branches.push({ id: y.id, kind: 'segment', title: spot(y).replace(/^a /, 'A '), lines: [`${x.lengthMm ? long(x.lengthMm) : 'No length'} is now ${y.lengthMm ? long(y.lengthMm) : 'without a length'}`] });
  }

  // ---- what to buy ----
  // Adds up lines that are the same thing. [title, look] by key, and how much of it.
  const total = (list, key, of) => {
    const sums = new Map();
    for (const line of list || []) sums.set(key(line), { line, n: (sums.get(key(line))?.n || 0) + of(line) });
    return sums;
  };
  const buy = [];
  const weigh = (list, key, of, say) => {
    const [had, has] = [total(before.parts[list], key, of), total(after.parts[list], key, of)];
    for (const k of new Set([...had.keys(), ...has.keys()])) {
      const [m, n] = [had.get(k)?.n || 0, has.get(k)?.n || 0];
      if (Math.abs(m - n) > (list === 'wires' ? SAME : 0)) buy.push(say((has.get(k) || had.get(k)).line, m, n));
    }
  };
  const count = (m, n) => [`${n > m ? `${Number((n - m).toFixed(2))} more` : `${Number((m - n).toFixed(2))} fewer`}: ${Number(m.toFixed(2))} before, ${Number(n.toFixed(2))} now`];
  weigh('parts', (p) => `${p.category}|${p.part || p.description}`, (p) => p.quantity, (p, m, n) => ({ kind: 'part', title: p.part || p.description || 'No part number', part: p.part, lines: [[p.category, p.part && p.description].filter(Boolean).join(', '), ...count(m, n)] }));
  weigh('wires', (w) => [w.base, w.stripe, w.gauge, w.type].join('|'), (w) => w.mm, (w, m, n) => ({ kind: 'reel', title: [[w.base, w.stripe].filter(Boolean).join('/') || 'No color', w.gauge].filter(Boolean).join(', '), look: { base: w.base, stripe: w.stripe },
    lines: [`${far(Math.abs(n - m))} ${n > m ? 'more' : 'less'}, waste included: ${far(m)} before, ${far(n)} now${w.type ? `, ${w.type}` : ''}`] }));
  weigh('extras', (e) => `${e.partNumber}|${e.description}`, (e) => Number(e.quantity) || 0, (e, m, n) => ({ kind: 'part', title: e.partNumber || e.description, part: e.partNumber, lines: [...(e.partNumber && e.description ? [e.description] : []), ...count(m, n)] }));
  // The engine gives these lengths as text only.
  for (const [list, key, title] of [['sleeving', (s) => `${s.family} ${s.size}`, 'Sleeving'], ['cables', (c) => c.part || c.kind, 'Cable']]) {
    const lines = (parts) => {
      const all = new Map();
      for (const s of parts[list] || []) all.set(key(s), [...(all.get(key(s)) || []), s.buy]);
      return new Map([...all].map(([k, v]) => [k, v.sort().join(' and ')]));
    };
    const [had, has] = [lines(before.parts), lines(after.parts)];
    for (const k of new Set([...had.keys(), ...has.keys()])) if (had.get(k) !== has.get(k)) buy.push({ kind: 'reel', title: k, lines: [`${title}: ${had.get(k) || 'none'} before, ${has.get(k) || 'none'} now, waste included`] });
  }

  const groups = [
    { title: 'Wires to add', items: make.fresh }, { title: 'Wires to take out', items: make.gone }, { title: 'Branches with a new length', items: branches }, { title: 'Wires with a new length', items: make.cut },
    { title: 'Wires that changed in other ways', items: make.other }, { title: 'Plugs and pins', items: plugItems }, { title: 'Splices and ends', items: points },
    { title: 'What to buy', items: buy },
  ].filter((g) => g.items.length);
  return { groups, count: groups.reduce((n, g) => n + g.items.length, 0) };
}

// The same as plain text, to paste in a message.
export const changesAsText = (heading, { groups }) => [heading, ...groups.flatMap((g) => ['', g.title, ...g.items.map((i) => `- ${[i.title, i.look && [i.look.base, i.look.stripe].filter(Boolean).join('/')].filter(Boolean).join(', ')}: ${i.lines.join('. ')}`)])].join('\n');
