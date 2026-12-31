// SPDX-License-Identifier: GPL-3.0-or-later
// Fetches the app itself, 26 MB once unpacked. Normally as one file, which browsers keep ready to run. Some connections (a VPN, a
// blocker or a data saver that looks into downloads) cut a file off at about 15 MB; there it comes in pieces (web/stamp.py).
const KEY = 'appInPieces';
const remembered = () => {
  try {
    return localStorage.getItem(KEY) === 'yes';
  } catch {
    return false;
  }
};

async function piece(url, size) {
  let got = 0;
  for (let tries = 0; tries < 3; tries++) {
    // A copy that was cut off may have been kept, so ask past the cache after the first time.
    const reply = await fetch(url, tries ? { cache: 'reload' } : {});
    if (!reply.ok) throw new Error(`fetch of ${url}: ${reply.status}`);
    const bytes = new Uint8Array(await reply.arrayBuffer().catch(() => new ArrayBuffer(0)));
    if (bytes.length === size) return bytes;
    got = bytes.length;
  }
  throw Object.assign(new Error(`A piece of the app was cut off: ${got} of ${size} bytes`), {
    plain: 'The editor was cut off while downloading. A VPN, ad blocker or data saver can do that: turn it off for this site, then reload the page.',
  });
}

// `file`: 'engine-<hash>.wasm'. `sizes`: the size of each of its pieces, engine-<hash>-0.part and so on. Resolves to the compiled app.
export async function appFile(file, sizes) {
  if (!sizes.length) return WebAssembly.compileStreaming(fetch(file)); // not published: a local build
  if (!remembered()) {
    try {
      return await WebAssembly.compileStreaming(fetch(file));
    } catch (e) {
      console.warn('The app did not arrive whole. Fetching it in pieces.', e);
    }
  }
  const pieces = await Promise.all(sizes.map((size, i) => piece(file.replace('.wasm', `-${i}.part`), size)));
  const app = await WebAssembly.compile(await new Blob(pieces).arrayBuffer());
  try {
    localStorage.setItem(KEY, 'yes');
  } catch { /* it tries the whole file first again next time */ }
  return app;
}

;if (globalThis.pageFiles) pageFiles.seen["appfile.js"] = "c4090ae";
