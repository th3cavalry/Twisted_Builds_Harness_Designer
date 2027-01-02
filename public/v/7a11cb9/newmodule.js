// SPDX-License-Identifier: GPL-3.0-or-later
// New module, from the module search or the home page: an ECU or other box made from its plugs, without drawing it first. Each plug is made new or taken from
// a search. What is typed waits in this browser until the module is saved.
import { withPorts } from './blocks.js';
import { el, suggest } from './kit.js';
import { makeGrid } from './grid.js';
import { aboutFields, askFor, count, formOf } from './modulekit.js';
import { functionChoices, nameAll } from './names.js';

const PLACE = 'tbh-new-module';
const WAITING = 'tbh-new-module-waits';
const MOST_PINS = 400; // for one plug
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const plain = (detail = '') => detail.replace(/, approximate$/, ''); // a note on the library's sizes, not on the plug
const emptyDraft = () => ({ name: '', plugs: [] });

// The label of the pin after these: 35 after 34, and D after A, B, C.
export function nextLabel(labels) {
  const last = labels.at(-1);
  if (last === undefined) return '1';
  if (/^\d+$/.test(last)) return String(Math.max(...labels.filter((l) => /^\d+$/.test(l)).map(Number)) + 1);
  const at = LETTERS.indexOf(last);
  const next = at >= 0 && at < 25 ? LETTERS[at + 1] : '';
  return next && !labels.includes(next) ? next : String(labels.length + 1);
}
// "A" on an "Elite 2500" is called "Elite 2500 A" in a harness. A plug that has the box's name already keeps its own.
export const plugName = (box, plug) => (plug.toLowerCase().startsWith(box.trim().toLowerCase()) ? plug.trim() : `${box.trim()} ${plug.trim()}`);

// What is wrong with it: { text, plug } or null.
export function trouble({ name, plugs }) {
  if (!name.trim()) return { text: 'Give the module a name.' };
  if (!plugs.length) return { text: 'Add a plug first.' };
  const names = new Set();
  for (const p of plugs) {
    const called = p.label.trim() ? `Plug ${p.label.trim()}` : 'A plug';
    if (!p.label.trim()) return { text: 'Give every plug a name, such as A.', plug: p.id };
    if (names.has(p.label.trim().toLowerCase())) return { text: `Two plugs are called ${p.label.trim()}.`, plug: p.id };
    names.add(p.label.trim().toLowerCase());
    if (!p.pins.length) return { text: `${called} has no pins yet.`, plug: p.id };
    const labels = new Set();
    for (const pin of p.pins) {
      if (!pin.label.trim()) return { text: `${called} has a pin without a number.`, plug: p.id };
      if (labels.has(pin.label.trim())) return { text: `${called} has pin ${pin.label.trim()} twice.`, plug: p.id };
      labels.add(pin.label.trim());
    }
  }
  return null;
}
// The module as the server and the editor hold it.
export const moduleData = ({ name, plugs }) => withPorts({
  connectors: plugs.map((p, i) => ({
    id: `module-${i}`, label: plugName(name, p.label), ...(p.code && { factoryCode: p.code }), partNumber: p.part.trim(), manufacturer: p.maker || '', description: p.about || '',
    gender: p.gender || 'none', notes: p.notes || '', ...(p.face && { face: p.face }),
    pins: p.pins.map((pin, j) => ({ id: `module-${i}-${j}`, label: pin.label.trim(), circuitText: pin.circuit, notes: pin.notes })),
  })),
  wires: [], splices: [], freeEnds: [], ports: [],
});

// True once after signing in to save one.
export function waitsForSignIn() {
  try {
    const waits = sessionStorage.getItem(WAITING);
    sessionStorage.removeItem(WAITING);
    return !!waits;
  } catch {
    return false;
  }
}

