// SPDX-License-Identifier: GPL-3.0-or-later
import { readDesign } from './tbh.js';
import { csv, labelLines, labelRows, labelsOf, pinKey, pinRows, testsOf } from './benchlist.js';
import { take } from './handoff.js';
import { showBoard } from './boardview.js';
import { checkCircuit, circuitsOf } from './fuses.js';
import { drawFace, faceOf, viewSide } from './faces.js';
import { allKept, forget, keep, kept } from './kept.js';
import { keepPage } from './offline.js';
import { shopLinks } from './suppliers.js';

const $ = (id) => document.getElementById(id);
const make = (tag, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text; // never innerHTML: designs can be other people's
  if (className) node.className = className;
  return node;
};
// As in src/app/ui/WireColors.cpp.
const COLORS = {
  BLK: '#1a1a1a', BRN: '#7b4a24', RED: '#d62728', ORN: '#ff8c1a', YEL: '#f2d21b', GRN: '#2ca02c', BLU: '#1f5fd6',
  VIO: '#8e44ad', GRY: '#8c8c8c', WHT: '#f5f5f5', PNK: '#f48fb1', TAN: '#d2b48c', 'LT GRN': '#90ee90',
  'DK GRN': '#1b5e20', 'LT BLU': '#81c3f5', 'DK BLU': '#0d2b6b',
};
const rgb = (code) => COLORS[code.toUpperCase()] || (/^#[0-9a-f]{6}$/i.test(code) ? code : '');

let connectors = [];
let design = null;
// What the person noted: 'connector pin' -> { plan, done }, 'wire id' -> { fuse, amps },
// 'board' -> { angles, turn }.
let marks = {};
let storageKey = '';
let fileName = 'harness';
// Signed in, notes on an online design also go to the account. Changes made without a
// connection wait in `unsent` and in the browser.
let account = '';
let unsent = {};
let sending = false;

const say = (message) => ($('status').textContent = message);
// Fetches, but gives up on a signal too weak to be of use.
const soon = (path, wait = 8000) => fetch(path, { signal: AbortSignal.timeout(wait) });
const guard = (action) => (...args) => Promise.resolve().then(() => action(...args)).catch((e) => say(e.message));

function storeLocally() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(marks));
    if (account) localStorage.setItem(`${storageKey} unsent`, JSON.stringify(unsent));
    return true;
  } catch {
    return false;
  }
}

function fromStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}

async function send() {
  if (!account || sending || !Object.keys(unsent).length) return;
  sending = true;
  const batch = unsent;
  unsent = {};
  const reply = await fetch(account, { method: 'PUT', body: JSON.stringify(batch) }).catch(() => null);
  sending = false;
  if (reply?.ok) {
    say('Notes saved to your account.');
  } else {
    unsent = { ...batch, ...unsent };
    const why = reply && (await reply.json().catch(() => ({}))).error;
    say(why ? `Notes not saved to your account: ${why}` : 'No connection. Notes are kept on this device and sent later.');
  }
  storeLocally();
}
let timer;
window.addEventListener('online', send);
document.addEventListener('visibilitychange', send);

// Notes `value` under `key`; null forgets it.
function note(key, value) {
  if (value) marks[key] = value;
  else delete marks[key];
  if (account) {
    unsent[key] = value;
    clearTimeout(timer);
    timer = setTimeout(send, 800);
  }
  if (!storeLocally() && !account) say('This browser does not keep notes. Export the pin list before you close the page.');
}

