// SPDX-License-Identifier: GPL-3.0-or-later
// Sign-in (Google, GitHub) and saved designs for the web build. No passwords and no
// email addresses are stored: only the provider's account id and a display name.
// Bindings: DB (D1). Secrets: GOOGLE_CLIENT_ID/_SECRET, GITHUB_CLIENT_ID/_SECRET.

const MAX_BYTES = 1_500_000; // under D1's row limit
const MAX_DESIGNS = 100;
const SESSION_SECONDS = 30 * 24 * 3600;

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

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
const fail = (status, error) => json({ error }, status);
const now = () => Math.floor(Date.now() / 1000);

const randomToken = () =>
  [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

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

function login(env, url, provider) {
  const keys = credentials(env, provider);
  if (!keys) return fail(503, 'That sign-in is not set up yet.');
  const state = randomToken();
  const target = new URL(PROVIDERS[provider].authorize);
  target.search = new URLSearchParams({
    client_id: keys.id,
    redirect_uri: `${url.origin}/auth/${provider}/callback`,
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
      redirect_uri: `${url.origin}/auth/${provider}/callback`,
    }),
  });
  const token = tokenReply.ok ? (await tokenReply.json()).access_token : null;
  if (!token) return redirect('/?signin=failed');
  const userReply = await fetch(config.user, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'user-agent': 'harness-designer-web' },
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

  const session = randomToken();
  await env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(now()).run();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)')
    .bind(await sha256(session), user.id, now() + SESSION_SECONDS)
    .run();
  return redirect('/', [setCookie('__Host-session', session, SESSION_SECONDS), setCookie('__Host-state', '', 0)]);
}

async function currentUser(request, env) {
  const session = cookie(request, '__Host-session');
  if (!session) return null;
  return env.DB.prepare(
    `SELECT users.id, users.name, users.provider FROM sessions JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = ? AND sessions.expires > ?`,
  )
    .bind(await sha256(session), now())
    .first();
}

// Reads at most MAX_BYTES, whatever the request claims about its length.
async function readLimited(request) {
  if (!request.body) return new Uint8Array();
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) return null;
    chunks.push(chunk);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

async function designs(request, env, user, url, id) {
  const method = request.method;
  if (!id && method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT id, name, size, updated FROM designs WHERE user_id = ? ORDER BY updated DESC',
    )
      .bind(user.id)
      .all();
    return json({ designs: results });
  }
  // Saving under an existing name replaces that design.
  if (!id && method === 'PUT') {
    const name = (url.searchParams.get('name') || '').trim();
    if (!name || name.length > 100) return fail(400, 'Give the design a name of 1 to 100 characters.');
    const data = await readLimited(request);
    if (!data) return fail(413, 'That design is too large to save online.');
    // A .tbh file is a zip.
    if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) return fail(400, 'That is not a .tbh file.');
    const { others } = await env.DB.prepare('SELECT COUNT(*) AS others FROM designs WHERE user_id = ? AND name != ?')
      .bind(user.id, name)
      .first();
    if (others >= MAX_DESIGNS) return fail(409, `You can keep up to ${MAX_DESIGNS} designs.`);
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
    return new Response(new Uint8Array(row.data), {
      headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' },
    });
  }
  if (id && method === 'DELETE') {
    const { meta } = await env.DB.prepare('DELETE FROM designs WHERE id = ? AND user_id = ?').bind(id, user.id).run();
    return meta.changes ? json({}) : fail(404, 'Not found.');
  }
  return fail(405, 'Method not allowed.');
}

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  const auth = path.match(/^\/auth\/(google|github)(\/callback)?$/);
  if (auth && request.method === 'GET')
    return auth[2] ? callback(request, env, url, auth[1]) : login(env, url, auth[1]);

  if (!path.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : fail(404, 'Not found.');

  // Changes must come from this site's own pages.
  if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) return fail(403, 'Wrong origin.');

  const user = await currentUser(request, env);
  if (path === '/api/me' && request.method === 'GET')
    return json({
      user: user ? { name: user.name, provider: user.provider } : null,
      providers: Object.keys(PROVIDERS).filter((p) => credentials(env, p)),
    });
  if (!user) return fail(401, 'Sign in first.');

  if (path === '/api/logout' && request.method === 'POST') {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(await sha256(cookie(request, '__Host-session')))
      .run();
    const reply = json({});
    reply.headers.append('set-cookie', setCookie('__Host-session', '', 0));
    return reply;
  }
  if (path === '/api/account' && request.method === 'DELETE') {
    await env.DB.batch(
      ['DELETE FROM designs WHERE user_id = ?', 'DELETE FROM sessions WHERE user_id = ?', 'DELETE FROM users WHERE id = ?']
        .map((sql) => env.DB.prepare(sql).bind(user.id)),
    );
    const reply = json({});
    reply.headers.append('set-cookie', setCookie('__Host-session', '', 0));
    return reply;
  }
  const design = path.match(/^\/api\/designs(?:\/([0-9a-f-]{36}))?$/);
  if (design) return designs(request, env, user, url, design[1]);
  return fail(404, 'Not found.');
}

export default { fetch: handle };
