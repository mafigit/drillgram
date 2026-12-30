# The core in Rust

`packages/core` (`@drillgram/core`, Apache-2.0) is the start of one core for every client: the
workspace and its change log in Rust, compiled to WebAssembly for the web app and later to native
code for apps on other platforms. The aim: only the presentation is native to a client. What
two clients could do differently is the core's: the model, the reducer, history, what a view
shows, routes, the size of text and cards, the session and its commands. A client draws, measures
text, takes input and talks to its platform.

Until a layer is switched over, `packages/model` (TypeScript) is the reference and the core
follows it. The open workspace's log is switched over: the app runs it on the core
([Loading it](#loading-it-in-the-web-app-119)), the journeys' builds and `pnpm dev` with the model beside it.

## Beside the model in the web app (#111, #119)

Where the build says `VITE_CORE_BESIDE=1` (the builds the journeys run against, `e2e/serve` and
`e2e/serve-browser`, and `pnpm dev`), the model checks the history that the core makes for the editor. A
difference, or a core that does not load, is an error on the console, and every journey fails
on one (`coreAgrees` in `e2e/fixtures.ts`). So every journey checks the core in a real browser on
every change it makes.

`src/lib/modelBeside.ts` does it. A log that is opened is replayed whole, with what waited in
the outbox. Each change, comment, step in the history and restore of this browser is made by the
model's function of the log, on what it made before. Compared are where the editor is, the log,
the comments and the workspace shown; and that the core shows something when the model changed
something, and only then. What comes otherwise (others' changes, one taken back, a history brought, a
clear) is checked along the log that is shown: the model applies each change of it to the state
before, and the workspaces are compared. Whose changes are shown in which order is the protocol's,
which it does not check: packages/core's `workspaceLog.spec.ts` does, by seeded schedules. So does
`lib/__tests__/modelBeside.spec.ts` for this check: the same schedules, and it has to find nothing.

The build that is shipped leaves it out: the branch that loads it is dead there. `e2e/serve`,
`e2e/serve-browser`, `dev` and the unit tests build the core first.

**The log in TypeScript** (`src/lib/workspaceLog.ts`, with `tried.ts`) is in no build any more. It stays as
the reference that the core's log is held against: packages/core's `workspaceLog*.spec.ts`,
`logHandover.spec.ts` and `goingBack.spec.ts`. Its own spec in apps/web is played there once more on the
core's log (`workspaceLogReference.spec.ts`). What is done on a history the core keeps by its handle, a
comment and a restore too, `history.spec.ts` holds against the model's own functions, each on a copy.

## Loading it in the web app (#119)

A workspace opens only once the core has loaded, and on it ([below](#the-editors-log-on-the-core-119)).
J189 is the journey. No build can be told otherwise (`core.spec.ts`, `builds.spec.ts`).

**Going back** is the release before, put back
([operations](../../context/operations.md#back-to-the-release-before)): the log of a workspace is the same
text whichever version wrote it. `js/__tests__/goingBack.spec.ts` holds that between the log in TypeScript, which
the releases up to 0.136.0 can be built with, and the core's, over every kind of change: what was written on one
opens on the other, with its undo. `workspaceLog.spec.ts` has pages of both on one workspace.

| Build | The log on the core, and the canvas that paints with the core for it | |
|---|---|---|
| The server's image: root `Dockerfile`, `compose.yaml`, the Helm chart's release | yes | |
| The site on Cloudflare: `mise run cloudflare`, `build:cloudflare` | yes | |
| The app without a server, a folder of files too (J71): `build:browser` | yes | what Cloudflare gets, without the relay |
| The viewer, on npm and in `packages/viewer`: `build:viewer` | no | it changes nothing and has no log: the core would be 540 kB for nothing. It paints its diagrams by the page's own code, on the editor's canvas |
| The journeys', `pnpm dev` | yes | with the model beside it |
| The app for iPad and iPhone | | links the whole core in ([apple.md](apple.md)) |
| The server itself | | has the whole core in it as a module, for an agent without a tab (J201, [server.md](server.md)) |

- **`src/lib/core.ts`** loads the small build, once for the page. `startCore()` in `main.ts` starts
  it. `coreThere()` gives a promise of it: at once when it is there. It throws `CoreNotLoaded`, whose
  `message` is for the person, and called again after that it loads again. `coreState`, a ref, is
  `none`, `loading`, `there` or `failed`. `dropCore()` lets go of one that broke: who asks next gets a
  new one. There is no fall back to the model: one implementation is the point.
- **Whoever opens a workspace awaits it**: `openCoreLog` (`src/lib/coreLog.ts`) asks the server for the
  log meanwhile, opens on that answer, and pulls once afterwards if it had to wait, for the core may
  have taken long. Nothing is made or written before the core is there. `openSharedStore` awaits the
  core before it joins as well: who cannot open the workspace is in nobody's session.
- **The page** hands every `CoreFailed` (`CoreNotLoaded`, and `CannotRead` and `CoreBroke` of coreLog.ts)
  to `composables/useCoreCard.ts` (WorkspacePage, SharedPage), which shows the card with "Try again";
  its `title` and `text` stand on the page. `needsNewPage` (the file went with an update of the site, a
  sign-in in front ran out, no WebAssembly, a log for a later version) makes that a page load, for
  another try on the same page would end the same.
- **Broken in what the browser kept**: an address with a content hash is kept for good, so a broken
  file would be broken at every try. It is asked for anew past the browser's cache and the offline
  copy, once by itself, and the copy is mended.
- **A worker has a core of its own** (`workers/landscape.worker.ts`, J99): `coreModule()` gives the
  page's compiled module, which is posted to it, so nothing is fetched or compiled again, and a trap
  there breaks no log that is open. The core replays the other workspace's log and says what it gives a
  landscape (`landscape_of` on boundary.rs, `src/gather.rs`; `js/__tests__/landscapes.spec.ts` holds it to
  the model). Where a worker does not start, the page does the same on another core of its own. A log
  that the core does not take is not read by the model instead: `readLandscapes` names that workspace in
  `later`, and the card says that it holds a change of a later version. One that the core breaks over is
  in `broken`: the card says that something in Drillgram broke over it, for that is no fault of the
  workspace, and the console says why.
- **What a browser kept from before the server** (`localHistory` in `lib/localWorkspace.ts`, J61) is
  read on another core of its own too, so what breaks it there breaks no workspace that is open: the
  workspace as `parse_history` gives it, and the log where `history_adopt` takes it and it leads to that
  workspace. The core asks less of an entry than `parseHistory`, so its form is looked at before.
- **Old and new never meet**: the file's name carries its content's hash and stands in the code, so
  new code asks for its own core and the offline copy holds the pair it was built with.
- **The viewer holds nothing of it**: `vite.config.ts` puts `lib/coreFile.none.ts` in the
  place of `@/lib/coreFile`, the one module that imports the `.wasm` and the core's code; imported by any
  other name it would come along (`core.spec.ts` looks). packages/core need not be built for it. `build-only` and
  `build:browser` build the small one and the canvas's first (`bin/build canvas`).

**When it starts.** Measured on 2026-12-22 in Chromium, first visit to a small workspace, median, from
the navigation to its first card; the lines throttled as Chromium's tools do, our server, Brotli:

| | without | started in `main.ts` | with a preload hint in the page too |
|---|---|---|---|
| fast 4G (8.1 Mbit/s, 165 ms) | 1.89 s | 2.24 s | 2.20 s |
| slow 4G (1.4 Mbit/s, 562 ms) | 7.38 s | 9.19 s | 9.18 s |
| no throttle | 0.30 s | 0.33 s | 0.29 s |

A later visit costs nothing. What is added is the file's own weight on the line, so no hint: it won
0.02 to 0.04 s, within the noise, and a hint that fails makes `index.html` load the whole page anew
(J72). Because the two share the line, the editor's page comes later as well (on slow 4G at 8.4 s
instead of 6.7), so `App.vue` says "Opening the workspace" until it does. The server packs with
Brotli's quick setting, 534 kB in 50 ms for the first who asks then, 470 kB since 2026-12-23
([Four builds](#four-builds)); the slowest one would make 427 kB of it (0.35 s on slow 4G) and takes
some 3 s, so it would have to be made with the build.

### What a canvas needs, after the diagram is drawn

In every build of the app, but the viewer, which moves nothing, is the canvas build too
([Four builds](#four-builds)). The open log goes on in it once it is there, and the canvas takes its
picture ([below](#the-picture-of-a-live-canvas-116-119)) and a session from it:
cards are moved and lines drawn by it (apps/web `components/canvas/PaintedCanvas.vue`).

- **`src/lib/coreCanvas.ts`**: `startCanvas(log)`, called by `OpenWorkspace.vue` once it is there, waits
  until the diagram is painted, the page loaded and the browser quiet (`afterDrawn` in
  `lib/afterFirstLoad.ts`), then for a network, and fetches the file behind whatever else is fetched
  (`priority: 'low'`), once for the page. The canvas that paints comes after the editor, and its picture
  after the fonts of the page: there it waits until that one says so (`isDrawn` and `drawn` of
  `onCanvas.ts`). `canvasThere()` gives a promise of the core (`CanvasCore`),
  for who cannot wait for that; `canvasState` says how far it is.
- **`src/lib/onCanvas.ts`: the open log in it**, so that one core has the log, a session and the
  pictures. `store.canvas` has `place`, a ref: `{ core, log, take }` once the
  log has moved. A canvas then keeps `core.pictures.keep({ log, view, input, measure: 'core' }, client)`, or
  opens `core.sessions.open({ log })` and keeps `{ session }`, and asks again with `{ handle }` alone whenever
  `store.history` is another one: nothing of the workspace crosses. What is done on that session (a card
  dropped or resized, an event) it gives to the log with `take(session)`, at once: the change is made,
  shown and written as the editor's own. `place` is empty before, and again as soon as that core breaks: all
  handles are gone then, the page paints by itself, and the log goes on in the small core, with that
  change made. A log moves once; the next workspace opened asks for a new core. How it moves is
  [below](#from-one-core-to-another).
- **It is in nobody's way.** The page draws by itself as without it. A file that does not come is no
  card: the page goes on so, and the next diagram opened asks again. Home asks for nothing.
- **In the offline copy**, as diagrams are edited by it: files up to 5 MiB are (`vite.config.ts`).
- Both files load by one code, `lib/coreArriving.ts` (once, what is said, a broken file fetched anew),
  and `lib/canvasFile.none.ts` stands in for `lib/canvasFile.ts` in the viewer. The
  JavaScript of it (`js/canvasCore.ts`, about 3 kB with gzip) comes with it and not with the page's first;
  what moves the log is in `js/workspaceLog.ts` with the rest of it, 1 kB more.

Measured on 2026-12-23 as the table above (medians of seven rounds in turn): the first card is there
when it was, and the canvas build after it:

| | first card without | with | the canvas build is asked for | and there |
|---|---|---|---|---|
| fast 4G | 1.9 s | 1.9 s | 2.1 s | 3.6 s |
| slow 4G | 9.2 s | 9.2 s | 9.8 s | 19 s |
| no throttle | 0.14 s | 0.13 s | 0.18 s | 0.19 s |

## The editor's log on the core (#119)

`openLog` in `composables/useWorkspaceStore.ts` opens a log with `openCoreLog` (`src/lib/coreLog.ts`),
every way a workspace opens: with a server, in the browser, in a folder, as a guest. It takes the `LogDeps`
and gives the `OpenLog` of `src/lib/workspaceLog.ts`, the reference.
`coreLog.ts` is `js/workspaceLog.ts` ([below](#the-log-of-a-workspace-120-stage-25)) with what the app
says when the core cannot go on:

| What | The change | The outbox and the log | The page |
|---|---|---|---|
| The core refuses a change (`odd`, `unported`; `ChangeRefused`) | Not made; the history is the object it was | As they were; the log goes on | A card, "Drillgram could not make this change. Everything is as it was."; an agent's tool or a dialog that asked (`dispatchSaved`) gets these words as its error |
| What the browser kept from before the server (`bring`, J61) has such a change | None of them is made: the core tries them all first | As they were | The same card; it is offered still |
| The log that is opened holds what the core cannot read (`LogUnreadable`) | | Neither is touched | A card and "This workspace needs a newer Drillgram"; "Try again" loads the page (`CannotRead`) |
| Such an entry arrives later (`onUnported`) | What is not written stays | The outbox stays; nothing is written any more | The same, and the editor closes |
| The core breaks: a trap, or an answer that is none (`CoreBroken`, `onBroken`) | The one it broke over is lost: it was never in the outbox | The outbox stays as it was saved last | The editor closes, a card and "Drillgram had to stop" (`CoreBroke`); "Try again" opens the workspace on a new core, which sends what waits |

What waits is sent when the workspace is opened again, by the ordinary rules: ids keep a change from
being there twice, and what somebody else wrote first wins (`conflict`). A guest keeps no outbox, as
without the core. A session is left before the editor closes. J191 is the journey.

**What it costs** (2026-12-23, Chromium, the built app without a server; 2,006 boxes, 591 views, a log of
200 changes; medians of twelve rounds taken in turn): the same as without it. Open 349 ms on the core,
405 without; the end of a drag 41 and 47; undo 43 and 42; a label changed 36 and 34. On a busier machine
(load 34) the core was 4 to 5 ms behind in each change and 40 in opening, 640 ms and 600: that is the
way across: the log as text into the core, the workspace as text back once and what a change made
other after that, and the client's copy of it put together. Before the copies of a workspace shared
their parts ([below](#what-a-change-costs-119)) opening took 1.1 s where it took 0.3 without the core.

### What still asks the model's reducer

The log applies no change in TypeScript, and neither does the editor to see
what a change would do: it asks the store, `tried(event, view)` ("would it change anything, and what
would this view be?") and `wouldSay(event)` ("what would it be called?"), which ask the log
([below](#the-log-of-a-workspace-120-stage-25), `log_try`). A new box's place (`canvas/cardPlace.ts`), a
card let go (`canvas/cardResize.ts`), an agent's `resize_box`, `pull_box` and `move_boxes`, and the label
of an icon that comes in with its picture (`lib/iconPick.ts`) do. A view is opened by the log as well:
`opened(...views)`, the workspace with these views opened in turn (`log_opened`), is what the editor, a
session and an agent's `open_view` and `check_diagram` show and look at. Which view a box opens onto
(`viewToOpen` of the model) is read from the workspace shown, and makes none. A pull asks once, when the card is let
go: the steps on the way ask only for the room of the text. A change that the log would refuse is
`{changed: true}` with no view: it is made all the same, and refused then, in the words of the
table above. The model's own answers to `tried` and `opened` are in `lib/tried.ts`, which no page loads.

What still does (2026-12-23), and what it would need of the core; `lib/__tests__/core.spec.ts` holds the
files, and the list only gets shorter:

| Where | What it asks | What it needs |
|---|---|---|
| `tutorials/` (`lesson.ts`, `c4/parts.ts`; the model's `solve.ts`, `course.ts`) | a course's checkpoints and "Show me" | stays in TypeScript for now ([why](#why-the-courses-stay-in-typescript-for-now-119)) |
| `export/viewKey.ts` | `openView`, for the key of a view in a course's checks, where there is no editor | goes with the courses |
| `session/memoryStore.ts` | a history of a session without an editor, for tests | stays on the model: no page loads it, so it costs nobody anything, and the core's session is compared with it, which only says something while it is not the core itself |
| `lib/workspaceLog.ts` with its `lib/withoutChange.ts` (what stays when a change is taken back for its weight, [below](#the-log-of-a-workspace-120-stage-25)), `lib/tried.ts` | the log in TypeScript | stay as the reference of the core's ([above](#beside-the-model-in-the-web-app-111-119)): no page loads them |
| `lib/modelBeside.ts` | the check of the journeys' builds | stays as long as the model decides |

What it is worth (2026-12-23): the page loads 958 kB of JavaScript at
once (311 with gzip), 14 kB less than when the editor tried its changes in TypeScript. The reducer is
still in it, for the courses, loaded later, take it from there; without them asking
it would be 891 kB (291). The landscape worker is 103 kB without it, and was 338 with it.

#### Why the courses stay in TypeScript, for now (#119)

Decided on 2026-12-23. The core has the courses (`src/tutorial/`), in the full build alone. What it would take to
play them there, in kB, and until a course's page can start, Chromium with a processor four times
slower, Brotli as our server packs it:

| The courses from | whole | gzip | Brotli | fast 4G | slow 4G |
|---|---|---|---|---|---|
| **today's chunks in TypeScript** (`course-*.js`) | 450 | 84 | 77 | **0.43 s** | **1.6 s** |
| a build of the courses alone | 2,269 | 783 | 678 | 0.93 s | 4.7 s |
| the same, inside the small build everybody loads (1,788 kB, 581, 501 without) | 2,614 | 895 | 773 | 0.97 s | 4.9 s |
| the full build | 10,948 | 3,353 | 2,816 | 3.1 s | 16.6 s |

It would take the reducer out of the page: 67 kB, 20 with gzip. A third build of 2.3 MB to save that is
no trade, and inside the small build it would cost everybody 1.5 s on slow 4G, those too who never open a
course, and pass the 2 MiB the offline copy takes of a file. Compiling is not what costs: 93 ms for the
courses' build at that speed, 27 for the chunk. It is worth asking again when the page loads the full
build for something else, which brings the courses with it.

`viewer/readOnlyStore.ts` starts a history, applies nothing and opens views in TypeScript
(`openedOn` in `lib/tried.ts`): the viewer holds no core and needs none.

## The rule: the reference decides

- The core gives what `applyEvent` gives, on every case, also where the reference looks odd. A
  difference is a bug of the core; a bug of the reference is fixed there first, with its test,
  and then in the core.
- Sameness counts: where the reference returns the workspace it was given (the event changed
  nothing), the core says `{ "same": true }`, and only then.
- An event the reference refuses (it throws) the core answers with `{ "odd": … }`.
- What the core does not take yet it says so, `{ "unported": … }`, and the checks count it
  instead of comparing: a kind that is not ported, and a case of a ported kind that meets what is
  not (see the gate below).

## The checks (`pnpm --filter @drillgram/core test`)

1. `cargo test`: the Rust tests, in `src/`, of the full and the small build ([below](#four-builds); the
   canvas build is the full one's code). Of the specs those of what both answer run on each (`BOTH` in `vitest.config.ts`: the projects `full` and
   `small`; one alone: `vitest run --project small`), the others on the full one. `canvasBuild.spec.ts`
   has the canvas build and the full one do the same with every `PICTURE_CASES` and compares the text.
2. `pnpm corpus:record`: runs the model's own tests with `applyEvent` wrapped and writes every
   (workspace, event) it saw to `corpus/out/` (about 24,000 cases, 170 MB, ten seconds). Not
   committed: it is recorded on every run, so it follows the model's tests. The model's property
   tests are played on one fast-check seed there (`corpus/record.setup.ts`), so the corpus is the
   same on every run and every machine: the property tests take their starts out of it, and on a
   seed of their own each run their floors held on one machine and failed on another (#105).
   It still grows with every test the model gets, and a new case must leave the draws of all others
   as they were: else a floor on something rare is missed with no difference found, by a change that
   has nothing to do with it. So nothing is drawn from one stream that runs through the corpus, nor
   picked by a place in a list of it: `js/__tests__/byName.ts` seeds what is drawn on a case by the
   case's own name or text (`drawnFor`), picks from the corpus by the names of what is there
   (`picker`: a new case takes the few picks that fall to it), and takes some or a share of it by
   name (`fewOf`, `among`). A new case changes the sequences it is in, and `DRAWS=<file>` shows which:
   it writes down each stream and the cases it picked, to be sorted and compared before and after.
   A floor on what a fixed number of plays come to stands at about half of what was measured, one on
   what every case adds to a little under it, as a new case only adds; neither is ever lowered. One
   that is missed with no difference found is mended by playing more, or by a family of starts the
   rare thing comes on, as `lookWorld.ts` has them.
   `js/__tests__/record.spec.ts` records a few of those files twice and expects the same.
   The same run writes every OCL text the model's tests parse and every workspace whose
   constraints they check to `corpus/out/ocl/`, a file per test file (#119, slice 3d), and
   every SysML v2 and KerML text they read to `corpus/out/sysml/` (#119). Every Mermaid text they
   read goes to `corpus/out/mermaid/`, every PlantUML text to `corpus/out/plantuml/`, and a second
   run (`corpus/recordWeb.config.ts`) writes what the web app's test of the import reads, each with
   its format, to `corpus/out/imports/`. The D2 and the Compose files they read go to
   `corpus/out/d2/` and `corpus/out/compose/`.
   The drawings go to `corpus/out/excalidraw/` and `drawio/`, every XML document to `xml/`, every PNG
   asked for its diagram to `png/` and every stream unpacked to `packed/`;
   every XMI file, and whether its interaction was asked for, to `xmi/`.
   The scenes are a corpus of their own (#112): `pnpm scene:record` in `apps/web`, after this
   one, writes the scene of every view of every example and of every workspace of `corpus/out/`
   (`sceneOfView`, about 26,000, 1 GB with what follows, a minute) and its display list
   (`displayListOf`, #113: how it is drawn, what `export/svg.ts` writes as SVG) to
   `corpus/scenes/`, not committed, with the inputs a platform works out fixed (`CORPUS_INPUT` and `CORPUS_MEASURE` in
   `apps/web/src/scene/__tests__/corpus.spec.ts`: no routes, a label 7 px a character and 16 px
   high, a text 0.6 of its font's size a character, no icons). `js/__tests__/scene.spec.ts`
   reads the scenes (#116, below), `display.spec.ts` the display lists, and `measured.spec.ts`
   the inputs of both again, measured by the core.
3. `js/__tests__/differential.spec.ts`: every workspace of the corpus reads into the core's types
   and writes back as it was; every case of a ported kind gives the same workspace in both.
4. `js/__tests__/property.spec.ts`: seeded random logs of the ported events, mostly of one family,
   with awkward text (blanks, odd spaces, astral characters, text over the limits), boundary
   values and places on and off the grid, step by step in both. This finds what the model's
   tests never do (a tag made where one was removed). A log ends where the core says "not
   ported"; every ported kind must still be compared at least 100 times, or the test fails.
   `js/__tests__/crafted.ts` adds cases by hand for what neither reaches (a note exactly as far
   from free room above as below), played as cases of the corpus. Imports whose result depends
   on the view they come onto (a SysML text's layout, a deployment's instances and lines) are also
   swept: random diagrams onto every view of the starts that hold System Context views,
   deployments, SysML views and sequences, a few each. Where the corpus has too few
   starts of a kind, the test makes them with the model's own events (`framedBy`: frames, one
   inside another). Workspaces of more than 300 boxes start logs of their own, 80 short
   ones each: a few of the corpus, and one of every kind of diagram, made (`largeStarts`). Among
   the starts of the other logs they would only take the places of smaller ones.
   `js/__tests__/groups.spec.ts` plays drawn views full of frames (`groupWorld.ts`), where many
   changes make a frame come over a card, and counts that they do.
   `js/__tests__/words.spec.ts` compares what each change of the corpus did in words
   (`src/describe.rs`: `describeEvent`, `deletedText`), and any stretch of the logs its chains make.
5. `js/__tests__/ratchet.spec.ts`: `notPorted.json` is exactly the kinds of `EVENT_KINDS` the
   core does not port. Port a kind: take it out of the list. A new event kind in the model: add
   it to `js/eventKinds.ts` (the typecheck says so) and port it with it: the list is empty since
   2026-12-20 and may only shrink. An event of a kind neither knows, or with no type, the
   reference's switch passes over, and the core changes nothing too; the differential compares
   every case but those of a kind on the list.
6. `js/__tests__/scene.spec.ts`, `lines.spec.ts`, `shapes.spec.ts`: the scene of a view (#116,
   below).
7. `js/__tests__/text.spec.ts` and `textBrowser.spec.ts`: text layout against scene/text.ts on
   every text of the scene corpus, and against Playwright's Chromium and WebKit (Text layout,
   below).
8. `js/__tests__/display.spec.ts`: the display list of a view (#116, slice 6, below) against the
   recorded one on every view of the scene corpus, against apps/web's `displayListOf` live on
   varied views and on cases made by hand, and a card's Markdown as plain lines against
   markdown-it on generated texts.
9. `js/__tests__/measured.spec.ts`: the scene and the display list measured by the core
   (`measure: "core"`, slice 6b, below) against apps/web's `sceneOfView` and `displayListOf` fed
   the core's own widths, on every view of the scene corpus and a seeded sample with the
   engine's routes, and the rounds with the client on texts in scripts and emoji Geist does not
   draw.
10. `js/__tests__/picture.spec.ts`: a view as a live canvas paints it (#119, below) against
   apps/web's `pictureOfView` live, on every view of the scene corpus, on cases made by hand and on
   generated links.
10. `js/__tests__/kept.spec.ts`: such a picture kept by the core and changed step by step (#119,
   "Kept up by its changes" below) against the same made anew.
10. `js/__tests__/rooms.spec.ts`: the `room` of each piece of it is the box round what `pieces` gives at
   every zoom, no more and no less, and a part of the view far out has all the pieces that paint there.
10. `js/__tests__/session.spec.ts` and `session.*.spec.ts`, a file for the tools of a kind, so that
   Vitest runs them side by side and shares them out between CI's jobs; what they share is in
   `sessionWorld.ts` (both sessions, a call made in both, a run of families) and
   `sessionFamilies.ts` (the families a later file mixes with its own; one it alone draws from
   stays in it). A new tool's tests go into the file of its kind or a new one. Each start
   of a family has a stream of its own (its seed, its name, its number), so what it plays depends
   neither on the file it is in nor on what the others came to.
   They hold the session and the agent's tools in the core (#119, below)
   against `runAgentTool` on a `sessionEditor` over `memoryStore`: seeded sequences of tool calls
   by family (navigate, history, workspace, lens, export, arguments) on the corpus's histories,
   comparing after each call the answer, the workspace, the history's place and the open view;
   every family above a floor measured on 2026-12-21. Slice 2's tools likewise, in families of
   their own (boxes, lines, tags, groups, views, arguments) mixed with slice 1's, each tool
   answered at least once, not only refused. Slice 3a's tools likewise (comments, decisions,
   constraints, stereotypes, the model's reads, UML and SysML given whole, arguments), some
   families starting from a history with more of what they work on (decisions, constraints,
   profiles, UML classes, SysML requirements) recorded after its cursor; the comments are compared
   too, and the reference's `crypto.randomUUID` and clock are stubbed so that both sides make the
   same ids and day. Slice 3b's tools likewise (flows, interactions, timing, fragments, regions,
   SysML views, arguments), each family starting from a history with what it works on recorded
   after its cursor (a flow with steps along a relationship, a sequence diagram with lifelines,
   messages and fragments and a class with operations, a timing diagram with state changes, a
   composite state with states inside it, a SysML view), each new tool and `create_view` answered
   at least once. Slice 3c's rooms likewise: cards of every kind (Markdown, UML classifiers and
   objects, SysML elements, code elements, tables) added, edited, resized, made another kind and
   stereotyped, in a family of their own and one mixed with slices 2 and 3a, and each kind by
   hand. The reference's platform sizes a card with the core's own `cardRoom` (cardRoom.ts needs a
   page), so the two sessions agree on a room by construction: every card the reference sized in
   those cases is then held to apps/web's cardRoom.ts in Chromium (`cardProbe.ts`, below), and a
   room the core gets wrong fails there. Slice 3d's three tools of OCL constraints likewise, in
   three families: on the workspaces the model's own tests check (`corpus/out/ocl/`), on the
   corpus's histories with classes and constraints recorded after the cursor, and their arguments;
   the texts are the model's tests', made from the grammar, or broken, and calls between them
   change the slots, the messages and the boxes the constraints are about; floors on the results
   that hold, break and are undecided too, and the order of the answers' keys compared as well
   (`canonical` sorts them). By hand, every one of those workspaces is checked whole
   and constraint by constraint, and every field an answer can have must have occurred. SysML views
   made with filters and changed after they are made likewise, in four families: on the texts of
   the model's tests imported, on the corpus's workspaces with SysML views, on its histories, and
   their arguments; floors on the views a filter took a box off, brought one onto or left one
   undecided on. The reference asks a worker for these, and Node has no `Worker`:
   `js/__tests__/sysmlWorker.ts` gives it one that loads the app's own
   `workers/sysml.worker.ts` on the test's thread, asked by the app's own `lib/sysmlImport.ts`;
   it stands in for the thread and the two message ports only, and clones every message as they
   do. Each ported tool by hand too, with its refusals, and
   headless.spec.ts's cases that start with `add_box` on the core. Slice 4's tools
   likewise, at the end of the file: examples and landscapes on seeded sequences, their other
   workspaces made up; `check_diagram` on 10,000 seeded workspaces (`worlds.ts`) in which each of
   the 53 rules has something to say, whole and view by view; icons with seeded libraries
   (`pictures.ts`), 6,000 seeded imports and every picture of the app's library cleaned alike;
   20,000 seeded Compose files (`composeFiles.ts`), none of those written as people write them
   left by the core. `import_sysml` likewise, in four families: onto an empty
   workspace, the corpus's histories and workspaces made of the tests' texts, and its arguments;
   most texts are given a place for each of their boxes or for all but one (`placedText`), the
   others are laid out by the engine. `arrange_diagram` likewise, in seven families: views made
   for it (`arrangeWorlds.ts`: flat ones, frames in and beside one another, parts in the cards of
   their owners), the corpus's histories, SysML texts, flows and interactions, and its arguments;
   with floors on what the arranged view had in it (notes, frames, lanes, parts in parts), and on
   seeded parts in parts each part must stand in its owner's card after it, and a third press must
   move nothing. The
   reference's sessions run the REAL engine in every family, its own WebAssembly loaded in Node,
   and every place is compared exactly. What of it sessions seldom show (a label beside its line, two
   rows at a corner, a container as wide as its title) apps/web's own functions answer to
   seeded cases kept in `src/session/testdata/arrange.json`: `js/__tests__/blocks.spec.ts` holds
   the file to them (`BLOCKS_RECORD=1` writes it anew), the Rust tests hold the core to the file.
   `import_diagram` likewise, in ten families of 150 starts: one for each format, one for
   interactions, one of every text the tests read or the journeys open, and its arguments; half onto
   an empty workspace, half onto the corpus's, with views opened, boxes added, moved and deleted and
   the history travelled between the imports. XMI is also made with boxes in boxes, ports on them
   and only some of them placed. Floors stand on what the imports did (arranged, brought as drawn,
   sizes kept, notes, ports, places on views inside boxes, interactions into the open view and
   beside it). What each text reads as is not compared here but in the `imports*.spec.ts`. The core
   runs every tool of `agentTools`, in its order: a new tool of the app makes that test fail until
   the core has it.
11. `js/__tests__/ocl.spec.ts`: OCL in the core (`src/ocl/`, slice 3d, below) against
   `@drillgram/model/ocl` as it is, which needs no page: the tree with its positions, or what does
   not parse and where; each value as `printOcl` prints it and what it says as a truth; every
   check of a workspace, key for key. On every text and workspace the model's own tests use, on
   the corpus's workspaces with a constraint, and on texts made at random from the grammar with a
   workspace's names (`oclTexts.ts`), a quarter of them broken by a cut, a swapped or an inserted
   token. The core is asked first: where it stops it says so, and the reference, which may never
   end there, is not asked. `OCL_COUNTS=1` prints what was compared, from which the floors are
   set. By hand: JavaScript's numbers and strings, order and identity, some 200 texts, most of
   which do not parse, texts nested as deep as anyone can write, definitions and interactions
   into one another, UML data that is not as the model writes it.
12. `js/__tests__/sysmlText.spec.ts`: SysML v2's textual notation in the core (`src/sysml_text/`,
   below) against `@drillgram/model/sysml-text` and its filters as they are, which need no page.
   On every text the model's own tests read (3,943, 446 of which do not read) and nine broken
   variants of each (cut, a token swapped, put in, taken out or doubled, names changed, a member of
   another text put in; `sysmlTexts.ts`): the lossless tree, the text printed from it, every
   element with what its names resolve to, or the error with its words, line, column and offset.
   Filters, those written in the texts and seeded ones, on every element; edits of the SysML views
   of the corpus and of the texts imported (`sysmlViewChangeProblem`, `sysmlViewFiltered`, asked as
   the app's worker asks them). By hand: every letter of Unicode, texts nested up to 60,000 deep,
   and what a filter can say. The texts of SysML read for the import too (`core.sysml.diagram`
   against the web app's `answerSysml`, lib/reading/sysml.ts, what its worker and a session with no
   page answer with): every one, six broken variants of each, alone and with other texts of the
   workspace, the package at the end of a text (`DiagramLayouts`) changed at random, and folders of
   files; the whole diagram, its places and the number of members kept as text, in the order of
   their keys, or the words of the error.

13. `js/__tests__/workspaceLog*.spec.ts`: the client of a workspace's log (#120, below) against
   apps/web's `WorkspaceLog`. The reference's own spec runs on it as it is
   (`workspaceLogReference`), so do the scenarios of `log.json`, with a page on top of the two
   servers in the browser (`workspaceLogScenarios`). `workspaceLog.spec.ts` plays schedules by seed
   on both side by side (`logWorld.ts`: one to three writers, a server that answers late, in
   another order, not at all or with a refusal, words from the room, reloads) and compares all
   they do, in order; every branch of the reference must be taken. On the core alone it holds the
   laws: nothing written twice, nothing lost without a word, in the end everybody shows the
   server's log, no conflict told where there was none. The schedules that went wrong once (#121)
   are played by hand, on both. `workspaceLogShown` plays the corpus's chains, for what is shown.
   `LOG_COUNTS=1` prints the counts, `LOG_SEEDS=20000` plays more.

14. `js/__tests__/imports.spec.ts`: texts read for an import in the core (`src/import/`, below)
   against apps/web's `readDiagramText` and the model's `textReportText`, on the whole answer in
   the order of its keys: the diagram, what is left out, the report, or the words of the refusal
   with its line. On every Mermaid text the model's and the web app's tests read or the journeys
   paste (`mermaidTexts.ts`), 24 broken variants of each, and 12,000 seeded texts of each kind
   made from its grammar, every second broken too. `importLines.ts` lists every line of a report
   and the words of every refusal: each must be seen, and a line the reference has new fails until
   it stands there. By hand: every letter of Unicode in an id, every colour of CSS, blocks nested
   up to 50,000 deep, 2,000 boxes of each kind, and what is left. `IMPORT_COUNTS=1` prints what was compared, from
   which the floors are set, and the times of the large texts; `2` prints the lines and refusals.
   `importsD2.spec.ts` and `importsCompose.spec.ts` hold D2 and Docker Compose the same way, with
   the harness all three share in `importCompare.ts` (what the web app answers: `readByApp.ts`): the texts and their generators are in
   `d2Texts.ts` and `composeTexts.ts`, the lines and refusals in `d2Lines.ts` and `composeLines.ts`,
   with texts for what the seeded ones come to seldom. The seeded D2 is of four kinds (as people
   write it, everything the language has, sequence diagrams, our own export), the Compose files of
   three (as people write them, YAML in every form it has, YAML's signs anyhow).
   `IMPORT_ROUNDS=150000` plays more of them; give that a cap on memory.
   `js/__tests__/imports.plantuml.spec.ts` does the same for PlantUML, against apps/web's
   `answerPlantUml`: every text the tests read and the journeys write (`plantumlTexts.ts`), what the
   model's writers write of up to 4,000 views of the corpus, 12 broken variants of each, and 9,000
   seeded texts of each of the six kinds; every start of a statement with every mark after it; and
   texts made from the reference's own regular expressions (`patternedPlantUml` reads them out of
   its files), matching or just missing, wherever a line may stand: mutants of a pattern that the
   grammars never told apart are told apart by these. A text counts for the kind the reference
   reads it as; the lines and refusals are in `plantumlLines.ts`, both ways.
   `js/__tests__/imports.drawings.spec.ts` does the same for the drawings, against `byApp`
   (`readByApp.ts`: the tool's readers in the order it asks them): the drawings the tests read and
   the journeys and the web app's specs make, worked out from their files (`drawingTexts.ts`); 6,000
   seeded ones each of Excalidraw's (`excalidrawTexts.ts`) and draw.io's (`drawioTexts.ts`), made as
   somebody draws and with what those tools never write; broken variants of all. On their own: XML
   against `parseXml` (`xmlTexts.ts`, 20,000 documents, each broken once too), PNGs whole and broken
   against `drawioOfPng`, and DEFLATE streams of every kind of block, which are packed into a PNG,
   since what it says is what the stream unpacks to. `drawingLines.ts` holds the lines and refusals.
   `js/__tests__/imports.xmi.spec.ts` does the same for XMI, against `answerXmi` and
   `xmiReportText`: the diagram, the places, the report and its words, each file as it is and for
   its interaction. The files (`xmiTexts.ts`): every one the tests read and the journeys open, other
   tools' among them, what our own export writes of the corpus's views, some of each kind with their
   layout, seeded ones as other tools write them, and all of them changed as XMI (an id, a type, a
   property, an element moved) and broken as XML. `xmiLines.ts` holds a file for each line of the
   report and each refusal, `validateDiagram`'s too.
   `js/__tests__/importRules.spec.ts` holds what an import asks beside the readers (`import_rule`,
   below) to the web's own modules, `lib/importFormats.ts`, `lib/sysmlImport.ts` and
   `lib/pastedKind.ts`: the menu's formats by the text of their JSON, 5,000 seeded picks of files,
   and under every format each text the tests read, 2,000 made by seed with three variants broken at
   their start, and 12,000 starts put together of what a text is told by and what only looks like it.
15. `js/__tests__/courses.spec.ts`: the functions of the courses' steps (`src/tutorial/`, below)
   against those in TypeScript. The web app's own specs of the C4 course's modules and of the
   fixture run in it as they are, each check, solution and pick they call asked of the core too;
   then every step from its start, from random parts of its solution, done, and with changes by
   seed on top (`courseEdits.ts`; `DRILLGRAM_COURSE_RUNS`, 52 a step); then a step done but for one
   mistake, one case for each verdict the rest never comes by. **Every text a check may say must
   have been said**: `verdictTexts` reads them from the courses' sources, and `NEVER` names those
   that are none, with the reason. A check whose new words no case reaches fails there.
   Words a check only matches with show in no verdict: `MATCHED` reads the other names a box may go
   by and the regular expressions of technologies and labels from the sources, and each is written
   into every step that asks after it.
   `DRILLGRAM_COURSE_REPORT=<file>` writes what was compared.
16. `js/__tests__/tutorials.spec.ts`: the six tools of the tutorials against `runAgentTool` on
   `useLesson`, whose store is in memory and whose bookmarks are in a stand-in for the browser's
   storage: both courses played from start to end, every refusal, undo, jumps, bookmarks of every
   shape a browser may have kept, and plays by seed of an agent and a learner on one course
   (`DRILLGRAM_LESSON_SEEDS`, 30 of each of three kinds). After each call the answer, the
   workspace, the log with who made what, the view, panel and preview and the bookmarks are
   compared.
17. `js/__tests__/keeping*.spec.ts`: workspaces kept without a server (#120, below) against
   apps/web's `browserServer`, `folderServer`, `homeLists`, `storedOutbox` and `chooseFolder`. The
   reference's own specs run on the core as they are, `home.json` and `log.json` among them
   (`keepingReference`). `keeping.spec.ts` plays schedules by seed on both side by side
   (`keepingWorld.ts`: two tabs on one browser's database or one folder; requests at once, sent
   again, with odd bodies and addresses; files that grow, are written anew, damaged, taken away, busy
   or foreign; a full disk; a clock that stands or goes back) and compares every answer, every look
   into the folder, every file byte for byte and all the database holds, after each step. Every
   branch of the reference must be taken but those that only pass a failed database on. On the core
   alone it holds the laws: what is taken is written once and in order, the head only goes forward,
   what is refused leaves nothing, and the core's own log of a workspace on top of it ends alike in
   two tabs that lose answers. `KEEP_COUNTS=1` prints the counts, `KEEP_SEEDS=2500` plays more.
   `sideBySide.ts` is what such checks share: the shortest schedule that still fails, and how much of
   the reference ran.
18. `js/__tests__/room*.spec.ts`: working together (#120, below) against apps/web's `collab/`. The
   reference's own specs of `Mesh`, `HostSession`, `GuestSession`, the room for the handshake
   (`rooms.json` among them), the selections shown and the name run on the core as they are
   (`roomReference`, `roomClasses.ts`). `room.spec.ts` plays schedules by seed in one net with the
   reference's browsers and in one with the core's (`roomWorld.ts`: the server's rooms, sockets and
   direct connections in memory, where everything on its way waits for a step to deliver it, so that
   it comes late, in another order or never; up to eleven in a workspace's room and more guests than
   a session takes; a server that starts again, connections that break on one side first, browsers
   without WebRTC, broken frames and messages nobody means) and compares, after each step, every word
   to the server and to each other, everything told and everything shown. Every branch of the
   reference must be taken but those named there. On the core alone it holds the laws: when all has
   come to rest everybody reaches everybody by one way, the same from both ends, at most 7 directly,
   and nobody waits for an offer that will not come; people are the same everywhere and each pointer
   where its owner's came to rest; nothing of a viewer's is taken; what a guest was told is written
   is in the log, once; and who leaves leaves no socket, connection, timer or room behind.
   `ROOM_COUNTS=1` prints the counts, `ROOM_SEEDS=2500` plays more.

19. `js/__tests__/canvas*.spec.ts`: how a view is looked at (#119, below). `canvas.spec.ts` compares
   each rule of `src/canvas/` as JSON text, every number to its last bit, with apps/web's
   `components/canvas/` and, for the rubber band, zooming and cards brought near, with Vue Flow's own functions and
   d3-zoom (`@xyflow/system`, a package of these checks alone): on every view of the scene corpus (in
   `canvas.views.spec.ts`, so that Vitest runs the two side by side) at the canvas of a phone, a
   tablet upright and lying and a desktop, with panels and without (of the grown views of more than
   60 cards every 20th), on seeded diagrams, and at the edges (no card, a thousand, all in
   one place, huge, below zero). Every block of the reference runs but those in `NEVER`, each with
   its reason. `canvasReference.spec.ts` runs the reference's own specs on the core.
   `canvasSession.fits.spec.ts` compares the fit of every corpus view in a session, and `.looks` seeded sessions
   of selecting, zooming, opening views, tools, undo and the lens with a small model of the web's
   (`lookModel.ts`), its invariants after every step; cards pulled, let go and kept, new cards placed. The sessions of
   `.drags` drag one card or several, let go or not, on Vue Flow's own `XYDrag` (`Dragger` in `inputWorld.ts`), the rules
   of apps/web's `session/drag.ts` and the layout engine of each side: what is shown at every step, the
   entry in the history and the glides. Those of
   `.connects` draw a line from a card and let it go, or pick its end from what "Connect to…" lists: which card takes
   it on Vue Flow's own `XYHandle` with a handle as large as each card (`LineHand` in `inputWorld.ts`), what it makes by
   apps/web's `session/connect.ts`, on every view of the corpus too. `.items` drags the messages and the state changes of
   every interaction of the corpus by apps/web's `session/itemDrag.ts`. They run side by side, with `lookWorld.ts` between them; the cases
   written by hand are in `canvasSession.spec.ts`. `CANVAS_SEEDS=5000` plays more diagrams.
   `canvasInput.spec.ts` (`inputWorld.ts`) does the same for what a person does there: the wheel, the
   mouse and up to four fingers, from down to up, as events on Vue Flow's own `XYPanZoom` and
   `XYMinimap` in a page without a browser, Mac and not; a card pulled at each corner and side, on
   its `XYResizer`; seeded keys in seeded places with seeded
   things open; the camera marks; and where forms, panels, a new card and the bar go. The page's own
   wheel and fingers (apps/web `canvas/gesture.ts`, #105) play the same events. One bit is let
   pass, and counted: two to the power of a turn of the wheel is each engine's own in its last bit.

"The same" is `js/canonical.ts`: keys sorted, except in records whose order the model keeps
(positions, sizes, …: `RECORDS`), where the order is compared too.

A check without teeth is no check: when you port a family, break the port on purpose (an id off
by one, a trim left out), see a check fail, put it back.

## The gate: a family before all it touches

A family can be ported before what it runs into. The boxes (`src/boxes.rs`), the frames of
groups (`src/frames.rs`) and views inside a box with their neighbours, deployments, boundaries
and System Context views (`src/opened.rs`, all from `workspace.ts`) take a workspace with no
notation but C4's, UML's and SysML's (`plain` in `src/events.rs`; C4 is a hint only the hints
read) and no connection with messages or constraints of its own.
So the chain is ported as far as it does something. Everything else answers "not ported". A family
that takes on more widens the gate, and its cases move from "not ported yet" to "compared" in the
count the differential prints.

Interactions (J107, J112, J115) pass the gate: `keptInteractionsAfter` runs in the chain after
every change (`src/interactions.rs`), so a card taken off a sequence diagram takes its lifeline,
its messages and its state changes along, on every drawing of the interaction. The interactions
stay JSON (`Value`), walked as JavaScript walks them; one not shaped as the model writes it
answers "not ported". Where the model's functions check `view.interaction` (`removeCards`,
`canLeaveOff`, `syncView`, `connectable`, `keptClearOfFrames`, `addExample`), the core does too.
A workspace that comes whole has its interactions checked as `validateInteractions` and
`validateInteractionView` check them (`src/valid.rs`). The random logs start from the corpus's workspaces with the most of
interactions, and from one the model makes with its own events (`sequencedIn`: a sequence
diagram, the same interaction as a communication and a timing diagram, a note stuck on a
lifeline), and the boxes family has events aimed at their drawings (`onDrawings`).

The events of sequence diagrams and timing diagrams are ported (`interactionEvents.ts`,
`timingEvents.ts`; `src/interactions.rs`, `src/timing.rs`), and so is a communication or timing
diagram of an interaction that is there (`viewAdded` with `interaction`, `showInteraction`).
Where the model compares a changed message or fragment with the old one as JSON text
(`editMessage`, `editFragment`), the order of keys counts: the core builds each object with its
keys in the order the model writes them, and compares order and all (`same_json`). A field the
model calls `.trim()` on that is no text is "odd", as the reference throws. These have a family
of their own in the random logs (`interactionsOf`, one log in eight, from a start that draws an
interaction): each event mostly as the editor sends it, now and then with anything in it, or
nearly every message added would be refused. Not ported yet: an interaction read from a file
(`diagramImported` with `interaction`, `importInteractionAnywhere`).

UML (J105 to J116, #42) passes the gate too: `uml` data on boxes and lines, kept as JSON
(`Value`) in the order the model writes its keys, tidied as `tidyUmlElement` and
`tidyUmlConnection` tidy it (`src/uml_data.rs`), and compared as JSON text where the model does
(`sameUml`). A box's own size and outline come from its metaclass (a state's, a pseudostate's, a
control node's, a port's; `src/uml.rs`). `keptPorts` runs last in the chain after every change:
a port stands on its box's border on every view its box is on, stuck on the box, and on the
frame of the view inside its box; where its box is not, it is not either (`withPorts`). The
events of UML are ported: a port added (`portAdded`), a line typed (`connectionTyped`), a box made
another metaclass or a pseudostate (`objectKindChanged` with `uml`), a constraint on a box or a
line (`constraintAdded`, `src/constraint.rs`, its name read off its OCL with the model's regular
expressions written out by hand), a profile's stereotype (`stereotypeDefined`,
`src/profile.rs`), an interaction overview's node opened onto its interaction
(`interactionOpened`, `src/overview.rs`). A workspace that comes whole has its UML checked as
`umlElementProblem` and `umlConnectionProblem` check it (`src/valid.rs`). The random logs start from the
corpus's workspaces with the most UML and from its interaction overviews, and the boxes family
has the events of UML aimed at them (`umlOf`); a generator may give two steps in a row (a box
made an overview's node, then opened).

SysML v2 on boxes and lines (SysML 1/10, 4/10, 6/10, J152) passes the gate too: `sysml` data
kept as JSON in the model's order, tidied as `tidySysmlElement` and `tidySysmlConnection` tidy
it (`src/sysml_data.rs`), compared as JSON text (`sameSysml`). Ported: a box added, edited (what
it keeps of an imported text stays, `keptSysmlSource`) or made a kind with SysML data, a SysML
package's folder, the sizes of junctions and control nodes, a port usage and a parameter's pin
as ports, a pin on the side its direction gives it, a port usage's name outside its box in the
room a frame keeps around its cards (`src/sysml.rs`), the notation the view inside a SysML box
opens onto, a line drawn or typed in SysML with a succession's or transition's label. In the
chain after every change, the imported texts go along (`keptSysmlSources`) and a part usage typed
by a part def gets copies of the parts, ports and junctions the def owns, and of the lines between
them, kept in step (`keptInheritedFeatures`, `src/inherited.rs`). The model tells a change of the
views alone by the model's identity; the core by its value, which answers alike unless a change
makes an equal model anew. On an interconnection view (`sysmlInterconnection`, SysML 4/10) the
copies new to it come in off to the right of all, their ports where their members stand on a def's
card (`shownView`); then, after the ports are stuck on their boxes, every part goes into its
owner's card, a container moved takes what it holds along, grows round it with room for its
title and pushes what it grew over below (`keptNestedParts`, `src/nesting.rs`), and the ports go
round again; a card moved is in the way of none it nests with (`nestedWith`). A SysML view
(SysML 8/10, `src/sysml_views.rs`) is added with its data, tidied as `tidySysmlView` tidies it,
its notation by its rendering or type (a name JavaScript finds on every object, `constructor`,
draws the general view, as the model's table lookup does) and what it exposes on a grid; its data
is edited (`viewSysmlSet`, with what its filters say of its boxes) and it moves into another box
with the views within it (`viewMoved`). A SysML sequence view is UML's sequence diagram in its own
notation. A workspace that comes whole has its SysML checked as `sysmlElementProblem`,
`sysmlConnectionProblem`, `sysmlViewProblem` and `sysmlSourceProblem` check it. The random logs start from the corpus's workspaces with
the most SysML and from two the model makes with its own events (`partsIn`: defs with parts,
ports, a junction and lines, usages typed by them, by a qualified name too, a line to a copy, an
action with pins; once more with the Car drawn as an interconnection view), and the boxes family
has the events of SysML aimed at them (`sysmlOf`).

A workspace that comes whole (`checkpointLoaded`, `workspaceBrought`; `src/loaded.rs`) is read
into the typed workspace first and then checked as `validateWorkspace` checks the JSON, after
`mended`; the form of its UML, SysML and interactions as `src/valid.rs` checks it, a yes or no
for each of the model's `…Problem` functions (only whether something is wrong counts, not the
words). A form of an earlier version is made this one's before it is read, as `upgrade` does
(`upgraded`; [What earlier versions wrote](#what-earlier-versions-wrote-119)). What does not read, or
reads with less than it said (a key no field knows, a `null`), and what is not plain
answer "not ported". The random logs load the starts of UML, SysML and interactions with one
spot of that data changed (`DATA_BROKEN`, seeded), and a check loads each of them alone, with
every kind of spot swept as well (`DATA_SWEPT`: each given values near its own, or taken off, or a
key added; about 6,500 loads in 4 s): the core must find each well formed or not as the reference
does; a box kept as drawn (J181) carries its figures, checked as `svgDrawingProblem` checks them
(`src/svg_drawing.rs`). A checkpoint loaded where the workspace is the same already changes
nothing (`sameWorkspace`): alike whatever the order of the keys of its objects, but in the order
of each record. The reference compared the JSON text until 2026-12-20, so a workspace made by
other steps than the checkpoint's was another; the core keeps no such order, and the journeys
running the core beside the model found it (#111).

The examples of the catalogue (`exampleLoaded`, `exampleAdded`; `src/examples.rs`) are built as
the model builds them, step by step through the ported editing functions, so the core holds no
copy of a finished example. Their text is transcribed from `examples.ts` and `cloudExamples.ts`:
a change there is a change here, and the crafted cases load every example in each edition. A
load (`LOADS`: examples, a brought workspace) keeps its views as they were saved: what frames
came over stays where it is.

Gathering from other workspaces (`workspacesGathered`, J99; `src/gather.rs`) tells "nothing
changed" as `gatherSources` does (`sameModel`): the typed models are compared, alike whatever the
order of the keys of their objects. Until 2026-12-22 the reference compared the model as JSON text,
and a file whose keys come in another order made `update_from_sources` record a change of nothing.

A diagram brought onto a view (`diagramImported`; `src/imported.rs`) is ported for boxes,
relationships, a boundary, boxes inside others with the views inside them, frames of the file and
sticky notes stuck on cards, at the places given or on free slots (`placeEach`); and for UML and
SysML on boxes, lines and the boundary: a port stuck on its box (J109), placed by `withPorts`
and, where the file places it nowhere, on the side its connectors go to (`importedPorts`,
`portsAround`), the constraints a relationship names, the regions of a state (J105), the switch
of the box around a view, a SysML box whose parts are connected opening onto an interconnection
view, the notation of the file on a view of none; and a deployment diagram (J91), which comes in as any
other, its boundary, its UML and its notation too (until 2026-12-29 a way of its own left them out),
but for two things: a container or software system in a node is an instance of the box of its kind
and name (`deployment_instance`), and a line the model has is not made twice (`deployment_lines`,
which puts the lines left out before last, so that a log from before names the others by the same
ids). A replayed log can place a card elsewhere where a note or a port took a card's place before. Onto
a flow it brings its boxes, as any other (until 2026-12-29 nothing). The box around the boundary
(`enclosing`) is brought in for no diagram. `validateDiagram` is
ported for that: what it refuses changes nothing. An interaction (`src/imported_interactions.rs`,
J107, #42) goes into the view when it draws one in the file's notation, else into a view of its own
beside it named after the file; its participants are the boxes of their names, its messages and
fragments come after those there with fresh ids, and what a timing diagram says is added. The
interactions a diagram names (#43) come as sequence diagrams of their own, and the refs name them
by their ids (`importNamedInteractions`, `interactionOfRef`). A box kept as drawn (J181) keeps its
figures, checked by `src/svg_drawing.rs`, and is placed as drawn; its text may be a drawing's
(J180). A SysML v2 text (SysML 2/10) is kept under an id of its own that its boxes' origins name,
its views (SysML 8/10) become views of the boxes that own them (`withSysmlViews`), and the text
keeps what the export would write at its end now (`SysmlSource.layout`, SysML 3/10), written by
`src/sysml_layout.rs` (`sysmlDrawingOf(sysmlDiagramOfView(…), true)`: the view's boxes nested,
each named by its element in the text, where each view draws them, what C4 says of them, lines
drawn their own way, rows, messages that are no transfer); it is written again after the
keepers have run (`withSysmlLayoutsCaptured`). Numbers are printed as JavaScript prints them
(`js::number_string`), lines sorted by UTF-16 code units, records walked in JavaScript's key
order. Anything the reference would
read otherwise than as text or numbers answers "not ported". The random logs import the diagrams the exports write of the starts of UML and SysML and
made-up ones of either (`modelled`, now and then with one fault), of deployments (`deployed`) and
of interactions (`interacted`: lifelines, messages, fragments, refs, timing, the interactions they
name; one fault in four), of SysML texts (`texted`: boxes with origins, rows, lines of
membership and of SysML drawn their own way, the views a text defines with places, a sequence it
names; one fault in four), of boxes kept as drawn (`drawnDiagram`: paths, ellipses, texts and
images; one fault in four), and four checks import those that carry UML or SysML, the
interactions, the SysML texts (each kind of usage of the layout written at least 30 times) and the
drawings, onto a few starts. Crafted cases take drawings to their limits
(the most figures, the longest path and text, counted in UTF-16 as the reference counts them).
Even an empty diagram makes a new workspace in the reference, and so in the core.

The core's checks run after the tests of the other packages (the root `test`), not beside
them: building the core, recording the corpus and the random logs keep the CPU busy for minutes,
and beside them the slowest tests of the web app ran past vitest's 5 s on CI (2026-12-19).

### What earlier versions wrote (#119)

A log on the server is never changed, so the core meets what every version before this one wrote; a
browser may still hold a workspace from before the app had a server (J61). A form it does not take is a
workspace that does not open, so it takes every one the model takes. To find them, the model's own
tests were run at 124 commits from 2026-11-26 on (the last one of each day, and each one that changed the
type of an event or of a workspace), with a hook in that commit's `applyEvent`, `parseWorkspace` and
`parseHistory`; what they were given was opened on today's core and today's model with
`packages/core/bin/check-logs` (2026-12-23: 32,096 logs with 264,464 changes, 300 of them put together
from four versions each, and 2,837 saved workspaces; alike, once these two were mended):

- **Workspaces of before 2026-12-03** (`upgrade` in the model): the Overview called `context`, a C4 level
  on each view, a System Context view beside the view inside a system, up to six icons on a card, and an
  interaction held by its view. The core refused each, and so the log of a workspace that one was
  brought into.
- **`viewAdded` with a whole interaction** in it, of some hours of 2026-12-02: the model adds the view and
  leaves the interaction alone.

`js/__tests__/earlierForms.json` keeps the smallest set of what was found that has every form today's
own tests write no more, and `earlierVersions.spec.ts` takes each through every way in: kept in a
browser, in a log, loaded as a course's checkpoint, gathered for a landscape, waiting in the outbox, sent
by a page that is still open. When the form of an event or of a workspace changes, add the one of before.

## Text layout (stage 2, decided by spike B, #105; built in #116, slice 5)

The core measures and breaks text itself, the same on Linux, in WebAssembly and on the iPad;
the client measures only what the core's fonts do not draw. Spike B (2026-12-20, numbers on
#105) measured 708 strings of the corpus and awkward ones at the app's 16 fonts in Safari,
Chrome, Core Text and `rustybuzz`. `src/text/` is what came of it; apps/web does not use it yet.

- **Fonts** (`fonts/`, made by `bin/fonts`, python3 with fontTools 4.66 and brotli): Geist 400,
  500 and 600 and Geist Mono 400 and 600 as static instances, units scaled to 8192 an em first,
  then instanced (the variable font would have `rustybuzz` round kerning deltas at 500 and 600 to
  whole units, up to 0.6 px). 8192, a power of two, not the 12000 of spike B (#118): on Linux both
  browsers measure with FreeType, which scales a font by size over units per em in 16.16 fixed
  point, exact for a power of two, at 12000 up to 7e-5 of a text's width off (0.21 px on a title
  of 200 letters); 16384 overflows Geist's outlines. One file per subset of
  `@fontsource-variable/geist` 5.3.0 and `geist-mono` 5.3.1 (Latin, Latin Extended, Cyrillic,
  Cyrillic Extended, Vietnamese; Mono also Symbols 2), without outlines: 27 files, 141 KB.
  `faces.json` keeps each subset's `unicode-range`. The core tries the faces as a browser does:
  the last declared first, a cluster in the first face that has it all, nothing shaped across
  faces. OFL-1.1 (REUSE.toml, NOTICE).
- **The page's fonts** (#118): `bin/fonts` writes the same instances with their outlines, as
  woff2, into `apps/web/src/assets/fonts/` (27 files, 188 KB; Latin at a weight is 11 to 16 KB),
  with `fonts.css`, which declares them as `'Geist Static'` and `'Geist Mono Static'` in the order
  of `faces.json`, and `OFL.txt`. They differ from the core's in their outlines and in how they
  ask to be rasterised (the source's `gasp` and `prep`: without them Chromium on Linux fitted the
  far-out names to other widths, J9); their metrics are the core's. The page draws every text in
  them (main.css `--font-sans`, `--font-mono`) and measures in them (scene/text.ts `SANS`,
  `MONO`); the export puts the faces its texts use into the SVG (`export/fonts.ts`). Never edit
  them by hand: run `bin/fonts`, which writes both sets in one go.
- **Roles** (`roles.rs`): the 36 fonts the app writes, by name: family, weight, size; no two are the
  same. The 16 of drawing.ts's `FONT`, two of interactionDrawing.ts, the decision badge of
  CardMarks.vue, those of a card's Markdown (its headings, bold, a note's and a table's text), and what a line
  of the model's graph says.
  Bold is 700, drawn by the face of 600, the boldest there is (`BOLDEST`), as in the browsers. The
  web draws and measures the mono roles in Geist Mono, as the core does (#118).
- **Shaping** with `rustybuzz` per run, clusters with `unicode-segmentation`. Words are shaped
  apart at U+200B and U+00AD (no kerning across them), as Chromium and WebKit do. How a face shapes
  a script is planned once (`plan_of`, `measure.rs`), and a run of plain letters (ASCII) is not
  shaped at all, nor a word of them that ends at such a sign (a name has U+200B wherever it may break), but summed from its pairs (`plain.rs`, #119): in these faces a letter's advance
  depends on the next one alone, but for ligatures (`ff`, `tt`, `->`, …), whose stretches are shaped
  once and kept. `text/tests.rs` holds the sums to shaping, for every pair and 6,000 texts a face
  and weight: another font whose rules reach further fails there.
- **Blanks as canvas has them**: tab, newline, form feed and CR count as a space. U+2000 to
  U+200A, U+202F, U+205F and U+3000 have no glyph in Geist and get the width HarfBuzz makes up
  for them, which is Chrome's (en space ½ em, em space 1 em, thin space ⅕ em). WebKit gives
  thin, hair, figure and narrow no-break spaces other widths (up to 1 px), and ZWJ between
  letters too: the browser check leaves those texts out for WebKit.
- **The client's widths** (`ask.rs`, `text_layout` in wasm and the iPad's `dg_ask`): `{asks, widths?,
  forget?}` answers `{answers}` or `{needs: [[role, run]]}`. A run not yet measured counts as
  infinitely wide, so one round names every run a wrap or cut needs, and the clusters of a text that
  may break inside it (`flow.rs`), by which the next round guesses where the lines end; the client
  measures them all at once and asks again. As many rounds as a text takes, each with all the widths
  so far (`widthsSoFar` in js/canvasCore.ts, for a layout, a scene, a picture and a tool alike): a round goes
  on only where the core names a run it was not given yet, else it is an error in plain words, so
  that it always ends (`textRounds.spec.ts`). It gave up after six until 2026-12-29, on 17 of 60 long
  descriptions in Khmer, Lao or Burmese; most texts take two or three. What else a tool wants of its client
  is asked four times at most. The core keeps each width per role and run (thread-local, 100,000 at most).
  A session opened with `guess` asks for none: its tools guess what they lack (`guess.rs`), but for an SVG.
  That is for the server alone, which has no client ([server.md](server.md), J201).
- **Lines** (`wrap.rs`): `wrap` and `truncate` as scene/text.ts makes them, between grapheme
  clusters, never inside one: text.ts cut between UTF-16 units until slice 6b, which changed it
  to clusters (`Intl.Segmenter`) so that the two agree (a pair of surrogates was cut in half, a
  line could start with a mark). The corpus check (js/__tests__/text.spec.ts, the core's widths
  in both) gives the same lines for every text of the scene corpus and the crafted ones. Measured
  by the core's `Measure` or by a width passed in (`Widths`: the display list's).
- **A card's room** (`card.rs`, `cardRoom`, #119 slice 3c): each of cardRoom.ts's probes from
  main.css, picked as `probeFor` picks them: the default (name, text, kind), a code element (kind
  on top, the name beside its badge and icons, its text in Geist Mono), a UML classifier or object
  (keywords, name, a compartment per kind of feature, slots, tagged values, text, kind), a SysML
  element (an actor's figure, a case's subject frame, keyword, title, named compartments) and a
  table (a row per column with a name, or the line for none). The offsetHeight is rounded, the
  probe's air added (6, 2 for code, UML and SysML, none for a table), then the grid's steps.
  Markdown is read by the core's reader (`src/markdown`, below) and laid out in blocks
  (`blocks.rs`: 0.45 em apart in the block's own size, cut to 1/64 px as LayoutUnits are;
  headings, lists with their indents and a task's box, quotes, blocks of code, rules), its inline
  runs in their faces (`flow.rs`: bold, italic, inline code with its padding). The live picture draws
  the text by the same code ("The picture of a live canvas", below). Lines break where the browsers
  do, not where text.ts does: at collapsible blanks and between any two signs Chromium breaks
  between (`breaks.rs`, a table measured there, the same as apps/web `scene/lineBreaks.ts`); a word
  too long anywhere where the probe says so. The text of each font in a line is made up to 1/64 px,
  the browsers' unit, and a line may be one unit over its room. Not yet, `{unported: why}`: a
  picture, an item of a list that starts with neither text nor a list. A text
  slanted in a font no face of the core draws is measured upright, as in the picture; the browsers
  draw Greek so (in a quote too) in a slanted face of the font they fall back to, and 4 cards of 5,173 are a step of 20 px
  lower there. Code in a code element's text is as high as in Chromium (14.4375 px a line; WebKit's are 14.5).
- **A Markdown table on a card** (`js/__tests__/cardTables.spec.ts`, 2026-12-30): its columns share the width
  as Chromium shares it, by the least and the most each needs; a row with nothing in its cells is its padding
  alone. In Chromium 2 of 500 cards with ordinary tables and none of 1,200 with harsh ones have
  another room, by a step of 20 px; in Firefox 3 and 74. WebKit has another on 72 and 189, one or two steps of
  the ordinary ones: the core is held to Chromium. Until then such a card had no room at all (`{unported}`), and
  a box with a table in its description was not saved.
- **A very long text on a card** (`text/flow.rs` `widest_cluster`, `text/wrap.rs` `fitting`; apps/web
  `scene/textFlow.ts`, `scene/text.ts`): the canvas is painted on the page's main thread, and the server draws for an
  agent, so the work grows with the text and not with its square. What the least width of a cell is, is found by
  measuring each sign with at most 63 others; where a text is cut, from its near end. Before, each sign was measured
  with all before it, and each cut tried from the far end. A text of 20,000 characters, the most an agent gives
  (the full build under Node, 2026-12-30), in words, and as one word:

  | | Before | Now |
  |---|---|---|
  | The room of a card with it in a table's cell | 2.5 s, 1.7 s | 35 ms, 0.2 s |
  | The canvas's picture of that card | 2.2 s, 1.9 s | 25 ms, 0.2 s |
  | The SVG, in a cell or as plain text | 67 s, 409 s | 14 ms, 14 ms |

  The tests count the letters measured, not the time (`textFlow.spec.ts` and `text.spec.ts` of apps/web's
  `scene`, `text/tests.rs`).
- **Other scripts on a card** (`js/__tests__/cardSigns.spec.ts`, 2026-12-29): a card in emoji or with wide
  spaces has the room Chromium gives it, but for the slash below. One in Chinese, Japanese, Korean or with soft
  hyphens has another on one card in a hundred, by a step of 20 px (Japanese up to two), and one in Thai (one card in four, by up to
  four steps) or Khmer, Lao or Burmese (one in eight, by up to two) more often: the browsers break those four
  between words they find in a dictionary, which the core has not, so it fills each line. No font of the
  app draws them, so the numbers differ with the machine's fonts: these are the higher of a desktop's and the check image's. Until then such a card had no room at all
  (`{unported}`), and a box with a tick in its description was not saved: a step off is
  better. The spec holds each script to a number of cards; it is not to be raised but with a reason.
- **Known to differ, and left so**: a slash before a Latin letter, with only signs since a letter of another script
  ("Москва ✔️://example.com", "数/a"). Chromium shapes the signs with that letter's script, so the slash is not kerned
  with the letter after it (up to 0.49 px wider); the core shapes what one font draws together. A line that just
  fits then breaks in the page: a step of 20 px on 1 of 900 cards. WebKit does it otherwise again.
- **Whether a card's text shows at a size** (`card_fits`, `core.text.cardFits`, #119): the same five
  layouts at any width and with the room an outline keeps at that size, asked what the page asks its
  probe: nothing that does not break wider than the card by more than a pixel (the probe's
  `scrollWidth`: a word of the name, a column's or a compartment's name; the name and the kind's line in
  their own room), and the card as tall as its text, or 480. Widths are in the browsers' units: a line's
  is made up to 1/64 px, then whole pixels are compared. A name is not cut at two lines in the page
  either: `block` comes after `line-clamp-2` in the app's stylesheet and wins. A block of code wider
  than the card scrolls; where the bar's room decides (17 px, none on a Mac), it is `{unported}`.
  `cardFits.spec.ts` looks for the edge in the page by halves (the least height at a width, the least
  width), over the corpus's cards and seeded ones of every kind and outline: 43,000 sizes, none
  otherwise in Chromium. WebKit makes a word's width down, not up (1 of 5,000 answers otherwise); Firefox breaks
  lines at other signs too (1 of 100).
- **The browser check** (js/__tests__/textBrowser.spec.ts, in `pnpm test`, so in bin/ci-check's
  image with Playwright's Chromium and WebKit): widths within 0.15 px on every text the core's
  fonts draw, the same lines at the card widths, and the same card heights as cardRoom.ts's
  probe in the page. Measured in the fonts the page serves (its own `fonts.css` and files, under
  the families `SANS` and `MONO` name, at each role's size), every role at every weight alike
  (within 0.006 px, 2026-12-21), and in the core's own instances at ten times the size. Canvas
  and the probe use `geometricPrecision`: by default Chromium on Linux fits glyph advances to
  whole pixels. So do the app's own measures (`measureNow` of export/measurer.ts, `textWidth` of
  labelSize.ts) and the letters the canvas paints (main.css `.display-canvas text`): the page's picture
  of a view is then the core's to the last bit, and nothing moves as the core's takes its place (over
  the examples' 18 views no piece of 405 is another in Chromium or WebKit; before, on Linux, all 405
  were in Chromium, by up to 3.4 px). Before #118 the page drew with the variable woff2, which both browsers on Linux
  take at 500 and 600 with advances rounded to whole font units (up to 1.16 px over 80 letters):
  it was held at 400 and in Geist Mono only. Since slice 3c of #119 also every kind of card
  against apps/web's cardRoom.ts itself (`cardProbe.ts`: cardRoom.ts and main.css built by
  apps/web's own Vite and Tailwind, nothing written out again): 600 seeded cards of each kind
  (`cardKinds.ts`), the corpus's and the cards of the check above; that one keeps to the cards
  of the default probe it writes out. The core is held to Chromium on every card it lays out, and
  to WebKit wherever the two browsers agree; they disagree on under 1% (WebKit gives the line
  after a word broken anywhere some 0.2 px more, and fits a borderline line in the font it falls
  back to), measured 2026-12-21 on six seeds with no other difference.
- A client sets the font once per run: Core Text drops ligatures at run boundaries (3.5 px).
- Open: apps/web to use it (cardRoom, the canvas, the export); a cluster with a decomposed accent splits a
  run where a browser composes it (up to 0.7 px; NFC first would fix it); whether Geist draws
  Greek.

## History and the log (#110)

The history of a workspace (`src/history.rs`, from `history.ts` and `log.ts`) is the reference's:
a change that changes nothing is not logged, the label typed right after drawing a line joins
that line's change, the log keeps `MAX_LOG` changes and the older ones go into the base, `goTo`,
`restore` and `undoFloor` as there; the comments (J17, `src/comments.rs`) beside the changes, out
of reach of undo. The entries of the server's log add up to a history (`replay`): what no version
wrote is passed over, and so is a change the reference throws on ("odd"); a change the core does
not take makes the whole replay "not ported". A saved history is read as `parseHistory` reads it.
Both answer the history with the workspace at its cursor, never with the states between its changes:
a thousand of 3,000 cards ran the module out of its 4 GB. No client needs them all; who needs one
keeps the history (`core.histories`, `open` or `adopt`) and goes there.

The reference keeps every state between the changes and shares their parts; Rust would copy each
whole, some 2 MB for 2,000 boxes. So the core keeps what is between each two states (`Between`,
`src/between.rs`: the boxes, lines, cards' places and fields a change made other ones, as they were
and as they are) and three states whole: the base, the one where the cursor is and the newest. Any
other is made of the nearest by these steps, back or on, and no change is applied again; a log just
read has the steps too. They take at most `ROOM` (8 MB, about; a change takes some hundred bytes to
a few kB). Where they would take more the oldest go, and the states up to there are kept about
`EVERY` (16) changes apart and the changes between them applied again: the reducer gives the same
workspace for the same events every time. A new field of the workspace or of a view does not
compile in `between.rs` until it is told there.

`js/__tests__/history.spec.ts` checks it: chains of the corpus (runs of cases of one test file
where each starts from what the one before left) made into logs, seeded, with moves, restores,
comments with awkward text, clears, lines labelled right after they were drawn and entries no
version wrote between the changes; both replay each log and every state is compared, asked for one by
one of a history the core keeps. On such a one, chains by seed do what a person does: a change by
someone, a comment, a move and a restore, each on a copy, and what it wrote and made is what the
model's function of it does. Logs past
`MAX_LOG`, the floor of undo after an example, and saved histories, broken ones too, have tests of
their own.

## What a change costs (#119)

A change costs what the workspace is large, not the square of it; the reference and the core do it
alike, so that a change to one is made to both:

- A box is found by its id in one look: `Model::object` and `Model::place` (`src/model.rs`), the
  model's `objectById`. Never search `objects` by id in a pass over cards, lines or views. The core
  writes down where the boxes stand once searching has cost more than that. A place is looked at
  before it is believed, so code may change the list as it likes; where enough of it is out of date
  it is written anew. A box that is not there is searched for in full.
- After a change only views whose frames can have changed are gone over (`kept_clear_of_frames`,
  the model's `keptClearOfFrames`). What a frame is drawn by is written down field by field, and a
  new field of a box or a view does not compile until somebody decides on it: what the view says
  itself (`same_frames`, `OF_A_VIEW`: places, sizes, groups, what is stuck on what, and the like;
  not its lines or its notation) and what its cards, the box it is inside and the boxes around
  these are (`same_to_frames`, `OF_A_BOX`: kind, shape, UML, SysML and the box it stands in; of a
  SysML port its name too, which stands beside it). In a deployment node it is what is deployed
  there as well, which every view of the node asks the first one for. So a box renamed, edited or
  tagged and a line labelled go over no view, a card moved over its own, and a box of another kind
  over those that show it or something in it. What makes frames depend on something else is added in
  both; a card that then goes out of a frame is a case for `frames-stay-clear.spec.ts`.
  `js/__tests__/everyView.ts` holds the rule against going over every view: the corpus, drawn logs
  and drawn frames spec give it each change they make, to the same places.
- The view that is gone over is not copied, and the sticky notes are asked of its own cards, not of
  the workspace: a box renamed among 2,000 took the core 0.37 ms with that and takes 0.04 now.
- On such a view a frame of a group that is where it was has only the cards asked after it that are
  elsewhere, new or no longer in it (`Framed`, the model's `comeIntoFrames`), and the frames are
  worked out once for each place the cards have. Whether a card stands in a frame is asked from the
  card (`Nesting`, `framesAround`), after the look at where it is. A card looking for a place out of
  a frame looks at what is beside its row. Every frame was worked out for each of them before, and
  held against every card: with 30 frames around 300 boxes one box added took the model some 25 ms,
  now 1, and a history of 689 changes 3.5 s to open, now 0.13 (the core 1.5 s and 0.2).
- Of such a view each card is looked at a few times for a change, and counted (`a_change_looks_at_each_card_of_its_view_a_few_times`
  in `src/frames.rs`, `manyGroups.spec.ts`), because opening a workspace plays its whole log: that
  costs the changes times the cards of the view, about four times as much for twice the boxes, and
  what each card costs is all there is to save. The view before the change and the one after it are
  gone through side by side (`Elsewhere`, `elsewhere`; `InStep` in `src/quick.rs`: a record or list
  asked in its own order hashes nothing), and the frames stay where they were unless a card in one
  went elsewhere. What moves cards out of frames copies the places once for all of them in the
  model (`toMoveOn`, `movedOut`): a copy of 2,000 places takes V8 0.35 ms, more than any other look at
  them. 2,000 boxes in 100 groups with their lines (4,491 changes) opened in 3.9 s on the core and
  6 s on the model, and open in 1.1 s and 2.4 s.
- What keeps a dragged card from a place is worked out once for the card (`KeptClear`, the model's
  `clearance.ts`, the core's `src/clearance.rs`): the card and the frames that go with it, and what
  each keeps its gap to. Left and right hang on the place's `x` alone, top and bottom on its `y`, so
  the search for a place (`nearestClear`) asks for the 121 columns and 121 rows of the grid around,
  not for each of the 14,641 places. Every frame was worked out for each of those before: dragging
  a card of a frame across 320 cards in 192 frames took the page seconds a step. A new rule on where
  a card may land is one more `KeptClear`, never a function asked of one place after the other;
  `js/__tests__/landing.spec.ts` holds them to the plain rules on drawn worlds full of frames.
- What a pass needs of the whole workspace (the ports by their boxes, the views before) is made once
  for all views.
- A copy of a workspace copies no box, line or view: `Workspace` holds each as a `Shared<T>`
  (`src/shared.rs`, an `Arc` read and changed like the part itself), as the reference's objects are
  shared by its states. The first change to one that is shared copies that one, and so does every
  `&mut` of it, also where nothing changes then: look before you ask for one, in a loop over all
  views above all. Two that are the same `Shared` are alike without a look inside, which is how
  `kept_clear_of_frames` finds what a change touched. Before that a log of 200 changes to 2,000
  boxes took 1.5 s to open in the browser, nearly all of it copies; now 0.3 s.
- So are the lists of the model and the large parts of a view (its places, lines, sizes, frames and
  what is stuck on what): a line drawn on a view of 2,000 cards copies its lines and not its
  cards, and what a change touched of a view is seen the same way
  (`a_change_copies_only_the_parts_of_a_view_it_changes`). `Between` compares two states in place and
  keeps copies of what differs alone; past `MAX_LOG` the base is made of the one before it, not of a
  copy of that.

What is written down takes some 120 kB for 2,000 boxes in the core, 60 kB in the model. In the core
a workspace shares it with the one it was made from; the states a history keeps for undo let go of
it, all but the cursor's and the newest. The model has it for the four lists of boxes looked through
last.

Tests that count, since time depends on what else the machine does: `src/work.rs` (`did`, which
compiles to nothing outside of the Rust tests) and the model's `largeWorkspaces.spec.ts` make every
plain change on a workspace and on one four times as large, and fail where that is much more than
four times the work. A new search or pass through all boxes, lines or views calls `did`. So do the
fit of a view (`canvas/fit.rs`), the places of the cards an import brings (`place_each`, which finds
the cards near a place by cells of the plane, as the model does) and the questions of the reader of
XMI (`Tree::step`), each with a test of its own beside it (`assert_grows_along`), and so
does a view full of frames (`frames.rs`, the model's `manyGroups.spec.ts`) and a card dragged on one
(`session/landing.rs`, the web's `session/__tests__/landing.spec.ts`). For the model and the
web app V8 counts ([verification](verification.md)).
`a_change_copies_only_what_it_changes` there makes the same changes and counts the parts that are
other ones in memory afterwards: 12 at most.

## The log of a workspace (#120, stage 2.5)

`src/workspace_log.rs` is `WorkspaceLog` (apps/web `lib/workspaceLog.ts`) as a state machine behind
a handle: what to ask the server, when to wait, what to show. It asks nothing itself and has no
clock and no ids. `js/workspaceLog.ts` is the client for the web, with the class's own interface;
the web app opens workspaces on it ([above](#the-editors-log-on-the-core-119)). A client
in Swift is the same loop:

1. Ask the server for the log from 0, then load the outbox. `log_open` `{who?, head, entries,
   waiting?: {after, entries}, limits?}` gives `{log, shown, outputs, writing, looking}`, or `{unported}`.
2. On every event of the client `log_give` `{log, input}` gives `{outputs, writing, looking, odd?,
   unported?}`. Carry the outputs out in their order, before the next input's. An input given from
   inside a callback has its outputs carried out after those left.
3. `odd` or `unported`: the change was refused and nothing is changed.

| Input (`do`) | When |
|---|---|
| `change` `{event, at, id, by?, confirm?}`, `comment` `{event, at, id}`, `move` `{position, id, confirm?}`, `restore` `{id}` | The user, or an agent (`by`). `id`: a new one each time, used or not. `confirm`: `saved` or `declined` follows with this id |
| `bring` `{base, log, cursor, now, ids}` | A history into an empty workspace; `ids`: one for each change and two more |
| `clear`, `pull` | Delete the log (writing waits for the answer; what waited at the press is dropped once it succeeded); look for what others wrote |
| `received` `{head, entries}`, `tentative` `{after, entries}` | The room: what the log kept; what another browser says directly |
| `read` `{request, head, entries}`, `appended` `{request, ok, head}`, `cleared` `{request, head}` | The answer to the request of this number. An append refused with 409 is `ok: false` |
| `failed` `{request, status?, signInEnded?}` | Any other end of a request |
| `waited` `{wait}`, `goOn` | The wait of this number is over; see `goOn` below |

| Output (`do`) | What the client does |
|---|---|
| `save` `{after, keep, put}` | The outbox now holds the first `keep` entries of the last save, then `put`, after the entry `after`. Written down before the next output |
| `show` | Shows a history, below |
| `append` `{request, after, entries}`, `read` `{request, after}`, `clear` `{request}` | Sends it; the answer is an input. Several can be open |
| `wait` `{wait, milliseconds}` | Gives `waited` then. A wait that no longer matters is not taken back; its `waited` does nothing |
| `tell` `{problem}` | `offline`, `signInEnded`, `online`, `conflict`, `signedOut`, `readOnly`, `gone`, and of what weighs too much (below) `tooLarge`, `takenBack`, `takenBackWithMore`. The first two once each time one becomes the other, until `online` |
| `saved` `{id}`, `declined` `{id}` | An entry with `confirm` is in the log, or never will be |
| `settled`, `pulled` | Nothing waits to be written, or writing has stopped; the look is over |
| `goOn` `{turns}` | Gives `goOn` once all outputs are carried out. `turns` counts the microtasks the reference takes there; a client that gives one input per turn of its run loop ignores it |
| `unported` `{why}` | The server's log holds what this core cannot apply: the log stops, the outbox stays |

An answer may come at any time: one to a number the log no longer waits for does nothing, and one
that the log has moved past since it was asked for is not taken but asked again. `tell`
`conflict` and `readOnly` come a `goOn` after the `show` that takes the change back: the page
closes its cards when the workspace changes.
`writing` and `looking` say what `settled` and `pull` would wait for.

**What a change may weigh** (J197; `src/weight.rs`, apps/web `lib/largeChange.ts`), in bytes of its JSON in
UTF-8, as it is sent, never in characters:

- A change that is *made* weighs 16,000,000 at most: the largest image a drawing may hold twice over. A
  heavier one is not made (`tooLarge`; `declined` where it was to be confirmed), so nothing can build on it
  and there is nothing to undo. The limit is the same where a browser or a folder keeps the
  workspace, so that a workspace can go to a server later. What is *there* already is held to nothing: a
  log, an outbox, a file or a history brought may hold heavier ones, which are shown, undone and copied.
- What waits goes out by weight as well as by count: 500 entries at most, and no more together than 16,000,000
  bytes, but always one. After a 413 for several, half as much goes at once until the page is loaded again. It
  ends at one entry, whose refusal it then is.
- An entry refused alone is **taken back**: a server, or a proxy in front with a limit of its own, will not take
  it tomorrow either, and all that follows would wait behind it. What the user did after it stays where it does not
  need it (`src/without_change.rs`, apps/web `lib/withoutChange.ts`), so an hour of work offline does not go with
  one image; `takenBackWithMore` says that some of it did.
- A 413 for less than 512,000 bytes (`LEAST_LIMIT`) takes nothing back: it is a server that is not well, tried
  again as after a 500. No limit is meant to be so low: it is half of nginx's when nothing is set (1 MB), and a
  thousand times a change without images. So a proxy that refuses everything costs a user no work.

What needs the change taken back is told by ids. An id is made of what is there (`Shop2` because there is a
`Shop`), so without the change the same deed may make another. An entry stays when what it makes gets the same ids
without the change, when it names nothing that is something else there, and when it is a step of the timeline of
its own as before. Else it goes, and is as if it had never been made. It is never put on another box: too much goes
before something wrong stays. Of a deed on several cards the part on those that are there stays, as where somebody else deleted one first.
Places of undo and redo are counted anew. A comment stays, also about a card that is gone, but not on another
card of the same id. `withoutChange.spec.ts` of apps/web holds this on seeded work, by who made each thing and not by
its id; `js/__tests__/withoutChange.spec.ts` compares the two on the corpus; the schedules of `workspaceLog.spec.ts` take
changes back at any moment, behind a proxy with a limit.

**What is shown** comes as what changed since the last `show` (the first: since nothing): `cursor`;
`log` `{drop, keep, put}`, the `keep` changes after the first `drop`, then `put`; `comments`, whole,
when they changed; `workspace`, whose `objects`, `connections` and `views` are splices `{from, to,
put}`, `set` the other fields that changed and `unset` those that are gone. `anew`: no state before
is one of this history. The state after any number of changes is asked for (`log_state` `{log,
at}`): js/workspaceLog.ts does when `history.states[i]` is read, and throws for a state of an older
history that nobody read while it was there.

The web app sees by the object whether a part changed (`===`, and what Vue watches and computes), so
in the histories js/workspaceLog.ts makes, each part that says what it said is the object it was
(`js/reused.ts`): lists are compared item by item, found by `id`, `number` or `prefix`, down to a
card's place, in what the core sends and in a state asked for, against the state shown before. The
workspace itself is another object after every change in the log, also one that left all as it was,
and the same after what was no change: `store.workspace.value === before` means "not taken". A state
that was shown or asked for comes back as the object it is.

What the changes of a stretch did, in words, is asked for the same way (`log_words` `{log, from,
to}`: `{says, deleted?}` of each, `deleted` what the chip with its Undo says of a delete): it steps
from one state through the stretch, so the last change costs one state, not all before it.
`words(from, to)` of js/workspaceLog.ts, as of apps/web's, asks for the changes that have none yet,
once each: an undo, a redo and a delete ask for one, an agent's `read_history` for those it reads,
and only the open history for all, then for each new one. `log_free` lets go of the log;
js/workspaceLog.ts does it by itself once nobody holds the log any more (a `FinalizationRegistry`), for
a page that is left has no last moment of its own.

What a change would do is asked for before it is made (`log_try` `{log, event, view?, words?}`): with
`view`, `changed` and that view as it would be, left out where there is none then; with `words`, what it
would be called (`says`); `odd` or `unported` for one that would be refused. The change is applied to the
state shown and thrown away, so only the event and one view cross, never the workspace: with 4,000 boxes, 300
of them on the view, 0.4 to 0.7 ms, 1 kB in and 8 out (the reference 0.5 to 2.4; Node, 2026-12-23). In
js/workspaceLog.ts these are `tried(event, view)`, which throws `ChangeRefused` as `dispatch` would, and
`wouldSay(event)`.

A view is opened the same way, for looking is no change: `log_opened` `{log, views}` opens the views
named in turn in the state shown (made the first time, brought up to date with the model) and gives
`views`, a splice of the workspace's views as in `show`, left out where opening adds nothing; the log
stays as it is. js/workspaceLog.ts makes `opened(...views)` of it: the workspace shown, the same object
where nothing was added, else one with every part that is as it was. It is asked once for each change shown: a view or two of
4,000 boxes 0.3 to 1.4 ms, of 190 0.1 to 0.2 (the reference 0.2 to 1.7, and 0.02 to 0.2; Node, the same day).

### From one core to another

A page opens its workspace on the small build and draws; the canvas build comes later and takes the
log over (`moveTo` of js/workspaceLog.ts), with nothing lost and nothing
done twice, whatever comes meanwhile. The log is a machine: the same inputs in the same order give the same
state and the same outputs, down to the numbers of its requests and waits. So:

1. From `open` on, with `mayMove`, the client keeps what the log was opened with and every input, as text.
2. In the new core a log is opened with none of the server's entries and filled with them in stretches
   (`log_fill` `{log, head, entries, waiting?}`, the canvas build's; what waited in the outbox comes with the
   last), then given the inputs kept. Its outputs are dropped: the first core said them already. Each stretch
   takes about 8 ms, in a quiet moment of the page. One entry is never split, and a workspace brought
   whole is one: with 2,000 boxes some 100 ms. So the web app moves on only while nobody is at the
   page (`lib/handsOff.ts`): no pointer held, and nothing moved, turned or typed for 300 ms.
3. Once it has had all, it is the first asked, from one input to the next. An answer of the server still
   on its way fits, for its number is the same there.
4. The first core follows: it is given the same inputs in quiet moments, and what both had is
   forgotten. If the new core breaks (a trap, in whatever part of it: `CanvasCore.onBroken`), the first
   is given what it lacks, a change or two, and the input that broke the other, and is the only one from
   then on. One that does not take the log, or never comes (`stay`), leaves it where it is.

Held by `js/__tests__/logHandover.spec.ts`: seeded schedules of the log's own spec with the move begun,
stretched and ended at any point between them, and the new core breaking at any call, before it did
what it was asked, after, or by itself; every page does what one on the reference does, in the same order.

In that core a session and a picture are of the log itself (`{log}`, in place of `{base}` and
`{workspace}`): they look at it as it is when they are asked. A session on it keeps its view, lens, camera and
selection while the log goes on; what is done on it is noted (`session_noted`) for the client to give to
the log, and is on the session alone until then, or until the log changes. `js/__tests__/logOnCanvas.spec.ts`
holds both to a session and a picture given the whole workspace.

Measured in Node on 2026-12-23 with 1,000 cards, 999 lines between them and 3,000 entries: the move takes
0.8 s in 86 stretches of up to 13 ms. After it, from the change to the pieces of the picture, medians of 25
(ms; the change itself, then the picture asked again and its new pieces):

| | the change | picture of the log | of a session on it | of the workspace, sent whole |
|---|---|---|---|---|
| a card renamed | 0.2 | 11 | 10 | 14 |
| a card moved | 4 | 10 | 10 | 12 |
| an undo of that | 3 | 10 | 10 | 11 |
| renamed, with 50 of the 1,000 cards in view | 0.2 | 1.2 | 1.5 | 2.0 |

So sending it whole costs about 1 ms for each 100 kB of workspace, and most of the time is the view laid
out anew. What it saves beside is a second copy of the log's work: a session on another core would have to be
opened anew after each change, and lose its selection and its camera.

After a trap the core's memory is as the panic left it. js/workspaceLog.ts then asks nothing more of
it: it tells `onBroken` once, who waits for a confirmation hears `false`, `clear` is refused, and the
outbox stays as it was saved last. Outputs not carried out yet are dropped. A client in Swift never
gets there: a panic ends the app, and the next start reads the outbox.

Measured in Node on 2026-12-22, at 1,000 changes, median of 100 (the reference in brackets): a
change of 190 boxes 0.4 ms (0.15), with its answer 0.5 (0.3), another's 0.8 (0.2), 9 kB across. On 1.5 MB, 4,000 boxes:
5 ms (0.5), 9 (1.0), 14 (5.5), 73 kB; a copy of a history shares its states (`Arc`), or another's
change would take 105 ms.

**Known and left** (#121), in both: a change said directly (`tentative`) that its writer's server
refused stays shown to the others until the log goes on, for only its writer knows it was
refused. A fault mended in the reference is mended here in the same change.

## Two logs that went apart

`src/together/` brings two logs of one workspace together that went apart, a server's and a git file's
or a device's: `bringTogether` of the model (`diagram/bringTogether.ts`) in Rust, a file for each of the
reference's (`facts.rs`, `ids.rs`, `places.rs`, `effect.rs`). Through the boundary as `bring_together` (`{first, second,
synced?}`), in js/index.ts `core.bringTogether(first, second, synced)`; in the full build alone, for the
server asks it (`packages/sync`) and nothing in the web app does. What the caller hands in, what it does with the answer and why it never
loops is said at the reference's function. The first side's log stays as it is, and each entry of the
second's goes after it if it does the same there as on its own side. One that does not is left out, with what
needs it, and is told with its reason, its thing and both values, as data. Two workspaces they stay only where
there is no rest to bring in: nothing in common, started over, an entry that says two things, cannot be read,
or does not fit and has no id to name it by.
One side alone started over: the other goes along where each of its entries is still as it was synced, also what
an entry says under its old id. Else they stay two, as its change would be gone without a word.

- **What was left out says so in the log**: `{ id: "left <id>", type: "leftOut", entry: "<id>" }` in the place
  the entry would have had. It follows from the entry alone, so whoever writes it writes the same bytes. The entry
  never comes in again: not from its own side, not from a third that has it, and not once what was in its way
  is gone. `replay` passes over it, and a server, which reads no entry, keeps it like any other.
- **The same two logs are the same answer** whoever asks, how often and however they are stored. Which of them is
  `first` counts: its order stays and the second's entries are left out. So a file has one server at most, and
  two devices that push in the other order can come to another log, on which both then agree.
- **The notice** (`src/together/notice.rs`, `brought_notice`, `core.broughtNotice`; `broughtNotice` of the
  model) says it in words: what was left out and why, the button that opens the copy of the other side, what was
  written over, folded away. With `own` the reader made the second side, as on a device, where the file goes first: what
  was left out is theirs, and the copy is of their own workspace. The web app shows it (`BroughtNotice.vue`,
  [git.md](git.md)); the server makes it, or the browser without one.
- **To take an entry back** `Joint` keeps the side as it was some entries ago and plays on from there. A copy of it
  for each entry would be the whole log each time.

- **A new kind of event** says in `together/ids.ts` where it names things by their ids (the compiler asks
  for it) and in `ids.rs` the same. One that is not in the table is one this version cannot read, and no log
  with it is brought together.
- **A new field of a workspace** that holds an id is read in `facts.ts` and `facts.rs` as what it names
  (`refer`, `hold`); any other is a fact by itself. One forgotten is compared as text: then two sides that
  made the same id for two things do not fit, where they could.
- **A new change that gives a card a place or a size**, and is refused where another card is, says so in
  `placedBy` (`ids.ts`, `ids.rs`) and in `landed` and `withoutPlaces` (`places.ts`, `places.rs`): its card then
  goes to the free place nearest, and the answer tells it. Else a place taken by now does not fit.
- **Playing a log walks no workspace** where a change makes and takes away nothing (`same_things`): most do
  not, and the origins stay those of before. A state is written as JSON (`Shot::json`) only where its facts
  are read. Both once after each entry, 3,000 entries on 355 boxes took 1.9 s in Go by wazero; now 0.4 s.
- `js/__tests__/bringTogether.spec.ts` holds the core to the reference, answer for answer: two people drawn at
  random (`packages/model/src/diagram/testing/twoSides.ts`), what the model's own tests do shared out to
  two, start over, a third party that still has what was left out, the notice, and logs over the 1,000 changes that
  are kept. Of an entry that does not fit the first thing found is the one told, so both walk a workspace in one order.

**The file such a log is kept in** (`src/together/file.rs`, `log_file`, `core.logFile.write` and `read`):
`writeLogFile` and `readLogFile` of the model (`diagram/logFile.ts`), version 2 of the workspace's file. It
is not the export (`writeWorkspaceFile`, `src/workspace_file.rs`), which says version 1 and stays as it is, but for
a log with a `leftOut` in it: that one says version 2, so that an older app refuses it in words and does not drop
the entry silently.

- Every entry is kept, `cleared` and those this version does not know too. The export and its reader leave
  both out.
- One thing of an entry is not in it: `who`, the name of the account that made it, or its address. The file
  may be public, and the server says the name itself (`vouched`), so one that comes from a file is not
  believed either. The server keeps it in its own log: what two logs have alike stays in the answer as the
  first has it. The `author` of a comment is part of what the comment says and is in the file: the form that
  connects a workspace to a repository has to say so before "Connect" ([git.md](git.md)).
- The same log is the same bytes: no time, the fields of every object sorted (`canonical`), for `jsonb`
  gives them back in an order of its own. Both sides are held to each other byte for byte
  (`js/__tests__/logFile.spec.ts`).
- What a later version has to add is a new kind of entry, which needs no version 3. A new member beside
  `entries` does: this version refuses a file with one it does not know.
- `readWorkspaceFile` takes version 2 like version 1, as a workspace of its own: since the last `cleared`, and
  only the kinds of entries it knows. Version 3, or a version 2 with a member it does not know, it refuses in words.
- A folder keeps a version 2 whole (`readFolderFile`, `writeFolderFile`; `read_in_folder` in
  `src/keeping/file.rs`): a file somebody checked out of a repository is read and written with every entry, and
  so do `append` and `rename` of the Apple apps. Version 1 would leave some out. An app from before refuses the
  file and leaves it as it is.

## Workspaces kept without a server (#120, stage 2.5)

`src/keeping/` answers the app's requests where there is no server, in the server's statuses and
words: from the client's own database (`database.rs`, apps/web `lib/browserServer.ts`) or from a
folder of files (`folder.rs`, `lib/folderServer.ts`; a file's text and name in `file.rs`). Beside it
the lists of Home (`home.rs`, `lib/homeLists.ts`) and "Keep in a folder" (`copied.rs`, the copying of
`lib/folder.ts`). `js/keeping.ts` is the client for the web, with the reference's own interfaces; the
web app does not use it yet (stage 3).

**Works** (`src/steps.rs`). The core has no file and no database and calls nobody back. A request is a
work: its first answer is a step, `{work, do, …}`; the client does it and gives what it found with
`work_give` `{work, given}`, whose answer is the next step, until one comes without `work`: what
came of it. A step that fails in the client ends the work: `work_free` `{work}`, and the failure is
the client's to say. `js/works.ts` is that loop. In the core a work is an `async` function that
awaits its client, so that it reads as the reference does and asks in the same order; there is no
executor. The last step can also be `odd` (the reference throws here), `unported` (it does not, and
the core cannot: nothing was changed) and `fail` (throw what the last file that was busy said).

`keep_ask` `{in: "database"|"folder", method, path, body?, id}` begins a request; `id` is a new one,
used or not. It ends with `answer` `{status, data}`.

| Step (`do`), both | What the client does, and gives |
|---|---|
| `begin` `{writes}` | Begins the piece of work that is whole or not at all, and one at a time for all tabs: a transaction, or the lock of the folder. Gives `{now}`, its clock after that wait |

| Step, database | |
|---|---|
| `workspaces`; `workspace` `{id}` | Every record; one, or null |
| `entries` `{id, after, most}` | The first `most` rows `{seq, entry}` of a log after an entry |
| `add`, `put` `{workspace}`; `remove` `{id}`; `removeEntries` `{id}`; `addEntry` `{id, seq, entry}` | Writes. The next step need not wait; the answer waits for the end of the transaction |
| `append` `{id, after, from}` | The request's own entries from the one at `from` on, numbered after `after`: a log does not go through the core for nothing. So too `entriesAfter` beside an answer: its `data.entries` are the log's rows after that one, which the client puts there |

`worthKeeping` beside an answer: the client may ask its system once to keep the data
(`navigator.storage.persist`).

| Step, folder | |
|---|---|
| `files` | The names of all files in the folder |
| `readFile` `{file}` | `{text}`, `"missing"`, or `"busy"` when it is there and did not read (another program writes it anew): it is asked for again, five times in all |
| `writeFile` `{file, text, create}`, `removeFile` `{file}` | |
| `counted` `{id}`, `count` `{id, counted}` | The note on how far a file was counted, or null; keeps it, null: lets it go |
| `marks`, `keepMarks` `{marks}` | The note with what Home knows of every workspace, or null |
| `rank` `{texts, like}` | Where each text comes in the reader's language, those alike at the same place; `like`: `names` (without case and accents, numbers as numbers) or `plain` |

`keep_rule` answers at once: `first` (the workspace of a new database), `outbox` (what a stored
outbox holds), `fileName`, `file`. `home_ask` `{op, workspaces, …}` gives the lists of Home as places
in the list that was given; its steps are `rank` and `zone` `{at}`, how many minutes the reader's
zone is ahead at that moment. `{op: "fileSaid", state: "gone"|"closed"}` → `{said, remove}`: what the
row of a file on a native app's Recent says that does not open from its bookmark (gone, or no longer
readable), and "Remove from Recent"; the web lists no files, so these words are the core's own.
`{op: "untitled", names}` → `{name}`: a blank workspace's name, "Untitled" or "Untitled 2" and on
(the web's useBlankWorkspace.ts). `{op: "rowWords", name}` → what a row of Home says of starring,
duplicating and deleting, the question before a delete, and the notes after a copy and a delete
(WorkspaceRows.vue, J132, J165); `{op: "copyName", name, names}` → a copy's name, "(copy)" or
"(copy 2)" and on, cut by code points to 200 (useWorkspaces.ts); `{op: "favouritesNone"}` → what
Favourites says empty (HomePage.vue). The web keeps its copy of these in those files, by hand. `example_rule` `{do: "start", workspaces, unfolded?}` → Home's
"Start something new" for a native app (J160, J164): its title, the order of Home's sections (the
tiles first until a workspace was opened), the Blank tile's words, the examples shown with their tags
(folded to the first three once one was opened) and "All examples"; the web's copy of these is in
its components (StartSomethingNew.vue, HomePage.vue), which no spec can hold, so a change is made on
both sides by hand. `example_rule` `{do: "preview", workspace, name}` says the picture by the
workspace's name too (`says`: "Harbour map: its Overview", as the web's WorkspaceRows.vue). `keep_copy` `{open?}` copies into a folder; each of its steps is a
request to one of the two places.

**What stays the client's**, and why: the picker, the permission and the remembered handle of a folder
(`folder.ts`), opening the database and letting go of it for a later version, locks: they are the
platform's. The order of texts and the zone: they depend on the reader's language and system, and
the core carries no tables for them. `lib/localWorkspace.ts`: the storage of browsers that ran the
app before it had a server; what they kept is the core's to read. That what waits is
lost when the storage is full.

**Said, not guessed.** A file with a number beyond a double, half a surrogate or values nested more
than 128 deep the reference reads and the core does not. Such a file is left as it is: a request about
it is `unported`, and the folder's list leaves it out and names it in `unread` `{file, why}` beside the
answer, as it does, with the reference, a file of a later version and a damaged one. A client shows it. A search in Home lower-cases as the root language does (Turkish has its
own dotless i).

**Known and left**, in both: an entry a file does not keep (no id, an unknown type) is answered 200 and
counted, but is not in the file; the next look takes that for a file written anew and starts the log
again after a "cleared". No version of the app writes such an entry. A mark on the file
`__proto__.drillgram.json` is not kept.

## Working together (#120, stage 2.5)

`src/room/` decides who is told what, and which way (apps/web `collab/`). Three machines behind a
handle, as the log's client is one: in the room of a workspace by account (`live.rs`, `mesh.rs`:
`live.ts`, `mesh.ts`), sharing a workspace by a link (`host.rs`) and joining it (`guest.rs`:
`sharing.ts`, `session.ts`). Under all of them the way to one other browser (`way.rs`: `frames.ts`,
`relay.ts`) and what is believed of a message (`said.rs`). Beside them the room for the handshake
(`meeting.rs`: `rooms.ts`), which has no state and is a work (above), as it asks for a hash and for
servers on its way. `js/room.ts` is the client for the web, with the reference's own interfaces; the
web app does not use it yet (stage 3).

`room_open` `{as, now, …}` gives `{room, outputs}`: `live` with `role?`, this user's as the workspace was opened; `host` with `room`, `secret`, `name`,
`workspace`; `guest` with `room`, `name`, `key` (whether the link has one that seals).
`room_give` `{room, now, input}` gives `{outputs}`, to be carried out in order. `room_ways` `{room}`
says whom a room by account talks to directly and through the room, `room_free` lets go, `room_kept`
counts. Each time of sharing is a room of its own. A guest that gives up before it `joined` is let go
of, not stopped.

| Input (`do`) | |
|---|---|
| `dialled`, `heard` `{text}`, `hungUp` `{code?}`; each `{socket}` | A socket opened, said something, closed (or never opened) |
| `signal` `{way, data}` | A piece of this side's handshake, for the other. Its outputs are only `send`, and wait for nothing |
| `connected`, `noWay`, `arrived` `{text}`, `disconnected`; each `{way}` | A direct connection opened, was not to be had, brought a frame, broke. After `noWay` and `disconnected` the way is over |
| `unsealed` `{way, piece, text}` | What `unseal` gave; null: not sealed with this key |
| `waited` `{wait}` | A wait is over |
| `point` `{at?}`, `select` `{selection?}`, `entries` `{after, entries}`, `stop` | What the user does |
| `moved` `{head}`; `answered` `{request, data}`, `refused` `{request, status?}` | A host: its editor wrote; its log answered what a guest asked |
| `read`, `append`, `clear`; each `{request, …}` | A guest's editor asks the log |

| Output (`do`) | |
|---|---|
| `dial` `{socket, room?, within?, word, every}` | Open a socket: to the named room of a session, or to the workspace's; give up after `within`; say `word` every so often |
| `send` `{socket, message, seal?}`, `hangUp` `{socket}` | In order, also behind what is still being sealed. `seal`: its `data` is sealed first |
| `unseal` `{way, piece, data}` | |
| `connect` `{way, offers, ice, within}`, `signalled` `{way, data}`, `say` `{way, frames}`, `disconnect` `{way}` | Make a direct connection, give it a piece of the handshake, send frames over it as they are, close it |
| `wait` `{wait, milliseconds}` | One that no longer matters is not taken back: `waited` then does nothing |
| `state`, `people` `{people, you}`, `pointer` and `selection` `{from, at?}`, `nobody` | What to show |
| `entered` | A room by account: this client is in, the first time or again. Its log is to be read: what was kept before, nobody says again |
| `entries`, `kept`, `role` `{role?}` | A room by account: changes of another, what the log kept, this user's role, changed in the room or while this client was out of it (none: no member any more) |
| `read`, `append`; each `{request, …}`, `wrote` | A host: ask the log; a guest wrote to it |
| `joined`, `moved`, `answered`, `refused`, `ended` `{why}` | A guest |
| `gaveUp` `{why}` | A guest: its direct way opened and brought no welcome (`silent`), or broke before one (`broke`). A room by account: a direct way to somebody opened and brought nothing (`silent`). The client's console is told, and the core goes on through the room by itself |
| `failed` `{why}`; `odd`, `unported` | It did not begin; the reference throws here; it reads this and the core does not |

**What stays the client's**, and why: sockets, WebRTC (`peer.ts` but its frames) and timers are the
platform's; so are the seal (AES-GCM), the hash of a secret and new keys and secrets, which are the
platform's cryptography and its randomness, and the addresses and links, which are the page's. The
name kept for the next time (`name.ts`) is a key in a storage. `signal.ts` is glue: what it had of
rules, its times and its word, comes with `dial`. Whether a selected card is on the open diagram the
client says (`selectionsShown`). A direct connection carries the core's frames, so `peer.ts` gives
up cutting and joining them when the web app takes this (stage 3).

**A direct way that opens and says nothing.** A guest that is not welcomed over it within 3 seconds
(`WELCOME_WITHIN`), whose way breaks before that or whose hello is refused there, says hello again through the room and has 10
seconds there, as one that found no direct way. What still comes over the old way does not count, and it is
closed once the guest is welcomed over the other; a goodbye before the welcome is `noWay` at once. The host
knows the guest by its seat: it keeps the person and the colour, and the others are told of nobody who
comes or goes. The session begins with the welcome: an end that comes right behind it is `ended`, one
before it is only `failed`, and a welcome opened after `failed` is none. In the schedules `mute` is such a
way, with what may follow: the time, a break, a goodbye, or a welcome through the room that is unsealed too late.

In a room by account each says `here` over a way as it opens, direct or through the room. Where nothing comes over a
direct one within 3 seconds (`HEARD_WITHIN`), this side goes on through the room, and its `here` there takes the
other along. A direct way that was left for the room is still listened to, until the other side closes it, or for
3 seconds after it went over too (`LISTENED_FOR`): a change that was on its way there is taken, and a pointer or a
selection only as long as nothing newer came through the room. An app of before says no `here` and goes over at the
first word through the room; where it says nothing at all for 3 seconds, the two go through the room though their
direct way works. What it does not hear over a direct way it cannot say, and nobody learns of it: that is so as
before. In the schedules of a room by account `mute` is a way over which those there are not heard.

A pointer that is heard costs 13 µs, one said to nine others 53 µs, and the largest batch (500
entries, 150 kB) said to nine others through the room 20 ms, where the reference needs 2: frames go
out as texts of JSON in JSON. An ordinary change is one entry.

**Different on purpose.** A host that stops and shares again while its old seat is being asked for
again asks for the old room with the new secret in the reference, is refused, and asks for ever
while nobody finds it; here each time of sharing knows its own room. A message of the server that
is not in its form is passed over, where the reference throws inside the handler of a socket, which
comes to the same. A piece of a handshake without `data` is given on as null.

**Known and left**, in both:

- `stop` while a host waits for its seat makes `start` throw a `TypeError`, and the seat stays taken
  until the page goes (`odd`). In the moment the secret is hashed a `stop` is lost. A `stop` while the
  seat is asked for again leaves the socket of the seat it then gets open.
- A guest that seeks a direct way says that the room or the host went only when it has found none, up to
  8 seconds later (`noWay`), or by the direct way it finds.
- A guest that is told goodbye through the room leaves its socket for the server to close.
- A guest that leaves while a sealed piece is being opened takes that piece still: people or a
  pointer are shown after it left.
- Twelve guests are what the room for the handshake holds; who talks directly has left it, so a
  session can have more. From the ninth person on colours are given twice.
- A guest believes its host: a pointer without `from`, which no version sends, is shown under an
  empty name (under `undefined` in the reference).

## The session and its commands (#114)

What an agent does to a workspace runs on a session, not on the editor: `apps/web/src/session/`
holds the session (a store, the open view, the reader's lens, the lock), the commands as plain
functions of it and of a `Platform` (how a card's text and a label are measured, the layout
engine, the routes it drew), and `sessionEditor`, the `AgentEditor` that `runAgentTool`
(`lib/agentEditor.ts`) takes, with no tab. The editor's own is that with what a screen adds. It
is the reference for the core's session in stage 2.6, as the scene is for the core's scene;
`session/__tests__/headless.spec.ts` runs the agent's tools on a store in memory
(`memoryStore`), Arrange with the layout engine loaded from its file in Node (`session/arrange.ts`:
the editor adds only its wait, its glide and its words) and the imports (`session/imports.ts`:
another tool's file read, laid out by the engine or at the file's places, and brought as one
change). The page reads a file in its workers (`lib/*Import.ts`); a session with no page reads it
in place (`session/readers.ts`). Both answer with the same functions (`lib/reading/`), so an agent
hears the same words either way.

## The session in the core (#119, stage 2.6)

`src/session/`: a session is a history, the open view, the reader's lens (focus, hidden,
perspective), notes hidden, the lock, the camera and the selection, behind a handle as the histories
are (`session_open`, `session_set`, `session_state`, `session_shown`, `session_look`, `session_tool`,
`session_free`, `session_tools`, `session_kept`; `js/index.ts`: `core.sessions`), the names `dg_ask` takes on the iPad too. What only a client has stays the client's and is given with
`session_set` (`platform`): the engine's routes, the icons' titles, proportions and pictures, the faces of the
page's fonts with their `data:` URLs.

A session opened on an open log of the same core (`{log}`) shows what that shows, whenever it is asked:
[From one core to another](#from-one-core-to-another).

A client that keeps a workspace in a file of its own (the Apple apps, #105) opens the session with
the file's `entries`, which the core plays into its history, `notes`, and sets `person`. (Handing
over a history's log without its base, the app lost what was older than the last 1,000 changes,
2026-12-25.) The history then notes the entries of the log that what is done makes
(`History::keep_notes`: a change as asked for, not as joined to the line before it, an undo or a
step along the timeline `wentTo`, a version `restored`, a comment), and `session_noted` `{handle,
ids}` gives them, the oldest first, each with one of the ids the client made, and how many are
`left`. Played from where the session began they make its history (`history.rs` and the session's
tests). `person`: the changes are logged as nobody's, not as the agent's (`by`). Neither has a
reference in apps/web, whose editor writes its own entries (`changeEntry`); nothing the web calls
changes. `keep_rule`'s `append` `{text, entries, at}` adds entries to a workspace's file as it was
read, every member and entry kept, written as `writeWorkspaceFile` writes one (`file::appended`):
`{text}`, or `{refused}` in the reader's words for a file that is none or of a later version; a whole
log (version 2) stays one. Its
`rename` `{text, name, at}` gives the file another name in the same way (`file::renamed`), a name
that is none refused as the browser's own store refuses it.

`session_shown` (`core.sessions.shown`) says what a client shows around the open view, in one
answer: the workspace with the view opened in it (`openedOf`; `session_state` gives the history's
own), that view, its titles (`diagramTitle`, `viewTitle`), the breadcrumb, the lens, notes hidden,
the lock, the boxes the lens leaves out (`hiddenOf`), and the camera and the selection. A client that
draws itself needs no rule of its own for any of them. The seeded sequences compare it after every call.

**Camera and selection** (`look.rs`, slice 5; `core.sessions.look`, `focus`, `acts`: one function,
`session_look`, by its `do`). They are the reader's, as in the web: no part of the workspace, its
history or its log, and no undo brings one back.
- `look` takes a step (`LookStep` in `js/canvas.ts`): the camera set, zoomed, moved, fitted, a card in the
  middle or brought into sight, cards brought near, a camera mark gone back to, a drag on the minimap
  (one step of the pointer: how far the view goes depends on what the minimap shows by then); the wheel turned, fingers
  down, moved or lifted (the session keeps what they hold, and lets go when another view opens); cards selected, added, pressed, taken by a rubber
  band or a frame's name; a line, a line to the frame or an item of a sequence or timing diagram
  selected; all let go. It answers `{camera, left, selection}`, after a fit also `whole`. The client
  gives the canvas's size and its panels in px, the session adds what it knows: cards, frames, labels
  where the engine's routes put them, what is shown first.
- **One kind of thing is selected at a time.** The web has three places for it (the cards,
  `chosenLine`, `selectedItem`) and lets go of the others when one is chosen, by a rubber band and
  with Shift or Ctrl too (J190). What is not on the open view is left out of a selection.
- **Another view**: no camera (`null`) until the client fits or sets one, as the web fits every view
  it opens; where the reader left it is `left`. Cards both views show stay selected, the rest lets go.
- **The workspace or the lens changes**: the camera stays; what the view shows no more leaves the
  selection, and does not come back selected with an undo.
- `focus` is what a selection fades and lights, the perspective's fading with it; `acts` whom "Group",
  "Leave off this view", a move and the handles to resize are for: nobody where the view is locked.
  Where "Group" takes none, `noGroup` says why in the web's words (`groupTitle`, without its keys):
  nothing selected, sticky notes alone, or cards from outside the box the view looks into.
- `deletion` says what Delete does (`SelectionDelete`): an item, a line, cards at once, cards after a
  question with its words (`deletionImpact`, `impactText`), or cards to leave off the view and the rest
  to ask about after. `key` says what a key does (`KeyAnswered`): the client says where the keyboard is
  and what is open, the session adds its selection, its lock, whether the card opens and whether there is
  a level above. Neither changes anything: the client does it, with a tool or a step.
- `deletionTitle` is what the button that deletes says; the words over a past version are the client's.

**What a hand does to a card** (`by_hand.rs`, through `session_look` too):
- `pull` (J68) is one step of the pointer with a card held at a corner or a side (`CardPull`): the box to
  show it with. The pointer goes in steps of the grid, the card gets no smaller than 100 by 60 (or than it
  is, where it is smaller) and a step at which its text would not show whole is not taken: the client
  gives back the box it shows as `last`. `null` where a card has no handles.
- `resize` is letting it go (`CardResized`): the sides that moved land on the grid, a side goes back out until the text
  shows, and a card that would then reach into another, or take a frame or the boundary around over
  one that is not in it, keeps its size and says so in the web's words. **With `at` it changes the
  workspace, as `drop` does and no other answer of `session_look`**: size and place in one entry, which no tool does
  (`resize_box` keeps the top left corner, takes the size as given and is no hand's).
- `sameSizes` (J68) are the marks to show beside a card at each step of a `pull`: its width or height, once
  changed, that is a nearby card's. The client gives back `changed`.
- `placeNew` (J124, `newCardPlace`) says where the card of an `objectAdded` goes so that it is seen, or
  `{}` where the diagram places its cards itself. The client gives it as `at` with the tool that adds it.
- All of them take a card where the view keeps it, without laying the view out, but for a sequence, a
  timing diagram and a view with ports of the opened box: those stand on its frame, which is as large
  as what is shown in it, so the whole view is laid out there (and may ask for widths).

**Cards dragged** (`session/drag.rs`; `core.sessions.drag`, `drop`; the web's `session/drag.ts`, and Vue
Flow's `XYDrag` for where the hand has the cards):
- `drag` `{card, from, to}` is one step of the pointer (`CardsHeld`): every card that goes along and where
  to show it, where the one card would land (`lands`), the card a note would stick on (`over`), the
  lines and gaps to mark (`guides`, `gaps`), and the frames around the cards where they are held. The
  card moves alone, or with all that are selected where it is one of them, so a client that selects a
  pressed card gives the `press` first. `null` where it stays put: a locked session (the client
  locks one that shows the past), a card a sequence places. **No step leans on the one before**: a client may leave steps
  out, and ask again after the workspace changed.
- `drop` `{card, from, to}` is letting go there, `{card, by}` Shift and an arrow key (`CardsDropped`). With
  `at` (the client's clock) the change is made, one entry however many cards went along
  (`objectsMoved`, `lifelineMoved` or `noteAttached`); without, it is only said. `moved` whether the workspace changes,
  `refused` why several go back, `glides` every card that is not shown where it lies then,
  from where to where: those let go, and others the change moves (lifelines, ports on a frame that grew).
- **What the client does**: it holds the pointer, and begins a drag once it is more than 1 px of
  the screen from where it went down; that point, past the pixel, is `from`, as in Vue Flow, in px of the
  diagram as `to` is. Near the edge of the canvas it moves the camera by `core.canvas.edgePan(at, canvas)` in every frame and
  asks again with the pointer's new place in the diagram. A drag broken off (Escape, a second finger, the
  pointer taken away) is a `drop` never sent. It draws, and plays the glides.
- **What it measures**: texts no font of the core draws, asked for in rounds (`needs`, `widths`) as by a tool. The
  engine's routes it has (`platform`) make the frames exact: a label of a line lies within them.
- Where cards land is one rule, `session/landing.rs` (the web's `session/landing.ts`), for a hand here and
  for the tools `drag_boxes` and `where_box_lands`: the layout engine's place, with the lines of a port taken as its card's.
  It is nearly all a step costs: 5 to 25 ms with 100 cards, 0.2 s with 1,000, 3 s with 6,000 (the same in
  the web). So a client asks off its main thread, the newest place of the pointer once the last answer
  is there, and moves the cards with the pointer meanwhile. Where nothing near fits, 14,641 places are tried; what no
  place changes is looked up once (`Landing`).

**Lines drawn from card to card** (J2; `session/connect.rs`, `canvas/connect.rs`; `core.sessions.connect`,
`connected`, `connectTargets`; the web's `session/connect.ts` and `components/canvas/connect.ts`, and Vue Flow's
`XYHandle` for the card under the hand):
- `connect` `{card, to, left?}` is one step of the hand with a line drawn from a card (`LineHeld`): from where to
  where it is drawn, the card that takes it (`over`), what letting go there makes (`makes`: a `line` of the model, the
  next `step` of a flow, the next `message` of an interaction) or in words why it makes nothing (`refused`), said while
  the hand is there and not only once it lets go, as the web does. With `over` and neither nothing is made and nobody needs to be told, as
  on a flow from a card to itself. `null` where no line starts: a locked session, a card not shown.
- **Which card takes it**: the topmost the hand is on, notes and ports over the others; else, for the small ones, the
  one whose middle is nearest within 20 px of the diagram, unless another card's own handle is nearer (Vue Flow's
  `connectionRadius`, which looks at both). The line then ends in the middle of that card. Its own card takes it once
  the line has been more than 8 px out of it (`left`): the client gives `left` back with the next step, as the answer said it. A
  frame takes none: none has a handle in the web either. Vue Flow lifts a selected card over the others; here the order is
  the picture's, so with a selected container on an interconnection view the part under the hand takes the line.
- `connected` is letting go: the last step asked again, or `{card, onto}` with the card picked from
  `connectTargets` ("Connect to…": every other card but the notes; `null` on a note, which has none). With `at` (the client's clock) a
  connection is made, one entry, and `line` is its id: its label is asked for next. Without, `event` says the change.
  `step` and `message` change nothing: they are what the list beside the canvas is to pick.
- **What the client does**: it holds the pointer and begins the line once it is more than 1 px of the screen from where
  it went down, moves the camera near the edge of the canvas as for a drag, and draws the line and the mark on the card. A line broken off is a
  `connected` never sent.
- **What a step costs** is what is near the hand (0.01 ms on a view of 5,000 cards): what a line of the
  card can make, and the cards by where they are (`CardsNear`), are worked out at the first step (7 ms there) and kept in the session for as long as
  the workspace, the view and what is shown of it are the same (`Lines`). So a client may ask at every move of the pointer.

**Messages and state changes dragged by hand** (J107, J115; `session/item_drag.rs`; `core.sessions.dragItem`,
`dropItem`; the web's `session/itemDrag.ts`, which its layers of the two diagrams call):
- `dragItem` `{item, from, to}` is one step of the hand, from where it took the item to where it is, points of the
  diagram. `by` is how far the item is drawn from where it stands: up or down for a message of a sequence diagram,
  left or right for a message or a state change of a timing diagram. `lands` is the row (0 the first) or the time letting
  go takes it to: the row whose arrow is nearest, of two as near the upper; the nearest tick, none before 0. Without it
  the item goes back to where it is. `press`: it moved less than 4 px, so letting go is a press, which the client
  answers with `look` `{do: 'item'}`. `null` where there is none to drag: not on the open view, a locked session (there
  a press selects too).
- `dropItem` is letting go. With `at` (the client's clock) the change is made, one entry, and `moved` says so. Without, `event`
  says the change. A state change taken to a time at which its lifeline has another stays where it is, and `refused` says
  why, as the web's error card does.
- A step costs the same however many messages there are: where they stand is worked out at the first one and kept as
  what a line can make is (`Asked` of `connect.rs`).

**The canvas's rules without a session** (`src/canvas/`, `core.canvas`, `canvas_rule` by its `op`; but for `edgePan`
the full build's alone, [Four builds](#four-builds)): a
port of apps/web's `components/canvas/` `fit.ts`, `camera.ts`, `cardFocus.ts`, `selectionFocus.ts`,
`farLabels.ts` (with `labelPlaces.ts` and `byPlace.ts`), `barPlace.ts`, `formPlace.ts`,
`cardPlace.ts`, `clearOfForm.ts`, `floating.ts`, `cameraMarks.ts`, `keys.ts`, `doubleTap.ts` (`isDoubleTap`), `alignment.ts` (by a session), `cardResize.ts`, `deletion.ts` (by a session) and of what the web left to Vue Flow (rubber
band, zoom about a point, `fitView`, the wheel and the fingers: `gesture.rs`, the handles of a card: `resize.rs`, the minimap's scale and its drag). A client that has the boxes asks with them. `fit.rs` works in the reference's order and, as
it does, passes over views that cannot be better, but counts cards 64 at a time (500 cards in 5 to 17 ms);
it answers for anything a number can say: a place beside a card, a line or on a canvas larger than
any there is, is looked for in a bounded number of steps, as in the reference (`stepsOnCanvas`,
`stepThrough`, `MOST_STEPS`; without them it filled the memory of the page). The bar over a card is placed without the names of the
other cards first: measuring them costs a page a layout, and only a bar that has to dock needs them.
Two fingers in one point leave the zoom as it is, and so does d3 as the checks have it
(`patches/d3-zoom@3.0.1.patch`; its own is no number then). Not here: where the
camera marks are kept, everything of the page (`floatingPanels`), and all that glides. A place for a new
card is turned down for reasons of the caller's own (`allowed`) only inside the core, by a session.

`session_tool(name, arguments)` answers as `runAgentTool` on a `sessionEditor` does, in its words
byte for byte: `{answer}`, `{refused: words}` (zod's words for arguments it refuses, `args.rs`),
`{unported: why}` for a case the core leaves, or `{needs}`: the runs no font of the
core draws, which the client measures and sends back in rounds as `text_layout` asks (`at` is the
time of a change; the client gives it). A tool that changes the session must not ask after it
changed it. The derived state is the core's own: the scene and its key with the session's lens,
measured by the core.

Every tool is run by one module (`mod.rs` tells which). Slice 1: `open_view` (an interaction overview's node opened onto
its sequence diagram is the agent's change), `read_workspace`, `read_diagram` (`read.rs`,
`diagram.rs`: `diagramOfView` with what the editor holds laid over it; the key is the view's
parts', with the badge of decisions), `read_history` (`describe.rs`: `describeEvent`'s words),
`move_history`, and `export_diagram` as SVG (`svg.rs`: export/svg.ts's `svgOf` on the core's
display list, the faces `facesUsed` picks). The reference's SVG export needs a page (a canvas,
`document.fonts`, `fetch`); the check compares the honest equivalent: export/svg.ts's `svgOf`
on `displayListOf` of `exportScene`, measured with the core's widths, with the faces
`facesUsed` picks. A file name is the title's slug as export/download.ts makes it, letters
decomposed (NFKD, the crate `unicode-normalization`) and their marks taken off. Describing a hint
ignored in the history is not ported. `boxes` or `area` of `export_diagram` draw a part of the view (J201): `close_up.rs` reads and finds them
(session/closeUp.ts), `display/part.rs` cuts the scene (scene/part.ts), and the answer says `area` and `diagram_area` as data: nobody
reads them out of the SVG. `size` is the client's, who paints.

A view's `diagram_type` and `diagram_title` in `read_workspace` are `viewType` and `diagramTitle` (J93): no app works a
type out, and none is asked for or kept. `js/__tests__/viewTypes.spec.ts` holds them on every view of the corpus, once
more with the Overview in C4 (else hardly one has a type), and on 300 workspaces grown by seed.
`VIEW_TYPE_COUNTS=<file>` writes the counts.

`export_diagram` as text (#105) is written by `src/export/`, a file for each writer of the model, to the
letter. Full build only: the web app has the writers in its own code. A format not written yet is
`{unported}`; a PNG is, as the client paints it.

- `markdown` (`llm.rs`, `workspaceAsMarkdown`; J135): the whole workspace, called what `session_set` was given
  as `name`.
- `mermaid` (`mermaid/`, `textOf` of apps/web's `export/text.ts`): the open view. A flow and an interaction as a
  sequence diagram, a state machine and a deployment with all that is inside them (`views.rs`), a class diagram, an
  activity and a communication diagram in their own, any other view as C4's. What a format cannot write is
  refused in the web's words, `validateDiagram`'s (`import::refusal`) among them.
- `d2` (`d2/`, `serializeD2` and the model's sequence writers): the open view as its cards and lines, with the
  comments an import reads back; a flow and an interaction as a sequence diagram.
- `plantuml` (`plantuml/`, the model's `uml/plantuml*.ts`): the open view where its notation is one of UML's, each kind
  in PlantUML's own diagram; any other view and a flow are refused, as on the web.
- `sysml` (`src/sysml_text/writing/`, `sysmlFormat.serialize` of `sysmlDiagramOfView`; J142): the model under the
  open view's boxes as SysML v2 text, with the package that keeps where each view draws them
  (`src/sysml_layout.rs`). A flow is refused. A view read from an imported text is written into that text
  (`writing/into_text/`, the model's `sysml/text/export.ts`): its bytes stay but where the diagram differs, the
  changes gathered by `writing/editor.rs`. Where the web's writer stops on an error that is not in words for
  the reader, the core answers `{unported}`.
- `xmi` (`xmi/`, `xmiFormat.serialize`; J102, J108): the open view as a UML model with its diagram, a file for each
  of the model's `uml/xmi*.ts`: elements in an arena (`node.rs`), what the mappers ask of each other in
  `context.rs`, the stereotypes of C4 and of profiles in `profile.rs`, where boxes and lines are drawn in
  `interchange.rs`. That comes from the scene (`drawn.rs`, the web's `drawnViewOf`), so the answer is null while
  the client is to measure texts, as SVG's is. A flow is refused.

Boxes inside each other are written with a list of what is left, not by calls in each other.

`js/__tests__/exports.spec.ts` compares each with the model's writer on the corpus's workspaces with more said of their boxes
by seed: descriptions over lines, names two boxes have, members, columns, tags, decisions (3,249 workspaces
with 455,985 boxes as Markdown on 2026-12-29), and the views given a notation now and then, half of the workspaces
with UML on every kind of box and line, shapes, frames and lines that run back (6,100 views each: 1,066 of
them refused as Mermaid, 1,170 as D2, 2,819 as PlantUML). `js/__tests__/exportSysml.spec.ts` does so for SysML v2:
the texts the model's tests read, imported and made models of no text, and the corpus's workspaces, with names, data of
every metaclass, lines, nesting and views changed by seed (20,484 views, 996 of them refused); and the texts imported,
then little or much of them changed as in the app, each view written into its text (59,435 views, 27,960 of them with
a text of their own, 8,069 of those written back as they were read). `js/__tests__/exportXmi.spec.ts`
does so for XMI, with the engine's routes, hidden boxes and what XMI alone writes by seed, and on the diagrams the model's
tests of XMI write and read (8,730 views, 1,152 of them refused).

Ported in slice 2 (`edit.rs`, `edit::TOOLS`): the tools of boxes and lines: add, edit, place,
resize, move, delete and duplicate boxes, move one into another, change its kind (`kindInWords`,
`droppedByKindChange` in `boxes.rs`, and the history's words for it, to any metaclass of UML or
SysML), colours, tags and their
groups, ports, sticky notes stuck on and off, relationships, frames, views (made, a box's System
Context view, renamed, deleted, notation, boundary, boxes left off and shown again), the key's
meanings and `find_usages`. Arguments are parsed as zod 4 parses agentTools.ts's schemas
(`schema.rs`: the order of issues, which stop the parse, texts measured in code points). Where a
card goes and how large it is are places.ts and boxes.ts of apps/web (`places.rs`: `fitsAt`; a
place asked for is the one the engine's `snap` gives, a copy stands beside its original),
its room from the core's text layout. Every change goes through `Session::commit`, which refuses
what a SysML part has from its definition (`inheritedChangeProblem`, `inherited.rs`) as
`agentStoreOf` does. A box's or a relationship's UML or SysML data given whole is parsed by
agentTools.ts's schemas (`typed.rs`; `z.record` and `.regex` in `schema.rs`) and tidied as the
model keeps it (slice 3a). `create_view` of SysML views and of interactions came with slice 3b
(below). `set_box_icons` came with slice 4c (below). The room of a card is the core's for every kind
of card since slice 3c (below); a card whose text the core's layout does not take (Text layout,
above) answers `{unported}` before anything changes.

Ported in slice 3a (`about.rs`, `about::TOOLS`): comments (read, add, reply, resolve, delete: kept
beside the history, no change of the diagram), architecture decisions (list, read, add, edit,
link, unlink, supersede, delete), `define_stereotype`, `apply_stereotype` with the hints of a
profile about the box (uml/profileHints.ts's three rules, as `checkWorkspace` filters them: UML's
rule set off or the hint ignored gives none), `delete_constraint`, and the model's reads
`read_model_graph`, `read_dependency_matrix` and `read_requirements`. What the reference takes
from the browser the client gives with each call: `ids`, fresh ids in the order the reference asks
for them (a comment's thread, then its first comment; a reply one), and `day`, the client's own
date for a decision (`dayOf(new Date())`; the day of `at` when none is given). A comment with too
few ids answers `{unported}`. The other tools of constraints came with OCL itself, slice 3d (below).

Ported in slice 3b (`story.rs`, `story::TOOLS`): flows (made, of the open view's scope or inside a
box; steps added along a relationship whose ends can both stand on the flow, edited, moved,
deleted; the style), sequence diagrams (made with their first lifelines, UML's or SysML's
notation; messages added at a row or into an operand, edited, moved, deleted, an operation held to
those the receiver's class offers with those it inherits, `callableOperations`; combined
fragments and refs naming an interaction added, edited, deleted), timing diagrams (state changes
added, moved, restated, deleted; time constraints added and deleted; a band drawn as a state line
or a value lifeline) and the regions of a composite state (a frame on the view inside it around
its own states). `create_view` makes a view of an interaction (a communication or a timing
diagram, beside a view that shows it), a SysML view with its data and the boxes it exposes, and
moves a SysML view into a box or to the Overview (`edit.rs`). What these change is the reducer's
(`boxes.rs`, `interactions.rs`, `timing.rs`, `frames.rs`, `sysml_views.rs`); what they answer is
read as `read_diagram` reads it (`read.rs`: `stepsOf`, `interactionOf`).

`create_view` of a SysML view with filters, and of one whose data is changed after it is made
(`view_id` with `sysml`), run on SysML's textual notation in the core (`src/sysml_text/`, no
crate): the lexer (`lexer.rs`), the parser with its lossless tree (`parser.rs`, `cst.rs`), its
errors in the reference's words with line, column and offset in UTF-16 (`errors.rs`), the elements
and what their names resolve to (`document.rs`; a `perform x;` is called x, but its own x
never finds it: sysml.md), the filters evaluated (`filters.rs`), and what an
edit of a view says of its boxes (`views.rs`, viewFiltered.ts and filterContext.ts). `core.sysml`
(`sysml_read`, `sysml_judge` and `sysml_view_edit` through the boundary) asks them alone, for the
differential. A view with filters is two changes in the log, as in the reference; where the core
cannot say the second, it makes neither.

- **Depth.** The reference recurses and goes as deep as its engine's stack, which depends on the
  engine and on what ran before. The core counts steps (`parser.rs`, `document.rs`, `filters.rs`,
  `views.rs`) and answers `{unported}` beyond: at least 100 brackets, blocks or conditions in one
  another and 180 definitions each specialising the last, more than any text of the tests has.
  Where the overflow is certain whatever the engine (a metadata value defined by itself), the
  reference catches it and says that it does not evaluate it, and so does the core.
  The steps must also hold the core's own stack, which a trap leaves broken (every later call
  fails): V8 runs a module first on its baseline tier, whose frames are larger, on arm64 most, and
  `then` 2,900 deep, at one step each, filled a fresh core there (#105). `sysmlTextDeep.spec.ts`
  reads every kind of nesting on that tier alone; the kind with the least room left (packages in
  packages) reaches 1.65 times as deep before the stack ends (2026-12-22).
- **Several texts.** Which text a box is of is told by its document, so one edit reads each text
  once and holds it, however many there are (`textsOf` in viewFiltered.ts, `Texts` in `views.rs`).
  The parser keeps the last four texts it read with their others (`READ` in filterContext.ts) for
  speed alone: where the edit relied on it, a box its filters let back in stayed off the view, or a
  filter of the view's type was passed over, by what had been asked before.

`import_sysml` (`session/import_sysml.rs`; J141, J150) brings a text, or a folder's files as one
model, onto the open view. `src/sysml_text/reading/` reads it (`core.sysml.diagram`,
`sysml_diagram` through the boundary), a file for each of the reference's: `mod.rs` import.ts,
`requirements.rs`, `cases.rs`, `allocation.rs`, `interconnection.rs` and `behaviour.rs` the
import*.ts beside it, `drawing.rs` the reading half of layout.ts, `files.rs` files.ts; a view of
the text with the boxes it exposes is `views.rs` (`read_view`, importViews.ts). The names are asked for
in the reference's order, as what one resolves to may depend on what was asked before. The headers'
lines left out, as their name finds nothing, are told in the reference's words (`Read::left_out`). The
placing is `sysmlPlaces.ts`, `sysmlViewPlaces.ts` and `bringDiagram` of session/imports.ts.

- **The layout engine.** Where a text leaves several cards of a view without a place, the engine
  linked into the core arranges them (below), and where it refuses they stand in a grid, as in the
  reference.
- **A change meanwhile.** The reference lays a text out while others may change the workspace, looks
  again after it and refuses if it is another: "The diagram changed meanwhile. Import it again."
  (`openedOf` gives the same object until something changed, though opening a view may add to it.)
  A call of the core is over before the next begins, so it never says so; nor do its icons and its
  Arrange.
- **What the reference throws on or gets wrong**, in a text's own `DiagramLayouts`: a frame of the
  diagram said by two rows (it takes the last box out of the diagram), a lifeline that is the frame
  (it throws in its engine's words), a number past the greatest there is: `{unported}`.

`import_diagram` (`session/import_diagram.rs`) reads a text or another tool's file (`src/import/`,
below) and brings it with the same `bringDiagram` (`session/bring_diagram.rs`), which `import_sysml`
uses too: the places a file gives, spread by a quarter at a time until the cards keep clear, at most
four times as far; those it has no place for in a row under them; a file without places laid out by
the engine; the whole block clear of the cards that are there, notes on their cards or under the
block; a drawing exactly as drawn; what stands in a box on the view inside it. A sequence, timing or
communication diagram goes into the open view of its kind, else onto a view of its own, which opens.
The answer is the view that is open then and, for all but Compose, the report.

- **The size a file gives.** A card is as large as the file says where its text shows whole in that
  size (`cardFits`, Text layout above), as in the page: a small box of a drawing keeps its size. Else it
  is as large as its text needs at least. Where the core does not lay a text out at a size (a picture in
  it), it asks as the reference's sessions without a page do: whether the room it needs fits in it.
- **`{unported}`** besides what the readers leave: a card whose text the core's layout does not
  take, and more cards than the engine is asked for.
- **A box may be named as what every JavaScript object has** (`toString`, `__proto__`). The
  reference asks its records and tables for what is their own and writes such a key as one of the
  record's own (`ownOf`, `tableOf`, `put`, `packages/model/src/own.ts`), so such a name is one like
  any other: in an import, in every change, on the canvas and in OCL. `js::inherited` is left for
  a metaclass, which such a name never is.
- **A port on a box that stands in or on that port** would be a part of itself. `validateDiagram`
  refuses it, and PlantUML's reader keeps what the text says first and counts the rest. Until
  2026-12-23 both let it through, so a log may hold it: `withPortsFreed` (`imported::read`) takes
  such ports off their boxes when the event is played, and nothing else of the import is lost. An
  exported file and a checkpoint that hold such ports are mended the same way when they are read
  (`withPortsOffThemselves`, `loaded.rs`).

Slice 3c sized the cards (`text/card.rs`, Text layout above): every tool of slices 2, 3a and 3b
that places or sizes a card answers for every kind of card, Markdown, UML, SysML, code elements
and tables. In the seeded checks of slices 2 and 3a no sequence stops any more (before it, the
boxes of slice 2 stopped at 178 calls of 1200, the stereotypes and UML and SysML given whole of
slice 3a at 341 and 292 of 1000); in the family of cards a sequence stops where a card's text is
one the core does not lay out yet.

Ported in slice 3d (`constraints.rs`, `constraints::TOOLS`): `add_constraint`, `edit_constraint`
and `check_constraints`, on OCL in the core (`src/ocl/`, no crate): the parser that Chevrotain
runs from uml/ocl.ts's grammar, by hand, with its words and places (`lex.rs`, `parse.rs`); the
evaluator (`value.rs`, `evaluate.rs`); what `self` and `allInstances` are, and the definitions and
states laid over the model (`objects.rs`); the checks, definitions and calls (`check.rs`,
`definitions.rs`, `calls.rs`). `core.ocl` (`ocl` through the boundary) asks each of them alone, for
the differential.

- **Limits.** The reference has two of its own, ported exactly: a definition calling itself 64
  deep and a range of 100,000. It has none on time (nothing to port, no clock read) and on depth
  only its engine's stack, whose place depends on the engine and on what ran before. The core
  counts instead (`limits.rs`): the nesting of a text, the calls in one another, and steps, which
  stand for time and memory both. Past a limit the tool answers `{unported}` with a reason that
  starts with `OCL `; the limits lie inside what the reference manages (100 brackets of the 156
  Node takes, 1,500 calls in a chain of 1,793). A text is read before anything is written down, so
  the session stays as it was.
- **What else is `{unported}`:** an iterator's variable with no item given to it
  (`select(a, b | …)` on one item, then `b.name`), which the reference answers in the words of a
  TypeError; sorting by keys with no order among them; UML data and interactions that are not as the model writes them.

In the seeded check hardly a sequence stops (4988 of 5000 calls compared in the worst family on 2026-12-22).

**What only the client has** (slice 4a, `client.rs`): a tool that needs the user's other
workspaces, what they say, the app's icons, the libraries of custom ones or a picture answers
`{wants: [...]}` before it changes anything; the client gets them and asks again with them in the
same field of the call, and the tool runs from its start. `toolLater` in `js/index.ts` does those
rounds with a `ToolClient`, whose answers may take their time. A tool says all it wants at once
where it can. The app's own icons (6,068, half a megabyte) go across once and the core keeps them
for every session: a search took 4.9 ms with the list in each call and 0.5 ms with it kept. The
names of a library's icons go across with each call (2,000 names: 1.2 ms), a picture only when a
card takes it.

**Widths first, then the change** (one rule for every tool). A text with a sign no font of the core
has (`→`, `≤`, Greek) is as wide as the client says, and the core asks (`{needs}`). A tool has one
way to the history to change it, `Session::changing`: while a width is lacking (`text::measure`
notes it for the call under way) it gives none, so the tool ends there and the client is asked. A
tool that ends without an answer for any other reason (`{wants}`, `{unported}`, an error) after a
change leaves nothing behind either: `tool_json` keeps the session as it was (`lesson::Before`,
the history copied before the first change alone) and puts it back. Until 2026-12-29 each tool
had to keep the order itself, and `add_box` and `edit_box` with such a description made the
change and then answered an error. The tests missed it because the reference ran first and had
the core measure the same cards, so the widths were kept when the core's tool ran:
`sessionWorld.ts` now forgets them before each call and holds the session unchanged whenever it is
asked for one and whenever no answer comes. `session.widths.spec.ts` calls every tool that takes a
text with such signs; a tool in neither of its lists fails it.

Ported in slice 4a (`bring.rs`): `load_example`, `gather_workspaces` and `update_from_sources`,
and the history's words for what a gather added, changed and deleted.

Ported in slice 4b (`checks/`, one file to a subject): `check_diagram` with the rules of C4, UML
and SysML v2 and those of a profile, which `apply_stereotype` answers with too. OCL's are what
`src/ocl/` finds, in words (`checks/ocl.rs`): `constraint_hints` of the workspace's constraints,
`stereotype_hints` of a stereotype's on the boxes that have it, all of them checked at once; past
OCL's limits the whole check is `{unported}` with OCL's reason. They are checked on the workspaces
the model's tests check, as they are and with other texts written into them, every rule and every
way to say it. `ignore_hint` and `switch_hints` came on 2026-12-30 (J87): a hint `check_diagram` has, by its rule,
element and view, and a rule set the workspace uses, else refused in words; each answers with what is left, as
`check_diagram` says the whole workspace. No rule needs the SysML text's parser. Also `{unported}`: a metaclass or a tag's type named like a
member of `Object.prototype`.

Ported in slice 4c (`icon_tools.rs`, `src/svg_icon.rs`, `src/locale.rs`): `search_icons`,
`set_box_icons` and `import_icons`; `remove_icon_set` came on 2026-12-29 (J183). An SVG is cleaned as svgIcon.ts's `sanitiseSvg` cleans it, to
the same text. Sets are listed as ICU's root order has their names: `locale.rs` knows it for
ASCII and passes accents over, and what it cannot decide is `{unported}`, never guessed. Also
`{unported}`: a set whose JSON says a number or a text JavaScript reads otherwise, and a picture
nested more than 500 deep. `add_box` takes `icons` and `change_box_kind` an `icon` (J76: a shape of a
cloud's library), one of the app's (wanted once, as `set_box_icons` wants them) or a custom one the
workspace holds: only `set_box_icons` brings one in from a library.

Ported in slice 4d (`compose_tool.rs`, `src/import/compose_drift.rs`): `compare_with_compose`. The file is read as
the import reads it (`src/import/compose.rs`, its YAML in `src/import/yaml/`, below), all of YAML and
its refusals in the words of the npm package `yaml`; what that leaves, a key that is a list for one, is
`{unported}` here too. It had a reader of its own for a part of YAML until 2026-12-30.

Ported in slice 5 (`lesson.rs`, `src/tutorial/`): the tutorials, `list_tutorials`,
`start_tutorial`, `tutorial_status`, `check_tutorial_step`, `solve_tutorial_step` and
`load_tutorial_checkpoint`.

- **What is a function is Rust, what is data is not.** The checks, solutions, faults, ways (`nav`)
  and picks of every course are in `src/tutorial/` by course and step id (`c4/`, a file a module as
  in apps/web; `fixture.rs`), on the engine's parts (`checks.rs`, `matching.rs`, `plan.rs`,
  `progress.rs`, `quiz.rs`). Texts, hints, quizzes, checkpoints, the names and words of the checks
  and Bike Share's tables come in the **course file** (`js/courses.ts`, `courseFile()`), read from the
  TypeScript as it is. An app without JavaScript bundles it: `pnpm --filter @drillgram/core
  courses:write` writes `pkg/courses.json` (360 kB). It is generated and not in the repository, so
  no text has a second place and none can be stale. Words a function puts together are the function's.
- The core asks for the file once (`{want: "courses"}`) and keeps it for every session. It holds the
  file's steps and checks against its own by id, kind and order: a course where the two are apart
  answers `{unported}` with where, never half a course.
- **The client keeps the learner's way.** Each call asks for the bookmarks of the courses, the open
  workspace's id, the open panel and the preview (`{want: "tutorials"}`; none: "This tab has no
  tutorials…"). What the client is to do stands beside `answer` or `refused` in `tutorials`: the
  bookmark to keep, the view, panel and preview to open, `fit`. Which step is open, where the log
  stood as it began and what passed since is the session's (`Lesson`).
- A client with a lesson of its own tells the core of the learner's moves by the bookmark: another
  `step` in it is opened with the next call. So it calls a tool that reads the lesson
  (`tutorial_status`) when its lesson opens and after each move: the core counts a step's actions
  from the call that opened it, and cannot see that the open step was opened again.
- The checks run when a tool asks. `useLesson` also runs them 150 ms after a change, which is a
  client's to do.
- A tool here changes the workspace before it has all it needs, so `Before` keeps the session as it
  was: with `needs`, `wants` or `unported` the history, the view and the lesson are put back.
- `{unported}`: a check that would throw in the reference (none does on a course's workspaces), a
  bookmark or an answer that is not what the app keeps, and a jump or resume to a part of the course
  that is done in another workspace, which the app opens.
- `tutorial_step` (`core.courses.step`, `ask.rs`) says all a step's functions say of a workspace,
  without a session: for the check of each, and for a lesson panel without JavaScript.
- With `do` it answers the catalogue of courses (J159, J166; `cards.rs`; apps/web `session/courseCards.ts`, which Home and
  "Courses" show), without a session too. The client hands in `bookmarks`, those it keeps by course (`Bookmark` of apps/web
  `tutorials/bookmark.ts`; one that is none is left out), and `workspaces` `[{id, name, role?}]`, its own without a `role`;
  the first time `courses`, the course file, else `{"wants": [{"want": "courses"}]}`.
  - `{"do":"cards"}` (`core.courses.cards`) → `{title, about, courses: [{id, name, about, mark?, says?, progress?: {at,
    about}, buttons: [{key, says, about, look}], none?, card?}]}`: `mark` said first with a tick, `says` how long it takes or
    how far the learner is, `progress.at` 0 to 100, `about` of a button its name to a screen reader, `none` in place of
    buttons while a course is being written, `card` its About in Markdown.
  - `{"do":"places"}` (`core.courses.places`; `courseOfWorkspace` of apps/web `tutorials/bookmark.ts`) → `[{id, says, goes}]`
    of those `workspaces` a course made, in their order: `says` on the row on Home ("Course · 2 of 7 steps done", J159),
    `goes` in the question before it is deleted ("Your place in "…" goes with it.", J161).
  - `{"do":"press","course","review","paired","made"}` (`core.courses.press`) → `{opens, bookmark}`: keep the bookmark, whole,
    in the place of the course's one, then open that workspace; `{makes: {name, event}}`: make a workspace of that name with
    the event its one change and ask the same with its id as `made`; `null` for a course being written. `review` is the
    button of that key, `paired` whether an agent is paired with the workspace that is left. A course that is not in the
    file is an `error`.

## Texts read for an import (#119)

**What an import asks beside the readers** (`import_rule`, `src/import/menu.rs`; `core.imports` in
JavaScript; a native app asks it by that name through its wrapper, once the wrapper names it), so that a
client copies neither a rule nor words. By `do`:

- `{"do":"formats"}` → `{"formats": [{id, name, group, hint, accept, example}]}`: the menu's formats in
  its order (J162), `accept` the endings of their files, `example` for the empty field.
- `{"do":"sysmlFiles","names","folder"}` → `{"read": places}`, the files of a folder or a pick that
  are read as one model, in that order (J150); `{"field": place}` for one picked alone, whatever its
  name; or `{"refused": words}`.
- `{"do":"readAs","format","text"}` → `{as, name, refused?}`: what a text is read as, whichever format
  was chosen, and what the report calls that. With `refused` the dialog says those words at the field
  and asks no tool; else `import_sysml` is asked for `sysml` and `import_diagram` with `as` for the
  others. Ask it first: `import_diagram` alone takes no SysML, takes a file of draw.io's before
  PlantUML, and asks in another order than the dialog.
- `{"do":"sysmlRefused","said","text","name","file"}` → `{"says": words}`: what the field says where `import_sysml`
  refused with `said` (J153, J175); without `text`, of files; with `name`, of a text named in place of
  the field, its line by that name; with `file`, the text is a named file's: it is read to tell whether
  it starts SysML, and the file is what is to be mended.
- `{"do":"shown","text","name","bytes"}` → `{"field": true}` or `{"named": {says, list, name, size}}`
  (J197): a text of up to 50,000 UTF-16 units goes into the field; a longer one is named in its place
  and read whole, a file by `name` and its `bytes` on disk, a paste (without both) as "Pasted text"
  by its units. The size is by 1000: whole KB, at least 1, below 999,500; MB with one decimal from
  there, without ".0". `{"do":"fieldAtMost"}` → `{"units"}`, the 50,000, against which a client holds
  a paste over its whole field before it is laid out.
- `{"do":"named","said","name"}` → `{"says"}`: a refusal of a named text, its leading "Line N" as
  "shop.puml, line N"; words without a line stay.

The web keeps its own copy in TypeScript, for its dialog loads no core; a change to a format, a sign or
a word is made on both sides, and `importRules.spec.ts` fails until it is. `shown`, `fieldAtMost` and `named` are
held to the web's `lib/openedFile.ts` by `importShown.spec.ts`; the words above the name stand in
ImportMenu.vue's template and are written out there.

`src/import/` reads what the tool `import_diagram` is given: text in, diagram and report out
(`core.imports.read(format, text)`, `import_read` through the boundary). The diagram is what the
reducer's `diagramImported` takes; the tool itself is in the session (above). Read is every kind of diagram of Mermaid's
(`mermaid/`: C4, flowcharts, class, state and sequence diagrams, and the communication diagrams the
export writes) and of PlantUML's (`plantuml/`: class and object diagrams, use cases, components and
deployments, activities, sequence, state and timing diagrams), a file for each of the reference's, D2
(`d2/`), Docker Compose (`compose.rs`), Excalidraw's drawings (`excalidraw/`: a file, a copy, a note of
its plugin for Obsidian) and draw.io's diagrams (`drawio/`: a file, a copied model, an SVG that holds
its file). XMI (`xmi/`) has an answer of its own, `core.imports.xmi(text, interaction)`; named to
`read` it is `{unported}`.

**PlantUML's reader** takes a text named `plantuml` and one that opens with `@start…`, whatever the
format named, as the tool does; only `xmi` and draw.io's come before it. Its answer has the shape of
Mermaid's, with `from: "PlantUML"`. Its kinds are tried in turn (`plantuml/mod.rs`): a sequence, a
class, a state, a description, an activity, a timing diagram. The first that reads every line has the
text; if none does, the refusal is the one of the kind that came furthest. So a change to one kind's
reader can change what another kind's texts are read as, and the words they are refused in.

**D2** is read in steps, as `d2Read.ts` reads it: `read.rs` (the statements), `board.rs` (what they
come to: boxes, connections, settings, `vars`, classes, `suspend`; `glob.rs` the globs, which are
said again of whatever is made after them), `build.rs` (the diagram), `left.rs` (what is left out).
What our own export writes is known by its first lines and read by `own.rs`, the reading half of
`d2.ts` and `d2Sequence.ts`; what that does not take is read as any D2, as the reference does, so
its refusals are never shown.

**YAML** (`yaml/`) is a port of the reading half of the npm package `yaml` 2.9.1, under its ISC
licence (`REUSE.toml`), file by file: the lexer, the parser, the composer, the scalars, the values
with aliases and `<<`. No crate: a file that is wrong is refused in that package's words and on its
line, and what is right it reads by rules of its own where YAML leaves them open; no crate agrees on
both. When the web app moves to a newer version of the package, `importsCompose.spec.ts` says what
changed.

A drawing answers as a text does, `{diagram, from, left, report}`: the reference counts what it
leaves out by kind and says it in words only in its report, so `left` is the parts of that. The
diagram a `.drawio.png` carries is asked for first, `core.imports.drawioOfPng(bytes)`
(`import_drawio_png`), and its text then read as `drawio`, as the dialog does. The bytes go across
as they are: in JSON they would be base64, a third more, copied and decoded again.

**XMI** (`xmi/`, `uml/xmiRead.ts` and what it uses) answers `{read: {diagram, places, inside?,
report}, words}`: the reference's `XmiRead` whole, for it gives the places apart from the diagram and
counts what it left out, and the words of that report. `interaction` asks for the file's interaction,
as an open sequence diagram does. `tree.rs` is the file as the readers walk it (`XmiTree`), with
every question they ask of an element; `elements.rs` what UML's elements are in Drillgram, in any
file; `own.rs` reads Drillgram's own file, `foreign.rs` any other tool's, `interaction.rs` an
interaction for both, `layout.rs` the places and the looks, `report.rs` counts. An element is its
place in the document, so a walk over what is in it is a run of numbers, and what the reference looks
for again and again (the gates of a name, the constraints of a relationship, the box of an id) is
found once: a file of a megabyte takes a third of the time.

- **What a file makes grow** is counted in `Tree`: the text copied out of it (a name that thousands of
  features refer to) to 100 MB, the children looked through again for each reference to 200 million.
  Beyond is `{unported}`.
- **What the file names and does not have** is counted, never left: a state invariant that says no
  state, a metaclass of a profile that is itself a reference to another file. An empty `xmi:id` is no
  id (`xml/mod.rs`), a box without one is found by its element (`own_box`), and a boundary without
  one in Drillgram's own file is refused by its name.
- **Kept from the reference**: a relationship whose id the file gives twice makes a file with a
  constraint on it refused ("is on two relationships").

**The next reader** is a file or a folder beside these and a line in `read_text` (`mod.rs`),
which asks what a text is in the order of the tool, then of `readDiagramText`. It gives a `Read` (the
diagram as JSON built with `Fields`, in the order the reference sets its keys; what is left out, in
words; the language; the words of the report), or a `Stop`: refused, in the reference's words with its line, or not ported. What all
share: `pattern.rs`, `report.rs` (what is left out, one and more, and the words of the whole
report), `sniff.rs` (what a text is), `colours.rs`, `members.rs` (attributes and operations of a
classifier), `outline.rs` (the interaction a communication diagram keeps in a comment, D2's too)
and `validate.rs` (`validateDiagram`, in its words and its order); for drawings `drawn.rs` (figures kept as drawn, J181, text
that Markdown shows as it is, ids, the report) with `turning.rs` (`sin` and `cos` as V8 on x86-64 computes
them, to the last bit; the reference's are `turning.ts` in packages/model: V8 built for arm64 fuses
its multiplications and additions and said another last bit for about one angle in a hundred, so
the reference takes none of the engine's, #105); for files in XML `xml/` (below). Then it gets a spec, texts and lines of
its own beside those of D2, on `importCompare.ts`.

- **XML** (`xml/`, `parseXml` of `uml/xmiDom.ts`) is what draw.io's reader and the XMI reader
  stand on: `xml::parse(text)` gives a `Document` of elements by their place, with namespace,
  local name, attributes in order, text, children, parent and what XMI says of them, or the
  reference's refusal with its line. The reference's grammar is that of fast-xml-parser, whose
  answers are followed in code of our own: `check.rs` as its check for well-formedness, `read.rs` as
  its parser, which take things XML forbids (`<!x>` is an element, a closing tag of another name
  that passes the check closes what is open, entities are read in CDATA too). `core.imports.xml`
  asks for it alone, for the comparison.
- **What is packed** is held to a size before it fills the memory: a page or a PNG's text to 64 MB,
  the pages read together to 32 MB, one packed page to 500,000 tags, an XML document to two
  million, Excalidraw's packed note to its own limit. Beyond is `{unported}`; the reference goes on
  until its engine ends it.

- **Patterns.** The reference's readers are regular expressions, some hundred here and several
  hundred in the other languages. `pattern!(r"…", "i")` takes one letter for letter, so the two can be
  held side by side, and `pattern.rs` matches it as JavaScript does: a small backtracking matcher
  (16 KB of the `.wasm`). No crate: `regex` has no look-around and no backreferences. What it cannot
  read it refuses, and its steps are counted for the whole reading, so a pattern that goes back
  without end is `{unported}`. Its tests are what Node answered.
- **Giving up.** Where the reference does what the core cannot say, a reader calls
  `pattern::give_up(why)` and goes on; the answer is then `{unported: why}` whatever it reads
  after. So it is for: half of a character of two (`#55357;`, or a text cut in the words of an
  error), a quoted title that is no JSON, which is refused in the engine's words, and a
  diagram that `imported::is_valid` does not take though `validate.rs` has no words for why.
  Blocks more than 1,000 deep in one another, 100 in a sequence diagram, stop the reading at once
  (`no_deeper`): what comes after calls itself for each. In D2 that is 200 blocks or maps and boxes
  400 deep, in YAML about 190 lists and maps; and D2 whose globs or `vars` double without end is
  given up after a number of steps, where the reference runs until the page is out of memory. In
  YAML it is also for version 1.1, the tags beyond the core schema (`!!set`, `!!binary`) and a key
  that is a list or a map. So do frames, cells and containers more than 1,000 deep in a drawing, and
  a field of Excalidraw's of a type it never writes, at which JavaScript throws in words of its own.
- **What grows without end** in a few lines of PlantUML is stopped too: a text of the preprocessor
  that names itself twice (`!$a = $a$a`) after 16 MB put in, the flows of an activity, which double
  at each `split` or connector, after 200,000. The reference goes on until its memory is at its end.
- **Bugs of the reference are kept.** A code of a line's end (`a#13;b`) in a transition's label
  empties its trigger and the text is refused, a front matter with Windows line ends loses its title
  in a flowchart, and a composite state whose name is no id of ours (`my-state`) loses its regions.
  In Compose, of two `services` the names are those of the first and what they say that of the last,
  a service named `" web "` in quotes "is no map", and an anchor named a thousand times is refused
  as an attack, without a line. In PlantUML, `class A : B` and `package A extends B {` lose what
  follows the name without a word. In drawings, a group `g` and an element `group:g` of Excalidraw's
  get one id.

## The layout engine in the core (#119)

`packages/layout` (crate `tidy-layout`, MPL-2.0) is linked into the core with its own WebAssembly
exports left out (`default-features = false`); no code moves between the two
([layout-engine.md](layout-engine.md), [licences.md](licences.md)). `src/layout.rs` asks it:
`snap`, `route` and `arrange`, also through the boundary (`layout_snap`, `layout_route`,
`layout_arrange`; `core.layout` in `js/index.ts`), with the request and the answer of the engine's
own `js/index.ts`. `js/__tests__/layout.spec.ts` expects them byte for byte as the engine's own
WebAssembly gives them.

- **Numbers.** The core's `serde_json` reads a number to the nearest double (`float_roundtrip`),
  the engine's own build does not, and cargo unifies the features. So a text asked of the core is
  read with a step (`as_read`) that gives each number the engine's own build would have read; the
  places a session works with never go through a text, and are the same in both.
- **Bounds.** The engine's time and memory grow with the length of a line, and past 2^55 it never
  ends ([layout-engine.md](layout-engine.md), "What it cannot be asked"). In the core that would
  take the whole app with it. So a question beyond a bound is `{unported}` before the engine is
  asked: more than 100 cards or 500 lines at once, a card past 10,000,000, a label longer than
  10,000; to route, a diagram wider or higher than 1,000,000; to arrange, cards whose longer sides
  are more than 100,000 together, or one that covers 40,000 cells of the engine's grid. The
  largest example has 22 cards. The constants and the reason of each stand at the top of
  `src/layout.rs`; the tests ask on both sides.
- **Time.** An arrange of 60 cards takes half a minute and one of 100 minutes, as in the engine's
  own module, and the core answers nothing else meanwhile. A client asks it off its main thread.

`arrange_diagram` (`session/arrange.rs`, `session/blocks.rs`) is apps/web's `session/arrange.ts`,
`lib/arrangeNested.ts`, `lib/drawnPlaces.ts`, `canvas/routeLabels.ts` and `lanes.ts`: the whole
view or a selection, the cards inside a card from the inside out, the frames of groups and the
boundary each kept around what they hold, lanes, notes beside their cards, ports, and the lines
laid again with clear labels. It is one change in the history. `short_paths` left out is what the
user chose in the editor, which only the client knows: `{wants: [{want: "shortPaths"}]}`, asked
after every refusal and before the engine runs. The widths of all labels are asked before it runs,
too. Both give the engine each size up to the next half pixel and the cards their own back
(`engine_arrange`, there `onHalfPixels`): it moves cards by whole pixels, and refused about one in four
diagrams of cards as large as an imported drawing has them.

- **`{unported}`** are the bounds above, and several frames side by side that the engine refuses in
  different words, where the reference tells whichever answered first.

What it costs (2026-12-22): the core's WebAssembly grows by 1.04 MB, compressed (gzip) by 0.33
(then from 6.04 to 7.08, and from 1.87 to 2.19). That is as much as the engine's own module (1.06 MB, 0.33 compressed), which a
client that asks the core needs no more. Both take the same time: 15 cards with 18 lines 0.3 s, 25
with 30 2.6 s, 40 with 48 15 s, the core within 2 % of the engine's own module.

## Four builds

The core is built four times (`bin/build`), from one source with Cargo features; `full`, which
has `canvas` in it, is on unless left out:

| | `cargo build …` | In it | whole, about | gzip, about |
|---|---|---|---|---|
| `pkg/drillgram_small.wasm` (`loadSmallCore`, `@drillgram/core/small.wasm`) | `--no-default-features --features wasm-exports` | events applied, histories, a workspace's log, its files, what a change did in words, what it gives a landscape, drilling and the breadcrumb | 1.65 MB | 540 kB |
| `pkg/drillgram_canvas.wasm` (`loadCanvasCore`, `@drillgram/core/canvas.wasm`) | `--no-default-features --features canvas` | that, and pictures of a view kept and changed, and sessions worked on by hand: what a page asks, and no more | 4.0 MB | 1.3 MB |
| `pkg/drillgram_core.wasm` (`loadCore`, `@drillgram/core/core.wasm`) | | everything; the Apple apps link this one, and the server runs it (J201) | 11 MB | 3.3 MB |
| `pkg/drillgram_together.wasm` (`loadTogether`, `@drillgram/core/together.wasm`) | `--no-default-features --features together-exports` | the rule for two logs, its notice and the file ([Two logs that went apart](#two-logs-that-went-apart)) | 1.7 MB | 560 kB |

The last one is for the page that syncs with git without a server ([git.md](git.md#without-a-server)): a worker loads it,
and nobody else. It has a budget (`js/__tests__/together.spec.ts`: 590 kB with gzip, 1,800 whole).

The small one is what the web app is to load at once when it runs on the core (stage 3). It has a
budget (`js/__tests__/small.spec.ts`: 600 kB with gzip, 1,800 whole; the offline copy takes at most 2
MiB of a file), and the spec names its functions one by one. The canvas build is loaded once a diagram
is drawn ([Loading it](#what-a-canvas-needs-after-the-diagram-is-drawn)) and has a budget and a list of its own
(`canvasBuild.spec.ts`: 1,360 kB with gzip, 4,100 whole).

- **What is where.** A module with `#[cfg(feature = "canvas")]` in `src/lib.rs` is not in the small
  build, one with `"full"` in the full one alone; one without is in all, so it may use none that has it:
  `cargo check --no-default-features --features wasm-exports` says so. The canvas build compiles nearly all of the full one, for the
  session's modules use each other; what is in its file its exported functions decide, as the linker
  leaves out what none of them reaches. `src/crossing.rs` holds the crossing, `src/together_wasm.rs` the functions of the rule for two logs,
  `src/boundary.rs` those of every build but that rule's own, `src/wasm.rs` those of the canvas build, `src/wasm/full.rs` those of the full one alone; in
  JavaScript that is `SmallCore` (`js/crossing.ts`), `CanvasCore` (`js/canvasCore.ts`) and `Core`
  (`js/index.ts`, with `js/fullCanvas.ts`), each extending the one before. A new function goes into `full.rs` and `Core` unless
  a change of a workspace needs it before anything is shown, or a canvas to be painted or edited. The
  words of a change (24 kB of the gzip) are in the small one because the first delete, undo or look
  at the history needs them, with the states only the core has then.
- **A crate** the small build does not use is `optional`, and named in `canvas`.
- Clippy for all: `cargo clippy --all-targets --locked`, again with `--no-default-features` and one of
  `--features wasm-exports`, `--features canvas`, `--features together` and `--features together-exports`.
- **A crate that links the core into a module of its own** leaves `wasm-exports` and `together-exports` out, and has none of the
  functions of `src/boundary.rs` and `src/together_wasm.rs`: exported from that module too, they would keep all they reach in it. The
  server's module (`packages/sync`, [git.md](git.md)) takes `together` alone, so what `src/together/` uses is in
  that build as well.

**Why a third build.** What a canvas needs beside the small build, measured on 2026-12-23 by building it
with one group of functions more each time (kB, about):

| | whole | gzip |
|---|---|---|
| the small build | 1,790 | 580 |
| and text (`text_layout`, `text_roles`), its fonts 40 of the gzip | 3,040 | 1,000 |
| and scenes, display lists, pictures at once | 3,830 | 1,240 |
| and pictures kept (`picture_keep`, `picture_pieces`) | 3,900 | 1,270 |
| the small build and sessions with drags and landings (`session_look`), without pictures | 3,900 | 1,260 |
| the small build, pictures kept and sessions | 4,290 | 1,390 |

With `held` and names and labels far out it was 4,430 and 1,449 on 2026-12-30.

**What no page asks is not in it** (2026-12-30: 440 kB less, 125 with gzip). A page moves the view, selects, answers
keys and Delete by code of its own; the core has the same for a client without that code. So these are the full
build's alone, though `canvas_rule` and `session_look` are in both: every rule but `edgePan`, every step but those
of a hand and `select` (`BY_PAGE` in `session/look.rs`; `connectTargets` is no hand's), `text_layout`, `session_shown` and `picture_hit`. A
`cfg!(not(feature = "full"))` before the one call of the rest leaves it out, and the canvas build says that nothing
is called so. `CanvasCore` has no function for them, so a page that asks for one does not compile. A page that is to ask
for one more: put it into `BY_PAGE` or `ruled`, into `CanvasCore`, and look at what it weighs.
`session_state` and `session_event` are asked by the web's tests alone and were left.

The layout engine is about 20 of that gzip: a canvas asks it only where a card lands. The most of the
code is Rust's own made anew for each type (950 kB whole of std's), serde's readers (320), the display list (220),
the scene (200), shaping (`rustybuzz` 180, `ttf_parser` 150) and the canvas's rules (170).

- *A larger small build* would hold back every first card by those 800 kB: out, and past the offline
  copy's limit for a file.
- *The small build with the client measuring all text* saves 190 of the 1,390 and stays twice the budget;
  and the client measures in rounds what the core measures as it goes: 200 cards 1.3 s instead of 0.17.
- *The canvas's functions without the small build's* would save 80, for a second memory: a workspace
  would have to be sent across whole after each change, and a session opened anew on it, which a core that
  has the log itself need not. So the canvas build has the small one in it, and
  [takes the log over](#from-one-core-to-another).

What the full build is made of, measured on 2026-12-22 by building it with one part left out, its
functions and what only they reach (kB whole, kB with gzip; of 9,497 and 3,162, for these were built as
`cdylib` alone, which packs a little worse). Parts share code, so they do not add up exactly:

| Left out | whole | gzip |
|---|---|---|
| the session and the agent's tools, the tutorials' too | 2,012 | 624 |
| and with them scenes, display lists and text with its fonts | 3,726 | 1,208 |
| readers of the import (`src/import/`) | 1,383 | 473 |
| the tutorials (`src/tutorial/`, `session/lesson.rs`) | 977 | 293 |
| the layout engine with what arranges by it | 892 | 320 |
| OCL | 500 | 172 |
| SysML's text | 430 | 150 |
| working together (`src/room/`) | 332 | 77 |
| workspaces without a server (`src/keeping/`) | 260 | 75 |
| the log's client | 131 | 32 |
| the examples | 23 | 7 |

And the small build, measured the same way on 2026-12-23 (of 1,752 and 570):

| Left out | whole | gzip | brotli |
|---|---|---|---|
| events that bring a diagram (`diagramImported`: `imported.rs`, `imported_interactions.rs`) | 154 | 52 | 36 |
| the log's client | 86 | 25 | 19 |
| the words of a change | 86 | 24 | 17 |
| the examples | 86 | 24 | 17 |
| histories by handle, without a log | 30 | 9 | 6 |
| drilling and the breadcrumb | 13 | 4 | 2 |
| what the tests ask alone (`apply`, `roundtrip`, `ported`, `replay`) | 11 | 2 | 1 |
| files | 5 | 2 | 1 |

A log may hold any event, so the first and the examples cannot go; the rest is asked for at once, or
too little. None of what is left out is asked for before a workspace is shown.

**What makes a build large without need.** Rust writes generic code anew for each type it is used
with, and some of it is large. In the small build that was 432 of 2,078 kB (90 of 628 with gzip) on
2026-12-23, gone with nothing it does changed and no slower:

- *Reading a struct from a second source.* serde makes the reader of every struct again for each
  source. All are read from text, so one that must be read from a `Value` is read by way of its text
  (`js::read`), never with `serde_json::from_value`: one use of it costs up to 110 kB whole.
- *Reading a struct from a list.* serde writes a second reader for every struct, which takes
  `["a"]` for `{"id": "a"}`, and serde_json asks for it. So text is read with `from_text` (`src/from_text.rs`), never
  with `serde_json::from_str`: a struct is asked for as a map there. 43 kB less (17 with gzip), of the full
  build 71, and what the model refuses is refused. One struct read the other way brings the readers
  of all that is in it back.
- *Hashing.* Rust hashes with SipHash unless told otherwise. A map takes `HashMap`, `HashSet`, `IndexMap` and
  `IndexSet` from `src/quick.rs` instead (made with `default()`, not `new()`; `Record` is one): 12 kB less, 6
  with gzip, and opening a large workspace takes 18 % fewer instructions, a change 31 %. The full
  build's own modules still have some of Rust's, which are as right, only slower.
- *Copies of a function where it is called.* `bin/build` gives the small build a lower limit for them
  (`-inline-threshold=10`): 92 kB less, 21 with gzip, for 1 % more instructions. At 0 nothing more goes, at 20 it is
  20 kB more and no faster. The canvas build has it at 25: 100 kB less, 28 with gzip; a new picture of 1,000
  cards took 38 to 39 ms instead of 37.5, a fit 8.0 instead of 7.7, a press 0.018 instead of 0.013 (at 10 another
  80 kB and 21, and the picture 39 to 40). The full build keeps the compiler's own limit. The specs weigh
  with Node's zlib, which gives up to 1 % more than the `gzip` command: ask them, not the command.
- *An enum with a tag inside* (`#[serde(tag = …)]`, `flatten`, `untagged`) is kept in a form of
  serde's own first, a third source: 93 kB for the inputs of a log and the operations of a history.
  They are read as one struct of all their fields (`Written` in `workspace_log.rs`, `histories.rs`).
- *Sorting.* `sort_by` is 4 to 14 kB for each list: `js::sort_by` sorts places instead, once for all. Where
  only the first is wanted, `min_by` is less still, and takes the first of what is alike too.
- *Many steps in one function with `?`.* Each has its own way out; the examples, some hundred steps
  each, are written with a builder that keeps the first fault (`examples.rs`), 40 kB less.

Tried and not worth it: `serde_json::to_value` by way of text (4 kB more); `wasm-opt -Os` (binaryen 134) over the
small build, 252 kB less as it is but 27 *more* with gzip, which is what a first visit waits for.

What of the canvas build would still go, measured on 2026-12-30 by building it without each, before the 125 above went
(kB whole, kB with gzip; together they are less than their sum):

| Left out or changed | whole | gzip | What it takes |
|---|---|---|---|
| `rustybuzz`'s ways to shape Arabic, Hebrew, Hangul, Thai, Khmer, Myanmar and the scripts of India and South-East Asia | 101 | 34 | no font of the core has these letters; the crate has no feature for it, so a copy of it with a change (MIT) |
| its names of languages and scripts (OpenType tags) | 42 | 14 | the same; the core gives it no language |
| its tables of Apple's fonts (`morx`, `kerx`, `trak`) | 47 | 14 | the same; none of our fonts has one |
| the three together | 186 | 64 | |
| `-inline-threshold` 10 instead of 25 | 84 | 24 | a picture of 1,000 cards some 1 ms slower (above) |
| the characters HTML has names for (`markdown/names.txt`) | 27 | 11 | cannot go, a card's Markdown has them; packed tighter some of it |

What is in the small build now, by the crate a function belongs to, of 1,538 kB of code (2026-12-23): our own 841, Rust's own
library 224 (lists walked, sorted, numbers) and 188 (lists, texts), serde_json 119, the maps of hashbrown and
indexmap 121, the rest 45; and 95 kB of data, some 30 of it the words of panics and errors. By what it is
for: bringing a diagram (`imported.rs`, `imported_interactions.rs`) 124, reading JSON 184 (of it our structs 112),
writing it 60, `describe.rs` 70, the log 66, the examples 48, printing and reading a double 46. What would still go,
if it is needed: a reader of JSON of our own (some 35: serde_json's asks for how Rust prints a double, for the
words of a fault, and brings a second way to read one), and the examples as data instead of steps.

`bin/build` leaves the folders of the machine out of the places of panics (`--remap-path-prefix`): the
file is served to everybody, and held the home folder of who built it.

**Size and speed** (2026-12-22). `opt-level = "s"`, in the iPad's build too. `"z"` made the module
7.96 MB instead of 9.37 (2.33 compressed with gzip) and slower, the least of seven runs each: 4,000
events applied 170 ms instead of 132, a flowchart of 4,000 lines read 67 instead of 36, 1,500 SysML
definitions read 298 instead of 169. The app holds the small build, offline too ([Loading it](#loading-it-in-the-web-app-119)).

## What the apps ask besides the log (#115)

`src/navigate.rs`: `drill_down` (what opens when a box is opened from a view, `drillDown`) and
`breadcrumb` (the trail back out); `src/workspace_file.rs`: `read_workspace_file` (a
`.drillgram.json` file's name and entries since the last "cleared", `readWorkspaceFile`), whose
entries `replay` then plays. Through the boundary as `drill_down`, `breadcrumb` and
`read_workspace_file` (`js/index.ts`: `drillDown`, `breadcrumb`, `readWorkspaceFile`), the
names `dg_ask` takes on the iPad. `js/__tests__/navigate.spec.ts` compares them with the model on
every workspace of the corpus: the breadcrumb of each view (25,000), and drill-downs from the
views into their boxes with the breadcrumb of the view opened (37,000: what one gives depends on
the box and the name of the view it starts from, so each such pair once, at most a dozen a
workspace, the first, last and a seeded box of each view; 40 s); and on files written from the
corpus and files that are none. A file with a number beyond a double or a lone surrogate the reference reads; the
core says `unported` (serde_json reads neither).

## What a native editor asks around a change (#105)

`src/deleting.rs`, in the full build: `kind_details` (`kindDetails` of workspace.ts: which details a
box of a kind takes, as the web's form, AddObjectForm.vue, shows them), `deletion_impact` (`deletionImpact`
of usages.ts, the delete itself through `remove_cards`, counted, with `impactText`'s words) and
`impact_text`. `session_event` (`src/session/mod.rs`) gives a session an event of the editor's own,
as DiagramEditor.vue dispatches it (`cardsRemoved` for its Delete), recorded as a tool's change
(`commit`: a person's where the session says so); what the reducer makes nothing of is `{changed:
false}`. `js/__tests__/deleting.spec.ts` compares them with the model: every kind; every view of
every workspace of the corpus with cards picked by seed (the first, the last, some, all, one twice,
one that is not there), with floors on every part of the answer; `impactText` by hand; and
`cardsRemoved` through a session against `applyEvent`, the log's entry and the workspace.

`src/session/landing.rs`: the tools `drag_boxes`, `where_box_lands` and `pull_box` (#105), where a
card a person drags lands and what a pull on its handles makes of it, as the web's editor does
(apps/web `session/landing.ts` and `components/canvas/cardResize.ts`, which DiagramEditor.vue calls for its own drags and resizes): the
engine's snap with the lines and their labels, around the frame of the opened box and the box
around it (J96), the frames of groups and the nearest free place within 100 rings of the grid, as far as the engine
looks: with none there the engine is not asked, and the card stays and the drag is refused with a
sentence; a
pull's sides on the grid and never smaller than the card's text, its SysML too: one rule for the tool
and for a hand (`resizedCard`; `by_hand.rs`'s `landed`, which `session_look`'s `resize` uses as well); the cards nested with it (`cardsAround`) and the lines as they run between the cards asked (`linesAmong`) as the editor gives them. `session.drags.spec.ts` compares them in
families of their own on the corpus's views, framed and nested worlds and their arguments, every
place and answer exactly, the reference's engine the real one.

`src/session/offers.rs` (#119): what "Add existing object" offers on the open view, `session_look`'s
`placeable`, `[{ id, name, kind, where }]`: the boxes of the model the view can take
(`placeableObjects`, on `boxes::placeable_object`, the rule `placeable` checks one box by) and where
each stands (`boxesAround`), "Overview" or "Inside Web Shop › API", the Overview's first. The model
is gone over once, its ids looked up in a map: 2,000 boxes answer in some 10 ms. Full build only.
`js/__tests__/offers.spec.ts` compares it with apps/web's `placeableOffers` (session/offers.ts, which
the editor shows): on the corpus's views drawn by each case's own name (1,277 views on 2026-12-23,
678 offering something, 489 a box from inside another; the floors half of that, `OFFER_COUNTS=<file>`
writes the counts), and by hand.

`src/session/editor.rs` (#105), `session_editor` with `do`: what a native editor asks of a session
beside its canvas and does on it that is no agent's tool. Full build only: the web has these in its
own code, `apps/web/src/session/menus.ts`, `bringMenus.ts`, `boxMenus.ts`, `shapeMenus.ts`, `quickMenu.ts`,
`iconMenu.ts`, `iconImport.ts`, `keyMenu.ts`, `columnMenu.ts`, `boxFormMenu.ts`, `decisionMenu.ts`, `hintMenu.ts`, `modelViews.ts`, `composeCompared.ts`, `lessonShown.ts`, `lessonParts.ts`, `quizShown.ts`, `exportMenu.ts` and `commentsHere.ts`, which its editor shows and
the core is compared with.

- `notations` (`notationMenu`): what "Notation" offers on the open view (J89), in the web's words:
  "Any shapes" or "As around it: …" and C4, then UML's and SysML's in groups, `used` where the
  workspace has any of the language (the web unfolds the group then), each with the item that adds
  a sequence. `picked` is the view's own. `null` on a flow, a sequence and a communication diagram.
  Picking one is the tool `set_view_notation`.
- `steps` (`stepOffers`): the connections "Add step" offers on the open flow (J13), `along`, and
  `elsewhere` the rest, which the web finds only by a word. Adding one is the tool `add_flow_step`.
- `interaction` (`interactionMenu`): what the panel of the open interaction offers for its messages
  and fragments (J107, J112, J115; `read_diagram` has the lifelines, messages and fragments
  themselves). `kinds`: the kinds of message in order, in the panel's words. `operations`: by each
  lifeline's id the operations a message to it can call (`callableOperations`: its class's own, then
  those it inherits; an object's are its class's); where the list is empty the form asks for none.
  `operators`: in order, each with its `help` and what the form `asks` for with it: `operand` (one: a
  guard and its messages), `operands` (more can be added) or `interaction` (a `ref`: its text and, if
  one is picked, one of `interactions`, whose name is then its text). `interactions`: the others some
  view shows, by its name, never the open one. `timed`: the form asks "At" (a timing diagram). `null`
  on a view of no interaction. The tools are `add_message`, `edit_message`, `add_fragment` and so on;
  the words for picking none ("No operation", "A name only") are the form's.
- `sysmlView` (`sysmlViewMenu`): what the form of the open SysML view offers to pick from (J147).
  `metaclasses`: "view" and "view def", the view's own `picked`, with the `problem` where it cannot
  become that one now (`metaclass_problem`, what `create_view` refuses with). `homes`: "The Overview"
  (it has no `id`), then the boxes the view can move into (`can_move`) and the one it is of, by name
  (`locale.rs`, `order`: the web's `localeCompare` for names in Latin letters, near it for others). `null`
  on a view of no SysML data. Saving is `create_view` with `view_id`, `sysml.metaclass` and
  `inside_box_id` (empty: the Overview).
- `examples` (`examplesMenu`, `session/bring_menus.rs`): what the catalogue of examples (J90) says on
  the open view: `entry`, its place in "Import" (label, hint, group), `title`, `says`, `here`: the
  workspace is empty and one fills it (the client opens the Overview first, as the web does), and
  `refused`: why none can come onto the open view, in a person's words (an agent's tool has its
  own). Else the tool `load_example` adds it. The list is `example_rule` (below).
- `gather` `{guest, current, workspaces: [{id, name}]}` (`gatherMenu`): what the dialog of "From other
  workspaces" shows (J99); `null` where it is not offered, off the Overview and to a guest. The client
  gives the open workspace's id and all the user's workspaces in the order it lists them. `workspaces`:
  those to tick, `gathered` where one is a source already; `none`: there is no other, what a landscape
  needs and the button that makes one; `sources`: each by the `name` it had and the one it has `now`;
  `words`: the titles, the buttons, and `unlisted` where the list could not be read. Like all of "Import"
  the web offers both only while the workspace is not locked and no past version is shown.
- `gatherSaid` `{read, unread, later?, broken?}` (`gatherSaid`): what is said of workspaces that gave
  nothing, by their names: `cards`, and `problem` for the field where none was `read`. **A person's
  gather is no tool**: `gather_workspaces` refuses all where one cannot be read, the web brings what
  it could. So a client reads each log with `landscape_of` (under the name it has `now`), gives
  `session_event` `{type: "workspacesGathered", view: "landscape", sources, update?}` where there
  are any, `update: true` for "Update from sources", and then says these words.
- `moveInto` `{box}` (`moveMenu`, `session/box_menus.rs`): what "Move into…" on a card shows for its box
  (J121): `title`, `says`; `top` only where the box stands in one; `places`: every box it may go into, in
  the model's order, each with its `id`, `name`, `kind`, `within` (the names of the boxes around it, the
  outermost first), `says` (what the web lists, searches and reads out: "API, in Ride Platform") and
  `about`, its kind in words; `words` of the search and the list. `null` for a sticky note and a port, whose
  card has no such action; a box the workspace does not have is refused. Picking one is the tool
  `move_box_into` with the place's `id` as `into_box_id`, the top without it. While locked the web does not
  offer it. The model is gone over once, its ids looked up in a map.
- `adds` `{box}` or `{frame: true}` → `{adds: [{key, says, opens}]}` (`cardAdds` and `frameAdds` of apps/web
  `session/boxMenus.ts`; `session/box_menus.rs`): where "Add port" (J109) and "Add constraint" (J113) are offered. Of a `box`
  what its card on the open view has in "More actions", in that order: where UML is in use, on the view or on the box
  (J117), a `port` but on a port, and a `constraint`; neither on a sticky note, nor on a box without a card there. Of the
  `frame` of the opened box a port alone, and none on a sequence, communication or timing diagram, whose frame stands round
  lifelines. None while the session is locked, which it is too while the past is looked at. `opens` is the form a press
  opens, `{new, portOn}` or `{new, constraintOn}`: given to `boxForm` as it is, and to `boxSaved` with the `form`. As
  "Add constraint" opens its form the client shows the notes again where they are hidden. A line has its own in `lineForm`.
- `shapes` `{last?, recent?, here?}` (`shapeMenu`, `session/shape_menus.rs`; its table of shapes
  `shape_table.rs`): what "Add shape" offers on the open view (J53, J76, J89, J117). `libraries`, in order:
  `name`, `about` and `shapes`, each with its `kind`, `label` and `about`, the `icon` of the app's library or
  the outline (`shape`) to show, `technology`, `variants`, `uml`, `pseudostate`, `sysml` and `pin` where it
  starts with them, what its button `says`, and **`add`: what the tool `add_box` takes for it beside a name**.
  `first` is the library shown, `tabs` those with a tab, the rest wait under `words.more`; both hang on the
  view's notation and on what this reader picked, which the client keeps: the `last` library, the `recent`
  ones (three), those since it was opened (`here`). Every shape goes on every diagram.
- `shapesFound` `{query}` (`shapesFound`): `shapes`, what the search finds in every library, in its order,
  each with its `library`; "trait" is Code's "Rust trait".
- `kinds` `{box}` (`kindMenu`): what "Change kind…" offers for a box (J122): `title`, `says`, `groups` (the
  libraries the workspace uses, by name) of `shapes`, each with what the list `says` ("Container (C4)"),
  `now` for what the box is, the `problem` a person is told who picks one it cannot become (the tool's
  refusal is an agent's), and **`to`: what `change_box_kind` takes for it beside the box**. `null` for a
  sticky note and a port.
- `quickMenu` `{recent?, card?}` (apps/web `session/quickMenu.ts`, `session/quick_menu.rs`): what the quick
  menu offers (J34), as `items`, each with its `key` and what it `says`. On the empty canvas: the shapes this
  reader picked last, which the client keeps (`recent`, `{library, label}`, the latest first, each once). The
  first six that a library has are offered, one found by a thing of its language as that ("Rust trait"), the
  plain box before any; one there is no more is passed over and takes no place. On a pick the client keeps
  that shape and, after it, the others the items had. An item's `shape` is
  the library's with its `library` and `add`, what `add_box` takes for it beside a name. Then `existing`,
  `disabled` where the view can take no box of the model (`session_look`'s `placeable`). On a `card`: `open`
  where it opens, `edit`, `icons` (not on a sticky note), `connect` and `delete` (`destructive`). While
  locked: nothing on the canvas, `open` alone on a card. A card that is not on the view has no items; with
  none, no menu opens. It wants the app's icons only where a shape of a library that is not ours was picked.
  `js/__tests__/quickMenu.spec.ts` compares both rings on every view of the scene corpus.
- `shapes`, `shapesFound` and `kinds` make the clouds' libraries of the app's icons (`{name, title, set, licence}`). Where the core
  has not had them it answers `{wants: [{want: "appIcons"}]}`, as a tool does (`kinds` only where an icon is
  on a box): they are given as `appIcons` with any of the editor's questions, once, and kept for every
  session. With 1,729 clouds' icons all shapes are 450 KB in 13 ms (43 KB without), a search 3 to 12 ms, the
  kinds in a workspace of 2,000 boxes 16 ms (2026-12-28). They change with the notation and the picks alone.
- `icons` `{box, text?, set?, iconSets?}` (`iconMenu`, `session/icon_menu.rs`): what the icon picker of a card
  offers for its box (J36, J76, #104). `tabs`, each `{set?, name}`: all, which has no key, the app's own sets,
  then the custom ones by name, `custom:<prefix>`. `set`, the tab shown: the one asked for, all (no `set`) where
  that is a custom set there is no more; a custom one also as `chosen`: `prefix`, what it `says` of its name,
  licence and author, and the `places` it can be taken out of. `count` icons have every word of `text` in their
  title or name; `icons` are the first 72: what the box has, then what starts with the text, else in the order
  given, custom ones last. Each has its `name`, `title`, `set`, `short` (what stands under it: the set's name left
  off where that set is chosen), `said` (name, set and licence), `custom`, `attached`, and **`to`: what
  `set_box_icons` takes as `icons` once it is pressed**, none where the box has it. `more` says how many are not
  shown; `words` are the picker's. `iconSets` are the client's libraries, as it gives them to the tools; the
  workspace's own sets are in it without. The app's icons are wanted and given as above. `null` for a sticky note.
  An agent searches with `search_icons`, which orders and answers otherwise.
  It is asked at every key: 0.3 to 0.6 ms with the app's 6,068 icons, 5 ms with a library of 10,000 beside them,
  3 to 21 KB, however big the workspace, for it opens no view (2026-12-28). Given for the first time, the
  app's icons take 11 to 21 ms.
- `importIcons` `{files?, form?, chosen?}` (`workspaceIconImport`, `session/icon_import.rs`): what "Import icons…"
  says and allows (J183, #104). `files` are the SVG files chosen or one Iconify set, each its `name` and `text`;
  `form` the fields as they stand (`name`, `prefix`, `prefixTyped`, `licence`, `author`), empty without; `chosen`
  where the files were chosen just now: what a set says of itself fills the fields then. `form` in the answer is
  what the fields show, the prefix made of the name until it is typed: the client keeps it, changes what is typed
  in it (`prefixTyped` with the prefix) and asks again. `ready` says what came of the files, `skipped` each left
  out with its `reason`, `licences` those to choose from, `problem` what is wrong once the fields are filled, among
  it what the workspace holds already and what is more than the tool takes. **`take`: what the tool
  `import_icons` takes**, there once the set can come in; `tab` the picker's `set` that shows it then. In `words`
  what stands between backticks is code. The web's dialog puts a set into a library and is told so by
  `iconImport`, which is the same but for `take`, where it goes and what is in the way there.
- `key` (`keyMenu`): what the key asks where the meaning of an entry is written (J92). `about`: what C4 means by
  a kind, by the entry's id (`kind:person`) as `read_diagram`'s `key` has it, which the web's field shows until
  the workspace says it in its own words; `asks` ("What it means") for every entry without. So an entry's field
  shows `about[id] ?? asks`. The same on every view: asked once. The agents' `read_diagram` does not say it.
- `columns` `{columns?}` (`columnsMenu`, `session/column_menu.rs`): what a row of a table's form offers (J56): its
  `keys`, none first, each by its `sign`, and the `types` beside any typed. The same on every view: asked once. With
  the form's rows (`name`, `type`, `key`, a text each, `''` where nothing is said) also `take`: what `add_box` and
  `edit_box` take of them as `columns`, no row without a name, nothing empty. The tools take 100 columns, and 200
  characters in a name and a type, and refuse more in their words; the web's form has no such limit: what a person's
  form holds is saved with `boxSaved`, its rows as they are, and `take` is for a client that calls the tools.
- `columnsPasted` `{text, at, columns}` (`columnsPasted`): text pasted into the name of the row `at`: the `columns`
  then and the row to `focus`, or `null` where the field takes the text itself (one line, or none that is a column). The
  columns are `columnsFromText`'s: a line each, of a CREATE TABLE or a list, in place of the row while it has no name and
  no type, else after it. An agent needs neither: it gives `columns` as they are.
- `boxForm` `{box}` or `{new}` (`boxFormMenu` of apps/web `session/boxFormMenu.ts`; `session/forms/`): what the form of a
  box asks (J127). `new` is what `add` in `shapes` says of the shape picked: `{kind, shape?, technology?, icons?, uml?,
  sysml?}`. Answered: `title`; `form`, what each field says by its id; `fields` in their order, each with its `id`, what it
  is shown `as` (`text`, `lines`, a text over several lines, `markdown`, `check`, `choice`, `columns`, `rows`, a line's `entries`), its `label`,
  and where it has them a `hint` for the empty field, a `title`, the most characters it takes (`max`), its `choices`
  (`{value, label, group?}`), what it `suggests` while a text is typed, the part of the form it waits folded `under`
  ("Style"); `linked` for a box of another workspace (J99): what it `says` and the fields that are `fixed`; `open`, the
  parts that are open at the start, or once a pick makes them appear. The client keeps `form`, writes into it what is
  typed, and where a field `asks: "form"` asks again with the whole `form` and the id that was `changed`: another
  language has other things, a table has columns (its rows are `columns`' and `columnsPasted`'s). `form` can hold what
  no field shows now: a table's rows while another shape is tried. A box in UML (`forms/uml.rs`) has the parts of its
  kind: a classifier (J89) its compartments as `rows`, a line of text each as UML writes a feature, with what one `row`
  is called; one that is empty is there to type into, and is not saved. A row nobody changed keeps what it was made
  from. A pseudostate says which one it is (`uml.kind`, J105), an initial one until another is picked, a port and a part
  their type and multiplicity (J109), a profile whether it is applied (J111), a node of an interaction overview the
  interaction it stands for, by its id (J116). An object (J110) says its class, a text that `suggests` the workspace's
  classes and takes any other, and its slots: it `asks` again once the class is another, and each attribute without a
  slot has a row to fill in then, as when the form opens; the empty ones another class gave are gone. A box in SysML
  (J140, J176; `forms/sysml.rs`) has the parts its kind keeps (`element_has`) and no other, `sysml.type`,
  `sysml.attributes` and so on, its features, constraints and stakeholders `rows` as SysML writes them (`sysml_rows.rs`
  reads a typed one as the model's `parseSysmlFeature` and `parseSysmlConstraint` do). A kind picked in either gives the
  box that kind's outline, a state's vertex keeps its own. `inherited` stands on what a part has from its definition
  (J152, J172): what it `says`, the words of the button that `opens` the `definition`, whose id it is. The client shows
  its fields and takes nothing into them, with that button for "Save"; `boxSaved` refuses it. The stereotypes of the
  workspace's profiles (J111) are `offers` of the field of stereotypes, where their profile is applied and they extend
  the kind: a press puts the offer's `value` into the field, all it says then. Each stereotype the box has asks for the
  values of its tags, a text each under the heading of its `group`; its id is an opaque one, as any text can be in both
  names. An OCL constraint (J113) has its text and no description; while that does not parse the field says the
  `problem`, to stand under it, and is saved all the same. Its title may stay empty: `boxSaved` names it by its OCL
  then, and again when that is changed, until it has a title of its own (`constraint_called`).
- `rowsPasted` `{text, at, rows}` → `{rows, focus}` or `null` (`rowsPasted` of `boxFormMenu.ts`): what lines pasted into the
  row `at` of a compartment make of its `rows`, and the one that gets the cursor: a line each, in place of the row while it
  is empty, else after it. `null` for a single line, which the field takes itself.
- `lineForm` `{line}` (`lineFormMenu` of apps/web `session/lineFormMenu.ts`; `session/forms/lines.rs`): what the form of a
  line asks (J2, J37, J89): `form`, `fields` and `open` as of `boxForm`. An association has its ends among them, a
  multiplicity, a role and whether it is navigable for each (`uml.source.role`); what the line is in UML and SysML is asked
  where the view or a box at an end is it. With the `form` as it stands it is asked again, after a change from elsewhere.
  Every kind of UML and of SysML has its form (`line_parts.rs`). A transition (J105), and a SysML one (J145), is asked for
  its `trigger`, `guard` and `effect` in place of its label and technology, a succession for its `guard` alone; made one,
  the line's label is read as its parts. A flow of an activity has a `guard` too, and whether it is `uml.interrupting`
  (J106), an extend its `uml.extensionPoint` (J104), a link the `uml.association` it is an instance of (J110). A SysML line
  has the parts its kind keeps: `sysml.item`, `sysml.type`, `sysml.sourceChain`, `sysml.targetChain`, `sysml.multiplicity`
  (J143, J147). What a connection or an interface carries is `sysml.flows`, shown as `entries`: a list of things that say
  what the field's `parts` ask, a text each by its id. `row` is what one is called ("Flow 1"), `adds` the button that adds
  one with the `entry` it adds and the part that gets the cursor (`focus`), `removes` the one that takes one away. What
  else an entry says, `from`, is given back with it: a flow that is not changed keeps the text it was read from. Its
  colour, its style, "Add constraint" and "Delete" are no fields: colour, style and "Delete" are events of their own, at
  once. "Add constraint" (#42) is in `adds` (`lineAdds` of `session/boxMenus.ts`), as `adds` of a box has it, with its
  tooltip `about`: where UML is in use at the line, none while locked. What was typed is saved first (`lineSaved`).
- `lineSaved` `{line, form}` → `{events}`: what the form saves, each to give `session_event` in its order: one for the label
  and the technology, one for its ends and parts in UML, one for what it says in SysML, none where nothing was changed.
  **A field that `asks: "save"`, a kind, is saved as
  it is picked**: `{line, form, changed: "uml.kind"}` → that change alone, with the `form`, the `fields` and `open` as they
  are then. What else was typed waits in the `form`, but the ends go with the kind. A kind in the `form` without `changed`
  is not saved.
- `boxSaved` `{box, form}` or `{new, form, at? | middle?}`, the `form` of `boxForm`: `{event}`, as with `details` below, or `{missing}`:
  what is to be said first, by the field (`{name: "Give it a name."}`, of a new box alone). What the form does not hold stays as
  the box has it, and so does what is another workspace's, whatever the form says.
  The form of "Add port" and of "Add constraint" is that of a new box, a port (`{kind: 'box', uml: {metaclass: 'Port'}}`) or
  a constraint (`{kind: 'box', shape: 'stickyNote', uml: {metaclass: 'Constraint'}}`), and is saved with where it goes:
  `{new, form, portOn: box}` gives `portAdded`, `{new, form, constraintOn: {object}}` or `{connection}` gives
  `constraintAdded` (`addPortEvent`, `addConstraintEvent` of `session/boxes.ts`). A constraint wants its OCL first
  (`{missing: {"uml.specification": "Give it its OCL."}}`) and no title. A box or a line that is gone, or that takes none, is
  refused in the words of `add_port` and `add_constraint`. `portOn` and `constraintOn` go to `boxForm` too:
  the title is then asked for, and a constraint's OCL, whatever else the form is made, and a port wants its name even as a note.
- `boxSaved` `{name, details, box}` or `{name, details, kind, at? | middle?}` (`addBoxEvent`, `editBoxEvent` of apps/web
  `session/boxes.ts`; `edit.rs`, which the tools use too): what a person's form of a box saves, the `event` to give
  `session_event`, with the room its card needs and its place. `details` are the form's, tidied as the event is applied.
  A new box may have `icons` among them (J76): for a shape of a cloud's library, whose `add` in `shapes` says
  `{kind, shape: 'icon', icons}`, the form's details with those `icons`, as the web's form does. An edit takes none: a
  box that is there gets its icons by `objectIconsSet`.
  **No limits**: a pasted table of 300 columns is kept, as on the web. **Where a new box goes** is said
  with either form in the diagram's px: `middle`, the point pressed in the quick menu (J34), and the card, as large as its text
  needs, lies with its middle there, on the grid, or in the free place nearest to that; the client works out nothing. `at` is
  the corner itself, kept as it is for a card of the usual size. Without either it has no place:
  `session_look`'s `placeNew` puts it in sight. It measures text: where a run's width is lacking it answers `{needs}` and
  is asked again with the `widths`, as a tool is. The client offers no form while the workspace is locked.
- `boxPlaced` `{box, middle?}` → `{event}` (`placeBoxEvent` of apps/web `session/boxes.ts`; `edit.rs`): what "Add existing
  object" puts on the open view, a `box` of `placeable`, for `session_event`. `middle` is the point the quick menu was
  opened at, in the diagram's px: the card, as large as it is on a view it comes to (a note is square), lies with its middle
  there, on the grid, or in the free place nearest to that. Without it, as from the toolbar, the model gives it its usual
  place. A box the view has or cannot take is `{refused}` in the words of the tool `place_box`.
  `js/__tests__/boxPlaced.spec.ts` compares them.
- `lesson` `{tutorials, workspaces, open?, quiz?, touch?, courses?, widths}` (`lessonShown` of apps/web `session/lessonShown.ts`;
  `session/lesson_panel.rs`): the lesson of the course this workspace is for, as its panel shows it (J118, J119, J159, J166),
  its checks run now; `null` where there is none. Of a lesson that is closed it says `{closed: {key, says, about}}`, the
  button "Resume lesson" (J168; `lessonClosed` of `tutorials/bookmark.ts`), for as long as it is.
  Who may only read has no lesson on the web, open or closed: the client does not ask. `tutorials` as a tool gets them, `workspaces`
  `[{id, name, role?}]`; `{wants: [{want: "courses"}]}` and `{needs}` as elsewhere. It only looks: a lesson nobody opened yet
  is shown as it would open, and a step its checks finish is kept by `lessonPressed` (`check`) and the tools.
  - `where`, `brief` (the folded rail), `passed` (its tick), `folded` (a column is folded to its rail; a sheet under the
    canvas never is), `progress` 0 to 100, `hintsQuiet` (the notation's hints are not
    explained yet: no count of them is shown); with `open.outline` the `outline` in its
    parts, `open` or folded, with what a jump asks first; `step` with its `text` in Markdown (`#show:<name>` lights a control),
    `checks` with their `sign` and `why`, `quiz`, `clues`, `help` and `remember`; `foot`, a question or Back and Next or
    Finish; at the end of the course `end` in the place of `step` and `foot`. Every button has its `key`, and `look`:
    `strong` is the one to press. `short`: on a phone at rest its text may be cut, and `pairAgain` and `remember` wait until
    the sheet is pulled up. `words` is what the
    panel says at every step (`LESSON_WORDS` of `session/lessonShown.ts`): the header's buttons, a phone's handle, the names
    of its parts to a screen reader, a quiz's too. A button of the help that is `off` stays there, dimmed; `lights` names the control of "Show me".
  - `open` is what is open in the panel, which the client keeps while the step is open: `hints` asked for, `gate` (Next or
    Finish pressed with the step not done), `back` (Back at the start of a part), `outline`, `jump` a module, `unfolded` by the
    parts' titles, `ended`, `picking`, `solving`, `lit`, `going`.
  - `quiz` is the draft of its quiz, a value the client keeps and does not read; without it the quiz is as the bookmark keeps
    it. `quizPressed` `{course, step, quiz?, answer?, press, courses?}` → `{quiz}`, the draft after `{choose}`, `{hold}`,
    `{put, card?}` or `{move, by}` (`quizPressed` of apps/web `session/quizShown.ts`); `answer`: the one kept, where there is
    no draft yet.
- `lessonPressed` `{tutorials, workspaces, open?, quiz?, press, at, paired?, made?, courses?, widths}` (`press` of apps/web
  `composables/useLesson.ts` and `session/lessonParts.ts`; `session/lesson/pressed.rs`): what a press in that panel does, at
  the client's time `at`; `null`, and nothing done, where no lesson is open here. The change of the workspace is made, as the
  person's, one undo step.
  A lesson's own changes ("Do it for me", a jump, the faults of a step) do not ask the lock (J66), as on the web.
  - `press`: a button by its `key`, or `outline`, `fold`, `close`, `reopen`, `pairedAgain`, `picking` ("Pick on the canvas"),
    `answer` ("Check answer", of the `quiz` handed in), `{jump: module}`, `{part: title, open}`, `{step: {module, index}}`,
    `{show: name}`, `{pick: box}`. `course` and `home` are none: the one is the catalogue's press, with the button's `course`.
    Two the client asks by itself: `begin` as a workspace is opened, and after a course pressed in the catalogue opens the
    open workspace; `check` 150 ms after the workspace, the open view, the panel beside it or the preview changed.
  - It answers what the client keeps and hands in again: `open`, `quiz` (none: it begins anew) and, where it changed, the whole
    `bookmark`; and what it is to do: `view`, `panel` and `preview` as the tools say them, `perspective: "none"`, `fit`,
    `reveal` (the card to bring into sight), `lights` (the control to light), `closed` (what is said for 8 s, with its button,
    which presses `reopen`).
  - `goes`: the course goes on in another workspace. `{opens, bookmark}`: keep it, open that one, ask `begin` there.
    `{makes: {name, event, failed}}`: make one of that one change, then ask the very same again (the `open` and `quiz` handed
    in before) with its id as `made`; `failed` is said where it could not be made, and `open` of the first answer stands.
- `composeCompared` `{box, text?}` (`composeCompared` of apps/web `session/composeCompared.ts`; `session/compose_panel.rs`):
  the panel "Compare with Docker Compose" of a box (J100). Its `title`; with the `text` of a file the `lists` that have
  something, in their order, or `none`, what is said where nothing differs, or the `problem`, with its line. A line has a
  `key`, what it `says`, its `technology` or what differs in words (`about`), the view a press `shows` with the `card`
  selected (none for a service that is no container yet), and a `fix`: the button "Add" or "Update" in its words and
  the `event` it gives `session_event`, none while the session is locked. The client keeps the text and asks again after every change,
  its own or another's; without a text it is the title alone, and `null` for a box that is gone: the panel goes.
- **"Model views"** (J98, J88; `session/model_views.rs`, apps/web `session/modelViews.ts`), five questions, all but the
  last with their `title`, what they are `about` and, where there is nothing, what is said instead (`none`):
  - `modelViews` `{tags?, decisions?}` (`modelViewsMenu`; whether those panels are open, which the client knows): the
    entries in their order, each with what a press `opens`, a `dialog`, a `panel` (`open`, and `marked` with a dot) or a
    `form`. "Requirements" is there where the workspace uses SysML, "New sequence diagram" where it uses UML and the
    session is not locked (J117), `apart` from the others. `on`: the button stands out, as the lens or a panel says.
  - `modelTree` `{filter?}` (`treeShown`): the boxes as they stand in each other, in a node also what is deployed in it, as a
    line of its own without its parts. Each line has its `key`, its `type` as its card says it, what it `says` and its tooltip
    (`about`). The filter keeps the lines whose name or type has the word, and those that hold one that does.
  - `dependencyMatrix` `{hideEmpty?}` (`matrixShown`): of the box the open view is of, or of the Overview. `columns`, and
    `rows` with their `own` column and the `cells` that are not empty, by the place of their `column`; what a press on one
    lists (`title`, `lines`) is with it.
  - `requirements` (`requirementsShown`): SysML's grid, an owner before what is nested in it (`depth`), with the names of
    what satisfies and verifies each in one text.
  - `boxShownAt` `{box}` (`boxShownAt`): the `view` a box pressed in the tree, the graph or the grid opens on and the `card`
    selected there: the first it stands on as itself, else the inside of the box it is in, though it was never opened. `null` for no box.

  Agents read the same with `read_model_graph` (each box with its `parent`), `read_dependency_matrix`, `read_requirements` and
  `find_usages`; the matrix and the requirements are worked out once for both (`matrix_of`, `requirements_of` in `session/about.rs`).
- `modelGraph` (`graphDrawn` of apps/web `session/modelGraph.ts`; `session/graph_view.rs`): the whole model as a graph
  (J98), the same on every view. `nodes` as `read_model_graph` has them, each with its `type` as its card says it
  ("Container: Go", a plain box "Box"), `width` and `height`; `edges`, each with what it `says` ("Reads from [SQL]", `''`
  for none); `key`: the `kinds` there are and the `edges` with their `label`, `width` and `dashes`; `layout`: what
  `graph_layout` is asked. It measures text as `boxSaved` does (`{needs}`). The key's icons are the kinds' own.
  **`graph_layout`** `{nodes, links, seed}` (`src/force_layout.rs`, full build, no session) then says where they go:
  `places`, the middle of each node in whole px, and `lines`, the ends of each link on the outlines of its boxes
  (`null` for a link to no node), both in the order asked. It is `forceLayout` step by step: the same places as in the
  web app. Its time grows with the square of the nodes: the client asks it off the thread its canvas is on and shows
  that it runs. What stands in focus with its neighbours (every edge either way), zoom and "Fit" are the client's; a
  box opens where `boxShownAt` says.
- `graphFile` `{format, places?}` (`graphFile` of the same `session/modelGraph.ts`, `graphSvg` of `export/graphSvg.ts`;
  `session/graph_file.rs`): the file the graph's dialog saves, `{name, text}`, named after the workspace as the client
  told it (else after the open view, as Markdown is). `svg`: a drawing with its title and its key; `places` says where
  the middle of each box is, `{<id>: {x, y}}`, as `graph_layout` gave it, and a box without a place is left out with
  its lines. `png`: the same drawing under a PNG's name; the client paints it, as the web does. `json`: the nodes and
  edges for a graph database, no places asked. It measures text as `modelGraph` does. The drawing carries no fonts, as
  the web's: a program without Geist draws its texts in its own.
- `linesAsked` (#112, J201; `routeRequestOfView` of apps/web `scene/routes.ts`, `components/canvas/portRoutes.ts`,
  `scene/frameLines.ts`; `session/lay.rs`, `src/lines_laid.rs`, `src/port_routes.rs`, full build): what the layout engine
  is asked to lay the lines of the open view for, as plain data; `null` where there is none to lay. `lines`: the
  `request` (the cards, the halves of ports, the heads of containers, the names of frames; each line with its label's
  size), `keepOff` (the frames whose lines the labels keep off, and per line those that hold both its ends), `drawn`
  (whose each line is, and the ports its ends go back on) and `opened` (the frame of the opened box, which the lines may
  take further). `toFrame`: the lines between that frame and the cards outside. It measures text (`{needs}`). A card
  being dragged is not among what it is asked: the web counts it where it would land (`moved`).
  **`lines_laid`** (full build, no session) takes that answer and lays them, as `layLines` of apps/web
  `lib/lineRouter.ts` and `routeWithClearLabels` do: once for the frame round the cards inside, once more where the lines
  took it further, then those to the frame. `routes` and `frameRoutes`, each `{route, labelAt?}` by its line, are what
  `session_set` takes as `platform`. A line the engine refuses a way for is not among them and runs with one bend;
  `{unported}` beyond the bounds of `layout.rs`. It takes seconds for a large diagram: the client asks it off the thread
  its canvas is on.
  **Not used by the iPad and iPhone app yet**: it gives no routes, so that its lines have one bend at most and run
  behind cards in their way. It is to ask these two at every change that moves a card, a line or a frame, off its main
  thread, drop an answer a newer ask overtook, and set the last one.
  **`lines: true` at `session_open`** (J201, `session/lay.rs`): `export_diagram` as SVG lays the lines itself, for a client
  with neither an engine nor a canvas, the server. The file is the app's own with its lines laid. A diagram has a limit
  by its size, `Asked::rounds` in `src/lines_laid.rs`: the square of the lines times 40 more than the cards and names in
  the way, twice for an opened box, whose lines may be laid twice. Never by a clock: the same diagram gives the same
  file. Beyond it the file has simple lines, and where one round is within it and two are not, the lines of the first;
  the answer's `note` says which and why, as it does where boxes overlap and the engine lays nothing. The search
  itself takes the time, not the second round (it doubles it), by the square of the lines: in wazero on a quiet desktop
  machine 40 cards with 90 lines took 4.7 s where all ran between three of them, 1.6 s far across the diagram,
  and 12 cards with 500 lines more than 20 s a round. The limit keeps the slowest shape measured to about 5 s there.
- `hints` (J87; `hintsMenu` of apps/web `session/hintMenu.ts`, `session/hint_menu.rs`): the panel of the hints, the same
  on every view. `says`, on the button that opens it ("3 hints", "No hints", "Hints off"), and `count`; the `ruleSets`
  the workspace uses, each with its switch, which `says` and is `about`; the `hints` as `check_diagram` finds them,
  each with its `element`, its `view` where it is about a place, what a press does (`go`), `edit` (its form is the
  client's) and `ignore`; `none`, what is said without any. A switch and `ignore` have the `event` to give
  `session_event` (`hintsSwitched`, `hintIgnored`), so no client puts a hint's key together. While the session is
  locked no event is offered, and neither `edit` nor `ignore`; the client locks a session that shows the past, as
  `session_event` itself refuses neither. Without a rule set in use the web shows no button at all.
  **Ignored is for good, as on the web**: nothing lists or counts what was ignored, and only an undo brings a hint back; a box
  or line that is deleted takes its ignored hints along. The web holds a new hint back until its element's form has
  closed and 2 s have passed (`lib/holdHints.ts`, J128): that is the client's. An agent has both as the tools
  `ignore_hint` and `switch_hints` (`session/checks/mod.rs`).
- **Decisions** (J101; `session/decision_menu.rs`, apps/web `session/decisionMenu.ts`), six questions. What
  changes something is there only while the session is not locked; while a past version is shown the client
  leaves it out itself, as with "Import".
  - `decisions` `{about?, status?}` (`decisionsMenu`): the list. `decisions` by number: `number`, `adr`, `title`,
    `status` and what it `says` ("Superseded by ADR-002"); `filters`, every status first; `about`, where one box's
    alone are listed (its badge was pressed), with what lists all again; `none`, what is said where none is
    listed; `add`; `export`, `ready` where there is a decision.
  - `decision` `{number}` (`decisionMenu`): one, opened; `null` where it is gone, and the list is shown again.
    `sections`, each Markdown `text` or `none`; `supersededBy` and `supersedes`, which open that decision; `boxes`,
    each with the `view` it opens (the open one if it stands there, else the first that has it) or `nowhere`, the
    words of an error; `connections`, which open nothing. `statuses`: each can follow any other, but superseded
    only where there is another decision (`can`), and it asks `by` which: picked, "Superseded" changes nothing
    until that one is. `link`: what it is not about yet. The tools: `edit_decision` with the `status` alone,
    `supersede_decision`, `link_decision`, `unlink_decision`, `delete_decision`.
  - `decisionForm` `{day, number?, boxes?, about?}` (`decisionForm`): what stands in the form, its `fields` in order
    and its buttons: of the decision `number`, else of a new one about `boxes` ("Record decision" on a card), else
    those selected in the session, else the one the list is `about`. `day` is today. `null` while locked.
  - `decisionSaved` `{day, written, number?, boxes?}` (`decisionSaved`): the `event` to give `session_event` and the
    decision it then `opens`; `null` while the title is blank. **No tool**: `add_decision` dates a decision today
    and refuses a text too long, a person picks the day and the text is cut off.
  - `decisionBadges` (`decisionBadges`): for each box with decisions the `count` its card's badge has, what it
    `says` and what it is `about`. The display list draws none.
  - `decisionsFile` (`decisionsFile`): "Export as Markdown", its `name` and `text`.
  - With 2,000 boxes, 3,000 lines and 200 decisions the list takes 0.7 ms (18 KB), one opened 7 ms (292 KB, nearly
    all of it `link`), the form 0.1 ms, the badges 0.7 ms, the document 1 ms (2026-12-29, in Node).
- `exports` (`exportMenu`, `session/export_menu.rs`): what "Export" offers on the open view (J5), as the web's File
  menu does. `formats` in order, each its `label`, `hint` and the `file`'s name: PlantUML on a view in a notation
  it is written for, XMI where the workspace uses UML, SysML v2 where it uses SysML, on a flow none of the three.
  `ready`: a card is shown, else there is nothing to export. `lost` is with what says how the lines run: that file
  waits until they are laid, and `lost` is said where another diagram was opened meanwhile. `failed` is said where
  a file could not be made, behind it the writer's words and a full stop, else `again`. The formats are
  `export_diagram`'s, but for `llm`, which is its `markdown`, and `viewer`, which is no agent's. **`session_set`
  takes the workspace's `name`**, which only the client knows: the Markdown is of the whole workspace and named
  after it, the other files after the view. Until it is told, the view's title stands for it.
- `viewerFile` `{at}` (the model's `writeDiagramFile`): the file for the viewer (J80), its `name` and `text`: the
  workspace as it is now, opening on the open view. `at` is when it is written.
- `comments` (`commentsHere`): the open threads of the diagram, each with its pin's `place` (on its
  card, where that is now), and the resolved ones.
- `comment`: a person's comment, `{event, at}`: the web's `CommentEvent` with the author's name (the
  agent's tools write the agent's), its `view` the open one and `card` the id of the box under it.
  Also on a locked workspace, as on the web. Noted for the file as a change is (`session_noted`).
- `restore`: "Restore this version" (J149): what comes after the change viewed (`move_history`'s
  `go_to`) is dropped for good. `{changed: false}` at the last change and while locked. The question
  before it is the client's.

`js/__tests__/editorMenus.spec.ts` compares them on a fifth of the corpus's workspaces, their views
given a notation now and then (4,986 views on 2026-12-26, 657 with a notation taken on, 191 flows
with steps to offer, 73 with some elsewhere), pins on a twentieth, and by hand; `key` for each entry of the keys of
a fifth (4,664 of a kind and 2,691 others on 2026-12-29). The two panels on the
same views with a drawing changed, operations given and a view made a SysML one now and then (196
interactions on 2026-12-27, 94 with operations to call, 32 with another for a `ref`; 377 SysML views,
165 with a view def that waits), the order of the names on awkward ones, and what each offers given to
the tools that take it. `MENU_COUNTS=<file>` writes the counts.

`js/__tests__/decisions.spec.ts` holds the six of the decisions to apps/web's `session/decisionMenu.ts` as JSON
text: on two views each of a fifth of the corpus's workspaces, with up to 14 changes of decisions by seed (3,095
views and 9,603 decisions opened on 2026-12-29), and by hand that the tools and `session_event` take what is
offered. `DECISION_COUNTS=<file>` writes the counts.

`js/__tests__/tableColumns.spec.ts` holds `columns` and `columnsPasted` to apps/web's `session/columnMenu.ts` as JSON
text: 6,000 pastes by seed on 2026-12-29 (8,217 columns, 2,200 with a key), quotes, spaces and capitals as JavaScript
reads them among them; `take` to the columns the model keeps. `COLUMN_COUNTS=<file>` writes the counts.

`js/__tests__/boxFields.spec.ts` holds `boxForm`, and `boxSaved` with a `form`, to apps/web's `session/boxFormMenu.ts` as
JSON text (`webBoxForm.ts` is the web's form without its page): every shape of "Add shape"; a box of every kind of UML and
of SysML that says all its kind can, saved 40 to 240 times with other texts and rows in it and made other kinds of UML,
beside two profiles with stereotypes of one name (5,952 and 4,170 times), 60 times with other rows of SysML (8,190 on
2026-12-30, whole and broken ones); and 900 forms of boxes of the corpus, some made UML or SysML first, and new ones by
seed, typed into and picked in (1,557 and 418 times, 58 of the forms a table's, 114 a class's, 176 of another kind of UML,
30 with tags, 247 of a SysML box), each saved on both sides, and `rowsPasted` by seed; the forms of "Add port" and "Add constraint" on 300 boxes and lines of
the corpus by seed (64 ports, 55 constraints on a box and 24 on a line on 2026-12-30, 103 asked for more first, 16 refused); one opened and saved with nothing
typed changes nothing. `BOX_FIELDS_COUNTS=<file>` writes the counts, `<file>.uml`, `<file>.rows` and `<file>.on` those of the kinds of
UML, of the SysML rows and of the ports and constraints.
`js/__tests__/lineFields.spec.ts` holds `lineForm` and `lineSaved` to `session/lineFormMenu.ts` so (`webLineForm.ts`), as
every kind of UML and of SysML, with all it can say: each made every other kind (3,360 picks), and typed into and saved by
seed (6,934 times on 2026-12-30, 1,340 of them the flows it carries, 335 times one with the text it was read from kept); and
on lines of the corpus by seed, half of them made another kind first (431 forms, typed into 738 times and a kind picked 282
times), each change on both sides. One opened and saved with nothing typed changes nothing. `LINE_FIELDS_COUNTS=<file>`
writes the counts, `<file>.kinds` those of the kinds.
`js/__tests__/boxForm.spec.ts` holds `boxSaved` to apps/web's `session/boxes.ts` as JSON text, on views of the corpus with
forms by seed (406 added, 128 of them where a point was pressed, and 494 edited on 2026-12-30, 552 of them tables, 132 with an icon), and by hand that the form keeps what the
tools refuse. `BOX_FORM_COUNTS=<file>` writes the counts.

`js/__tests__/composeCompared.spec.ts` holds `composeCompared` to apps/web's `session/composeCompared.ts` as JSON text, on
3,000 seeded boxes and files (969 of them wrong, 261 agreeing with the box on 2026-12-30), and presses a fix: 1,017
containers added, 484 updated, the panel compared again after each and after an undo. `COMPOSE_PANEL_COUNTS=<file>` writes the counts.

`js/__tests__/courseCards.spec.ts` holds the catalogue of courses to apps/web's `session/courseCards.ts` as JSON text, on
4,000 seeded sets of bookmarks and workspaces (two courses more, being written, beside the catalogue's), and presses every
course: 5,354 opened where they were left, 869 begun in a workspace that is there, 4,449 made, on 2026-12-30.
It compares `places` on 4,000 sets more, one of a course
that is no more among them (3,243 workspaces of a course, 6,700 of none). `COURSE_CARDS_COUNTS=<file>` writes the counts.

`js/__tests__/tutorials.spec.ts` holds `lesson` to apps/web's `session/lessonShown.ts` and `session/quizShown.ts` as JSON text,
after the calls of its plays and at every step of every course, with this and that open in the panel by seed (5,934 panels on
2026-12-30, 520 of them at the end of the course), and `quizPressed` press by press (2,375). `DRILLGRAM_LESSON_REPORT=<file>`
writes the counts, under `shown` and `walked`. It holds `lessonPressed` to the web's `useLesson` itself: both courses from the
first step to the end and back again, into the workspaces of their parts, and 25 walks of 30 presses by seed on each, after
every press what is open, the draft, the bookmarks, the log, the view, the panel and what is revealed or lit (2,165 presses
on 2026-12-30, 52 of them into another workspace, 33 newly made). `DRILLGRAM_WALKS=150` walks further.

`js/__tests__/hintMenu.spec.ts` holds `hints` to apps/web's `session/hintMenu.ts` as JSON text, on a tenth of the
corpus's workspaces and 1,500 seeded ones of C4, UML, OCL and SysML (24,662 panels on 2026-12-30, 85,524 hints), and
presses what it offers: 3,010 hints ignored, 3,482 switches, each with the workspace after it, the history's sentence, an
undo and a redo as the reference has them. `HINT_MENU_COUNTS=<file>` writes the counts.

`js/__tests__/linesLaid.spec.ts` holds `linesAsked` to apps/web's `scene/routes.ts` and `scene/frameLines.ts` as JSON text:
on the views of a quarter of the corpus's workspaces (3,510 on 2026-12-30), on those of another quarter with cards moved
onto each other and frames around them (3,562), and on 600 interconnection views by seed, parts in parts with ports
(3,477 halves of ports, 249 of them inward, 534 heads). It holds `lines_laid` to the web's laying with the engine's own
module, every route and every label's place: 514 views of a tenth of the corpus, 551 shaken and 112 of parts in parts, 76
of them laid twice. And it holds the SVG of a session opened with `lines` to the web's with its lines laid, to the
letter (759 files, 219 with lines), and the notes. The limit's arithmetic is a Rust test, its times are not tested.
`LINES_LAID_COUNTS=<file>` writes the counts.

`js/__tests__/modelGraph.spec.ts` holds `modelGraph` to apps/web's `session/modelGraph.ts` as JSON text, on every
workspace of the corpus with a deployment and a fifth of the others (2,467 graphs on 2026-12-29), and `graph_layout` to
the model's `forceLayout` and apps/web's `graphEdgeEnds` to the last digit: on 1,004 of those graphs, 150 by seed (links
twice, to themselves and to no node) and one of 160 nodes. `GRAPH_COUNTS=<file>` writes the counts.
And it holds `graphFile` to the web's to the letter, all three formats: on 1,956 workspaces with more said of their boxes
and awkward names, the boxes at whole places or any, over each other, some without one (`GRAPH_FILE_COUNTS=<file>`).

`js/__tests__/modelViews.spec.ts` holds the five of "Model views" to apps/web's `session/modelViews.ts` as JSON text, on up
to four views of each workspace, with a lens, locked or not: every one of the corpus with a deployment and a part of the
others, and 1,500 seeded ones of C4, UML and SysML, most with more said of their boxes and requirements in each other. On
2026-12-30 8,924 menus, 26,743 trees (8,636 filtered to some of their lines), 17,848 matrices with 9,556 cells and 134,413
rows of requirements. `MODEL_VIEWS_COUNTS=<file>` writes the counts.

`js/__tests__/exports.spec.ts` holds `exports` to apps/web's `session/exportMenu.ts` as JSON text: on three views each
of a fifth of the corpus's workspaces, with notations, tags the reader hides and awkward names by seed (3,704
views on 2026-12-29, 271 of them flows). `js/__tests__/exportViewer.spec.ts`
holds `viewerFile` to the model's writer to the letter and reads each back (4,589 files). `EXPORT_COUNTS=<file>` writes the counts.

`js/__tests__/bringMenus.spec.ts` holds `examples`, `gather` and `gatherSaid` to apps/web's `session/bringMenus.ts` in the
same way, as JSON text: on views of the corpus, their boxes and lines given sources by seed, with lists of
workspaces made by seed (some renamed, some gone, the open one among them), and on every mix of what
could not be read. `BRING_COUNTS=<file>` writes the counts.

`js/__tests__/addsOffered.spec.ts` holds `adds`, and that of `lineForm`, to apps/web's `session/boxMenus.ts` as JSON text, on
the cards, the frame and the lines of every view of the scene corpus, some of them locked, in another notation, their boxes
notes, ports or classes by seed (10,714 views on 2026-12-30: a port on 9,687 cards and 1,025 frames, a constraint on
13,073 cards and 4,173 lines), and opens, fills in and saves one of each view's: 5,198, none refused. `ADDS_COUNTS=<file>`
writes the counts.

`js/__tests__/boxMenus.spec.ts` holds `moveInto` to apps/web's `session/boxMenus.ts`, as JSON text too: for
up to six boxes each of a fifth of the corpus's workspaces, most of them nested deeper by seed, with a note
and a port now and then, and by hand that the tool takes every place offered (9,519 boxes on
2026-12-28, 7,848 with places to go to, 971 that do not move). `BOX_MENU_COUNTS=<file>` writes the counts.
It holds `shapes`, `shapesFound` and `kinds` to `session/shapeMenus.ts` so: 1,853 views in notations and with
picks by seed, 412 searches over the app's own icons, 2,948 boxes made of any kind; every shape's `add` gives a
box of its kind, every `to` is taken or refused for the `problem` said. That `add` makes what the web's form
saves is apps/web's `session/__tests__/shapeMenus.spec.ts`. **A shape added to a library of
`canvas/kinds.ts` is a row in `shape_table.rs`.** And `icons` to `session/iconMenu.ts`: 3,001 boxes with icons,
sets in the workspace and in the libraries, a text and a tab by seed, over all the app's icons; and by hand that
`set_box_icons` takes what each says. **A set of the app's icons added to `ICON_SETS` is a row in
`icon_menu.rs` too.**

`js/__tests__/iconImport.spec.ts` holds `importIcons` to `session/iconImport.ts`, as JSON text: 4,000 questions
by seed (files as editors write them and as nobody should, sets, names of files and sets of every kind, fields,
workspaces that hold sets), and by hand that `import_icons` takes what it says under the names it says.
`ICON_IMPORT_COUNTS=<file>` writes the counts.

**The catalogue of examples** (`example_rule`, `src/catalogue.rs`, #105; `core.examples`; no session: Home
shows it too), by `do`:

- `{"do":"catalogue"}` → `{"groups": [{group, examples: [{id, name, about, brief, edition, views, icons,
  says, preview, frame}]}]}`: the sections and examples in the web's order. `views` are names, `icons` six
  ids of the app's library at most, `says` the line of the views and what the picture and the button are
  called. It builds every example, so ask it once.
- `{"do":"preview","workspace"}` → `{preview, frame}`, or `{}` where nothing is on the Overview: the small
  picture of any workspace (J160). `preview` has `width`, `height`, `boxes` `[x, y, width, height]` and
  `lines` `[x, y, x, y]`, the first 60 and 90; `frame` is the part of the plane to show, so that a diagram
  of one card is not blown up. The web draws the boxes with corners of 14 and lines of 1.25 px of the screen.

What it says is held to apps/web's `lib/exampleCatalogue.ts` and `lib/previews.ts` by the same spec, the
picture on the corpus's workspaces with cards moved and sized. A new example is one in `catalogue.ts` of
the model, `examples.rs` and `catalogue.rs`.

## The scene of a view (#116)

`src/scene/` is apps/web's `scene/` (stage 2.4 of #105): what a view shows, worked out from the
workspace and a reader (`scene_of_view`: cards, lines with their routes and labels, tethers, the
boundary, the enclosing system, groups, the key), the lines of a view (`lines_of_view`) and the
outlines of the shapes (`box_shape`). The platform still draws the routes: `SceneInput`
takes them as the reference's `SceneInput` does. A card says which box it shows and a line which
line of the view it draws (`id`), for a client that lets them be touched. A label is measured as the request says: so
wide a character and so high (`labelMeasure`, the scene corpus's 7 and 16), or by the core
(`measure: "core"`, slice 6b): its text in the role `label`, boxed as apps/web's labelSize.ts
boxes it (`label_box`: rounded up, 6 px each side, 22 high). A scene measures a line's label only
where the engine placed it, and the labels of the layouts of sequences, interactions and timing
diagrams. Through the boundary as `scene_of_view`,
`lines_of_view` and `box_shape` (`js/index.ts`: `sceneOfView`, `linesOfView`, `boxShape`).

A flow is drawn with its lines, or as a sequence (J97) by `src/scene/sequence.rs`
(`sequenceOfView`); a sequence diagram (J107) and SysML's sequence view with their fragments,
activations and event occurrences by `src/scene/interaction.rs` (`interactionLayout`,
`sysmlEventMarks`), a timing diagram (J115) by `src/scene/timing.rs` (`timingLayout`); a
communication diagram (J112) needs no layout. Every view is drawn: `SCENE_NOT_PORTED` in
`src/scene/mod.rs` is empty, and `scene.spec.ts` expects exactly its families to be the views it
could not compare. Where the reference throws on an interaction shaped as the model never writes
one, the core says `unported`. It compares the core's scene with the recorded one on every view of
the scene corpus (about 25,800 compared, each family above a floor), then on a seeded sample of
views with what the corpus holds fixed varied: boxes hidden, a perspective, notes hidden, locked,
the engine's routes for lines and frame lines (laid where the cards stand, without a place for the
label, stale ones that no longer join their cards, none; each kind above a floor), icons with
titles, against apps/web's `sceneOfView` live; then on what the corpus never reaches, made by hand:
SysML cases with a subject and without, a UML connector of no kind, a sticky note under a
perspective, a card touching the frame, a flow drawn as a sequence inside a box, fragments five
deep, break and critical, crossing activations, a lifeline whose card is off the view, every kind
of message on a timing diagram with ticks 5 and 50 apart, SysML events declared on nested parts.
`lines.spec.ts` compares `lines_of_view` on every view, with boxes hidden, and on lines made by
hand for a junction's ends.

## The display list (#116, slice 6)

`src/display/` is apps/web's `displayListOf` (`scene/drawing.ts` with `interactionDrawing.ts`,
`timingDrawing.ts` and what they take from `components/canvas/`, `export/key.ts` and
`lib/markdown.ts`): how a scene is drawn, as the SVG export and the iPad draw it. `mod.rs` the
picture whole (bounds, title, the note of what is left off, credits, arrowheads) and its types
(`Item`: one flat struct, each field written only where the reference writes it; `Paint`);
`cards.rs` the cards (a card as any, a code element's class box, UML classifiers and SysML
elements with their compartments, pins, subjects and stick figures, tables, control nodes and
junctions, nodes of an interaction overview, ports, interfaces, a perspective's badge); `lines.rs`
the connectors with their ends, the boundary, groups' frames and the enclosing box; `key.rs`
`keyList` and the key's signs; `parts.rs` a sequence and a timing diagram's own parts; `signs.rs`
the signs of canvas/ (UML and SysML ends, flows carried, lollipops, an assembly's ball and socket,
activity, structure and SysML key parts, a port's arrows); `notation.rs` what UML and SysML write
on a card; `text.rs` `wrap` and `truncate` of scene/text.ts, which are `src/text`'s, between
grapheme clusters (until slice 6b in UTF-16 units, as text.ts was); `markdown.rs` `plainLines`.

Through the boundary as `display_list` (`{workspace, view, input, measure, icons, widths?,
forget?}`, `input` as `scene_of_view`'s; `js/index.ts`: `displayListOf`) and `plain_lines`
(`plainLines`), the names `dg_ask` takes on the iPad. `Measure` is a width by
`crate::text::roles::Role`, the font each of drawing.ts's `FONT` is. A request measures text as
the corpus does (`measure: {perEm}`: a UTF-16 unit `perEm` of its font's size; 0.6 unsaid), or
by the core (`measure: "core"`, slice 6b): every text with the fonts it carries (`src/text`),
its scene's labels too, and the runs no font of its draws as the client measured them, in the
rounds of `text_layout`: where it lacks a width it answers `{needs: [[role, run], …]}`, never a
guess, and the client asks again with `widths` (`[[role, run, px]]`; `forget` drops those kept
first). The widths are kept with those `text_layout` was given (`ask::measured`, one store). A
scene's needs come first: its labels are laid out with their widths before anything is drawn;
until then a run lacking counts as nothing wide in the scene, so that nothing is laid out at an
infinite width, and as infinitely wide in the drawing, so that one round names the runs every
wrap and cut needs. `scene_of_view` takes `measure: "core"`, `widths` and `forget` alike; a
request the core measures takes no `labelMeasure`. `js/index.ts` loops the rounds where it is
given a `ClientMeasure`, and hands back the `{needs}` where not. A display list of a scene the
client already has (no workspace) is not built: no client asks for one yet.

A card's Markdown comes from the core's reader (below), in an export as lines without its marks.

`display.spec.ts`: every view of the scene corpus (about 25,800; boxes, flow and interaction each
above a floor) gives the recorded display list, none unported; then a seeded sample with what the
corpus holds fixed varied as in scene.spec.ts (hidden boxes, a perspective, notes hidden, locked,
the engine's routes) and every view with icons, the reader having most of the icons of its cards,
frames and workspace and one nobody draws, against `displayListOf` live (images and credits above
a floor); then cases made by hand for what the corpus has none of, each first checking the
reference shows it: a table, a SysML case with a subject and an actor, an action's pins, a state's
actions, a send and an accept, SysML control nodes and a junction, flows carried on a connection,
a requirement's compartments, an inline interaction, a perspective's badges and faded cards with
meanings in the key, Markdown in a card, a code element's rules, every pseudostate, every line
colour, style and fill and frames in colours, a use case diagram with required interfaces and
tagged values, icons with credits, names, texts and a label of clusters of many UTF-16 units cut
and broken, SysML's event occurrences on a sequence view (its messages', those its boxes and
nested boxes declare), an inline interaction's message lines, more than it has room for, one cut;
each of them measured by the core too, against the reference fed the core's widths. A card's
lines are compared on 60,000 generated texts too.

## A card's Markdown (#116, #119)

`src/markdown/` reads a card's text as the web does (`textBlocks` of apps/web `lib/markdown.ts`,
markdown-it with its options there): CommonMark, tables, `~~`, addresses found in the text, task
lists; every line break is seen, HTML is text, and `---` is a rule, never the line under a heading.
All that reads a card's text asks it: the lines of an export (`display/markdown.rs`), the text in a
live picture and a card's height (`text/blocks.rs`). It reads every text; there is no "not ported".

`blocks.rs` finds the blocks by their lines, `inline.rs` what is in a text, `links.rs` the addresses
in it (and writes and shows them as a page does, hosts in punycode), `parts.rs` a link's
destination, title and name, `names.rs` a character by its name (`&hearts;`: `names.txt` is
the table of `pulldown-cmark`, which the program does not call: that took its whole reader along).
It is written from CommonMark's rules and from what
the web answers, never from markdown-it's code. Where the web leaves CommonMark, so does the core:

- **Tables**: a row of dashes under a line with a `|` makes one, its columns as many as the head's;
  a cell left out is empty, one too many dropped; `\|` is a `|` also in code. No dash and blank first
  (that is a list), no other sign, and nothing but the end, an empty line or a block ends its rows.
- **Tabs** go to the next fourth column of the line in the text, also inside lists and quotes.
- **HTML** and comments are text; only `<https://…>` and `<a@b.c>` are links.
- **Definitions** (`[name]: address "title"`) may go over lines; names are alike whatever their case,
  and one that is no definition is text.
- **Addresses** are found by the web's own rules: with a scheme, from `//` on, a mailbox alone; hosts
  in any script, in punycode or as numbers in brackets. Written with a host in punycode and the rest
  percent-encoded, shown in the host's own letters.
- Which characters are signs is Unicode 17's to the web, 18's to the core's crate: the 147 that are
  new are named in `mod.rs` (`UNKNOWN`). A new Unicode on either side shows in the spec.

`js/__tests__/markdown.spec.ts` holds the two to each other: 60,000 texts drawn from the pieces of
`markdownTexts.ts` (what a person types, what only looks like Markdown, addresses of every shape),
120,000 of signs in any order (links, marks, blocks, tables, definitions, addresses), 1,500 long
ones, every character of Unicode in seven places where it matters which one it is, and
texts that nest or repeat a mark thousands of times. A text the two read differently is a fault;
nothing is left out of the comparison.

## The picture of a live canvas (#116, #119)

What the web's canvas is painted from: the display list's items, but
in pieces that say what they belong to, and with what only a canvas shows. The reference is
`pictureOfView` (apps/web `scene/picture.ts`), the core's `src/display/picture.rs`. It is
painted by apps/web `components/canvas/painter.ts`, as the
web makes it, and by the core where the editor is on it: the painter asks a `LivePicture`
(`livePicture.ts`), whose two calls are `keep` and `pieces` below, so the core takes the page's place there. Through the boundary as `picture` (`js/index.ts`: `pictureOf`), asked as
`display_list` is, both measures alike. The export's list is made by the same painters
(`Drawing.live` unset) and says none of it.

- **A piece** is what one thing of the view draws: `id`, its own in the picture and the same after
  a change (`card:shop`, `line:c3`), `of` what it is (`PieceOf`: card, port, note, line, frame line,
  tether, frame, enclosing, group, fragment, lifeline, activation, destroyed, event, message,
  timeline, constraint, axis, stateChange), `thing` the id in the workspace, `name` for who does not
  see it, `box` the room it paints, `rect` the thing itself, the `handles`, `faded`, `data` for the
  journeys, and its `items`, in the view's own coordinates. Pieces come from back to front.
- **An item** says its `part` of the piece (title, type, text, label, compartment, figure, icon,
  pin, open, origin, …), a text its `width`, its whole text (`full`) where it is cut, and its
  `links` (from, to, x, width, href).
- **Links** are those the web's reader writes and finds ("A card's Markdown", above).

What a card and a line show on the canvas, and where it is:

| In the picture | Stays an overlay in the page |
|---|---|
| All the export draws: outlines, names, types, texts, compartments, icons, figures, badges, ends, labels | The tools over a card, its "More" menu, the colour picker |
| The coloured icon of a card's kind (`kind_chip`), the magnifier where it opens with how many parts it has (`open_sign`) | The forms: a name, a text, a label being written |
| Where a gathered card is from (`source_line`), an icon nobody has a picture of (`missing_icon`), "No columns yet" (`empty_table`) | The grips to resize, the handle to connect, "make it a box" |
| A card kept as drawn (`kept_as_drawn`), a note as its text alone, the pin of a stuck one | The press on a pin, the count of decisions (J101), the hints' marks (J87), the ring of an agent's change |
| Ink on paper: a filled card's texts in the note's ink in every theme; a container seen through | The dots running along a line, a line's or label's look under the pointer, selected or far out |
| The points where a state changes, a message's open or filled head | The × and menu of a frame, an empty frame's hint, the guides while dragging |
| | The key, the title, what is left off, the overview map |

It looks as the web's canvas did on Vue Flow, also where the export does not; the export stays as it is.
What only the live picture does (`Drawing.live`):

- **A card's Markdown** stands as `.card-text` of main.css has it (`text/blocks.rs`; apps/web
  `scene/cardText.ts` on `scene/textFlow.ts`): bold, slanted, struck and code in their faces,
  headings, lists with bullets, numbers and a task's box, quotes, rules, blocks of code and tables,
  in the look of a card, a classifier or table, a note or a code element. Each run is a text item of
  its own with its width, a link too.
- **Every text stands on its baseline**, never by its `middle`, which each browser and platform puts
  elsewhere. Where in a line that is, is the browsers' rule (`baseline`): what the font reaches over the
  line and under it in whole pixels, the room left over them in whole pixels too. `Item::in_line`
  (`line` of `text` in apps/web `scene/items.ts`) takes the height of the page's line: 18.75 px for a name,
  12.5 for "from …" and a type, 16 for a member. A text without a line known is put 0.355 of its size
  under its middle.
- **A card's name** takes all the lines it needs (`text/name.rs`, `display/names.rs`; apps/web `scene/cardName.ts`),
  where the export has two at most. It breaks where the browsers break a text and where one of its words
  begins (`PIECE` in canvas/nameBreaks.ts: "PerMinute|Tariff", after a hyphen, a dot, a slash, an underscore), a
  break that shows nothing. A word too long for a line stays whole, starts at the left and is cut off at the
  card's edge (a `clip` with `full`); on a code element it breaks anywhere. `leading-tight`: 18.75 px a line.
  A container's (`NameRoom::on`) stays on one line, at the card's top, cut short with "…": what it holds starts under it.
  With nothing over it that line is the magnifier's: the name keeps the middle as long as it is clear of
  the sign and else starts beside it, its icons always (`beside_open`).
  A class's and a table's name goes there only as far as there is room on its right (`nameStart`): it never
  takes a line more for it, so no card is taller and none loses a row; one that wraps stays as it is.
- **A line cut short with "…"** starts at the left end of its room (`Cut::room`), as a browser has it, and
  is not in the middle again. Cut at a blank it keeps that before the "…" where both have room, as the
  browsers do (`shortened`); the export and a name far out do not (`truncate`).
- **A code element** has its badge, the place of its icons (its gap also with none in it) and its name in
  one row; one that is a class too says what it is on top (`CodeRow`, `codeRow`). A logo in it is 18 px
  high and as wide as its picture is, up to 44: the client says how wide a picture is for its height
  (`iconRatios` beside `iconTitles`, for a session in its `platform`; not said: a square). The icon
  library's list has it (`ratio`, `apps/web/tech-icons.vite.ts`), `svgRatio` reads it from an icon the
  user brought.
- **Keywords over the name** of a box in the outline of what it is (`«executionEnvironment»` on a cube)
  take room of their own, so the name stands lower. An instance count stands in the corner, an empty
  table's words take the lines they need, a timing diagram's texts start at the left of their room.
- **A shadow** under a card that is a box (`shadow_under`): one rectangle of black at 3.5 %, as strong on each
  row of pixels as the page's `shadow-xs` but for a hundredth. Under a sticky note (`note_shadow`): seven
  sheets of 2 % in its own outline, each larger than the next, the page's `drop-shadow` likewise; the piece's
  `box` has room for it. **No client draws a shadow of its own**, but for the one under the pointer.
- **A faded card** is at 0.55, the export's at 0.25.
- **A box with a border** is two rectangles (`bordered`): its ground as large as the box, and the line half
  a pixel in. CSS has the ground under the border, which is seen through in the dark; the export has one
  rectangle, whose fill ends in the middle of its line. The outline of a card with a shape is drawn a pixel
  smaller at each side (`within_border`), as the page fits it into what the card's border leaves.
- **What is not ours** has the token `external` for its ground, on every look a card has (`--external` of
  main.css, `muted` but in the dark); the export has `muted`, and nothing on a table.
  The head of such a table is tinted in the muted colour, not in its kind's.
- **A UML node drawn as a card** (`kindless`): an object node, a call of a behaviour and an interaction say their
  type without the sign of a kind; an interaction's frame is in the colour of the text, the export's in the
  border's.
- **An underline** is 1 px thick, one under a link 2 px lower than one under a name: `underline` says that there
  is one, and `links` which it is.
- **A logo** says the `tile` it stands on in a dark theme: white, as large as its box, `pad` px around the
  picture, corners of `r`. In a light theme it is the picture alone.
- **A text too long** for its card is a group with a `clip`, the room it shows in, and `full`, all it
  says. A block of code wider than its card is a `clip` alone, which scrolls in the page.
- **What a card has no room for** is said all the same, a line each: the last row shown (a feature, a column without
  its key, which stands beside it, a message) has itself and all that follow it in `full`, the last name of an Inside list the names left out. Where not
  one row is shown, and for a compartment or a text that begins under the card's end, a group without items and with a
  `clip` of no height has them in `full` (`unseen`): nothing is painted, a screen reader reads it.
- **What is painted over what**: the grounds of groups (`groupFill`, a piece of its own, at the
  canvas's 40 %), lines, cards, tethers, the frames and names of groups, the enclosing box, the frame,
  the diagram's own parts, messages, state changes, lines to the frame, sticky notes and ports. A
  group's frame lies over its cards: it must not catch the pointer.
- **Not in it**: pictures in a text, whose size only the page knows (`unported: "pictures"` on the text's
  group; their title stands instead); lines of Thai, Lao, Khmer and Burmese, which the browsers break
  by a dictionary; the letters of a slanted text no face of the core draws, measured upright.
- **Better than the page, on purpose**: a classifier's, SysML element's or table's text too long for its
  card is cut off at the card's end, where the page lets it run out of it; an actor's figure stands in the
  middle also beside a magnifier.

`cardText.spec.ts` holds the text to the page: `.card-text` with the page's own HTML in Chromium
(`cardProbe.ts`, `textProbe.ts`), every piece in its face, place and width, every ground, bar, rule and
cell, on texts by hand and 1,200 seeded ones. `textFlow.spec.ts` holds the lines: every sign that
starts a class beside one of every class (80,000 pairs and more), 4,000 paragraphs in several fonts, and
the two tables to each other.

`js/__tests__/picture.spec.ts`: every view of the scene corpus, two in three with boxes hidden, a
perspective, a lock, routes and icons varied, each drawn from a stream seeded by the view itself, so
that a new test case of the model moves no other's draws; floors at about half of what ran for each
kind of piece. Then `PICTURE_CASES` (apps/web `scene/__tests__/pictureCases.ts`), for the corpus has
hardly any of what is new, measured by the core too, and 24,000 generated texts of Markdown on
cards of every look, one in four measured by the core. `pictureFaults` holds for every picture whatever it shows: no id twice,
every text with its width and its links inside it, everything painted within its piece's room.

### Kept up by its changes

A painter never asks for the whole picture again (`src/display/kept.rs`, `js/pictures.ts`:
`core.pictures`). The core keeps a picture under a handle, of a workspace given to it, or of a
history, the open log of one or a session it keeps itself. Its answers say numbers as JavaScript
writes them, `40` and not serde_json's `40.0` (`src/display/answer.rs`): most are whole, and there are many.

- **`keep`** draws the view and says what became of the picture since the last time: `gone`, the
  pieces that are no more with the room they took, and `put`, those to be painted anew from back to
  front, each with its room now (`box`), its room before (`was`) and the piece right under it
  (`after`). What is in neither list is painted as it was, where it was. Ids and rooms only. With
  `rooms: true` each of `put` also has its `room` where that is larger than `box`: the box round all it
  paints at any zoom, near and in all twelve steps far out, the halves of a step too, for a client that
  has to know how far a canvas goes before it is drawn there (`far_rooms.rs`; the full build alone, the
  page does not ask it). A piece whose room is another than was said last is put as well, though near it
  is the same: a frame's name grows less once a card stands over it. So who begins to ask of a picture
  kept already is told of all there is with a room. A label counts where it is placed with no `sight` said
  and no line lit; one lit may reach out of the room. What a
  request leaves out stays as given last, `input.rerouted` names only the routes that changed, and a
  history, a log or a session is looked at as it is then. A new handle says everything. An answer
  `{needs}`, `{unported}` or an error leaves the picture as it was.
- **`pieces`** gives the pieces that paint in an `area` (a tile, a view port), or of some `ids`, from
  back to front, at the level of detail of a `zoom`. It says the zooms they are drawn so for
  (`holds`), and a piece says how it is drawn where that is another way than near (`as`): a painter
  asks again where the zoom leaves `holds`, and paints anew what says another `as`. Going in a step
  holds 6 % further than its border, so that a pinch back and forth over one changes nothing; what
  is asked meanwhile is asked at the zoom that is painted (`Painter.drawnAt`). `free` lets go,
  `kept` counts.
- **`hit`** (`hit.rs`) says what a press at a point takes: the piece, which part of it (`title`, `open`, `pin`,
  `link` with its `href`, `label`, `operator`), what a second press there is for (`twice`: `open`, `rename`,
  `write`, `form`) and the innermost frame round the point. What has a ground of its own comes
  first, the topmost of it: a card with what stands out of it, a line's label, a frame or a fragment at its
  name alone, so that a frame lets its cards through. Else the nearest line no further off than
  10 px of the diagram, for a finger 12 px of the screen where that is more. This differs from Vue Flow
  in two things, on purpose: of two lines side by side the nearer one is taken, not the one on top, and a card's edge is
  the card's, also where the line of a frame has its band over it.
- **`held`** (`held.rs`) says what of the picture is otherwise while `cards` of it are in a hand, each with its
  place there, its `size` where it is pulled larger or smaller and where it alone would land (`lands`): `moved`,
  pieces as they are kept so far to the right and down, `gone`, and `put` as `keep` has it, with the `pieces` to paint
  of it in an `area` at a `zoom`. It is said against the picture as it was kept, not against the answer
  before, and what is in no list is painted as it is kept; the picture itself stays as it is until the next `keep`. Laid out
  again are the cards, their lines, the frame of the opened box and the ports on it, the boundary around, the frames
  of groups, tethers and the lines to the frame. What a thing says stays as it was kept, a count or the direction of
  a label too. A line keeps its route, or one given with the request, as long as that joins its two cards
  (where one would land, if that is said), else it runs straight between them. One difference to Vue Flow, on
  purpose: a line whose two ends go the same way goes along with its route (`Step::went_along`), where Vue
  Flow lays it straight until the cards are let go. What a hand on the same cards needs at each step is worked
  out once, at the first (`Grab`).
- **Levels of detail** (`levels.rs`, apps/web `scene/levels.ts`) are a rule of the picture: all of
  it from a zoom of 0.4 on (10 px of small print seen at 4), the `names` below: every run under 15
  px is a bar as wide as the text, with its part and data, but a name, a label and the keywords over
  a name, which are read at every zoom as in the page (J9, J123, J130, J136, J176), and drawn larger
  there. What was drawn elsewhere is no small print of ours: a card kept as drawn and the text of a
  drawing (`data`: `drawn`, `drawn-text`) show as they were drawn, however small that is (J180). Nor are
  the words of a note, a constraint's too (`note-text`, `constraint`): it is nothing but them (J69).
- **Far out** (`Far` in `levels.rs`) names and labels are larger in twelve steps between a zoom of
  0.9 and 0.29, so that at the end of each a name is 12 px of the screen and a label 10, down to a
  zoom of 0.35; a step is held while the zoom is in `holds`. In the nearer half of a step, unless it is a small one, a name whose
  longest word would break at its size is as much smaller as still reads 12 px there (`Far.tight`,
  said in `as` as `<step>+`), so `holds` ends at the half too. A piece of a picture is drawn anew once
  for a step, when it is asked for there (`far_view.rs`), and what was drawn for another step is let
  go of. `far_card.rs` has a card's: its name in up to three lines, its kind as a chip on its corner
  and an edge in that colour, a badge where it has parts, its text and what runs inside it only
  where that has room at a size that is read. A box drawn as a frame round its parts has its name on
  one line, in the room above them; the sign that opens it is no longer beside it but the badge at its
  foot, and it keeps clear of the chip instead, where there is one (`chip_room`). The name of a port outside its box wraps at its spaces
  rather than grow past the room it has near (J179). `far_places.rs` has where the names of frames and the
  labels of lines go, for the whole diagram and not for what is in sight, so that nothing moves
  while the view does: a frame's name as large as it lies on nothing, then each label beside its
  line, clear of cards, names, the labels before it and the line of each frame that does not hold
  both ends of its own (`canvas/labels.rs`), else it waits. A label
  of a line with a slanting piece waits always.
  - `sight` tells `pieces` where the canvas itself has put the view (a fit): at that step labels
    keep to it and off the panels over it, so that none is cut there. In a pan a label at the edge
    is cut as a card is.
  - 200 labels are looked at in one call, some milliseconds of 6,500 lines. `more` says there are
    others and `rest` places the next, with their pieces; until then a line says `soon`, and a
    painter leaves it as it is painted.
  - `light` says which lines are lit (a selected card's, the one pointed at): their labels say all
    they can, larger, and those in their way wait. It gives the pieces that are drawn another way
    for that. The next `keep` has the same lines lit and the same `sight`.
  - A name cut or broken elsewhere may need a width `keep` did not ask for: `pieces`, `rest` and
    `light` take the client's `measure`.
  - `hit` goes by the pieces as they were given last, where that was for the step of its `zoom`: a
    larger name is a larger ground to press. In `held` a label waits on each line laid anew and a
    frame's name keeps the size it has.
  - What a piece is called, its place in the order and its `data` are the same at every zoom: who
    does not see the picture hears nothing of it.
- **What changed** is `changesOf` (`changes.rs`, apps/web `scene/changes.ts`). Of the pieces in both
  pictures the longest run in order stays, so a card brought to the front is one `put`, not all it
  went over.
- **What is not drawn again**: a card or line drawn from the same scene card or connector, with the
  same hand (`Hand`: measure, icons, their titles, the lock), is taken over. The client's widths have
  an edition: one measured otherwise, or all forgotten, is another hand.

Times on 5,000 cards and 6,500 lines (made(5000) of spike D, Node, the best of several, 2026-12-23):

| | before | now |
|---|---|---|
| `pictureOf`, text measured by the core, 12.2 MB of JSON | 833 ms | 200 ms |
| the same with made-up widths | 188 ms | 192 ms |
| `displayListOf`, text measured by the core | 616 ms | 123 ms |
| `keep`, a new picture (1.1 MB) | | 150 ms the first time, then 103 |
| `keep`, nothing changed / one box renamed, its event applied too | | 49 / 59 ms |
| `pieces` of a view port of 1600 × 1000 (88 pieces) | | 1 ms |
| `pieces`, all of them | | 100 ms |
| `pieces` of that view port at another step far out, 104 pieces at 0.65 / 494 at 0.3 | | 8 to 11 / 21 to 25 ms |
| `rest`, 200 labels more / `light`, six lines | | 2 to 4 / 1 ms |
| `hit`, anywhere | | 0.1 ms |
| `held`, one card / ten of them | | 0.1 to 0.3 ms / 0.5 ms |
| `held`, a hundred cards / all 5,000 | | 5 to 12 ms / 35 to 80 ms |
| `held`, the first step of a hand | | 4 to 30 ms more |

`keep` with `rooms` draws each card eighteen times, once, and places the labels of eight steps each time
(2026-12-24, in WebAssembly, busy machine): of 48 cards 20 to 25 ms the first time and 1 to 6 more with a
change, of 1,024 cards 500 to 700 ms and 2 to 30, 200 where each of 1,984 lines has a label. A client that
opens a large diagram asks for them once it has painted it.

The two rows of far out are of the viewer's large diagram, 5,005 cards and 4,940 lines of which every
tenth has a label.

Of the 833 ms, some 640 were shaping text; now measuring costs what made-up widths do. The scene
(cards, frames, lines and their paths) is some 50 ms and what is left of a change; the JSON of a whole
picture is some 100 ms with its parsing, which `keep` and `pieces` save. No routes were given: they
are more to read, not to lay out.

`js/__tests__/kept.spec.ts` walks pictures through the scene corpus, whose cases follow each other
as the states of a workspace, and through `PICTURE_CASES`, with the lens, routes, icons, the lock
and the view changed between: painted before and changed as the core says, a picture is the one the
reference makes anew, order included; what it says is what `changesOf` says; the pieces of a random
part at a random zoom are the reference's, far out at two zooms after each other, with the view put
somewhere, lines lit and the rest of the labels placed between (`liveViewOf` of `scene/picture.ts`).
So it is on 25 views where every line has a label and most have the room for it (`labelField.ts`): the
corpus has few of those.
The Rust tests count: a box renamed draws three pieces again of 23 as of 95, a tile costs what it
shows, a step of the zoom draws again what is seen and once, and a point costs the lines about it.

`js/__tests__/hit.spec.ts` asks at 257,000 points of the scene corpus and 42,000 of `PICTURE_CASES`,
drawn on and about what there is, beside a slow way that asks every piece by the items it paints
(`hitReference.ts`) and takes what a second press on a card is for from the web's own
`components/canvas/pressedTwice.ts`, which the card of the live canvas asks too. Half of the points
are far out, on the pieces as `pieces` gave them for that zoom.

`js/__tests__/held.spec.ts` holds cards on the views of the scene corpus and of `PICTURE_CASES`,
some 23,000 steps: one, several or all, dragged or resized, with routes laid for some lines. The
kept picture painted over by the answer is the one `heldReference.ts` makes slowly, the whole view
laid out with the web's own functions, order included; what is `put` is another piece than before,
an area leaves out what it should, and far out the pieces are drawn as the web's functions draw
them, frames named as the kept picture has them there. The Rust test counts that a step draws the
two lines of the one card held, on 12 systems as on 48, and none where all are held.

## Porting a family of events

- Read the reference in `packages/model` and what `applyEvent` does around it (the `kept…` chain
  after most events). Port it into a module of its own, by the reference's names.
- Write it as JavaScript computes, not as Rust would: `js.rs` holds JavaScript's `trim` (its set
  of spaces), lengths and slices in UTF-16 units, `toLowerCase`, and the like. No regex crate: a
  pattern of the model is written out by hand.
- Return `Cow::Borrowed` exactly where the reference returns the workspace unchanged.
- Parts of the workspace the core does not type (UML, SysML, interactions, …) stay
  `serde_json::Value`, in their order; a family types its part when it is ported.
- Add its kinds to `PORTED` in `src/events.rs` and its events to `familiesOf` in the property
  test, and take them out of `notPorted.json`.
- Where JavaScript compares or adds values of the wrong type by coercion (a move to `{ x: "40" }`),
  answer "not ported", not a guess; where it throws (`null.x`), "odd".

## Build

`bin/build` (`pnpm --filter @drillgram/core build:core`) compiles `pkg/drillgram_small.wasm`,
`pkg/drillgram_canvas.wasm`, `pkg/drillgram_together.wasm` and `pkg/drillgram_core.wasm` ([Four builds](#four-builds)); `bin/build small`
(`build:small`) the first alone, `bin/build server` the full one alone, which is put into
`apps/server/internal/core/module` too, and `bin/build canvas` (`build:canvas`) the first three, which is all a
build of the web app needs: cargo names the files all the same, so one build after another compiles the
crate again, and the larger two take minutes. `bin/build test` runs the Rust tests of the full and the
small one first. Rust as in `mise.toml`. The crossing is the engine's:
text in, text out (`src/crossing.rs`, `src/boundary.rs`, `src/wasm.rs`, `js/crossing.ts`), no generated glue. In the check's image the
core is built in a stage of its own and `DRILLGRAM_CORE_PREBUILT=1` only checks it is there;
the crates' licences come from `DRILLGRAM_CORE_CRATES` ([licences.md](licences.md)). The Apple apps link it in as a static library through `apps/apple/core` ([apple.md](apple.md)).