// `copy`: when it was kept, if this is the copy on this device because there is no connection.
async function open(bytes, name, source, id = '', copy = 0) {
  design = await readDesign(bytes).catch(() => {
    throw new Error('That file could not be read as a harness (.tbh).');
  });
  connectors = design.connectors;
  fileName = name.replace(/\.tbh$/i, '');
  storageKey = `tbh-bench ${source}`;
  marks = fromStorage(storageKey);
  account = '';
  const reply = id && !copy && (await soon(`/api/bench/${id}`).catch(() => null));
  if (reply?.ok) {
    account = `/api/bench/${id}`;
    const { notes } = await reply.json();
    // Notes made before signing in are not lost, but what the account has comes first.
    const early = Object.fromEntries(Object.entries(marks).filter(([key]) => !(key in notes)));
    unsent = localStorage.getItem(`${storageKey} unsent`) === null ? early : fromStorage(`${storageKey} unsent`);
    marks = { ...notes, ...unsent };
    for (const key of Object.keys(marks)) if (marks[key] === null) delete marks[key];
    storeLocally();
    send();
    // Notes are only kept in the account once its owner has agreed to the Terms.
    const me = await fetch('/api/me').then((r) => r.json()).catch(() => null);
    import('./agree.js').then(({ agreed }) => agreed(me)).then((yes) => (yes ? send() : location.reload()));
  } else if (id && reply?.status !== 401) {
    unsent = fromStorage(`${storageKey} unsent`);
    account = `/api/bench/${id}`; // no connection right now
  }
  $('name').textContent = fileName;
  if (!copy) keep({ key: source, kind: source.split(' ')[0], id, name, source: bytes }).then(ready);
  else $('offline').textContent = `No connection. This is the copy from ${new Date(copy).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`;
  say(!connectors.length ? 'This harness has no connectors.'
    : account && copy ? 'Your notes stay on this device and are sent when you are online again.'
    : account ? 'Your notes are saved to your account.' : 'Your notes stay in this browser.');
  $('start').hidden = true;
  view('view');
  draw();
}

// Says so once the page and the harness are both on this device.
let page = Promise.resolve(false);
async function ready(harness) {
  if (harness && (await page)) $('offline').textContent = 'Opens without internet on this device.';
}

const VIEWS = ['view', 'label-view', 'fuse-view', 'board-view', 'test-view'];
const view = (shown) => VIEWS.forEach((id) => ($(id).hidden = id !== shown));

function wireLine(wire) {
  const line = make('small');
  if (rgb(wire.base)) {
    const swatch = make('span', '', 'swatch');
    const base = rgb(wire.base);
    const stripe = wire.stripe && rgb(wire.stripe);
    swatch.style.background = stripe ? `linear-gradient(${base} 35%, ${stripe} 35% 65%, ${base} 65%)` : base;
    line.append(swatch);
  }
  line.append([wire.color, wire.size, `to ${wire.to}`].filter(Boolean).join(', '));
  return line;
}

function pinRow(connector, pin) {
  const key = pinKey(connector, pin);
  const row = make('div', '', 'pin');
  const text = make('div', '', 'text');
  text.append(make('span', pin.circuit || pin.wires.map((w) => w.name).filter(Boolean).join(', ') || (pin.wires.length ? '' : 'Empty')));
  text.append(...pin.wires.map(wireLine));
  if (pin.notes) text.append(make('small', pin.notes));
  const plan = make('select');
  plan.setAttribute('aria-label', `Plan for pin ${pin.label}`);
  for (const [value, label] of [['', 'Plan'], ['keep', 'Keep'], ['extend', 'Extend'], ['remove', 'Remove']]) plan.add(new Option(label, value));
  const done = make('input');
  done.type = 'checkbox';
  done.setAttribute('aria-label', `Pin ${pin.label} done`);
  const show = () => {
    const mark = marks[key] || {};
    plan.value = mark.plan || '';
    done.checked = !!mark.done;
    row.className = ['pin', mark.done && 'done', mark.plan, row.classList.contains('here') && 'here'].filter(Boolean).join(' ');
  };
  const change = (part) => {
    const mark = { ...marks[key], ...part };
    note(key, mark.plan || mark.done ? { plan: mark.plan || '', done: !!mark.done } : null);
    show();
    progress();
  };
  plan.onchange = () => change({ plan: plan.value });
  done.onchange = () => change({ done: done.checked });
  show();
  const mark = make('div', '', 'mark');
  mark.append(plan, done);
  row.append(make('b', pin.label), text, mark);
  return row;
}

