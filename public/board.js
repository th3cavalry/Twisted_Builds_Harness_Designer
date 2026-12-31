// SPDX-License-Identifier: GPL-3.0-or-later
// The layout redrawn at true size from its entered lengths, and PDF pages of it at 1:1.
// All lengths are millimeters; y points down.

const angleOf = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);

function neighbors(layout) {
  const links = new Map(layout.nodes.map((n) => [n.id, []]));
  for (const s of layout.segments) {
    links.get(s.a)?.push({ segment: s, to: s.b });
    links.get(s.b)?.push({ segment: s, to: s.a });
  }
  return links;
}

// Walks every piece of the harness from `start(piece)`; calls visit(from, to, segment) once per
// segment of a spanning tree and returns the segments left over (each closes a loop).
function walk(layout, links, start, visit) {
  const seen = new Set();
  const used = new Set();
  const pieces = [];
  for (const node of layout.nodes) {
    if (seen.has(node.id)) continue;
    const piece = [];
    const reach = [node.id];
    const inPiece = new Set(reach);
    while (reach.length) {
      const id = reach.pop();
      piece.push(id);
      for (const { to } of links.get(id)) if (!inPiece.has(to)) inPiece.add(to) && reach.push(to);
    }
    const root = start(piece);
    seen.add(root);
    const queue = [root];
    while (queue.length) {
      const from = queue.shift();
      for (const { segment, to } of links.get(from)) {
        if (used.has(segment.id) || seen.has(to)) continue;
        used.add(segment.id);
        seen.add(to);
        visit(from, to, segment);
        queue.push(to);
      }
    }
    pieces.push({ root, nodes: piece });
  }
  return { pieces, loops: layout.segments.filter((s) => !used.has(s.id)) };
}

// The two ends of the longest run through a piece, and the nodes along it.
function longestRun(links, piece) {
  const farthest = (from) => {
    const reached = new Map([[from, { distance: 0, before: null }]]);
    const queue = [from];
    let best = from;
    while (queue.length) {
      const id = queue.shift();
      for (const { segment, to } of links.get(id)) {
        if (reached.has(to)) continue;
        reached.set(to, { distance: reached.get(id).distance + segment.lengthMm, before: id });
        if (reached.get(to).distance > reached.get(best).distance) best = to;
        queue.push(to);
      }
    }
    return { best, reached };
  };
  const { best: end } = farthest(piece[0]);
  const { best: other, reached } = farthest(end);
  const run = [];
  for (let id = other; id; id = reached.get(id).before) run.push(id);
  return run;
}

// Directions of the segments (segment id -> radians, away from the root) for a straight trunk
// with branches square to it, turning up and down in turn.
export function straightTrunk(layout) {
  const links = neighbors(layout);
  const angles = {};
  const heading = new Map();
  let run = [];
  const turns = new Map();
  walk(layout, links, (piece) => {
    run = longestRun(links, piece);
    heading.set(run[0], 0);
    return run[0];
  }, (from, to, segment) => {
    const base = heading.get(from);
    const onTrunk = run.includes(from) && run.includes(to);
    let angle = base;
    if (!onTrunk) {
      const trunkNode = run.includes(from);
      // Off the trunk the first branch goes straight on, the next ones to the sides.
      const nth = turns.get(trunkNode ? 'trunk' : from) || 0;
      turns.set(trunkNode ? 'trunk' : from, nth + 1);
      const others = trunkNode ? links.get(from).filter((l) => !run.includes(l.to)).length : 0;
      if (trunkNode) angle = (nth % 2 ? 1 : -1) * (Math.PI / 2) + (others > 2 ? ((nth % 3) - 1) * 0.35 : 0);
      else angle = base + [0, 0.6, -0.6, 1.2, -1.2][nth % 5];
    }
    angles[segment.id] = angle;
    heading.set(to, angle);
  });
  return angles;
}

