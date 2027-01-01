// SPDX-License-Identifier: GPL-3.0-or-later
// What an empty harness offers, and the simple view.
import { el, icon } from './kit.js';
import { TEMPLATES } from './templates.js';
import { canLink, forgetFile, recentFiles } from './linked.js';

// web/account.js listens: it can add to the design, import and open files.
// It starts a moment after this screen shows, so a choice made before that waits for it.
let early = '';
const ask = (what) => {
  if (!dispatchEvent(new CustomEvent('startwith', { detail: what, cancelable: true }))) return; // taken
  early = what;
  document.querySelector('.starts')?.setAttribute('aria-busy', 'true');
};
globalThis.addEventListener?.('startready', () => {
  document.querySelector('.starts')?.removeAttribute('aria-busy');
  if (early) ask(early);
  early = '';
});
let listed = false; // the templates are open
let refreshRecent = () => {};
globalThis.addEventListener?.('linkchange', () => refreshRecent());

export function startScreen(add) {
  const box = el('div.starts');
  const choice = (title, text, picture, run) => el('button.choice', { type: 'button', onclick: run }, icon(picture), el('span', {}, el('strong', {}, title), el('small', {}, text)));
  const draw = () => box.replaceChildren(...(listed ? [
    el('h2', {}, 'Pick a template'), el('p', {}, 'Each is a small harness you can change. Wire sizes are left for you to choose.'),
    el('div.choices', {}, TEMPLATES.map((t) => choice(t.name, t.about, 'harness', () => ask(`template ${t.id}`)))),
    el('button.quiet', { type: 'button', onclick: () => show(false) }, icon('back'), 'Back'),
  ] : [
    el('h2', {}, 'Start a harness'),
    el('div.choices', {}, choice('Use a template', 'A relay, a CAN bus, sensors or injectors', 'harness', () => show(true)),
      choice('Import a list', 'Pins or wires from Excel, a PDF or a picture', 'file', () => ask('import')),
      choice('Start with an ECU or module', 'With every pin named by its maker', 'connector', () => ask('modules')),
      choice('Type it in a spreadsheet', 'One row for each wire, and the drawing makes itself', 'segment', () => dispatchEvent(new Event('opensheet'))),
      choice('Open a file', canLink() ? 'A .tbh from here or the desktop app. Save goes back to it' : 'A .tbh from here or the desktop app', 'folder', () => openFile()),
      choice('Start from nothing', 'Add a connector, then drag from pin to pin', 'plus', add)),
    el('button.quiet', { type: 'button', onclick: () => ask('example') }, 'Look around a finished harness'), recent,
  ]));
  // Files of this computer that were open before.
  const recent = el('div.recent', { hidden: true });
  const openFile = (file) => dispatchEvent(new CustomEvent('openfile', { detail: file }));
  const drawRecent = () => recentFiles().then((files) => {
    recent.hidden = !files.length;
    recent.replaceChildren(el('h3', {}, 'Files on this computer'), ...files.slice(0, 4).map((file) => el('div', {}, el('button.quiet', { type: 'button', onclick: () => openFile(file) }, icon('file'), file.name),
      el('button.quiet', { type: 'button', title: 'Remove from this list', 'aria-label': `Remove ${file.name} from this list`, onclick: () => forgetFile(file.id).then(drawRecent) }, icon('close')))));
  });
  drawRecent();
  refreshRecent = drawRecent;
  const show = (on) => {
    listed = on;
    draw();
    box.querySelector('button').focus({ preventScroll: true });
  };
  draw();
  return box;
}

// The simple view leaves out what few harnesses need. Whatever is in use always shows. Kept on this device.
export const simple = {
  get on() {
    try {
      return localStorage.getItem('simple') !== 'off';
    } catch {
      return true;
    }
  },
  set(on) {
    try {
      localStorage.setItem('simple', on ? 'on' : 'off');
    } catch { /* it lasts for this visit only, then */ }
    document.body.classList.toggle('simple', on);
    dispatchEvent(new Event('tbhchange'));
  },
};
document.body?.classList.toggle('simple', simple.on);
export const simpleSwitch = () => el('footer.simple-switch', {}, el('p', {}, simple.on ? 'Simple view: settings that few harnesses need are left out.' : 'Every setting is showing.'),
  el('button.small', { type: 'button', onclick: () => simple.set(!simple.on) }, simple.on ? 'Show everything' : 'Simple view'));
// Marks a part of a panel that the simple view hides, unless it is in use.
export const deep = (node, used = false) => {
  if (node && !used) node.classList.add('deep');
  return node;
};
