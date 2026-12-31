// SPDX-License-Identifier: GPL-3.0-or-later
// Sign-in (Google, GitHub) and saved designs for the web build. No passwords and no
// email addresses are stored: only the provider's account id and a display name.
// Bindings: DB (D1). Variable: ADMIN_USER (users.id of who moderates shared designs).
// TURNSTILE_SITE_KEY and TURNSTILE_SECRET (optional): the bot check before a page is read.
// Secrets: GOOGLE_CLIENT_ID/_SECRET, GITHUB_CLIENT_ID/_SECRET.

import { ai, forgetReadings, reader, tidy } from './ai.js';
import { blocks, blockVersions } from './blocks.js';
import { errors, record } from './errors.js';
import { agree, barred, mustAgree, notices, noteTakedown, refuseTexts, termsFor, textsOf } from './notices.js';
import { promptFor, SCHEMA } from './prompt.js';
import { readHarness } from './tbh.js';
import { bodyOf, fail, isAdmin, json, now, octets, randomToken, readLimited, sha256, text } from './util.js';

const SOURCE = 'https://github.com/th3cavalry/loomwerks'; // the one place to change it
const HOME = 'loomwerks.project2.build';
const FORMER = 'harness.project2.build'; // its address until 2026-12-30. Links to it still work.
const MAX_BYTES = 1_500_000; // under D1's row limit
const MAX_DESIGNS = 100;
const SESSION_SECONDS = 30 * 24 * 3600;
const STATUSES = ['verified', 'measured', 'untested'];
const PAGE = 50;
const MAX_WAITING = 5; // factory submissions per person waiting for approval
const COMMENTS_PER_HOUR = 20;
const KEEP_VERSIONS = 10; // earlier saves kept per design
const MAX_STORED = 40_000_000; // bytes per person, earlier saves included
const MAX_NOTES = 400_000; // characters of bench notes per person and design
const MAX_INDEX = 1_500_000; // characters of a template's connector list

const PROVIDERS = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    user: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid profile',
    id: (u) => u.sub,
    name: (u) => u.name,
  },
  github: {
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    user: 'https://api.github.com/user',
    scope: '',
    id: (u) => u.id,
    name: (u) => u.name || u.login,
  },
};

function cookie(request, name) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return null;
}

// __Host- cookies must be Secure, Path=/ and have no Domain.
const setCookie = (name, value, maxAge) =>
  `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

function redirect(location, cookies = []) {
  const headers = new Headers({ location, 'cache-control': 'no-store' });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status: 302, headers });
}

function credentials(env, provider) {
  const prefix = provider.toUpperCase();
  const id = env[`${prefix}_CLIENT_ID`];
  const secret = env[`${prefix}_CLIENT_SECRET`];
  return id && secret ? { id, secret } : null;
}

// GitHub and Google were told the former address, and send people back only there. It passes them on (moved()).
const returnsTo = (url, provider) => `${url.hostname === HOME ? `https://${FORMER}` : url.origin}/auth/${provider}/callback`;
// Where a page of the former address is now, or null. Not the rest: the page reader still talks to the former address, and
// /edit?former opens the editor there, since a browser keeps unsaved work and the parts library by address.
function moved(request, url) {
  if (url.hostname !== FORMER || request.method !== 'GET' || url.searchParams.has('former')) return null;
  return url.pathname.startsWith('/auth/') || /^\/(\w*(\.html)?)$/.test(url.pathname) ? redirect(`https://${HOME}${url.pathname}${url.search}`) : null;
}

function login(env, url, provider) {
  const keys = credentials(env, provider);
  if (!keys) return fail(503, 'That sign-in is not set up yet.');
  const state = randomToken();
  const target = new URL(PROVIDERS[provider].authorize);
  target.search = new URLSearchParams({
    client_id: keys.id,
    redirect_uri: returnsTo(url, provider),
    response_type: 'code',
    scope: PROVIDERS[provider].scope,
    state,
  });
  return redirect(target.href, [setCookie('__Host-state', `${provider}.${state}`, 600)]);
}

