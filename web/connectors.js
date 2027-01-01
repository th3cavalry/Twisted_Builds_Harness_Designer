// SPDX-License-Identifier: GPL-3.0-or-later
// Factory connectors: finding one by vehicle, its page (?id=), and the form that shares or corrects one (?add, ?edit=).
import { DRIVES, FIRST_YEAR, KNOWN, MAKES, SAFETY, TRANSMISSIONS, checkedConnector, differences, fitText, lastYear, makeName } from './cars.js';
import { drawFace, faceOf, parseFace } from './faces.js';
import { COLORS, colorName, paint } from './kit.js';
import { fillList, api, askFor, count, day, make, post, whoIs } from './modulekit.js';
import { sharedConnector } from './shareplug.js';

const place = document.getElementById('module');
let me = {};
const tell = (e) => alert(e.message);
const button = (text, run, more = {}) => make('button', text, { type: 'button', onclick: () => Promise.resolve().then(run).catch(tell), ...more });
const link = (text, href, className = 'button') => make('a', text, { href, className });
const box = (tag, className, ...parts) => {
  const node = make(tag, '', className);
  node.append(...parts.flat().filter(Boolean));
  return node;
};
const list = (items) => box('ul', 'plain', items);
const sheet = (title, ...parts) => box('section', 'sheet', make('h2', title), ...parts);
const pageOf = (id) => `connectors.html?id=${id}`;
const signIn = (text) => link(text, `/auth/${me.providers?.[0] || 'github'}`);
const get = async (path) => (await api(path)).json();
const warning = () => box('div', 'notice danger', make('p', SAFETY));
const cars = (fits, most = 3) => fits.slice(0, most).map(fitText).join('; ') + (fits.length > most ? `, and ${fits.length - most} more` : '');
const votes = (c) => (c.up || c.down ? `Matches ${count(c.up, 'car')}, differs on ${c.down}` : 'Nobody has confirmed it yet');

