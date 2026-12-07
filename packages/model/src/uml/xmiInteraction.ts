import type { ElementKind } from '../diagram/model'
import { combinedFragments, isMessage, placedMessages } from './interaction'
import type { Interaction, InteractionFragment, Message, MessageKind } from './interaction'
import type { TimeConstraint } from './timing'
import { xmiBody } from './xmiParts'
import { UML_TYPE_METACLASSES } from './xmiWrite'
import type { XmiContext, XmiMapper, XmiNode } from './xmiWrite'

// A sequence diagram's interaction in XMI 2.5.1 (UML 6/15, J107; its mapping #37, part A), and every
// interaction the diagram names, whole (#42). The interaction is the diagram's
// (`Diagram.interaction`), no box: this mapping takes no box and no line, and writes it from the
// diagram.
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
//   `uml:Interaction` beside the diagram's, whose id says the workspace's
//   (`drillgram-referred-<id>`). What a fragment covers is `covered`, when it says.
// - The interactions the diagram names (`Diagram.referred`: an overview's nodes and the refs, #42)
//   are written whole, the same way, each once, beside the diagram's; one it names but does not
//   carry (not there, or empty) by its name only.
// - A timing diagram's (J115, #42) is UML's (UML 2.5.1, 17.12 and 8.4): a state change is a
//   `uml:StateInvariant` on its lifeline whose invariant says the state; when a thing happens (a
//   state change, a message sent at a time, the ends of a constraint) a `uml:TimeConstraint` of the
//   interaction fixes, its interval one `uml:TimeExpression` of the time (a literal). A duration
//   constraint is a `uml:DurationConstraint` between two occurrences (`uml:OccurrenceSpecification`)
//   on its lifeline at its times, a time constraint a `uml:TimeConstraint` on one; its text `{a..b}`
//   the bounds of its interval (`uml:Duration`s, `uml:TimeExpression`s of opaque expressions). The
//   time expressions and durations are packaged in the model, as intervals only refer to them. The
//   state invariants and occurrences stand among the messages in the order of time.
// - The ids are the file's (`drillgram-interaction-…`, `drillgram-referred-<id>-…`); the own ids of
//   a message, a fragment, a state change and a constraint are in them, or in Drillgram's extension
//   when they are no XML names. So is the connection a message goes along, an operation its
//   receiver's class does not have, a value lifeline's `timeline`, the kind of a box a lifeline of a
//   named interaction is (no box of the diagram), and a constraint's text that its bounds do not say.

export const XMI_INTERACTION_ID = 'drillgram-interaction'

/** UML's sort of each kind of message. */
export const MESSAGE_SORT: Readonly<Record<MessageKind, string>> = {
  sync: 'synchCall',
  async: 'asynchCall',
  reply: 'reply',
  create: 'createMessage',
  destroy: 'deleteMessage',
}

/** The id of a lifeline, by the interaction's id in the file and its box. */
export const lifelineXmiId = (box: string, interaction = XMI_INTERACTION_ID) => `${interaction}-lifeline-${box}`

/** The id of the interaction a `ref` refers to, by its id in the workspace (J116); and that id back from it. */
const REFERRED = 'drillgram-referred-'
export const referredXmiId = (interaction: string) => `${REFERRED}${interaction}`
export const referredInteraction = (xmiId: string | undefined) => (xmiId?.startsWith(REFERRED) ? xmiId.slice(REFERRED.length) : undefined)

/** The interactions refs of the diagram's interactions name, by their ids in the workspace, and those it carries whole: this mapping writes them. */
export const referredByRefs = (diagram: { interaction?: Interaction; referred?: Readonly<Record<string, { interaction: Interaction }>> }): ReadonlySet<string> =>
  new Set([
    ...Object.keys(diagram.referred ?? {}),
    ...[diagram.interaction, ...Object.values(diagram.referred ?? {}).map((one) => one.interaction)].flatMap((interaction) =>
      interaction ? combinedFragments(interaction).flatMap((fragment) => (fragment.operator === 'ref' && fragment.interaction !== undefined ? [fragment.interaction] : [])) : [],
    ),
  ])

/** A message's or a fragment's own id made fit for an id of the file: what XML has no place for is `_`. */
export const xmiIdPart = (id: string) => id.replace(/[^A-Za-z0-9_.-]/g, '_')