async function callback(request, env, url, provider) {
  const keys = credentials(env, provider);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!keys || !code || !state || cookie(request, '__Host-state') !== `${provider}.${state}`)
    return redirect('/?signin=failed');

  const config = PROVIDERS[provider];
  const tokenReply = await fetch(config.token, {
    method: 'POST',
    headers: { accept: 'application/json' },
    body: new URLSearchParams({
      client_id: keys.id,
      client_secret: keys.secret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: returnsTo(url, provider),
    }),
  });
  const token = tokenReply.ok ? (await tokenReply.json()).access_token : null;
  if (!token) return redirect('/?signin=failed');
  const userReply = await fetch(config.user, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'user-agent': 'loomwerks' },
  });
  if (!userReply.ok) return redirect('/?signin=failed');
  const profile = await userReply.json();
  const providerId = config.id(profile);
  if (providerId === undefined || providerId === null) return redirect('/?signin=failed');

  const user = await env.DB.prepare(
    `INSERT INTO users (id, provider, provider_id, name, created) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (provider, provider_id) DO UPDATE SET name = excluded.name RETURNING id`,
  )
    .bind(crypto.randomUUID(), provider, String(providerId), String(config.name(profile) || 'User').slice(0, 100), now())
    .first();

  // How old the account is, for limits that throwaway accounts should not get around.
  const since = Math.floor(Date.parse(profile.created_at) / 1000) || now();
  await env.DB.prepare('INSERT INTO account_ages (user_id, since) VALUES (?, ?) ON CONFLICT (user_id) DO NOTHING')
    .bind(user.id, since)
    .run();

  const session = randomToken();
  await env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(now()).run();
  await tidy(env); // old pictures go even when nobody uses the reader
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)')
    .bind(await sha256(session), user.id, now() + SESSION_SECONDS)
    .run();
  return redirect('/', [setCookie('__Host-session', session, SESSION_SECONDS), setCookie('__Host-state', '', 0)]);
}

async function currentUser(request, env) {
  const session = cookie(request, '__Host-session');
  if (!session) return null;
  return env.DB.prepare(
    `SELECT users.id, users.name, users.provider, users.provider_id, since, agreements.version AS terms
     FROM sessions JOIN users ON users.id = sessions.user_id LEFT JOIN account_ages ON account_ages.user_id = users.id
       LEFT JOIN agreements ON agreements.user_id = users.id
     WHERE sessions.token_hash = ? AND sessions.expires > ?`,
  )
    .bind(await sha256(session), now())
    .first();
}

const FEEDBACK = [['votes', 'item_id'], ['comments', 'item_id'], ['bench', 'item_id'], ['reports', 'design_id']];
const removeFeedback = (env, ids, ...args) =>
  FEEDBACK.map(([table, key]) => env.DB.prepare(`DELETE FROM ${table} WHERE ${key} IN (${ids})`).bind(...args));

const dropStrayConnectors = (env) =>
  env.DB.prepare('DELETE FROM factory_connectors WHERE factory_id NOT IN (SELECT id FROM factory)');

// Removes designs matching `where` (on the designs table) and everything hanging off them.
// Approved factory templates are frozen copies and stay; their author can withdraw them.
function removeDesigns(env, where, ...args) {
  const ids = `SELECT id FROM designs WHERE ${where}`;
  return env.DB.batch([
    ...removeFeedback(env, ids, ...args),
    env.DB.prepare(`DELETE FROM factory WHERE state != 'approved' AND design_id IN (${ids})`).bind(...args),
    ...['shares', 'credits', 'versions'].map((table) =>
      env.DB.prepare(`DELETE FROM ${table} WHERE design_id IN (${ids})`).bind(...args),
    ),
    env.DB.prepare(`DELETE FROM designs WHERE ${where}`).bind(...args),
    dropStrayConnectors(env),
  ]);
}

const removeTemplates = (env, column, value) =>
  env.DB.batch([
    ...removeFeedback(env, `SELECT id FROM factory WHERE ${column} = ?`, value),
    env.DB.prepare(`DELETE FROM factory WHERE ${column} = ?`).bind(value),
    dropStrayConnectors(env),
  ]);

const owns = (env, user, id) =>
  env.DB.prepare('SELECT id FROM designs WHERE id = ? AND user_id = ?').bind(id, user.id).first();

// Owner only: publish (PUT) or make private again (DELETE).
async function share(request, env, user, id) {
  if (!(await owns(env, user, id))) return fail(404, 'Not found.');
  if (request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM shares WHERE design_id = ?').bind(id).run();
    return json({});
  }
  if (request.method !== 'PUT') return fail(405, 'Method not allowed.');
  const body = await bodyOf(request);
  const vehicle = text(body.vehicle, 80);
  const engine = text(body.engine, 80);
  if (!vehicle && !engine) return fail(400, 'Give a vehicle or an engine so others can find it.');
  if (!STATUSES.includes(body.status)) return fail(400, 'Say how the design was checked.');
  const { data } = await env.DB.prepare('SELECT data FROM designs WHERE id = ?').bind(id).first();
  const texts = await textsOf(new Uint8Array(data)).catch(() => null);
  if (!texts) return fail(400, 'The design could not be read. Save it online again and retry.');
  const refusal = (await barred(env, user, id)) || refuseTexts(body, texts);
  if (refusal) return refusal;
  await env.DB.prepare(
    `INSERT INTO shares (design_id, vehicle, engine, description, status, published) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (design_id) DO UPDATE SET vehicle = excluded.vehicle, engine = excluded.engine,
       description = excluded.description, status = excluded.status`,
  )
    .bind(id, vehicle, engine, text(body.description, 1000), body.status, now())
    .run();
  return json({});
}

