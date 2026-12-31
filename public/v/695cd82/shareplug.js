// SPDX-License-Identifier: GPL-3.0-or-later
// Takes a connector from the editor to the form that shares it as a factory connector (connectors.html).
const PLACE = 'factory-connector';

// `c`: a connector as the panel has it, with the wires on each pin.
export function shareConnector(c) {
  const pins = c.pins.map((p) => ({ label: p.label, circuit: p.circuitText || p.wires[0]?.name || '', base: p.wires[0]?.base || '', stripe: p.wires[0]?.stripe || '', size: '', notes: (p.notes || '').split('\n')[0] }));
  try {
    localStorage.setItem(PLACE, JSON.stringify({ name: c.label, code: c.factoryCode || '', part: c.partNumber || '', manufacturer: c.manufacturer || '', gender: c.gender, face: c.face || null, pins }));
  } catch {
    // The form opens empty then.
  }
  window.open('connectors.html?add', '_blank');
}
export function sharedConnector() {
  try {
    const c = JSON.parse(localStorage.getItem(PLACE));
    localStorage.removeItem(PLACE);
    return c;
  } catch {
    return null;
  }
}
