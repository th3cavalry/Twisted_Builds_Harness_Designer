// SPDX-License-Identifier: GPL-3.0-or-later
// Run with: node server/test.mjs  (Node 22+). D1 is stood in for by node:sqlite and the
// sign-in providers by a fake fetch.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { deflateRawSync } from 'node:zlib';
import { TERMS } from './notices.js';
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

async function signIn(provider, agrees = true) {
  const start = await call(`/auth/${provider}`);
  assert.equal(start.status, 302);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const cookie = start.headers.getSetCookie()[0].split(';')[0];
  const done = await call(`/auth/${provider}/callback?code=c&state=${state}`, { cookie });
  assert.equal(done.headers.get('location'), '/');
  const session = done.headers.getSetCookie().find((c) => c.startsWith('__Host-session=')).split(';')[0];
  if (!agrees) return session;
  assert.equal((await call('/api/agree', { method: 'POST', cookie: session, body: JSON.stringify({ version: TERMS }) })).status, 200);
  return session;
}

const bad = await call('/auth/google/callback?code=c&state=x', { cookie: '__Host-state=google.y' });
assert.equal(bad.headers.get('location'), '/?signin=failed', 'wrong state is rejected');
assert.equal((await call('/api/designs')).status, 401);
assert.deepEqual((await (await call('/api/me')).json()).providers, ['google', 'github']);

const one = await signIn('google');
person = 2;
const two = await signIn('github');
assert.deepEqual((await (await call('/api/me', { cookie: one })).json()).user, { name: 'Person 1', provider: 'google' });

// A small .tbh: stored or deflated entries, as any zip writer would.
function tbh(files, deflate = false) {
  const parts = [];
  const directory = [];
  let at = 0;
  for (const [name, value] of Object.entries(files)) {
    const plain = Buffer.from(JSON.stringify(value));
    const body = deflate ? deflateRawSync(plain) : plain;
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(deflate ? 8 : 0, 4);
    common.writeUInt32LE(body.length, 14);
    common.writeUInt32LE(plain.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, Buffer.from(name), body]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    directory.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, Buffer.from(name)]));
    parts.push(local);
    at += local.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length, 10);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, ...directory, end]));
}
const dde = {
  id: 'c1', label: 'X60001', partNumber: '7 808-123', manufacturer: 'BMW', description: 'DDE plug', gender: 'female',
  pins: [{ id: 'p1', label: '1', circuitText: 'Injector 1', notes: 'n' }, { id: 'p2', label: '2', circuitText: '' }],
};
const wire = { baseColor: 'RED', stripeColor: 'WHT', gauge: { value: 0.75, system: 'mm2' },
  endA: { type: 'pin', connectorId: 'c1', pinId: 'p1' }, endB: { type: 'free', freeEndId: 'f' } };
const zip = tbh({ 'connectors.json': [dde], 'wires.json': [wire] });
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
const details = { vehicle: 'Tacoma', engine: 'M57', description: '100% mine', status: 'untested', facts: 'yes' };
assert.equal((await send(`/api/designs/${id}/share`, one, 'PUT', { ...details, facts: undefined })).status, 400, 'says whose it is');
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
const oem = { make: 'BMW', model: 'X5', chassis: 'E70', engine: 'M57', years: '2009-2010', description: 'DDE side', status: 'measured', facts: 'yes' };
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

