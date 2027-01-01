// SPDX-License-Identifier: GPL-3.0-or-later
// A table that behaves like a spreadsheet: arrows move, typing replaces, Enter goes down and Tab goes right, blocks copy and
// paste to and from Excel. It only shows rows and reports what was typed; web/sheet.js knows what that means.
import { el, suggest } from './kit.js';

// `columns`: [{ key, title, wide, fixed, choices(row) }]. `act`: { commit([[row, key, text]]), remove(rows), moved(row), undo(), redo() }.
// A row is { id, cells: { key: { text, dots, soft, bad } }, locked: [keys] }.
export function makeGrid(columns, act) {
  let rows = [];
  let from = [0, 0];
  let to = [0, 0];
  let whole = false; // rows were picked by their numbers
  let editor = null;
  let sort = null; // { key, down }
  let looks = [];
  const heads = columns.map((c) => {
    const button = el('button', { type: 'button', title: `Sort by ${c.title.toLowerCase()}`, onclick: () => {
      sort = sort?.key !== c.key ? { key: c.key, down: false } : sort.down ? null : { key: c.key, down: true };
      heads.forEach((h, i) => h.setAttribute('aria-sort', sort?.key === columns[i].key ? (sort.down ? 'descending' : 'ascending') : 'none'));
      act.sorted();
    } }, c.title);
    const head = el('th', { 'aria-sort': 'none', scope: 'col' }, button);
    head.style.minWidth = `${c.wide || 90}px`;
    return head;
  });
  const body = el('tbody');
  const table = el('table', { tabindex: 0 }, el('thead', {}, el('tr', {}, el('th.n', { 'aria-label': 'Row' }), heads)), body);

  const text = (r, c) => rows[r]?.cells[columns[c].key]?.text || '';
  const range = () => {
    const [r1, r2] = [from[0], to[0]].sort((a, b) => a - b);
    const [c1, c2] = whole ? [0, columns.length - 1] : [from[1], to[1]].sort((a, b) => a - b);
    return { r1, r2, c1, c2 };
  };
  const cells = () => {
    const { r1, r2, c1, c2 } = range();
    const list = [];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) list.push([r, c]);
    return list;
  };
  const open = (r, c) => rows[r] && !columns[c].fixed && !rows[r].locked?.includes(columns[c].key);
  const store = (list) => {
    const kept = list.filter(([r, c]) => open(r, c)).map(([r, c, value]) => [rows[r], columns[c].key, value]);
    if (kept.length) return act.commit(kept);
  };
  const cellAt = (r, c) => body.rows[r]?.cells[c + 1];
  function mark(scroll = true) {
    for (const cell of body.querySelectorAll('.picked, .at')) cell.classList.remove('picked', 'at');
    for (const [r, c] of cells()) cellAt(r, c)?.classList.add('picked');
    const at = cellAt(...to);
    at?.classList.add('at');
    if (scroll) at?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function move(r, c, extend = false, quiet = false) {
    to = [Math.max(0, Math.min(rows.length - 1, r)), Math.max(0, Math.min(columns.length - 1, c))];
    if (!extend) {
      from = to;
      whole = false;
    }
    mark();
    if (!quiet) act.moved(rows[to[0]]);
  }

  function edit(start) {
    const [r, c] = to;
    if (!open(r, c)) return;
    const all = cells().filter(([, x]) => x === c);
    const cell = cellAt(r, c);
    const before = text(r, c);
    const input = el('input', { 'aria-label': `${columns[c].title}, row ${r + 1}`, enterkeyhint: 'next' });
    input.value = start ?? before;
    let finished = false;
    const finish = (keep) => {
      if (finished) return;
      finished = true;
      editor = null;
      const value = input.value.trim();
      looks[r] = '';
      draw(rows);
      table.focus({ preventScroll: true });
      if (keep && (value !== before || all.length > 1)) store(all.map(([row]) => [row, c, value]));
    };
    editor = { finish };
    cell.replaceChildren(input);
    const row = rows[r];
    if (columns[c].choices) suggest(input, () => columns[c].choices(row), () => finish(true));
    input.onblur = () => finish(true);
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') finish(false);
      else if (event.key === 'Enter') {
        finish(true);
        go(row.id, event.shiftKey ? -1 : 1, 0);
      } else if (event.key === 'Tab') {
        event.preventDefault();
        finish(true);
        go(row.id, 0, event.shiftKey ? -1 : 1);
      }
    });
    input.focus();
    if (start === undefined) input.select();
  }
  // From the row called `id`, wherever it is now: a finished row can move up.
  const go = (id, down, right) => {
    const r = rows.findIndex((x) => x.id === id);
    move((r < 0 ? to[0] : r) + down, to[1] + right);
  };

  table.onkeydown = (event) => {
    if (editor) return;
    const [r, c] = to;
    const steps = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-15, 0], PageDown: [15, 0], Home: [0, -99], End: [0, 99] };
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (steps[event.key]) command && steps[event.key][0] ? move(steps[event.key][0] * 1e6, c, event.shiftKey) : move(r + steps[event.key][0], c + steps[event.key][1], event.shiftKey);
    else if (event.key === 'Tab') move(r, c + (event.shiftKey ? -1 : 1));
    else if (event.key === 'Enter' || event.key === 'F2') edit();
    else if (event.key === 'Delete' || event.key === 'Backspace') whole ? api.removeRows() : store(cells().map(([row, column]) => [row, column, '']));
    else if (command && key === 'z') event.shiftKey ? act.redo() : act.undo();
    else if (command && key === 'y') act.redo();
    else if (command && key === 'd') { // fill down, as in Excel
      const { r1, r2, c1, c2 } = range();
      const list = [];
      for (let y = r1 + (r2 > r1); y <= r2; y++) for (let x = c1; x <= c2; x++) list.push([y, x, text(r2 > r1 ? r1 : Math.max(0, r1 - 1), x)]);
      store(list);
    } else if (command && key === 'a') {
      from = [0, 0];
      to = [rows.length - 1, columns.length - 1];
      mark(false);
    } else if (!command && !event.altKey && event.key.length === 1) edit(event.key);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const plain = () => {
    const { r1, r2, c1, c2 } = range();
    const out = [];
    for (let r = r1; r <= r2; r++) out.push(Array.from({ length: c2 - c1 + 1 }, (_, i) => text(r, c1 + i)).join('\t'));
    return out.join('\n');
  };
  table.oncopy = (event) => {
    if (editor) return;
    event.clipboardData.setData('text/plain', plain());
    event.preventDefault();
  };
  table.oncut = (event) => {
    if (editor) return;
    table.oncopy(event);
    store(cells().map(([r, c]) => [r, c, '']));
  };
  table.onpaste = (event) => {
    if (editor) return;
    event.preventDefault();
    const block = event.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '').split('\n').map((line) => line.split('\t').map((t) => t.trim()));
    if (block.length === 1 && block[0].length === 1) return store(cells().map(([r, c]) => [r, c, block[0][0]]));
    const { r1, c1 } = range();
    act.room?.(r1 + block.length - rows.length); // more empty rows if it is long
    const list = [];
    block.forEach((line, i) => line.forEach((value, j) => {
      if (r1 + i < rows.length && c1 + j < columns.length) list.push([r1 + i, c1 + j, value]);
    }));
    whole = false;
    from = [r1, c1];
    to = [Math.min(rows.length - 1, r1 + block.length - 1), Math.min(columns.length - 1, c1 + block[0].length - 1)];
    store(list);
  };
  let dragging = false;
  const placeOf = (event) => {
    const cell = event.target.closest?.('tbody td, tbody th');
    return cell && table.contains(cell) ? [cell.parentNode.sectionRowIndex, cell.cellIndex - 1] : null;
  };
  table.onpointerdown = (event) => {
    const place = placeOf(event);
    if (!place || event.target.tagName === 'INPUT') return;
    editor?.finish(true);
    if (place[1] < 0) { // the row's number
      to = [place[0], 0];
      if (!event.shiftKey || !whole) from = to;
      whole = true;
      mark(false);
      act.moved(rows[to[0]]);
      return;
    }
    const again = event.pointerType !== 'mouse' && place.join() === to.join();
    move(...place, event.shiftKey);
    dragging = event.pointerType === 'mouse';
    if (again) setTimeout(() => edit());
  };
  table.onpointermove = (event) => {
    const place = dragging && event.buttons ? placeOf(event) : null;
    if (place && place[1] >= 0 && place.join() !== to.join()) move(...place, true, true);
  };
  addEventListener('pointerup', () => (dragging = false));
  table.ondblclick = (event) => (placeOf(event)?.[1] >= 0) && !editor && edit();

  // Only the rows that look different are drawn again: a big harness has thousands of cells.
  function draw(next) {
    const at = rows[to[0]]?.id;
    rows = next;
    if (editor) return;
    while (body.rows.length > rows.length) body.lastChild.remove();
    looks.length = Math.min(looks.length, rows.length);
    rows.forEach((row, r) => {
      const look = JSON.stringify([row.cells, row.locked, row.kind]);
      if (looks[r] === look) return;
      looks[r] = look;
      const line = el('tr', { class: row.kind || null }, el('th.n', { scope: 'row' }, String(r + 1)), columns.map((c) => {
        const cell = row.cells[c.key] || {};
        return el('td', { class: [cell.soft && 'soft', cell.bad && 'bad', (c.fixed || row.locked?.includes(c.key)) && 'fixed'].filter(Boolean).join(' ') || null, title: cell.bad || cell.why || null }, cell.dot || null, cell.shown ?? cell.text ?? '');
      }));
      body.rows[r] ? body.rows[r].replaceWith(line) : body.append(line);
    });
    // The cursor stays on its row when others come or go before it.
    const now = at ? rows.findIndex((x) => x.id === at) : -1;
    if (now >= 0 && now !== to[0] && from.join() === to.join()) from = to = [now, to[1]];
    if (to[0] >= rows.length) from = to = [Math.max(0, rows.length - 1), to[1]];
    if (from[0] >= rows.length) from = to;
    mark(false);
  }
  const api = {
    table,
    draw,
    get sort() {
      return sort;
    },
    get busy() {
      return !!editor;
    },
    get row() {
      return rows[to[0]];
    },
    rowsPicked: () => rows.slice(range().r1, range().r2 + 1),
    removeRows: () => {
      const list = api.rowsPicked();
      whole = false;
      from = to;
      act.remove(list);
    },
    finish: () => editor?.finish(true),
    focus: () => table.focus({ preventScroll: true }),
    // At the top of column `c`, ready to type.
    begin(c) {
      move(0, c);
      api.focus();
    },
    // To the row called `id`, as when it is picked on the drawing.
    show(id) {
      const r = rows.findIndex((x) => x.id === id);
      if (r >= 0 && r !== to[0]) move(r, to[1], false, true);
    },
  };
  return api;
}
