## 2027-01-01

- **Wire sizes from current:** enter what a pump, fan or light draws and every wire on its way, through fuses, relays and splices and back to ground, gets a size: thick enough for the heat, for the fuse in front of it and for its length. Press one button to use them all. The heat limits are from the US rule for boat wiring (33 CFR 183.425), with allowance for the engine bay and for bundles.
- **Relays and fuses:** both have their own button, look like what they are, and come with their pins named. Set a fuse's amps and it shows on the drawing in the color of a blade fuse. Say what a wire may carry and you are warned when the fuse in front of it is too big, also through splices and relays. The parts list counts the relay or fuse and its socket or holder.
- **A module looks like one thing:** an ECU or other box with several plugs is now drawn as one box with its name on top and its plugs inside. It moves, copies and deletes as one, and its plugs stay together when you tidy up, fold them or add pins. Right-click it to pull the plugs apart. In a harness you drew before, press Tidy up, or right-click a plug to put them together.
- **Start from nothing** opens a blank board and no longer places a connector for you.
- **New module:** make an ECU or other box from its plugs in one window, from the module search or the home page. Create each plug new, or search for one that exists: by part number, from a public module or from a vehicle. Type or paste the pins, and save. What you typed waits if you close the window.
- **Pick the plugs you use:** adding a module with several plugs, such as an ECU, asks which of them you want. Add the same module again to give it the plugs it still lacks.
- **Your own module with several plugs:** Library > Save as a module lists the plugs of your harness to tick, so none is left out by accident.
- **Autosport Labs ESP32-CAN-X2:** both versions now have their two 20-pin headers, with every IO pin named.
- **Signing in keeps your work:** sign in from the editor and you come back to it, with the harness you had open, saved or not.
- **Fixed:** in windows such as Recover Unsaved Work, Export and the parts library, a question or a drop-down list that opened on top did not react, and the editor froze.
- **Fixed:** the editor could fail to start with an unsaved harness that had something to check.
- **Fixed:** after you closed the window that offers unsaved work, the properties panel stayed empty until you picked something.

## 2026-12-31

- **Spreadsheet view:** every project is also a spreadsheet, on the tab beside Layout. One row for each wire: type, paste from Excel, fill down, sort and search. New plugs, pins,
  splices and grounds are made as you name them, and the drawing follows at once. On a wide screen, "Drawing beside it" shows both. Pins and Plugs have sheets of
  their own, and one Undo takes back a whole paste.
- **Safer:** the whole site was attacked and reviewed before the beta. The pages now refuse to run any script that is not ours, and no other site can show them inside its own.
  What a module said while it was private stays private when you make it public. Limits on size and speed keep one program from slowing the site for everyone.
- **Fixed:** on a weak signal, Save and Sign in could stay away until you reloaded the page.
- **Fixed:** a module whose source was a broken link did not open for anyone. Parts lists saved as CSV can no longer carry a formula into your spreadsheet.
- **One file for the desktop app and Loomwerks:** in Chrome or Edge on a computer, File > Open and keep linked opens a .tbh file and Save writes back to that same file. Keep it in a
  synced folder such as Dropbox or OneDrive and it follows you. If another program or computer saved it in the meantime, you are told, and you choose which to keep;
  nothing is overwritten without asking. Files you used are listed on the start screen. In other browsers, open and download files as before.
- **JSON export:** the whole harness and a plain wire list as one JSON file, on the Build page and under File, for your own scripts and tools. Import reads it back.
- **Branches start anywhere:** draw one from empty space, from the middle of another branch or from a connector. "Point" is now "Branch point": put one anywhere and join it up later.
  Thanks to Dale of Twisted Builds for the report.
