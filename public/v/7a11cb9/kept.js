// SPDX-License-Identifier: GPL-3.0-or-later
// Harnesses that were opened in the Bench view, kept in this browser so that they open without internet.
// { key: 'designs ID' | 'modules ID' | 'file NAME' | 'now NAME', kind, id, name, when, source }, where source is the bytes of
// the .tbh file, or a module's lists. `key` is also what the notes on it are stored under (web/bench.js).
const MOST = 30;
const run = async (mode, work) => {
  const db = await new Promise((done, fail) => {
    const open = indexedDB.open('loomwerks-kept', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('harnesses', { keyPath: 'key' });
    open.onsuccess = () => done(open.result);
    open.onerror = () => fail(open.error);
  });
  try {
    return await new Promise((done, fail) => {
      const all = db.transaction('harnesses', mode);
      const request = work(all.objectStore('harnesses'));
      all.oncomplete = () => done(request?.result);
      all.onerror = all.onabort = () => fail(all.error);
    });
  } finally {
    db.close();
  }
};
// A browser without storage (some private windows) just keeps nothing.
export const allKept = async () => (await run('readonly', (s) => s.getAll()).catch(() => [])).sort((a, b) => b.when - a.when);
export const kept = (key) => run('readonly', (s) => s.get(key)).catch(() => undefined);
export const forget = (key) => run('readwrite', (s) => s.delete(key)).catch(() => {});
export async function keep(harness) {
  try {
    await run('readwrite', (s) => s.put({ ...harness, when: Date.now() }));
    for (const old of (await allKept()).slice(MOST)) await forget(old.key);
    navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear it when space runs low
    return true;
  } catch {
    return false;
  }
}
// On signing out: what came from the account goes.
export async function forgetMine() {
  for (const h of await allKept()) if (h.id && h.kind !== 'modules') await forget(h.key);
}
