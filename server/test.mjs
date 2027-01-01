// SPDX-License-Identifier: GPL-3.0-or-later
// Run with: node server/test.mjs  (Node 22+). D1 is stood in for by node:sqlite and the
// sign-in providers by a fake fetch.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { deflateRawSync } from 'node:zlib';
import { BUILT_IN } from './blocks.js';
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

// Modules. `two` is the moderator from here on.
const send = (path, cookie, method, body) => call(path, { method, cookie, body: body && JSON.stringify(body) });
const status = async (path, cookie, method, body) => (await send(path, cookie, method, body)).status;
const bytes = async (path, cookie) => [...new Uint8Array(await (await call(path, { cookie })).arrayBuffer())];
env.ADMIN_USER = sqlite.prepare("SELECT id FROM users WHERE provider = 'github'").get().id;
const reply = async (path, cookie) => (await call(path, { cookie })).json();
const seen = async (cookie, query = '') => (await reply(`/api/modules?${query}`, cookie)).modules;
const form = (about, file) => {
  const body = new FormData();
  body.append('about', JSON.stringify(about));
  if (file) body.append('file', new Blob([file]), 'x.tbh');
  return body;
};
const bring = (path, cookie, method, about, file) => call(path, { method, cookie, body: form(about, file) });

// Those that come with the site are there without anyone doing anything, a few with each request, and only once.
for (let n = 0; n < BUILT_IN.length / 3; n++) await seen();
const site19 = await seen();
assert.equal(site19.length, BUILT_IN.length);
assert.deepEqual([...new Set(site19.map((m) => `${m.author} ${m.origin} ${m.official} ${m.revision} ${m.mine}`))], ['project2.build stock 1 1 0']);
assert.equal((await seen(undefined, 'q=transmission%20turbolamik')).length, 1);
assert.equal((await seen(undefined, 'q=4-1437290-1')).length, 3, 'by part number');
assert.equal((await seen(undefined, 'kind=power')).length, BUILT_IN.filter((m) => m.kind === 'power').length);
const [official] = await seen(undefined, 'q=turbolamik');

const parts = { connectors: [dde], wires: [], splices: [{ id: 's' }], freeEnds: [], ports: [{ name: 'CAN high', end: { type: 'pin', connectorId: 'c1', pinId: 'p1' } }] };
const gearbox = { name: '6HP28', kind: 'trans', status: 'measured', fits: 'E70', about: 'Gearbox side', source: 'mine', visibility: 'private', origin: 'stock', data: parts };
assert.equal((await bring('/api/modules', undefined, 'POST', gearbox)).status, 401);
for (const wrong of [
  { name: ' ' }, { kind: 'x' }, { kind: 'toString' }, { status: '' }, { visibility: undefined }, { visibility: '' }, { origin: undefined }, { data: null }, { data: { ...parts, connectors: [] } },
  { data: { ...parts, wires: [{ id: 'w', endA: { type: 'splice', spliceId: 's' }, endB: { type: 'splice', spliceId: 'gone' } }] } },
  { data: { ...parts, connectors: [dde, dde] } }, { data: { ...parts, ports: [{ name: 'x', end: null }] } },
]) assert.equal((await bring('/api/modules', one, 'POST', { ...gearbox, ...wrong })).status, 400, JSON.stringify(wrong).slice(0, 80));
assert.equal((await bring('/api/modules', one, 'POST', { ...gearbox, about: 'x'.repeat(2_600_000) })).status, 413);
const { id: boxId } = await (await bring('/api/modules', one, 'POST', gearbox)).json();
const box = `/api/modules/${boxId}`;
const own = async (cookie, query = 'from=mine') => (await seen(cookie, query));
assert.deepEqual([(await own(one)).length, (await own(two)).length, (await seen(one)).length, (await seen(two)).length], [1, 0, BUILT_IN.length + 1, BUILT_IN.length]);
assert.deepEqual([(await own(one))[0].plugs, (await own(one))[0].pins, 'data' in (await own(one))[0]], [1, 2, false]);
assert.equal((await call(box, { cookie: two })).status, 404, 'not even the moderator reads a private one');
assert.equal(await status(`${box}/fork`, two, 'POST', { visibility: 'private' }), 404);

// Public at once, with nobody to wait for.
const told = { ...gearbox, data: undefined };
assert.equal(await status(`${box}/about`, two, 'PUT', { ...told, visibility: 'public' }), 404);
assert.equal(await status(`${box}/about`, one, 'PUT', { ...told, visibility: 'public', fits: 'BMW E70 X5' }), 200);
assert.equal((await seen(undefined, 'q=6hp%20transmission%20e70')).length, 1);
assert.equal((await seen(undefined, 'q=6hp&origin=modified')).length, 0);
assert.equal((await seen(undefined, 'q=zz9')).length, 0);
assert.deepEqual((await reply(box)).data, { ...parts, cables: [] });

// Connector search, over public modules only.
const connectors = async (q) => (await reply(`/api/connectors?q=${encodeURIComponent(q)}`)).connectors;
const [hit] = await connectors('7808123');
assert.deepEqual([hit.label, hit.name, hit.fits, hit.module, hit.author], ['X60001', '6HP28', 'BMW E70 X5', boxId, 'Person 1']);
for (const [q, n] of [['7 808 123', 1], ['e70 x60001', 1], ['', 0], ['e46', 0], ['7808124', 0]]) assert.equal((await connectors(q)).length, n, q);

