// SPDX-License-Identifier: GPL-3.0-or-later
// Shared by worker.js and ai.js.

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
export const fail = (status, error) => json({ error }, status);
export const now = () => Math.floor(Date.now() / 1000);

export const randomToken = () =>
  [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Reads at most `most` bytes (null if there are more), whatever the request claims about its length.
export async function readLimited(request, most) {
  if (!request.body) return new Uint8Array();
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > most) return null;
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

export const isAdmin = (env, user) => !!user && !!env.ADMIN_USER && user.id === env.ADMIN_USER;

export const octets = (data) =>
  new Response(new Uint8Array(data), {
    headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' },
  });

// Without control characters and those that turn the direction of writing around, with which one text can pass for another.
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
export const text = (value, max) => (typeof value === 'string' ? value.slice(0, 4 * max + 100).replace(HIDDEN, '').trim().slice(0, max) : '');
// What a request brings, as an object. Too long, damaged or not an object: {}.
const MAX_BODY = 300_000;
export async function bodyOf(request, most = MAX_BODY) {
  try {
    const body = JSON.parse(new TextDecoder().decode((await readLimited(request, most)) || new Uint8Array()));
    return body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  } catch {
    return {};
  }
}

// What every answer says to the browser. The pages get the rest from public/_headers (web/stamp.py).
const HEADERS = {
  'strict-transport-security': 'max-age=31536000', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin',
};
export function guarded(reply) {
  let sent = reply;
  try {
    sent.headers.set('x-content-type-options', 'nosniff');
  } catch { // a redirect or a fetched answer cannot be changed, only copied
    sent = new Response(reply.body, reply);
  }
  for (const [name, value] of Object.entries(HEADERS)) sent.headers.set(name, value);
  // An answer that is no page has nothing to run or show.
  if (!sent.headers.has('content-security-policy')) sent.headers.set('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
  return sent;
}
