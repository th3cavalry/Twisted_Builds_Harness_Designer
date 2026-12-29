// SPDX-License-Identifier: GPL-3.0-or-later
// For a minute after a publish the servers can mix old and new files. This notices and loads the page again.
// web/stamp.py puts it inside each published page and marks every script with the version it belongs to.
window.pageFiles = { version: document.currentScript.dataset.version, seen: {} };
window.loadAgain = () => {
  if (pageFiles.waiting) return;
  pageFiles.waiting = true;
  let tries = 9; // no storage: never reload over and over
  try {
    tries = Number(sessionStorage.getItem('loadTries'));
    sessionStorage.setItem('loadTries', tries + 1);
  } catch {}
  const again = tries < 6;
  const show = () => {
    const note = document.createElement('p');
    note.id = 'load-note';
    note.setAttribute('role', 'status');
    note.style.cssText = 'position:fixed;inset:0;z-index:99;margin:0;padding:30vh 20px 0;text-align:center;font:18px system-ui;background:Canvas;color:CanvasText';
    note.textContent = again ? 'The site is being updated. This page opens again in a few seconds.'
      : 'Part of this page did not load. Check your connection, wait a minute, then reload the page.';
    document.body.append(note);
  };
  if (document.body) show();
  else addEventListener('DOMContentLoaded', show);
  if (again) setTimeout(() => location.reload(), 6000);
};
window.filesMatch = () => Object.values(pageFiles.seen).every((v) => v === pageFiles.version);
addEventListener('error', (event) => {
  if (event.target instanceof HTMLScriptElement || event.target instanceof HTMLLinkElement) loadAgain();
}, true);
addEventListener('load', () => {
  if (!filesMatch()) loadAgain();
  if (!pageFiles.waiting && !window.loadsMore) try { sessionStorage.removeItem('loadTries'); } catch {}
});
