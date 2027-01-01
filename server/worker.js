// SPDX-License-Identifier: GPL-3.0-or-later
// Sign-in (Google, GitHub) and saved designs for the web build. No passwords and no
// email addresses are stored: only the provider's account id and a display name.
// Bindings: DB (D1). Variable: ADMIN_USER (users.id of who moderates the public modules).
// TURNSTILE_SITE_KEY and TURNSTILE_SECRET (optional): the bot check before a page is read.
// Secrets: GOOGLE_CLIENT_ID/_SECRET, GITHUB_CLIENT_ID/_SECRET.

import { ai, forgetReadings, reader, tidy } from './ai.js';
import { errors, record } from './errors.js';
import { factory, findFactory, removeFactory } from './factory.js';
import { OFFICIAL, findConnectors, modules, removeModules } from './library.js';
import { agree, mustAgree, notices, termsFor } from './notices.js';
import { promptFor, SCHEMA } from './prompt.js';
import { bodyOf, fail, guarded, isAdmin, json, now, octets, randomToken, readLimited, sha256, text } from './util.js';

const SOURCE = 'https://github.com/th3cavalry/loomwerks'; // the one place to change it
const HOME = 'loomwerks.project2.build';
const FORMER = 'harness.project2.build'; // its address until 2026-12-30. Links to it still work.
const MAX_BYTES = 1_500_000; // under D1's row limit
const MAX_DESIGNS = 100;
const SESSION_SECONDS = 30 * 24 * 3600;
const KEEP_VERSIONS = 10; // earlier saves kept per design
const MAX_STORED = 40_000_000; // bytes per person, earlier saves included
const MAX_NOTES = 400_000; // characters of bench notes per person and design
const MAX_ALL_NOTES = 8_000_000; // and per person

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

// Nobody may look like the site itself.
const displayName = (name) => {
  const shown = text(String(name || ''), 100);
  return !shown || /project\s*2\W*build|loomwerks/i.test(shown.normalize('NFKC').replace(/[\u200b-\u200d\u2060]/g, '')) ? 'User' : shown;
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
  return redirect(target.href, [setCookie('__Host-state', `${provider}.${state}${url.searchParams.get('from') === 'edit' ? '.edit' : ''}`, 600)]);
}

async function callback(request, env, url, provider) {
  const keys = credentials(env, provider);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const begun = cookie(request, '__Host-state') || '';
  const home = begun.endsWith('.edit') ? '/edit' : '/'; // where the person pressed Sign in
  if (!keys || !code || !state || begun.replace(/\.edit$/, '') !== `${provider}.${state}`)
    return redirect(`${home}?signin=failed`);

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
  if (!token) return redirect(`${home}?signin=failed`);
  const userReply = await fetch(config.user, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'user-agent': 'loomwerks' },
  });
  if (!userReply.ok) return redirect(`${home}?signin=failed`);
  const profile = await userReply.json();
  const providerId = config.id(profile);
  if (providerId === undefined || providerId === null) return redirect(`${home}?signin=failed`);

  const user = await env.DB.prepare(
    `INSERT INTO users (id, provider, provider_id, name, created) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (provider, provider_id) DO UPDATE SET name = excluded.name RETURNING id`,
  )
    .bind(crypto.randomUUID(), provider, String(providerId), displayName(config.name(profile)), now())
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
  return redirect(home, [setCookie('__Host-session', session, SESSION_SECONDS), setCookie('__Host-state', '', 0)]);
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

