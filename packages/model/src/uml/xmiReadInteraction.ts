import type { DiagramElement } from '../diagram/model'
import type { CombinedFragment, Interaction, InteractionFragment, InteractionOperator, Message, MessageKind } from './interaction'
import { INTERACTION_OPERATORS } from './interaction'
import { xmiChildren, xmiRef, xmiRefs, xmiTypeOf } from './xmiDom'
import type { XmiElement } from './xmiDom'
import { MESSAGE_SORT, XMI_INTERACTION_ID } from './xmiInteraction'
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

const kept = (element: XmiElement) =>
  element.children.find((child) => child.local === 'Extension' && child.attributes.extender === 'Drillgram')?.children.find((child) => child.local === 'drillgram')?.attributes ?? {}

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
        const refers = tree.byId.get(xmiRef(fragment, 'refersTo') ?? '')
        return [defined({ id, operator: 'ref' as const, operands: [], text: fragment.attributes.name ?? refers?.attributes.name ?? 'ref', covers: covers.length > 0 ? covers : undefined }) as CombinedFragment]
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

  return { interaction: { lifelines: lifelineIds.map((one) => ({ object: boxOf.get(one.id ?? '')! })), fragments: fragments(node) }, elements }
}
