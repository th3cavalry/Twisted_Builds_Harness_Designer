// SPDX-License-Identifier: GPL-3.0-or-later
// Reading pictures of pin tables. People's pages wait in line here; a machine elsewhere
// (reader/reader.py) fetches them one at a time and sends the pins back. That machine only
// makes outgoing requests, and its key can do nothing else.
import { HINTS, PROMPT_VERSION, promptFor, SCHEMA } from './prompt.js';
import { bodyOf, fail, isAdmin, json, now, octets, randomToken, readLimited, sha256, text } from './util.js';

const DEFAULTS = { open: false, perPerson: 3, perDay: 100, line: 25 };
const HIGHEST = { perPerson: 100, perDay: 5000, line: 500 };
const MAX_IMAGE = 1_400_000; // under D1's row limit
const MIN_ACCOUNT_AGE = 30 * 86400;
const DAY = 86400;
const STUCK = 900; // seconds until a page a machine never finished goes back in line
const MAX_TRIES = 2;
const KEEP_WAITING = 3 * DAY;
const KEEP_DONE = 7 * DAY;
const AREAS_PER_PAGE = 5;
const BAD_PER_DAY = 2; // readings reported as bad that do not count
const MAX_SAMPLES = 150; // about 200 MB at most
const MAX_ROWS = 999; // pins the app allows on a connector
const FIELDS = { pin: 40, circuit: 200, color: 40, size: 40, notes: 300 };

const whoIs = (user) => `${user.provider}:${user.provider_id}`;

async function settings(env) {
  const row = await env.DB.prepare('SELECT data FROM ai_settings WHERE id = 1').first();
  return { ...DEFAULTS, ...(row ? JSON.parse(row.data) : {}) };
}

function imageType(bytes) {
  const starts = (...codes) => codes.every((c, i) => bytes[i] === c);
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  return null;
}

// Only pins come through, whatever a model or a person sends.
export function cleanRows(value) {
  if (!Array.isArray(value)) return null;
  return value.slice(0, MAX_ROWS).map((row) => {
    const clean = {};
    for (const [field, longest] of Object.entries(FIELDS)) clean[field] = text(row?.[field], longest);
    const doubt = (Array.isArray(row?.doubt) ? row.doubt : []).filter((f) => f in FIELDS);
    if (doubt.length) clean.doubt = [...new Set(doubt)];
    return clean;
  }).filter((row) => Object.keys(FIELDS).some((f) => row[f]));
}

// Puts back pages a machine left unfinished, and forgets old ones.
async function tidy(env) {
  const stuck = now() - STUCK;
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE ai_jobs SET state = 'failed', image = NULL, error = 'The reader could not finish this page.'
       WHERE state = 'working' AND started < ? AND tries >= ?`,
    ).bind(stuck, MAX_TRIES),
    env.DB.prepare("UPDATE ai_jobs SET state = 'waiting' WHERE state = 'working' AND started < ?").bind(stuck),
    env.DB.prepare(
      `UPDATE ai_jobs SET state = 'failed', image = NULL, error = 'The reader was off for too long.'
       WHERE state = 'waiting' AND created < ?`,
    ).bind(now() - KEEP_WAITING),
    env.DB.prepare(
      `UPDATE ai_usage SET refund = 'failed'
       WHERE refund IS NULL AND job_id IN (SELECT id FROM ai_jobs WHERE state = 'failed')`,
    ),
    env.DB.prepare("DELETE FROM ai_jobs WHERE state IN ('done', 'failed') AND created < ?").bind(now() - KEEP_DONE),
    env.DB.prepare('DELETE FROM ai_usage WHERE at < ?').bind(now() - 2 * DAY),
  ]);
}

// Everything the limits need, in one query.
const countsOf = (env, who) =>
  env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM ai_usage WHERE at > ?1) AS today,
       (SELECT COUNT(*) FROM ai_usage WHERE at > ?1 AND who = ?2 AND area = 0 AND refund IS NULL) AS used,
       (SELECT COUNT(*) FROM ai_jobs WHERE state IN ('waiting', 'working')) AS inLine,
       (SELECT COUNT(*) FROM ai_jobs WHERE state IN ('waiting', 'working') AND who = ?2) AS mine,
       (SELECT COUNT(*) FROM ai_blocked WHERE who = ?2) AS blocked,
       (SELECT COALESCE(MAX(last_seen), 0) FROM ai_readers) AS seen,
       (SELECT AVG(seconds) FROM (SELECT seconds FROM ai_jobs WHERE seconds > 0 ORDER BY started DESC LIMIT 20)) AS seconds`,
  )
    .bind(now() - DAY, who)
    .first();