// The plug as it looks, with the wires that go in it. Tapping a cavity goes to its row.
function facePart(connector, box) {
  const face = faceOf(connector);
  if (!face) return null;
  const part = make('div', '', 'faces');
  const draw = (picked = []) => {
    const sides = make('div', '', 'sides');
    for (const [side, text] of [['wire', 'Wire side'], ['mating', 'Mating side']]) {
      const button = make('button', text);
      button.setAttribute('aria-pressed', viewSide() === side);
      button.onclick = () => {
        viewSide(side);
        draw(picked);
      };
      sides.append(button);
    }
    const pins = connector.pins.map((p) => ({ label: p.label, text: p.circuit || p.wires.map((w) => `${w.color} to ${w.to}`).join(', ') || 'Empty',
      wires: p.wires.map((w) => ({ base: rgb(w.base), stripe: rgb(w.stripe) })) }));
    part.replaceChildren(sides, drawFace(face, pins, { side: viewSide(), picked, name: connector.label || 'Connector', pick: (pin) => {
      draw([pin.label]);
      const row = [...box.querySelectorAll('.pin')].find((r) => r.dataset.pin === pin.label);
      for (const other of box.querySelectorAll('.pin.here')) other.classList.remove('here');
      row?.classList.add('here');
      row?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    } }));
    if (face.source) part.append(make('small', `From ${face.source}. Check the numbers molded into your plug.`));
  };
  part.point = draw;
  draw();
  return part;
}

function progress() {
  const wired = connectors.flatMap((c) => c.pins.filter((p) => p.wires.length || p.circuit).map((p) => marks[pinKey(c, p)] || {}));
  const planned = wired.filter((m) => m.plan).length;
  $('progress').textContent = `${wired.filter((m) => m.done).length} of ${wired.length} used pins done, ${planned} planned`;
}

function draw() {
  const words = $('filter').value.toLowerCase().split(/\s+/).filter(Boolean);
  const which = $('show').value;
  const wanted = (c, p) => {
    const mark = marks[pinKey(c, p)] || {};
    if (which === 'wired' && !p.wires.length) return false;
    if (which === 'open' && (mark.done || !(p.wires.length || p.circuit))) return false;
    if (['keep', 'extend', 'remove'].includes(which) && mark.plan !== which) return false;
    const all = [c.label, c.factoryCode, c.partNumber, p.label, p.circuit, p.notes, ...p.wires.flatMap((w) => [w.name, w.circuitId, w.color, w.size, w.to])].join(' ').toLowerCase();
    return words.every((word) => all.includes(word));
  };
  const narrowed = words.length > 0 || which !== 'all';
  const wasOpen = new Set([...document.querySelectorAll('#connectors details[open]')].map((d) => d.dataset.id));
  const boxes = [];
  for (const c of connectors) {
    const pins = c.pins.filter((p) => wanted(c, p));
    if (!pins.length) continue;
    const box = make('details');
    box.dataset.id = c.id;
    box.append(make('summary', `${[c.label || 'Connector', c.factoryCode, c.partNumber].filter(Boolean).join(', ')} (${narrowed ? `${pins.length} of ` : ''}${c.pins.length} ${c.pins.length === 1 ? 'pin' : 'pins'})`));
    if (c.description) box.append(make('p', c.description));
    const shops = shopLinks(c.partNumber);
    if (shops) box.append(shops);
    // Big harnesses have thousands of pins; rows are made when their connector is opened.
    const fill = () => {
      if (box.querySelector('.pin')) return;
      const face = facePart(c, box);
      box.append(...(face ? [face] : []), ...pins.map((p) => {
        const row = pinRow(c, p);
        row.dataset.pin = p.label;
        if (face) {
          const number = row.querySelector('b');
          number.replaceChildren(Object.assign(make('button', p.label), { title: 'Show it on the plug', onclick: () => {
            face.point([p.label]);
            face.scrollIntoView({ block: 'nearest' });
          } }));
        }
        return row;
      }));
    };
    box.ontoggle = () => box.open && fill();
    if (wasOpen.has(c.id) || connectors.length === 1 || (narrowed && pins.length <= 40)) {
      box.open = true;
      fill();
    }
    boxes.push(box);
  }
  $('connectors').replaceChildren(...boxes);
  if (!boxes.length) $('connectors').textContent = 'No pins match.';
  progress();
}

