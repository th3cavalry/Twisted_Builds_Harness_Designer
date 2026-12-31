// SPDX-License-Identifier: GPL-3.0-or-later
// Gets a page going again when one of its files does not arrive: the site was updated a moment ago, or the connection
// dropped it. web/stamp.py puts this inside each published page. All scripts and styles of a version are in one folder, so an
// old copy can never be mixed with a new one.
window.pageFiles = { version: document.currentScript.dataset.version };
(() => {
  const WAITS = [1, 4, 10, 20]; // seconds before each try
  const url = new URL(location.href);
  if (url.searchParams.has('fresh')) { // added below, to get past copies that something on the way has kept
    url.searchParams.delete('fresh');
    history.replaceState(history.state, '', url);
  }
  // The page is of use without these, so nobody waits long for them. Blockers like to stop some.
  const most = (file) => (/^(report|theme)\.js/.test(file) ? 0 : /\.css/.test(file) ? 2 : WAITS.length);
  window.loadAgain = (file = 'a file') => {
    if (pageFiles.waiting) return;
    pageFiles.waiting = true;
    const minor = most(file) < WAITS.length;
    const key = minor ? 'loadTriesMinor' : 'loadTries'; // counted apart, so that small files do not use up the tries of large ones
    let tries = WAITS.length; // no storage: never reload over and over
    try {
      tries = Number(sessionStorage.getItem(key));
      if (tries < most(file)) sessionStorage.setItem(key, tries + 1);
    } catch {}
    const again = tries < most(file);
    if (!again) {
      const browser = navigator.userAgent.match(/(Edg|Firefox|CriOS|FxiOS|Chrome|Version)\/\d+/)?.[0] || 'other';
      fetch('/api/errors', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        message: `Did not load: ${file}`, stack: '', page: location.pathname.replace(/^\/|\.html$/g, '') || 'home', version: pageFiles.version, browser }) }).catch(() => {});
      if (minor) {
        pageFiles.waiting = false;
        return;
      }
    }
    const show = () => {
      const note = document.createElement('div');
      note.id = 'load-note';
      note.setAttribute('role', 'status');
      note.style.cssText = 'position:fixed;inset:0;z-index:99;padding:30vh 24px 0;text-align:center;font:18px/1.5 system-ui;background:Canvas;color:CanvasText';
      const add = (tag, text, more) => note.append(Object.assign(document.createElement(tag), { textContent: text }, more));
      if (again) add('p', tries ? `Still loading. Trying again (${tries + 1} of ${WAITS.length})...` : 'Loading...');
      else {
        add('p', 'Part of this page did not arrive. A VPN, ad blocker or weak signal can do that.');
        add('small', `Missing: ${file} (version ${pageFiles.version})`);
        add('p', '');
        const look = 'font:inherit;padding:10px 18px;margin:0 6px;cursor:pointer';
        add('button', 'Try again', { onclick: () => {
          try { sessionStorage.removeItem('loadTries'); } catch {}
          fresh();
        } });
        add('button', 'Open it anyway', { onclick: () => note.remove() });
        for (const b of note.querySelectorAll('button')) b.style.cssText = look;
      }
      document.body.append(note);
    };
    if (document.body) show();
    else addEventListener('DOMContentLoaded', show);
    if (again) setTimeout(fresh, WAITS[tries] * 1000);
  };
  function fresh() {
    const to = new URL(location.href);
    to.searchParams.set('fresh', Date.now().toString(36));
    location.replace(to);
  }
  addEventListener('error', (event) => {
    const { target } = event;
    if (!(target instanceof HTMLScriptElement || target instanceof HTMLLinkElement)) return;
    // Only our own files: Cloudflare or an extension may add others, which blockers rightly stop.
    const file = new URL(target.src || target.href, location.href);
    if (file.origin === location.origin && file.pathname.startsWith('/v/')) loadAgain(file.pathname.split('/').pop());
  }, true);
  addEventListener('load', () => {
    if (!pageFiles.waiting && !window.loadsMore) try { sessionStorage.removeItem('loadTries'); } catch {}
  });
})();
