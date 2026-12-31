// SPDX-License-Identifier: GPL-3.0-or-later
// What opens over a drawing: a box to type in and the right-click menu. Both drawings use them.
import { el, suggest } from './kit.js';

// `place`: a drawing position on the screen. `size`: the drawing's width and height. `back`: gives the keys back.
export function typer(box, { place, size, back }) {
  let typing = null;
  // type({ at() -> drawing position, value, unitText, label, area, done(text), next(), up(), choices, cell })
  // `cell`: { width, left } types right over the text, as in a table; otherwise a box by the place.
  function type({ at, value = '', unitText, label, area, done, next, up, choices, cell }) {
    typing?.close(true);
    const input = el(area ? 'textarea' : 'input', { 'aria-label': label, inputmode: unitText ? 'text' : null, rows: area ? 3 : null });
    input.value = value;
    const node = el(`div.typing${area ? '.area' : ''}${cell ? '.cell' : ''}`, {}, unitText || cell?.title ? el('small', {}, label) : null, input, unitText ? el('span', {}, unitText) : null);
    const put = () => {
      const [x, y] = place(at());
      const [w, h] = size();
      if (cell) node.style.width = `${Math.max(120, cell.width())}px`;
      const half = cell ? node.offsetWidth / 2 : 80;
      node.style.left = `${Math.max(half + 6, Math.min(w - half - 6, x + (cell ? half : 0)))}px`;
      node.style.top = `${Math.max(40, Math.min(h - 60, y))}px`;
    };
    const close = async (keep, follow) => {
      if (typing?.node !== node) return;
      typing = null;
      node.remove();
      back();
      if (keep && input.value.trim() !== value.trim()) await done(input.value);
      follow?.();
    };
    if (choices) suggest(input, choices, () => close(true, next));
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') close(false);
      else if (up && (event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey))) {
        event.preventDefault();
        close(true, up);
      } else if (cell && next && event.key === 'ArrowDown') {
        event.preventDefault();
        close(true, next);
      } else if ((event.key === 'Enter' && !(area && event.shiftKey)) || (event.key === 'Tab' && next)) {
        event.preventDefault();
        close(true, cell || event.key === 'Tab' ? next : null);
      }
    });
    input.onblur = () => close(true);
    typing = { node, close, put };
    box.append(node);
    put();
    input.focus();
    input.select();
  }
  return { type, put: () => typing?.put(), close: (keep) => typing?.close(keep), get open() {
    return !!typing;
  } };
}

// menu(items, [x, y]) opens it, menu(null) closes it. With `held` it opened under a finger: lifting that picks nothing. Items: { text, run, bad, on, keys }, '-' for a line, or nothing.
export function popMenu(box, { size, back }) {
  let list = null;
  function menu(items, p, held = false) {
    list?.remove();
    list = null;
    const some = items?.filter(Boolean).filter((i, n, all) => i !== '-' || (n && n < all.length - 1 && all[n - 1] !== '-'));
    if (!some?.length) return;
    list = el('div.pop', { role: 'menu' }, some.map((i) => (i === '-' ? el('hr') : el('button', { type: 'button', role: i.on === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': i.on, class: i.bad ? 'bad' : null, onclick: () => {
      menu(null);
      back();
      i.run();
    } }, i.text, i.keys ? el('kbd', {}, i.keys) : null))));
    list.onkeydown = (event) => {
      const all = [...list.querySelectorAll('button')];
      const at = all.indexOf(document.activeElement);
      if (event.key === 'Escape') {
        menu(null);
        back();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') all[(at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    box.append(list);
    const [w, h] = size();
    list.style.left = `${Math.max(8, Math.min(p[0], w - list.offsetWidth - 8))}px`;
    list.style.top = `${Math.max(8, Math.min(p[1], h - list.offsetHeight - 8))}px`;
    list.querySelector('button').focus();
    if (held) {
      const mine = list;
      mine.style.pointerEvents = 'none';
      addEventListener('pointerup', () => setTimeout(() => (mine.style.pointerEvents = ''), 80), { once: true, capture: true });
    }
  }
  document.addEventListener('pointerdown', (event) => list && !list.contains(event.target) && menu(null), true);
  return menu;
}

;if (globalThis.pageFiles) pageFiles.seen["floating.js"] = "c216650";
