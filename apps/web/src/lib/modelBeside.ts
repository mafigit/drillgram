import { canonical, firstDifference } from '@drillgram/core/canonical'
import { applyEvent, changeEntry, commentEntry, describeEvent, emptyWorkspace, moveEntry, replay, restoreEntry, startHistory } from '@drillgram/model'
import type { ChangeAuthor, History, LogEntry, Workspace, WorkspaceEvent } from '@drillgram/model'
import { LARGEST_CHANGE, weightOf } from './largeChange'
import { openedOn, triedOn } from './tried'
import type { Tried } from './tried'
import type { OpenLog, Problem, ServerEntry } from './workspaceLog'

// The model beside the core's log (#119), where the build says so (`VITE_CORE_BESIDE`: the journeys' and
// development's): the TypeScript code makes the same of it, and every history the core shows is held
// against that. A difference is an error on the console that starts with `DIFFERS`; the journeys fail
// on one (e2e/fixtures.ts).
// - A log that is opened: all the entries of the server and those that waited, replayed.
// - A change, a comment, a step in the history and a restore of this browser: made on the history
//   before, by the model's function of the log. A change that weighs more than one may is made by neither.
// - A change of this browser that is only tried, and its words before it is made.
// - What comes otherwise, from others above all: each change of the log it shows, applied by the
//   model to the state before. Whose changes are shown, in which order, is the protocol's: that is
//   held against the model's log in packages/core's workspaceLog.spec.ts, by seeded schedules.

/** How an error of the comparison begins. */
export const DIFFERS = 'drillgram core differs:'

export class ModelBeside {
  /** What the model made of the log that is shown. */
  private model = startHistory(emptyWorkspace())
  private entries: LogEntry[] = []
  /** What the model made of inputs whose history the core has not shown yet. */
  private made: { by: string; history: History }[] = []
  /** The input under way that changes nothing in the model. */
  private still: string | undefined
  private inputs = 0
  /** Nothing is written any more: what is to be written before it counts is not made. */
  private stopped = false
  /** The core broke: it shows nothing more. */
  private broke = false

  /** `who`: whose changes this browser makes, as the log has it. */
  constructor(private who: string | undefined) {}

  /** The server's log, as it was read to open it. */
  read(entries: readonly ServerEntry[]): void {
    this.entries = entries.map(({ entry }) => entry)
  }

  /** The log was opened; `waiting`: what of the outbox it took up. */
  opened(history: History, waiting: readonly LogEntry[]): void {
    this.hold('open', history, replay(waiting, replay(this.entries)))
    this.entries = []
  }

  /** What the log told the page. */
  told(problem: Problem): void {
    if (problem === 'broken') this.broke = true
    if (problem === 'signedOut' || problem === 'gone' || problem === 'unreadable') this.stopped = true
  }

  /** The core shows a history. */
  shown(history: History): void {
    const made = this.made.shift()
    if (made) return this.hold(made.by, history, made.history)
    if (this.still !== undefined && this.inputs === 1) differs(`${this.still}: the model kept the history, the core changed it`)
    try {
      this.hold('what others wrote', history, this.along(history))
    } catch (failure) {
      differs(`what others wrote: the model does not take what the core shows: ${String(failure)}`)
    }
  }

  /** The log with each input of this browser made in the model too. */
  checked(log: OpenLog): OpenLog {
    const change = (event: WorkspaceEvent, at: string, by?: ChangeAuthor) => [`change ${event.type}`, (from: History) => (weightOf(event) > LARGEST_CHANGE ? { history: from } : changeEntry(from, event, at, '', by, this.who))] as const
    const move = (position: number) => ['move', (from: History) => moveEntry(from, position, '')] as const
    return {
      get history() {
        return log.history
      },
      dispatch: (event, at, by) => this.input(...change(event, at, by), () => log.dispatch(event, at, by)),
      dispatchSaved: (event, at, by) => (this.stopped ? log.dispatchSaved(event, at, by) : this.input(...change(event, at, by), () => log.dispatchSaved(event, at, by))),
      comment: (event, at) => this.input(`comment ${event.type}`, (from) => commentEntry(from, event, at, ''), () => log.comment(event, at)),
      goTo: (position) => this.input(...move(position), () => log.goTo(position)),
      goToSaved: (position) => (this.stopped ? log.goToSaved(position) : this.input(...move(position), () => log.goToSaved(position))),
      restore: () => this.input('restore', (from) => restoreEntry(from, ''), () => log.restore()),
      bring: (from) => log.bring(from),
      clear: () => log.clear(),
      pull: () => log.pull(),
      received: (head, entries) => log.received(head, entries),
      tentative: (after, entries) => log.tentative(after, entries),
      words: (from, to) => log.words(from, to),
      tried: (event, view) => this.asked(`tried ${event.type}`, log.tried(event, view), (now) => triedOn(now, event, view)),
      wouldSay: (event) => this.asked(`the words of ${event.type}`, log.wouldSay(event), (now) => describeEvent(now, event)),
      opened: (...views) => this.asked(`the view ${views.join(', then ')} opened`, log.opened(...views), (now) => openedOn(now, views)),
      unwritten: () => log.unwritten(),
    }
  }

