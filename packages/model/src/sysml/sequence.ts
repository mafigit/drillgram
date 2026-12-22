import { sysmlName } from './text/writer'
import { interactionMessages } from '../uml/interaction'
import { SELF_MESSAGE } from '../uml/interactionLayout'
import type { Interaction, Message, MessageKind } from '../uml/interaction'
import type { InteractionLayout } from '../uml/interactionLayout'
import type { Diagram, ReferredInteraction } from '../diagram/model'
import type { SysmlTree, SysmlTreeNode } from './tree'
import type { Workspace } from '../diagram/workspace'
import { ownOf } from '../own'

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
// - Its kind (a call, a reply …) is UML's, drawn with UML's arrow heads. SysML 2.0 has no word for it:
//   its message is a transfer, asynchronous (`Flows::Message` of the Release's library, no keyword of
//   the grammar). A message of another kind is said in the package at the end of the text, as what
//   else the diagram draws beyond SysML (`DiagramMessage`, text/layout.ts); one of none is
//   asynchronous.
// - A succession between two messages of a sequence (`first pong then ping;`) orders them beyond the
//   order of the text: the view draws them in an order that keeps every succession, the text's where
//   it may (`sysmlMessageOrder`), and the later message keeps the earlier one's name (`follows`). The
//   export writes a succession that the order drawn still keeps, and takes out one it no longer keeps.
// - An event occurrence a message starts or ends at (`from driver.turnKey`) is kept on the message
//   by its name in its lifeline (`Message.sysml`), drawn on that lifeline at the message's row (as
//   UML's sequence diagram draws the cross of a destruction on its lifeline), and written after the
//   lifeline's name.

/**
 * What SysML's text says of a message beyond UML's: the event occurrences it starts and ends at, by
 * their names in its lifelines (`turnKey` of `driver.turnKey`), and the messages of its sequence a
 * succession puts before it, by their names (`first pong then ping;` keeps `pong` on `ping`).
 */
export interface SysmlMessageEvents {
  fromEvent?: string
  toEvent?: string
  follows?: string[]
  /**
   * Written with no ends (#103: `message setSpeed of SetSpeed;`): the event occurrences of its
   * lifelines say where it starts and ends (`event setSpeed.sourceEvent;`, `.targetEvent;`), kept in
   * their boxes' text. Written so again while they still say it. `true` only when set.
   */
  byEvents?: true
}

/**
 * An event occurrence drawn on its lifeline: where the message that starts or ends at it meets the
 * lifeline; one no message meets (no `message`, no `end`) in its order among the others.
 */
export interface SysmlEventMark {
  message?: string
  end?: 'from' | 'to'
  lifeline: string
  name: string
  x: number
  y: number
}

/**
 * The event occurrences of a sequence view's messages, where they are drawn: on the lifeline of
 * their end, at the message's row (a message to itself ends lower, `SELF_MESSAGE`). A message or a
 * lifeline the layout does not have is left out. `eventsOf` gives the event occurrences a lifeline's
 * box declares, in order (`sysmlLifelineEvents`): one that no message meets is drawn on its lifeline
 * too, between those before and after it that a message meets (the head and the lifeline's end where
 * there is none), spread evenly.
 */
export function sysmlEventMarks(interaction: Interaction, layout: Pick<InteractionLayout, 'lifelines' | 'messages'>, eventsOf: (lifeline: string) => readonly string[] = () => []): SysmlEventMark[] {
  const marks = messageEventMarks(interaction, layout)
  for (const lifeline of layout.lifelines) {
    const names = [...new Set(eventsOf(lifeline.id))]
    const met = names.map((name) => marks.find((mark) => mark.lifeline === lifeline.id && mark.name === name)?.y)
    let at = 0
    while (at < names.length) {
      if (met[at] !== undefined) {
        at++
        continue
      }
      // A run of those no message meets, between the one before and the one after.
      let end = at
      while (end < names.length && met[end] === undefined) end++
      const [top, bottom] = [at === 0 ? lifeline.top : met[at - 1]!, end === names.length ? lifeline.bottom : met[end]!]
      for (let one = at; one < end; one++) marks.push({ lifeline: lifeline.id, name: names[one]!, x: lifeline.x, y: top + ((bottom - top) * (one - at + 1)) / (end - at + 1) })
      at = end
    }
  }
  return marks
}

