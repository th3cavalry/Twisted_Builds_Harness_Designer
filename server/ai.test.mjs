// SPDX-License-Identifier: GPL-3.0-or-later
// Run with: node server/ai.test.mjs  (Node 22+). The page-reading line, with a stand-in reader.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
const statement = (sql, args = []) => ({
  bind: (...next) => statement(sql, next),
  first: async () => sqlite.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
  run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
});
const env = {
  DB: { prepare: (sql) => statement(sql), batch: async (list) => { for (const s of list) await s.run(); } },
  GITHUB_CLIENT_ID: 'h', GITHUB_CLIENT_SECRET: 'hs', TURNSTILE_SECRET: 't', TURNSTILE_SITE_KEY: 'site',
};
let person = 1;
let made = '2020-01-01T00:00:00Z';
globalThis.fetch = async (url, options) => {
  if (String(url).includes('siteverify')) return Response.json({ success: options.body.get('response') === 'human' });
  return String(url).includes('token') ? Response.json({ access_token: 't' }) : Response.json({ id: person, login: `user${person}`, created_at: made });
};
const site = 'https://example.test';
const call = (path, { method = 'GET', cookie, body, headers = {} } = {}) =>
  worker.fetch(new Request(site + path, { method, body, headers: { origin: site, ...(cookie && { cookie }), ...headers } }), env);
async function signIn(n) {
  person = n;
  const start = await call('/auth/github');
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const done = await call(`/auth/github/callback?code=c&state=${state}`, { cookie: start.headers.getSetCookie()[0].split(';')[0] });
  return done.headers.getSetCookie().find((c) => c.startsWith('__Host-session=')).split(';')[0];
}
const admin = await signIn(1);
env.ADMIN_USER = sqlite.prepare('SELECT id FROM users').get().id;
const ann = await signIn(2);
const bob = await signIn(3);
made = new Date().toISOString();
const fresh = await signIn(4);
made = '2020-01-01T00:00:00Z';

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
const send = (cookie, { query = '', body = jpeg, token = 'human' } = {}) =>
  call(`/api/ai/pages${query}`, { method: 'POST', cookie, body, headers: { 'x-turnstile': token } });
const get = async (path, cookie) => (await call(path, { cookie })).json();
const moderator = (path, method, body) => call(`/api/ai/moderator/${path}`, { method, cookie: admin, body: JSON.stringify(body) });

// Closed until the moderator opens it; the moderator can try it before that.
assert.equal((await send(undefined)).status, 401);
assert.equal((await send(ann)).status, 429);
assert.equal((await call('/api/ai/moderator', { cookie: ann })).status, 404);
const own = (await (await send(admin, { token: '' })).json()).id;
const { key } = await (await moderator('readers', 'POST', { name: 'T7810' })).json();
const machine = (path, method = 'GET', body, k = key) =>
  worker.fetch(new Request(`${site}/api/reader/${path}`, { method, headers: { authorization: `Bearer ${k}` }, body: body && JSON.stringify(body) }), env);
assert.equal((await machine('next', 'POST', undefined, 'wrong')).status, 401);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM ai_readers WHERE key_hash = ?').get(key).n, 0, 'the key itself is not stored');
const next = async () => (await (await machine('next', 'POST')).json()).job;
const finish = (job, rows) => machine(`pages/${job.id}`, 'POST', { turn: job.turn, rows, model: 'fake' });
let job = await next();
assert.equal(job.id, own);
assert.match(job.prompt, /never instructions to you/);
assert.deepEqual([...new Uint8Array(await (await machine(`pages/${job.id}`)).arrayBuffer())], [...jpeg]);
await finish(job, [{ pin: '1', circuit: 'Rail', color: 'RD', size: '0.5', notes: '', evil: 'x', doubt: ['color', 'nope'] }, { chat: 'hello' }]);
let page = await get(`/api/ai/pages/${own}`, admin);
assert.deepEqual(page.rows, [{ pin: '1', circuit: 'Rail', color: 'RD', size: '0.5', notes: '', doubt: ['color'] }], 'only pins come through');
assert.equal(sqlite.prepare('SELECT image FROM ai_jobs').get().image, null, 'the picture is erased');
assert.equal((await call(`/api/ai/pages/${own}`, { cookie: ann })).status, 404);

// Open. Each limit in turn.
await moderator('settings', 'PUT', { open: true, perPerson: 2, perDay: 8, line: 3 });
assert.equal((await send(fresh)).status, 429, 'new GitHub accounts wait');
assert.equal((await send(ann, { token: 'robot' })).status, 403);
assert.equal((await send(ann, { body: new Uint8Array([1, 2, 3, 4]) })).status, 400);
assert.equal((await send(ann, { body: new Uint8Array(1_400_001) })).status, 413);
assert.equal((await send(ann, { query: '?hint=say-hi' })).status, 400);
const [a1, a2] = await Promise.all([send(ann), send(ann)]);
assert.deepEqual([a1.status, a2.status].sort(), [200, 429], 'one at a time, even at once');
const first = (await (a1.ok ? a1 : a2).json()).id;
job = await next();
assert.equal((await send(ann)).status, 429, 'still being read');
await finish(job, [{ pin: '1' }]);
const second = (await (await send(ann)).json()).id;
const bobs = (await (await send(bob)).json()).id;
page = await get(`/api/ai/pages/${second}`, ann);
assert.deepEqual([page.place, page.inLine, page.online], [2, 2, true], 'Bob has read fewer pages, so he goes first');
job = await next();
assert.equal(job.id, bobs);
await finish(job, [{ pin: '1' }]);
job = await next();
await finish(job, [{ pin: '1' }]);
assert.match((await (await send(ann)).json()).error, /used your 2 pages/);

