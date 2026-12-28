// A part of the app that comes when it is needed (a chunk of its own, `import()`): loaded once, and what is said
// when it does not come. The core in Rust, a file of another kind, has its own way (coreArriving.ts), with these words.

/** What a person at the page is told of a part that did not come. */
export const NOT_LOADED = 'A part of Drillgram did not load. Check the connection, then try again.'
export const UPDATED_SINCE = 'Drillgram was updated since this page was opened. Try again to load the page anew.'

/** A part of the app did not come. Its message is for the person at the page. */
export class PartNotLoaded extends Error {
  /** `needsNewPage`: another try on this page would end the same, as its file went with an update. */
  constructor(
    readonly needsNewPage: boolean,
    cause?: unknown,
  ) {
    super(needsNewPage ? UPDATED_SINCE : NOT_LOADED, { cause })
  }
}

/** How long the site is asked whether it still has this page, in ms: nobody waits longer to hear that a part did not come. */
const ASKED_FOR = 4000

/**
 * Whether the site has another build than this page is of: a file of this one may be gone then. An
 * address keeps its file for ever, so the page's own script names its build.
 */
export async function updatedSince(): Promise<boolean> {
  const own = typeof document === 'undefined' ? undefined : document.querySelector('script[type="module"][src]')?.getAttribute('src')
  if (!own) return false
  try {
    const answer = await fetch(location.href, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(ASKED_FOR) })
    return answer.ok && !(await answer.text()).includes(own)
  } catch {
    return false
  }
}

/** The parts on their way, for the script in index.html: whether they all came, once each has or has not. */
const here = globalThis as { drillgramPart?: Promise<boolean> }

/**
 * What fails on the page while a part is on its way is the part's own to say, if it does not come: else
 * the script in index.html loads the page anew at once (J72), and what was typed is gone.
 */
function saysItself(loading: Promise<unknown>): void {
  const all = Promise.all([here.drillgramPart, loading.then(() => true, () => false)]).then((came) => !came.includes(false))
  here.drillgramPart = all
  void all.then(() => {
    if (here.drillgramPart === all) delete here.drillgramPart
  })
}

/** A part as whoever needs it asks for it: loaded once, and once more when asked again after it did not come (`PartNotLoaded`). */
export function part<Part>(load: () => Promise<Part>): () => Promise<Part> {
  let loading: Promise<Part> | undefined
  return () => {
    if (loading) return loading
    const coming = load()
    saysItself(coming)
    loading = coming.catch(async (failure: unknown) => {
      const gone = await updatedSince()
      loading = undefined
      throw new PartNotLoaded(gone, failure)
    })
    return loading
  }
}

/** Another try: at what was asked for, or with the page loaded anew where its part is gone. */
export function tryAgain(failure: PartNotLoaded, again: () => void): void {
  if (failure.needsNewPage) location.reload()
  else again()
}

/**
 * What asks a worker, its worker made when it is first asked. One that fails (its file did not come,
 * or it threw) answers nothing more: who asks next gets a new one.
 */
export function throughWorker<Asked>(make: () => Worker, ask: (worker: Worker) => Asked): () => Asked {
  let asked: Asked | undefined
  return () => {
    if (asked) return asked
    const worker = make()
    asked = ask(worker)
    worker.addEventListener('error', () => {
      asked = undefined
      worker.terminate()
    })
    return asked
  }
}

/** Why a worker answers no more: its file did not come (an event with no words), or it threw (`threw`, in words). */
export const workerFailure = (event: Event, threw: string): Error => (event instanceof ErrorEvent && event.message ? new Error(threw) : new PartNotLoaded(false, event))