/** A constraint's text as the bounds of its interval: `{t..t+3}` is `t` and `t+3`, `{t = 4}` one bound; none when the bounds cannot say it as it is. */
export function timeConstraintBounds(text: string): [string] | [string, string] | undefined {
  if (!text.startsWith('{') || !text.endsWith('}') || text.length < 2) return undefined
  const inner = text.slice(1, -1)
  const at = inner.indexOf('..')
  const bounds: [string] | [string, string] = at === -1 ? [inner] : [inner.slice(0, at), inner.slice(at + 2)]
  return bounds.every((bound) => bound !== '' && bound === bound.trim()) ? bounds : undefined
}

/** A time or duration constraint's text from the bounds of its interval. */
export const boundsText = (bounds: readonly string[]) => `{${bounds.join('..')}}`

/** A time as a literal of UML: an integer one, else a real one. */
const literal = (id: string, time: number): XmiNode =>
  Number.isSafeInteger(time)
    ? { tag: 'expr', attributes: { 'xmi:type': 'uml:LiteralInteger', 'xmi:id': id, value: String(time) } }
    : { tag: 'expr', attributes: { 'xmi:type': 'uml:LiteralReal', 'xmi:id': id, value: String(time) } }

/** What an interaction is written with besides itself: the diagram's boxes and how a lifeline's box is named and typed. */
interface Boxes {
  name: (box: string) => string | undefined
  /** The box itself as the type of the property a lifeline represents, when it is written as a classifier. */
  type: (box: string) => string | undefined
  /** The kind of a box that is no box of the diagram, kept in Drillgram's extension (a named interaction's). */
  kind?: (box: string) => ElementKind | undefined
  /** The operation of the receiver's class a call names, by its id. */
  signature: (message: Message) => string | undefined
}

