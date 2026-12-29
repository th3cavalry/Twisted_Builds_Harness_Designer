// SPDX-License-Identifier: GPL-3.0-or-later
// Sign-in and online saves. The app itself never talks to the network; this page does.
async function startAccount(app) {
  const bar = document.querySelector('#account');
  const dialog = document.querySelector('#designs');
  const list = document.querySelector('#list');
  const names = { google: 'Google', github: 'GitHub' };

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
    await api(`/api/designs?name=${encodeURIComponent(name)}`, { method: 'PUT', body: copy.data });
    app.tbhMarkSaved(name, copy.revision);
    alert(`Saved "${name}" online.`);
  }

  async function showDesigns() {
    const { designs } = await (await api('/api/designs')).json();
    list.replaceChildren(
      ...designs.map((d) => {
        const item = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = `${d.name} (${new Date(d.updated * 1000).toLocaleDateString()})`;
        item.append(
          label,
          button('Open', async () => {
            const data = new Uint8Array(await (await api(`/api/designs/${d.id}`)).arrayBuffer());
            dialog.close();
            app.tbhOpen(d.name, data);
          }),
          button('Delete', async () => {
            if (!confirm(`Delete "${d.name}" from your online designs?`)) return;
            await api(`/api/designs/${d.id}`, { method: 'DELETE' });
            await showDesigns();
          }),
        );
        return item;
      }),
    );
    if (!designs.length) list.textContent = 'Nothing saved online yet.';
    if (!dialog.open) dialog.showModal();
  }

  async function refresh() {
    // Without the server (a plain static copy of the site) the bar stays empty.
    const reply = await fetch('/api/me').catch(() => null);
    if (!reply || !reply.ok) return;
    const { user, providers = [] } = await reply.json();
    if (!user) {
      bar.replaceChildren(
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