// Why this person cannot send a page now, or ''.
function refusal(rules, counts, user, admin) {
  if (admin) return '';
  if (!rules.open) return 'The built-in reader is switched off right now.';
  if (counts.blocked) return 'Your account cannot use the built-in reader.';
  if (now() - (user.since ?? now()) < MIN_ACCOUNT_AGE)
    return 'The built-in reader needs a GitHub account that is at least 30 days old.';
  if (counts.mine) return 'You already have a page in line. One at a time, please.';
  if (counts.used >= rules.perPerson) return `You have used your ${rules.perPerson} pages for today.`;
  if (counts.today >= rules.perDay) return 'The site has read all the pages it can today. Try tomorrow, or use your own AI.';
  if (counts.inLine >= rules.line) return 'The line is full right now. Try again later, or use your own AI.';
  return '';
}

async function isHuman(request, env) {
  if (!env.TURNSTILE_SECRET) return true;
  const reply = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: request.headers.get('x-turnstile') || '' }),
  }).catch(() => null);
  return !!reply?.ok && (await reply.json()).success === true;
}

async function submit(request, env, user, url) {
  await tidy(env);
  const admin = isAdmin(env, user);
  const rules = await settings(env);
  const who = whoIs(user);
  const hint = url.searchParams.get('hint') || 'none';
  const parent = url.searchParams.get('parent');
  if (!Object.hasOwn(HINTS, hint)) return fail(400, 'That is not a hint.');
  const counts = await countsOf(env, who);
  let no = refusal(rules, parent ? { ...counts, used: 0 } : counts, user, admin);
  if (!no && parent) {
    const { found, areas } = await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM ai_jobs WHERE id = ?1 AND user_id = ?2 AND parent IS NULL) AS found,
         (SELECT COUNT(*) FROM ai_jobs WHERE parent = ?1) AS areas`,
    ).bind(parent, user.id).first();
    if (!found) return fail(404, 'Not found.');
    if (areas >= AREAS_PER_PAGE) no = `A page can have ${AREAS_PER_PAGE} close-ups.`;
  }
  if (no) return fail(429, no);
  if (!parent && !admin && !(await isHuman(request, env))) return fail(403, 'The bot check did not pass. Reload the page and try again.');
  const image = await readLimited(request, MAX_IMAGE);
  if (!image) return fail(413, 'That picture is too large.');
  const type = imageType(image);
  if (!type) return fail(400, 'Send a JPEG or PNG picture.');

  // The limits again, inside the insert: two uploads at once cannot both slip through.
  const id = crypto.randomUUID();
  const added = await env.DB.prepare(
    `INSERT INTO ai_jobs (id, user_id, who, own, parent, hint, image, type, state, created)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'waiting', ?9
     WHERE ?4 OR ((SELECT COUNT(*) FROM ai_jobs WHERE state IN ('waiting', 'working') AND who = ?3) = 0
       AND (SELECT COUNT(*) FROM ai_jobs WHERE state IN ('waiting', 'working')) < ?10
       AND (SELECT COUNT(*) FROM ai_usage WHERE at > ?9 - ${DAY}) < ?11)
     RETURNING id`,
  )
    .bind(id, user.id, who, admin ? 1 : 0, parent || null, hint, image, type, now(), rules.line, rules.perDay)
    .first();
  if (!added) return fail(429, 'You already have a page in line, or the line just filled up.');
  await env.DB.prepare('INSERT INTO ai_usage (job_id, who, name, area, at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, who, user.name, parent ? 1 : 0, now())
    .run();
  return json({ id });
}

// People who had the fewest pages lately go first; close-ups finish someone's page, so they jump ahead.
const ORDER = `(j.parent IS NOT NULL) DESC,
  (SELECT COUNT(*) FROM ai_usage u WHERE u.who = j.who AND u.at > ${"strftime('%s', 'now')"} - ${DAY}), j.created, j.id`;

async function jobView(env, user, id) {
  const job = await env.DB.prepare(
    'SELECT id, parent, state, result, error, model, created FROM ai_jobs WHERE id = ? AND user_id = ?',
  ).bind(id, user.id).first();
  if (!job) return fail(404, 'Not found.');
  const view = { id: job.id, state: job.state, error: job.error, model: job.model, rows: job.result ? JSON.parse(job.result) : null };
  if (job.state === 'waiting' || job.state === 'working') {
    const { seconds, seen, inLine } = await countsOf(env, whoIs(user));
    const place = job.state === 'working' ? 0 : (
      await env.DB.prepare(
        `SELECT nth FROM (SELECT j.id, row_number() OVER (ORDER BY ${ORDER}) AS nth FROM ai_jobs j WHERE state = 'waiting') WHERE id = ?`,
      ).bind(id).first()
    )?.nth;
    Object.assign(view, { place, inLine, online: now() - seen < 300, minutes: Math.ceil(((place + 1) * (seconds || 120)) / 60) });
  }
  return json(view);
}

// Reports a reading as useless. A few of those a day do not count against the person.
async function markBad(env, user, id) {
  const changed = await env.DB.prepare(
    `UPDATE ai_usage SET refund = 'bad' WHERE job_id = ?1 AND refund IS NULL
       AND EXISTS (SELECT 1 FROM ai_jobs WHERE id = ?1 AND user_id = ?2 AND state = 'done')
       AND (SELECT COUNT(*) FROM ai_usage WHERE who = ?3 AND refund = 'bad' AND at > ?4) < ${BAD_PER_DAY} RETURNING job_id`,
  )
    .bind(id, user.id, whoIs(user), now() - DAY)
    .first();
  return json({ refunded: !!changed });
}

// Keeps a page with its corrections, sent only when the person ticked the box for it.
async function keepSample(request, env, user, id) {
  const job = await env.DB.prepare(
    "SELECT result, model, prompt FROM ai_jobs WHERE id = ? AND user_id = ? AND state = 'done' AND parent IS NULL",
  ).bind(id, user.id).first();
  if (!job) return fail(404, 'Not found.');
  const form = await request.formData().catch(() => null);
  const file = form?.get('image');
  if (!file || typeof file === 'string' || file.size > MAX_IMAGE) return fail(400, 'The picture is missing or too large.');
  const image = new Uint8Array(await file.arrayBuffer());
  const type = imageType(image);
  if (!type) return fail(400, 'Send a JPEG or PNG picture.');
  let corrected = null;
  if (form.get('rows')) {
    try {
      corrected = cleanRows(JSON.parse(form.get('rows')));
    } catch { /* stays null */ }
    if (!corrected?.length) return fail(400, 'Those are not pins.');
  }
  await env.DB.prepare(
    `INSERT INTO ai_samples (id, user_id, image, type, reading, corrected, model, prompt, created)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE (SELECT COUNT(*) FROM ai_samples) < ${MAX_SAMPLES}
     ON CONFLICT (id) DO UPDATE SET corrected = excluded.corrected, approved = 0`,
  )
    .bind(id, user.id, image, type, job.result, corrected && JSON.stringify(corrected.map(({ doubt, ...row }) => row)), job.model, job.prompt, now())
    .run();
  return json({});
}

const sampleImage = async (env, id) => {
  const row = await env.DB.prepare('SELECT image, type FROM ai_samples WHERE id = ?').bind(id).first();
  if (!row) return fail(404, 'Not found.');
  const reply = octets(row.image);
  reply.headers.set('content-type', row.type);
  return reply;
};

// The moderator's page.
async function moderate(request, env, path) {
  const method = request.method;
  const [what, id, extra] = path.split('/');
  if (!what && method === 'GET') {
    const [readers, people, blocked, samples, counts] = await Promise.all([
      env.DB.prepare('SELECT id, name, last_seen FROM ai_readers ORDER BY name').all(),
      env.DB.prepare(
        `SELECT who, name, COUNT(*) AS pages, SUM(refund = 'bad') AS bad, SUM(refund = 'failed') AS failed
         FROM ai_usage WHERE at > ? GROUP BY who ORDER BY pages DESC LIMIT 50`,
      ).bind(now() - DAY).all(),
      env.DB.prepare('SELECT who, name FROM ai_blocked ORDER BY name').all(),
      env.DB.prepare(
        `SELECT ai_samples.id, users.name, reading, corrected, model, prompt, ai_samples.created, approved
         FROM ai_samples JOIN users ON users.id = user_id ORDER BY approved, ai_samples.created DESC LIMIT 200`,
      ).all(),
      countsOf(env, ''),
    ]);
    return json({
      settings: await settings(env), readers: readers.results, people: people.results, blocked: blocked.results,
      samples: samples.results.map((s) => ({ ...s, reading: JSON.parse(s.reading), corrected: s.corrected && JSON.parse(s.corrected) })),
      today: counts.today, inLine: counts.inLine, seconds: Math.round(counts.seconds || 0),
    });
  }
  if (what === 'samples' && extra === 'image' && method === 'GET') return sampleImage(env, id);
  if (what === 'settings' && method === 'PUT') {
    const body = await bodyOf(request);
    const next = { ...(await settings(env)) };
    if (typeof body.open === 'boolean') next.open = body.open;
    for (const [name, highest] of Object.entries(HIGHEST))
      if (Number.isInteger(body[name]) && body[name] >= 0) next[name] = Math.min(highest, body[name]);
    await env.DB.prepare('INSERT INTO ai_settings (id, data) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data')
      .bind(JSON.stringify(next))
      .run();
    return json(next);
  }
  if (what === 'readers' && !id && method === 'POST') {
    const key = randomToken();
    await env.DB.prepare('INSERT INTO ai_readers (id, name, key_hash) VALUES (?, ?, ?)')
      .bind(crypto.randomUUID(), text((await bodyOf(request)).name, 60) || 'Reader', await sha256(key))
      .run();
    return json({ key }); // shown once; only its hash is kept
  }
  if (what === 'readers' && id && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM ai_readers WHERE id = ?').bind(id).run();
    return json({});
  }
  if (what === 'clear' && method === 'POST') {
    await env.DB.prepare(
      "UPDATE ai_jobs SET state = 'failed', image = NULL, error = 'The moderator cleared the line.' WHERE state IN ('waiting', 'working')",
    ).run();
    await tidy(env);
    return json({});
  }
  if (what === 'blocked' && method === 'PUT') {
    const { who, blocked } = await bodyOf(request);
    if (typeof who !== 'string' || !who) return fail(400, 'Who?');
    if (blocked) {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO ai_blocked (who, name) VALUES (?1, COALESCE((SELECT name FROM ai_usage WHERE who = ?1 LIMIT 1), ?1))
           ON CONFLICT (who) DO NOTHING`,
        ).bind(who),
        env.DB.prepare("UPDATE ai_jobs SET state = 'failed', image = NULL, error = 'Stopped by the moderator.' WHERE who = ? AND state IN ('waiting', 'working')").bind(who),
      ]);
    } else await env.DB.prepare('DELETE FROM ai_blocked WHERE who = ?').bind(who).run();
    return json({});
  }
  if (what === 'samples' && id && method === 'PUT') {
    await env.DB.prepare('UPDATE ai_samples SET approved = ? WHERE id = ? AND corrected IS NOT NULL')
      .bind((await bodyOf(request)).approved ? 1 : 0, id)
      .run();
    return json({});
  }
  if (what === 'samples' && id && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM ai_samples WHERE id = ?').bind(id).run();
    return json({});
  }
  return fail(404, 'Not found.');
}