// Where everything goes at true size. `angles` overrides directions by segment id; `turn` is
// added to all of them.
export function placeBoard(layout, angles = {}, turn = 0) {
  const links = neighbors(layout);
  const drawn = new Map(layout.nodes.map((n) => [n.id, n]));
  const at = new Map();
  const segments = [];
  const missing = [];
  let below = 0;
  const { pieces, loops } = walk(
    layout, links, (piece) => {
      const root = longestRun(links, piece)[0];
      at.set(root, { x: 0, y: 0 });
      return root;
    },
    (from, to, segment) => {
      const angle = (angles[segment.id] ?? angleOf(drawn.get(from), drawn.get(to))) + turn;
      if (!(segment.lengthMm > 0)) missing.push(segment);
      const length = segment.lengthMm > 0 ? segment.lengthMm : 0;
      const start = at.get(from);
      at.set(to, { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length });
      segments.push({ ...segment, from, to, angle: angle - turn });
    },
  );
  // Separate pieces go one below the other.
  for (const { nodes } of pieces) {
    const ys = nodes.map((id) => at.get(id).y);
    const xs = nodes.map((id) => at.get(id).x);
    const move = { x: -Math.min(...xs), y: below - Math.min(...ys) };
    for (const id of nodes) at.set(id, { x: at.get(id).x + move.x, y: at.get(id).y + move.y });
    below += Math.max(...ys) - Math.min(...ys) + 80;
  }
  const points = [...at.values()];
  const size = points.length
    ? { width: Math.max(...points.map((p) => p.x)), height: Math.max(...points.map((p) => p.y)) }
    : { width: 0, height: 0 };
  return { nodes: layout.nodes.map((n) => ({ ...n, ...at.get(n.id) })), segments, loops, missing, size, pieces: pieces.length };
}

// Pairs of segments that cross on the board (sharing an end does not count).
export function crossings(board) {
  const at = new Map(board.nodes.map((n) => [n.id, n]));
  const side = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  let count = 0;
  for (let i = 0; i < board.segments.length; i++) {
    for (let j = i + 1; j < board.segments.length; j++) {
      const [s, t] = [board.segments[i], board.segments[j]];
      if ([t.from, t.to].includes(s.from) || [t.from, t.to].includes(s.to)) continue;
      const [a, b, c, d] = [at.get(s.from), at.get(s.to), at.get(t.from), at.get(t.to)];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) count++;
    }
  }
  return count;
}

// Turning the branch that starts with `segment` so it points at `angle`: it and all beyond it.
export function turnBranch(board, segmentId, angle) {
  const start = board.segments.find((s) => s.id === segmentId);
  const change = angle - start.angle;
  const beyond = new Set([start.to]);
  const angles = Object.fromEntries(board.segments.map((s) => [s.id, s.angle]));
  angles[segmentId] = angle;
  for (const s of board.segments) { // in walking order: parents first
    if (!beyond.has(s.from)) continue;
    beyond.add(s.to);
    angles[s.id] = s.angle + change;
  }
  return angles;
}

export function lengthText(mm, units) {
  if (units === 'in') return `${Number((mm / 25.4).toFixed(2))} in`;
  return units === 'cm' ? `${Number((mm / 10).toFixed(1))} cm` : `${Number(mm.toFixed(0))} mm`;
}

export const nodeTitle = (node) => [node.label, node.pins ? `${node.pins} pins` : '', node.partNumber].filter(Boolean).join(', ');

// ---- PDF ----

const PT = 72 / 25.4;
const n = (value) => Number(value.toFixed(3)).toString();
const pdfText = (text) =>
  text.replaceAll('\u2192', '->').replaceAll('\u00b2', '2').replace(/[^\x20-\x7e\xa1-\xff]/g, '?').replace(/[\\()]/g, '\\$&');

// Drawing in mm with y down, as a PDF content stream (the page flips y).
class Pen {
  ops = [];
  line(x1, y1, x2, y2, width = 0.3, gray = 0, dash = '') {
    this.ops.push(`${n(gray)} G ${n(width)} w [${dash}] 0 d ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`);
  }
  dot(x, y, r) {
    // Zero-length line with round caps.
    this.ops.push(`0 G 1 J ${n(r * 2)} w [] 0 d ${n(x)} ${n(y)} m ${n(x)} ${n(y)} l S 0 J`);
  }
  text(x, y, size, text, angle = 0) {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    this.ops.push(`BT 0 g /F ${n(size)} Tf ${n(c)} ${n(s)} ${n(s)} ${n(-c)} ${n(x)} ${n(y)} Tm (${pdfText(text)}) Tj ET`);
  }
}

