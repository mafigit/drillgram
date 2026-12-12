import { openView, viewTitle } from '../diagram/workspace'
import type { Workspace } from '../diagram/workspace'
import {
  addFragment,
  combinedFragments,
  editFragment,
  fragmentName,
  interactionMessages,
  moveLifeline,
  moveMessage,
  removeFragment,
  removeMessage,
  editMessage,
} from './interaction'
import type { InteractionOperator, MessageKind } from './interaction'
import { INTERACTION_DIAGRAM, interactionNotation } from './interactionViews'
import { addInteraction, addInteractionMessage, interactionOfView, onInteraction } from './sequenceDiagram'
import type { SequenceNotation } from './sequenceDiagram'

// The changes of an interaction (J107), made on any view of it (a sequence diagram, a communication
// diagram, J112), as the change log keeps them: each a
// `WorkspaceEvent` (diagram/events.ts), applied and said in words here. Rows and lifelines are
// counted from 0, as the steps of a flow are.

export type InteractionEvent =
  /** A sequence diagram of the box `view` is about; the boxes `lifelines` names are its first lifelines. */
  | { type: 'interactionAdded'; view: string; name: string; lifelines?: string[]; notation?: SequenceNotation }
  /** A lifeline put at another place, 0 the leftmost. */
  | { type: 'lifelineMoved'; view: string; object: string; position: number }
  /**
   * A message between two boxes, which come onto the diagram when they are not on it. Where: at
   * the row `position`, or at the end of the operand `operand` of `fragment`; else last.
   */
  | {
      type: 'messageAdded'
      view: string
      kind: MessageKind
      from: string
      to: string
      text: string
      operation?: string
      connection?: string
      position?: number
      fragment?: string
      operand?: number
      /** When it is sent, on a timing diagram (J115). */
      at?: number
    }
  /** What a message says or where it goes; left out, it stays; `operation` and `connection` `''` take them away. */
  | { type: 'messageEdited'; view: string; message: string; kind?: MessageKind; from?: string; to?: string; text?: string; operation?: string; connection?: string; at?: number }
  /** A message put at another row, 0 the first: it joins the operand of the message it lands on. */
  | { type: 'messageMoved'; view: string; message: string; position: number }
  | { type: 'messageRemoved'; view: string; message: string }
  /** A combined fragment around messages: each operand its guard and its messages. A `ref` names an interaction in `text`, and by its id in `interaction` (J116). */
  | { type: 'fragmentAdded'; view: string; operator: InteractionOperator; operands: { guard?: string; messages: string[] }[]; text?: string; covers?: string[]; interaction?: string }
  /** A fragment's operator, the guards of its operands in order (`''` takes one away), its text, the lifelines it covers, a `ref`'s interaction (`''` takes it away). */
  | { type: 'fragmentEdited'; view: string; fragment: string; operator?: InteractionOperator; guards?: string[]; text?: string; covers?: string[]; interaction?: string }
  /** A combined fragment deleted: its messages stay where they were. */
  | { type: 'fragmentRemoved'; view: string; fragment: string }

const TYPES: ReadonlySet<string> = new Set([
  'interactionAdded',
  'lifelineMoved',
  'messageAdded',
  'messageEdited',
  'messageMoved',
  'messageRemoved',
  'fragmentAdded',
  'fragmentEdited',
  'fragmentRemoved',
])

export function isInteractionEvent(event: { type: string }): event is InteractionEvent {
  return TYPES.has(event.type)
}

