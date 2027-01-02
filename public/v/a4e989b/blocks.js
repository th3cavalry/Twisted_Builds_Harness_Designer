// SPDX-License-Identifier: GPL-3.0-or-later
// Modules: parts of a harness to put together. What is cut out of a design, what joins to what when one is put in, and what
// differs between two versions. In code and in harness files a module is called a block, its older name; web/modules.js has
// the ones that come with the site. Nothing here touches the page or the app: the server and web/test.mjs run it too.
import { MODULES, moduleJson } from './modules.js';

export const KINDS_OF_MODULE = {
  harness: 'Whole harness', engine: 'Engine', trans: 'Transmission', ecu: 'Engine ECU', tcu: 'Transmission controller', power: 'Power distribution',
  can: 'CAN gateway', dash: 'Dash or display', body: 'Body and chassis', other: 'Other',
};

const keyOf = (end) => (end.type === 'pin' ? `pin ${end.connectorId}` : `${end.type} ${end.spliceId || end.freeEndId}`);

// What a name on a pin, wire, splice or ground means, so that two blocks can be matched: { kind, level, bus }.
// Null when it is not something blocks share (an injector, a sensor's own ground).
export function signalOf(text) {
  const t = ` ${String(text).slice(0, 200).toLowerCase().replace(/[\s_,;:()/-]+/g, ' ')} `;
  const has = (pattern) => pattern.test(t);
  if (has(/\bcan\b|\bptcan\b|\bkcan\b/)) {
    const level = has(/ (high|hi|h|p) /) ? 'high' : has(/ (low|lo|l|n) /) ? 'low' : '';
    if (!level) return null;
    const bus = has(/ (pt|ptcan|powertrain|engine ecu|transmission|trans) /) ? 'pt' : has(/ (k|kcan) can |kcan/) ? 'k' : has(/ f can /) ? 'f'
      : has(/ d can |diagnos|obd/) ? 'd' : has(/ nox /) ? 'nox' : t.match(/ can (\d|a|b) /)?.[1] || '';
    return { kind: 'can', level, bus };
  }
  if (has(/ in ground |shift (up|down)|switched ground/)) return null; // an input or output that is switched to ground
  if (has(/ (sensor|signal|analog|digital|shield|map|temp) .*(ground|gnd) |shield|(ground|gnd) .*(sensor|signal)/)) return null;
  if (has(/wake ?up|15wup/)) return { kind: 'wake-up' };
  if (has(/ park | neutral | p n /)) return { kind: 'park or neutral' };
  if (has(/ reverse /)) return { kind: 'reverse light' };
  if (has(/ start signal | starter signal /)) return { kind: 'start signal' };
  if (has(/ brake (light|switch|signal|test)|foot ?brake/)) return { kind: 'brake signal' };
  if (has(/ engine speed | td signal | tacho? /)) return { kind: 'engine speed' };
  if (has(/ lin /)) return { kind: 'LIN' };
  if (has(/ (terminal|term|kl) 15 |ignition (\+?12|input|key|switch)|switched (\+?12|ignition)|\+12v (switched|supply 3)/)) return { kind: 'switched power' };
  if (has(/ (ground|gnd|terminal 31) /)) return { kind: 'ground' };
  if (has(/ (battery|constant|permanent) | b\+ | (terminal|term) 30g? |\+12v (supply|in|main) |ecu supply|(transmission|selector|transfer case( module)?|dde) supply /)) return { kind: 'battery power' };
  return null;
}
export const signalName = (s) => (s.kind === 'can' ? `CAN ${s.level}` : s.kind);

