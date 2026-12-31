// SPDX-License-Identifier: GPL-3.0-or-later
// Factory connectors: which plug a vehicle has where, what its pins do and the colors of its wires, by make, model and year.
// Each is put here by a person, who answers for it like for a module of theirs. Anyone signed in can suggest a correction to
// them. Only typed facts are taken: no pictures, no files and no lists of many at once (web/cars.js, web/terms.html).
// Bindings: DB (D1), tables factory, factory_fits.
import { checkedConnector, makeName } from './cars.js';
import { barred, noteTakedown } from './notices.js';
import { ideaOf, ideasOf, said, sendIdea, settleIdea, talk } from './talk.js';
import { bodyOf, fail, isAdmin, json, now, text } from './util.js';

const PER_DAY = 20; // so that nobody copies a whole manual in
const PER_DAY_NEW = 5; // for an account younger than YOUNG
const YOUNG = 30 * 86400;
const MOST = 500; // per person
const PAGE = 100;

const count = (where) => `(SELECT COUNT(*) FROM ${where})`;
const COLUMNS = `c.id, c.name, c.code, c.part_number AS part, c.manufacturer, c.gender, c.notes, c.face, c.pins, c.pin_count, c.known, c.source, c.safety, c.hidden, c.updated,
  CASE WHEN c.user_id = ?1 THEN c.notice ELSE '' END AS notice, users.name AS author, c.user_id = ?1 AS mine,
  ${count('votes WHERE item_id = c.id AND value = 1')} AS up, ${count('votes WHERE item_id = c.id AND value = -1')} AS down,
  COALESCE((SELECT value FROM votes WHERE item_id = c.id AND user_id = ?1), 0) AS vote, ${count('comments WHERE item_id = c.id')} AS comments,
  CASE WHEN c.user_id = ?1 THEN ${count("ideas WHERE item_id = c.id AND state = 'open'")} ELSE 0 END AS suggestions,
  CASE WHEN ?2 THEN ${count('reports WHERE design_id = c.id')} ELSE 0 END AS reports,
  (SELECT json_group_array(json_object('make', make, 'model', model, 'from', year_from, 'to', year_to, 'engine', engine, 'trans', trans, 'drive', drive, 'market', market))
     FROM (SELECT * FROM factory_fits WHERE item_id = c.id ORDER BY position)) AS fits
  FROM factory AS c JOIN users ON users.id = c.user_id`;
const shown = ({ face, pins, fits, ...c }) => ({ ...c, face: face ? JSON.parse(face) : null, pins: JSON.parse(pins), fits: JSON.parse(fits) });

// The makes and models there are, for the lists to choose from.
async function cars(env) {
  const { results } = await env.DB.prepare(
    `SELECT make, model, MIN(year_from) AS first, MAX(year_to) AS last, COUNT(DISTINCT item_id) AS n
     FROM factory_fits JOIN factory ON factory.id = item_id WHERE hidden = 0 GROUP BY make, lower(model) ORDER BY make, model LIMIT 5000`,
  ).all();
  return json({ cars: results });
}

