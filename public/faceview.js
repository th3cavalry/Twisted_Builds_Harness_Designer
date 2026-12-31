// SPDX-License-Identifier: GPL-3.0-or-later
// The connector's face in the editor: shown beside the drawing, and typed in a window of its own.
import { drawFace, faceOf, faceTrouble, knownFaces, LATCHES, plainRows, viewSide } from './faces.js';
import { el, icon, paint } from './kit.js';

export const facePins = (pins) => pins.map((p) => ({
  label: p.label, id: p.id, plugged: p.isCavityPlug, text: p.circuitText || p.wired || (p.isCavityPlug ? 'Plugged' : 'Open'),
  wires: p.wires.map((w) => ({ base: paint(w.base), stripe: paint(w.stripe) })),
}));

// Wire side or mating side. `redraw` runs after a change.
export function sideSwitch(redraw) {
  const now = viewSide();
  return el('div.sides', { role: 'group', 'aria-label': 'Look at the connector from' }, [['wire', 'Wire side'], ['mating', 'Mating side']].map(([side, text]) =>
    el('button.small', { type: 'button', 'aria-pressed': now === side, onclick: () => {
      viewSide(side);
      redraw();
    } }, text)));
}

export function faceSection(c, { redraw, pick, edit }) {
  const face = faceOf(c);
  const change = el('button.small', { type: 'button', onclick: () => edit(c, face) }, icon('grow'), face ? 'Change' : 'Draw it');
  if (!face) return el('section.faces', {}, el('div.label', {}, el('h3', {}, 'Where the pins are'), change),
    el('p.explain', {}, 'Type the rows of pins as you see them on the plug, and this shows where each wire goes.'));
  const { missing, unknown } = faceTrouble(face.rows, c.pins.map((p) => p.label));
  return el('section.faces', {}, el('div.label', {}, el('h3', {}, 'Where the pins are'), change), sideSwitch(redraw),
    drawFace(face, facePins(c.pins), { side: viewSide(), pick, name: c.label || 'Connector' }),
    missing.length ? el('p.explain', {}, `Not on the drawing: ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ' and more' : ''}`) : null,
    unknown.length ? el('p.explain', {}, `On the drawing, but this connector has no such pin: ${unknown.slice(0, 12).join(', ')}`) : null,
    face.from === 'own' && !face.source ? null : el('p.explain', {}, face.from === 'same' ? 'Drawn for the same part number in this harness.' : `From ${face.source}. Check the numbers molded into your plug.`));
}

// Where a wire goes, on both of its connectors.
export function wireFaces(ends, redraw) {
  const faces = ends.filter((e) => e.connector).map((e) => [e, faceOf(e.connector)]).filter(([, f]) => f);
  if (!faces.length) return null;
  return el('section.faces', {}, el('div.label', {}, el('h3', {}, 'Where it goes')), sideSwitch(redraw), faces.map(([e, face]) =>
    el('figure', {}, el('figcaption', {}, e.text), drawFace(face, facePins(e.connector.pins), { side: viewSide(), picked: [e.pin], name: e.connector.label || 'Connector' }))));
}

export function editFace(engine, c, face) {
  const labels = c.pins.map((p) => p.label);
  const rows = el('textarea', { rows: 6, spellcheck: 'false', 'aria-label': 'Rows of pins', placeholder: '1 2 3\n6 5 4' });
  rows.value = face?.rows || '';
  const side = el('select', {}, el('option', { value: 'wire' }, 'The wire side, where wires go in'), el('option', { value: 'mating' }, 'The mating side, the front'));
  side.value = face?.side || viewSide();
  const latch = el('select', {}, Object.entries(LATCHES).map(([v, text]) => el('option', { value: v }, text)));
  latch.value = face?.latch ?? 'top';
  const count = el('input', { type: 'number', min: 1, max: 20, value: labels.length > 3 ? 2 : 1 });
  const preview = el('div.preview');
  const note = el('p.explain', { role: 'status' });
  const save = el('button.main', { type: 'button' }, 'Save');
  const show = () => {
    const { missing, unknown, twice } = faceTrouble(rows.value, labels);
    const some = rows.value.trim();
    preview.replaceChildren(...(some ? [drawFace({ rows: rows.value, side: side.value, latch: latch.value }, facePins(c.pins), { side: side.value, name: c.label || 'Connector' })] : []));
    const list = (l) => `${l.slice(0, 16).join(', ')}${l.length > 16 ? ` and ${l.length - 16} more` : ''}`;
    note.textContent = !some ? '' : [twice.length && `Typed twice: ${list(twice)}.`, unknown.length && `This connector has no pin ${list(unknown)}.`, missing.length && `Still to place: ${list(missing)}.`].filter(Boolean).join(' ') || 'Every pin has its place.';
    save.disabled = !some || twice.length > 0;
  };
  for (const node of [rows, side, latch]) node.oninput = show;
  const fill = (order) => () => {
    rows.value = plainRows(labels, Number(count.value) || 1, order);
    show();
  };
  const known = knownFaces(labels);
  const ready = known.length ? el('select', {}, el('option', { value: '' }, 'Choose if it is one of these'), known.map(([name], i) => el('option', { value: i }, name))) : null;
  if (ready) ready.onchange = () => {
    if (ready.value === '') return;
    const [, chosen] = known[ready.value];
    [rows.value, side.value, latch.value] = [chosen.rows, chosen.side, chosen.latch];
    show();
  };
  const field = (text, node) => el('label.field', {}, el('span', {}, text), node);
  const send = async (value) => {
    if (await engine.change({ op: 'set', kind: 'connector', ids: [c.id], set: { face: value } })) {
      if (value) viewSide(value.side);
      dialog.close();
    }
  };
  save.onclick = () => send({ rows: rows.value.trim(), side: side.value, latch: latch.value });
  const dialog = el('dialog.facebox', { 'aria-label': 'Where the pins are' }, el('h3', {}, `Where the pins are on ${c.label || 'this connector'}`),
    el('div.two', {}, el('div', {},
      ready && field('Known plug', ready), field('You look at', side), field('Latch', latch),
      el('div.quick', {}, 'Start with', count, 'rows,', el('button.small', { type: 'button', onclick: fill('same') }, 'each left to right'), el('button.small', { type: 'button', onclick: fill('loop') }, 'there and back')),
      rows, note),
    preview),
    el('details', {}, el('summary', {}, 'Gaps, big pins and round plugs'), el('p.explain', {}, 'A dot is an empty place: 1 2 . 3. Brackets make a big pin: (41). Shorter rows are centered by themselves. For a round plug, start each line with the letter o and type the pins clockwise from the top, the outer ring first: o 1 2 3 4 5.')),
    el('div.go', {}, save, el('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'), c.face?.rows ? el('button', { type: 'button', onclick: () => send(null) }, 'Remove this drawing') : null));
  dialog.onclose = () => dialog.remove();
  // The app listens for keys everywhere: what is typed here stays here.
  for (const kind of ['keydown', 'keyup', 'keypress']) dialog.addEventListener(kind, (event) => event.stopPropagation());
  document.body.append(dialog);
  dialog.showModal();
  show();
  rows.focus();
}

;if (globalThis.pageFiles) pageFiles.seen["faceview.js"] = "86274fb";