// Connector search, over approved templates only.
const connectors = async (q) => (await (await call(`/api/connectors?q=${encodeURIComponent(q)}`)).json()).connectors;
const [hit] = await connectors('7808123');
assert.deepEqual([hit.label, hit.vehicle, hit.engine, hit.template], ['X60001', 'BMW X5 E70 2009-2010', 'M57', template]);
assert.deepEqual(hit.pins[0], { label: '1', circuit: 'Injector 1', wires: 'RED/WHT 0.75 mm2', notes: 'n' });
assert.equal((await connectors('7 808 123')).length, 1, 'spacing does not matter');
assert.equal((await connectors('e70 m57 x60001')).length, 1);
for (const none of ['', 'e46', '7808124']) assert.equal((await connectors(none)).length, 0, none);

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
const fixed = tbh({ 'connectors.json': [{ ...dde, label: 'X60002' }] }, true);
await put(one, fixed);
assert.deepEqual(await bytes(`/api/factory/${template}`), [...zip]);
await send(submitPath, one, 'POST', { ...oem, years: '2009-2013' });
assert.equal((await factory(undefined)).length, 1, 'old version stays listed');
await send(`/api/factory/${(await factory(two))[0].id}/approve`, two, 'POST');
[listed] = await factory(undefined);
assert.deepEqual([listed.id, listed.revision, listed.down, listed.comments], [template, 2, 0, 1]);
assert.deepEqual(await bytes(`/api/factory/${template}`), [...fixed]);
assert.deepEqual((await connectors('bmw')).map((c) => [c.label, c.template]), [['X60002', template]], 'index follows');
const fork = await (await send(`/api/factory/${template}/copy`, two, 'POST')).json();
await send(`/api/designs/${fork.id}/share`, two, 'PUT', details);
assert.equal((await found('')).find((d) => d.id === fork.id).based_on_author, 'Person 1');
await send(`/api/shared/${fork.id}/vote`, one, 'POST', { value: 1 });
assert.equal((await found(''))[0].up, 1);
await send(`/api/designs/${id}`, one, 'DELETE');
assert.equal((await factory(undefined)).length, 1, 'approved template outlives the design');
assert.equal(await status(`/api/factory/${template}/remove`, one, 'POST'), 200, 'author can withdraw it');
for (const table of ['factory', 'comments', 'factory_connectors']) assert.equal(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0);

// Files that are no real .tbh cannot become templates.
for (const broken of [new Uint8Array([0x50, 0x4b, 3, 4, 9]), tbh({ 'connectors.json': [] }), tbh({ 'connectors.json': 5 })]) {
  const odd = await (await put(one, broken)).json();
  assert.equal(await status(`/api/designs/${odd.id}/factory`, one, 'POST', oem), 400);
}

// Blocks: private until the moderator (two) approves them.
const blockData = { connectors: [dde], wires: [], splices: [{ id: 's' }], freeEnds: [], ports: [{ name: 'CAN high', end: { type: 'pin', connectorId: 'c1', pinId: 'p1' } }] };
const gearbox = { name: '6HP28', kind: 'trans', status: 'measured', fits: 'E70', note: '', source: 'mine', data: blockData };
const blocksSeen = async (cookie, q = '') => (await (await call(`/api/blocks?q=${encodeURIComponent(q)}`, { cookie })).json()).blocks;
assert.equal(await status('/api/blocks', undefined, 'POST', gearbox), 401);
for (const wrong of [
  { ...gearbox, name: ' ' }, { ...gearbox, kind: 'x' }, { ...gearbox, status: '' }, { ...gearbox, data: null }, { ...gearbox, data: { ...blockData, connectors: [] } },
  { ...gearbox, data: { ...blockData, wires: [{ id: 'w', endA: { type: 'splice', spliceId: 's' }, endB: { type: 'splice', spliceId: 'gone' } }] } },
  { ...gearbox, data: { ...blockData, connectors: [dde, dde] } }, { ...gearbox, data: { ...blockData, ports: [{ name: 'x', end: null }] } },
]) assert.equal(await status('/api/blocks', one, 'POST', wrong), 400);
assert.equal(await status('/api/blocks', one, 'POST', { ...gearbox, note: 'x'.repeat(1_100_000) }), 413);
const { id: blockId } = await (await send('/api/blocks', one, 'POST', gearbox)).json();
const blockPath = `/api/blocks/${blockId}`;
assert.deepEqual([(await blocksSeen(one)).length, (await blocksSeen(two)).length, (await blocksSeen()).length], [1, 0, 0]);
assert.deepEqual([(await blocksSeen(one))[0].plugs, (await blocksSeen(one))[0].pins, 'data' in (await blocksSeen(one))[0]], [1, 2, false]);
assert.equal((await call(blockPath, { cookie: two })).status, 404, 'not even the moderator reads a private one');
assert.equal(await status(`${blockPath}/submit`, two, 'POST'), 404);
assert.equal(await status(`${blockPath}/submit`, one, 'POST', { facts: 'yes' }), 200);
assert.equal(await status(`${blockPath}/submit`, one, 'POST', { facts: 'yes' }), 409);
assert.equal((await (await call('/api/me', { cookie: two })).json()).waitingBlocks, 1);
assert.equal((await blocksSeen()).length, 0, 'not listed before approval');
assert.equal(await status(`${blockPath}/approve`, one, 'POST'), 403);
await send(`${blockPath}/decline`, two, 'POST', { note: 'Which year?' });
assert.deepEqual([(await blocksSeen(one))[0].state, (await blocksSeen(one))[0].reply], ['declined', 'Which year?']);
await send(`${blockPath}/submit`, one, 'POST', { facts: 'yes' });
assert.equal(await status(`${blockPath}/approve`, two, 'POST'), 200);
assert.equal((await blocksSeen(undefined, '6hp trans e70')).length, 1);
assert.equal((await blocksSeen(undefined, '8hp')).length, 0);
assert.deepEqual((await (await call(blockPath)).json()).data, { ...blockData, cables: [] });
assert.equal(await status(blockPath, undefined, 'DELETE'), 401);

