# Testing: test-driven first

Every change is test-driven. No production code without a failing test that demands it.

1. **Red**: write a test from the issue's acceptance criteria and run it. It must fail for the
   expected reason.
2. **Green**: write the least code that makes it pass.
3. **Refactor**: clean up while all tests stay green.

## Rules

- Work outside-in: user-visible behaviour starts with a failing end-to-end test that drives a
  real browser (draw, edit, drill down, export), then unit tests for the parts underneath.
- Bug fixes start with a test that reproduces the bug.
- A PR that adds behaviour without tests is not done.

## End-to-end and browser tests

- Run headless in CI.
- Leave screenshots, traces and videos behind when they fail.
- Deterministic: no sleeps, no live network, fixed test data.
- MCP tools get end-to-end tests too: a test client calls the server and checks the diagram the
  web app then shows.

## User journeys first

- The journeys are catalogued in [docs/journeys.md](../journeys.md); each has a test file in
  `apps/web/e2e/` (`j<N>-<name>.spec.ts`).
- A feature issue starts with its journey: turn the `test.fixme` into a real test, watch it fail,
  then build the feature. A new journey gets a catalogue entry and a test file together.
- Import `test` and `expect` from `e2e/fixtures.ts`, never from `@playwright/test` directly. The
  fixtures start the clock at a fixed time, turn off animations and transitions, block all network outside
  localhost and collect console errors (`consoleErrors`). Each test gets fresh browser storage.
  Every test also fails when the core in Rust and the model, one beside the other in the
  journeys' builds, made two histories of the same (`coreAgrees`, [core.md](core.md)): the model
  checks what the core shows, or in a build with `VITE_CORE_LOG=0` the core what the model shows.
