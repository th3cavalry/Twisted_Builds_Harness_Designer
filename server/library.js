// SPDX-License-Identifier: GPL-3.0-or-later
// Modules: parts of harnesses and whole ones, each with an owner, like repositories. Public or private, stock or
// modified, and anyone can fork a public one, keep up with the original and suggest a fix to it.
// Bindings: DB (D1), tables modules, module_versions, module_files, module_connectors, suggestions, stock.

import { BUILT_IN, KINDS_OF_MODULE, addFirmware, changed, checkedFirmware, firmwareInWords, firmwareNames, keepFirmware, withPorts } from './blocks.js';
import { barred, noteTakedown } from './notices.js';
import { MAX_OPEN, ideaOf, ideasOf, said, sendIdea, settleIdea, talk, waitingIdeas } from './talk.js';
import { readEntry, readHarness } from './tbh.js';
import { bodyOf, fail, isAdmin, json, now, octets, readLimited, sha256, text } from './util.js';

const STATUSES = ['verified', 'measured', 'untested'];
const LISTS = ['connectors', 'wires', 'splices', 'freeEnds', 'ports'];
const MAX_DATA = 1_000_000; // characters of a module, under D1's row limit
const MAX_FILE = 1_500_000; // bytes of its .tbh file, if it is a whole harness
const MAX_MODULES = 100; // per person
const MAX_STORED = 40_000_000; // per person, earlier versions included
const MAX_PUBLISHED = 20; // made public per person in a day
const KEEP = 20; // versions of each module
const PAGE = 100;
const MOST_ITEMS = { connectors: 1000, wires: 10_000, splices: 5000, freeEnds: 5000, ports: 10_000, cables: 5000 }; // in one module
const MOST_PINS = 10_000;
export const OFFICIAL = 'project2'; // users.id of project2.build, who owns the modules in web/modules.js

// Only what a module may hold, with every reference pointing at something in it. Null if it is not a module.
export function checkedParts(data) {
  if (!data || typeof data !== 'object' || LISTS.some((l) => !Array.isArray(data[l]))) return null;
  if (Object.entries(MOST_ITEMS).some(([l, most]) => data[l]?.length > most)) return null;
  if (data.connectors.reduce((n, c) => n + (c?.pins?.length || 0), 0) > MOST_PINS) return null;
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
  const firmware = data.firmware ? checkedFirmware(data.firmware, data) : [];
  if (!firmware) return null;
  return { ...Object.fromEntries(LISTS.map((l) => [l, data[l]])), cables: Array.isArray(data.cables) ? data.cables : [], ...(firmware.length && { firmware }) };
}

// The same lists out of a .tbh file. A pin that carries something shared and has no wire is where other things join.
export async function partsOf(bytes) {
  const lists = {};
  for (const l of ['connectors', 'wires', 'splices', 'freeEnds', 'cables']) lists[l] = (await readEntry(bytes, `${l}.json`, 4 * MAX_DATA)) || [];
  if (Object.values(lists).some((l) => !Array.isArray(l))) return null;
  if (!checkedParts({ ...lists, ports: [] })) return null;
  lists.wires = lists.wires.map((w) => ({ ...w, routeSegmentIds: [] }));
  return checkedParts(withPorts({ ...lists, ports: [] }));
}

// What a request brings, checked: a form with `about` (JSON) and, for a whole harness, `file` (.tbh).
// { body, data, packed, file } or { error } with the answer to give.
async function sent(request) {
  const large = { error: fail(413, 'That is too large for a module. Pick fewer plugs, or leave out the pictures.') };
  const bytes = await readLimited(request, MAX_DATA + MAX_FILE + 20_000);
  if (!bytes) return large;
  let body = null;
  let data = null;
  let file = null;
  try {
    const form = await new Response(bytes, { headers: { 'content-type': request.headers.get('content-type') || '' } }).formData();
    body = JSON.parse(form.get('about'));
    const whole = form.get('file');
    if (whole) {
      file = new Uint8Array(await whole.arrayBuffer());
      if (file.length > MAX_FILE) return large;
      data = await partsOf(file);
    } else data = checkedParts(body.data);
  } catch {
    // answered below
  }
  if (!body || !data) return { error: fail(400, 'That is not a module. It needs at least one connector.') };
  const packed = JSON.stringify(data);
  return packed.length > MAX_DATA ? large : { body, data, packed, file };
}