// Removes designs matching `where` (on the designs table) and everything hanging off them.
function removeDesigns(env, where, ...args) {
  const ids = `SELECT id FROM designs WHERE ${where}`;
  return env.DB.batch([
    env.DB.prepare(`DELETE FROM bench WHERE item_id IN (${ids})`).bind(...args),
    env.DB.prepare(`DELETE FROM versions WHERE design_id IN (${ids})`).bind(...args),
    env.DB.prepare(`DELETE FROM designs WHERE ${where}`).bind(...args),
  ]);
}
const owns = (env, user, id) =>
  env.DB.prepare('SELECT id FROM designs WHERE id = ? AND user_id = ?').bind(id, user.id).first();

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
  const sent = await readLimited(request, 4 * MAX_NOTES);
  if (!sent) return fail(413, 'Too many notes.');
  let changes = null;
  try {
    changes = JSON.parse(new TextDecoder().decode(sent));
  } catch {
    // answered below
  }
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return fail(400, 'Those are not notes.');
  const patch = JSON.stringify(changes);
  if (patch.length > MAX_NOTES) return fail(413, 'Too many notes.');
  const { others, size } = await env.DB.prepare('SELECT COUNT(*) AS others, COALESCE(SUM(length(data)), 0) AS size FROM bench WHERE user_id = ? AND item_id != ?')
    .bind(user.id, item)
    .first();
  if (others >= 2 * MAX_DESIGNS || size + patch.length > MAX_ALL_NOTES) return fail(409, 'You have notes on too many designs.');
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
    const { results } = await env.DB.prepare('SELECT id, name, size, updated FROM designs WHERE user_id = ? ORDER BY updated DESC')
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

