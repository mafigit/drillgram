import { shallowReadonly, shallowRef } from 'vue'
import type { SmallCore } from '@drillgram/core'
import { coreUrl, loadSmallCore } from '@/lib/coreFile'

// The core in Rust (packages/core), its small build, as the app loads it: once for the page, started
// with the app (main.ts) and awaited by what cannot go on without it (`coreThere`). There is no way
// round a core that does not load: the page says so and offers to try again (useCoreCard.ts).

export { CORE_LOG } from './coreFlag'

/** `none`: nobody asked for it yet. */
export type CoreState = 'none' | 'loading' | 'there' | 'failed'
const state = shallowRef<CoreState>('none')
/** How far the core is. */
export const coreState = shallowReadonly(state)

const SAYS = {
  unreachable: 'A part of Drillgram did not load. Check the connection, then try again.',
  gone: 'Drillgram was updated since this page was opened. Try again to load the page anew.',
  broken: 'A part of Drillgram arrived broken. Try again to fetch it anew.',
  unsupported: 'This browser does not run a part of Drillgram (WebAssembly): it is too old, or that is switched off for this site. Change that or take another browser, then try again.',
}

/**
 * A workspace is not open because of the core. Its message is for the person at the page, on a card
 * with "Try again" (useCoreCard.ts); `title` and `text` are what the page says in its place.
 */
export class CoreFailed extends Error {
  /** Another try on this page would end the same: the page has to be loaded anew. */
  readonly needsNewPage: boolean = true
  readonly title: string = 'The workspace did not open'
  readonly text: string = 'Your diagrams are as you left them: a part of the app is missing, not of them.'
}

/** The core did not load. */
export class CoreNotLoaded extends CoreFailed {
  override readonly needsNewPage: boolean

  constructor(
    readonly why: keyof typeof SAYS,
    cause?: unknown,
  ) {
    super(SAYS[why], { cause })
    this.needsNewPage = why === 'gone' || why === 'unsupported'
  }
}

/**
 * The file came broken: from now on it is fetched past what the browser kept of it. What an
 * address holds never changes, so a file kept broken would come back broken at every try, and from
 * the offline copy without a word to the site.
 */
let anew = false
/** The offline copy (the service worker's) the broken file was taken out of: it gets the good one. */
const emptied: Cache[] = []

async function emptyTheCopy(): Promise<void> {
  try {
    for (const name of await caches.keys()) {
      const copy = await caches.open(name)
      if (await copy.delete(coreUrl)) emptied.push(copy)
    }
  } catch {
    // No copies here: an address without https, a private window.
  }
}

async function mendTheCopy(bytes: ArrayBuffer): Promise<void> {
  for (const copy of emptied.splice(0)) await copy.put(coreUrl, new Response(bytes, { headers: { 'Content-Type': 'application/wasm' } })).catch(() => {})
}

/** The file as the browser compiled it. */
let compiled: WebAssembly.Module | undefined

async function load(): Promise<SmallCore> {
  if (typeof WebAssembly === 'undefined') throw new CoreNotLoaded('unsupported')
  let bytes: ArrayBuffer
  try {
    if (anew) await emptyTheCopy()
    // A proxy in front whose sign-in ran out (J138) sends the request on to another site: not
    // followed, for only a page load can sign in again.
    const answer = await fetch(coreUrl, { redirect: 'manual', ...(anew && { cache: 'reload' }) })
    // A static host may give the app's page for a file that went with an update.
    const instead = answer.type === 'opaqueredirect' || (answer.ok && answer.headers.get('Content-Type')?.startsWith('text/html'))
    if (answer.status === 404 || answer.status === 410 || instead) throw new CoreNotLoaded('gone')
    if (!answer.ok) throw new Error(`The site answered with ${answer.status}.`)
    bytes = await answer.arrayBuffer()
  } catch (failure) {
    throw failure instanceof CoreNotLoaded ? failure : new CoreNotLoaded('unreachable', failure)
  }
  try {
    const module = await WebAssembly.compile(bytes)
    const core = await loadSmallCore(module)
    compiled = module
    if (anew) await mendTheCopy(bytes)
    anew = false
    return core
  } catch (failure) {
    // The file is as it should be: the browser refuses it (a content security policy without
    // 'wasm-unsafe-eval').
    if (WebAssembly.validate(bytes)) throw new CoreNotLoaded('unsupported', failure)
    // Broken in what the browser kept, most likely: the site is asked once before anybody hears of it.
    if (anew) throw new CoreNotLoaded('broken', failure)
    anew = true
    return load()
  }
}

/** How long after a load cut off by leaving the page is still there because it stays. */
const STAYS = 5000

/**
 * The page is being left: the browser cuts off what it still loads, WebKit with an error the page
 * lives long enough to hear (J170 on the tablet, reloaded as the core was on its way).
 */
let leaving = false
const left = () => (leaving = true)

/** Nothing is wrong with a core that was cut off as the page was left: a page that stays all the same loads it again. */
async function loadWhileHere(): Promise<SmallCore> {
  for (;;) {
    try {
      return await load()
    } catch (failure) {
      if (!leaving) throw failure
      await new Promise((resolve) => setTimeout(resolve, STAYS))
      leaving = false
    }
  }
}

let loading: Promise<SmallCore> | undefined

/** The core broke, and what it holds is not to be relied on: who asks next gets a new one. */
export function dropCore(): void {
  loading = undefined
  state.value = 'none'
}

/**
 * The core, once it is there: at once when it is, else when it has loaded. Throws `CoreNotLoaded`
 * when it does not load; asked again after that, it loads again.
 */
export function coreThere(): Promise<SmallCore> {
  if (loading) return loading
  addEventListener('beforeunload', left)
  state.value = 'loading'
  loading = loadWhileHere().then(
    (core) => {
      state.value = 'there'
      return core
    },
    (failure: CoreNotLoaded) => {
      loading = undefined
      state.value = 'failed'
      throw failure
    },
  )
  return loading
}

/**
 * What a worker starts a core of its own from: the page's, compiled already, so that nothing is
 * fetched again. Waits and throws as `coreThere` does.
 */
export async function coreModule(): Promise<WebAssembly.Module> {
  await coreThere()
  return compiled!
}

/**
 * Starts loading the core, for whoever needs it later. One that does not come now is nobody's
 * trouble yet: who needs it asks again, and says so.
 */
export function startCore(): void {
  coreThere().catch(() => {})
}