// Cuts the picked connectors, splices and loose ends out of a design. `design` has the lists of a .tbh file.
// A splice or ground that only joins picked things comes along. Wires that leave become ports:
// { name, end (in the block), out (the far end, in the design), base, stripe }.
export function cutOut(design, picked) {
  const inside = new Set([
    ...picked.connectors.map((id) => `pin ${id}`), ...picked.splices.map((id) => `splice ${id}`), ...picked.freeEnds.map((id) => `free ${id}`),
  ]);
  const points = [...design.splices.map((s) => `splice ${s.id}`), ...design.freeEnds.map((f) => `free ${f.id}`)];
  for (let more = true; more; ) {
    more = false;
    for (const point of points) {
      if (inside.has(point)) continue;
      const far = design.wires.flatMap((w) => (keyOf(w.endA) === point ? [keyOf(w.endB)] : keyOf(w.endB) === point ? [keyOf(w.endA)] : []));
      if (far.length && far.every((k) => inside.has(k))) more = !!inside.add(point);
    }
  }
  const has = (kind) => (x) => inside.has(`${kind} ${x.id}`);
  const ports = [];
  const wires = [];
  const textAt = (end) => end.type === 'pin'
    ? design.connectors.find((c) => c.id === end.connectorId)?.pins.find((p) => p.id === end.pinId)?.circuitText || ''
    : [...design.splices, ...design.freeEnds].find((x) => x.id === (end.spliceId || end.freeEndId))?.label || '';
  for (const w of design.wires) {
    const [a, b] = [inside.has(keyOf(w.endA)), inside.has(keyOf(w.endB))];
    if (a && b) wires.push(w);
    else if (a || b) {
      const [end, out] = a ? [w.endA, w.endB] : [w.endB, w.endA];
      // The name that says what it is, if one of them does.
      const names = [w.name, textAt(end), textAt(out)].filter(Boolean);
      ports.push({ name: names.find((n) => signalOf(n)) || names[0] || w.circuitId || 'Wire', end, out, base: w.baseColor || '', stripe: w.stripeColor || '' });
    }
  }
  const kept = new Set(wires.map((w) => w.id));
  const cables = (design.cables || []).filter((c) => (c.wireIds || []).length && [...c.wireIds, ...(c.shieldWireId ? [c.shieldWireId] : [])].every((id) => kept.has(id)));
  const plain = ({ routeSegmentIds, ...w }) => ({ ...w, routeSegmentIds: [] }); // the layout stays behind
  return {
    connectors: design.connectors.filter(has('pin')), wires: wires.map(plain),
    splices: design.splices.filter(has('splice')), freeEnds: design.freeEnds.filter(has('free')), cables, ports,
  };
}

// Adds the places where a module can join others: pins that carry something shared and have no wire. Those that `before`, an
// earlier version, had and that are still open are kept, whatever they are called.
export function withPorts(data, before) {
  const key = (e) => JSON.stringify(endOf(e));
  const wired = new Set(data.wires.flatMap((w) => [key(w.endA), key(w.endB)]));
  const pins = data.connectors.flatMap((c) => c.pins.map((p) => ({ name: p.circuitText || '', end: { type: 'pin', connectorId: c.id, pinId: p.id } })));
  const there = new Set(pins.map((p) => key(p.end)));
  const have = new Set(data.ports.map((p) => key(p.end)));
  const add = (list) => list.filter((p) => !have.has(key(p.end)) && have.add(key(p.end)));
  return { ...data, ports: [...data.ports, ...add((before?.ports || []).filter((p) => there.has(key(p.end)))), ...add(pins.filter((p) => signalOf(p.name) && !wired.has(key(p.end)))).map((p) => ({ ...p, base: '', stripe: '' }))] };
}

// ---- firmware ----
// A module's pins are those of the baseline. `data.firmware`, oldest first, holds only what each later version adds or
// changes: [{ name, source, pins: [{ connectorId, pinId, text }] }]. A function stays until a later version changes it.
// "With firmware X or later: Y" in a pin's notes is what src/app/ui/WebData.cpp looks for.
const pinKey = (p) => `${p.connectorId} ${p.pinId}`;