// Newer versions: of an approved block they wait for the moderator, and the one before is kept.
const newer = { ...blockData, connectors: [{ ...dde, pins: [{ ...dde.pins[0], circuitText: 'Injector 2' }] }] };
const at = async (cookie, more = '') => (await call(`${blockPath}${more}`, { cookie })).json();
assert.equal(await status(blockPath, two, 'PUT', { data: newer, change: 'x' }), 403);
assert.equal(await status(blockPath, one, 'PUT', { data: newer, change: '' }), 400);
assert.equal(await status(blockPath, one, 'PUT', { data: blockData, change: 'same' }), 400);
assert.deepEqual(await (await send(blockPath, one, 'PUT', { data: newer, change: 'Pin 1 was wrong', facts: 'yes' })).json(), { waiting: true });
const versionsOf = async (cookie, ids = blockId) => (await (await call(`/api/blocks/versions?ids=${ids}`, { cookie })).json()).blocks;
assert.equal((await versionsOf())[0].revision, 1, 'nobody gets it before approval');
assert.equal((await call(`${blockPath}?next`)).status, 404);
assert.equal((await at(two, '?next')).data.connectors[0].pins[0].circuitText, 'Injector 2');
assert.deepEqual([(await blocksSeen(two))[0].waiting, (await blocksSeen())[0].waiting], [1, 0]);
assert.equal((await (await call('/api/me', { cookie: two })).json()).waitingBlocks, 1);
await send(`${blockPath}/decline`, two, 'POST', { note: 'Sure?' });
assert.deepEqual([(await at()).revision, (await blocksSeen(one))[0].state, (await blocksSeen(one))[0].reply], [1, 'approved', 'Sure?']);
await send(blockPath, one, 'PUT', { data: newer, change: 'Pin 1 was wrong', facts: 'yes' });
assert.equal(await status(`${blockPath}/approve`, two, 'POST'), 200);
assert.deepEqual(await versionsOf(undefined, `${blockId},x,' OR 1=1`), [{ id: blockId, name: '6HP28', revision: 2, change: 'Pin 1 was wrong' }]);
assert.deepEqual([(await at()).data.connectors[0].pins[0].circuitText, (await at(undefined, '?revision=1')).data.connectors[0].pins[0].circuitText], ['Injector 2', 'Injector 1']);
assert.equal((await call(`${blockPath}?revision=7`)).status, 404);
await send(blockPath, two, 'DELETE');
assert.deepEqual([(await blocksSeen()).length, (await blocksSeen(one))[0].state], [0, 'private'], 'taken off the list, still its author\'s');
assert.equal(await status(blockPath, one, 'DELETE'), 200);
assert.equal((await blocksSeen(one)).length, 0);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM block_versions').get().n, 0);

