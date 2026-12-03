import { DiagramFormatError } from '../diagram/model'
import type { View } from '../diagram/workspace'
import { interactionMessages } from './interaction'
import type { Interaction, Lifeline } from './interaction'

// A UML timing diagram (UML 2.5.1, 17.12; UML 13/15, J115): one more view of an interaction of the
// workspace (`View.interaction`, its id), in the notation `umlTiming`. Its lifelines are bands
// along a time axis, each showing the state it is in over time: as a state line (a level for each
// state, the line on the level it is in) or as a value lifeline (its value written between two
// crossings), as `Lifeline.timeline` says. What it adds to the interaction is the interaction's,
// so every view of it keeps it:
//
// - state changes (`Interaction.stateChanges`): at a time, a lifeline enters a state. One a
//   lifeline at each time; kept in the order of time.
// - constraints (`Interaction.timeConstraints`): a duration constraint from one time to a later
//   one, or a time constraint at one time, written in braces as UML writes them: `{t..t+3}`.
// - a message is sent at its time (`Message.at`); one without a time stands at its row, 1 the
//   first, so that the order the sequence diagram shows holds until it is given one.
//
// A time is a number, 0 or more, in what unit the diagram says (seconds, ticks). Pure: no
// workspace here; `timingEvents.ts` makes the changes on a view, `interactionLayout.ts` puts the
// bands where the columns of a sequence diagram are.

/** How a lifeline's band is drawn: a state line, or a value lifeline. */
export const TIMELINE_STYLES = ['state', 'value'] as const
export type TimelineStyle = (typeof TIMELINE_STYLES)[number]

/** What each is called in a form and in the key. */
export const TIMELINE_STYLE_LABEL: Record<TimelineStyle, string> = {
  state: 'State line',
  value: 'Value lifeline',
}

/** At a time, a lifeline enters a state. */
export interface StateChange {
  /** Unique in its interaction: `s1`, `s2`, … */
  id: string
  /** The lifeline, by its box's id. */
  lifeline: string
  at: number
  state: string
}

/** A duration constraint from `from` to `to`, or a time constraint at `from` alone; its text in braces. */
export interface TimeConstraint {
  /** Unique in its interaction: `c1`, `c2`, … */
  id: string
  lifeline: string
  from: number
  to?: number
  /** `{t..t+3}`. */
  text: string
}

/** Whether a view shows an interaction drawn as a timing diagram. */
export function isTimingView(view: View | undefined): boolean {
  return view?.interaction !== undefined && view.notation === 'umlTiming'
}

/** Whether a value is a time: a finite number, 0 or more. */
export const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0

/** How a lifeline's band is drawn. */
export const timelineStyle = (lifeline: Lifeline): TimelineStyle => lifeline.timeline ?? 'state'

const hasLifeline = (interaction: Interaction, object: string) => interaction.lifelines.some((lifeline) => lifeline.object === object)

function nextId(items: readonly { id: string }[], prefix: 's' | 'c'): string {
  const numbers = items.map((item) => Number(new RegExp(`^${prefix}(\\d+)$`).exec(item.id)?.[1] ?? 0))
  return `${prefix}${Math.max(0, ...numbers) + 1}`
}

/** The interaction with these state changes, in the order of time (the same time: as they were); none left out. */
function withStateChanges(interaction: Interaction, changes: StateChange[]): Interaction {
  const { stateChanges: _old, ...rest } = interaction
  const sorted = changes.map((change, i) => ({ change, i })).sort((a, b) => a.change.at - b.change.at || a.i - b.i).map(({ change }) => change)
  return sorted.length > 0 ? { ...rest, stateChanges: sorted } : rest
}

function withConstraints(interaction: Interaction, constraints: TimeConstraint[]): Interaction {
  const { timeConstraints: _old, ...rest } = interaction
  return constraints.length > 0 ? { ...rest, timeConstraints: constraints } : rest
}

/** What a state change says, as a form or an agent gives it. */
export interface StateChangeInput {
  lifeline: string
  at: number
  state: string
}

/**
 * From a time on, a lifeline is in a state: a new state change, or the state of the one its
 * lifeline has at that time changed. Refused for what is no lifeline, an empty state and a time
 * that is none.
 */
export function addStateChange(interaction: Interaction, input: StateChangeInput): Interaction {
  const state = typeof input.state === 'string' ? input.state.trim() : ''
  if (state === '' || !isTime(input.at) || !hasLifeline(interaction, input.lifeline)) return interaction
  const changes = interaction.stateChanges ?? []
  const there = changes.find((change) => change.lifeline === input.lifeline && change.at === input.at)
  if (there) return there.state === state ? interaction : withStateChanges(interaction, changes.map((change) => (change === there ? { ...change, state } : change)))
  return withStateChanges(interaction, [...changes, { id: nextId(changes, 's'), lifeline: input.lifeline, at: input.at, state }])
}

/** Move a state change to another time, give it another state. Refused onto the time of another of its lifeline. */
export function editStateChange(interaction: Interaction, id: string, changes: { at?: number; state?: string }): Interaction {
  const all = interaction.stateChanges ?? []
  const old = all.find((change) => change.id === id)
  if (!old) return interaction
  const at = changes.at ?? old.at
  const state = (changes.state ?? old.state).trim()
  if (!isTime(at) || state === '') return interaction
  if (at === old.at && state === old.state) return interaction
  if (all.some((change) => change !== old && change.lifeline === old.lifeline && change.at === at)) return interaction
  return withStateChanges(interaction, all.map((change) => (change === old ? { ...old, at, state } : change)))
}

export function removeStateChange(interaction: Interaction, id: string): Interaction {
  const all = interaction.stateChanges ?? []
  if (!all.some((change) => change.id === id)) return interaction
  return withStateChanges(interaction, all.filter((change) => change.id !== id))
}

