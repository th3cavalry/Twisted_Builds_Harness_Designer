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
  DB: { prepare: (sql) => statement(sql), batch: async (list) => { for (const s of list) await s.run(); } },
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

// Sharing: private until published, then readable by anyone and copyable with credit.
const send = (path, cookie, method, body) => call(path, { method, cookie, body: body && JSON.stringify(body) });
const found = async (q, cookie) => (await (await call(`/api/shared?q=${encodeURIComponent(q)}`, { cookie })).json()).designs;
const details = { vehicle: 'Tacoma', engine: 'M57', description: '100% mine', status: 'untested' };
assert.equal((await call(`/api/shared/${id}`)).status, 404, 'private by default');
assert.equal((await send(`/api/designs/${id}/share`, two, 'PUT', details)).status, 404, "cannot share others'");
assert.equal((await send(`/api/designs/${id}/share`, one, 'PUT', { ...details, status: 'x' })).status, 400);
assert.equal((await send(`/api/designs/${id}/share`, one, 'PUT', details)).status, 200);
assert.equal((await found('m57')).length, 1);
assert.equal((await found('100%'))[0].author, 'Person 1');
assert.equal((await found('1_0')).length, 0, 'wildcards are literal');
assert.equal((await call(`/api/shared/${id}`)).status, 200);
assert.equal((await send(`/api/shared/${id}/copy`, undefined, 'POST')).status, 401);
const copy = await (await send(`/api/shared/${id}/copy`, two, 'POST')).json();
assert.equal(copy.name, 'Loom');
assert.equal((await (await send(`/api/shared/${id}/copy`, two, 'POST')).json()).name, 'Loom (2)');
assert.equal((await send(`/api/shared/${id}/report`, two, 'POST', { reason: 'wrong pin' })).status, 200);
assert.equal((await found('', two))[0].reports, 0, 'only the moderator sees reports');
assert.equal((await send(`/api/shared/${id}/remove`, two, 'POST')).status, 403);
env.ADMIN_USER = sqlite.prepare("SELECT id FROM users WHERE provider = 'github'").get().id;
assert.equal((await found('', two))[0].reports, 1);
await send(`/api/designs/${copy.id}/share`, two, 'PUT', details);
assert.equal((await found('')).find((d) => d.id === copy.id).based_on_author, 'Person 1');
assert.equal((await send(`/api/shared/${id}/remove`, two, 'POST')).status, 200);
assert.equal((await call(`/api/shared/${id}`)).status, 404);
assert.equal((await call(`/api/designs/${id}`, { cookie: one })).status, 200, 'owner keeps it');
await send(`/api/designs/${copy.id}`, two, 'DELETE');
assert.equal((await found('')).length, 0);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM shares').get().n, 0);

// Factory templates: frozen copies, listed once the moderator (two) approves them.
const factory = async (cookie, q = '') => (await (await call(`/api/factory?q=${encodeURIComponent(q)}`, { cookie })).json()).designs;
const status = async (path, cookie, method, body) => (await send(path, cookie, method, body)).status;
const oem = { make: 'BMW', model: 'X5', chassis: 'E70', engine: 'M57', years: '2009-2010', description: 'DDE side', status: 'measured' };
const submitPath = `/api/designs/${id}/factory`;
assert.equal(await status(submitPath, two, 'POST', oem), 404, "cannot submit others'");
assert.equal(await status(submitPath, one, 'POST', { ...oem, make: '' }), 400);
assert.equal(await status(submitPath, one, 'POST', oem), 200);
assert.equal((await factory(one)).length, 0, 'not listed before approval');
let [waiting] = await factory(two);
assert.equal(waiting.state, 'pending');
assert.equal((await (await call('/api/me', { cookie: two })).json()).waiting, 1);
assert.equal((await (await call('/api/me', { cookie: one })).json()).waiting, 0);
assert.equal((await call(`/api/factory/${waiting.id}`)).status, 404);
assert.equal(await status(`/api/factory/${waiting.id}/approve`, one, 'POST'), 403);
assert.equal(await status(`/api/factory/${waiting.id}/decline`, two, 'POST', { note: 'Which DDE?' }), 200);
const mine = async () => JSON.parse((await (await call('/api/designs', { cookie: one })).json()).designs[0].factory);
assert.deepEqual([(await mine()).state, (await mine()).note], ['declined', 'Which DDE?']);
await send(submitPath, one, 'POST', oem);
[waiting] = await factory(two);
assert.equal(await status(`/api/factory/${waiting.id}/vote`, two, 'POST', { value: 1 }), 409);
assert.equal(await status(`/api/factory/${waiting.id}/approve`, two, 'POST'), 200);
const template = waiting.id;
assert.equal((await factory(undefined, 'm57 bmw e70')).length, 1, 'words in any order');
assert.equal((await factory(undefined, 'm57 audi')).length, 0);
assert.equal((await factory(undefined, 'x'.repeat(150))).length, 0, 'long searches work');