- **Fixed:** wire colors swapped sides at some branch points. Each color now keeps its side all the way through.
- **Fixed:** on smaller laptops and tablets the two sign-in buttons pushed the menus under the tabs. There is now one Sign in button with both choices.
- **Shorter pages:** modules and factory connectors are listed once you search or pick a kind, eight at a time, instead of all of them at once.
- **Import** also opens .tbh files.
- **Fixed:** pasting with Ctrl+V into the pin table did nothing.
- **The header** says who Loomwerks is by.
- **Free, and staying free:** the home page and the Terms now say so. No paid plans, no paywall, no ads, and your data is never sold.
- **Factory connectors:** a place for the plugs vehicles come with, by make, model and year, then engine, transmission and drive. Each shows which pin does
  what, the wire colors, and how it is known. Say whether it matches your car, send a correction to the person who shared it, or add it to your
  harness, where it counts as already in the vehicle. Share your own from a form or from the panel of any connector in the editor. Only typed facts go in, one connector at a time, and
  anything to do with airbags, seat belts or high voltage carries a warning. The Terms say more, so you are asked to agree to them again.
- **Firmware on modules:** a module can now say what later firmware adds to its pins. Pick yours when you add it, or later in the panel of its connector, and
  the pins follow. A wire on a pin that needs newer firmware than you picked shows under "to check". Anyone can suggest what a newer version does; it goes to the owner of the
  module, who decides. The Haltech iC-7 is the first to have it.
- **Ten CAN boards for your own gateway:** LILYGO T-2CAN (and FD) and T-CAN485, Waveshare ESP32-S3-RS485-CAN and ESP32-S3-CAN-2CH, RejsaCAN v3 and v6, MeatPi WiCAN USB, OBD and
  PRO, and Macchina A0, each from its maker's own pinout.
- **The original look, if you want it:** View > Original Twisted Builds look shows the same harness with Twisted Builds' own menus, panels and
  tools. One button takes you back. Nothing about the harness changes, undo keeps working, and the editor remembers which look you
  chose. It needs a screen wider than a phone.
- **More plugs show where their pins are:** Metri-Pack 150 and 280, Weather Pack, GT 150 4-way, AMPSEAL, Superseal 1.5 and Bosch Kompakt 1 (2 and
  4-way), each read off its maker's drawing. A plug you numbered 1, 2, 3 where the maker molded A, B, C is matched for you.
- **Twenty-two more modules:** MoTeC M130 and M150, Link G4X FuryX, XtremeX and StormX, G5 Voodoo Pro, Neo 4 and Neo 6, FuelTech FT700, MicroSquirt V3, the
  Speeduino v0.4 board, Emtron SL8, power boxes MoTeC PDM15 and PDM30, AiM PDM08 and PDM32, Link Razor PDM and MaxxECU PDM20, dashes MoTeC C125 and C1212 and Haltech iC-7, and
  the Ecumaster GDI Driver. Each is from its maker's own pinout.
- **Links show what they are:** a link to Loomwerks or to a public module shows its name and a picture where you paste it.
- **On your phone:** add Loomwerks or the Bench view to the home screen and it gets its own icon. A wrong link now brings you to a page that says so.
- **Fixed:** on the start screen of a new harness, a choice made in the first moment did nothing. It now waits until the editor is ready.
- **Fixed:** a module with one plug, opened in a new harness, could land half out of view.
- **What changed:** compare your harness with an earlier save or file. It lists the wires to add, take out, recut or move, the
  branches with a new length, changed plugs and pins, and what to buy. It says so if you had already cut a wire. Tap a wire to see it on the
  drawing, or copy or print the list. It is on the Build page, and under My projects > History.
- **Bench view without internet:** open a harness once and it opens again with no signal. Your ticks stay on the device and
  go to your account when you are back online. The Bench view's own page lists what is on the device, and signing out removes your
  own online harnesses from it.
- **Shop links:** part numbers on the Build page, in Properties and in the Bench view have links that search DigiKey, Mouser and Waytek.
- **Fixed:** www.project2.build now goes to project2.build.
- **Fixed:** the site did not open for people whose blocker stops Cloudflare's visitor counter, which Cloudflare had added to our pages by itself. The counter is
  gone, and only a missing file of our own can hold up a page.
- **Fixed:** after an update, a page could say "The site is being updated" over and over and never open. An old file kept by the phone or the connection can no
  longer be mixed with new ones, and if a file still does not arrive, the page says which, and you can try again or open it anyway.

## 2026-12-30

- **Modules, kept like repositories.** An engine, a gearbox, an ECU or a whole harness is now a module with an owner, its own page and a history. They take the
  place of blocks, factory harnesses and shared projects, with one search over all of them. In the editor: Library > Save as a module.
