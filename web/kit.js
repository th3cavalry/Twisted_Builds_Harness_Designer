// SPDX-License-Identifier: GPL-3.0-or-later
// Small pieces the editor's own screens are built from.

// el('div.row', { title }, child, 'text'): text is never read as HTML.
export function el(what, attributes = {}, ...children) {
  const [tag, ...classes] = what.split('.');
  const node = document.createElement(tag);
  if (classes.length) node.className = classes.join(' ');
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null) continue;
    if (name.startsWith('aria-')) {
      node.setAttribute(name, value);
      continue;
    }
    if (value === false) continue;
    if (name.startsWith('on')) node[name] = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const ICONS = {
  undo: 'M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12h-1', redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0 0 12h1',
  bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5', close: 'M6 6l12 12M18 6 6 18', check: 'M5 12.5l4.5 4.5L19 7.5',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20', warn: 'M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.3',
  go: 'M9 6l6 6-6 6', grow: 'M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7', plus: 'M12 5v14M5 12h14', print: 'M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z',
  folder: 'M3 6h6l2 2h10v11H3z', file: 'M6 3h8l4 4v14H6zM14 3v4h4', play: 'M8 5l11 7-11 7z', fuse: 'M2 12h4M18 12h4M6 8h12v8H6zM9 12c1-3 4 3 6 0', relay: 'M3 4h9v6H3zM3 10l9-6M4 18h4l8-5M16 18h5M7 11v4', connector: 'M4 6h11v12H4zM15 9h5M15 12h5M15 15h5', wire: 'M3 17c8 0 10-10 18-10',
  splice: 'M3 12h18M12 12l7-7M12 12l7 7M12 9.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8', freeEnd: 'M3 12h10M18 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  segment: 'M3 9h18M3 12h18M3 15h18', node: 'M3 12h9l7-7M12 12l7 7', cable: 'M3 8c6 0 6 8 12 8h6M3 16c6 0 6-8 12-8h6', accessory: 'M4 6h10l6 6-6 6H4z',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8.5 8.5h7M8.5 12h4', harness: 'M3 7h5c4 0 4 10 8 10h5M3 12h18M3 17h5c4 0 4-10 8-10h5', mixed: 'M5 5h8v8H5zM11 11h8v8h-8z', back: 'M15 6l-6 6 6 6',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', name === 'undo' || name === 'redo' ? '0 4 24 24' : '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name] || ICONS.mixed);
  svg.append(path);
  return svg;
}