// A fork: needs public or private chosen, starts as what it came from, and says who made that.
assert.equal(await status(`${box}/fork`, undefined, 'POST', { visibility: 'public' }), 401);
assert.equal(await status(`${box}/fork`, two, 'POST', {}), 400);
const { id: forkId } = await (await send(`${box}/fork`, two, 'POST', { name: 'Tacoma gearbox', visibility: 'public' })).json();
const fork = `/api/modules/${forkId}`;
const tag = async (path = fork, cookie = two) => {
  const m = await reply(path, cookie);
  return [m.origin, m.changed, m.behind];
};
assert.deepEqual(await tag(), ['stock', 0, 0]);
let forked = await reply(fork);
assert.deepEqual([forked.fork_name, forked.fork_author, forked.fork_of, forked.status, forked.fits], ['6HP28', 'Person 1', boxId, 'untested', 'BMW E70 X5']);
assert.equal((await reply(box)).forked[0].id, forkId);
assert.equal((await seen(undefined, 'q=6hp28'))[0].forks, 1);

// A note does not make it modified; moving a function to another pin does, and moving it back undoes that.
const edited = (change) => {
  const data = structuredClone(parts);
  change(data.connectors[0]);
  return data;
};
const renew = (path, cookie, data, change = 'x') => bring(path, cookie, 'PUT', { data, change });
assert.equal((await renew(fork, one, parts)).status, 403);
assert.equal((await renew(fork, two, edited((c) => (c.pins[0].notes = 'mine')), '')).status, 400, 'says what changed');
await renew(fork, two, edited((c) => (c.pins[0].notes = 'mine')));
assert.deepEqual(await tag(), ['stock', 0, 0]);
await renew(fork, two, edited((c) => (c.pins[1].circuitText = 'Injector 2')), 'Pin 2 named');
assert.deepEqual(await tag(), ['modified', 1, 0]);
assert.equal(await status(`${fork}/about`, two, 'PUT', { ...told, name: 'Tacoma gearbox', visibility: 'public', origin: 'stock' }), 200);
assert.deepEqual(await tag(), ['modified', 1, 0], 'the owner of a fork cannot call it stock');
assert.equal((await seen(undefined, 'origin=modified')).length, 1);

// Suggesting it to the original.
assert.equal(await status(`${fork}/suggest`, one, 'POST', { note: 'x' }), 403);
assert.equal(await status(`${fork}/suggest`, two, 'POST', { note: ' ' }), 400);
assert.equal(await status(`${fork}/suggest`, two, 'POST', { note: 'first' }), 200);
assert.equal(await status(`${fork}/suggest`, two, 'POST', { note: 'Measured pin 2' }), 200);
const asked = async (path = box, cookie = one) => (await reply(path, cookie)).suggested;
assert.deepEqual((await asked()).map((s) => [s.note, s.author, s.state]), [['Measured pin 2', 'Person 2', 'open']], 'the newer takes the place of the older');
assert.equal((await asked(box, null)).length, 0);
assert.equal((await reply('/api/me', one)).suggestions, 1);
assert.equal((await reply('/api/me', two)).suggestions, 0);
let idea = `${box}/suggestions/${(await asked())[0].id}`;
assert.equal((await call(idea)).status, 404);
assert.equal((await reply(idea, one)).data.connectors[0].pins[1].circuitText, 'Injector 2');
assert.equal(await status(`${idea}/accept`, two, 'POST'), 403);
assert.equal(await status(`${idea}/decline`, one, 'POST', { reply: 'Which year?' }), 200);
assert.deepEqual([(await asked(box, two))[0].state, (await asked(box, two))[0].reply], ['declined', 'Which year?']);
assert.equal(await status(`${idea}/accept`, one, 'POST'), 409);

// The original moves on: the fork is behind by as many versions, and can take them or not.
await renew(box, one, edited((c) => (c.pins[0].circuitText = 'Injector 4')), 'Pin 1 was wrong');
await renew(box, one, edited((c) => (c.pins[0].circuitText = 'Injector 5')), 'Again');
assert.deepEqual(await tag(), ['modified', 1, 2]);
assert.equal(await status(`${fork}/suggest`, two, 'POST', { note: 'old' }), 409, 'catch up first');
assert.deepEqual((await reply(box)).versions.map((v) => [v.revision, v.change]), [[3, 'Again'], [2, 'Pin 1 was wrong'], [1, '']]);
assert.equal((await reply(`${box}?revision=1`)).data.connectors[0].pins[0].circuitText, 'Injector 1');
assert.equal((await call(`${box}?revision=9`)).status, 404);
assert.equal((await call(`${fork}?revision=0`)).status, 404, 'what a fork is measured by is for its owner');
assert.equal((await reply(`${fork}?revision=0`, two)).data.connectors[0].pins[0].circuitText, 'Injector 1');
assert.equal(await status(`${fork}/sync`, two, 'POST', {}), 400);
await send(`${fork}/sync`, two, 'POST', { take: 'mine' });
assert.deepEqual(await tag(), ['modified', 1, 0]);
assert.equal(await status(`${fork}/sync`, two, 'POST', { take: 'theirs' }), 409);
assert.deepEqual((await reply(`/api/modules/versions?ids=${boxId},x,' OR 1=1`)).modules, [{ id: boxId, name: '6HP28', revision: 3 }]);

