// SPDX-License-Identifier: GPL-3.0-or-later
// What the home page, a module's page and the editor share about modules (server/library.js).
import { KINDS_OF_MODULE } from './blocks.js';

export const make = (tag, text = '', more = {}) => {
  const node = document.createElement(tag);
  node.textContent = text; // never innerHTML: names and notes are other people's text
  return Object.assign(node, typeof more === 'string' ? { className: more } : more);
};
export const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const day = (seconds) => new Date(seconds * 1000).toLocaleDateString();
export async function api(path, options) {
  const reply = await fetch(path, options);
  if (reply.ok) return reply;
  const body = await reply.json().catch(() => ({}));
  throw Object.assign(new Error(body.error || `The server answered ${reply.status}.`), { status: reply.status });
}
export const post = (path, body = {}, method = 'POST') => api(path, { method, body: JSON.stringify(body) });

export const CHECKED = { maker: "From the maker's own pinout", verified: 'Verified and running', measured: 'Measured on the car', untested: 'Untested' };
export const pageOf = (id) => `module.html?id=${id}`;

// Stock or modified, always shown. Private only to its owner.
export function tags(m) {
  const stock = m.origin === 'stock';
  const box = make('span', '', 'tags');
  box.append(make('span', stock ? 'Stock' : 'Modified', { className: `tag ${m.origin}`, title: stock ? 'As the maker built it, in the word of its owner' : 'Changed from how the maker built it' }));
  if (m.visibility === 'private') box.append(make('span', 'Private', { className: 'tag', title: 'Only you can see it' }));
  return box;
}
export const facts = (m) => [KINDS_OF_MODULE[m.kind], m.fits, `${count(m.pins, 'pin')} in ${count(m.plugs, 'plug')}`].filter(Boolean).join(', ');
// Where a fork stands, in one sentence, or nothing if it is not a fork.
export function standing(m) {
  if (!m.fork_name) return '';
  if (!m.fork_of) return `Forked from "${m.fork_name}" by ${m.fork_author}, which is no longer available`;
  return m.behind ? `This "${m.name}" is ${count(m.behind, 'change')} behind "${m.fork_name}"` : `Forked from "${m.fork_name}" by ${m.fork_author}`;
}

export const votes = (m) => (m.up || m.down ? `Works for ${m.up}, ${m.down} found an error` : 'None yet');

// A window with a small form. `fields`: [name, label, how], where how is { value, options, rows, max, hint, required }.
// Resolves to the answers, or null. Nothing is chosen for the person where `options` has no value.
export function askFor(title, lead, fields, yes) {
  const box = make('dialog', '', 'module-ask');
  const form = make('form', '', { method: 'dialog' });
  const error = make('p', '', { className: 'wrong' });
  error.setAttribute('role', 'alert');
  form.append(make('h3', title), ...[].concat(lead || []).map((t) => (typeof t === 'string' ? make('p', t) : t)));
  for (const [name, label, how = {}] of fields) {
    if (how.check) { // any number of things, one at least: [value, name, what it is, ticked]
      const set = make('fieldset');
      set.append(make('legend', label));
      for (const [value, word, meaning, on] of how.check) {
        const line = make('label', '', 'pick');
        const words = make('span');
        words.append(make('strong', word), make('small', meaning));
        line.append(make('input', '', { type: 'checkbox', name, value, checked: !!on }), words);
        set.append(line);
      }
      form.append(set);
      continue;
    }
    if (how.pick) { // a choice that has to be made, with what each means
      const set = make('fieldset');
      set.append(make('legend', label));
      for (const [value, word, meaning] of how.pick) {
        const line = make('label', '', 'pick');
        const input = make('input', '', { type: 'radio', name, value, required: true, checked: how.value === value });
        const words = make('span');
        words.append(make('strong', word), make('small', meaning));
        line.append(input, words);
        set.append(line);
      }
      form.append(set);
      continue;
    }
    const line = make('label', label);
    const input = make(how.options ? 'select' : how.rows ? 'textarea' : 'input', '', { name, required: !!how.required });
    if (how.options) input.append(new Option('Choose...', ''), ...how.options.map(([v, t]) => new Option(t, v)));
    if (how.rows) input.rows = how.rows;
    if (how.max) input.maxLength = how.max;
    if (how.hint) input.placeholder = how.hint;
    input.value = how.value || '';
    line.append(input);
    form.append(line);
  }
  const buttons = make('div', '', 'go');
  buttons.append(make('button', yes, { value: 'yes', className: 'main' }), make('button', 'Cancel', { value: '', formNoValidate: true }));
  form.append(error, buttons);
  box.append(form);
  document.body.append(box);
  return new Promise((done) => {
    let sent = null;
    form.onsubmit = (event) => {
      if (event.submitter?.value !== 'yes') return;
      const all = new FormData(form);
      const ticked = fields.filter(([, , how]) => how?.check).map(([name]) => [name, all.getAll(name)]);
      if (ticked.some(([, values]) => !values.length)) {
        event.preventDefault();
        error.textContent = 'Pick at least one.';
        return;
      }
      sent = { ...Object.fromEntries(all), ...Object.fromEntries(ticked) };
    };
    box.onclose = () => {
      box.remove();
      done(sent);
    };
    box.showModal();
  });
}

