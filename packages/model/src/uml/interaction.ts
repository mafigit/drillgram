import { isTime, keptTiming, timingByIds, timingProblem } from './timing'
import type { StateChange, TimeConstraint } from './timing'
import type { SysmlMessageEvents } from '../sysml/sequence'

// A UML interaction (UML 2.5.1, ch. 17): what a sequence diagram (J107), a communication diagram
// (J112) and a timing diagram (J115, timing.ts) show. It is the workspace's, by an id (`Workspace.interactions`, interactions.ts), and a
// view shows it by naming that id: its lifelines are cards of each such view, so a box stays a
// box; its messages and combined fragments say what happens, top to bottom.
//
// The order of what happens is a tree, as UML has it: the interaction and each operand of a
// combined fragment hold their fragments in order, a message or a combined fragment. A message's
// row is its place when the tree is read top down (`interactionMessages`). Activations are not
// kept: they follow from the messages (`interactionLayout.ts`).
//
// Pure: no workspace here. `sequenceDiagram.ts` puts an interaction on its views.

/**
 * The kinds of message (UML's `MessageSort`, as the issue names them): a synchronous call, an
 * asynchronous message (call or signal), a reply, one that creates its receiver, one that
 * destroys it.
 */
export const MESSAGE_KINDS = ['sync', 'async', 'reply', 'create', 'destroy'] as const
export type MessageKind = (typeof MESSAGE_KINDS)[number]

/** What a kind of message is called in a form and in the key. */
export const MESSAGE_KIND_LABEL: Record<MessageKind, string> = {
  sync: 'Synchronous call',
  async: 'Asynchronous message',
  reply: 'Reply',
  create: 'Create',
  destroy: 'Destroy',
}

/**
 * The operators of a combined fragment this slice draws (UML's `InteractionOperatorKind`): a
 * choice, an option, a loop, parallel operands, a break, a critical region; and `ref`, an
 * interaction use, which names another interaction and has no operands.
 */
export const INTERACTION_OPERATORS = ['alt', 'opt', 'loop', 'par', 'break', 'critical', 'ref'] as const
export type InteractionOperator = (typeof INTERACTION_OPERATORS)[number]

/** One participant: a card of the view, by its box's id. */
export interface Lifeline {
  object: string
  /** On a timing diagram (J115): its band drawn as a value lifeline; absent, as a state line. */
  timeline?: 'value'
}

export interface Message {
  /** Unique in its interaction: `m1`, `m2`, … */
  id: string
  kind: MessageKind
  /** The lifelines it goes from and to, by their boxes' ids; the same one for a message to itself. */
  from: string
  to: string
  /** What it says: "placeOrder()". */
  text: string
  /** The operation of the receiver's class it calls, by its name (UML's `signature`). A name only: never refused. */
  operation?: string
  /** A connection of the model it goes along, which a UML message may have and a step of a C4 flow must. */
  connection?: string
  /** When it is sent, on a timing diagram's time axis (J115); absent, it stands at its row there. */
  at?: number
  /**
   * The gate one of its ends is on (UML 2.5.1, 17.4.3.3, #45), where it crosses the border of a ref
   * or of the interaction it is in. Its lifeline at that end (`from` or `to`) is the one it reaches
   * through the gate, on the other side, so that it is drawn and read as any message.
   */
  gate?: MessageGate
  /**
   * SysML v2's sequence view (SysML 7/10): the event occurrences of its lifelines it starts and ends
   * at (`from driver.turnKey`), by their names in their lifelines, and the messages a succession puts
   * before it, by their names. Kept as SysML's text says them; nothing of UML's reads them.
   */
  sysml?: SysmlMessageEvents
}

/**
 * A message's end on a gate (#45). An actual gate is one of a ref of the interaction the message
 * is in (`ref`): the message goes into the ref (`to`) or comes out of it (`from`). A formal gate
 * is one of the interaction the message is in (no `ref`): the message comes in from where the
 * interaction is used (`from`) or goes out to it (`to`). A ref's actual gate and its interaction's
 * formal gate are the same gate when their names are the same: that binds the message outside
 * the ref to the message inside.
 */