// The connectors as rows for module_connectors, which Find a connector looks through.
const connectorRows = async (data) => (await readHarness(data)).map((c) => ({
  label: text(c.label, 100), code: text(c.factoryCode, 60), part_number: text(c.partNumber, 100), manufacturer: text(c.manufacturer, 100),
  description: text(c.description, 300), gender: ['male', 'female'].includes(c.gender) ? c.gender : 'none',
  pins: JSON.stringify(c.pins.map((p) => ({
    label: text(p.label, 40), circuit: text(p.circuit, 200),
    wires: p.wires.map((w) => [w.color, w.size].filter(Boolean).join(' ')).filter(Boolean).join(', '), notes: text(p.notes, 300),
  }))),
}));
const wordsOf = (data) => data.connectors.map((c) => [c.label, c.factoryCode, c.partNumber].filter(Boolean).join(' ')).join(' ').toLowerCase().slice(0, 4000);
const pinsIn = (data) => data.connectors.reduce((n, c) => n + c.pins.length, 0);

// The statements that make `data` the module's version number `revision`.
async function put(env, id, revision, data, packed, file, change) {
  const db = env.DB;
  return [
    db.prepare('INSERT INTO module_versions (module_id, revision, data, change, updated, size) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, revision, packed, change, now(), packed.length + (file ? file.length : 0)),
    ...(file ? [db.prepare('INSERT INTO module_files (module_id, revision, data) VALUES (?, ?, ?)').bind(id, revision, file)] : []),
    db.prepare('UPDATE modules SET revision = ?, plugs = ?, pins = ?, words = ?, harness = ?, updated = ? WHERE id = ?')
      .bind(revision, data.connectors.length, pinsIn(data), wordsOf(data), file ? 1 : 0, now(), id),
    db.prepare('DELETE FROM module_versions WHERE module_id = ? AND revision > 0 AND revision <= ?').bind(id, revision - KEEP),
    db.prepare('DELETE FROM module_files WHERE module_id = ? AND revision <= ?').bind(id, revision - KEEP),
    db.prepare('DELETE FROM module_connectors WHERE module_id = ?').bind(id),
    db.prepare(
      `INSERT INTO module_connectors (module_id, position, label, code, part_number, manufacturer, description, gender, pins)
       SELECT ?, key, value ->> 'label', value ->> 'code', value ->> 'part_number', value ->> 'manufacturer',
         value ->> 'description', value ->> 'gender', value ->> 'pins' FROM json_each(?)`,
    ).bind(id, JSON.stringify(await connectorRows(data))),
  ];
}
// Over the limit, a person's oldest earlier versions go first. Never the newest of a module, nor what a fork is measured by.
const trim = (env, user) => {
  const old = `SELECT module_id || ' ' || revision FROM (
      SELECT v.module_id, v.revision, m.revision AS newest, sum(v.size) OVER (ORDER BY v.revision IN (0, m.revision) DESC, v.updated DESC, v.rowid DESC) AS total
      FROM module_versions AS v JOIN modules AS m ON m.id = v.module_id WHERE m.user_id = ?1)
    WHERE total > ${MAX_STORED} AND revision NOT IN (0, newest)`;
  return ['module_files', 'module_versions'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE module_id || ' ' || revision IN (${old})`).bind(user));
};
const stored = async (env, id, revision) => (await env.DB.prepare('SELECT data FROM module_versions WHERE module_id = ? AND revision = ?').bind(id, revision).first())?.data || null;
const fileOf = async (env, id, revision) => {
  const row = await env.DB.prepare('SELECT data FROM module_files WHERE module_id = ? AND revision = ?').bind(id, revision).first();
  return row ? new Uint8Array(row.data) : null;
};
// What the original was when the fork last matched it: kept as version 0, so that it outlives the original.
const setBase = (env, id, packed) => [
  env.DB.prepare('DELETE FROM module_versions WHERE module_id = ? AND revision = 0').bind(id),
  env.DB.prepare("INSERT INTO module_versions (module_id, revision, data, change, updated, size) VALUES (?, 0, ?, '', ?, ?)").bind(id, packed, now(), packed.length),
];

// The modules that come with the site belong to project2.build. A new or corrected one in web/modules.js gets here by itself
// the first time anyone looks after it is published.
const ready = new WeakMap();
export const stockUp = (env) => (ready.has(env.DB) ? null : stockSome(env).catch((e) => console.error(e))); // two at once may collide
async function stockSome(env) {
  const all = BUILT_IN.map((m) => ({ m, packed: JSON.stringify(m.data), about: JSON.stringify([m.name, m.kind, m.note, m.source]) }));
  const { results } = await env.DB.prepare('SELECT slug, hash, about FROM stock').all();
  const have = new Map(results.map((r) => [r.slug, r]));
  let room = 3; // in one request: D1 takes a limited number of statements in each
  for (const { m, packed, about } of all) {
    const [hash, aboutHash] = [await sha256(packed), await sha256(about)];
    const was = have.get(m.id);
    if (was?.hash === hash && was.about === aboutHash) continue;
    if (!room--) return; // the next request goes on
    const key = await sha256(`module ${m.id}`);
    const id = [key.slice(0, 8), key.slice(8, 12), key.slice(12, 16), key.slice(16, 20), key.slice(20, 32)].join('-');
    const there = await env.DB.prepare('SELECT revision FROM modules WHERE id = ?').bind(id).first();
    // Firmware that people added to it stays.
    const data = there && was?.hash !== hash ? keepFirmware(m.data, JSON.parse((await stored(env, id, there.revision)) || 'null')) : m.data;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id, provider, provider_id, name, created) VALUES (?, 'site', ?, 'project2.build', ?) ON CONFLICT DO NOTHING").bind(OFFICIAL, OFFICIAL, now()),
      env.DB.prepare(
        `INSERT INTO modules (id, user_id, name, kind, fits, about, source, status, visibility, origin, plugs, pins, words, revision, created, updated, published)
         VALUES (?1, ?2, ?3, ?4, '', ?5, ?6, 'maker', 'public', 'stock', 0, 0, '', 0, ?7, ?7, ?7)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind, about = excluded.about, source = excluded.source`,
      ).bind(id, OFFICIAL, m.name, m.kind, m.note, m.source, now()),
      ...(was?.hash === hash ? [] : await put(env, id, (there?.revision || 0) + 1, data, JSON.stringify(data), null, there ? "Corrected from the maker's pinout" : '')),
      env.DB.prepare('INSERT INTO stock (slug, hash, about) VALUES (?, ?, ?) ON CONFLICT (slug) DO UPDATE SET hash = excluded.hash, about = excluded.about').bind(m.id, hash, aboutHash),
    ]);
  }
  ready.set(env.DB, true);
}

const count = (where) => `(SELECT COUNT(*) FROM ${where})`;
// ?1: who is looking, ?2: 1 for the moderator. `o` is the original of a fork, if this person may see it.
const COLUMNS = `m.id, m.name, m.kind, m.fits, m.about, m.source, m.status, m.visibility, m.origin, m.harness, m.plugs, m.pins, m.revision, m.updated,
  CASE WHEN m.user_id = ?1 THEN m.notice ELSE '' END AS notice, users.name AS author, m.user_id = '${OFFICIAL}' AS official,
  m.user_id = ?1 OR (?2 AND m.user_id = '${OFFICIAL}') AS mine, m.fork_name, m.fork_author, m.changed,
  o.id AS fork_of, o.revision - m.fork_revision AS behind,
  ${count("modules AS f WHERE f.fork_of = m.id AND f.visibility = 'public'")} AS forks,
  ${count('votes WHERE item_id = m.id AND value = 1')} AS up, ${count('votes WHERE item_id = m.id AND value = -1')} AS down,
  ${count('comments WHERE item_id = m.id')} AS comments,
  COALESCE((SELECT value FROM votes WHERE item_id = m.id AND user_id = ?1), 0) AS vote,
  CASE WHEN m.user_id = ?1 OR (?2 AND m.user_id = '${OFFICIAL}') THEN ${count("suggestions WHERE module_id = m.id AND state = 'open'")} + ${count("ideas WHERE item_id = m.id AND state = 'open'")} ELSE 0 END AS suggestions,
  CASE WHEN ?2 THEN ${count('reports WHERE design_id = m.id')} ELSE 0 END AS reports
  FROM modules AS m JOIN users ON users.id = m.user_id
    LEFT JOIN modules AS o ON o.id = m.fork_of AND (o.visibility = 'public' OR o.user_id = ?1)`;
const searchWords = (query) => query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
// What each kind is also called, so that "transmission" or "ecu" finds them.
const KIND_NAMES = `CASE m.kind ${Object.entries(KINDS_OF_MODULE).map(([k, name]) => `WHEN '${k}' THEN '${name.toLowerCase()}'`).join(' ')} ELSE '' END`;

async function list(env, user, url) {
  const words = searchWords(text(url.searchParams.get('q'), 200));
  const [kind, origin, from] = ['kind', 'origin', 'from'].map((k) => text(url.searchParams.get(k), 20));
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS}
     WHERE (m.visibility = 'public' OR m.user_id = ?1) AND (?3 = '' OR m.kind = ?3) AND (?4 = '' OR m.origin = ?4)
       AND (?5 = '' OR (?5 = 'mine') = (m.user_id = ?1))
       ${words.map((_, i) => `AND instr(lower(m.name || ' ' || m.fits || ' ' || m.about || ' ' || users.name) || ' ' || ${KIND_NAMES} || ' ' || m.kind || ' ' || m.words, ?${i + 6}) > 0`).join(' ')}
     ORDER BY reports DESC, m.user_id = ?1 DESC, up - down DESC, m.name LIMIT ${PAGE}`,
  )
    .bind(user ? user.id : '', isAdmin(env, user) ? 1 : 0, kind, origin, from, ...words)
    .all();
  return json({ modules: results });
}

// Which version each of these modules is at, for a harness that uses them. Only those this person can see.
async function versionsOf(env, user, url) {
  const ids = [...new Set(text(url.searchParams.get('ids'), 4000).split(',').filter((id) => /^[0-9a-f-]{36}$/.test(id)))].slice(0, 60);
  if (!ids.length) return json({ modules: [] });
  const { results } = await env.DB.prepare(
    `SELECT id, name, revision FROM modules WHERE (visibility = 'public' OR user_id = ?) AND id IN (${ids.map(() => '?').join(', ')})`,
  ).bind(user ? user.id : '', ...ids).all();
  return json({ modules: results });
}

// Connectors of the public modules, by part number, name, or what the module is or fits.
export async function findConnectors(env, query) {
  await stockUp(env);
  const words = searchWords(query);
  if (!words.length) return [];
  // Part numbers are written with and without spaces and dashes; both should match.
  const bare = "replace(replace(replace(lower(c.part_number), ' ', ''), '-', ''), '.', '')";
  const match = words.map(
    () => `instr(lower(c.label || ' ' || code || ' ' || part_number || ' ' || manufacturer || ' ' || c.description || ' ' || m.name || ' ' || fits) || ' ' || ${bare}, ?) > 0`,
  );
  const squashed = query.toLowerCase().replace(/[\s.-]/g, '');
  const { results } = await env.DB.prepare(
    `SELECT c.label, code, part_number, manufacturer, c.description, gender, c.pins, position, m.id AS module, m.name, fits, status, origin, users.name AS author
     FROM module_connectors AS c JOIN modules AS m ON m.id = c.module_id JOIN users ON users.id = m.user_id
     WHERE visibility = 'public' AND ((${match.join(' AND ')}) OR (length(?) > 3 AND instr(${bare}, ?) > 0))
     ORDER BY ${bare} = ? DESC, m.name, c.label LIMIT 50`,
  )
    .bind(...words, squashed, squashed, squashed)
    .all();
  return results.map((row) => ({ ...row, pins: JSON.parse(row.pins) }));
}

// Everything hanging off modules that match `where`. Forks of them stay, with the name they came from.
export function removeModules(env, where, ...args) {
  const ids = `SELECT id FROM modules WHERE ${where}`;
  const from = (table, key) => env.DB.prepare(`DELETE FROM ${table} WHERE ${key} IN (${ids})`).bind(...args);
  return env.DB.batch([
    ...[['votes', 'item_id'], ['comments', 'item_id'], ['bench', 'item_id'], ['reports', 'design_id'], ['module_versions', 'module_id'], ['module_files', 'module_id'],
      ['module_connectors', 'module_id'], ['suggestions', 'module_id'], ['suggestions', 'fork_id'], ['ideas', 'item_id']].map((t) => from(...t)),
    env.DB.prepare(`DELETE FROM modules WHERE ${where}`).bind(...args),
  ]);
}

// The answer to give someone who may not make this public now, or null.
async function closed(env, user, id) {
  const { today } = await env.DB.prepare('SELECT COUNT(*) AS today FROM modules WHERE user_id = ? AND published > ? AND id != ?')
    .bind(user.id, now() - 86400, id).first();
  if (today >= MAX_PUBLISHED) return fail(429, `You can make ${MAX_PUBLISHED} modules public in a day. Save it as private and make it public tomorrow.`);
  return barred(env, user, id);
}
async function full(env, user) {
  const { modules, size } = await env.DB.prepare(
    `SELECT COUNT(*) AS modules, COALESCE((SELECT sum(v.size) FROM module_versions AS v JOIN modules AS m ON m.id = v.module_id
       WHERE m.user_id = ?1 AND v.revision IN (0, m.revision)), 0) AS size FROM modules WHERE user_id = ?1`,
  ).bind(user.id).first();
  if (modules >= MAX_MODULES) return fail(409, `You can keep up to ${MAX_MODULES} modules.`);
  return size > MAX_STORED ? fail(409, 'Your modules take up all the room there is for one account. Delete some you no longer need.') : null;
}
// What a person says about their module: { about } or { error }.
function described(body, fork) {
  const about = { name: text(body.name, 100), kind: body.kind, fits: text(body.fits, 200), about: text(body.about, 2000), source: text(body.source, 300), status: body.status,
    visibility: body.visibility, origin: body.origin };
  if (!about.name) return { error: fail(400, 'Give the module a name.') };
  if (!Object.hasOwn(KINDS_OF_MODULE, about.kind)) return { error: fail(400, 'Say what kind of module it is.') };
  if (!STATUSES.includes(about.status)) return { error: fail(400, 'Say how it was checked.') };
  if (!['public', 'private'].includes(about.visibility)) return { error: fail(400, 'Choose public or private.') };
  if (!fork && !['stock', 'modified'].includes(about.origin)) return { error: fail(400, 'Say whether it is stock or modified.') };
  return { about };
}

export async function modules(request, env, user, url, id, action, other, answer) {
  await stockUp(env);
  const method = request.method;
  const admin = isAdmin(env, user);
  const me = user ? user.id : '';
  const db = env.DB;
  if (!id && action === 'versions' && method === 'GET') return versionsOf(env, user, url);
  if (!id && method === 'GET') return list(env, user, url);
  if (!id && method === 'POST') {
    if (!user) return fail(401, 'Sign in first.');
    const { body, data, packed, file, error } = await sent(request);
    if (error) return error;
    const { about, error: missing } = described(body, false);
    if (missing) return missing;
    const made = crypto.randomUUID();
    const no = (await full(env, user)) || (about.visibility === 'public' ? await closed(env, user, made) : null);
    if (no) return no;
    await db.batch([
      db.prepare(
        `INSERT INTO modules (id, user_id, name, kind, fits, about, source, status, visibility, origin, plugs, pins, words, revision, created, updated, published)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, 0, '', 0, ?11, ?11, ?12)`,
      ).bind(made, me, about.name, about.kind, about.fits, about.about, about.source, about.status, about.visibility, about.origin, now(), about.visibility === 'public' ? now() : 0),
      ...(await put(env, made, 1, data, packed, file, '')),
      ...trim(env, me),
    ]);
    return json({ id: made });
  }
  if (!id) return fail(405, 'Method not allowed.');

  const m = await db.prepare('SELECT * FROM modules WHERE id = ?').bind(id).first();
  const own = !!user && !!m && m.user_id === me;
  const mine = own || (!!m && admin && m.user_id === OFFICIAL);
  if (!m || !(own || m.visibility === 'public')) return fail(404, 'That module is private, or it is gone.');
  const original = m.fork_of && (await db.prepare("SELECT * FROM modules WHERE id = ? AND (visibility = 'public' OR user_id = ?)").bind(m.fork_of, me).first());

  if (method === 'GET' && !action) {
    if (url.searchParams.has('revision')) {
      const wanted = Number(url.searchParams.get('revision'));
      const row = !mine && wanted < m.shown_from ? null
        : await db.prepare('SELECT data, change FROM module_versions WHERE module_id = ? AND revision = ?').bind(id, wanted).first();
      return row ? json({ id, name: m.name, revision: wanted, change: row.change, data: JSON.parse(row.data) }) : fail(404, 'That version is no longer kept.');
    }
    const [module, versions, forks, suggestions, ideas, data] = await Promise.all([
      db.prepare(`SELECT ${COLUMNS} WHERE m.id = ?3`).bind(me, admin ? 1 : 0, id).first(),
      db.prepare('SELECT revision, change, updated FROM module_versions WHERE module_id = ? AND revision >= ? ORDER BY revision DESC').bind(id, mine ? 1 : m.shown_from).all(),
      db.prepare(`SELECT f.id, f.name, users.name AS author, f.origin, f.changed FROM modules AS f JOIN users ON users.id = f.user_id
        WHERE f.fork_of = ? AND (f.visibility = 'public' OR f.user_id = ?) ORDER BY f.updated DESC LIMIT 50`).bind(id, me).all(),
      user ? db.prepare(`SELECT s.id, s.note, s.state, s.reply, s.created, users.name AS author, s.user_id = ?2 AS yours FROM suggestions AS s JOIN users ON users.id = s.user_id
        WHERE s.module_id = ?1 AND (?3 OR s.user_id = ?2) ORDER BY s.state = 'open' DESC, s.created DESC LIMIT 50`).bind(id, me, mine ? 1 : 0).all() : { results: [] },
      ideasOf(env, user, id, mine),
      stored(env, id, m.revision),
    ]);
    return json({ ...module, versions: versions.results, forked: forks.results, suggested: suggestions.results, ideas, data: JSON.parse(data) });
  }
  if (method === 'GET' && action === 'file') {
    const file = await fileOf(env, id, m.revision);
    return file ? octets(file) : fail(404, 'That module has no harness file of its own.');
  }
  if (method === 'GET' && action === 'comments') return said(env, user, id);
  // What a suggestion would change, for the two people it is between.
  const suggestion = action === 'suggestions' && other && user
    && (await db.prepare('SELECT * FROM suggestions WHERE id = ? AND module_id = ? AND (user_id = ? OR ?)').bind(other, id, me, mine ? 1 : 0).first());
  if (method === 'GET' && action === 'suggestions') {
    const data = suggestion && (await stored(env, suggestion.fork_id, suggestion.fork_version));
    return data ? json({ data: JSON.parse(data), outdated: suggestion.revision !== m.revision }) : fail(404, 'That suggestion is no longer there.');
  }
  if (!user) return fail(401, 'Sign in first.');

  if (!action && method === 'DELETE') {
    if (!own) return fail(403, 'Only the owner can delete it.');
    await removeModules(env, 'id = ?', id);
    return json({});
  }
  // A newer version from its owner. Public ones reach everyone at once.
  if (!action && method === 'PUT') {
    if (!own) return fail(403, 'Only the owner can change it. Fork it, or suggest a fix.');
    const { body, data: sentIn, file, error } = await sent(request);
    if (error) return error;
    const change = text(body.change, 500);
    if (!change) return fail(400, 'Say what changed, so people know whether it matters to them.');
    const before = await stored(env, id, m.revision);
    const data = keepFirmware(sentIn, JSON.parse(before)); // the editor does not send it
    const packed = JSON.stringify(data);
    if (packed === before && !file) return fail(400, 'Nothing is different from the version you have.');
    const no = m.visibility === 'public' ? await barred(env, user, id) : null;
    if (no) return no;
    const base = m.fork_name ? JSON.parse(await stored(env, id, 0)) : null;
    const differs = base ? changed(base, data) : false;
    await db.batch([
      ...(await put(env, id, m.revision + 1, data, packed, file, change)),
      // The tag of a fork is worked out, not chosen: any difference makes it modified. Back to what it was, it is what the original was.
      ...(base ? [db.prepare('UPDATE modules SET changed = ?, origin = CASE WHEN ? THEN ? ELSE fork_origin END WHERE id = ?').bind(differs ? 1 : 0, differs ? 1 : 0, 'modified', id)] : []),
      ...trim(env, me),
    ]);
    return json({ revision: m.revision + 1, changed: differs });
  }
  if (action === 'about' && method === 'PUT') {
    if (!own) return fail(403, 'Only the owner can change it.');
    const { about, error } = described(await bodyOf(request), !!m.fork_name);
    if (error) return error;
    if (about.visibility === 'public' && m.visibility !== 'public') {
      const no = await closed(env, user, id);
      if (no) return no;
    }
    const origin = m.fork_name ? m.origin : about.origin;
    await db.batch([
      db.prepare(
        `UPDATE modules SET name = ?, kind = ?, fits = ?, about = ?, source = ?, status = ?, visibility = ?, origin = ?,
           shown_from = CASE WHEN visibility = 'private' AND ? = 'public' THEN revision ELSE shown_from END,
           published = CASE WHEN visibility = 'private' AND ? = 'public' THEN ? ELSE published END, notice = CASE WHEN ? = 'public' THEN '' ELSE notice END WHERE id = ?`,
      ).bind(about.name, about.kind, about.fits, about.about, about.source, about.status, about.visibility, origin, about.visibility, about.visibility, now(), about.visibility, id),
      ...(origin === m.origin ? [] : [db.prepare(
        'UPDATE modules SET fork_origin = ?1, origin = CASE WHEN changed THEN origin ELSE ?1 END WHERE fork_of = ?2 AND fork_revision = ?3',
      ).bind(origin, id, m.revision)]),
    ]);
    return json({});
  }
  if (method !== 'POST') return fail(405, 'Method not allowed.');

  if (action === 'fork') {
    const body = await bodyOf(request);
    const name = text(body.name, 100) || m.name;
    if (!['public', 'private'].includes(body.visibility)) return fail(400, 'Choose public or private.');
    const made = crypto.randomUUID();
    const no = (await full(env, user)) || (body.visibility === 'public' ? await closed(env, user, made) : null);
    if (no) return no;
    const packed = await stored(env, id, m.revision);
    const { author } = await db.prepare('SELECT name AS author FROM users WHERE id = ?').bind(m.user_id).first();
    await db.batch([
      // Whoever forks it has not checked it yet.
      db.prepare(
        `INSERT INTO modules (id, user_id, name, kind, fits, about, source, status, visibility, origin, plugs, pins, words, revision, created, updated, published,
           fork_of, fork_name, fork_author, fork_revision, fork_origin, changed)
         SELECT ?1, ?2, ?3, kind, fits, about, source, 'untested', ?4, origin, 0, 0, '', 0, ?5, ?5, ?6, id, name, ?7, revision, origin, 0 FROM modules WHERE id = ?8`,
      ).bind(made, me, name, body.visibility, now(), body.visibility === 'public' ? now() : 0, author, id),
      ...(await put(env, made, 1, JSON.parse(packed), packed, await fileOf(env, id, m.revision), `Forked from version ${m.revision} of "${m.name}"`)),
      ...setBase(env, made, packed),
      ...trim(env, me),
    ]);
    return json({ id: made });
  }
  // Catching up with the original: take its version, or keep one's own and note that the original has been looked at.
  if (action === 'sync') {
    if (!own) return fail(403, 'Only the owner can do that.');
    if (!original) return fail(409, 'The original is no longer available. Your fork keeps working as it is.');
    if (original.revision === m.fork_revision) return fail(409, 'It is up to date already.');
    const { take } = await bodyOf(request);
    if (!['theirs', 'mine'].includes(take)) return fail(400, 'Say whose version to keep.');
    const theirs = await stored(env, original.id, original.revision);
    const caught = (differs) => [
      ...setBase(env, id, theirs),
      db.prepare('UPDATE modules SET fork_revision = ?, fork_name = ?, fork_origin = ?, changed = ?, origin = ? WHERE id = ?')
        .bind(original.revision, original.name, original.origin, differs ? 1 : 0, differs ? 'modified' : original.origin, id),
    ];
    if (take === 'mine') {
      await db.batch([...caught(changed(JSON.parse(theirs), JSON.parse(await stored(env, id, m.revision)))), ...trim(env, me)]);
      return json({});
    }
    await db.batch([
      ...(await put(env, id, m.revision + 1, JSON.parse(theirs), theirs, await fileOf(env, original.id, original.revision), `Took version ${original.revision} of "${original.name}"`)),
      ...caught(false),
      ...trim(env, me),
    ]);
    return json({});
  }
  // From a fork to its original.
  if (action === 'suggest') {
    if (!own) return fail(403, 'Only the owner of the fork can do that.');
    if (!original) return fail(409, 'The original is no longer available.');
    if (original.revision !== m.fork_revision) return fail(409, 'The original has changed since. Bring your fork up to date first.');
    const note = text((await bodyOf(request)).note, 1000);
    if (!note) return fail(400, 'Say what you fixed and how you know.');
    if ((await stored(env, id, m.revision)) === (await stored(env, id, 0))) return fail(409, 'Your fork is the same as the original, so there is nothing to suggest.');
    const { waiting } = await db.prepare("SELECT COUNT(*) AS waiting FROM suggestions WHERE user_id = ? AND state = 'open' AND fork_id != ?").bind(me, id).first();
    if (waiting + (await waitingIdeas(env, user)) >= MAX_OPEN) return fail(429, `You can have ${MAX_OPEN} suggestions waiting for an answer.`);
    await db.batch([
      db.prepare("DELETE FROM suggestions WHERE fork_id = ? AND state = 'open'").bind(id),
      db.prepare("INSERT INTO suggestions (id, module_id, user_id, fork_id, fork_version, revision, note, state, created) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)")
        .bind(crypto.randomUUID(), original.id, me, id, m.revision, original.revision, note, now()),
    ]);
    return json({});
  }
  if (action === 'suggestions') {
    if (!suggestion) return fail(404, 'That suggestion is no longer there.');
    if (!mine) return fail(403, 'Only the owner can answer it.');
    if (suggestion.state !== 'open') return fail(409, 'It has been answered already.');
    const settle = (state, reply) => db.prepare('UPDATE suggestions SET state = ?, reply = ? WHERE id = ?').bind(state, reply, other);
    if (answer === 'decline') {
      await settle('declined', text((await bodyOf(request)).reply, 500)).run();
      return json({});
    }
    if (answer !== 'accept') return fail(405, 'Method not allowed.');
    if (suggestion.revision !== m.revision) return fail(409, 'You changed the module after this was suggested, so taking it would undo that. Ask them to bring their fork up to date and suggest it again.');
    const [sentPacked, file, from] = await Promise.all([
      stored(env, suggestion.fork_id, suggestion.fork_version), fileOf(env, suggestion.fork_id, suggestion.fork_version),
      db.prepare('SELECT modules.revision, users.name FROM modules JOIN users ON users.id = user_id WHERE modules.id = ?').bind(suggestion.fork_id).first(),
    ]);
    if (!sentPacked || !from) return fail(404, 'That suggestion is no longer there.');
    const packed = JSON.stringify(keepFirmware(JSON.parse(sentPacked), JSON.parse(await stored(env, id, m.revision))));
    const next = m.revision + 1;
    const base = m.fork_name ? JSON.parse(await stored(env, id, 0)) : null; // this module may be a fork too
    const differs = base ? changed(base, JSON.parse(packed)) : false;
    const origin = base ? (differs ? 'modified' : m.fork_origin) : m.origin;
    await db.batch([
      ...(await put(env, id, next, JSON.parse(packed), packed, file, `${from.name} suggested: ${suggestion.note}`.slice(0, 1200))),
      ...(base ? [db.prepare('UPDATE modules SET changed = ?, origin = ? WHERE id = ?').bind(differs ? 1 : 0, origin, id)] : []),
      settle('accepted', ''),
      // The fork it came from is now the same as the original.
      ...(from.revision === suggestion.fork_version ? [...setBase(env, suggestion.fork_id, packed),
        db.prepare('UPDATE modules SET fork_revision = ?, fork_origin = ?, changed = 0, origin = ? WHERE id = ?').bind(next, origin, origin, suggestion.fork_id)] : []),
      ...trim(env, m.user_id),
    ]);
    return json({});
  }
  // What a later firmware adds to the pins. Its owner's goes straight in; anyone else's waits for the owner.
  if (action === 'firmware') {
    const body = await bodyOf(request);
    const data = JSON.parse(await stored(env, id, m.revision));
    const publish = async (list, change) => {
      const { firmware, ...rest } = data;
      const next = list.length ? { ...rest, firmware: list } : rest;
      await db.batch([...(await put(env, id, m.revision + 1, next, JSON.stringify(next), await fileOf(env, id, m.revision), change)), ...trim(env, m.user_id)]);
      return json({ revision: m.revision + 1 });
    };
    if (body.remove !== undefined) {
      if (!mine) return fail(403, 'Only the owner can change it.');
      if (!firmwareNames(data).includes(body.remove)) return fail(404, 'It has no such firmware.');
      return publish(data.firmware.filter((f) => f.name !== body.remove), `Firmware ${body.remove} removed`);
    }
    const [entry] = checkedFirmware([body], data) || [];
    if (!text(body.name, 60)) return fail(400, 'Say which firmware version it is.');
    if (!entry || entry.pins.some((p) => !p.text)) return fail(400, 'Pick at least one pin and say what it does with that firmware.');
    if (!entry.source) return fail(400, 'Say where the information is from.');
    const after = body.after === undefined ? undefined : text(body.after, 60);
    if (after && !firmwareNames(data).includes(after)) return fail(409, 'The firmware versions have changed. Reload the page.');
    const note = text(body.note, 1000);
    if (!mine) return sendIdea(env, user, id, { ...entry, after }, note);
    const no = own && m.visibility === 'public' ? await barred(env, user, id) : null;
    if (no) return no;
    return publish(addFirmware(data.firmware, entry, after), `Firmware ${entry.name}: ${firmwareInWords(data, entry).join(', ')}`.slice(0, 1000));
  }
  if (action === 'ideas') {
    const idea = await ideaOf(env, id, other);
    if (!idea) return fail(404, 'That suggestion is no longer there.');
    if (!mine) return fail(403, 'Only the owner can answer it.');
    if (answer === 'decline') return settleIdea(env, idea, 'declined', text((await bodyOf(request)).reply, 500));
    if (answer !== 'accept') return fail(405, 'Method not allowed.');
    const data = JSON.parse(await stored(env, id, m.revision));
    const asked = JSON.parse(idea.data);
    const [entry] = checkedFirmware([asked], data) || [];
    if (!entry) return fail(409, 'The pins it is about are no longer in the module. Decline it and say so.');
    const next = { ...data, firmware: addFirmware(data.firmware, entry, asked.after) };
    await db.batch(await put(env, id, m.revision + 1, next, JSON.stringify(next), await fileOf(env, id, m.revision), `${idea.author} added firmware ${entry.name}: ${firmwareInWords(data, entry).join(', ')}`.slice(0, 1000)));
    return settleIdea(env, idea, 'accepted', '');
  }
  // The moderator takes it off the public lists; it stays its owner's. A copyright notice also counts against them.
  if (action === 'remove') {
    if (!admin) return fail(403, 'Only the moderator can do that.');
    const { copyright, reason } = await bodyOf(request);
    if (copyright) await noteTakedown(env, m.user_id, id, m.name, copyright).run();
    await db.batch([
      db.prepare("UPDATE modules SET visibility = 'private', notice = ? WHERE id = ?")
        .bind(copyright ? `Taken down after a copyright notice: ${text(copyright, 500)}` : `Made private by the moderator${text(reason, 500) && `: ${text(reason, 500)}`}`, id),
      db.prepare('DELETE FROM reports WHERE design_id = ?').bind(id),
    ]);
    return json({});
  }
  return (await talk(request, env, user, id, action, mine)) || fail(405, 'Method not allowed.');
}
