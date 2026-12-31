// SPDX-License-Identifier: GPL-3.0-or-later
// What people say about a public thing, be it a module (library.js) or a factory connector (factory.js): comments, votes,
// reports, and ideas: corrections and additions that wait for whoever put the thing there.
// Bindings: DB (D1), tables comments, votes, reports, ideas. `design_id` in reports is the thing's id.
import { bodyOf, fail, isAdmin, json, now, text } from './util.js';

export const MAX_OPEN = 10; // suggestions waiting for an answer, per person
const COMMENTS_PER_HOUR = 20;

export async function said(env, user, id) {
  const admin = isAdmin(env, user);
  const { results } = await env.DB.prepare(
    `SELECT comments.id, place, text, comments.created, users.name AS author, comments.user_id = ? OR ? AS removable
     FROM comments JOIN users ON users.id = comments.user_id WHERE item_id = ? ORDER BY comments.created DESC LIMIT 200`,
  ).bind(user ? user.id : '', admin ? 1 : 0, id).all();
  const reports = admin ? (await env.DB.prepare('SELECT reason FROM reports WHERE design_id = ? ORDER BY created DESC LIMIT 50').bind(id).all()).results.map((r) => r.reason) : [];
  return json({ comments: results, reports });
}

// Answers report, vote, comments and clear, or gives null for anything else. `mine`: this person answers for the thing.
export async function talk(request, env, user, id, action, mine) {
  const db = env.DB;
  if (action === 'clear') {
    if (!isAdmin(env, user)) return fail(403, 'Only the moderator can do that.');
    await db.prepare('DELETE FROM reports WHERE design_id = ?').bind(id).run();
    return json({});
  }
  if (!['report', 'vote', 'comments'].includes(action)) return null;
  const body = await bodyOf(request);
  if (action === 'report') {
    const reason = text(body.reason, 500);
    if (!reason) return fail(400, 'Say what is wrong with it.');
    await db.prepare(
      `INSERT INTO reports (design_id, user_id, reason, created) VALUES (?, ?, ?, ?)
       ON CONFLICT (design_id, user_id) DO UPDATE SET reason = excluded.reason, created = excluded.created`,
    ).bind(id, user.id, reason, now()).run();
    return json({});
  }
  if (action === 'vote') {
    if (mine) return fail(403, 'You cannot vote on your own.');
    if (![1, 0, -1].includes(body.value)) return fail(400, 'That is not a vote.');
    await (body.value
      ? db.prepare('INSERT INTO votes (item_id, user_id, value) VALUES (?, ?, ?) ON CONFLICT (item_id, user_id) DO UPDATE SET value = excluded.value').bind(id, user.id, body.value)
      : db.prepare('DELETE FROM votes WHERE item_id = ? AND user_id = ?').bind(id, user.id)
    ).run();
    return json({});
  }
  const comment = text(body.text, 1000);
  if (!comment) return fail(400, 'Write a comment first.');
  const { recent } = await db.prepare('SELECT COUNT(*) AS recent FROM comments WHERE user_id = ? AND created > ?').bind(user.id, now() - 3600).first();
  if (recent >= COMMENTS_PER_HOUR) return fail(429, 'That is a lot of comments. Try again in an hour.');
  await db.prepare('INSERT INTO comments (id, item_id, user_id, place, text, created) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), id, user.id, text(body.place, 60), comment, now()).run();
  return json({});
}

// ---- ideas ----
export const waitingIdeas = async (env, user) =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM ideas WHERE user_id = ? AND state = 'open'").bind(user.id).first()).n;
// Those about one thing: all of them for whoever answers for it, a person's own for anyone else.
export async function ideasOf(env, user, id, mine) {
  if (!user) return [];
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.data, i.note, i.state, i.reply, i.created, users.name AS author, i.user_id = ?2 AS yours FROM ideas AS i JOIN users ON users.id = i.user_id
     WHERE i.item_id = ?1 AND (?3 OR i.user_id = ?2) ORDER BY i.state = 'open' DESC, i.created DESC LIMIT 50`,
  ).bind(id, user.id, mine ? 1 : 0).all();
  return results.map((r) => ({ ...r, data: JSON.parse(r.data) }));
}
export async function sendIdea(env, user, id, data, note) {
  const { waiting } = await env.DB.prepare("SELECT COUNT(*) AS waiting FROM suggestions WHERE user_id = ? AND state = 'open'").bind(user.id).first();
  if (waiting + (await waitingIdeas(env, user)) >= MAX_OPEN) return fail(429, `You can have ${MAX_OPEN} suggestions waiting for an answer.`);
  await env.DB.prepare("INSERT INTO ideas (id, item_id, user_id, data, note, state, created) VALUES (?, ?, ?, ?, ?, 'open', ?)")
    .bind(crypto.randomUUID(), id, user.id, JSON.stringify(data), note, now()).run();
  return json({ waiting: true });
}
// One that waits, with who sent it.
export const ideaOf = (env, item, id) => env.DB.prepare(
  "SELECT ideas.*, users.name AS author FROM ideas JOIN users ON users.id = ideas.user_id WHERE ideas.id = ? AND item_id = ? AND state = 'open'",
).bind(id || '', item).first();
export async function settleIdea(env, idea, state, reply) {
  await env.DB.prepare('UPDATE ideas SET state = ?, reply = ? WHERE id = ?').bind(state, reply, idea.id).run();
  return json({});
}