// Accepted: a new version of the original in the other's words, and the fork is level with it again.
await send(`${fork}/suggest`, two, 'POST', { note: 'Pin 2 is injector 2' });
idea = `${box}/suggestions/${(await asked()).find((s) => s.state === 'open').id}`;
assert.equal(await status(`${idea}/accept`, one, 'POST'), 200);
assert.equal((await reply(box)).versions[0].change, 'Person 2 suggested: Pin 2 is injector 2');
assert.deepEqual([(await reply(box)).origin, await tag()], ['stock', ['stock', 0, 0]]);
// One that the original has moved past is not taken, since that would undo what came after.
await renew(fork, two, edited((c) => (c.pins[0].circuitText = 'Relay')));
await send(`${fork}/suggest`, two, 'POST', { note: 'late' });
await renew(box, one, parts, 'Back');
idea = `${box}/suggestions/${(await asked()).find((s) => s.state === 'open').id}`;
assert.equal((await reply(idea, one)).outdated, true);
assert.equal(await status(`${idea}/accept`, one, 'POST'), 409);
await send(`${fork}/sync`, two, 'POST', { take: 'theirs' });
assert.deepEqual([await tag(), (await reply(fork)).data], [['stock', 0, 0], { ...parts, cables: [] }]);

// The original's own tag changes: forks that match it follow.
await send(`${box}/about`, one, 'PUT', { ...told, visibility: 'public', origin: 'modified' });
assert.deepEqual(await tag(), ['modified', 0, 0]);
await send(`${box}/about`, one, 'PUT', { ...told, visibility: 'public' });
assert.deepEqual(await tag(), ['stock', 0, 0]);

// The site's own: anyone can fork one, and the moderator answers for it.
const { id: tcuId } = await (await send(`/api/modules/${official.id}/fork`, one, 'POST', { visibility: 'private' })).json();
const tcu = await reply(`/api/modules/${tcuId}`, one);
assert.deepEqual([tcu.fork_author, tcu.origin, tcu.data.connectors.length], ['project2.build', 'stock', official.plugs]);
tcu.data.connectors[0].pins[0].circuitText = 'Something else';
await renew(`/api/modules/${tcuId}`, one, tcu.data);
await send(`/api/modules/${tcuId}/suggest`, one, 'POST', { note: 'The maker changed it' });
assert.equal((await reply('/api/me', two)).suggestions, 1);
const [fix] = await asked(`/api/modules/${official.id}`, two);
assert.equal(await status(`/api/modules/${official.id}/suggestions/${fix.id}/accept`, two, 'POST'), 200);
assert.equal((await reply(`/api/modules/${official.id}`)).revision, 2);
assert.equal((await renew(`/api/modules/${official.id}`, two, parts)).status, 403);

// A whole harness keeps its file, and its pins are read out of that.
const whole = { ...gearbox, name: 'Loom', kind: 'harness', visibility: 'public', origin: 'modified', data: undefined };
const loomFile = tbh({ 'connectors.json': [{ ...dde, pins: [...dde.pins, { id: 'p3', label: '3', circuitText: 'CAN low' }] }], 'wires.json': [{ ...wire, id: 'w', name: 'x', routeSegmentIds: ['r'] }], 'freeEnds.json': [{ id: 'f', kind: 'eyelet' }] }, true);
const { id: loomId } = await (await bring('/api/modules', one, 'POST', whole, loomFile)).json();
assert.deepEqual(await bytes(`/api/modules/${loomId}/file`), [...loomFile]);
const loom = await reply(`/api/modules/${loomId}`);
assert.deepEqual([loom.harness, loom.data.ports.map((p) => p.name), loom.data.wires[0].routeSegmentIds], [1, ['CAN low'], []]);
assert.deepEqual((await connectors('x60001')).find((c) => c.name === 'Loom').pins[0], { label: '1', circuit: 'Injector 1', wires: 'RED/WHT 0.75 mm2', notes: 'n' });
assert.equal((await call(`${box}/file`)).status, 404);
const { id: loomFork } = await (await send(`/api/modules/${loomId}/fork`, two, 'POST', { visibility: 'private' })).json();
assert.deepEqual(await bytes(`/api/modules/${loomFork}/file`, two), [...loomFile]);
for (const broken of [new Uint8Array([0x50, 0x4b, 3, 4, 9]), tbh({ 'connectors.json': [] }), tbh({ 'connectors.json': 5 }), new Uint8Array(1_600_000)])
  assert.ok([400, 413].includes((await bring('/api/modules', one, 'POST', whole, broken)).status));

// The original goes: forks stay, and say where they came from.
await send(`/api/modules/${loomId}`, one, 'DELETE');
const left = await reply(`/api/modules/${loomFork}`, two);
assert.deepEqual([left.fork_of, left.behind, left.fork_name, left.fork_author], [null, null, 'Loom', 'Person 1']);
assert.equal(await status(`/api/modules/${loomFork}/sync`, two, 'POST', { take: 'theirs' }), 409);
await renew(`/api/modules/${loomFork}`, two, parts);
assert.deepEqual(await tag(`/api/modules/${loomFork}`), ['modified', 1, null], 'still measured against what it was forked from');