export interface MessageGate {
  end: 'from' | 'to'
  name: string
  /** The ref whose actual gate it is, by the fragment's id; absent: a formal gate. */
  ref?: string
}

/** The ends of a message a gate can be on: its sender's, its receiver's. */
export const GATE_ENDS = ['from', 'to'] as const

/** One operand of a combined fragment: its guard ("[paid]"), and what happens in it, in order. */
export interface InteractionOperand {
  guard?: string
  fragments: InteractionFragment[]
}

export interface CombinedFragment {
  /** Unique in its interaction: `f1`, `f2`, … */
  id: string
  operator: InteractionOperator
  /** At least one, but for `ref`, which has none. */
  operands: InteractionOperand[]
  /** For `ref`: the name of the interaction it refers to. */
  text?: string
  /**
   * For `ref`: the interaction of the workspace it refers to, by its id (J116), when it names one.
   * It opens onto that interaction's sequence diagram, as an interaction use of an overview does.
   */
  interaction?: string
  /**
   * The lifelines it covers, by their boxes' ids. Absent: those its messages go from and to, and
   * every lifeline for a `ref` or a fragment without messages.
   */
  covers?: string[]
}

export type InteractionFragment = Message | CombinedFragment

/**
 * An interaction: its lifelines left to right, and what happens top to bottom. Addressed by its id
 * in the workspace (`Workspace.interactions`); every drawing of it (a sequence diagram, a
 * communication diagram, later a timing diagram and the node of an interaction overview) names it.
 */
export interface Interaction {
  lifelines: Lifeline[]
  fragments: InteractionFragment[]
  /** What a timing diagram (J115) adds: at a time, a lifeline enters a state; in the order of time. */
  stateChanges?: StateChange[]
  /** A timing diagram's duration and time constraints (J115). */
  timeConstraints?: TimeConstraint[]
}

export function isMessage(fragment: InteractionFragment): fragment is Message {
  return 'kind' in fragment
}

export function emptyInteraction(): Interaction {
  return { lifelines: [], fragments: [] }
}

/** A message with its number (1 the first) and, when it is in an operand, which: the fragment's id, the operand from 0. */
export interface PlacedMessage {
  message: Message
  number: number
  fragment?: string
  operand?: number
}

/** Every message in its row, top to bottom, with where it is. */
export function placedMessages(interaction: Interaction): PlacedMessage[] {
  const placed: PlacedMessage[] = []
  const walk = (fragments: readonly InteractionFragment[], within?: { fragment: string; operand: number }) => {
    for (const fragment of fragments) {
      if (isMessage(fragment)) placed.push({ message: fragment, number: placed.length + 1, ...within })
      else fragment.operands.forEach((operand, at) => walk(operand.fragments, { fragment: fragment.id, operand: at }))
    }
  }
  walk(interaction.fragments)
  return placed
}

/** Every message, top to bottom. */
export function interactionMessages(interaction: Interaction): Message[] {
  return placedMessages(interaction).map((placed) => placed.message)
}

/** Every combined fragment, outer ones before those inside them, top to bottom. */
export function combinedFragments(interaction: Interaction): CombinedFragment[] {
  const found: CombinedFragment[] = []
  const walk = (fragments: readonly InteractionFragment[]) => {
    for (const fragment of fragments) {
      if (isMessage(fragment)) continue
      found.push(fragment)
      for (const operand of fragment.operands) walk(operand.fragments)
    }
  }
  walk(interaction.fragments)
  return found
}

/** The combined fragment a fragment of the tree stands in, by id; none at the top. */
export function fragmentAround(interaction: Interaction, id: string): CombinedFragment | undefined {
  return combinedFragments(interaction).find((fragment) => fragment.operands.some((operand) => operand.fragments.some((f) => f.id === id)))
}

/** The lifelines a combined fragment covers: said, else those of its messages, else every one; left to right. */
export function coveredLifelines(interaction: Interaction, fragment: CombinedFragment): string[] {
  const order = interaction.lifelines.map((lifeline) => lifeline.object)
  if (fragment.covers && fragment.covers.length > 0) return order.filter((id) => fragment.covers!.includes(id))
  const inside = interactionMessages({ lifelines: interaction.lifelines, fragments: fragment.operands.flatMap((operand) => operand.fragments) })
  const touched = new Set(inside.flatMap((message) => [message.from, message.to]))
  return touched.size === 0 ? order : order.filter((id) => touched.has(id))
}