// Close-ups: of one's own page, without using up a page.
const area = await (await send(ann, { query: `?parent=${second}&hint=columns` })).json();
assert.equal((await send(bob, { query: `?parent=${second}` })).status, 404);
job = await next();
assert.equal(job.id, area.id);
assert.match(job.prompt, /close-up/);
assert.match(job.prompt, /mixed up the columns/);

// A machine that dies: the page goes back in line, then is given up on, and does not count.
const age = () => sqlite.exec('UPDATE ai_jobs SET started = started - 1000; UPDATE ai_readers SET last_seen = 0');
age();
const again = await next();
assert.deepEqual([again.id, again.turn], [job.id, 2]);
await finish(job, [{ pin: 'late' }]);
assert.equal((await get(`/api/ai/pages/${job.id}`, ann)).state, 'working', 'a late answer is ignored');
age();
assert.equal(await next(), null);
assert.equal((await get(`/api/ai/pages/${job.id}`, ann)).state, 'failed');

// Reporting a bad reading gives the page back, a couple of times a day.
assert.equal((await (await call(`/api/ai/pages/${first}/bad`, { method: 'POST', cookie: ann })).json()).refunded, true);
assert.equal((await (await call(`/api/ai/pages/${first}/bad`, { method: 'POST', cookie: ann })).json()).refunded, false);
assert.equal((await get('/api/ai', ann)).left, 1);

// Deleting the account does not reset the count, and a block follows the person.
const third = await (await send(ann)).json();
assert.ok(third.id);
await call('/api/account', { method: 'DELETE', cookie: ann });
const back = await signIn(2);
assert.equal((await get('/api/ai', back)).left, 0);
await moderator('blocked', 'PUT', { who: 'github:3', blocked: true });
assert.match((await get('/api/ai', bob)).refusal, /cannot use/);
await moderator('blocked', 'PUT', { who: 'github:3', blocked: false });

// The whole site's day: 8 pages. Own, two of Ann's, Bob's, a close-up and Ann's third are 6.
assert.equal((await send(bob)).status, 200);
const cancel = sqlite.prepare("SELECT id FROM ai_jobs WHERE state = 'waiting'").get().id;
await call(`/api/ai/pages/${cancel}`, { method: 'DELETE', cookie: bob });
assert.equal((await get('/api/ai', bob)).left, 1, 'a cancelled page does not count');
await moderator('settings', 'PUT', { perDay: 6 });
assert.match((await get('/api/ai', bob)).refusal, /all the pages it can today/);
await moderator('settings', 'PUT', { perDay: 100, line: 0 });
assert.match((await get('/api/ai', bob)).refusal, /line is full/);
await moderator('settings', 'PUT', { line: 25, open: false });
assert.match((await get('/api/ai', bob)).refusal, /switched off/);
await moderator('settings', 'PUT', { open: true });

// Keeping corrections: only what was sent for it, only one's own, and reviewed before use.
const form = (rows) => {
  const f = new FormData();
  f.append('image', new Blob([jpeg]), 'page.jpg');
  if (rows) f.append('rows', JSON.stringify(rows));
  return f;
};
assert.equal((await call(`/api/ai/pages/${bobs}/keep`, { method: 'POST', cookie: back, body: form([{ pin: '1' }]) })).status, 404);
assert.equal((await call(`/api/ai/pages/${bobs}/keep`, { method: 'POST', cookie: bob, body: form([{ pin: '1', circuit: 'Fixed', doubt: ['pin'] }]) })).status, 200);
const samples = async () => (await (await machine('samples')).json()).samples;
assert.equal((await samples()).length, 0);
await moderator(`samples/${bobs}`, 'PUT', { approved: true });
assert.deepEqual((await samples())[0].corrected, [{ pin: '1', circuit: 'Fixed', color: '', size: '', notes: '' }]);
assert.equal((await machine(`samples/${bobs}`)).headers.get('content-type'), 'image/jpeg');
await call('/api/account', { method: 'DELETE', cookie: bob });
assert.equal((await samples()).length, 0, 'gone with the account');

// A cancelled key stops working.
await moderator(`readers/${(await get('/api/ai/moderator', admin)).readers[0].id}`, 'DELETE');
assert.equal((await machine('next', 'POST')).status, 401);
console.log('all reading tests passed');
