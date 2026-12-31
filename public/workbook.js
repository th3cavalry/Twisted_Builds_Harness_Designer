// SPDX-License-Identifier: GPL-3.0-or-later
// The harness as an Excel file. Its first sheet has the columns that the import reads, so a wire list can be changed in
// a spreadsheet and brought back. An .xlsx file is a zip of XML; these are stored without compression.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n >>> 0;
});
const crc = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
// files: [[name, text]]
export function zip(files) {
  const parts = [];
  const directory = [];
  let at = 0;
  const block = (size, fields) => {
    const view = new DataView(new ArrayBuffer(size));
    for (const [offset, value, long] of fields) long ? view.setUint32(offset, value, true) : view.setUint16(offset, value, true);
    return new Uint8Array(view.buffer);
  };
  for (const [name, text] of files) {
    const [title, data] = [name, text].map((t) => new TextEncoder().encode(t));
    const about = [[0, 20], [2, 0x800], [4, 0], [6, 0], [8, 0x21], [10, crc(data), 1], [14, data.length, 1], [18, data.length, 1], [22, title.length]];
    parts.push(block(30, [[0, 0x04034b50, 1], ...about.map(([o, ...v]) => [o + 4, ...v])]), title, data);
    directory.push(block(46, [[0, 0x02014b50, 1], [4, 20], ...about.map(([o, ...v]) => [o + 6, ...v]), [42, at, 1]]), title);
    at += 30 + title.length + data.length;
  }
  const size = directory.reduce((n, d) => n + d.length, 0);
  const all = [...parts, ...directory, block(22, [[0, 0x06054b50, 1], [8, files.length], [10, files.length], [12, size, 1], [16, at, 1]])];
  const out = new Uint8Array(all.reduce((n, d) => n + d.length, 0));
  let to = 0;
  for (const d of all) out.set(d, to), (to += d.length);
  return out;
}

const plain = (text) => String(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const letters = (n) => (n >= 26 ? letters(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));
const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// sheets: [{ name, rows }]: the first row is the titles. Numbers stay numbers; everything else is text, never a formula.
export function workbook(sheets) {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pack = 'http://schemas.openxmlformats.org/package/2006';
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const sheet = ({ rows }) => {
    const width = Math.max(1, ...rows.map((r) => r.length));
    const wide = Array.from({ length: width }, (_, i) => Math.min(48, Math.max(8, ...rows.slice(0, 400).map((r) => String(r[i] ?? '').length + 2))));
    const cell = (value, r, c) => {
      const at = `${letters(c)}${r + 1}`;
      if (value === '' || value === null || value === undefined) return '';
      if (typeof value === 'number') return `<c r="${at}"><v>${value}</v></c>`;
      return `<c r="${at}" t="inlineStr"${r ? '' : ' s="1"'}><is><t xml:space="preserve">${plain(value)}</t></is></c>`;
    };
    return `${head}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${wide.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join('')}</row>`).join('')}</sheetData>`
      + `<autoFilter ref="A1:${letters(width - 1)}${Math.max(1, rows.length)}"/></worksheet>`;
  };
  return zip([
    ['[Content_Types].xml', `${head}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>`
      + `${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${plain(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${pack}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${head}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(s)]),
  ]);
}

