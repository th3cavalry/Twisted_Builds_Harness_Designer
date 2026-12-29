// SPDX-License-Identifier: GPL-3.0-or-later
// Sign-in and online saves. The app itself never talks to the network; this page does.
async function startAccount(app) {
  const bar = document.querySelector('#account');
  const dialog = document.querySelector('#designs');
  const list = document.querySelector('#list');
  const names = { google: 'Google', github: 'GitHub' };
  const title = document.querySelector('#title');
  const search = document.querySelector('#search');
  const words = document.querySelector('#words');
  const sharing = document.querySelector('#share');
  const details = document.querySelector('#details');
  const checked = { verified: 'Verified and running', measured: 'Measured on the car', untested: 'Untested' };
  let signedIn = null;
  let admin = false;

  async function api(path, options) {
    const reply = await fetch(path, options);
    if (!reply.ok) {
      const body = await reply.json().catch(() => ({}));
      throw new Error(body.error || `The server answered ${reply.status}.`);
    }
    return reply;
  }
  const report = (action) => () => action().catch((e) => alert(e.message));
  function button(text, action) {
    const b = document.createElement('button');
    b.textContent = text;
    b.onclick = report(action);
    return b;
  }

  async function save() {
    const copy = app.tbhSnapshot();
    if (!copy.data.length) throw new Error('The design could not be copied out of the app.');
    const name = (prompt('Save online as (an existing name is replaced):', copy.name || 'Untitled') || '').trim();
    if (!name) return;
    // File names cannot hold these, and the app turns the name into one when it opens it.
    if (/[\\/]/.test(name)) throw new Error('A name cannot contain / or \\.');
    const { designs } = await (await api('/api/designs')).json();
    if (designs.some((d) => d.name === name && d.shared) && !confirm(`"${name}" is public. Replace what others see?`))
      return;
    await api(`/api/designs?name=${encodeURIComponent(name)}`, { method: 'PUT', body: copy.data });
    app.tbhMarkSaved(name, copy.revision);
    alert(`Saved "${name}" online.`);
  }

  async function download(path, name) {
    const data = new Uint8Array(await (await api(path)).arrayBuffer());
    dialog.close();
    app.tbhOpen(name, data);
  }

  function row(text, ...buttons) {
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = text; // never innerHTML: names and descriptions are other people's text
    item.append(label, ...buttons);
    return item;
  }

  function show(heading, searching, rows, empty) {
    title.textContent = heading;
    search.hidden = !searching;
    list.replaceChildren(...rows);
    if (!rows.length) list.textContent = empty;
    if (!dialog.open) dialog.showModal();
  }

  function askToShare(design) {
    details.reset();
    for (const field of ['vehicle', 'engine', 'status', 'description']) details.elements[field].value = design[field] || '';
    sharing.returnValue = '';
    sharing.onclose = report(async () => {
      if (sharing.returnValue !== 'share') return;
      await api(`/api/designs/${design.id}/share`, {
        method: 'PUT',
        body: JSON.stringify(Object.fromEntries(new FormData(details))),
      });
      await showDesigns();
    });
    sharing.showModal();
  }

  async function showDesigns() {
    const { designs } = await (await api('/api/designs')).json();
    const rows = designs.map((d) =>
      row(
        `${d.name} (${d.shared ? 'public' : 'private'}, ${new Date(d.updated * 1000).toLocaleDateString()})`,
        button('Open', () => download(`/api/designs/${d.id}`, d.name)),
        button(d.shared ? 'Edit sharing' : 'Share', async () => askToShare(d)),
        ...(d.shared
          ? [button('Make private', async () => {
              await api(`/api/designs/${d.id}/share`, { method: 'DELETE' });
              await showDesigns();
            })]
          : []),
        button('Delete', async () => {
          if (!confirm(`Delete "${d.name}" from your online designs?`)) return;
          await api(`/api/designs/${d.id}`, { method: 'DELETE' });
          await showDesigns();
        }),
      ),
    );
    show('My designs', false, rows, 'Nothing saved online yet.');
  }

  async function showLibrary() {
    const { designs } = await (await api(`/api/shared?q=${encodeURIComponent(words.value)}`)).json();
    const rows = designs.map((d) => {
      const lines = [
        d.name,
        [d.vehicle, d.engine].filter(Boolean).join(', '),
        `${checked[d.status]}, by ${d.author}`,
        d.based_on ? `Based on "${d.based_on}" by ${d.based_on_author}` : '',
        d.description,
        d.reports ? `Reports: ${d.reports}` : '',
      ];
      const actions = [button('Open', () => download(`/api/shared/${d.id}`, d.name))];
      if (signedIn) {
        actions.push(
          button('Copy to mine', async () => {
            const { name } = await (await api(`/api/shared/${d.id}/copy`, { method: 'POST' })).json();
            alert(`Copied to My designs as "${name}".`);
          }),
          button('Report', async () => {
            const reason = prompt(`What is wrong with "${d.name}"?`);
            if (!reason) return;
            await api(`/api/shared/${d.id}/report`, { method: 'POST', body: JSON.stringify({ reason }) });
            alert('Reported. Thank you.');
          }),
        );
      }
      if (admin) {
        actions.push(button('Remove', async () => {
          if (!confirm(`Remove "${d.name}" from the public library?`)) return;
          await api(`/api/shared/${d.id}/unshare`, { method: 'POST' });
          await showLibrary();
        }));
      }
      return row(lines.filter(Boolean).join('\n'), ...actions);
    });
    show('Shared designs', true, rows, 'No shared designs match.');
  }
  search.onsubmit = (event) => {
    event.preventDefault();
    report(showLibrary)();
  };

  async function refresh() {
    // Without the server (a plain static copy of the site) the bar stays empty.
    const reply = await fetch('/api/me').catch(() => null);
    if (!reply || !reply.ok) return;
    const { user, providers = [], admin: moderator } = await reply.json();
    signedIn = user;
    admin = !!moderator;
    const browse = button('Shared designs', showLibrary);
    if (!user) {
      bar.replaceChildren(
        browse,
        ...providers.map((p) => {
          const link = document.createElement('a');
          link.className = 'button';
          link.href = `/auth/${p}`;
          link.textContent = `Sign in with ${names[p]}`;
          return link;
        }),
      );
      return;
    }
    const who = document.createElement('span');
    who.textContent = `Signed in as ${user.name}`;
    bar.replaceChildren(
      who,
      button('Save online', save),
      button('My designs', showDesigns),
      browse,
      button('Sign out', async () => {
        await api('/api/logout', { method: 'POST' });
        await refresh();
      }),
      button('Delete account', async () => {
        if (!confirm('Delete your account and every design saved online? This cannot be undone.')) return;
        await api('/api/account', { method: 'DELETE' });
        await refresh();
      }),
    );
  }

  if (new URLSearchParams(location.search).get('signin') === 'failed') alert('Sign-in did not work. Please try again.');
  await refresh();
}