// ---- finding ----
async function browse() {
  document.title = 'Factory connectors - Loomwerks';
  const { cars: known } = await get('/api/factory/cars');
  const ask = Object.fromEntries(new URLSearchParams(location.search));
  const pick = (name, label, options) => {
    const node = make('select', '', { name });
    node.setAttribute('aria-label', label);
    node.append(new Option(label, ''), ...options.map((o) => new Option(o, o)));
    if (options.includes(ask[name])) node.value = ask[name];
    return node;
  };
  const only = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  const form = make('form', '', 'narrow cars');
  const words = make('input', '', { type: 'search', name: 'q', placeholder: 'Headlight, X20008 or a part number', value: ask.q || '' });
  words.setAttribute('aria-label', 'Search factory connectors');
  const fields = {};
  const found = make('div');
  const make1 = (name, label, options) => {
    const node = pick(name, label, options);
    fields[name]?.replaceWith(node);
    return (fields[name] = node);
  };
  const models = () => only(known.filter((c) => c.make === fields.make.value).map((c) => c.model));
  const yearsOf = () => {
    const some = known.filter((c) => (!fields.make.value || c.make === fields.make.value) && (!fields.model.value || c.model === fields.model.value));
    if (!some.length) return [];
    const [first, last] = [Math.min(...some.map((c) => c.first)), Math.max(...some.map((c) => c.last))];
    return Array.from({ length: last - first + 1 }, (_, i) => String(last - i));
  };
  form.append(make1('make', 'Any make', only(known.map((c) => c.make))));
  form.append(make1('model', 'Any model', models()));
  form.append(make1('year', 'Any year', yearsOf()), make1('engine', 'Any engine', only([ask.engine])), make1('trans', 'Any transmission', only([ask.trans])), make1('drive', 'Any drive', DRIVES), words);
  if (me.user) {
    const mine = make('select', '', { name: 'from' });
    mine.setAttribute('aria-label', 'Whose');
    mine.append(new Option("Everyone's", ''), new Option('Mine', 'mine'));
    mine.value = ask.from === 'mine' ? 'mine' : '';
    form.append((fields.from = mine));
  }
  let latest = 0;
  const show = async () => {
    const mine = ++latest;
    const query = new URLSearchParams([...new FormData(form)].filter(([, v]) => v));
    history.replaceState(null, '', `connectors.html${query.size ? `?${query}` : ''}`);
    if (!query.size) return found.replaceChildren(make('p', known.length ? 'Pick a make, or type what you are looking for.' : 'Nothing here yet. Yours could be the first.', 'empty'));
    const { connectors } = await get(`/api/factory?${query}`);
    if (mine !== latest) return;
    // Engines and gearboxes to choose from are those of what was found.
    for (const [name, label] of [['engine', 'Any engine'], ['trans', 'Any transmission']]) {
      if (fields[name].value) continue;
      const some = only(connectors.flatMap((c) => c.fits.filter((f) => !fields.make.value || f.make === fields.make.value).map((f) => f[name])));
      fields[name].replaceChildren(new Option(label, ''), ...some.map((o) => new Option(o, o)));
      fields[name].hidden = !some.length;
    }
    fields.model.hidden = !fields.make.value;
    const cards = connectors.map((c) => {
      const open = box('a', { className: 'open', href: pageOf(c.id) }, make('strong', c.name), make('small', [c.code, count(c.pin_count, 'pin')].filter(Boolean).join(', ')), make('small', cars(c.fits, 2)),
        make('small', votes(c)), c.safety ? make('small', 'Airbag, seat belt or high voltage: read the warning', 'behind') : null, c.suggestions ? make('small', `${count(c.suggestions, 'correction')} to look at`, 'behind') : null,
        c.reports ? make('small', `Reported: ${c.reports}`, 'behind') : null, c.hidden ? make('small', 'Taken down', 'behind') : null);
      return box('li', 'module', open);
    });
    const list = make('ul', '', 'list');
    fillList(list, cards);
    found.replaceChildren(cards.length ? list : make('p', known.length ? 'Nothing matches. Take away a choice, or share the one you were looking for once you have read it off your car.' : 'Nothing here yet. Yours could be the first.', 'empty'));
  };
  form.onsubmit = (e) => e.preventDefault();
  form.onchange = ({ target }) => {
    if (target.name === 'make') make1('model', 'Any model', models());
    if (['make', 'model'].includes(target.name)) {
      const year = fields.year.value;
      make1('year', 'Any year', yearsOf());
      if ([...fields.year.options].some((o) => o.value === year)) fields.year.value = year;
      fields.engine.value = fields.trans.value = '';
    }
    show().catch(tell);
  };
  let timer;
  words.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => show().catch(tell), 250);
  };
  place.replaceChildren(box('header', '', make('h1', 'Factory connectors'), make('p', 'The plugs vehicles come with: which pin does what, and the colors of the wires. Shared by people who looked at one.'),
    box('div', 'actions', me.user ? link('Share a connector', 'connectors.html?add', 'button main') : signIn('Sign in to share one'))), form, found);
  await show();
}

// ---- one connector ----
function pinTable(c) {
  const body = make('tbody');
  for (const p of c.pins) {
    const wire = make('td', '', 'wire');
    const [base, stripe] = [paint(p.base), paint(p.stripe)];
    if (base) {
      const dot = make('span', '', 'dot');
      dot.style.background = stripe ? `linear-gradient(135deg, ${base} 35%, ${stripe} 35% 65%, ${base} 65%)` : base;
      wire.append(dot);
    }
    wire.append([colorName(p.base, p.stripe), p.size].filter(Boolean).join(', '));
    body.append(box('tr', '', make('th', p.label, { scope: 'row' }), box('td', '', document.createTextNode(p.circuit || '-'), p.notes ? make('small', p.notes) : null), wire));
  }
  return box('table', '', body);
}

