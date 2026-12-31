// SPDX-License-Identifier: GPL-3.0-or-later
// Keeps the Bench view itself in this browser, so that it opens without internet. The page fills the store, one version at a
// time and the page last, and web/bench-sw.js only hands it out: a half-kept version is never used.
export async function keepPage() {
  const { version } = window.pageFiles || {};
  if (!version || version === 'dev' || !navigator.serviceWorker || !window.caches) return false;
  const name = `bench-${version}`;
  const store = await caches.open(name);
  if (!(await store.match('/bench'))) {
    const files = await (await fetch(`/v/${version}/bench-files.json`)).json();
    await store.addAll(files);
    const page = await fetch('/bench', { cache: 'no-store' });
    // The site may have been updated since this page was opened. Then the new page keeps itself next time.
    if (!page.ok || page.redirected || !(await page.clone().text()).includes(`data-version="${version}"`)) {
      await caches.delete(name);
      return false;
    }
    await store.put('/bench', page);
  }
  for (const other of await caches.keys()) if (other.startsWith('bench-') && other !== name) await caches.delete(other);
  await navigator.serviceWorker.register('/bench-sw.js', { scope: '/bench' });
  return true;
}
