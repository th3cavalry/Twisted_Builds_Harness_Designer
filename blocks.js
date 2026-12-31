// SPDX-License-Identifier: GPL-3.0-or-later
// Blocks: reusable parts of harnesses. Private until the moderator approves them for everyone.

import { barred, longTexts, noteTakedown, refuseTexts } from './notices.js';
import { bodyOf, fail, isAdmin, json, now, readLimited, text } from './util.js';

const KINDS = ['engine', 'trans', 'ecu', 'tcu', 'power', 'can', 'dash', 'body', 'other']; // web/blocks.js has their names
const STATUSES = ['verified', 'measured', 'untested'];
const MAX_BLOCK = 1_000_000; // characters, under D1's row limit
const MAX_BLOCKS = 100; // per person
const MAX_WAITING = 5;
const PAGE = 100;
const KEEP = 20; // earlier versions of each block

// Only what a block may hold, with every reference pointing at something in it. Null if it is not a block.
export function checked(data) {
  const lists = ['connectors', 'wires', 'splices', 'freeEnds', 'ports'];
  if (!data || typeof data !== 'object' || lists.some((l) => !Array.isArray(data[l]))) return null;
  const ends = new Set();
  const add = (key) => !ends.has(key) && !!ends.add(key);
  const named = (x) => x && typeof x === 'object' && typeof x.id === 'string' && x.id.length > 0 && x.id.length < 80;
  for (const c of data.connectors) {
    if (!named(c) || !Array.isArray(c.pins) || !add(`connector ${c.id}`)) return null;
    for (const p of c.pins) if (!named(p) || !add(`pin ${c.id} ${p.id}`)) return null;
  }
  for (const s of data.splices) if (!named(s) || !add(`splice ${s.id}`)) return null;
  for (const f of data.freeEnds) if (!named(f) || !add(`free ${f.id}`)) return null;
  const there = (e) => !!e && ends.has(e.type === 'pin' ? `pin ${e.connectorId} ${e.pinId}` : `${e.type} ${e.spliceId || e.freeEndId}`);
  for (const w of data.wires) if (!named(w) || !there(w.endA) || !there(w.endB)) return null;
  for (const p of data.ports) if (!p || typeof p.name !== 'string' || !there(p.end)) return null;
  if (!data.connectors.length) return null;
  return { ...Object.fromEntries(lists.map((l) => [l, data[l]])), cables: Array.isArray(data.cables) ? data.cables : [] };
}

// The block in a request, checked: { body, data, packed }, or { error } with the answer to give.
async function sent(request) {
  const large = { error: fail(413, 'That block is too large. Save it as a harness instead.') };
  const bytes = await readLimited(request, MAX_BLOCK + 10_000);
  if (!bytes) return large;
  let body = null;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    // answered below
  }
  const data = checked(body?.data);
  if (!data) return { error: fail(400, 'That is not a block. It needs at least one connector.') };
  const packed = JSON.stringify(data);
  return packed.length > MAX_BLOCK ? large : { body, data, packed };
}
const sizes = (data) => [data.connectors.length, data.connectors.reduce((n, c) => n + c.pins.length, 0)];

// Makes `packed` the block's newest version and keeps the one before.
const renew = (env, block, packed, change) => env.DB.batch([
  env.DB.prepare('INSERT INTO block_versions (block_id, revision, data) SELECT id, revision, data FROM blocks WHERE id = ?').bind(block.id),
  env.DB.prepare("UPDATE blocks SET data = ?, change = ?, plugs = ?, pins = ?, revision = revision + 1, updated = ?, next = NULL, next_change = '', reply = '' WHERE id = ?")
    .bind(packed, change, ...sizes(JSON.parse(packed)), now(), block.id),
  env.DB.prepare('DELETE FROM block_versions WHERE block_id = ? AND revision <= ?').bind(block.id, block.revision - KEEP),
]);

// Which version each of these blocks is at, for a harness that uses them. Only those this person can see.
export async function blockVersions(env, user, url) {
  const ids = [...new Set(text(url.searchParams.get('ids'), 4000).split(',').filter((id) => /^[0-9a-f-]{36}$/.test(id)))].slice(0, 60);
  if (!ids.length) return json({ blocks: [] });
  const { results } = await env.DB.prepare(
    `SELECT id, name, revision, change FROM blocks WHERE (state = 'approved' OR user_id = ?) AND id IN (${ids.map(() => '?').join(', ')})`,
  ).bind(user ? user.id : '', ...ids).all();
  return json({ blocks: results });
}

