// SPDX-License-Identifier: GPL-3.0-or-later
import { readHarness } from './tbh.js';
import { csv, labelLines, labelRows, labelsOf, pinKey, pinRows } from './benchlist.js';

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
let marks = {};
let storageKey = '';
let fileName = 'harness';

const say = (message) => ($('status').textContent = message);
const guard = (action) => (...args) => Promise.resolve().then(() => action(...args)).catch((e) => say(e.message));

function saveMarks() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(marks));
  } catch {
    say('This browser does not keep the checklist. Export the pin list before you close the page.');
  }
}

function open(bytes, name, source) {
  return readHarness(bytes).catch(() => {
    throw new Error('That file could not be read as a harness (.tbh).');
  }).then((read) => {
    connectors = read;
    fileName = name.replace(/\.tbh$/i, '');
    storageKey = `tbh-bench ${source}`;
    marks = {};
    try {
      marks = JSON.parse(localStorage.getItem(storageKey)) || {};
    } catch { /* starts empty */ }
    $('name').textContent = fileName;
    say(connectors.length ? 'Your checklist stays in this browser.' : 'This harness has no connectors.');
    $('start').hidden = true;
    $('view').hidden = false;
    draw();
  });
}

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
    row.className = ['pin', mark.done && 'done', mark.plan].filter(Boolean).join(' ');
  };
  const change = (part) => {
    const mark = { ...marks[key], ...part };
    if (mark.plan || mark.done) marks[key] = mark;
    else delete marks[key];
    saveMarks();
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
    const all = [c.label, c.partNumber, p.label, p.circuit, p.notes, ...p.wires.flatMap((w) => [w.name, w.circuitId, w.color, w.size, w.to])].join(' ').toLowerCase();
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
    box.append(make('summary', `${c.label || 'Connector'}${c.partNumber ? `, ${c.partNumber}` : ''} (${narrowed ? `${pins.length} of ` : ''}${c.pins.length} pins)`));
    if (c.description) box.append(make('p', c.description));
    // Big harnesses have thousands of pins; rows are made when their connector is opened.
    const fill = () => box.querySelector('.pin') || box.append(...pins.map((p) => pinRow(c, p)));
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

function download(name, text) {
  const link = make('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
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
  $('view').hidden = true;
  $('label-view').hidden = false;
  drawLabels();
};
$('back').onclick = () => {
  $('label-view').hidden = true;
  $('view').hidden = false;
};
for (const id of ['width', 'height', 'points', 'only', 'skip-removed']) $(id).onchange = drawLabels;
$('print-labels').onclick = () => print();
$('labels-csv').onclick = () => download(`${fileName}-labels.csv`, csv(labelRows(currentLabels())));
$('file').onchange = guard(async () => {
  const [file] = $('file').files;
  if (file) await open(new Uint8Array(await file.arrayBuffer()), file.name, `file ${file.name}`);
});

async function load(kind, id, name) {
  say('Loading...');
  const reply = await fetch(`/api/${kind}/${encodeURIComponent(id)}`);
  if (!reply.ok) throw new Error(reply.status === 401 ? 'Sign in in the designer first, then reload this page.' : 'That design was not found.');
  await open(new Uint8Array(await reply.arrayBuffer()), name, `${kind} ${id}`);
}

guard(async () => {
  const query = new URLSearchParams(location.search);
  for (const kind of ['designs', 'factory', 'shared'])
    if (query.get(kind)) return load(kind, query.get(kind), query.get('name') || 'Harness');
  const reply = await fetch('/api/designs').catch(() => null);
  if (!reply?.ok) return say('Sign in in the designer to see your online designs here.');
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
