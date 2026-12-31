// SPDX-License-Identifier: GPL-3.0-or-later
// The tables in Excel (.xlsx) and Word (.docx) files. Both are zips of XML.
import { readText } from './tbh.js';

const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
const all = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const attribute = (node, name) => [...node.attributes].find((a) => a.localName === name)?.value;

// [{ name, rows }], leaving out empty sheets.
async function sheets(bytes) {
  const book = xml(await readText(bytes, 'xl/workbook.xml'));
  const links = new Map(all(xml(await readText(bytes, 'xl/_rels/workbook.xml.rels')), 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const strings = await readText(bytes, 'xl/sharedStrings.xml');
  const texts = (node) => all(node, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
  const shared = strings ? all(xml(strings), 'si').map(texts) : [];
  const result = [];
  for (const sheet of all(book, 'sheet')) {
    if (['hidden', 'veryHidden'].includes(sheet.getAttribute('state'))) continue;
    // r:id, not the sheet's own sheetId.
    const target = links.get([...sheet.attributes].find((a) => a.localName === 'id' && a.prefix)?.value);
    const page = target && (await readText(bytes, target.startsWith('/') ? target.slice(1) : `xl/${target}`));
    if (!page) continue;
    const rows = [];
    for (const row of all(xml(page), 'row')) {
      const cells = [];
      for (const cell of all(row, 'c')) {
        const letters = /^[A-Z]+/.exec(cell.getAttribute('r') || '')?.[0];
        const at = letters ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : cells.length;
        const type = cell.getAttribute('t');
        const value = all(cell, 'v')[0]?.textContent ?? '';
        // 0.30000000000000004 was typed as 0.3.
        const text = type === 's' ? shared[Number(value)] : type === 'inlineStr' ? texts(cell)
          : !type || type === 'n' ? (value === '' ? '' : String(Number(Number(value).toPrecision(12)))) : value;
        if (at < 200) cells[at] = (text || '').trim();
      }
      rows.push(Array.from(cells, (c) => c || ''));
    }
    result.push({ name: sheet.getAttribute('name') || `Sheet ${result.length + 1}`, rows });
  }
  return result;
}

async function wordTables(bytes) {
  const page = xml(await readText(bytes, 'word/document.xml'));
  const text = (node) => all(node, 'p').map((p) => all(p, 't').map((t) => t.textContent).join('')).filter(Boolean).join(' ').trim();
  const direct = (node, name) => [...node.children].filter((c) => c.localName === name);
  return all(page, 'tbl').map((table, i) => ({
    name: `Table ${i + 1}`,
    rows: direct(table, 'tr').map((row) => direct(row, 'tc').flatMap((cell) => {
      const wide = Number(attribute(all(cell, 'gridSpan')[0] || cell, 'val')) || 1;
      return [text(cell), ...Array(wide - 1).fill('')];
    })),
  }));
}

// The tables of an Excel or Word file, or null if it is neither.
export async function officeTables(bytes) {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;
  let tables;
  if ((await readText(bytes, 'xl/workbook.xml')) !== null) tables = await sheets(bytes);
  else if ((await readText(bytes, 'word/document.xml')) !== null) tables = await wordTables(bytes);
  else return null;
  return tables.map(({ name, rows }) => {
    const width = Math.max(0, ...rows.map((row) => row.length));
    return { name, rows: rows.filter((row) => row.some(Boolean)).map((row) => [...row, ...Array(width - row.length).fill('')]) };
  }).filter(({ rows }) => rows.length);
}

;if (globalThis.pageFiles) pageFiles.seen["office.js"] = "0dc49ba";