// The sheets for a harness. lists: the raw lists of a .tbh file; parts: engine.parts().
export function sheetsOf({ connectors, wires, splices, freeEnds }, parts, units = 'in') {
  const per = units === 'in' ? 25.4 : 1;
  const unit = units === 'in' ? 'in' : 'mm';
  const long = (mm) => (mm > 0 ? Number((mm / per).toFixed(units === 'in' ? 2 : 0)) : '');
  // Two plugs of one name would be one plug when read back.
  const names = new Map();
  const taken = new Set();
  const name = (item, text) => {
    let unique = text;
    for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${text} (${n})`;
    taken.add(unique.toLowerCase());
    names.set(item.id, unique);
  };
  connectors.forEach((c) => name(c, c.label || 'Connector'));
  // Read back as a splice only when it is called one.
  splices.forEach((s) => name(s, /\bsplice\b/i.test(s.label) || /^(s|sp)[-_ ]?\d+\w?$/i.test(s.label) ? s.label : `Splice ${s.label}`.trim()));
  const kinds = { flyingLead: 'Flying lead', eyelet: 'Eyelet', ringTerminal: 'Ring terminal', bare: 'Bare end', cut: 'Cut end' };
  freeEnds.forEach((f) => names.set(f.id, f.label || kinds[f.kind] || 'Free end'));
  const pins = new Map(connectors.flatMap((c) => c.pins.map((p) => [`${c.id} ${p.id}`, p])));
  const place = (end) => end.type === 'pin' ? [names.get(end.connectorId), pins.get(`${end.connectorId} ${end.pinId}`)?.label || ''] : [names.get(end.spliceId || end.freeEndId) || '', ''];
  const lengths = new Map(parts.cut.map((c) => [c.id, c.mm]));
  const size = (w) => (w.gauge?.value ? `${w.gauge.value} ${w.gauge.system === 'awg' ? 'AWG' : 'mm2'}` : '');
  const color = (w) => [w.baseColor, w.stripeColor].filter(Boolean).join('/');
  const used = new Set();
  const list = wires.map((w) => {
    // The end on a pin comes first.
    const [a, b] = w.endA.type === 'pin' || w.endB.type !== 'pin' ? [w.endA, w.endB] : [w.endB, w.endA];
    const at = [a, b].filter((e) => e.type === 'pin').map((e) => `${e.connectorId} ${e.pinId}`);
    at.forEach((k) => used.add(k));
    // A pin's own name and note are told once.
    const text = at.map((k) => pins.get(k)?.notes).filter(Boolean);
    return [...place(a), ...place(b), w.name || pins.get(at[0])?.circuitText || '', color(w), size(w), long(lengths.get(w.id)), [...new Set(text)].join('; ')];
  });
  const open = connectors.flatMap((c) => c.pins.filter((p) => !used.has(`${c.id} ${p.id}`)).map((p) => [names.get(c.id), p.label, '', '', p.circuitText || '', '', '', '', p.notes || '']));
  const onPin = new Map();
  for (const w of wires) for (const [end, far] of [[w.endA, w.endB], [w.endB, w.endA]]) {
    if (end.type !== 'pin') continue;
    const key = `${end.connectorId} ${end.pinId}`;
    onPin.set(key, [...(onPin.get(key) || []), { color: color(w), size: size(w), to: place(far).filter(Boolean).join(' pin ') }]);
  }
  const all = (c, p, field) => (onPin.get(`${c.id} ${p.id}`) || []).map((w) => w[field]).filter(Boolean).join('; ');
  return [
    { name: 'Wire list', rows: [['Connector', 'Pin', 'To connector', 'To pin', 'Signal', 'Color', 'Size', `Length (${unit})`, 'Notes'], ...list, ...open] },
    { name: 'Pins', rows: [['Connector', 'Factory code', 'Part number', 'Pin', 'Signal', 'Color', 'Size', 'Goes to', 'Terminal', 'Seal', 'Notes'],
      ...connectors.flatMap((c) => c.pins.map((p) => [names.get(c.id), c.factoryCode || '', c.partNumber || '', p.label, p.circuitText || '', all(c, p, 'color'), all(c, p, 'size'), all(c, p, 'to'), p.terminalPartNumber || '', p.sealPartNumber || '', p.notes || '']))] },
    { name: 'Cut list', rows: [['Circuit', 'Name', 'From', 'To', 'Color', 'Size', 'Type', `Cut length (${unit})`, 'Cable', 'Cut'],
      ...parts.cut.map((c) => [c.circuit, c.name, c.endA, c.endB, [c.base, c.stripe].filter(Boolean).join('/'), c.gauge, c.type, long(c.mm), c.cable, c.done ? 'yes' : ''])] },
    { name: 'Parts', rows: [['Kind', 'Part number', 'Description', 'Quantity', 'Used at'],
      ...parts.parts.map((p) => [p.category, p.part, p.description, Number(p.quantity) || p.quantity, p.used.join(', ')]),
      ...parts.wires.map((w) => ['Wire', w.type || '', `${[w.base, w.stripe].filter(Boolean).join('/')} ${w.gauge}`.trim(), `${long(w.mm)} ${unit}`, `${w.pieces} pieces, waste included`]),
      ...parts.sleeving.map((s) => ['Sleeving', s.family, s.size, s.buy, `${s.pieces} pieces`]), ...parts.cables.map((c) => ['Cable', c.part, c.kind, c.buy, c.used]),
      ...parts.extras.map((e) => ['Other', e.partNumber, e.description, Number(e.quantity) || e.quantity, e.notes])] },
  ];
}

;if (globalThis.pageFiles) pageFiles.seen["workbook.js"] = "14ee080";
