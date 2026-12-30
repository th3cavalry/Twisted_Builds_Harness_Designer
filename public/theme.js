// SPDX-License-Identifier: GPL-3.0-or-later
// Light, dark, or the same as the device. Loaded in <head>, so a page never flashes in the other one.
// Elements with [data-theme-menu] get the menu; the "themechange" event tells the editor's drawing area.
(() => {
  const device = matchMedia('(prefers-color-scheme: dark)');
  const names = { device: 'Match my device', light: 'Light', dark: 'Dark' };
  const read = () => {
    try {
      const kept = localStorage.getItem('theme');
      return names[kept] ? kept : 'device';
    } catch {
      return 'device';
    }
  };
  let choice = read();
  const isDark = () => (choice === 'device' ? device.matches : choice === 'dark');
  function apply() {
    document.documentElement.style.colorScheme = isDark() ? 'dark' : 'light';
    document.documentElement.style.setProperty('--mark', isDark() ? 'invert(1)' : 'none'); // black pictures
    for (const b of document.querySelectorAll('[data-theme]')) b.setAttribute('aria-checked', b.dataset.theme === choice);
    dispatchEvent(new Event('themechange'));
  }
  window.theme = {
    names,
    isDark,
    get choice() {
      return choice;
    },
    set(next) {
      choice = next;
      try {
        localStorage.setItem('theme', next);
      } catch {} // private window: lasts until the page closes
      apply();
    },
  };
  apply();
  device.addEventListener('change', apply);
  addEventListener('storage', (event) => {
    if (event.key !== 'theme') return;
    choice = read();
    apply();
  });
  document.addEventListener('DOMContentLoaded', () => {
    for (const place of document.querySelectorAll('[data-theme-menu]')) {
      const box = document.createElement('details');
      box.className = 'menu theme';
      box.name = 'menu';
      box.innerHTML = `<summary aria-label="Light or dark" title="Light or dark"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg></summary><div role="menu"></div>`;
      for (const [id, name] of Object.entries(names)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = name;
        b.dataset.theme = id;
        b.setAttribute('role', 'menuitemradio');
        b.onclick = () => {
          box.open = false;
          window.theme.set(id);
        };
        box.lastChild.append(b);
      }
      place.append(box);
    }
    apply();
  });
  // Menus close on a press outside them, and on Escape.
  document.addEventListener('pointerdown', (event) => {
    for (const box of document.querySelectorAll('.menu[open]')) if (!box.contains(event.target)) box.open = false;
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') for (const box of document.querySelectorAll('.menu[open]')) box.open = false;
  }, true);
})();

;if (globalThis.pageFiles) pageFiles.seen["theme.js"] = "8a8bfb6";