/** An interaction written whole as the `uml:Interaction` of id `xmiId`, and the time expressions and durations it refers to. */
function interactionNode(xmiId: string, name: string | undefined, interaction: Interaction, boxes: Boxes, referred: Map<string, XmiNode>): XmiNode[] {
  const part = (box: string) => `${xmiId}-part-${box}`
  const lifelineId = (box: string) => lifelineXmiId(box, xmiId)
  const properties = interaction.lifelines.map((lifeline): XmiNode => ({
    tag: 'ownedAttribute',
    attributes: { 'xmi:type': 'uml:Property', 'xmi:id': part(lifeline.object), name: boxes.name(lifeline.object), type: boxes.type(lifeline.object) },
  }))
  const lifelines = interaction.lifelines.map((lifeline): XmiNode => {
    const kind = boxes.kind?.(lifeline.object)
    return {
      tag: 'lifeline',
      attributes: { 'xmi:type': 'uml:Lifeline', 'xmi:id': lifelineId(lifeline.object), name: boxes.name(lifeline.object), represents: part(lifeline.object) },
      drillgram: { timeline: lifeline.timeline, kind: kind === 'box' ? undefined : kind },
    }
  })
  const messages: XmiNode[] = []
  const rules: XmiNode[] = []
  const packaged: XmiNode[] = []
  // A message's, a fragment's, a state change's and a constraint's ids, one each, their own in them; kept aside when changed to fit.
  const taken = new Set<string>()
  const idOf = (own: string) => {
    const base = `${xmiId}-${xmiIdPart(own)}`
    let id = base
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
    taken.add(id)
    return { id, kept: id === `${xmiId}-${own}` ? undefined : own }
  }
  /** That an element happens at a time: a time constraint of the interaction, its interval one time expression of it. */
  const fixedAt = (element: string, time: number) => {
    const expression = `${element}-at-time`
    rules.push({
      tag: 'ownedRule',
      attributes: { 'xmi:type': 'uml:TimeConstraint', 'xmi:id': `${element}-at`, constrainedElement: element },
      children: [{ tag: 'specification', attributes: { 'xmi:type': 'uml:TimeInterval', 'xmi:id': `${element}-at-interval`, min: expression, max: expression } }],
    })
    packaged.push({ tag: 'packagedElement', attributes: { 'xmi:type': 'uml:TimeExpression', 'xmi:id': expression }, children: [literal(`${expression}-value`, time)] })
  }

  // The gates (#45): the interaction's formal gates, each ref's actual gates by the ref's own id.
  const formalGates: XmiNode[] = []
  const actualGates = new Map<string, XmiNode[]>()
  const gatesOf = (ref: string) => actualGates.get(ref) ?? actualGates.set(ref, []).get(ref)!

  const fragments = (list: readonly InteractionFragment[]): XmiNode[] =>
    list.flatMap((fragment): XmiNode[] => {
      const { id, kept: own } = idOf(fragment.id)
      if (isMessage(fragment)) {
        // An end on a gate (#45) is that gate, a formal gate of the interaction or an actual gate of
        // its ref, named as the gate; the lifeline it reaches through it is in Drillgram's extension.
        const gate = fragment.gate
        const gateId = `${id}-gate`
        const [send, receive] = [gate?.end === 'from' ? gateId : `${id}-send`, gate?.end === 'to' ? gateId : `${id}-receive`]
        if (gate) (gate.ref === undefined ? formalGates : gatesOf(gate.ref)).push({ tag: gate.ref === undefined ? 'formalGate' : 'actualGate', attributes: { 'xmi:type': 'uml:Gate', 'xmi:id': gateId, name: gate.name, message: id } })
        const operation = boxes.signature(fragment)
        messages.push({
          tag: 'message',
          attributes: { 'xmi:type': 'uml:Message', 'xmi:id': id, name: fragment.text, messageSort: MESSAGE_SORT[fragment.kind], sendEvent: send, receiveEvent: receive, signature: operation },
          drillgram: { id: own, operation: operation === undefined ? fragment.operation : undefined, connection: fragment.connection, gateLifeline: gate && fragment[gate.end] },
        })
        if (fragment.at !== undefined) fixedAt(gate?.end === 'from' ? receive : send, fragment.at)
        const occurrence = (occurrenceId: string, lifeline: string, type: string): XmiNode => ({
          tag: 'fragment',
          attributes: { 'xmi:type': `uml:${type}`, 'xmi:id': occurrenceId, covered: lifelineId(lifeline), message: id },
        })
        return [
          ...(gate?.end === 'from' ? [] : [occurrence(send, fragment.from, 'MessageOccurrenceSpecification')]),
          ...(gate?.end === 'to' ? [] : [occurrence(receive, fragment.to, fragment.kind === 'destroy' ? 'DestructionOccurrenceSpecification' : 'MessageOccurrenceSpecification')]),
        ]
      }
      const covered = fragment.covers?.map(lifelineId).join(' ') || undefined
      if (fragment.operator === 'ref') {
        // UML asks every interaction use to refer to an interaction (17.7.6): one that names none of the
        // workspace refers to one of its own, of its name only, which Drillgram's extension says is no
        // interaction of the workspace (#43, found by Eclipse UML2).
        const refersTo = fragment.interaction === undefined ? `${id}-refers` : referredXmiId(fragment.interaction)
        if (!referred.has(refersTo)) {
          referred.set(refersTo, { tag: 'packagedElement', attributes: { 'xmi:type': 'uml:Interaction', 'xmi:id': refersTo, name: fragment.text }, ...(fragment.interaction === undefined && { drillgram: { role: 'nameOnly' } }) })
        }
        return [
          {
            tag: 'fragment',
            attributes: { 'xmi:type': 'uml:InteractionUse', 'xmi:id': id, name: fragment.text, covered, refersTo },
            drillgram: { id: own },
            // Filled as the messages on its gates are written, before or after it (#45).
            children: gatesOf(fragment.id),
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

  // What happens at the top, each with the time it starts at: a message's (its time, else its row),
  // a combined fragment's first message's, else the time before it.
  const times = new Map(placedMessages(interaction).map(({ message, number }) => [message.id, message.at ?? number]))
  let before = 0
  const top = interaction.fragments.map((fragment) => {
    const first = placedMessages({ lifelines: [], fragments: [fragment] })[0]?.message
    before = first ? (times.get(first.id) ?? before) : before
    return { at: before, nodes: fragments([fragment]) }
  })

  // A timing diagram's (J115): its points in time, in the order of time.
  const points: { at: number; node: XmiNode }[] = []
  for (const change of interaction.stateChanges ?? []) {
    const { id, kept: own } = idOf(change.id)
    points.push({
      at: change.at,
      node: {
        tag: 'fragment',
        attributes: { 'xmi:type': 'uml:StateInvariant', 'xmi:id': id, covered: lifelineId(change.lifeline) },
        children: [
          {
            tag: 'invariant',
            attributes: { 'xmi:type': 'uml:Constraint', 'xmi:id': `${id}-invariant` },
            children: [{ tag: 'specification', attributes: { 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': `${id}-invariant-specification` }, children: [xmiBody(change.state)] }],
          },
        ],
        drillgram: { id: own },
      },
    })
    fixedAt(id, change.at)
  }
  for (const constraint of interaction.timeConstraints ?? []) points.push(...constraintWritten(constraint))

  function constraintWritten(constraint: TimeConstraint): { at: number; node: XmiNode }[] {
    const { id, kept: own } = idOf(constraint.id)
    const ends = constraint.to === undefined ? [{ end: `${id}-from`, at: constraint.from }] : [{ end: `${id}-from`, at: constraint.from }, { end: `${id}-to`, at: constraint.to }]
    for (const { end, at } of ends) fixedAt(end, at)
    const bounds = timeConstraintBounds(constraint.text)
    const said = bounds ?? [constraint.text]
    const duration = constraint.to !== undefined
    const boundIds = said.length === 1 ? [`${id}-bound`] : [`${id}-min`, `${id}-max`]
    said.forEach((bound, at) =>
      packaged.push({
        tag: 'packagedElement',
        attributes: { 'xmi:type': duration ? 'uml:Duration' : 'uml:TimeExpression', 'xmi:id': boundIds[at]! },
        children: [{ tag: 'expr', attributes: { 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': `${boundIds[at]}-value` }, children: [xmiBody(bound)] }],
      }),
    )
    rules.push({
      tag: 'ownedRule',
      attributes: { 'xmi:type': duration ? 'uml:DurationConstraint' : 'uml:TimeConstraint', 'xmi:id': id, constrainedElement: ends.map(({ end }) => end).join(' ') },
      children: [
        {
          tag: 'specification',
          attributes: { 'xmi:type': duration ? 'uml:DurationInterval' : 'uml:TimeInterval', 'xmi:id': `${id}-interval`, min: boundIds[0], max: boundIds.at(-1) },
        },
      ],
      drillgram: { id: own, text: bounds ? undefined : constraint.text },
    })
    return ends.map(({ end, at }) => ({ at, node: { tag: 'fragment', attributes: { 'xmi:type': 'uml:OccurrenceSpecification', 'xmi:id': end, covered: lifelineId(constraint.lifeline) } } }))
  }

  // The points before what happens later than they do; at the same time after it (a state entered when a message comes).
  const pending = points.map((point, order) => ({ ...point, order })).sort((a, b) => a.at - b.at || a.order - b.order)
  const all: XmiNode[] = []
  for (const { at, nodes } of top) {
    while (pending.length > 0 && pending[0]!.at < at) all.push(pending.shift()!.node)
    all.push(...nodes)
  }
  all.push(...pending.map((point) => point.node))

  return [
    {
      tag: 'packagedElement',
      attributes: { 'xmi:type': 'uml:Interaction', 'xmi:id': xmiId, name },
      children: [...rules, ...properties, ...formalGates, ...lifelines, ...all, ...messages],
    },
    ...packaged,
  ]
}

function written(context: XmiContext): XmiNode[] {
  const { interaction, referred: named } = context.diagram
  const diagramBoxes: Boxes = {
    name: (box) => context.boxOf(box)?.name,
    type: (box) => (context.boxOf(box) !== undefined && UML_TYPE_METACLASSES.includes(context.metaclassOf(box) ?? '') ? box : undefined),
    signature: (message) => {
      if (message.operation === undefined) return undefined
      const receiver = context.boxOf(message.to)
      const at = receiver?.uml?.operations?.findIndex((operation) => operation.name === message.operation) ?? -1
      return at >= 0 && UML_TYPE_METACLASSES.includes(context.metaclassOf(message.to) ?? '') ? `${message.to}.operation.${at + 1}` : undefined
    },
  }
  // The interactions the refs name that the diagram does not carry, once each, by the name the first gives it.
  const stubs = new Map<string, XmiNode>()
  const nodes = interaction ? interactionNode(XMI_INTERACTION_ID, context.diagram.title, interaction, diagramBoxes, stubs) : []
  for (const [id, one] of Object.entries(named ?? {})) {
    const box = (object: string) => one.boxes.find((candidate) => candidate.id === object)
    nodes.push(
      ...interactionNode(referredXmiId(id), one.name, one.interaction, { ...diagramBoxes, name: (object) => box(object)?.name, kind: (object) => box(object)?.kind }, stubs),
    )
  }
  for (const id of Object.keys(named ?? {})) stubs.delete(referredXmiId(id))
  return [...nodes, ...stubs.values()]
}

/** A sequence diagram's interaction and those the diagram names: written from the diagram, no box or line of their own. */
export const xmiInteractionMapper: XmiMapper = {
  name: "a sequence diagram's interaction",
  takesElement: () => false,
  metaclass: () => 'Interaction',
  takesRelationship: () => false,
  write: (_part, context) => written(context),
}