/** What a combined fragment is called in lists and the history: "alt", "ref Pay". */
export function fragmentName(fragment: CombinedFragment): string {
  return fragment.operator === 'ref' && fragment.text ? `ref ${fragment.text}` : fragment.operator
}

// Changes. Each gives a new interaction and leaves its input alone; one that cannot apply, or
// changes nothing, gives its input back.

/** The tree with each fragment changed by `change` (`undefined`: taken out), inner ones first. */
function mapTree(
  fragments: readonly InteractionFragment[],
  change: (fragment: InteractionFragment) => InteractionFragment | InteractionFragment[] | undefined,
): InteractionFragment[] {
  return fragments.flatMap((fragment) => {
    const inner = isMessage(fragment) ? fragment : { ...fragment, operands: fragment.operands.map((operand) => ({ ...operand, fragments: mapTree(operand.fragments, change) })) }
    return change(inner) ?? []
  })
}

function nextId(interaction: Interaction, prefix: 'm' | 'f'): string {
  const ids = [...interactionMessages(interaction), ...combinedFragments(interaction)].map((f) => f.id)
  const numbers = ids.map((id) => (id.startsWith(prefix) ? Number(/^.(\d+)$/.exec(id)?.[1] ?? 0) : 0))
  return `${prefix}${Math.max(0, ...numbers) + 1}`
}

const hasLifeline = (interaction: Interaction, object: string) => interaction.lifelines.some((lifeline) => lifeline.object === object)

/** Put a lifeline at another place, 0 the leftmost. */
export function moveLifeline(interaction: Interaction, object: string, position: number): Interaction {
  const from = interaction.lifelines.findIndex((lifeline) => lifeline.object === object)
  if (from === -1 || !Number.isFinite(position)) return interaction
  const to = Math.max(0, Math.min(Math.floor(position), interaction.lifelines.length - 1))
  if (to === from) return interaction
  const rest = interaction.lifelines.filter((_, i) => i !== from)
  return { ...interaction, lifelines: [...rest.slice(0, to), interaction.lifelines[from]!, ...rest.slice(to)] }
}

/** What a message says, as a form or an agent gives it. */
export interface MessageInput {
  kind: MessageKind
  from: string
  to: string
  text: string
  operation?: string
  connection?: string
  /** When it is sent, on a timing diagram (J115). */
  at?: number
}

/** A message tidied: text without spaces around, nothing empty kept. Undefined when it is not one. */
function tidyMessage(id: string, input: MessageInput): Message | undefined {
  const text = input.text.trim()
  if (!(MESSAGE_KINDS as readonly string[]).includes(input.kind) || text === '') return undefined
  if (input.at !== undefined && !isTime(input.at)) return undefined
  const operation = input.operation?.trim()
  const connection = input.connection?.trim()
  return {
    id,
    kind: input.kind,
    from: input.from,
    to: input.to,
    text,
    ...(operation && { operation }),
    ...(connection && { connection }),
    ...(input.at !== undefined && { at: input.at }),
  }
}

/**
 * Where a new message goes: at a row (0 the first; the place a moved message would take), or at
 * the end of an operand of a fragment (from 0); by default last.
 */
export interface MessagePlace {
  position?: number
  fragment?: string
  operand?: number
}

/** Add a message between two lifelines. Refused for an end that is no lifeline and for an empty text. */
export function addMessage(interaction: Interaction, input: MessageInput, place: MessagePlace = {}): Interaction {
  const message = tidyMessage(nextId(interaction, 'm'), input)
  if (!message || !hasLifeline(interaction, message.from) || !hasLifeline(interaction, message.to)) return interaction
  if (place.fragment !== undefined) {
    const into = combinedFragments(interaction).find((fragment) => fragment.id === place.fragment)
    const at = place.operand ?? 0
    if (!into || !into.operands[at]) return interaction
    return {
      ...interaction,
      fragments: mapTree(interaction.fragments, (f) =>
        f.id === into.id && !isMessage(f) ? { ...f, operands: f.operands.map((operand, i) => (i === at ? { ...operand, fragments: [...operand.fragments, message] } : operand)) } : f,
      ),
    }
  }
  const added = { ...interaction, fragments: [...interaction.fragments, message] }
  const rows = interactionMessages(added).length
  return place.position === undefined || !Number.isFinite(place.position) || Math.floor(place.position) >= rows - 1 ? added : moveMessage(added, message.id, place.position)
}

