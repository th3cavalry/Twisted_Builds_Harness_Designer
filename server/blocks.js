// SPDX-License-Identifier: GPL-3.0-or-later
// Blocks: reusable parts of harnesses. Private until the moderator approves them for everyone.

import { fail, isAdmin, json, now, readLimited, text } from './util.js';

const KINDS = ['engine', 'trans', 'ecu', 'tcu', 'power', 'can', 'body', 'other']; // web/blocks.js has their names
const STATUSES = ['verified', 'measured', 'untested'];
const MAX_BLOCK = 1_000_000; // characters, under D1's row limit
const MAX_BLOCKS = 100; // per person
const MAX_WAITING = 5;
const PAGE = 100;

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

export async function blocks(request, env, user, url, id, action) {
  const method = request.method;
  const admin = isAdmin(env, user);
  const me = user ? user.id : '';
  if (!id && method === 'GET') {
    const words = text(url.searchParams.get('q'), 200).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const kind = text(url.searchParams.get('kind'), 20);
    const { results } = await env.DB.prepare(
      `SELECT blocks.id, blocks.name, kind, fits, note, source, status, plugs, pins, revision, updated, state, reply,
         users.name AS author, user_id = ?1 AS mine
       FROM blocks JOIN users ON users.id = user_id
       WHERE (state = 'approved' OR user_id = ?1 OR (?2 AND state = 'pending')) AND (?3 = '' OR kind = ?3)
         ${words.map((_, i) => `AND instr(lower(blocks.name || ' ' || kind || ' ' || fits || ' ' || note), ?${i + 4}) > 0`).join(' ')}
       ORDER BY ?2 AND state = 'pending' DESC, user_id = ?1 DESC, blocks.name LIMIT ${PAGE}`,
    )
      .bind(me, admin ? 1 : 0, kind, ...words)
      .all();
    return json({ blocks: results });
  }
  if (!id && method === 'POST') {
    if (!user) return fail(401, 'Sign in first.');
    const bytes = await readLimited(request, MAX_BLOCK + 10_000);
    if (!bytes) return fail(413, 'That block is too large. Save it as a harness instead.');
    let body = null;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      // answered below
    }
    const data = checked(body?.data);
    if (!data) return fail(400, 'That is not a block. It needs at least one connector.');
    const name = text(body.name, 100);
    if (!name) return fail(400, 'Give the block a name.');
    if (!KINDS.includes(body.kind) || !STATUSES.includes(body.status)) return fail(400, 'Say what kind of block it is and how it was checked.');
    const packed = JSON.stringify(data);
    if (packed.length > MAX_BLOCK) return fail(413, 'That block is too large. Save it as a harness instead.');
    const { count } = await env.DB.prepare('SELECT COUNT(*) AS count FROM blocks WHERE user_id = ?').bind(me).first();
    if (count >= MAX_BLOCKS) return fail(409, `You can keep up to ${MAX_BLOCKS} blocks.`);
    const made = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO blocks (id, user_id, name, kind, fits, note, source, status, plugs, pins, data, updated, state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'private')`,
    )
      .bind(made, me, name, body.kind, text(body.fits, 200), text(body.note, 1000), text(body.source, 300), body.status,
        data.connectors.length, data.connectors.reduce((n, c) => n + c.pins.length, 0), packed, now())
      .run();
    return json({ id: made });
  }
  if (!id) return fail(405, 'Method not allowed.');

  const block = await env.DB.prepare('SELECT * FROM blocks WHERE id = ?').bind(id).first();
  const mine = !!user && !!block && block.user_id === me;
  if (!block || !(mine || block.state === 'approved' || (admin && block.state === 'pending'))) return fail(404, 'Not found.');
  if (!action && method === 'GET')
    return json({ id, name: block.name, revision: block.revision, data: JSON.parse(block.data) });
  if (!user) return fail(401, 'Sign in first.');
  if (!action && method === 'DELETE') {
    if (!mine && !admin) return fail(403, 'Only the author or the moderator can do that.');
    // The moderator takes it out of the list; it stays the author's.
    await (mine ? env.DB.prepare('DELETE FROM blocks WHERE id = ?')
      : env.DB.prepare("UPDATE blocks SET state = 'private' WHERE id = ?")).bind(id).run();
    return json({});
  }
  if (method !== 'POST') return fail(405, 'Method not allowed.');
  const move = (state, reply = '') => env.DB.prepare('UPDATE blocks SET state = ?, reply = ? WHERE id = ?').bind(state, reply, id).run();
  if (action === 'submit') {
    if (!mine) return fail(403, 'Only the author can do that.');
    if (!['private', 'declined'].includes(block.state)) return fail(409, 'It has been sent already.');
    const { waiting } = await env.DB.prepare("SELECT COUNT(*) AS waiting FROM blocks WHERE user_id = ? AND state = 'pending'").bind(me).first();
    if (waiting >= MAX_WAITING) return fail(409, `You can have ${MAX_WAITING} blocks waiting for approval.`);
    await move('pending');
    return json({});
  }
  if (action === 'approve' || action === 'decline') {
    if (!admin) return fail(403, 'Only the moderator can do that.');
    if (block.state !== 'pending') return fail(409, 'That is not waiting for approval.');
    const body = await request.json().catch(() => ({}));
    await move(action === 'approve' ? 'approved' : 'declined', action === 'approve' ? '' : text(body?.note, 500));
    return json({});
  }
  return fail(405, 'Method not allowed.');
}
