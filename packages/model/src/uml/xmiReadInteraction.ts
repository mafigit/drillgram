import type { DiagramElement, ElementKind, ReferredInteraction } from '../diagram/model'
import { ELEMENT_KINDS } from '../diagram/model'
import type { CombinedFragment, Interaction, InteractionFragment, InteractionOperator, Lifeline, Message, MessageGate, MessageKind } from './interaction'
import { INTERACTION_OPERATORS, isMessage } from './interaction'
import type { StateChange, TimeConstraint } from './timing'
import { xmiChildren, xmiRef, xmiRefs, xmiTypeOf, xmiWalk } from './xmiDom'
import type { XmiElement } from './xmiDom'
import { MESSAGE_SORT, XMI_INTERACTION_ID, boundsText, referredInteraction } from './xmiInteraction'
import { defined, valueText } from './xmiRead'
import type { XmiTree } from './xmiRead'
import { tableOf } from '../own'

// An interaction read from XMI (#37), the other way of xmiInteraction.ts: its lifelines, and its
// messages in the order their sending occurrences stand, with the combined fragments and their
// operands around them, an interaction use as a `ref`; and what a timing diagram says (#42).
//
// - In Drillgram's own file a lifeline is its box's (its id says which, after the interaction's),
//   and a message's, a fragment's, a state change's and a constraint's ids are in theirs or kept in
//   Drillgram's extension, with what UML has no place for.
// - In another tool's file each lifeline becomes a box of its name, its messages and fragments are
//   numbered (`m1`, `f1`), as its state changes and constraints are (`s1`, `c1`); a message without
//   a name says its sort.
// - A timing diagram (UML 2.5.1, 17.12): a state invariant is a state change of the lifeline it
//   covers, its state what its invariant says (or the state it constrains, or its name; one that
//   says none is counted, `stateless`). When things happen: a time constraint whose interval is one
//   time (both bounds literals of the same number) fixes it for what it constrains. What it does
//   not fix follows the order of the file: a message one later than what is before it (in
//   Drillgram's own file at its row, as the model has it), a state invariant or an occurrence at
//   the time of what is before it, the first at 0. Any other time or duration constraint is a
//   constraint of the lifeline its first element covers, from that element's time (to its second's,
//   a duration), its text its interval's bounds `{min..max}`.
// - Files Drillgram wrote before (#42) kept a timing diagram's parts in its extension: read so
//   when they are there.
// - A message with an end on a gate (#45: a formal gate of its interaction, an actual gate of an
//   interaction use in it) keeps that gate, by its name (else its message's), and as the lifeline
//   at that end the one it reaches through the gate: in Drillgram's own file the one its extension
//   says; else the lifeline at the other end of the message on the matching gate (the formal gate
//   of the interaction the use refers to; the actual gate of a use that refers to this one, the
//   first), as this interaction's lifeline of that name, or one added for it. A message whose gate
//   binds to no such message is skipped (`skipped`). It stands where its end on a lifeline does.

const KINDS: Record<string, MessageKind> = tableOf(Object.fromEntries(Object.entries(MESSAGE_SORT).map(([kind, sort]) => [sort, kind as MessageKind])))

/** The `drillgram` element of Drillgram's extension of an element; what it says, `{}` when none. */
const extension = (element: XmiElement) =>
  element.children.find((child) => child.local === 'Extension' && child.attributes.extender === 'Drillgram')?.children.find((child) => child.local === 'drillgram')
const kept = (element: XmiElement) => extension(element)?.attributes ?? {}

const isKind = (kind: string | undefined): kind is ElementKind => (ELEMENT_KINDS as readonly string[]).includes(kind ?? '')

/**
 * Whether an element is an occurrence on a lifeline at a message's end, not a gate: whatever a tool
 * calls it (UML's MessageOccurrenceSpecification; Enterprise Architect writes a plain
 * OccurrenceSpecification, Visual Paradigm an EventOccurrence), it is a fragment on a lifeline.
 */
const isOccurrence = (element: XmiElement | undefined) => element !== undefined && element.local === 'fragment' && xmiTypeOf(element) !== 'Gate'

/**
 * The messages of an interaction by the occurrences at their ends: by the occurrence's `message`
 * when it names one (UML's), else by the message's `sendEvent` and `receiveEvent` (Enterprise
 * Architect's and Visual Paradigm's occurrences name no message).
 */
