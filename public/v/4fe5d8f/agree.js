// SPDX-License-Identifier: GPL-3.0-or-later
// Asks a signed-in person to agree to the Terms, once for each version of them. The server (server/notices.js)
// takes no saves or shares from them before that.
const make = (tag, text = '', more = {}) => Object.assign(document.createElement(tag), { textContent: text, ...more });
let asking = null;

// `me`: the answer of /api/me. True when they agreed, false when they signed out instead.
export function agreed(me) {
  if (!me?.user || !me.terms || me.terms.agreed) return Promise.resolve(true);
  asking ??= ask(me).finally(() => (asking = null));
  return asking;
}

function ask({ terms }) {
  const box = make('dialog', '', { className: 'report agree-terms' });
  const link = make('a', 'Read the Terms', { href: 'terms.html', target: '_blank' });
  const points = make('ul');
  for (const text of [
    'Pinouts and drawings here can be wrong. Check every pin, wire and fuse against your vehicle before you rely on it.',
    'What you make public is yours to answer for: only facts and your own work, no copied pages, drawings or paragraphs from a manual, and no manual or database copied in bit by bit.',
    'Factory connectors come from other people, not from the vehicles\' makers. Never work on airbags, seat belts or high voltage because of what one says.',
    'The site comes without a warranty, and what its operator can owe you is limited.',
  ]) points.append(make('li', text));
  const tick = make('input', '', { type: 'checkbox', id: 'agree-tick' });
  const label = make('label', '', { className: 'agree' });
  label.append(tick, make('span', 'I have read the Terms and agree to them, and I am at least 13 years old.'));
  const yes = make('button', 'Agree and continue', { type: 'button', className: 'main', disabled: true });
  const no = make('button', 'Sign out', { type: 'button' });
  const said = make('p', '', { role: 'status' });
  const buttons = make('div', '', { className: 'go' });
  buttons.append(yes, no);
  box.append(make('h3', terms.before ? 'The Terms have changed' : 'Before you save or share'), points, link, label, buttons, said);
  box.setAttribute('aria-label', 'Agree to the Terms');
  tick.onchange = () => (yes.disabled = !tick.checked);
  box.oncancel = (event) => event.preventDefault(); // it needs an answer, and either one is safe for the open harness
  document.body.append(box);
  box.showModal();
  return new Promise((done) => {
    const send = (path, body, answer) => async () => {
      yes.disabled = no.disabled = true;
      const reply = await fetch(path, { method: 'POST', body }).catch(() => null);
      if (reply?.ok) {
        box.close();
        box.remove();
        return done(answer);
      }
      said.textContent = reply ? 'That did not work. Reload the page and try again.' : 'No connection. Try again in a moment.';
      no.disabled = false;
      yes.disabled = !tick.checked;
    };
    yes.onclick = send('/api/agree', JSON.stringify({ version: terms.version }), true);
    no.onclick = send('/api/logout', undefined, false);
  });
}
