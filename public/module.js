// SPDX-License-Identifier: GPL-3.0-or-later
// A module's own page: what it is, its pins, its versions and forks, and what others say about it.
import { KINDS_OF_MODULE, compare, inWords } from './blocks.js';
import { drawFace, faceOf } from './faces.js';
import { colorName, paint } from './kit.js';
import { CHECKED, aboutFields, api, askFor, count, day, facts, forkIt, make, pageOf, post, standing, tags, votes, whoIs } from './modulekit.js';
import { harnessPicture } from './picture.js';
import { readDesign } from './tbh.js';

const place = document.getElementById('module');
const id = new URLSearchParams(location.search).get('id') || '';
let me = {};
let m = null;

const tell = (e) => alert(e.message);
const button = (text, run, more = {}) => make('button', text, { type: 'button', onclick: () => Promise.resolve().then(run).catch(tell), ...more });
const link = (text, href, className = 'button') => make('a', text, { href, className });
const list = (items, className) => {
  const ul = make('ul', '', className);
  ul.append(...items);
  return ul;
};
const entry = (...parts) => {
  const li = make('li');
  li.append(...parts.filter(Boolean));
  return li;
};
const path = (more = '') => `/api/modules/${id}${more}`;
const version = async (which, n) => (await (await api(`/api/modules/${which}?revision=${n}`)).json()).data;
const differences = (before, after) => {
  const lines = inWords(before, compare(before, after));
  return lines.length ? list(lines.map((t) => make('li', t)), 'differences') : make('p', 'Nothing that shows in its pins and wires.');
};
const sheet = (title, ...parts) => {
  const box = make('section', '', 'sheet');
  box.append(make('h2', title), ...parts.filter(Boolean));
  return box;
};
const again = async () => {
  m = await (await api(path())).json();
  await draw();
};

function pins(design) {
  return design.connectors.map((c) => {
    const box = make('details', '', { className: 'plug', open: design.connectors.length < 4 });
    const title = make('summary', [c.label || 'Connector', c.factoryCode].filter(Boolean).join(', '));
    title.append(make('small', ` ${[c.partNumber, count(c.pins.length, 'pin')].filter(Boolean).join(', ')}`));
    box.append(title);
    const fillIn = () => {
      box.ontoggle = null;
      const face = faceOf(c);
      if (face) {
        box.append(drawFace(face, c.pins.map((p) => ({ label: p.label, text: p.circuit, wires: p.wires.map((w) => ({ base: paint(w.base), stripe: paint(w.stripe) })) })), { name: c.label || 'Connector' }));
        box.append(make('p', 'Seen from the wire side.', { className: 'about' }));
      }
      const table = make('table');
      const body = make('tbody');
      for (const p of c.pins) {
        const row = make('tr');
        const does = make('td', p.circuit || '-');
        if (p.notes) does.append(make('small', p.notes));
        const wires = make('td', '', 'wire');
        for (const w of p.wires) {
          const line = make('div');
          const dot = make('span', '', 'dot');
          const [base, stripe] = [paint(w.base), paint(w.stripe)];
          if (base) dot.style.background = stripe ? `linear-gradient(135deg, ${base} 35%, ${stripe} 35% 65%, ${base} 65%)` : base;
          line.append(...(base ? [dot] : []), [colorName(w.base, w.stripe), w.size].filter(Boolean).join(', ') || 'Wire', make('small', `to ${w.to}`));
          wires.append(line);
        }
        row.append(make('th', p.label, { scope: 'row' }), does, ...(c.pins.some((x) => x.wires.length) ? [wires] : []));
        body.append(row);
      }
      table.append(body);
      box.append(table);
    };
    if (box.open) fillIn();
    else box.ontoggle = fillIn;
    return box;
  });
}

// What a fork's owner can do about the original: catch up, or suggest the difference.
async function forkNotice() {
  if (!m.mine || !m.fork_of) return null;
  const box = make('div', '', 'notice');
  const buttons = make('div', '', 'actions');
  if (m.behind) {
    const original = await (await api(`/api/modules/${m.fork_of}`)).json();
    const news = original.versions.filter((v) => v.revision > original.revision - m.behind);
    box.append(make('p', `${standing(m)}.`));
    if (news.some((v) => v.change)) box.append(list(news.filter((v) => v.change).map((v) => make('li', `Version ${v.revision}: ${v.change}`)), 'differences'));
    const shown = make('details');
    shown.append(make('summary', 'What changed in the original'), differences(await version(id, 0), original.data));
    const sync = (take) => async () => {
      await post(path('/sync'), { take });
      await again();
    };
    box.append(shown);
    const lost = m.changed || JSON.stringify(m.data) !== JSON.stringify(await version(id, 0));
    buttons.append(button(lost ? "Take the original's version" : 'Update', async () => {
      if (lost && !confirm(`Your changes are replaced by "${original.name}" as it is now. Your version stays in the list of versions.`)) return;
      await sync('theirs')();
    }, { className: 'main' }));
    if (lost) buttons.append(button('Keep mine', sync('mine'), { title: 'Your version stays as it is and counts as up to date with the original' }));
    box.append(buttons);
    return box;
  }
  if (JSON.stringify(m.data) === JSON.stringify(await version(id, 0))) return null;
  box.append(make('p', m.changed ? 'You changed this fork, so it is marked modified. If the original has a mistake, its owner can take your fix.' : 'Your names or notes differ from the original. If they are better, its owner can take them.'));
  buttons.append(button('Suggest a fix', async () => {
    const answers = await askFor('Suggest a fix', [`This goes to ${m.fork_author}, who owns "${m.fork_name}". If they take it, the original becomes like your fork:`, differences(await version(id, 0), m.data)],
      [['note', 'What did you fix, and how do you know?', { rows: 3, max: 1000, required: true, hint: 'Pin 12 is the wake-up line. Measured on two cars.' }]], 'Send');
    if (!answers) return;
    await post(path('/suggest'), answers);
    alert(`Sent to ${m.fork_author}. You can see their answer on the original's page.`);
  }));
  box.append(buttons);
  return box;
}