// Votes, comments and reports.
assert.equal(await status(`${box}/vote`, undefined, 'POST', { value: 1 }), 401);
assert.equal(await status(`${box}/vote`, one, 'POST', { value: 1 }), 403, 'not on your own');
assert.equal(await status(`${box}/vote`, two, 'POST', { value: 5 }), 400);
await send(`${box}/vote`, two, 'POST', { value: 1 });
await send(`${box}/vote`, two, 'POST', { value: -1 });
const [listed] = await seen(two, 'q=6hp28%20e70%20gearbox%20side&from=others');
assert.deepEqual([listed.up, listed.down, listed.vote], [0, 1, -1], 'one vote each');
assert.equal(await status(`${box}/comments`, two, 'POST', { text: ' ' }), 400);
await send(`${box}/comments`, two, 'POST', { place: 'X60001 pin 12', text: 'Should be red' });
const comments = async (cookie) => (await reply(`${box}/comments`, cookie)).comments;
assert.equal((await comments())[0].place, 'X60001 pin 12');
assert.deepEqual([(await comments(one))[0].removable, (await comments(two))[0].removable], [0, 1]);
assert.equal(await status(`/api/comments/${(await comments())[0].id}`, one, 'DELETE'), 404);
await send(`${fork}/report`, one, 'POST', { reason: 'wrong pin' });
assert.deepEqual([(await reply('/api/me', two)).reports, (await reply('/api/me', one)).reports], [1, 0]);
assert.deepEqual([(await reply(fork, one)).reports, (await reply(`${fork}/comments`, two)).reports], [0, ['wrong pin']]);
assert.equal(await status(`${fork}/clear`, one, 'POST'), 403);
await send(`${fork}/clear`, two, 'POST');
assert.equal((await reply('/api/me', two)).reports, 0);

// The moderator takes one off the lists; it stays its owner's, who is told why.
assert.equal(await status(`${box}/remove`, one, 'POST'), 403);
await send(`${box}/remove`, two, 'POST', { reason: 'Not a gearbox' });
assert.deepEqual([(await call(box)).status, (await reply(box, one)).notice], [404, 'Made private by the moderator: Not a gearbox']);
assert.equal((await reply(fork, two)).fork_of, null, 'a private original is not shown');
await send(`${box}/about`, one, 'PUT', { ...told, visibility: 'public' });
assert.equal((await reply(box, one)).notice, '');
assert.equal((await reply(fork, two)).behind, 0);

// Only so many made public in a day (20).
{
  const made = [];
  for (let n = 0; n < 20; n++) made.push((await (await bring('/api/modules', one, 'POST', { ...gearbox, name: `N${n}`, visibility: 'public' })).json()).id);
  assert.ok(made[17] && !made[19], 'two more were public already');
  assert.equal((await bring('/api/modules', one, 'POST', { ...gearbox, visibility: 'public' })).status, 429);
  const { id: quiet } = await (await bring('/api/modules', one, 'POST', gearbox)).json();
  assert.equal(await status(`/api/modules/${quiet}/about`, one, 'PUT', { ...told, visibility: 'public' }), 429);
  for (const x of [...made.filter(Boolean), quiet]) await send(`/api/modules/${x}`, one, 'DELETE');
}
// Twenty versions are kept, and never fewer than the newest and the one a fork is measured by.
for (let n = 0; n < 24; n++) await renew(fork, two, edited((c) => (c.pins[0].notes = `n${n}`)));
const numbers = sqlite.prepare('SELECT revision FROM module_versions WHERE module_id = ? ORDER BY revision').all(forkId).map((r) => r.revision);
assert.deepEqual([numbers.length, numbers[0], numbers.at(-1) - numbers[1]], [21, 0, 19]);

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
env.DB.prepare = (sql) => { if (sql.includes('FROM module_connectors AS c')) throw new Error('D1 is down'); return prepare(sql); };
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

// Some of everything is left behind for the account deletion below.
for (let n = 0; n < 20; n++) await send(`${fork}/comments`, one, 'POST', { text: 'hi' });
assert.equal(await status(`${fork}/comments`, one, 'POST', { text: 'hi' }), 429);
await send(`${fork}/vote`, one, 'POST', { value: 1 });
await send(`${box}/suggest`, one, 'POST', { note: 'x' });

await call('/api/logout', { method: 'POST', cookie: two });
assert.equal((await call('/api/designs', { cookie: two })).status, 401);
assert.equal((await call('/api/account', { method: 'DELETE', cookie: one })).status, 200);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM designs WHERE user_id = (SELECT id FROM users WHERE provider = \'google\')').get().n, 0);
assert.equal((await call('/api/designs', { cookie: one })).status, 401);
const rows = (table, where = '1') => sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get().n;
assert.equal(rows('modules', "user_id NOT IN (SELECT id FROM users)"), 0);
for (const [table, key] of [['module_versions', 'module_id'], ['module_files', 'module_id'], ['module_connectors', 'module_id'], ['suggestions', 'fork_id'], ['comments', 'item_id'], ['votes', 'item_id']])
  assert.equal(rows(table, `${key} NOT IN (SELECT id FROM modules)`), 0, table);
