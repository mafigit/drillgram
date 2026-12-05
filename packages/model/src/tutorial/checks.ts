import type { WorkspaceEvent } from '../diagram/events'
import type { RuleHint, RuleSet } from '../diagram/hints'
import type { History, LoggedEvent } from '../diagram/history'
import type { ElementKind } from '../diagram/model'
import type { Workspace } from '../diagram/workspace'
import { findConnection, findObject, isVagueLabel, matchesObject } from './match'
import type { ConnectionMatch, ObjectMatch } from './match'
import type { ActionCheck, Check, Nav, StateCheck, TutorialKeyEntry, Verdict } from './types'

// The checks of a step, each with the reason it fails in words. State checks look at the
// workspace; action checks at what was done since the step began, read from the change log.

export function stateCheck(id: string, says: string, test: StateCheck['test']): StateCheck {
  return { kind: 'state', id, says, test }
}

export function actionCheck(id: string, says: string, test: ActionCheck['test']): ActionCheck {
  return { kind: 'action', id, says, test }
}

const KIND: Record<ElementKind, string> = {
  box: 'box',
  person: 'person',
  softwareSystem: 'software system',
  container: 'container',
  component: 'component',
  code: 'code element',
  infrastructureNode: 'infrastructure node',
  deploymentNode: 'deployment node',
}

/** A box a match describes, in words: `software system "Ride Platform"`. */
function wanted(match: ObjectMatch | undefined): string {
  const kind = typeof match?.kind === 'string' ? KIND[match.kind] : 'box'
  const name = typeof match?.name === 'string' ? match.name : match?.name?.[0]
  return name === undefined ? kind : `${kind} "${name}"`
}

/** The box a match describes is there: of its kind, with its name, where it is to stand. */
export function hasObject(id: string, says: string, match: ObjectMatch): StateCheck {
  return stateCheck(id, says, (ws) => (findObject(ws, match) ? undefined : `There is no ${wanted(match)} yet`))
}

/**
 * The box a match describes says what it does. Of any kind: the C4 rules see C4's shapes only,
 * so a plain box needs this check.
 */
export function described(id: string, says: string, match: ObjectMatch): StateCheck {
  return stateCheck(id, says, (ws) => {
    const object = findObject(ws, match)
    if (!object) return `There is no ${wanted(match)} yet`
    return (object.description ?? '').trim() === '' ? `${object.name} has no description yet` : undefined
  })
}

/**
 * The line a match describes says what it is for: a label that is there and is no vague word
 * ("uses"). Of any kinds at its ends, as `described`. `accept`: what else a right label must be.
 */
export function labelled(id: string, says: string, match: ConnectionMatch, accept?: (label: string) => Verdict): StateCheck {
  return stateCheck(id, says, (ws) => {
    const line = findConnection(ws, match)
    const nameOf = (objectId: string | undefined, fallback: ObjectMatch | undefined) =>
      ws.model.objects.find((o) => o.id === objectId)?.name ?? (typeof fallback?.name === 'string' ? fallback.name : (fallback?.name?.[0] ?? 'the box'))
    const from = nameOf(line?.from, match.from)
    const to = nameOf(line?.to, match.to)
    if (!line) return `There is no line from ${from} to ${to} yet`
    const label = (line.label ?? '').trim()
    if (label === '') return `The line from ${from} to ${to} says nothing yet`
    if (isVagueLabel(label)) return `"${label}" tells nothing: say what ${from} does with ${to}`
    return accept?.(label)
  })
}

/**
 * The hints a rule set's rules give, called directly: a hint switched off or ignored in the
 * workspace still counts, so silencing it passes no check. `rules`: only these rules' hints.
 */
export function ruleHints(ws: Workspace, set: RuleSet, rules?: string | readonly string[]): RuleHint[] {
  const only = rules === undefined ? undefined : typeof rules === 'string' ? [rules] : rules
  return set.rules.flatMap((rule) => rule(ws)).filter((hint) => only === undefined || only.includes(hint.rule))
}

/**
 * None of the rules gives a hint (about the boxes a match describes, or a line to or from one):
 * the rules' own words say why not, for every fault they find, not only the first (#57). About
 * boxes that are not there, it does not pass: there is nothing to be right yet.
 */
export function noHint(id: string, says: string, set: RuleSet, rules: string | readonly string[], about?: ObjectMatch): StateCheck {
  return stateCheck(id, says, (ws) => {
    const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
    if (about !== undefined && !ws.model.objects.some((object) => matchesObject(ws, object, about))) return `There is no ${wanted(about)} yet`
    const isAbout = (objectId: string | undefined) => {
      const object = objectId === undefined ? undefined : objects.get(objectId)
      return object !== undefined && matchesObject(ws, object, about!)
    }
    const found = ruleHints(ws, set, rules).filter((hint) => {
      if (about === undefined) return true
      if (hint.element.kind === 'object') return isAbout(hint.element.id)
      const line = ws.model.connections.find((c) => c.id === hint.element.id)
      return isAbout(line?.from) || isAbout(line?.to)
    })
    return faults(found.map((hint) => hint.message))
  })
}

