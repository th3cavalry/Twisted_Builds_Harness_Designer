// SPDX-License-Identifier: GPL-3.0-or-later
// Blocks: reusable parts of a harness. What is cut out of a design, and what joins to what when one is put in.
// Nothing here touches the page or the app, so web/test.mjs can run it.
import { MODULES, moduleJson } from './modules.js';

export const BLOCK_KINDS = {
  engine: 'Engine', trans: 'Transmission', ecu: 'Engine ECU', tcu: 'Transmission controller', power: 'Power distribution',
  can: 'CAN gateway', body: 'Body and chassis', other: 'Other',
};

const keyOf = (end) => (end.type === 'pin' ? `pin ${end.connectorId}` : `${end.type} ${end.spliceId || end.freeEndId}`);

// What a name on a pin, wire, splice or ground means, so that two blocks can be matched: { kind, level, bus }.
// Null when it is not something blocks share (an injector, a sensor's own ground).
export function signalOf(text) {
  const t = ` ${text.toLowerCase().replace(/[\s_,;:()/-]+/g, ' ')} `;
  const has = (pattern) => pattern.test(t);
  if (has(/\bcan\b|\bptcan\b|\bkcan\b/)) {
    const level = has(/ (high|hi|h|p) /) ? 'high' : has(/ (low|lo|l|n) /) ? 'low' : '';
    if (!level) return null;
    const bus = has(/ (pt|ptcan|powertrain|engine ecu|transmission|trans) /) ? 'pt' : has(/ (k|kcan) can |kcan/) ? 'k' : has(/ f can /) ? 'f'
      : has(/ d can |diagnos|obd/) ? 'd' : has(/ nox /) ? 'nox' : t.match(/ can (\d|a|b) /)?.[1] || '';
    return { kind: 'can', level, bus };
  }
  if (has(/ in ground |shift (up|down)/)) return null; // an input that is switched to ground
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

// The built-in modules as blocks: every pin that carries something shared is a port.
export const moduleBlock = (m) => {
  const data = JSON.parse(moduleJson(m));
  data.ports = data.connectors.flatMap((c) => c.pins.filter((p) => signalOf(p.circuitText))
    .map((p) => ({ name: p.circuitText, end: { type: 'pin', connectorId: c.id, pinId: p.id }, base: '', stripe: '' })));
  return { id: m.id, name: `${m.maker} ${m.name}`, kind: m.kind, fits: '', note: m.note, source: m.source[1], sourceName: m.source[0], status: 'maker',
    plugs: data.connectors.length, pins: data.connectors.reduce((n, c) => n + c.pins.length, 0), revision: 1, builtIn: true, data };
};
export const BUILT_IN = MODULES.map(moduleBlock);

// What app.tbhAddConnectors() takes. Each item says which block it came from, which revision and which copy;
// the app keeps fields it does not know, so this stays in the harness file.
export function toInsert({ id, name, revision, data }, copy) {
  const mark = (list) => list.map((x, i) => ({ ...x, block: { id, name, revision, copy, item: i } }));
  return { connectors: mark(data.connectors), splices: mark(data.splices), freeEnds: mark(data.freeEnds), wires: data.wires, cables: data.cables || [] };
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

;if (globalThis.pageFiles) pageFiles.seen["blocks.js"] = "c57afca";
