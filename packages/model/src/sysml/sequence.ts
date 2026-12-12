import { sysmlName } from './text/writer'
import { interactionMessages } from '../uml/interaction'
import { SELF_MESSAGE } from '../uml/interactionLayout'
import type { Interaction } from '../uml/interaction'
import type { InteractionLayout } from '../uml/interactionLayout'
import type { ReferredInteraction } from '../diagram/model'
import type { Workspace } from '../diagram/workspace'

// The sequence view of SysML v2 (SysML 7/10), based on OMG SysML 2.0: an interaction of the
// workspace (`Workspace.interactions`, as UML's sequence diagram has one, J107) drawn by a view in
// the notation `sysmlSequence`. Its lifelines are boxes, parts and occurrences; its messages are
// SysML's `message name of Payload from a to b;`, in their order. The lifelines and the messages are
// drawn as UML's sequence diagram draws them (`interactionLayout`), and edited with its tools: the
// notation only says that the export writes them as SysML v2 and that "Add shape" opens the
// library "SysML".
//
// - A message's text is what SysML writes between `message` and `from`: its name, its payload
//   (`of StartCmd`), both or neither (`parseSysmlMessage`). Text that says no such thing is its name,
//   quoted where SysML needs quotes.
// - Its kind (a call, a reply …) is UML's; SysML's message is a transfer, and the text says none.
// - An event occurrence a message starts or ends at (`from driver.turnKey`) is kept on the message
//   by its name in its lifeline (`Message.sysml`), drawn on that lifeline at the message's row (as
//   UML's sequence diagram draws the cross of a destruction on its lifeline), and written after the
//   lifeline's name.

/** The event occurrences a message starts and ends at, by their names in its lifelines: `turnKey` of `driver.turnKey`. */
export interface SysmlMessageEvents {
  fromEvent?: string
  toEvent?: string
}

/** An event occurrence drawn on its lifeline: where the message that starts or ends at it meets the lifeline. */
export interface SysmlEventMark {
  message: string
  end: 'from' | 'to'
  lifeline: string
  name: string
  x: number
  y: number
}

/**
 * The event occurrences of a sequence view's messages, where they are drawn: on the lifeline of
 * their end, at the message's row (a message to itself ends lower, `SELF_MESSAGE`). A message or a
 * lifeline the layout does not have is left out.
 */
export function sysmlEventMarks(interaction: Interaction, layout: Pick<InteractionLayout, 'lifelines' | 'messages'>): SysmlEventMark[] {
  const xOf = new Map(layout.lifelines.map((lifeline) => [lifeline.id, lifeline.x]))
  const laid = new Map(layout.messages.map((message) => [message.id, message]))
  return interactionMessages(interaction).flatMap((message): SysmlEventMark[] => {
    const at = laid.get(message.id)
    if (message.sysml === undefined || at === undefined) return []
    const ends = [['from', message.from, message.sysml.fromEvent], ['to', message.to, message.sysml.toEvent]] as const
    return ends.flatMap(([end, lifeline, name]) => {
      const x = xOf.get(lifeline)
      if (name === undefined || x === undefined) return []
      return [{ message: message.id, end, lifeline, name, x, y: at.y + (end === 'to' && message.from === message.to ? SELF_MESSAGE.height : 0) }]
    })
  })
}

/** The notation of the sequence view. */
export const SYSML_SEQUENCE = 'sysmlSequence' as const

/** A message as SysML writes it: its name and its payload, each when said. */
export interface SysmlMessageText {
  name?: string
  /** The type it carries, as written: `StartCmd`, `Commands::Start`. */
  payload?: string
}

const NAME = String.raw`(?:'(?:[^'\\]|\\.)*'|[A-Za-z_][A-Za-z0-9_]*)`
const QUALIFIED = String.raw`(?:\$::)?${NAME}(?:::${NAME})*`
const MESSAGE = new RegExp(String.raw`^(?:(${NAME})\s*)?(?:\bof\s+(${QUALIFIED}))?$`)

const unquoted = (name: string) => (name.startsWith("'") ? name.slice(1, -1).replace(/\\(.)/g, '$1') : name)

/** A message's text read as SysML writes it: `start of StartCmd`, `of StartCmd`, `start`; other text is its name. */
export function parseSysmlMessage(text: string): SysmlMessageText {
  const trimmed = text.trim()
  if (trimmed === '') return {}
  const found = MESSAGE.exec(trimmed)
  if (found === null || found[1] === 'of') return { name: trimmed }
  return { ...(found[1] !== undefined && { name: unquoted(found[1]) }), ...(found[2] !== undefined && { payload: found[2] }) }
}

/** A message as SysML writes it between `message` and `from`: `start of StartCmd`, its name quoted where needed. */
export function printSysmlMessage(message: SysmlMessageText): string {
  return [message.name === undefined ? undefined : sysmlName(message.name), message.payload === undefined ? undefined : `of ${message.payload}`].filter(Boolean).join(' ')
}

/**
 * The sequence views' interactions whose lifelines all are boxes of `boxes`, for a diagram the SysML
 * v2 export writes (`Diagram.referred`, by the interaction's id): each named as its view, its
 * messages in their order, fragments left out (SysML's messages stand in no combined fragment).
 */
export function sysmlSequencesOf(ws: Workspace, boxes: ReadonlySet<string>): Record<string, ReferredInteraction> {
  const found: Record<string, ReferredInteraction> = {}
  for (const view of ws.views) {
    const id = view.interaction
    if (view.notation !== SYSML_SEQUENCE || id === undefined || Object.hasOwn(found, id)) continue
    const interaction = ws.interactions?.[id]
    if (interaction === undefined || interaction.lifelines.length === 0 || !interaction.lifelines.every((lifeline) => boxes.has(lifeline.object))) continue
    const objects = interaction.lifelines.map((lifeline) => ws.model.objects.find((object) => object.id === lifeline.object)!)
    const messages = interactionMessages(interaction).map(({ gate: _gate, connection: _connection, ...message }) => message)
    const drawn: Interaction = { lifelines: interaction.lifelines.map((lifeline) => ({ object: lifeline.object })), fragments: messages }
    found[id] = { name: view.name ?? 'Sequence', notation: SYSML_SEQUENCE, boxes: objects.map((object) => ({ id: object.id, kind: object.kind, name: object.name })), interaction: drawn }
  }
  return found
}