- **You choose:** any name, a description, public or private, and stock or modified. Nothing is chosen for you. Public modules appear at once.
- **Fork** any public module. Your fork says who made the original and how many changes behind it is, shows what changed, and updates when you say so. Change its wiring and
  it is marked Modified; put it back and it is what the original was. Names and notes do not count.
- **Suggest a fix:** send what you corrected in your fork to the owner of the original. They see the difference and take it or not.
- **project2.build** keeps the modules of aftermarket ECUs, gearbox controllers, power boxes, dashes and CAN gateways.
- **Find a connector** looks through every public module.
- **New address: loomwerks.project2.build.** Links to the old one, harness.project2.build, still work. You sign in once more at
  the new address. If you left something unsaved in this browser, open harness.project2.build/edit?former to get to it.
- **Fixed:** the editor did not open on connections that cut off large downloads, such as some phones with a VPN, ad blocker or data saver.
- **Fixed:** the original editor showed for a moment before ours when the editor opened.
- **Fixed:** My projects did not open once you had saved a project online.
- **Plug pictures on paper:** the pinout sheets of the PDF show each plug as it looks from the wire side, with every cavity
  in its wire's color, above its pin table. It works for the plugs we have drawings of and for those you typed in yourself.
- **Fixed:** a wire without a size printed as 0 mm2. It now says Not known.
- **Agree to the Terms:** when you sign in, you are asked once to agree to them before you save or share. You are asked
  again only if they change in a way that matters. Without an account nothing changes.
- **Terms, copyright and privacy:** one page in plain words, linked at the bottom of every page. It says what you can share,
  how to report a copyright problem or answer a notice, and what the site keeps and for how long. Information here is for
  reference: check every pin, wire and fuse against your vehicle.
- **Sharing is for facts.** Pin numbers, colors and what a wire does are facts, wherever you looked them up. When you share,
  you confirm that it holds no copied pages, drawings or paragraphs, and the site asks about notes as long as a paragraph.
- **Factory code:** a connector can have the car maker's own code, such as X20008, beside the name you give it. It shows on
  the drawing, the Bench view and in Excel, and Find a connector looks for it.
- **Say what each wire is for.** Pick a wire and type its function, or choose one: Injector 1, Ignition coil 1, TPS, IAC,
  CAN high and many more. Its pins get the name too. Pick several wires and type Injector 1, and they count up in the order
  of their pins. Enter on a picked wire does the same on the drawing.
- **Name connectors as you add them,** from a list such as DDE plug 1, ABS or Steering servo, or your own words.
- **A start screen** for a new harness: a template, a list to import, an ECU or module, or nothing. Six templates: a fan or
  pump on a relay, a CAN bus, engine sensors, and injectors for 4, 6 or 8 cylinders. Wire sizes are left for you to choose.
- **Simple view.** Settings that few harnesses need are left out until you press Show everything, at the bottom of the
  properties panel. What is in use always shows.
- **Build** replaces Parts. It lists what is still missing, and opens everything you build from: cutting, the full-size
  board, wire labels, pins and plugs, a continuity test, an Excel file, and the PDF. The board and the rest now work on the
  harness as it is open, without saving it first.
- **Continuity test:** where to put the two probes for every wire, through splices, with ticks that are kept.
- **Excel export:** wire list, pins, cut list and parts in one file. Change the wire list and import it again.
- **Easier import:** drop a file on the window, get a blank sheet to fill in, see which rows need a look and why, and your
  column choices are remembered for the next table like it.
- **Eight more modules:** Haltech Elite 2500, Nexus R5 and PD16, Ecumaster EMU PRO 8, PMU-24 DL and ADU dash, AEM Infinity
  506 and 508, and AMP EFI MS3Pro EVO+. Each is from its maker's own document. Superseal plugs show where their pins are.
