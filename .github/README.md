<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../docs/images/banner-dark.png">
  <img src="../docs/images/banner-light.png" alt="Loomwerks: wiring harness design in your browser">
</picture>

# Loomwerks

Draw a wiring harness in your browser, lay it out like it sits in the car, and get cut lengths and a parts list. Free, with nothing to install. Part of [project2.build](https://project2.build).

**[Open Loomwerks](https://loomwerks.project2.build)** | [What's new](https://loomwerks.project2.build/changelog.html) | [Report a problem](https://github.com/th3cavalry/loomwerks/issues)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../docs/images/schematic-dark.png">
  <img src="../docs/images/schematic-light.png" alt="The Schematic view, with wires drawn in their real colors">
</picture>

## What it does

**Design**

- **Schematic:** drag from pin to pin to run a wire, in its real colors. Tidy up sorts a messy sheet in one press.
- **Layout:** braid, loom and heat shrink look like themselves. Pick a wire to see its path through the sleeving.
- **CAN pairs and shielded cables** in one press, drawn twisted.
- **Checks:** voltage drop, swapped wires, repeated pin numbers and terminals that do not fit.

**Build**

- **Cut list and parts list,** with a cutting mode in large type for the bench.
- **Concentric twist plans:** layers, winding direction and fillers for a motorsport-style bundle.
- **Bench view for phones:** pins, a depinning checklist, wire labels, a fuse check and a full-size printout to build on.

**Share**

- **Modules,** kept like repositories: engines, gearboxes, ECUs, power boxes and whole harnesses. Each is public or private, and marked stock or modified. Fork one, see when the original changes, and suggest a fix.
- **Find a connector** by part number, make, model, chassis or engine.
- **Import** from Excel, Word, CSV, PDF, pictures and WireViz.
- **Sign-in is optional.** Your designs stay in your browser unless you save them online, and stay private unless you make a public module.

Pinouts come from other users, and the electrical figures are guides. Check them against your own car before you cut or power anything.

![The Layout view](../docs/images/layout.png)

## Built on Twisted Builds Harness Designer

The engine under Loomwerks is [Twisted Builds Harness Designer](https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer) by [Twisted Builds LLC](https://github.com/twisted-builds-llc), a free desktop app for Windows, macOS and Linux. The harness file format, the length and bundle calculations, the bill of materials and the PDF printing are their work. The screens, the online library, the bench tools and the extra checks are ours.

- **Want a desktop app that never goes online?** [Get theirs](https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer/releases). Harness files (`.tbh`) open in both.
- **Found a problem?** If it also happens in their app, tell them. If it only happens here, it is ours.
- We are independent: Twisted Builds LLC does not run, support or endorse Loomwerks.

Their [README](../docs/original/README.md) and [changelog](../docs/original/CHANGELOG.md) are kept with ours.

## Working on it

| Where | What |
|---|---|
| [`web/`](../web) | Our screens |
| [`server/`](../server) | Sign-in, saved designs and the shared library (Cloudflare Workers and D1) |
| `src/app/ui/Web*` | What joins our screens to the engine |
| [`src/`](../src), everything else | The engine, from the original |

The `loomwerks` branch is the source of the live site, `loomwerks-site` holds the published files, and `main` is an exact copy of the original that new versions are merged from. [Building and publishing](../docs/web-build.md) has the details, and [CONTRIBUTING](CONTRIBUTING.md) says how to help.

## License

[GPL-3.0-or-later](../LICENSE), the same as the original. Loomwerks started on 2026-12-28 as a modified version of Twisted Builds Harness Designer; the history of both is in this repository.

Also inside: [Qt](https://www.qt.io) 6.8.3, [miniz](https://github.com/richgel999/miniz), [PDF.js](https://github.com/mozilla/pdf.js), [js-yaml](https://github.com/nodeca/js-yaml) and the [Barlow](https://github.com/jpt/barlow) typeface.