// The connectors of a .tbh file as rows for factory_connectors.
async function connectorRows(bytes) {
  return (await readHarness(bytes)).map((c) => ({
    label: text(c.label, 100),
    code: text(c.factoryCode, 60),
    part_number: text(c.partNumber, 100),
    manufacturer: text(c.manufacturer, 100),
    description: text(c.description, 300),
    gender: ['male', 'female'].includes(c.gender) ? c.gender : 'none',
    pins: JSON.stringify(
      c.pins.map((p) => ({
        label: text(p.label, 40),
        circuit: text(p.circuit, 200),
        wires: p.wires.map((w) => [w.color, w.size].filter(Boolean).join(' ')).filter(Boolean).join(', '),
        notes: text(p.notes, 300),
      })),
    ),
  }));
}

// Owner only: sends a frozen copy of the design to the moderator as a factory template.
async function submit(request, env, user, id) {
  if (request.method !== 'POST') return fail(405, 'Method not allowed.');
  if (!(await owns(env, user, id))) return fail(404, 'Not found.');
  const body = await bodyOf(request);
  const [make, model, chassis, engine, years] = ['make', 'model', 'chassis', 'engine', 'years'].map((f) =>
    text(body[f], 60),
  );
  if (!make || !(model || chassis || engine))
    return fail(400, 'Give the make, and at least a model, chassis or engine.');
  if (!STATUSES.includes(body.status)) return fail(400, 'Say how the harness was checked.');
  const { waiting } = await env.DB.prepare(
    "SELECT COUNT(*) AS waiting FROM factory WHERE user_id = ? AND state = 'pending' AND design_id != ?",
  )
    .bind(user.id, id)
    .first();
  if (waiting >= MAX_WAITING) return fail(409, `You can have ${MAX_WAITING} submissions waiting for approval.`);
  const { data } = await env.DB.prepare('SELECT data FROM designs WHERE id = ?').bind(id).first();
  const rows = await connectorRows(new Uint8Array(data)).catch(() => null);
  const texts = await textsOf(new Uint8Array(data)).catch(() => null);
  if (!rows || !texts) return fail(400, 'The design could not be read. Save it online again and retry.');
  const refusal = (await barred(env, user, id)) || refuseTexts(body, texts);
  if (refusal) return refusal;
  if (!rows.length) return fail(400, 'A factory harness needs at least one connector.');
  const index = JSON.stringify(rows);
  if (index.length > MAX_INDEX) return fail(413, 'That design has too many pins for a template.');
  const template = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM factory WHERE design_id = ? AND state != 'approved'").bind(id),
    dropStrayConnectors(env),
    env.DB.prepare(
      `INSERT INTO factory (id, design_id, user_id, name, make, model, chassis, engine, years, description, status,
         based_on, based_on_author, data, size, updated, state)
       SELECT ?, designs.id, user_id, name, ?, ?, ?, ?, ?, ?, ?, source_name, author, data, size, ?, 'pending'
       FROM designs LEFT JOIN credits ON credits.design_id = designs.id WHERE designs.id = ?`,
    ).bind(
      template, make, model, chassis, engine, years, text(body.description, 1000), body.status, now(), id,
    ),
    env.DB.prepare(
      `INSERT INTO factory_connectors
         (factory_id, position, label, code, part_number, manufacturer, description, gender, pins)
       SELECT ?, key, value ->> 'label', value ->> 'code', value ->> 'part_number', value ->> 'manufacturer',
         value ->> 'description', value ->> 'gender', value ->> 'pins' FROM json_each(?)`,
    ).bind(template, index),
  ]);
  return json({});
}

// The two public lists. Both have the same columns once selected from here.
const LISTS = {
  shared: `SELECT designs.id, designs.name, designs.updated, designs.user_id, designs.data, designs.size,
      shares.vehicle, shares.engine, shares.description, shares.status, credits.author AS based_on_author,
      credits.source_name AS based_on, 'approved' AS state, 1 AS revision
    FROM shares JOIN designs ON designs.id = shares.design_id LEFT JOIN credits ON credits.design_id = designs.id`,
  factory: `SELECT id, name, updated, user_id, data, size,
      trim(make || ' ' || model || ' ' || chassis || ' ' || years) AS vehicle, engine, description, status,
      based_on_author, based_on, state, revision
    FROM factory WHERE state != 'declined'`,
};

