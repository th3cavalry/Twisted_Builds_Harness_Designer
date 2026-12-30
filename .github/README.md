# Loomwerks

Wiring harness design in your browser. Lay it out like it sits in the car, and get cut lengths and a parts list.

**[Open Loomwerks](https://harness.project2.build)** &middot; [What's new](https://harness.project2.build/changelog.html) &middot; part of [project2.build](https://project2.build)

> **Built on the engine of [Twisted Builds Harness Designer](https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer)
> by [Twisted Builds LLC](https://github.com/twisted-builds-llc).** The file format, the wire and bundle calculations, the
> bill of materials, the printing and the schematic editor are their work. We build our own screens and a
> community library on top. We are independent: Twisted Builds LLC does not run, support or endorse Loomwerks.

## Which one do you want?

| | [Twisted Builds Harness Designer](https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer/releases) | Loomwerks |
|---|---|---|
| Made by | Twisted Builds LLC | Us, on their engine |
| Runs on | Windows, macOS, Linux | A web browser, nothing to install |
| Internet | Never used | Needed to load it and for online features |
| Your designs | Files on your computer | Files you download, or saved online if you sign in |
| Harness files (`.tbh`) | Same format | Same format, opens in either |

## What is ours

- **Schematic view** with real wire colors, wiring by dragging from pin to pin, and one-press Tidy up.
- **Voltage drop and concentric twist plans,** and extra checks in the problem list.
- **Layout view** with real wire colors and sleeving, for mouse, trackpad and touch.
- **Properties, pin table, parts and cut list,** with a cutting mode for the bench.
- **Cables in one press:** CAN pairs, shielded pairs and plain twisted cables.
- **Save online:** optional sign-in, with designs private unless you share them.
- **Shared designs:** publish a harness, or fork someone else's with credit to them.
- **Factory harnesses:** reviewed templates of harnesses as the factory built them, with "Matches my
  car" and "Found an error" votes and comments down to the pin.
- **Find a connector** by part number, make, model, chassis or engine.
- **Bench view** for phones: pins, wire colors, a depinning checklist, wire labels, a fuse check and a
  full-size printout to build on.
- **Import** pin tables and whole wire lists from Excel, Word, CSV, PDF, pictures and WireViz.

Pinouts here come from other users. Check them against your own car before you cut or power anything.

## How the two projects fit together

- `main` is a copy of the original, with nothing of ours in it.
- `web` is Loomwerks: the original plus our work. New versions of the original are merged into it.
- `site` holds the published files, generated from `web`.
- Our additions live mostly in [`web/`](../web), [`server/`](../server) and `src/app/ui/Web*`, so the
  original's code stays recognizable. [Their README](../README.md) describes the engine and the schematic editor.

**Reporting a problem:** if it also happens in their desktop app, tell
[Twisted Builds](https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer/issues).
If it only happens here, it is ours: please do not send it to them.

## Building

[docs/web-build.md](../docs/web-build.md) covers the web build, the server and the database.
Tests: `node server/test.mjs`, `node web/test.mjs`, and the original's `ctest` suite.

## License and credits

GPL-3.0-or-later, the same as the original; see [LICENSE](../LICENSE).

- The engine, from Twisted Builds Harness Designer: Twisted Builds LLC and its contributors
- Loomwerks: [th3cavalry](https://github.com/th3cavalry)
- [Qt](https://www.qt.io) 6.8.3, [miniz](https://github.com/richgel999/miniz) and
  [PDF.js](https://github.com/mozilla/pdf.js), [js-yaml](https://github.com/nodeca/js-yaml)