// `page`: { api, app, signedIn(), signInLinks(before), saved(text, id) }.
export function setupNewModule({ api, app, signedIn, signInLinks, saved }) {
  let draft = emptyDraft();
  let at = null; // the plug that shows, or 'search'
  let past = [];
  let future = [];
  let box = null;
  let grew = false;
  try {
    const kept = JSON.parse(localStorage.getItem(PLACE));
    if (Array.isArray(kept?.plugs)) draft = { ...emptyDraft(), ...kept };
  } catch {
    // Starts empty then.
  }
  const store = () => {
    try {
      draft.name || draft.plugs.length ? localStorage.setItem(PLACE, JSON.stringify(draft)) : localStorage.removeItem(PLACE);
    } catch {
      // It still works while the page is open.
    }
  };
  const housings = () => {
    const list = app.tbhChoices(JSON.stringify({ what: 'housings' }));
    return typeof list === 'string' ? JSON.parse(list) : [];
  };
  const plug = () => draft.plugs.find((p) => p.id === at);
  const pinOf = (label, circuit = '', notes = '') => ({ id: crypto.randomUUID(), label: String(label), circuit, notes });
  function remember() {
    past = [...past.slice(-60), JSON.stringify(draft)];
    future = [];
  }
  const step = (from, to) => () => {
    if (!from().length) return;
    to().push(JSON.stringify(draft));
    draft = JSON.parse(from().pop());
    if (at !== 'search' && !plug()) at = draft.plugs[0]?.id || null;
    draw();
    grid.focus(); // drawing it again took the keys away
  };
  const undo = step(() => past, () => future);
  const redo = step(() => future, () => past);

  const grid = makeGrid([
    { key: 'label', title: 'Pin', wide: 74 },
    { key: 'circuit', title: 'What it is for', wide: 250, choices: () => functionChoices(draft.plugs.flatMap((p) => p.pins.map((x) => x.circuit))) },
    { key: 'notes', title: 'Notes', wide: 200 },
  ], {
    commit: (changes) => {
      if (!grew) remember();
      grew = false;
      // "Injector 1" for four pins is Injector 1 to 4.
      const same = changes.length > 1 && changes.every(([, key, text]) => key === 'circuit' && text === changes[0][2]);
      const names = same ? nameAll(changes[0][2], changes.length) : null;
      changes.forEach(([row, key, text], i) => {
        const pin = plug()?.pins.find((p) => p.id === row.id);
        if (pin) pin[key] = (names ? names[i] : text).slice(0, 200);
      });
      refresh();
    },
    remove: (rows) => {
      remember();
      const gone = new Set(rows.map((r) => r.id));
      plug().pins = plug().pins.filter((p) => !gone.has(p.id));
      refresh();
    },
    room: (n) => {
      if (n <= 0) return;
      remember();
      grew = true; // the paste that needs the room is one step with it
      resize(plug(), Math.min(MOST_PINS, plug().pins.length + n));
      refresh();
    },
    moved: () => {}, sorted: () => {}, undo, redo,
  });
  function resize(p, n) {
    while (p.pins.length < n) p.pins.push(pinOf(nextLabel(p.pins.map((x) => x.label))));
    p.pins.length = Math.min(p.pins.length, n);
  }
  function addPlug(more = {}) {
    remember();
    const used = draft.plugs.map((p) => p.label.trim().toUpperCase());
    const p = { id: crypto.randomUUID(), label: [...LETTERS].find((l) => !used.includes(l)) || `Plug ${draft.plugs.length + 1}`, part: '', pins: [], ...more };
    draft.plugs.push(p);
    at = p.id;
    draw();
    side.scrollIntoView({ block: 'nearest' });
    if (p.pins.length) grid.begin(1);
    else side.querySelector('[name=pins]').focus();
  }

  // ---- the window ----
  const name = el('input', { type: 'text', maxlength: 60, placeholder: 'Such as My ECU', 'aria-label': 'Name of the module', oninput: () => {
    draft.name = name.value;
    store();
  } });
  const list = el('div.plugs', { role: 'group', 'aria-label': 'Plugs' });
  const side = el('div.side');
  const said = el('p.wrong', { role: 'alert' });
  const total = el('span.total');
  const words = el('input', { type: 'search', placeholder: 'Part number, name, vehicle or module', 'aria-label': 'Search plugs' });
  const found = el('ul.found');
  const tip = el('p.pinnote');
  const draws = { search: drawSearch, none: () => side.replaceChildren(el('div.intro', {}, el('p', {}, 'A module is a box with its plugs, such as an ECU. Add its first plug:'),
    el('p', {}, el('b', {}, 'Create new'), ' if you will type the pins yourself, or paste them from Excel.'), el('p', {}, el('b', {}, 'Search'), ' if somebody has entered that plug before, or to start from a part number.'))) };

  function refresh() {
    store();
    const pins = draft.plugs.flatMap((p) => p.pins);
    total.textContent = pins.length ? `${count(draft.plugs.length, 'plug')}, ${count(pins.length, 'pin')}, ${pins.filter((p) => p.circuit).length} named` : '';
    list.replaceChildren(...draft.plugs.map((p) => el('button', { type: 'button', 'aria-pressed': String(p.id === at), onclick: () => ((at = p.id), draw()) },
      el('strong', {}, p.label.trim() || 'No name'), el('small', {}, [count(p.pins.length, 'pin'), p.part].filter(Boolean).join(', ')))));
    const p = plug();
    if (!p) return;
    const size = side.querySelector('[name=pins]');
    if (size && size !== document.activeElement) size.value = p.pins.length || '';
    grid.draw(p.pins.map((pin) => ({ id: pin.id, cells: { label: { text: pin.label }, circuit: { text: pin.circuit }, notes: { text: pin.notes } } })));
    grid.table.hidden = !p.pins.length;
    tip.textContent = p.pins.length ? 'Type what each pin is for and press Enter for the next. You can also paste from Excel.' : 'How many pins does it have?';
  }
  function drawPlug() {
    const p = plug();
    const field = (title, input) => el('label', {}, title, input);
    const change = (key) => (event) => {
      p[key] = event.target.value;
      refresh();
    };
    const part = el('input', { type: 'text', maxlength: 80, value: p.part, placeholder: 'If you know it', oninput: change('part') });
    suggest(part, housings, (value) => {
      const h = housings().find((x) => x.value === value);
      remember();
      Object.assign(p, { part: value, maker: h?.maker || '', gender: h?.gender || 'none', about: plain(h?.detail) });
      // Its own pin numbers, where none were typed yet.
      if (h?.labels?.length && !p.pins.some((x) => x.circuit || x.notes)) p.pins = h.labels.map((l) => pinOf(l));
      refresh();
    });
    const size = el('input', { type: 'number', name: 'pins', min: 1, max: MOST_PINS, inputmode: 'numeric', value: p.pins.length || null, onchange: () => {
      const n = Math.max(0, Math.min(MOST_PINS, Math.round(Number(size.value) || 0)));
      const lost = p.pins.slice(n).filter((x) => x.circuit || x.notes).length;
      if (n !== p.pins.length && (!lost || confirm(`${count(lost, 'pin')} with a name would go. Go on?`))) {
        remember();
        resize(p, n);
      }
      size.value = p.pins.length || '';
      refresh();
    }, onkeydown: (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      size.onchange();
      if (p.pins.length) grid.begin(1);
    } });
    side.replaceChildren(
      el('div.facts', {}, field('Plug', el('input', { type: 'text', maxlength: 60, value: p.label, oninput: change('label') })), field('Pins', size), field('Part number', part),
        el('button.small', { type: 'button', onclick: () => {
          if (p.pins.some((x) => x.circuit || x.notes) && !confirm(`Remove plug ${p.label}?`)) return;
          remember();
          draft.plugs = draft.plugs.filter((x) => x !== p);
          at = draft.plugs[0]?.id || null;
          draw();
        } }, 'Remove')),
      tip,
      el('div.scroll', {}, grid.table));
  }
  function draw() {
    grid.finish();
    name.value = draft.name;
    for (const [button, on] of [[searchButton, at === 'search']]) button.setAttribute('aria-pressed', String(on));
    if (at === 'search') draws.search();
    else if (plug()) drawPlug();
    else draws.none();
    refresh();
  }

  // ---- search ----
  let asked = 0;
  let timer = 0;
  function drawSearch() {
    side.replaceChildren(el('div.facts', {}, words), found);
    look();
  }
  words.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(look, 300);
  };
  async function look() {
    const mine = ++asked;
    const query = words.value.trim();
    const say = (text) => found.replaceChildren(el('li.note', {}, text));
    if (query.length < 2) return say('Searches the parts library, the factory connectors and the plugs of every public module.');
    const parts = query.toLowerCase().split(/\s+/);
    const squashed = query.toLowerCase().replace(/[\s.-]/g, '');
    const bare = housings().filter((h) => h.labels?.length && (parts.every((w) => `${h.value} ${h.detail}`.toLowerCase().includes(w)) || h.value.toLowerCase().replace(/[\s.-]/g, '').includes(squashed))).slice(0, 8);
    let answer = {};
    let wrong = '';
    try {
      answer = await (await api(`/api/connectors?q=${encodeURIComponent(query)}`)).json();
    } catch (error) {
      wrong = error.message;
    }
    if (mine !== asked) return;
    const { connectors = [], factory = [] } = answer;
    const wires = (p) => [p.wires, p.notes].filter(Boolean).join(', ');
    const both = (pins, more, from) => [
      el('button.small', { type: 'button', onclick: () => addPlug({ ...more, notes: `Pin names copied from ${from}. Check them.`, pins: pins.map((p) => pinOf(p.label, p.circuit || '', wires(p))) }) }, 'Use with pin names'),
      el('button.small', { type: 'button', onclick: () => addPlug({ ...more, pins: pins.map((p) => pinOf(p.label)) }) }, 'Only the plug')];
    const row = (title, about, pins, buttons) => el('li', {}, el('div', {}, el('strong', {}, title), el('small', {}, about),
      pins && el('details', {}, el('summary', {}, count(pins.length, 'pin')), el('small', {}, pins.map((p) => `${p.label}: ${p.circuit || 'nothing noted'}`).join('\n')))), el('div.do', {}, buttons));
    const rows = [
      ...bare.map((h) => row(h.value, [h.detail, count(h.labels.length, 'pin')].filter(Boolean).join(', '), null,
        el('button.small', { type: 'button', onclick: () => addPlug({ part: h.value, maker: h.maker, gender: h.gender, about: plain(h.detail), pins: h.labels.map((l) => pinOf(l)) }) }, 'Use this plug'))),
      ...connectors.slice(0, 30).map((c) => row([c.label, c.part_number].filter(Boolean).join(', '), `From the module "${c.name}" by ${c.author}`, c.pins,
        both(c.pins, { part: c.part_number, maker: c.manufacturer, gender: c.gender }, `the module "${c.name}" by ${c.author}`))),
      ...factory.slice(0, 20).map((c) => row([c.name, c.code, c.part].filter(Boolean).join(', '), `Factory connector, shared by ${c.author}`, c.pins,
        both(c.pins, { part: c.part, maker: c.manufacturer, gender: c.gender, ...(c.face && { face: c.face }) }, `the factory connector "${c.name}" by ${c.author}`))),
    ];
    if (rows.length) found.replaceChildren(...rows, ...(wrong ? [el('li.note', {}, wrong)] : []));
    else found.replaceChildren(el('li.note', {}, wrong || 'No plug matches. Try fewer words, or '), ...(wrong ? [] : [el('li', {}, el('button.small', { type: 'button', onclick: () => addPlug() }, 'Create new'))]));
  }

  async function save() {
    grid.finish();
    const no = trouble(draft);
    said.textContent = no?.text || '';
    if (no) {
      if (no.plug) at = no.plug;
      draw();
      if (!no.plug && !draft.name.trim()) name.focus();
      return;
    }
    if (!signedIn()) {
      said.replaceChildren('Sign in to save it. It waits here and opens again afterwards.', ...signInLinks(() => {
        try {
          sessionStorage.setItem(WAITING, '1');
        } catch {
          // It is in the module search then.
        }
      }));
      return;
    }
    const data = moduleData(draft);
    const pins = data.connectors.reduce((n, c) => n + c.pins.length, 0);
    const about = await askFor('Save the module', `${count(data.connectors.length, 'plug')} with ${count(pins, 'pin')}.`, aboutFields({ name: draft.name.trim() }), 'Save module');
    if (!about) return;
    try {
      const { id } = await (await api('/api/modules', { method: 'POST', body: formOf({ ...about, data }) })).json();
      [draft, at, past, future] = [emptyDraft(), null, [], []];
      store();
      box.close();
      saved(`Saved "${about.name}". It is ${about.visibility}.`, id);
    } catch (error) {
      said.textContent = error.message;
    }
  }

  const searchButton = el('button', { type: 'button', 'aria-pressed': 'false', onclick: () => {
    at = 'search';
    draw();
    words.focus();
  } }, 'Search');
  function build() {
    box = el('dialog.newmod', { 'aria-label': 'New module' },
      el('header', {}, el('h3', {}, 'New module'), name),
      el('div.parts', {}, el('div.left', {}, list, el('div.add', {}, el('button', { type: 'button', onclick: () => addPlug() }, 'Create new'), searchButton)), side),
      said,
      el('footer', {}, total, el('button', { type: 'button', onclick: () => {
        if ((draft.name || draft.plugs.length) && !confirm('Empty this window and start over?')) return;
        [draft, at, past, future] = [emptyDraft(), null, [], []];
        said.textContent = '';
        draw();
      } }, 'Start over'), el('button', { type: 'button', onclick: () => box.close() }, 'Close'), el('button.main', { type: 'button', onclick: save }, 'Save module')));
    box.addEventListener('cancel', (event) => grid.busy && event.preventDefault()); // Escape leaves the cell first
    document.body.append(box);
  }
  return async (called = '') => {
    if (called && !draft.name && !draft.plugs.length) draft.name = called.slice(0, 60);
    if (!box) build();
    if (!plug() && at !== 'search') at = draft.plugs[0]?.id || null;
    said.textContent = '';
    draw();
    box.showModal();
    if (!draft.name) name.focus();
  };
}