async function suggestions() {
  if (!m.suggested.length) return null;
  const rows = await Promise.all(m.suggested.map(async (s) => {
    const words = { open: 'Waiting for an answer', accepted: 'Taken', declined: 'Not taken' }[s.state];
    const row = entry(make('strong', s.note), make('small', `${s.yours ? 'You' : s.author}, ${day(s.created)}. ${words}${s.reply ? `: ${s.reply}` : ''}`));
    if (s.state !== 'open') return row;
    const { data, outdated } = await (await api(path(`/suggestions/${s.id}`))).json();
    row.append(differences(m.data, data));
    if (!m.mine) return row;
    const buttons = make('div', '', 'actions');
    if (outdated) row.append(make('small', 'You changed the module after this was suggested, so it cannot be taken as it is. Decline it and ask for a newer one.'));
    else buttons.append(button('Take it', async () => {
      await post(path(`/suggestions/${s.id}/accept`));
      await again();
    }, { className: 'main' }));
    buttons.append(button('Decline', async () => {
      const reply = prompt('Why not? They see this.');
      if (reply === null) return;
      await post(path(`/suggestions/${s.id}/decline`), { reply });
      await again();
    }));
    row.append(buttons);
    return row;
  }));
  return sheet('Suggested fixes', list(rows, 'plain'));
}

async function comments() {
  const { comments: said, reports } = await (await api(path('/comments'))).json();
  const rows = said.map((c) => entry(make('span', c.text), make('small', `${c.author}, ${day(c.created)}${c.place ? `, about ${c.place}` : ''}`),
    c.removable && button('Delete', async () => {
      if (!confirm('Delete this comment?')) return;
      await api(`/api/comments/${c.id}`, { method: 'DELETE' });
      await again();
    }, { className: 'link' })));
  const form = make('form', '', 'comment-form');
  const field = (label, input) => {
    const l = make('label', label);
    l.append(input);
    return l;
  };
  form.append(field('Plug and pin (optional)', make('input', '', { name: 'place', maxLength: 60, placeholder: 'X60001 pin 12' })),
    field('Comment', make('textarea', '', { name: 'text', rows: 3, maxLength: 1000, required: true })), make('button', 'Add comment'));
  form.onsubmit = (event) => {
    event.preventDefault();
    post(path('/comments'), Object.fromEntries(new FormData(form))).then(again).catch(tell);
  };
  const parts = [rows.length ? list(rows, 'plain') : make('p', me.user ? 'None yet.' : 'None yet. Sign in to add one.', 'about'), me.user && form];
  if (!reports.length) return [sheet('Comments', ...parts)];
  return [sheet('Reports', list(reports.map((r) => entry(make('span', r))), 'plain'), button('Clear the reports', async () => {
    await post(path('/clear'));
    await again();
  })), sheet('Comments', ...parts)];
}

function actions() {
  const box = make('div', '', 'actions');
  const name = encodeURIComponent(m.name);
  box.append(make('a', m.harness ? 'Open in the editor' : 'Start a harness with it', { href: `edit.html?module=${id}`, className: 'button main' }));
  box.append(me.user ? button('Fork', () => forkIt(m)) : make('a', 'Sign in to fork it', { href: `/auth/${me.providers?.[0] || 'github'}`, className: 'button' }));
  box.append(link('Bench view', `bench.html?modules=${id}&name=${name}`));
  if (me.user && !m.mine) {
    const vote = (words, n, value) => {
      const b = button(`${words} (${n})`, async () => {
        await post(path('/vote'), { value: m.vote === value ? 0 : value });
        await again();
      });
      b.setAttribute('aria-pressed', m.vote === value);
      return b;
    };
    box.append(vote('Works for me', m.up, 1), vote('Found an error', m.down, -1));
  }
  if (m.mine && !m.official) {
    box.append(button('Edit details', async () => {
      const answers = await askFor('Edit details', m.fork_name ? 'Stock or modified is worked out from what you changed, so it is not asked for a fork.' : '', aboutFields(m, !!m.fork_name), 'Save');
      if (!answers) return;
      await post(path('/about'), answers, 'PUT');
      await again();
    }), button('Delete', async () => {
      if (!confirm(`Delete "${m.name}" for good? Harnesses that use it and forks of it keep their copies.`)) return;
      await api(path(), { method: 'DELETE' });
      location.href = './#modules';
    }));
  }
  return box;
}