// The app's standard wire colors, as they look.
export const COLORS = {
  BLK: ['Black', '#22262a'], BRN: ['Brown', '#7b4a24'], RED: ['Red', '#d62728'], ORN: ['Orange', '#ff8c1a'], YEL: ['Yellow', '#f2d21b'],
  GRN: ['Green', '#2ca02c'], BLU: ['Blue', '#1f5fd6'], VIO: ['Violet', '#8e44ad'], GRY: ['Gray', '#8c8c8c'], WHT: ['White', '#f5f5f5'],
  PNK: ['Pink', '#f48fb1'], TAN: ['Tan', '#d2b48c'], 'LT GRN': ['Light green', '#90ee90'], 'DK GRN': ['Dark green', '#1b5e20'],
  'LT BLU': ['Light blue', '#81c3f5'], 'DK BLU': ['Dark blue', '#0d2b6b'],
};
export const paint = (code) => COLORS[code?.toUpperCase()]?.[1] || (/^#[0-9a-f]{6}$/i.test(code) ? code : '');
export const colorName = (base, stripe) => [base, stripe].filter(Boolean).map((c) => COLORS[c.toUpperCase()]?.[0] || c).join(' with a ').replace(/ with a (.+)$/, (_, s) => ` with ${s.toLowerCase()} stripe`);

// A small round sample: the wire seen end on, its stripe across it.
export function dot(base, stripe) {
  const s = el('span.dot', { title: colorName(base, stripe) || 'No color' });
  s.style.setProperty('--wire', paint(base) || 'transparent');
  s.style.setProperty('--stripe', paint(stripe) || paint(base) || 'transparent');
  return s;
}
// The wire itself: insulation in its colors, stripped to copper at both ends.
export function wireBar(base, stripe) {
  const bar = el('span.wirebar', { title: colorName(base, stripe) || 'No color' }, el('i'));
  bar.style.setProperty('--wire', paint(base) || '#8c8c8c');
  if (paint(stripe)) bar.style.setProperty('--stripe', paint(stripe));
  return bar;
}

// Short messages above the bottom edge.
let clearing;
export function say(text, bad = false) {
  const box = document.getElementById('said');
  clearTimeout(clearing);
  box.textContent = text;
  box.className = bad ? 'bad' : '';
  if (text) clearing = setTimeout(() => (box.textContent = ''), bad ? 9000 : 4000);
}

// Resolves true or false. The first line is the question's subject, the rest a list.
export function confirmBox(text, yes) {
  return new Promise((done) => {
    const [first, ...rest] = text.split('\n');
    const box = el('dialog.ask', {}, el('h3', {}, first.replace(/:$/, '')), rest.length ? el('ul', {}, rest.map((line) => el('li', {}, line))) : null,
      el('form.buttons', { method: 'dialog' }, el('button', { value: '' }, 'Cancel'), el('button.danger', { value: 'yes' }, yes)));
    box.onclose = () => {
      box.remove();
      done(box.returnValue === 'yes');
    };
    document.body.append(box);
    box.showModal();
  });
}

// A list of suggestions under an input. `load` gives [{ value, detail, best }]; typing narrows it.
export function suggest(input, load, picked) {
  let list = null;
  let at = -1;
  let all = null;
  const close = () => {
    list?.remove();
    list = null;
    at = -1;
  };
  const choose = (value) => {
    input.value = value;
    close();
    picked(value);
  };
  function draw(filter) {
    all ||= load();
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    const found = all.filter((c) => words.every((w) => `${c.value} ${c.detail || ''}`.toLowerCase().includes(w))).slice(0, 60);
    if (!found.length) return close();
    if (!list) (input.closest('dialog') || document.body).append((list = el('div.suggest', { role: 'listbox' })));
    at = -1;
    list.replaceChildren(...found.map((c) => el('button', { type: 'button', role: 'option', tabindex: -1, onpointerdown: (e) => e.preventDefault(), onclick: () => choose(c.value) },
      el('strong', {}, c.value), c.detail ? el('small', {}, c.detail) : null)));
    const box = input.getBoundingClientRect();
    const below = innerHeight - box.bottom - 12;
    const above = box.top - 12;
    const up = below < 180 && above > below;
    list.style.minWidth = `${box.width}px`;
    list.style.maxHeight = `${Math.min(300, up ? above : below)}px`;
    list.style.left = `${Math.max(8, Math.min(box.left, innerWidth - Math.max(box.width, Math.min(360, innerWidth - 16)) - 8))}px`;
    if (up) list.style.bottom = `${innerHeight - box.top + 4}px`;
    else list.style.top = `${box.bottom + 4}px`;
  }
  input.setAttribute('autocomplete', 'off');
  input.addEventListener('focus', () => ((all = null), draw('')));
  input.addEventListener('input', () => draw(input.value));
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (event) => {
    if (!list) return;
    const options = [...list.children];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopImmediatePropagation();
      options[at]?.removeAttribute('aria-selected');
      at = (at + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      options[at].setAttribute('aria-selected', 'true');
      options[at].scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && at >= 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
      choose(all && options[at].querySelector('strong').textContent);
    } else if (event.key === 'Escape') {
      event.stopImmediatePropagation();
      close();
    }
  });
}

// Lengths come and go in millimeters; people see and type the harness's units.
const PER_MM = { in: 1 / 25.4, mm: 1, cm: 0.1 };
export function lengthText(mm, units, decimals = units === 'in' ? 2 : 1) {
  if (mm === undefined || mm === null) return '';
  return String(Number((mm * PER_MM[units]).toFixed(decimals)));
}
export function fractionText(mm, units) {
  const inches = mm / 25.4;
  if (units === 'in')
    for (let parts = 2; parts <= 64; parts *= 2) {
      const count = inches * parts;
      if (count > 0.5 && count < parts && Math.abs(count - Math.round(count)) < 1e-9) return `${Math.round(count)}/${parts}`;
    }
  return lengthText(mm, units);
}