// A person clicking about never gets here; a program that copies or fills the site does. Counted by Cloudflare for each address
// (`ratelimits` in wrangler.jsonc). Without the bindings nothing is counted.
async function tooFast(request, env) {
  const limit = request.method === 'GET' ? env.READS : env.WRITES;
  return !!limit && !(await limit.limit({ key: request.headers.get('cf-connecting-ip') || '' }).catch(() => ({ success: true }))).success;
}

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (url.hostname === 'www.project2.build') return Response.redirect(`https://project2.build${path}${url.search}`, 301);
  const now = moved(request, url);
  if (now) return now;
  if (url.hostname === 'project2.build') {
    // The front page of the whole domain. Loomwerks itself lives at HOME.
    if (path === '/' && env.ASSETS) return page(env, new Request(new URL('/project2', url), request));
    if (!/^\/[\w./-]+\.(js|css|woff2|tbh|txt)$/.test(path)) return Response.redirect('https://project2.build/', 302);
  }
  if (path === '/sitemap.xml') return sitemap(env);
  if (path === '/source') return Response.redirect(SOURCE, 302);

  const auth = path.match(/^\/auth\/(google|github)(\/callback)?$/);
  if (auth && request.method === 'GET')
    return auth[2] ? callback(request, env, url, auth[1]) : login(env, url, auth[1]);

  if (/^\/engine-[0-9a-f]{12}(\.wasm|-\d+\.part)$/.test(path)) return engine(request, env);
  if (!path.startsWith('/api/')) return env.ASSETS ? page(env, request) : fail(404, 'Not found.');

  if (await tooFast(request, env)) return fail(429, 'That was a lot at once. Wait a minute and try again.');

  // The machine that reads pages signs in with its own key, not a cookie.
  if (path.startsWith('/api/reader/')) return reader(request, env, path.slice('/api/reader/'.length));

  // Changes must come from this site's own pages.
  if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) return fail(403, 'Wrong origin.');

  const user = await currentUser(request, env);
  const first = mustAgree(request, user, path);
  if (first) return first;
  const problem = path.match(/^\/api\/errors(?:\/([0-9a-f]{32}))?$/);
  if (problem) return errors(request, env, user, problem[1]);
  const notice = path.match(/^\/api\/notices(?:\/([0-9a-f-]{36}))?$/);
  if (notice) return notices(request, env, user, notice[1]);
  if (path === '/api/modules/versions') return modules(request, env, user, url, undefined, 'versions');
  const module = path.match(/^\/api\/modules(?:\/([0-9a-f-]{36})(?:\/([a-z]+)(?:\/([0-9a-f-]{36})(?:\/(accept|decline))?)?)?)?$/);
  if (module) return modules(request, env, user, url, ...module.slice(1));
  if (path === '/api/factory/cars') return factory(request, env, user, url);
  const plug = path.match(/^\/api\/factory(?:\/([0-9a-f-]{36})(?:\/([a-z]+)(?:\/([0-9a-f-]{36})\/(accept|decline))?)?)?$/);
  if (plug) return factory(request, env, user, url, ...plug.slice(1));
  if (path === '/api/ai' || path.startsWith('/api/ai/')) return ai(request, env, user, path.slice('/api/ai'.length + 1));
  if (path === '/api/prompt' && request.method === 'GET') return json({ prompt: promptFor(), schema: SCHEMA });
  if (path === '/api/connectors' && request.method === 'GET') {
    const q = text(url.searchParams.get('q'), 200);
    return json({ connectors: await findConnectors(env, q), factory: q ? (await findFactory(env, user, { q })).filter((c) => !c.hidden) : [] });
  }
  if (path === '/api/me' && request.method === 'GET') {
    const waiting = isAdmin(env, user) && (await env.DB.prepare(
      "SELECT (SELECT COUNT(DISTINCT design_id) FROM reports) AS reports, (SELECT COUNT(*) FROM errors WHERE fixed = '') AS problems",
    ).first());
    // Fixes that others suggested to this person's modules.
    const asked = user && (await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM suggestions JOIN modules ON modules.id = module_id WHERE state = 'open' AND (modules.user_id = ?1 OR (?2 AND modules.user_id = ?3))",
    ).bind(user.id, isAdmin(env, user) ? 1 : 0, OFFICIAL).first());
    const ideas = user && (await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM ideas JOIN modules ON modules.id = item_id WHERE state = 'open' AND (modules.user_id = ?1 OR (?2 AND modules.user_id = ?3))) AS modules,
         (SELECT COUNT(*) FROM ideas JOIN factory ON factory.id = item_id WHERE state = 'open' AND factory.user_id = ?1) AS factory`,
    ).bind(user.id, isAdmin(env, user) ? 1 : 0, OFFICIAL).first());
    return json({
      user: user ? { name: user.name, provider: user.provider } : null,
      terms: user ? termsFor(user) : null,
      admin: isAdmin(env, user),
      reports: waiting ? waiting.reports : 0,
      suggestions: asked ? asked.n + ideas.modules : 0,
      factory: ideas ? ideas.factory : 0, // corrections to the factory connectors of this person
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
    await removeModules(env, 'user_id = ?', user.id);
    await removeFactory(env, 'user_id = ?', user.id);
    await removeDesigns(env, 'user_id = ?', user.id);
    await forgetReadings(env, user);
    await env.DB.batch(
      ['DELETE FROM reports WHERE user_id = ?', 'DELETE FROM votes WHERE user_id = ?',
        'DELETE FROM comments WHERE user_id = ?', 'DELETE FROM suggestions WHERE user_id = ?', 'DELETE FROM ideas WHERE user_id = ?', 'DELETE FROM bench WHERE user_id = ?', 'DELETE FROM account_ages WHERE user_id = ?', 'DELETE FROM agreements WHERE user_id = ?', 'DELETE FROM sessions WHERE user_id = ?', 'DELETE FROM users WHERE id = ?']
        .map((sql) => env.DB.prepare(sql).bind(user.id)),
    );
    const reply = json({});
    reply.headers.append('set-cookie', setCookie('__Host-session', '', 0));
    return reply;
  }
  const notes = path.match(/^\/api\/bench\/([0-9a-f-]{36})$/);
  if (notes) return bench(request, env, user, notes[1]);
  const history = path.match(/^\/api\/designs\/([0-9a-f-]{36})\/versions(?:\/([0-9a-f-]{36}))?$/);
  if (history) return versions(request, env, user, history[1], history[2]);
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
    'Content-Type': request.url.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream', 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff' } });
}

const inHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// What a link to a public module shows where it is pasted: its name and what it is, instead of just "Module".
async function moduleHead(env, id) {
  const m = await env.DB.prepare("SELECT name, fits, about, plugs, pins FROM modules WHERE id = ? AND visibility = 'public'").bind(id).first();
  if (!m) return '';
  const title = inHtml(`${m.name} - Loomwerks`);
  const says = [m.fits, `${m.plugs} ${m.plugs === 1 ? 'connector' : 'connectors'}, ${m.pins} pins`, m.about.split('\n')[0]].filter(Boolean).join('. ').replace(/\.\. /g, '. ').slice(0, 200);
  return `<title>${title}</title>\n<meta name="description" content="${inHtml(says)}">\n<meta property="og:title" content="${title}">\n<meta property="og:description" content="${inHtml(says)}">\n`
    + `<meta property="og:type" content="website">\n<meta property="og:url" content="https://${HOME}/module?id=${id}">\n<meta property="og:image" content="https://${HOME}/share.png">\n<meta name="twitter:card" content="summary_large_image">`;
}

// The same for a factory connector.
async function plugHead(env, id) {
  const c = (await env.DB.prepare(`SELECT c.name, code, pin_count, (SELECT group_concat(make || ' ' || model || ' ' || year_from || CASE WHEN year_to > year_from THEN '-' || year_to ELSE '' END, ', ')
    FROM (SELECT * FROM factory_fits WHERE item_id = c.id ORDER BY position LIMIT 4)) AS cars FROM factory AS c WHERE id = ? AND hidden = 0`).bind(id).first());
  if (!c) return '';
  const title = inHtml(`${[c.name, c.code].filter(Boolean).join(', ')} - Loomwerks`);
  const says = inHtml(`${c.pin_count}-pin factory connector: ${c.cars}`.slice(0, 200));
  return `<title>${title}</title>\n<meta name="description" content="${says}">\n<meta property="og:title" content="${title}">\n<meta property="og:description" content="${says}">\n`
    + `<meta property="og:type" content="website">\n<meta property="og:url" content="https://${HOME}/connectors?id=${id}">\n<meta property="og:image" content="https://${HOME}/share.png">\n<meta name="twitter:card" content="summary_large_image">`;
}

// For search engines: the pages to read and every public module and factory connector.
async function sitemap(env) {
  const { results } = await env.DB.prepare("SELECT id, updated FROM modules WHERE visibility = 'public' ORDER BY updated DESC LIMIT 5000").all();
  const plugs = (await env.DB.prepare('SELECT id, updated FROM factory WHERE hidden = 0 ORDER BY updated DESC LIMIT 20000').all()).results;
  const entry = (page) => (m) => `<url><loc>https://${HOME}/${page}?id=${m.id}</loc><lastmod>${new Date(m.updated * 1000).toISOString().slice(0, 10)}</lastmod></url>`;
  const urls = ['/', '/connectors', '/bench', '/changelog', '/terms'].map((p) => `<url><loc>https://${HOME}${p}</loc></url>`)
    .concat(results.map(entry('module')), plugs.map(entry('connectors')));
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`, { headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'public, max-age=3600' } });
}

// A page as it was published. Without no-transform Cloudflare adds its visitor counter (Web Analytics), and web/terms.html says
// that there is none.
async function page(env, request) {
  const url = new URL(request.url);
  const send = (body, from, status) => {
    const sent = new Response(body, { status: status || from.status, headers: from.headers });
    sent.headers.set('Cache-Control', 'public, max-age=0, must-revalidate, no-transform');
    // The editor can ask an AI of the person's own, wherever that is.
    const policy = sent.headers.get('Content-Security-Policy');
    if (policy && /^\/edit(\.html)?$/.test(url.pathname)) sent.headers.set('Content-Security-Policy', policy.replace("connect-src 'self'", "connect-src 'self' https: http://localhost:* http://127.0.0.1:*"));
    if (status || typeof body === 'string') for (const name of ['ETag', 'Content-Length']) sent.headers.delete(name); // no longer the published file
    return sent;
  };
  const [, kind] = url.pathname.match(/^\/(module|connectors)$/) || [];
  const id = kind && url.searchParams.get('id');
  if (request.method === 'GET' && id && /^[0-9a-f-]{36}$/.test(id) && env.DB) {
    const head = await (kind === 'module' ? moduleHead : plugHead)(env, id).catch(() => '');
    if (head) {
      const whole = await env.ASSETS.fetch(new Request(request.url)); // whole: without If-None-Match
      if (whole.status === 200) return send((await whole.text()).replace(/<title>[^<]*<\/title>/, () => head), whole);
    }
  }
  const found = await env.ASSETS.fetch(request);
  if (found.status !== 404 || !['GET', 'HEAD'].includes(request.method) || !/\/[^.]*(\.html)?$/.test(url.pathname)) return send(found.body, found);
  const lost = await env.ASSETS.fetch(new Request(new URL('/404', url)));
  return lost.status === 200 ? send(lost.body, lost, 404) : send(found.body, found);
}

// A fault of ours is written down (server/errors.js) and answered plainly, instead of with Cloudflare's error page.
async function answer(request, env, context) {
  return guarded(await reply(request, env, context));
}
async function reply(request, env, context) {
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
