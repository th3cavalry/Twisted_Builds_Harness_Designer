// SPDX-License-Identifier: GPL-3.0-or-later
// The full-size board on screen: drag a branch to turn it, then save PDFs at 1:1.
import { boardPdf, crossings, lengthText, placeBoard, sheetsFor, straightTrunk, turnBranch } from './board.js';

const SVG = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);
const svg = (tag, attributes, text) => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text) node.textContent = text;
  return node;
};

// `saved` is { angles, turn } or empty; `keep` is called with it after each change.
export function showBoard(layout, name, saved, keep, download) {
  let { angles = {}, turn = 0 } = saved || {};
  let board;
  let box = null; // the part shown: [x, y, width, height]; null = all of it
  const view = $('board');

  const paper = () => {
    const choice = $('paper').value;
    return /^\d/.test(choice) ? { roll: Number(choice) } : { sheet: choice };
  };

  function draw() {
    board = placeBoard(layout, angles, turn);
    const at = new Map(board.nodes.map((n) => [n.id, n]));
    const pad = Math.max(board.size.width, board.size.height, 100) * 0.08;
    const all = [-pad, -pad, board.size.width + 3 * pad, board.size.height + 2 * pad];
    const shown = box || all;
    view.setAttribute('viewBox', shown.join(' '));
    const unit = Math.max(shown[2], shown[3]) / 100;
    const parts = [];
    for (const s of board.segments) {
      const [a, b] = [at.get(s.from), at.get(s.to)];
      parts.push(svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: 'currentColor', 'stroke-width': unit * 0.35 }));
      // A wide unseen line, easy to grab with a finger.
      const grab = svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: 'transparent', 'stroke-width': unit * 5, 'stroke-linecap': 'round', class: 'grab' });
      grab.dataset.id = s.id;
      parts.push(grab);
    }
    for (const node of board.nodes) {
      parts.push(svg('circle', { cx: node.x, cy: node.y, r: unit * (node.type === 'branch' ? 0.4 : 0.8), fill: node.type === 'connector' ? '#1a5fb4' : 'currentColor' }));
      if (node.label) parts.push(svg('text', { x: node.x + unit, y: node.y - unit, 'font-size': unit * 2, fill: 'currentColor' }, node.label));
    }
    view.replaceChildren(...parts);
    tell();
  }

  function tell() {
    const crossed = crossings(board);
    const lines = [`Harness: ${lengthText(board.size.width, layout.units)} by ${lengthText(board.size.height, layout.units)}.`];
    const { sheets, page } = sheetsFor(board, paper());
    lines.push(paper().roll
      ? `Roll: ${sheets.length} strip${sheets.length === 1 ? '' : 's'}, each ${lengthText(page[0], layout.units)} long.`
      : `${sheets.length} sheet${sheets.length === 1 ? '' : 's'} to tape together.`);
    if (crossed) lines.push(`${crossed} place${crossed === 1 ? '' : 's'} where branches cross. Drag a branch to swing it clear.`);
    if (board.missing.length) lines.push(`${board.missing.length} segment${board.missing.length === 1 ? ' has' : 's have'} no length and cannot be drawn to size. Enter lengths in the designer first.`);
    if (board.loops.length) lines.push(`Left out: ${board.loops.length} segment${board.loops.length === 1 ? '' : 's'} closing a loop (${board.loops.map((s) => lengthText(s.lengthMm, layout.units)).join(', ')}).`);
    if (board.pieces > 1) lines.push(`${board.pieces} separate pieces, drawn one below the other.`);
    $('board-status').textContent = lines.join('\n');
    $('board-pdf').disabled = !sheets.length || board.missing.length === layout.segments.length;
  }

  const boxNow = () => view.getAttribute('viewBox').split(' ').map(Number);
  const pointAt = (event) => new DOMPoint(event.clientX, event.clientY).matrixTransform(view.getScreenCTM().inverse());
  function zoom(by) {
    const [x, y, width, height] = boxNow();
    box = [x + (width * (1 - by)) / 2, y + (height * (1 - by)) / 2, width * by, height * by];
    draw();
  }
  $('zoom-in').onclick = () => zoom(0.6);
  $('zoom-out').onclick = () => zoom(1 / 0.6);
  $('zoom-all').onclick = () => {
    box = null;
    draw();
  };

  let dragging = null; // a segment id, or the point of the drawing a pan holds on to
  view.onpointerdown = (event) => {
    event.preventDefault();
    dragging = event.target.dataset?.id || pointAt(event);
    view.setPointerCapture(event.pointerId);
  };
  view.onpointermove = (event) => {
    if (!dragging) return;
    const point = pointAt(event);
    const [x, y, width, height] = boxNow();
    if (typeof dragging !== 'string') {
      box = [x + dragging.x - point.x, y + dragging.y - point.y, width, height];
      view.setAttribute('viewBox', box.join(' '));
      return;
    }
    const segment = board.segments.find((s) => s.id === dragging);
    const from = board.nodes.find((n) => n.id === segment.from);
    const pointed = Math.atan2(point.y - from.y, point.x - from.x);
    const step = Math.PI / 36; // 5 degrees
    const next = turnBranch(board, dragging, Math.round(pointed / step) * step - turn);
    if (Math.abs(next[dragging] - segment.angle) < 1e-9) return;
    angles = next;
    draw();
    // Keep the branch point where it was on the screen.
    const now = board.nodes.find((n) => n.id === segment.from);
    box = [x + now.x - from.x, y + now.y - from.y, width, height];
    draw();
  };
  view.onpointerup = view.onpointercancel = () => {
    if (typeof dragging === 'string') keep({ angles, turn });
    dragging = null;
  };

  $('trunk').onclick = () => {
    angles = straightTrunk(layout);
    turn = 0;
    box = null;
    draw();
    keep({ angles, turn });
  };
  $('as-drawn').onclick = () => {
    angles = {};
    turn = 0;
    box = null;
    draw();
    keep(null);
  };
  $('turn').onclick = () => {
    turn = (turn + Math.PI / 2) % (2 * Math.PI);
    box = null;
    draw();
    keep({ angles, turn });
  };
  $('paper').onchange = tell;
  $('board-pdf').onclick = () => {
    try {
      const bytes = Uint8Array.from(boardPdf(board, layout, paper(), name), (c) => c.charCodeAt(0));
      download(`${name}-full-size.pdf`, bytes, 'application/pdf');
    } catch (e) {
      $('board-status').textContent = e.message;
    }
  };
  draw();
}

;if (globalThis.pageFiles) pageFiles.seen["boardview.js"] = "b7dd33c";