// /api/ai...: what people and the moderator use.
export async function ai(request, env, user, path) {
  const method = request.method;
  const admin = isAdmin(env, user);
  if (!path && method === 'GET') {
    const rules = await settings(env);
    if (!user) return json({ open: rules.open, signedIn: false });
    const counts = await countsOf(env, whoIs(user));
    return json({
      open: rules.open || admin, signedIn: true, refusal: refusal(rules, counts, user, admin),
      left: admin ? null : Math.max(0, rules.perPerson - counts.used), inLine: counts.inLine,
      online: now() - counts.seen < 300, siteKey: admin || !env.TURNSTILE_SECRET ? null : env.TURNSTILE_SITE_KEY,
    });
  }
  if (!user) return fail(401, 'Sign in first.');
  if (path === 'moderator' || path.startsWith('moderator/'))
    return admin ? moderate(request, env, path.slice('moderator/'.length)) : fail(404, 'Not found.');
  if (path === 'pages' && method === 'POST') return submit(request, env, user, new URL(request.url));
  const page = path.match(/^pages\/([0-9a-f-]{36})(?:\/(bad|keep))?$/);
  if (!page) return fail(404, 'Not found.');
  if (page[2] && method === 'POST') return page[2] === 'bad' ? markBad(env, user, page[1]) : keepSample(request, env, user, page[1]);
  if (!page[2] && method === 'GET') return jobView(env, user, page[1]);
  if (!page[2] && method === 'DELETE') {
    // A page nobody started on yet is taken out of line and does not count.
    const waiting = await env.DB.prepare("DELETE FROM ai_jobs WHERE id = ? AND user_id = ? AND state = 'waiting' RETURNING id")
      .bind(page[1], user.id)
      .first();
    if (waiting) await env.DB.prepare('DELETE FROM ai_usage WHERE job_id = ?').bind(page[1]).run();
    else await env.DB.prepare("DELETE FROM ai_jobs WHERE id = ? AND user_id = ? AND state != 'working'").bind(page[1], user.id).run();
    return json({});
  }
  return fail(405, 'Method not allowed.');
}

