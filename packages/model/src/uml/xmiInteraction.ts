import { combinedFragments, isMessage } from './interaction'
import type { Interaction, InteractionFragment, Message, MessageKind } from './interaction'
import { xmiBody } from './xmiParts'
import { UML_TYPE_METACLASSES, xmlName } from './xmiWrite'
import type { XmiContext, XmiMapper, XmiNode } from './xmiWrite'

// A sequence diagram's interaction in XMI 2.5.1 (UML 6/15, J107; its mapping #37, part A). The
// interaction is the diagram's (`Diagram.interaction`), no box: this mapping takes no box and no
// line, and writes it from the diagram.
//
// - A `uml:Interaction` named as the diagram. Each lifeline represents a property of it (UML's way
//   of a lifeline for a part), typed by its box when that is written as a classifier, named as the box.
// - A message is a `uml:Message` of its sort (`messageSort`) between two occurrences on the
//   lifelines it goes from and to (`uml:MessageOccurrenceSpecification`, the destroyed one's a
//   `uml:DestructionOccurrenceSpecification`), which stand in order where the message is. A call
//   names the operation of its receiver's class it calls (`signature`), when the class has it.
// - A combined fragment is a `uml:CombinedFragment` of its operator, its operands with their guards
//   (`uml:InteractionConstraint`); a `ref` a `uml:InteractionUse` named as the interaction it refers
//   to. One that names an interaction of the workspace by its id (J116) refers to it (`refersTo`): a
//   `uml:Interaction` of that name beside the diagram's, whose id says the workspace's
//   (`drillgram-referred-<id>`), and no more of it, since the diagram holds only its own. What a
//   fragment covers is `covered`, when it says.
// - The ids are the file's (`drillgram-interaction-…`); the message's and the fragment's own are in
//   them, or in Drillgram's extension when they are no XML names. So is the connection a message
//   goes along, and an operation its receiver's class does not have.
// - What a timing diagram adds (J115) is Drillgram's extension: a value lifeline's `timeline`, a
//   message's time (`at`), and the interaction's state changes and duration and time constraints
//   as its `stateChange` and `timeConstraint` parts. UML has them as state invariants and
//   constraints on observations, which no slice writes yet.

export const XMI_INTERACTION_ID = 'drillgram-interaction'

/** UML's sort of each kind of message. */
export const MESSAGE_SORT: Readonly<Record<MessageKind, string>> = {
  sync: 'synchCall',
  async: 'asynchCall',
  reply: 'reply',
  create: 'createMessage',
  destroy: 'deleteMessage',
}

/** The id of a lifeline, by its box. */
export const lifelineXmiId = (box: string) => `${XMI_INTERACTION_ID}-lifeline-${box}`

/** The id of the interaction a `ref` refers to, by its id in the workspace (J116); and that id back from it. */
const REFERRED = 'drillgram-referred-'
export const referredXmiId = (interaction: string) => `${REFERRED}${interaction}`
export const referredInteraction = (xmiId: string | undefined) => (xmiId?.startsWith(REFERRED) ? xmiId.slice(REFERRED.length) : undefined)

/** The interactions a diagram's own refers to by its refs, by their ids in the workspace: this mapping writes them. */
export const referredByRefs = (interaction: Interaction | undefined): ReadonlySet<string> =>
  new Set(interaction ? combinedFragments(interaction).flatMap((fragment) => (fragment.operator === 'ref' && fragment.interaction !== undefined ? [fragment.interaction] : [])) : [])

/** A message's or a fragment's own id made fit for an id of the file: what XML has no place for is `_`. */
export const xmiIdPart = (id: string) => id.replace(/[^A-Za-z0-9_.-]/g, '_')

