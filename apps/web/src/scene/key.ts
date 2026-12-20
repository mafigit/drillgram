import {
  ELEMENT_KINDS,
  FILL_COLOURS,
  LINE_COLOURS,
  LINE_STYLES,
  SYSML_CONNECTION_METACLASSES,
  SYSML_CONTROL_NODES,
  UML_ACTIVITY_EDGES,
  UML_ACTIVITY_NODES,
  UML_INTERACTION_NODES,
  isActivityEdge,
  isActivityNode,
  isConstraint,
  isInterconnectionJunction,
  isSysmlDefinition,
  isSysmlPin,
  isSysmlUsage,
  isStickyNote,
  sysmlSubjectFrame,
} from '@drillgram/model'
import type { InteractionLayout, SysmlEventMark, TagGroup, TimingLayout } from '@drillgram/model'
import type { DiagramKey, UmlKeyRelationship } from '../export/key'
import { STRUCTURE_KEY_SIGNS } from '../components/canvas/componentNodes'
import type { StructureKeySign } from '../components/canvas/componentNodes'
import { UML_STRUCTURE_KEY } from '../components/canvas/structureShapes'
import { drawnAsSysml, drawnInSysmlOutline } from '../components/canvas/sysmlForm'
import { drawnAsClassifier, relationshipKindOf } from '../components/canvas/umlForm'
import type { CardData } from './cards'
import type { Boundary, Enclosure, groupFramesOf } from './frames'
import type { ViewLine } from './lines'
import { tagColour } from './reader'
import type { SequenceLayout } from './sequenceLayout'

// The key of a view (#112, J92): every colour, shape, icon and line on the diagram, each once.
// The canvas and the export draw the same list (export/key.ts); an agent reads it (`read_diagram`).
// Worked out from what the view draws: its cards, its lines, its layouts and its frames.

/** A card as the key reads it: its id and what it says. */
export interface KeyCard {
  id: string
  data: CardData
}

/** The frames of groups a view draws (`groupFramesOf`). */
export type GroupFrame = ReturnType<typeof groupFramesOf>[number]

/** What the key of a view is made from. */
export interface KeyInput {
  cards: readonly KeyCard[]
  lines: readonly ViewLine[]
  /** The view is a flow (J13); a communication diagram (J112). */
  flow: boolean
  communication: boolean
  sequence?: SequenceLayout
  interaction?: InteractionLayout
  timing?: TimingLayout
  events: readonly SysmlEventMark[]
  boundary?: Boundary
  /** Lines run to the frame of the opened box (#72). */
  toFrame: boolean
  enclosure?: Enclosure
  groups: readonly GroupFrame[]
  /** The boxes decisions are about (J101). */
  decisions: ReadonlyMap<string, number>
  /** The title of an icon by its name, as the icon library has it. */
  iconTitle: (name: string) => string
  /** The tag group the reader looks through (J12). */
  perspective?: TagGroup
}

/** Under a perspective (J12) the cards without a tag of its group fade; sticky notes are no boxes to tag. */
export function perspectiveFadedOf(cards: readonly KeyCard[], perspective: TagGroup | undefined): Set<string> {
  if (perspective === undefined) return new Set()
  return new Set(cards.filter((card) => card.data.perspective === undefined && !isStickyNote(card.data)).map((card) => card.id))
}

/** What the key says of the perspective: its group, the tags on the view with their colours, and whether a card fades. */
function perspectiveKeyOf(cards: readonly KeyCard[], group: TagGroup | undefined) {
  if (!group) return undefined
  const shown = new Set(cards.map((card) => card.data.perspective?.tag))
  return {
    group: group.name,
    tags: group.tags.filter((tag) => shown.has(tag.name)).map((tag) => ({ name: tag.name, colour: tagColour(group, tag.id) })),
    untagged: perspectiveFadedOf(cards, group).size > 0,
  }
}

