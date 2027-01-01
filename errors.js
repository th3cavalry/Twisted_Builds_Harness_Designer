// SPDX-License-Identifier: GPL-3.0-or-later
// A list of what goes wrong on the site, for the moderator: problems a person may not see or report.
// It holds the error, the page, the site's version and the kind of browser. It holds nothing about who it was:
// no name, account, address or harness, and quoted text is cut out of messages, since it can be a name.

import { bodyOf, fail, isAdmin, json, now, sha256, text } from './util.js';

const MOST = 500; // different problems kept
const MOST_OF_PAGES = 400; // of those, reported by browsers: anyone can send these, and they must not crowd out the server's own
const KEEP_SECONDS = 90 * 24 * 3600;
const PER_VISITOR = 20; // a minute, counted in memory only

const visitors = new Map();
function tooMany(address) {
  const minute = Math.floor(Date.now() / 60_000);
  const seen = visitors.get(address);
  if (visitors.size > 5000) visitors.clear();
  visitors.set(address, seen?.minute === minute ? { minute, n: seen.n + 1 } : { minute, n: 1 });
  return visitors.get(address).n > PER_VISITOR;
}

export const cleaned = (value, most) => text(value, 4000)
  .replace(/https?:\/\/[^\s)]*\/([\w.-]*)[^\s):]*/g, '$1') // an address keeps its file name only
  .replace(/"[^"\n]*"|\u201c[^\u201d\n]*\u201d/g, '"..."')
  .replace(/[\w.+-]+@(?![\w.-]*\.m?js\b)[\w-]+\.[\w.]+/g, '(email)') // not f@shell.js, as Firefox and Safari write a stack
  .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '(id)')
  .slice(0, most);

// The same problem again only counts up, whatever the version or browser.
export async function record(env, { kind, message, stack, page, version, browser }) {
  const [what, where] = [cleaned(message, 300) || 'Unknown error', cleaned(stack, 1200)];
  const id = (await sha256([kind, what, where.split('\n').slice(0, 2).join('\n').replace(/:\d+/g, '')].join('\n'))).slice(0, 32);
  const at = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM errors WHERE last < ?').bind(at - KEEP_SECONDS),
    env.DB.prepare(
      `INSERT INTO errors (id, kind, message, place, page, version, browser, first, last)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8
       WHERE EXISTS (SELECT 1 FROM errors WHERE id = ?1) OR (SELECT COUNT(*) FROM errors WHERE ?2 = 'server' OR kind = 'page') < CASE ?2 WHEN 'server' THEN ${MOST} ELSE ${MOST_OF_PAGES} END
       ON CONFLICT (id) DO UPDATE SET count = count + 1, last = excluded.last, place = excluded.place, page = excluded.page,
         fixed = CASE WHEN fixed = excluded.version THEN fixed ELSE '' END, version = excluded.version, browser = excluded.browser`,
    ).bind(id, kind, what, where, cleaned(page, 80), text(version, 20), text(browser, 60), at),
  ]);
}

export async function errors(request, env, user, id) {
  if (!id && request.method === 'POST') {
    if (tooMany(request.headers.get('cf-connecting-ip') || '')) return fail(429, 'Too many.');
    if (Number(request.headers.get('content-length')) > 10_000) return fail(413, 'Too large.');
    const body = await bodyOf(request);
    if (!text(body.message, 10)) return fail(400, 'Nothing to record.');
    await record(env, { ...body, kind: 'page' });
    return json({});
  }
  if (!isAdmin(env, user)) return fail(404, 'Not found.');
  if (!id && request.method === 'GET') {
    const { results } = await env.DB.prepare("SELECT * FROM errors ORDER BY fixed != '', last DESC LIMIT 200").all();
    return json({ errors: results });
  }
  if (id && request.method === 'POST') { // fixed as of the version it was last seen in; `open` takes that back
    const { open } = await bodyOf(request);
    await env.DB.prepare("UPDATE errors SET fixed = CASE WHEN ? THEN '' ELSE CASE version WHEN '' THEN 'yes' ELSE version END END WHERE id = ?").bind(open ? 1 : 0, id).run();
    return json({});
  }
  if (id && request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM errors WHERE id = ?').bind(id).run();
    return json({});
  }
  return fail(405, 'Method not allowed.');
}
