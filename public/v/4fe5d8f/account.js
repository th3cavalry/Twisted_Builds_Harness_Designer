// SPDX-License-Identifier: GPL-3.0-or-later
// Sign-in and online saves. The app itself never talks to the network; this page does.
async function startAccount(app) {
  const bar = document.querySelector('#account');
  const dialog = document.querySelector('#designs');
  const list = document.querySelector('#list');
  const names = { google: 'Google', github: 'GitHub' };
  const title = document.querySelector('#title');
  const search = document.querySelector('#search');
  const words = document.querySelector('#words');
  const lists = await import('./pinlist.js');
  const { setupReader } = await import('./readpage.js');
  const { fromWireViz, isWholeHarness, toHarness } = await import('./wirelist.js');
  const { officeTables } = await import('./office.js');
  const { makeEngine, ready: whenReady } = await import('./engine.js');
  const { linked, openBytes, saveLinked } = await import('./linked.js');
  const ready = () => whenReady(app);
  const { showChanges } = await import('./changesview.js');
  const { forgetMine } = await import('./kept.js');
  const pinDialog = document.querySelector('#pinlist');
  const pinForm = document.querySelector('#pinlist-form');
  const found = document.querySelector('#found');
  const preview = document.querySelector('#preview');
  const nextOdd = document.querySelector('#next-odd');
  const kinds = {
    modules: { title: 'Modules' },
    connectors: { title: 'Find a connector', hint: 'Part number, name, vehicle or module' },
  };
  let kind = 'modules'; // which list is showing
  const checked = { maker: "From the maker's own pinout", verified: 'Verified and running', measured: 'Measured on the car', untested: 'Untested' };
  let signedIn = null;
  let admin = false;

  async function api(path, options) {
    const reply = await fetch(path, options);
    if (!reply.ok) {
      const body = await reply.json().catch(() => ({}));
      throw new Error(body.error || `The server answered ${reply.status}.`);
    }
    return reply;
  }
  const report = (action) => () => action().catch((e) => alert(e.message));
  function button(text, action) {
    const b = document.createElement('button');
    b.textContent = text;
    b.onclick = report(action);
    return b;
  }

  async function save() {
    await ready();
    const copy = app.tbhSnapshot();
    if (!copy.data.length) throw new Error('The design could not be copied out of the app.');
    const name = (prompt('Save online as (an existing name is replaced):', copy.name || 'Untitled') || '').trim();
    if (!name) return;
    // File names cannot hold these, and the app turns the name into one when it opens it.
    if (/[\\/]/.test(name)) throw new Error('A name cannot contain / or \\.');
    await api(`/api/designs?name=${encodeURIComponent(name)}`, { method: 'PUT', body: copy.data });
    if (!linked()) app.tbhMarkSaved(name, copy.revision); // else the file on this computer still has to be saved
    alert(`Saved "${name}" online.`);
  }

  async function download(path, name) {
    const data = new Uint8Array(await (await api(path)).arrayBuffer());
    dialog.close();
    return openBytes(name, data);
  }

  function row(text, ...buttons) {
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = text; // never innerHTML: names and descriptions are other people's text
    item.append(label, ...buttons);
    return item;
  }

  function show(heading, searching, rows, empty) {
    title.textContent = heading;
    search.hidden = !searching;
    document.querySelector('#new-module').hidden = heading !== 'Modules';
    list.replaceChildren(...rows);
    if (!rows.length) list.textContent = empty;
    if (!dialog.open) dialog.showModal();
  }

  // Pins, checklist and wire labels on a light page, for a phone.
  const bench = (list, id, name) => window.open(`bench.html?${list}=${id}&name=${encodeURIComponent(name)}`, '_blank', 'noopener');

  async function showHistory(design) {
    const { versions } = await (await api(`/api/designs/${design.id}/versions`)).json();
    const rows = versions.map((v) =>
      row(
        `Saved ${new Date(v.updated * 1000).toLocaleString()} (${Math.ceil(v.size / 1024)} KB)`,
        button('Open', () => download(`/api/designs/${design.id}/versions/${v.id}`, design.name)),
        button('What changed since', async () => {
          await ready();
          dialog.close();
          await showChanges(makeEngine(app), { name: design.name, from: v.id });
        }),
      ),
    );
    show(`Earlier saves: ${design.name}`, false, rows, 'No earlier saves yet. The last 10 are kept.');
    list.prepend(button('Back', showDesigns));
  }

  async function showDesigns() {
    const { designs } = await (await api('/api/designs')).json();
    const rows = designs.map((d) =>
      row(
        `${d.name} (${new Date(d.updated * 1000).toLocaleDateString()})`,
        button('Open', () => download(`/api/designs/${d.id}`, d.name)),
        button('Bench view', async () => bench('designs', d.id, d.name)),
        button('History', () => showHistory(d)),
        button('Make a module of it', async () => {
          if (await download(`/api/designs/${d.id}`, d.name)) await modules.save(true);
        }),
        button('Delete', async () => {
          if (!confirm(`Delete "${d.name}" from your online designs?`)) return;
          await api(`/api/designs/${d.id}`, { method: 'DELETE' });
          await showDesigns();
        }),
      ),
    );
    show('My projects', false, rows, 'Nothing saved online yet.');
  }

  // Puts a connector (as lists.connectorJson() takes it) in the harness open in the app.
  function addToDesign(connector) {
    const error = app.tbhAddConnectors(lists.connectorJson(connector));
    if (error) throw new Error(error);
  }

  // A factory connector (connectors.html). It is in the vehicle already, so it is not built or counted.
  async function addFactory(c) {
    await ready();
    const { SAFETY, fitText } = await import('./cars.js');
    const { colorName } = await import('./kit.js');
    if (c.safety && !confirm(`${SAFETY}\n\nAdd it to the drawing?`)) return;
    const wire = (p) => [colorName(p.base, p.stripe), p.size].filter(Boolean).join(', ');
    const error = app.tbhAddConnectors(JSON.stringify([{
      id: 'factory', label: c.name, factoryCode: c.code, partNumber: c.part, manufacturer: c.manufacturer, gender: c.gender, factory: true, description: c.fits.slice(0, 3).map(fitText).join('; '),
      ...(c.face && { face: c.face }), notes: [c.safety && SAFETY, c.notes, `From Loomwerks factory connectors, shared by ${c.author}. Check it against your vehicle.`].filter(Boolean).join('\n'),
      pins: c.pins.map((p, i) => ({ id: `factory-${i}`, label: p.label, circuitText: p.circuit, notes: [wire(p) && `Factory wire: ${wire(p)}`, p.notes].filter(Boolean).join('\n') })),
    }]));
    if (error) throw new Error(error);
  }

  async function showConnectors() {
    const query = words.value.trim();
    const { connectors, factory = [] } = query
      ? await (await api(`/api/connectors?q=${encodeURIComponent(query)}`)).json()
      : { connectors: [] };
    const { fitText } = await import('./cars.js');
    const plugs = factory.map((c) => {
      const item = row([`${[c.name, c.code, c.part].filter(Boolean).join(', ')}, factory connector, ${c.pins.length} pins`, c.fits.slice(0, 2).map(fitText).join('; ') + (c.fits.length > 2 ? `, and ${c.fits.length - 2} more` : '')].join('\n'),
        button('Add to my design', async () => {
          dialog.close();
          await addFactory(c);
        }));
      const page = document.createElement('a');
      page.textContent = 'Its page';
      page.href = `connectors.html?id=${c.id}`;
      page.target = '_blank';
      item.append(page);
      return item;
    });
    const rows = connectors.map((c) => {
      const lines = [
        [c.label, c.code, c.part_number, c.manufacturer].filter(Boolean).join(', '),
        c.description,
        c.fits,
        `From "${c.name}" by ${c.author}, ${c.origin}. ${checked[c.status]}`,
      ];
      const item = row(
        lines.filter(Boolean).join('\n'),
        button('Add to my design', async () => {
          dialog.close();
          addToDesign({
            label: c.label || 'J1', factoryCode: c.code, partNumber: c.part_number, manufacturer: c.manufacturer,
            description: c.description, gender: c.gender, pins: c.pins,
          });
        }),
        button('See the module', async () => window.open(`module.html?id=${c.module}`, '_blank', 'noopener')),
      );
      const more = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = `${c.pins.length} pin${c.pins.length === 1 ? '' : 's'}`;
      const pins = document.createElement('span');
      pins.textContent = c.pins
        .map((p) => `${p.label}: ${[p.circuit, p.wires, p.notes].filter(Boolean).join(', ') || '(nothing noted)'}`)
        .join('\n');
      more.append(summary, pins);
      item.append(more);
      return item;
    });
    words.placeholder = kinds.connectors.hint;
    show(kinds.connectors.title, true, [...plugs, ...rows],
      query ? 'No connector matches. Try fewer words.' : 'Searches the factory connectors and the plugs of every public module.');
  }

  const { setupModules } = await import('./modulesview.js');
  const modules = setupModules({ api, app, ready, download, row, button, show, words, dialog, report, signedIn: () => signedIn, signInLinks: (before) => signInLinks(waysIn, before), searching: () => (kind = 'modules') });

  // What was searched for and not found is likely the name of the new one.
  document.querySelector('#new-module').onclick = report(() => modules.create(list.querySelector('li') ? '' : words.value.trim()));

  const showList = () => ({ connectors: showConnectors, modules: modules.list })[kind]();
  search.onsubmit = (event) => {
    event.preventDefault();
    report(showList)();
  };

  const openReader = setupReader({ api, addToDesign, isModerator: () => admin });
  document.querySelector('#from-picture').onclick = (event) => {
    event.preventDefault();
    pinDialog.close();
    report(() => openReader())();
  };

  const fieldNames = { ignore: 'Leave out', pin: 'Pin', circuit: 'Circuit', color: 'Color', size: 'Size', notes: 'Notes',
    connector: 'Connector', toConnector: 'To connector', toPin: 'To pin', length: 'Length' };
  function importPins() {
    let table = { rows: [], header: -1, columns: [] };
    let pdf = null;
    let latest = 0; // reads can finish out of order
    let whole = null; // a whole harness, when that is what the table or file holds
    let lines = new Map(); // row of the table -> its line in the preview
    // The rows to look at, marked in the preview with the reason.
    function point(odd) {
      for (const line of lines.values()) line.classList.remove('odd'), line.removeAttribute('title');
      for (const { at, why } of odd) {
        const line = lines.get(at);
        if (!line) continue;
        line.classList.add('odd');
        line.title = [line.title, why].filter(Boolean).join('. ');
      }
      const marked = [...lines.values()].filter((l) => l.classList.contains('odd'));
      nextOdd.hidden = !marked.length;
      nextOdd.textContent = `Show the ${marked.length} marked row${marked.length === 1 ? '' : 's'}`;
      let at = -1;
      nextOdd.onclick = () => {
        at = (at + 1) % marked.length;
        marked[at].scrollIntoView({ block: 'nearest' });
        nextOdd.textContent = `${at + 1} of ${marked.length}: ${marked[at].title}`;
      };
    }
    let tables = []; // the sheets of an Excel file, or the tables of a Word file

    function tellHarness() {
      point(whole.odd || []);
      const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
      found.textContent = [
        `${count(whole.connectors.length, 'connector')} and ${count(whole.wires.length, 'wire')} found. Check them against your source.`,
        ...whole.warnings,
      ].join('\n');
    }
    // Names and part numbers are asked for only when there is a single connector to name.
    const single = (yes) => document.querySelectorAll('.one-connector').forEach((label) => (label.hidden = !yes));

    function tell(message) {
      whole = !message && table.rows.length && isWholeHarness(table.columns) ? toHarness(table.rows, table.header, table.columns) : null;
      single(!whole);
      if (whole) return tellHarness();
      const { pins, warnings, odd } = lists.toPins(table.rows, table.header, table.columns);
      point(message ? [] : odd);
      found.textContent = message || (table.rows.length
        ? [`${pins.length} pins found. Check them against your source.`, ...warnings].join('\n')
        : '');
    }
    function draw(rows, message) {
      table = { rows, ...lists.guessColumns(rows) };
      const before = table.header >= 0 && lists.rememberedColumns(rows[table.header]);
      if (before) table.columns = [...before];
      const grid = document.createElement('table');
      const heads = grid.insertRow();
      table.columns.forEach((field, i) => {
        const pick = document.createElement('select');
        pick.setAttribute('aria-label', `Column ${i + 1}`);
        for (const f of lists.FIELDS) pick.add(new Option(fieldNames[f], f, false, f === field));
        pick.onchange = () => {
          table.columns[i] = pick.value;
          if (table.header >= 0) lists.rememberColumns(rows[table.header], table.columns);
          tell();
        };
        heads.insertCell().append(pick);
      });
      lines = new Map();
      for (const [n, cells] of rows.slice(table.header + 1).entries()) {
        const line = grid.insertRow();
        lines.set(table.header + 1 + n, line);
        for (const cell of cells) line.insertCell().textContent = cell;
      }
      preview.replaceChildren(...(rows.length ? [grid] : []));
      tell(message);
    }
    const noText = 'No text on that page. If it is a scan or a drawing, use From a scan or picture.';
    async function read(source) {
      const mine = ++latest;
      const rows = await source();
      if (mine === latest) draw(rows, pdf && !rows.length ? noText : '');
    }
    const fields = pinForm.elements;
    const sheet = document.querySelector('#sheets');
    fields.sheet.onchange = () => draw(tables[fields.sheet.value].rows);
    const pages = document.querySelector('#pages');
    const readPages = () => read(() => lists.pdfRows(pdf, lists.pageNumbers(fields.pages.value, pdf.numPages)));

    pinForm.reset();
    pages.hidden = true;
    sheet.hidden = true;
    draw([]);
    fields.text.oninput = () => {
      pdf = null;
      pages.hidden = true;
      sheet.hidden = true;
      read(async () => lists.splitRows(fields.text.value));
    };
    fields.file.onchange = report(() => readFile(fields.file.files[0]));
    // A file dropped anywhere on the window.
    pinDialog.ondragover = (event) => {
      event.preventDefault();
      pinDialog.classList.add('dropping');
    };
    pinDialog.ondragleave = () => pinDialog.classList.remove('dropping');
    pinDialog.ondrop = (event) => {
      event.preventDefault();
      pinDialog.classList.remove('dropping');
      report(() => readFile(event.dataTransfer.files[0]))();
    };
    document.querySelector('#blank-sheet').onclick = (event) => {
      event.preventDefault();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([lists.BLANK_SHEET], { type: 'text/csv' }));
      link.download = 'wire list.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    };
    async function readFile(file) {
      if (!file) return;
      pages.hidden = true;
      sheet.hidden = true;
      draw([]);
      const data = new Uint8Array(await file.arrayBuffer());
      const starts = (...codes) => codes.every((c, i) => data[i] === c);
      if (/^image\/(jpe?g|png|webp|gif|bmp|avif|hei[cf])$/.test(file.type)) { // not CAD drawings, which are "images" too
        pinDialog.close();
        return openReader(file);
      }
      if (/\.tbh$/i.test(file.name)) {
        pinDialog.close();
        return void (await openBytes(file.name.replace(/\.tbh$/i, ''), data));
      }
      if (/\.json$/i.test(file.name)) {
        const { fromJson } = await import('./json.js');
        const harness = fromJson(new TextDecoder().decode(data));
        pinDialog.close();
        return void (await openBytes(harness.name, harness.bytes));
      }
      if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new Error('That is an old Excel or Word file. Save it as .xlsx, .docx or .csv and choose that.');
      if (/\.ya?ml$/i.test(file.name)) {
        const { load } = await import('./yaml/js-yaml.mjs');
        let data2;
        try {
          data2 = load(new TextDecoder().decode(data));
        } catch (e) {
          throw new Error(`That file could not be read: ${e.reason || e.message}`);
        }
        whole = fromWireViz(data2);
        single(false);
        return tellHarness();
      }
      if (starts(0x50, 0x4b)) {
        tables = await officeTables(data).catch(() => null);
        if (!tables) throw new Error('Only Excel (.xlsx) and Word (.docx) files of that kind can be read.');
        if (!tables.length) throw new Error('No tables in that file. If the table is a picture, use From a scan or picture.');
        fields.sheet.replaceChildren(...tables.map((t, i) => new Option(`${t.name} (${t.rows.length} rows)`, i)));
        sheet.hidden = tables.length < 2;
        return draw(tables[0].rows);
      }
      const isPdf = starts(0x25, 0x50, 0x44, 0x46);
      if (!isPdf && data.slice(0, 1000).includes(0)) throw new Error('That kind of file cannot be read. Export it as a PDF, picture, Excel or CSV file and choose that.');
      pdf = isPdf ? await lists.openPdf(data) : null;
      pages.hidden = !isPdf;
      if (isPdf) {
        pages.firstChild.textContent = `PDF pages (of ${pdf.numPages}, e.g. 2-4) `;
        await readPages();
      } else await read(async () => lists.splitRows(new TextDecoder().decode(data)));
    }
    fields.pages.onchange = report(readPages);
    pinForm.onsubmit = (event) => {
      if (event.submitter?.value !== 'add') return;
      event.preventDefault();
      report(async () => {
        if (whole) {
          if (whole.tooBig) throw new Error(whole.warnings.join('\n'));
          if (!whole.connectors.length) throw new Error('No connectors found. Check what each column is.');
          const { connectors, wires, splices, freeEnds } = whole;
          addAll({ connectors, wires, splices, freeEnds });
          pinDialog.close();
          return;
        }
        const { pins } = lists.toPins(table.rows, table.header, table.columns);
        if (!pins.length) throw new Error('No pins found. Mark one column as Pin.');
        if (pins.length > lists.MAX_PINS) throw new Error(`A connector can have at most ${lists.MAX_PINS} pins.`);
        addToDesign({ label: fields.label.value.trim() || 'J1', factoryCode: fields.factoryCode.value.trim(), partNumber: fields.partNumber.value.trim(), pins });
        pinDialog.close();
      })();
    };
    pinDialog.showModal();
  }

  async function keepForLater() {
    try {
      const id = app.tbhKeep();
      if (!id) return false;
      const keep = await import('./keepfiles.js');
      if (!(await keep.flush())) return false;
      keep.comeBackTo(id);
      return true;
    } catch {
      return false; // the browser warns about unsaved work, as it does for any other link
    }
  }

  // Each keeps the harness that is open. `before` runs first.
  const signInLinks = (providers, before = () => {}) => providers.map((p) => {
    const link = document.createElement('a');
    link.href = `/auth/${p}?from=edit`;
    // The harness that is open waits here and opens again on the way back.
    link.onclick = (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      before();
      keepForLater().then((kept) => {
        if (kept) window.tbhUnsaved = false; // no need for the browser to warn
        location.href = link.href;
      });
    };
    link.textContent = `Sign in with ${names[p]}`;
    return link;
  });

  async function refresh(tries = 0) {
    const reply = await fetch('/api/me').catch(() => null);
    if (!reply || !reply.ok) {
      // A weak signal or a busy server: what works without an account shows now, and signing in once the server answers.
      drawBar();
      // Without the server at all (a plain static copy of the site) it stays at that.
      if (reply?.status !== 404 && tries < 5) setTimeout(() => refresh(tries + 1), [2, 5, 15, 30, 60][tries] * 1000);
      return;
    }
    const me = await reply.json();
    const { user, providers = [], admin: moderator, reports = 0, suggestions = 0, problems = 0 } = me;
    // Not waited for: a harness that is open stays in view. Signing out instead draws the bar again.
    import('./agree.js').then(({ agreed }) => agreed(me)).then((yes) => yes || refresh());
    signedIn = user;
    waysIn = providers;
    admin = !!moderator;
    drawBar = () => showBar({ user, providers, reports, suggestions, problems });
    drawBar();
  }
  let waysIn = []; // the accounts people can sign in with
  let drawBar = () => showBar({ user: null, providers: [] }); // until the server has answered
  addEventListener('linkchange', () => drawBar());
  function showBar({ user, providers, reports = 0, suggestions = 0, problems = 0 }) {
    const waiting = reports + suggestions; // modules with a report (for the moderator) or a suggested fix
    const queue = { modules: waiting };
    // A button that opens a short list.
    const menu = (title, items) => {
      const box = document.createElement('details');
      box.className = 'menu';
      box.name = 'menu';
      const summary = document.createElement('summary');
      summary.textContent = title;
      const inside = document.createElement('div');
      inside.append(...items);
      inside.onclick = () => (box.open = false);
      box.append(summary, inside);
      return box;
    };
    const browse = Object.keys(kinds).map((which) =>
      button(kinds[which].title + (queue[which] ? ` (${queue[which]} to look at)` : ''), async () => {
        kind = which;
        words.value = '';
        await showList();
      }),
    );
    browse.push(button('Save as a module', () => modules.save()));
    const add = button('Import', async () => ready().then(() => importPins()));
    const toFile = linked();
    const saveButton = button('Save', toFile ? saveLinked : save);
    saveButton.className = 'main';
    if (toFile) saveButton.title = `Save to ${toFile.name}`;
    if (!user) {
      const links = signInLinks(providers);
      if (links.length === 1) links[0].className = toFile ? 'button' : 'button main';
      // Two ways in share one button, so the menus keep their room.
      const way = links.length > 1 ? [menu('Sign in', links)] : links;
      if (links.length > 1) way[0].classList.add('way-in');
      bar.replaceChildren(add, menu('Library', browse), ...way, ...(toFile ? [saveButton] : []));
      return;
    }
    bar.replaceChildren(
      add,
      menu(`Library${waiting ? ` (${waiting})` : ''}`, [button('My projects', showDesigns), ...(toFile ? [button('Save online too', save)] : []), ...browse]),
      menu(problems ? `${user.name} (${problems})` : user.name, [
        ...(admin ? [button(`Errors and notices${problems ? ` (${problems})` : ''}`, async () => window.open('errors.html', '_blank', 'noopener'))] : []),
        button('Sign out', async () => {
          await api('/api/logout', { method: 'POST' });
          await forgetMine();
          await refresh();
        }),
        button('Delete account', async () => {
          if (!confirm('Delete your account, every project, module and factory connector of yours, and your votes and comments? Forks that others made stay theirs. This cannot be undone.')) return;
          await api('/api/account', { method: 'DELETE' });
          await forgetMine();
          await refresh();
        }),
      ]),
      saveButton,
    );
  }

  // The choices on an empty harness (start.js).
  addEventListener('startwith', (event) => event.preventDefault());
  addEventListener('startwith', ({ detail }) => report(async () => {
    await ready();
    if (detail === 'import') return importPins();
    if (detail === 'modules') {
      kind = 'modules';
      words.value = '';
      return modules.list();
    }
    if (detail === 'example') return download('example.tbh', 'Example harness');
    const { TEMPLATES } = await import('./templates.js');
    const template = TEMPLATES.find((t) => detail === `template ${t.id}`);
    if (!template) return;
    const { connectors, wires, splices, freeEnds, cables = [] } = template.make();
    addAll({ connectors, wires, splices, freeEnds, cables });
  })());
  setTimeout(() => dispatchEvent(new Event('startready'))); // once the rest here is set up
  // Adds whole lists of a .tbh file. The first thing in a harness is tidied up; later ones leave what is there alone.
  function addAll(lists2) {
    const fresh = !Object.keys(JSON.parse(app.tbhSchematic())?.at || {}).length;
    const error = app.tbhAddConnectors(JSON.stringify(lists2));
    if (error) throw new Error(error);
    if (!fresh) return;
    app.tbhEdit(JSON.stringify({ op: 'schematic.tidy' }));
    app.tbhEdit(JSON.stringify({ op: 'schematic.select' }));
  }

  if (new URLSearchParams(location.search).get('signin') === 'failed') alert('Sign-in did not work. Please try again.');
  await refresh();
  // Links from the other pages: ?designs=<id> opens a project, ?module=<id> starts with that module, ?import an import.
  const query = new URLSearchParams(location.search);
  // The app may be offering to recover unsaved work. That comes first, however long it takes to answer.
  const unfinished = modules.waiting(); // a new module that waited for a sign-in
  if (unfinished || ['designs', 'module', 'import', 'new-module'].some((k) => query.has(k)))
    while (app.tbhReady() !== true) await new Promise((done) => setTimeout(done, 200));
  if (query.get('designs')) await download(`/api/designs/${encodeURIComponent(query.get('designs'))}`, query.get('name') || 'Harness').catch((e) => alert(e.message));
  if (query.get('connector')) report(async () => addFactory(await (await api(`/api/factory/${encodeURIComponent(query.get('connector'))}`)).json()))();
  if (query.get('module')) report(() => modules.start(query.get('module')))();
  if (query.get('view') === 'sheet') dispatchEvent(new Event('opensheet'));
  if (query.has('import')) importPins();
  if (query.has('new-module') || unfinished) modules.create();
}
