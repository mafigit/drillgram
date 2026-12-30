import { test as base, expect } from '@playwright/test'
import type { APIRequestContext, BrowserContext, Page } from '@playwright/test'
import { DiagramEditor } from './pages/editor.ts'
import { gitServer } from './support/gitServer.ts'
import type { GitServer } from './support/gitServer.ts'
import { giveFramesBack, keepFrames } from './support/ownFrames.ts'
import { keepWhatWasSaid, noteWhatIsSaid } from './support/said.ts'

/** The admin the server of the tests starts with (e2e/serve). */
export const ADMIN = { email: 'admin@example.org', password: 'the admin of the tests' }

/** Somebody who can sign in. */
export type Account = { email: string; name: string; password: string }

/** One more browser, signed in. */
export type Browser = { page: Page; editor: DiagramEditor; context: BrowserContext }

/** The time every test starts at. */
export const FIXED_TIME = new Date('2026-01-01T09:00:00Z')

/**
 * Browser notices that arrive as errors but are none. Keep this list short and say why.
 * - ResizeObserver loop: the browser put off one size notification to the next frame. The app
 *   measures its panels and bars with one; it happens when a diagram is replaced while it measures.
 */
const NOT_AN_ERROR = ['ResizeObserver loop completed with undelivered notifications']

/** What the page says when it is being left (`beforeunload`): from then on it is on its way out. */
const LEAVING = 'drillgram-tests: the page is being left'

/**
 * WebKit's words for a read it refused. Refused while the page is being left, before the next one
 * is there, it is none of the page's errors: WebKit refuses every read a page starts then, and
 * reports it however the app takes the failure (J133 on CI, the workspace list read again as the
 * test went to another address; the file of a worker, J191). Refused at any other time, or of
 * another origin, it is one.
 */
const REFUSED = /^(?:Fetch API cannot|Cannot) load (\S+) due to access control checks\.$/

/**
 * The app's loader on a style sheet that did not come, of a dialog fetched ahead of time. Cut off as
 * the page is left, WebKit says so while it is still there (J191): none of its errors then, as a
 * read refused is none.
 */
const NO_STYLES = /^(?:Error: )?Unable to preload CSS for (\S+)$/

/**
 * WebKit on a part of the app that was still being fetched as the page was left, as Vue reports it
 * (the minimap: J192 and J80 on CI, the viewer loaded again): it names no address, so the file
 * that says it tells whose it is.
 */
const CUT_OFF = /^(?:NetworkError:\s+A network error occurred\.|TypeError: Importing a module script failed\.)$/

/**
 * WebKit on a connection that was still being made as the page was left: the room of the workspace,
 * entered as the page opens (J191 on CI).
 */