function drawBoard(board, layout) {
  const pen = new Pen();
  const at = new Map(board.nodes.map((node) => [node.id, node]));
  for (const s of board.segments) {
    const [a, b] = [at.get(s.from), at.get(s.to)];
    const angle = angleOf(a, b);
    pen.line(a.x, a.y, b.x, b.y, 1);
    const upright = Math.abs(angle) > Math.PI / 2 + 0.01 ? angle + Math.PI : angle;
    const title = s.lengthMm > 0 ? [lengthText(s.lengthMm, layout.units), s.label].filter(Boolean).join('  ') : 'NO LENGTH ENTERED';
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const back = title.length * 0.8;
    pen.text(middle.x - Math.cos(upright) * back + Math.sin(upright) * 1.5, middle.y - Math.sin(upright) * back - Math.cos(upright) * 1.5, 3.2, title, upright);
    for (const item of layout.accessories.filter((x) => x.segment === s.id)) {
      const share = Math.min(1, Math.max(0, item.offsetMm / (s.lengthMm || 1)));
      const from = at.get(s.a);
      const to = at.get(s.b);
      const x = from.x + (to.x - from.x) * share;
      const y = from.y + (to.y - from.y) * share;
      pen.line(x + Math.sin(angle) * 4, y - Math.cos(angle) * 4, x - Math.sin(angle) * 4, y + Math.cos(angle) * 4, 0.6);
      pen.text(x + 1, y + 7, 2.8, item.kind === 'tie' ? 'tie' : `label: ${item.text}`);
    }
  }
  for (const node of board.nodes) {
    pen.dot(node.x, node.y, node.type === 'branch' ? 1.2 : 1.8);
    if (node.type !== 'branch') {
      pen.line(node.x - 6, node.y, node.x + 6, node.y, 0.25);
      pen.line(node.x, node.y - 6, node.x, node.y + 6, 0.25);
    }
    const title = nodeTitle(node);
    if (title) pen.text(node.x + 3, node.y - 3, node.type === 'connector' ? 4.5 : 3.4, title);
  }
  return pen.ops.join('\n');
}

export const PAPER = { letter: [279.4, 215.9], a4: [297, 210], tabloid: [431.8, 279.4], a3: [420, 297] };
const MARGIN = 10; // most printers cannot print closer to the edge
const OVERLAP = 12; // shared by neighboring sheets, to tape them
const AROUND = 25; // room around the harness for its labels
const LONGEST = 5000; // PDF pages end at 200 inches
export const MAX_PAGES = 200;

// The sheets for the board on `paper`: {roll: width} or {sheet: name}. Empty sheets are left out.
export function sheetsFor(board, paper) {
  const width = board.size.width + 2 * AROUND + 40;
  const height = board.size.height + 2 * AROUND;
  const page = paper.roll
    ? [Math.min(LONGEST, Math.max(200, width + 2 * MARGIN)), paper.roll]
    : PAPER[paper.sheet];
  const view = { width: page[0] - 2 * MARGIN, height: page[1] - 2 * MARGIN - 8 }; // 8: the caption
  const step = { x: view.width - OVERLAP, y: view.height - OVERLAP };
  const count = (total, size, by) => Math.max(1, Math.ceil((total - size) / by - 1e-9) + 1);
  const columns = count(width, view.width, step.x);
  const rows = count(height, view.height, step.y);
  const at = new Map(board.nodes.map((node) => [node.id, node]));
  const touches = (x, y) => {
    const inside = (p, pad) => p.x >= x - pad && p.x <= x + view.width + pad && p.y >= y - pad && p.y <= y + view.height + pad;
    return board.segments.some((s) => {
      const [a, b] = [at.get(s.from), at.get(s.to)];
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 5) + 1;
      for (let i = 0; i <= steps; i++) if (inside({ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps }, 3)) return true;
      return false;
    }) || board.nodes.some((node) => inside(node, 8));
  };
  const sheets = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = -AROUND + column * step.x;
      const y = -AROUND + row * step.y;
      if (touches(x, y)) sheets.push({ row, column, x, y });
    }
  }
  return { page, view, rows, columns, sheets };
}

