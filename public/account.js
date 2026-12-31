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
  const sharing = document.querySelector('#share');
  const details = document.querySelector('#details');
  const submitting = document.querySelector('#submit');
  const factoryDetails = document.querySelector('#factory-details');
  const commenting = document.querySelector('#comment');
  const lists = await import('./pinlist.js');
  const { setupReader } = await import('./readpage.js');
  const { fromWireViz, isWholeHarness, toHarness } = await import('./wirelist.js');
  const { officeTables } = await import('./office.js');
  const pinDialog = document.querySelector('#pinlist');
  const pinForm = document.querySelector('#pinlist-form');
  const found = document.querySelector('#found');
  const preview = document.querySelector('#preview');
  const nextOdd = document.querySelector('#next-odd');
  const kinds = {
    shared: { title: 'Shared designs', hint: 'Vehicle, engine or words', empty: 'No shared designs match.', up: 'Upvote', down: 'Downvote' },
    factory: {
      title: 'Factory harnesses', hint: 'Make, model, chassis, engine or words', empty: 'No factory harnesses match.',
      up: 'Matches my car', down: 'Found an error',
    },
    blocks: { title: 'Blocks' },
    connectors: { title: 'Find a connector', hint: 'Part number, make, model, chassis, engine' },
  };
  let kind = 'shared'; // which public list is showing
  const checked = { verified: 'Verified and running', measured: 'Measured on the car', untested: 'Untested' };
  let signedIn = null;
  let admin = false;

  async function api(path, options) {
    const reply = await fetch(path, options);
    if (!reply.ok) {
      const body = await reply.json().catch(() => ({}));
      throw Object.assign(new Error(body.error || `The server answered ${reply.status}.`), { long: body.long, more: body.more });
    }
    return reply;
  }
  // Sends something others will see. The server names texts that are as long as a paragraph; the person says whose they are.
  async function publish(path, method, body) {
    const send = (more) => api(path, { method, body: JSON.stringify({ ...body, ...more }) });
    try {
      return await send();
    } catch (e) {
      if (!e.long) throw e;
      const list = [...e.long, ...(e.more ? [`and ${e.more} more`] : [])].join('\n');
      if (!confirm(`${e.message}\n\n${list}\n\nDid you write these yourself? Press OK only if you did. Otherwise cancel, and shorten them to the facts.`))
        throw new Error('Nothing was shared.');
      return send({ own: 'yes' });
    }
  }
  const report = (action) => () => action().catch((e) => alert(e.message));
  function button(text, action) {
    const b = document.createElement('button');
    b.textContent = text;
    b.onclick = report(action);
    return b;
  }

  // While one of the app's own menus or windows is open it cannot answer. A menu is closed for the person.
  async function ready() {
    app.tbhDismiss();
    for (let i = 0; i < 12; i++) {
      if (app.tbhReady() === true) return;
      await new Promise((done) => setTimeout(done, 80));
    }
    throw new Error('Close the window that is open in the editor first, then try again.');
  }

  async function save() {
    await ready();
    const copy = app.tbhSnapshot();
    if (!copy.data.length) throw new Error('The design could not be copied out of the app.');
    const name = (prompt('Save online as (an existing name is replaced):', copy.name || 'Untitled') || '').trim();
    if (!name) return;
    // File names cannot hold these, and the app turns the name into one when it opens it.
    if (/[\\/]/.test(name)) throw new Error('A name cannot contain / or \\.');
    const { designs } = await (await api('/api/designs')).json();
    if (designs.some((d) => d.name === name && d.shared) && !confirm(`"${name}" is public. Replace what others see?`))
      return;
    await api(`/api/designs?name=${encodeURIComponent(name)}`, { method: 'PUT', body: copy.data });
    app.tbhMarkSaved(name, copy.revision);
    alert(`Saved "${name}" online.`);
  }

  async function download(path, name) {
    const data = new Uint8Array(await (await api(path)).arrayBuffer());
    dialog.close();
    await ready();
    app.tbhOpen(name, data);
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
    commenting.hidden = true;
    list.replaceChildren(...rows);
    if (!rows.length) list.textContent = empty;
    if (!dialog.open) dialog.showModal();
  }

  // Fills in `form`, shows its dialog and sends the answers if the person goes ahead.
  function ask(box, form, values, send) {
    form.reset();
    for (const field of form.elements) if (field.name && field.type !== 'checkbox') field.value = values[field.name] || '';
    box.returnValue = '';
    box.onclose = report(async () => {
      if (box.returnValue !== 'send') return;
      await send(Object.fromEntries(new FormData(form)));
      await showDesigns();
    });
    box.showModal();
  }

  const askToShare = (design) =>
    ask(sharing, details, design, (body) => publish(`/api/designs/${design.id}/share`, 'PUT', body));

  const askToSubmit = (design, before) =>
    ask(submitting, factoryDetails, before || {}, async (body) => {
      await publish(`/api/designs/${design.id}/factory`, 'POST', body);
      alert('Sent. It is listed under Factory harnesses once the moderator approves it.');
    });

  // Pins, checklist and wire labels on a light page, for a phone.
  const bench = (list, id, name) => window.open(`bench.html?${list}=${id}&name=${encodeURIComponent(name)}`, '_blank', 'noopener');

  async function showHistory(design) {
    const { versions } = await (await api(`/api/designs/${design.id}/versions`)).json();
    const rows = versions.map((v) =>
      row(
        `Saved ${new Date(v.updated * 1000).toLocaleString()} (${Math.ceil(v.size / 1024)} KB)`,
        button('Open', () => download(`/api/designs/${design.id}/versions/${v.id}`, design.name)),
      ),
    );
    show(`Earlier saves: ${design.name}`, false, rows, 'No earlier saves yet. The last 10 are kept.');
    list.prepend(button('Back', showDesigns));
  }

  async function showDesigns() {
    const { designs } = await (await api('/api/designs')).json();
    const states = {
      pending: 'Factory template: waiting for approval',
      approved: 'Factory template: approved',
      declined: 'Factory template: not approved',
    };
    const rows = designs.map((d) => {
      const factory = d.factory && JSON.parse(d.factory);
      const lines = [`${d.name} (${d.shared ? 'public' : 'private'}, ${new Date(d.updated * 1000).toLocaleDateString()})`];
      if (design.takedown) lines.push(`Taken down after a copyright notice: ${design.takedown}. See the Terms page if that is wrong.`);
      if (factory) lines.push(states[factory.state] + (factory.note ? `. Moderator: ${factory.note}` : ''));
      return row(
        lines.join('\n'),
        button('Open', () => download(`/api/designs/${d.id}`, d.name)),
        button('Bench view', async () => bench('designs', d.id, d.name)),
        button('History', () => showHistory(d)),
        button(d.shared ? 'Edit sharing' : 'Share', async () => askToShare(d)),
        ...(d.shared
          ? [button('Make private', async () => {
              await api(`/api/designs/${d.id}/share`, { method: 'DELETE' });
              await showDesigns();
            })]
          : []),
        button(factory ? 'Resubmit as factory' : 'Submit as factory', async () => askToSubmit(d, factory)),
        button('Delete', async () => {
          if (!confirm(`Delete "${d.name}" from your online designs?`)) return;
          await api(`/api/designs/${d.id}`, { method: 'DELETE' });
          await showDesigns();
        }),
      );
    });
    show('My projects', false, rows, 'Nothing saved online yet.');
  }

  const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) });

  async function showComments(item) {
    const { comments, reports } = await (await api(`/api/${kind}/${item.id}/comments`)).json();
    const rows = [
      ...reports.map((reason) => row(`Report: ${reason}`)),
      ...comments.map((c) =>
        row(
          `${c.author}, ${new Date(c.created * 1000).toLocaleDateString()}${c.place ? `, about ${c.place}` : ''}\n${c.text}`,
          ...(c.removable
            ? [button('Delete', async () => {
                if (!confirm('Delete this comment?')) return;
                await api(`/api/comments/${c.id}`, { method: 'DELETE' });
                await showComments(item);
              })]
            : []),
        ),
      ),
    ];
    show(`Comments: ${item.name}`, false, rows, signedIn ? 'No comments yet.' : 'No comments yet. Sign in to add one.');
    list.prepend(button('Back', showLibrary));
    commenting.hidden = !signedIn;
    commenting.onsubmit = (event) => {
      event.preventDefault();
      report(async () => {
        await post(`/api/${kind}/${item.id}/comments`, Object.fromEntries(new FormData(commenting)));
        commenting.reset();
        await showComments(item);
      })();
    };
  }

  const takedownReason = (name) => prompt(`Take down "${name}" and count it against its author? Use this for a copyright notice that holds up. Who sent it, and about what? The author sees this.`)?.trim();

  async function showLibrary() {
    const { designs } = await (await api(`/api/${kind}?q=${encodeURIComponent(words.value)}`)).json();
    const labels = kinds[kind];
    const rows = designs.map((d) => {
      const path = `/api/${kind}/${d.id}`;
      const pending = d.state === 'pending';
      const act = (text, action, question) =>
        button(text, async () => {
          if (question && !confirm(question)) return;
          await post(`${path}/${action}`);
          await refresh();
          await showLibrary();
        });
      const vote = (text, count, value) => {
        const b = button(`${text} (${count})`, async () => {
          await post(`${path}/vote`, { value: d.vote === value ? 0 : value });
          await showLibrary();
        });
        b.disabled = !signedIn || !!d.mine;
        b.setAttribute('aria-pressed', d.vote === value);
        return b;
      };
      const lines = [
        pending ? 'WAITING FOR APPROVAL' : '',
        d.revision > 1 ? `${d.name} (revision ${d.revision})` : d.name,
        [d.vehicle, d.engine].filter(Boolean).join(', '),
        `${checked[d.status]} (author's word), by ${d.author}`,
        d.based_on ? `Based on "${d.based_on}" by ${d.based_on_author}` : '',
        d.description,
        d.reports ? `Reports: ${d.reports} (see Comments)` : '',
      ];
      const actions = [
        button('Open', () => download(path, d.name)),
        button('Bench view', async () => bench(kind, d.id, d.name)),
      ];
      if (pending) {
        actions.push(
          act('Approve', 'approve', `Approve "${d.name}" and list it for everyone?`),
          button('Decline', async () => {
            const note = prompt('What should the author change?');
            if (note === null) return;
            await post(`${path}/decline`, { note });
            await refresh();
            await showLibrary();
          }),
        );
        return row(lines.filter(Boolean).join('\n'), ...actions);
      }
      actions.push(
        vote(labels.up, d.up, 1),
        vote(labels.down, d.down, -1),
        button(`Comments (${d.comments})`, () => showComments(d)),
      );
      if (signedIn) {
        actions.push(
          button('Fork to my projects', async () => {
            const { name } = await (await post(`${path}/copy`)).json();
            alert(`Copied to My projects as "${name}".`);
          }),
        );
        if (!d.mine) {
          actions.push(
            button('Report', async () => {
              const reason = prompt(`Tell the moderator what is wrong with "${d.name}":`);
              if (!reason) return;
              await post(`${path}/report`, { reason });
              alert('Reported. Thank you.');
            }),
          );
        }
      }
      if (admin || (d.mine && kind === 'factory'))
        actions.push(act('Remove from list', 'remove', `Remove "${d.name}" from ${labels.title}?`));
      if (admin && !d.mine)
        actions.push(button('Take down: copyright', async () => {
          const copyright = takedownReason(d.name);
          if (!copyright) return;
          await post(`${path}/remove`, { copyright });
          await showLibrary();
        }));
      return row(lines.filter(Boolean).join('\n'), ...actions);
    });
    words.placeholder = labels.hint;
    show(labels.title, true, rows, labels.empty);
  }

  // Puts a connector (as lists.connectorJson() takes it) in the harness open in the app.
  function addToDesign(connector) {
    const error = app.tbhAddConnectors(lists.connectorJson(connector));
    if (error) throw new Error(error);
  }

  async function showConnectors() {
    const query = words.value.trim();
    const { connectors } = query
      ? await (await api(`/api/connectors?q=${encodeURIComponent(query)}`)).json()
      : { connectors: [] };
    const rows = connectors.map((c) => {
      const lines = [
        [c.label, c.code, c.part_number, c.manufacturer].filter(Boolean).join(', '),
        c.description,
        [c.vehicle, c.engine].filter(Boolean).join(', '),
        `From "${c.harness}" by ${c.author}. ${checked[c.status]} (author's word)`,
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
        button('Open whole harness', () => download(`/api/factory/${c.template}`, c.harness)),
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
    show(kinds.connectors.title, true, rows,
      query ? 'No connector in an approved factory harness matches.' : 'Searches the approved factory harnesses.');
  }

  const { setupBlocks } = await import('./blocksview.js');
  const blocks = setupBlocks({ api, publish, takedownReason, app, ready, row, button, show, words, dialog, report, signedIn: () => signedIn, isModerator: () => admin,
    searching: () => (kind = 'blocks') });

  const showList = () => ({ connectors: showConnectors, blocks: blocks.list }[kind] || showLibrary)();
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
      if (/\.tbh$/i.test(file.name)) throw new Error('That is a harness file. Use File > Open, or Place > Insert Assembly > Insert from File to add it to this design.');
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

  async function refresh() {
    // Without the server (a plain static copy of the site) the bar stays empty.
    const reply = await fetch('/api/me').catch(() => null);
    if (!reply || !reply.ok) return;
    const me = await reply.json();
    const { user, providers = [], admin: moderator, waiting: waitingFactory = 0, waitingBlocks = 0, problems = 0 } = me;
    // Not waited for: a harness that is open stays in view. Signing out instead draws the bar again.
    import('./agree.js').then(({ agreed }) => agreed(me)).then((yes) => yes || refresh());
    signedIn = user;
    admin = !!moderator;
    const waiting = waitingFactory + waitingBlocks;
    const queue = { factory: waitingFactory, blocks: waitingBlocks };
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
      button(kinds[which].title + (queue[which] ? ` (${queue[which]} waiting)` : ''), async () => {
        kind = which;
        words.value = '';
        await showList();
      }),
    );
    browse.push(button('Save what I picked as a block', () => blocks.save()));
    const add = button('Import', async () => ready().then(() => importPins()));
    if (!user) {
      const links = providers.map((p) => {
        const link = document.createElement('a');
        link.className = 'button main';
        link.href = `/auth/${p}`;
        link.textContent = `Sign in with ${names[p]}`;
        return link;
      });
      bar.replaceChildren(add, menu('Library', browse), ...links);
      return;
    }
    const saveButton = button('Save', save);
    saveButton.className = 'main';
    bar.replaceChildren(
      add,
      menu(`Library${waiting ? ` (${waiting})` : ''}`, [button('My projects', showDesigns), ...browse]),
      menu(problems ? `${user.name} (${problems})` : user.name, [
        ...(admin ? [button(`Errors and notices${problems ? ` (${problems})` : ''}`, async () => window.open('errors.html', '_blank', 'noopener'))] : []),
        button('Sign out', async () => {
          await api('/api/logout', { method: 'POST' });
          await refresh();
        }),
        button('Delete account', async () => {
          if (!confirm('Delete your account, every design saved online, your factory templates, votes and comments? This cannot be undone.')) return;
          await api('/api/account', { method: 'DELETE' });
          await refresh();
        }),
      ]),
      saveButton,
    );
  }

  // The choices on an empty harness (start.js).
  addEventListener('startwith', ({ detail }) => report(async () => {
    await ready();
    if (detail === 'import') return importPins();
    if (detail === 'blocks') {
      kind = 'blocks';
      words.value = '';
      return blocks.list();
    }
    if (detail === 'example') return download('example.tbh', 'Example harness');
    const { TEMPLATES } = await import('./templates.js');
    const template = TEMPLATES.find((t) => detail === `template ${t.id}`);
    if (!template) return;
    const { connectors, wires, splices, freeEnds, cables = [] } = template.make();
    addAll({ connectors, wires, splices, freeEnds, cables });
  })());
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
  // Links from the other pages: ?designs=<id>, ?factory=<id> or ?shared=<id> opens one, ?block=<id>
  // starts a harness with that block (?module= is its older name), ?import starts an import.
  const query = new URLSearchParams(location.search);
  // The app may be offering to recover unsaved work. That comes first, however long it takes to answer.
  if (['designs', 'factory', 'shared', 'block', 'module', 'import'].some((k) => query.has(k)))
    while (app.tbhReady() !== true) await new Promise((done) => setTimeout(done, 200));
  for (const list of ['designs', 'factory', 'shared'])
    if (query.get(list)) await download(`/api/${list}/${query.get(list)}`, query.get('name') || 'Harness').catch((e) => alert(e.message));
  const block = query.get('block') || query.get('module');
  if (block) report(() => blocks.start(block))();
  if (query.has('import')) importPins();
}

;if (globalThis.pageFiles) pageFiles.seen["account.js"] = "c216650";
