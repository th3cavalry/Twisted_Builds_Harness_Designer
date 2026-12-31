// SPDX-License-Identifier: GPL-3.0-or-later
// Opens the Bench view without internet, from what web/offline.js kept. It looks after that one page and nothing else of the
// site, and asks the network first, so an update of the site always comes through.
const PATIENCE = 5000; // ms to wait for the page on a weak signal

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const keptPage = () => caches.match('/bench');
async function page(request) {
  const live = fetch(request);
  const slow = new Promise((done) => setTimeout(done, PATIENCE));
  const first = await Promise.race([live.catch(() => null), slow]);
  if (first && first.status < 500) return first;
  return (await keptPage()) || live;
}
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && /^\/bench(\.html)?$/.test(url.pathname)) event.respondWith(page(request));
  else if (/^\/(v|fonts)\//.test(url.pathname)) event.respondWith(caches.match(request).then((had) => had || fetch(request)));
});