function currentLabels() {
  return labelsOf(connectors, {
    only: $('only').value,
    skip: (key) => $('skip-removed').checked && marks[key]?.plan === 'remove',
  });
}

function drawLabels() {
  const size = (id, low, high) => Math.min(high, Math.max(low, Number($(id).value) || low));
  const labels = currentLabels();
  $('labels').replaceChildren(
    ...labels.map((label) => {
      const box = make('div', '', 'label');
      box.style.width = `${size('width', 10, 150)}mm`;
      box.style.height = `${size('height', 4, 60)}mm`;
      box.style.fontSize = `${size('points', 4, 24)}pt`;
      box.append(...labelLines(label).map((line) => make('div', line)));
      return box;
    }),
  );
  const cut = [...document.querySelectorAll('.label')].filter(
    (box) => box.scrollHeight > box.clientHeight + 1 || [...box.children].some((line) => line.scrollWidth > line.clientWidth + 1),
  ).length;
  $('count').textContent = `${labels.length} labels.${cut ? ` ${cut} do not fit: make them bigger or the text smaller.` : ''}`;
}

// A number typed by a person: "7,5" too. 0 when there is none.
const number = (text) => Math.max(0, Number(text.trim().replace(',', '.')) || 0);

function circuitBox(wires, redo) {
  const box = make('div', '', 'circuit');
  const read = () => {
    const values = wires.map((w) => marks[`wire ${w.id}`] || {});
    return {
      fuse: Math.max(0, ...values.map((v) => v.fuse || 0)),
      loads: Object.fromEntries(wires.map((w, i) => [w.id, values[i].amps || 0])),
    };
  };
  const names = [...new Set(wires.map((w) => w.name).filter(Boolean))];
  box.append(make('b', names.slice(0, 3).join(', ') || 'Unnamed circuit'));
  const amount = (title, value, change) => {
    const label = make('label', title);
    const input = make('input');
    input.inputMode = 'decimal';
    input.placeholder = 'amps';
    input.value = value || '';
    input.onchange = () => {
      change(number(input.value));
      redo();
      tell();
    };
    label.append(input);
    return label;
  };
  const store = (wire, part) => {
    const next = { fuse: 0, amps: 0, ...marks[`wire ${wire.id}`], ...part };
    note(`wire ${wire.id}`, next.fuse || next.amps ? next : null);
  };
  const now = read();
  box.append(amount('Fuse for this circuit', now.fuse, (fuse) => wires.forEach((w) => store(w, { fuse }))));
  const loads = make('div');
  const addLoads = () => loads.append(...wires.map((w) =>
    amount([w.circuitId, `${w.from} to ${w.to}`, w.color, w.size].filter(Boolean).join(', '), now.loads[w.id], (amps) => store(w, { amps }))));
  if (wires.length <= 4 || Object.values(now.loads).some(Boolean)) addLoads();
  else {
    const more = make('button', `Enter amps for ${wires.length} wires`);
    more.onclick = () => {
      more.remove();
      addLoads();
    };
    loads.append(more);
  }
  const warnings = make('p', '', 'warning');
  const tell = () => {
    const { fuse, loads: current } = read();
    const found = checkCircuit(wires, fuse, current);
    warnings.textContent = found.join('\n');
    warnings.hidden = !found.length;
  };
  tell();
  box.append(loads, warnings);
  return box;
}

function warningsOf(wires) {
  const values = wires.map((w) => marks[`wire ${w.id}`] || {});
  return checkCircuit(wires, Math.max(0, ...values.map((v) => v.fuse || 0)), Object.fromEntries(wires.map((w, i) => [w.id, values[i].amps || 0])));
}