// The module as it is with firmware `name`, or with the baseline if it has no such version. A pin that is empty now and gets
// a function later says so in its notes, so that the editor can warn when such a pin is wired.
export function withFirmware(data, name) {
  if (!data.firmware?.length) return data;
  const at = data.firmware.findIndex((f) => f.name === name);
  const text = new Map();
  const later = new Map();
  data.firmware.forEach((f, i) => f.pins.forEach((p) => {
    if (i <= at) text.set(pinKey(p), p.text);
    else if (!later.has(pinKey(p))) later.set(pinKey(p), [f.name, p.text]);
  }));
  const connectors = data.connectors.map((c) => ({ ...c, pins: c.pins.map((p) => {
    const key = `${c.id} ${p.id}`;
    const circuitText = text.has(key) ? text.get(key) : p.circuitText || '';
    const [when, what] = later.get(key) || [];
    const notes = [text.has(key) && p.notes === 'Not listed by the maker' ? '' : p.notes, when && !circuitText && `With firmware ${when} or later: ${what}`].filter(Boolean).join('\n');
    return text.has(key) || later.has(key) ? { ...p, circuitText, notes } : p;
  }) }));
  return withPorts({ ...data, connectors, ports: data.ports.filter((p) => p.end.type !== 'pin' || !text.has(`${p.end.connectorId} ${p.end.pinId}`)) });
}
// The other way: what was cut out of a harness with firmware `name` on it, as the baseline. Only what still is as the
// firmware made it; what a person wrote stays. `before` is the module it came from, and `data` has its ids.
export function withoutFirmware(data, before, name) {
  if (!before.firmware?.length) return data;
  const pins = (d) => new Map(d.connectors.flatMap((c) => c.pins.map((p) => [`${c.id} ${p.id}`, p])));
  const [base, over] = [pins(before), pins(withFirmware(before, name))];
  return { ...data, connectors: data.connectors.map((c) => ({ ...c, pins: c.pins.map((p) => {
    const [was, now] = [base.get(`${c.id} ${p.id}`), over.get(`${c.id} ${p.id}`)];
    if (!was || was === now) return p;
    const back = { ...p };
    for (const field of ['circuitText', 'notes']) if ((p[field] || '') === (now[field] || '')) back[field] = was[field] || '';
    return back;
  }) })) };
}
export const firmwareNames = (data) => (data.firmware || []).map((f) => f.name);
// A list of firmware, checked against the pins of `data`: only what may be kept, or null if it is not one.
export function checkedFirmware(list, data) {
  if (!Array.isArray(list) || list.length > 30) return null;
  const pins = new Set(data.connectors.flatMap((c) => c.pins.map((p) => `${c.id} ${p.id}`)));
  const names = new Set();
  const out = [];
  for (const f of list) {
    const name = typeof f?.name === 'string' ? f.name.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    if (!name || names.has(name.toLowerCase()) || !Array.isArray(f.pins)) return null;
    names.add(name.toLowerCase());
    const seen = new Set();
    const kept = f.pins.filter((p) => p && typeof p.text === 'string' && pins.has(pinKey(p)) && !seen.has(pinKey(p)) && seen.add(pinKey(p)))
      .map((p) => ({ connectorId: p.connectorId, pinId: p.pinId, text: p.text.replace(/\s+/g, ' ').trim().slice(0, 200) }));
    if (kept.length) out.push({ name, source: typeof f.source === 'string' ? f.source.trim().slice(0, 300) : '', pins: kept });
  }
  return out;
}
// Puts `entry` into the list: more pins for a version that is there, or a new version after the one called `after`
// ('' for the first after the baseline, left out for the newest).
export function addFirmware(list = [], entry, after) {
  const same = list.findIndex((f) => f.name.toLowerCase() === entry.name.toLowerCase());
  if (same >= 0) {
    const old = list[same];
    const news = new Set(entry.pins.map(pinKey));
    const both = { ...old, source: [old.source, entry.source].filter((s, i, all) => s && all.indexOf(s) === i).join(', ').slice(0, 300), pins: [...old.pins.filter((p) => !news.has(pinKey(p))), ...entry.pins] };
    return list.map((f, i) => (i === same ? both : f));
  }
  const at = after === '' ? 0 : list.findIndex((f) => f.name === after) + 1 || list.length;
  return [...list.slice(0, at), entry, ...list.slice(at)];
}
// What came by way of other people stays when the owner saves a version without it.
export const keepFirmware = (data, before) => {
  let list = data.firmware || [];
  for (const f of before?.firmware || []) {
    const mine = list.find((x) => x.name.toLowerCase() === f.name.toLowerCase());
    const have = new Set((mine?.pins || []).map(pinKey));
    const extra = f.pins.filter((p) => !have.has(pinKey(p)));
    if (extra.length) list = addFirmware(list, { ...f, pins: extra });
  }
  const { firmware, ...rest } = data;
  const checked = checkedFirmware(list, data) || [];
  return checked.length ? { ...rest, firmware: checked } : rest;
};
export const firmwareInWords = (data, entry) => entry.pins.map((p) => {
  const c = data.connectors.find((x) => x.id === p.connectorId);
  const pin = c?.pins.find((x) => x.id === p.pinId);
  return pin ? `${data.connectors.length > 1 ? `${c.label} ` : ''}pin ${pin.label}: ${p.text || 'nothing'}` : '';
}).filter(Boolean);