export async function findFactory(env, user, ask) {
  const words = text(ask.q, 200).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const year = Number(ask.year) || 0;
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS}
     WHERE (c.hidden = 0 OR c.user_id = ?1 OR ?2) AND (?9 = '' OR c.user_id = ?1)
       AND EXISTS (SELECT 1 FROM factory_fits AS f WHERE f.item_id = c.id AND (?3 = '' OR f.make = ?3) AND (?4 = '' OR lower(f.model) = lower(?4))
         AND (?5 = 0 OR ?5 BETWEEN f.year_from AND f.year_to) AND (?6 = '' OR f.engine = '' OR lower(f.engine) = lower(?6))
         AND (?7 = '' OR f.trans = '' OR lower(f.trans) = lower(?7)) AND (?8 = '' OR f.drive = '' OR f.drive = ?8))
       ${words.map((_, i) => `AND instr(lower(c.name || ' ' || c.code || ' ' || c.part_number || ' ' || replace(replace(c.part_number, '-', ''), ' ', '') || ' ' || c.manufacturer || ' ' || c.notes || ' ' ||
         COALESCE((SELECT group_concat(make || ' ' || model || ' ' || engine || ' ' || trans, ' ') FROM factory_fits WHERE item_id = c.id), '')), ?${i + 10}) > 0`).join('\n')}
     ORDER BY reports DESC, up - down DESC, c.name LIMIT ${PAGE}`,
  ).bind(user ? user.id : '', isAdmin(env, user) ? 1 : 0, ask.make ? makeName(text(ask.make, 40)) : '', text(ask.model, 60), year, text(ask.engine, 40), text(ask.trans, 40), text(ask.drive, 4), ask.from === 'mine' ? 'mine' : '', ...words).all();
  return results.map(shown);
}

export const removeFactory = (env, where, ...args) => {
  const ids = `SELECT id FROM factory WHERE ${where}`;
  return env.DB.batch([
    ...[['votes', 'item_id'], ['comments', 'item_id'], ['ideas', 'item_id'], ['reports', 'design_id'], ['factory_fits', 'item_id']]
      .map(([table, key]) => env.DB.prepare(`DELETE FROM ${table} WHERE ${key} IN (${ids})`).bind(...args)),
    env.DB.prepare(`DELETE FROM factory WHERE ${where}`).bind(...args),
  ]);
};

const fitsOf = (env, id, c) => [
  env.DB.prepare('DELETE FROM factory_fits WHERE item_id = ?').bind(id),
  env.DB.prepare(
    `INSERT INTO factory_fits (item_id, position, make, model, year_from, year_to, engine, trans, drive, market)
     SELECT ?, key, value ->> 'make', value ->> 'model', value ->> 'from', value ->> 'to', value ->> 'engine', value ->> 'trans', value ->> 'drive', value ->> 'market' FROM json_each(?)`,
  ).bind(id, JSON.stringify(c.fits)),
];
const change = (env, id, c) => [
  env.DB.prepare(
    `UPDATE factory SET name = ?, code = ?, part_number = ?, manufacturer = ?, gender = ?, notes = ?, face = ?, pins = ?, pin_count = ?, known = ?, source = ?, safety = ?, updated = ? WHERE id = ?`,
  ).bind(c.name, c.code, c.part, c.manufacturer, c.gender, c.notes, c.face ? JSON.stringify(c.face) : '', JSON.stringify(c.pins), c.pins.length, c.known, c.source, c.safety ? 1 : 0, now(), id),
  ...fitsOf(env, id, c),
];

async function create(env, user, body) {
  const { connector: c, error } = checkedConnector(body);
  if (error) return fail(400, error);
  if (body.agree !== true) return fail(400, 'Say that these are facts you looked up or measured yourself.');
  const id = crypto.randomUUID();
  const no = await barred(env, user, id);
  if (no) return no;
  const { today, every } = await env.DB.prepare('SELECT COALESCE(SUM(created > ?), 0) AS today, COUNT(*) AS every FROM factory WHERE user_id = ?').bind(now() - 86400, user.id).first();
  const limit = now() - (user.since || now()) < YOUNG ? PER_DAY_NEW : PER_DAY;
  if (today >= limit) return fail(429, `You can share ${limit} connectors in a day. Thank you for these; go on tomorrow.`);
  if (every >= MOST) return fail(409, `You can share up to ${MOST} connectors.`);
  // The same plug on the same car is there already: better one that is right than two that differ.
  if (c.code && !body.again) {
    for (const f of c.fits) {
      const twin = await env.DB.prepare(
        `SELECT c.id, c.name FROM factory AS c JOIN factory_fits AS f ON f.item_id = c.id
         WHERE hidden = 0 AND lower(code) = lower(?) AND make = ? AND lower(model) = lower(?) AND year_from <= ? AND year_to >= ? LIMIT 1`,
      ).bind(c.code, f.make, f.model, f.to, f.from).first();
      if (twin) return json({ error: `${c.code} is there already for the ${f.make} ${f.model}, as "${twin.name}".`, twin: twin.id }, 409);
    }
  }
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO factory (id, user_id, name, code, part_number, manufacturer, gender, notes, face, pins, pin_count, known, source, safety, created, updated)
       VALUES (?1, ?2, '', '', '', '', '', '', '', '[]', 0, '', '', 0, ?3, ?3)`,
    ).bind(id, user.id, now()),
    ...change(env, id, c),
  ]);
  return json({ id });
}