/** The workspace after a change of a sequence diagram; the same when it cannot apply. */
export function applyInteractionEvent(ws: Workspace, event: InteractionEvent): Workspace {
  switch (event.type) {
    case 'interactionAdded': {
      // Opened first, as the editor shows the view a sequence diagram is added beside.
      const opened = openView(ws, event.view)
      const added = addInteraction(opened, event.view, event.name, Array.isArray(event.lifelines) ? event.lifelines : [], event.notation)
      return added === opened ? ws : added
    }
    case 'lifelineMoved':
      return onInteraction(ws, event.view, (i) => moveLifeline(i, event.object, event.position))
    case 'messageAdded':
      return addInteractionMessage(
        ws,
        event.view,
        { kind: event.kind, from: event.from, to: event.to, text: event.text, operation: event.operation, connection: event.connection, at: event.at },
        { position: event.position, fragment: event.fragment, operand: event.operand },
      )
    case 'messageEdited':
      return onInteraction(ws, event.view, (i) =>
        editMessage(i, event.message, { kind: event.kind, from: event.from, to: event.to, text: event.text, operation: event.operation, connection: event.connection, at: event.at }),
      )
    case 'messageMoved':
      return onInteraction(ws, event.view, (i) => moveMessage(i, event.message, event.position))
    case 'messageRemoved':
      return onInteraction(ws, event.view, (i) => removeMessage(i, event.message))
    case 'fragmentAdded':
      if (!Array.isArray(event.operands) || event.operands.some((operand) => !Array.isArray(operand?.messages))) return ws
      return onInteraction(ws, event.view, (i) => addFragment(i, event.operator, event.operands, { text: event.text, covers: event.covers, interaction: event.interaction }))
    case 'fragmentEdited':
      return onInteraction(ws, event.view, (i) => editFragment(i, event.fragment, { operator: event.operator, guards: event.guards, text: event.text, covers: event.covers, interaction: event.interaction }))
    case 'fragmentRemoved':
      return onInteraction(ws, event.view, (i) => removeFragment(i, event.fragment))
  }
}

/** A change of a sequence diagram in words, for the change log. */
export function describeInteractionEvent(before: Workspace, event: InteractionEvent): string {
  const view = before.views.find((v) => v.id === event.view)
  const diagram = `the ${INTERACTION_DIAGRAM[interactionNotation(view) ?? 'umlSequence']} "${view?.name ?? viewTitle(before, event.view)}"`
  const interaction = interactionOfView(before, event.view)
  const rows = interaction ? interactionMessages(interaction) : []
  const row = (id: string) => rows.findIndex((m) => m.id === id) + 1
  const text = (id: string) => rows.find((m) => m.id === id)?.text ?? id
  const fragment = (id: string) => {
    const found = interaction ? combinedFragments(interaction).find((f) => f.id === id) : undefined
    return found ? fragmentName(found) : 'combined'
  }
  const box = (id: string) => `"${before.model.objects.find((o) => o.id === id)?.name ?? id}"`
  switch (event.type) {
    case 'interactionAdded':
      return `Added the ${event.notation === 'sysmlSequence' ? 'SysML sequence view' : 'sequence diagram'} "${event.name.trim()}"`
    case 'lifelineMoved':
      return `Moved the lifeline ${box(event.object)} of ${diagram} to ${Math.max(0, Math.floor(event.position)) + 1}`
    case 'messageAdded': {
      const at = event.position === undefined || event.fragment !== undefined ? rows.length : Math.max(0, Math.min(Math.floor(event.position), rows.length))
      return `Added message ${at + 1} "${event.text.trim()}" to ${diagram}`
    }
    case 'messageEdited':
      return `Changed message ${row(event.message)} of ${diagram}`
    case 'messageMoved':
      return `Moved message ${row(event.message)} of ${diagram} to ${Math.max(0, Math.min(Math.floor(event.position), rows.length - 1)) + 1}`
    case 'messageRemoved':
      return `Deleted message ${row(event.message)} "${text(event.message)}" of ${diagram}`
    case 'fragmentAdded':
      return `Added the ${event.operator === 'ref' && event.text ? `ref ${event.text.trim()}` : event.operator} fragment to ${diagram}`
    case 'fragmentEdited':
      return `Changed the ${fragment(event.fragment)} fragment of ${diagram}`
    case 'fragmentRemoved':
      return `Deleted the ${fragment(event.fragment)} fragment of ${diagram}; its messages stay`
  }
}