// /api/reader/...: what the reading machine uses.
export async function reader(request, env, path) {
  const key = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
  const machine = key && (await env.DB.prepare('SELECT id, last_seen FROM ai_readers WHERE key_hash = ?').bind(await sha256(key)).first());
  if (!machine) return fail(401, 'Unknown key.');
  if (now() - machine.last_seen > 60) {
    await env.DB.prepare('UPDATE ai_readers SET last_seen = ? WHERE id = ?').bind(now(), machine.id).run();
    await tidy(env);
  }
  const method = request.method;
  if (path === 'next' && method === 'POST') {
    const { open } = await settings(env);
    const job = await env.DB.prepare(
      `UPDATE ai_jobs SET state = 'working', started = ?1, tries = tries + 1
       WHERE state = 'waiting' AND id = (SELECT j.id FROM ai_jobs j WHERE state = 'waiting' AND (?2 OR own) ORDER BY ${ORDER} LIMIT 1)
       RETURNING id, parent, hint, tries`,
    )
      .bind(now(), open ? 1 : 0)
      .first();
    if (!job) return json({ job: null });
    return json({ job: { id: job.id, turn: job.tries, prompt: promptFor(job.hint, !!job.parent) }, schema: SCHEMA });
  }
  if (path === 'samples' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT id, corrected FROM ai_samples WHERE approved = 1 AND corrected IS NOT NULL').all();
    return json({ samples: results.map((s) => ({ id: s.id, corrected: JSON.parse(s.corrected) })), prompt: promptFor(), schema: SCHEMA, version: PROMPT_VERSION });
  }
  const match = path.match(/^(pages|samples)\/([0-9a-f-]{36})$/);
  if (!match) return fail(404, 'Not found.');
  const [, list, id] = match;
  if (method === 'GET') {
    if (list === 'samples') return sampleImage(env, id);
    const row = await env.DB.prepare("SELECT image, type FROM ai_jobs WHERE id = ? AND state = 'working'").bind(id).first();
    if (!row?.image) return fail(404, 'Not found.');
    const reply = octets(row.image);
    reply.headers.set('content-type', row.type);
    return reply;
  }
  if (method !== 'POST' || list !== 'pages') return fail(405, 'Method not allowed.');
  const body = await bodyOf(request);
  const rows = cleanRows(body.rows);
  // `turn` makes sure that a machine that was given up on cannot answer over a later one.
  const mine = "WHERE id = ? AND state = 'working' AND tries = ?";
  const turn = Number(body.turn) || 0;
  if (rows) {
    await env.DB.prepare(
      `UPDATE ai_jobs SET state = 'done', image = NULL, result = ?, model = ?, prompt = ?, seconds = ? - started ${mine}`,
    )
      .bind(JSON.stringify(rows), text(body.model, 100), PROMPT_VERSION, now(), id, turn)
      .run();
  } else {
    await env.DB.prepare(`UPDATE ai_jobs SET state = 'waiting' ${mine} AND tries < ${MAX_TRIES}`).bind(id, turn).run();
    await env.DB.prepare(`UPDATE ai_jobs SET state = 'failed', image = NULL, error = 'The reader could not read this page.' ${mine}`)
      .bind(id, turn)
      .run();
    await tidy(env);
  }
  return json({});
}

// When an account is deleted. A block stays, as does two days of counts (see ai_usage).
export const forgetReadings = (env, user) =>
  env.DB.batch(['ai_jobs', 'ai_samples'].map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(user.id)));
