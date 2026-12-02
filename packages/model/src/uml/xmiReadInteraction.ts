import type { DiagramElement } from '../diagram/model'
import type { CombinedFragment, Interaction, InteractionFragment, InteractionOperator, Lifeline, Message, MessageKind } from './interaction'
import { INTERACTION_OPERATORS } from './interaction'
import type { StateChange, TimeConstraint } from './timing'
import { xmiChildren, xmiRef, xmiRefs, xmiTypeOf } from './xmiDom'
import type { XmiElement } from './xmiDom'
import { MESSAGE_SORT, XMI_INTERACTION_ID, referredInteraction } from './xmiInteraction'
import { defined, valueText } from './xmiRead'
import type { XmiTree } from './xmiRead'

// An interaction read from XMI (#37), the other way of xmiInteraction.ts: its lifelines, and its
// messages in the order their sending occurrences stand, with the combined fragments and their
// operands around them, an interaction use as a `ref`.
//
// - In Drillgram's own file a lifeline is its box's (its id says which), and a message's and a
//   fragment's ids are in theirs or kept in Drillgram's extension, with what UML has no place for.
// - In another tool's file each lifeline becomes a box of its name, its messages and fragments are
//   numbered (`m1`, `f1`); a message without a name says its sort.

const KINDS: Record<string, MessageKind> = Object.fromEntries(Object.entries(MESSAGE_SORT).map(([kind, sort]) => [sort, kind as MessageKind]))

/** The `drillgram` element of Drillgram's extension of an element; what it says, `{}` when none. */
const extension = (element: XmiElement) =>
  element.children.find((child) => child.local === 'Extension' && child.attributes.extender === 'Drillgram')?.children.find((child) => child.local === 'drillgram')
const kept = (element: XmiElement) => extension(element)?.attributes ?? {}

export function readXmiInteraction(
  node: XmiElement,
  tree: XmiTree,
  options: { own: boolean; idOf?: (id: string) => string },
): { interaction: Interaction; elements: DiagramElement[] } {
  const lifelineIds = xmiChildren(node, 'lifeline')
  const ownPrefix = `${XMI_INTERACTION_ID}-`
  const boxOf = new Map<string, string>()
  const elements: DiagramElement[] = []
  for (const lifeline of lifelineIds) {
    const id = lifeline.id ?? ''
    if (options.own) boxOf.set(id, id.slice(`${ownPrefix}lifeline-`.length))
    else {
      const box = options.idOf!(id)
      boxOf.set(id, box)
      const represented = tree.byId.get(xmiRef(lifeline, 'represents') ?? '')
      elements.push({ id: box, kind: 'box', name: lifeline.attributes.name ?? represented?.attributes.name ?? box })
    }
  }
  const messages = new Map(xmiChildren(node, 'message').map((message) => [message.id ?? '', message]))
  const covering = (id: string | undefined) => boxOf.get(xmiRef(tree.byId.get(id ?? '') ?? node, 'covered') ?? '')
  const emitted = new Set<string>()
  let [messageCount, fragmentCount] = [0, 0]
  const ownId = (element: XmiElement) => kept(element).id ?? (element.id ?? '').slice(ownPrefix.length)

  const message = (element: XmiElement): Message | undefined => {
    const from = covering(xmiRef(element, 'sendEvent'))
    const to = covering(xmiRef(element, 'receiveEvent'))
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
      at: timeOf(keep.at),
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
      const id = options.own ? ownId(fragment) : `f${++fragmentCount}`
      if (type === 'InteractionUse') {
        const refersTo = xmiRef(fragment, 'refersTo')
        const refers = tree.byId.get(refersTo ?? '')
        // In Drillgram's own file, the interaction of the workspace it names (J116), by its id.
        const interaction = options.own ? referredInteraction(refersTo) : undefined
        return [defined({ id, operator: 'ref' as const, operands: [], text: fragment.attributes.name ?? refers?.attributes.name ?? 'ref', interaction, covers: covers.length > 0 ? covers : undefined }) as CombinedFragment]
      }
      if (type !== 'CombinedFragment') return []
      const operator = fragment.attributes.interactionOperator ?? 'seq'
      if (!(INTERACTION_OPERATORS as readonly string[]).includes(operator)) return []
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

  // What a timing diagram adds (J115), as Drillgram keeps it in its own file.
  const parts = options.own ? (extension(node)?.children ?? []) : []
  const stateChanges = parts
    .filter((part) => part.local === 'stateChange')
    .map((part): StateChange => ({ id: part.attributes.id ?? '', lifeline: part.attributes.lifeline ?? '', at: timeOf(part.attributes.at) ?? 0, state: part.attributes.state ?? '' }))
  const timeConstraints = parts
    .filter((part) => part.local === 'timeConstraint')
    .map((part): TimeConstraint => defined({ id: part.attributes.id ?? '', lifeline: part.attributes.lifeline ?? '', from: timeOf(part.attributes.from) ?? 0, to: timeOf(part.attributes.to), text: part.attributes.text ?? '' }))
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
  }
}

/** A time as Drillgram writes it (J115); none for what is no number. */
function timeOf(said: string | undefined): number | undefined {
  if (said === undefined || said.trim() === '') return undefined
  const time = Number(said)
  return Number.isFinite(time) ? time : undefined
}