/** A time or duration constraint's text as UML writes it: in braces (an OCL constraint's note: `constraintText`, constraint.ts). */
export function timeConstraintText(text: string): string {
  const said = text.trim()
  return said === '' || (said.startsWith('{') && said.endsWith('}')) ? said : `{${said}}`
}

/** What a constraint says, as a form or an agent gives it: `to` for a duration constraint. */
export interface TimeConstraintInput {
  lifeline: string
  from: number
  to?: number
  text: string
}

/** A duration constraint, or a time constraint. Refused for what is no lifeline, an empty text and an end before its start. */
export function addTimeConstraint(interaction: Interaction, input: TimeConstraintInput): Interaction {
  const text = typeof input.text === 'string' ? timeConstraintText(input.text) : ''
  if (text === '' || !isTime(input.from) || !hasLifeline(interaction, input.lifeline)) return interaction
  if (input.to !== undefined && (!isTime(input.to) || input.to < input.from)) return interaction
  const constraints = interaction.timeConstraints ?? []
  const made: TimeConstraint = { id: nextId(constraints, 'c'), lifeline: input.lifeline, from: input.from, ...(input.to !== undefined && { to: input.to }), text }
  return withConstraints(interaction, [...constraints, made])
}

export function removeTimeConstraint(interaction: Interaction, id: string): Interaction {
  const all = interaction.timeConstraints ?? []
  if (!all.some((constraint) => constraint.id === id)) return interaction
  return withConstraints(interaction, all.filter((constraint) => constraint.id !== id))
}

/** Draw a lifeline's band as a state line or a value lifeline. */
export function setTimelineStyle(interaction: Interaction, object: string, style: TimelineStyle): Interaction {
  const lifeline = interaction.lifelines.find((l) => l.object === object)
  if (!lifeline || !(TIMELINE_STYLES as readonly string[]).includes(style) || timelineStyle(lifeline) === style) return interaction
  return {
    ...interaction,
    lifelines: interaction.lifelines.map((l) => (l !== lifeline ? l : style === 'value' ? { ...l, timeline: 'value' as const } : { object: l.object })),
  }
}

/** When each message is sent, by its id, top to bottom: its time, else its row (1 the first). */
export function messageTimes(interaction: Interaction): Map<string, number> {
  return new Map(interactionMessages(interaction).map((message, i) => [message.id, message.at ?? i + 1]))
}

/**
 * The state changes and constraints of the lifelines that stay; the interaction as it is when
 * none goes. For `keptInteraction`.
 */
export function keptTiming(interaction: Interaction, stays: ReadonlySet<string>): Interaction {
  const changes = interaction.stateChanges ?? []
  const constraints = interaction.timeConstraints ?? []
  const keptChanges = changes.filter((change) => stays.has(change.lifeline))
  const keptConstraints = constraints.filter((constraint) => stays.has(constraint.lifeline))
  let kept = interaction
  if (keptChanges.length !== changes.length) kept = withStateChanges(kept, keptChanges)
  if (keptConstraints.length !== constraints.length) kept = withConstraints(kept, keptConstraints)
  return kept
}

/** The state changes and constraints by other ids of their lifelines: for a diagram, whose elements have their own. */
export function timingByIds(interaction: Interaction, idOf: (id: string) => string): Pick<Interaction, 'stateChanges' | 'timeConstraints'> {
  return {
    ...(interaction.stateChanges && { stateChanges: interaction.stateChanges.map((change) => ({ ...change, lifeline: idOf(change.lifeline) })) }),
    ...(interaction.timeConstraints && { timeConstraints: interaction.timeConstraints.map((constraint) => ({ ...constraint, lifeline: idOf(constraint.lifeline) })) }),
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown) => typeof value === 'string' && value.trim() !== ''

/** What is not well formed in an interaction's state changes and constraints, in words; `undefined` when they are. */
export function timingProblem(value: Record<string, unknown>, lifelines: ReadonlySet<string>): string | undefined {
  const lists: [key: string, what: string][] = [
    ['stateChanges', 'state change'],
    ['timeConstraints', 'constraint'],
  ]
  for (const [key, what] of lists) {
    const list = value[key]
    if (list === undefined) continue
    if (!Array.isArray(list) || list.length === 0) return `has invalid ${what}s`
    const ids = new Set<string>()
    for (const item of list as unknown[]) {
      if (!isObject(item) || typeof item.id !== 'string' || item.id === '') return `has a ${what} without an id`
      if (ids.has(item.id)) return `has two ${what}s with the id ${item.id}`
      ids.add(item.id)
      if (typeof item.lifeline !== 'string' || !lifelines.has(item.lifeline)) return `has a ${what} of what is no lifeline of it: ${item.id}`
      if (key === 'stateChanges') {
        if (!isTime(item.at) || !isText(item.state)) return `has an invalid state change: ${item.id}`
      } else if (!isTime(item.from) || (item.to !== undefined && (!isTime(item.to) || item.to < item.from)) || !isText(item.text)) {
        return `has an invalid constraint: ${item.id}`
      }
    }
  }
  return undefined
}

/**
 * Neither Mermaid nor D2 has a timing diagram (issue #38): a timing view is not written there as
 * the sequence diagram of its interaction, it is refused in words that name the format that has one.
 * Their writers ask this first; the export menu and `export_diagram` say what it says.
 */
export function refuseTimingDiagram(diagram: { notation?: string }, format: 'Mermaid' | 'D2'): void {
  if (diagram.notation === 'umlTiming') throw new DiagramFormatError(`${format} has no timing diagram: export it as PlantUML`)
}