/** A message's changes; `operation` and `connection` `''` take them away, left out they stay. */
export type MessageChanges = Partial<MessageInput>

/** Change what a message says or between which lifelines it goes. Refused for an end that is no lifeline and an empty text. */
export function editMessage(interaction: Interaction, id: string, changes: MessageChanges): Interaction {
  const old = interactionMessages(interaction).find((message) => message.id === id)
  if (!old) return interaction
  const changed = tidyMessage(id, {
    kind: changes.kind ?? old.kind,
    from: changes.from ?? old.from,
    to: changes.to ?? old.to,
    text: changes.text ?? old.text,
    operation: changes.operation ?? old.operation,
    connection: changes.connection ?? old.connection,
    at: changes.at ?? old.at,
  })
  if (!changed || !hasLifeline(interaction, changed.from) || !hasLifeline(interaction, changed.to)) return interaction
  // Its gate (#45) stays: the lifeline at that end is the one it reaches through it.
  const kept: Message = old.gate ? { ...changed, gate: old.gate } : changed
  if (JSON.stringify(kept) === JSON.stringify(old)) return interaction
  return { ...interaction, fragments: mapTree(interaction.fragments, (f) => (f.id === id ? kept : f)) }
}

/**
 * Put a message at another row (0 the first), where it takes the place of the message that is
 * there and joins the operand that one is in: moved up, before it; moved down, after it.
 */
export function moveMessage(interaction: Interaction, id: string, position: number): Interaction {
  const rows = interactionMessages(interaction)
  const from = rows.findIndex((message) => message.id === id)
  if (from === -1 || !Number.isFinite(position)) return interaction
  const to = Math.max(0, Math.min(Math.floor(position), rows.length - 1))
  if (to === from) return interaction
  const message = rows[from]!
  const rest = rows.filter((_, i) => i !== from)
  const [anchor, after] = to < from ? [rest[to]!, false] : [rest[to - 1]!, true]
  const without = mapTree(interaction.fragments, (f) => (f.id === id ? undefined : f))
  return { ...interaction, fragments: mapTree(without, (f) => (f.id !== anchor.id ? f : after ? [f, message] : [message, f])) }
}

/** Delete a message. A fragment it was in stays. */
export function removeMessage(interaction: Interaction, id: string): Interaction {
  if (!interactionMessages(interaction).some((message) => message.id === id)) return interaction
  return { ...interaction, fragments: mapTree(interaction.fragments, (f) => (f.id === id ? undefined : f)) }
}

/** An operand of a new combined fragment: its guard and the messages that go into it, by id. */
export interface OperandInput {
  guard?: string
  messages: readonly string[]
}

/** What else a combined fragment says: the interaction a `ref` names, the lifelines it covers. */
export interface FragmentDetails {
  text?: string
  covers?: readonly string[]
  /** A `ref`'s interaction, by its id (J116); left out on any other operator. */
  interaction?: string
}

/** How an interaction's id looks: `interaction-1`. A ref fragment and a node of an interaction overview name one by it (J116). */
export const INTERACTION_ID = /^[A-Za-z0-9_-]+$/

/** An interaction's id as kept: trimmed; none for what is no id. */
const interactionIdOf = (value: unknown): string | undefined => {
  const id = typeof value === 'string' ? value.trim() : ''
  return INTERACTION_ID.test(id) ? id : undefined
}

/**
 * Add a combined fragment around messages: each operand takes the messages it names, out of
 * wherever they were, in their order. It stands where the first of them stood; one around none
 * (a `ref`) comes last. Refused for an unknown operator, a `ref` without a text, any other
 * without operands, a message that is not there or named twice, and lifelines it cannot cover.
 */