const searchWords = (query) => query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);

async function listItems(env, user, kind, query) {
  const me = user ? user.id : '';
  const admin = isAdmin(env, user) ? 1 : 0;
  // instr, because D1 refuses LIKE patterns over 50 bytes. Every word has to appear somewhere.
  const words = searchWords(query);
  const match = words.map(
    () => "AND instr(lower(item.name || ' ' || vehicle || ' ' || engine || ' ' || description), ?) > 0",
  );
  const count = (where) => `(SELECT COUNT(*) FROM ${where})`;
  const { results } = await env.DB.prepare(
    `SELECT item.id, item.name, item.updated, users.name AS author, vehicle, engine, description, status,
       based_on_author, based_on, state, revision, item.user_id = ? AS mine,
       ${count('votes WHERE item_id = item.id AND value = 1')} AS up,
       ${count('votes WHERE item_id = item.id AND value = -1')} AS down,
       ${count('comments WHERE item_id = item.id')} AS comments,
       COALESCE((SELECT value FROM votes WHERE item_id = item.id AND user_id = ?), 0) AS vote,
       CASE WHEN ? THEN ${count('reports WHERE design_id = item.id')} ELSE 0 END AS reports
     FROM (${LISTS[kind]}) AS item JOIN users ON users.id = item.user_id
     WHERE (state = 'approved' OR ?) ${match.join(' ')}
     ORDER BY state = 'pending' DESC, reports DESC, up - down DESC, item.updated DESC LIMIT ${PAGE}`,
  )
    .bind(me, me, admin, admin, ...words)
    .all();
  return results;
}

// Connectors of the approved templates, by part number, name, or the vehicle they are from.
async function findConnectors(env, query) {
  const words = searchWords(query);
  if (!words.length) return [];
  // Part numbers are written with and without spaces and dashes; both should match.
  const bare = "replace(replace(replace(lower(part_number), ' ', ''), '-', ''), '.', '')";
  const match = words.map(
    () => `instr(lower(label || ' ' || code || ' ' || part_number || ' ' || manufacturer || ' ' || c.description || ' ' || make
      || ' ' || model || ' ' || chassis || ' ' || engine || ' ' || years) || ' ' || ${bare}, ?) > 0`,
  );
  const squashed = query.toLowerCase().replace(/[\s.-]/g, '');
  const { results } = await env.DB.prepare(
    `SELECT c.label, code, part_number, manufacturer, c.description, gender, pins, position, factory.id AS template,
       factory.name AS harness, trim(make || ' ' || model || ' ' || chassis || ' ' || years) AS vehicle, engine,
       status, users.name AS author
     FROM factory_connectors AS c JOIN factory ON factory.id = c.factory_id JOIN users ON users.id = factory.user_id
     WHERE state = 'approved' AND ((${match.join(' AND ')}) OR (length(?) > 3 AND instr(${bare}, ?) > 0))
     ORDER BY ${bare} = ? DESC, make, model, c.label LIMIT ${PAGE}`,
  )
    .bind(...words, squashed, squashed, squashed)
    .all();
  return results.map((row) => ({ ...row, pins: JSON.parse(row.pins) }));
}

async function approve(env, item) {
  const { design_id: design } = await env.DB.prepare('SELECT design_id FROM factory WHERE id = ?').bind(item.id).first();
  const old = await env.DB.prepare("SELECT id FROM factory WHERE design_id = ? AND state = 'approved'")
    .bind(design)
    .first();
  if (!old) return env.DB.prepare("UPDATE factory SET state = 'approved' WHERE id = ?").bind(item.id).run();
  // A corrected version takes the old one's place. Votes were about the old one, so they start over.
  const columns = `name, make, model, chassis, engine, years, description, status, based_on, based_on_author,
    data, size, updated`;
  return env.DB.batch([
    env.DB.prepare(
      `UPDATE factory SET (${columns}) = (SELECT ${columns} FROM factory WHERE id = ?), revision = revision + 1
       WHERE id = ?`,
    ).bind(item.id, old.id),
    env.DB.prepare('DELETE FROM factory WHERE id = ?').bind(item.id),
    env.DB.prepare('DELETE FROM factory_connectors WHERE factory_id = ?').bind(old.id),
    env.DB.prepare('UPDATE factory_connectors SET factory_id = ? WHERE factory_id = ?').bind(old.id, item.id),
    env.DB.prepare('DELETE FROM votes WHERE item_id = ?').bind(old.id),
    env.DB.prepare('DELETE FROM reports WHERE design_id = ?').bind(old.id),
  ]);
}

