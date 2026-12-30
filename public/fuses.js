// SPDX-License-Identifier: GPL-3.0-or-later
// Compares fuses and loads the user enters with published tables. Warnings only: finding
// nothing does not mean a circuit is safe.

export const SOURCES = {
  faa: 'FAA AC 43.13-1B, chapter 11, tables 11-3 and 11-9',
  fuse: 'Littelfuse Fuseology Selection Guide',
};
// size (AWG): [largest fuse, table 11-3 (A); continuous current of 105 C wire in a hot, full
// bundle, table 11-9 (A); conductor area, table 11-9 (circular mils)]
const TABLE = new Map([
  [22, [5, 3, 755]], [20, [5, 4, 1216]], [18, [10, 6, 1900]], [16, [10, 7, 2426]], [14, [15, 10, 3831]],
  [12, [20, 13, 5874]], [10, [30, 17, 9354]], [8, [50, 38, 16983]], [6, [70, 50, 26818]], [4, [70, 68, 42615]],
  [2, [100, 95, 66500]], [1, [150, 113, 81700]], [0, [150, 128, 104500]],
]);
const CIRCULAR_MILS_PER_MM2 = 1973.525;
const FUSE_LOAD = 0.75; // continuous share of a fuse's rating at 25 C

// The table's size for a wire: its own, else the next thinner one. null: thinner than the table.
export function tableSize(gauge) {
  if (!gauge || !(gauge.value >= 0)) return null;
  const sizes = [...TABLE.keys()]; // thin to thick
  const fits = gauge.system === 'awg'
    ? sizes.filter((size) => size >= gauge.value)
    : sizes.filter((size) => TABLE.get(size)[2] <= gauge.value * CIRCULAR_MILS_PER_MM2);
  return fits.length ? fits[fits.length - 1] : null;
}

// Wires joined at splices, or sharing a pin, are one circuit behind one fuse. Eyelets and
// flying leads do not join: a ground stud would tie the whole car together.
export function circuitsOf(wires) {
  const parent = new Map(wires.map((w) => [w.id, w.id]));
  const root = (id) => {
    while (parent.get(id) !== id) id = parent.get(id);
    return id;
  };
  const first = new Map();
  for (const wire of wires) {
    for (const end of wire.ends) {
      if (!/^(pin|splice) /.test(end)) continue;
      if (first.has(end)) parent.set(root(wire.id), root(first.get(end)));
      else first.set(end, wire.id);
    }
  }
  const groups = new Map();
  for (const wire of wires) {
    const id = root(wire.id);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(wire);
  }
  return [...groups.values()];
}

const amps = (value) => `${Number(value.toFixed(2))} A`;

// What stands out about one circuit. `fuse` and the loads (`loads[wire.id]`) are amps, or 0.
export function checkCircuit(wires, fuse, loads) {
  const found = [];
  const loaded = wires.filter((w) => loads[w.id] > 0);
  if (loaded.length && !fuse) found.push('No fuse entered for this circuit.');
  for (const wire of wires) {
    const load = loads[wire.id] || 0;
    if (!fuse && !load) continue;
    const name = wire.circuitId || wire.name || 'A wire';
    const size = wire.size ? tableSize(wire.gauge) : null; // no size: stored as 0, which is also a real size
    if (size === null) {
      found.push(`${name}: ${wire.size || 'no size set'}, ${wire.size ? 'thinner than the table covers' : 'so it cannot be compared'}.`);
      continue;
    }
    const [most, continuous] = TABLE.get(size);
    const as = wire.size === `${size} AWG` ? wire.size : `${wire.size} (compared as ${size} AWG)`;
    if (fuse > most) found.push(`${name}: a ${amps(fuse)} fuse is bigger than the ${amps(most)} the table lists for ${as}. The wire could overheat before the fuse blows.`);
    if (load > continuous) found.push(`${name}: ${amps(load)} is over the table's ${amps(continuous)} for ${as} in a hot, full bundle.`);
    if (fuse && load > fuse) found.push(`${name}: ${amps(load)} is more than the ${amps(fuse)} fuse.`);
    else if (fuse && load > fuse * FUSE_LOAD) found.push(`${name}: ${amps(load)} is over 75% of the ${amps(fuse)} fuse, which may blow in normal use.`);
  }
  return found;
}

;if (globalThis.pageFiles) pageFiles.seen["fuses.js"] = "539a8ba";