export function addFragment(interaction: Interaction, operator: InteractionOperator, operands: readonly OperandInput[], details: FragmentDetails = {}): Interaction {
  if (!(INTERACTION_OPERATORS as readonly string[]).includes(operator)) return interaction
  const text = details.text?.trim()
  if (operator === 'ref' ? !text || operands.length > 0 : operands.length === 0) return interaction
  const rows = interactionMessages(interaction)
  const named = operands.flatMap((operand) => operand.messages)
  if (new Set(named).size !== named.length || named.some((id) => !rows.some((message) => message.id === id))) return interaction
  const covers = details.covers?.filter((id) => hasLifeline(interaction, id))
  if (details.covers && covers!.length !== details.covers.length) return interaction
  const byId = new Map(rows.map((message) => [message.id, message]))
  const ordered = (ids: readonly string[]) => rows.filter((message) => ids.includes(message.id)).map((message) => byId.get(message.id)!)
  const fragment: CombinedFragment = {
    id: nextId(interaction, 'f'),
    operator,
    operands: operands.map((operand) => {
      const guard = operand.guard?.trim()
      return { ...(guard && { guard }), fragments: ordered(operand.messages) }
    }),
    ...(text && { text }),
    ...(operator === 'ref' && interactionIdOf(details.interaction) && { interaction: interactionIdOf(details.interaction) }),
    ...(covers && covers.length > 0 && { covers }),
  }
  const first = rows.find((message) => named.includes(message.id))
  if (!first) return { ...interaction, fragments: [...interaction.fragments, fragment] }
  const taken = new Set(named)
  // The fragment takes the first message's place, then the messages leave theirs.
  const placed = mapTree(interaction.fragments, (f) => (f.id === first.id ? [fragment, f] : f))
  const outside = (fragments: InteractionFragment[]): InteractionFragment[] =>
    fragments.flatMap((f): InteractionFragment[] => {
      if (f === fragment) return [f]
      if (isMessage(f)) return taken.has(f.id) ? [] : [f]
      return [{ ...f, operands: f.operands.map((operand) => ({ ...operand, fragments: outside(operand.fragments) })) }]
    })
  return { ...interaction, fragments: outside(placed) }
}

/** A combined fragment's changes: its operator, the guard of each operand in order (`''` takes one away), its text, the lifelines it covers (`[]`: as its messages say). */
export interface FragmentChanges {
  operator?: InteractionOperator
  guards?: readonly string[]
  text?: string
  covers?: readonly string[]
  /** A `ref`'s interaction, by its id (J116); `''` takes it away. */
  interaction?: string
}

/** Change a combined fragment. Refused for a `ref` without a text, and for an operator that does not fit its operands. */
export function editFragment(interaction: Interaction, id: string, changes: FragmentChanges): Interaction {
  const old = combinedFragments(interaction).find((fragment) => fragment.id === id)
  if (!old) return interaction
  const operator = changes.operator ?? old.operator
  if (!(INTERACTION_OPERATORS as readonly string[]).includes(operator) || (operator === 'ref') !== (old.operator === 'ref')) return interaction
  const text = (changes.text ?? old.text)?.trim()
  if (operator === 'ref' && !text) return interaction
  const covers = changes.covers === undefined ? old.covers : changes.covers.filter((object) => hasLifeline(interaction, object))
  const refersTo = changes.interaction === undefined ? old.interaction : changes.interaction.trim() === '' ? undefined : interactionIdOf(changes.interaction)
  if (changes.interaction !== undefined && changes.interaction.trim() !== '' && refersTo === undefined) return interaction
  const changed: CombinedFragment = {
    id,
    operator,
    operands: old.operands.map((operand, i) => {
      const said = changes.guards?.[i]
      if (said === undefined) return operand
      const { guard: _old, ...rest } = operand
      return said.trim() === '' ? rest : { ...rest, guard: said.trim() }
    }),
    ...(text && { text }),
    ...(operator === 'ref' && refersTo !== undefined && { interaction: refersTo }),
    ...(covers && covers.length > 0 && { covers: [...covers] }),
  }
  if (JSON.stringify(changed) === JSON.stringify(old)) return interaction
  return { ...interaction, fragments: mapTree(interaction.fragments, (f) => (f.id === id ? changed : f)) }
}