export async function factory(request, env, user, url, id, action, other, answer) {
  const method = request.method;
  const admin = isAdmin(env, user);
  if (!id) {
    if (method === 'GET') return url.pathname.endsWith('/cars') ? cars(env) : json({ connectors: await findFactory(env, user, Object.fromEntries(url.searchParams)) });
    if (method !== 'POST') return fail(405, 'Method not allowed.');
    return user ? create(env, user, await bodyOf(request)) : fail(401, 'Sign in first.');
  }
  const row = await env.DB.prepare(`SELECT ${COLUMNS} WHERE c.id = ?3`).bind(user ? user.id : '', admin ? 1 : 0, id).first();
  if (!row || (row.hidden && !row.mine && !admin)) return fail(404, 'That connector is gone.');
  const mine = !!row.mine;
  if (method === 'GET' && !action) return json({ ...shown(row), ideas: await ideasOf(env, user, id, mine) });
  if (method === 'GET' && action === 'comments') return said(env, user, id);
  if (!user) return fail(401, 'Sign in first.');

  if (!action && method === 'DELETE') {
    if (!mine) return fail(403, 'Only the person who shared it can delete it.');
    await removeFactory(env, 'id = ?', id);
    return json({});
  }
  if (!action && method === 'PUT') {
    const body = await bodyOf(request);
    const { connector: c, error } = checkedConnector(body);
    if (error) return fail(400, error);
    if (!mine) return sendIdea(env, user, id, c, text(body.why, 1000));
    if (row.hidden) return fail(403, 'It was taken down, so it cannot be changed. See the Terms page if you think that is wrong.');
    await env.DB.batch(change(env, id, c));
    return json({});
  }
  if (method !== 'POST') return fail(405, 'Method not allowed.');
  if (action === 'ideas') {
    const idea = await ideaOf(env, id, other);
    if (!idea) return fail(404, 'That suggestion is no longer there.');
    if (!mine) return fail(403, 'Only the person who shared it can answer it.');
    if (answer === 'decline') return settleIdea(env, idea, 'declined', text((await bodyOf(request)).reply, 500));
    if (answer !== 'accept') return fail(405, 'Method not allowed.');
    const { connector: c, error } = checkedConnector(JSON.parse(idea.data));
    if (error) return fail(409, error);
    await env.DB.batch(change(env, id, c));
    return settleIdea(env, idea, 'accepted', '');
  }
  // The moderator takes it down. A copyright notice also counts against whoever shared it.
  if (action === 'remove') {
    if (!admin) return fail(403, 'Only the moderator can do that.');
    const { copyright, reason } = await bodyOf(request);
    const { owner } = await env.DB.prepare('SELECT user_id AS owner FROM factory WHERE id = ?').bind(id).first();
    if (copyright) await noteTakedown(env, owner, id, row.name, copyright).run();
    await env.DB.batch([
      env.DB.prepare('UPDATE factory SET hidden = 1, notice = ? WHERE id = ?').bind(copyright ? `Taken down after a copyright notice: ${text(copyright, 500)}` : `Taken down by the moderator${text(reason, 500) && `: ${text(reason, 500)}`}`, id),
      env.DB.prepare('DELETE FROM reports WHERE design_id = ?').bind(id),
    ]);
    return json({});
  }
  return (await talk(request, env, user, id, action, mine)) || fail(405, 'Method not allowed.');
}
