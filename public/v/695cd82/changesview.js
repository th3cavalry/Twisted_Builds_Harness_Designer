// SPDX-License-Identifier: GPL-3.0-or-later
// The What changed window: two versions of a harness beside each other, from online saves, a file or what is open now.
import { changesAsText, changesBetween } from './changes.js';
import { colorName, el, icon, say, wireBar } from './kit.js';
import { shopLinks } from './suppliers.js';
import { readEntry } from './tbh.js';

const bytesOf = async (path) => {
  const reply = await fetch(path);
  if (!reply.ok) throw new Error('That save could not be loaded.');
  return new Uint8Array(await reply.arrayBuffer());
};
const when = (seconds) => new Date(seconds * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

// One version, read: its lists and what the engine works out for it.
async function read(engine, bytes) {
  const names = ['connectors', 'wires', 'splices', 'freeEnds'];
  const lists = Object.fromEntries(await Promise.all(names.map(async (l) => [l, (await readEntry(bytes, `${l}.json`)) || []]))
    .catch(() => { throw new Error('That is not a harness file (.tbh).'); }));
  lists.layout = await readEntry(bytes, 'layout.json');
  const parts = engine.partsOf(bytes);
  if (!parts) throw new Error('Close the window that is open in the editor first.');
  if (parts.error) throw new Error(parts.error);
  return { lists, parts };
}

// `from`: the id of the save to start with, else the latest one.
export async function showChanges(engine, { name, from }) {
  const open = { id: 'open', title: 'Open now', load: async () => {
    const { data } = engine.app.tbhSnapshot();
    if (!data?.length) throw new Error('The harness could not be copied out of the editor.');
    return new Uint8Array(data);
  } };
  const saves = [];
  const mine = await fetch('/api/designs').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const design = mine?.designs.find((d) => d.name === name);
  if (design) {
    saves.push({ id: 'saved', title: `Saved ${when(design.updated)} (latest)`, load: () => bytesOf(`/api/designs/${design.id}`) });
    const { versions } = await fetch(`/api/designs/${design.id}/versions`).then((r) => r.json()).catch(() => ({ versions: [] }));
    for (const v of versions || []) saves.push({ id: v.id, title: `Saved ${when(v.updated)}`, load: () => bytesOf(`/api/designs/${design.id}/versions/${v.id}`) });
  }
  const isOpen = engine.app.tbhName() === name;
  const file = { id: 'file', title: 'A file on this device...' };
  const choices = [...(isOpen || !design ? [open] : []), ...saves, file];
  const kept = new Map(); // version id -> what read() gave

  const picker = (label, chosen) => {
    const pick = el('select', { 'aria-label': label });
    for (const c of choices) pick.add(new Option(c.title, c.id, false, c.id === chosen));
    pick.was = pick.value;
    pick.onchange = () => (pick.value === 'file' ? askFile(pick) : ((pick.was = pick.value), draw()));
    return pick;
  };
  const first = picker('Earlier version', from || saves[0]?.id || 'file');
  const second = picker('Later version', isOpen || !design ? 'open' : 'saved');
  const chooser = el('input', { type: 'file', accept: '.tbh', hidden: true });
  function askFile(pick) {
    pick.value = pick.was; // until there is one
    chooser.value = '';
    chooser.onchange = async () => {
      const [picked] = chooser.files;
      if (!picked) return;
      const choice = { id: `file ${choices.length}`, title: picked.name, load: async () => new Uint8Array(await picked.arrayBuffer()) };
      choices.push(choice);
      for (const select of [first, second]) select.add(new Option(choice.title, choice.id), select.options.length - 1);
      pick.value = pick.was = choice.id;
      draw();
    };
    chooser.click();
  }

  let result = null;
  const heading = () => `${name || 'Harness'}: from ${first.selectedOptions[0].text} to ${second.selectedOptions[0].text}`;
  const list = el('div.changes');
  const copy = el('button', { type: 'button', onclick: async () => {
    await navigator.clipboard.writeText(changesAsText(heading(), result)).then(() => say('Copied.'), () => say('This browser did not allow copying.', true));
  } }, icon('note'), 'Copy');
  const paper = el('button', { type: 'button', onclick: () => {
    // A window over the page prints only what is in view, so its list is printed as a page of its own.
    const page = el('div.whatchanged', { id: 'printout' }, el('h2', {}, 'What changed'), el('p', {}, heading()), list.cloneNode(true));
    document.body.append(page);
    document.body.classList.add('printing-changes');
    addEventListener('afterprint', () => (page.remove(), document.body.classList.remove('printing-changes')), { once: true });
    print();
  } }, icon('print'), 'Print');
  const box = el('dialog.whatchanged', { 'aria-label': 'What changed' }, el('header', {}, el('h2', {}, 'What changed'), el('button.quiet', { type: 'button', 'aria-label': 'Close', onclick: () => box.close() }, icon('close'))),
    el('div.versions', {}, el('label', {}, 'From', first), el('label', {}, 'To', second), el('div', {}, copy, paper)), list, chooser);
  box.onclose = () => box.remove();

  let latest = 0;
  async function draw() {
    const mark = ++latest;
    result = null;
    copy.disabled = paper.disabled = true;
    if (first.value === 'file' || !first.value) {
      return list.replaceChildren(el('p', {}, design ? 'Pick what to compare with.' : 'Pick an earlier copy of this harness: a file you exported, or sign in and save online to have the last 10 saves here.'),
        el('button.main', { type: 'button', onclick: () => askFile(first) }, icon('file'), 'Choose a file'));
    }
    list.replaceChildren(el('p', {}, 'Comparing...'));
    try {
      const load = async (id) => {
        if (id === 'open' || !kept.has(id)) kept.set(id, await read(engine, await choices.find((c) => c.id === id).load()));
        return kept.get(id);
      };
      const [before, after] = [await load(first.value), await load(second.value)];
      if (mark !== latest) return;
      result = changesBetween(before, after);
      const canShow = second.value === 'open';
      const line = (item) => {
        const color = item.look && colorName(item.look.base, item.look.stripe);
        const text = [el('strong', {}, item.title), color ? el('span.soft', {}, `  ${color}`) : null, item.lines.map((l) => el('small', {}, l))];
        const inside = [item.look ? wireBar(item.look.base, item.look.stripe) : null, canShow && item.kind === 'wire' && item.id
          ? el('button', { type: 'button', title: 'Show on the schematic', onclick: () => (box.close(), dispatchEvent(new CustomEvent('showwire', { detail: item.id }))) }, text) : el('div', {}, text, shopLinks(item.part))];
        return el(item.hot ? 'li.hot' : 'li', { class: item.look ? null : 'plain' }, inside);
      };
      copy.disabled = paper.disabled = !result.count;
      list.replaceChildren(...(result.count ? result.groups.flatMap((g) => [el('h3', {}, g.title, el('span', {}, g.items.length)), el('ul', {}, g.items.map(line))])
        : [el('p.fit.good', {}, icon('check'), 'The wiring, lengths, plugs and parts are the same in both.')]),
      el('p.explain', {}, 'Lengths and amounts for both are worked out now, with your parts library. Where things sit on the drawing, notes on it and settings are not compared.'));
    } catch (e) {
      if (mark === latest) list.replaceChildren(el('p.bad', {}, e.message));
    }
  }
  document.body.append(box);
  box.showModal();
  await draw();
}