export async function blocks(request, env, user, url, id, action) {
  const method = request.method;
  const admin = isAdmin(env, user);
  const me = user ? user.id : '';
  if (!id && method === 'GET') {
    const words = text(url.searchParams.get('q'), 200).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const kind = text(url.searchParams.get('kind'), 20);
    const { results } = await env.DB.prepare(
      `SELECT blocks.id, blocks.name, kind, fits, note, source, status, plugs, pins, revision, updated, state, reply, change,
         CASE WHEN user_id = ?1 OR ?2 THEN next IS NOT NULL ELSE 0 END AS waiting,
         users.name AS author, user_id = ?1 AS mine
       FROM blocks JOIN users ON users.id = user_id
       WHERE (state = 'approved' OR user_id = ?1 OR (?2 AND (state = 'pending' OR next IS NOT NULL))) AND (?3 = '' OR kind = ?3)
         ${words.map((_, i) => `AND instr(lower(blocks.name || ' ' || kind || ' ' || fits || ' ' || note), ?${i + 4}) > 0`).join(' ')}
       ORDER BY ?2 AND (state = 'pending' OR next IS NOT NULL) DESC, user_id = ?1 DESC, blocks.name LIMIT ${PAGE}`,
    )
      .bind(me, admin ? 1 : 0, kind, ...words)
      .all();
    return json({ blocks: results });
  }
  if (!id && method === 'POST') {
    if (!user) return fail(401, 'Sign in first.');
    const { body, data, packed, error } = await sent(request);
    if (error) return error;
    const name = text(body.name, 100);
    if (!name) return fail(400, 'Give the block a name.');
    if (!KINDS.includes(body.kind) || !STATUSES.includes(body.status)) return fail(400, 'Say what kind of block it is and how it was checked.');
    const { count } = await env.DB.prepare('SELECT COUNT(*) AS count FROM blocks WHERE user_id = ?').bind(me).first();
    if (count >= MAX_BLOCKS) return fail(409, `You can keep up to ${MAX_BLOCKS} blocks.`);
    const made = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO blocks (id, user_id, name, kind, fits, note, source, status, plugs, pins, data, updated, state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'private')`,
    )
      .bind(made, me, name, body.kind, text(body.fits, 200), text(body.note, 1000), text(body.source, 300), body.status,
        ...sizes(data), packed, now())
      .run();
    return json({ id: made });
  }
  if (!id) return fail(405, 'Method not allowed.');

  const block = await env.DB.prepare('SELECT * FROM blocks WHERE id = ?').bind(id).first();
  const mine = !!user && !!block && block.user_id === me;
  if (!block || !(mine || block.state === 'approved' || (admin && block.state === 'pending'))) return fail(404, 'Not found.');
  if (!action && method === 'GET') {
    const about = { id, name: block.name, revision: block.revision, change: block.change };
    const wanted = Number(url.searchParams.get('revision')) || block.revision;
    if (url.searchParams.has('next')) {
      if (!block.next || !(mine || admin)) return fail(404, 'Not found.');
      return json({ ...about, revision: block.revision + 1, change: block.next_change, data: JSON.parse(block.next) });
    }
    if (wanted === block.revision) return json({ ...about, data: JSON.parse(block.data) });
    const old = await env.DB.prepare('SELECT data FROM block_versions WHERE block_id = ? AND revision = ?').bind(id, wanted).first();
    return old ? json({ ...about, revision: wanted, data: JSON.parse(old.data) }) : fail(404, 'That version is no longer kept.');
  }
  if (!user) return fail(401, 'Sign in first.');
  if (!action && method === 'DELETE') {
    if (!mine && !admin) return fail(403, 'Only the author or the moderator can do that.');
    // The moderator takes it out of the list; it stays the author's.
    const { copyright } = mine ? {} : await bodyOf(request);
    if (copyright) await noteTakedown(env, block.user_id, id, block.name, copyright).run();
    await env.DB.batch(mine
      ? [env.DB.prepare('DELETE FROM blocks WHERE id = ?').bind(id), env.DB.prepare('DELETE FROM block_versions WHERE block_id = ?').bind(id)]
      : [env.DB.prepare("UPDATE blocks SET state = 'private', next = NULL, reply = ? WHERE id = ?").bind(copyright ? `Taken down after a copyright notice: ${text(copyright, 500)}` : '', id)]);
    return json({});
  }
  // A newer version from its author. Of an approved block it waits for the moderator, and people go on getting the old one.
  if (!action && method === 'PUT') {
    if (!mine) return fail(403, 'Only the author can do that.');
    const { body, data, packed, error } = await sent(request);
    if (error) return error;
    const change = text(body.change, 500);
    if (!change) return fail(400, 'Say what changed, so people know whether it matters to them.');
    if (packed === block.data) return fail(400, 'Nothing is different from the version you have.');
    if (block.state === 'approved') {
      const refusal = (await barred(env, user, id)) || refuseTexts(body, longTexts(data));
      if (refusal) return refusal;
    }
    if (block.state === 'approved')
      await env.DB.prepare("UPDATE blocks SET next = ?, next_change = ?, reply = '' WHERE id = ?").bind(packed, change, id).run();
    else await renew(env, block, packed, change);
    return json({ waiting: block.state === 'approved' });
  }
  if (method !== 'POST') return fail(405, 'Method not allowed.');
  const move = (state, reply = '') => env.DB.prepare('UPDATE blocks SET state = ?, reply = ? WHERE id = ?').bind(state, reply, id).run();
  if (action === 'submit') {
    if (!mine) return fail(403, 'Only the author can do that.');
    if (!['private', 'declined'].includes(block.state)) return fail(409, 'It has been sent already.');
    const { waiting } = await env.DB.prepare("SELECT COUNT(*) AS waiting FROM blocks WHERE user_id = ? AND state = 'pending'").bind(me).first();
    if (waiting >= MAX_WAITING) return fail(409, `You can have ${MAX_WAITING} blocks waiting for approval.`);
    const refusal = (await barred(env, user, id)) || refuseTexts(await bodyOf(request), longTexts([block.note, JSON.parse(block.data)]));
    if (refusal) return refusal;
    await move('pending');
    return json({});
  }
  if (action === 'approve' || action === 'decline') {
    if (!admin) return fail(403, 'Only the moderator can do that.');
    if (block.state !== 'pending' && !block.next) return fail(409, 'That is not waiting for approval.');
    const body = await request.json().catch(() => ({}));
    if (block.next) {
      if (action === 'approve') await renew(env, block, block.next, block.next_change);
      else await env.DB.prepare("UPDATE blocks SET next = NULL, next_change = '', reply = ? WHERE id = ?").bind(text(body?.note, 500), id).run();
      return json({});
    }
    await move(action === 'approve' ? 'approved' : 'declined', action === 'approve' ? '' : text(body?.note, 500));
    return json({});
  }
  return fail(405, 'Method not allowed.');
}