/** The frames of groups in the key: plain, in their own styles, in their colours. */
function frameKeyOf(frames: readonly GroupFrame[]) {
  const own = frames.filter((frame) => !frame.colour)
  const coloured = new Map(frames.flatMap((frame) => (frame.colour ? [[`${frame.style?.id ?? ''}-${frame.colour}`, { ...(frame.style && { style: frame.style }), colour: frame.colour }]] : [])))
  return {
    groups: own.some((frame) => !frame.style),
    groupStyles: [...new Map(own.flatMap((frame) => (frame.style ? [[frame.style.id, frame.style]] : []))).values()],
    groupColours: [...coloured.values()],
  }
}

/** The UML notation on the diagram (J89): classifiers, each kind of relationship, multiplicities; actors and use cases in their own look (UML 3/15). */
function umlKeyOf(cards: readonly CardData[], lines: readonly ViewLine[]) {
  // The flows of an activity are the activity's key's (J106), the connectors a composite structure's (J109).
  const relationships = lines.flatMap((line) => (line.uml && !isActivityEdge(line.uml.metaclass) && line.uml.metaclass !== 'Connector' ? [{ kind: relationshipKindOf(line.uml) as UmlKeyRelationship, uml: line.uml }] : []))
  // An artifact (J110) is drawn as a classifier, and said by an entry of its own.
  const classifiers = cards.filter((card) => drawnAsClassifier(card) && !(UML_STRUCTURE_KEY as readonly string[]).includes(card.uml!.metaclass))
  const ownLook = cards.filter((card) => card.uml && !drawnAsClassifier(card)).map((card) => card.uml?.metaclass)
  return {
    classifiers: classifiers.length > 0,
    abstract: classifiers.some((card) => card.uml?.isAbstract),
    actors: ownLook.includes('Actor'),
    useCases: ownLook.includes('UseCase'),
    relationships: [...new Set(relationships.map((r) => r.kind))],
    multiplicities: relationships.some(({ uml }) => uml.source?.multiplicity !== undefined || uml.target?.multiplicity !== undefined),
    // A state machine (J105): its states, and each kind of pseudostate there is, a final state too.
    states: cards.some((card) => card.uml?.metaclass === 'State'),
    // The deployment, package and object diagrams (J110): each of their elements there is.
    elements: UML_STRUCTURE_KEY.filter((metaclass) => cards.some((card) => card.uml?.metaclass === metaclass)),
    pseudostates: [...new Set(cards.flatMap((card) => (card.uml?.metaclass === 'FinalState' ? ['final' as const] : card.uml?.kind ? [card.uml.kind] : [])))],
    // Tagged values of a stereotype (UML 15/15), in a compartment of a classifier.
    taggedValues: classifiers.some((card) => Object.keys(card.uml?.taggedValues ?? {}).length > 0),
    // An OCL constraint (UML 10/15): a note, its OCL in braces.
    constraints: cards.some((card) => card.uml?.metaclass === 'Constraint'),
  }
}

/** A component diagram and a composite structure (J109): a component, a part, a port, the interfaces provided and required, each kind of connector. */
function structureKeyOf(cards: readonly CardData[], lines: readonly ViewLine[]): StructureKeySign[] {
  const umls = cards.flatMap((card) => (card.uml ? [card.uml] : []))
  const connectors = lines.flatMap((line) => (line.uml?.metaclass === 'Connector' ? [line.uml] : []))
  const there: Record<StructureKeySign, boolean> = {
    component: cards.some((card) => card.uml?.metaclass === 'Component' && drawnAsClassifier(card)),
    part: umls.some((uml) => uml.metaclass === 'Property'),
    port: umls.some((uml) => uml.metaclass === 'Port'),
    provided: umls.some((uml) => (uml.provided?.length ?? 0) > 0),
    required: umls.some((uml) => (uml.required?.length ?? 0) > 0),
    assembly: connectors.some((uml) => uml.kind === 'assembly'),
    delegation: connectors.some((uml) => uml.kind === 'delegation'),
    connector: connectors.some((uml) => uml.kind === undefined),
  }
  return STRUCTURE_KEY_SIGNS.filter((sign) => there[sign])
}

