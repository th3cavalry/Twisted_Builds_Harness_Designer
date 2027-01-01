// SPDX-License-Identifier: GPL-3.0-or-later
import { readDesign } from './tbh.js';
import { harnessPicture } from './picture.js';
import { KINDS_OF_MODULE } from './blocks.js';
import { CHECKED, facts, fillList, make, pageOf, standing, tags, votes, whoIs } from './modulekit.js';

const $ = (id) => document.getElementById(id);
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

const link = (text, href) => make('a', text, { href });
function pictureOf(path) {
  const picture = make('div', '', 'picture');
  picture.dataset.from = path;
  drawing.observe(picture);
  return picture;
}
const fill = (list, cards, empty) => fillList($(`${list}-list`), cards, empty, list === 'mine' ? 6 : 8);

function projectCard(d) {
  const item = make('li');
  const query = `designs=${d.id}&name=${encodeURIComponent(d.name)}`;
  const open = make('a', '', { className: 'open', href: `edit.html?${query}` });
  open.append(pictureOf(`/api/designs/${d.id}`), make('strong', d.name), make('small', `Saved ${new Date(d.updated * 1000).toLocaleDateString()}`));
  const more = make('div', '', 'more');
  more.append(link('Spreadsheet', `edit.html?${query}&view=sheet`), link('Bench view', `bench.html?${query}`));
  item.append(open, more);
  return item;
}

function moduleCard(m) {
  const item = make('li', '', 'module');
  const open = make('a', '', { className: 'open', href: pageOf(m.id) });
  const title = make('strong', m.name);
  open.append(...(m.harness ? [pictureOf(`/api/modules/${m.id}/file`)] : []), title, tags(m), make('small', facts(m)),
    make('small', `By ${m.mine && !m.official ? 'you' : m.author}. ${CHECKED[m.status]}`));
  if (standing(m)) open.append(make('small', standing(m), m.behind ? 'behind' : ''));
  if (m.up || m.down) open.append(make('small', votes(m)));
  if (m.suggestions) open.append(make('small', `${m.suggestions} suggested fix${m.suggestions === 1 ? '' : 'es'} to look at`, 'behind'));
  if (m.reports) open.append(make('small', `Reported: ${m.reports}`, 'behind'));
  const more = make('div', '', 'more');
  more.append(link('Start a harness with it', `edit.html?module=${m.id}`));
  item.append(open, more);
  return item;
}
let latest = 0;
async function showModules() {
  const mine = ++latest;
  const query = new URLSearchParams(Object.entries({ q: $('module-words').value.trim(), kind: $('module-kind').value, origin: $('module-origin').value, from: $('module-from').value }).filter(([, v]) => v));
  history.replaceState(null, '', `${location.pathname}${query.size ? `?${query}` : ''}${location.hash}`); // so that Back returns to what was found
  if (!query.size) return fill('modules', []); // nothing until someone looks for it
  const { modules } = await (await get(`/api/modules?${query}`)).json();
  if (mine !== latest) return;
  fill('modules', modules.map(moduleCard), $('module-from').value && !$('module-words').value ? 'None of yours yet. In the editor, choose Library, then Save as a module.' : 'Nothing matches. Try fewer words.');
}
const failed = () => fill('modules', [], 'The modules could not be loaded. Reload the page to try again.');
$('module-kind').append(...Object.entries(KINDS_OF_MODULE).map(([kind, title]) => new Option(title, kind)));
let timer;
for (const id of ['module-kind', 'module-origin', 'module-from']) $(id).onchange = () => showModules().catch(failed);
$('module-words').oninput = () => {
  clearTimeout(timer);
  timer = setTimeout(() => showModules().catch(failed), 250);
};
const before = new URLSearchParams(location.search);
$('module-words').value = before.get('q') || '';
for (const part of ['kind', 'origin', 'from']) $(`module-${part}`).value = before.get(part) || '';
if (!before.has('signin')) showModules().catch(failed);

if (new URLSearchParams(location.search).get('signin') === 'failed') alert('Sign-in did not work. Please try again.');
const { user, factory, suggestions } = await whoIs($('who'));
if (factory) $('factory-news').append(make('a', `${factory} correction${factory === 1 ? '' : 's'} to yours to look at`, { href: 'connectors.html?from=mine' }));
if (user) {
  $('mine').hidden = $('module-from').hidden = false;
  if (suggestions) $('module-news').append(make('button', `${suggestions} suggested fix${suggestions === 1 ? '' : 'es'} to your modules`, { type: 'button', onclick: () => {
    $('module-from').value = 'mine';
    showModules().catch(failed);
  } }));
  const { designs } = await (await get('/api/designs')).json();
  fill('mine', designs.map(projectCard), 'Nothing here yet. Start a project, or import a wire list you already have.');
} else {
  $('hero').hidden = false;
  design('example.tbh').then((d) => $('hero-picture').append(harnessPicture(d, { near: 0.8, lens: true }))).catch(() => {});
}

$('beta-report').onclick = () => window.reportProblem?.();
