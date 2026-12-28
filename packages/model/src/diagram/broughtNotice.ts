import type { LeftOut, Overwritten, Thing, ThingKind, Together } from './bringTogether'
import { describeEvent } from './events'
import { startHistory } from './history'
import { replay } from './log'
import type { LogEntry } from './log'
import { emptyWorkspace } from './workspace'

// What a person is told after two logs of a workspace were brought together (bringTogether.ts), in
// words: what was left out first, each with what it did and why, and the copy of the other side to
// look it up in; what was written over below, folded away, as there is more of it and none is lost:
// the history has both. The core has the same in packages/core/src/together/notice.rs.

/** What opens the copy of the other side. */
export const OPEN_THE_COPY = 'Open as a workspace'

export interface BroughtNotice {
  title: string
  says: string
  /** `entry`: its id in the copy. */
  leftOut: { entry: string; says: string; why: string }[]
  /** On the button that opens the copy; none where nothing was left out, as nothing is missing. */
  open?: typeof OPEN_THE_COPY
  /** To be folded away under its title. */
  overwritten?: { title: string; says: string[] }
}

/**
 * The notice, from the second side's log and what came of the two; none where there is nothing to
 * tell. What the second side had undone itself is not in it: nobody misses that. `own`: the reader made
 * the second side, as on a device, where what a repository has goes first: what was left out is theirs,
 * and the copy is of their own workspace as it was.
 */
export function broughtNotice(second: readonly LogEntry[], { leftOut, overwritten }: Together, own = false): BroughtNotice | undefined {
  const missed = leftOut.filter((one) => !one.noEffect)
  if (missed.length === 0 && overwritten.length === 0) return undefined
  const over = overwritten.length > 0 ? { title: counted(overwritten.length, 'value was', 'values were', 'written over'), says: overwritten.map(overwrittenWords) } : undefined
  if (missed.length === 0) return { title: over!.title, says: `Both sides changed them. What ${own ? 'was changed here' : 'the other side says'} counts, and the history has both.`, leftOut: [], overwritten: over! }
  const says = entryWords(second, new Set(missed.map((one) => one.entry)))
  return {
    title: counted(missed.length, 'change was', 'changes were', 'left out'),
    says: `${missed.length === 1 ? 'It' : 'They'} did not fit what was changed ${own ? IN_THE_REPOSITORY : 'here'} in the meantime. The copy of ${own ? 'this workspace as it was' : 'the other side'} still has ${missed.length === 1 ? 'it' : 'them'}.`,
    leftOut: missed.map((one) => ({ entry: one.entry, says: says.get(one.entry)!, why: reasonWords(one, own) })),
    open: OPEN_THE_COPY,
    ...(over && { overwritten: over }),
  }
}

const IN_THE_REPOSITORY = 'in the repository'

const counted = (count: number, one: string, more: string, what: string) => `${count} ${count === 1 ? one : more} ${what}`

/** What the entries of these ids did on their own side. */
function entryWords(log: readonly LogEntry[], wanted: ReadonlySet<string>): Map<string, string> {
  const words = new Map<string, string>()
  let history = startHistory(emptyWorkspace())
  for (const entry of log) {
    if (entry.id !== undefined && wanted.has(entry.id)) words.set(entry.id, entry.type === 'change' ? oneLine(describeEvent(history.states[history.cursor]!, entry.event)) : otherWords(entry))
    history = replay([entry], history)
  }
  return words
}

function otherWords(entry: LogEntry): string {
  if (entry.type === 'comment') return 'text' in entry.event ? `A comment: "${oneLine(entry.event.text)}"` : 'A change to a comment'
  return entry.type === 'restored' ? 'A version restored' : 'A step in the history'
}

function reasonWords({ reason, needs, thing }: LeftOut, own: boolean): string {
  if (needs !== undefined) return 'It needs another change that was left out.'
  const here = own ? IN_THE_REPOSITORY : 'here'
  const what = thing && thingWords(thing)
  switch (reason) {
    case 'deleted':
      return what === undefined ? `It is about something that was deleted ${here}.` : `It is about ${what}, which was deleted ${here}.`
    case 'takesAlong':
      return what === undefined ? `It would delete what was changed ${here}.` : `It would delete what was changed ${here}: ${what}.`
    case 'writesBack':
      return what === undefined ? 'It would put back an old value.' : `It would put back an old value of ${what}, which was changed ${here}.`
    case 'undoesShared':
      return `It goes back past what was changed ${here}.`
    case 'redoesDropped':
      return `What it does again is out of reach ${own ? 'by now' : 'here'}.`
    default:
      return own ? 'It would do something else in the repository than it did here.' : 'It would do something else here than it did there.'
  }
}

const NOUNS: Record<ThingKind, string> = {
  object: 'box', connection: 'line', view: 'diagram', frame: 'frame', step: 'step', tagGroup: 'group of tags', tag: 'tag', decision: 'decision', interaction: 'sequence', message: 'message',
  fragment: 'fragment', stateChange: 'state', timeConstraint: 'time constraint', source: 'SysML text', iconSet: 'set of icons', thread: 'comment', workspace: 'workspace',
}

/** A thing in a sentence: a box by its name alone, anything else with what it is. */
function thingWords({ kind, name, from, to }: Thing): string {
  const called = name === undefined ? '' : oneLine(name)
  if (called !== '') return kind === 'object' ? `"${called}"` : `the ${NOUNS[kind]} "${called}"`
  if (from !== undefined && to !== undefined) return `the ${NOUNS[kind]} from "${oneLine(from)}" to "${oneLine(to)}"`
  if (kind === 'workspace') return 'the workspace'
  return kind === 'view' ? 'the Overview' : `a ${NOUNS[kind]}`
}

/** Fields that say something in words of the person's own: both are shown. */
const TEXTS: ReadonlySet<string> = new Set(['name', 'label', 'technology', 'description', 'text', 'title'])
/** Fields the workspace calls otherwise than a person would. */
const FIELDS: ReadonlyMap<string, string> = new Map([['stuckOn', 'box under'], ['parent', 'box around'], ['external', 'external mark']])

function overwrittenWords({ thing, field, first, second }: Overwritten): string {
  const last = field.split('.').at(-1)!
  const what = `The ${FIELDS.get(field) ?? last.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)} of ${thingWords(thing)}`
  if (!TEXTS.has(field)) return what
  const value = (said: unknown) => (typeof said === 'string' && said.trim() !== '' ? `"${oneLine(said)}"` : 'empty')
  return `${what}: ${value(first)} before, ${value(second)} now`
}

/** A text of somebody's on one line of a list: not all of a long one. */
function oneLine(text: string): string {
  const said = [...text.replace(/\s+/g, ' ').trim()]
  return said.length > 80 ? `${said.slice(0, 79).join('')}…` : said.join('')
}