async function draw() {
  document.title = `${m.name} - Loomwerks`;
  const head = make('header');
  const fork = make('p', standing(m));
  if (m.fork_of) fork.append('. ', link('See the original', pageOf(m.fork_of), ''));
  head.append(make('h1', m.name), tags(m), make('p', `By ${m.author}. ${facts(m)}.`), ...(m.fork_name ? [fork] : []), actions());

  const design = await readDesign(m.harness ? new Uint8Array(await (await api(path('/file'))).arrayBuffer()) : m.data);
  const main = make('div');
  if (m.notice) {
    const box = make('div', '', 'notice');
    box.append(make('p', `${m.notice}. See the Terms page if you think that is wrong.`));
    main.append(box);
  }
  const [notice, asked, talk] = await Promise.all([forkNotice(), suggestions(), comments()]);
  if (notice) main.append(notice);
  if (asked) main.append(asked);
  if (m.harness && design.layout.segments.length) main.append(harnessPicture(design));
  if (m.about) main.append(sheet('About', make('p', m.about, 'about-text')));
  main.append(sheet('Pins', ...pins(design)), ...talk);

  const side = make('aside');
  const dl = make('dl');
  const fact = (term, what) => dl.append(make('dt', term), what instanceof Node ? what : make('dd', what));
  fact('Kind', KINDS_OF_MODULE[m.kind]);
  if (m.fits) fact('Fits', m.fits);
  fact("Checked, in the owner's word", CHECKED[m.status]);
  if (m.source) {
    const from = make('dd');
    from.append(/^https:\/\//.test(m.source) ? make('a', new URL(m.source).hostname, { href: m.source, rel: 'noopener nofollow' }) : m.source);
    fact('Information from', from);
  }
  if (!me.user || m.mine) fact('Votes', votes(m));
  side.append(make('h2', 'Details'), dl);

  side.append(make('h2', 'Versions'), list(m.versions.map((v, i) => {
    const row = entry(make('strong', `Version ${v.revision}`), make('small', [day(v.updated), v.change].filter(Boolean).join('. ')));
    const before = m.versions[i + 1];
    if (before) {
      const see = button('What changed', async () => {
        const [was, now] = await Promise.all([version(id, before.revision), version(id, v.revision)]);
        see.replaceWith(differences(was, now));
      }, { className: 'link' });
      row.append(see);
    }
    return row;
  }), 'plain'));
  if (m.forked.length) side.append(make('h2', `Forks (${m.forks})`), list(m.forked.map((f) => entry(link(f.name, pageOf(f.id), ''), make('small', `${f.author}, ${f.origin}`))), 'plain'));
  if (m.mine && !m.official) side.append(make('p', 'To change its pins or wires, open it in the editor, then choose Library, Save as a module.', 'about'));
  if (me.user && !m.mine) side.append(button('Report it', async () => {
    const reason = prompt(`Tell the moderator what is wrong with "${m.name}":`)?.trim();
    if (!reason) return;
    await post(path('/report'), { reason });
    alert('Reported. Thank you.');
  }));
  if (me.admin && !m.mine) {
    const remove = (text, question, key) => button(text, async () => {
      const words = prompt(question)?.trim();
      if (!words) return;
      await post(path('/remove'), { [key]: words });
      location.href = './#modules';
    });
    const box = make('div', '', 'actions');
    box.append(remove('Make private', `Take "${m.name}" off the public list? It stays its owner's. Why? They see this.`, 'reason'),
      remove('Take down: copyright', `Take down "${m.name}" and count it against its owner? Use this for a copyright notice that holds up. Who sent it, and about what? The owner sees this.`, 'copyright'));
    side.append(box);
  }
  const columns = make('div', '', 'columns');
  columns.append(main, side);
  place.replaceChildren(head, columns);
}

(async () => {
  [me, m] = await Promise.all([whoIs(document.getElementById('who')), api(path()).then((r) => r.json())]);
  await draw();
})().catch((e) => {
  const back = link('See all modules', './#modules');
  place.replaceChildren(make('h1', 'Module not found'), make('p', e.status === 404 ? 'It is private, or it is gone.' : e.message), back);
  if (e.status !== 404) window.tellError?.(e, 'A module page');
});

;if (globalThis.pageFiles) pageFiles.seen["module.js"] = "c011a49";
