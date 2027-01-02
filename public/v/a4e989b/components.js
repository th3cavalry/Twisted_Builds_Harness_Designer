// SPDX-License-Identifier: GPL-3.0-or-later
// Relays and fuses: connectors that say what they are in `component` (src/core/model/Components.h).

// Every blade size shares these colors (ISO 8820-3) up to 40 A. Larger kinds have colors of their own.
const COLORS = { 1: '#2b2b2b', 2: '#8b9096', 3: '#7d4fa0', 4: '#e58fb0', 5: '#c69c6d', 7.5: '#7a4a2b', 10: '#d0312d', 15: '#2f7fd0', 20: '#f2cf1d', 25: '#e9eef1', 30: '#2f9e55', 35: '#1c8c86', 40: '#ef8a1f' };
export const SIZES = ['Micro2', 'Mini', 'Low-profile mini', 'ATO / ATC', 'Maxi', 'JCASE', 'MIDI', 'MEGA', 'Glass', 'Breaker'];
const BLADES = new Set(['', 'Micro2', 'Mini', 'Low-profile mini', 'ATO / ATC']);
export const AMPS = [1, 2, 3, 4, 5, 7.5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 70, 80, 100, 125, 150, 175, 200, 250, 300];
export const ampsText = (amps) => (amps > 0 ? `${Number(amps)} A` : '');
export const fuseColor = ({ amps, size = '' }) => (BLADES.has(size) && COLORS[amps]) || null;
// What was typed as amps: "15", "7,5 A". Null if it is not that.
export function readAmps(text) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(?:a|amps?)?\s*$/i.exec(text);
  const amps = m ? Number(m[1].replace(',', '.')) : 0;
  return amps > 0 && amps <= 1000 ? amps : null;
}
// What each pin is for, where nothing else is written on it. Jobs are numbered as in Components.h.
const PINS = { fuse: ['Power in', 'Power out'], relay: ['Coil ground', 'Coil +', 'Power in', 'Power out', 'Power when off'] };
export const pinHint = (component, job) => PINS[component.type]?.[job] || '';
export function pinJobs({ component, pins }) {
  const names = ['85', '86', '30', '87', '87a'].slice(0, pins.length);
  const jobs = pins.map((p) => names.indexOf(p.label.trim().toLowerCase()));
  return component.type === 'relay' && new Set(jobs).size === names.length && !jobs.includes(-1) ? jobs : pins.map((_, i) => i);
}
export const componentText = (c) => {
  const { type, amps, size } = c.component || {};
  return type === 'fuse' ? ['Fuse', size, ampsText(amps)].filter(Boolean).join(', ') : type === 'relay' ? ['Relay', `${c.pins.length}-pin`, ampsText(amps)].filter(Boolean).join(', ') : '';
};