const CONNECTION_CUT = /^WebSocket connection to '(\S+)' failed: WebSocket is closed before the connection is established\.$/

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * How the app says that the core in Rust and the model beside it made two histories of the same
 * (src/lib/modelBeside.ts, #119), or that the core did not load. Every journey fails on one (`coreAgrees`).
 */
const DID_NOT_LOAD = 'The core did not load'
/** The end of what the model beside the core's log says when the core did not make a change (src/lib/modelBeside.ts). */
const DID_NOTHING = 'the core did not'
const CORE_SAYS = ['drillgram core differs:', DID_NOT_LOAD]
/** What the browsers of the test running now said of the core. */
let coreDiffers: string[] = []

const NO_MOTION_CSS = `*, *::before, *::after {
  animation: none !important;
  transition: none !important;
  caret-color: transparent !important;
}`

/** What a project of playwright.config.ts says about itself. */
export type Options = {
  /**
   * Whether the app has a server. Off in the project `browser-only`: there nobody signs in and
   * no user is made, the browser keeps the workspaces itself.
   */
  server: boolean
  /**
   * Whether the browser is one the tour was never shown to (J63). Off: the browser has seen
   * the tour, as if it had been skipped. A first visit starts the tour over the empty
   * workspace, and every other journey is about what comes after it.
   */
  tour: boolean
  /**
   * Whether the key (CanvasKey.vue) was opened in this browser before: it stays open. Below
   * 1024 px it starts folded (J8, J65), and journeys about other things read it on the tablet.
   * Off: the key as a browser that never touched it shows it.
   */
  keyOpened: boolean
  /**
   * Whether the core has to load. Off in the journey that keeps it from loading (J189): there the
   * console says so as well. Another history than the model's fails every test.
   */
  coreLoads: boolean
  /** Whether the core is made to refuse a change that the model takes (J191), which is a difference anywhere else. */
  coreRefuses: boolean
  /** Whether a test that fails, or in which a direct way was silent, keeps what its browsers said to each other (J19, support/said.ts). */
  keepsWhatWasSaid: boolean
  /** Whether a frame on the page is one the browser draws, not one of the test's clock: for what is counted of a frame (support/ownFrames.ts). */
  ownFrames: boolean
}

type Fixtures = Options & {
  /**
   * Whether the test starts signed in, as `account`. On unless a test says
   * `test.use({ signedIn: false })`: the app is of no use to somebody who is not.
   */
  signedIn: boolean
  /** A user of this test alone, made by the admin: every test starts with its own empty workspace. */
  account: Account
  /** Makes one more user. */
  newAccount: (name?: string) => Promise<Account>
  /**
   * Opens one more browser, signed in as the account given: another device, or another person.
   * Without a server nobody signs in: it is a browser that never ran the app.
   */
  browserOf: (account: Account) => Promise<Browser>
  /** A git host of this test alone, on this machine, with one empty repository (J199). */
  gitHost: GitServer
  /** Console errors and uncaught page errors seen during the test. */
  consoleErrors: string[]
  /** Page object for the diagram editor. */
  editor: DiagramEditor
  /** Applied to every test: known start time, no animations, no network outside localhost. */
  deterministic: void
  /** Applied to every test: the core beside the model made every history as the model did. */
  coreAgrees: void
}

/** The browser's note that the tour was seen (src/tour/seen.ts). */
const TOUR_SEEN = ['drillgram.tour', 'seen'] as const
/** The browser's note that the key was left open (CanvasKey.vue). */
const KEY_OPEN = ['drillgram.key', 'open'] as const

/**
 * Known start time, no animations, no network outside localhost: for a browser of a test.
 * `tour`: whether the tour (J63) starts on its first visit. `ownFrames`: the browser's own.
 */
async function makeDeterministic(context: BrowserContext, page: Page, tour = false, keyOpened = true, ownFrames = false): Promise<void> {
  context.on('console', (message) => {
    if (message.type() === 'error' && CORE_SAYS.some((said) => message.text().startsWith(said))) coreDiffers.push(message.text())
  })
  if (!tour) await context.addInitScript(([key, value]) => window.localStorage.setItem(key, value), TOUR_SEEN)
  if (keyOpened) await context.addInitScript(([key, value]) => window.localStorage.getItem(key) ?? window.localStorage.setItem(key, value), KEY_OPEN)
  await context.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url())
    return LOCAL_HOSTS.has(hostname) ? route.fallback() : route.abort('blockedbyclient')
  })
  // The clock starts at a fixed time and then runs. It must not stand still: Vue ignores an
  // event handler when `Date.now()` has not moved on since the handler was attached and
  // another Vue listener has already seen the event, so clicks would silently do nothing.
  // On the context, as the clock's own scripts are: WebKit runs all of the context's before the page's.
  if (ownFrames) await context.addInitScript(keepFrames)
  await page.clock.install({ time: FIXED_TIME })
  if (ownFrames) await context.addInitScript(giveFramesBack)
  await context.addInitScript((css) => {
    const add = () => {
      const style = document.createElement('style')
      style.dataset.noMotion = ''
      style.textContent = css
      document.head.append(style)
    }
    if (document.head) add()
    else document.addEventListener('DOMContentLoaded', add)
  }, NO_MOTION_CSS)
}

/** Signs a browser in through the API: its cookie is the browser's from then on. */
async function signIn(request: APIRequestContext, account: { email: string; password: string }): Promise<void> {
  const answer = await request.post('/api/auth/login', { data: { email: account.email, password: account.password } })
  if (!answer.ok()) throw new Error(`Sign-in of ${account.email} failed: ${answer.status()} ${await answer.text()}`)
}

let made = 0

