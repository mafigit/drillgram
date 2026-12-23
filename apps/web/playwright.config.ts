import { defineConfig, devices } from '@playwright/test'
import type { Options } from './e2e/fixtures.ts'
import { asked, ON_THE_CANVAS, PAINTED } from './e2e/support/asked.ts'
import { displayViewerPort, displayViewerURL, viewerPort, viewerURL } from './e2e/support/viewer.ts'

const port = 4173
const baseURL = `http://localhost:${port}`
// The app built to run without a server (J62).
const browserOnlyPort = 4174
const browserOnlyURL = `http://127.0.0.1:${browserOnlyPort}`
/** Journeys that only run in the browser-only build. */
const WITHOUT_A_SERVER = /j(62-without-a-server|71-folder)\.spec\.ts$/
/** A journey's time in WebKit: three times the 30 s of Chromium (see `projects`). */
const WEBKIT_TIMEOUT = 90_000
/**
 * J19: two browsers of this machine connect to each other (WebRTC). The check runs without a
 * network, where a machine has only its own loopback address. Chromium offers that one only
 * when told to, and any address of the machine only to a page that may use the microphone (to
 * others it offers the way to the internet alone, and there is none). WebKit is not told: its
 * browsers find the way through the site instead (src/collab/relay.ts).
 */
const PEER_TO_PEER = {
  launchOptions: { args: ['--allow-loopback-in-peer-connection'] },
  permissions: ['microphone'],
}

/**
 * A run of one project starts only the server that project is tested against: CI runs the
 * projects side by side (bin/ci-check), and each would else build and start both.
 */
const runs = (withoutServer: boolean) => asked.length === 0 || asked.some((name) => (name === 'browser-only') === withoutServer)
/**
 * The project `on-the-model`: the journeys about what a workspace's log keeps, in Chromium, on the app
 * built with VITE_CORE_LOG=0, whose log is the model's in TypeScript and not the core's (#119,
 * docs/agents/core.md). It wants another build than the rest, so it is there only when it is asked for,
 * and alone. The other projects have the build the environment asks for.
 */
const ON_THE_MODEL = 'on-the-model'
const onTheModel = asked.includes(ON_THE_MODEL)
if (onTheModel) {
  if (asked.some((name) => name !== ON_THE_MODEL)) throw new Error(`The project ${ON_THE_MODEL} runs on a build of its own: ask for it alone.`)
  process.env.VITE_CORE_LOG = '0'
}
/** What the editor on the canvas that paints its diagram plays so far (support/asked.ts): the list only grows, until it is all of them. */
const ON_THE_PAINTED = /j(1|2-first|3|4|7|8|11|12|13|14|15|16|17|18|19|20|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40|41|42|43|44|45|46|47|48|49|50|51|52|53|54|55|56|58|59|60|61|63|64|66|67|68|69|70|73|74|75|77|78|79|81|82|83|84|85|86|87|88|89|90|91|92|93|94|95|96|97|98|99|100|101|102|104|105|106|107|108|109|110|111|112|113|114|115|116|117|118|119-lessons|120|121|122|124|125|126|127|128|131|134|139|140|141|142|143|144|145|146|147|148|149|150|151|152|153|154|155|157|158|159|166|168|169|172|174|175|176|178|179|180|181|183|190|192|193|194)-[^/]*\.spec\.ts$/
/**
 * What of these waits, by name, and for what: the names of frames and the labels of lines drawn larger
 * far out (J39, J40, J120, J169; J126 allows a person as much room as a label is wide on the screen), the
 * keywords of SysML and the names of ports drawn larger as the view is zoomed out (J153, J176), the
 * names of cards and the labels of lines on a phone, which shows a diagram far out (J65, J179), a
 * drawing's text far out, a bar there so far (J180); and three look at the viewer, which is not the
 * editor's canvas (J92, J98, J101).
 */
