// SPDX-License-Identifier: GPL-3.0-or-later
// Talking to the harness engine (src/app/ui/WebData.cpp). While one of the app's own windows is open
// it cannot answer: reads then give null and changes say so.
import { confirmBox, say } from './kit.js';

// While one of the app's own menus or windows is open it cannot answer. A menu is closed for the person.
export async function ready(app) {
  app.tbhDismiss();
  for (let i = 0; i < 12; i++) {
    if (app.tbhReady() === true) return;
    await new Promise((done) => setTimeout(done, 80));
  }
  throw new Error('Close the window that is open in the editor first, then try again.');
}

export function makeEngine(app) {
  const read = (call) => {
    const text = call();
    return typeof text === 'string' ? JSON.parse(text) : null;
  };
  const engine = {
    app,
    selection: () => read(() => app.tbhSelection()),
    schematic: () => read(() => app.tbhSchematic()),
    layout: () => read(() => app.tbhLayout()),
    parts: () => read(() => app.tbhParts()),
    // The wires, plugs and pins, for the spreadsheet.
    table: () => read(() => app.tbhTable()),
    // The bill of materials of another .tbh file, or { error }.
    partsOf: (bytes) => read(() => app.tbhPartsOf(bytes)),
    choices: (request) => read(() => app.tbhChoices(JSON.stringify(request))) || [],
    // True once done. Asks first where wires would be deleted.
    change: async (change) => !!(await engine.ask(change)),
    // Without waiting or messages: for every step of a drag.
    now: (change) => read(() => app.tbhEdit(JSON.stringify(change))),
    // The engine's answer, or null if it did not work.
    async ask(change) {
      const reply = read(() => app.tbhEdit(JSON.stringify(change)));
      if (!reply) say('Close the window that is open in the editor first.', true);
      else if (reply.error) say(reply.error, true);
      else if (reply.ask) return (await confirmBox(reply.ask, 'Delete')) ? engine.ask({ ...change, sure: true }) : null;
      else return reply;
      return null;
    },
  };
  return engine;
}