for (const table of ['comments', 'votes', 'suggestions']) assert.equal(rows(table, 'user_id NOT IN (SELECT id FROM users)'), 0, table);
for (const table of ['versions', 'bench']) assert.equal(rows(table), 0, table);
// What a copyright notice took down stays down, and three of them turn sharing off.
{
  person = 1;
  const ann = await signIn('google');
  person = 2;
  const mod = await signIn('github');
  env.ADMIN_USER = sqlite.prepare("SELECT id FROM users WHERE provider = 'github'").get().id;
  const make = async (name, code = '', cookie = ann) => (await (await bring('/api/modules', cookie, 'POST',
    { ...gearbox, name, visibility: 'public', data: { ...parts, connectors: [{ ...dde, factoryCode: code }] } })).json()).id;
  const open = (id, cookie = ann) => status(`/api/modules/${id}/about`, cookie, 'PUT', { ...told, visibility: 'public' });
  const coded = await make('Coded', 'X20008');
  assert.deepEqual((await connectors('x20008')).map((c) => c.code), ['X20008'], "the maker's code is found, and stays with the plug");
  assert.equal((await call('/api/notices', { cookie: ann })).status, 404);
  assert.equal(await status(`/api/modules/${coded}/remove`, mod, 'POST', { copyright: 'Acme, their text' }), 200);
  assert.equal(await open(coded), 403, 'not public again');
  assert.match((await reply(`/api/modules/${coded}`, ann)).notice, /Acme, their text/, 'the owner is told');
  const other = await make('Other');
  assert.ok(other, 'others can still be shared');
  const copy = (await (await send(`/api/modules/${other}/fork`, mod, 'POST', { visibility: 'public' })).json()).id;
  for (const id of [other, await make('Third')]) await send(`/api/modules/${id}/remove`, mod, 'POST', { copyright: 'Acme' });
  assert.equal((await call(`/api/modules/${copy}`)).status, 200, 'a notice is about the module it names, not its forks');
  assert.equal(await make('Fourth'), undefined, 'three notices');
  // Neither a new account nor deleting this one shakes them off; the moderator can take one back.
  await call('/api/account', { method: 'DELETE', cookie: ann });
  person = 1;
  const back = await signIn('google');
  assert.equal(await make('Again', '', back), undefined);
  const { notices } = await (await call('/api/notices', { cookie: mod })).json();
  assert.equal(notices.length, 3);
  assert.equal(await status(`/api/notices/${notices[0].id}`, mod, 'DELETE'), 200);
  assert.ok(await make('Again', '', back));
}
// Nobody can look like the site.
{
  const { fetch } = globalThis;
  globalThis.fetch = async (url) => (String(url).includes('token') ? fetch(url) : Response.json({ id: 77, login: 'x', name: 'Project2.Build' }));
  assert.equal((await reply('/api/me', await signIn('github'))).user.name, 'User');
  globalThis.fetch = fetch;
}
// Before agreeing to the Terms, a signed-in person can read and leave, and nothing of theirs is taken in.
{
  person = 9;
  const eve = await signIn('github', false);
  const me = async () => (await (await call('/api/me', { cookie: eve })).json()).terms;
  assert.deepEqual(await me(), { version: TERMS, agreed: false, before: false });
  const saving = () => call('/api/designs?name=Eve', { method: 'PUT', cookie: eve, body: zip });
  assert.equal((await saving()).status, 403);
  assert.equal((await bring('/api/modules', eve, 'POST', gearbox)).status, 403);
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
  const ASSETS = { fetch: async (request) => new URL(request.url).pathname in { '/engine-0123456789ab.wasm.gz': 1, '/engine-0123456789ab-2.part.gz': 1 } ? new Response('packed') : new Response('', { status: 404 }) };
  const ask = (path, method = 'GET') => worker.fetch(new Request(site + path, { method }), { ASSETS });
  const sent = await ask('/engine-0123456789ab.wasm');
  assert.equal(sent.headers.get('Content-Encoding'), 'gzip');
  assert.equal(sent.headers.get('Content-Type'), 'application/wasm');
  assert.equal(await sent.text(), 'packed');
  const part = await ask('/engine-0123456789ab-2.part');
  assert.deepEqual([part.headers.get('Content-Type'), await part.text()], ['application/octet-stream', 'packed']);
  assert.equal((await ask('/engine-ffffffffffff.wasm')).status, 404);
  assert.equal((await ask('/engine-0123456789ab.wasm', 'POST')).status, 404);
}
// A wrong address gets a page of ours, still as 404; a missing file does not.
{
  const pages = { '/module': '<title>Module - Loomwerks</title><p>', '/404': 'nothing here' };
  const ASSETS = { fetch: async (request) => { const body = pages[new URL(request.url).pathname]; return body ? new Response(body, { headers: { ETag: '"1"' } }) : new Response('', { status: 404 }); } };
  const ask = (path) => worker.fetch(new Request(`https://loomwerks.project2.build${path}`), { ...env, ASSETS });
  const lost = await ask('/no/such');
  assert.deepEqual([lost.status, await lost.text(), lost.headers.get('ETag')], [404, 'nothing here', null]);
  assert.equal(await (await ask('/no.js')).text(), '');
  // A public module's link says what it is where it is pasted; a private or unknown one says nothing.
  const row = (id, name, visibility) => env.DB.prepare("INSERT INTO modules (id, user_id, name, kind, fits, about, source, status, visibility, origin, plugs, pins, words, revision, created, updated, published) VALUES (?, 'nobody', ?, 'ecu', 'Any', 'First.', '', '', ?, 'stock', 1, 4, '', 1, 1, 86400, 1)").bind(id, name, visibility).run();
  const [open, shut] = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'];
  await row(open, '<b>"Box" & $& co', 'public');
  await row(shut, 'Secret thing', 'private');
  const said = await (await ask(`/module?id=${open}`)).text();
  assert.ok(said.includes('<title>&lt;b&gt;&quot;Box&quot; &amp; $&amp; co - Loomwerks</title>') && said.includes('Any. 1 connector, 4 pins. First.') && !said.includes('<b>'), said);
  for (const id of [shut, 'nonsense']) assert.equal(await (await ask(`/module?id=${id}`)).text(), pages['/module']);
  const map = await (await ask('/sitemap.xml')).text();
  assert.ok(map.includes(`module?id=${open}</loc><lastmod>1970-01-02<`) && !map.includes(shut));
  await env.DB.prepare('DELETE FROM modules WHERE user_id = ?').bind('nobody').run();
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
  for (const from of ['https://www.project2.build', 'http://www.project2.build'])
    assert.equal((await ask(`${from}/?a=1`)).headers.get('location'), 'https://project2.build/?a=1');
  const [was, is] = ['https://harness.project2.build', 'https://loomwerks.project2.build'];
  for (const path of ['/', '/edit?shared=1&name=a%20b', '/bench.html?designs=2', '/terms', '/auth/github', '/auth/github/callback?code=c&state=s'])
    assert.equal((await ask(was + path)).headers.get('location'), is + path);
  for (const path of ['/edit?former', '/kit.js']) assert.equal(await (await ask(was + path)).text(), 'page');
  assert.equal((await ask(`${was}/api/me`)).status, 200, 'the page reader and old open tabs keep working');
  assert.equal(await (await ask(`${is}/`)).text(), 'page');
  assert.match((await ask(`${is}/`)).headers.get('Cache-Control'), /no-transform/, 'nothing is added on the way');
  const start = await ask(`${is}/auth/github`);
  const to = new URL(start.headers.get('location'));
  assert.equal(to.searchParams.get('redirect_uri'), `${was}/auth/github/callback`);
  const through = await ask(`${was}/auth/github/callback?code=c&state=${to.searchParams.get('state')}`);
  person = 5;
  const done = await ask(through.headers.get('location'), start.headers.getSetCookie()[0].split(';')[0]);
  assert.equal(done.headers.get('location'), '/');
  assert.ok(done.headers.getSetCookie().some((c) => c.startsWith('__Host-session=')), 'signed in at the new address');
}
// Firmware: what a later version adds to a module's pins. The owner's goes in; anyone else's waits for the owner.
{
  person = 20;
  const owner = await signIn('github');
  person = 21;
  const other = await signIn('github');
  const pin = (id, circuitText) => ({ id, label: id, circuitText });
  const plug = (pins) => ({ connectors: [{ id: 'c', label: 'Dash', pins }], wires: [], splices: [], freeEnds: [], ports: [] });
  const form = (about) => { const f = new FormData(); f.append('about', JSON.stringify(about)); return f; };
  const about = { name: 'My dash', kind: 'dash', fits: '', about: '', source: '', status: 'measured', visibility: 'public', origin: 'stock' };
  const { id } = await (await call('/api/modules', { method: 'POST', cookie: owner, body: form({ ...about, data: plug([pin('1', 'Ground'), pin('2', ''), pin('3', '')]) }) })).json();
  const at = `/api/modules/${id}`;
  const add = (cookie, name, text, more = {}) => status(`${at}/firmware`, cookie, 'POST', { name, source: 'release notes', pins: [{ connectorId: 'c', pinId: '2', text }], ...more });
  assert.equal(await add(undefined, '2', 'Output 1'), 401);
  assert.equal(await add(owner, '', 'Output 1'), 400);
  assert.equal(await add(owner, '2', ''), 400, 'says what the pin does');
  assert.equal(await add(owner, '2', 'Output 1', { source: '' }), 400, 'says where it is from');
  assert.equal(await add(owner, '2', 'Output 1', { pins: [{ connectorId: 'c', pinId: '9', text: 'x' }] }), 400, 'a pin that is there');
  assert.equal(await add(owner, '2', 'Output 1'), 200);
  assert.equal(await add(other, '3', 'Output 1b', { note: 'Seen on mine' }), 200);
  let m = await reply(at, other);
  assert.deepEqual([m.revision, m.data.firmware.map((f) => f.name), m.ideas.length, m.ideas[0].yours], [2, ['2'], 1, 1]);
  assert.equal((await reply(at)).ideas.length, 0, 'nobody else sees it');
  assert.equal((await reply('/api/me', owner)).suggestions, 1);
  const idea = (await reply(at, owner)).ideas[0].id;
  assert.equal(await status(`${at}/ideas/${idea}/accept`, other, 'POST'), 403);
  assert.equal(await status(`${at}/ideas/${idea}/accept`, owner, 'POST'), 200);
  assert.equal(await status(`${at}/ideas/${idea}/accept`, owner, 'POST'), 404, 'once');
  m = await reply(at);
  assert.deepEqual(m.data.firmware.map((f) => f.name), ['2', '3']);
  assert.match(m.versions[0].change, /^Person 21 added firmware 3: pin 2: Output 1b$/);
  // The owner saves from the editor, which does not know about firmware: it stays, but not for a pin that is gone.
  assert.equal((await call(at, { method: 'PUT', cookie: owner, body: form({ change: 'x', data: plug([pin('1', 'Ground'), pin('2', 'Spare')]) }) })).status, 200);
  assert.deepEqual((await reply(at)).data.firmware.map((f) => f.name), ['2', '3']);
  assert.equal((await call(at, { method: 'PUT', cookie: owner, body: form({ change: 'y', data: plug([pin('1', 'Ground')]) }) })).status, 200);
  assert.equal((await reply(at)).data.firmware, undefined);
  assert.equal(await status(`${at}/firmware`, other, 'POST', { remove: '2' }), 403);

  // Factory connectors.
  const car = { make: 'chevy', model: 'Colorado', from: 2015, to: 2019, engine: '', trans: 'Automatic', drive: '4x4', market: '' };
  const light = { name: 'Left headlight', code: 'X101', part: '1355-123', known: 'measured', source: 'My own', agree: true, fits: [car], pins: [{ label: '1', circuit: 'Low beam', base: 'YEL', stripe: 'BLK' }, { label: '2', circuit: 'Ground', base: 'BLK' }] };
  const share = (cookie, more) => status('/api/factory', cookie, 'POST', { ...light, ...more });
  assert.equal(await share(undefined), 401);
  for (const wrong of [{ name: '' }, { pins: [] }, { fits: [] }, { known: 'guess' }, { source: '' }, { agree: false }, { fits: [{ ...car, from: 15 }] }, { fits: [{ ...car, from: 2020 }] },
    { pins: [{ label: '1', circuit: 'a' }, { label: '1', circuit: 'b' }] }, { notes: 'From 1GCGTEEN5J1123456' }]) assert.equal(await share(owner, wrong), 400, JSON.stringify(wrong));
  assert.equal(await share(owner), 200);
  assert.equal(await share(other), 409, 'it is there already');
  const find = async (query, cookie) => (await reply(`/api/factory?${query}`, cookie)).connectors.map((c) => c.name);
  const all = ['Left headlight'];
  for (const [query, found] of [['', all], ['make=Chevrolet&model=colorado&year=2016', all], ['year=2020', []], ['make=Ford', []], ['trans=Manual', []], ['trans=automatic', all], ['drive=4x4', all], ['drive=RWD', []], ['engine=2.5', all], ['q=headlight chevrolet', all], ['q=1355123', all], ['q=x102', []], ['from=mine', []]])
    assert.deepEqual(await find(query), found, query);
  assert.deepEqual((await reply('/api/factory/cars')).cars, [{ make: 'Chevrolet', model: 'Colorado', first: 2015, last: 2019, n: 1 }]);
  assert.equal((await reply('/api/connectors?q=x101')).factory.length, 1);
  const plugId = (await reply('/api/factory')).connectors[0].id;
  const one2 = `/api/factory/${plugId}`;
  assert.equal(await status(`${one2}/vote`, owner, 'POST', { value: 1 }), 403);
  assert.equal(await status(`${one2}/vote`, other, 'POST', { value: 1 }), 200);
  assert.equal(await status(`${one2}/comments`, other, 'POST', { text: 'Same on mine' }), 200);
  assert.equal(await status(one2, other, 'PUT', { ...light, name: 'Headlight, left', why: 'Clearer' }), 200);
  assert.equal((await reply(one2)).name, 'Left headlight', 'it waits for the owner');
  assert.equal((await reply('/api/me', owner)).factory, 1);
  const fix2 = (await reply(one2, owner)).ideas[0];
  assert.equal(await status(`${one2}/ideas/${fix2.id}/accept`, other, 'POST'), 403);
  assert.equal(await status(`${one2}/ideas/${fix2.id}/accept`, owner, 'POST'), 200);
  assert.deepEqual([(await reply(one2)).name, (await reply(one2)).up], ['Headlight, left', 1]);
  // Airbags and high voltage are marked whether or not anyone says so.
  assert.equal(await share(owner, { name: 'Seat plug', code: '', pins: [{ label: '1', circuit: 'Side airbag +' }] }), 200);
  assert.equal((await reply('/api/factory?q=seat')).connectors[0].safety, 1);
  // A new account shares five in a day.
  for (let i = 0; i < 3; i++) assert.equal(await share(owner, { code: `Y${i}` }), 200);
  assert.equal(await share(owner, { code: 'Y9' }), 429);
  // Taken down, it is gone for everyone but its owner, and cannot be changed back.
  assert.equal(await status(`${one2}/remove`, other, 'POST', { reason: 'x' }), 403);
  env.ADMIN_USER = sqlite.prepare("SELECT id FROM users WHERE name = 'Person 21'").get().id;
  assert.equal(await status(`${one2}/remove`, other, 'POST', { copyright: 'Notice from X' }), 200);
  delete env.ADMIN_USER;
  assert.equal(await status(one2, other), 404);
  assert.match((await reply(one2, owner)).notice, /copyright notice/);
  assert.equal(await status(one2, owner, 'PUT', light), 403);
  assert.equal(rows('takedowns', `item = '${plugId}'`), 1);
  assert.equal(await status('/api/account', owner, 'DELETE'), 200);
  assert.equal(rows('factory') + rows('factory_fits'), 0);
  assert.equal(rows('ideas', 'item_id NOT IN (SELECT id FROM modules)'), 0);
}
{ // what the security review of 2026-12-31 found
  const reply = async (path, cookie, method = 'GET', body) => { const r = await call(path, { method, cookie, body: body && JSON.stringify(body) }); return [r.status, await r.json().catch(() => null), r]; };
  person = 31;
  const me = await signIn('github');
  person = 32;
  const them = await signIn('github');
  const say = { name: 'Quiet', kind: 'ecu', fits: '', about: '', source: '', status: 'untested', visibility: 'private', origin: 'stock', change: 'x' };
  const data = (label, more = {}) => ({ connectors: [{ id: 'c', label, pins: [{ id: 'p', label: '1' }] }], wires: [], splices: [], freeEnds: [], ports: [], ...more });
  const put = async (path, method, about) => { const body = new FormData(); body.append('about', JSON.stringify(about)); const r = await call(path, { method, cookie: me, body }); return [r.status, await r.json()]; };
  // What a module said while it was private stays private, even if all happens within a second.
  const [, { id }] = await put('/api/modules', 'POST', { ...say, data: data('VIN 123') });
  assert.equal((await put(`/api/modules/${id}`, 'PUT', { ...say, data: data('Clean') }))[0], 200);
  assert.equal((await reply(`/api/modules/${id}/about`, me, 'PUT', { ...say, visibility: 'public' }))[0], 200);
  assert.equal((await reply(`/api/modules/${id}?revision=1`, them))[0], 404);
  assert.deepEqual((await reply(`/api/modules/${id}`, them))[1].versions.map((v) => v.revision), [2]);
  assert.equal((await reply(`/api/modules/${id}?revision=1`, me))[0], 200, 'its owner still has it');
  // Too many items, and words that a slow pattern would take minutes over.
  assert.equal((await put('/api/modules', 'POST', { ...say, data: data('Many', { connectors: Array.from({ length: 1001 }, (_, i) => ({ id: `c${i}`, pins: [] })) }) }))[0], 400);
  const { signalOf } = await import('./blocks.js');
  const start = performance.now();
  signalOf('map '.repeat(250_000));
  assert.ok(performance.now() - start < 200);
  assert.equal((await reply('/api/factory?make=constructor'))[0], 200);
  // A long body is not read to its end, and names cannot hide or turn text around.
  assert.equal((await reply(`/api/modules/${id}/comments`, them, 'POST', { text: 'x'.repeat(400_000) }))[0], 400);
  assert.equal((await reply(`/api/modules/${id}/comments`, them, 'POST', { text: 'a\u202eb\u0000c' }))[0], 200);
  assert.equal((await reply(`/api/modules/${id}/comments`))[1].comments[0].text, 'abc');
  // Every answer says what the browser must not do with it.
  for (const path of ['/api/me', '/source', '/api/nothing', '/auth/github']) {
    const { headers } = (await reply(path))[2];
    for (const [name, value] of [['x-content-type-options', 'nosniff'], ['x-frame-options', 'DENY'], ['content-security-policy', "default-src 'none'; frame-ancestors 'none'"]]) assert.equal(headers.get(name), value, `${path} ${name}`);
  }
  // Too much at once.
  env.READS = env.WRITES = { limit: async () => ({ success: false }) };
  assert.equal((await reply('/api/me'))[0], 429);
  delete env.READS;
  delete env.WRITES;
  // Browsers cannot crowd the server's own faults out of the list.
  const { record } = await import('./errors.js');
  for (let i = 0; i < 420; i++) await record(env, { kind: 'page', message: `Fault ${'abcdefghij'[i % 10]}${'abcdefghij'[Math.floor(i / 10) % 10]}${'abcdefghij'[Math.floor(i / 100)]}`, stack: '', page: 'x', version: '', browser: '' });
  await record(env, { kind: 'server', message: 'Ours', stack: '', page: 'x', version: '', browser: '' });
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM errors WHERE kind = 'page'").get().n, 400);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM errors WHERE message = 'Ours'").get().n, 1);
}
{ // back to the editor, where the person pressed Sign in, and nowhere else
  for (const [from, to] of [['edit', '/edit'], ['https://evil.test', '/'], ['//evil.test', '/']]) {
    const start = await call(`/auth/github?from=${encodeURIComponent(from)}`);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const cookie = start.headers.getSetCookie()[0].split(';')[0];
    assert.equal((await call(`/auth/github/callback?code=c&state=${state}`, { cookie })).headers.get('location'), to);
    assert.equal((await call('/auth/github/callback?code=c&state=x', { cookie })).headers.get('location'), `${to}?signin=failed`);
  }
}
console.log('all server tests passed');