// Votes and comments.
assert.equal(await status(`/api/factory/${template}/vote`, undefined, 'POST', { value: 1 }), 401);
assert.equal(await status(`/api/factory/${template}/vote`, one, 'POST', { value: 1 }), 403, 'not on your own');
assert.equal(await status(`/api/factory/${template}/vote`, two, 'POST', { value: 5 }), 400);
await send(`/api/factory/${template}/vote`, two, 'POST', { value: 1 });
await send(`/api/factory/${template}/vote`, two, 'POST', { value: -1 });
let [listed] = await factory(two);
assert.deepEqual([listed.up, listed.down, listed.vote], [0, 1, -1], 'one vote each');
assert.equal(await status(`/api/factory/${template}/comments`, two, 'POST', { text: ' ' }), 400);
await send(`/api/factory/${template}/comments`, two, 'POST', { place: 'X60001 pin 12', text: 'Should be red' });
const comments = async (cookie) => (await (await call(`/api/factory/${template}/comments`, { cookie })).json()).comments;
assert.equal((await comments())[0].place, 'X60001 pin 12');
assert.deepEqual([(await comments(one))[0].removable, (await comments(two))[0].removable], [0, 1]);
assert.equal(await status(`/api/comments/${(await comments())[0].id}`, one, 'DELETE'), 404);

// Saving over the design leaves the template alone until the new version is approved.
const bytes = async (path, cookie) => [...new Uint8Array(await (await call(path, { cookie })).arrayBuffer())];
const fixed = new Uint8Array([0x50, 0x4b, 3, 4, 1]);
await put(one, fixed);
assert.deepEqual(await bytes(`/api/factory/${template}`), [...zip]);
await send(submitPath, one, 'POST', { ...oem, years: '2009-2013' });
assert.equal((await factory(undefined)).length, 1, 'old version stays listed');
await send(`/api/factory/${(await factory(two))[0].id}/approve`, two, 'POST');
[listed] = await factory(undefined);
assert.deepEqual([listed.id, listed.revision, listed.down, listed.comments], [template, 2, 0, 1]);
assert.deepEqual(await bytes(`/api/factory/${template}`), [...fixed]);
const fork = await (await send(`/api/factory/${template}/copy`, two, 'POST')).json();
await send(`/api/designs/${fork.id}/share`, two, 'PUT', details);
assert.equal((await found('')).find((d) => d.id === fork.id).based_on_author, 'Person 1');
await send(`/api/shared/${fork.id}/vote`, one, 'POST', { value: 1 });
assert.equal((await found(''))[0].up, 1);
await send(`/api/designs/${id}`, one, 'DELETE');
assert.equal((await factory(undefined)).length, 1, 'approved template outlives the design');
assert.equal(await status(`/api/factory/${template}/remove`, one, 'POST'), 200, 'author can withdraw it');
for (const table of ['factory', 'comments']) assert.equal(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0);

// Leave a template and a vote behind for the account deletion below.
const again = await (await put(one, zip)).json();
await send(`/api/designs/${again.id}/factory`, one, 'POST', oem);
for (let n = 0; n < 20; n++) await send(`/api/shared/${fork.id}/comments`, one, 'POST', { text: 'hi' });
assert.equal(await status(`/api/shared/${fork.id}/comments`, one, 'POST', { text: 'hi' }), 429);

await call('/api/logout', { method: 'POST', cookie: two });
assert.equal((await call('/api/designs', { cookie: two })).status, 401);
assert.equal((await call('/api/account', { method: 'DELETE', cookie: one })).status, 200);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM designs WHERE user_id = (SELECT id FROM users WHERE provider = \'google\')').get().n, 0);
assert.equal((await call('/api/designs', { cookie: one })).status, 401);
for (const table of ['factory', 'comments', 'votes']) assert.equal(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
console.log('all server tests passed');
