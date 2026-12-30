// SPDX-License-Identifier: GPL-3.0-or-later
import { readDesign } from './tbh.js';
import { harnessPicture } from './picture.js';
import { KINDS, findModules, pinCount } from './modules.js';

const $ = (id) => document.getElementById(id);
const make = (tag, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text; // never innerHTML: names are other people's text
  if (className) node.className = className;
  return node;
};
const get = async (path) => {
  const reply = await fetch(path);
  if (!reply.ok) throw new Error(`The server answered ${reply.status}.`);
  return reply;
};
const design = async (path) => readDesign(new Uint8Array(await (await get(path)).arrayBuffer()));

// Pictures are drawn when they come into view: each needs its whole design.
const drawing = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    drawing.unobserve(target);
    design(target.dataset.from).then((d) => target.replaceWith(harnessPicture(d))).catch(() => {});
  }
}, { rootMargin: '200px' });

function card(list, d, lines) {
  const item = make('li');
  const query = `${list}=${d.id}&name=${encodeURIComponent(d.name)}`;
  const open = make('a', '', 'open');
  open.href = `edit.html?${query}`;
  const picture = make('div', '', 'picture');
  picture.dataset.from = `/api/${list}/${d.id}`;
  open.append(picture, make('strong', d.name), ...lines.filter(Boolean).map((line) => make('small', line)));
  const more = make('div', '', 'more');
  const bench = make('a', 'Bench view');
  bench.href = `bench.html?${query}`;
  more.append(bench);
  item.append(open, more);
  drawing.observe(picture);
  return item;
}
const fill = (list, cards, empty) => {
  $(`${list}-list`).replaceChildren(...cards);
  if (!cards.length) $(`${list}-list`).append(make('li', empty, 'empty'));
};

const checked = { verified: 'Verified and running', measured: 'Measured on the car', untested: 'Untested' };
async function browse(list, words = '') {
  const { designs } = await (await get(`/api/${list}?q=${encodeURIComponent(words)}`)).json();
  fill(list, designs.filter((d) => d.state !== 'pending').map((d) => card(list, d, [
    [d.vehicle, d.engine].filter(Boolean).join(', '),
    `${checked[d.status]}, by ${d.author}`,
    list === 'factory' && (d.up || d.down) ? `${d.up} say it matches, ${d.down} found an error` : '',
  ])), words ? 'Nothing matches. Try fewer words.' : list === 'factory'
    ? 'None yet. Draw a harness as the factory built it, then choose Submit as factory under My projects.'
    : 'None yet. Share one of yours from My projects in the editor.');
}
for (const box of document.querySelectorAll('[data-list]')) {
  let timer;
  box.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => browse(box.dataset.list, box.value).catch(() => {}), 250);
  };
}

function moduleCard(m) {
  const item = make('li', '', 'module');
  const open = make('a', '', 'open');
  open.href = `edit.html?module=${m.id}`;
  open.append(make('strong', `${m.maker} ${m.name}`), make('small', `${KINDS[m.kind]}, ${pinCount(m)} pins`));
  const pins = make('details');
  pins.append(make('summary', 'Pins'));
  for (const c of m.connectors) {
    const table = make('table');
    table.append(make('caption', [c.label, c.partNumber, c.description].filter(Boolean).join(', ')));
    for (const p of c.pins) {
      const row = make('tr');
      row.append(make('th', p.label), make('td', [p.circuit, p.notes].filter(Boolean).join('. ')));
      table.append(row);
    }
    pins.append(table);
  }
  const source = make('a', m.source[0]);
  source.href = m.source[1];
  const start = make('a', 'Start a harness with it');
  start.href = open.href;
  const more = make('div', '', 'more');
  more.append(start, source);
  item.append(open, ...(m.note ? [make('small', m.note)] : []), more, pins);
  return item;
}
const showModules = () => fill('modules', findModules($('module-words').value, $('module-kind').value).map(moduleCard),
  'Nothing matches. Try fewer words, or ask for the module with the link above.');
$('module-kind').append(...Object.entries(KINDS).map(([kind, title]) => new Option(title, kind)));
$('module-kind').onchange = $('module-words').oninput = showModules;
showModules();

if (new URLSearchParams(location.search).get('signin') === 'failed') alert('Sign-in did not work. Please try again.');
const { user, providers = [] } = await get('/api/me').then((r) => r.json()).catch(() => ({ user: null }));
if (user) {
  const box = make('details', '', 'menu');
  box.name = 'menu';
  const out = make('button', 'Sign out');
  out.onclick = async () => {
    await fetch('/api/logout', { method: 'POST' });
    location.reload();
  };
  const inside = make('div');
  inside.append(out);
  box.append(make('summary', user.name), inside);
  $('who').append(box);
  $('mine').hidden = false;
  const { designs } = await (await get('/api/designs')).json();
  fill('mine', designs.map((d) => card('designs', d, [`${d.shared ? 'Public' : 'Private'}, saved ${new Date(d.updated * 1000).toLocaleDateString()}`])),
    'Nothing here yet. Start a project, or import a wire list you already have.');
} else {
  $('hero').hidden = false;
  design('example.tbh').then((d) => $('hero-picture').append(harnessPicture(d, { near: 0.8, lens: true }))).catch(() => {});
  $('who').append(...providers.map((p) => {
    const link = make('a', `Sign in with ${{ github: 'GitHub', google: 'Google' }[p]}`, 'button');
    link.href = `/auth/${p}`;
    return link;
  }));
}
for (const list of ['factory', 'shared']) browse(list).catch(() => fill(list, [], 'The library could not be loaded. Reload the page to try again.'));

;if (globalThis.pageFiles) pageFiles.seen["home.js"] = "62894f6";