// The modules that come with the site: every pin that carries something shared is a port.
export const moduleBlock = (m) => {
  const data = JSON.parse(moduleJson(m));
  data.ports = data.connectors.flatMap((c) => c.pins.filter((p) => signalOf(p.circuitText))
    .map((p) => ({ name: p.circuitText, end: { type: 'pin', connectorId: c.id, pinId: p.id }, base: '', stripe: '' })));
  return { id: m.id, name: `${m.maker} ${m.name}`, kind: m.kind, note: [m.note, `Pins from the maker: ${m.source[0]}.`].filter(Boolean).join('\n'), source: m.source[1], data };
};
export const BUILT_IN = MODULES.map(moduleBlock);

// What app.tbhAddConnectors() takes. Each item says which block it came from, which revision and which copy;
// the app keeps fields it does not know, so this stays in the harness file.
// `box`: its plugs are on one box, such as an ECU, and are drawn as that. A whole harness with wires in it is not.
// `firmware` is the version picked for it, and `firmwares` those there are to pick from.
const markOf = ({ id, name, revision, data, firmware = '' }, copy) => ({ id, name, revision, copy, ...(data?.connectors?.length > 1 && !data.wires?.length && { box: true }), ...(data?.firmware?.length && { firmware, firmwares: firmwareNames(data) }) });
// `plugs`: the places in the module's list of the plugs to add, or all of them.
export function toInsert(block, copy, plugs = null) {
  const { data } = block;
  const mark = (list) => list.map((x, i) => ({ ...x, block: { ...markOf(block, copy), item: i } }));
  return { connectors: mark(data.connectors).filter((c, i) => !plugs || plugs.includes(i)), splices: mark(data.splices), freeEnds: mark(data.freeEnds), wires: data.wires, cables: data.cables || [] };
}

