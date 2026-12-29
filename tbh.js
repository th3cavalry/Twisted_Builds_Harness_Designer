// SPDX-License-Identifier: GPL-3.0-or-later
// Reads .tbh files (docs/file-format.md). Used by the server and by the bench page.

const MAX_UNPACKED = 8_000_000; // bytes of one entry

// One JSON entry of a .tbh file (a zip), or null if there is none. Throws on a damaged file.
export async function readEntry(bytes, wanted) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('bad directory');
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (name === wanted) {
      const method = view.getUint16(at + 10, true);
      const local = view.getUint32(at + 42, true);
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const packed = bytes.subarray(start, start + view.getUint32(at + 20, true));
      if (method !== 0 && method !== 8) throw new Error('unknown compression');
      const stream = new Blob([packed]).stream();
      const chunks = [];
      let size = 0;
      for await (const chunk of method ? stream.pipeThrough(new DecompressionStream('deflate-raw')) : stream) {
        size += chunk.byteLength;
        if (size > MAX_UNPACKED) throw new Error('too large');
        chunks.push(chunk);
      }
      return JSON.parse(await new Blob(chunks).text());
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return null;
}

// The harness as someone at the bench sees it: each connector's pins with the wires on them.
export async function readHarness(bytes) {
  const list = async (name) => (await readEntry(bytes, name)) || [];
  const [connectors, wires, splices, freeEnds] = [
    await list('connectors.json'), await list('wires.json'), await list('splices.json'), await list('freeEnds.json'),
  ];
  const kinds = { flyingLead: 'Flying lead', eyelet: 'Eyelet', ringTerminal: 'Ring terminal', bare: 'Bare end', cut: 'Cut end' };
  const places = new Map(); // end key -> what to call it
  for (const c of connectors) for (const p of c.pins) places.set(`pin ${c.id} ${p.id}`, `${c.label || '?'} : ${p.label}`);
  for (const s of splices) places.set(`splice ${s.id}`, s.label || 'Splice');
  for (const f of freeEnds) places.set(`free ${f.id}`, [kinds[f.kind] || 'Free end', f.label].filter(Boolean).join(' '));
  const keyOf = (end = {}) =>
    end.type === 'pin' ? `pin ${end.connectorId} ${end.pinId}` : `${end.type} ${end.spliceId || end.freeEndId}`;

  const onPin = new Map();
  for (const wire of wires) {
    const { value, system } = wire.gauge || {};
    const about = {
      circuitId: wire.circuitId || '', name: wire.name || '', base: wire.baseColor || '', stripe: wire.stripeColor || '',
      color: [wire.baseColor, wire.stripeColor].filter(Boolean).join('/'),
      size: value ? (system === 'awg' ? `${value} AWG` : `${value} mm2`) : '',
    };
    for (const [end, far] of [[wire.endA, wire.endB], [wire.endB, wire.endA]]) {
      const key = keyOf(end);
      if (!onPin.has(key)) onPin.set(key, []);
      onPin.get(key).push({ ...about, to: places.get(keyOf(far)) || '?' });
    }
  }
  return connectors.map((c) => ({
    id: c.id, label: c.label || '', partNumber: c.partNumber || '', manufacturer: c.manufacturer || '',
    description: c.description || '', gender: c.gender || 'none',
    pins: c.pins.map((p) => ({
      id: p.id, label: p.label || '', circuit: p.circuitText || '', notes: p.notes || '',
      wires: onPin.get(`pin ${c.id} ${p.id}`) || [],
    })),
  }));
}