export const PUBLIC_OR_PRIVATE = ['visibility', 'Who can see it?', { pick: [
  ['public', 'Public', 'Anyone can find it, use it and fork it, with your name on it'], ['private', 'Private', 'Only you'],
] }];
export const STOCK_OR_MODIFIED = ['origin', 'Is it stock or modified?', { pick: [
  ['stock', 'Stock', 'As the maker built it'], ['modified', 'Modified', 'Changed, or your own design'],
] }];
// What a person says about a module of theirs. `was`: what it says now. A fork's stock or modified is worked out, so it is not asked.
export const aboutFields = (was = {}, fork = false) => [
  ['name', 'Name', { value: was.name, max: 100, required: true, hint: 'Anything you like' }],
  ['about', 'Description (optional)', { value: was.about, max: 2000, rows: 3, hint: 'What it is and what to know before using it' }],
  [...PUBLIC_OR_PRIVATE.slice(0, 2), { ...PUBLIC_OR_PRIVATE[2], value: was.visibility }],
  ...(fork ? [] : [[...STOCK_OR_MODIFIED.slice(0, 2), { ...STOCK_OR_MODIFIED[2], value: was.origin }]]),
  ['kind', 'Kind', { value: was.kind, required: true, options: Object.entries(KINDS_OF_MODULE) }],
  ['fits', 'Fits (optional)', { value: was.fits, max: 200, hint: 'Vehicle, chassis, engine, years' }],
  ['status', 'How was it checked?', { value: was.status, required: true, options: ['untested', 'measured', 'verified'].map((s) => [s, CHECKED[s]]) }],
  ['source', 'Where the information is from (optional)', { value: was.source, max: 300, hint: 'My own harness, or a link' }],
];
export const formOf = (about, file) => {
  const form = new FormData();
  form.append('about', JSON.stringify(about));
  if (file) form.append('file', new Blob([file]), 'harness.tbh');
  return form;
};

export async function forkIt(m) {
  const answers = await askFor(`Fork "${m.name}"`, `You get your own copy to change, with credit to ${m.author}. It stays ${m.origin} until you change its wiring, and tells you when the original changes.`,
    [['name', 'Name', { value: m.name, max: 100, required: true }], PUBLIC_OR_PRIVATE], 'Fork');
  if (answers) location.href = pageOf((await (await post(`/api/modules/${m.id}/fork`, answers)).json()).id);
}

// The account corner at the top of a page. Resolves to what /api/me said.
// Puts the first few in a list, and a button for the next few: a page is only as long as someone asks for.
export function fillList(list, items, empty, step = 8) {
  let shown = 0;
  const more = make('button', '', { type: 'button' });
  const next = () => {
    const at = list.querySelectorAll(':scope > li').length;
    more.remove();
    list.append(...items.slice(shown, shown + step));
    if (shown) list.children[at]?.querySelector('a')?.focus({ preventScroll: true });
    shown = Math.min(items.length, shown + step);
    if (shown >= items.length) return;
    more.textContent = `Show more (${items.length - shown})`;
    more.className = 'more-of';
    list.append(more);
  };
  more.onclick = next;
  list.replaceChildren();
  if (items.length) next();
  else if (empty) list.append(make('li', empty, 'empty'));
}

// Where someone says they have it from: a link if it is a whole https address, else the words as they are.
export function sourceOf(text, tag = 'span') {
  const at = /^https:\/\/\S+$/.test(text) && URL.canParse(text) ? new URL(text) : null;
  return at ? make('a', at.hostname, { href: at.href, rel: 'noopener noreferrer nofollow' }) : make(tag, text);
}

export async function whoIs(place) {
  const me = await fetch('/api/me').then((r) => r.json()).catch(() => ({ user: null }));
  const { user, providers = [] } = me;
  import('./agree.js').then(({ agreed }) => agreed(me)).then((yes) => yes || location.reload());
  if (user) {
    const box = make('details', '', 'menu');
    box.name = 'menu';
    const inside = make('div');
    inside.append(make('button', 'Sign out', { onclick: async () => {
      await fetch('/api/logout', { method: 'POST' });
      location.reload();
    } }));
    box.append(make('summary', user.name), inside);
    place.append(box);
  } else place.append(...providers.map((p) => make('a', `Sign in with ${{ github: 'GitHub', google: 'Google' }[p]}`, { href: `/auth/${p}`, className: 'button' })));
  return me;
}