/** Delete a combined fragment: what happens in its operands stays, in its place; a message on a gate of a ref deleted is on none. */
export function removeFragment(interaction: Interaction, id: string): Interaction {
  if (!combinedFragments(interaction).some((fragment) => fragment.id === id)) return interaction
  return {
    ...interaction,
    fragments: mapTree(interaction.fragments, (f) => {
      if (!isMessage(f)) return f.id === id ? f.operands.flatMap((operand): InteractionFragment[] => operand.fragments) : f
      if (f.gate?.ref !== id) return f
      const { gate: _gone, ...rest } = f
      return rest
    }),
  }
}

/**
 * The interaction for the cards a view has now (`cards`, in their order on the view) and the
 * connections of the model: a card is a lifeline, one that is gone takes its messages along; a
 * message forgets a connection that is gone. The same object when nothing changes.
 */
export function keptInteraction(interaction: Interaction, cards: readonly string[], connections: ReadonlySet<string>): Interaction {
  const on = new Set(cards)
  const kept = interaction.lifelines.filter((lifeline) => on.has(lifeline.object))
  const known = new Set(kept.map((lifeline) => lifeline.object))
  const lifelines = [...kept, ...cards.filter((id) => !known.has(id)).map((object) => ({ object }))]
  const stays = new Set(lifelines.map((lifeline) => lifeline.object))
  let changed = lifelines.length !== interaction.lifelines.length || lifelines.some((lifeline, i) => lifeline.object !== interaction.lifelines[i]?.object)
  const fragments = mapTree(interaction.fragments, (f) => {
    if (!isMessage(f)) {
      if (!f.covers || f.covers.every((id) => stays.has(id))) return f
      changed = true
      const { covers, ...rest } = f
      const left = covers.filter((id) => stays.has(id))
      return left.length > 0 ? { ...rest, covers: left } : rest
    }
    if (!stays.has(f.from) || !stays.has(f.to)) {
      changed = true
      return undefined
    }
    if (f.connection !== undefined && !connections.has(f.connection)) {
      changed = true
      const { connection: _gone, ...rest } = f
      return rest
    }
    return f
  })
  // A timing diagram's state changes and constraints (J115) go with their lifelines.
  return keptTiming(changed ? { ...interaction, lifelines, fragments } : interaction, stays)
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown) => typeof value === 'string' && value.trim() !== ''

/**
 * What is not well formed in an interaction, in words; `undefined` when it is. `lifelines`: the
 * ids it may have as lifelines (the cards of its view, the elements of a diagram). UML's rules
 * (a reply without its call, a message after a destroy) are never refused.
 */