// Where a port of the block ended up in the design, once the app has given everything new ids. Null if it is not there.
export function placed(design, block, copy, end) {
  const find = (list, was) => {
    const item = block.data[list].findIndex((x) => x.id === was);
    return [item, design[list].find((x) => x.block?.copy === copy && x.block.item === item)];
  };
  if (end.type === 'pin') {
    const [item, now] = find('connectors', end.connectorId);
    const pin = now?.pins[block.data.connectors[item].pins.findIndex((p) => p.id === end.pinId)];
    return pin ? { pin: [now.id, pin.id] } : null;
  }
  const [, now] = end.type === 'splice' ? find('splices', end.spliceId) : find('freeEnds', end.freeEndId);
  return now ? { [end.type === 'splice' ? 'splice' : 'freeEnd']: now.id } : null;
}
// Which places are joined already: an end's key -> the net it is on. A pin through an inline connector is one net.
function nets(design) {
  const up = new Map();
  const root = (k) => {
    while (up.has(k) && up.get(k) !== k) k = up.get(k);
    return k;
  };
  for (const w of design.wires) up.set(root(JSON.stringify(endOf(w.endA))), root(JSON.stringify(endOf(w.endB))));
  return (end) => root(JSON.stringify(end));
}
export const endOf = (end) => (end.type === 'pin' ? { pin: [end.connectorId, end.pinId] } : end.type === 'splice' ? { splice: end.spliceId } : { freeEnd: end.freeEndId });

// For each port of the copy just put in: the places in the rest of the design that carry the same thing, best first.
// `loose`: the ports of a block that was taken out, whose far ends now want something.
// choice: the one to offer, or -1 when none is clearly the best.
export function matches(design, block, copy, loose = []) {
  const wired = new Set(design.wires.flatMap((w) => [w.endA, w.endB]).map((e) => JSON.stringify(endOf(e))));
  const waiting = new Map(loose.filter((p) => p.out).map((p) => [JSON.stringify(endOf(p.out)), p]));
  const net = nets(design);
  const open = [];
  const add = (end, label, names, score) => {
    const at = JSON.stringify(end);
    const from = waiting.get(at);
    const signal = names.concat(from ? [from.name] : []).map(signalOf).find(Boolean);
    if (signal) open.push({ end, label, signal, score: score + (from ? 8 : 0) + (wired.has(at) ? 0 : 1), base: from?.base || '', stripe: from?.stripe || '' });
  };
  for (const c of design.connectors) {
    if (c.block?.copy === copy) continue;
    for (const p of c.pins) add({ pin: [c.id, p.id] }, `${c.label} pin ${p.label}, ${p.circuitText || 'no name'}`, [p.circuitText || ''], 0);
  }
  for (const s of design.splices) if (s.block?.copy !== copy) add({ splice: s.id }, `Splice ${s.label}`, [s.label || ''], 3);
  for (const f of design.freeEnds) if (f.block?.copy !== copy) add({ freeEnd: f.id }, f.label || 'Loose end', [f.label || '', f.symbol === 'ground' ? 'ground' : ''], 3);

  return block.data.ports.map((port) => {
    const signal = signalOf(port.name);
    const from = placed(design, block, copy, port.end);
    const fits = !signal ? [] : open.filter((o) => o.signal.kind === signal.kind && o.signal.level === signal.level)
      .map((o) => {
        const [mine, theirs] = [signal.bus, o.signal.bus];
        // Two buses that both say which they are and differ are not the same one, whatever the pin is called.
        const bus = !mine || !theirs ? 0 : mine === theirs ? 4 : /^(\d|a|b)$/.test(mine) || /^(\d|a|b)$/.test(theirs) ? 0 : -20;
        return { ...o, score: o.score + bus };
      })
      .filter((o) => o.score > -10).sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
    // Only a CAN wire is offered ready-made, and only when both ends say they are the same bus and nothing else is as good.
    // Power needs the right fuse, and an output on the wrong input can do harm: a person picks those.
    const rival = fits.find((o) => fits.length && o.score === fits[0].score && net(o.end) !== net(fits[0].end));
    const sure = signal?.kind === 'can' && signal.bus && fits.length && fits[0].signal.bus === signal.bus && !rival;
    return { port, signal, from, fits: fits.slice(0, 60), choice: sure ? 0 : -1 };
  }).filter((m) => m.from);
}