function messagesByEnd(messages: ReadonlyMap<string, XmiElement>): (fragment: XmiElement) => XmiElement | undefined {
  const byEnd = new Map<string, XmiElement>()
  for (const message of messages.values()) {
    for (const end of ['sendEvent', 'receiveEvent']) {
      const id = xmiRef(message, end)
      if (id !== undefined && !byEnd.has(id)) byEnd.set(id, message)
    }
  }
  return (fragment) => messages.get(xmiRef(fragment, 'message') ?? '') ?? byEnd.get(fragment.id ?? '')
}

/** The end of a message that stands among the fragments: its sending occurrence, else (sent from a gate) its receiving one (#45). */
export function firstOccurrence(message: XmiElement, tree: XmiTree): string | undefined {
  const send = xmiRef(message, 'sendEvent')
  return isOccurrence(tree.byId.get(send ?? '')) ? send : xmiRef(message, 'receiveEvent')
}

/** A gate's name (UML 2.5.1, 17.4.3.3): its own, else its message's. */
const gateName = (gate: XmiElement, tree: XmiTree) => gate.attributes.name ?? tree.byId.get(xmiRef(gate, 'message') ?? '')?.attributes.name ?? ''

/** The interaction an element stands in. */
function interactionAround(element: XmiElement): XmiElement | undefined {
  for (let at = element.parent; at; at = at.parent) if (xmiTypeOf(at) === 'Interaction') return at
  return undefined
}

/** A gate, with the interaction its message is one of. */
interface Gated {
  gate: XmiElement
  interaction: XmiElement | undefined
}
/** Gates by their names, those of one name in the order of the file. */
type GatesByName = Map<string, Gated[]>

/** What a map has for a key, made and kept when it has none yet. */
function keptIn<Key, Value>(known: { get: (key: Key) => Value | undefined; set: (key: Key, value: Value) => unknown }, key: Key, make: () => Value): Value {
  let value = known.get(key)
  if (value === undefined) known.set(key, (value = make()))
  return value
}

/** The gates of a file and the messages at them, each looked for once: every message on a gate asks for one of them. */
interface Gates {
  /** The formal gates of the interaction a use refers to, by the use: a use may have many gates. */
  formal: Map<XmiElement, GatesByName>
  /** The same by the interaction: many uses may refer to one. */
  formalOf: Map<XmiElement, GatesByName>
  /** The actual gates of the uses of an interaction, by the interaction's id. */
  actual?: Map<string | undefined, GatesByName>
  /** The messages of an interaction by the ids at their ends, the first at each. */
  messages: Map<XmiElement, Map<string | undefined, XmiElement>>
}
const GATES = new WeakMap<XmiTree, Gates>()
const gatesIn = (tree: XmiTree): Gates => keptIn(GATES, tree, () => ({ formal: new Map(), formalOf: new Map(), messages: new Map() }))

const addGate = (gates: GatesByName, one: Gated, tree: XmiTree) => void keptIn(gates, gateName(one.gate, tree), () => []).push(one)

/** The formal gates of the interaction a use refers to, by their names. */
const formalGates = (use: XmiElement, tree: XmiTree): GatesByName =>
  keptIn(gatesIn(tree).formal, use, () => {
    const interaction = tree.byId.get(xmiRef(use, 'refersTo') ?? '')
    if (!interaction) return new Map()
    return keptIn(gatesIn(tree).formalOf, interaction, () => {
      const gates: GatesByName = new Map()
      for (const gate of xmiChildren(interaction, 'formalGate')) addGate(gates, { gate, interaction }, tree)
      return gates
    })
  })

/** The actual gates of every use of the interaction of an id, by their names. */
function actualGates(id: string | undefined, tree: XmiTree): GatesByName | undefined {
  const gates = gatesIn(tree)
  if (!gates.actual) {
    gates.actual = new Map()
    for (const use of xmiWalk(tree.model)) {
      if (xmiTypeOf(use) !== 'InteractionUse') continue
      const ofInteraction = keptIn(gates.actual, xmiRef(use, 'refersTo'), () => new Map())
      const interaction = interactionAround(use)
      for (const gate of xmiChildren(use, 'actualGate')) addGate(ofInteraction, { gate, interaction }, tree)
    }
  }
  return gates.actual.get(id)
}

/** The message whose end a gate is, among the messages of the interaction that has it. */
function messageAt({ gate, interaction }: Gated, tree: XmiTree): XmiElement | undefined {
  const said = tree.byId.get(xmiRef(gate, 'message') ?? '')
  if (said || !interaction) return said
  const messages = keptIn(gatesIn(tree).messages, interaction, () => {
    const byEnd = new Map<string | undefined, XmiElement>()
    for (const message of xmiChildren(interaction, 'message')) for (const end of ['sendEvent', 'receiveEvent']) keptIn(byEnd, xmiRef(message, end), () => message)
    return byEnd
  })
  return messages.get(gate.id)
}

