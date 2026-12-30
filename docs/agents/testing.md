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
  Every test also fails when the core in Rust and the model beside it in the journeys' builds made
  two histories of the same (`coreAgrees`, [core.md](core.md)).
- The journeys run against the real server with a real PostgreSQL (`e2e/serve`), one server
  for the whole run. So that tests do not see each other, every test is a user of its own
  (`account`), made by the admin and signed in before the test begins, with an empty workspace.
  `test.use({ signedIn: false })` starts signed out; `newAccount()` makes one more user;
  `browserOf(account)` opens one more browser, signed in: another device, or another person.
  Anything a test makes that other tests could see (a user's address) is one of a kind.
- A git host is the fixture `gitHost` (`e2e/support/gitServer.ts`, J199): OpenSSH's server on a port of its
  own of 127.0.0.1, with git and one empty repository behind it, all in a folder of the test's own. Its keys
  are made for the test. `letIn` lets a key in, `clone` is somebody who works with git alone, `changeKey` is a
  host that shows another key. It needs `sshd` and `git`: the check's image has both.
- GitHub and GitLab for the app without a server are `gitHost(context, name)` of `e2e/support/gitHosts.ts` (J200): the
  stand-ins of the unit specs behind Playwright's routes. `hold` keeps a write waiting, to close the page in it.
  `askGit` asks the app's own part for git in the built page, as nothing goes over the network for `/api` there.
  Before the clock is moved on to a sync, `untilNoted` waits for what it is due by: the app notes a change that
  waits, and the end of a sync, a moment after `waitUntilSaved` or the commit, by the page's clock of that moment.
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
  (`e2e/serve-browser`): J62, J71, J200 and the journeys named in `playwright.config.ts`. Wrangler runs
  the Cloudflare worker locally. There the option
  `server` is off: `account` makes nobody and signs nobody in, `newAccount` refuses. A journey
  that needs somebody else skips itself there (`test.skip(!server, …)`). A journey about what
  a workspace keeps belongs on that project's list.
- What that runtime keeps (the relay's sessions, the meeting point's rooms) is in memory (`/dev/shm`), not in
  `.wrangler`: it answers nobody while a write is on its way to the disk, not even for a file of the app.
  With another process writing to the disk 22 of J7's 49 journeys failed, the server silent for up to
  8 s; in memory none, 1.4 s at most (2026-12-23).
- Which device a run is on `device()` says (`support/device.ts`): never ask for a project by its name. A test that moves
  something by the mouse itself waits for `editor.takesHands()` first: the core that does it comes
  after the diagram is drawn. How a card or a line looks (its colour, its font, its dashes, how far it has stepped
  back) is asked of `editor.drawn(…)`: it is painted, and the element with its name shows
  none of it.
- Every page of a journey has its CSS motion switched off (`e2e/fixtures.ts`). A test about motion
  itself (J32) allows it with `editor.holdMotion()`, does the change, and steps to a moment with
  `editor.motionAt(ms)`: every movement stands there, and the test asks what a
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
  `playwright.config.ts`), but in those about it (J62, J72, `pwa-offline`, `pwa-update`),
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

### Parts of the canvas

