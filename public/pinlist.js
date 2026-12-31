// SPDX-License-Identifier: GPL-3.0-or-later
// Turns a pasted or uploaded pin table into connector pins. Runs entirely in the browser.

export const FIELDS = ['ignore', 'connector', 'pin', 'toConnector', 'toPin', 'circuit', 'color', 'size', 'length', 'notes'];
export const MAX_PINS = 999; // the app's limit per connector

const HEADERS = {
  connector: /^((from|source|start) ?(connector|conn\.?|component|device|plug|location|end)?|connector( (name|id|a|1))?|conn\.?|component|plug|stecker|end ?(a|1)|location a)$/i,
  toPin: /^(to|dest\.?|destination|target|end) ?(pin|cavity|cav\.?|terminal|position|pos\.?)( ?(no|number|#)\.?)?$|^(pin|cavity|terminal|position) ?(b|2|to)$/i,
  toConnector: /^(to|dest\.?|destination|target) ?(connector|conn\.?|component|device|plug|location)?$|^(connector|end) ?(b|2)$|^location b$/i,
  length: /^(wire |cut )?(length|len\.?|l\u00e4nge)( ?[[(]?(mm|cm|m|in|inch|inches|ft|feet|")[\])]?)?$/i,
  pin: /^((from|source|start) ?(pin|cavity|cav\.?|terminal|position|pos\.?)|(pin|cavity|terminal|position) ?(a|1|from)|pin|pins|pin ?(no|nr|number|#)\.?|cavity|cav\.?|terminal|position|pos\.?|#|no\.?)$/i,
  color: /^(wire )?(colou?rs?|farbe|col\.?)( code)?$/i,
  size: /^(wire )?(size|gauge|ga\.?|awg|mm.?|cross.?section|querschnitt)( \(?(awg|mm.?)\)?)?$/i,
  circuit: /^(circuit|signal|function|name|description|bezeichnung|designation|assignment|circuit (name|text|description)|signal (name|description)|pin (function|name|description))$/i,
  notes: /^(notes?|remarks?|comments?|type|art|connection|anschluss|connected to|measuring.*)$/i,
};
const COLOR = /^(bk|blk|br|brn|bn|bl|blu|bu|gn|grn|ge|gr|gy|gry|gra|or|org|og|pk|pnk|rs|rt|rd|red|sw|tn|tan|vi|vio|vt|ws|wh|wht|ye|yel|ylw|pu|ppl|black|brown|blue|green|gr[ae]y|orange|pink|purple|violet|white|yellow)([\/ -]+\w{2,6})*$/i;
const SIZE = /^\d{1,2}([.,]\d{1,2})?( ?(awg|ga|mm.{0,2}))?$/i;
const PIN = /^(?=.*\d|.{1,2}$)[a-z]{0,3}[-.]?\d{0,3}[a-z]?$/i;

function splitLine(line, separator) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (line[i + 1] === '"') cell += line[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (c === separator) {
      cells.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

// Text to rows of cells: tabs (a spreadsheet copy), ; or , (CSV), runs of spaces, or
// "12 Injector 1", where the first word is the pin.
export function splitRows(text) {
  let lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).filter((line) => line.trim() && !/^\s*```/.test(line));
  // A Markdown table, as chat assistants write them.
  if (lines.filter((line) => /^\s*\|.*\|\s*$/.test(line)).length > lines.length / 2) {
    lines = lines.filter((line) => /^\s*\|/.test(line) && !/^[\s|:-]+$/.test(line))
      .map((line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()).join('\t'));
  }
  const most = (test) => lines.filter(test).length > lines.length / 2;
  const separator = most((l) => l.includes('\t')) ? '\t' : [';', ','].find((s) => most((l) => l.includes(s)));
  let rows;
  if (separator) rows = lines.map((line) => splitLine(line, separator));
  else if (most((l) => /\S {2,}\S/.test(l))) rows = lines.map((line) => line.trim().split(/ {2,}/));
  else rows = lines.map((line) => /^(\S+)\s*(.*)$/.exec(line.trim()).slice(1).map((c, i) => (i ? c.replace(/^[-:=] */, '') : c.replace(/[:=]$/, ''))));
  const width = Math.max(0, ...rows.map((row) => row.length));
  return rows.map((row) => [...row, ...Array(width - row.length).fill('')]).filter((row) => row.some(Boolean));
}

const headerField = (cell) => Object.keys(HEADERS).find((field) => HEADERS[field].test(cell.trim()));
const headerMatches = (row) => row.filter(headerField).length;

// What each column holds, from its header if there is one, else from what is in it.
export function guessColumns(rows) {
  if (!rows.length) return { header: -1, columns: [] };
  const header = rows.findIndex((row) => headerMatches(row) >= Math.min(2, row.length));
  const body = rows.slice(header + 1);
  const columns = rows[0].map(() => 'ignore');
  const used = new Set();
  const set = (i, field) => {
    // "From | Pin | To | Pin": the second pin column belongs to the other end.
    if (field === 'pin' && used.has('pin') && used.has('toConnector')) field = 'toPin';
    if (field !== 'notes' && used.has(field)) field = 'notes';
    columns[i] = field;
    used.add(field);
  };
  if (header >= 0) rows[header].forEach((cell, i) => headerField(cell) && set(i, headerField(cell)));
  // A pin list of one connector often has a "To" column in free text: that is a note.
  if (used.has('toConnector') && !used.has('connector')) {
    columns.forEach((field, i) => (columns[i] = field === 'toConnector' || field === 'toPin' ? 'notes' : field));
    used.delete('toConnector');
    used.delete('toPin');
  }
  const values = (i) => body.map((row) => row[i]).filter(Boolean);
  const mostly = (i, test) => values(i).length > 0 && values(i).filter((v) => test.test(v)).length >= values(i).length * 0.8;
  const open = () => columns.map((c, i) => i).filter((i) => columns[i] === 'ignore' && values(i).length);
  if (!used.has('pin')) {
    const i = open().find((n) => mostly(n, PIN) && !mostly(n, COLOR) && new Set(values(n)).size > values(n).length * 0.5);
    if (i !== undefined) set(i, 'pin');
  }
  for (const [field, test] of [['color', COLOR], ['size', SIZE]]) {
    if (used.has(field)) continue;
    const i = open().find((n) => mostly(n, test));
    if (i !== undefined) set(i, field);
  }
  if (!used.has('circuit') && open().length) {
    const length = (i) => values(i).reduce((sum, v) => sum + v.length, 0);
    set(open().reduce((a, b) => (length(b) > length(a) ? b : a)), 'circuit');
  }
  for (const i of open()) set(i, 'notes');
  return { header, columns };
}

// The columns a person chose for a table with these titles, so that the next one like it needs no choosing.
const titles = (row) => row.map((cell) => cell.trim().toLowerCase()).join('|');
const memory = () => {
  try {
    return JSON.parse(localStorage.getItem('importColumns')) || {};
  } catch {
    return {};
  }
};
export const rememberedColumns = (row) => {
  const columns = memory()[titles(row)];
  return columns?.length === row.length && columns.every((c) => FIELDS.includes(c)) ? columns : null;
};
export function rememberColumns(row, columns) {
  const all = Object.entries({ ...memory(), [titles(row)]: columns });
  try {
    localStorage.setItem('importColumns', JSON.stringify(Object.fromEntries(all.slice(-20))));
  } catch { /* chosen again next time, then */ }
}

// A sheet to fill in. The titles are ones guessColumns() knows; the two rows show how.
export const BLANK_SHEET = '\uFEFF' + [
  'Connector,Pin,To connector,To pin,Signal,Color,Size,Length (in),Notes',
  'ECU,1,Injector 1,2,Injector 1,BLU/WHT,20 AWG,48,Example: replace these rows',
  'ECU,2,Splice S1,,Sensor ground,BLK,20 AWG,,A place without a pin can be a splice or a ground',
].join('\r\n') + '\r\n';

// The numbers skipped in a list of numbered pins, as a sentence, or ''.
export function missingPins(labels) {
  const numbers = labels.filter((l) => /^\d+$/.test(l)).map(Number);
  if (numbers.length !== labels.length || numbers.length < 2) return '';
  const missing = [];
  for (let n = 1; n <= Math.max(...numbers) && missing.length < 11; n++) if (!numbers.includes(n)) missing.push(n);
  return missing.length ? `Not in the list: pin ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? '...' : ''}.` : '';
}

// The pins, and what the person should look at. A row without a pin continues the one above.
export function toPins(rows, header, columns) {
  const pins = [];
  const warnings = [];
  const repeated = header >= 0 ? rows[header].join('\t') : null;
  let skipped = 0;
  const odd = [];
  const seen = new Map(); // pin -> its first row
  for (const [i, row] of rows.slice(header + 1).entries()) {
    const at = header + 1 + i;
    if (row.join('\t') === repeated) continue; // the header again, on the next page
    const get = (field) => row.filter((cell, i) => columns[i] === field && cell).join(', ');
    const label = get('pin');
    const next = { circuit: get('circuit'), color: get('color'), size: get('size'), notes: get('notes') };
    if (label) {
      if (seen.has(label)) odd.push({ at, why: `Pin ${label} is listed above too` });
      else seen.set(label, at);
      pins.push({ label, ...next });
    }
    else if (pins.length) {
      const last = pins[pins.length - 1];
      for (const field of Object.keys(next)) last[field] = [last[field], next[field]].filter(Boolean).join(' ');
    } else {
      skipped++;
      odd.push({ at, why: 'Left out: no pin' });
    }
  }
  const count = new Map();
  for (const { label } of pins) count.set(label, (count.get(label) || 0) + 1);
  const twice = [...count].filter(([, n]) => n > 1).map(([label]) => label);
  if (skipped) warnings.push(`${skipped} row(s) before the first pin were left out.`);
  if (twice.length) warnings.push(`Listed more than once: pin ${twice.slice(0, 10).join(', ')}.`);
  const missing = missingPins(pins.map((p) => p.label));
  if (missing) warnings.push(missing);
  if (pins.length > MAX_PINS) warnings.push(`A connector can have at most ${MAX_PINS} pins.`);
  return { pins, warnings, odd };
}

// Rows {pin, circuit, color, size, notes} from an AI's answer: JSON, or any table splitRows() knows.
export function parseReading(answer) {
  const clean = (row) => Object.fromEntries(['pin', 'circuit', 'color', 'size', 'notes'].map((f) => [f, String(row[f] ?? '').trim()]));
  try {
    const { rows } = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1));
    if (Array.isArray(rows)) return rows.filter((row) => row && typeof row === 'object').map(clean).filter((row) => Object.values(row).some(Boolean));
  } catch { /* a table, then */ }
  // Chat around the table is dropped: only what is in the code block, if there is one.
  const block = /```[^\n]*\n([\s\S]*?)```/.exec(answer);
  const rows = splitRows(block ? block[1] : answer);
  const { header, columns } = guessColumns(rows);
  const pins = toPins(rows, header, columns).pins.map(({ label, ...row }) => clean({ pin: label, ...row }));
  return pins.some((row) => /\d/.test(row.pin)) || pins.length > 1 ? pins : []; // "I cannot read that."
}

const SIZES_AWG = [0, 1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30];
const SIZES_MM2 = [0.13, 0.14, 0.17, 0.2, 0.22, 0.25, 0.35, 0.5, 0.6, 0.75, 0.8, 0.85, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 16, 25, 35, 50, 70, 95];

// The fields of `row` that look wrong and deserve a second look.
export function doubts(row, rows) {
  const found = [];
  if (!row.pin || !PIN.test(row.pin) || rows.filter((other) => other.pin === row.pin).length > 1) found.push('pin');
  if (row.color && !COLOR.test(row.color)) found.push('color');
  const size = parseFloat(row.size.replace(',', '.'));
  if (row.size && !(SIZE.test(row.size) && (SIZES_MM2.includes(size) || SIZES_AWG.includes(size)))) found.push('size');
  return found;
}

const join = (list) => list.filter(Boolean).join('; ');

// One connector as connectors.json in a .tbh file holds it (docs/file-format.md).
export function connectorJson({ label, factoryCode = '', partNumber = '', manufacturer = '', description = '', gender = 'none', pins }) {
  return JSON.stringify([
    {
      id: 'imported', label, ...(factoryCode && { factoryCode }), partNumber, manufacturer, description, gender, notes: '',
      pins: pins.map((pin, i) => ({
        id: `pin-${i}`, label: pin.label, circuitText: pin.circuit || '',
        notes: join([pin.wires || [pin.color, pin.size].filter(Boolean).join(' '), pin.notes]),
      })),
    },
  ]);
}

// Rows from the text pieces of a PDF page: [{ str, x, y, width, height }], y upwards.
export function rowsFromPieces(pieces) {
  const words = pieces.filter((p) => p.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const word of words) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - word.y) < Math.max(2, word.height * 0.5)) line.words.push(word);
    else lines.push({ y: word.y, words: [word] });
  }
  // Pieces closer than about a letter belong to one cell.
  const cells = lines.map(({ words: line }) => {
    const out = [];
    for (const w of line.sort((a, b) => a.x - b.x)) {
      const last = out[out.length - 1];
      const gap = last ? w.x - last.end : Infinity;
      if (gap < w.height * 0.8) {
        last.text += (gap > w.height * 0.15 && !last.text.endsWith(' ') ? ' ' : '') + w.str;
        last.end = w.x + w.width;
      } else out.push({ x: w.x, end: w.x + w.width, text: w.str });
    }
    return out;
  });
  // A column is a left edge that several lines share.
  const table = cells.filter((line) => line.length > 1);
  const starts = [];
  for (const x of table.flatMap((line) => line.map((c) => c.x)).sort((a, b) => a - b)) {
    const last = starts[starts.length - 1];
    if (last && x - last.max < 6) {
      last.max = x;
      last.count++;
    } else starts.push({ min: x, max: x, count: 1 });
  }
  const columns = starts.filter((s) => s.count >= Math.max(2, table.length * 0.2)).map((s) => s.min);
  if (!columns.length) return cells.map((line) => [line.map((c) => c.text.trim()).join(' ')]);
  return cells
    .map((line) => {
      const row = columns.map(() => '');
      for (const cell of line) {
        let at = columns.findLastIndex((x) => x <= cell.x + 6);
        if (at < 0) at = 0;
        row[at] = [row[at], cell.text.trim()].filter(Boolean).join(' ');
      }
      return row;
    })
    .filter((row) => row.some(Boolean));
}

// "3", "2-4" or "1, 5" as page numbers.
export function pageNumbers(text, count) {
  const pages = new Set();
  for (const part of text.split(',')) {
    const range = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);
    if (!range) continue;
    for (let n = Number(range[1]); n <= Math.min(count, Number(range[2] || range[1])); n++) if (n > 0) pages.add(n);
  }
  return [...pages].sort((a, b) => a - b).slice(0, 20);
}

export async function openPdf(data) {
  const pdfjs = await import('./pdf/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdf/pdf.worker.min.mjs', import.meta.url).href;
  return pdfjs.getDocument({ data, isEvalSupported: false }).promise;
}

export async function pdfRows(pdf, pages) {
  const rows = [];
  for (const number of pages) {
    const { items } = await (await pdf.getPage(number)).getTextContent();
    rows.push(
      ...rowsFromPieces(
        items.filter((i) => i.str !== undefined).map((i) => ({
          str: i.str, x: i.transform[4], y: i.transform[5], width: i.width,
          height: i.height || Math.hypot(i.transform[2], i.transform[3]),
        })),
      ),
    );
  }
  const width = Math.max(0, ...rows.map((row) => row.length));
  return rows.map((row) => [...row, ...Array(width - row.length).fill('')]);
}

;if (globalThis.pageFiles) pageFiles.seen["pinlist.js"] = "c4090ae";
