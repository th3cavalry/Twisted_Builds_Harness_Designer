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

export const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
export const bodyOf = async (request) => (await request.json().catch(() => null)) || {};