// The PDF as a string of bytes (Latin-1).
export function boardPdf(board, layout, paper, name) {
  const { page, view, rows, columns, sheets } = sheetsFor(board, paper);
  if (sheets.length > MAX_PAGES) throw new Error(`That would be ${sheets.length} sheets. Use bigger paper or a roll.`);
  const objects = [];
  const add = (body) => objects.push(body); // returns the object number
  const stream = (dictionary, data) => `<< ${dictionary} /Length ${data.length} >>\nstream\n${data}\nendstream`;
  add('<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>');
  add(''); // the page tree, once the pages are known
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const big = [-1000, -1000, board.size.width + 1000, board.size.height + 1000].map(n).join(' ');
  const drawing = add(stream(`/Type /XObject /Subtype /Form /BBox [${big}] /Resources << /Font << /F ${font} 0 R >> >>`, drawBoard(board, layout)));
  const kids = [];
  for (const sheet of sheets) {
    const pen = new Pen();
    // A light grid that carries on from sheet to sheet, for lining them up.
    const grid = layout.units === 'in' ? 101.6 : 100;
    for (let x = Math.ceil(sheet.x / grid) * grid; x < sheet.x + view.width; x += grid) pen.line(x, sheet.y, x, sheet.y + view.height, 0.15, 0.75);
    for (let y = Math.ceil(sheet.y / grid) * grid; y < sheet.y + view.height; y += grid) pen.line(sheet.x, y, sheet.x + view.width, y, 0.15, 0.75);
    const [right, bottom] = [sheet.x + view.width, sheet.y + view.height];
    if (sheet.column < columns - 1) pen.line(right - OVERLAP, sheet.y, right - OVERLAP, bottom, 0.2, 0.5, '2 2');
    if (sheet.row < rows - 1) pen.line(sheet.x, bottom - OVERLAP, right, bottom - OVERLAP, 0.2, 0.5, '2 2');
    const frame = new Pen();
    const foot = page[1] - MARGIN;
    const bar = layout.units === 'in' ? 101.6 : 100;
    frame.line(MARGIN, foot - 1, MARGIN + bar, foot - 1, 0.5);
    for (const x of [MARGIN, MARGIN + bar]) frame.line(x, foot - 3, x, foot + 1, 0.5);
    frame.text(MARGIN + bar + 3, foot, 3, `This line must measure ${lengthText(bar, layout.units)}. If not, print at 100% / actual size.`);
    frame.text(MARGIN, foot - 4.2, 3, `${name}   row ${sheet.row + 1} of ${rows}, column ${sheet.column + 1} of ${columns}   sheet ${sheets.indexOf(sheet) + 1} of ${sheets.length}`);
    const content = [
      `${n(PT)} 0 0 ${n(-PT)} 0 ${n(page[1] * PT)} cm`,
      `q ${n(MARGIN)} ${n(MARGIN)} ${n(view.width)} ${n(view.height)} re W n`,
      `1 0 0 1 ${n(MARGIN - sheet.x)} ${n(MARGIN - sheet.y)} cm`,
      ...pen.ops, '/D Do', 'Q', ...frame.ops,
    ].join('\n');
    const body = add(stream('', content));
    kids.push(add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page[0] * PT)} ${n(page[1] * PT)}] /Contents ${body} 0 R ` +
        `/Resources << /Font << /F ${font} 0 R >> /XObject << /D ${drawing} 0 R >> >> >>`,
    ));
  }
  objects[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`;
  let out = '%PDF-1.6\n';
  const offsets = objects.map((body, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return `${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

;if (globalThis.pageFiles) pageFiles.seen["board.js"] = "c4090ae";
