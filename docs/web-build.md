# Loomwerks web build notes (engine: Harness Designer 0.1.3, commit 29a4e67)
Tools: Emscripten 3.1.58 and desktop Qt 6.8.3 (conda-forge), qtbase source tag v6.8.3.
The browser changes are on the `web` branch (upload, download, startup).

Qt:
  configure -platform wasm-emscripten -qt-host-path <desktop Qt>
    -device-option QT_EMSCRIPTEN_ASYNCIFY=1 -static -release
    -prefix <install dir> -nomake examples -nomake tests
App (qt-cmake from the install dir):
  -DCMAKE_BUILD_TYPE=MinSizeRel -DBUILD_TESTING=OFF
  -DQT_HOST_PATH=<desktop Qt> -DCMAKE_CXX_FLAGS=-fexceptions
  -DCMAKE_EXE_LINKER_FLAGS="-fexceptions -sASYNCIFY -Oz -sASYNCIFY_STACK_SIZE=1048576"
(With conda's Qt layout, also set QT_HOST_PATH_CMAKE_DIR and Qt6LinguistTools_DIR.)

Then shrink the .wasm (it downloads faster). Cloudflare limits a static file to 25 MiB, so web/stamp.py publishes it
compressed as engine-HASH.wasm.gz (and in pieces, for connections that cut off large files: web/appfile.js), and server/worker.js sends that as engine-HASH.wasm:
  wasm-opt -Oz --strip-debug --strip-producers --enable-bulk-memory --enable-sign-ext
    --enable-mutable-globals --enable-nontrapping-float-to-int in.wasm -o out.wasm

The published folder holds web/static/* (icons, manifests, robots.txt, the picture for shared links), web/*.html, web/*.js, server/tbh.js and
server/prompt.js (all of server/*.js but the tests also goes beside worker.js), web/pinlist.js, changelog.html (written by
`web/make-changelog.py`; add web changes to web/CHANGELOG.md), LICENSE (as LICENSE.txt), qtloader.js,
twisted-harness-designer.js and the shrunk .wasm.

## The page around the app
web/index.html is the home page and web/edit.html the editor. web/shell.js draws the menus, tools and tabs from
what src/app/ui/WebShell.cpp reports, so new ones in the original show up by themselves; it hides the app's own.
A tool the page has no picture for gets a plain square: add one to ICONS in web/shell.js. web/theme.js keeps light or
dark (localStorage `theme`) and must be loaded in <head> before site.css. web/picture.js draws the project pictures.
The published folder also needs example.tbh (example_harness/S10_harness_design.tbh) and fonts/: barlow-latin-400,
-500 and -600-normal.woff2 and barlow-semi-condensed-latin-600-normal.woff2 (npm @fontsource/barlow and
@fontsource/barlow-semi-condensed, SIL OFL, with the LICENSE), and barlow-400.ttf, the 400 file converted with
fontTools for the drawing area.

After copying the files to the published folder run `python3 web/stamp.py FOLDER VERSION`: it puts the scripts and
styles in `v/VERSION/`, which browsers may keep for good, points the pages there, and keeps the folder before it for pages that are
still open. web/load.js, inside each page, tries again when a file does not arrive, as happens for a minute after each publish,
and in the end names the file and notes it in the error log.

## project2.build
web/project2.html is the front page of the whole domain. The same Worker serves both addresses: server/worker.js shows
that page at project2.build and sends every other page there back to it. Static files are handed out before the Worker
runs, so wrangler.jsonc on `loomwerks-site` lists the pages under `run_worker_first`; add new pages to that list.

## Our own screens
The Layout view is the page's too: web/layout.js (camera, pointer, touch, keys, typing) and web/layoutdraw.js (how things
look). It reads tbhLayout() and sends changes whose op starts with "layout." to src/app/ui/WebLayout.cpp, tested by
tst_webdata. The original's view keeps running underneath and is one View menu item away; three of its rules for
splices (LayoutView::placeSpliceOnPoint, joinCutEnds, placeSpliceAlongLoom) are called rather than copied.

The Schematic view works the same way: web/schematic.js and web/schematicdraw.js, tbhSchematic(), ops that start with
"schematic." in src/app/ui/WebSchematic.cpp. That class is a friend of SchematicView and uses the hidden original view
for wire routes, drop targets and moves, so check it first when a new version of the original does not build.
web/floating.js holds the typing box and right-click menu both views share.

src/app/ui/WebChecks.cpp has the voltage drop and our own entries in the problem list. A wire's amps (`loadAmps`) and
the harness's volts (`systemVolts`) are saved as extra fields, which the original keeps but does not show.
web/twist.js plans concentric twists; its numbers are tested in web/test.mjs.

The app's own windows open inside #screen, under our views. shell.js puts #screen on top (class `over`) and hides the
app's main window while one is open.

Properties (web/inspector.js), the pin table (web/pins.js) and Parts (web/parts.js) are drawn by the page. They read
and change the harness through src/app/ui/WebData.cpp, which has no browser code and is tested by tst_webdata: every
change goes through the original's own undo commands, and fields have the names the .tbh format gives them. The app
sends a `tbhchange` event when anything may have changed. Rare settings still open the original panel ("more" links).
After taking in a new version of the original, look for new fields in its panels and add them here.

## Modules
Projects saved online (`designs`) are private. What others can see is a module (server/library.js, tables `modules`, `module_versions`,
`module_files`, `module_connectors`, `suggestions`, `stock`): the JSON lists of a .tbh file plus `ports`, the ends whose wires left when it
was cut out, and the .tbh file itself when it is a whole harness.

- **Public or private, stock or modified:** the owner has to choose both; nothing is filled in. Public ones are listed at once.
- **Forks** keep `fork_of`, the original's name and author, and `fork_revision`, the version they last matched. Behind = the original's
  revision minus that. Version 0 of a fork is the original's data at that version, so it can be compared after the original is gone.
  A fork's stock or modified is worked out by `changed()` in web/blocks.js: plugs, pins, what a pin does, part numbers, wires, colors and
  sizes count; names, notes, capitals, spaces and the drawing do not.
- **Suggest a fix** points at a version of a fork. It can only be taken while the original is at the version it was made for.
- **project2.build** (`users.id` = `project2`) owns the modules in web/modules.js. `stockUp()` puts them in the database and adds a version when
  one is corrected, a few with each request after publishing. Nobody can sign in as it; the moderator answers its suggestions.
- **In the editor** (web/modulesview.js) and in harness files a module is called a block, its older name: items carry `block: {id, name,
  revision, copy, item}`, which the engine keeps as an unknown field. Engine operations: `join`, `takeOut`, `updateBlock` (WebData.cpp).
  web/modulekit.js is shared with the home page and web/module.html.
- `server/blocks.js` and `server/cars.js` are links to the files in web/. The published Worker needs copies of them and of modules.js and faces.js beside it.
- Firmware: a module's data can have `firmware`, a list of what each later version adds to the pins (withFirmware() in web/blocks.js). A copy in a harness says
  which was picked in its `block`. An empty pin that a later version uses says "With firmware X or later: Y" in its notes, and problemsData() in WebData.cpp warns when it has a
  wire. Additions by others wait in the table `ideas` for the module's owner. Those to our own modules survive a change of web/modules.js (keepFirmware()).
- Factory connectors: web/connectors.html and .js, server/factory.js, and web/cars.js with what may be said about one. They go through the Worker for
  link previews: `/connectors` and `/connectors.html` have to be in `run_worker_first`. Safeguards: typed facts only, a limit a day, no VINs, a warning on airbag and high
  voltage plugs, votes, reports and take-downs that count against the person (server/notices.js).
- To moderate, set the Worker variable ADMIN_USER to your `users.id`: you see reports, and can make a module private or take it down.
- server/schema.sql only adds what is missing. Run it on the live database before publishing a change to it. Tests: `node server/test.mjs`.

Import pin list needs `pdf/pdf.min.mjs`, `pdf/pdf.worker.min.mjs` (legacy/build of the npm package
pdfjs-dist 6.5.438, Apache-2.0) and that package's LICENSE as `pdf/LICENSE.txt` in the published
folder. Import a file needs `yaml/js-yaml.mjs` (npm js-yaml 5.6.2, MIT) with its
LICENSE as `yaml/LICENSE.txt` for WireViz files. Page tests: `node web/test.mjs`.

## Taking in a new version of the original
  git fetch https://github.com/twisted-builds-llc/Twisted_Builds_Harness_Designer.git main
  git push origin FETCH_HEAD:main          (keeps `main` an exact copy)
  git switch loomwerks && git merge FETCH_HEAD
Then rebuild, run all the tests and publish. The original's README and changelog live in docs/original/ here, and git
follows their changes there. Do not add a README.md or CHANGELOG.md at the top of the repository: the next merge would
mix the two. Our front page is .github/README.md, which GitHub shows, and our changelog is web/CHANGELOG.md.

web/keepfiles.js keeps the app's data folder in IndexedDB. web/bench.html is the phone page; it reads
.tbh files itself (server/tbh.js) and never loads the app.

## Pins from a picture
web/readpage.js is the screen, server/ai.js the waiting line and its limits, server/prompt.js what the AI is
asked, reader/ the program for the machine that does the reading (reader/README.md). The built-in reader is
closed until the moderator opens it at /readers. TURNSTILE_SITE_KEY and TURNSTILE_SECRET turn on the bot check.
Tests: `node server/ai.test.mjs`, `python3 reader/test_reader.py`.

## Reports and errors

- `web/report.js` puts "Report a problem" in every `[data-report]` element. Its email address is the `EMAIL` constant.
- `server/errors.js` counts errors from pages (`POST /api/errors`) and from the Worker. Quoted text, email addresses and
  ids are taken out of messages first, and no user or IP address is stored. The moderator reads them in `errors.html`.
  Entries go 90 days after they last happened; 500 different ones are kept at most.
- This is the site's own code. The engine and the desktop app still contain no network code.

## Terms, sharing and copyright notices

- `web/terms.html` holds the terms, the copyright steps and the privacy facts. **Change it whenever what the site keeps
  changes.** `web/report.js` links it from every `[data-report]` element.
- "Take down: copyright" (moderator only, on a module's page) makes it private and adds a row to `takedowns`. Its owner sees the reason. The
  same module cannot be public again, and an account with three rows cannot make anything public. Its forks are not touched.
  `errors.html` lists the notices and can take one back. Rows stay when the account is deleted.
- The operator has to register an agent for notices at dmca.copyright.gov and renew it every three years, then put the
  agent's name, address, telephone and email in `web/terms.html`. Not done yet.
- `factoryCode` on a connector is an extra field of ours, which the engine keeps.

- Agreeing: `web/agree.js` asks each signed-in person, `mustAgree` in `server/notices.js` refuses their changes before that,
  and `agreements` holds the version and time. Change `TERMS` (and the date in `web/terms.html`) when the terms change in a
  way that matters, and everyone is asked again.

## The original look

View > Original Twisted Builds look (`setOriginal` in web/shell.js, `localStorage.look`) hides our page parts and calls
`tbhOriginal(on, dark)`. `shellOriginal` in src/app/ui/WebShell.cpp then gives the original window back its menus, docks, toolbars,
fonts and colors, or takes them away again. Both looks show the same open document, so there is nothing to convert.
Below 760 px the original does not fit, so it is off there.

## Connector faces

web/faces.js reads and draws a face (no page needed, tested in web/test.mjs), web/faceview.js is its part of the
Properties panel and the window to type one. A face is the connector's extra field `face`: `{rows, side, latch}`, where
`rows` is what the person typed and `side` the one they looked at. WebData.cpp adds `sameFace`, the drawing of another
connector with the same part number, and the connector and pin at each end of a picked wire. Built-in faces are only for
arrangements seen on a maker's drawing; the comment above them names the drawings. Add no others without one.

On paper: `MainWindow::exportPdf` asks the page (`window.tbhFaces`, web/shell.js) where the cavities of each connector are,
and `src/app/print/PlugFace.*` draws them above the pinout tables. A face without a place for every pin is not printed.

## Starting, naming and building

- web/start.js is the empty harness's screen and the simple view (body class `simple` hides `.deep`). Its buttons send a
  `startwith` event that web/account.js answers. web/templates.js makes the templates with wirelist.js's `Harness`.
- web/names.js has the functions and connector names on offer. The engine op `nameWires` names wires and their pins.
- The Build page is web/parts.js. It hands the open harness to bench.html?now=TOKEN through IndexedDB (web/handoff.js).
- web/workbook.js writes .xlsx files. The titles of its first sheet must stay ones that `guessColumns()` knows; web/test.mjs
  checks that every template comes back the same.
- To add a module, read the maker's drawing or table by eye. Text taken from a PDF drawing often pairs pins wrongly.

## Comparing versions

web/changes.js works out what differs between two versions and web/changesview.js shows it. Cut lengths and amounts to buy come
from the engine for both (`tbhPartsOf(bytes)`, `partsOfFile()` in WebData.cpp, which opens the file in a Document of its own
with the open one's parts library), never from arithmetic of ours. Things are matched by id, then by a name that is unique.

## The Bench view without internet

- web/stamp.py writes `v/VERSION/bench-files.json`: every file that bench.html needs, found by following its imports.
- web/offline.js keeps those in a cache of that version, the page itself last, then removes older ones. web/bench-sw.js, published
  at the top as `/bench-sw.js` with scope `/bench`, asks the network first and falls back to the kept page. It touches no other page.
  To turn it off, publish a `bench-sw.js` that calls `registration.unregister()`.
- web/kept.js keeps the last 30 harnesses that were opened there. `forgetMine()` runs on signing out.

## Shop links

web/suppliers.js has the search addresses (checked by hand on 2026-12-31). They are plain links without referrer or affiliate code.
- The built-in page reader (server/ai.js, reader/) is closed and not mentioned anywhere people look. Before it opens, say in web/terms.html what happens to a picture
  (sent to the site, read on the operator's machine, erased when read or after three days, pins kept a week, a count of pages for two days), and that it can have limits but no price.
- The spreadsheet: web/sheet.js says what cells mean, web/grid.js is the grid. engine.table() is tableData() in WebData.cpp, and the op "table" changes many things as one undo step.

## Linked files and JSON

- `web/linked.js`: File > Open and keep linked. Uses the browser's File System Access (Chrome and Edge on a computer; hidden elsewhere). The link belongs to one harness: the engine counts
  `harnessReset` (`tbhHarnesses()`), and a link made for another count is dropped, so Save cannot write one harness into another's file. Before writing, the file's
  SHA-256 is compared with what was last read or written; if it differs the person chooses. It is also looked at every 4 seconds and when the page gets the focus.
  Handles of the last files are in IndexedDB `loomwerks-linked`. The desktop app needs no change: it opens and saves the same file.
- `web/json.js`: export and import, documented in `docs/json.md`.

## Security

Reviewed and attacked on 2026-12-31: `server/test.mjs` (last block) keeps what was found from coming back.

- **Policy:** `web/stamp.py` writes `_headers` with a Content-Security-Policy: scripts only from files of ours or by the hash of what is inside a page. No `onclick="..."` in
  a page, no `eval`; the engine is linked with `-sDYNAMIC_EXECUTION=0`. `server/worker.js` widens `connect-src` for `/edit` only, for a person's own AI. Before the
  built-in page reader opens, `https://challenges.cloudflare.com` has to go into `script-src` and `frame-src` for its bot check.
- **Other people's text** goes into a page with `textContent` only, and links with `sourceOf()` in `web/modulekit.js`.
- **Limits:** `bodyOf()` reads at most 300,000 bytes; `MOST_ITEMS` in `server/library.js` caps what is in a module; the bindings `READS` and `WRITES`
  (`ratelimits` in `wrangler.jsonc`) cap requests for each address in a minute.
- **Modules made public** show versions from `shown_from` on. Earlier ones are their owner's.

## Getting the database back

D1 keeps its own history (Time Travel) without being asked: 30 days on the paid Workers plan, 7 on the free one. To see where it can go back to, and to go back:

```sh
wrangler d1 time-travel info loomwerks
wrangler d1 time-travel restore loomwerks --timestamp=2026-12-31T12:00:00Z
```

A restore replaces the whole database, and prints a bookmark that undoes it. For a copy outside Cloudflare: `wrangler d1 export loomwerks --remote --output=loomwerks.sql`.
