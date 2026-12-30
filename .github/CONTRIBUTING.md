# Helping with Loomwerks

The most useful thing you can add is a harness you know is right.

- **A factory harness:** draw it as the factory built it, then choose Submit as factory under My projects. Say how you checked it: on the car, or from the maker's own diagram. Do not upload copies of the maker's documents.
- **A wrong pin:** vote "Found an error" on the harness and name the connector and pin in a comment.
- **A problem in the app:** [open an issue](https://github.com/th3cavalry/Twisted_Builds_Harness_Designer/issues/new/choose).

## Code

[Building and publishing](../docs/web-build.md) explains how to build it. Send pull requests to the `loomwerks` branch, never to `main`, which is a copy of the original.

- Our own code goes in `web/`, `server/` and `src/app/ui/Web*`. Changes to the engine belong in [the original](https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer), so both apps get them.
- A change someone can see goes in `web/CHANGELOG.md`.
- Run `node web/test.mjs`, `node server/test.mjs`, `node server/ai.test.mjs` and `ctest` first.

Contributions are licensed GPL-3.0-or-later.
