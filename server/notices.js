// SPDX-License-Identifier: GPL-3.0-or-later
// Keeping what is public to facts and people's own work (web/terms.html): what someone says when they share,
// a look for long copied text, and a record of what was taken down after a copyright notice.
// Bindings: DB (D1), table `takedowns`.

import { bodyOf, fail, isAdmin, json, now, text } from './util.js';
import { readText } from './tbh.js';

export const TERMS = '2026-12-30'; // change it when web/terms.html changes in a way that matters: everyone is asked again
export const STRIKES = 3; // notices that stood, after which an account cannot share. Also said in web/terms.html.
const MOST = 1000; // characters of one text in something shared
const LONG = 240; // from here on it may be a copied paragraph, and the person is asked
const ENTRIES = ['harness', 'connectors', 'wires', 'cables', 'splices', 'freeEnds', 'layout', 'schematic', 'library', 'bom'];

// Every text of at least `LONG` characters with spaces in it, anywhere in this JSON.
export function longTexts(value, found = []) {
  if (typeof value === 'string') {
    if (value.length >= LONG && /\s/.test(value.trim())) found.push(value.trim());
  } else if (value && typeof value === 'object') for (const v of Object.values(value)) longTexts(v, found);
  return found;
}
export async function textsOf(bytes) {
  const found = [];
  for (const name of ENTRIES) {
    const entry = await readText(bytes, `${name}.json`);
    if (entry) longTexts(JSON.parse(entry), found);
  }
  return found;
}

// The answer to give instead of sharing, or null. `body` is what the person sent.
export function refuseTexts(body, texts) {
  if (body.facts !== 'yes') return fail(400, 'Confirm that what you share is facts or your own work.');
  const all = [...new Set([...texts, ...longTexts(body.description || '')])];
  const start = (t) => `"${t.slice(0, 80)}..."`;
  const huge = all.find((t) => t.length > MOST);
  if (huge) return fail(400, `A note is over ${MOST} characters. Shorten it to the facts first: ${start(huge)}`);
  if (all.length && body.own !== 'yes')
    return json({ error: 'Some notes are long enough to be paragraphs from a manual.', long: all.slice(0, 5).map(start), more: Math.max(0, all.length - 5) }, 409);
  return null;
}

const whoIs = (user) => `${user.provider}:${user.provider_id}`; // still the same person after deleting the account

// A signed-in person agrees to the Terms once for each version. Before that they can read, sign out and delete the
// account, but nothing of theirs is taken in.
const FREE = ['/api/agree', '/api/logout', '/api/account', '/api/errors'];
export const termsFor = (user) => ({ version: TERMS, agreed: user.terms === TERMS, before: !!user.terms });
export const mustAgree = (request, user, path) =>
  user && user.terms !== TERMS && request.method !== 'GET' && !FREE.includes(path)
    ? json({ error: 'Agree to the Terms first. Reload the page to see them.', terms: TERMS }, 403) : null;
export async function agree(request, env, user) {
  if (request.method !== 'POST') return fail(405, 'Method not allowed.');
  if ((await bodyOf(request)).version !== TERMS) return fail(409, 'The Terms have changed. Reload the page to see them.');
  await env.DB.prepare(
    `INSERT INTO agreements (user_id, version, at) VALUES (?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET version = excluded.version, at = excluded.at`,
  ).bind(user.id, TERMS, now()).run();
  return json({});
}

// The answer to give someone who may not share this, or null.
export async function barred(env, user, item) {
  const { results } = await env.DB.prepare('SELECT item FROM takedowns WHERE who = ?').bind(whoIs(user)).all();
  if (results.length >= STRIKES)
    return fail(403, `Sharing is off for this account after ${STRIKES} copyright notices. Your own projects still work. See the Terms page if you think that is wrong.`);
  if (results.some((r) => r.item === item))
    return fail(403, 'This was taken down after a copyright notice, so it cannot be shared again. See the Terms page if you think that is wrong.');
  return null;
}

// Notes that `item`, by the user `owner`, was taken down.
export const noteTakedown = (env, owner, item, name, reason) =>
  env.DB.prepare(
    `INSERT INTO takedowns (id, who, person, item, name, reason, created)
     SELECT ?, provider || ':' || provider_id, name, ?, ?, ?, ? FROM users WHERE id = ?`,
  ).bind(crypto.randomUUID(), item, text(name, 100), text(reason, 500), now(), owner);

// For the moderator: the list, and taking one back (a counter-notice, or a mistake).
export async function notices(request, env, user, id) {
  if (!isAdmin(env, user)) return fail(404, 'Not found.');
  if (!id && request.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM takedowns ORDER BY created DESC LIMIT 200').all();
    return json({ notices: results, strikes: STRIKES });
  }
  if (id && request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM takedowns WHERE id = ?').bind(id).run();
    return json({});
  }
  return fail(405, 'Method not allowed.');
}