/** The event occurrences a message starts or ends at, at its row. */
function messageEventMarks(interaction: Interaction, layout: Pick<InteractionLayout, 'lifelines' | 'messages'>): SysmlEventMark[] {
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

const EVENT = /^(?:then\s+)?event\s+occurrence\s+('(?:[^'\\]|\\.)*'|[A-Za-z_][A-Za-z0-9_]*)(?=\s|;|\{|:(?!:)|\[|=|$)/

/**
 * The event occurrences a lifeline's box declares (`event occurrence turnKey;`, `then event
 * occurrence done : Done { … }`), by their names, in order: read off the members it keeps as text,
 * where the import leaves them (an event occurrence is no box).
 */
export function sysmlLifelineEvents(kept: readonly string[] | undefined): string[] {
  return (kept ?? []).flatMap((text) => {
    const found = EVENT.exec(text)
    return found === null ? [] : [unquoted(found[1]!)]
  })
}

/**
 * The event occurrences drawn on a lifeline of a SysML sequence view (#103): those its box declares
 * (`sysmlLifelineEvents`), then those of the boxes nested in it that are no lifeline of the view,
 * each named after the way down to it (`controller.sensed`), the boxes in their order.
 */
export function sysmlLifelineEventsOf(objects: readonly { id: string; name: string; parent?: string; sysml?: { unmapped?: readonly string[] } }[], lifeline: string, lifelines: ReadonlySet<string>): string[] {
  const own = objects.find((object) => object.id === lifeline)
  if (own === undefined) return []
  const nested = (parent: string, prefix: string): string[] =>
    objects.filter((object) => object.parent === parent && !lifelines.has(object.id)).flatMap((object) => {
      const way = `${prefix}${sysmlName(object.name)}.`
      return [...sysmlLifelineEvents(object.sysml?.unmapped).map((name) => `${way}${name}`), ...nested(object.id, way)]
    })
  return [...sysmlLifelineEvents(own.sysml?.unmapped), ...nested(lifeline, '')]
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
// A payload with how many of it (#103): `of Publish[1]`.
const MESSAGE = new RegExp(String.raw`^(?:(${NAME})\s*)?(?:\bof\s+(${QUALIFIED}(?:\s*\[[^\[\]]*\])?))?$`)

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
    const interaction = ownOf(ws.interactions, id)
    if (interaction === undefined || interaction.lifelines.length === 0 || !interaction.lifelines.every((lifeline) => boxes.has(lifeline.object))) continue
    const objects = interaction.lifelines.map((lifeline) => ws.model.objects.find((object) => object.id === lifeline.object)!)
    const messages = interactionMessages(interaction).map(({ gate: _gate, connection: _connection, ...message }) => message)
    const drawn: Interaction = { lifelines: interaction.lifelines.map((lifeline) => ({ object: lifeline.object })), fragments: messages }
    // The box the view is of, where it holds every lifeline (#103: a lifeline may be a part nested deeper).
    const owner = view.scope !== undefined && boxes.has(view.scope) && objects.every((object) => holds(ws, view.scope!, object.id)) ? view.scope : undefined
    found[id] = { name: view.name ?? 'Sequence', notation: SYSML_SEQUENCE, ...(owner !== undefined && { owner }), boxes: objects.map((object) => ({ id: object.id, kind: object.kind, name: object.name })), interaction: drawn }
  }
  return found
}

/** Whether a box stands inside another, at any depth. */
function holds(ws: Workspace, outer: string, inner: string): boolean {
  const byId = new Map(ws.model.objects.map((object) => [object.id, object]))
  for (let at = byId.get(inner)?.parent; at !== undefined; at = byId.get(at)?.parent) if (at === outer) return true
  return false
}

/**
 * Messages in the order their successions give (`before`: pairs of indexes, the first before the
 * second), else in the order they come: each time the first that nothing left must precede. A
 * succession that would close a circle is not kept.
 */