A journey does not know what the canvas is made of (#119): it names no class of it and asks the page
object for what a person sees. That is how the same journeys held Vue Flow's canvas and the one that
took its place.

- `e2e/support/canvas.ts` is the one place that says what the canvas is made of: a list of its parts
  (`CANVAS`: a card, its shape, a line's path, its label, the empty ground, what "far out" is).
- `editor.zoom()`, `expectFarOut()`, `expectSelected(thing)`, `focusOnCanvas()`, `pathOf(line)`,
  `labelOf(line)`, `shapeOf(card)`, `textOf(card)` and what stands beside them in `editor.ts` answer
  the usual questions. What a selector cannot answer is a method there too, with the
  measure in it (`labelsUnderBadgesAndPanels`).
- What a screen reader is told is heard from before the deed on: `const heard = await editor.listen()`,
  then all that was said since (`heard()`). A look at the live region afterwards finds the last sentence
  only, and none that was said twice.
- A measure that answers with what is wrong ("none is all well": `namesUnder`, `lineLabelClashes`,
  `outOfSight`, `cardsShown`) says so too where it found nothing to look at. A list of nothing is no
  proof: after a change of a selector it would pass without a check. The same
  goes for a loop over `locator.all()`: say first that there are some.
- What a large diagram costs is counted, not timed (`e2e/support/work.ts`, `workOf`): how many elements
  the browser styles anew, how often it paints, what is measured, taken away and made in one go, by
  Chromium's own trace. A limit is a share of all there is, so that it holds on a busy machine. What a
  frame has it do at once is known where a journey says `test.use({ ownFrames: true })`: the test's clock has
  a frame come every 16 ms by a timer, and on a busy machine several came before the browser drew one, their
  work counted as one's (J193).
- `src/lib/__tests__/journeysByMeaning.spec.ts` finds a file of `e2e` that names a part of the canvas
  by its class, and one that finds anything else on the page by a class. An exception would be listed
  there with its reason; there is none.
- What a person reads on a button or a bar is `editor.wordsSeen(thing)`: without what only a screen
  reader is told and what is hidden.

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
  `apps/server`. Each test gets a database of its own. See [server.md](server.md). The check runs them, with `gofmt` and `go vet`, **as its image
  is built** (the stage `server` of `apps/web/e2e/Dockerfile`), here and on GitHub: a red one says so in the build's log, before any other test, and an
  image that is built has them green.
- `pnpm typecheck` type-checks every package (vue-tsc for `apps/web`, tsc for `packages/*`).
- Browser end-to-end tests use Playwright (`apps/web/playwright.config.ts`), with three projects:
  `chromium`, `webkit` and `tablet` (iPad, touch; WebKit too, so without J7's tests of an agent's tools), and `phone` (iPhone, touch) for J65 only. Playwright starts `e2e/serve` itself: it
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
- A failed test of J19 or J191 has `said-first.txt` (who shares) and `said-other-1.txt` (the guest) beside its trace:
  each message sent and heard, and each read of IndexedDB, by the clock (`keepsWhatWasSaid`,
  `e2e/support/said.ts`). Where one waits for an answer: the host did not hear the `read`: the question was
  lost; a read `asked` and not `answered`: IndexedDB; the answer `sent` and not `heard`: it was lost, or came
  before the guest `listens`; `heard`, and nothing sent after it: the guest's page did not open the log.
  Below the messages stands what the browser counted of each connection (`getStats`): more `messagesReceived`
  than are `heard` means that a message arrived and the page was not told.
- A direct way between two browsers can open and then bring nothing. Known (2026-12-30): in a run of J191 under
  the load of the whole check, the host had the guest's `hello`, and the guest's page, alive all the while, took
  no `welcome` in 5 s; one of J19's once waited in the same way. Not known: whether the message was lost on the
  way or in a browser, and why. It did not come again in 20 runs of all of `browser-only` under that load, nor
  in 1,996 of J19 alone. The app goes on through the meeting point after 3 s (`WELCOME_WITHIN` in
  `src/collab/sharing.ts`), so such a journey passes: the console of the guest's page then says "The direct
  connection to the one who shares opened, and no answer came over it within 3 seconds.", by account (J134)
  "The direct connection to somebody in this workspace opened, …". Where a journey of J19, J134
  or J191 hears that, it stays green and says so, so that the cause can still be found: an annotation "silent way" in
  the report, and what every browser had sent and heard until then in `silent-way-1-first.txt` (and
  `-other-1`), which also stand in the run's log, as the files of a green check go with its container. Search the
  log for "A direct way was silent". A journey that makes such a way itself says so first (`silentOnPurpose`). A guest joins with
  `editor.join`, which waits for that way too: the 5 s of a plain `expect` are for a page that is there.
- The viewer (J80) is its own build: Playwright serves it with `e2e/serve-viewer` (port 4175,
  `e2e/support/viewer.ts`) beside the server, and a journey hands it a file through
  `page.route`, as a static host would.
- Looking at a diagram (J192) is played in the viewer and in the editor (`LOOKED_AT` in
  `e2e/support/viewer.ts`). A text on the canvas is an SVG `<text>` in its
  `[data-piece="card:<id>"]`, and in WebKit `toBeInViewport` is not true of it (it cuts what an SVG
  paints at the SVG's own box): compare its box with the screen, as J192 does.
- How long a frame takes is measured by scripts, not by a
  test with a limit in time: [operations](../../context/operations.md), "The viewer".
- `lib/browserServer.ts` is tested on `fake-indexeddb`, a browser's database in memory: two
  servers on one database are two tabs. What a full disk cuts off is tried there at every write a
  request makes (`roomFor` in its spec).
- What a browser keeps goes from any release to any later one, too: `earlierStorage.spec.ts` in
  `apps/web/src/lib/__tests__` opens each shape there has been, and fails on a shape the app writes that is not in
  it. Add the new one there; the ones before stay.
- A browser without room for the site (J62) is `littleRoom` in `e2e/support/storageRoom.ts`, called before
  the app opens. Chromium goes by the room it saw last for half a minute, so a smaller quota set
  later refuses nothing until the room is used up (probe 2026-12-27).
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
  `keys.ts`, `deletion.ts`, `cardResize.ts`, `gesture.ts`) and `cardRoom.ts` (`src/text/card.rs`).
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