export const test = base.extend<Fixtures>({
  deterministic: [
    async ({ context, page, tour, keyOpened, keepsWhatWasSaid, ownFrames }, use, testInfo) => {
      if (keepsWhatWasSaid) await noteWhatIsSaid(context, 'first', testInfo)
      await makeDeterministic(context, page, tour, keyOpened, ownFrames)
      await use()
      if (keepsWhatWasSaid) await keepWhatWasSaid(context, 'first', testInfo)
    },
    { auto: true },
  ],

  coreAgrees: [
    async ({ coreLoads, coreRefuses }, use) => {
      coreDiffers = []
      await use()
      expect(coreDiffers.filter((said) => (coreLoads || !said.startsWith(DID_NOT_LOAD)) && !(coreRefuses && said.endsWith(DID_NOTHING))), 'the core beside the model made another history').toEqual([])
    },
    { auto: true },
  ],

  signedIn: [true, { option: true }],
  server: [true, { option: true }],
  tour: [false, { option: true }],
  keyOpened: [true, { option: true }],
  coreLoads: [true, { option: true }],
  coreRefuses: [false, { option: true }],
  keepsWhatWasSaid: [false, { option: true }],
  ownFrames: [false, { option: true }],

  newAccount: async ({ playwright, baseURL, server }, use, testInfo) => {
    if (!server) {
      await use(() => Promise.reject(new Error('This project has no server: there is nobody to make.')))
      return
    }
    // The admin, with cookies of its own: not the test's browser.
    const admin = await playwright.request.newContext({ baseURL })
    await signIn(admin, ADMIN)
    await use(async (name = 'Test User') => {
      // One of a kind on a server that every test of the run shares.
      const email = `user-${testInfo.workerIndex}-${Date.now()}-${++made}@example.org`
      const account = { email, name, password: 'a password of the tests' }
      const answer = await admin.post('/api/users', { data: account })
      if (!answer.ok()) throw new Error(`Could not make ${email}: ${answer.status()} ${await answer.text()}`)
      return account
    })
    await admin.dispose()
  },

  account: [
    async ({ newAccount, context, signedIn, server }, use) => {
      // Without a server the browser is the user: nobody to make, nothing to sign in to.
      if (!server) return use({ email: '', name: 'This browser', password: '' })
      const account = await newAccount()
      if (signedIn) await signIn(context.request, account)
      await use(account)
    },
    { auto: true },
  ],

  browserOf: async ({ browser, server, permissions, keepsWhatWasSaid }, use, testInfo) => {
    const opened: BrowserContext[] = []
    await use(async (account) => {
      // With what the project allows its browsers (playwright.config.ts).
      const context = await browser.newContext({ permissions })
      opened.push(context)
      if (keepsWhatWasSaid) await noteWhatIsSaid(context, `other-${opened.length}`, testInfo)
      const page = await context.newPage()
      await makeDeterministic(context, page)
      if (server) await signIn(context.request, account)
      return { page, editor: new DiagramEditor(page), context }
    })
    for (const [at, context] of opened.entries()) {
      if (keepsWhatWasSaid) await keepWhatWasSaid(context, `other-${at + 1}`, testInfo)
      await context.close()
    }
  },

  gitHost: async ({}, use) => {
    const host = await gitServer()
    await use(host)
    await host.close()
  },

  consoleErrors: async ({ page }, use) => {
    const errors: string[] = []
    let leaving = false
    const collect = (text: string) => {
      if (!NOT_AN_ERROR.some((notice) => text.includes(notice))) errors.push(text)
    }
    /** Whether the words, their first line, are of something of our own cut off as the page was left; `from`: the file they were said in, where they name none. */
    const leftBehind = (words: RegExp, said = '', from = '') => {
      const found = words.exec(said.split('\n')[0]!)
      // A connection's address is of the page's origin but for its scheme.
      const read = (found?.[1] ?? from).replace(/^ws/, 'http')
      return leaving && found !== null && URL.canParse(read) && new URL(read).origin === new URL(page.url()).origin
    }
    await page.addInitScript((leavingNow) => addEventListener('beforeunload', () => console.debug(leavingNow)), LEAVING)
    // The next page is there: a step in the history of the one being left is none.
    page.on('domcontentloaded', () => (leaving = false))
    page.on('console', (message) => {
      if (message.type() === 'debug' && message.text() === LEAVING) leaving = true
      if (message.type() !== 'error') return
      const cutOff = [NO_STYLES, CONNECTION_CUT].some((words) => leftBehind(words, message.text())) || leftBehind(CUT_OFF, message.text(), message.location().url)
      if (!cutOff) collect(message.text())
    })
    page.on('pageerror', (error) => {
      // Playwright cuts WebKit's words at the colon of the address: the stack holds them whole.
      if (!leftBehind(REFUSED, error.stack)) collect(error.message)
    })
    await use(errors)
  },

  editor: async ({ page }, use) => {
    await use(new DiagramEditor(page))
  },
})

export { expect }