// The shared designs and the factory templates. Reading needs no sign-in; anything else does.
async function library(request, env, user, url, kind, id, action) {
  const method = request.method;
  if (!id) {
    if (method !== 'GET') return fail(405, 'Method not allowed.');
    return json({ designs: await listItems(env, user, kind, text(url.searchParams.get('q'), 200)) });
  }
  const admin = isAdmin(env, user);
  const item = await env.DB.prepare(
    `SELECT item.*, users.name AS author FROM (${LISTS[kind]}) AS item JOIN users ON users.id = item.user_id
     WHERE item.id = ?`,
  )
    .bind(id)
    .first();
  const mine = !!user && !!item && item.user_id === user.id;
  const pending = !!item && item.state === 'pending';
  if (!item || (pending && !mine && !admin)) return fail(404, 'Not found.');

  if (!action && method === 'GET') return octets(item.data);
  if (action === 'comments' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT comments.id, place, text, comments.created, users.name AS author, comments.user_id = ? OR ? AS removable
       FROM comments JOIN users ON users.id = comments.user_id WHERE item_id = ?
       ORDER BY comments.created DESC LIMIT 200`,
    )
      .bind(user ? user.id : '', admin ? 1 : 0, id)
      .all();
    const reports = admin
      ? (await env.DB.prepare('SELECT reason FROM reports WHERE design_id = ? ORDER BY created DESC LIMIT 50').bind(id).all())
          .results.map((r) => r.reason)
      : [];
    return json({ comments: results, reports });
  }
  if (!user) return fail(401, 'Sign in first.');
  if (method !== 'POST') return fail(405, 'Method not allowed.');

  // Taking something out of a list. The author keeps their own design either way.
  if (action === 'remove') {
    if (!mine && !admin) return fail(403, 'Only the author or the moderator can do that.');
    const { copyright } = await bodyOf(request);
    if (admin && !mine && copyright) {
      // The design is noted, not its frozen copy, so that sending it again does not get round it.
      const source = kind === 'factory' && (await env.DB.prepare('SELECT design_id FROM factory WHERE id = ?').bind(id).first());
      await noteTakedown(env, item.user_id, source ? source.design_id : id, item.name, copyright).run();
    }
    if (kind === 'factory') await removeTemplates(env, 'id', id);
    else await env.DB.prepare('DELETE FROM shares WHERE design_id = ?').bind(id).run();
    return json({});
  }
  if (action === 'approve' || action === 'decline') {
    if (!admin) return fail(403, 'Only the moderator can do that.');
    if (!pending) return fail(409, 'That is not waiting for approval.');
    if (action === 'approve') await approve(env, item);
    else
      await env.DB.prepare("UPDATE factory SET state = 'declined', note = ? WHERE id = ?")
        .bind(text((await bodyOf(request)).note, 500), id)
        .run();
    return json({});
  }
  if (pending) return fail(409, 'That is still waiting for approval.');

  if (action === 'copy') {
    const { results } = await env.DB.prepare('SELECT name FROM designs WHERE user_id = ?').bind(user.id).all();
    if (results.length >= MAX_DESIGNS) return fail(409, `You can keep up to ${MAX_DESIGNS} designs.`);
    const taken = new Set(results.map((d) => d.name));
    let name = item.name;
    for (let n = 2; taken.has(name); n++) name = `${item.name.slice(0, 94)} (${n})`;
    const copy = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO designs (id, user_id, name, data, size, updated) VALUES (?, ?, ?, ?, ?, ?)').bind(
        copy, user.id, name, new Uint8Array(item.data), item.size, now(),
      ),
      env.DB.prepare('INSERT INTO credits (design_id, author, source_name) VALUES (?, ?, ?)').bind(
        copy, item.author, item.name,
      ),
    ]);
    return json({ id: copy, name });
  }
  const body = await bodyOf(request);
  if (action === 'report') {
    const reason = text(body.reason, 500);
    if (!reason) return fail(400, 'Say what is wrong with it.');
    await env.DB.prepare(
      `INSERT INTO reports (design_id, user_id, reason, created) VALUES (?, ?, ?, ?)
       ON CONFLICT (design_id, user_id) DO UPDATE SET reason = excluded.reason, created = excluded.created`,
    )
      .bind(id, user.id, reason, now())
      .run();
    return json({});
  }
  if (action === 'vote') {
    if (mine) return fail(403, 'You cannot vote on your own design.');
    if (![1, 0, -1].includes(body.value)) return fail(400, 'That is not a vote.');
    await (body.value
      ? env.DB.prepare(
          `INSERT INTO votes (item_id, user_id, value) VALUES (?, ?, ?)
           ON CONFLICT (item_id, user_id) DO UPDATE SET value = excluded.value`,
        ).bind(id, user.id, body.value)
      : env.DB.prepare('DELETE FROM votes WHERE item_id = ? AND user_id = ?').bind(id, user.id)
    ).run();
    return json({});
  }
  if (action === 'comments') {
    const comment = text(body.text, 1000);
    if (!comment) return fail(400, 'Write a comment first.');
    const { recent } = await env.DB.prepare('SELECT COUNT(*) AS recent FROM comments WHERE user_id = ? AND created > ?')
      .bind(user.id, now() - 3600)
      .first();
    if (recent >= COMMENTS_PER_HOUR) return fail(429, 'That is a lot of comments. Try again in an hour.');
    await env.DB.prepare('INSERT INTO comments (id, item_id, user_id, place, text, created) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), id, user.id, text(body.place, 60), comment, now())
      .run();
    return json({});
  }
  return fail(405, 'Method not allowed.');
}

// Before a save replaces a design: keeps what is there as an earlier version, then drops the
// oldest versions over the limits.
async function keepVersion(env, user, name, adding) {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO versions (id, design_id, data, size, updated)
       SELECT ?, id, data, size, updated FROM designs WHERE user_id = ? AND name = ?`,
    ).bind(crypto.randomUUID(), user.id, name),
    env.DB.prepare(
      `DELETE FROM versions WHERE id IN (SELECT id FROM (
         SELECT versions.id, row_number() OVER (PARTITION BY design_id ORDER BY versions.updated DESC, versions.rowid DESC) AS nth,
           sum(versions.size) OVER (ORDER BY versions.updated DESC, versions.rowid DESC) AS total
         FROM versions JOIN designs ON designs.id = design_id WHERE user_id = ?)
       WHERE nth > ? OR total > ? - (SELECT COALESCE(sum(size), 0) FROM designs WHERE user_id = ?))`,
    ).bind(user.id, KEEP_VERSIONS, MAX_STORED - adding, user.id),
  ]);
}

