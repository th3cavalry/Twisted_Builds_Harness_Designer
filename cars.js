// SPDX-License-Identifier: GPL-3.0-or-later
// What factory connectors are sorted by, and what may be said about one. The page (connectors.js) and the server
// (server/factory.js) both go by this.

export const DRIVES = ['FWD', 'RWD', 'AWD', '4x4'];
export const TRANSMISSIONS = ['Automatic', 'Manual', 'DCT', 'CVT'];
export const KNOWN = { measured: 'Read off the vehicle itself', manual: 'Looked up in a manual or diagram' };
export const FIRST_YEAR = 1950;
export const lastYear = () => new Date().getFullYear() + 2;

export const MAKES = ['Acura', 'Alfa Romeo', 'Aston Martin', 'Audi', 'Bentley', 'BMW', 'Buick', 'Cadillac', 'Chevrolet', 'Chrysler', 'Citroen', 'Cummins', 'Dacia', 'Daewoo', 'Daihatsu', 'Dodge',
  'Ferrari', 'Fiat', 'Ford', 'Freightliner', 'Genesis', 'GMC', 'Harley-Davidson', 'Holden', 'Honda', 'Hummer', 'Hyundai', 'Infiniti', 'International', 'Isuzu', 'Jaguar', 'Jeep', 'Kawasaki', 'Kenworth', 'Kia',
  'Lamborghini', 'Land Rover', 'Lexus', 'Lincoln', 'Lotus', 'Mack', 'Maserati', 'Mazda', 'Mercedes-Benz', 'Mercury', 'Mini', 'Mitsubishi', 'Nissan', 'Oldsmobile', 'Opel', 'Peterbilt', 'Peugeot', 'Plymouth',
  'Pontiac', 'Porsche', 'Ram', 'Renault', 'Rivian', 'Saab', 'Saturn', 'Scion', 'Seat', 'Skoda', 'Smart', 'Subaru', 'Suzuki', 'Tesla', 'Toyota', 'Vauxhall', 'Volkswagen', 'Volvo', 'Yamaha'];
const ALSO = { chevy: 'Chevrolet', vw: 'Volkswagen', mercedes: 'Mercedes-Benz', benz: 'Mercedes-Benz', merc: 'Mercedes-Benz', landrover: 'Land Rover', alfa: 'Alfa Romeo', harley: 'Harley-Davidson', citroën: 'Citroen', škoda: 'Skoda' };
const bare = (s) => s.toLowerCase().replace(/[\s.-]/g, '');
const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// One spelling for each make, so that Chevy and Chevrolet are one place to look.
export const makeName = (typed) => MAKES.find((m) => bare(m) === bare(tidy(typed))) || (Object.hasOwn(ALSO, bare(tidy(typed))) && ALSO[bare(tidy(typed))]) || tidy(typed);

// Plugs that can fire an airbag or carry a deadly voltage.
export const isSafety = (...texts) => /air ?bag|\bsrs\b|squib|pre ?-?tension|seat ?belt|\bacsm\b|inflator|high ?-?voltage|\bhv\b|traction battery|inverter/i.test(texts.join(' '));
export const SAFETY = 'This plug belongs to airbags, seat belts or high voltage. Do not probe, cut or connect it on this information. A meter alone can fire an airbag. Follow the maker\'s own procedure, or leave it to someone trained for it.';

const years = (f) => (f.from === f.to ? String(f.from) : `${f.from} to ${f.to}`);
export const fitText = (f) => [`${years(f)} ${f.make} ${f.model}`, f.engine, f.trans, f.drive, f.market].filter(Boolean).join(', ');