// The wires for app.tbhEdit({ op: 'join' }), from [match, chosen index] pairs.
export const joins = (chosen) => chosen.filter(([, i]) => i >= 0).map(([m, i]) => ({
  from: m.from, to: m.fits[i].end, name: m.port.name, base: m.fits[i].base || m.port.base, stripe: m.fits[i].base ? m.fits[i].stripe : m.port.stripe,
}));

// Which item of `after` each item of `before` became: its index, or -1. By id, since a module cut again from the same
// harness keeps them, or else by name. No item is used twice.
function twins(before, after) {
  const taken = new Set();
  const pick = (test) => {
    const i = after.findIndex((y, n) => !taken.has(n) && test(y));
    if (i >= 0) taken.add(i);
    return i;
  };
  const found = before.map((x) => pick((y) => y.id === x.id));
  return found.map((i, n) => (i >= 0 ? i : before[n].label ? pick((y) => y.label === before[n].label) : -1));
}
const plain = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}+-]/gu, '');

// Whether the wiring differs: a plug, pin, wire, color, size or part number, or what a pin is said to do. Names of plugs,
// wires and splices, notes, capitals and spaces, and where things are drawn do not count.
export function changed(before, after) {
  const maps = {};
  for (const key of ['connectors', 'splices', 'freeEnds']) {
    maps[key] = twins(before[key], after[key]);
    if (before[key].length !== after[key].length || maps[key].includes(-1)) return true;
  }
  const pins = new Map(); // a pin of `after` -> the same pin of `before`
  for (const [i, old] of before.connectors.entries()) {
    const c = after.connectors[maps.connectors[i]];
    if (plain(old.partNumber).replace(/-/g, '') !== plain(c.partNumber).replace(/-/g, '') || old.pins.length !== c.pins.length) return true;
    const to = twins(old.pins, c.pins);
    for (const [n, p] of old.pins.entries()) {
      const q = c.pins[to[n]];
      if (!q || plain(p.label) !== plain(q.label) || plain(p.circuitText) !== plain(q.circuitText)) return true;
      pins.set(`${c.id} ${q.id}`, `${old.id} ${p.id}`);
    }
  }
  const same = (key) => new Map(before[key].map((x, i) => [after[key][maps[key][i]].id, x.id]));
  const [splices, freeEnds] = [same('splices'), same('freeEnds')];
  if (before.freeEnds.some((f, i) => (f.kind || '') !== (after.freeEnds[maps.freeEnds[i]].kind || ''))) return true;
  const wires = (data, now) => data.wires.map((w) => {
    const at = (e) => (e.type === 'pin' ? `pin ${now ? pins.get(`${e.connectorId} ${e.pinId}`) : `${e.connectorId} ${e.pinId}`}`
      : e.type === 'splice' ? `splice ${now ? splices.get(e.spliceId) : e.spliceId}` : `free ${now ? freeEnds.get(e.freeEndId) : e.freeEndId}`);
    return [...[at(w.endA), at(w.endB)].sort(), plain(w.baseColor), plain(w.stripeColor), w.gauge?.value ? `${w.gauge.value} ${w.gauge.system}` : ''].join('|');
  }).sort().join('\n');
  return wires(before, false) !== wires(after, true);
}

