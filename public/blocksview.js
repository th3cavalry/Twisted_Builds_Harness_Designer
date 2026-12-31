// SPDX-License-Identifier: GPL-3.0-or-later
// Library > Blocks in the editor: saving a selection as a block, and adding or swapping one in.
import { readEntry } from './tbh.js';
import {
  BLOCK_KINDS, BUILT_IN, bring, compare, cutOut, inWords, joins, matches, signalName, signalOf, toInsert, used,
} from './blocks.js';

const make = (tag, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text; // never innerHTML: names are other people's text
  if (className) node.className = className;
  return node;
};
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const LISTS = ['connectors', 'wires', 'splices', 'freeEnds', 'cables'];

// `page`: what account.js shares: { api, publish, takedownReason, app, ready, row, button, show, words, dialog, report, signedIn, isModerator, searching }.
export function setupBlocks(page) {
  const { api, publish, app, ready, row, button, show, words, dialog, report } = page;
  const saving = document.querySelector('#save-block');
  const form = document.querySelector('#save-block-form');
  const joining = document.querySelector('#join');

  const design = async () => {
    const { data } = app.tbhSnapshot();
    if (!data.length) throw new Error('The design could not be copied out of the app.');
    const bytes = new Uint8Array(data);
    return Object.fromEntries(await Promise.all(LISTS.map(async (l) => [l, (await readEntry(bytes, `${l}.json`)) || []])));
  };
  const picked = () => {
    const { connectors, splices, freeEnds } = JSON.parse(app.tbhSchematic()).picked;
    return { connectors, splices, freeEnds };
  };
  const edit = (change) => {
    const reply = JSON.parse(app.tbhEdit(JSON.stringify(change)) || '{}');
    if (reply.error) throw new Error(reply.error);
    return reply;
  };

  async function save() {
    if (!page.signedIn()) throw new Error('Sign in first. Blocks are saved to your account.');
    await ready();
    const chosen = picked();
    if (!chosen.connectors.length)
      throw new Error('Pick the plugs that belong together first: hold Shift and click them, or drag a box round them. Then choose this again.');
    const data = cutOut(await design(), chosen);
    form.reset();
    form.elements.kind.replaceChildren(new Option('Choose...', ''), ...Object.entries(BLOCK_KINDS).map(([k, title]) => new Option(title, k)));
    const names = [...new Set(data.ports.map((p) => p.name))];
    document.querySelector('#save-block-about').textContent = [
      `${count(data.connectors.length, 'plug')} and ${count(data.wires.length, 'wire')} between them.`,
      names.length ? `Connection points, where its wires leave:\n${names.join('\n')}` : 'No wires leave it, so it has no connection points.',
    ].join('\n');
    saving.returnValue = '';
    saving.onclose = report(async () => {
      if (saving.returnValue !== 'send') return;
      await api('/api/blocks', { method: 'POST', body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), data }) });
      words.value = '';
      await list();
    });
    saving.showModal();
  }

  // Puts a block in the open design, in place of what is picked if `swap`, then offers what it could join to.
  async function put(block, swap) {
    await ready();
    let loose = [];
    if (swap) {
      const out = cutOut(await design(), picked());
      loose = out.ports;
      edit({ op: 'takeOut', ...Object.fromEntries(['connectors', 'splices', 'freeEnds'].map((l) => [l, out[l].map((x) => x.id)])) });
    }
    const many = block.data.connectors.length > 6;
    if (many) { // a sheet of its own
      edit({ op: 'schematic.addSheet' });
      const sheets = JSON.parse(app.tbhSchematic());
      edit({ op: 'schematic.renameSheet', id: sheets.sheet ?? sheets.sheets.at(-1).id, text: block.name.slice(0, 60) });
    }
    const copy = crypto.randomUUID();
    const error = app.tbhAddConnectors(JSON.stringify(toInsert(block, copy)));
    if (error) throw new Error(error);
    if (many || swap) edit({ op: 'schematic.tidy' });
    look().catch(() => {});
    const now = await design();
    // Alone in a new harness, there is nothing to join it to.
    if (now.connectors.some((c) => c.block?.copy !== copy)) ask(block, matches(now, block, copy, loose));
  }

  // Pins that carry the same thing under the same name are one question.
  function ask(block, found) {
    const groups = new Map();
    for (const m of found) {
      if (!groups.has(m.port.name)) groups.set(m.port.name, []);
      groups.get(m.port.name).push(m);
    }
    if (!groups.size) return;
    const open = [];
    const rows = [];
    for (const [name, group] of groups) {
      const pins = group.length > 1 ? ` (${group.length} pins)` : '';
      const [first] = group;
      if (!first.fits.length) {
        open.push(name + pins);
        continue;
      }
      const label = make('label');
      const pick = document.createElement('select');
      pick.add(new Option('Leave open', -1));
      first.fits.forEach((f, i) => pick.add(new Option(f.label, i, false, i === first.choice)));
      label.append(make('span', name + pins), pick);
      if (signalOf(name)) label.title = `Places that carry ${signalName(signalOf(name))}`;
      rows.push({ label, pick, group });
    }
    if (!rows.length && !open.length) return;
    joining.querySelector('h3').textContent = `Join ${block.name}`;
    document.querySelector('#join-list').replaceChildren(...rows.map((r) => r.label));
    document.querySelector('#join-open').textContent = open.length ? `Nothing in this design carries these. Wire them yourself:\n${open.join('\n')}` : '';
    joining.querySelector('button[value=join]').hidden = !rows.length;
    joining.querySelector('button[value=""]').textContent = rows.length ? 'Leave it all open' : 'Close';
    joining.returnValue = '';
    joining.onclose = report(async () => {
      if (joining.returnValue !== 'join') return;
      const wires = joins(rows.flatMap(({ pick, group }) => group.map((m) => [m, Number(pick.value)])));
      if (wires.length) edit({ op: 'join', wires });
    });
    joining.showModal();
  }

  // Newer versions of what this design uses. The built-in modules have no history, so they are left out.
  const chip = document.querySelector('#block-news');
  const news = document.querySelector('#news');
  let looking = false;
  async function look() {
    if (looking || app.tbhReady() !== true) return [];
    looking = true;
    try {
      const copies = used(await design()).filter((b) => /^[0-9a-f-]{36}$/.test(b.id));
      const ids = [...new Set(copies.map((b) => b.id))];
      const { blocks } = ids.length ? await (await api(`/api/blocks/versions?ids=${ids.join(',')}`)).json() : { blocks: [] };
      const newest = new Map(blocks.map((b) => [b.id, b.revision]));
      const old = copies.filter((b) => newest.get(b.id) > b.revision);
      chip.hidden = !old.length;
      chip.textContent = old.length === 1 ? 'A block has a newer version' : `${old.length} blocks have newer versions`;
      chip.onclick = report(() => tell(old));
      return old;
    } finally {
      looking = false;
    }
  }
  async function tell(old) {
    const rows = await Promise.all(old.map(async (b) => {
      const [was, now] = await Promise.all([
        api(`/api/blocks/${b.id}?revision=${b.revision}`).then((r) => r.json(), () => null), api(`/api/blocks/${b.id}`).then((r) => r.json()),
      ]);
      const head = `${b.name}: you have version ${b.revision}, the newest is ${now.revision}.\nThe author says: ${now.change}`;
      if (!was) return row(`${head}\nYour version is too old to compare. Add the block again to get the new one.`);
      const difference = compare(was.data, now.data);
      return row([head, ...inWords(was.data, difference)].join('\n'), button('Update', async () => {
        await ready();
        const { change, kept } = bring(await design(), b.copy, was.data, now, difference);
        edit({ op: 'updateBlock', ...change });
        const left = [...kept, ...difference.other];
        const rest = await look();
        if (rest.length) await tell(rest);
        else news.close();
        alert(left.length ? `Updated. These are left for you to do:\n${left.join('\n')}` : 'Updated. Undo takes it back.');
      }));
    }));
    document.querySelector('#news-list').replaceChildren(...rows);
    if (!news.open) news.showModal();
  }

  // The author's next version, cut out of the open design.
  async function replace(b) {
    await ready();
    const chosen = picked();
    if (!chosen.connectors.length)
      throw new Error(`Open a harness with the corrected plugs of "${b.name}" and pick them first. Then choose this again.`);
    const data = cutOut(await design(), chosen);
    const before = await (await api(`/api/blocks/${b.id}`)).json();
    const lines = inWords(before.data, compare(before.data, data));
    if (!lines.length) throw new Error('What you picked is the same as the block. There is nothing to update.');
    const shown = [...lines.slice(0, 12), ...(lines.length > 12 ? [`and ${lines.length - 12} more`] : [])];
    const change = prompt(`${shown.join('\n')}\n\nTell the people who use it what changed, and why. By sending it you confirm that it is facts or your own work, not copied from a manual:`);
    if (!change?.trim()) return;
    const { waiting } = await (await publish(`/api/blocks/${b.id}`, 'PUT', { data, change, facts: 'yes' })).json();
    alert(waiting ? 'Sent to the moderator. People keep getting the version they have until it is approved.' : 'Updated.');
    await list();
  }

  const full = async (b) => (b.builtIn ? b : (await api(`/api/blocks/${b.id}`)).json());
  const checked = { verified: 'verified and running', measured: 'measured on the car', untested: 'untested' };
  const states = { pending: 'Waiting for approval', private: 'Only you can see this', declined: 'Not approved', approved: '' };

  async function list() {
    page.searching(); // the search box now looks for blocks
    const query = words.value.trim();
    const { blocks } = await (await api(`/api/blocks?q=${encodeURIComponent(query)}`)).json();
    const parts = query.toLowerCase().split(/\s+/).filter(Boolean);
    const own = BUILT_IN.filter((b) => parts.every((w) => `${b.name} ${BLOCK_KINDS[b.kind]} ${b.data.connectors.map((c) => c.partNumber).join(' ')}`.toLowerCase().includes(w)));
    const swappable = !!picked().connectors.length;
    const post = async (b, action, body = {}) => {
      await api(`/api/blocks/${b.id}/${action}`, { method: 'POST', body: JSON.stringify(body) });
      await list();
    };
    const rows = [...blocks, ...own].map((b) => {
      const about = [
        b.name,
        [BLOCK_KINDS[b.kind], b.fits, `${b.pins} pins in ${count(b.plugs, 'plug')}`].filter(Boolean).join(', '),
        b.builtIn ? "Pins from the maker's own pinout" : `By ${b.author}, ${checked[b.status]} (author's word)`,
        [b.waiting ? 'A newer version is waiting for approval' : states[b.state], b.reply].filter(Boolean).join(': '),
        b.note,
      ];
      const add = (swap) => async () => {
        const whole = await full(b);
        dialog.close();
        await put(whole, swap);
      };
      const item = row(about.filter(Boolean).join('\n'), button('Add to my design', add(false)));
      if (swappable) item.append(button('Swap for what I picked', add(true)));
      if (b.mine && ['private', 'declined'].includes(b.state)) item.append(button('Offer to everyone', async () => {
        if (confirm(`Send "${b.name}" to the moderator? If it is approved, anyone can use it, with your display name on it.\n\nBy sending it you confirm that it is facts you looked up or measured, or your own work, with no copied pages, drawings or paragraphs from a manual.`)) await post(b, 'submit', { facts: 'yes' });
      }));
      if (b.mine) item.append(button('Update from what I picked', () => replace(b)));
      if (b.waiting) item.append(button('See the new version', async () => {
        const [was, now] = await Promise.all([full(b), api(`/api/blocks/${b.id}?next`).then((r) => r.json())]);
        alert([`The author says: ${now.change}`, ...inWords(was.data, compare(was.data, now.data))].join('\n'));
      }));
      if ((b.state === 'pending' || b.waiting) && page.isModerator()) item.append(
        button('Approve', () => post(b, 'approve')),
        button('Decline', async () => {
          const note = prompt('What should the author change?');
          if (note !== null) await post(b, 'decline', { note });
        }),
      );
      if (b.mine || (page.isModerator() && b.state === 'approved')) item.append(button(b.mine ? 'Delete' : 'Remove from list', async () => {
        if (!confirm(b.mine ? `Delete the block "${b.name}"? Harnesses that use it keep their copy.` : `Remove "${b.name}" from the list?`)) return;
        await api(`/api/blocks/${b.id}`, { method: 'DELETE' });
        await list();
      }));
      if (!b.mine && page.isModerator() && b.state === 'approved') item.append(button('Take down: copyright', async () => {
        const copyright = page.takedownReason(b.name);
        if (!copyright) return;
        await api(`/api/blocks/${b.id}`, { method: 'DELETE', body: JSON.stringify({ copyright }) });
        await list();
      }));
      if (/^https:\/\//.test(b.source)) {
        const source = make('a', b.sourceName || 'Source');
        source.href = b.source;
        source.target = '_blank';
        source.rel = 'noopener';
        item.append(source);
      }
      return item;
    });
    words.placeholder = 'Name, kind, vehicle or part number';
    show('Blocks', true, rows, 'No block matches. Try fewer words.');
  }

  // For ?block=<id> links.
  const start = async (id) => put(BUILT_IN.find((b) => b.id === id) || (await full({ id })), false);
  // Looks when another design is opened, and again now and then: a block can be corrected while someone works.
  let seen = null;
  let at = 0;
  setInterval(() => {
    if (document.hidden || app.tbhReady() !== true) return;
    const name = app.tbhName();
    if (name === seen && Date.now() - at < 15 * 60_000) return;
    [seen, at] = [name, Date.now()];
    look().catch(() => {});
  }, 3000);
  return { list, save, start };
}

;if (globalThis.pageFiles) pageFiles.seen["blocksview.js"] = "86274fb";