// What goes wrong: counted, with nothing about who it was, for the moderator only.
const problems = async () => (await (await call('/api/errors', { cookie: two })).json()).errors;
const oops = { message: 'Could not open "Brandon\'s Tacoma" for a.b@c.com', stack: 'f@https://example.test/shell.js?v=1:3:4\ng@https://example.test/a/b.js:5:6', page: 'edit', version: 'v1', browser: 'Chrome 140, Windows', user: 'Person 1' };
assert.equal(await status('/api/errors', undefined, 'POST', oops), 200);
await send('/api/errors', one, 'POST', { ...oops, stack: oops.stack.replace(':3:4', ':9:9') });
let [first, ...others] = await problems();
assert.deepEqual([first.count, others.length, first.message], [2, 0, 'Could not open "..." for (email)']);
assert.equal(first.place, 'f@shell.js:9:9\ng@b.js:5:6');
assert.ok(!/Person|Brandon|example\.test/.test(JSON.stringify(first)));
assert.equal((await call('/api/errors', { cookie: one })).status, 404);
assert.equal((await call('/api/errors')).status, 404);
assert.equal(await status('/api/errors', undefined, 'POST', {}), 400);
assert.equal((await (await call('/api/me', { cookie: two })).json()).problems, 1);
await send(`/api/errors/${first.id}`, two, 'POST', {});
assert.equal((await (await call('/api/me', { cookie: two })).json()).problems, 0);
await send('/api/errors', undefined, 'POST', oops);
assert.equal((await problems())[0].fixed, 'v1', 'an old page open somewhere does not open it again');
await send('/api/errors', undefined, 'POST', { ...oops, version: 'v2' });
assert.equal((await problems())[0].fixed, '', 'a newer version with it does');
await send(`/api/errors/${first.id}`, two, 'DELETE');
assert.equal((await problems()).length, 0);
// A fault in the server is noted too, and answered plainly.
const { prepare } = env.DB;
const quiet = console.error;
console.error = () => {};
env.DB.prepare = (sql) => { if (sql.includes('FROM factory_connectors AS c')) throw new Error('D1 is down'); return prepare(sql); };
const broke = await call('/api/connectors?q=bmw');
assert.deepEqual([broke.status, (await broke.json()).error.startsWith('Something went wrong on our side')], [500, true]);
env.DB.prepare = prepare;
console.error = quiet;
[first] = await problems();
assert.deepEqual([first.kind, first.message, first.page], ['server', 'D1 is down', 'GET /api/connectors']);
for (let n = 0; n < 25; n++) await send('/api/errors', undefined, 'POST', oops);
assert.equal(await status('/api/errors', undefined, 'POST', oops), 429);

// Earlier saves: the last ten, for the owner only.
const { id: kept } = await (await call('/api/designs?name=Kept', { method: 'PUT', cookie: one, body: zip })).json();
const saves = [];
for (let n = 0; n < 12; n++) {
  saves.push(tbh({ 'connectors.json': [{ ...dde, label: `N${n}` }] }));
  await call('/api/designs?name=Kept', { method: 'PUT', cookie: one, body: saves[n] });
}
const history = (await (await call(`/api/designs/${kept}/versions`, { cookie: one })).json()).versions;
assert.equal(history.length, 10);
assert.deepEqual(await bytes(`/api/designs/${kept}/versions/${history[0].id}`, one), [...saves[10]]);
assert.deepEqual(await bytes(`/api/designs/${kept}/versions/${history[9].id}`, one), [...saves[1]]);
assert.equal((await call(`/api/designs/${kept}/versions`, { cookie: two })).status, 404);
assert.equal((await call(`/api/designs/${kept}/versions/${history[0].id}`, { cookie: two })).status, 404);
// Over the storage limit the oldest go first (29 designs of 1.4 MB leave no room).
const big = new Uint8Array(1_400_000);
big.set(zip);
for (let n = 0; n < 28; n++) await call(`/api/designs?name=Big${n}`, { method: 'PUT', cookie: one, body: big });
await call('/api/designs?name=Big0', { method: 'PUT', cookie: one, body: big });
assert.equal((await (await call(`/api/designs/${kept}/versions`, { cookie: one })).json()).versions.length, 0);

