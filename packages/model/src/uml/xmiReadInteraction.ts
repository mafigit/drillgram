import type { DiagramElement, ElementKind, ReferredInteraction } from '../diagram/model'
import { ELEMENT_KINDS } from '../diagram/model'
import type { CombinedFragment, Interaction, InteractionFragment, InteractionOperator, Lifeline, Message, MessageKind } from './interaction'
import { INTERACTION_OPERATORS } from './interaction'
import type { StateChange, TimeConstraint } from './timing'
import { xmiChildren, xmiRef, xmiRefs, xmiTypeOf } from './xmiDom'
import type { XmiElement } from './xmiDom'
import { MESSAGE_SORT, XMI_INTERACTION_ID, boundsText, referredInteraction } from './xmiInteraction'
import { defined, valueText } from './xmiRead'
import type { XmiTree } from './xmiRead'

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
//   covers, its state what its invariant says (or the state it constrains, or its name). When things
//   happen: a time constraint whose interval is one time (both bounds literals of the same number)
//   fixes it for what it constrains. What it does not fix follows the order of the file: a message
//   one later than what is before it (in Drillgram's own file at its row, as the model has it), a
//   state invariant or an occurrence at the time of what is before it, the first at 0. Any other
//   time or duration constraint is a constraint of the lifeline its first element covers, from that
//   element's time (to its second's, a duration), its text its interval's bounds `{min..max}`.
// - Files Drillgram wrote before (#42) kept a timing diagram's parts in its extension: read so
//   when they are there.

const KINDS: Record<string, MessageKind> = Object.fromEntries(Object.entries(MESSAGE_SORT).map(([kind, sort]) => [sort, kind as MessageKind]))

/** The `drillgram` element of Drillgram's extension of an element; what it says, `{}` when none. */
const extension = (element: XmiElement) =>
  element.children.find((child) => child.local === 'Extension' && child.attributes.extender === 'Drillgram')?.children.find((child) => child.local === 'drillgram')
const kept = (element: XmiElement) => extension(element)?.attributes ?? {}

const isKind = (kind: string | undefined): kind is ElementKind => (ELEMENT_KINDS as readonly string[]).includes(kind ?? '')

export function readXmiInteraction(
  node: XmiElement,
  tree: XmiTree,
  options: { own: boolean; idOf?: (id: string) => string; prefix?: string },
): { interaction: Interaction; elements: DiagramElement[]; boxes: ReferredInteraction['boxes'] } {
  const lifelineIds = xmiChildren(node, 'lifeline')
  const ownPrefix = `${options.prefix ?? XMI_INTERACTION_ID}-`
  const boxOf = new Map<string, string>()
  const elements: DiagramElement[] = []
  const boxes: ReferredInteraction['boxes'] = []
  for (const lifeline of lifelineIds) {
    const id = lifeline.id ?? ''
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
  const covering = (element: XmiElement | undefined) => boxOf.get(xmiRef(element ?? node, 'covered') ?? '')
  const ownId = (element: XmiElement) => kept(element).id ?? (element.id ?? '').slice(ownPrefix.length)
  const timing = timesOf(node, tree, messages, options.own)

  const emitted = new Set<string>()
  let [messageCount, fragmentCount] = [0, 0]
  const message = (element: XmiElement): Message | undefined => {
    const from = covering(tree.byId.get(xmiRef(element, 'sendEvent') ?? ''))
    const to = covering(tree.byId.get(xmiRef(element, 'receiveEvent') ?? ''))
    if (from === undefined || to === undefined) return undefined
    const keep = options.own ? kept(element) : {}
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
    }) as Message
  }

  const fragments = (owner: XmiElement): InteractionFragment[] =>
    xmiChildren(owner, 'fragment').flatMap((fragment): InteractionFragment[] => {
      const type = xmiTypeOf(fragment)
      if (type === 'MessageOccurrenceSpecification' || type === 'DestructionOccurrenceSpecification') {
        const id = xmiRef(fragment, 'message') ?? ''
        const said = messages.get(id)
        if (!said || emitted.has(id) || xmiRef(said, 'sendEvent') !== fragment.id) return []
        emitted.add(id)
        const read = message(said)
        return read ? [read] : []
      }
      const covers = xmiRefs(fragment, 'covered').map((id) => boxOf.get(id)).filter((id): id is string => id !== undefined)
      const keep = options.own ? kept(fragment) : {}
      if (type === 'InteractionUse') {
        const id = options.own ? ownId(fragment) : `f${++fragmentCount}`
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
  const read: StateChange[] = []
  for (const invariant of timing.invariants) {
    const lifeline = covering(invariant)
    const state = stateOf(invariant, tree)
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

  const lifelines = lifelineIds.map((one): Lifeline => {
    const timeline = options.own && kept(one).timeline === 'value' ? ('value' as const) : undefined
    return defined({ object: boxOf.get(one.id ?? '')!, timeline })
  })
  return {
    interaction: defined({
      lifelines,
      fragments: fragments(node),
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
function timesOf(node: XmiElement, tree: XmiTree, messages: ReadonlyMap<string, XmiElement>, own: boolean) {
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
      if (type === 'MessageOccurrenceSpecification' || type === 'DestructionOccurrenceSpecification') {
        const message = messages.get(xmiRef(fragment, 'message') ?? '')
        if (message && xmiRef(message, 'sendEvent') === id) {
          row++
          const given = fixed.get(id)
          const time = given ?? (own ? row : now + 1)
          // Another tool's message at another time than its row says it; Drillgram's own only when its time is fixed.
          if (given !== undefined || (!own && time !== row)) messageAt.set(message.id ?? '', time)
          at.set(id, time)
          now = time
          continue
        }
        const sent = message && at.get(xmiRef(message, 'sendEvent') ?? '')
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
    .find((one) => xmiTypeOf(one!) === 'State')
  const name = said ?? state?.attributes.name ?? invariant.attributes.name
  return name === undefined || name.trim() === '' ? undefined : name
}

/** A time as Drillgram writes it (J115); none for what is no number. */
function timeOf(said: string | undefined): number | undefined {
  if (said === undefined || said.trim() === '') return undefined
  const time = Number(said)
  return Number.isFinite(time) ? time : undefined
}
