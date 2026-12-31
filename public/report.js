// SPDX-License-Identifier: GPL-3.0-or-later
// Two things for when something goes wrong. It tells the server about errors people may not see (server/errors.js),
// without a name, a harness or an address. And it adds "Report a problem" to every page.
(() => {
  const EMAIL = 'help@project2.build';
  const ISSUES = 'https://github.com/th3cavalry/loomwerks/issues/new';
  const version = window.pageFiles?.version || '';
  const page = location.pathname.replace(/^\/|\.html$/g, '') || 'home';

  // "Chrome 140, Windows": enough to try it again, not enough to tell people apart.
  const agent = navigator.userAgent;
  const name = [['Edg', 'Edge'], ['OPR', 'Opera'], ['SamsungBrowser', 'Samsung Internet'], ['Firefox', 'Firefox'], ['FxiOS', 'Firefox'], ['CriOS', 'Chrome'], ['Chrome', 'Chrome'], ['Version', 'Safari']]
    .map(([key, title]) => [title, agent.match(new RegExp(`${key}/(\\d+)`))?.[1]]).find(([, v]) => v) || ['Other', ''];
  const system = [[/iPhone|iPad/, 'iOS'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS/, 'Mac'], [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux']].find(([is]) => is.test(agent))?.[1] || 'other';
  const browser = `${name.join(' ').trim()}, ${system}`;

  const told = new Set();
  let last = '';
  function tell(message, stack = '') {
    message = String(message || '').slice(0, 1000);
    stack = String(stack || '').slice(0, 3000);
    // Not ours: browser extensions, scripts of other sites, and a harmless warning about resizing.
    if (!message || /^Script error|ResizeObserver loop/.test(message) || /extension:\/\//.test(stack)) return;
    // The app stops its own start-up this way.
    if (message === 'unwind' || /ExitStatus/.test(message)) return;
    last = message;
    if (told.size >= 8 || told.has(message)) return;
    told.add(message);
    fetch('/api/errors', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message, stack, page, version, browser }) }).catch(() => {});
  }
  addEventListener('error', (event) => {
    if (event.target === window) tell(event.message, event.error?.stack || `${event.filename}:${event.lineno}:${event.colno}`);
  });
  addEventListener('unhandledrejection', (event) => tell(event.reason?.message || event.reason, event.reason?.stack));
  window.tellError = (error, during) => tell(`${during}: ${error?.message || error}`, error?.stack); // for errors a page handles itself

  const make = (tag, text = '', more = {}) => Object.assign(document.createElement(tag), { textContent: text, ...more });
  let box;
  function open() {
    if (!box) {
      box = make('dialog', '', { className: 'report' });
      const what = make('textarea', '', { rows: 5, maxLength: 1500, placeholder: 'What happened, and what did you expect?' });
      what.setAttribute('aria-label', 'What happened, and what did you expect?');
      const github = make('a', 'Report it on GitHub', { className: 'button main', target: '_blank', rel: 'noopener' });
      const email = make('a', 'Send an email', { className: 'button' });
      const about = make('small');
      const fill = () => {
        const facts = [`Page: ${page}`, `Browser: ${browser}`, `Site version: ${version}`, last && `Last error: ${last.slice(0, 300)}`].filter(Boolean).join('\n');
        const title = what.value.trim().split('\n')[0].slice(0, 70);
        github.href = `${ISSUES}?${new URLSearchParams({ template: 'problem.yml', ...(title && { title }), what: what.value, browser: `${browser} (site version ${version}, page ${page})${last ? `. Last error: ${last.slice(0, 200)}` : ''}` })}`;
        // Mail apps want %20, not +.
        email.href = `mailto:${EMAIL}?subject=${encodeURIComponent(`Loomwerks: ${title || 'a problem'}`)}&body=${encodeURIComponent(`${what.value}\n\n---\n${facts}\n`)}`;
        about.textContent = `This goes with it, and you can change it before you send:\n${facts}`;
      };
      what.oninput = fill;
      box.fill = fill;
      const buttons = make('div', '', { className: 'go' });
      const close = make('button', 'Close', { type: 'button', onclick: () => box.close() });
      buttons.append(github, email, close);
      const address = make('small', `The email button opens your own mail app. If nothing opens, write to ${EMAIL}. GitHub reports are public and need a free account, so leave out anything private.`);
      const logged = make('small', 'Errors are also noted by themselves: the error, the page, the site version and the kind of browser. Never your name, your address or your harness.');
      box.append(make('h3', 'Report a problem'), what, about, buttons, address, logged);
      document.body.append(box);
    }
    box.fill();
    box.showModal();
  }
  window.reportProblem = open;
  const add = () => {
    for (const place of document.querySelectorAll('[data-report]'))
      place.append(make('button', 'Report a problem', { type: 'button', className: 'report-link', onclick: open }),
        make('a', 'Terms, copyright and privacy', { href: 'terms.html', className: 'terms-link', ...(page === 'edit' && { target: '_blank', textContent: 'Terms' }) }));
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add);
  else add();
})();

;if (globalThis.pageFiles) pageFiles.seen["report.js"] = "c011a49";
