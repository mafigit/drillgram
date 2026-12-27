import { CoreFailed, coreState, coreThere, dropCore } from './core'
import { ChangeRefused, CoreBroken, CoreLog, LogUnreadable } from '@/lib/coreFile'
import { TOO_LARGE } from './largeChange'
import { onCanvas } from './onCanvas'
import type { LogDeps, LogServer, OpenLog, Problem } from './workspaceLog'

// The change log of the open workspace on the core in Rust (#119):
// packages/core/js/workspaceLog.ts does what `WorkspaceLog` of workspaceLog.ts does,
// with the core's log for the model's. Here is what the app adds: the core is waited for, and what
// becomes of a log the core cannot read, a change it refuses, and a core that breaks.

/** The log holds what this version of the app cannot read. It is left alone, and so is what waits to be written to it. */
export class CannotRead extends CoreFailed {
  override readonly title = 'This workspace needs a newer Drillgram'
  override readonly text = 'It holds a change that this version cannot read. It is as it was: nothing of it was touched.'
  constructor(cause?: unknown) {
    super('This workspace holds a change that this version of Drillgram cannot read. Nothing of it was touched. Try again to load the page anew.', { cause })
  }
}

/** The core broke. What was made is in the log or waits in the browser; another try opens it on a new core. */
export class CoreBroke extends CoreFailed {
  override readonly needsNewPage = false
  override readonly title = 'Drillgram had to stop'
  override readonly text = 'Something in it broke. What you did is kept, perhaps without your last change.'
  constructor(cause?: unknown) {
    super('Something in Drillgram broke, so it stopped here. What you did is kept, perhaps without your last change. Try again to go on.', { cause })
  }
}

/** A change the core did not make: on a card, to an agent, or on the dialog that asked for it. */
export const CHANGE_REFUSED = 'Drillgram could not make this change. Everything is as it was.'

/**
 * Opens a log on the core. The log is asked of the server while the core is still on its way, so
 * that the two are waited for together; nothing is made or written before both are there. Throws
 * `CoreFailed` when the core did not load, cannot read the log or broke over it.
 */
export async function openCoreLog(deps: LogDeps<Problem>): Promise<OpenLog> {
  const waited = coreState.value !== 'there'
  // The model checks what the core shows, in the journeys' and development's builds.
  const model = import.meta.env.VITE_CORE_BESIDE === '1' ? import('./modelBeside') : undefined
  let first: ReturnType<LogServer['read']> | undefined = deps.server.read(0)
  // Refused while the core is still on its way: told when the log is opened, below.
  first.catch(() => {})
  const core = await coreThere()
  const beside = model && new (await model).ModelBeside(deps.who)
  const read: LogServer['read'] = async (after) => {
    const already = after === 0 ? first : undefined
    first = undefined
    const answer = await (already ?? deps.server.read(after))
    if (already) beside?.read(answer.entries)
    return answer
  }
  /** A change that who asked for it waits for is being made: they hear themselves that it is too large. */
  const asking = { now: false, tooLarge: false }
  const onProblem = (problem: Problem) => {
    beside?.told(problem)
    if (problem === 'tooLarge' && asking.now) asking.tooLarge = true
    else deps.onProblem(problem)
  }
  let log: CoreLog
  try {
    log = await CoreLog.open(core, {
      ...deps,
      // To the core of the canvas, once that is there (onCanvas.ts).
      mayMove: true,
      server: { ...deps.server, read },
      onHistory: (history) => {
        beside?.shown(history)
        deps.onHistory(history)
      },
      onProblem,
      onUnported: (why) => {
        console.error('The core cannot read the log:', why)
        onProblem('unreadable')
      },
      onBroken: (failure) => {
        dropCore()
        console.error('The core broke:', failure.cause)
        onProblem('broken')
      },
    })
  } catch (failure) {
    // Else the server did not give the log: the page says so.
    if (failure instanceof LogUnreadable) throw new CannotRead(failure)
    if (failure instanceof CoreBroken) {
      dropCore()
      throw new CoreBroke(failure)
    }
    throw failure
  }
  beside?.opened(log.history, log.unwritten())
  // What somebody else wrote since the log was asked for, however long the core took to come.
  if (waited) void log.pull()
  const editors = forTheEditor(beside ? beside.checked(log) : log, deps, asking)
  return Object.assign(editors, { canvas: onCanvas(log, editors) })
}

/**
 * The log as the editor has it: a change the core refuses is said, and nothing breaks over it. To who
 * waits for a change (an agent, a dialog) what is wrong with it is an error in plain words.
 */
function forTheEditor(log: OpenLog, { onProblem }: LogDeps<Problem>, asking: { now: boolean; tooLarge: boolean }): OpenLog {
  const orSaid = (make: () => void): void => {
    try {
      make()
    } catch (failure) {
      if (!(failure instanceof ChangeRefused)) throw failure
      console.error('The core did not make a change:', failure.message)
      onProblem('refused')
    }
  }
  const orThrown = <T>(make: () => T): T => {
    try {
      return make()
    } catch (failure) {
      throw failure instanceof ChangeRefused ? new Error(CHANGE_REFUSED, { cause: failure }) : failure
    }
  }
  return {
    get history() {
      return log.history
    },
    dispatch: (event, at, by) => orSaid(() => log.dispatch(event, at, by)),
    dispatchSaved: (event, at, by) => {
      Object.assign(asking, { now: true, tooLarge: false })
      try {
        const saved = orThrown(() => log.dispatchSaved(event, at, by))
        if (asking.tooLarge) throw new Error(TOO_LARGE)
        return saved
      } finally {
        asking.now = false
      }
    },
    bring: (from) => orSaid(() => log.bring(from)),
    comment: (event, at) => log.comment(event, at),
    goTo: (position) => log.goTo(position),
    goToSaved: (position) => log.goToSaved(position),
    restore: () => log.restore(),
    clear: () => log.clear(),
    pull: () => log.pull(),
    received: (head, entries) => log.received(head, entries),
    tentative: (after, entries) => log.tentative(after, entries),
    words: (from, to) => log.words(from, to),
    // One the core would refuse: it is refused, and said so, when it is made.
    tried: (event, view) => {
      try {
        return log.tried(event, view)
      } catch (failure) {
        if (failure instanceof ChangeRefused) return { changed: true }
        throw failure
      }
    },
    wouldSay: (event) => log.wouldSay(event),
    // A view it cannot open is shown as it was saved; one that was never saved is not there.
    opened: (...views) => {
      try {
        return log.opened(...views)
      } catch (failure) {
        if (!(failure instanceof ChangeRefused)) throw failure
        console.error('The core did not open a view:', failure.message)
        return log.history.states[log.history.cursor]!
      }
    },
    unwritten: () => log.unwritten(),
  }
}
