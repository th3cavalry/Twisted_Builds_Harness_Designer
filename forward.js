// SPDX-License-Identifier: GPL-3.0-or-later
// The site moved to harness.project2.build. Pages here forward there. Adding ?stay to an address keeps the old
// page, to reach work that was saved only in this browser. Everything that is not a page is still served.
import site from './worker.js';

const NEW = 'https://harness.project2.build';
const PAGE = /^\/(index|edit|bench|changelog|readers)?(\.html)?$/;

export default {
  fetch(request, env, context) {
    const url = new URL(request.url);
    if (['GET', 'HEAD'].includes(request.method) && PAGE.test(url.pathname) && !url.searchParams.has('stay'))
      return new Response(null, { status: 302, headers: { location: NEW + url.pathname + url.search, 'cache-control': 'no-store' } });
    return site.fetch(request, env, context);
  },
};
