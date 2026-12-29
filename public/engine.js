// SPDX-License-Identifier: GPL-3.0-or-later
// Talking to the harness engine (src/app/ui/WebData.cpp). While one of the app's own windows is open
// it cannot answer: reads then give null and changes say so.
import { confirmBox, say } from './kit.js';

export function makeEngine(app) {
  const read = (call) => {
    const text = call();
    return typeof text === 'string' ? JSON.parse(text) : null;
  };
  const engine = {
    app,
    selection: () => read(() => app.tbhSelection()),
    parts: () => read(() => app.tbhParts()),
    choices: (request) => read(() => app.tbhChoices(JSON.stringify(request))) || [],
    // True once done. Asks first where wires would be deleted.
    async change(change) {
      const reply = read(() => app.tbhEdit(JSON.stringify(change)));
      if (!reply) say('Close the window that is open in the editor first.', true);
      else if (reply.error) say(reply.error, true);
      else if (reply.ask) return (await confirmBox(reply.ask, 'Delete')) && engine.change({ ...change, sure: true });
      else return true;
      return false;
    },
  };
  return engine;
}

;if (globalThis.pageFiles) pageFiles.seen["engine.js"] = "b7dd33c";