/** A UML activity (J106): its nodes in the library's order, its flows, guards and lightnings. */
function activityKeyOf(cards: readonly CardData[], lines: readonly ViewLine[]) {
  const nodes = new Set(cards.flatMap((card) => (isActivityNode(card.uml?.metaclass) && !card.shape ? [card.uml!.metaclass] : [])))
  const flows = lines.flatMap((line) => (line.uml && isActivityEdge(line.uml.metaclass) ? [line.uml] : []))
  if (nodes.size === 0 && flows.length === 0) return undefined
  return {
    nodes: UML_ACTIVITY_NODES.filter((node) => nodes.has(node)),
    flows: UML_ACTIVITY_EDGES.filter((kind) => flows.some((uml) => uml.metaclass === kind)),
    guards: flows.some((uml) => uml.guard !== undefined),
    interrupting: flows.some((uml) => uml.interrupting),
  }
}

/** SysML v2 (J140): what of its notation the diagram shows. */
function sysmlKeyOf(plain: readonly CardData[], lines: readonly ViewLine[]) {
  const sysmlCards = plain.filter((card) => card.sysml !== undefined)
  const sysmlDrawn = sysmlCards.filter((card) => drawnAsSysml(card))
  return {
    definitions: sysmlDrawn.some((card) => isSysmlDefinition(card.sysml!.metaclass)),
    usages: sysmlDrawn.some((card) => isSysmlUsage(card.sysml!.metaclass) && card.sysml!.metaclass !== 'PortUsage' && !isSysmlPin(card.sysml)),
    abstract: sysmlDrawn.some((card) => card.sysml!.isAbstract),
    packages: sysmlCards.some((card) => card.sysml!.metaclass === 'Package'),
    ports: sysmlCards.some((card) => card.sysml!.metaclass === 'PortUsage'),
    // A parameter's pin shows its direction as a port does (SysML 6/10).
    directions: sysmlCards.some((card) => (card.sysml!.metaclass === 'PortUsage' || isSysmlPin(card.sysml)) && card.sysml!.direction !== undefined),
    // SysML 7/10: an actor's stick figure.
    actors: sysmlDrawn.some((card) => card.sysml!.metaclass === 'ActorUsage'),
    subjects: sysmlDrawn.some((card) => sysmlSubjectFrame(card.sysml!) !== undefined),
    inherited: sysmlCards.some((card) => card.sysml!.inherited !== undefined),
    relationships: SYSML_CONNECTION_METACLASSES.filter((kind) => lines.some((line) => !line.uml && line.sysml?.metaclass === kind)),
    // Behaviour (SysML 6/10): its control nodes, an action's pins, a guard on a line.
    nodes: SYSML_CONTROL_NODES.filter((node) => sysmlCards.some((card) => !card.uml && !card.shape && card.sysml!.metaclass === node)),
    // SysML 4/10: the diamond of an n-ary connection.
    junctions: sysmlCards.some((card) => !card.uml && !card.shape && isInterconnectionJunction(card.sysml!.metaclass)),
    carried: lines.some((line) => !line.uml && (line.sysml?.flows?.length ?? 0) > 0),
    pins: sysmlDrawn.some((card) => (card.sysml!.parameters?.length ?? 0) > 0) || sysmlCards.some((card) => isSysmlPin(card.sysml)),
    guards: lines.some((line) => !line.uml && line.sysml?.guard !== undefined),
    signals: (['SendActionUsage', 'AcceptActionUsage'] as const).filter((metaclass) => sysmlCards.some((card) => card.sysml!.metaclass === metaclass && drawnInSysmlOutline(card))),
  }
}

const MESSAGE_KINDS = ['sync', 'async', 'create', 'destroy'] as const

