// SPDX-License-Identifier: GPL-3.0-or-later
// Keeps the app's data folder (parts library, assemblies, logo, recovery files) in this
// browser's IndexedDB. The app's file system is in memory and gone on a reload.

// QStandardPaths::AppDataLocation in the browser (src/app/Portable.cpp, dataLocation()).
const ROOT = '/home/web_user/.local/share/Twisted Builds/Harness Designer';
const EVERY_MS = 2000;

const wait = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
const lockName = (tab) => `tbh-tab-${tab}`;

// Reads the stored files and returns a preRun function for the app: it puts them back and
// starts storing changes. Files changed in two tabs: the last change wins. Without browser
// storage (some private windows) the app runs as before, keeping nothing.
export async function openKept() {
  const tab = crypto.randomUUID();
  let db;
  let files = [];
  try {
    const opening = indexedDB.open('tbh-files', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('files', { keyPath: 'path' });
    db = await wait(opening);
    // A recovery file whose tab is still open is not left behind by a crash.
    const open = new Set();
    if (navigator.locks) {
      for (const lock of (await navigator.locks.query()).held) open.add(lock.name);
      navigator.locks.request(lockName(tab), () => new Promise(() => {})); // until the tab closes
    }
    files = (await wait(db.transaction('files').objectStore('files').getAll())).filter(
      (file) => file.path.startsWith(`${ROOT}/`) && !(file.path.includes('/recovery/') && open.has(lockName(file.tab))),
    );
  } catch (e) {
    console.warn('This browser does not keep the parts library and recovery files.', e);
    return () => {};
  }
  return ({ FS }) => {
    const known = new Map(); // path -> state when last stored
    const stateOf = (stat) => `${stat.mtime.getTime()} ${stat.size}`;
    for (const { path, data } of files) {
      FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
      FS.writeFile(path, data);
      known.set(path, stateOf(FS.stat(path)));
    }

    function store() {
      const now = new Map();
      const walk = (folder) => {
        for (const name of FS.readdir(folder)) {
          if (name === '.' || name === '..' || name.endsWith('.lock')) continue;
          const path = `${folder}/${name}`;
          const stat = FS.stat(path);
          if (FS.isDir(stat.mode)) walk(path);
          else now.set(path, stateOf(stat));
        }
      };
      if (FS.analyzePath(ROOT).exists) walk(ROOT);
      const changed = [...now].filter(([path, state]) => known.get(path) !== state);
      const removed = [...known.keys()].filter((path) => !now.has(path));
      if (!changed.length && !removed.length) return;
      const transaction = db.transaction('files', 'readwrite');
      const stored = transaction.objectStore('files');
      for (const [path] of changed) stored.put({ path, tab, data: FS.readFile(path) });
      for (const path of removed) stored.delete(path);
      transaction.oncomplete = () => {
        for (const [path, state] of changed) known.set(path, state);
        for (const path of removed) known.delete(path);
      };
      transaction.onabort = () => console.warn('The browser could not store the app\'s files.', transaction.error);
    }
    setInterval(store, EVERY_MS);
    document.addEventListener('visibilitychange', store);
    window.addEventListener('pagehide', store);
  };
}

;if (globalThis.pageFiles) pageFiles.seen["keepfiles.js"] = "c57afca";