async function one(id) {
  const c = await get(`/api/factory/${id}`);
  const path = (more = '') => `/api/factory/${id}${more}`;
  const again = () => one(id);
  document.title = `${c.name} - Loomwerks`;
  const actions = box('div', 'actions', link('Add to a harness', `edit.html?connector=${id}`, 'button main'));
  if (me.user && !c.mine) {
    const vote = (words, n, value) => {
      const b = button(`${words} (${n})`, async () => {
        const on = c.vote !== value;
        if (on && value < 0) {
          const answer = await askFor('What is different on yours?', 'Others see this under the connector. If you know what is right, suggest a correction instead.', [['text', 'Your car and what differs', { rows: 3, max: 900, required: true, hint: '2015 with the V6: pin 4 is empty' }]], 'Send');
          if (!answer) return;
          await post(path('/comments'), { text: `Differs: ${answer.text}` });
        }
        await post(path('/vote'), { value: on ? value : 0 });
        await again();
      });
      b.setAttribute('aria-pressed', c.vote === value);
      return b;
    };
    actions.append(vote('Matches my car', c.up, 1), vote('Differs on mine', c.down, -1), link('Suggest a correction', `connectors.html?edit=${id}`));
  }
  if (!me.user) actions.append(signIn('Sign in to confirm or correct it'));
  if (c.mine) actions.append(link('Edit', `connectors.html?edit=${id}`), button('Delete', async () => {
    if (!confirm(`Delete "${c.name}" for good?`)) return;
    await api(path(), { method: 'DELETE' });
    location.href = 'connectors.html';
  }));
  const head = box('header', '', make('h1', c.name), make('p', [c.code, c.part, c.manufacturer, count(c.pins.length, 'pin'), c.gender !== 'none' && c.gender].filter(Boolean).join(', ')), actions);

  const main = make('div');
  if (c.notice) main.append(box('div', 'notice', make('p', `${c.notice}. See the Terms page if you think that is wrong.`)));
  if (c.safety) main.append(warning());
  if (c.ideas.length) main.append(sheet('Suggested corrections', list(c.ideas.map((i) => {
    const words = { open: 'Waiting for an answer', accepted: 'Taken', declined: 'Not taken' }[i.state];
    const row = box('li', '', i.note ? make('strong', i.note) : null, make('small', `${i.yours ? 'You' : i.author}, ${day(i.created)}. ${words}${i.reply ? `: ${i.reply}` : ''}`));
    if (i.state !== 'open') return row;
    row.append(box('ul', 'differences', differences(c, i.data).map((t) => make('li', t))));
    if (c.mine) row.append(box('div', 'actions', button('Take it', async () => {
      await post(path(`/ideas/${i.id}/accept`));
      await again();
    }, { className: 'main' }), button('Decline', async () => {
      const reply = prompt('Why not? They see this.');
      if (reply === null) return;
      await post(path(`/ideas/${i.id}/decline`), { reply });
      await again();
    })));
    return row;
  }))));
  const pins = sheet('Pins');
  const face = faceOf({ face: c.face, partNumber: c.part, pins: c.pins.map((p) => ({ label: p.label })) });
  // A picture known by the part number is only right if it has the same pins.
  const has = new Set(face ? parseFace(face.rows).cells.map((x) => x.label) : []);
  if (face && c.pins.every((p) => has.has(p.label))) pins.append(drawFace(face, c.pins.map((p) => ({ label: p.label, text: p.circuit, wires: p.base ? [{ base: paint(p.base), stripe: paint(p.stripe) }] : [] })), { name: c.name }), make('p', 'Seen from the wire side.', 'about'));
  pins.append(pinTable(c));
  main.append(pins);

  const { comments, reports } = await get(path('/comments'));
  const talk = sheet('Comments', reports.length ? list(reports.map((r) => make('li', `Reported: ${r}`))) : null, comments.length ? list(comments.map((k) => box('li', '', document.createTextNode(k.text), make('small', `${k.author}, ${day(k.created)}`), k.removable ? button('Delete', async () => {
    await api(`/api/comments/${k.id}`, { method: 'DELETE' });
    await again();
  }, { className: 'link' }) : null))) : make('p', 'None yet.', 'about'));
  if (me.user) {
    const text = make('textarea', '', { rows: 2, maxLength: 1000, required: true });
    const form = box('form', 'comment-form', box('label', '', document.createTextNode('Add a comment'), text), make('button', 'Send', { type: 'submit' }));
    form.onsubmit = (e) => {
      e.preventDefault();
      post(path('/comments'), { text: text.value }).then(again).catch(tell);
    };
    talk.append(form);
  }
  main.append(talk);

  const side = make('aside');
  side.append(make('h2', 'Found on'), list(c.fits.map((f) => make('li', fitText(f)))));
  const dl = make('dl');
  for (const [term, what] of [['How it is known', KNOWN[c.known]], ['Information from', c.source], ['Notes', c.notes], ['Shared by', `${c.author}, ${day(c.updated)}`], ['Votes', votes(c)]]) if (what) dl.append(make('dt', term), make('dd', what));
  side.append(make('h2', 'Details'), dl);
  if (me.user && !c.mine) side.append(button('Report it', async () => {
    const answer = await askFor('Report this connector', 'Wrong pins? "Differs on mine" or a correction helps others more. If it copies your own work, the Terms page says how to send a copyright notice.', [['why', 'What is the matter?', { required: true, options: ['Copied from a manual, more than facts', 'Dangerous as it is written', 'Has someone\'s private information', 'Spam or a joke'].map((w) => [w, w]) }], ['more', 'More (optional)', { rows: 2, max: 400 }]], 'Report');
    if (!answer) return;
    await post(path('/report'), { reason: [answer.why, answer.more].filter(Boolean).join(': ') });
    alert('Reported. Thank you.');
  }));
  if (me.admin && !c.mine) {
    const remove = (text, question, key) => button(text, async () => {
      const words = prompt(question)?.trim();
      if (!words) return;
      await post(path('/remove'), { [key]: words });
      await again();
    });
    side.append(box('div', 'actions', remove('Take down', 'Why? Whoever shared it sees this.', 'reason'), remove('Take down: copyright', 'This counts against whoever shared it. Use it for a notice that holds up. Who sent it, and about what?', 'copyright'),
      reports.length ? button('Reports dealt with', async () => {
        await post(path('/clear'));
        await again();
      }) : null));
  }
  place.replaceChildren(head, box('div', 'columns', main, side));
}

