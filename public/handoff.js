// SPDX-License-Identifier: GPL-3.0-or-later
// Hands the harness that is open in the editor to the bench page in another tab, unsaved changes and all. It stays in
// this browser; the last few are kept so that the bench page can be reloaded.
const KEEP = 4;
const store = () => new Promise((done, fail) => {
  const open = indexedDB.open('loomwerks-bench', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('open');
  open.onsuccess = () => done(open.result);
  open.onerror = () => fail(open.error);
});
const run = async (mode, work) => {
  const db = await store();
  try {
    return await new Promise((done, fail) => {
      const all = db.transaction('open', mode);
      const request = work(all.objectStore('open'));
      all.oncomplete = () => done(request?.result);
      all.onerror = all.onabort = () => fail(all.error);
    });
  } finally {
    db.close();
  }
};

export async function hand(token, harness) {
  const keys = (await run('readonly', (s) => s.getAllKeys())).sort((a, b) => a - b);
  await run('readwrite', (s) => {
    for (const old of keys.slice(0, Math.max(0, keys.length - KEEP + 1))) s.delete(old);
    s.put(harness, token);
  });
}
// The other tab may still be writing it.
export async function take(token) {
  for (let i = 0; i < 40; i++) {
    const found = await run('readonly', (s) => s.get(token));
    if (found) return found;
    await new Promise((done) => setTimeout(done, 150));
  }
  return null;
}

;if (globalThis.pageFiles) pageFiles.seen["handoff.js"] = "0dc49ba";