export function sysmlMessageOrder<T>(messages: readonly T[], before: readonly (readonly [number, number])[]): T[] {
  const left = messages.map((_, at) => at)
  const order: T[] = []
  const pairs = before.filter(([a, b]) => a !== b && messages[a] !== undefined && messages[b] !== undefined)
  while (left.length > 0) {
    const free = left.find((at) => !pairs.some(([a, b]) => b === at && left.includes(a))) ?? left[0]!
    left.splice(left.indexOf(free), 1)
    order.push(messages[free]!)
  }
  return order
}

/** The successions between named messages as pairs of indexes, by the names each message follows. */
export function sysmlFollowPairs(messages: readonly { name?: string; follows?: readonly string[] }[]): [number, number][] {
  return messages.flatMap((message, at) => (message.follows ?? []).flatMap((name): [number, number][] => {
    const first = messages.findIndex((one) => one.name === name)
    return first < 0 ? [] : [[first, at]]
  }))
}

/** A sequence as the export writes it: the box its messages stand in (none: the top) and its messages in order. */
export interface SysmlSequenceWritten {
  owner: SysmlTreeNode | undefined
  messages: { from: string; to: string; text: string; kind: MessageKind; events?: SysmlMessageEvents; follows?: string[] }[]
}

/** A message's text as SysML writes it: its name quoted where needed. */
const messageText = (text: string) => printSysmlMessage(parseSysmlMessage(text))

/** A message as the export writes it: its event occurrences apart from the messages it follows. */
function message(fragment: Message): SysmlSequenceWritten['messages'][number] {
  const { follows, ...events } = fragment.sysml ?? {}
  return {
    from: fragment.from,
    to: fragment.to,
    text: messageText(fragment.text),
    kind: fragment.kind,
    ...(Object.keys(events).length > 0 && { events }),
    ...(follows !== undefined && follows.length > 0 && { follows }),
  }
}

/** The box all of these stand in, the innermost one; none at the top. */
function around(tree: SysmlTree, ids: string[]): SysmlTreeNode | undefined {
  const chains = ids.map((id) => {
    const chain: SysmlTreeNode[] = []
    for (let at = tree.nodes.get(id)?.parent; at !== undefined; at = at.parent) chain.unshift(at)
    return chain
  })
  let owner: SysmlTreeNode | undefined
  for (let depth = 0; chains.every((chain) => chain[depth] !== undefined && chain[depth] === chains[0]![depth]); depth++) owner = chains[0]![depth]
  return owner
}

/** Whether a node stands around another, at any depth. */
function isAround(outer: SysmlTreeNode, inner: SysmlTreeNode): boolean {
  for (let at = inner.parent; at !== undefined; at = at.parent) if (at === outer) return true
  return false
}

/** The sequences of a diagram (`Diagram.referred`, those drawn as SysML's sequence view) whose lifelines all are boxes of the text. */
export function sysmlSequences(diagram: Diagram, tree: SysmlTree): SysmlSequenceWritten[] {
  return Object.values(diagram.referred ?? {}).flatMap((one) => {
    if (one.notation !== SYSML_SEQUENCE) return []
    const lifelines = one.interaction.lifelines.map((lifeline) => lifeline.object)
    if (lifelines.length === 0 || !lifelines.every((id) => tree.nodes.has(id))) return []
    // The box it is of, where that holds every lifeline (#103: a lifeline nested deeper than the others), else the innermost around them.
    const named = one.owner === undefined ? undefined : tree.nodes.get(one.owner)
    const owner = named !== undefined && lifelines.every((id) => isAround(named, tree.nodes.get(id)!)) ? named : around(tree, lifelines)
    const messages = one.interaction.fragments.flatMap((fragment) =>
      'from' in fragment && tree.nodes.has(fragment.from) && tree.nodes.has(fragment.to)
        ? [message(fragment)]
        : [],
    )
    return messages.length === 0 ? [] : [{ owner, messages }]
  })
}

/**
 * The messages of each owner of sequences, in the order the export writes them (the sequences of one
 * owner one after the other), with their owner: what the package at the end names a message by.
 */
export function sysmlMessagesByOwner(sequences: SysmlSequenceWritten[]): Map<SysmlTreeNode | undefined, SysmlSequenceWritten['messages']> {
  const byOwner = new Map<SysmlTreeNode | undefined, SysmlSequenceWritten['messages']>()
  for (const one of sequences) byOwner.set(one.owner, [...(byOwner.get(one.owner) ?? []), ...one.messages])
  return byOwner
}