/** At most this many faults are named in one check's words; the rest are counted. */
const NAMED = 5

/** What is wrong, every fault in words, the same one once; none when nothing is. */
function faults(found: readonly string[]): Verdict {
  const unique = [...new Set(found)]
  if (unique.length === 0) return undefined
  const named = unique.slice(0, NAMED).join('; ')
  return unique.length > NAMED ? `${named}; and ${unique.length - NAMED} more` : named
}

/**
 * A check of every one of a collection (#57): it fails when the collection is empty, with `none`
 * (nothing passes a check of every person while there is no person), and names every one that
 * fails, not only the first.
 */
export function everyOf<T>(id: string, says: string, { of, none, test }: { of: (ws: Workspace) => readonly T[]; none: string; test: (item: T, ws: Workspace) => Verdict }): StateCheck {
  return stateCheck(id, says, (ws) => {
    const items = of(ws)
    if (items.length === 0) return none
    return faults(items.flatMap((item) => test(item, ws) ?? []))
  })
}

/** Where the change log stood when a step began: what its action checks count from. */
export interface StepMark {
  log: readonly LoggedEvent[]
  cursor: number
}

/** The mark of a step that begins now. */
export function markStep(history: History): StepMark {
  return { log: history.log, cursor: history.cursor }
}

/** Two entries of a log are one: the same entry, or one read anew with the same time and change. */
function same(a: LoggedEvent | undefined, b: LoggedEvent | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.at !== b.at || a.event.type !== b.event.type) return false
  return JSON.stringify(a.event) === JSON.stringify(b.event)
}

/**
 * The changes made since a step began, as they stand: what was undone is not among them, what
 * was done after going back before the step began is. Still right after the oldest entries went
 * into the base (`MAX_LOG`), and when the log was read anew from the server. "Do it for me" and
 * the like are taken apart into the changes they hold (`flatEvents`).
 */
export function actionsSince(history: History, mark: StepMark): WorkspaceEvent[] {
  const last = mark.cursor > 0 ? mark.log[mark.cursor - 1] : undefined
  // Entries only move to the front, as the oldest go into the base: look for the last one before
  // the step began where it was and before.
  let start = -1
  if (last) {
    for (let at = Math.min(mark.cursor - 1, history.log.length - 1); at >= 0 && start < 0; at--) if (same(history.log[at], last)) start = at + 1
  }
  if (start < 0) {
    // It is gone: rewritten after going back before it (what is the same is from before the
    // step), or into the base (all of today's log is newer).
    start = 0
    while (start < mark.cursor && start < history.log.length && same(history.log[start], mark.log[start])) start++
  }
  return flatEvents(history.log.slice(start, Math.max(start, history.cursor)).map((entry) => entry.event))
}

/**
 * Whether the change a mark stands after is still done (#57): an undo went back before it, or went
 * back and did something else, and it is not. Still done when it went into the base (all of
 * today's log is newer), and for a mark before any change.
 */
export function stillDone(history: History, mark: StepMark): boolean {
  const last = mark.cursor > 0 ? mark.log[mark.cursor - 1] : undefined
  if (!last) return true
  for (let at = history.log.length - 1; at >= 0; at--) if (same(history.log[at], last)) return at < history.cursor
  const oldest = history.log[0]
  return oldest !== undefined && oldest.at > last.at
}

/** Changes with those that hold several (`changesApplied`) taken apart, in their order. */
export function flatEvents(events: readonly WorkspaceEvent[]): WorkspaceEvent[] {
  return events.flatMap((event) => (event.type === 'changesApplied' && Array.isArray(event.events) ? flatEvents(event.events) : [event]))
}

/** A check as the learner sees it: what it asks, whether it passes and why not. */
export interface CheckStatus {
  id: string
  says: string
  pass: boolean
  why?: string
}

/** What a check needs: the workspace, where the learner is, the key and what was done since the step began. */
export interface CheckContext {
  ws: Workspace
  nav: Nav
  key: readonly TutorialKeyEntry[]
  actions: readonly WorkspaceEvent[]
}

/** Every check of a step, run. A check that throws fails, with why; this never throws. */
export function runChecks(checks: readonly Check[], context: CheckContext): CheckStatus[] {
  return checks.map((check) => {
    let why: Verdict
    try {
      why = check.kind === 'state' ? check.test(context.ws, context.nav, context.key) : check.test(context.actions, context.ws)
    } catch (failure) {
      why = `This check could not run: ${failure instanceof Error ? failure.message : String(failure)}`
    }
    return why === undefined ? { id: check.id, says: check.says, pass: true } : { id: check.id, says: check.says, pass: false, why }
  })
}
