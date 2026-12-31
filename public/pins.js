// SPDX-License-Identifier: GPL-3.0-or-later
// The pin table: works like a spreadsheet. Arrows move, typing replaces, Enter and Tab go on, and blocks copy
// and paste to and from Excel. One value typed over several cells fills them all.
import { el, icon, dot, suggest } from './kit.js';
import { functionChoices } from './names.js';

const COLUMNS = [
  ['label', 'Pin'], ['circuitText', 'Function'], ['wired', 'Wired to'], ['terminalPartNumber', 'Terminal'], ['sealPartNumber', 'Seal'],
  ['isCavityPlug', 'Plugged'], ['plugPartNumber', 'Plug'], ['notes', 'Notes'],
];

export function startPins(box, engine) {
  let id = '';
  let pins = [];
  let from = [0, 1];
  let to = [0, 1];
  let editor = null;
  const table = el('table', { tabindex: 0, 'aria-label': 'Pins' });
  const title = el('h2');
  box.append(el('header', {}, title, el('span.tip', {}, 'Type to replace, Enter for the next pin. Paste works from Excel.'),
    el('button.quiet', { type: 'button', 'aria-label': 'Close the pin table', title: 'Close', onclick: () => api.close() }, icon('close'))), el('div.scroll', {}, table));

  const text = (row, column) => {
    const field = COLUMNS[column][0];
    return field === 'isCavityPlug' ? (pins[row].isCavityPlug ? 'Yes' : '') : pins[row][field] || '';
  };
  const range = () => {
    const [r1, r2] = [from[0], to[0]].sort((a, b) => a - b);
    const [c1, c2] = [from[1], to[1]].sort((a, b) => a - b);
    return { r1, r2, c1, c2 };
  };
  const cells = () => {
    const { r1, r2, c1, c2 } = range();
    const list = [];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) list.push([r, c]);
    return list;
  };
  const cellAt = (r, c) => table.tBodies[0]?.rows[r]?.cells[c];
  function mark() {
    for (const cell of table.querySelectorAll('.picked, .at')) cell.classList.remove('picked', 'at');
    for (const [r, c] of cells()) cellAt(r, c)?.classList.add('picked');
    const at = cellAt(...to);
    at?.classList.add('at');
    at?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function move(r, c, extend = false) {
    to = [Math.max(0, Math.min(pins.length - 1, r)), Math.max(0, Math.min(COLUMNS.length - 1, c))];
    if (!extend) from = to;
    mark();
  }
  const store = (list) => engine.change({ op: 'pins', id, cells: list.map(([row, column, value]) => ({ row, field: COLUMNS[column][0], text: value })) });

  function open(start) {
    const [r, c] = to;
    const field = COLUMNS[c][0];
    if (field === 'isCavityPlug') return store(cells().filter(([, x]) => x === c).map(([row]) => [row, c, pins[r].isCavityPlug ? '' : 'Yes']));
    const all = cells();
    const cell = cellAt(r, c);
    const input = el('input', { 'aria-label': `${COLUMNS[c][1]}, pin ${pins[r].label}` });
    const before = text(r, c);
    input.value = start ?? before;
    let finished = false;
    const finish = (keep) => {
      if (finished) return;
      finished = true;
      editor = null;
      const value = input.value;
      draw();
      table.focus({ preventScroll: true });
      if (keep && (value !== before || all.length > 1)) store(all.filter(([, x]) => x === c).map(([row]) => [row, c, value]));
    };
    editor = { finish };
    cell.replaceChildren(input);
    if (field === 'wired') suggest(input, () => engine.choices({ what: 'wired', id, row: r }), () => finish(true));
    else if (/PartNumber$/.test(field)) suggest(input, () => engine.choices({ what: 'pinParts', id, row: r, field }), () => finish(true));
    else if (field === 'circuitText') suggest(input, () => functionChoices(engine.choices({ what: 'functions' }).map((c) => c.value)), () => finish(true));
    input.onblur = () => finish(true);
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') finish(false);
      else if (event.key === 'Enter') {
        finish(true);
        move(r + (event.shiftKey ? -1 : 1), c);
      } else if (event.key === 'Tab') {
        event.preventDefault();
        finish(true);
        move(r, c + (event.shiftKey ? -1 : 1));
      }
    });
    input.focus();
    if (start === undefined) input.select();
  }

  table.onkeydown = (event) => {
    if (editor) return;
    const [r, c] = to;
    const steps = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-10, 0], PageDown: [10, 0], Home: [0, -99], End: [0, 99] };
    const command = event.ctrlKey || event.metaKey;
    if (steps[event.key]) move(r + steps[event.key][0], c + steps[event.key][1], event.shiftKey);
    else if (event.key === 'Tab') move(r, c + (event.shiftKey ? -1 : 1));
    else if (event.key === 'Enter' || event.key === 'F2') open();
    else if (event.key === 'Delete' || event.key === 'Backspace') store(cells().map(([row, column]) => [row, column, '']));
    else if (event.key === 'Escape') api.close();
    else if (command && event.key.toLowerCase() === 'z') engine.change({ op: event.shiftKey ? 'redo' : 'undo' });
    else if (command && event.key.toLowerCase() === 'y') engine.change({ op: 'redo' });
    else if (command && event.key.toLowerCase() === 'a') {
      from = [0, 0];
      to = [pins.length - 1, COLUMNS.length - 1];
      mark();
    } else if (!command && !event.altKey && event.key.length === 1) open(COLUMNS[c][0] === 'isCavityPlug' ? undefined : event.key);
    else return;
    event.preventDefault();
  };
  // The page's own copy and paste, so no permission is needed.
  table.oncopy = (event) => {
    if (editor) return;
    const { r1, r2, c1, c2 } = range();
    const rows = [];
    for (let r = r1; r <= r2; r++) rows.push(Array.from({ length: c2 - c1 + 1 }, (_, i) => text(r, c1 + i)).join('\t'));
    event.clipboardData.setData('text/plain', rows.join('\n'));
    event.preventDefault();
  };
  table.onpaste = (event) => {
    if (editor) return;
    event.preventDefault();
    const block = event.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '').split('\n').map((line) => line.split('\t'));
    if (block.length === 1 && block[0].length === 1) return store(cells().map(([r, c]) => [r, c, block[0][0]]));
    const { r1, c1 } = range();
    const list = [];
    block.forEach((line, i) => line.forEach((value, j) => {
      if (r1 + i < pins.length && c1 + j < COLUMNS.length) list.push([r1 + i, c1 + j, value]);
    }));
    from = [r1, c1];
    to = [Math.min(pins.length - 1, r1 + block.length - 1), Math.min(COLUMNS.length - 1, c1 + block[0].length - 1)];
    store(list);
  };
  let dragging = false;
  const placeOf = (event) => {
    const cell = event.target.closest?.('tbody td');
    return cell && table.contains(cell) ? [cell.parentNode.sectionRowIndex, cell.cellIndex] : null;
  };
  table.onpointerdown = (event) => {
    const place = placeOf(event);
    if (!place || event.target.tagName === 'INPUT') return;
    editor?.finish(true);
    const again = event.pointerType !== 'mouse' && place.join() === to.join();
    move(...place, event.shiftKey);
    dragging = event.pointerType === 'mouse';
    if (again || COLUMNS[place[1]][0] === 'isCavityPlug') setTimeout(() => open());
  };
  table.onpointermove = (event) => {
    const place = dragging && event.buttons ? placeOf(event) : null;
    if (place && place.join() !== to.join()) move(...place, true);
  };
  addEventListener('pointerup', () => (dragging = false));
  table.ondblclick = (event) => placeOf(event) && !editor && open();

  function draw() {
    if (editor) return;
    table.replaceChildren(el('thead', {}, el('tr', {}, COLUMNS.map(([, name]) => el('th', {}, name)))),
      el('tbody', {}, pins.map((p, r) => el('tr', {}, COLUMNS.map(([field], c) => {
        const trouble = p.warnings[field];
        return el('td', { class: [field, trouble && 'trouble'].filter(Boolean).join(' '), title: trouble || (p.size && /PartNumber/.test(field) ? `Takes size ${p.size} contacts` : null) },
          field === 'wired' ? p.wires.slice(0, 3).map((w) => dot(w.base, w.stripe)) : null, field === 'isCavityPlug' ? (p.isCavityPlug ? icon('check') : null) : text(r, c));
      })))));
    move(...to, from.join() !== to.join());
  }
  const api = {
    get open() {
      return !box.hidden;
    },
    show(connector) {
      id = connector;
      from = to = [0, 1];
      box.hidden = false;
      api.update();
      table.focus({ preventScroll: true });
    },
    close() {
      editor?.finish(true);
      box.hidden = true;
      api.closed?.();
    },
    // Follows the selection: another connector shows its pins, anything else closes the table.
    update(now = engine.selection()) {
      if (box.hidden || !now) return;
      if (now.kind !== 'connector') return api.close();
      const [connector] = now.items;
      if (connector.id !== id) from = to = [0, 1];
      id = connector.id;
      pins = connector.pins;
      title.textContent = connector.label || 'Unnamed connector';
      draw();
    },
  };
  return api;
}

;if (globalThis.pageFiles) pageFiles.seen["pins.js"] = "c4090ae";
