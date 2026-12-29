// SPDX-License-Identifier: GPL-3.0-or-later
// Pins from a picture: by the site's built-in reader or the person's own AI, then checked
// side by side with the picture. Nothing goes into a design before the person has checked it.
import { chatPrompt, HINTS, promptFor, SCHEMA } from './prompt.js';
import { doubts, missingPins, openPdf, parseReading } from './pinlist.js';

const $ = (id) => document.getElementById(id);
const FIELDS = [['pin', 'Pin'], ['circuit', 'Circuit'], ['color', 'Color'], ['size', 'Size'], ['notes', 'Notes']];
const MAX_SIDE = 2400; // pixels; enough for small print, small enough to send
const MAX_BYTES = 1_300_000;
const POLL_MS = 5000;

const make = (tag, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

// ---- What was being worked on, kept in this browser so the page can be closed meanwhile ----

function database() {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('tbh-read', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('work');
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
}
async function stored(mode, act) {
  try {
    const db = await database();
    return await new Promise((resolve, reject) => {
      const request = act(db.transaction('work', mode).objectStore('work'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return null; // private windows: works, but only while the page is open
  }
}

// ---- Pictures ----

const toBlob = (canvas, quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

function drawTo(source, x, y, width, height, longest = MAX_SIDE) {
  const scale = Math.min(1, longest / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function small(canvas) {
  for (const quality of [0.88, 0.75, 0.6]) {
    const blob = await toBlob(canvas, quality);
    if (blob.size <= MAX_BYTES) return blob;
  }
  return small(drawTo(canvas, 0, 0, canvas.width, canvas.height, Math.max(canvas.width, canvas.height) * 0.75));
}

async function pdfPage(pdf, number) {
  const page = await pdf.getPage(number);
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(4, (MAX_SIDE * 1.5) / Math.max(size.width, size.height)) });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
  return canvas;
}

export function setupReader({ api, addToDesign, isModerator }) {
  const dialog = $('reader');
  const picture = $('picture');
  const say = (message) => ($('reader-status').textContent = message);
  const guard = (action) => async (...args) => {
    try {
      await action(...args);
    } catch (e) {
      say(e.message);
    }
  };

  let source = null; // canvas of the whole picture
  let pdf = null;
  let selection = null; // {x, y, width, height} in source pixels
  let work = null; // { id, by, image (Blob sent), rows }
  let timer = 0;
  let status = null; // GET /api/ai

  const keep = () => work && stored('readwrite', (s) => s.put({ ...work, rows: work.rows }, 'current'));
  const forget = () => stored('readwrite', (s) => s.delete('current'));
  const step = (name) => {
    for (const id of ['choose', 'wait', 'check']) $(`step-${id}`).hidden = id !== name;
    $('viewer').hidden = !source;
  };

  function showSource(canvas) {
    source = canvas;
    selection = null;
    const pen = picture.getContext('2d');
    picture.width = canvas.width;
    picture.height = canvas.height;
    pen.drawImage(canvas, 0, 0);
    $('viewer').hidden = false;
    marker();
  }
  function marker() {
    const box = $('selected');
    box.hidden = !selection;
    if (selection) {
      box.style.left = `${(selection.x / source.width) * 100}%`;
      box.style.top = `${(selection.y / source.height) * 100}%`;
      box.style.width = `${(selection.width / source.width) * 100}%`;
      box.style.height = `${(selection.height / source.height) * 100}%`;
    }
    $('select-clear').hidden = !selection;
    $('again').disabled = !selection || work?.by === 'chat';
  }
  const cut = () => (selection ? drawTo(source, selection.x, selection.y, selection.width, selection.height) : drawTo(source, 0, 0, source.width, source.height));

  // Dragging selects while "Select an area" is on; otherwise it scrolls the picture.
  let from = null;
  const spot = (event) => {
    const box = picture.getBoundingClientRect();
    const inside = (v, most) => Math.max(0, Math.min(most, v));
    return {
      x: inside(((event.clientX - box.left) / box.width) * source.width, source.width),
      y: inside(((event.clientY - box.top) / box.height) * source.height, source.height),
    };
  };
  const selecting = () => $('select').getAttribute('aria-pressed') === 'true';
  const setSelecting = (on) => {
    $('select').setAttribute('aria-pressed', on);
    $('page').style.touchAction = on ? 'none' : 'auto';
    $('page').style.cursor = on ? 'crosshair' : '';
  };
  $('select').onclick = () => setSelecting(!selecting());
  $('select-clear').onclick = () => {
    selection = null;
    marker();
  };
  $('page').onpointerdown = (event) => {
    if (!selecting()) return;
    event.preventDefault();
    from = spot(event);
    $('page').setPointerCapture(event.pointerId);
  };
  $('page').onpointermove = (event) => {
    if (!from) return;
    const to = spot(event);
    selection = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
    marker();
  };
  $('page').onpointerup = $('page').onpointercancel = () => {
    if (!from) return;
    from = null;
    setSelecting(false);
    if (selection && (selection.width < 20 || selection.height < 20)) selection = null;
    marker();
  };
  let zoom = 1;
  const setZoom = (value) => {
    zoom = Math.min(6, Math.max(1, value));
    $('page').style.width = `${zoom * 100}%`;
  };
  $('bigger').onclick = () => setZoom(zoom * 1.5);
  $('smaller').onclick = () => setZoom(zoom / 1.5);
  $('rotate').onclick = () => {
    const canvas = document.createElement('canvas');
    canvas.width = source.height;
    canvas.height = source.width;
    const pen = canvas.getContext('2d');
    pen.translate(canvas.width, 0);
    pen.rotate(Math.PI / 2);
    pen.drawImage(source, 0, 0);
    showSource(canvas);
  };

  $('picture-file').onchange = guard(async () => {
    const [file] = $('picture-file').files;
    if (file) await useFile(file);
  });
  async function useFile(file) {
    say('');
    const start = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    const isPdf = start[0] === 0x25 && start[1] === 0x50; // "%P"
    $('picture-page').hidden = !isPdf;
    if (isPdf) {
      pdf = await openPdf(new Uint8Array(await file.arrayBuffer()));
      $('picture-page').firstChild.textContent = `Page (of ${pdf.numPages}) `;
      $('picture-page-number').max = pdf.numPages;
      showSource(await pdfPage(pdf, 1));
    } else {
      const bitmap = await createImageBitmap(file).catch(() => {
        throw new Error('That file could not be opened as a picture. Use a JPEG, PNG or PDF.');
      });
      showSource(drawTo(bitmap, 0, 0, bitmap.width, bitmap.height, MAX_SIDE * 1.5));
    }
    chooseAi();
  }
  $('picture-page-number').onchange = guard(async () => {
    const number = Math.min(pdf.numPages, Math.max(1, Math.round(Number($('picture-page-number').value) || 1)));
    showSource(await pdfPage(pdf, number));
  });

  // ---- Which AI ----

  const chosen = () => document.querySelector('[name=which-ai]:checked')?.value;
  function chooseAi() {
    $('ai-choice').hidden = !source;
    for (const which of ['site', 'chat', 'direct']) $(`ai-${which}`).hidden = chosen() !== which;
    if (chosen() === 'site') loadBotCheck();
  }
  for (const radio of document.querySelectorAll('[name=which-ai]')) radio.onchange = chooseAi;

  async function loadStatus() {
    status = await api('/api/ai').then((r) => r.json()).catch(() => ({ open: false }));
    const offered = status.open;
    $('site-option').hidden = !offered;
    if (!offered && chosen() === 'site') document.querySelector('[name=which-ai][value=chat]').checked = true;
    if (offered && !chosen()) document.querySelector('[name=which-ai][value=site]').checked = true;
    if (!chosen()) document.querySelector('[name=which-ai][value=chat]').checked = true;
    const lines = [];
    if (!status.signedIn) lines.push('Sign in to use the built-in AI.');
    else if (status.refusal) lines.push(status.refusal);
    else {
      if (status.left !== null) lines.push(`${status.left} page${status.left === 1 ? '' : 's'} left today.`);
      lines.push(status.inLine ? `${status.inLine} in line.` : 'No line right now.');
      if (!status.online) lines.push('The reading machine is off at the moment; your page will wait for it.');
    }
    $('site-status').textContent = lines.join(' ');
    $('read-site').disabled = !status.signedIn || !!status.refusal;
    chooseAi();
  }

  // Cloudflare's bot check, loaded only for people about to use the built-in reader.
  let botCheck = null;
  function loadBotCheck() {
    if (!status?.siteKey || botCheck !== null || $('read-site').disabled) return;
    botCheck = '';
    window.tbhBotCheck = () => {
      botCheck = window.turnstile.render('#bot-check', { sitekey: status.siteKey });
    };
    const script = make('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=tbhBotCheck';
    script.onerror = () => say('The bot check could not load. A blocker may be stopping it.');
    document.head.append(script);
  }

  const sendPage = async (blob, query = '') => {
    const token = botCheck && window.turnstile ? window.turnstile.getResponse(botCheck) || '' : '';
    const reply = await api(`/api/ai/pages${query}`, { method: 'POST', body: blob, headers: { 'x-turnstile': token } })
      .finally(() => botCheck && window.turnstile?.reset(botCheck));
    return (await reply.json()).id;
  };

  $('read-site').onclick = guard(async () => {
    $('read-site').disabled = true;
    try {
      say('Sending...');
      const canvas = cut();
      const image = await small(canvas);
      const id = await sendPage(image, `?hint=${$('first-hint').value}`);
      work = { id, by: 'site', image, rows: null };
      showSource(canvas);
      await keep();
      say('');
      follow();
    } finally {
      $('read-site').disabled = false;
    }
  });

  // Waits for a page or close-up. Calls `done` with its rows.
  function watch(id, tell, done) {
    clearTimeout(timer);
    const look = guard(async () => {
      if (!dialog.open) return;
      timer = setTimeout(look, POLL_MS); // also after a failed request
      const page = await (await api(`/api/ai/pages/${id}`)).json();
      if (page.state === 'done' || page.state === 'failed') {
        clearTimeout(timer);
        done(page);
        return;
      }
      tell(page.state === 'working' ? 'Being read now.'
        : `Number ${page.place} in line, about ${page.minutes} minute${page.minutes === 1 ? '' : 's'}.` +
          (page.online ? '' : ' The reading machine is off at the moment; your page waits for it.'));
    });
    look();
  }
  function follow() {
    step('wait');
    $('wait-text').textContent = 'Waiting...';
    watch(work.id, (text) => ($('wait-text').textContent = text), (page) => {
      if (page.state === 'failed') {
        forget();
        work = null;
        step('choose');
        say(`${page.error} It does not count toward your pages. Try again, or use your own AI.`);
        loadStatus();
      } else check(page.rows, page.model);
    });
  }
  $('cancel-page').onclick = guard(async () => {
    clearTimeout(timer);
    await api(`/api/ai/pages/${work.id}`, { method: 'DELETE' }).catch(() => {});
    work = null;
    forget();
    step('choose');
    loadStatus();
  });

  // Own AI, by hand.
  $('copy-prompt').onclick = guard(async () => {
    await navigator.clipboard.writeText(chatPrompt);
    say('Copied. Paste it into your AI together with the picture.');
  });
  $('save-picture').onclick = guard(async () => {
    const link = make('a');
    link.href = URL.createObjectURL(await small(cut()));
    link.download = 'pin-table.jpg';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  });
  $('use-answer').onclick = guard(async () => {
    const rows = parseReading($('answer').value);
    if (!rows.length) throw new Error('No pins found in that answer. Paste the whole table, with its header line.');
    work = { id: null, by: 'chat', image: null, rows: null };
    check(rows, '');
  });

  // Own AI, straight from this browser. The key is only held in this page's memory.
  try {
    $('direct-url').value = localStorage.getItem('tbh-ai-url') || '';
    $('direct-model').value = localStorage.getItem('tbh-ai-model') || '';
  } catch { /* typed again each time */ }
  async function askDirect(blob, hint, area) {
    const url = $('direct-url').value.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
    const model = $('direct-model').value.trim();
    if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/.test(url)) throw new Error('The address must start with https://, or be on this computer (http://localhost).');
    if (!model) throw new Error('Give the name of a model that can read pictures.');
    try {
      localStorage.setItem('tbh-ai-url', url);
      localStorage.setItem('tbh-ai-model', model);
    } catch { /* not kept */ }
    const data = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
    const key = $('direct-key').value.trim();
    const reply = await fetch(`${url}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key && { authorization: `Bearer ${key}` }) },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: [{ type: 'text', text: promptFor(hint, area) }, { type: 'image_url', image_url: { url: data } }] }],
        response_format: { type: 'json_schema', json_schema: { name: 'pins', strict: true, schema: SCHEMA } },
      }),
    }).catch(() => {
      throw new Error('Your AI could not be reached. It may not allow requests from web pages; use copy and paste instead.');
    });
    const body = await reply.json().catch(() => ({}));
    if (!reply.ok) throw new Error(`Your AI answered: ${body.error?.message || reply.status}`);
    const rows = parseReading(body.choices?.[0]?.message?.content || '');
    if (!rows.length) throw new Error('Your AI found no pins.');
    return rows;
  }
  $('read-direct').onclick = guard(async () => {
    $('read-direct').disabled = true;
    try {
      say('Your AI is reading...');
      const canvas = cut();
      const image = await small(canvas);
      const rows = await askDirect(image, $('first-hint').value, false);
      work = { id: null, by: 'direct', image, rows: null };
      showSource(canvas);
      say('');
      check(rows, $('direct-model').value.trim());
    } finally {
      $('read-direct').disabled = false;
    }
  });

  // ---- Checking ----

  function check(rows, model) {
    work.model = model;
    work.rows = rows.map((row) => ({ ...row, doubt: [...new Set([...(row.doubt || []), ...doubts(row, rows)])] }));
    keep();
    $('bad').hidden = work.by !== 'site';
    $('share-correction').hidden = work.by !== 'site';
    $('agree').checked = false; // asked each time
    step('check');
    drawRows();
  }
  const left = () => work.rows.reduce((sum, row) => sum + row.doubt.length, 0);
  function tell() {
    const n = left();
    $('check-text').textContent = `${work.rows.length} pins. ${n ? `${n} marked to check: fix it, or press the mark if it is right.` : 'Nothing marked.'} ${missingPins(work.rows.map((row) => row.pin))}`;
  }
  function drawRows() {
    const table = $('reading');
    const head = make('tr');
    head.append(...FIELDS.map(([, title]) => make('th', title)), make('th'));
    const lines = work.rows.map((row, i) => {
      const line = make('tr');
      for (const [field, title] of FIELDS) {
        const cell = make('td', '', `cell-${field}`);
        const input = make('input');
        input.value = row[field] || '';
        input.setAttribute('aria-label', `${title}, row ${i + 1}`);
        const settle = () => {
          row.doubt = row.doubt.filter((f) => f !== field);
          cell.classList.remove('doubt');
          mark?.remove();
          tell();
          keep();
        };
        input.onchange = () => {
          row[field] = input.value.trim();
          settle();
        };
        let mark;
        cell.append(input);
        if (row.doubt.includes(field)) {
          cell.classList.add('doubt');
          mark = make('button', '?');
          mark.title = 'This is right';
          mark.setAttribute('aria-label', `${title} in row ${i + 1} is right`);
          mark.onclick = settle;
          cell.append(mark);
        }
        line.append(cell);
      }
      const remove = make('button', '\u00d7');
      remove.setAttribute('aria-label', `Remove row ${i + 1}`);
      remove.onclick = () => {
        work.rows.splice(i, 1);
        keep();
        drawRows();
      };
      const end = make('td');
      end.append(remove);
      line.append(end);
      return line;
    });
    table.replaceChildren(head, ...lines);
    tell();
  }
  $('add-row').onclick = () => {
    work.rows.push({ pin: '', circuit: '', color: '', size: '', notes: '', doubt: [] });
    drawRows();
    $('reading').rows[work.rows.length].querySelector('input').focus();
  };
  // Whole columns: everything one row up or down, or two columns swapped.
  for (const select of [$('column'), $('swap-with')]) select.replaceChildren(...FIELDS.map(([value, title]) => new Option(title, value)));
  $('column').value = 'circuit';
  $('swap-with').value = 'color';
  const shift = (by) => () => {
    const field = $('column').value;
    const values = work.rows.map((row) => row[field]);
    const lost = by < 0 ? values[0] : values[values.length - 1];
    if (lost && !confirm(`"${lost}" falls off the end of the column. Go on?`)) return;
    work.rows.forEach((row, i) => (row[field] = values[i - by] || ''));
    keep();
    drawRows();
  };
  $('shift-up').onclick = shift(-1);
  $('shift-down').onclick = shift(1);
  $('swap').onclick = () => {
    const [a, b] = [$('column').value, $('swap-with').value];
    for (const row of work.rows) [row[a], row[b]] = [row[b], row[a]];
    keep();
    drawRows();
  };

  for (const select of [$('first-hint'), $('hint')]) select.replaceChildren(...Object.entries(HINTS).map(([value, [title]]) => new Option(title, value)));
  function merge(rows) {
    // Pins already listed are replaced and marked; others are added after them.
    for (const next of rows) {
      const fresh = { ...next, doubt: [...new Set([...(next.doubt || []), ...doubts(next, rows)])] };
      const old = work.rows.findIndex((row) => row.pin.toLowerCase() === next.pin.toLowerCase());
      if (old < 0) work.rows.push(fresh);
      else {
        for (const [field] of FIELDS) if (fresh[field] !== work.rows[old][field]) fresh.doubt.push(field);
        fresh.doubt = [...new Set(fresh.doubt)];
        work.rows[old] = fresh;
      }
    }
    keep();
    drawRows();
    say(`Read ${rows.length} pin${rows.length === 1 ? '' : 's'} again. Changes are marked.`);
  }
  $('again').onclick = guard(async () => {
    const image = await small(cut());
    const hint = $('hint').value;
    say('Reading that part again...');
    $('again').disabled = true;
    if (work.by === 'direct') return merge(await askDirect(image, hint, true).finally(marker));
    const id = await sendPage(image, `?parent=${work.id}&hint=${hint}`).catch((e) => {
      marker();
      throw e;
    });
    watch(id, (text) => say(`Close-up: ${text}`), (page) => {
      marker();
      if (page.state === 'failed') say(page.error);
      else merge(page.rows);
    });
  });

  $('bad').onclick = guard(async () => {
    if (!confirm('Throw this reading away?')) return;
    if ($('agree').checked) await share(null);
    const { refunded } = await (await api(`/api/ai/pages/${work.id}/bad`, { method: 'POST' })).json();
    forget();
    work = null;
    step('choose');
    await loadStatus();
    say(refunded ? 'Thrown away. It does not count toward your pages.' : 'Thrown away.');
  });
  async function share(rows) {
    if (!work.image) return;
    const form = new FormData();
    form.append('image', work.image, 'page.jpg');
    if (rows) form.append('rows', JSON.stringify(rows));
    await api(`/api/ai/pages/${work.id}/keep`, { method: 'POST', body: form });
  }

  $('use-pins').onclick = guard(async () => {
    const rows = work.rows.filter((row) => row.pin);
    if (!rows.length) throw new Error('Every pin needs its number.');
    if (rows.length < work.rows.length && !confirm(`${work.rows.length - rows.length} rows have no pin number and will be left out. Go on?`)) return;
    if (left()) throw new Error(`${left()} marked values still need a look: fix them, or press the mark if they are right.`);
    addToDesign({
      label: $('read-label').value.trim() || 'J1', partNumber: $('read-part').value.trim(),
      // Travels with the connector, so whoever gets it later knows where the pins are from.
      description: 'Pins read from a picture by AI and checked by hand. Not tested on a car.',
      pins: rows.map((row) => ({ ...row, label: row.pin })),
    });
    if (work.by === 'site' && $('agree').checked) await share(rows).catch(() => {}); // a favor; never in the way
    forget();
    work = null;
    source = null;
    // A browser says nothing when the same file is chosen again, so the choice is cleared.
    for (const id of ['picture-file', 'answer', 'read-label', 'read-part']) $(id).value = '';
    $('picture-page').hidden = true;
    $('picture-page-number').value = 1;
    dialog.close();
  });

  $('reader-close').onclick = () => dialog.close();
  dialog.onclose = () => clearTimeout(timer);

  // `file`: a picture already chosen elsewhere.
  return async function open(file) {
    say('');
    $('moderator-link').hidden = !isModerator();
    if (!dialog.open) dialog.showModal();
    await loadStatus();
    if (work?.rows) return step('check');
    if (!work) {
      const before = await stored('readonly', (s) => s.get('current'));
      if (before?.id || before?.rows) {
        work = before;
        if (before.image) {
          const bitmap = await createImageBitmap(before.image);
          showSource(drawTo(bitmap, 0, 0, bitmap.width, bitmap.height));
        }
      }
    }
    if (work?.rows) {
      check(work.rows, work.model);
      say(file ? 'Finish or throw away this reading first, then choose the new picture.' : 'Your last reading, where you left it.');
    } else if (work) follow();
    else {
      step('choose');
      if (file) await guard(useFile)(file);
    }
  };
}

;if (globalThis.pageFiles) pageFiles.seen["readpage.js"] = "8dd84d4";
