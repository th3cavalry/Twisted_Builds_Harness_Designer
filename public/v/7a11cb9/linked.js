// SPDX-License-Identifier: GPL-3.0-or-later
// A harness that lives in a .tbh file on this computer: Save writes back to that same file, so the desktop app, a synced
// folder (Dropbox, OneDrive) and this page all work on one file. Only some browsers let a page do that (Chrome, Edge).
import { ready } from './engine.js';
import { el, say } from './kit.js';

const MOST = 6; // files remembered
const TYPES = [{ description: 'Harness', accept: { 'application/octet-stream': ['.tbh'] } }];
export const canLink = () => !!(globalThis.showOpenFilePicker && globalThis.showSaveFilePicker);

let app = null;
let link = null; // { handle, name, print, modified, harness, told }
let busy = false;
const changed = () => dispatchEvent(new Event('linkchange'));
// Another harness was opened since: it has nothing to do with the file.
export function linked() {
  if (link && app.tbhHarnesses() !== link.harness) {
    link = null;
    setTimeout(changed);
  }
  return link && { name: link.name };
}
export function unlink() {
  link = null;
  changed();
}

export async function printOf(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const baseOf = (name) => name.replace(/\.tbh$/i, '') || 'Harness';
const cancelled = (e) => e?.name === 'AbortError';
async function allowed(handle) {
  const mode = { mode: 'readwrite' };
  return (await handle.queryPermission(mode)) === 'granted' || (await handle.requestPermission(mode)) === 'granted';
}

// The files used last, in this browser. The browser asks again before the page may touch one.
async function store(mode, work) {
  const db = await new Promise((done, fail) => {
    const open = indexedDB.open('loomwerks-linked', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files', { keyPath: 'id', autoIncrement: true });
    open.onsuccess = () => done(open.result);
    open.onerror = () => fail(open.error);
  });
  try {
    return await new Promise((done, fail) => {
      const all = db.transaction('files', mode);
      const request = work(all.objectStore('files'));
      all.oncomplete = () => done(request?.result);
      all.onerror = all.onabort = () => fail(all.error);
    });
  } finally {
    db.close();
  }
}
export const recentFiles = async () => (canLink() ? (await store('readonly', (s) => s.getAll()).catch(() => [])).sort((a, b) => b.when - a.when) : []);
export const forgetFile = (id) => store('readwrite', (s) => s.delete(id)).catch(() => {});
async function remember(handle) {
  const before = await recentFiles();
  for (const [i, file] of before.entries())
    if (i >= MOST - 1 || (await handle.isSameEntry(file.handle).catch(() => false))) await forgetFile(file.id);
  await store('readwrite', (s) => s.add({ name: handle.name, handle, when: Date.now() })).catch(() => {});
}

// Opens the bytes of a .tbh file in the editor. False if the person kept what was open, or it could not be read.
export async function openBytes(name, bytes) {
  await ready(app);
  const before = app.tbhHarnesses();
  app.tbhOpen(name, bytes);
  // It may ask about unsaved changes first, for as long as the person takes.
  do await new Promise((done) => setTimeout(done, 200)); while (app.tbhReady() !== true);
  return app.tbhHarnesses() !== before;
}
async function openHandle(handle) {
  const file = await handle.getFile();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!(await openBytes(baseOf(file.name), bytes))) return false;
  link = { handle, name: file.name, print: await printOf(bytes), modified: file.lastModified, harness: app.tbhHarnesses() };
  await remember(handle);
  changed();
  return true;
}
export async function openLinked() {
  try {
    const [handle] = await showOpenFilePicker({ types: TYPES, id: 'harness' });
    return await openHandle(handle);
  } catch (e) {
    if (cancelled(e)) return false;
    throw e;
  }
}
export async function openRecent(file) {
  if (!(await allowed(file.handle))) return false;
  try {
    return await openHandle(file.handle);
  } catch (e) {
    if (e?.name !== 'NotFoundError') throw e;
    await forgetFile(file.id);
    throw new Error(`${file.name} is not there any more. It may have been moved or renamed.`);
  }
}

// answers: [[value, text, class]]. Resolves to a value, or '' if it was closed.
function ask(title, text, answers) {
  return new Promise((done) => {
    const box = el('dialog.ask', {}, el('h3', {}, title), el('p', {}, text),
      el('form.buttons', { method: 'dialog' }, answers.map(([value, name, look]) => el(look ? `button.${look}` : 'button', { value }, name))));
    box.onclose = () => {
      box.remove();
      done(box.returnValue);
    };
    document.body.append(box);
    box.showModal();
  });
}

async function write(handle) {
  await ready(app);
  const { data, revision } = app.tbhSnapshot();
  if (!data?.length) throw new Error('The harness could not be copied out of the editor.');
  const bytes = new Uint8Array(data);
  const harness = app.tbhHarnesses();
  // The browser writes beside the file and puts it in place at the end, so a failure leaves the old one whole.
  const out = await handle.createWritable();
  await out.write(bytes);
  await out.close();
  if (app.tbhHarnesses() !== harness) return;
  const file = await handle.getFile();
  link = { handle, name: file.name, print: await printOf(bytes), modified: file.lastModified, harness };
  app.tbhMarkSaved(baseOf(file.name), revision);
  changed();
  say(`Saved to ${file.name}`);
}
const alone = (work) => async () => {
  if (busy) return;
  busy = true;
  try {
    await work();
  } catch (e) {
    if (!cancelled(e)) throw e;
  } finally {
    busy = false;
  }
};
const pickAndWrite = async () => {
  const handle = await showSaveFilePicker({ types: TYPES, id: 'harness', suggestedName: `${(app.tbhName() || 'harness').replace(/[\\/:*?"<>|]/g, '_')}.tbh` });
  await write(handle);
  await remember(handle);
};
export const saveToNew = alone(pickAndWrite);
export const saveLinked = alone(async () => {
  if (!linked()) return pickAndWrite();
  const { handle, name, print } = link;
  if (!(await allowed(handle))) throw new Error(`Your browser was not allowed to change ${name}, so nothing was saved.`);
  let bytes = null;
  try {
    bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
  } catch (e) {
    if (e?.name !== 'NotFoundError') throw e;
  }
  if (!bytes || (await printOf(bytes)) !== print) {
    const what = await ask(bytes ? `${name} was changed somewhere else` : `${name} is not there any more`,
      bytes ? 'Another program, tab or computer saved it after you opened it here. Keep which one?' : 'It may have been moved, renamed or deleted.',
      [['', 'Cancel'], ...(bytes ? [['open', 'Open the other one'], ['replace', 'Replace it with mine', 'danger']] : []), ['new', bytes ? 'Save mine as a new file' : 'Save as a new file', 'main']]);
    if (what === 'new') return pickAndWrite();
    if (what === 'open') return void (await openHandle(handle));
    if (what !== 'replace') return;
  }
  await write(handle);
});

// Notices when another program saves the file, and offers to open it.
async function look() {
  if (busy || document.hidden || !linked() || document.querySelector('dialog[open]')) return;
  const mine = link;
  try {
    if ((await mine.handle.queryPermission({ mode: 'read' })) !== 'granted') return;
    const file = await mine.handle.getFile();
    if (file.lastModified === mine.modified) return;
    const print = await printOf(new Uint8Array(await file.arrayBuffer()));
    if (mine !== link || busy) return;
    if (print === mine.print) return void (mine.modified = file.lastModified);
    if (!file.size || mine.told === print || app.tbhReady() !== true) return; // empty: it is still being written
    mine.told = print;
    if (window.tbhUnsaved) return say(`${mine.name} was saved by another program. When you save, you can choose which to keep.`, true);
    if ((await ask(`${mine.name} was changed somewhere else`, 'Another program, tab or computer saved it. Nothing here is unsaved.', [['', 'Not now'], ['open', 'Open the newer one', 'main']])) === 'open' && mine === link)
      await openHandle(mine.handle);
  } catch { /* moved, or being written: saving says so */ }
}

export function setupLinked(engineApp) {
  app = engineApp;
  if (!canLink()) return;
  addEventListener('focus', () => setTimeout(look, 300));
  setInterval(look, 4000);
}