  /** What the core says to a question, held against what the model says to it. */
  private asked<T extends string | Tried | Workspace>(what: string, said: T, model: (now: Workspace) => T): T {
    if (this.broke) return said
    let expected: T
    try {
      expected = model(this.model.states[this.model.cursor]!)
    } catch {
      // What the model throws on is refused when it is made.
      return said
    }
    if (typeof said === 'string') {
      if (said !== expected) differs(`${what}: ${String(expected)} ≠ ${said}`)
    } else if (canonical(said) !== canonical(expected)) differs(`${what}: ${firstDifference(expected, said)}`)
    return said
  }

  private input<T>(by: string, make: (from: History) => { history: History }, act: () => T): T {
    let made: { by: string; history: History } | undefined
    try {
      const { history } = make(this.model)
      if (history !== this.model) made = { by, history }
    } catch {
      // The model throws on it: the core is to refuse it, and shows nothing.
    }
    if (made) this.made.push(made)
    const outer = this.still
    this.still = made ? undefined : by
    this.inputs++
    try {
      return act()
    } finally {
      this.inputs--
      this.still = outer
      // One that a callback gave on the way is shown once the first is through.
      if (this.inputs === 0) {
        for (const left of this.made.splice(0)) if (!this.broke) differs(`${left.by}: the model changed the history, the core did not`)
      }
    }
  }

  /** The changes of a history as the model makes them, from what it made of those it has already. */
  private along({ base, log, cursor, comments }: History): History {
    const had = this.model
    const dropped = log.length > 0 ? had.log.indexOf(log[0]!) : -1
    // Where the log begins anew, from where the core says it does.
    const states = dropped < 0 ? [base] : [had.states[dropped]!]
    for (let at = 0; dropped >= 0 && at < log.length && had.log[dropped + at] === log[at]; at++) states.push(had.states[dropped + at + 1]!)
    for (const { event } of log.slice(states.length - 1)) states.push(applyEvent(states.at(-1)!, event))
    return { base: states[0]!, log, cursor, states, comments }
  }

  /** Holds the history the core shows against the model's, which counts from then on. */
  private hold(by: string, history: History, made: History): void {
    const found = differenceOf(history, made)
    if (found) differs(`${by}: ${found}`)
    // Its changes are the ones shown, so that they are known again in the next history.
    this.model = { ...made, log: history.log }
  }
}

function differs(what: string): void {
  console.error(`${DIFFERS} ${what}`)
}

/** Where the core's history differs from the model's; none: alike. */
function differenceOf(core: History, model: History): string | undefined {
  if (core.cursor !== model.cursor) return `where the editor is: ${model.cursor} ≠ ${core.cursor}`
  if (core.log.length !== model.log.length) return `the log's length: ${model.log.length} ≠ ${core.log.length}`
  // What was held against each other before is the same object in both.
  for (const [at, entry] of core.log.entries()) if (entry !== model.log[at] && canonical(entry) !== canonical(model.log[at])) return `change ${at + 1} of the log: ${firstDifference(model.log[at], entry)}`
  if (core.comments !== model.comments && canonical(core.comments) !== canonical(model.comments)) return `the comments: ${firstDifference(model.comments, core.comments)}`
  const [ours, theirs] = [core.states[core.cursor], model.states[model.cursor]]
  if (canonical(ours) !== canonical(theirs)) return `the workspace: ${firstDifference(theirs, ours)}`
  return undefined
}