- **Fixed:** a CAN bus asked about its end resistors once for every branch. It asks once.
- **Fixed:** an imported wire without a size said 0 AWG, which is a real size. It now says Not known.
- **See where each pin is on the plug.** Pick a connector and its face shows every cavity in its wire's color, from the
  wire side or the mating side. Pick a wire and it is marked on both plugs. Tap a cavity to go to its wire. The Bench view
  has it too, for the phone beside you. Deutsch DT and DTM, DTP 4-way and the 26 and 34-way Superseal ECU plugs are ready,
  read off makers' drawings. For any other plug, type its rows as you see them, such as 1 2 3 above 6 5 4, or its rings
  if it is round. A drawing does for every plug with that part number in the harness, and is saved in the file.
- **Blocks:** parts of harnesses to put together, such as an engine, a gearbox or an ECU. Pick plugs in the Schematic view
  and choose Library > Save what I picked as a block, then add the block to any harness. Swap for what I picked takes one
  part out and puts another in, say a 6HP for an 8HP controller, and lists what each connection point could join to. Only
  CAN wires on a bus that clearly matches are filled in; power, grounds and signals are yours to choose. Blocks are private
  until you offer them to everyone and the moderator approves them.
- **Newer versions of blocks:** when the author corrects a block that your harness uses, the editor says so, shows what
  changed and offers Update. It corrects the names and notes of pins that you have not changed yourself and lists the rest
  for you to do. Authors: choose Library > Blocks > Update from what I picked.
- **Report a problem:** a link at the bottom of every page, to report on GitHub or by email. Nothing is sent by itself,
  and your harness is not attached.
- **Error log:** when something goes wrong in the page or on the server, the site now notes the error, the page, the
  site's version and the kind of browser, so we can fix what nobody reports. No names, addresses or harnesses are noted.
- **Modules** are now blocks: aftermarket ECUs, transmission controllers, power distribution and CAN gateways with every pin
  named, from each maker's own pinout with a link to it. The first eleven are from Ecumaster, Haltech, HP Tuners, MaxxECU,
  Holley, TurboLamik, Eaton Bussmann and Autosport Labs; there is a form to ask for others.
- **Harnesses drawn from a pin table:** a wire's size can be left as Not known, and it then gets no made-up diameter or
  voltage drop. Before anything is laid out, one line says so in place of a warning per wire and connector.
- **New home page pictures,** drawn like the Layout view. Move over the big harness to see the wires inside its braid.
- **Our own Schematic view,** with mouse, trackpad and touch. Connectors show each pin's wire color, wires are drawn in
  their real colors with stripes, and CAN pairs and shields look like what they are. Drag from pin to pin to run a wire,
  pick its colors before you draw it, type names on the drawing, and drag a wire's middle to move its run.
  View > Original schematic view brings the original back.
- **Tidy up:** one button sorts a sheet, keeping parts that share a splice together. Undo brings the old places back.
- **Voltage drop:** enter a wire's amps and the panel shows the volts lost along its length, and which gauge would keep
  the loss under 3%. It uses copper at 68 F (20 C) and is a guide, not a safety check; heat is not included.
- **Concentric twist plan:** pick a branch to see how its wires lay up in layers, which way each layer turns, how many
  fillers it needs and its size, with a sheet to print for the bench.
- **More checks** in the problem list: too much voltage drop, two wires that look swapped end to end, repeated pin
  numbers, splices with fewer than two wires and loose ends with none.
- **Fixed:** a link to a project or block did nothing when the editor first offered to recover unsaved work. It now waits.
- **Fixed:** windows such as Export and Preferences opened behind the Layout view.
- **Fixed:** on a phone, larger windows such as Export, Preferences and Parts Library now scroll, with OK in view.
- **Fixed:** the app's keyboard shortcuts now also work while a drawing has the keys.
- **New name: Loomwerks,** with its own logo and address, harness.project2.build. It is still built on the engine of
  Twisted Builds Harness Designer, and harness files still open in either.
- **Phones:** the original's own windows, such as Recover Unsaved Work, now fit on a small screen.

## 2026-12-29

- **Opens faster:** the app is a smaller download, and your browser keeps it between visits.
- **Our own Layout view,** with mouse, trackpad and touch. Bundles are drawn with their real wire colors, braid, loom
  and heat shrink look like themselves, and picking a wire shows its path through the sleeving. Drag parts onto the
  board, pull out branches, and type lengths on the drawing. View > Original layout view brings the original back.