async function versions(request, env, user, id, version) {
  if (request.method !== 'GET') return fail(405, 'Method not allowed.');
  if (!(await owns(env, user, id))) return fail(404, 'Not found.');
  if (!version) {
    const { results } = await env.DB.prepare(
      'SELECT id, size, updated FROM versions WHERE design_id = ? ORDER BY updated DESC, rowid DESC',
    )
      .bind(id)
      .all();
    return json({ versions: results });
  }
  const row = await env.DB.prepare('SELECT data FROM versions WHERE id = ? AND design_id = ?').bind(version, id).first();
  return row ? octets(row.data) : fail(404, 'Not found.');
}

// A person's own notes on a design from the bench page (checklist, fuses, board): one JSON
// object. PUT sends only what changed (null removes a key), so two devices do not undo each other.
async function bench(request, env, user, item) {
  if (request.method === 'GET') {
    const row = await env.DB.prepare('SELECT data FROM bench WHERE user_id = ? AND item_id = ?').bind(user.id, item).first();
    return json({ notes: row ? JSON.parse(row.data) : {} });
  }
  if (request.method !== 'PUT') return fail(405, 'Method not allowed.');
  const changes = await request.json().catch(() => null);
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return fail(400, 'Those are not notes.');
  const patch = JSON.stringify(changes);
  if (patch.length > MAX_NOTES) return fail(413, 'Too many notes.');
  const { others } = await env.DB.prepare('SELECT COUNT(*) AS others FROM bench WHERE user_id = ? AND item_id != ?')
    .bind(user.id, item)
    .first();
  if (others >= 2 * MAX_DESIGNS) return fail(409, 'You have notes on too many designs.');
  const saved = await env.DB.prepare(
    `INSERT INTO bench (user_id, item_id, data) VALUES (?1, ?2, json_patch('{}', ?3))
     ON CONFLICT (user_id, item_id) DO UPDATE SET data = json_patch(data, ?3) WHERE length(json_patch(data, ?3)) <= ?4
     RETURNING length(data) AS size`,
  )
    .bind(user.id, item, patch, MAX_NOTES)
    .first();
  return saved ? json({}) : fail(413, 'Too many notes.');
}

