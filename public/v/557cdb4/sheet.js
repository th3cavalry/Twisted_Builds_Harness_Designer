// SPDX-License-Identifier: GPL-3.0-or-later
// The spreadsheet: the same harness as rows and columns, for those who think that way. It has no copy of its own: every cell
// that is filled in changes the harness, and every change on the drawing shows here. The rows below the last wire are for new
// ones: a wire is made as soon as both of its ends are known.
import { el, icon, dot, say, COLORS } from './kit.js';
import { makeGrid } from './grid.js';
import { connectorChoices, functionChoices } from './names.js';
import { colorReader, isGround, isSplice, sizeReader } from './wirelist.js';

const SIZES = [24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2].map((v) => ({ value: `${v} AWG` }));
const METRIC = [0.35, 0.5, 0.75, 1, 1.5, 2.5, 4, 6, 10, 16].map((v) => ({ value: `${v} mm2` }));
const ENDS = ['from', 'fromPin', 'to', 'toPin'];
const PARTS = [['terminalPartNumber', 'Terminal'], ['sealPartNumber', 'Seal'], ['plugPartNumber', 'Cavity plug']];
const newId = () => crypto.randomUUID();

// ---- reading what was typed ----
export const colorText = (code) => (code ? COLORS[code.toUpperCase()]?.[0] || code : '');
// "Red with a white stripe", "RD/WH" or "Red": { baseColor, stripeColor, known }.
export function readColor(text) {
  const plain = String(text).replace(/^(.+?)\s+with\s+(?:an?\s+)?(.+?)(?:\s+stripe)?$/i, '$1/$2');
  const byName = Object.entries(COLORS).find(([, [name]]) => name.toLowerCase() === plain.trim().toLowerCase());
  return byName ? { baseColor: byName[0], stripeColor: '', known: true } : colorReader([plain])(plain);
}
export function readSize(text, units) {
  if (!text) return { system: 'mm2', value: 0 }; // shown as not known
  return sizeReader([], units === 'in' && !/[.,]/.test(text) ? 'awg' : 'mm2')(text);
}
// Where an end goes, from a name and a pin as typed: { end } with what has to be made for it in `add`, or { wait: why }.
// `data`: engine.table() with what this same change makes already.
export function readEnd(name, pin, data, now) {
  const same = (a, b) => (a || '').trim().toLowerCase() === b.trim().toLowerCase();
  if (!name) return { wait: pin ? 'Say which plug this pin is on.' : '' };
  let plug = data.connectors.find((c) => c.id === now?.[0] && same(c.label, name)) || data.connectors.find((c) => same(c.label, name));
  if (!plug && !pin) { // "J1:3" in one cell
    const both = /^(.+?)\s*(?:[:/]\s*|\s+(?:pin|cavity)\s+)([\w+-]{1,8})$/i.exec(name);
    if (both) return readEnd(both[1], both[2], data, now);
  }
  const loose = [...data.splices.map((s) => [s, 'splice']), ...data.freeEnds.map((f) => [f, 'free'])];
  const point = !plug && (loose.find(([x]) => x.id === now?.[0] && same(x.label, name)) || loose.find(([x, kind]) => same(x.label, name) && (kind === 'splice' || (!pin && !isGround(name)))));
  if (point) return pin ? { wait: `${point[0].label} is a ${point[1] === 'splice' ? 'splice' : 'loose end'}, so it has no pins.` } : { end: point[1] === 'splice' ? { type: 'splice', spliceId: point[0].id } : { type: 'free', freeEndId: point[0].id } };
  if (!pin) {
    if (plug) return { wait: `Which pin of ${plug.label}?` };
    if (isSplice(name)) return { make: 'splice', name };
    if (isGround(name)) return { make: 'ground', name };
    return { wait: `There is no plug called ${name} yet. Fill in a pin to make one, or make it:`, offer: ['splice', 'lead'] };
  }
  if (!plug) return { make: 'plug', name, pin };
  const there = plug.pins.find((p) => p.id === now?.[1] && same(p.label, pin)) || plug.pins.find((p) => same(p.label, pin));
  return there ? { end: { type: 'pin', connectorId: plug.id, pinId: there.id } } : { make: 'pin', plug, pin };
}
// Does what readEnd() asks for: adds it to `change` and to `data`, so that the next row finds it. Gives the end.
export function makeEnd(made, change, data) {
  const { name, pin } = made;
  const add = (list, item, own = item) => {
    (change[list] ||= []).push(item);
    data[list].push(own);
  };
  if (made.make === 'plug') {
    const plug = { id: newId(), label: name, pins: [{ id: newId(), label: pin }] };
    add('connectors', plug);
    return { type: 'pin', connectorId: plug.id, pinId: plug.pins[0].id };
  }
  if (made.make === 'pin') {
    const id = newId();
    const fresh = change.connectors?.find((c) => c.id === made.plug.id);
    if (!fresh) (change.pins ||= []).push({ connector: made.plug.id, id, label: pin });
    made.plug.pins.push({ id, label: pin }); // `fresh` is the same object
    return { type: 'pin', connectorId: made.plug.id, pinId: id };
  }
  const id = newId();
  if (made.make === 'splice') {
    add('splices', { id, label: name, partNumber: '' });
    return { type: 'splice', spliceId: id };
  }
  add('freeEnds', { id, label: name, kind: made.make === 'ground' ? 'eyelet' : 'flyingLead', terminalPartNumber: '', ...(made.make === 'ground' && { symbol: 'ground' }) });
  return { type: 'free', freeEndId: id };
}