// What a connector says, tidied up and checked: { connector } or { error }. Only facts go in: there is no place for a
// picture or a page, and what is written is kept short.
export function checkedConnector(body) {
  const no = (error) => ({ error });
  if (!body || typeof body !== 'object') return no('That is not a connector.');
  const say = (v, max) => tidy(typeof v === 'string' ? v : '').slice(0, max);
  const c = {
    name: say(body.name, 80), code: say(body.code, 40), part: say(body.part, 60), manufacturer: say(body.manufacturer, 60),
    gender: ['male', 'female'].includes(body.gender) ? body.gender : 'none', notes: say(body.notes, 300), known: body.known, source: say(body.source, 200), face: null, pins: [], fits: [],
  };
  if (!c.name) return no('Say what it plugs into, such as "Left headlight".');
  if (!Object.hasOwn(KNOWN, c.known)) return no('Say how you know the pins.');
  if (!c.source) return no('Say where it is from, such as "my own car" or the name of the manual.');
  if (!Array.isArray(body.fits) || !body.fits.length) return no('Add at least one vehicle it is on.');
  if (body.fits.length > 40) return no('A connector can list up to 40 vehicles.');
  for (const f of body.fits) {
    const fit = { make: makeName(say(f?.make, 40)), model: say(f?.model, 60), from: Number(f?.from), to: Number(f?.to || f?.from), engine: say(f?.engine, 40), trans: say(f?.trans, 40), drive: DRIVES.includes(f?.drive) ? f.drive : '', market: say(f?.market, 30) };
    if (!fit.make || !fit.model) return no('Each vehicle needs a make and a model.');
    if (![fit.from, fit.to].every((y) => Number.isInteger(y) && y >= FIRST_YEAR && y <= lastYear())) return no(`${fit.make} ${fit.model}: give the years as four digits.`);
    if (fit.to < fit.from) return no(`${fit.make} ${fit.model}: the last year is before the first.`);
    c.fits.push(fit);
  }
  if (!Array.isArray(body.pins) || !body.pins.length) return no('It needs at least one pin.');
  if (body.pins.length > 300) return no('A connector can have up to 300 pins here.');
  const seen = new Set();
  for (const p of body.pins) {
    const pin = { label: say(p?.label, 10), circuit: say(p?.circuit, 80), base: say(p?.base, 20), stripe: say(p?.stripe, 20), size: say(p?.size, 20), notes: say(p?.notes, 120) };
    if (!pin.label || seen.has(pin.label)) return no(pin.label ? `Pin ${pin.label} is there twice.` : 'Each pin needs its number.');
    seen.add(pin.label);
    c.pins.push(pin);
  }
  if (!c.pins.some((p) => p.circuit || p.base)) return no('Say what the pins do, or their wire colors.');
  const { face } = body;
  if (face && typeof face.rows === 'string' && face.rows.length < 3000) c.face = { rows: face.rows, side: face.side === 'mating' ? 'mating' : 'wire', latch: say(face.latch, 10) };
  // A VIN leads to a person.
  if (/\b(?=[A-HJ-NPR-Z\d]*\d)(?=[A-HJ-NPR-Z\d]*[A-Z])[A-HJ-NPR-Z\d]{17}\b/.test(JSON.stringify({ ...c, face: null }))) return no('That has a VIN in it. Leave it out: it can lead to the owner.');
  c.safety = isSafety(c.name, c.notes, c.code, ...c.pins.map((p) => p.circuit)) || body.safety === true;
  return { connector: c };
}
// What differs between two, in words.
export function differences(was, now) {
  const out = [];
  for (const [key, name] of [['name', 'Name'], ['code', 'Factory code'], ['part', 'Part number'], ['manufacturer', 'Connector maker'], ['gender', 'Gender'], ['notes', 'Notes']])
    if ((was[key] || '') !== (now[key] || '')) out.push(`${name}: "${was[key] || 'nothing'}" becomes "${now[key] || 'nothing'}".`);
  const look = (p) => [p.circuit || 'nothing', [p.base, p.stripe].filter(Boolean).join('/'), p.size, p.notes].filter(Boolean).join(', ');
  const old = new Map(was.pins.map((p) => [p.label, p]));
  for (const p of now.pins) {
    if (!old.has(p.label)) out.push(`New pin ${p.label}: ${look(p)}.`);
    else if (look(old.get(p.label)) !== look(p)) out.push(`Pin ${p.label}: "${look(old.get(p.label))}" becomes "${look(p)}".`);
    old.delete(p.label);
  }
  for (const label of old.keys()) out.push(`Pin ${label} is gone.`);
  const [before, after] = [was, now].map((c) => new Set(c.fits.map(fitText)));
  for (const f of after) if (!before.has(f)) out.push(`Also on: ${f}.`);
  for (const f of before) if (!after.has(f)) out.push(`No longer on: ${f}.`);
  if (JSON.stringify(was.face || null) !== JSON.stringify(now.face || null)) out.push('The picture of its pins.');
  return out;
}
