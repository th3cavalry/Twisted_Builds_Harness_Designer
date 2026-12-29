// SPDX-License-Identifier: GPL-3.0-or-later
// Run with: node server/test.mjs  (Node 22+). D1 is stood in for by node:sqlite and the
// sign-in providers by a fake fetch.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';

const MAX_BYTES = 1_500_000; // must match worker.js

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
const statement = (sql, args = []) => ({
  bind: (...next) => statement(sql, next),
  first: async () => sqlite.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
  run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
});
const env = {
  DB: { prepare: (sql) => statement(sql), batch: async (list) => Promise.all(list.map((s) => s.run())) },
  GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'gs', GITHUB_CLIENT_ID: 'h', GITHUB_CLIENT_SECRET: 'hs',
};

let person = 1;
globalThis.fetch = async (url) =>
  String(url).includes('token')
    ? Response.json({ access_token: 't' })
    : Response.json({ sub: `s${person}`, id: person, login: `user${person}`, name: `Person ${person}` });

const site = 'https://example.test';
const call = (path, { method = 'GET', cookie, origin = site, body } = {}) =>
  worker.fetch(new Request(site + path, { method, body, headers: { ...(cookie && { cookie }), origin } }), env);

async function signIn(provider) {
  const start = await call(`/auth/${provider}`);
  assert.equal(start.status, 302);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const cookie = start.headers.getSetCookie()[0].split(';')[0];
  const done = await call(`/auth/${provider}/callback?code=c&state=${state}`, { cookie });
  assert.equal(done.headers.get('location'), '/');
  return done.headers.getSetCookie().find((c) => c.startsWith('__Host-session=')).split(';')[0];
}

const bad = await call('/auth/google/callback?code=c&state=x', { cookie: '__Host-state=google.y' });
assert.equal(bad.headers.get('location'), '/?signin=failed', 'wrong state is rejected');
assert.equal((await call('/api/designs')).status, 401);
assert.deepEqual((await (await call('/api/me')).json()).providers, ['google', 'github']);

const one = await signIn('google');
person = 2;
const two = await signIn('github');
assert.deepEqual((await (await call('/api/me', { cookie: one })).json()).user, { name: 'Person 1', provider: 'google' });

const zip = new Uint8Array([0x50, 0x4b, 3, 4, 9, 8, 7]);
const put = (cookie, body, extra = {}) => call('/api/designs?name=Loom', { method: 'PUT', cookie, body, ...extra });
assert.equal((await put(one, zip, { origin: 'https://evil.test' })).status, 403);
assert.equal((await put(one, new Uint8Array([1, 2, 3, 4]))).status, 400);
assert.equal((await put(one, new Uint8Array(MAX_BYTES + 1))).status, 413);
const { id } = await (await put(one, zip)).json();
assert.equal((await (await put(one, zip)).json()).id, id, 'same name replaces');
const got = await call(`/api/designs/${id}`, { cookie: one });
assert.deepEqual(new Uint8Array(await got.arrayBuffer()), zip);

assert.equal((await call(`/api/designs/${id}`, { cookie: two })).status, 404, "no reading others' designs");
assert.equal((await call(`/api/designs/${id}`, { method: 'DELETE', cookie: two })).status, 404);
assert.equal((await (await call('/api/designs', { cookie: two })).json()).designs.length, 0);
assert.equal((await (await call('/api/designs', { cookie: one })).json()).designs.length, 1);

await call('/api/logout', { method: 'POST', cookie: two });
assert.equal((await call('/api/designs', { cookie: two })).status, 401);
assert.equal((await call('/api/account', { method: 'DELETE', cookie: one })).status, 200);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM designs').get().n, 0);
assert.equal((await call('/api/designs', { cookie: one })).status, 401);
console.log('all server tests passed');