// `act`: { name(), beside(on), excel() }
export function startSheet(box, engine, act) {
  let data = null;
  let tab = 'wires';
  let filter = '';
  let drafts = []; // new wires that are not whole yet: { id, text: { key: typed } }
  const pending = new Map(); // wires whose new ends are not whole yet: id -> { from, fromPin, to, toPin }
  // A harness that was made here arranges itself, until someone moves a thing on the drawing.
  const ours = new Set(); // how the drawing was left after each change made here, since undo goes back through them
  const drawn = () => JSON.stringify(engine.schematic()?.at || {});
  const table = async (change) => {
    const tidy = !data.connectors.length || ours.has(drawn());
    const done = await engine.change({ ...change, op: 'table', tidy });
    if (done && tidy) ours.add(drawn());
    return done;
  };
  let selected = ''; // the wire picked here last, so that the drawing's answer is not taken for a new pick
  let timer;

  const labels = () => data.connectors.map((c) => c.label).filter(Boolean);
  const endWords = ([id, pin]) => {
    const plug = data.connectors.find((c) => c.id === id);
    if (plug) return [plug.label || 'Unnamed', plug.pins.find((p) => p.id === pin)?.label || ''];
    return [[...data.splices, ...data.freeEnds].find((x) => x.id === id)?.label || 'Unnamed', ''];
  };
  const wordsOf = (w) => {
    const [[from, fromPin], [to, toPin]] = [endWords(w.a), endWords(w.b)];
    return { from, fromPin, to, toPin };
  };
  const lookOf = (color) => (color ? dot(color, color) : null);

  // ---- the three sheets ----
  const names = () => [...labels().map((value) => ({ value, detail: 'Plug' })), ...data.splices.filter((s) => s.label).map((s) => ({ value: s.label, detail: 'Splice' })),
    ...[...new Set(data.freeEnds.map((f) => f.label).filter(Boolean))].map((value) => ({ value, detail: 'Loose end' })), ...connectorChoices(labels()).slice(0, 30)];
  const pinsFor = (key) => (row) => {
    const plug = data.connectors.find((c) => c.label && c.label.toLowerCase() === (row.cells[key].text || '').toLowerCase());
    const used = new Set(data.wires.flatMap((w) => [w.a[1], w.b[1]]));
    return (plug?.pins || []).map((p) => ({ value: p.label, detail: [p.circuitText, used.has(p.id) ? 'has a wire' : ''].filter(Boolean).join(', ') }));
  };
  const colors = () => Object.values(COLORS).map(([value]) => ({ value }));
  const SHEETS = {
    wires: { title: 'Wires', columns: [
      { key: 'circuit', title: 'Circuit', wide: 76 }, { key: 'name', title: 'Function', wide: 170, choices: () => functionChoices([...new Set(data.wires.map((w) => w.name).filter(Boolean))]) },
      { key: 'from', title: 'From', wide: 140, choices: names }, { key: 'fromPin', title: 'Pin', wide: 56, choices: pinsFor('from') }, { key: 'to', title: 'To', wide: 140, choices: names }, { key: 'toPin', title: 'Pin', wide: 56, choices: pinsFor('to') },
      { key: 'color', title: 'Color', wide: 104, choices: colors }, { key: 'stripe', title: 'Stripe', wide: 104, choices: colors }, { key: 'size', title: 'Size', wide: 82, choices: () => (data.units === 'in' ? [...SIZES, ...METRIC] : [...METRIC, ...SIZES]) },
      { key: 'length', title: 'Length', wide: 84 }, { key: 'cable', title: 'Cable', wide: 84, fixed: true }] },
    pins: { title: 'Pins', columns: [
      { key: 'plug', title: 'Plug', wide: 150, fixed: true }, { key: 'label', title: 'Pin', wide: 60 }, { key: 'circuitText', title: 'Function', wide: 190, choices: () => functionChoices([...new Set(data.wires.map((w) => w.name).filter(Boolean))]) },
      { key: 'wired', title: 'Goes to', wide: 170, fixed: true }, ...PARTS.map(([key, title]) => ({ key, title, wide: 120, choices: (row) => engine.choices({ what: 'pinParts', id: row.plug, row: row.at, field: key }) })), { key: 'notes', title: 'Notes', wide: 200 }] },
    plugs: { title: 'Plugs', columns: [
      { key: 'label', title: 'Name', wide: 160, choices: () => connectorChoices(labels()) }, { key: 'factoryCode', title: 'Factory code', wide: 110 }, { key: 'partNumber', title: 'Part number', wide: 140, choices: () => engine.choices({ what: 'housings' }) },
      { key: 'manufacturer', title: 'Maker', wide: 120 }, { key: 'count', title: 'Pins', wide: 56 }, { key: 'wired', title: 'Wired', wide: 60, fixed: true }, { key: 'description', title: 'Description', wide: 200 }, { key: 'notes', title: 'Notes', wide: 200 }] },
  };
  const blankRows = (n) => {
    while (drafts.filter((d) => !Object.values(d.text).some(Boolean)).length < n) drafts.push({ id: newId(), text: {} });
  };
  function wireRow(w) {
    const now = wordsOf(w);
    const typed = pending.get(w.id);
    const cells = { circuit: { text: w.circuit }, name: { text: w.name }, color: { text: colorText(w.base), dot: lookOf(w.base) }, stripe: { text: colorText(w.stripe), dot: lookOf(w.stripe) }, size: { text: w.size },
      length: { text: w.length, soft: !w.byHand, why: w.byHand ? 'Set by hand. Empty it to use the layout again.' : w.length ? 'From the layout' : 'The layout has no length for it yet' }, cable: { text: w.cable } };
    for (const key of ENDS) cells[key] = { text: typed ? typed[key] : now[key], bad: typed ? 'Not finished: the wire still runs as before' : '' };
    return { id: w.id, wire: w, cells, locked: w.supplied ? ['color', 'stripe', 'size', 'length'] : [], kind: w.factory ? 'factory' : '' };
  }
  const draftRow = (d) => {
    const cells = Object.fromEntries(SHEETS.wires.columns.map(({ key }) => [key, { text: d.text[key] || '' }]));
    if (Object.values(d.text).some(Boolean)) for (const key of ENDS) if (!d.text[key]) cells[key].bad = 'Needed before this is a wire';
    return { id: d.id, draft: d, cells, kind: 'draft' };
  };
  const ROWS = {
    wires() {
      blankRows(Math.max(3, 14 - data.wires.length));
      return [data.wires.map(wireRow), drafts.map(draftRow)];
    },
    pins() {
      const far = new Map();
      for (const w of data.wires) for (const [here, there] of [[w.a, w.b], [w.b, w.a]]) far.set(here.join(), [...(far.get(here.join()) || []), endWords(there).filter(Boolean).join(' pin ')]);
      return [data.connectors.flatMap((c) => c.pins.map((p, at) => ({ id: p.id, plug: c.id, at, cells: {
        plug: { text: c.label || 'Unnamed' }, wired: { text: (far.get([c.id, p.id].join()) || []).join(', ') }, ...Object.fromEntries(['label', 'circuitText', 'terminalPartNumber', 'sealPartNumber', 'plugPartNumber', 'notes'].map((k) => [k, { text: p[k], shown: (p[k] || '').replace(/\n/g, ' ') }])),
      } }))), []];
    },
    plugs() {
      const used = new Set(data.wires.flatMap((w) => [w.a[1], w.b[1]]));
      return [data.connectors.map((c) => ({ id: c.id, plug: c.id, cells: { ...Object.fromEntries(['label', 'factoryCode', 'partNumber', 'manufacturer', 'description', 'notes'].map((k) => [k, { text: c[k], shown: (c[k] || '').replace(/\n/g, ' ') }])),
        count: { text: String(c.pins.length) }, wired: { text: String(c.pins.filter((p) => used.has(p.id)).length) } } })),
      [{ id: 'new plug', fresh: true, kind: 'draft', locked: ['factoryCode', 'partNumber', 'manufacturer', 'count', 'description', 'notes'], cells: {} }]];
    },
  };

  // ---- what was typed ----
  async function commitWires(cells) {
    const change = { wires: [], names: [] };
    const known = structuredClone({ connectors: data.connectors, splices: data.splices, freeEnds: data.freeEnds });
    const byRow = new Map();
    for (const [row, key, value] of cells) byRow.set(row, { ...byRow.get(row), [key]: value });
    const odd = new Set();
    const settled = [];
    for (const [row, typed] of byRow) {
      const { wire, draft } = row;
      const all = draft ? { ...draft.text, ...typed } : typed;
      const set = {};
      const lengths = {};
      if ('color' in all || 'stripe' in all) {
        if ('color' in all) {
          const c = readColor(all.color);
          set.baseColor = c.baseColor;
          if (c.stripeColor && !all.stripe) set.stripeColor = c.stripeColor;
          if (!c.known) odd.add(all.color);
        }
        if ('stripe' in all) {
          const c = readColor(all.stripe);
          set.stripeColor = c.baseColor || set.stripeColor || '';
          if (!c.known) odd.add(all.stripe);
        }
      }
      if ('size' in all && (all.size || wire)) {
        const gauge = readSize(all.size, data.units);
        if (gauge) set.gauge = gauge;
        else odd.add(all.size);
      }
      if ('length' in all && (all.length || wire)) lengths.lengthOverrideMm = all.length;
      if ('circuit' in all && (all.circuit || wire)) set.circuitId = all.circuit;
      if ('name' in all) wire ? change.names.push({ id: wire.id, name: all.name }) : (set.name = all.name || '');
      if (draft || ENDS.some((k) => k in typed) || pending.has(row.id)) {
        const now = wire ? { ...wordsOf(wire), ...pending.get(wire.id), ...typed } : all;
        const same = wire && ENDS.every((k) => (now[k] || '') === wordsOf(wire)[k]);
        const read = (name, pin, end) => readEnd(now[name] || '', now[pin] || '', known, end);
        const ends = [read('from', 'fromPin', wire?.a), read('to', 'toPin', wire?.b)];
        if (same) settled.push(() => pending.delete(row.id));
        else if (ends.every((e) => e.end || e.make)) {
          set.endA = ends[0].end || makeEnd(ends[0], change, known);
          const second = read('to', 'toPin', wire?.b); // the first end may just have made this plug
          set.endB = second.end || makeEnd(second, change, known);
          settled.push(() => (draft ? (drafts = drafts.filter((d) => d !== draft)) : pending.delete(row.id)));
        } else if (draft) {
          settled.push(() => Object.assign(draft.text, typed));
          continue;
        } else settled.push(() => pending.set(row.id, Object.fromEntries(ENDS.map((k) => [k, now[k] || '']))));
      }
      if (draft && !set.endA) continue;
      if (Object.keys(set).length || Object.keys(lengths).length) change.wires.push({ id: row.id, set, lengths });
    }
    if (change.wires.length || change.names.length || change.connectors || change.pins) if (!(await table(change))) return draw();
    for (const done of settled) done();
    if (odd.size) say(`Kept as written, but not known: ${[...odd].join(', ')}`, true);
    draw();
  }
  async function commitPins(cells) {
    const plugs = new Map();
    for (const [row, field, value] of cells) plugs.set(row.plug, [...(plugs.get(row.plug) || []), { row: row.at, field, text: value }]);
    for (const [id, list] of plugs) await engine.change({ op: 'pins', id, cells: list });
    draw();
  }
  async function commitPlugs(cells) {
    const plugs = new Map();
    for (const [row, key, value] of cells) plugs.set(row, { ...plugs.get(row), [key]: value });
    for (const [row, typed] of plugs) {
      if (row.fresh) {
        if (typed.label) await table({ connectors: [{ id: newId(), label: typed.label, pins: [{ id: newId(), label: '1' }] }] });
        continue;
      }
      const { count, ...set } = typed;
      if (Object.keys(set).length) await engine.change({ op: 'set', kind: 'connector', ids: [row.plug], set });
      if (count !== undefined && Number(count) > 0) await engine.change({ op: 'pinCount', id: row.plug, count: Number(count) });
    }
    draw();
  }
  async function removeRows(rows) {
    if (tab === 'pins') return say('A plug keeps its pins. Change how many it has on the Plugs sheet.');
    if (tab === 'wires') {
      const gone = new Set(rows.map((r) => r.id));
      drafts = drafts.filter((d) => !gone.has(d.id));
      for (const id of gone) pending.delete(id);
      const wires = rows.filter((r) => r.wire).map((r) => r.id);
      if (wires.length && (await table({ remove: wires }))) say(`${wires.length === 1 ? 'Wire' : `${wires.length} wires`} deleted. Undo brings ${wires.length === 1 ? 'it' : 'them'} back.`);
    } else {
      const plugs = rows.filter((r) => !r.fresh).map((r) => r.id);
      if (plugs.length && (await engine.change({ op: 'takeOut', connectors: plugs, splices: [], freeEnds: [] }))) say(`${plugs.length === 1 ? 'Plug' : `${plugs.length} plugs`} deleted, with the wires on ${plugs.length === 1 ? 'it' : 'them'}. Undo brings all of it back.`);
    }
    draw();
  }

  // ---- the page ----
  const commit = { wires: commitWires, pins: commitPins, plugs: commitPlugs };
  const grids = Object.fromEntries(Object.entries(SHEETS).map(([id, { columns, title }]) => {
    const grid = makeGrid(columns, {
      commit: commit[id], remove: removeRows, sorted: () => draw(), undo: () => engine.change({ op: 'undo' }), redo: () => engine.change({ op: 'redo' }),
      room: id === 'wires' ? (n) => {
        for (let i = 0; i < n; i++) drafts.push({ id: newId(), text: {} });
        draw();
      } : null,
      moved: (row) => {
        tellRow(row);
        clearTimeout(timer);
        timer = setTimeout(() => {
          const pick = row?.wire ? ['wire', row.id] : row?.plug ? ['connector', row.plug] : null;
          if (!pick || pick[1] === selected) return;
          selected = pick[1];
          engine.now({ op: 'select', kind: pick[0], id: pick[1] });
          dispatchEvent(new Event('tbhchange'));
        }, 140);
      },
    });
    grid.table.setAttribute('aria-label', title);
    return [id, grid];
  }));
  const search = el('input', { type: 'search', placeholder: 'Find in this sheet', 'aria-label': 'Find in this sheet' });
  search.oninput = () => {
    filter = search.value;
    draw();
  };
  const beside = el('button.beside', { type: 'button', onclick: () => act.beside(beside.getAttribute('aria-pressed') !== 'true') }, icon('segment'), 'Drawing beside it');
  const remove = el('button', { type: 'button', onclick: () => grids[tab].removeRows() }, icon('bin'), el('span', {}, 'Delete rows'));
  const tabs = el('nav', { 'aria-label': 'Sheets' });
  const told = el('p.told', { role: 'status' });
  const holder = el('div.scroll');
  box.append(el('header', {}, el('span.find', {}, icon('search'), search), told, remove, el('button', { type: 'button', onclick: () => act.excel() }, icon('file'), el('span', {}, 'Excel')), beside), holder, tabs);

  // What the row under the cursor still needs, in words.
  function tellRow(row) {
    const parts = [];
    if (tab === 'wires' && data && row) {
      const typed = row.draft?.text || pending.get(row.id);
      if (typed && Object.values(typed).some(Boolean)) {
        const now = row.wire;
        for (const [name, pin, end] of [['from', 'fromPin', now?.a], ['to', 'toPin', now?.b]]) {
          const read = readEnd(typed[name] || '', typed[pin] || '', data, end);
          if (read.end || read.make) continue;
          parts.push(el('span', {}, read.wait || (name === 'to' ? 'Say where it goes to.' : 'Say where it comes from.')));
          for (const kind of read.offer || []) parts.push(el('button.small', { type: 'button', onclick: async () => {
            const id = newId();
            const label = typed[name];
            await table({ ...(kind === 'splice' ? { splices: [{ id, label, partNumber: '' }] } : { freeEnds: [{ id, label, kind: 'flyingLead', terminalPartNumber: '' }] }) });
            data = engine.table() || data;
            await commitWires([[row, name, label]]);
          } }, kind === 'splice' ? 'A splice' : 'A loose lead'));
          break;
        }
        if (now) parts.push(el('button.small', { type: 'button', onclick: () => {
          pending.delete(row.id);
          draw();
        } }, 'Put it back'));
      }
    }
    if (!parts.length) parts.push(el('span', {}, tab === 'wires' ? (data?.wires.length ? 'Type to replace. Paste works from Excel.' : 'One row for each wire: where it comes from and goes to. New plugs are made as you name them.') : tab === 'pins' ? 'Type to replace. Paste works from Excel. Wires are on their own sheet.' : 'A new name in the last row makes a new plug.'));
    told.replaceChildren(...parts);
  }

  const compare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  function draw() {
    if (box.hidden) return;
    data = engine.table() || data;
    if (!data) return;
    const ids = new Set(data.wires.map((w) => w.id));
    for (const id of pending.keys()) if (!ids.has(id)) pending.delete(id);
    const grid = grids[tab];
    let [main, extra] = ROWS[tab]();
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) {
      main = main.filter((r) => words.every((w) => Object.values(r.cells).some((c) => (c.text || '').toLowerCase().includes(w))));
      extra = [];
    }
    if (grid.sort) {
      const { key, down } = grid.sort;
      main = [...main].sort((a, b) => (compare(a.cells[key].text || '\uffff', b.cells[key].text || '\uffff')) * (down ? -1 : 1));
    }
    if (holder.firstChild !== grid.table) holder.replaceChildren(grid.table);
    grid.draw([...main, ...extra]);
    remove.hidden = tab === 'pins';
    const counts = { wires: data.wires.length, pins: data.connectors.reduce((n, c) => n + c.pins.length, 0), plugs: data.connectors.length };
    tabs.replaceChildren(...Object.entries(SHEETS).map(([id, { title }]) => el('button', { type: 'button', 'aria-current': id === tab ? 'page' : null, onclick: () => {
      grids[tab].finish();
      tab = id;
      draw();
      grids[tab].focus();
    } }, title, counts[id] ? el('span', {}, counts[id]) : null)));
    tellRow(grid.row);
  }
  // A wire picked on the drawing beside it is found here.
  function follow() {
    if (box.hidden) return;
    draw();
    const now = engine.selection();
    if (tab !== 'wires' || now?.kind !== 'wire' || now.items.length !== 1) return;
    const [{ id }] = now.items;
    if (id === selected) return;
    selected = id;
    grids.wires.show(id);
    tellRow(grids.wires.row);
  }
  addEventListener('tbhchange', () => setTimeout(follow));
  return {
    // Another harness is open: nothing half typed belongs to it.
    reset() {
      drafts = [];
      pending.clear();
      selected = '';
      ours.clear();
    },
    show(on) {
      if (box.hidden === !on) return;
      if (!on) grids[tab].finish();
      box.hidden = !on;
      if (!on) return;
      follow();
      grids[tab].focus();
    },
    besides(on, can) {
      beside.hidden = !can;
      beside.setAttribute('aria-pressed', on);
    },
  };
}