// A module that was put in a harness has new ids there. This gives a cut of it (`data`) the ids that `before`, a version of
// module `id`, has, so that a renamed plug is still known to be the same plug.
export function regain(data, before, id) {
  const news = new Map();
  const taken = new Set();
  const lists = {};
  for (const key of ['connectors', 'splices', 'freeEnds']) {
    lists[key] = data[key].map((x) => {
      const old = x.block?.id === id ? before[key][x.block.item] : null;
      if (!old || taken.has(old.id)) return x;
      taken.add(old.id);
      news.set(x.id, old.id);
      if (key !== 'connectors') return { ...x, id: old.id };
      const used = new Set();
      const pins = x.pins.map((p, n) => {
        const twin = old.pins.find((q) => q.label === p.label && !used.has(q.id)) || (x.pins.length === old.pins.length && !used.has(old.pins[n].id) && old.pins[n]);
        if (!twin) return p;
        used.add(twin.id);
        news.set(`${x.id} ${p.id}`, twin.id);
        return { ...p, id: twin.id };
      });
      return { ...x, id: old.id, pins };
    });
  }
  const end = (e) => (e.type === 'pin' ? { ...e, connectorId: news.get(e.connectorId) || e.connectorId, pinId: news.get(`${e.connectorId} ${e.pinId}`) || e.pinId }
    : e.type === 'splice' ? { ...e, spliceId: news.get(e.spliceId) || e.spliceId } : { ...e, freeEndId: news.get(e.freeEndId) || e.freeEndId });
  return { ...data, ...lists, wires: data.wires.map((w) => ({ ...w, endA: end(w.endA), endB: end(w.endB) })), ports: data.ports.map((p) => ({ ...p, end: end(p.end) })) };
}

// What changed between two versions of a module. Plugs are matched by id or else by name; pins by id or number.
// pins: [{ plug, pin, field, was, now }], other: what only a person can carry over, in words,
// plug: old index -> new index (or -1), splice and free the same.
export function compare(before, after) {
  const map = (key) => twins(before[key], after[key]);
  const [plug, splice, free] = [map('connectors'), map('splices'), map('freeEnds')];
  const pins = [];
  const other = [];
  const firmware = []; // in words too, but nothing for a person to carry over
  before.connectors.forEach((old, i) => {
    const c = after.connectors[plug[i]];
    if (!c) return other.push(`Plug ${old.label} is gone.`);
    if ((c.label || '') !== (old.label || '')) other.push(`Plug ${old.label} is now called ${c.label || '(no name)'}.`);
    if ((c.partNumber || '') !== (old.partNumber || '')) other.push(`${old.label}: part number ${old.partNumber || '(none)'} is now ${c.partNumber || '(none)'}.`);
    const to = twins(old.pins, c.pins);
    old.pins.forEach((p, n) => {
      const now = c.pins[to[n]];
      if (!now) return other.push(`${old.label} pin ${p.label} is gone.`);
      if (now.label !== p.label) other.push(`${old.label} pin ${p.label} is now pin ${now.label}. Move its wire.`);
      for (const field of ['circuitText', 'notes'])
        if ((now[field] || '') !== (p[field] || '')) pins.push({ plug: i, pin: n, field, was: p[field] || '', now: now[field] || '' });
    });
    c.pins.forEach((q, n) => {
      if (!to.includes(n)) other.push(`${old.label} has a new pin ${q.label}: ${q.circuitText || 'no name'}.`);
    });
  });
  after.connectors.forEach((c, i) => {
    if (!plug.includes(i)) other.push(`New plug ${c.label}, ${c.pins.length} pins.`);
  });
  // A thing that was renamed goes by its old name here, so that its wires are not taken for new ones.
  const old = (key, map, i) => (map.includes(i) ? before[key][map.indexOf(i)] : after[key][i]);
  const say = (data, end) => {
    const now = data === after;
    if (end.type !== 'pin') {
      const [key, map, id] = end.type === 'splice' ? ['splices', splice, end.spliceId] : ['freeEnds', free, end.freeEndId];
      const i = data[key].findIndex((x) => x.id === id);
      return (now ? old(key, map, i) : data[key][i])?.label || (key === 'splices' ? 'a splice' : 'a loose end');
    }
    const i = data.connectors.findIndex((x) => x.id === end.connectorId);
    return `${(now ? old('connectors', plug, i) : data.connectors[i])?.label} pin ${data.connectors[i]?.pins.find((p) => p.id === end.pinId)?.label}`;
  };
  // Several wires can join the same two places.
  const wires = (data) => {
    const all = new Map();
    for (const w of data.wires) {
      const ends = [say(data, w.endA), say(data, w.endB)].sort().join(' to ');
      const look = [w.baseColor, w.stripeColor].filter(Boolean).join('/') + (w.gauge?.value ? ` ${w.gauge.value} ${w.gauge.system}` : '');
      all.set(ends, [...(all.get(ends) || []), look].sort());
    }
    return all;
  };
  const [had, has] = [wires(before), wires(after)];
  const looks = (list) => list.map((l) => l.trim()).filter(Boolean).join(' and ') || 'not described';
  for (const [ends, look] of had) {
    const now = has.get(ends);
    if (!now) other.push(`The wire from ${ends} is gone.`);
    else if (now.join('|') !== look.join('|'))
      other.push(now.length === look.length ? `The wire from ${ends} was ${looks(look)} and is now ${looks(now)}.` : `From ${ends} there were ${look.length} wires and there are now ${now.length}.`);
  }
  for (const f of after.firmware || []) {
    const was = before.firmware?.find((x) => x.name === f.name);
    const fresh = f.pins.filter((p) => !was?.pins.some((q) => pinKey(q) === pinKey(p) && q.text === p.text));
    if (fresh.length) firmware.push(`Firmware ${f.name}: ${firmwareInWords(after, { pins: fresh }).join(', ')}.`);
  }
  for (const f of before.firmware || []) if (!after.firmware?.some((x) => x.name === f.name)) firmware.push(`Firmware ${f.name} is gone.`);
  for (const [ends, look] of has) if (!had.has(ends)) other.push(`New wire from ${ends}${look.some(Boolean) ? `, ${looks(look)}` : ''}.`);
  return { pins, other, firmware, plug, splice, free };
}
export const inWords = (data, { pins, other, firmware = [] }) => [
  ...pins.map((p) => {
    const c = data.connectors[p.plug];
    return `${c.label} pin ${c.pins[p.pin].label}${p.field === 'notes' ? ' note' : ''}: "${p.was || 'nothing'}" is now "${p.now || 'nothing'}".`;
  }), ...other, ...firmware,
];