export function interactionProblem(value: unknown, lifelines: ReadonlySet<string>): string | undefined {
  if (!isObject(value) || !Array.isArray(value.lifelines) || !Array.isArray(value.fragments)) return 'is no interaction'
  const objects = new Set<string>()
  for (const lifeline of value.lifelines as unknown[]) {
    if (!isObject(lifeline) || typeof lifeline.object !== 'string') return 'has an invalid lifeline'
    if (lifeline.timeline !== undefined && lifeline.timeline !== 'value') return `has a lifeline drawn in an unknown way: ${lifeline.object}`
    if (!lifelines.has(lifeline.object)) return `has a lifeline that is no card of it: ${lifeline.object}`
    if (objects.has(lifeline.object)) return `has two lifelines of ${lifeline.object}`
    objects.add(lifeline.object)
  }
  const ids = new Set<string>()
  const refs = new Set<string>()
  const gated: { id: string; ref: string }[] = []
  const check = (fragments: unknown): string | undefined => {
    if (!Array.isArray(fragments)) return 'has invalid fragments'
    for (const f of fragments as unknown[]) {
      if (!isObject(f) || typeof f.id !== 'string' || f.id === '') return 'has a fragment without an id'
      if (ids.has(f.id)) return `has two fragments with the id ${f.id}`
      ids.add(f.id)
      if ('kind' in f) {
        if (!(MESSAGE_KINDS as readonly unknown[]).includes(f.kind)) return `has a message of an unknown kind: ${String(f.kind)}`
        if (typeof f.from !== 'string' || !objects.has(f.from) || typeof f.to !== 'string' || !objects.has(f.to)) return `has a message between what are no lifelines of it: ${f.id}`
        if (!isText(f.text)) return `has a message without text: ${f.id}`
        if (f.operation !== undefined && !isText(f.operation)) return `has a message with an invalid operation: ${f.id}`
        if (f.connection !== undefined && !isText(f.connection)) return `has a message with an invalid connection: ${f.id}`
        if (f.at !== undefined && !isTime(f.at)) return `has a message at an invalid time: ${f.id}`
        // SysML's: the event occurrences it starts and ends at, what it follows, that it is written with no ends (#103).
        if (f.sysml !== undefined && (!isObject(f.sysml) || Object.entries(f.sysml).some(([end, name]) => end !== 'follows' && !(end === 'byEvents' && name === true) && (!['fromEvent', 'toEvent'].includes(end) || !isText(name))))) {
          return `has a message with an invalid event occurrence: ${f.id}`
        }
        if (isObject(f.sysml) && f.sysml.follows !== undefined && (!Array.isArray(f.sysml.follows) || f.sysml.follows.length === 0 || !f.sysml.follows.every(isText))) return `has a message that follows what is no message's name: ${f.id}`
        if (f.gate !== undefined) {
          const gate = f.gate
          if (!isObject(gate) || !(GATE_ENDS as readonly unknown[]).includes(gate.end) || !isText(gate.name)) return `has a message on an invalid gate: ${f.id}`
          if (gate.ref !== undefined && typeof gate.ref !== 'string') return `has a message on an invalid gate: ${f.id}`
          if (typeof gate.ref === 'string') gated.push({ id: f.id, ref: gate.ref })
        }
        continue
      }
      if (f.operator === 'ref') refs.add(f.id)
      if (!(INTERACTION_OPERATORS as readonly unknown[]).includes(f.operator)) return `has a fragment with an unknown operator: ${String(f.operator)}`
      if (!Array.isArray(f.operands)) return `has a fragment without operands: ${f.id}`
      if (f.operator === 'ref' ? f.operands.length > 0 || !isText(f.text) : f.operands.length === 0) return `has an invalid ${String(f.operator)} fragment: ${f.id}`
      if (f.text !== undefined && !isText(f.text)) return `has a fragment with an invalid text: ${f.id}`
      if (f.interaction !== undefined && f.operator !== 'ref') return `has a fragment that names an interaction and is no ref: ${f.id}`
      if (f.interaction !== undefined && (typeof f.interaction !== 'string' || !INTERACTION_ID.test(f.interaction))) return `has a fragment that names an interaction by an invalid id: ${f.id}`
      if (f.covers !== undefined && (!Array.isArray(f.covers) || f.covers.length === 0 || f.covers.some((id) => typeof id !== 'string' || !objects.has(id)))) {
        return `has a fragment that covers what are no lifelines of it: ${f.id}`
      }
      for (const operand of f.operands as unknown[]) {
        if (!isObject(operand)) return `has an invalid operand in ${f.id}`
        if (operand.guard !== undefined && !isText(operand.guard)) return `has an operand with an invalid guard in ${f.id}`
        const inner = check(operand.fragments)
        if (inner) return inner
      }
    }
    return undefined
  }
  const problem = check(value.fragments)
  if (problem) return problem
  const loose = gated.find((one) => !refs.has(one.ref))
  if (loose) return `has a message on a gate of what is no ref of it: ${loose.id}`
  return timingProblem(value, objects)
}

/** The interaction with its lifelines named otherwise (`idOf`): for a diagram, whose elements have their own ids. */
export function interactionByIds(interaction: Interaction, idOf: (id: string) => string): Interaction {
  const renamed = (items: readonly InteractionFragment[]): InteractionFragment[] =>
    items.map((item) =>
      isMessage(item)
        ? { ...item, from: idOf(item.from), to: idOf(item.to) }
        : { ...item, operands: item.operands.map((operand) => ({ ...operand, fragments: renamed(operand.fragments) })), ...(item.covers && { covers: item.covers.map(idOf) }) },
    )
  return {
    lifelines: interaction.lifelines.map((lifeline) => ({ ...lifeline, object: idOf(lifeline.object) })),
    fragments: renamed(interaction.fragments),
    ...timingByIds(interaction, idOf),
  }
}
