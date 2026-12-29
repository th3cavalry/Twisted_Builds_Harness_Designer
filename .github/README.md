# Harness Designer (web app)

Design wiring harnesses in your browser, share them, and fork other people's.

**[Open the app](https://harness-designer-web.th3-cavalry.workers.dev)** &middot;
[What's new](https://harness-designer-web.th3-cavalry.workers.dev/changelog.html)

> **Built on [Twisted Builds Harness Designer](https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer)
> by [Twisted Builds LLC](https://github.com/twisted-builds-llc).** The harness designer itself, its
> schematic and layout editors, wire and bundle calculations, bill of materials and printing, is their
> work. This is an unofficial fork that runs it in a browser and adds a community library around it.
> Twisted Builds LLC does not run or support it.

## Which one do you want?

| | [Original desktop app](https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer/releases) | This web app |
|---|---|---|
| Made by | Twisted Builds LLC | The original, plus the additions below |
| Runs on | Windows, macOS, Linux | A web browser, nothing to install |
| Internet | Never used | Needed to load the app and for online features |
| Your designs | Files on your computer | Files you download, or saved online if you sign in |
| Harness files (`.tbh`) | Same format | Same format, opens in either |

## What this fork adds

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
- `web` is the original plus our additions. New versions of the original are merged into it.
- `site` holds the published files, generated from `web`.
- Our additions live mostly in [`web/`](../web), [`server/`](../server) and `src/app/ui/Web*`, so the
  original's code stays recognizable. [Their README](../README.md) is the manual for the designer.

**Reporting a problem:** if it also happens in the desktop app, tell
[Twisted Builds](https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer/issues).
If it only happens here, it is ours: please do not send it to them.

## Building

[docs/web-build.md](../docs/web-build.md) covers the web build, the server and the database.
Tests: `node server/test.mjs`, `node web/test.mjs`, and the original's `ctest` suite.

## License and credits

GPL-3.0-or-later, the same as the original; see [LICENSE](../LICENSE).

- Harness Designer: Twisted Builds LLC and its contributors
- Web version and additions: [th3cavalry](https://github.com/th3cavalry)
- [Qt](https://www.qt.io) 6.8.3, [miniz](https://github.com/richgel999/miniz) and
  [PDF.js](https://github.com/mozilla/pdf.js), [js-yaml](https://github.com/nodeca/js-yaml)