// The modules a design holds: [{ id, name, revision, copy }], one for each copy.
export function used(design) {
  const copies = new Map();
  for (const l of ['connectors', 'splices', 'freeEnds'])
    for (const { block } of design[l]) if (block?.copy && !copies.has(block.copy)) copies.set(block.copy, block);
  return [...copies.values()].map(({ id, name, revision, copy, firmware }) => ({ id, name, revision, copy, ...(firmware && { firmware }) }));
}

// The change for app.tbhEdit({ op: 'updateBlock' }) that brings one copy to `newest`. A pin whose text is no longer
// what the old version had was changed by the person: it is left, and named in `kept`.
export function bring(design, copy, before, newest, difference) {
  const kept = [];
  const mark = (item) => ({ ...markOf(newest, copy), item });
  const mine = (list) => design[list].filter((x) => x.block?.copy === copy);
  const connectors = mine('connectors').map((c) => {
    const pins = new Map();
    for (const p of difference.pins.filter((x) => x.plug === c.block.item)) {
      const { label } = before.connectors[p.plug].pins[p.pin];
      const pin = c.pins[p.pin]?.label === label ? c.pins[p.pin] : c.pins.find((x) => x.label === label);
      if (!pin) continue;
      const have = pin[p.field] || '';
      if (have === p.was) pins.set(pin.id, { ...pins.get(pin.id), id: pin.id, [p.field]: p.now });
      else if (have !== p.now) kept.push(`${c.label} pin ${pin.label}: you have "${have || 'nothing'}", the module now says "${p.now || 'nothing'}".`);
    }
    return { id: c.id, block: mark(difference.plug[c.block.item] ?? -1), pins: [...pins.values()] };
  });
  const marks = (list, map) => mine(list).map((x) => ({ id: x.id, block: mark(map[x.block.item] ?? -1) }));
  return { change: { connectors, splices: marks('splices', difference.splice), freeEnds: marks('freeEnds', difference.free) }, kept };
}
