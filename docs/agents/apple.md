# The Apple apps

`apps/apple`: the app for iPad and iPhone in Swift, on the core in Rust linked in natively (#105).
The app draws, takes touches and owns its windows and accessibility; what decides anything is
the core's ([core.md](core.md)).

## Layout

| Path | What |
| --- | --- |
| `core/` | `drillgram-apple-core`: `packages/core` as a static library. Two C functions: `dg_ask(name, request)`, a function of the core by name with UTF-8 JSON in and out, the same functions as the web's (`packages/core/js/index.ts`), the scene's among them (`scene_of_view`, `lines_of_view`, `box_shape`, #116) text layout's (`text_layout`, `text_roles`, #116) and the display list's (`display_list`, `plain_lines`, #116) and a session's (`session_open`, `session_set`, `session_state`, `session_tool`, `session_tools`, `session_kept`, `session_free`, #119; a handle, as a history's, is kept by the thread that opened it) and a step of a course (`tutorial_step`, #119; not used yet either; the course file the core needs for it and for the tutorials' tools, `pkg/courses.json` of `courses:write`, is kept by the thread it was given on), `session_shown` among them, and `session_look`, a session's camera and selection, with the canvas's rules beside it (`canvas_rule`, #119, [core.md](core.md); the app does not ask them yet), and `session_noted` and `keep_rule` for a file that keeps its changes, `session_event` for an event of the editor's own (`cardsRemoved`), `kind_details` and `deletion_impact` (#105), and `session_look`'s `drag` and `drop` and the session's tool `pull_box` for moving and resizing, and `session_look`'s `placeable` for "Add existing object", and a view's picture kept for a live canvas (`picture_keep`, `picture_pieces`, `picture_hit`, `picture_held`, `picture_free`, `picture_kept`, the web's `core.pictures`; a picture, as a session, is kept by the thread that kept it); `import_rule`, what an import asks beside the readers (`ImportRule`); `example_rule`, the catalogue of examples and their pictures (`Examples`); `keep_ask`, `work_give`, `work_free` and `home_ask`, the folder of workspaces and Home's lists (`FolderServer`, `HomeLists`; a work runs whole on the folder's own thread, as the core keeps works by thread); `landscape_of`, what another workspace's log gives "From other workspaces" (J99, `Gathering`); `dg_ask_bytes(name, bytes)` the same with bytes in, for a file that need not be text (`drawio_file`: a `.drawio.png`'s diagram, the web's `drawioFileText`, else the file's text); `dg_free` gives either answer back. The WebAssembly exports pack a pointer into 32 bits and are not used. |
| `bin/build-core` | Builds `build/DrillgramCore.xcframework` (iPad, its simulator, the Mac). Not committed. |
| `bin/icons` | Puts the web's icons and their notice into `build/icons` (`icons.mjs`). Not committed. |
| `DrillgramKit/` | Swift package. `Core` asks the core (an event, a drill into a box, the breadcrumb, a workspace's file read and its log played); `Session` is a session of the core, the app's way to it; `Search` what the search finds; `Lens` how the reader looks; `Export` a view as PNG and PDF; `Minimap` the minimap's rules; `Session.Step` and `Scene.route` what playing a flow reads; `Workspace` keeps the JSON as the core wrote it and reads some fields; `Scene` is what a view shows and what a tap finds; `Picture` reads the core's display list into paths, colours and Core Text runs, `Painter` paints it on a `Surface` (a Core Graphics context, or a test's record of the calls); `Faces` the fonts, `Palette` and `Theme` the colours, `SVGPath` a path's `d`, `Icon` an icon's SVG and `Icons` the icons the app carries; `CanvasView` shows it in tiles. |
| `Drillgram/`, `Drillgram.xcodeproj` | The app (SwiftUI around the canvas). The project is written by hand, its groups follow the folders; the shared scheme is `Drillgram`. |
| `Drillgram-Info.plist` | Merged into the generated Info.plist: JSON files (a `.drillgram.json` is one; a type cannot name a two-part extension) open in the app from Files. |
| `DrillgramUITests/` | Its journeys, XCUITest. |

## Memory

On 2026-12-21 a Mac with 48 GB lost its windows to memory: an iPad simulator left booted for a
day held about 11 GB beside the builds. So `bin/check` and `bin/build-core` take one heavy step
at a time (cargo, `swift build`, `swift test`, `xcodebuild`), each with 4 jobs
(`CARGO_BUILD_JOBS=4`, `swift build -j 4`, `swift test --no-parallel`, `xcodebuild -jobs 4
-parallel-testing-enabled NO -maximum-concurrent-test-simulator-destinations 1`), the core one
target after the other, and stop before a step when `memory_pressure` gives 40% free or less.
All the journeys are played on two simulators side by side (`bin/shares 1/2` and `2/2`) where 60%
is free and the Mac has 12 cores, else on one: 23 minutes in place of 38 on the owner's Mac, never
under 54% free (2026-12-29, Docker off: its virtual machine held 17 GB, and with it the two came to
38%). While both play, the check looks every 3 seconds and stops at 40%. The second simulator runs
the newest iOS 26 installed, as GitHub's Macs do (Xcode 26 there, iOS 27 here; what differs between
the two systems is not seen otherwise before a push): "Drillgram iOS 26", an "iPad Pro 13-inch (M5)",
GitHub's iPad, made by the check where it is missing; without an iOS 26, "Drillgram two" of the
first's type and system. The halves change places by the count of commits (`git rev-list --count`),
so every journey plays on each system every other commit and a commit played again plays the same;
a line says which half ran on which system. Journeys named (`bin/check MoveJourney …`) play on both
systems where two fit. The check shuts every simulator down before
the journeys and when it ends, failed or not. By hand, keep to one: nothing heavy beside another,
one simulator, shut down after use.

## Rules

- A workspace goes back to the core exactly as the core wrote it (`Workspace.json`): the core
  compares the order of keys in places. Swift reads fields; it never writes a workspace. A
  workspace or a file's entries inside an answer are cut out of it as written (`RawJSON`), never
  decoded and encoded again.
- A view is drawn from the core's display list (`display_list`, `measure: "core"`, #116), as the
  web's SVG export draws it (apps/web/src/export/svg.ts): `Picture` reads its items (rect,
  circle, line, path with its arrowhead, shape, group, text; SVG's inherited fill and stroke),
  `Painter` paints them back to front, only what lies in the tile. It decides nothing: where a
  card, a line or a text goes is the core's. A view the core does not draw says so on the error
  card.
- Icons: the app carries the web's library (`bin/icons`, from `apps/web/tech-icons.vite.ts`, so
  `pnpm install` first): every allowed file's bytes as they are, one after the other in
  `build/icons/icons.bin` with its index `icons.json`, the web's `NOTICE.txt`, and `catalogue.json`,
  each icon's name, title, set and licence as the core is given them (`appIcons`), a folder
  reference `icons` in the Resources phase (13 MB in the app, 4.7 MB compressed; one file, as
  6,068 small ones took 28 MB of disk). "Notices" in the bar shows that notice, and beside it
  ("Crates of the core") the licence texts of the crates compiled into the core,
  `packages/core/crates.txt`, a file reference of the Resources phase to its place, no copy
  ([licences.md](licences.md): the four crates Rust's standard library adds on Apple's systems
  are in it; `Notice` gives both line by line, `NoticeTests` holds them whole, `IconJourney` opens
  each once). `bin/check` holds the wrapper's crates to that file (`deploy/licences/src/apple.ts`). A workspace's own
  sets (#104) come with the workspace. `Icons.offered` gives the core (`display_list`'s `icons`)
  only the names the workspace uses that `Icon` reads; an icon it does not read is not offered,
  so the list has no image for it and nothing is drawn, as the web leaves out an icon it has no
  picture of. On a dark ground an icon gets a white chip, as the canvas gives it.
- `Icon` is our own reader of SVG on Core Graphics: Apple has no public SVG renderer, and a
  conversion at build time would make other files of icons whose licence (AWS's, CC BY-ND)
  allows passing them on unchanged only; drawing the file as it is is what a browser's `<img>`
  does. It reads shapes, groups, transforms, fills and strokes with their opacities, rules, caps,
  joins and dashes, linear and radial gradients (`href`s, units, transforms; `pad` only), clip
  paths (their shapes united), `opacity`, `display`, `visibility`, `paint-order`, presentation
  attributes, `style` and a `<style>` of simple selectors (type, class, id); attributes and
  definitions that draw nothing are left alone, as a browser leaves them. Anything else that
  draws is refused with its reason: masks, filters, `<use>`, text, patterns, markers,
  `mix-blend-mode`, `vector-effect`, other selectors and at-rules.
- Measured 2026-12-21 over the 6,068 icons of the library (`@thesvg/static` 4.0.14): every file
  but 29 has paths (6,039), `<rect>` 678, `<circle>` 293, `<polygon>` 144; groups in 1,605, `<defs>` in 1,082, linear gradients in 792, radial in 120, clip
  paths in 134, `<style>` in 170, `style` attributes in 401, transforms in 406, masks in 51,
  filters in 41, `<use>` in 29, text in none. Read: 5,971 (AWS 739 of 739, Azure 625 of 626,
  Brands 4,186 of 4,274, Cloudflare 125 of 125, Community 49 of 52, Google Cloud 209 of 214,
  Kubernetes 38 of 38); refused 97 (masks 41, `<use>` 21, filters 18, `mix-blend-mode` 7, the
  rest one to three each). Each read icon was drawn at 64 and 128 px and compared with
  Chromium's `<img>` pixel by pixel: none differs in more than 5.1% of its pixels at 128 px, and
  what differs is the antialiasing of edges (the worst looked at side by side).
- Themes: the canvas is painted in the colours of the web's canvas, not the export's.
  `Theme.all` holds every theme of the web (`THEMES` in `useTheme.ts`: light, dark, Solarized
  and Catppuccin, light and dark), each the tokens the display list names and the colours of
  lines as `main.css` writes them after its cascade (`:root`, `.dark`, the palette, the palette
  on dark); ThemeTests read `main.css` and compare, the light one is also the export's
  (`palette.ts`). A card's paper (`fill`) is the model's in every theme. The app follows the
  system's appearance, light or dark, live (`CanvasView.paint(in:)`): a `Picture` keeps its
  paints, not colours, so a change redraws the tiles and asks the core nothing. Text is set in
  the context's colour, its outline (`paint-order: stroke`) in stroke mode.
- A simulator whose appearance was never set (new or erased) ignores `XCUIDevice`'s change of
  it, Settings and the bars too, until a boot after it was set: ThemeJourney failed 12 of 12
  on erased simulators, 0 of 5 once `simctl ui appearance` had set it in that boot (2026-12-21).
  `bin/check` sets it so before the journeys; by hand in Xcode, run `xcrun simctl ui <device>
  appearance dark`, then `light`, on a new simulator first.
- Light paper keeps dark ink in every theme, as `main.css` has it for a filled card and a sticky
  note (`--card-foreground` and a filled card's muted text are the note's ink). The display
  list is the export's and does not say which text lies on such paper, so `Picture` reads it:
  `card-foreground` or `muted-foreground` drawn over a ground filled with a `fill` or the
  `note` token (the last ground under its middle; `card`, `muted`, `canvas` and `popover` are
  the theme's) is the note's ink. The list grounds an external card (and the key's sign of
  one) in `muted`, the canvas in `--external`, lighter in dark: `Picture` paints a `muted` ground
  in `external`, `Theme.external` where main.css gives it a colour, else `muted` (ThemeTests).
- `Scene` keeps what a tap finds: cards at their places, lines along the routes of the core's
  scene (`scene_of_view`), by the ids the scene gives: a card by its box's id, at the place and
  size the core draws it; a line of the view by its connection's id (`lifted <from> <to>` for a
  lifted line, `flow <from> <to>` for a flow's, `Scene.route(id:)`), a label's box as the core boxes
  it. A line the scene does not draw stays straight from card to card. Messages of a sequence or a
  timing diagram and lines to the frame have no id; they are no lines of the view (`Scene.lines`
  comes from the view's connections) and nothing matches them. It is made off the main thread on every switch; an older one is dropped.
- Fonts: the app carries the page's own, `apps/web/src/assets/fonts` as it is (a folder
  reference, `fonts`, in the Resources phase; `fonts.css` says the faces). Core Text reads their
  woff2. The core measures every run its fonts draw (`text_layout`); the app draws those runs in
  the face the core took for them and measures with Core Text only the runs it asks for in
  `{needs}` (emoji, CJK, …), in the role's Latin face, which Core Text falls back from, one run a
  font. `swift test` holds Core Text's widths of the faces within 0.15 px of the core's at 400,
  500, 600 and in Geist Mono. Text under 8 px of the screen is a bar.
- Drawing follows spike C (#105; tiles held 60 Hz at 5,000 cards in the simulator, the oldest
  iPad is not measured yet): Core Graphics into 512 px tiles of a `CATiledLayer`, drawn
  off the main thread; a pan or a pinch only moves the tiles. `draw(_:)` of the tiles is
  `nonisolated` and reads its state behind a lock: Swift 6 stops the app when a main-actor
  method runs on the tiles' threads.
- Motion is `Motion`'s (`DrillgramKit/Motion.swift`), tested there. A view switch drills: into the
  card of the box the new view looks into, out of the card the old one looked into, else a
  crossfade. The old view is a picture over the new; going in it has a hole where the card is,
  and the new view grows through it. The new view draws its first tiles before both move, and the
  zoom steps in equal factors about one point. The selection is on layers of its own over the
  tiles (a ring, dots flowing on its lines), so a tap redraws no tile. Reduce Motion: a crossfade,
  a ring that only fades, dots that stand. Tiles show without a fade of their own.
  The paper beside the diagram, outside its bounds, is the scroll view's: a tap there lets the
  selection go as one on the paper inside does (`CanvasView.besideTap`); a pinch and a pan there are the scroll view's own.
- Decisions (J101): "Decisions" under More, the core's panel (`Session.decisions`, `decision`,
  `decisionForm`, `Decisions.swift`), asked off the main thread and again after every answer: the
  list with its status filter, one box's from its card's badge ("About Web Shop", "All boxes"),
  one opened (status, "Superseded by" asked before it changes anything, what it supersedes, its
  sections as Markdown, the boxes it is about opened where they stand, link and unlink, Delete
  asked first), the form (the day picked; `decisionSaved`'s event to `session_event`), "Export as
  Markdown" (`decisionsFile`) to the share sheet. Locked, the core offers no change; none of it
  while a past version is shown. The badges (`decisionBadges`) are the app's, buttons on each
  card's top edge as the web's (`CanvasView.badges`): the display list draws none. A menu in a
  list row fills its row: it opens only where its label is.
- "Model views" under View (J98, J88, J144): the core's dialogs in its order (`modelViews`, asked
  off the main thread again after every change and the lock): "Dependency matrix", "Model graph",
  "Model tree" and, where the workspace uses SysML, "Requirements"; its panels (tags, decisions) and
  "New sequence diagram" stay where the app has them. Each read-only, also while locked, every word
  the core's: the tree (`modelTree`, its filter asked again as it is typed), the matrix of the box
  the open view is of (`dependencyMatrix`, "Hide empty rows and columns"; a cell lists its
  connections; made as it is scrolled to, the names of rows and columns kept in sight as on the
  web: 200 boxes held the iPad mini 27.2 26 s as a plain `Grid`, now 0.2 s, the sheet's own
  coming up over that canvas 0.18 s, `MatrixGrid`), the requirements (`requirements`, an owner before what is nested in it). A box
  pressed in the tree, the grid or the graph opens where `boxShownAt` says, its card selected
  (`ModelViewSheet`, `ModelViewsJourney`).
- "Model graph" under View (J98): the whole model as a graph, read-only, also while locked. What it
  draws is the core's (`modelGraph`: each box a node with its type and size, each connection, part
  and deployment an edge with what it says, the key), where each node goes too (`graph_layout`, a
  seeded simulation), asked off the main thread while "Laying out the graph" says so. A press on a
  node keeps it and its neighbours clear (every edge either way, the client's as on the web) and
  fades the rest; a pinch zooms, a drag pans, "Fit" shows it all again; "Open on its diagram" opens
  the box where `boxShownAt` says. "Export" saves it through the share sheet: SVG and
  JSON as the core writes them (`graphFile`, the SVG with the places shown, named after the
  workspace), PNG the app's own picture of the graph, all of it alike (no node in focus, no zoom or pan) on
  white in the light look, at twice its size, under the name the core gives it (the core's PNG is that SVG for the client to paint).
- Hints (J87): the core's panel (`session_editor`'s `hints`, `Session.hints`), asked off the main
  thread again after every answer: a bulb in the bottom bar with the count as a badge (the item an
  icon's width: wider, it is the first the bar leaves out while the inspector takes room), said in
  the core's words ("2 hints", "No hints", "Hints off"), only while the workspace uses a rule set's
  shapes; its panel has each rule set's switch, the core's messages (or what it says without one),
  a press opens the hint's view with its card or line, the pencil ("Open its form") the inspector
  too, and "Ignore here". A switch and "Ignore here" give the core's event (`session_event`): one
  change, said in the history's words. What changes something shows only while editing and not
  while the past is viewed, as Decisions: the app's lock is the session's, so it is not locked
  for the past (that would take "Restore this version" with it).
- What is asked of the view open (menus, comments, badges, Share, hints) is asked again for
  another workspace at the same view and place in the history (`openAsked` names the session); an
  answer that comes after its question was replaced is dropped.
- Focus on one object (J22): each change of the cards selected goes to the session (`select`) and
  the core says what fades and which lines flow (`session_look`'s `focus`, `Session.focus`), off
  the main thread. Veils of paper over the tiles, under the rings: a card at 0.55, a line at 0.35,
  as the web fades them, but a card a perspective's picture draws pale already; the dots run on the
  core's `flowing`, and stand with Reduce Motion or more than 24 (`MANY` of the web).
- The app reads through a session of the core (`Session`, #119): the workspace's history, the
  view open, the reader's lens. A handle is the thread's that opened it, so `Session` is an actor
  on an executor of its own, one thread (`CoreThread`, `Session.thread`) that every session is
  asked on, never the main thread. It is let go of (`session_free`, on that thread) when nothing
  holds it any more: a file opened, or the example, takes its own. Opening a view, drilling into
  a box and a crumb go through its `open_view`; what stands around the view is the session's
  (`shown()`: `session_shown`, the workspace with the view opened, its name and title, the
  breadcrumb, the lens and the boxes it leaves out; with `read_workspace` for every view's
  title, kind and steps). An answer older than the one shown
  is dropped, and what was shown stays until a newer one comes. Measured on the Mac (2026-12-22,
  a drill into Web Shop): 1.0 ms of asks on the main thread before, 1.8 ms on the session's thread
  after, the scene 8 ms off the main thread in both.
- A tap selects; a double tap on a card opens it, into the view the core says
  (`open_view` with `inside_box_id`, `drillDown`, which makes the view inside a box that has none,
  its neighbours around it).
  A double tap, because the first tap must keep selecting at once (design.md): neither
  recognizer waits for the other, so the card is selected before it opens. The second tap and the
  double tap are where the first tap was on the scene (their fingers down within half a second, by
  the touches' own times, not when they are taken, and 44 points apart) only
  where the canvas moved under the finger meanwhile on the same view (`Taps`): what the first
  selects brings up its inspector while editing, and a view fitted is fitted again to the narrower
  canvas before the second tap lands. Where nothing moved, or on another view, a tap is where it
  lands: two quick taps on small cards side by side are each their own. A long press stays
  free for a menu, and VoiceOver, which cannot double-tap a card, has "Open <name>" in the bar for
  the selected card. The breadcrumb leads back out (`Core.breadcrumb`), at the left of the bar,
  every crumb a button, `crumb: <label>`, the last one the view shown (selected). A view added
  inside a box (Checkout inside Shop API) has the crumbs down to that box and its name as the title.
- Search (the magnifier in the bar, ⌘K; the web's `ObjectSearch.vue`): every box a view shows,
  on the view open if it is there, else on the first view that shows it, found by a part of its
  name whatever its case, the first 50, with the core's title of its view (`read_workspace`)
  where that is not the view open, else what it is (`KIND_LABEL`). Which box matches is the
  web's rule in TypeScript alone (DiagramEditor.vue's `searchable`, `viewShowing`), not the
  core's; `Search` is its plain equivalent for display (Swift's `lowercased`, not JavaScript's
  `toLowerCase`). A tap opens that view through the session and selects the card; where it is
  not wholly on the screen or the zoom is under 0.6, the view zooms to it, 1× at most, the card
  in the middle (`CanvasView.reveal`). Results are buttons `found: <name>`.
- The reader's lens ("Tags" below, the web's "Tags and perspectives", J12, and its sticky notes,
  J69) is the session's (`session_set`, `Session.set`), not a change of the workspace, and stays
  from view to view: tags focused on ("Focus Shop": only the boxes with one of them), tags hidden
  ("Hide Shop"), a perspective of one tag group, sticky notes hidden; each tag with how many boxes
  have it ("2 boxes"). Which boxes it leaves out is the session's (`session_shown`'s `hidden`);
  the canvas is drawn with them, the group as the workspace holds it and `notesHidden`
  (`Lens.input`) in the display list and the core's scene, so the cards, their lines, the key, the
  minimap and VoiceOver's elements follow, and the core's key is the lens's. Under a perspective a
  card's element says its tag ("Customer, Person, Team: Shop"). While a tag is focused on, hidden
  or a perspective is on, "Tags" in the bar is filled and named "Tags and perspectives, on" (the
  web marks its "Model views"; a bar's button takes no value, so it is in its name); "Show all"
  in the panel, or held on "Tags", leaves them all (the web's `clear`, notes hidden stay). A view
  whose every card the lens leaves out says "The tags leave out every card of this view." with
  "Show all": the web says its empty view's "Nothing here yet. Add something from the bar below."
  there, which is not true of it. The search finds a box the lens hides, as the web's does
  (`searchable` reads where a box stands, not the lens); its view opens with nothing selected.
  Editing, the panel renames and deletes a tag or a group ("Rename the tag Shop", "Delete the tag
  group Team", TagsPanel.vue's words; the tools `rename_tag`, `delete_tag`, `rename_tag_group`,
  `delete_tag_group`), each a change said in the history's words; a delete asks nothing, as undo
  takes it back. Locked, neither is offered (J66).
- The key ("Key" below) is the core's key of the view open as the reader sees it, read through
  the session (`read_diagram`'s `key`, `Session.key`) when it opens and again for another view or
  lens: each entry's words and what the workspace says it means, an element each, `key: <words>`.
  Its sign is the one the core's display list draws in the key under the diagram (the group with
  `data.key-sign`, `Picture.sign(of:)`), painted by `Painter` in the canvas's theme at the size of
  the text (`@ScaledMetric`). Editing, an entry is a button, "What Person means", its words with a
  pencil after them (J92, CanvasKey.vue): a press asks for the meaning ("Meaning of Person"), "Keep"
  says it with `set_key_meaning`, one change in the history's words, empty words take it off; the
  key is read again with the history's place. Locked, the entries are no buttons. The field says what C4 means by
  a kind until something is typed, else "What it means" (`session_editor`'s `key`, `KeyWords`, read
  once: `about[id] ?? asks`).
- Share (the bar's right, J5, J135, J80): what the core's `exports` offers on the view open, in
  its words, order and file names, and the app's own PDF after the PNG; disabled where the core
  says there is nothing to export (`ready`). Every format but the PNG is the core's: the text ones
  `export_diagram`'s ("LLM" its `markdown`, the whole workspace, named after it: the workspace's
  name is told to the session, `session_set`'s `name`), the Viewer's file `viewerFile`; a file
  that could not be made said in the core's `failed`. Through the system's share sheet,
  made off the main thread, the button a spinner meanwhile. SVG is the core's `export_diagram`
  through the session and its lens; the session is given the page's faces (`Faces.platform`, each
  file a `data:` URL, once a session) and the workspace's icons (`Icons.urls`) first, as the web
  gives its page's, and the SVG carries those it uses. PNG and PDF are the picture shown painted
  by `Painter` in `Theme.light` (the export's palette.ts) on the export's canvas: the PNG at the
  web's `pngScale` (twice, at most 16 million pixels and 16,000 a side: the example's Overview,
  2664 × 1592, is 1.94 times), the PDF one page of the picture's size with text as text. The
  files take the name the core gives the SVG (`overview.svg`, `overview.png`).
- The bar: the breadcrumb at the left (a menu of the crumbs under the last one where the width is
  compact, `Trail`, which shows the view's title, cut short, and its sign: a toolbar draws a
  `Label` as its icon alone); Search, View, Share and More (Open a file, Notices) at the right; below, what is
  selected with Open, Fit, Tags and Key. The title is the session's (`read_workspace`'s `title`, the web's `viewTitle`):
  "Overview", "Shop API: Checkout"; so are the names in View (`view: <title>`). Where the bar is
  compact the title is left out and the trail says it. `BarJourney` holds every control pressable
  and apart, upright and on its side, and takes its picture on its side with `XCUIScreen.main`
  once two pictures in a row are the same: `app.screenshot()` of an app on its side comes back
  drawn half across, however long one waits.
- The minimap (`Minimap`, `MinimapView` on the canvas; the web's J45, `minimapShown` in
  DiagramEditor.vue and xyflow's MiniMap): in the top right corner while some card or the frame of
  the opened box is out of sight, never over a view that fits; not on an empty view, a flow or an
  interaction (the core's `kind` of the view, `read_workspace`), nor in a window under 640 wide or
  500 high (the web's `max-sm` and `max-height: 499px`: a phone, a phone on its side). 180 × 120,
  xyflow's picture: the cards and the part on screen together, met and centred, 20 of its units
  of room; the cards grey, the selected one in the primary colour, the frame dashed, a veil round
  the part on screen, in main.css's colours of `.canvas-minimap`. The cards are drawn once a
  scene, in the scene's units; a pan or a zoom only moves that picture and the veil. A tap brings
  the middle of the view there, a drag carries the part on screen along; the zoom stays. The frame
  is the core's scene's `boundary`.
- Playing a flow (the web's J13, FlowSteps.vue): on a view whose kind is `flow` its steps stand
  in a panel (top right; at the bottom where the bar is compact) as the core reads them
  (`read_workspace`'s `steps`: number, words, technology, the boxes at its ends in its direction),
  with "Play flow". Playing says "Step 1 of 5", the step's words and its ends in a status
  (`Flow step`, announced to VoiceOver), marks the step in the list, and on the canvas brings out
  its two cards and its line, the scene's line `flow <from> <to>` (`Session.Step.line`,
  `Scene.route(id:)`), the rest stepped back behind a veil of the paper at
  0.45 (a card at 0.55 as the web fades it; the web fades a line to 0.35, here 0.55 too), dots
  running on the line, layers over the tiles. A played card's element says "In step 1". On and
  back with the buttons or the arrow keys (key commands of the canvas, ahead of the scroll view,
  which takes the arrows to scroll), Stop or Escape (`.cancelAction`) ends it, and so does another
  view, as on the web, which plays a flow on its own view only. XCUITest's Escape does not reach
  the app on the simulator (its arrows do, 2026-12-22, three tries): Escape is not in a journey.
- Flows made and changed (the web's J13): "New flow…" under "View" while editing asks a title in
  the web's words and opens the flow at once, with no steps (`create_flow`). While editing, each
  step in the list has the web's buttons: "Edit step 3" (its text, technology and "Reply: the
  other way", `edit_flow_step`), "Move step 3 up" and "down" (`move_flow_step`) and "Delete step
  3" (`delete_flow_step`); each is said in the history's words, clear of the steps beside the
  canvas, and one undo brings it back. "Add step…" under the steps opens the web's form: the
  connections it goes along (`session_editor`'s `steps`, `Session.stepOffers`), those elsewhere in
  the model only for a word typed in "Find a connection", "Reply: the other way", its text and
  technology; added last (`add_flow_step`). A line drawn on the flow ("Connect to…", then a tap on
  the other card) picks the connection instead of making one (`session_look`'s `connected`,
  `Session.stepPicked`): "Add step" opens with it chosen, a reply where it was drawn the other way,
  the step's text next; cards not connected are said in the core's words.
  A fit keeps the cards clear of the panel (`CanvasView.panel`: the largest part of the canvas
  beside it), as the web fits a flow beside its list of steps.
- Read through as a user (`ReadThroughJourney`, 2026-12-22): Apple's accessibility audit
  (`performAccessibilityAudit`) on what is ours. A line's element is at least 44 points either
  way on the screen round its spot at the zoom shown (`Tiles.zoom`): a straight line's own box was
  a few points thin, under the audit's least hit area. What is selected is in the primary ink:
  the secondary one failed its contrast on the bar's glass. At the accessibility text sizes the
  search says where a box is under its name, the steps' panel is 480 wide and Stop is its sign
  alone (its word broke letter by letter); the audit finds no text cut short there. The system's
  bar (crumbs, "View") keeps its own font sizes and its glass's contrast: the audit's words on it
  are the system's. ⌘K from a keyboard opens the search. The canvas's other keys (J35) are the
  core's `key` (`Session.keyDeed`, the web's keys.ts): each press the canvas does nothing with itself
  is asked of it by its web name (what is typed, Shift included, unless ⌘, ⌃ or ⌥ is held: "/" on a
  German keyboard's ⇧7; `Session.KeyPress.typed`) and handed on all the same; N or / opens "More libraries" of "+"
  (the bar's "+" is a menu no key opens), ⌘D copies the cards selected, ⌘G (claimed by a key command
  with priority, as the system's Find Next has it too; on iOS 27.2 its "g" reached nothing of the
  app in 3 of 4 journeys, so ShortcutsJourney does not hold it) opens the form of "Group" (a
  sheet of the app's, the inspector open or not) or says on the error card why there is none, C places a comment, ⌥↑ goes up a
  level; ⇧A arranges by its button's own shortcut. Locked or in the past the core offers none that
  changes anything. The Delete key waits (XCUITest's press never reached the canvas). Escape does not reach the app from
  XCUITest, a key string or not (two tries). Reduce Motion and Split View are not driven by
  XCUITest; the compact width is the iPhone's, which the journeys were read on.
- Contrast in the read-through: the audit proposes, the pixels decide. A contrast issue on an
  element of ours counts where its own picture measures under 4.5 : 1 (WCAG's limit for text of
  any size; its background the most frequent colour, its text the colour furthest from that over
  at least 6 pixels, `Pixels.contrast`); each issue is kept with both screenshots, both frames and
  the audit's words, and one the pixels overrule is named in the test's log. Measured 2026-12-23:
  the audit refused "Colour" (white `#ffffff` on `#272c2f`, 14.12 : 1) now and then while the
  window's bottom edge cut its row off, since a person has no technology row; the inspector is
  then scrolled and audited again, so the row is read whole. Mutants: "Colour" in `.tertiary`
  2.26 : 1, in `.quaternary` 1.79 : 1, the Name row in `.quaternary` 1.78 : 1 fail every time
  (3 runs each); unchanged, 6 runs of 6 pass.
- 500 boxes (a grid of 25 × 20): the core draws the view in about 110 ms on the Mac (the display
  list and its text, `Picture.of`; the scene 5 ms, `session_shown` 10 ms, `read_workspace` 2.5 ms),
  off the main thread; a 512-point tile paints in 0.1 to 3 ms, and a pan only moves tiles drawn
  before. On the iPad simulator the app opened such a file 8 s after its launch, the example's
  first; a switch measured through XCUITest took 2.9 s, most of it XCUITest reading 500 elements.
  XCTest's scroll metric gave no number on the simulator.
- A view fitted and untouched since (no drag, pinch or search) is fitted again when the canvas
  changes its size, turned on its side or back; one the reader moved keeps where it is.
- A workspace's file opens from Files ("Open in", `onOpenURL`) or "Open a file" in the bar (the
  picker): the core reads it (`Core.readWorkspaceFile`) and plays its entries into a new
  session's history itself (`session_open` with `entries`, `Session.open(file)`), off the main
  thread; the changes older than the last 1,000 are where that history starts. A file the reference refuses shows its words on the error card; what was open stays.
  The journeys hand a file over by its path in `DRILLGRAM_OPEN_FILE`, the way "Open in" does:
  Files' picker is not driven, only that it comes up.
- A workspace from nothing (the web's J58, J161): "New workspace" under "More" asks its name in
  the web's words and opens an empty Overview, unlocked (`Session.new(named:)`). "Clear workspace",
  apart at the end of More (J43), greyed as the web greys it (a change in the log, an object or a
  connection), asks first in the web's words ("Export workspace" makes a copy), for a file of Files
  saying that the file itself is emptied; then `Kept.clear()` empties its file once its writes are
  done (the folder's `DELETE …/log`, a person's file written anew by `keep_rule`'s `file`), and a
  session of nothing under the same name takes the place of the open one, written by the same.
  "Rename workspace" changes it; one in a file has it changed there (`keep_rule`'s `rename`, `Keeper.rename`), the
  file's own name in Files kept. One in no file (a new one, the example) is kept by the app from
  its first change on, in its folder of workspaces (Home, J132: `Application Support/Workspaces`,
  a file `<id>.drillgram.json` each, made and listed by the core's folder server, `keep_ask` and
  its steps, `FolderServer`; the notes of how far each file was counted and when it was opened in
  `Workspace notes` beside it, not in it, so that git or a sync tool keeps the diagrams alone; a
  file the core does not read is no row, left as it is, and named with why on one card of Home,
  once, until the words change or it reads: `FolderServer.unread`, `unreadSaid`,
  `HomeNotes.nameUnread`, the web's `nameUnread`), so
  that it outlives iPadOS ending the app; a new one is kept there at once, as the web keeps it
  (J165); the one opened last opens again at the next launch, and the bar says "In this app only".
  What is to be written of a workspace belongs to its writing, not to the screen (`Kept`: its file,
  the entries not yet written, its file made or not): another workspace taking its place asks
  nothing and leaves it to finish, and the one left is on Home; a failure is told to it alone, its
  card naming it with "Save a copy" of every change, one card after the other. A session and what
  writes it are set together (`Keeping`): a change writes into the workspace it was made in, also
  when it ends after a switch. One of the folder opened again, and Home's list, wait for what is
  still being written of it (`FolderServer.settled(for:)`). A rename waits for its writes too, and
  one kept nowhere yet is made with the new name: never a second file. Only one the app could not keep asks first
  ("Save to Files", "Don't Save"). "Save to Files" keeps it in the file saved from then on; its copy
  in the folder goes once its writes are done and that file holds every change, else it stays and
  that is said. What the app kept in its one place before Home (`Keeper.inThisApp`) is moved into
  the folder whole once it opened; that one place alone is put aside when it does not open (the
  next change would write over it). A file of the folder that does not open stays where it is: at
  launch the example opens meanwhile, from Home the open workspace stays, and a card says why. A
  folder or a note that cannot be read is said, not taken for none.
  Home has "Start something new" (J160, J164, the core's `example_rule` `start`): on a first visit
  its tiles first and Recent last, once a workspace was opened Recent first and the tiles folded to
  "Blank workspace", three examples and "All examples"; "Blank workspace" asks nothing and makes
  "Untitled" (the core's `untitled`), an example's tile a workspace of it, which starts there, Undo
  off (J175 step 1, `Session.fromExample`); both kept in the folder at once. Home shows pictures
  (J160): an example's tile its diagram, a row of Recent its workspace's Overview (the core's
  `preview`, said by its name), each asked for when its row appears and shown as it is drawn, read
  and drawn outside the store and off the main thread no larger than a row shows (`RowPicture`,
  `Pictures`: 48 kept, the least used going first, drawn anew when its file changes or the colours
  do), nothing more read or drawn once its row is gone; a file whose content is not on the device
  gets none, and nothing is fetched for it; one that cannot be drawn leaves its row without one. Recent and the tiles show as
  soon as the folder is read, each part failing in its own place, the catalogue after (built once).
  A row of the folder has a star ("Favourites" lists the starred, the core's order and words) and
  "More for …" with Duplicate and Delete (J132 step 3, J165, the core's `rowWords` and `copyName`):
  a copy goes beside it in the folder, its log with ids of its own, said with "Open"; a delete asks
  first, takes the row off at once and deletes for good only when its own note goes (each note its
  own five seconds, one above the other), counted while a window of the app is active (going inactive
  ends the count, coming back starts the full time anew), "Undo" on it bringing it
  back meanwhile, also once Home is closed (`HomeNotes`, in the Kit with its clock given, one for all
  the app's windows); carried out, it stays off the lists. A workspace open in any window of the app
  is not offered for deleting, and not deleted if it is open when its note goes: it comes back and a
  card says so (`OpenWorkspaces`). A failure is said on a card at the top right of Home while it is open (else of the screen), each
  time, in the core's words; notes and failures are announced for VoiceOver. A delete waits for the
  last writes of the workspace first. The app
  ended by iOS before a note went deletes nothing: the workspace is still there at the next start, the
  safe side. A copy is one at a time, says it is working, and waits for the writing of what it copies.
  A file of Files is only taken off Recent, never deleted.
  "Home" under More lists "Recent": the folder's workspaces and the workspaces' files opened from
  Files or saved there, the one opened last first, each with when it was opened, both the core's
  (`home_ask`, `HomeLists`); a row opens its workspace. A file is on Recent by a bookmark, which
  follows it where it is moved (`RecentFiles`, `Recent files.json` beside the folder); one its
  bookmark finds no more, or no longer readable, says so on its row in the core's words
  (`home_ask`'s `fileSaid`) and offers "Remove from Recent", which takes the bookmark and never the
  file. Gone only where the file is not there; a bookmark that does not resolve otherwise (a provider
  offline, the permission lost) does not open from here. A bookmark is resolved without UI and
  without mounting, nothing is asked of the file before access to it starts, and it opens by the URL
  the bookmark resolved to, which carries the permission (`FileAccess`, the tests hold the order of
  the calls). **Never seen on a device**: files outside the app (iCloud Drive, On My iPad) on Recent
  are untried until somebody opens them there. A file opened again waits for its last write, by its
  URL (`Kept.settled(at:)`); a rename shows on its row at once; a list of files that does not read is
  said, and the folder's workspaces are shown all the same.
  The journeys give the place to save by its path in `DRILLGRAM_SAVE_FILE`, as the picker would
  answer, and start with nothing kept (`-DrillgramForgetKept`, a debug build alone). What the app
  kept that does not open is put aside as it was (`Keeper.putAside`, into "Did not open" beside
  it, the time in its name) before anything is written in its place; a card says so, the example
  opens instead, and "Save what did not open" under "More" gives it to Files, after which the app
  forgets it. `DRILLGRAM_KEPT_FILE` puts a file where the app keeps one, for the journeys.
- The history (the web's J31, J149): "History" under "More" lists every change in the history's
  words with its time (`read_history`, 100 at a time, `Session.history`), with the timeline; a
  change picked, or the timeline, goes there (`move_history`'s `go_to`, `Session.go(to:)`). Before
  now the past is viewed: a bar over the canvas says "Viewing change 2 of 4" ("Start of the
  history" at 0) with "Back to now", and nothing changes (`editing` is unlocked and not the past
  viewed); Undo and Redo step on as ever, and now reached ends it. After an undo the history says
  "A change now drops the later change.": an undo is no look back. The history opens with its
  current change in sight, as the web's keeps it. "Restore this version" on the bar asks first in
  the web's words, with how many later changes go, and drops them for good (`session_editor`'s
  `restore`, `Session.restore`); disabled while locked.
- A sequence diagram's panel (the web's J107, InteractionPanel.vue): beside the canvas its messages
  in the web's words ("1. placeOrder()", "Buyer → Shop · Synchronous call"), each with "Edit
  message 1", "Move message 1 up" and "down", and "Delete message 1"; "Add message…" asks From and
  To among the lifelines, its kind and, where the lifeline it goes to has some, an operation, in the
  core's words, its text, and "At" on a timed diagram (`session_editor`'s `interaction`,
  `read_diagram`'s interaction, `add_message`, `edit_message`, `move_message`, `delete_message`).
  Under them its fragments ("alt [paid] [else]"), each with "Edit fragment alt" for its guards (not
  on a ref) and "Delete fragment alt"; "Add fragment…" asks its operator with the core's help and
  what it asks: operands each a guard and its messages ("Add operand"), or for a ref the
  interaction, picked or a name only (`add_fragment`, `edit_fragment`, `delete_fragment`).
- Comments (the web's J17): "Comment" in the bar, then a tap where it goes, on a card or beside it
  (`CanvasView.placingComment`, a tap of the scroll view beside the diagram too); the form asks
  the name with the first comment only and keeps it (`DrillgramCommentName`, forgotten with
  `-DrillgramForgetKept`). A comment is a pin over the canvas (`CanvasView.pins`, a button at its
  tip's place, which the core says: on a card where the card is now), the first letter of its
  author's name in a hue that goes with the name. A pin opens its thread: each comment with author
  and time, a reply, "Resolve" and "Delete". "Comments" under More lists the open ones and the
  resolved, to reopen. Each is the core's (`session_editor`'s `comment` and `comments`,
  `Session.comment`): no change of the diagram, taken while locked, kept for the file
  (`session_noted`). A comment or reply not taken keeps its text, and the form says why at its
  field; the core refuses none the forms can send, so the journeys stand one in with
  `-DrillgramRefuseComments started|replied` (a debug build alone reads it). A pin says where it
  is to VoiceOver ("On Web Shop", "2 comments, on the canvas"). Escape lets go of the comment being
  placed (its Cancel, `.cancelAction`) and of a thread or "Comments" open; no journey holds that, as
  XCUITest's Escape does not reach the app on the simulator (2026-12-27 again). Not yet: a shared
  session's names.
- Imports (the web's J182, ImportMenu.vue): "Import" under "More" while editing offers the formats
  the core gives, with their names, hints, groups and examples
  (`import_rule`'s `formats`, `ImportRule`; the app keeps no list of its own); the form takes the
  diagram typed or pasted, or a file opened into the field ("Open a file": any file, as the web's
  "All files", for the core reads a text as what it is, whatever its name), and "Import diagram" asks the core first what the text is read as, whichever
  format was chosen (`readAs`, J182: a file of draw.io's given as Mermaid is read as draw.io), then
  brings it onto the view open as one change (`Session.importDiagram`, `importSysml` for SysML v2),
  said in the history's words. A refusal for what a text is stands at the field, and no tool is
  asked. Where the core reports what came and what was left out, "Imported from draw.io" says it,
  named as the text was read; what is no such diagram is said at the field in the core's words, and
  the form stays. The journeys give the file by its path (`DRILLGRAM_IMPORT_FILE`). SysML v2 (J141)
  comes last, with "Import model": the lines whose names find nothing are said after it
  ("Imported from SysML v2"), a text that does not read at the field in the core's words for the
  field (`sysmlRefused`: its line and column and "Nothing was imported: mend the text and import it
  again", or for words that start no SysML the plain "does not read as SysML v2", J175). Its "Open
  files" picks several and "Open a folder" a folder with the folders in it (J150): which of them are
  read and in what order the core says (`sysmlFiles`, by their names, a folder's by their paths with
  its name first, its README and hidden files left out); one picked alone goes into the field; the
  rest are listed, each with an id of its own, and read as one model (`files`); one that does not
  read is named at the field by its path, two of one name in the core's words. The journeys give
  them by their paths, one a line (`DRILLGRAM_IMPORT_FILES`), and a folder by its path
  (`DRILLGRAM_IMPORT_FOLDER`). A text too long to show (J197, the core's `shown`: over 50,000 UTF-16
  units) is named in place of the field with its size, a file's (one picked alone too) by its bytes
  on disk, a paste over the whole field as "Pasted text", and read whole; "Paste text instead" brings
  back what was typed before. A line it does not read is said by its name (`named`; a SysML v2 file
  is read as a file, which names it, and asks for the file to be mended, or, starting no SysML, says
  so as the field does). The field is a `UITextView`
  (`ImportField`) for its delegate sees a paste before it is laid out: one past `fieldAtMost` over
  the whole field is not inserted but named. A 4 MB file in a `TextField` held the main thread
  14.5 s; 50,000 units of text with spaces on one line, 61 ms, as much as 200 (one word of 50,000
  letters, 103 ms). The journeys paste by the field's edit menu: XCUITest's ⌘V was lost once
  per field on iPadOS 27.2 and asked about by the system on 26.5, and text typed by its keys turns
  the keyboard to a hardware one's bar, which the next touch turns back, moving the sheet under it.
  Not yet: Miro. Examples (J90, J175 step 2): "Examples" under "Import" where
  the core offers it (`session_editor`'s `examples`, `Session.examples`), a sheet with the core's
  words at once and then the catalogue in its groups (`example_rule`, `Examples.catalogue`, read off
  the main thread), each example's name, what it shows, its views and the picture of its Overview,
  drawn off the main thread as the web's DiagramPreview draws it (`Examples.picture`); "Add" brings
  it in as one change (`load_example`), said in the history's words; where none can come onto the
  view (a flow, a System Context view, an interaction) the core's `refused` is a card and no tool is
  asked. Every file opened is read off the main thread (`ImportFiles`), its security scope (a
  folder's for all its files) held until it is read, a folder with a part that cannot be opened
  refused ("Drillgram could not read the files: …"), never read in part, the button spinning from then on: a second
  press starts nothing, and the form closed drops what comes late. One opened for draw.io is read by
  the core as bytes (`Core.drawioFileText`): a `.drawio.png` puts the diagram it carries into the
  field, a PNG that holds none is said at the field.
- "From other workspaces" (J99) is the core's: its menu (`session_editor`'s `gather`,
  `Session.gatherMenu`), the tool `gather_workspaces` or `update_from_sources` asked in rounds
  (`Session.call`: it wants the workspaces, then what those chosen say), each chosen one read from
  its file once its writes are done (`landscape_of`) and the words after (`gatherSaid`). As the
  web's `readLandscapes`: no log read is gone, `unported` is of a later version, anything else
  broke; what reads comes in as one change, the rest is said by name, and where none reads nothing
  changes (`Gathering`). The tool refuses unread names, so they are said by `gatherSaid` and left
  out of what it is given; `later` and `broken` are left out when empty, as the core says a card
  for each given. In the app it is under "Import" on the Overview: a sheet that lists the folder's
  workspaces and the files on Recent that are found as it opens (`Gathering.others`), "Gather"
  spinning while they are read; each card said is shown after the one before (`cardsWaiting`), the
  problem stays in the sheet. `DRILLGRAM_FOLDER_FILES` (paths, a line each) puts workspaces in the
  folder before launch, for the journeys.
- Views (the web's J51, J94), under "View" while editing: "New view…" asks a title and "Start
  with the cards of this view" (on, as the web has it) and opens the view at once (`create_view`);
  an added view is renamed ("Rename this view…", `rename_view`) and deleted at once, said with
  "Undo brings it back" (`delete_view`); the first view is neither, as the core refuses it. A card
  left off a view (`leave_off_view`) is listed under "Left off this view" and shown again from
  there (`show_on_view_again`). "Notation" (the web's J89, J117) says the view's own or the one
  taken on from around it, as the web's button does, and offers what the core offers
  (`session_editor`'s `notations`, `Session.notations`): any shapes or as around it, and C4, then
  UML's and SysML's groups, each a submenu while the workspace uses none of its language and a
  section once it does; a pick is `set_view_notation`. A submenu takes no `.disabled`, so while
  it may not change it is a disabled item of the same words. Last in each group "New sequence
  diagram…" or "New SysML sequence view…" (the web's J107, J146) asks a title in the web's form and
  adds it (`create_interaction`), opened at once, the view's notation as it was. On a SysML view
  "SysML view…" under View (the web's J147, SysmlViewForm.vue) edits its doc, aliases, filters and
  viewpoints, one a line (`create_view` with `view_id` and `sysml`, `Session.saveSysmlView`): the
  boxes a filter leaves out leave the view; what does not read is said at the field the core's words
  name ("The alias …"). Over them "Is a" and "A view of", the core's choices (`session_editor`'s
  `sysmlView`): one that waits is said with why ("view def waits: A view def exposes nothing …"); a
  change of either is saved with the rest (`create_view` with `sysml.metaclass`, `inside_box_id`,
  "" for the Overview). The form opens at full height. The web's form has no type or rendering field.
- Editing (stage 4.4, the web's J66, J37, J4, J125, J151, J88, J94): a workspace opens locked
  (`session_set`'s `locked`, `Session.lock`), the file and the example alike; "Edit" in the bar
  unlocks it, "Lock" locks it again (the web's words: "Look at the workspace without changing
  it"). Every change is a tool of the session (`session_tool`, `Session.change`, the agent's
  tools), so the app has no rule of its own about what a change does; a refusal is said on the
  error card in the core's words ("Input validation error: …"), and `{changed: false}` as
  "Nothing changed." (a name the core trims to what it was). Where the web's editor dispatches an
  event of its own rather than a tool's (Delete's `cardsRemoved`), the app gives the session that
  event (`session_event`, `Session.event`), recorded as a tool's change, a person's. Every ask of the session, a view or a change, goes through `Changes`, one after
  the other in the order asked, so two presses keep their order; while one is under way the bar
  shows a spinner ("Changing") and Undo, Redo and Delete wait.
- While editing, the inspector (`.inspector`: a column beside the canvas, a sheet where the
  width is compact, which leaves the canvas and the top bar to be pressed up to its lower
  detent and carries its own 'Delete "Customer"', as it lies over the bottom bar) shows what is
  selected; an empty field says "None". UIKit keeps the split view's columns in the scene's saved
  state and on iPadOS 26 brought the inspector's column back empty at the next launch (11 of 20
  runs of EditJourney's two trips to the background): until something is selected,
  `InspectorColumn` takes down a column UIKit brought back (`hide(.inspector)`).
  `application(_:shouldSaveSecureApplicationState:)` does not reach it: that is the opt-in of
  view controllers' restoration, which the app never made. A box: Name, Technology where its kind takes one (the
  core's `kind_details`, the web's `kindDetails` that its form shows: not a person, not a software
  system; code's language is its Technology here, picked from a list on the web), Description
  (lines of Markdown, with the pad below), Kind (the web's `KIND_LABEL`, `Kinds`), its colour (the web's swatches, "No colour"
  first) and its tags ("Team: Shop", "Untag …", a group and a tag to add, `tag_box`). A line: its
  Label and Technology, and its direction, "From Customer to Support Desk" (neither the model
  nor the core has a change that turns a line round). A field is sent when it is left or Return
  is pressed and differs from what the workspace says, and says the workspace again after every
  answer. A tap on the canvas takes no keys from a field: the inspector's form is made anew for each
  selection (it kept the first card's text in the second's field, and would have sent it there),
  and what is typed and not sent the app holds (`FieldEdit`), a field's text and a table's rows alike:
  held where the text is written (not when UIKit writes the same text again as a field lets go), none
  once it is the saved one again; sent for its own card as the selection moves, the workspace is
  locked, another view opens, before the past is looked at and before another workspace (then it is a
  change not saved yet, and "Save the changes…?" asks); dropped as that card is deleted, a step
  undone or another session comes, so nothing goes to a box that is gone or to another workspace. A
  table's rows go into the queue of changes at once (`saveColumns`, `take` asked inside), so that a
  Lock pressed after them comes after them. A box gathered from other workspaces (J99) has them read only, with the web's note of
  where to change them. A line the view lifts from inside its cards is changed on its own view.
- Adding (the web's "Add shape", J41's palette and J37's "Connect to…"): "+" in the bar offers
  the core's libraries that have a tab, in its words and order (`session_editor`'s `shapes`,
  `Session.shapeMenu`), the libraries picked kept newest first and those picked on the view given
  back; "More libraries" every library and the core's search (`shapesFound`), Code's languages
  among them (J46). "Change kind…" in the inspector (J122): the core's kinds by library, what the
  box is now, one it cannot become with why (`kinds`);
  `add_box` without a place puts a box named as its kind where the core puts it (the engine's
  room since #119's arrange), selected and brought into sight, the inspector's Name field taking
  the keys with its words selected, to type over (a second change; the web asks the name first).
  An alert that asked the name first, raised from the menu's press, was now and then taken away
  with the menu (1 of 76 journeys, 2026-12-22): nothing is presented between the two. An empty
  name is the core's refusal. Inside a box what is added is the
  box's: the session's view is the one open. "Connect to…" in the inspector of a box: the card
  tapped next, or found with "Find a card" (the view's cards by name, the web's
  ConnectToDialog), is the other end (`add_relationship`); the new line is selected, its label
  next in the inspector, which takes the keys: what is typed is its label (from "Find a card" once
  its field has let go of them: both at once laid the keyboard's window out on a thread of the
  tiles, which stopped the app); "Cancel" leaves it. Two cards from outside the box a view is of are
  refused in the core's words. The web asks the label at once; here it is the inspector's field.
- A table's columns (J56): a box with the shape "table" has a section "Columns" in the inspector,
  as the web's ColumnsField: a row each, its key by the core's signs (`session_editor`'s
  `columns`), its name, its type (the core's offered in a menu beside it, any typed) and a button
  that removes it; a row to start with, "Add column" one more. Return in a type, or in a name,
  saves and starts the next row. A name is a vertical field shown on one line, so that a line break
  comes to the app: only what came in (`DatabaseColumn.typedIn`, the text against the name before,
  as the web's paste gives the core what was pasted) goes to the core (`columnsPasted`); lines it
  reads as columns take the row's place, the last one gets the cursor; a line break alone is Return,
  taken once though the field sets it twice. Saved with `edit_box` as the core takes the rows
  (`take`: none without a name; a key or type not said left out, as the tools refuse an empty one),
  when a field is left, a key picked or a row removed: what is held is sent, once (`FieldEdit`, as
  for any field); left after an undo or a delete, nothing is held and the table's rows show again. A
  row's reads are safe once it is removed. Backspace in an empty row
  does not take it away yet. `DatabaseColumn`, not `TableColumn`: SwiftUI has one.
- Docker Compose (J100): a Compose file is imported as the core imports it (File, Import, its
  format "Docker Compose"). "Compare with Docker Compose" in the inspector of a software system whose
  card has containers (the core's scene, `containers`, as the web's card menu offers it) opens the web's
  panel as a sheet: the file pasted and compared by the core (`compare_with_compose`), three lists in
  the web's words ("Not in the model", "Different", "Not in the file"), "Add" (the box opened, the
  service added as its container with the file's technology and description, `add_box`) and "Update"
  (`edit_box` with the file's technology) while it may be changed, each one change; a press on an
  entry opens the box with that container selected. Compared again with every answer, so that the
  lists follow the model; a file the core refuses is said at its line under the field. "Open a
  file" puts a Compose file from Files into the field, read off the main thread as the import reads
  one (the journeys give it by its path, `DRILLGRAM_IMPORT_FILE`).
- The quick menu (J34): a long press, or a secondary click, on a card or on the paper between the
  cards opens what the core offers there (`session_editor`'s `quickMenu`, asked as the menu opens, a
  deferred element; the card is the one the core's press says): on the paper the shapes this reader
  picked last (the app keeps them, from "+" too, the latest first; on a pick from the menu that one
  first and the menu's other shapes after it), the plain box where there are none, "Add existing
  object"; on a card Open where it opens, Edit (its inspector), Icons (the inspector's sheet, as the
  app's own), Connect to… and Delete. Locked, nothing on the paper, Open alone on a card. A shape is
  added as "+" adds it (`addShape`: in sight, beside the card selected), not at the press's point.
  The journeys forget the shapes picked at launch (`-DrillgramForgetKept`).
- A line drawn by hand (J194): the one card selected while editing has a dot where the core puts
  its handle (`session_look`'s `connect`, its `from`: the middle of the right side), reaching 22
  points round it but never more than a quarter of the card, as a corner's handle. A drag from it
  draws the line at once to the finger, then from where to where the core says, with a ring on the
  card that takes it (`makes`); within 40 points of the canvas's edge the view goes along, no further
  than the scroll view allows (`Moving.pushed`; the web's canvas has no end and runs on); Escape
  calls it off. Let go (`connected` with the clock): one change, said in the history's words, the
  line selected and its label next as "Connect to…"; on a flow the step along it (J13); on a sequence
  diagram the form of "Add message" with its two lifelines; a refusal on the error card; on the empty
  canvas nothing. LineJourney holds the edge: zoomed in, a line held there reaches the row's last
  card, out of sight before, and joins it (it waited for the scroll view's room to be the canvas's,
  `keepRoom`).
- The fields of Markdown (a box's Description, a sticky note's Text; a decision's later) are one
  view, `MarkdownField` (#122): a `UITextView`, every edit through `UITextInput` so that undo and
  autocorrect see it, one undo step a press. Over the keyboard a bar: Undo, Redo, Link, "Aa",
  "+ lines" and, apart, the round button that ends the typing ("Done typing"). "Aa" and "+ lines"
  put the pad in the keyboard's place, two pages (headings, marks, lists, indent, link, return;
  the line moved, blocks, the cursor, the line deleted or selected), the same key again brings the
  keyboard back. What a key does is `MarkdownPad` in DrillgramKit, pure functions of text and
  selection, never inside a letter; `MarkdownPadTests` read each key's result back from the core's
  picture. Return in a list item, the keyboard's too, starts the next item, in an empty one ends the
  list with a blank line (else Markdown reads the next line into the item). Cmd+B, Cmd+I, Cmd+K. The
  table is dimmed: the core here does not size a card with a table (`unported: the room of a
  table`). Keys at least 44 points, as large as the text asks while their row still fits the window;
  signs at most 28 points. Turned or switched light or dark with the pad up at the accessibility
  text sizes, the app crashed while the canvas was a tiled layer (its commit from its own thread
  laid the keyboard's window out there); it draws its own tiles now (`TileKeeper`).
- A card's accessibility value is its text as the canvas reads it (`plain_lines`), or "In step n"
  while a flow plays it.
- On the phone the inspector's sheet lies over the bar: it has Undo and Redo of its own at its top
  ("Undo in the sheet"), as it has its own Delete. The journeys pull it down by a finger held on
  its bar to the window's foot, once it and the menu before it stand still: XCUITest's flick
  (`swipeDown`) was now and then not taken (1 of 4).
- The live picture (#105, part 1 of the canvas on it): `LivePicture` keeps the session's open view's
  picture in the core (`keepPicture`, on the session's thread, measured by the core), kept up after
  each change by the pieces the core says are gone or to be painted anew, decoded there into what
  `Painter` paints (`pieces`, by ids, an area or all, at a zoom's level of detail), and says what a
  press at a point takes (`hit`). Another view frees the picture and keeps the new one anew; a
  session let go of frees its picture with it (`LivePictureTests` count `picture_kept`). The
  sessions' thread lives as long as the app.
- The canvas on the live picture (#105, part 2): `LiveCanvas` is the kept picture's pieces from
  back to front, at the core's levels (`full`, and `names` far out: its small print a bar of the
  core's), made and kept on the session's thread (`liveCanvas`): a change decodes only the
  pieces it put, each over the piece the core names. A view opens with the level it is fitted at
  in the window's room; a zoom into the other asks for it (`CanvasView.onLevel`), and tiles paint
  the level there is until it comes. Far out is drawn as at a tenth (`farOut`), where the core lets
  every line's label wait: it says no `more`, so the app never asks for the web's `rest`
  (`picture_more`). Drawn nearer than 5/17, it would (`farOutNothingIsLeftForLater`). The pieces are read by `JSONSerialization` into `NSDictionary`
  (`RawPieces`, `Picture.Item(json:)`), checked against `JSONDecoder` item by item: bridging to
  Swift dictionaries and `JSONDecoder` took most of the time. Fonts, faces and Core Text lines
  are looked up once a picture (`Maker.Memo`). The session tells the core which icons it
  has pictures of (`platform.icons`) before it keeps. A tile paints the pieces in it at the level
  of its zoom (0.4 and closer: all; the core's `level_at`), with no bars of the painter's; a logo
  stands on the white `tile {pad, r}` the core gives it in the dark. Borders, shadows (a card's, a
  note's sheets) and their opacities are the picture's; the app draws none of its own. The canvas's
  room is the pieces' with 40 px round it: no view title and no key, which stand outside the
  picture (the bar names the view, the Key panel holds the key). Each piece's room is the box the
  core puts it in, the same at either level; far out a name stands past its frame and a chip past
  its card, so a view painted once is kept again with `rooms` (`picture_keep`), and every keep
  after: each piece then takes the room it needs at any zoom (`LiveCanvas.rooms`, `roomsSaid`). The
  canvas grows by that answer without a move on the screen (`LiveCanvas.offset`, `CanvasView.update`
  fits nothing again then). A pinch that crosses to the level the picture lacks lays the canvas anew
  while it goes on (`askLevel`, `update`): UIKit then scales the new content but kept the scroll
  view's room at the zoom the update set, the fitted one's, so the last cards of a row could not be
  panned to; after every step of a zoom and every update the room is the content's frame
  (`keepRoom`, CanvasJourney's pinch that reaches every card). A fit shows the boxes alone (`LiveCanvas.whole`, `Scene.whole`), so it is
  the same before the rooms come and after: fitted to the rooms the Overview was smaller, its lines
  too thin to press (ReadThroughJourney). The display list stays for Share
  (PNG, PDF), the key's signs, and the canvas where the live picture fails. `LiveCanvasTests`
  check a canvas kept up change by change against one drawn anew.
- Presses and holds on the live picture (#105, part 3): what a tap, a double tap or the start of a
  drag takes is the core's (`Session.hit`, asked off the main thread with a finger's reach or a
  pointer's at the canvas's zoom; `Scene.taken` puts it in the scene's terms). A drag starts on
  the core's answer for where the finger went down, or, until it has come, on the card on top
  there by the frames; without a live picture the frames alone answer. A note's pin takes it off,
  a card's "open" sign opens it, a frame's name selects the cards in it (J79) and a second press
  opens the frame's form ("Edit the group": title, what it is, style, colour, opacity, the frame
  it stands in, Delete). A second press on a card opens it, one with nothing in it onto a view
  made for it, as the app always did (the core says a second press there writes its text). While
  cards are held, `held` paints them where the core holds them with their lines laid anew, over a
  veil where they stood (`HeldView`); the outlines of `DragFollow` stand in until it answers. A
  drag or a pull is no tap where the finger lets go. A line the core draws for the connections
  inside two cards (`lifted A B`, J18) is a line of the scene too: a tap selects it, VoiceOver
  reads it, and it is changed inside, as on the web. A message or a state change (J107, J115) has
  an element by the words the live picture gives it, and while editing a hand drags it: where it
  is shown is the core's (`Session.dragItem`), its pieces moved over a veil; let go it is one change
  (`dropItem`), a refusal on the error card in the core's words, a short move a press. Where
  "Group" takes none of the selection its form says why, the core's `noGroup`. The form of "Group" has the web's style
  (`GroupStyles`, kept equal to groupStyles.ts), colour and opacity.
- "Flow style" beside a flow's steps while editing (J97, DiagramEditor.vue's words): "Collaboration"
  or "Sequence", the view's kept style (`flow.style`, `Workspace.View.flowStyle`), `set_flow_style`
  one change; the core's scene draws the flow as a sequence, the cards side by side.
- Arrange (J32, J33): `arrange_diagram` on the session's thread, the view or, with two or more
  cards selected ("Select several", Shift or Command), those only; one step of the history, said
  in its words, "Already arranged: every card is in place" where nothing moved. Under "More" on
  both, Shift-A on a keyboard: in the iPad's bar it pushed View and Share into the system's own
  overflow menu at larger text and with the inspector beside the canvas. While it runs it is
  disabled and the canvas says "Arranging". With the inspector beside the canvas of a small iPad
  the system folds "More" too into that overflow menu, which is also called "More": the journey
  opens ours from there. The journey checks that no two cards overlap, that the cards not
  selected stay, and that Undo brings back each place relative to another card, not coordinates.
- "Arrange for short lines" under More (J131, the web's `useShortLines`): a tick kept on this device
  (`@AppStorage`, forgotten with what was kept for the journeys), Arrange's `short_paths`.
- In the read-through a row scrolled under the inspector's bar is not audited for contrast: the
  system fades it there (its scroll edge), 2.48 : 1 measured on "Name" once the form grew.
- Groups and frames (E3, J52): "Group" in a box's inspector opens the web's form "Group the
  selection" (GroupForm.vue's words and order: the frame to put them in, "New group" or one of the
  view; Title; What it is; "Ungroup" where one of them stands in a frame; "Group"); the cards it
  takes are the core's (`session_look`'s `acts`: a sticky note stands in no frame, a card from
  outside the opened box is grouped on its own view), `group_boxes` and `ungroup_boxes` each one
  step said in the history's words ('Grouped 2 objects as "Front"'). Style, colour and opacity are
  not in the form yet. At the accessibility text sizes the inspector's actions say their words
  alone (`ActionLabelStyle`): "Group", one word that cannot break, was found cut beside its icon.
  Each frame of the scene (`scene_of_view`'s `groups`) is an element for
  VoiceOver and the journeys, "frame: Front", read before the cards in it. A tap on a frame's
  name selects its cards and a double tap opens its form, by what the core's press takes there
  (`Session.hit`, `of: "group"`, `twice: "form"`).
- Sticky notes (E3, J69): "Sticky note" first in "+" adds one, put in sight beside the card
  selected as the core places it (J124): `boxSaved` makes its event, `placeNew` its place by what the
  canvas shows (`CanvasView.seen`, told to the session as its camera), `boxSaved` again with that
  place, the event to `session_event` (`Session.addBox`); the view moves only where the core says it
  is out of sight. "+"'s shapes go the same way (`Session.addShape`): a shape's `add` gives its kind,
  the rest of it, its shape and icon too, goes on whole as the details (J76);
  a note is its text alone, its description, named by its first line by the core (`note_title`),
  so its inspector has one field, "Text", which takes the keys at once with its words selected,
  and "Done" over the keyboard ends the typing as for every field of lines of their own (Return
  is a new line there). Let go over a card, the core sticks it there (`drop`'s `over`, 'Stuck "Ask
  legal" on "Customer"'), and it goes where the card goes. "Take off" in a stuck note's inspector
  is the web's pin (`detach_note`); "Stick on…" in a loose one's, a list of the view's cards
  (`attach_note`), is the way without a drag: moved a step at a time a note lands clear of the
  cards as any loose card, so it never comes over one. A tap on the pin itself takes the note off,
  by what the core's press takes there (`detach_note`).
- The glide (E3): a card a drop lets go elsewhere than it lands (`Dropped.glides`) goes there in
  motion, its own picture drawn by `Painter` from the core's, over a patch of paper where it lands,
  in `Motion.glide` (0.3 s, ease out); none with Reduce Motion. While cards are held the outline
  follows the hand at once, the core's answer once it comes, and the hand's way again where an
  answer is none or the call fails (`DragFollow`): it never stands still under a moving finger.
- "Select several" (J47, the web's button for a finger): while it holds, a tap adds a card to the
  selection or takes it out, the first too, the next then the one; Shift and Command with a
  keyboard do the same. Before Delete in the iPad's bottom bar, as the web's toolbar has it,
  pressed (`isSelected`) while it holds; on the phone a toggle under "More" beside Arrange. Each
  card says whether it is selected; on the phone the inspector's sheet, once put away, stays
  away while it holds, as it would lie over the cards still to be tapped. Locking lets it go.
  XCUITest's `perform(withKeyModifiers:)` reaches no tap's `modifierFlags` on the simulator: the
  journeys use this button.
- "Icons" in a box's inspector (J36, J76) where the core offers them (`session_editor`'s `icons`,
  `Session.iconMenu`; none on a sticky note): a sheet of the core's tabs, what the text finds in its
  order and words (at most 72, "more" said), each icon drawn as the card draws it, unchanged, off
  the main thread (`Icons.icon(named:in:)`), and the licences in the core's words; a press is
  `set_box_icons` with what the core says it sets (the icon in the place of the one there, or none).
  The app's icons are given to the core once, with the first question (`appIcons`, `catalogue.json`).
  "Import icons…" there (J183): SVG files from Files read off the main thread, the core's dialog
  (`importIcons`, `Session.importIcons`) asked at each change of a field, what was left out with
  why, the licence from the core's list; "Import" once the core says what `import_icons` takes, its
  tab then shown. "Remove from the workspace" on a set where the core's `chosen.places` has the
  workspace (`remove_icon_set`). An error is a card.
- "Open System Context view" in a box's inspector (J95) where the core's scene says the card offers
  one (`context`: a box that stands on the Overview; locked, one whose view is made): `create_view`
  with `context_of` makes it the first time and opens it after, filled by the core.
- "Move into…" in a box's inspector (J121) where the core offers it (`session_editor`'s
  `moveInto`, `Session.moveMenu`; none for a sticky note or a port): a sheet in the core's words,
  the top first where the box stands in a box, then every box it may go into with where it stands,
  found by what each says; a pick is `move_box_into` (no `into_box_id` for the top), one change said
  in the history's words. No rule of it in Swift.
- "Duplicate" in a box's inspector (`duplicate_boxes`, the cards selected): the copy is the
  core's, "Ad Network copy". "Add existing object" first under "+": the core's offers
  (`session_look`'s `placeable`, core.md) in a list found by name, the Overview's first, then
  each "Inside Web Shop › API"; `place_box` and the card brought into sight. A line's inspector
  has its colour (the web's swatches, "No colour" first, each in the colour the line gets in the
  theme the canvas is painted in, `Theme.canvas`) and its style (Solid, Dashed, Dotted),
  `set_relationship_color` and `set_relationship_line`.
- The phone's bar holds five items before the system folds the rest under its own "…": there
  View, Share and Search are under "More", Undo, Redo and "+" come with editing, "Edit" goes
  and "Lock" is under "More" while editing; a tap on the canvas brings back the inspector's
  sheet once swiped away.
- Saving (#105, stage 4.4): a workspace's file keeps its changes without asking, as documents
  on this system do. The session is opened with `notes` and `person` (core.md); after each change
  the entries it made (`session_noted`, ids the app makes) are added to the file as it was read
  (`Keeper`, `keep_rule`'s `append`): every member and entry read stays, an undo is an entry
  added, through `NSFileCoordinator` and written beside the file, then put in its place
  (`replaceItemAt`), so a crash leaves the old file or the new. One write at a time, in order
  (`saves`). A file not as the app read or last wrote it (changed elsewhere), one that may not be
  written (read only, gone) and one of a later version are not written: the error card says so
  with "Save a copy", the change stays shown, nothing more is written into that file, and the
  copy (under "More" too) is a new file of the log as the app knows it (`keep_rule`'s `file`,
  `fileExporter`). The example is never written: it opens as a file of one entry, the example
  loaded (`start: true`, as the web makes a workspace from one), so its history begins as the web's (the floor of undo after it) and a copy of it is a
  file. Files open in place (`LSSupportsOpeningDocumentsInPlace`), the app their Editor. Tested
  with files on disk (`KeeperTests`: a crash between the two steps, read only, changed elsewhere,
  a later version) and in `SaveJourney`.
- A change redraws the view where it stood (`CanvasView.update`: same zoom and offset, what is
  selected kept where the scene still has it, the old picture fading over the new); a view that
  was fitted and untouched is fitted again. The selection is told to SwiftUI after its update
  pass, not inside it.
- Delete (the bar, `trash`): a line at once (`delete_relationships`); a card as the web's editor
  deletes it, taken off the view open (`cardsRemoved` through `session_event`), which deletes the
  box where the view is its place. Where that takes it off another view or steps off a flow it asks
  first, as the web does, `Delete "Customer"?` with what goes with it in the web's words
  (`deletion_impact`: the model's `deletionImpact` and `impactText`, "Deletes 3 connections, and
  takes it off 1 view.") and "Undo brings it back."; a box whose lines alone go with it goes at
  once. A card from outside the box the view is of (`find_usages`' `as: around`) is offered to be
  left off instead (`leave_off_view`, the web's J94 words); one that stays after the delete is
  said on the error card in the web's words. The history's sentence of the change is said after
  it ('Deleted "Ad Network"', J151).
- Moving and resizing (#105, the web's J26, J68, J174): while editing, a selected card is dragged
  by a finger, the Pencil or the pointer (one `UIPanGestureRecognizer` on the tiles, which the
  scroll view's pan waits for); a finger on anything not selected pans. Shift or Command and a tap
  select a card beside the one selected, and a drag on any of them moves them all (`Moving.moved`:
  the plainest rule, the core's `acts` is not asked yet). The handles at the corners of the one
  card selected resize it; a handle reaches 22 points round its corner, never more than a quarter
  of the card, so on a card small on the screen a drag in it moves it. What a drag shows and where
  the cards land are the core's (E2, `Dragging`): `session_look`'s `drag`, with the cards selected
  told to the core's look first, says at each step of the hand where each card is held (on the
  grid, several by one step), where the one card would land, the card a sticky note would stick
  on, the guides of cards in line (J26), the gaps as wide as another (J27) and the frames around
  them (the opened box's, the enclosure, the groups, J52); `drop` with the clock makes the one
  change, or says why none in its words (a frame that would run over a card), and the cards go
  back. A card that stood off the grid lands on it, so several let go can differ by less than a
  step. `DragPicture` draws the answer, nothing worked out in Swift; one ask at a time, the newest
  place next; until the first answer the outlines follow the hand at once. No tile is drawn until
  the change is made. How large a card may be is `pull_box`'s; Shift and an arrow key and
  VoiceOver's moves are `drop` by a step. Each change is said in the history's words ('Moved "Ad
  Network"'). `DragJourney` checks on the iPad and the iPhone what a drop leaves (J23, J29,
  several cards as one, each undone exactly); what shows while a finger holds cannot be looked at
  by XCUITest (its drag returns once the finger lifts), so `DragTests` checks the core's answers
  and their picture. The way of a drag is measured from where the finger went down
  (`shouldReceive`): the pan's own translation leaves out the 10 points before it begins. Shift and
  an arrow key move the selected cards a step of the grid (20), as the web's J174; VoiceOver's
  actions on a selected card: "Move left", "Move right", "Move up", "Move down", and on the one
  selected "Wider", "Narrower", "Taller", "Shorter". `MoveJourney` drags, pans, pulls and moves by
  the keys on the iPad, and but for the keys on the iPhone too: there the inspector's sheet lies
  over the card's lower corner where the view is fitted, so the journey puts it away before it
  pulls a handle, as a person does; and every card tapped brings the sheet, which holds the keys
  while it is up, the canvas (a UIKit view in SwiftUI) not getting them back after it. Shift and an
  arrow key in the sheet would take them from its text fields, and an iPhone with a keyboard is
  rare: the keys' test is written for the iPad (`XCTSkipUnless`); a view fitted and untouched is fitted again after the change, so it
  compares places in units of another card, not of the screen.
- Undo and Redo (the bar, ⌘Z, ⇧⌘Z; `move_history`) are disabled while locked, at the floor of
  undo and at the end of the history, and say what they did in the history's words
  (`read_history`): 'Undid: Edited "Customer"' (J125), a note under the bar for 5 seconds,
  announced to VoiceOver. The canvas's `undoManager` is the session's history (`SessionUndo`),
  so the system's Undo (the Edit menu, three fingers) steps it too. On the simulator ⌘Z from
  XCUITest reaches the app only once a field has had the keyboard (⌘K always does; neither the
  bar's shortcut, a key command of the canvas with priority over the system's, nor the canvas's
  undo manager saw it, 2026-12-22): the journeys press ⌘Z after a rename only.
- A new view gets new tiles (`Tiles`), fitted from the top left: a tiled layer shows its old
  tiles until it draws new ones, and the old scroll offset pushed the new view aside. "Fit" in the bar fits it so again
  (`CanvasView.fit`), moving there unless Reduce Motion is on.
- Each card is an element of accessibility, `card: <name>`, traits button and selected; each
  line after them, `line: <from> → <to>`, read as its label and its ends (`Scene.said`), its
  frame the line's box widened by a tap's slop. The journeys find cards and lines by them. A
  selected line is drawn over in the accent on a layer of its own, with a hole where its label
  is (`Scene.Line.labelBox`).
- Test first, as everywhere ([testing.md](testing.md)): the wrapper's Rust tests, `swift test`
  in `DrillgramKit` (on the Mac), the journeys in `DrillgramUITests`.
- `bin/ci-check` runs on Linux and has no Xcode. It reads what a change elsewhere breaks here
  unseen: that the wrapper's lock file has the core's crates in their versions
  (`deploy/licences/src/__tests__/apple.spec.ts`), and that `Palette` and the dark theme have each
  colour of the web's picture (`palette.spec.ts`). Before a patch that touches `apps/apple`, run
  `apps/apple/bin/check` on a Mac: the wrapper's tests, that its crates are those
  `packages/core/crates.txt` names, in those versions (the app shows that file, and the licence
  check reads the core's), `swift test`, the journeys on an iPad simulator. The whole takes about
  22 minutes (2026-12-24): 21 of them the journeys, 4 more a core changed, seconds the rest. While
  working, name the journeys a change touches (`bin/check MoveJourney FramesJourney`, or
  `Class/testName`): the wrapper's and the Kit's tests whole, of the journeys those, under a minute
  for one. The whole once per patch, with `CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=0
  CARGO_PROFILE_TEST_DEBUG=0 CARGO_BUILD_JOBS=4`: no test changes, the debug folders stay small.
- Every journey launches the app through `XCUIApplication.journey()`: `-DrillgramStill`, which a
  debug build alone reads (`SWIFT_ACTIVE_COMPILATION_CONDITIONS = DEBUG`), turns UIKit's
  animations and SwiftUI's off, so no press waits out a movement; a release build has no such
  argument. No journey checks a movement on its way, only where it ends; one that does launches
  with `journey(moving: true)`. The canvas's own glides follow Reduce Motion, as before.
  XCUITest's drag of a slider lets go a step this side or that: FramesJourney holds the frame to
  the opacity the slider then says, in its form, its store and its paint.
- A journey waits for what it expects to come true for `Journey.patience` (30 s): such a wait ends
  as soon as it holds, and GitHub's Macs stall for seconds (one element's snapshot took 8 s there,
  2026-12-25). `waitForExistence`, `waitForNonExistence` and `typeText` are ours, by XCTest's names
  (`Journey.swift`), and what `Waiter` waits for (`Expected`, a predicate): asked at once, then with
  growing pauses. XCTest's own ask first after a whole second, there or not, which was 28% of the
  journeys' 63 minutes on the owner's Mac (188 journeys, 2026-12-29; ours take 37% less). Whether
  something stands still is asked with XCTest's `XCTNSPredicateExpectation`: it compares two looks,
  which must lie a second apart. After typing, `typeText` waits for the keyboard to be back: it goes
  while XCUITest types, and a form slides 70 points down and up with it. It types five keys at a time:
  on a busy Mac XCUITest loses all that comes after the sixth to eighth key of one call, in the first
  typing after a launch (the app shows each key it gets; GitHub's "Billing" stayed "Bil", here "Cart
  Service" stayed "Cart Ser"). Two simulators under load, first typings only, 2026-12-29: 7 of 40 lost
  at once, 0 of 80 in fives; waiting for the keyboard to fold and come back after the first key, 3 of 44. A wait whose running out is a normal path keeps its own short time (EditJourney's
  inspector gone when locked, the `_ =` waits for a button to be hittable, ItemJourney's and
  MoveJourney's fallbacks, the pad's phone sheet); CanvasJourney's 1 s is its meaning, a tap taken
  at once. A field is typed into once it has the keys (`waitForKeys`); a toggle is read until it
  has turned. A field of lines (a text view) does not say it has the keys and is left out.
- The canvas holds the keys (its arrows while a flow plays, ⇧ and an arrow for a card): it takes them
  as it comes into its window, and again where nothing holds them once its window becomes the key
  one, a field ends its typing, or a panel over it goes (the search, a popover, a sheet; the app's
  `Canvas.keysBack`), never from a field being typed in, on the phone never from under a sheet.
  Before, after a field was left nothing held them until the next tap. MoveJourney holds that.
- The journeys that press keys (MoveJourney) launch with
  `-DrillgramKeysReport` (a debug build alone reads it): an element, "keys report", says what holds
  the keys, whether the window is the key one, and which keys reached the canvas and how long after
  the launch (`KeysReport`, `CanvasView.pressesSeen`); a journey attaches it when a key did not come
  through (`attachKeys`). It writes every modifier held and whether the canvas's commands held the
  move then. On GitHub's iOS 26.5 ⌘K and ⇧→ were each lost, none the first journey of its share;
  ⇧→ reached the canvas as a press no command took. The canvas takes Shift and an arrow itself
  there while a card is selected to edit (`pressesBegan`, `Moving.arrowStep`), and takes the keys
  back after an arrow it hands on; here (iOS 27.2) the command takes it first.
  GitHub's later run (Xcode 26.6) showed the modifier itself lost: ⌘K reached the canvas as a
  plain "k", which a real ⌘K cannot (the Search button's shortcut takes it). The journeys hold the
  modifier down as a key of its own (`typeKey(_:holding:)`, XCTest's `performWithKeyModifiers`),
  not only with the key. Held so, XCUITest returns some seconds after the key, past the status's
  few seconds: MoveJourney reads the move's words from its undo. Not seen to fail here on iOS 26.5
  or 27.2 (Xcode 27.3) either way, so only GitHub's next run tells whether it mends it there.
  It did not: held so too, ⌘K came as a bare "k" now and then. A key is pressed once
  (`press(_:holding:in:until:)`); no journey presses it again until it works
  ([verification](verification.md), "Flaky tests"): a lost one fails with the keys report attached.
  On GitHub's Macs the first modified press of a launch came without its modifier and the later
  ones with it: the Apple run of 6160be4c (⌘K in ReadThroughJourney, ⇧→ in MoveJourney, its first
  long after the launch), and a probe there (probe/keys, 2026-12-27: the bare app in 4 of its 5
  launches, read from the times, Drillgram in 1 of 2; the first launch of each job lost none, which
  nothing explains yet). So before each launch's first modified key the modifier is pressed and let
  go alone (`typeKey(_:holding:)`, the launch marked by `JourneyApp`), once. It was not enough:
  the Apple run of 2d2e1eb0 lost both again. The test tool sends the key as an event of its own that
  has no modifiers and is not merged with those held; with its modifier said too, held as before,
  five keyboard tests failed here (iPadOS 27.2). So no journey presses ⌘K any more, nor ⇧→ after a name was
  left (the owner, 2026-12-28): nothing but a person's hand checks that ⌘K opens the search. That ⇧→
  moves the card two tests of MoveJourney still hold, and EditJourney ⌘Z: if GitHub loses the
  modifier of one of those, it is this.
- Every journey launches with `-DrillgramTouchesReport` (a debug build alone reads it): an element,
  "touches report", says each touch that reached a window, its phases (began, ended, CANCELLED)
  and when, the view it hit and the control round it, and the recognisers that fired on it
  (`TouchWatch`, which never takes a touch). A failed journey attaches it (`TouchesOnFailure`), for
  a tap whose action never ran (GitHub's iOS 26.5: "Edit", "Hide sticky notes", a card).
  For now it also says the Name field's life (made, set from which answer, keys taken, each text)
  and the keyboard's own events with its height: GitHub's "Billing" stops at "Bil" every time,
  and the next failure is to tell the app from the test tool. They go once that is answered.
  A one-finger touch's end also names every recogniser it met when it began with its state then,
  and the scroll view under it with its offset, its room, size and insets, its content's frame, zoom
  and pan's state (CanvasJourney:109 on GitHub's iPad Pro, iPadOS 26.4.1: no pan began after three
  pinches; not seen here, where a near level answered at the drag's start does not stop the pan
  either; a room left at the fitted zoom's, mended since, would leave such a pan nowhere to go).
  An end says how often the touch moved: a drag that ends elsewhere after no move never reached the
  app as one (CanvasJourney's drag after the pinches: no pan began on GitHub, 27 moves and a pan
  here). "Hide sticky notes" on GitHub: the tap reached the UISwitch 3 s after its sheet came, its
  own recognisers took it and the value stayed; a tap that turns it shows its two long presses
  after those, the failed one none. In UIKit, not seen here (iOS 26.5, three runs; a tap and a
  press of 0.1 s turned it 20 of 20 each). Held to the efficiency cores here, the stock SwiftUI
  switch lost XCUITest's short tap in an app of nothing else too (of 20 taps 3 to 11 turned it, of
  0.15 s presses 12 to 16, of 0.3 s presses all 20; in a Form and in a popover, with and without
  TouchWatch): the system's or the test tool's, not the app's. LensJourney's `flip` presses for
  0.3 s, once, and fails with the last touch. No journey sees a person's short tap on a busy iPad
  lost in the system. A tap on "Edit" 3 s after a drill-in was lost on GitHub
  on the bar's scroll pocket, no control named; here the bar stands still after a drill (its
  buttons sampled for 4 s, iOS 26.5). No journey taps again until it works: a lost tap fails with
  the touches report attached, and its cause is still to be found.
  A plain arrow handed on from the canvas went to the focus system, which moved the focus and made
  the canvas resign (`_syncResponderWithFocusUpdate`) with something else holding the keys for a
  moment, then nothing for good (iPadOS 27.2, 2026-12-27): ⇧→ after it moved nothing. The canvas
  takes a plain arrow itself now, but left and right while a flow plays, which its commands take.
- The journeys read what the app said from "said report" (`SaidReport`, an element that stays,
  `saidLast`), not from the note over the canvas, which goes after a few seconds: on GitHub a slow
  query read it 8 s after the change, gone.
- Each switch of the simulator's appearance (simctl, `XCUIDevice.shared.appearance`) writes some
  250 MB of its posters' snapshots (`PRBPosterExtensionDataStore`, about 280 pictures of 0.88 MB),
  and nothing takes them away: on the owner's Mac they came to 46 GB in a few days (2026-12-24).
  So a journey that only has to be dark starts the app dark by its own style, `journey(dark:
  true)` (`-DrillgramAppearance dark`, a debug build alone reads it): MinimapJourney, FlowJourney,
  KeyJourney, ReadThroughJourney. Only two switch the system: ThemeJourney (the switch reaching
  the app live, and the app started anew while the system is dark) and MarkdownPadJourney's
  largest text (turned and switched with the pad up, where the keyboard's window has to go through
  the system's change). Not tested so any more in the four: the system's switch reaching the app,
  and the keyboard and the system's bars in the dark. `bin/check` sets the appearance at boot only
  where it was never set (the simulator's `userInterfaceStyleMode` preference has no value yet;
  simctl says "light" for one never set), and always on GitHub's Macs, whose simulator is new each
  run and ignores XCUIDevice's switch until simctl has set it once. It says at its end how much the
  posters take, and plainly past 10 GB; an erase of the simulator (`xcrun simctl erase`) is the
  owner's to do.
- The app's icon is `Drillgram/Assets.xcassets/AppIcon`: 1024 px, made from
  `apps/web/public/logo.svg` with `rsvg-convert` (`-w 1024 -h 1024`); a dark look and a tinted one
  are the logo's card without its background, light and grey. `bin/app-icon`, a step of `bin/check`
  right after the build, holds that the built app names it (`CFBundleIcons`) and has all three looks
  in its `Assets.car` (`assetutil`: `UIAppearanceDark`, `ISAppearanceTintable`).
- GitHub's Macs run the whole on a push to main that touches `apps/apple`, `packages/core`,
  `packages/layout` or the workflow, and by hand (`.github/workflows/apple.yml`): `bin/check build`
  once (all but the journeys, the app built for them), then the journeys in five shares side by side,
  one for each of the five Macs GitHub gives at a time (`bin/check share K/N`), the classes split by
  `bin/shares` by the seconds each took here (taken anew from a whole check when a share nears its
  45 minutes: four shares did, at 41 to 45); `ShareTests` holds that none is left out, every class is
  timed and the workflow plays every share. There the 40 % rule of memory is off (`CI`): such a
  machine runs nothing else beside. No release waits for it. A run that only had no Mac free is
  started again by itself (`apple-again.yml`); one with anything red never is. Each run on main whose
  `build` is green publishes the app unsigned, as a source for sideloading tools
  (`deploy/release/build-app.sh`, `publish-app.sh`; [operations](../../context/operations.md)): so a
  push there is on people's phones soon after, whatever the journeys on GitHub say, and the whole
  check on the Mac before it is what stands between. A red share prints each failed test
  with its message, file and line from its result bundle (`bin/failures`), its exit code kept.
- GitHub's Xcode can be older than the Mac's and give up on an expression the Mac's types at once
  ("unable to type-check this expression in reasonable time"; WorkspaceScreen's body in one piece
  did so on Xcode 26.6). The project's Debug settings hold the type checker to a count of its own,
  not the clock (`-solver-trail-threshold=100000`), so that `bin/check build` gives up there first:
  the body in one piece failed at it on Xcode 27.3, the Kit's sources pass down to about 60,000.
  Where it fails, break the expression up (views and toolbar parts of their own), never raise it.
- Arranging on the iPad can give places that differ from the web's in the last bit: the layout
  engine (`packages/layout`) calls Rust's `sin`, `cos`, `powf`, `atan2` and `hypot`, which are
  Apple's libm natively and Rust's own libm in WebAssembly, and those differ for about one angle
  in twelve (measured 2026-12-22, 200,000 angles). A log still reads the same everywhere: it holds
  the places. The core's own sines are its own (`turning.rs`, `libm`) and the same on both.
- The simulator builds arm64 only: the core is built for arm64 alone.
- The bundle id is `org.inagile.drillgram` (the owner's domain), its tests' `org.inagile.drillgram.uitests`.
  Fixed for good once uploaded to App Store Connect.
- On a device: set your team under Signing in Xcode. `DEVELOPMENT_TEAM` is not committed.
