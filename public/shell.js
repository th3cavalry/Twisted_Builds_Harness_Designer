// SPDX-License-Identifier: GPL-3.0-or-later
// The editor's menus, tools and tabs, drawn by the page from what the app says it has.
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
  'Add Ground': 'M12 3v9M5 12h14M8 16h8M10.5 20h3', 'Zoom to Fit': 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', 'Add Branch Point': 'M3 12h9l7-7M12 12l7 7',
};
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
  const typeInDrawing = () => ($('screen').shadowRoot ? canvases($('screen').shadowRoot) : canvases($('screen')))[0]?.focus();
  const press = (id) => {
    app.tbhPress(id);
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
      b.onclick = () => press(item.id);
      return [b];
    });
  }
  function drawMenus() {
    $('menus').replaceChildren(...state(true).menus.map((menu, i) => {
      const box = make('details');
      box.className = 'menu';
      box.name = 'menu';
      const inside = make('div');
      box.append(make('summary', menu.text), inside);
      // Read again each time: what is possible changes with the selection.
      box.ontoggle = () => !box.open ? typeInDrawing() : inside.replaceChildren(...menuItems(state(true)?.menus[i].items || []));
      inside.onclick = () => (box.open = false);
      return box;
    }));
  }
  let last = '';
  function show() {
    const now = state();
    if (!now) return;
    const { name, saved } = { name: app.tbhName(), saved: !window.tbhUnsaved };
    const text = JSON.stringify([now, name, saved]);
    if (text === last) return;
    last = text;
    $('project-name').textContent = name || 'Untitled harness';
    $('project-state').textContent = saved ? '' : 'Unsaved changes';
    $('tabs').replaceChildren(...now.tabs.map((title, i) => {
      const b = make('button', title === 'BOM' ? 'Parts and cut list' : title);
      if (i === now.tab) b.setAttribute('aria-current', 'page');
      b.onclick = () => {
        app.tbhTab(i);
        typeInDrawing();
        show();
      };
      return b;
    }));
    const parts = now.tabs[now.tab] === 'BOM';
    $('tools').hidden = parts;
    $('tools').replaceChildren(...now.tools.map((tool) => {
      if (tool.line) return make('hr');
      const b = make('button');
      b.append(icon(tool.text), tool.text.replace(/^Add /, ''));
      b.title = tool.keys ? `${tool.text} (${tool.keys})` : tool.text;
      b.disabled = !tool.on;
      if (tool.checked !== undefined) b.setAttribute('aria-pressed', tool.checked);
      b.onclick = () => press(tool.id);
      return b;
    }));
    $('said').textContent = now.status === 'Ready' ? '' : now.status.replace('/tmp/web-files/', '');
    const count = /\d+/.exec(now.problemsDock.title)?.[0];
    $('problems').textContent = count ? `${count} to check` : 'No problems';
    $('problems').className = count ? 'some' : '';
    for (const [id, dock] of [['problems', 'problemsDock'], ['properties', 'propertiesDock']]) {
      $(id).setAttribute('aria-pressed', now[dock].shown);
      $(id).onclick = () => {
        app.tbhPanel(dock, !now[dock].shown);
        show();
      };
    }
  }
  // The frames of the app's dialogs, in the page's colors.
  const frames = make('style', `.qt-window.has-border:not(.maximized) { border: 1px solid var(--line) !important; border-radius: 6px; overflow: hidden; }
    .title-bar, .qt-window.inactive .title-bar { background: var(--sheet) !important; color: var(--ink) !important; font: 600 16px Barlow !important; opacity: 1; }
    .title-bar .window-name { color: var(--ink) !important; font: 600 16px Barlow !important; }
    .title-bar img { filter: var(--mark); }`);
  const root = canvases($('screen'))[0]?.getRootNode();
  if (root instanceof ShadowRoot) root.append(frames);
  // A press on the page closes a menu the app has open, as anywhere else.
  document.addEventListener('pointerdown', (event) => {
    if (!$('screen').contains(event.target)) app.tbhDismiss();
  }, true);
  drawMenus();
  show();
  setInterval(show, 400);
}

;if (globalThis.pageFiles) pageFiles.seen["shell.js"] = "8dd84d4";