// Bench notes: private to each person, merged key by key.
const notes = async (cookie) => (await (await call(`/api/bench/${kept}`, { cookie })).json()).notes;
assert.deepEqual(await notes(one), {});
await send(`/api/bench/${kept}`, one, 'PUT', { 'c p': { plan: 'keep', done: false }, 'wire w': { fuse: 5, amps: 0 } });
await send(`/api/bench/${kept}`, one, 'PUT', { 'c p': { plan: '', done: true }, 'wire w': null });
assert.deepEqual(await notes(one), { 'c p': { plan: '', done: true } });
assert.deepEqual(await notes(two), {});
assert.equal(await status(`/api/bench/${kept}`, undefined, 'PUT', {}), 401);
assert.equal(await status(`/api/bench/${kept}`, one, 'PUT', [1]), 400);
assert.equal(await status(`/api/bench/${kept}`, one, 'PUT', { a: 'x'.repeat(399_990) }), 413);
await send(`/api/bench/${kept}`, two, 'PUT', { a: 1 });
await send(`/api/designs/${kept}`, one, 'DELETE');
assert.deepEqual(await notes(two), {}, 'gone with the design');
await send(`/api/bench/${kept}`, one, 'PUT', { a: 1 });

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
for (const table of ['factory', 'comments', 'votes', 'factory_connectors', 'versions', 'bench']) assert.equal(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
// Sharing is for facts: long texts are asked about, very long ones refused, and what a notice took down stays down.
{
  person = 1;
  const ann = await signIn('google');
  person = 2;
  const mod = await signIn('github');
  env.ADMIN_USER = sqlite.prepare("SELECT id FROM users WHERE provider = 'github'").get().id;
  const make = async (name, notes = '', code = '') =>
    (await (await call(`/api/designs?name=${name}`, { method: 'PUT', cookie: ann, body: tbh({ 'connectors.json': [{ ...dde, notes, factoryCode: code }], 'wires.json': [] }) })).json()).id;
  const shareIt = (design, more = {}) => send(`/api/designs/${design}/share`, ann, 'PUT', { ...details, ...more });
  const wordy = await make('Wordy', 'Check the plug. '.repeat(20)); // 16 letters x 20 = 320, trimmed to 319: over 240
  const asked = await shareIt(wordy);
  assert.equal(asked.status, 409);
  assert.match((await asked.json()).long[0], /^"Check the plug\./);
  assert.equal((await shareIt(wordy, { own: 'yes' })).status, 200);
  const book = await make('Book', 'Check the plug. '.repeat(70)); // 1119 letters: over 1000
  assert.equal((await shareIt(book, { own: 'yes' })).status, 400, 'too long whoever wrote it');

  // The maker's code is found, and stays with the plug.
  const coded = await make('Coded', '', 'X20008');
  assert.equal(await status(`/api/designs/${coded}/factory`, ann, 'POST', oem), 200);
  const { id: copyId } = sqlite.prepare("SELECT id FROM factory WHERE state = 'pending'").get();
  assert.equal(await status(`/api/factory/${copyId}/approve`, mod, 'POST'), 200);
  assert.deepEqual((await connectors('x20008')).map((c) => c.code), ['X20008']);

  assert.equal((await call('/api/notices', { cookie: ann })).status, 404);
  assert.equal(await status(`/api/shared/${wordy}/remove`, mod, 'POST', { copyright: 'Acme, their text' }), 200);
  assert.equal((await shareIt(wordy, { own: 'yes' })).status, 403, 'not shared again');
  const mine = (await (await call('/api/designs', { cookie: ann })).json()).designs;
  assert.equal(mine.find((d) => d.id === wordy).takedown, 'Acme, their text', 'the author is told');
  assert.equal((await shareIt(coded)).status, 200, 'other designs can still be shared');
  assert.equal(await status(`/api/factory/${copyId}/remove`, mod, 'POST', { copyright: 'Acme' }), 200);
  assert.equal(await status(`/api/designs/${coded}/factory`, ann, 'POST', oem), 403, 'nor sent again as a new copy');
  assert.equal(await status(`/api/shared/${coded}/remove`, mod, 'POST'), 200);
  const { id: third } = await (await send('/api/blocks', ann, 'POST', gearbox)).json();
  await send(`/api/blocks/${third}/submit`, ann, 'POST', { facts: 'yes' });
  await send(`/api/blocks/${third}/approve`, mod, 'POST');
  assert.equal(await status(`/api/blocks/${third}`, mod, 'DELETE', { copyright: 'Acme' }), 200);
  const fresh = await make('Fresh');
  assert.equal((await shareIt(fresh)).status, 403, 'three notices');
  // Neither a new account nor deleting this one shakes them off; the moderator can take one back.
  await call('/api/account', { method: 'DELETE', cookie: ann });
  person = 1;
  const back = await signIn('google');
  const again = (await (await call('/api/designs?name=Again', { method: 'PUT', cookie: back, body: zip })).json()).id;
  assert.equal(await status(`/api/designs/${again}/share`, back, 'PUT', details), 403);
  const { notices } = await (await call('/api/notices', { cookie: mod })).json();
  assert.equal(notices.length, 3);
  assert.equal(await status(`/api/notices/${notices[0].id}`, mod, 'DELETE'), 200);
  assert.equal(await status(`/api/designs/${again}/share`, back, 'PUT', details), 200);
}
// Before agreeing to the Terms, a signed-in person can read and leave, and nothing of theirs is taken in.
{
  person = 9;
  const eve = await signIn('github', false);
  const me = async () => (await (await call('/api/me', { cookie: eve })).json()).terms;
  assert.deepEqual(await me(), { version: TERMS, agreed: false, before: false });
  const saving = () => call('/api/designs?name=Eve', { method: 'PUT', cookie: eve, body: zip });
  assert.equal((await saving()).status, 403);
  assert.equal(await status('/api/blocks', eve, 'POST', gearbox), 403);
  assert.equal((await call('/api/designs', { cookie: eve })).status, 200);
  assert.equal(await status('/api/agree', eve, 'POST', { version: 'old' }), 409);
  assert.equal(await status('/api/agree', undefined, 'POST', { version: TERMS }), 401);
  assert.equal(await status('/api/agree', eve, 'POST', { version: TERMS }), 200);
  assert.equal((await saving()).status, 200);
  sqlite.exec("UPDATE agreements SET version = 'older'");
  assert.deepEqual(await me(), { version: TERMS, agreed: false, before: true }, 'asked again after a change');
  assert.equal((await saving()).status, 403);
  assert.equal((await call('/api/account', { method: 'DELETE', cookie: eve })).status, 200, 'leaving needs no agreement');
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM agreements WHERE user_id NOT IN (SELECT id FROM users)').get().n, 0);
}
// The app is stored compressed and sent as it is.
{
  const ASSETS = { fetch: async (request) => new URL(request.url).pathname === '/engine-0123456789ab.wasm.gz' ? new Response('packed') : new Response('', { status: 404 }) };
  const ask = (path, method = 'GET') => worker.fetch(new Request(site + path, { method }), { ASSETS });
  const sent = await ask('/engine-0123456789ab.wasm');
  assert.equal(sent.headers.get('Content-Encoding'), 'gzip');
  assert.equal(sent.headers.get('Content-Type'), 'application/wasm');
  assert.equal(await sent.text(), 'packed');
  assert.equal((await ask('/engine-ffffffffffff.wasm')).status, 404);
  assert.equal((await ask('/engine-0123456789ab.wasm', 'POST')).status, 404);
}
// project2.build shows its own front page and the files that page needs, and nothing of Loomwerks.
{
  const ASSETS = { fetch: async (request) => new Response(new URL(request.url).pathname) };
  const ask = (path) => worker.fetch(new Request(`https://project2.build${path}`), { ASSETS });
  assert.equal(await (await ask('/')).text(), '/project2');
  assert.equal(await (await ask('/fonts/barlow-latin-400-normal.woff2')).text(), '/fonts/barlow-latin-400-normal.woff2');
  for (const path of ['/edit', '/api/me', '/auth/github']) assert.equal((await ask(path)).headers.get('Location'), 'https://project2.build/');
}
// The former address sends pages on, and people coming back from GitHub, who was only told that one.
{
  const ASSETS = { fetch: async () => new Response('page') };
  const ask = (address, cookie, method = 'GET') => worker.fetch(new Request(address, { method, headers: cookie ? { cookie } : {} }), { ...env, ASSETS });
  const [was, is] = ['https://harness.project2.build', 'https://loomwerks.project2.build'];
  for (const path of ['/', '/edit?shared=1&name=a%20b', '/bench.html?designs=2', '/terms', '/auth/github', '/auth/github/callback?code=c&state=s'])
    assert.equal((await ask(was + path)).headers.get('location'), is + path);
  for (const path of ['/edit?former', '/kit.js']) assert.equal(await (await ask(was + path)).text(), 'page');
  assert.equal((await ask(`${was}/api/me`)).status, 200, 'the page reader and old open tabs keep working');
  assert.equal(await (await ask(`${is}/`)).text(), 'page');
  const start = await ask(`${is}/auth/github`);
  const to = new URL(start.headers.get('location'));
  assert.equal(to.searchParams.get('redirect_uri'), `${was}/auth/github/callback`);
  const through = await ask(`${was}/auth/github/callback?code=c&state=${to.searchParams.get('state')}`);
  person = 5;
  const done = await ask(through.headers.get('location'), start.headers.getSetCookie()[0].split(';')[0]);
  assert.equal(done.headers.get('location'), '/');
  assert.ok(done.headers.getSetCookie().some((c) => c.startsWith('__Host-session=')), 'signed in at the new address');
}
console.log('all server tests passed');
