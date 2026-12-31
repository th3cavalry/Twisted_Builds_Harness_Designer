// SPDX-License-Identifier: GPL-3.0-or-later
import { readDesign } from './tbh.js';
import { harnessPicture } from './picture.js';
import { BLOCK_KINDS, BUILT_IN } from './blocks.js';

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

function blockCard(b) {
  const item = make('li', '', 'module');
  const open = make('a', '', 'open');
  open.href = `edit.html?block=${b.id}`;
  open.append(make('strong', b.name), make('small', [BLOCK_KINDS[b.kind], b.fits, `${b.pins} pins`].filter(Boolean).join(', ')));
  if (!b.builtIn) open.append(make('small', `${b.state === 'approved' ? '' : 'Only you can see this. '}${checked[b.status]}, by ${b.author}`));
  const pins = make('details');
  pins.append(make('summary', 'Pins'));
  const draw = (data) => {
    for (const c of data.connectors) {
      const table = make('table');
      table.append(make('caption', [c.label, c.factoryCode, c.partNumber, c.description].filter(Boolean).join(', ')));
      for (const p of c.pins) {
        const row = make('tr');
        row.append(make('th', p.label), make('td', [p.circuitText, p.notes].filter(Boolean).join('. ')));
        table.append(row);
      }
      pins.append(table);
    }
  };
  pins.ontoggle = async () => {
    pins.ontoggle = null;
    draw(b.data || (await (await get(`/api/blocks/${b.id}`)).json()).data);
  };
  const more = make('div', '', 'more');
  const start = make('a', 'Start a harness with it');
  start.href = open.href;
  more.append(start);
  if (/^https:\/\//.test(b.source)) {
    const source = make('a', b.sourceName || 'Source');
    source.href = b.source;
    more.append(source);
  }
  item.append(open, ...(b.note ? [make('small', b.note)] : []), more, pins);
  return item;
}
let latest = 0;
async function showBlocks() {
  const mine = ++latest;
  const [query, kind] = [$('block-words').value, $('block-kind').value];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const built = BUILT_IN.filter((b) => (!kind || b.kind === kind)
    && words.every((w) => `${b.name} ${BLOCK_KINDS[b.kind]} ${b.data.connectors.map((c) => c.partNumber).join(' ')}`.toLowerCase().includes(w)));
  const { blocks } = await (await get(`/api/blocks?q=${encodeURIComponent(query)}&kind=${kind}`)).json().catch(() => ({ blocks: [] }));
  if (mine === latest) fill('blocks', [...blocks.filter((b) => b.state !== 'pending' || b.mine), ...built].map(blockCard),
    'Nothing matches. Try fewer words, or ask for it with the link above.');
}
$('block-kind').append(...Object.entries(BLOCK_KINDS).map(([kind, title]) => new Option(title, kind)));
$('block-kind').onchange = $('block-words').oninput = () => showBlocks().catch(() => {});
showBlocks().catch(() => fill('blocks', BUILT_IN.map(blockCard), ''));

if (new URLSearchParams(location.search).get('signin') === 'failed') alert('Sign-in did not work. Please try again.');
const me = await get('/api/me').then((r) => r.json()).catch(() => ({ user: null }));
const { user, providers = [] } = me;
import('./agree.js').then(({ agreed }) => agreed(me)).then((yes) => yes || location.reload());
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

;if (globalThis.pageFiles) pageFiles.seen["home.js"] = "86274fb";