/** What the key of a view lists (J92): only what is on the diagram, each once. */
export function keyOfView(input: KeyInput): DiagramKey {
  const { sequence, interaction, timing } = input
  const cards = input.cards.map((card) => card.data)
  const plain = cards.filter((card) => !isStickyNote(card))
  const shapes = new Map(plain.flatMap((card) => (card.shape && !card.uml && !card.sysml ? [[`${card.kind}:${card.shape}`, { kind: card.kind, shape: card.shape }]] : [])))
  const lines = input.flow || input.communication ? [] : input.lines
  const sysml = sysmlKeyOf(plain, lines)
  // A box that is a UML classifier is listed as one (J89), a person that is an actor as an actor (UML 3/15), a sticky note as a note (J92).
  const kinds = ELEMENT_KINDS.filter((kind) => cards.some((card) => card.kind === kind && !(kind === 'box' && (card.uml || card.sysml || isStickyNote(card))) && !(kind === 'person' && card.uml?.metaclass === 'Actor')))
  const activity = activityKeyOf(cards, input.lines)
  const interactionNodes = UML_INTERACTION_NODES.filter((node) => cards.some((card) => !card.shape && card.uml?.metaclass === node))
  const structure = structureKeyOf(cards, input.lines)
  const perspective = perspectiveKeyOf(input.cards, input.perspective)
  // A deployment node's count (J84), on a card or on the frame of the opened node.
  const count = cards.find((card) => card.instances)?.instances ?? input.boundary?.instances
  return {
    kinds,
    external: cards.some((card) => card.external),
    relationships: lines.some((line) => !line.uml && !line.sysml),
    steps: input.flow && (input.lines.length > 0 || (sequence?.messages.length ?? 0) > 0),
    // A communication diagram (J112): its lines are links, its messages numbered by nesting.
    communication: input.communication && input.lines.length > 0,
    // A flow drawn as a sequence (J97): replies dashed, a lifeline from each card; and a UML
    // sequence diagram (J107), whose messages, activations and fragments say more.
    replies: (sequence?.messages.some((m) => m.reply) ?? false) || (interaction?.messages.some((m) => m.kind === 'reply') ?? false) || (timing?.messages.some((m) => m.kind === 'reply') ?? false),
    lifelines: (sequence?.lifelines.length ?? 0) > 0 || (interaction?.lifelines.length ?? 0) > 0,
    ...(interaction && {
      interaction: {
        messages: MESSAGE_KINDS.filter((kind) => interaction.messages.some((m) => m.kind === kind)),
        activations: interaction.activations.length > 0,
        fragments: interaction.fragments.length > 0,
        events: input.events.length > 0,
      },
    }),
    // A UML timing diagram (J115): its kinds of message, its state lines, value lifelines and constraints.
    ...(timing && {
      interaction: { messages: MESSAGE_KINDS.filter((kind) => timing.messages.some((m) => m.kind === kind)), activations: false, fragments: false },
      timing: {
        states: timing.bands.some((band) => band.style === 'state' && band.changes.length > 0),
        values: timing.bands.some((band) => band.style === 'value' && band.changes.length > 0),
        constraints: timing.constraints.length > 0,
      },
    }),
    // Gathered from other workspaces (J99): a card says where from.
    linked: cards.some((card) => card.linkedFrom !== undefined),
    // The badge of decisions on a card (J101).
    decisions: input.cards.some((card) => input.decisions.has(card.id)),
    toFrame: input.toFrame,
    ...(input.enclosure && { enclosing: input.enclosure.kind }),
    ...frameKeyOf(input.groups),
    lineStyles: LINE_STYLES.filter((style) => lines.some((line) => line.line === style)),
    lineColours: LINE_COLOURS.filter((colour) => lines.some((line) => line.colour === colour)),
    fills: FILL_COLOURS.filter((colour) => cards.some((card) => card.fill === colour)),
    icons: [...new Set(cards.flatMap((card) => card.icons))].map((name) => ({ name, title: input.iconTitle(name) })),
    shapes: [...shapes.values()],
    // A constraint's note is said by an entry of its own (UML 10/15).
    notes: cards.some((card) => isStickyNote(card) && !isConstraint(card)),
    lifted: lines.some((line) => line.lifted),
    ...(count && { instances: count }),
    uml: umlKeyOf(cards, input.lines),
    ...(Object.values(sysml).some((said) => said === true || (Array.isArray(said) && said.length > 0)) && { sysml }),
    ...(activity && { activity }),
    ...(interactionNodes.length > 0 && { interactionNodes }),
    ...(structure.length > 0 && { structure }),
    ...(perspective && { perspective }),
  }
}
