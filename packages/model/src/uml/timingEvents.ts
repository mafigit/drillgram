import { viewTitle } from '../diagram/workspace'
import type { Workspace } from '../diagram/workspace'
import { onInteraction, interactionOfView } from './sequenceDiagram'
import { INTERACTION_DIAGRAM, interactionNotation } from './interactionViews'
import { TIMELINE_STYLE_LABEL, addStateChange, addTimeConstraint, editStateChange, removeStateChange, removeTimeConstraint, setTimelineStyle, timeConstraintText } from './timing'
import type { TimelineStyle } from './timing'

// The changes a timing diagram (J115) makes to its interaction, as the change log keeps them: each
// a `WorkspaceEvent` (diagram/events.ts), applied and said in words here. As the changes of
// messages (interactionEvents.ts) each names a view, any view of the interaction: the change is
// made to the interaction that view shows. Its messages are the interaction's (`messageAdded`
// with `at`).

export type TimingEvent =
  /** From the time `at` on, the lifeline `lifeline` is in `state`; at a time it has a change, that one's state. */
  | { type: 'stateChangeAdded'; view: string; lifeline: string; at: number; state: string }
  /** A state change moved to another time, given another state; left out, it stays. */
  | { type: 'stateChangeEdited'; view: string; change: string; at?: number; state?: string }
  | { type: 'stateChangeRemoved'; view: string; change: string }
  /** A duration constraint from `from` to `to`, or a time constraint at `from`. */
  | { type: 'timeConstraintAdded'; view: string; lifeline: string; from: number; to?: number; text: string }
  | { type: 'timeConstraintRemoved'; view: string; constraint: string }
  /** A lifeline's band drawn as a state line or a value lifeline. */
  | { type: 'timelineStyled'; view: string; lifeline: string; style: TimelineStyle }

const TYPES: ReadonlySet<string> = new Set(['stateChangeAdded', 'stateChangeEdited', 'stateChangeRemoved', 'timeConstraintAdded', 'timeConstraintRemoved', 'timelineStyled'])

export function isTimingEvent(event: { type: string }): event is TimingEvent {
  return TYPES.has(event.type)
}

/** The workspace after a change of a timing diagram; the same when it cannot apply. */
export function applyTimingEvent(ws: Workspace, event: TimingEvent): Workspace {
  switch (event.type) {
    case 'stateChangeAdded':
      return onInteraction(ws, event.view, (i) => addStateChange(i, { lifeline: event.lifeline, at: event.at, state: event.state }))
    case 'stateChangeEdited':
      return onInteraction(ws, event.view, (i) => editStateChange(i, event.change, { at: event.at, state: event.state }))
    case 'stateChangeRemoved':
      return onInteraction(ws, event.view, (i) => removeStateChange(i, event.change))
    case 'timeConstraintAdded':
      return onInteraction(ws, event.view, (i) => addTimeConstraint(i, { lifeline: event.lifeline, from: event.from, to: event.to, text: event.text }))
    case 'timeConstraintRemoved':
      return onInteraction(ws, event.view, (i) => removeTimeConstraint(i, event.constraint))
    case 'timelineStyled':
      return onInteraction(ws, event.view, (i) => setTimelineStyle(i, event.lifeline, event.style))
  }
}

/** A change of a timing diagram in words, for the change log. */
export function describeTimingEvent(before: Workspace, event: TimingEvent): string {
  const view = before.views.find((v) => v.id === event.view)
  const diagram = `the ${INTERACTION_DIAGRAM[interactionNotation(view) ?? 'umlTiming']} "${view?.name ?? viewTitle(before, event.view)}"`
  const interaction = interactionOfView(before, event.view)
  const box = (id: string) => `"${before.model.objects.find((o) => o.id === id)?.name ?? id}"`
  const change = (id: string) => {
    const found = interaction?.stateChanges?.find((c) => c.id === id)
    return found ? `the state "${found.state}" of ${box(found.lifeline)} at ${found.at}` : 'a state'
  }
  const constraint = (id: string) => {
    const found = interaction?.timeConstraints?.find((c) => c.id === id)
    return found ? `the constraint ${found.text} of ${box(found.lifeline)}` : 'a constraint'
  }
  switch (event.type) {
    case 'stateChangeAdded':
      return `Added the state "${event.state.trim()}" of ${box(event.lifeline)} at ${event.at} to ${diagram}`
    case 'stateChangeEdited':
      return `Changed ${change(event.change)} on ${diagram}`
    case 'stateChangeRemoved':
      return `Deleted ${change(event.change)} from ${diagram}`
    case 'timeConstraintAdded':
      return `Added the constraint ${timeConstraintText(event.text)} of ${box(event.lifeline)} to ${diagram}`
    case 'timeConstraintRemoved':
      return `Deleted ${constraint(event.constraint)} from ${diagram}`
    case 'timelineStyled':
      return `Drew ${box(event.lifeline)} as a ${(TIMELINE_STYLE_LABEL[event.style] ?? event.style).toLowerCase()} on ${diagram}`
  }
}