- The journeys run against the real server with a real PostgreSQL (`e2e/serve`), one server
  for the whole run. So that tests do not see each other, every test is a user of its own
  (`account`), made by the admin and signed in before the test begins, with an empty workspace.
  `test.use({ signedIn: false })` starts signed out; `newAccount()` makes one more user;
  `browserOf(account)` opens one more browser, signed in: another device, or another person.
  Anything a test makes that other tests could see (a user's address) is one of a kind.
- A first visit starts the tour (J63) over the empty workspace. The browser of a test has
  seen it (the fixtures note that in its storage before the app starts);
  `test.use({ tour: true })` is a browser that has not. Below 1024 px the key starts folded
  (J8); the fixtures note in storage that it was left open, so journeys about other things read
  it on the tablet; `test.use({ keyOpened: false })` is a browser that never touched it (J8, J65).
- Working together (J19) is two browsers of one test that connect to each other (WebRTC):
  `browserOf(account)` opens the second one, which without a server is a browser that never
  ran the app; with one, the journey gives it a user of its own (`newAccount()`). The projects
  `chromium` and `browser-only` start Chromium with a flag and a permission for it
  (`PEER_TO_PEER` in `playwright.config.ts`): the check runs without a network, where a machine
  has only its own loopback address. Chromium offers that address only with
  `--allow-loopback-in-peer-connection`, and any address of the machine only to a page that may
  use the microphone; without both no connection is ever tried (found with a probe in the
  check's image, 2026-11-26). WebKit offers none there: its guests join through the meeting
  point after the 3 seconds the app waits for a direct way without a STUN server (8 with
  one), which `editor.join` waits for (2026-12-01). The meeting point is the server (`e2e/serve`, `DRILLGRAM_STUN_URL=none`) or the
  Worker itself in wrangler's local runtime (`e2e/serve-browser`), told to name no STUN
  server. What is said between the browsers is tested without any
  (`src/collab/__tests__/`): rooms, sessions over a connection in memory, frames.
- The relay of an agent (J7) and the meeting point (J19) are the server's and the Worker's,
  which must answer alike: the cases and scenarios in `apps/server/internal/api/testdata/` are
  played by both (Go tests through HTTP and WebSockets; `agentRelay.spec.ts` and
  `roomScenarios.spec.ts` on the Worker's code). A change to one is a case there first.
  So is the log of a workspace, which the server, the browser's database and a folder keep
  alike: `log.json` there, played through HTTP and by `logScenarios.spec.ts` on
  `browserServer.ts` and `folderServer.ts`; and what a user marks on their workspaces for Home
  (J132: opened, starred), `home.json`, played by `homeScenarios.spec.ts`.
- A fourth project, `browser-only`, runs against the app built without a server
  (`e2e/serve-browser`): J62, J71 and the journeys named in `playwright.config.ts`. Wrangler runs
  the Cloudflare worker locally. There the option
  `server` is off: `account` makes nobody and signs nobody in, `newAccount` refuses. A journey
  that needs somebody else skips itself there (`test.skip(!server, …)`). A journey about what
  a workspace keeps belongs on that project's list.
- What that runtime keeps (the relay's sessions, the meeting point's rooms) is in memory (`/dev/shm`), not in
  `.wrangler`: it answers nobody while a write is on its way to the disk, not even for a file of the app.
  With another process writing to the disk 22 of J7's 49 journeys failed, the server silent for up to
  8 s; in memory none, 1.4 s at most (2026-12-23).
- `pnpm test:e2e --project=on-the-model` builds the app with `VITE_CORE_LOG=0` and plays in Chromium the nine journeys
  that reach a workspace's log (named in `playwright.config.ts`; 40 s with the build). There the
  log is the model's in TypeScript, everywhere else the core's ([core.md](core.md)). It needs a
  build of its own, so it is asked for by name and alone; a run of all projects leaves it out, and
  `bin/ci-check` runs it as a part. It is on Vue Flow, and goes with it. A journey about something new that
  the log keeps belongs on its list.
- **The canvas.** Every project plays what ships, the editor on the canvas that paints its diagram itself (#119),
  but `on-the-model`, whose log is not the core's: nothing could be moved there, so it is on Vue Flow.
  `pnpm test:e2e --project=vue-flow` plays on the app built with `VITE_DISPLAY_CANVAS=0`, in Chromium, what a
  hand does with cards, lines, frames, notes and ports (named in `playwright.config.ts`), for the one release
  Vue Flow is still in the source; it wants a build of its own too, so by name and alone.
  `VITE_DISPLAY_CANVAS=0 pnpm test:e2e --project=webkit` plays any other project's journeys on it.
  Which canvas it is the page object knows (`e2e/support/asked.ts`, `support/canvas.ts`): a journey is the same
  one on both; a test of what only one of them does skips itself with the reason (`PAINTED`).
  Every project plays what looks at the viewer on both of the viewer's canvases (`VIEWERS`, `e2e/support/viewer.ts`).
- Which device a run is on `device()` says (`support/device.ts`): never ask for a project by its name. A test that moves
  something by the mouse itself waits for `editor.takesHands()` first: the core that does it comes
  after the diagram is drawn. How a card or a line looks (its colour, its font, its dashes, how far it has stepped
  back) is asked of `editor.drawn(…)`: it is painted, and the element with its name shows
  none of it.
- Every page of a journey has its CSS motion switched off (`e2e/fixtures.ts`). A test about motion
  itself (J32) allows it with `editor.holdMotion()`, does the change, and steps to a moment with
  `editor.motionAt(ms)`: every movement stands there, on both canvases, and the test asks what a
  person sees then (`editor.middleDrawn(card)`, how far a line has stepped back). `motionGoesOn()` lets it
  run to its end. Never wait for a moment by the clock.
- Run `browser-only` with Playwright's default workers. Wrangler's local runtime serves the app
  on about one thread (some 600 requests a second; the Go server of the other projects, 14,000),
  and a test's first visit asks it some 85 files, the service worker's precache among them. At
  the default workers that thread is busy in short bursts only, and the journeys pass on a busy
  machine; with 14 workers on 14 cores the bursts are the same, but the machine has no CPU to
  give it and the browsers, and journeys fail now and then (measured 2026-12-03: 0 of 144 at a
  load of 15, 7 of 144 at 24).
- The app's service worker is blocked in the journeys (`serviceWorkers: 'block'` in
  `playwright.config.ts`), but in those about it (J6, J62, J72, `pwa-offline`, `pwa-update`),
  which say `test.use({ serviceWorkers: 'allow' })`. Its precache of some 60 files took 12 s once
  on a busy machine, and a reload in it waited for the page's own files until the page stayed
  white (J7, #45). The app also starts it only after the page has loaded (`lib/afterFirstLoad.ts`).
- WebKit refuses a request that starts while the page is being left (after `pagehide`) and
  reports it as an error of the page, "Fetch API cannot load … due to access control checks",
  however the app takes the failure; Chromium says nothing (probe 2026-12-11). So the app reads
  nothing once the page is being left (`lib/api.ts`, `PageLeft`): J133 lost to it on CI when the
  workspace menu read the list as the "opened" mark came back, the moment the journey went on.
- WebKit stops the loads of a page being left and reports each as failed. The script in
  `index.html` that loads the page anew when a file of `assets/` fails (J72) took that for a file
  gone with a deploy and loaded the editor again, which stopped the journey's navigation away from
  it: "page.goto … is interrupted by another navigation to" the page's own address (J133 on CI,
  2026-12-20). It now waits while the page is being left; J72 checks both ways.
- A page can hear of a file that failed the page before it. J133 on GitHub (WebKit, 2026-12-24)
  loaded a space's page twice, 0.27 s apart; J191 did the same on the tablet that day, and said
  why: "Importing a module script failed", before the new page had asked for a script at all. The
  page before had been reloaded with a part of the app on its way, and what its code sends to
  `window` goes to the page that has the window by then. The script now leaves alone an event
  that is not of its own page (J72). It says "The page is loaded anew, as a file of the app did not
  come: …" as a warning: look for it in the trace's console before anything else.
- WebKit also says on the console that a connection still being made as the page is left failed:
  the room of the workspace, entered as the page opens (J191 on CI). `consoleErrors`
  (`e2e/fixtures.ts`) takes none of what is cut off in leaving for an error, and all of it while the
  page stays; a new kind of it goes there with a test in `harness.spec.ts`.
- Arrange runs in a worker and may take longer than the 5 s an `expect` waits: the tour's example
  took 5.4 to 6.1 s on a busy machine (J63 on CI, 2026-12-11), J126's 22 boxes 2.5 s in the engine
  alone. After `editor.arrange()`, wait for its end first,
  `expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 })`, then
  expect what it did.
- So do the lines of a large diagram: 240 cards have theirs 1 s after the page opens on two cores
  and 2 s on one, and 3.3 to 6.2 s where the other large journey of J192 has the same core (WebKit,
  2026-12-24; on GitHub it ran past 5 s). Wait for `aria-busy` of the canvas with a limit of 15 s
  where the lines are only needed for what comes after.
- A browser notes a refused request in its console ("401", "409"). A journey that makes the
  server refuse something on purpose takes that note out of `consoleErrors` by its status, and
  nothing else.
- Drive the editor through the page object in `e2e/pages/editor.ts` (`editor` fixture), so tests
  read like the steps a user takes. Add a helper there rather than raw locators in a journey.
  `editor.element(name)` matches the exact name: "Customer" is not "Customer Accounts".
- `consoleErrors` skips the notices listed in `NOT_AN_ERROR` in `fixtures.ts` (today only the
  browser's "ResizeObserver loop" notice). Add to that list only with the reason next to it.
- It also skips WebKit's refusal of a read of the page's own origin that comes after the page's
  `beforeunload` and before the next page has loaded: WebKit refuses every read a page starts
  while it is being left and reports it as an error of the page, however the app takes it. A
  refusal at any other time, or of another origin, is an error (`Harness` in `harness.spec.ts`).
  The same holds for a part of the app (`defineAsyncComponent`, `import()`) whose read the leaving cut
  off: there WebKit names no address, so the file that reports it says whose it is.

### Clock and touch

- The clock starts at `FIXED_TIME` and then runs (`page.clock.install`). Never freeze it with
  `setFixedTime`: Vue skips an event handler when `Date.now()` has not moved on since the handler
  was attached and another Vue listener already saw the event, so a click silently does nothing.
- Where the page counts the time between two inputs, the journey says that time and not the machine:
  stop the clock (`pauseAt` a time still to come), move it on between them (`runFor`; `fastForward`
  for a page that was busy and does late what it put off) and let it run again (`resume`), as
  `doubleTap` in `e2e/pages/editor.ts` does. Sent one after the other, two taps were
  more than half a second apart on a full machine, and the double tap was none in 10 of 80 runs (J8).
- Playwright has no multi-touch API. Pinch and one-finger pan go through `touchGesture` in
  `e2e/pages/editor.ts`, which dispatches plain events carrying `touches`. That proves the canvas
  logic, not a real device: try gestures on a real tablet through the preview.
- Give a drag a moment between its moves (`fingerDrag` pauses 20 ms): moves sent all at once
  reach the page before Vue answers any of them, and hide what goes wrong while a finger moves
  (the touch drag that `@xyflow/vue` 2.0.2 lost after its first move).
- A card or a line held by the mouse within 40 px of the canvas's edge makes the view run on under it, for as
  long as it is held: further the slower the machine is, and red now and then for it. `move`, `hold`,
  `dropOnto`, `connectAs` and the two for SysML refuse to end there and say so. Make room first: a step of the
  zoom, a pan, a shorter way. A small card that was "shown whole" stands that near. A journey about the
  running view takes hold with moves of its own (J194).

### Selectors

1. By role and accessible name (`getByRole('button', { name: 'Undo' })`), then by label or text.
2. `data-testid` only for canvas elements that have no accessible name (for example a connection
   handle or a relationship line).
3. Never by CSS class, DOM structure or position.

### Which canvas

The same journeys are played on whatever canvas shows the diagram (#119), so a journey does not
know which one that is: it names no class of it and asks the page object for what a person sees.

- `e2e/support/canvas.ts` is the one place that says what a canvas is made of: a list of its parts
  (`CanvasParts`: a card, its shape, a line's path, its label, the empty ground, what "far out" is).
  `TODAYS_CANVAS` says which one is there. Another canvas is another list, handed to the page object
  (`new DiagramEditor(page, parts)`), not another journey: J80 and J192 are played on both canvases of
  the viewer (`VIEWERS` in `support/viewer.ts`, each with its `parts`). A part a canvas does not have is
  no selector but a reason (`none('…')`), so that asking for it fails with those words.
- `editor.zoom()`, `expectFarOut()`, `expectSelected(thing)`, `focusOnCanvas()`, `pathOf(line)`,
  `labelOf(line)`, `shapeOf(card)`, `textOf(card)` and what stands beside them in `editor.ts` answer
  the usual questions. What a canvas cannot answer by a selector is a method there too, with the
  measure in it (`labelsUnderBadgesAndPanels`).
- What a screen reader is told is heard from before the deed on: `const heard = await editor.listen()`,
  then all that was said since (`heard()`). A look at the live region afterwards finds the last sentence
  only, and none that was said twice.
- A measure that answers with what is wrong ("none is all well": `namesUnder`, `lineLabelClashes`,
  `outOfSight`, `cardsShown`) says so too where it found nothing to look at. A list of nothing is no
  proof: on another canvas, or after a change of a selector, it would pass without a check. The same
  goes for a loop over `locator.all()`: say first that there are some.
- What a large diagram costs is counted, not timed (`e2e/support/work.ts`, `workOf`): how many elements
  the browser styles anew, how often it paints, what is measured, taken away and made in one go, by
  Chromium's own trace. A limit is a share of all there is, so that it holds on a busy machine.
- `src/lib/__tests__/journeysByMeaning.spec.ts` finds a file of `e2e` that names a part of the canvas
  by its class. Its exceptions are listed there, each with the reason; today one, of J192, which asks
  which canvas of the viewer it is on.

## Tools and commands

- Unit and component tests use Vitest, with `@vue/test-utils` and jsdom for Vue components.
  `apps/web/vitest.config.ts` passes `--no-experimental-webstorage`: Node 25+ has its own
  `localStorage`, which hides jsdom's.
- `mise install` installs Node and pnpm from `mise.toml`; `pnpm install` then installs the
  workspace.
- `pnpm test` runs every package's tests headless, in a single run.
- `pnpm test` (or `pnpm --filter @drillgram/model test`) runs the unit tests. Every `IssueProvider`
  adapter calls `runIssueProviderContract` from `packages/model/src/issues/contract.ts` in its
  spec, with a stub `fetch` and no network.
- Adapters build that stub `fetch` with `createFixtureFetch` from
  `packages/model/src/issues/testing/fixture-fetch.ts`, serving recorded JSON fixtures from
  `packages/model/src/issues/fixtures/<provider>/`. It throws on any unrecorded request.
  An adapter whose tracker has no label colours passes `{ labelColors: false }` to
  `runIssueProviderContract`.
- Fixtures may instead use the `{status, headers, body}` envelope per file (as
  `fixtures/github/*.json` do), served by `fixtureFetch` from the same module with a handler that
  picks the response per request; a request with no matching fixture throws.
- Every `DiagramFormat` calls `runDiagramFormatContract` from
  `packages/model/src/diagram/contract.ts` in its spec: round trips for each supported C4 level and
  `DiagramFormatError` on invalid input. A format lacking a level passes `{ levels: [...] }`.
- The server (`apps/server`) has Go tests that talk to it through HTTP, on a PostgreSQL that
  `bin/with-postgres` starts for the command: `bin/with-postgres go test ./...` from
  `apps/server`. Each test gets a database of its own. See [server.md](server.md).
- `pnpm typecheck` type-checks every package (vue-tsc for `apps/web`, tsc for `packages/*`).
- Browser end-to-end tests use Playwright (`apps/web/playwright.config.ts`), with three projects:
  `chromium`, `webkit` and `tablet` (iPad, touch), and `phone` (iPhone, touch) for J65 only. Playwright starts `e2e/serve` itself: it
  builds the app and the server and runs the server, which gives out the app, on a PostgreSQL
  from `bin/with-postgres`.
- The PWA end-to-end tests (`e2e/pwa-*.spec.ts`) run against the built app, because there is
  no service worker in dev; Playwright's `webServer` already does this. They run
  in Chromium only (service-worker inspection is reliable only there) and wait on
  `editor.waitForServiceWorker()` and locators, never on sleeps.
- `pnpm test:e2e` runs every journey on all projects, headless. `pnpm test:e2e:ui` opens the
  Playwright UI for local debugging. Install the browsers once with
  `pnpm --filter @drillgram/web exec playwright install`.
- On failure, the trace, screenshot and video are kept in `test-results/` and the HTML report in
  `playwright-report/` (both git-ignored). Open a trace with
  `pnpm --filter @drillgram/web exec playwright show-trace <trace.zip>`.
- `bin/ci-check` runs them in a container, and copies what failed out of it to
  `test-results/ci-check/` (in a run of all projects, one folder per project that failed). CI
  keeps the same as the artifact `failed-<part>-<job>` for 14 days. A journey that failed once
  is found by its trace, not by running it again until it fails.
- The viewer (J80) is its own build: Playwright serves it with `e2e/serve-viewer` (port 4175,
  `e2e/support/viewer.ts`) beside the server, and a journey hands it a file through
  `page.route`, as a static host would.
- What is seen in the viewer is played on both of its canvases (`VIEWERS` in `e2e/support/viewer.ts`: J80, and what
  J92, J98, J101, J130 and J135 say of it): the one that paints a view's picture itself, which ships, and Vue Flow's
  (a second viewer on port 4176, for one release more, #119), whichever canvas the run asks for. Looking at a diagram (J192) is played there and
  in the editor (`LOOKED_AT`); what only the painted one
  has, a test asks for under `painted`. There a text is an SVG `<text>` in its
  `[data-piece="card:<id>"]`, and in WebKit `toBeInViewport` is not true of it (it cuts what an SVG
  paints at the SVG's own box): compare its box with the screen, as J192 does.
- How long a frame takes and how the two look beside each other is measured by scripts, not by a
  test with a limit in time: [operations](../../context/operations.md), "The viewer".
- `lib/browserServer.ts` is tested on `fake-indexeddb`, a browser's database in memory: two
  servers on one database are two tabs.
- Code that talks to the server is tested without one where it can be: `lib/workspaceLog.ts`
  is given its server and its storage, and its tests give it fakes that are slow, deaf or busy
  with somebody else (`lib/__tests__/workspaceLog.spec.ts`).
- A rule of `lib/browserServer.ts`, `lib/folderServer.ts`, `lib/homeLists.ts` or `lib/workspaceLog.ts`
  that changes, changes in the core as well (`packages/core/src/keeping/`, `workspace_log.rs`): their
  specs run on both, and the core's side-by-side checks fail on a difference ([core.md](core.md)).
  So does a rule of `collab/` (`packages/core/src/room/`): who is told what, which way, what is taken.
  So does a rule of `components/canvas/` (`packages/core/src/canvas/`: `fit.ts`, `camera.ts`,
  `cardFocus.ts`, `selectionFocus.ts`, `farLabels.ts`, `labelPlaces.ts`, `byPlace.ts`, `barPlace.ts`,
  `labelBoxes.ts`, `formPlace.ts`, `cardPlace.ts`, `clearOfForm.ts`, `floating.ts`, `cameraMarks.ts`,
  `keys.ts`, `deletion.ts`, `cardResize.ts`) and `cardRoom.ts` (`src/text/card.rs`); so do the props of zooming and
  panning `FlowCanvas.vue` gives Vue Flow, and those of a card's handles in `ObjectNode.vue`.
- `bin/ci-check all` is the full check, all that CI runs: the server's tests, unit tests, typecheck
  and every journey, in the official Playwright image built from `apps/web/e2e/Dockerfile`, without
  network. It needs Docker. Before you push, run `bin/ci-check`: only the parts that what changed
  since `origin/main` can turn red, uncommitted and untracked files too. The rules are in
  `deploy/changed-parts/src/parts.ts`, each with its reason: documents, the Apple apps and the
  chart run no tests; the parts of the core the web app does not call (`UNCALLED` there) run the
  unit tests; the rest of the core those and Chromium's journeys; a
  journey that changed runs in every project; the app, the model and any file no rule names run
  everything but WebKit's and the tablet's journeys (`ON_GITHUB` there): the slowest, 30 of the
  check's 49 minutes, they run whole on GitHub alone, on every push. So watch CI after a push: when
  one of them fails, `main` is red and nothing is deployed until it is mended, before anything
  else. For a change that WebKit may take another way (focus, pointers, storage, the page's
  leaving), run `bin/ci-check webkit` before the push. Its own tests hold what the rules say about the core. CI always runs every part, side
  by side; the core's tests (`bin/ci-check core`) are a part of their own there. Keep the image tag in
  the Dockerfile equal to the `@playwright/test` version (pinned exactly) when upgrading. The check
  before a push runs the journeys one project
  after the other, WebKit's (webkit, tablet, phone) with fewer workers: WebKit on Linux is about five times slower a
  step than Chromium, and all projects in one run, or more workers, starved its workers until
  journeys timed out. While working, `bin/ci-check quick` runs the unit tests, typecheck and the
  Chromium journeys (about 2.5 minutes); the full check took 37 minutes on 2026-12-21, 31 of them journeys.
- A journey has 30 s in Chromium and 90 s in the WebKit projects (webkit, tablet, phone), set
  once in `playwright.config.ts`. No journey asks for more time of its own (`test.slow()`): one
  that grows slow is caught in Chromium, and WebKit's time on a CI runner varies too much for
  each journey to guess it (J83 ran out at 31 s once, after 19 to 25 s before; #45).
