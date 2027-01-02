// SPDX-License-Identifier: GPL-3.0-or-later
// The editor's menus, tools and tabs, drawn by the page from what the app says it has.
import { makeEngine } from './engine.js';
import { startInspector } from './inspector.js';
import { startLayout, TOOLS as LAYOUT_TOOLS } from './layout.js';
import { startParts } from './parts.js';
import { startPins } from './pins.js';
import { startSheet } from './sheet.js';
import { startSchematic, TOOLS as SCHEMATIC_TOOLS } from './schematic.js';
import { icon as mark, say, el } from './kit.js';
import { simple } from './start.js';
import { canLink, linked, openLinked, openRecent, saveLinked, saveToNew, setupLinked, unlink } from './linked.js';
import { facesToPrint } from './faces.js';

const $ = (id) => document.getElementById(id);
const make = (tag, text = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
// Pictures for tools the page knows by name; any other tool gets a plain one.
const ICONS = {
  Select: 'M5 3l13 8-6 1.5L9 19z', Wire: 'M4 18c8 0 8-12 16-12M2 18h2M20 6h2', Segment: 'M4 12h16M4 9v6M20 9v6',
  'Add Connector': 'M4 6h11v12H4zM15 9h5M15 12h5M15 15h5', 'Add Splice': 'M2 12h20M12 12l7-7M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
  'Add Flying Lead': 'M2 12h13M15 12l5-4M15 12l5 4M15 12h6', 'Add Eyelet': 'M2 12h9M16 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M16 11v2',
  Branch: 'M3 12h9l7-7M12 12l7 7', 'Branch point': 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 3v5M12 16v5M3 12h5M16 12h5', Label: 'M4 6h10l6 6-6 6H4zM8 12h.1',
  'Zip tie': 'M3 12h18M9 7v10M12 7v10M9 7V4h3v3', Note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8.5 8.5h7M8.5 12h4', 'Zoom to fit': 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  'Add Ground': 'M12 3v9M5 12h14M8 16h8M10.5 20h3', 'Zoom to Fit': 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', 'Add Branch Point': 'M3 12h9l7-7M12 12l7 7',
};
Object.assign(ICONS, {
  Connector: ICONS['Add Connector'], Splice: ICONS['Add Splice'], 'Flying lead': ICONS['Add Flying Lead'], Eyelet: ICONS['Add Eyelet'], Ground: ICONS['Add Ground'],
  'Tidy up': 'M4 5h6v5H4zM14 5h6v3h-6zM14 12h6v3h-6zM4 14h6v5H4zM10 7.5h4M10 16h2v-2.5h2',
  Fuse: 'M2 12h4M18 12h4M6 8h12v8H6zM9 12c1-3 4 3 6 0', Relay: 'M3 4h9v6H3zM3 10l9-6M4 18h4l8-5M16 18h5M7 11v4',
  Outline: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M11 4h2M11 20h2M4 11v2M20 11v2', Find: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20',
});
function icon(text) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[text] || 'M5 5h14v14H5z');
  svg.append(path);
  return svg;
}