function written(context: XmiContext): XmiNode[] {
  const interaction = context.diagram.interaction
  if (!interaction) return []
  const name = (box: string) => context.boxOf(box)?.name
  const properties = interaction.lifelines.map((lifeline): XmiNode => ({
    tag: 'ownedAttribute',
    attributes: {
      'xmi:type': 'uml:Property',
      'xmi:id': `${XMI_INTERACTION_ID}-part-${lifeline.object}`,
      name: name(lifeline.object),
      type: UML_TYPE_METACLASSES.includes(context.metaclassOf(lifeline.object) ?? '') ? lifeline.object : undefined,
    },
  }))
  const lifelines = interaction.lifelines.map((lifeline): XmiNode => ({
    tag: 'lifeline',
    attributes: { 'xmi:type': 'uml:Lifeline', 'xmi:id': lifelineXmiId(lifeline.object), name: name(lifeline.object), represents: `${XMI_INTERACTION_ID}-part-${lifeline.object}` },
    drillgram: { timeline: lifeline.timeline },
  }))
  const messages: XmiNode[] = []
  // The interactions the refs name (J116), once each, by the name the first gives it.
  const referred = new Map<string, XmiNode>()
  // A message's and a fragment's ids, one each, their own in them; kept aside when changed to fit.
  const taken = new Set<string>()
  const idOf = (own: string) => {
    const base = `${XMI_INTERACTION_ID}-${xmiIdPart(own)}`
    let id = base
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
    taken.add(id)
    return { id, kept: id === `${XMI_INTERACTION_ID}-${own}` ? undefined : own }
  }

  /** The operation of the receiver's class a call names, by its id; none when the class has none of that name. */
  const signature = (message: Message) => {
    if (message.operation === undefined) return undefined
    const receiver = context.boxOf(message.to)
    const at = receiver?.uml?.operations?.findIndex((operation) => operation.name === message.operation) ?? -1
    return at >= 0 && UML_TYPE_METACLASSES.includes(context.metaclassOf(message.to) ?? '') ? `${message.to}.operation.${at + 1}` : undefined
  }

  const fragments = (list: readonly InteractionFragment[]): XmiNode[] =>
    list.flatMap((fragment): XmiNode[] => {
      const { id, kept: own } = idOf(fragment.id)
      if (isMessage(fragment)) {
        const [send, receive] = [`${id}-send`, `${id}-receive`]
        const operation = signature(fragment)
        messages.push({
          tag: 'message',
          attributes: { 'xmi:type': 'uml:Message', 'xmi:id': id, name: fragment.text, messageSort: MESSAGE_SORT[fragment.kind], sendEvent: send, receiveEvent: receive, signature: operation },
          drillgram: {
            id: own,
            operation: operation === undefined ? fragment.operation : undefined,
            connection: fragment.connection,
            at: fragment.at === undefined ? undefined : String(fragment.at),
          },
        })
        const occurrence = (occurrenceId: string, lifeline: string, type: string): XmiNode => ({
          tag: 'fragment',
          attributes: { 'xmi:type': `uml:${type}`, 'xmi:id': occurrenceId, covered: lifelineXmiId(lifeline), message: id },
        })
        return [
          occurrence(send, fragment.from, 'MessageOccurrenceSpecification'),
          occurrence(receive, fragment.to, fragment.kind === 'destroy' ? 'DestructionOccurrenceSpecification' : 'MessageOccurrenceSpecification'),
        ]
      }
      const covered = fragment.covers?.map(lifelineXmiId).join(' ') || undefined
      if (fragment.operator === 'ref') {
        const refersTo = fragment.interaction === undefined ? undefined : referredXmiId(fragment.interaction)
        if (refersTo !== undefined && !referred.has(refersTo)) {
          referred.set(refersTo, { tag: 'packagedElement', attributes: { 'xmi:type': 'uml:Interaction', 'xmi:id': refersTo, name: fragment.text } })
        }
        return [
          {
            tag: 'fragment',
            attributes: { 'xmi:type': 'uml:InteractionUse', 'xmi:id': id, name: fragment.text, covered, refersTo },
            drillgram: { id: own },
          },
        ]
      }
      return [
        {
          tag: 'fragment',
          attributes: { 'xmi:type': 'uml:CombinedFragment', 'xmi:id': id, interactionOperator: fragment.operator, covered },
          drillgram: { id: own, text: fragment.text },
          children: fragment.operands.map((operand, at): XmiNode => {
            const operandId = `${id}-operand-${at + 1}`
            return {
              tag: 'operand',
              attributes: { 'xmi:type': 'uml:InteractionOperand', 'xmi:id': operandId },
              children: [
                ...(operand.guard === undefined
                  ? []
                  : [
                      {
                        tag: 'guard',
                        attributes: { 'xmi:type': 'uml:InteractionConstraint', 'xmi:id': `${operandId}-guard` },
                        children: [{ tag: 'specification', attributes: { 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': `${operandId}-guard-specification` }, children: [xmiBody(operand.guard)] }],
                      },
                    ]),
                ...fragments(operand.fragments),
              ],
            }
          }),
        },
      ]
    })

  const all = fragments(interaction.fragments)
  // A timing diagram's (J115): kept by Drillgram, in the order the interaction has them.
  const timing: XmiNode[] = [
    ...(interaction.stateChanges ?? []).map((change): XmiNode => ({ tag: 'stateChange', attributes: { id: change.id, lifeline: change.lifeline, at: String(change.at), state: change.state } })),
    ...(interaction.timeConstraints ?? []).map((constraint): XmiNode => ({
      tag: 'timeConstraint',
      attributes: { id: constraint.id, lifeline: constraint.lifeline, from: String(constraint.from), to: constraint.to === undefined ? undefined : String(constraint.to), text: constraint.text },
    })),
  ]
  return [
    {
      tag: 'packagedElement',
      attributes: { 'xmi:type': 'uml:Interaction', 'xmi:id': XMI_INTERACTION_ID, name: context.diagram.title },
      children: [...properties, ...lifelines, ...all, ...messages],
      drillgramParts: timing.length > 0 ? timing : undefined,
    },
    ...referred.values(),
  ]
}

/** A sequence diagram's interaction: written from the diagram, no box or line of its own. */
export const xmiInteractionMapper: XmiMapper = {
  name: "a sequence diagram's interaction",
  takesElement: () => false,
  metaclass: () => 'Interaction',
  takesRelationship: () => false,
  write: (_part, context) => written(context),
}
