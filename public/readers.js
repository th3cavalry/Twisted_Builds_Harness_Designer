// SPDX-License-Identifier: GPL-3.0-or-later
// The moderator's controls for the built-in reader.
const $ = (id) => document.getElementById(id);
const FIELDS = ['pin', 'circuit', 'color', 'size', 'notes'];
const make = (tag, text = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
async function call(path, method = 'GET', body) {
  const reply = await fetch(`/api/ai/moderator${path}`, { method, body: body && JSON.stringify(body) });
  const answer = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(reply.status === 404 || reply.status === 401 ? 'Sign in as the moderator in the designer first.' : answer.error);
  return answer;
}
const guard = (action) => (event) => {
  event?.preventDefault?.();
  return Promise.resolve().then(() => action(event)).catch((e) => ($('status').textContent = e.message));
};
const button = (text, action) => {
  const b = make('button', text);
  b.onclick = guard(async () => {
    await action();
    await show();
  });
  return b;
};
const item = (text, ...rest) => {
  const li = make('li', `${text} `);
  li.append(...rest);
  return li;
};
const ago = (time) => {
  const s = Math.max(0, Date.now() / 1000 - time);
  return !time ? 'never seen' : s < 300 ? 'working' : s < 7200 ? `last seen ${Math.round(s / 60)} minutes ago` : `last seen ${new Date(time * 1000).toLocaleString()}`;
};

function reading(sample) {
  const table = make('table');
  const before = new Map(sample.reading.map((row) => [row.pin, row]));
  for (const row of sample.corrected || sample.reading) {
    const line = table.insertRow();
    for (const f of FIELDS) {
      const cell = line.insertCell();
      cell.textContent = row[f];
      const was = before.get(row.pin)?.[f];
      if (sample.corrected && was !== row[f]) {
        cell.className = 'fixed';
        cell.title = `The reader said: ${was ?? 'nothing'}`;
      }
    }
  }
  return table;
}

async function show() {
  const state = await call('');
  $('all').hidden = false;
  $('status').textContent = [
    state.settings.open ? 'The built-in reader is open to everyone.' : 'The built-in reader is closed. Only you can use it.',
    `${state.inLine} in line, ${state.today} read or waiting in the last 24 hours.`,
    state.seconds ? `About ${state.seconds} seconds per page.` : '',
  ].join(' ');
  $('open').textContent = state.settings.open ? 'Switch it off' : 'Open it to everyone';
  $('open').onclick = guard(async () => {
    if (!state.settings.open && !confirm('Let every signed-in user send pages to your machine?')) return;
    await call('/settings', 'PUT', { open: !state.settings.open });
    await show();
  });
  for (const name of ['perPerson', 'perDay', 'line']) $('limits').elements[name].value = state.settings[name];
  $('readers').replaceChildren(...state.readers.map((r) => item(`${r.name}: ${ago(r.last_seen)}`, button('Cancel its key', async () => {
    if (confirm(`Cancel the key of ${r.name}? It stops reading at once.`)) await call(`/readers/${r.id}`, 'DELETE');
  }))));
  if (!state.readers.length) $('readers').textContent = 'None yet.';
  const blocked = new Set(state.blocked.map((b) => b.who));
  const block = (who, on) => button(on ? 'Block' : 'Unblock', async () => {
    if (!on || confirm('Block this person from the built-in reader?')) await call('/blocked', 'PUT', { who, blocked: on });
  });
  $('people').replaceChildren(
    ...state.people.filter((p) => !blocked.has(p.who)).map((p) =>
      item(`${p.name} (${p.who}): ${p.pages} pages and close-ups, ${p.bad || 0} reported bad, ${p.failed || 0} failed`, block(p.who, true))),
    ...state.blocked.map((b) => item(`${b.name} (${b.who}): blocked`, block(b.who, false))),
  );
  if (!$('people').children.length) $('people').textContent = 'Nobody.';
  $('samples').replaceChildren(...state.samples.map((s) => {
    const more = make('details');
    more.append(make('summary', 'Picture and pins'));
    more.ontoggle = () => {
      if (!more.open || more.querySelector('img')) return;
      const image = make('img');
      image.src = `/api/ai/moderator/samples/${s.id}/image`;
      image.alt = 'The page';
      more.append(image, reading(s));
    };
    const kind = !s.corrected ? 'reported as a bad reading' : s.approved ? 'approved' : 'waiting for your check';
    return item(
      `${s.name}, ${new Date(s.created * 1000).toLocaleDateString()}, ${s.model || 'unknown model'}, prompt ${s.prompt}: ${kind}`,
      ...(s.corrected ? [button(s.approved ? 'Take back approval' : 'Approve', () => call(`/samples/${s.id}`, 'PUT', { approved: !s.approved }))] : []),
      button('Delete', async () => {
        if (confirm('Delete this page?')) await call(`/samples/${s.id}`, 'DELETE');
      }),
      more,
    );
  }));
  if (!state.samples.length) $('samples').textContent = 'None yet.';
}

$('refresh').onclick = guard(show);
$('clear').onclick = guard(async () => {
  if (!confirm('Drop every page in line? People are told, and it does not count toward their pages.')) return;
  await call('/clear', 'POST');
  await show();
});
$('limits').onsubmit = guard(async () => {
  await call('/settings', 'PUT', Object.fromEntries([...new FormData($('limits'))].map(([k, v]) => [k, Number(v)])));
  await show();
});
$('add').onsubmit = guard(async () => {
  const { key } = await call('/readers', 'POST', Object.fromEntries(new FormData($('add'))));
  $('add').reset();
  await show();
  $('key').hidden = false;
  $('key').textContent = `READER_KEY=${key}  (Put this line in reader.env on that machine now. It is not shown again.)`;
});
guard(show)();

;if (globalThis.pageFiles) pageFiles.seen["readers.js"] = "b7dd33c";