async function designs(request, env, user, url, id) {
  const method = request.method;
  if (!id && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT id, name, size, updated, shares.design_id IS NOT NULL AS shared, vehicle, engine, description, status,
         (SELECT reason FROM takedowns WHERE item = designs.id ORDER BY created DESC LIMIT 1) AS takedown,
         (SELECT json_object('make', make, 'model', model, 'chassis', chassis, 'engine', engine, 'years', years,
            'description', description, 'status', status, 'state', state, 'note', note)
          FROM factory WHERE design_id = designs.id ORDER BY state = 'approved' LIMIT 1) AS factory
       FROM designs LEFT JOIN shares ON shares.design_id = designs.id WHERE user_id = ? ORDER BY updated DESC`,
    )
      .bind(user.id)
      .all();
    return json({ designs: results });
  }
  // Saving under an existing name replaces that design.
  if (!id && method === 'PUT') {
    const name = (url.searchParams.get('name') || '').trim();
    if (!name || name.length > 100) return fail(400, 'Give the design a name of 1 to 100 characters.');
    const data = await readLimited(request, MAX_BYTES);
    if (!data) return fail(413, 'That design is too large to save online.');
    // A .tbh file is a zip.
    if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) return fail(400, 'That is not a .tbh file.');
    const { others } = await env.DB.prepare('SELECT COUNT(*) AS others FROM designs WHERE user_id = ? AND name != ?')
      .bind(user.id, name)
      .first();
    if (others >= MAX_DESIGNS) return fail(409, `You can keep up to ${MAX_DESIGNS} designs.`);
    await keepVersion(env, user, name, data.length);
    const saved = await env.DB.prepare(
      `INSERT INTO designs (id, user_id, name, data, size, updated) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, name) DO UPDATE SET data = excluded.data, size = excluded.size, updated = excluded.updated
       RETURNING id`,
    )
      .bind(crypto.randomUUID(), user.id, name, data, data.length, now())
      .first();
    return json({ id: saved.id });
  }
  if (id && method === 'GET') {
    const row = await env.DB.prepare('SELECT data FROM designs WHERE id = ? AND user_id = ?').bind(id, user.id).first();
    if (!row) return fail(404, 'Not found.');
    return octets(row.data);
  }
  if (id && method === 'DELETE') {
    if (!(await owns(env, user, id))) return fail(404, 'Not found.');
    await removeDesigns(env, 'id = ?', id);
    return json({});
  }
  return fail(405, 'Method not allowed.');
}

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const now = moved(request, url);
  if (now) return now;
  if (url.hostname === 'project2.build') {
    // The front page of the whole domain. Loomwerks itself lives at HOME.
    if (path === '/' && env.ASSETS) return env.ASSETS.fetch(new Request(new URL('/project2', url), request));
    if (!/^\/[\w./-]+\.(js|css|woff2|tbh|txt)$/.test(path)) return Response.redirect('https://project2.build/', 302);
  }
  if (path === '/source') return Response.redirect(SOURCE, 302);

  const auth = path.match(/^\/auth\/(google|github)(\/callback)?$/);
  if (auth && request.method === 'GET')
    return auth[2] ? callback(request, env, url, auth[1]) : login(env, url, auth[1]);

  if (/^\/engine-[0-9a-f]{12}\.wasm$/.test(path)) return engine(request, env);
  if (!path.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : fail(404, 'Not found.');

  // The machine that reads pages signs in with its own key, not a cookie.
  if (path.startsWith('/api/reader/')) return reader(request, env, path.slice('/api/reader/'.length));

  // Changes must come from this site's own pages.
  if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) return fail(403, 'Wrong origin.');

  const user = await currentUser(request, env);
  const first = mustAgree(request, user, path);
  if (first) return first;
  const item = path.match(
    /^\/api\/(shared|factory)(?:\/([0-9a-f-]{36})(?:\/(copy|report|remove|vote|comments|approve|decline))?)?$/,
  );
  if (item) return library(request, env, user, url, item[1], item[2], item[3]);
  const problem = path.match(/^\/api\/errors(?:\/([0-9a-f]{32}))?$/);
  if (problem) return errors(request, env, user, problem[1]);
  const notice = path.match(/^\/api\/notices(?:\/([0-9a-f-]{36}))?$/);
  if (notice) return notices(request, env, user, notice[1]);
  if (path === '/api/blocks/versions' && request.method === 'GET') return blockVersions(env, user, url);
  const block = path.match(/^\/api\/blocks(?:\/([0-9a-f-]{36})(?:\/(submit|approve|decline))?)?$/);
  if (block) return blocks(request, env, user, url, block[1], block[2]);
  if (path === '/api/ai' || path.startsWith('/api/ai/')) return ai(request, env, user, path.slice('/api/ai'.length + 1));
  if (path === '/api/prompt' && request.method === 'GET') return json({ prompt: promptFor(), schema: SCHEMA });
  if (path === '/api/connectors' && request.method === 'GET')
    return json({ connectors: await findConnectors(env, text(url.searchParams.get('q'), 200)) });
  if (path === '/api/me' && request.method === 'GET') {
    const waiting =
      isAdmin(env, user) && (await env.DB.prepare(
        "SELECT (SELECT COUNT(*) FROM factory WHERE state = 'pending') AS n, (SELECT COUNT(*) FROM blocks WHERE state = 'pending' OR next IS NOT NULL) AS blocks, (SELECT COUNT(*) FROM errors WHERE fixed = '') AS problems",
      ).first());
    return json({
      user: user ? { name: user.name, provider: user.provider } : null,
      terms: user ? termsFor(user) : null,
      admin: isAdmin(env, user),
      waiting: waiting ? waiting.n : 0,
      waitingBlocks: waiting ? waiting.blocks : 0,
      problems: waiting ? waiting.problems : 0,
      providers: Object.keys(PROVIDERS).filter((p) => credentials(env, p)),
    });
  }
  if (!user) return fail(401, 'Sign in first.');

  if (path === '/api/agree') return agree(request, env, user);
  if (path === '/api/logout' && request.method === 'POST') {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(await sha256(cookie(request, '__Host-session')))
      .run();
    const reply = json({});
    reply.headers.append('set-cookie', setCookie('__Host-session', '', 0));
    return reply;
  }
  if (path === '/api/account' && request.method === 'DELETE') {
    await removeTemplates(env, 'user_id', user.id);
    await removeDesigns(env, 'user_id = ?', user.id);
    await forgetReadings(env, user);
    await env.DB.batch(
      ['DELETE FROM reports WHERE user_id = ?', 'DELETE FROM votes WHERE user_id = ?',
        'DELETE FROM comments WHERE user_id = ?', 'DELETE FROM block_versions WHERE block_id IN (SELECT id FROM blocks WHERE user_id = ?)', 'DELETE FROM blocks WHERE user_id = ?', 'DELETE FROM bench WHERE user_id = ?', 'DELETE FROM account_ages WHERE user_id = ?', 'DELETE FROM agreements WHERE user_id = ?', 'DELETE FROM sessions WHERE user_id = ?', 'DELETE FROM users WHERE id = ?']
        .map((sql) => env.DB.prepare(sql).bind(user.id)),
    );
    const reply = json({});
    reply.headers.append('set-cookie', setCookie('__Host-session', '', 0));
    return reply;
  }
  const sharing = path.match(/^\/api\/designs\/([0-9a-f-]{36})\/share$/);
  if (sharing) return share(request, env, user, sharing[1]);
  const notes = path.match(/^\/api\/bench\/([0-9a-f-]{36})$/);
  if (notes) return bench(request, env, user, notes[1]);
  const history = path.match(/^\/api\/designs\/([0-9a-f-]{36})\/versions(?:\/([0-9a-f-]{36}))?$/);
  if (history) return versions(request, env, user, history[1], history[2]);
  const submission = path.match(/^\/api\/designs\/([0-9a-f-]{36})\/factory$/);
  if (submission) return submit(request, env, user, submission[1]);
  const comment = path.match(/^\/api\/comments\/([0-9a-f-]{36})$/);
  if (comment && request.method === 'DELETE') {
    const { meta } = await env.DB.prepare('DELETE FROM comments WHERE id = ? AND (user_id = ? OR ?)')
      .bind(comment[1], user.id, isAdmin(env, user) ? 1 : 0)
      .run();
    return meta.changes ? json({}) : fail(404, 'Not found.');
  }
  const design = path.match(/^\/api\/designs(?:\/([0-9a-f-]{36}))?$/);
  if (design) return designs(request, env, user, url, design[1]);
  return fail(404, 'Not found.');
}

// The app itself. A single file may be 25 MiB at most, so it is kept compressed (web/stamp.py) and sent that way:
// browsers unpack it by themselves. Its name changes with its contents, so they can keep it.
async function engine(request, env) {
  if (!env.ASSETS || !['GET', 'HEAD'].includes(request.method)) return fail(404, 'Not found.');
  const kept = await env.ASSETS.fetch(new Request(`${request.url}.gz`, { method: request.method }));
  if (kept.status !== 200) return fail(404, 'Not found.');
  return new Response(kept.body, { encodeBody: 'manual', headers: {
    'Content-Type': 'application/wasm', 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff' } });
}

// A fault of ours is written down (server/errors.js) and answered plainly, instead of with Cloudflare's error page.
async function answer(request, env, context) {
  try {
    return await handle(request, env);
  } catch (e) {
    console.error(e);
    const page = `${request.method} ${new URL(request.url).pathname}`;
    const noted = record(env, { kind: 'server', message: e?.message || String(e), stack: e?.stack || '', page, version: '', browser: '' }).catch(() => {});
    if (context?.waitUntil) context.waitUntil(noted);
    else await noted;
    return fail(500, 'Something went wrong on our side. It has been noted. Please try again in a minute.');
  }
}

export default { fetch: answer };