export async function startShell(app) {
  window.tbhFaces = (connectors) => JSON.stringify(facesToPrint(JSON.parse(connectors))); // asked for when a PDF is made
  const font = await fetch('fonts/barlow-400.ttf').then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  app.tbhShell(new Uint8Array(font || 0), theme.isDark());
  addEventListener('themechange', () => app.tbhDark(theme.isDark()));
  // Qt only notices when the browser window changes, not when the page moves its parts around.
  new ResizeObserver(() => {
    visualViewport.dispatchEvent(new Event('resize'));
    setTimeout(() => app.tbhFit(), 30);
  }).observe($('screen'));
  // Null while the app is in the middle of something, such as opening a dialog.
  const state = (menus = false) => {
    const text = app.tbhState(menus);
    return typeof text === 'string' ? JSON.parse(text) : null;
  };
  // Typing goes back to the drawing after a press.
  const canvases = (node) => [...node.querySelectorAll('*')].flatMap((n) => (n.shadowRoot ? canvases(n.shadowRoot) : n.tagName === 'CANVAS' ? [n] : []));
  const typeInDrawing = () => board ? board.focus() : ($('screen').shadowRoot ? canvases($('screen').shadowRoot) : canvases($('screen')))[0]?.focus();
  const trouble = (work) => work().catch((e) => say(e.message, true));
  const press = (id, text) => {
    if (text === 'Save' && linked()) return trouble(saveLinked);
    if (board?.menu(text)) return;
    app.tbhPress(id);
    setTimeout(() => board?.update(), 90); // the View menu's switches
    typeInDrawing();
    setTimeout(show, 60);
  };

  function menuItems(items) {
    return items.flatMap((item) => {
      if (item.line) return [item.text ? make('h4', item.text) : make('hr')];
      // The app's own light and dark: the page decides, for all its parts.
      if (item.text === 'Theme') return [make('h4', item.text), ...Object.entries(theme.names).map(([id, name]) => {
        const b = make('button', name);
        b.setAttribute('aria-checked', theme.choice === id);
        b.onclick = () => theme.set(id);
        return b;
      })];
      if (item.items) return item.items.length ? [make('h4', item.text), ...menuItems(item.items)] : [];
      const b = make('button', item.text);
      b.disabled = !item.on;
      if (item.checked !== undefined) b.setAttribute('aria-checked', item.checked);
      if (item.keys) b.append(make('kbd', item.keys));
      b.onclick = () => press(item.id, item.text);
      return [b];
    });
  }
  // Not while a window of the app is open, such as the one that offers unsaved work when it starts: show() tries again.
  let menusDrawn = false;
  function drawMenus() {
    const now = state(true);
    if (!now) return;
    if (document.body.classList.contains('waiting')) {
      document.body.classList.remove('waiting');
      place(); // the panel takes its room now
      setTimeout(() => dispatchEvent(new Event('tbhchange'))); // what asked while that window was open got no answer
    }
    menusDrawn = true;
    $('menus').replaceChildren(...now.menus.map((menu, i) => {
      const box = make('details');
      box.className = 'menu';
      box.name = 'menu';
      const inside = make('div');
      box.append(make('summary', menu.text), inside);
      if (['Arrange', 'Window'].includes(menu.text)) box.classList.add('deep');
      // Read again each time: what is possible changes with the selection.
      const own = () => {
        if (menu.text === 'File') {
          const file = linked();
          const item = (text, run) => Object.assign(make('button', text), { onclick: () => trouble(run) });
          return [make('hr'), ...(canLink() ? [make('h4', file ? `Linked to ${file.name}` : 'File on this computer'), item('Open and keep linked...', openLinked),
            item(file ? 'Save to another file...' : 'Save and keep linked...', saveToNew), ...(file ? [item('Stop linking', async () => unlink())] : [])] : []),
            item('Export as JSON', async () => parts.json())];
        }
        if (menu.text !== 'View') return [];
        const plain = make('button', 'Simple view');
        plain.setAttribute('aria-checked', simple.on);
        plain.onclick = () => simple.set(!simple.on);
        const whole = make('button', 'Original Twisted Builds look');
        whole.onclick = () => setOriginal(true);
        return [make('hr'), ...(narrow ? [] : [whole]), plain, ...['Schematic', 'Layout'].map((name) => {
          const b = make('button', `Original ${name.toLowerCase()} view`);
          b.setAttribute('aria-checked', theirs.has(name));
          b.onclick = () => {
            theirs.has(name) ? theirs.delete(name) : theirs.add(name);
            show();
          };
          return b;
        })];
      };
      box.ontoggle = () => !box.open ? typeInDrawing() : inside.replaceChildren(...menuItems(state(true)?.menus[i].items || []), ...own());
      inside.onclick = () => (box.open = false);
      return box;
    }));
  }
  // Presses one of the app's menu actions by its name.
  function pressNamed(name) {
    const find = (items) => {
      for (const item of items) {
        if (item.items) {
          const inside = find(item.items);
          if (inside) return inside;
        } else if (item.text === name) return item;
      }
      return null;
    };
    const item = find(state(true)?.menus.map((m) => ({ items: m.items })) || []);
    if (item?.on) press(item.id, name);
  }

  const engine = makeEngine(app);
  let board = null; // our drawing that is showing, if any
  // The spreadsheet instead of a drawing, or beside the one that is showing (web/sheet.js).
  const kept = (key, value) => {
    try {
      return value === undefined ? localStorage.getItem(key) === 'yes' : localStorage.setItem(key, value ? 'yes' : 'no');
    } catch {
      return false; // no storage: it opens as usual
    }
  };
  let sheetOpen = kept('tbh-sheet');
  let beside = kept('tbh-sheet-beside');
  const theirs = new Set(); // the original's views that were asked for instead
  const redraw = { changed: () => ((last = ''), show()) };
  const boards = {
    Schematic: { view: startSchematic($('schematic'), engine, redraw), tools: SCHEMATIC_TOOLS },
    Layout: { view: startLayout($('layout'), engine, redraw), tools: LAYOUT_TOOLS },
  };
  const pins = startPins($('pins'), engine);
  const canBeside = () => innerWidth > 1100;
  const sheet = startSheet($('sheet'), engine, { name: () => app.tbhName(), excel: () => parts.excel(), beside(on) {
    beside = on;
    kept('tbh-sheet-beside', on);
    place();
  } });
  function openSheet(on) {
    sheetOpen = on;
    kept('tbh-sheet', on);
    if (on) partsOpen = false;
  }
  setupLinked(app);
  addEventListener('linkchange', () => show());
  addEventListener('openfile', ({ detail }) => (canLink() ? trouble(() => (detail ? openRecent(detail) : openLinked())) : pressNamed('Open...')));
  // Before the drawing and the app see it: they would save a copy.
  addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 's' || document.querySelector('dialog[open]') || !linked()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    document.activeElement?.blur?.(); // what is being typed counts
    trouble(saveLinked);
  }, true);
  addEventListener('opensheet', () => {
    openSheet(true);
    show();
  });
  let last = '';
  let lastSaid = 'Ready';
  let appSaid = '';
  let lastName;
  let narrow = innerWidth <= 760;
  let panel = !narrow; // the properties panel is out
  let partsOpen = false;
  let classic = false; // the app's own panel, for its rarer settings
  let original = false; // the original Twisted Builds window, whole
  const inspector = startInspector($('inspector'), engine, {
    press: pressNamed,
    editPins: (id) => pins.show(id),
    classic: () => setClassic(true),
    problems: drawProblems,
  });
  const parts = startParts($('parts'), engine, {
    press: pressNamed,
    name: () => app.tbhName(),
    tab(title) {
      partsOpen = false;
      app.tbhTab(state().tabs.indexOf(title));
      show();
    },
    problem(p) {
      partsOpen = false;
      goTo(p);
    },
    showWire(id) {
      partsOpen = false;
      app.tbhShowWire(id);
      show();
    },
  });
  // The original Twisted Builds window, whole, for those who know it or like it better. Not on a phone: it is laid out for a computer.
  const LOOK = 'look';
  const wantsOriginal = () => {
    try {
      return localStorage.getItem(LOOK) === 'original';
    } catch {
      return false;
    }
  };
  function setOriginal(on, remember = true) {
    if (on === original) return;
    if (state()?.busy !== false) return say('Close the window that is open in the editor first.', true);
    if (remember) try { localStorage.setItem(LOOK, on ? 'original' : 'ours'); } catch {}
    original = on;
    partsOpen = classic = false;
    if (pins.open) pins.close();
    app.tbhOriginal(on, theme.isDark());
    document.body.classList.toggle('original', on);
    $('our-look').hidden = !on;
    last = '';
    show();
    place();
    if (on) typeInDrawing();
  }
  $('our-look').onclick = () => setOriginal(false);
  addEventListener('showwire', ({ detail }) => {
    partsOpen = false;
    openSheet(false);
    app.tbhShowWire(detail);
    show();
  });
  function setClassic(on) {
    classic = on;
    app.tbhPanel('propertiesDock', on);
    place();
  }
  function place() {
    const sheets = sheetOpen && !partsOpen && !classic && !original;
    const both = sheets && beside && canBeside() && !!board;
    document.body.classList.toggle('beside', both);
    sheet.besides(both, canBeside());
    $('inspector').hidden = classic || original || !panel || partsOpen || sheets;
    $('parts').hidden || partsOpen || parts.show(false);
    if (partsOpen) parts.show(true);
    $('classic-done').hidden = !classic || partsOpen;
    $('properties').hidden = partsOpen || classic || original || sheets;
    $('properties').setAttribute('aria-pressed', panel);
    $('properties').querySelector('span').textContent = panel ? 'Close' : 'Properties';
    $('properties').setAttribute('aria-label', panel ? 'Hide properties' : 'Show properties');
    $('tools').hidden = partsOpen || original || (sheets && !both);
    for (const { view } of Object.values(boards)) if (view !== board || partsOpen || (sheets && !both)) view.show(false);
    if (!partsOpen && (!sheets || both)) board?.show(true);
    sheet.show(sheets);
  }
  $('more').onclick = () => $('more').setAttribute('aria-expanded', $('top').classList.toggle('all'));
  $('classic-done').onclick = () => setClassic(false);
  $('properties').append(mark('go'), el('span', {}, 'Properties'));
  $('properties').onclick = () => {
    panel = !panel;
    place();
  };
  addEventListener('resize', () => {
    if (sheetOpen) place();
    const now = innerWidth <= 760;
    if (now === narrow) return;
    narrow = now;
    if (now) setOriginal(false, false);
    else if (wantsOriginal()) setOriginal(true);
    panel = !now;
    place();
  });

  function goTo(p) {
    if (!document.body.classList.contains('beside')) openSheet(false);
    p.cable || p.pick ? engine.change({ op: 'select', ...(p.pick || { kind: 'cable', id: p.cable }) }) : app.tbhShowProblem(p.kind, p.id);
    show();
  }
  function drawProblems(list) {
    $('problems').hidden = !list.length || partsOpen || original || (sheetOpen && !document.body.classList.contains('beside'));
    $('problems').replaceChildren(mark('warn'), `${list.length} to check`);
    $('problems').onclick = () => ($('problem-list').hidden = !$('problem-list').hidden);
    if (!list.length) $('problem-list').hidden = true;
    $('problem-list').replaceChildren(el('ul', {}, list.map((p) => el('li', {}, el('button', { type: 'button', class: p.error ? 'error' : null, onclick: () => {
      $('problem-list').hidden = true;
      goTo(p);
    } }, p.text)))));
  }
  const [undo, redo] = ['undo', 'redo'].map((op) => el('button.quiet', { type: 'button', 'aria-label': op === 'undo' ? 'Undo' : 'Redo', onclick: () => engine.change({ op }) }, mark(op)));
  $('history').append(undo, redo);
  function follow() {
    const now = inspector.data();
    if (!now) return;
    for (const [button, can, text, keys] of [[undo, now.undo, `Undo ${now.undoText}`, 'Ctrl+Z'], [redo, now.redo, `Redo ${now.redoText}`, 'Ctrl+Y']]) {
      button.disabled = !can;
      button.title = can ? `${text} (${keys})` : button.getAttribute('aria-label');
    }
    if (pins.open) pins.update(now);
  }
  addEventListener('tbhchange', () => setTimeout(() => (follow(), show())));

  // While a window of the app is open it is on top, over our own drawing or parts list, and has the keys.
  // The app cannot answer then, so no answer means that one is open.
  let windowOpen = false;
  // The app draws its own window as soon as it is up. It stays hidden until ours covers it, or a window of the app needs an answer.
  let started = false;
  function reveal() {
    $('screen').classList.remove('starting');
    $('status').style.display = 'none';
  }
  function raise(on) {
    const root = canvases($('screen'))[0]?.getRootNode();
    const toTop = () => {
      const top = [...(root?.querySelectorAll('.qt-window.has-border') || [])].at(-1);
      (top && canvases(top)[0])?.focus();
    };
    if (on === windowOpen) {
      if (on && document.activeElement === document.body) toTop(); // a question on top of it has closed, and took the keys with it
      return;
    }
    if (on && !started) {
      if (!root?.querySelector('.qt-window.has-border')) return; // still busy starting
      reveal();
    }
    windowOpen = on;
    for (const node of [$('screen'), root?.host]) node?.classList.toggle('over', on && !!(board || partsOpen || !started));
    if (on) {
      toTop();
    } else if (!document.activeElement || $('screen').contains(document.activeElement) || document.activeElement === document.body) typeInDrawing();
  }
  function show() {
    const now = state();
    raise(!now || now.busy);
    if (!now) return;
    if (!menusDrawn) {
      drawMenus();
      follow();
    }
    // Their parts page has been replaced by ours.
    const bom = now.tabs.indexOf('BOM');
    if (now.tab === bom && bom > 0 && !original) {
      partsOpen = true;
      app.tbhTab(0);
      return show();
    }
    const name = app.tbhName();
    const tab = now.tabs[now.tab];
    board = theirs.has(tab) || classic || original ? null : boards[tab]?.view || null;
    if (name !== lastName) {
      for (const { view } of Object.values(boards)) view.reset();
      sheet.reset();
    }
    lastName = name;
    const text = JSON.stringify([!!board, board?.mode, now.tools, now.tabs, now.tab, name, window.tbhUnsaved, linked()?.name, partsOpen, sheetOpen]);
    if (now.status !== lastSaid) {
      lastSaid = now.status;
      const words = /^(Ready|\d+ .*selected.*|.*selected|Wire .*)?$/s.test(now.status) ? '' : now.status.replace('/tmp/web-files/', '');
      if (words || $('said').textContent === appSaid) say(words); // what the page says stays its full time
      appSaid = words;
    }
    if (text === last) return;
    last = text;
    $('project-name').textContent = name || 'Untitled harness';
    $('project-state').textContent = window.tbhUnsaved ? 'Unsaved changes' : linked() ? `Saved in ${linked().name}` : '';
    const pick = (title, on, run) => {
      const b = make('button', title);
      if (on) b.setAttribute('aria-current', 'page');
      b.onclick = () => {
        run();
        show();
      };
      return b;
    };
    const buttons = now.tabs.map((title, i) => i === bom ? pick('Build', partsOpen, () => (partsOpen = true)) : pick(title, !partsOpen && !sheetOpen && i === now.tab, () => {
      partsOpen = false;
      openSheet(false);
      app.tbhTab(i);
      typeInDrawing();
    }));
    buttons.splice(bom > 0 ? bom : buttons.length, 0, pick('Spreadsheet', !partsOpen && sheetOpen, () => openSheet(true)));
    $('tabs').replaceChildren(...buttons);
    place();
    if (!started) {
      started = true;
      requestAnimationFrame(() => requestAnimationFrame(reveal)); // once ours has been painted
    }
    const tools = board ? boards[tab].tools.filter((t) => !t.off).map((t) => ({ ...t, on: true, checked: t.line || ['fit', 'find', 'tidy'].includes(t.id) ? undefined : t.id === board.mode, run: () => (board.focus(), board.setMode(t.id)) })) : now.tools;
    $('tools').replaceChildren(...tools.filter((t, i, all) => !t.line || (i && i < all.length - 1)).map((tool) => {
      if (tool.line) return make('hr');
      const b = make('button');
      b.append(icon(tool.text), el('span', {}, tool.text.replace(/^Add /, '')));
      b.title = tool.keys ? `${tool.title || tool.text} (${tool.keys})` : tool.text;
      b.disabled = !tool.on;
      if (tool.checked !== undefined) b.setAttribute('aria-pressed', tool.checked);
      b.onclick = tool.run || (() => press(tool.id));
      return b;
    }));
    drawProblems(inspector.data()?.problems || []);
  }
  // The app's keys work from the panels too, and typing there stays there.
  document.addEventListener('keydown', (event) => {
    if ($('screen').contains(event.target) || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (!(event.ctrlKey || event.metaKey) && !/^F\d+$/.test(event.key)) return;
    const key = event.key.toLowerCase();
    if (/^[cvx]$/.test(key) && event.target.closest?.('#sheet, #pins')) return; // the tables have their own
    if (key === 's') document.querySelector('#account .main')?.click();
    else if ((key === 'z' || key === 'y') && !event.target.isBusy?.() && event.target.type !== 'search') engine.change({ op: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
    else if (!/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) {
      // Any other shortcut in the app's menus.
      const combo = [event.ctrlKey || event.metaKey ? 'Ctrl' : '', event.altKey ? 'Alt' : '', event.shiftKey ? 'Shift' : '', event.key.length === 1 ? event.key.toUpperCase() : event.key].filter(Boolean).join('+');
      const find = (items) => items.map((i) => (i.items ? find(i.items) : i.keys === combo && i.on ? i : null)).find(Boolean);
      const item = find(state(true)?.menus.map((m) => ({ items: m.items })) || []);
      if (!item) return;
      press(item.id, item.text);
    } else return;
    event.preventDefault();
  });
  // After a click (not a key press) on a panel's button, keys go to the drawing again.
  $('inspector').addEventListener('click', (event) => {
    if (event.detail && event.target.closest('button') && $('pins').hidden && !document.querySelector('dialog[open]')) setTimeout(typeInDrawing);
  });
  // The frames of the app's dialogs, in the page's colors.
  const frames = make('style', `.qt-window.has-border:not(.maximized) { border: 1px solid var(--line) !important; border-radius: 6px; overflow: hidden; }
    .title-bar, .qt-window.inactive .title-bar { background: var(--sheet) !important; color: var(--ink) !important; font: 600 16px Barlow !important; opacity: 1; }
    .title-bar .window-name { color: var(--ink) !important; font: 600 16px Barlow !important; }
    .title-bar img { filter: var(--mark); }
    :host(.over) .qt-window.has-title:not(.has-border) { visibility: hidden; }`);
  const root = canvases($('screen'))[0]?.getRootNode();
  if (root instanceof ShadowRoot) root.append(frames);
  // A press on the page closes a menu the app has open, as anywhere else.
  document.addEventListener('pointerdown', (event) => {
    if (!$('problem-list').contains(event.target) && !$('problems').contains(event.target)) $('problem-list').hidden = true;
    if (!$('screen').contains(event.target)) app.tbhDismiss();
  }, true);
  // Until that window is closed it has all the room: the panel would cover part of it.
  document.body.classList.add('waiting');
  drawMenus();
  follow();
  show();
  place();
  if (wantsOriginal() && !narrow) {
    // Its first window may still be asking about unsaved work.
    const wait = setInterval(() => state() && (clearInterval(wait), narrow || setOriginal(true)), 100);
  }
  setInterval(show, 400);
}