const WAITS = /J39 Far out|J40 Far out|J120 Shown whole (on|beside)|J169 Far out a selected card has one set|J126 Arrange puts each person|J153 A slip in pasted SysML|J176 A SysML keyword reads on the screen|J180 Far out, a drawing|J65 The diagram is in sight when the app opens|J65 Far out|J179 On a phone a long name|J92 The viewer shows|J98 The graph and the tree in the viewer|J101 The viewer shows the decisions/
if (PAINTED) {
  if (asked.some((name) => !ON_THE_CANVAS.includes(name))) throw new Error(`The projects ${ON_THE_CANVAS.join(', ')} run on a build of their own: ask for them alone.`)
  Object.assign(process.env, { VITE_DISPLAY_CANVAS: '1', VITE_CORE_LOG: '1', VITE_CORE_CANVAS: '1' })
}
/** A worker reads this file too, without the command line, and looks for the project it was started for. */
const inWorker = process.env.TEST_WORKER_INDEX !== undefined

// Journey tests: see docs/journeys.md and docs/agents/testing.md.
// Deterministic defaults (fixed clock, no animations, no network outside localhost) live in
// e2e/fixtures.ts. Every test gets a fresh browser context, so storage never leaks between tests.
export default defineConfig<Options>({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  outputDir: '../../test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: '../../playwright-report', open: 'never' }]],
  use: {
    baseURL,
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    // Not the app's service worker, but in the journeys about it (J6, J62, J72, pwa-offline,
    // pwa-update). On a first visit it fetches some 60 files to keep; from the test server
    // (HTTP/1.1, six connections at a time) that took 12 s once, and a reload in it waited for
    // the page's own files until the page stayed white (J7, #45).
    serviceWorkers: 'block',
  },
  // A journey has 30 s in Chromium, where one that grows slow is caught. WebKit (the desktop
  // Safari, the tablet and the phone) is about five times slower a step on Linux, and on a CI
  // runner a journey built by hand took 20 to 52 s there: it has three times as long, the time
  // `test.slow()` gave journeys one by one before (J83 ran out at 31 s with no step stuck, #45).
  projects: [
    { name: 'chromium', testIgnore: WITHOUT_A_SERVER, use: { ...devices['Desktop Chrome'], ...PEER_TO_PEER } },
    { name: 'webkit', testIgnore: WITHOUT_A_SERVER, timeout: WEBKIT_TIMEOUT, use: { ...devices['Desktop Safari'] } },
    { name: 'tablet', testIgnore: WITHOUT_A_SERVER, timeout: WEBKIT_TIMEOUT, use: { ...devices['iPad Pro 11'], hasTouch: true } },
    // A narrow screen and a finger (J65, and lessons on a phone, J119, and J2's steady toolbar): their own journeys only, the others are for wider screens.
    // And J123's line labels of a selected card far out, which a phone shows smallest (#69), and
    // Home's sidebar, which folds to a button there (J132); and a phone's room for the diagram (J156); Home and courses on a phone (J159, J160, J163, J164, J167).
    { name: 'phone', testMatch: /j(65-phone|119-lessons-on-a-tablet-and-a-phone|123-far-boxes-open|2-steady-toolbar|130-far-lines-say|132-home|156-phone-room|158-small-screens-keep-their-room|159-a-course-keeps-your-place|160-home-shows-diagrams|163-home-and-a-lesson-on-a-phone|164-home-for-coming-back|167-a-lesson-on-a-phone-shows-what-it-names|171-a-phone-opens-on-the-people|173-a-phones-controls-in-one-row|177-words-that-say-what-they-do|179-a-map-that-reads)\.spec\.ts$/, timeout: WEBKIT_TIMEOUT, use: { ...devices['iPhone 15'] } },
    // The same app without a server: its own journey, and those of the others that are about
    // what a workspace keeps (the cards, the change log, clearing, several workspaces), and the
    // tour (J63): the site without a server is where most first visits are; Home (J132), whose
    // marks the browser keeps; the core in the offline copy (J189), and one that breaks (J191). And the two parts
    // that need a place of the site's own, the Cloudflare Worker here: an agent's relay (J7) and
    // the meeting point of shared sessions (J19).
    {
      name: 'browser-only',
      testMatch: [WITHOUT_A_SERVER, /j(2-first-diagram|7-agent-changes-the-diagram|4-edit-safely|31-timeline|43-clear-the-workspace|58-workspaces|63-tour|19-work-together|17-comments|64-workspace-file|66-lock|72-opens-after-an-update|90-example-catalogue|99-gathered-landscape|118-tutorial-engine|120-c4-course|132-home|159-a-course-keeps-your-place|161-workspaces-from-home|183-icons-of-your-own|189-the-core-arrives|191-what-the-core-cannot-do)\.spec\.ts$/],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: browserOnlyURL,
        server: false,
        ...PEER_TO_PEER,
      },
    },
    // Undo and the history, comments, the timeline, clearing, two browsers, what an old browser kept,
    // files, landscapes and working together: all that reaches the log (lib/workspaceLog.ts).
    ...(onTheModel || inWorker
      ? [
          {
            name: ON_THE_MODEL,
            testMatch: /j(4-edit-safely|17-comments|31-timeline|43-clear-the-workspace|60-two-browsers|61-bring-the-browsers-diagrams|64-workspace-file|99-gathered-landscape|134-live-by-account)\.spec\.ts$/,
            use: { ...devices['Desktop Chrome'], ...PEER_TO_PEER },
          },
        ]
      : []),
    ...(PAINTED || inWorker
      ? [
          { name: 'canvas', testMatch: ON_THE_PAINTED, grepInvert: WAITS, use: { ...devices['Desktop Chrome'], ...PEER_TO_PEER } },
          { name: 'canvas-webkit', testMatch: ON_THE_PAINTED, grepInvert: WAITS, timeout: WEBKIT_TIMEOUT, use: { ...devices['Desktop Safari'] } },
          { name: 'canvas-tablet', testMatch: ON_THE_PAINTED, grepInvert: WAITS, timeout: WEBKIT_TIMEOUT, use: { ...devices['iPad Pro 11'], hasTouch: true } },
          // Those of `phone` that are about the canvas.
          { name: 'canvas-phone', testMatch: /j(65-phone|156-phone-room|158-small-screens-keep-their-room|171-a-phone-opens-on-the-people|173-a-phones-controls-in-one-row|179-a-map-that-reads)\.spec\.ts$/, grepInvert: WAITS, timeout: WEBKIT_TIMEOUT, use: { ...devices['iPhone 15'] } },
        ]
      : []),
  ],
  // Build once; the server gives out the production bundle and answers the API, on a database
  // of its own, so the tests see what users get. Asked to stop, not killed: its database goes
  // with it.
  webServer: [
    ...(runs(false)
      ? [
          {
            command: `e2e/serve ${port}`,
            url: `${baseURL}/api/health`,
            reuseExistingServer: !process.env.CI,
            timeout: 180_000,
            gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 10_000 },
          },
          // The viewer (J80): files for a static host, after the build above. It has no log, and both of its canvases have the project `chromium`.
          ...(onTheModel || PAINTED
            ? []
            : [
                {
                  command: `e2e/serve-viewer ${viewerPort}`,
                  url: `${viewerURL}/viewer.html`,
                  reuseExistingServer: !process.env.CI,
                  timeout: 180_000,
                },
                // The same on the canvas that paints the display list (#105), off in what ships.
                {
                  command: `e2e/serve-viewer ${displayViewerPort} display`,
                  url: `${displayViewerURL}/viewer.html`,
                  reuseExistingServer: !process.env.CI,
                  timeout: 180_000,
                },
              ]),
        ]
      : []),
    // The Cloudflare build keeps workspaces in the browser and also serves the optional MCP relay.
    // Start after the server above, so the two builds do not run at once.
    ...(runs(true)
      ? [
          {
            command: `e2e/serve-browser ${browserOnlyPort}`,
            url: browserOnlyURL,
            reuseExistingServer: !process.env.CI,
            timeout: 180_000,
            gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 10_000 },
          },
        ]
      : []),
  ],
})
