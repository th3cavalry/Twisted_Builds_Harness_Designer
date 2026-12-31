// SPDX-License-Identifier: GPL-3.0-or-later
// The Build page: what is still open, everything to build from, what to buy, what to cut, and ticking wires off.
import { el, icon, wireBar, paint, colorName, confirmBox, say } from './kit.js';
import { hand } from './handoff.js';
import { showChanges } from './changesview.js';
import { shopLinks } from './suppliers.js';
import { readEntry } from './tbh.js';
import { sheetsOf, workbook } from './workbook.js';

export function startParts(box, engine, act) {
  let data = null;
  let tab = 'build';
  let filter = '';
  let hideDone = false;
  let bench = null;

  const cutIt = (id, on) => engine.change({ op: 'cut', id, on });
  const matches = (row) => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    const text = [row.circuit, row.name, row.endA, row.endB, row.gauge, row.type, row.cable, colorName(row.base, row.stripe)].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  };
  // Wire is bought by the foot or meter.
  const reel = (mm) => (data.units === 'in' ? `${Math.ceil(mm / 304.8).toLocaleString()} ft` : `${(Math.ceil(mm / 100) / 10).toLocaleString()} m`);
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const table = (heads, rows, empty) => (rows.length ? el('div.sheet', {}, el('table', {}, el('thead', {}, el('tr', {}, heads.map((h) => el(h.endsWith('#') ? 'th.number' : 'th', {}, h.replace('#', ''))))), el('tbody', {}, rows))) : el('p.nothing', {}, empty));
  const missing = (text) => el('span.missing', {}, icon('warn'), text);
  const wireCell = (w) => el('td.look', {}, wireBar(w.base, w.stripe), el('span', {}, colorName(w.base, w.stripe) || 'No color'));

  // How far along: the bar fills with the wires' own colors, longest first cut.
  function progress(cut) {
    const known = cut.reduce((sum, c) => sum + (c.mm || 1), 0) || 1;
    const bar = el('div.progress', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': cut.length, 'aria-valuenow': cut.filter((c) => c.done).length, 'aria-label': 'Wires cut' },
      cut.filter((c) => c.done).map((c) => {
        const piece = el('i');
        piece.style.width = `${((c.mm || 1) / known) * 100}%`;
        piece.style.background = paint(c.base) || '#8c8c8c';
        return piece;
      }));
    return bar;
  }

  // The bench page with this harness, as it is now.
  function openBench(part) {
    const token = Date.now();
    const page = window.open(`bench.html?now=${token}#${part}`, '_blank');
    const { data: bytes, name } = engine.app.tbhSnapshot();
    if (!bytes?.length) return page?.close(), say('The harness could not be copied out of the editor.', true);
    hand(token, { name: name || act.name() || 'Untitled harness', bytes: new Uint8Array(bytes) }).catch(() => say('This browser does not let pages share a harness. Save it and open Bench view from the home page.', true));
    if (!page) say('Your browser stopped the new tab. Allow pop-ups for this site and try again.', true);
  }
  // What to settle before cutting: [text, what fixes it].
  function openPoints() {
    const now = engine.selection() || { problems: [] };
    const points = now.problems.map((p) => [p.text, () => act.problem(p), p.error]);
    const say2 = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const noLength = data.cut.filter((c) => !c.length).length;
    const noSize = data.cut.filter((c) => !/\d/.test(c.gauge || '')).length;
    const noPart = data.parts.filter((p) => !p.part).length;
    const noSleeve = data.sleeving.filter((s) => !s.ok).length;
    if (noSize) points.push([say2(noSize, 'wire has no size yet', 'wires have no size yet'), () => show2('cut')]);
    if (noLength && !now.problems.some((p) => /no lengths/.test(p.text))) points.push([say2(noLength, 'wire has no length yet. Give its branches a length in the Layout', 'wires have no length yet. Give the branches a length in the Layout'), () => act.tab('Layout')]);
    if (noPart) points.push([say2(noPart, 'line of parts has no part number', 'lines of parts have no part number'), () => show2('parts')]);
    if (noSleeve) points.push([say2(noSleeve, 'sleeving is not in the library', 'sleevings are not in the library'), () => show2('sleeving')]);
    return points;
  }
  const show2 = (id) => {
    tab = id;
    box.scrollTop = 0;
    draw(true);
  };
  let allPoints = false;

  const views = {
    build() {
      const points = openPoints();
      const few = allPoints ? points : points.slice(0, 6);
      const card = (title, text, picture, run, off) => el('button.card', { type: 'button', onclick: run, disabled: off }, icon(picture), el('span', {}, el('strong', {}, title), el('small', {}, text)));
      const none = !data.cut.length;
      return [el('h2', {}, 'Ready to build?'), none && !points.length ? el('p.lead', {}, 'Draw a harness first. What is missing for building it is listed here.')
        : points.length ? el('ul.points', {}, few.map(([text, fix, error]) => el('li', {}, el('button', { type: 'button', class: error ? 'error' : null, onclick: fix }, icon('warn'), el('span', {}, text), icon('go')))),
          points.length > few.length ? el('li', {}, el('button', { type: 'button', onclick: () => ((allPoints = true), draw(true)) }, el('span', {}, `Show all ${points.length}`))) : null)
          : el('p.fit.good', {}, icon('check'), 'Nothing is missing as far as this page can tell.'),
      points.length ? null : el('p.explain', {}, 'It checks lengths, sizes, parts and what looks swapped. It cannot know whether a pinout is right for your car.'),
      el('h2', {}, 'Build from'), el('div.cards', {},
        card('Cut the wires', 'One wire at a time, longest first, ticked off as you go', 'play', () => startBench(), none),
        card('Full-size board', 'The layout at true size, on taped pages or a roll', 'grow', () => openBench('board')),
        card('Wire labels', 'For heat shrink or a label printer', 'note', () => openBench('labels'), none),
        card('Pins and plugs', 'Each plug as it looks, with a checklist', 'connector', () => openBench('pins')),
        card('Continuity test', 'Where to put the two probes, wire by wire', 'check', () => openBench('test'), none),
        card('Excel file', 'Wire list, pins, cut list and parts. Change the wire list and import it again', 'file', saveExcel, none),
        card('JSON file', 'The whole harness and its wire list, for your own scripts and tools', 'file', () => saveJson().catch((e) => say(e.message, true)), none),
        card('What changed', 'Since an earlier save or file: wires to add, recut or take out, and what to buy', 'undo', () => showChanges(engine, { name: act.name() }).catch((e) => say(e.message, true)), none),
        card('Everything on paper', 'Layout, schematic, cut list and pinouts in one PDF', 'print', () => act.press('Export Build Package (PDF)...'))),
      el('p.explain', {}, 'The board, labels, plugs and test open in a new tab. For your phone, save the harness online and open Bench view there: your ticks follow you, and it opens there again without internet.')];
    },
    cut() {
      const cut = data.cut;
      if (!cut.length) return [el('p.nothing', {}, 'No wires to cut yet. Draw some on the schematic and they show up here.')];
      const done = cut.filter((c) => c.done).length;
      const longest = Math.max(...cut.map((c) => c.mm || 0), 1);
      const rows = cut.filter((c) => matches(c) && !(hideDone && c.done && !c.was));
      const search = el('input', { type: 'search', placeholder: 'Color, circuit, connector or size', 'aria-label': 'Filter the cut list', value: filter, 'data-key': 'filter' });
      search.oninput = () => {
        filter = search.value;
        draw();
      };
      const hide = el('input', { type: 'checkbox', role: 'switch' });
      hide.checked = hideDone;
      hide.onchange = () => {
        hideDone = hide.checked;
        draw();
      };
      return [el('div.cutbar', {}, el('div', {}, el('p', {}, el('strong', {}, `${done} of ${cut.length}`), ' wires cut'), progress(cut)),
        el('button.main', { type: 'button', onclick: () => startBench() }, icon('play'), done && done < cut.length ? 'Keep cutting' : 'Start cutting')),
      el('div.filters', {}, el('span.find', {}, icon('search'), search), el('label.switch', {}, el('span', {}, 'Hide cut wires'), hide),
        done ? el('button', { type: 'button', onclick: async () => (await confirmBox('Untick every wire on the cut list?', 'Untick all')) && engine.change({ op: 'clearCuts' }) }, 'Untick all') : null),
      rows.length ? el('ol.cutlist', {}, rows.map((c) => {
        const tick = el('input', { type: 'checkbox', 'aria-label': `Cut: ${c.circuit} ${c.name}`, 'data-key': c.id });
        tick.checked = Boolean(c.done);
        tick.onchange = () => cutIt(c.id, tick.checked);
        const bar = wireBar(c.base, c.stripe);
        bar.style.width = `${c.mm ? Math.max(9, Math.sqrt(c.mm / longest) * 100) : 9}%`;
        return el(c.done && !c.was ? 'li.done' : 'li', {}, el('label.tick', {}, tick),
          el('button', { type: 'button', title: 'Show on the schematic', onclick: () => act.showWire(c.id) },
            el('span.name', {}, el('strong', {}, c.name || c.circuit || 'Unnamed wire'), el('small', {}, [c.name ? c.circuit : '', c.gauge, c.type, c.cable].filter(Boolean).join(', '))),
            el('span.run', {}, bar, el('small', {}, `${c.endA} to ${c.endB}`))),
          el('span.amount', {}, c.length || missing(c.missing), c.was ? el('small.bad', {}, `Was cut at ${c.was}`) : c.manual ? el('small', {}, 'Set by hand') : null));
      })) : el('p.nothing', {}, hideDone && !filter ? 'Every wire is cut.' : 'No wire matches that.'),
      data.supplied.length ? [el('h2', {}, 'Comes with a pre-made part'), table(['Wire', 'Circuit', 'Runs', 'Part', 'Length#', 'Trim to#'], data.supplied.map((s) => el('tr', {}, wireCell(s), el('td', {}, s.name || s.circuit), el('td', {}, `${s.endA} to ${s.endB}`), el('td', {}, s.part), el('td.number', {}, s.length), el('td.number', {}, s.trim))))] : null,
      data.coverings.length ? [el('h2', {}, 'Splice coverings to cut'), table(['Splice', 'Covering', 'Part', 'Length#'], data.coverings.map((c) => el('tr', {}, el('td', {}, el('strong', {}, c.splice)), el('td', {}, c.kind), el('td', {}, c.ok ? c.part : missing('Nothing in the library fits')), el('td.number', {}, c.length))))] : null];
    },
    wires() {
      const most = Math.max(...data.wires.map((w) => w.mm), 1);
      return [table(['Wire', 'Size', 'Type', 'Pieces#', 'Length#', 'Buy, with waste#'], data.wires.map((w) => {
        const cell = wireCell(w);
        cell.firstChild.style.width = `${Math.max(14, (w.mm / most) * 100)}%`;
        return el('tr', {}, cell, el('td', {}, w.gauge), el('td', {}, w.type || el('span.soft', {}, 'Not chosen')), el('td.number', {}, w.pieces), el('td.number', {}, w.length, w.unknown ? el('small.bad', {}, `${plural(w.unknown, 'piece')} not measured`) : null), el('td.number', {}, el('strong', {}, reel(w.mm))));
      }), 'No wire yet.')];
    },
    parts() {
      const kinds = [...new Set(data.parts.map((p) => p.category))];
      return kinds.length ? kinds.map((kind) => [el('h2', {}, kind), table(['Part number', 'Description', 'Quantity#', 'Used at'], data.parts.filter((p) => p.category === kind).map((p) => el('tr', {}, el('td', {}, p.part ? [el('strong', {}, p.part), shopLinks(p.part)] : missing('No part number')),
        el('td', {}, p.description), el('td.number', {}, p.quantity), el('td.used', { title: p.used.join(', ') }, p.used.slice(0, 6).join(', '), p.used.length > 6 ? ` and ${p.used.length - 6} more` : ''))))]) : [el('p.nothing', {}, 'No parts yet. Give connectors part numbers and they are counted here.')];
    },
    sleeving: () => [table(['Sleeving', 'Size', 'Pieces#', 'Length#', 'Buy, with waste#', ''], data.sleeving.map((s) => el('tr', {}, el('td', {}, el('strong', {}, s.family)), el('td', {}, s.ok ? s.size : missing('Not in the library')), el('td.number', {}, s.pieces), el('td.number', {}, s.length), el('td.number', {}, el('strong', {}, s.buy)), el('td.soft', {}, s.note))),
      'No sleeving yet. Select a branch in the layout and pick one.')],
    cables: () => [table(['Cable', 'Part number', 'Pieces#', 'Length#', 'Buy, with waste#', 'Used at'], data.cables.map((c) => el('tr', {}, el('td', {}, c.kind), el('td', {}, c.part ? [el('strong', {}, c.part), shopLinks(c.part)] : missing('No part number')), el('td.number', {}, c.pieces),
      el('td.number', {}, c.length, c.unknown ? el('small.bad', {}, `${plural(c.unknown, 'piece')} not measured`) : null), el('td.number', {}, el('strong', {}, c.buy)), el('td', {}, c.used))), 'No bought cables.')],
    extras() {
      const field = (e, key, name, number) => {
        const input = el('input', { value: e[key], 'aria-label': name, 'data-key': `${e.id} ${key}`, inputmode: number ? 'decimal' : null });
        input.onchange = async () => {
          const value = number ? Number(input.value.replace(',', '.')) : input.value;
          if (number && !(value >= 0)) return draw(true);
          await engine.change({ op: 'set', kind: 'extra', ids: [e.id], set: { [key]: value } });
        };
        input.onkeydown = (event) => {
          if (event.key === 'Enter') input.blur();
        };
        return input;
      };
      return [el('p.lead', {}, 'Anything the drawing cannot count: tape, zip ties, solder, labels.'),
        table(['Item', 'Part number', 'Quantity#', 'Unit', 'Notes', ''], data.extras.map((e) => el('tr.edit', {}, el('td', {}, field(e, 'description', 'Item')), el('td', {}, field(e, 'partNumber', 'Part number'), shopLinks(e.partNumber)), el('td.number', {}, field(e, 'quantity', 'Quantity', true)),
          el('td', {}, field(e, 'unit', 'Unit')), el('td', {}, field(e, 'notes', 'Notes')), el('td', {}, el('button.quiet', { type: 'button', 'aria-label': `Remove ${e.description}`, title: 'Remove', onclick: () => engine.change({ op: 'removeExtra', id: e.id }) }, icon('bin'))))), 'Nothing added yet.'),
        el('button', { type: 'button', onclick: async () => {
          await engine.change({ op: 'addExtra', description: 'New item' });
          draw(true);
          const added = box.querySelector('tr.edit:last-child input');
          added?.focus();
          added?.select();
        } }, icon('plus'), 'Add an item')];
    },
  };

  // ---- cutting, one wire at a time ----
  function startBench(at) {
    const open = data.cut.filter((c) => !c.done || c.was);
    const start = at ?? (open[0] || data.cut[0]).id;
    if (!bench) {
      bench = { box: el('dialog.bench', { 'aria-label': 'Cut wires' }) };
      bench.box.onclose = () => {
        bench.box.remove();
        bench = null;
      };
      bench.box.onkeydown = (event) => {
        const go = { ArrowRight: () => bench.step(1), ArrowLeft: () => bench.step(-1) }[event.key];
        if (!go) return;
        event.preventDefault();
        go();
      };
      document.body.append(bench.box);
      bench.box.showModal();
    }
    bench.id = start;
    drawBench();
  }
  function drawBench() {
    const list = data.cut;
    const i = list.findIndex((c) => c.id === bench.id);
    if (i < 0) return bench.box.close();
    const c = list[i];
    const done = list.filter((x) => x.done && !x.was).length;
    bench.step = (by) => {
      bench.id = list[(i + by + list.length) % list.length].id;
      drawBench();
    };
    const next = async () => {
      if (!c.done || c.was) if (!(await cutIt(c.id, true))) return;
      data = engine.parts() || data;
      const left = [...data.cut.slice(i + 1), ...data.cut.slice(0, i)].find((x) => !x.done || x.was);
      if (left) bench.id = left.id;
      else {
        bench.box.close();
        return say('Every wire is cut.');
      }
      drawBench();
    };
    const big = wireBar(c.base, c.stripe);
    const button = el('button.main', { type: 'button', onclick: next }, icon('check'), c.done && !c.was ? 'Next wire' : 'Cut, next wire');
    bench.box.replaceChildren(el('header', {}, el('p', {}, el('strong', {}, `${done} of ${list.length}`), ' cut'), progress(list), el('button.quiet', { type: 'button', title: 'Stop', 'aria-label': 'Stop cutting', onclick: () => bench.box.close() }, icon('close'))),
      el('div.now', {}, el('p.color', {}, [colorName(c.base, c.stripe) || 'No color', c.gauge, c.type].filter(Boolean).join(', ')), big,
        el(c.length ? 'p.length' : 'p.length.none', {}, c.length || c.missing), c.was ? el('p.bad', {}, `This one was cut at ${c.was}. Its length has changed since.`) : null,
        el('div.ends', {}, el('p', {}, el('small', {}, 'From'), c.endA), el('p', {}, el('small', {}, 'To'), c.endB)),
        el('p.label', {}, el('small', {}, 'Label it'), [c.circuit, c.name].filter(Boolean).join('  ')), c.cable ? el('p.label', {}, el('small', {}, 'Cable'), c.cable) : null, c.notes.map((n) => el('p.note', {}, n))),
      el('footer', {}, el('button', { type: 'button', 'aria-label': 'Previous wire', onclick: () => bench.step(-1) }, icon('back')), button, el('button', { type: 'button', 'aria-label': 'Skip this wire', onclick: () => bench.step(1) }, 'Skip')));
    button.focus();
  }

  // ---- the page ----
  function draw(force = false) {
    if (box.hidden) return;
    const now = engine.parts();
    if (now) data = now;
    if (!data) return;
    if (bench) drawBench();
    const active = box.contains(document.activeElement) ? document.activeElement : null;
    const key = active?.dataset.key;
    if (!force && active?.matches?.('tr.edit input') && active.value !== active.defaultValue) return; // still typing
    const caret = key && active.type !== 'checkbox' && active.tagName === 'INPUT' ? [active.selectionStart, active.selectionEnd] : null;
    const scroll = box.scrollTop;
    const tabs = [['build', 'Overview', 0], ['cut', 'Cut list', data.cut.length], ['wires', 'Wire to buy', data.wires.length], ['parts', 'Parts', data.partCount], ['sleeving', 'Sleeving', data.sleeving.length], ['cables', 'Cables', data.cables.length], ['extras', 'Other items', data.extras.length]];
    box.replaceChildren(el('div.inside', {}, el('header', {}, el('div', {}, el('h1', {}, 'Build'),
      el('p', {}, data.cut.length ? `${plural(data.cut.length, 'wire')} to cut, ${reel(data.wires.reduce((sum, w) => sum + w.mm, 0))} of wire to buy, ${plural(data.partCount, 'part')}` : 'Fills itself in as you draw', data.flagged ? el('span.missing', {}, icon('warn'), `${plural(data.flagged, 'line needs', 'lines need')} a length or part number`) : null)),
    el('div.buttons', {}, el('button', { type: 'button', onclick: saveExcel }, icon('file'), 'Excel'), el('button', { type: 'button', onclick: saveCsv }, icon('file'), 'CSV'), el('button', { type: 'button', onclick: () => act.press('Export Cut List (PDF)...') }, icon('file'), 'PDF'), el('button', { type: 'button', onclick: () => act.press('Print Cut List...') }, icon('print'), 'Print'))),
    el('nav', { 'aria-label': 'Lists' }, tabs.map(([id, name, count]) => el('button', { type: 'button', 'aria-current': id === tab ? 'page' : null, 'data-key': `tab ${id}`, onclick: () => {
      tab = id;
      box.scrollTop = 0;
      draw(true);
    } }, name, count ? el('span', {}, count) : null))), el('div.view', {}, views[tab]())));
    box.scrollTop = scroll;
    if (key) {
      const again = box.querySelector(`[data-key="${CSS.escape(key)}"]`);
      again?.focus({ preventScroll: true });
      if (caret) again?.setSelectionRange(...caret);
    }
  }
  async function saveExcel() {
    const bytes = new Uint8Array(engine.app.tbhSnapshot().data || []);
    if (!bytes.length) return say('The harness could not be copied out of the editor.', true);
    const lists = Object.fromEntries(await Promise.all(['connectors', 'wires', 'splices', 'freeEnds'].map(async (l) => [l, (await readEntry(bytes, `${l}.json`)) || []])));
    give(workbook(sheetsOf(lists, data, data.units)), `${act.name() || 'harness'}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }
  async function saveJson() {
    const bytes = new Uint8Array(engine.app.tbhSnapshot().data || []);
    if (!bytes.length) return say('The harness could not be copied out of the editor.', true);
    const { toJson } = await import('./json.js');
    give(await toJson(bytes, act.name() || 'Harness', new Map(data.cut.filter((c) => c.mm).map((c) => [c.id, c.mm]))), `${act.name() || 'harness'}.json`, 'application/json');
  }
  const saveCsv = () => give(`\ufeff${data.csv}`, `${act.name() || 'harness'}-parts.csv`, 'text/csv');
  function give(content, name, type) {
    const link = el('a', { href: URL.createObjectURL(new Blob([content], { type })), download: name.replace(/\.tbh(?=[.-])/, '') });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 9000);
  }
  addEventListener('tbhchange', () => setTimeout(draw));
  return {
    excel() {
      data = engine.parts() || data;
      return saveExcel();
    },
    json() {
      data = engine.parts() || data;
      return saveJson();
    },
    show(on) {
      if (box.hidden === !on) return;
      box.hidden = !on;
      draw();
    },
  };
}