/**
 * The lifeline a message on a gate reaches through it (#45): that of the other end of the message on
 * the matching gate (same name) on the other side, an actual gate's in the interaction its use refers
 * to, a formal gate's in an interaction that uses this one (the first). None when nothing matches.
 */
function farLifeline(gate: XmiElement, tree: XmiTree): XmiElement | undefined {
  const owner = gate.parent
  const type = owner && xmiTypeOf(owner)
  const across = type === 'InteractionUse' ? formalGates(owner!, tree) : type === 'Interaction' ? actualGates(owner!.id, tree) : undefined
  for (const other of across?.get(gateName(gate, tree)) ?? []) {
    const message = messageAt(other, tree)
    if (!message) continue
    const end = xmiRef(message, 'sendEvent') === other.gate.id ? 'receiveEvent' : 'sendEvent'
    const occurrence = tree.byId.get(xmiRef(message, end) ?? '')
    const lifeline = isOccurrence(occurrence) ? tree.byId.get(xmiRef(occurrence!, 'covered') ?? '') : undefined
    if (lifeline && xmiTypeOf(lifeline) === 'Lifeline') return lifeline
  }
  return undefined
}

export function readXmiInteraction(
  node: XmiElement,
  tree: XmiTree,
  options: { own: boolean; idOf?: (id: string) => string; prefix?: string },
): { interaction: Interaction; elements: DiagramElement[]; boxes: ReferredInteraction['boxes']; skipped: number; lost: number; stateless: number; messages: number } {
  const lifelineIds = xmiChildren(node, 'lifeline')
  const ownPrefix = `${options.prefix ?? XMI_INTERACTION_ID}-`
  const boxOf = new Map<string, string>()
  const elements: DiagramElement[] = []
  const boxes: ReferredInteraction['boxes'] = []
  /** The first lifeline of each name. */
  const named = new Map<string, XmiElement>()
  for (const lifeline of lifelineIds) {
    const id = lifeline.id ?? ''
    keptIn(named, lifeline.attributes.name ?? '', () => lifeline)
    const represented = tree.byId.get(xmiRef(lifeline, 'represents') ?? '')
    if (options.own) {
      const box = id.slice(`${ownPrefix}lifeline-`.length)
      boxOf.set(id, box)
      const kind = kept(lifeline).kind
      boxes.push({ id: box, kind: isKind(kind) ? kind : 'box', name: lifeline.attributes.name ?? box })
    } else {
      const box = options.idOf!(id)
      boxOf.set(id, box)
      elements.push({ id: box, kind: 'box', name: lifeline.attributes.name ?? represented?.attributes.name ?? box })
      boxes.push({ id: box, kind: 'box', name: elements.at(-1)!.name })
    }
  }
  const messages = new Map(xmiChildren(node, 'message').map((message) => [message.id ?? '', message]))
  const messageOf = messagesByEnd(messages)
  const covering = (element: XmiElement | undefined) => boxOf.get(xmiRef(element ?? node, 'covered') ?? '')
  const ownId = (element: XmiElement) => kept(element).id ?? (element.id ?? '').slice(ownPrefix.length)
  const timing = timesOf(node, tree, messageOf, options.own)

  // The lifelines a message on a gate reaches that are not this interaction's (#45), added after its own.
  const added = new Set<string>()
  const reached = (gate: XmiElement, keep: Record<string, string>): string | undefined => {
    if (options.own && keep.gateLifeline !== undefined) return keep.gateLifeline
    const far = farLifeline(gate, tree)
    if (!far) return undefined
    const name = far.attributes.name ?? ''
    const same = named.get(name)
    if (same) return boxOf.get(same.id ?? '')
    const box = options.own ? (boxOf.get(far.id ?? '') ?? (far.id ?? '').replace(/^.*-lifeline-/, '')) : options.idOf!(far.id ?? '')
    if (!added.has(box)) {
      added.add(box)
      if (!options.own) elements.push({ id: box, kind: 'box', name: name || box })
      boxes.push({ id: box, kind: 'box', name: name || box })
    }
    return box
  }
  let skipped = 0
  // The messages none of whose ends is an occurrence on a lifeline of the interaction.
  let lost = 0
  const gateOf = (message: XmiElement) => [xmiRef(message, 'sendEvent'), xmiRef(message, 'receiveEvent')].some((id) => xmiTypeOf(tree.byId.get(id ?? '') ?? message) === 'Gate')
  // The uses' ids a message on an actual gate names, given when the use is read, which may be after it.
  const useIds = new Map<string, string>()

  const emitted = new Set<string>()
  let [messageCount, fragmentCount] = [0, 0]
  const message = (element: XmiElement): Message | undefined => {
    const keep = options.own ? kept(element) : {}
    const [send, receive] = [tree.byId.get(xmiRef(element, 'sendEvent') ?? ''), tree.byId.get(xmiRef(element, 'receiveEvent') ?? '')]
    const onGate = [send, receive].findIndex((end) => end !== undefined && xmiTypeOf(end) === 'Gate')
    const gateElement = onGate === -1 ? undefined : [send, receive][onGate]!
    const gate: MessageGate | undefined = gateElement && defined({ end: onGate === 0 ? ('from' as const) : ('to' as const), name: gateName(gateElement, tree), ref: gateElement.parent && xmiTypeOf(gateElement.parent) === 'InteractionUse' ? gateElement.parent.id : undefined })
    const through = gateElement && reached(gateElement, keep)
    const from = gate?.end === 'from' ? through : covering(send)
    const to = gate?.end === 'to' ? through : covering(receive)
    if (from === undefined || to === undefined) {
      if (gate) skipped++
      return undefined
    }
    const sort = element.attributes.messageSort ?? 'synchCall'
    const signature = tree.byId.get(xmiRef(element, 'signature') ?? '')
    return defined({
      id: options.own ? ownId(element) : `m${++messageCount}`,
      kind: KINDS[sort] ?? (sort === 'asynchSignal' ? 'async' : 'sync'),
      from,
      to,
      text: element.attributes.name ?? sort,
      operation: keep.operation ?? signature?.attributes.name,
      connection: keep.connection,
      at: timeOf(keep.at) ?? timing.messageAt.get(element.id ?? ''),
      gate,
    }) as Message
  }

  const fragments = (owner: XmiElement): InteractionFragment[] =>
    xmiChildren(owner, 'fragment').flatMap((fragment): InteractionFragment[] => {
      const type = xmiTypeOf(fragment)
      const said = messageOf(fragment)
      if (said || type === 'MessageOccurrenceSpecification' || type === 'DestructionOccurrenceSpecification') {
        const id = said?.id ?? ''
        if (!said || emitted.has(id) || firstOccurrence(said, tree) !== fragment.id) return []
        emitted.add(id)
        const read = message(said)
        if (!read && !gateOf(said)) lost++
        return read ? [read] : []
      }
      const covers = xmiRefs(fragment, 'covered').map((id) => boxOf.get(id)).filter((id): id is string => id !== undefined)
      const keep = options.own ? kept(fragment) : {}
      if (type === 'InteractionUse') {
        const id = options.own ? ownId(fragment) : `f${++fragmentCount}`
        useIds.set(fragment.id ?? '', id)
        const refersTo = xmiRef(fragment, 'refersTo')
        const refers = tree.byId.get(refersTo ?? '')
        // In Drillgram's own file, the interaction of the workspace it names (J116), by its id (one of its
        // name only, written as UML asks one, names none); in another tool's, the interaction of the file
        // it refers to (#43), by its id as read.
        const interaction = options.own ? (refers && kept(refers).role === 'nameOnly' ? undefined : referredInteraction(refersTo)) : refers && xmiTypeOf(refers) === 'Interaction' && refers.id !== undefined ? options.idOf?.(refers.id) : undefined
        return [defined({ id, operator: 'ref' as const, operands: [], text: fragment.attributes.name ?? refers?.attributes.name ?? 'ref', interaction, covers: covers.length > 0 ? covers : undefined }) as CombinedFragment]
      }
      if (type !== 'CombinedFragment') return []
      const operator = fragment.attributes.interactionOperator ?? 'seq'
      if (!(INTERACTION_OPERATORS as readonly string[]).includes(operator)) return []
      const id = options.own ? ownId(fragment) : `f${++fragmentCount}`
      return [
        defined({
          id,
          operator: operator as InteractionOperator,
          operands: xmiChildren(fragment, 'operand').map((operand) =>
            defined({ guard: valueText(operand.children.find((child) => child.local === 'guard')?.children.find((child) => child.local === 'specification'), tree), fragments: fragments(operand) }),
          ),
          text: keep.text,
          covers: covers.length > 0 ? covers : undefined,
        }) as CombinedFragment,
      ]
    })

  // What a timing diagram adds (J115): as UML says it, or as Drillgram kept it in files written before #42.
  const parts = options.own ? (extension(node)?.children ?? []) : []
  const keptChanges = parts
    .filter((part) => part.local === 'stateChange')
    .map((part): StateChange => ({ id: part.attributes.id ?? '', lifeline: part.attributes.lifeline ?? '', at: timeOf(part.attributes.at) ?? 0, state: part.attributes.state ?? '' }))
  const keptConstraints = parts
    .filter((part) => part.local === 'timeConstraint')
    .map((part): TimeConstraint => defined({ id: part.attributes.id ?? '', lifeline: part.attributes.lifeline ?? '', from: timeOf(part.attributes.from) ?? 0, to: timeOf(part.attributes.to), text: part.attributes.text ?? '' }))

  let changeCount = 0
  let stateless = 0
  const read: StateChange[] = []
  for (const invariant of timing.invariants) {
    const lifeline = covering(invariant)
    const state = stateOf(invariant, tree)
    if (state === undefined) stateless++
    if (lifeline === undefined || state === undefined) continue
    const at = timing.at.get(invariant.id ?? '') ?? 0
    const change = { id: options.own ? ownId(invariant) : `s${++changeCount}`, lifeline, at, state }
    // Another tool's: one state of a lifeline at a time, the later one.
    const same = options.own ? -1 : read.findIndex((one) => one.lifeline === lifeline && one.at === at)
    if (same === -1) read.push(change)
    else read[same] = { ...change, id: read[same]!.id }
  }
  const stateChanges = keptChanges.length > 0 ? keptChanges : read.map((change, order) => ({ change, order })).sort((a, b) => a.change.at - b.change.at || a.order - b.order).map(({ change }) => change)

  let constraintCount = 0
  const constraints = timing.constraints.flatMap((rule): TimeConstraint[] => {
    const [first, second] = rule.constrained.map((id) => tree.byId.get(id))
    const lifeline = covering(first)
    const from = timing.at.get(first?.id ?? '')
    if (lifeline === undefined || from === undefined) return []
    const until = rule.duration ? (timing.at.get(second?.id ?? '') ?? from) : undefined
    const [start, end] = until !== undefined && until < from ? [until, from] : [from, until]
    const text = (options.own ? kept(rule.node).text : undefined) ?? boundsText(rule.bounds)
    return [defined({ id: options.own ? ownId(rule.node) : `c${++constraintCount}`, lifeline, from: start, to: end, text })]
  })
  const timeConstraints = keptConstraints.length > 0 ? keptConstraints : constraints

  const walked = fragments(node)
  for (const [id, one] of messages) if (!emitted.has(id) && !gateOf(one)) lost++
  const lifelines = [
    ...lifelineIds.map((one): Lifeline => {
      const timeline = options.own && kept(one).timeline === 'value' ? ('value' as const) : undefined
      return defined({ object: boxOf.get(one.id ?? '')!, timeline })
    }),
    ...[...added].map((object): Lifeline => ({ object })),
  ]
  // A message on an actual gate names its use by the use's id as read (#45); one on a gate of a use
  // of another interaction is on a formal gate of none.
  const withUses = (items: readonly InteractionFragment[]): InteractionFragment[] =>
    items.map((item) => {
      if (!isMessage(item)) return item.operands.length === 0 ? item : { ...item, operands: item.operands.map((operand) => ({ ...operand, fragments: withUses(operand.fragments) })) }
      if (item.gate?.ref === undefined) return item
      const ref = useIds.get(item.gate.ref)
      return { ...item, gate: ref === undefined ? { end: item.gate.end, name: item.gate.name } : { ...item.gate, ref } }
    })
  return {
    skipped,
    lost,
    stateless,
    messages: countMessages(walked),
    interaction: defined({
      lifelines,
      fragments: withUses(walked),
      stateChanges: stateChanges.length > 0 ? stateChanges : undefined,
      timeConstraints: timeConstraints.length > 0 ? timeConstraints : undefined,
    }),
    elements,
    boxes,
  }
}