- **Cables in one press:** select two or more wires and pick CAN pair, Shielded pair or a plain cable in the panel. CAN
  pairs start at one twist an inch, and a reminder asks where the bus's two 120 ohm end resistors are. Shields and
  jackets are drawn in the Layout view.
- **Our own Properties, pin table and Parts screens,** running on the original's engine. A wire shows its colors and
  length, a branch its bundle in cross-section with sleeving sizes that fit, and pins are edited like a spreadsheet,
  with paste from Excel. A few rare settings still open the original panel from a link.
- **Cutting mode:** Parts > Start cutting shows one wire at a time in large type and ticks it off as you go. The cut
  list draws each wire in its color and can be searched.
- **Editor:** one top bar, a floating toolbar, undo and redo buttons, and a list of problems that jumps to each one.
- **New look:** a home page with your projects, factory harnesses and shared projects, each with a picture drawn
  from its own layout and wire colors. In the editor the menus, tools, tabs and Save are now part of the web page;
  the drawing area and everything it does are still the original app.
- **Light and dark:** pick Light, Dark or Match my device from the half-circle button at the top of every page. It is
  remembered in this browser.
- **Phones:** the editor's tools move to the bottom and Properties opens over the drawing. The bench view is still
  the better page for a phone.
- **Fixed:** when the editor offered to recover unsaved work, its menus and Save did not appear.
- **Fixed:** a page opened while the site was being updated could come up half-finished; it now reloads itself.
- **Fixed:** some PDFs were refused by Import, and saving did not work while a right-click menu was open.
- **Import a file** (was Import pin list) reads Excel, Word and WireViz files and pictures as well. A table with
  Connector columns brings in a whole harness: several connectors, the wires between them, splices and grounds.
- **Pins from a picture** (Import pin list > From a scan or picture): use your own AI by copy and paste, or
  connect it directly, then check the pins side by side with the picture. Likely mistakes are marked, parts can
  be read again, and shifted columns fixed.
- **Full-size board** in the bench view: the layout at true size from its entered lengths, as pages to tape
  together or a 24, 36 or 42 inch roll. Drag branches to swing them; each sheet has a line to check the scale.
- **Fuse check** in the bench view: enter a circuit's fuse and amps, and it warns where they do not fit the wire,
  using published FAA and Littelfuse figures. It only warns; it cannot tell you that a circuit is safe.
- **Bench notes follow you:** signed in, your checklist, fuses and board are saved to your account, including
  changes made without a connection.
- **Bench view:** a light page for phones with each connector's pins and wire colors, a checklist to plan
  a depin (Keep, Extend, Remove, done), and wire labels to print or export for a label printer.
- **Earlier saves:** the last 10 online saves of a design are kept, under My designs > History.
- **Fixed:** the parts library, saved assemblies and recovery of unsaved work were lost when the page was
  reloaded. They are now kept in the browser.
- **Fixed:** importing parts from CSV, the title block logo and Insert from File did not work in the browser,
  and cancelling a save could mark the design as saved.
- **Find a connector:** search the connectors of approved factory harnesses by part number, make, model,
  chassis or engine, see their pins, and add one to the open design.
- **Import a pin list:** turn a pasted table, CSV or PDF with selectable text into a connector. The file
  is read in the browser and not uploaded.
- **Factory harnesses:** submit a harness drawn as the factory built it. Once approved it becomes a
  locked template that anyone can fork, searchable by make, model, chassis, engine and year.
- **Votes and comments** on public designs. Factory harnesses are voted "Matches my car" or "Found an
  error", and a comment can point at a connector and pin.
- **Shared designs:** share an online design publicly, search other people's, open them, copy them
  with credit to the author, or report one that is wrong. Designs stay private unless you share them.
- **Changelog:** this page.
- **Sign in with GitHub** to save designs online, open them from another computer, and delete them
  or your whole account at any time. Signing in is optional.

## 2026-12-28

- **Harness Designer runs in the browser**, with nothing to install. Opening, saving and PDF export
  use your browser's own upload and download.
- **Unsaved work warning** before the tab is closed or reloaded.
- Labeled as an unofficial web app, with credit and links to Twisted Builds LLC.
