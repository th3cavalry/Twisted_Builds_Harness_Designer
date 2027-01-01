// SPDX-License-Identifier: GPL-3.0-or-later
// A harness as one JSON file, for people's own scripts and tools: docs/json.md. `data` is what a .tbh file holds, so it can be
// read back; `wireList` is there to be read by people and scripts, and is not read back.
import { entryNames, readDesign, readEntry } from './tbh.js';
import { zip } from './workbook.js';

const FORMAT = 'loomwerks-harness';
const ENTRY = /^[A-Za-z]{1,40}\.json$/;

// `lengths`: wire id -> cut length in mm, where it is known.
export async function toJson(bytes, name, lengths = new Map()) {
  const data = {};
  for (const entry of entryNames(bytes)) if (ENTRY.test(entry)) data[entry.replace('.json', '')] = await readEntry(bytes, entry);
  const { wires } = await readDesign(bytes);
  return JSON.stringify({
    format: FORMAT, version: 1, about: 'https://github.com/th3cavalry/loomwerks/blob/loomwerks/docs/json.md', name,
    wireList: wires.map((w) => ({ circuit: w.circuitId, function: w.name, from: w.from, to: w.to, color: w.base, stripe: w.stripe, size: w.size, lengthMm: lengths.get(w.id) ?? null })),
    data,
  }, null, 2);
}

// The bytes of a .tbh file, and its name. Throws with a message for the person. The engine checks what is in it.
export function fromJson(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error('That JSON file is damaged: it could not be read.');
  }
  const { data } = file || {};
  if (file?.format !== FORMAT || typeof data !== 'object' || !data?.manifest || !data.harness) throw new Error('That JSON file is not a harness from Loomwerks.');
  if (file.version !== 1) throw new Error('That file is from a newer version of Loomwerks.');
  const files = Object.entries(data).map(([name, value]) => [`${name}.json`, JSON.stringify(value)]);
  if (!files.every(([name]) => ENTRY.test(name))) throw new Error('That JSON file is not a harness from Loomwerks.');
  return { name: String(file.name || 'Harness').replace(/[\\/]/g, '_').slice(0, 100), bytes: zip(files) };
}
