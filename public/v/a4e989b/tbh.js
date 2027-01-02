// SPDX-License-Identifier: GPL-3.0-or-later
// Reads .tbh files (docs/file-format.md). Used by the server and by the bench page.

// As in web/components.js, which the server does without.
const componentText = ({ component, pins }) => (!component?.type ? '' : [component.type === 'fuse' ? 'Fuse' : `Relay, ${pins?.length || 0}-pin`, component.size, component.amps > 0 && `${Number(component.amps)} A`].filter(Boolean).join(', ').slice(0, 80));

const MAX_UNPACKED = 8_000_000; // bytes of one entry

// One JSON entry of a .tbh file, or null if there is none. Throws on a damaged file.
export async function readEntry(bytes, wanted, most) {
  const text = await readText(bytes, wanted, most);
  return text === null ? null : JSON.parse(text);
}

// The files in a zip: [name, where its entry in the directory starts]. Throws on a damaged file.
function* entriesOf(bytes, view) {
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('bad directory');
    const nameLength = view.getUint16(at + 28, true);
    yield [new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), at];
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
}
const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
export const entryNames = (bytes) => [...entriesOf(bytes, viewOf(bytes))].map(([name]) => name);

// One text entry of a zip, or null if there is none. Throws on a damaged file.
export async function readText(bytes, wanted, most = MAX_UNPACKED) {
  const view = viewOf(bytes);
  for (const [name, at] of entriesOf(bytes, view)) {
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
        if (size > most) throw new Error('too large');
        chunks.push(chunk);
      }
      return new Blob(chunks).text();
    }
  }
  return null;
}

// The connectors as someone at the bench sees them: their pins with the wires on them.
export const readHarness = async (bytes) => (await readDesign(bytes)).connectors;

// The connectors, the wires with their end keys, and the layout. Takes the lists of a module (server/library.js) as well.
export async function readDesign(source) {
  const entry = async (name) => (source instanceof Uint8Array ? readEntry(source, name) : source[name.replace('.json', '')]);
  const list = async (name) => (await entry(name)) || [];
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
  const allWires = [];
  for (const wire of wires) {
    const { value, system } = wire.gauge || {};
    const about = {
      circuitId: wire.circuitId || '', name: wire.name || '', base: wire.baseColor || '', stripe: wire.stripeColor || '',
      color: [wire.baseColor, wire.stripeColor].filter(Boolean).join('/'),
      size: value ? (system === 'awg' ? `${value} AWG` : `${value} mm2`) : '',
    };
    allWires.push({
      ...about, id: wire.id, gauge: wire.gauge, ends: [keyOf(wire.endA), keyOf(wire.endB)],
      from: places.get(keyOf(wire.endA)) || '?', to: places.get(keyOf(wire.endB)) || '?',
    });
    for (const [end, far] of [[wire.endA, wire.endB], [wire.endB, wire.endA]]) {
      const key = keyOf(end);
      if (!onPin.has(key)) onPin.set(key, []);
      onPin.get(key).push({ ...about, to: places.get(keyOf(far)) || '?' });
    }
  }
  const benchConnectors = connectors.map((c) => ({
    id: c.id, label: c.label || '', factoryCode: c.factoryCode || '', partNumber: c.partNumber || '', manufacturer: c.manufacturer || '',
    description: [componentText(c), c.description].filter(Boolean).join('. '), gender: c.gender || 'none',
    face: c.face || null, sameFace: (c.partNumber && connectors.find((x) => x.partNumber === c.partNumber && x.face)?.face) || null,
    pins: c.pins.map((p) => ({
      id: p.id, label: p.label || '', circuit: p.circuitText || '', notes: p.notes || '',
      wires: onPin.get(`pin ${c.id} ${p.id}`) || [],
    })),
  }));

  const layout = (await entry('layout.json')) || {};
  const { units = 'in' } = (await entry('harness.json')) || {};
  const items = new Map([...splices, ...freeEnds].map((x) => [x.id, x.label || '']));
  const ids = new Set((layout.nodes || []).map((node) => node.id));
  return {
    connectors: benchConnectors,
    wires: allWires,
    places,
    layout: {
      units,
      nodes: (layout.nodes || []).map((node) => {
        const connector = connectors.find((c) => c.id === node.refId);
        const shared = [node.refId, ...(node.sharedRefIds || node.sharedSpliceIds || [])];
        return {
          id: node.id, type: node.type, refs: shared.filter(Boolean), x: node.position?.x || 0, y: node.position?.y || 0,
          label: connector ? connector.label || '' : shared.map((id) => items.get(id)).filter(Boolean).join(' / '),
          pins: connector ? connector.pins.length : 0, partNumber: connector?.partNumber || '',
        };
      }),
      segments: (layout.segments || [])
        .filter((s) => ids.has(s.nodeA) && ids.has(s.nodeB))
        .map((s) => ({ id: s.id, a: s.nodeA, b: s.nodeB, lengthMm: s.lengthMm || 0, label: s.label || '', bend: s.bend ? [s.bend.x || 0, s.bend.y || 0] : null, sleeved: !!s.sleevingId })),
      accessories: (layout.accessories || []).map((a) => ({
        kind: a.kind, segment: a.segmentId, offsetMm: a.offsetMm || 0, text: a.text || '',
      })),
    },
  };
}