function drawFuses() {
  const circuits = circuitsOf(design.wires);
  const words = $('fuse-filter').value.toLowerCase().split(/\s+/).filter(Boolean);
  const count = () => {
    const entered = circuits.filter((c) => c.some((w) => marks[`wire ${w.id}`]));
    const warned = entered.filter((c) => warningsOf(c).length).length;
    $('fuse-count').textContent = `${entered.length} of ${circuits.length} circuits filled in, ${warned} with warnings.`;
  };
  const shown = circuits.filter((wires) => {
    if ($('fuse-warned').checked && !warningsOf(wires).length) return false;
    const all = wires.flatMap((w) => [w.name, w.circuitId, w.color, w.size, w.from, w.to]).join(' ').toLowerCase();
    return words.every((word) => all.includes(word));
  });
  $('circuits').replaceChildren(...shown.map((wires) => circuitBox(wires, count)));
  if (!shown.length) $('circuits').textContent = 'No circuits match.';
  count();
}

function download(name, data, type = 'text/csv') {
  const link = make('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

$('filter').oninput = draw;
$('show').onchange = draw;
$('print').onclick = () => {
  for (const box of document.querySelectorAll('#connectors details')) box.open = true;
  setTimeout(() => print(), 100); // after the rows are made
};
$('csv').onclick = () => download(`${fileName}-pins.csv`, csv(pinRows(connectors, marks)));
$('to-labels').onclick = () => {
  $('only').replaceChildren(new Option('All', ''), ...connectors.map((c) => new Option(c.label || 'Connector', c.id)));
  view('label-view');
  drawLabels();
};
$('to-fuses').onclick = () => {
  view('fuse-view');
  drawFuses();
};
function drawTests() {
  const tests = testsOf(design);
  const key = (t, end) => `test ${t.from.key} ${end.key}`;
  const total = tests.reduce((n, t) => n + t.to.length, 0);
  const count = () => ($('test-count').textContent = `${tests.reduce((n, t) => n + t.to.filter((e) => marks[key(t, e)]).length, 0)} of ${total} tested.`);
  const shown = tests.filter((t) => !$('test-left').checked || t.to.some((e) => !marks[key(t, e)]));
  $('tests').replaceChildren(...shown.map((t) => {
    const box = make('div', '', 'test');
    box.append(make('b', t.from.text), make('small', ` ${[t.name, t.color].filter(Boolean).join(', ')}`));
    for (const end of t.to) {
      const label = make('label', '', marks[key(t, end)] ? 'good' : '');
      const tick = make('input');
      tick.type = 'checkbox';
      tick.checked = !!marks[key(t, end)];
      tick.onchange = () => {
        note(key(t, end), tick.checked ? { ok: true } : null);
        label.className = tick.checked ? 'good' : '';
        count();
      };
      label.append(tick, make('span', `to ${end.text}`));
      box.append(label);
    }
    return box;
  }));
  if (!shown.length) $('tests').textContent = total ? 'Everything is tested.' : 'There is no wire between two ends you could reach.';
  count();
}
$('to-test').onclick = () => {
  view('test-view');
  drawTests();
};
$('test-left').onchange = drawTests;
$('print-test').onclick = () => print();
$('fuse-filter').oninput = drawFuses;
$('fuse-warned').onchange = drawFuses;
$('to-board').onclick = () => {
  if (!design.layout.segments.length) return say('Nothing is drawn on the Layout tab yet, so there is no board to print.');
  view('board-view');
  showBoard(design.layout, fileName, marks.board, (value) => note('board', value), download);
};
for (const back of document.querySelectorAll('.back')) back.onclick = () => view('view');
for (const id of ['width', 'height', 'points', 'only', 'skip-removed']) $(id).onchange = drawLabels;
$('print-labels').onclick = () => print();
$('labels-csv').onclick = () => download(`${fileName}-labels.csv`, csv(labelRows(currentLabels())));
$('file').onchange = guard(async () => {
  const [file] = $('file').files;
  if (file) await open(new Uint8Array(await file.arrayBuffer()), file.name, `file ${file.name}`);
});

// The harness from the site: { source }, or { status } when the site said no. Throws without a connection.
async function fetchOne(kind, id, wait) {
  const reply = await soon(`/api/${kind}/${encodeURIComponent(id)}`, wait);
  if (reply.status >= 500) throw new Error('server');
  if (!reply.ok) return { status: reply.status };
  const module = kind === 'modules' ? await reply.json() : null;
  if (module && !module.harness) return { source: module.data };
  const file = module ? await soon(`/api/modules/${id}/file`, wait) : reply;
  if (!file.ok) throw new Error('server');
  return { source: new Uint8Array(await file.arrayBuffer()) };
}
async function load(kind, id, name) {
  say('Loading...');
  const key = `${kind} ${id}`;
  const copy = await kept(key);
  // With a copy at hand nobody waits long for a weak signal.
  const { source, status } = await fetchOne(kind, id, copy ? 6000 : 60000).catch(() => ({}));
  if (status) {
    if (status === 404) await forget(key); // it was deleted
    throw new Error(status === 401 ? 'Sign in in the designer first, then reload this page.' : 'That design was not found.');
  }
  if (source) return open(source, name, key, id);
  if (!copy) throw new Error('No connection, and this harness was not opened on this device before.');
  await openKept(copy);
}
const online = (h) => h.kind === 'designs' || h.kind === 'modules';
const openKept = (h) => open(h.source, h.name, h.key, h.id, online(h) ? h.when : 0);

async function drawKept() {
  const list = await allKept();
  $('kept-part').hidden = !list.length;
  $('kept').replaceChildren(...list.map((h) => {
    const item = make('li');
    const pick = make('button', h.name.replace(/\.tbh$/i, ''));
    pick.append(make('small', `${{ now: 'From the editor', file: 'From a file' }[h.kind] || 'Online copy'}, ${new Date(h.when).toLocaleDateString()}`));
    pick.onclick = guard(() => (online(h) ? load(h.kind, h.id, h.name) : openKept(h)));
    const drop = make('button', 'Remove', 'drop');
    drop.setAttribute('aria-label', `Remove ${h.name} from this device`);
    drop.onclick = guard(async () => {
      await forget(h.key);
      await drawKept();
    });
    item.append(pick, drop);
    return item;
  }));
}

page = keepPage().catch(() => false); // no storage, or the connection dropped: next time
guard(async () => {
  const query = new URLSearchParams(location.search);
  if (query.get('now')) {
    say('Loading...');
    const harness = await take(Number(query.get('now')));
    if (!harness) throw new Error('That harness is no longer here. Open it again from Build in the editor.');
    // Notes on a harness that is also saved online go to the account.
    const mine = await soon('/api/designs').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    await open(harness.bytes, harness.name, `now ${harness.name}`, mine?.designs.find((d) => d.name === harness.name)?.id || '');
    const part = { board: 'to-board', labels: 'to-labels', test: 'to-test', fuses: 'to-fuses' }[location.hash.slice(1)];
    if (part) $(part).click();
    return;
  }
  for (const kind of ['designs', 'modules'])
    if (query.get(kind)) return load(kind, query.get(kind), query.get('name') || 'Harness');
  await drawKept();
  const reply = await soon('/api/designs').catch(() => null);
  if (!reply) return say('No connection. What you opened before on this device still opens.');
  if (!reply.ok) return say('Sign in in the designer to see your online designs here.');
  const { designs } = await reply.json();
  $('mine-title').hidden = false;
  for (const d of designs) {
    const pick = make('button', d.name);
    pick.onclick = guard(() => load('designs', d.id, d.name));
    const item = make('li');
    item.append(pick);
    $('mine').append(item);
  }
  if (!designs.length) $('mine').textContent = 'Nothing saved online yet.';
})();