/** What a time or duration constraint of an interaction says that is no fixing of a time: what it constrains, the bounds of its interval. */
interface ConstraintRead {
  node: XmiElement
  duration: boolean
  constrained: string[]
  bounds: string[]
}

/**
 * When everything in an interaction happens: the times its time constraints fix, the rest from the
 * order of its fragments; its state invariants in order; the times of the messages that have one
 * of their own; its other time and duration constraints.
 */
function timesOf(node: XmiElement, tree: XmiTree, messageOf: (fragment: XmiElement) => XmiElement | undefined, own: boolean) {
  const fixed = new Map<string, number>()
  const constraints: ConstraintRead[] = []
  for (const rule of xmiChildren(node, 'ownedRule')) {
    const type = xmiTypeOf(rule)
    if (type !== 'TimeConstraint' && type !== 'DurationConstraint') continue
    const interval = rule.children.find((child) => child.local === 'specification')
    const [min, max] = ['min', 'max'].map((bound) => tree.byId.get(xmiRef(interval ?? rule, bound) ?? ''))
    const expression = (bound: XmiElement | undefined) => bound?.children.find((child) => child.local === 'expr')
    const number = (bound: XmiElement | undefined) => {
      const said = expression(bound)
      return said && /^Literal(Integer|Real|UnlimitedNatural)$/.test(xmiTypeOf(said) ?? '') ? timeOf(valueText(said, tree)) : undefined
    }
    const constrained = xmiRefs(rule, 'constrainedElement')
    const at = number(min)
    if (type === 'TimeConstraint' && at !== undefined && number(max) === at) {
      for (const id of constrained) fixed.set(id, at)
      continue
    }
    const text = (bound: XmiElement | undefined) => valueText(expression(bound), tree) ?? valueText(bound, tree) ?? ''
    const bounds = !min && !max ? [rule.attributes.name ?? ''] : min === max || !max ? [text(min)] : !min ? [text(max)] : [text(min), text(max)]
    constraints.push({ node: rule, duration: type === 'DurationConstraint', constrained, bounds })
  }

  const at = new Map<string, number>()
  const messageAt = new Map<string, number>()
  const invariants: XmiElement[] = []
  let [now, row] = [0, 0]
  const walk = (owner: XmiElement) => {
    for (const fragment of xmiChildren(owner, 'fragment')) {
      const type = xmiTypeOf(fragment)
      const id = fragment.id ?? ''
      if (type === 'CombinedFragment') {
        for (const operand of xmiChildren(fragment, 'operand')) walk(operand)
        continue
      }
      const message = messageOf(fragment)
      if (message || type === 'MessageOccurrenceSpecification' || type === 'DestructionOccurrenceSpecification') {
        if (message && firstOccurrence(message, tree) === id) {
          row++
          const given = fixed.get(id)
          const time = given ?? (own ? row : now + 1)
          // Another tool's message at another time than its row says it; Drillgram's own only when its time is fixed.
          if (given !== undefined || (!own && time !== row)) messageAt.set(message.id ?? '', time)
          at.set(id, time)
          now = time
          continue
        }
        const sent = message && at.get(firstOccurrence(message, tree) ?? '')
        at.set(id, fixed.get(id) ?? sent ?? now)
        continue
      }
      if (type === 'StateInvariant' || type === 'OccurrenceSpecification') {
        const time = fixed.get(id) ?? now
        at.set(id, time)
        now = time
        if (type === 'StateInvariant') invariants.push(fragment)
      }
    }
  }
  walk(node)
  return { at, messageAt, invariants, constraints }
}

/** The state a state invariant says: its invariant's text, else the state it constrains, else its name. */
function stateOf(invariant: XmiElement, tree: XmiTree): string | undefined {
  const constraint = invariant.children.find((child) => child.local === 'invariant')
  const said = valueText(constraint?.children.find((child) => child.local === 'specification'), tree)
  const state = xmiRefs(constraint ?? invariant, 'constrainedElement')
    .map((id) => tree.byId.get(id))
    .find((one) => one !== undefined && xmiTypeOf(one) === 'State')
  const name = said ?? state?.attributes.name ?? invariant.attributes.name
  return name === undefined || name.trim() === '' ? undefined : name
}

/** A time as Drillgram writes it (J115); none for what is no number. */
function timeOf(said: string | undefined): number | undefined {
  if (said === undefined || said.trim() === '') return undefined
  const time = Number(said)
  return Number.isFinite(time) ? time : undefined
}

/** How many messages fragments hold, those in combined fragments too. */
function countMessages(fragments: readonly InteractionFragment[]): number {
  return fragments.reduce((sum, one) => sum + (isMessage(one) ? 1 : one.operands.reduce((inner, operand) => inner + countMessages(operand.fragments), 0)), 0)
}