// ---- the form ----
// `was`: what is there, when correcting; `mine`: whether the changes go straight in.
function fill(was, start) {
  const mine = !was || was.mine;
  document.title = `${was ? 'Correct' : 'Share'} a connector - Loomwerks`;
  const c = was || { name: '', code: '', part: '', manufacturer: '', gender: 'none', notes: '', known: '', source: '', face: null, pins: [], fits: [], ...start };
  const field = (label, name, how = {}) => {
    const { options, hint, ...more } = how;
    const node = make(options ? 'select' : 'input', '', { name, placeholder: hint || '', ...more });
    if (options) node.append(...options.map(([v, t]) => new Option(t, v)));
    node.value = c[name] ?? '';
    return box('label', '', document.createTextNode(label), node);
  };
  const datalist = (id, values) => box('datalist', { id }, values.map((v) => new Option(v, v)));

  const fits = make('div', '', 'fits');
  const addFit = (f = {}) => {
    const cell = (label, key, more = {}) => {
      const node = make('input', '', { value: f[key] ?? '', ...more });
      if (more.from) node.setAttribute('list', more.from);
      node.dataset.key = key;
      return box('label', '', document.createTextNode(label), node);
    };
    const drive = make('select');
    drive.dataset.key = 'drive';
    drive.append(new Option('Any', ''), ...DRIVES.map((d) => new Option(d, d)));
    drive.value = f.drive || '';
    const years = { type: 'number', min: FIRST_YEAR, max: lastYear(), inputMode: 'numeric' };
    fits.append(box('fieldset', 'fit', cell('Make', 'make', { required: true, from: 'makes', maxLength: 40 }), cell('Model', 'model', { required: true, maxLength: 60 }), cell('First year', 'from', { ...years, required: true }), cell('Last year', 'to', { ...years, placeholder: 'Same' }),
      cell('Engine', 'engine', { maxLength: 40, placeholder: 'Any' }), cell('Transmission', 'trans', { maxLength: 40, placeholder: 'Any', from: 'gearboxes' }), box('label', '', document.createTextNode('Drive'), drive), cell('Market', 'market', { maxLength: 30, placeholder: 'Any, or US, EU' }),
      button('Remove this vehicle', ({ target } = {}) => target, { className: 'link', onclick: (e) => fits.children.length > 1 && e.target.closest('fieldset').remove() })));
  };
  (c.fits.length ? c.fits : [{}]).forEach(addFit);

  const colors = Object.entries(COLORS).map(([v, [t]]) => [v, t]);
  const pins = make('div', '', 'pins');
  const addPin = (p = {}) => {
    const cell = (key, label, more) => {
      const node = make('input', '', { value: p[key] ?? '', ...more });
      node.setAttribute('aria-label', label);
      node.dataset.key = key;
      return node;
    };
    const color = (key, label, none) => {
      const node = make('select');
      node.setAttribute('aria-label', label);
      node.dataset.key = key;
      node.append(new Option(none, ''), ...(p[key] && !COLORS[p[key].toUpperCase()] ? [new Option(p[key], p[key])] : []), ...colors.map(([v, t]) => new Option(t, v)));
      node.value = COLORS[p[key]?.toUpperCase()] ? p[key].toUpperCase() : p[key] || '';
      return node;
    };
    pins.append(box('div', 'pin', cell('label', 'Pin number', { required: true, maxLength: 10, placeholder: 'Pin' }), cell('circuit', 'What it does', { maxLength: 80, placeholder: 'What it does' }), color('base', 'Wire color', 'Color'), color('stripe', 'Stripe', 'No stripe'),
      cell('size', 'Wire size', { maxLength: 20, placeholder: 'Size' }), cell('notes', 'Note', { maxLength: 120, placeholder: 'Note' }), make('button', 'Remove', { type: 'button', className: 'link', onclick: (e) => (e.target.closest('.pin').remove(), number()) })));
  };
  const many = make('input', '', { type: 'number', min: 1, max: 300, inputMode: 'numeric' });
  const number = () => (many.value = pins.children.length || '');
  c.pins.forEach(addPin);
  number();
  many.onchange = () => {
    const wanted = Math.min(300, Math.max(1, Number(many.value) || 1));
    while (pins.children.length < wanted) addPin({ label: String(pins.children.length + 1) });
    // Only empty ones go: a person removes the others.
    while (pins.children.length > wanted && [...pins.lastChild.querySelectorAll('[data-key]')].every((n) => n.dataset.key === 'label' || !n.value)) pins.lastChild.remove();
    number();
  };

  const agree = make('input', '', { type: 'checkbox', required: true });
  const error = make('p', '', 'wrong');
  error.setAttribute('role', 'alert');
  const read = () => {
    const rows = (parent) => [...parent.children].map((r) => Object.fromEntries([...r.querySelectorAll('[data-key]')].map((n) => [n.dataset.key, n.value])));
    return { ...Object.fromEntries([...form.elements].filter((n) => n.name).map((n) => [n.name, n.value])), face: c.face, fits: rows(fits), pins: rows(pins), safety: !!c.safety };
  };
  const form = box('form', 'share', datalist('makes', MAKES), datalist('gearboxes', TRANSMISSIONS),
    sheet('The connector', box('div', 'two', field('What it plugs into', 'name', { required: true, maxLength: 80, hint: 'Left headlight' }), field('Factory code (optional)', 'code', { maxLength: 40, hint: 'What the maker\'s diagrams call it' }), field('Part number (optional)', 'part', { maxLength: 60, hint: 'On the plug itself' }),
      field('Who makes the plug (optional)', 'manufacturer', { maxLength: 60 }), field('Contacts (optional)', 'gender', { options: [['none', 'Not said'], ['male', 'Male, pins'], ['female', 'Female, sockets']] }), field('Notes (optional)', 'notes', { maxLength: 300, hint: 'Gray, behind the bumper' }))),
    sheet('Vehicles it is on', make('p', 'Only those you know of. Leave engine, transmission or drive empty if it makes no difference.', 'about'), fits, button('Add another vehicle', () => {
      const last = fits.lastChild;
      addFit(last ? { make: last.querySelector('[data-key=make]').value, model: last.querySelector('[data-key=model]').value } : {});
    })),
    sheet('Pins', make('p', 'Tip: a connector that is drawn in a harness can be sent here from the editor, at the bottom of its panel.', 'about'), box('label', 'many', document.createTextNode('How many pins'), many), pins),
    sheet('Where it is from', box('div', 'two', field('How do you know?', 'known', { required: true, options: [['', 'Choose...'], ...Object.entries(KNOWN)] }), field('Source', 'source', { required: true, maxLength: 200, hint: 'My own 2016 car, or the name of the manual' })),
      box('label', 'agree', agree, make('span', 'These are facts in my own words: pins, colors, codes. No pictures, no copied sentences, and I am not copying a manual or a paid database in here piece by piece. Others may use and correct them.')),
      was && !mine ? box('label', '', document.createTextNode(`What did you correct, and how do you know? This goes to ${was.author}, who shared it.`), make('input', '', { name: 'why', required: true, maxLength: 300 })) : null,
      error, box('div', 'actions', make('button', was ? (mine ? 'Save' : 'Send the correction') : 'Share it', { type: 'submit', className: 'main' }), link('Cancel', was ? pageOf(was.id) : 'connectors.html'))));
  form.onsubmit = async (event) => {
    event.preventDefault();
    error.textContent = '';
    const body = { ...read(), agree: agree.checked };
    const { connector, error: wrong } = checkedConnector(body);
    if (wrong) return void (error.textContent = wrong);
    if (was && !differences(was, connector).length && was.known === connector.known && was.source === connector.source) return void (error.textContent = 'Nothing is different yet.');
    if (connector.safety && !confirm(`${SAFETY}\n\nIt will be shown with this warning. Go on?`)) return;
    const send = async (more = {}) => {
      const reply = await fetch(`/api/factory${was ? `/${was.id}` : ''}`, { method: was ? 'PUT' : 'POST', body: JSON.stringify({ ...body, ...more }) });
      const said = await reply.json().catch(() => ({}));
      if (reply.ok) {
        if (was && !mine) alert(`Sent to ${was.author}. Their answer will show on the connector's page.`);
        location.href = pageOf(was ? was.id : said.id);
      } else if (said.twin && !more.again) {
        if (confirm(`${said.error}\n\nOpen that one, to confirm or correct it? Cancel shares yours as well.`)) location.href = pageOf(said.twin);
        else await send({ again: true });
      } else error.textContent = said.error || `The server answered ${reply.status}.`;
    };
    await send().catch(() => (error.textContent = 'No connection. Try again in a moment.'));
  };
  place.replaceChildren(box('header', '', make('h1', was ? (mine ? 'Edit the connector' : 'Suggest a correction') : 'Share a factory connector'), make('p', was ? c.name : 'Read it off your own car if you can. Others look for it by make, model and year.')), form);
}

(async () => {
  me = await whoIs(document.getElementById('who'));
  const query = new URLSearchParams(location.search);
  const edit = query.get('edit');
  if (query.get('id')) return one(encodeURIComponent(query.get('id')));
  if (query.has('add') || edit) {
    if (!me.user) return void place.replaceChildren(make('h1', 'Sign in first'), make('p', 'What you share has your name on it, so that people can ask and you can correct it.'), signIn('Sign in'));
    return fill(edit ? await get(`/api/factory/${encodeURIComponent(edit)}`) : null, query.has('add') ? sharedConnector() : null);
  }
  return browse();
})().catch((e) => {
  place.replaceChildren(make('h1', 'That did not load'), make('p', e.status === 404 ? 'The connector is gone, or the link is wrong.' : e.message), link('See all connectors', 'connectors.html'));
  if (e.status !== 404) window.tellError?.(e, 'Factory connectors');
});
