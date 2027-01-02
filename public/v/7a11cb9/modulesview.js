// SPDX-License-Identifier: GPL-3.0-or-later
// Library > Modules in the editor: saving a selection or the whole harness as a module, and adding or swapping one in.
import { readEntry } from './tbh.js';
import { bring, compare, cutOut, inWords, joins, matches, regain, signalName, signalOf, toInsert, used, withFirmware, withPorts, withoutFirmware } from './blocks.js';
import { setupNewModule, waitsForSignIn } from './newmodule.js';
import { CHECKED, PUBLIC_OR_PRIVATE, aboutFields, askFor, count, facts, formOf, pageOf, standing, tags } from './modulekit.js';

const make = (tag, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text; // never innerHTML: names are other people's text
  if (className) node.className = className;
  return node;
};
const LISTS = ['connectors', 'wires', 'splices', 'freeEnds', 'cables'];

// `page`: what account.js shares: { api, app, ready, download, row, button, show, words, dialog, report, signedIn, searching }.
export function setupModules(page) {
  const { api, app, ready, download, row, button, show, words, dialog, report } = page;
  let last = null; // { id, name }: the module opened here last, and what the harness was called then
  const setOpened = (id) => (last = { id, name: app.tbhName() });
  const joining = document.querySelector('#join');

  const snapshot = () => {
    const { data } = app.tbhSnapshot();
    if (!data.length) throw new Error('The design could not be copied out of the app.');
    return new Uint8Array(data);
  };
  const design = async (bytes = snapshot()) =>
    Object.fromEntries(await Promise.all(LISTS.map(async (l) => [l, (await readEntry(bytes, `${l}.json`)) || []])));
  const picked = () => {
    const { connectors, splices, freeEnds } = JSON.parse(app.tbhSchematic()).picked;
    return { connectors, splices, freeEnds };
  };
  const edit = (change) => {
    const reply = JSON.parse(app.tbhEdit(JSON.stringify(change)) || '{}');
    if (reply.error) throw new Error(reply.error);
    return reply;
  };

  const full = async (id, revision) => {
    const m = await (await api(`/api/modules/${encodeURIComponent(id)}${revision ? `?revision=${revision}` : ''}`)).json();
    return { ...m, id };
  };

  // The change that brings a copy in the harness from module version `was` to `now`, each with the firmware it has picked.
  function bringTo(now2, { copy, firmware = '' }, was, now, next = firmware) {
    const picked = now.data.firmware?.some((f) => f.name === next) ? next : '';
    const [before, after] = [withFirmware(was.data, firmware), withFirmware(now.data, picked)];
    const difference = compare(before, after);
    return { difference, ...bring(now2, copy, before, { ...now, data: after, firmware: picked }, difference) };
  }
  // Another firmware picked for a module, in the panel of one of its connectors.
  addEventListener('pickfirmware', ({ detail: { block, firmware } }) => report(async () => {
    await ready();
    const was = await full(block.id, block.revision).catch(() => full(block.id));
    const { change, kept } = bringTo(await design(), block, was, was, firmware);
    edit({ op: 'updateBlock', ...change });
    if (kept.length) alert(`These pins have a name of your own, so they were left:\n${kept.join('\n')}`);
  })());

  // Saves what is picked, or the whole harness if nothing is (or `whole`), as a new module or a newer version of one.
  async function save(whole = false) {
    if (!page.signedIn()) throw new Error('Sign in first. Modules are saved to your account.');
    await ready();
    const opened = last?.name === app.tbhName() ? last.id : null; // null once another harness is open
    let chosen = picked();
    const bytes = snapshot();
    const now = await design(bytes);
    if (!now.connectors.length) throw new Error('There is nothing to save yet. Add a connector first.');
    const everything = Object.fromEntries(['connectors', 'splices', 'freeEnds'].map((l) => [l, now[l].map((x) => x.id)]));
    const { modules } = await (await api('/api/modules?from=mine')).json();
    const own = modules.filter((m) => !m.official);
    // The plug drawn last is still picked, and alone it is rarely all that was meant. So with several plugs they are listed.
    const all = now.connectors;
    const copies = new Set(all.filter((c) => c.block && chosen.connectors.includes(c.id)).map((c) => c.block.copy));
    const start = new Set(!chosen.connectors.length || (chosen.connectors.length === 1 && !now.wires.length && !copies.size) ? everything.connectors
      : all.filter((c) => chosen.connectors.includes(c.id) || copies.has(c.block?.copy)).map((c) => c.id));
    const plugs = !whole && all.length > 1 && all.length <= 60
      ? [['plugs', 'Plugs in this module', { check: all.map((c) => [c.id, c.label || 'No name', count(c.pins.length, 'pin'), start.has(c.id)]) }]] : [];
    // The one these parts came from, or this page was opened with.
    const marks = new Set(all.filter((c) => start.has(c.id)).map((c) => c.block?.id));
    const from = own.find((m) => marks.has(m.id)) || own.find((m) => m.id === opened);
    // Someone else's module, opened here and changed, is a fork: the credit stays, and it hears of later changes.
    const theirs = opened && !own.some((m) => m.id === opened) ? await full(opened).catch(() => null) : null;
    let target = '';
    if (plugs.length || own.length || theirs) {
      const answer = await askFor('Save as a module', plugs.length ? 'An ECU or other box with several plugs is one module. Tick all of its plugs.' : '', [...plugs, ...(!own.length && !theirs ? [] : [['target', 'Save it as', { value: from?.id || (theirs ? 'fork' : 'new'), required: true, options: [
        ...(theirs ? [['fork', `A fork of ${theirs.name}, by ${theirs.author}`]] : []), ['new', 'A new module'], ...own.map((m) => [m.id, `A newer version of ${m.name}`]),
      ] }]])], 'Next');
      if (!answer) return;
      target = !answer.target || answer.target === 'new' ? '' : answer.target;
      if (answer.plugs) chosen = { ...chosen, connectors: answer.plugs };
    }
    // Plugs alone are a box. A whole harness keeps its layout too.
    const box = !now.wires.length && !(target === 'fork' ? theirs : own.find((m) => m.id === target))?.harness;
    const some = !whole && chosen.connectors.length > 0 && (chosen.connectors.length < all.length || box);
    const data = withPorts(cutOut(now, some ? chosen : everything));
    const names = [...new Set(data.ports.map((p) => p.name))];
    const what = `${some ? 'What you picked' : 'The whole harness'}: ${count(data.connectors.length, 'plug')} and ${count(data.wires.length, 'wire')}.`;
    if (target === 'fork') {
      const answer = await askFor(`Fork "${theirs.name}"`, `Your copy, with credit to ${theirs.author}. It is marked modified if you changed its wiring.`,
        [['name', 'Name', { value: theirs.name, max: 100, required: true }], PUBLIC_OR_PRIVATE], 'Next');
      if (!answer) return;
      const { id } = await (await api(`/api/modules/${theirs.id}/fork`, { method: 'POST', body: JSON.stringify(answer) })).json();
      setOpened(id);
      const fork = await full(id);
      // The parts still say they came from the original, whose ids the fork has too.
      return renew(fork, some, now, data, bytes, theirs.id);
    }
    if (target) return renew(await full(target), some, now, data, bytes);
    const joinsAt = names.length ? `It joins other things at: ${names.slice(0, 12).join(', ')}${names.length > 12 ? ` and ${names.length - 12} more` : ''}.` : '';
    const about = await askFor('New module', [what, joinsAt].filter(Boolean),
      aboutFields({ name: some || /^Untitled/.test(app.tbhName()) ? '' : app.tbhName(), kind: some ? '' : 'harness' }), 'Save module');
    if (!about) return;
    const { id } = await (await api('/api/modules', { method: 'POST', body: formOf({ ...about, ...(some ? { data } : {}) }, some ? null : bytes) })).json();
    if (!some) setOpened(id);
    done(`Saved "${about.name}". It is ${about.visibility}.`, id);
  }

  async function renew(m, some, now, data, bytes, origin = m.id) {
    // Plugs that came from this module get back the ids they have in it, so a renamed plug is still the same plug.
    const mark = [...data.connectors, ...data.splices, ...data.freeEnds].find((x) => x.block?.id === origin)?.block;
    const was = mark && (origin === m.id && mark.revision === m.revision ? m : await full(origin, mark.revision).catch(() => null));
    const next = m.harness && !some ? data : withPorts(was ? withoutFirmware(regain(data, was.data, origin), was.data, mark.firmware) : data, m.data);
    const difference = inWords(m.data, compare(m.data, { ...next, firmware: m.data.firmware })); // which the server keeps
    const lines = document.createElement('ul');
    lines.className = 'differences';
    lines.append(...(difference.length ? difference : ['Nothing in its pins and wires']).slice(0, 60).map((t) => make('li', t)));
    const answer = await askFor(`Newer version of "${m.name}"`, ['This changes:', lines, m.visibility === 'public' ? 'Everyone who uses or forked it is told.' : ''].filter(Boolean),
      [['change', 'What changed, and why?', { rows: 3, max: 500, required: true }]], 'Save version');
    if (!answer) return origin === m.id ? undefined : done(`Forked as "${m.name}", without your changes.`, m.id);
    const file = m.harness && !some;
    const { revision, changed } = await (await api(`/api/modules/${m.id}`, { method: 'PUT', body: formOf({ ...answer, ...(file ? {} : { data: next }) }, file ? bytes : null) })).json();
    // The copy in this harness is the newest version now.
    if (mark && was) {
      const fresh = await full(m.id);
      const { change } = bringTo(await design(), mark, was, fresh);
      edit({ op: 'updateBlock', ...change });
    }
    done(`Saved version ${revision} of "${m.name}".${changed ? ' It differs from the original, so it is marked modified.' : ''}`, m.id);
  }
  function done(text, id, ...more) {
    const page2 = make('a', 'See its page');
    page2.href = pageOf(id);
    page2.target = '_blank';
    show('Saved as a module', false, [row(text, ...more, page2)], '');
  }

  // Puts a module in the open design, in place of what is picked if `swap`, then offers what it could join to.
  async function put(whole, swap) {
    let block = whole;
    // A box with several plugs: few people use all of them. One that is in the harness already can get the plugs it lacks.
    const all = whole.data.connectors;
    let plugs = null;
    let copy = crypto.randomUUID();
    let same = null;
    if (all.length > 1 && !whole.data.wires.length) {
      await ready();
      const here = (await design()).connectors.filter((c) => c.block?.id === whole.id && c.block.revision === whole.revision);
      const one = !swap && new Set(here.map((c) => c.block.copy)).size === 1;
      const have = new Set(one ? here.map((c) => c.block.item) : []);
      const lacks = have.size > 0 && have.size < all.length;
      const likely = (c, i) => (lacks ? !have.has(i) : !/pin header/.test(c.description) || all.every((x) => /pin header/.test(x.description)));
      // A small one goes in whole, without a question.
      const choose = lacks || all.length > 3 || !all.every(likely);
      const answer = choose && await askFor(`Which plugs of ${whole.name}?`, lacks ? `The one in your harness has ${here.map((c) => c.label).join(', ')}. Pick only what it lacks to add that to it.` : 'They go in as one module. Leave out the plugs you will not use; you can add them later.',
        [['plugs', 'Plugs', { check: all.map((c, i) => [i, c.label, ((what) => (/\d-pin/.test(what) ? what : [count(c.pins.length, 'pin'), what].filter(Boolean).join(', ')))(c.description.split('. ').at(-1)),
          likely(c, i)]) }]], 'Add');
      if (choose && !answer) return;
      if (choose) plugs = answer.plugs.map(Number);
      if (lacks && plugs.every((i) => !have.has(i))) [same] = here.map((c) => c.block);
      if (same) copy = same.copy;
    }
    if (same) block = { ...whole, firmware: same.firmware || '', data: withFirmware(whole.data, same.firmware || '') };
    else if (whole.data.firmware?.length) { // some pins only do something with later firmware
      const names = whole.data.firmware.map((f) => f.name);
      const answer = await askFor('Which firmware is on it?', 'Later firmware gives some pins a function they did not have. You can change this later in the panel of its connector.',
        [['firmware', 'Firmware', { required: true, value: '-', options: [['-', 'Baseline, or not sure'], ...names.map((n) => [`=${n}`, `${n} or later`])] }]], 'Add');
      if (!answer) return;
      const firmware = answer.firmware.slice(1);
      block = { ...whole, firmware, data: withFirmware(whole.data, firmware) };
    }
    await ready();
    let loose = [];
    if (swap) {
      const out = cutOut(await design(), picked());
      loose = out.ports;
      edit({ op: 'takeOut', ...Object.fromEntries(['connectors', 'splices', 'freeEnds'].map((l) => [l, out[l].map((x) => x.id)])) });
    }
    const many = (plugs || all).length > 6;
    if (many) { // a sheet of its own
      edit({ op: 'schematic.addSheet' });
      const sheets = JSON.parse(app.tbhSchematic());
      edit({ op: 'schematic.renameSheet', id: sheets.sheet ?? sheets.sheets.at(-1).id, text: block.name.slice(0, 60) });
    }
    const error = app.tbhAddConnectors(JSON.stringify(toInsert(block, copy, plugs)));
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

  // Newer versions of the modules this design uses.
  const chip = document.querySelector('#block-news');
  const news = document.querySelector('#news');
  let looking = false;
  async function look() {
    if (looking || app.tbhReady() !== true) return [];
    looking = true;
    try {
      const copies = used(await design()).filter((b) => /^[0-9a-f-]{36}$/.test(b.id));
      const ids = [...new Set(copies.map((b) => b.id))];
      const { modules } = ids.length ? await (await api(`/api/modules/versions?ids=${ids.join(',')}`)).json() : { modules: [] };
      const newest = new Map(modules.map((b) => [b.id, b.revision]));
      const old = copies.filter((b) => newest.get(b.id) > b.revision);
      chip.hidden = !old.length;
      chip.textContent = old.length === 1 ? 'A module has a newer version' : `${old.length} modules have newer versions`;
      chip.onclick = report(() => tell(old));
      return old;
    } finally {
      looking = false;
    }
  }
  async function tell(old) {
    const rows = await Promise.all(old.map(async (b) => {
      const [was, now] = await Promise.all([
        full(b.id, b.revision).catch(() => null), full(b.id),
      ]);
      const head = `${b.name}: you have version ${b.revision}, the newest is ${now.revision}.\nThe owner says: ${now.versions[0].change}`;
      if (!was) return row(`${head}\nYour version is too old to compare. Add the module again to get the new one.`);
      const { difference } = bringTo(await design(), b, was, now);
      return row([head, ...inWords(withFirmware(was.data, b.firmware), difference)].join('\n'), button('Update', async () => {
        await ready();
        const { change, kept } = bringTo(await design(), b, was, now);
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

  async function list() {
    page.searching(); // the search box now looks for modules
    const query = words.value.trim();
    // Nothing until someone looks for it, but one's own are close at hand.
    const { modules } = !query && !page.signedIn() ? { modules: [] } : await (await api(query ? `/api/modules?q=${encodeURIComponent(query)}` : '/api/modules?from=mine')).json();
    const swappable = !!picked().connectors.length;
    const rows = modules.map((m) => {
      const about = [m.name, `${facts(m)}. By ${m.mine && !m.official ? 'you' : m.author}, ${CHECKED[m.status].toLowerCase()}`, standing(m)];
      const add = (swap) => async () => {
        const whole = await full(m.id);
        dialog.close();
        await put(whole, swap);
      };
      const item = row(about.filter(Boolean).join('\n'), tags(m), button('Add to my design', add(false)));
      if (swappable) item.append(button('Swap for what I picked', add(true)));
      const more = make('a', 'Its page');
      more.href = pageOf(m.id);
      more.target = '_blank';
      item.append(more);
      return item;
    });
    words.placeholder = 'Name, kind, vehicle or part number';
    show('Modules', true, rows, query ? 'No module matches. Try fewer words, or create it.' : 'Type what you are looking for, such as Haltech, CAN gateway or power box.');
  }

  // For ?module=<id> links: a whole harness opens as it is, layout and all; anything else goes into the harness that is open.
  async function start(id) {
    const m = await full(id);
    if (!m.harness) await put(m, false);
    else if (!(await download(`/api/modules/${id}/file`, m.name.replace(/[\\/]/g, '-')))) return;
    setOpened(id);
  }
  // Looks when another design is opened, and again now and then: a module can be corrected while someone works.
  let seen = null;
  let at = 0;
  setInterval(() => {
    if (document.hidden || app.tbhReady() !== true) return;
    const name = app.tbhName();
    if (name === seen && Date.now() - at < 15 * 60_000) return;
    [seen, at] = [name, Date.now()];
    look().catch(() => {});
  }, 3000);
  const create = setupNewModule({ api, app, signedIn: page.signedIn, signInLinks: page.signInLinks, saved: (text, id) => done(text, id, button('Add to my design', async () => {
    dialog.close();
    await start(id);
  })) });
  return { list, save, start, create, waiting: waitsForSignIn };
}
