import { SYSML_CONTROL_SIGN, vertexShape } from '@drillgram/model'
import type { BoxShape, ElementKind, FillColour, LineColour, LineStyle, PseudostateKind, SysmlConnectionMetaclass, SysmlControlNode, UmlActivityEdge, UmlActivityNode, UmlInteractionNode } from '@drillgram/model'
import { KIND_LABEL } from '../components/canvas/kinds'
import { LINE_STYLE_LABEL } from '../components/canvas/lineStyles'
import { SHAPE_ABOUT } from '../components/canvas/shapes'
import { REQUIREMENT_RELATIONSHIP_WORDS } from '../components/canvas/sysmlRequirements'
import { CASE_RELATIONSHIP_WORDS } from '../components/canvas/sysmlCases'
import type { GroupStyleLook } from '../components/canvas/groupStyles'
import type { StructureKeySign } from '../components/canvas/componentNodes'
import { CARRIED_KEY, INTERCONNECTION_KEY_WORDS, JUNCTION_KEY, PORT_DIRECTION_KEY } from '../components/canvas/sysmlInterconnection'

// The key of a diagram (c4model.com/diagrams/notation): every colour, shape, icon, border and
// line on it, each once, drawn as it looks (J92). "Every visual variation is a claim": each entry
// can say what it means, in the workspace's words, kept by its ID (`Workspace.key`). The canvas
// (canvas/CanvasKey.vue) and the export (svg.ts) draw this one list; `read_diagram` reports it.

/** What the key says a line of a flow is (J13), on the canvas and in the export. */
export const STEP_KEY = 'Step, numbered in order'

/** What the key says of a flow drawn as a sequence diagram (J97): a reply is dashed, each participant has a lifeline. */
export const REPLY_KEY = 'Reply'
export const LIFELINE_KEY = 'Lifeline'

/** What the key says a line one level up is: it stands for the connections of the parts inside its cards. */
export const LIFTED_KEY = 'Relationship of their parts, one level down'

/** What the key says of a line that runs to the opened box's frame (J40): the box has it, none of its parts yet. */
export const TO_FRAME_KEY = 'Relationship of the box, not yet of a part'

/** The kinds of UML relationship the key tells apart (J89). */
export type UmlKeyRelationship =
  | 'Association'
  | 'Aggregation'
  | 'Composition'
  | 'Generalization'
  | 'Realization'
  | 'Dependency'
  | 'Include'
  | 'Extend'
  | 'Transition'
  // The deployment, package and object diagrams' (J110).
  | 'Manifestation'
  | 'Deployment'
  | 'CommunicationPath'
  | 'Import'
  | 'Access'
  | 'Merge'
  | 'Link'
  // The profile diagram's (UML 15/15).
  | 'Extension'
  | 'ProfileApplication'

/** The elements of the deployment, package and object diagrams the key tells apart (J110). */
export type UmlKeyElement = 'Node' | 'ExecutionEnvironment' | 'Artifact' | 'Package' | 'InstanceSpecification'

/** What the key says each is (J110), with the id of its entry and its sign: a node a 3D box, a package a folder. */
const ELEMENT_KEY: Record<UmlKeyElement, { id: string; words: string; sign: KeySign }> = {
  Node: { id: 'uml:node', words: 'Node: a 3D box', sign: { type: 'shape', shape: 'cube' } },
  ExecutionEnvironment: { id: 'uml:execution-environment', words: 'Execution environment: «executionEnvironment»', sign: { type: 'shape', shape: 'cube' } },
  Artifact: { id: 'uml:artifact', words: 'Artifact: «artifact»', sign: { type: 'umlClass' } },
  Package: { id: 'uml:package', words: 'Package: a folder', sign: { type: 'shape', shape: 'folder' } },
  InstanceSpecification: { id: 'uml:object', words: 'Object: name : Class, its slots', sign: { type: 'umlClass' } },
}

/** What the key says of a kind of relationship where its name alone does not say it, and the id of its entry. */
const RELATIONSHIP_KEY: Partial<Record<UmlKeyRelationship, { id: string; words: string }>> = {
  Manifestation: { id: 'uml:manifestation', words: 'Manifestation: «manifest»' },
  Deployment: { id: 'uml:deployment', words: 'Deployment: «deploy»' },
  CommunicationPath: { id: 'uml:communication-path', words: 'Communication path' },
  Import: { id: 'uml:import', words: 'Package import: «import»' },
  Access: { id: 'uml:access', words: 'Package access: «access»' },
  Merge: { id: 'uml:merge', words: 'Package merge: «merge»' },
  Link: { id: 'uml:link', words: 'Link: of an association' },
  Extension: { id: 'uml:extension', words: 'Extension: a stereotype extends a metaclass' },
  ProfileApplication: { id: 'uml:profileapplication', words: 'Profile application «apply»' },
}

/** The pseudostates the key tells apart (J105), and a final state. */
export type UmlKeyVertex = PseudostateKind | 'final'

/** What the key says each pseudostate is (J105). */
const VERTEX_WORDS: Record<UmlKeyVertex, string> = {
  initial: 'Initial state',
  final: 'Final state',
  choice: 'Choice',
  fork: 'Fork',
  join: 'Join',
  shallowHistory: 'Shallow history',
  deepHistory: 'Deep history',
  entryPoint: 'Entry point',
  exitPoint: 'Exit point',
  terminate: 'Terminate',
}

/** What is on the diagram, for its key. Only what is there is listed. */
export interface DiagramKey {
  kinds: readonly ElementKind[]
  external: boolean
  /** A card was gathered from another workspace (J99) and says from which. */
  linked?: boolean
  /** A card carries the badge of decisions about its box (J101). */
  decisions?: boolean
  relationships: boolean
  /** Connectors to the frame: what the opened object is connected to, no part of it yet. Red. */
  toFrame?: boolean
  /** The kind of the box drawn as a boundary around the opened one (J96). */
  enclosing?: ElementKind
  /** Plain frames around cards (groups). */
  groups?: boolean
  /** The styles of a cloud the frames are drawn in (J77), each once. */
  groupStyles?: readonly GroupStyleLook[]
  /** Frames with a colour of their own (J86), each look once: plain or a cloud's, in that colour. */
  groupColours?: readonly { style?: GroupStyleLook; colour: LineColour }[]
  /** The lines are the steps of a flow (J13), numbered in their order. */
  steps?: boolean
  /** A flow drawn as a sequence diagram (J97): its replies are dashed, its participants have lifelines. */
  replies?: boolean
  lifelines?: boolean
  /** The styles relationships are drawn in besides solid (J85). */
  lineStyles?: readonly LineStyle[]
  /** The colours relationships are drawn in (J55). */
  lineColours?: readonly LineColour[]
  /** The colours cards are filled with (J70). */
  fills?: readonly FillColour[]
  /** The icons on cards (J36), by name, with the words their library gives them. */
  icons?: readonly { name: string; title: string }[]
  /** Each shape a kind is drawn in (J53), each pair once. */
  shapes?: readonly { kind: ElementKind; shape: BoxShape }[]
  /** Sticky notes (J69) are on the diagram. */
  notes?: boolean
  /** A line stands for the connections of the parts inside its cards, one level down (J18). */
  lifted?: boolean
  /** A deployment node says its instance count (J84): the first one's, as it is drawn without the "x". */
  instances?: string
  /**
   * UML's notation (J89), on the canvas: classifiers, the kinds of relationship, multiplicities;
   * actors drawn as persons and use cases as ovals (UML 3/15).
   */
  uml?: {
    classifiers: boolean
    abstract: boolean
    relationships: readonly UmlKeyRelationship[]
    multiplicities: boolean
    actors?: boolean
    useCases?: boolean
    /** A state machine (J105): there are states, and these pseudostates. */
    states?: boolean
    pseudostates?: readonly UmlKeyVertex[]
    /** The deployment, package and object diagrams (J110): their elements there are. */
    elements?: readonly UmlKeyElement[]
    /** A classifier shows the tagged values of its stereotypes (UML 15/15). */
    taggedValues?: boolean
    /** An OCL constraint (UML 10/15) stands in a note, in braces. */
    constraints?: boolean
  }
  /** A UML activity (J106): its kinds of node and of flow, and whether a flow has a guard or interrupts. */
  activity?: { nodes: readonly UmlActivityNode[]; flows: readonly UmlActivityEdge[]; guards: boolean; interrupting: boolean }
  /** A UML component diagram or composite structure (J109): each of its signs there is, in the order of `STRUCTURE_KEY`. */
  structure?: readonly StructureKeySign[]
  /** The perspective the reader looks through (J12): its group, its tags on the diagram, and whether a card fades for having none. */
  perspective?: { group: string; tags: readonly { name: string; colour: LineColour }[]; untagged: boolean }
  /** A UML sequence diagram (J107): the kinds of its messages but replies (`replies`), its activations, its combined fragments. */
  interaction?: { messages: readonly KeyMessage[]; activations: boolean; fragments: boolean; events?: boolean }
  /** A UML communication diagram (J112): its lines are links, each listing its messages by their numbers by nesting. */
  communication?: boolean
  /** A UML interaction overview (J116): the nodes that stand for an interaction there are, an interaction use first. */
  interactionNodes?: readonly UmlInteractionNode[]
  /** A UML timing diagram (J115): whether it has state lines, value lifelines, constraints. */
  timing?: { states: boolean; values: boolean; constraints: boolean }
  /**
   * SysML v2's general view (J140): its definitions and usages by their corners, an abstract one,
   * its packages, its ports on a border, each kind of SysML relationship there is.
   */
  sysml?: {
    definitions: boolean
    usages: boolean
    abstract: boolean
    packages: boolean
    ports: boolean
    relationships: readonly SysmlConnectionMetaclass[]
    /** Behaviour (SysML 6/10): the control nodes there are, an action's pins, a guard on a line. */
    nodes?: readonly SysmlControlNode[]
    pins?: boolean
    guards?: boolean
    /** A send and an accept, each in its outline: which there are. */
    signals?: readonly ('SendActionUsage' | 'AcceptActionUsage')[]
    /** The interconnection view (SysML 4/10): a port with a direction, its arrow; the diamond of an n-ary connection. */
    directions?: boolean
    junctions?: boolean
    /** The flows and messages a connection carries, a small arrow each on its line. */
    carried?: boolean
    /** Cases (SysML 7/10): an actor's stick figure; the frame of a case's subject. */
    actors?: boolean
    subjects?: boolean
    /** What a part has from its definition (J152), its name after a caret: `^controller : Controller`. */
    inherited?: boolean
  }
}

/** What a SysML entry of the key shows (J140): a definition's or a usage's card, or a kind of relationship as it is drawn. */
export type SysmlKeyLook = 'definition' | 'usage' | 'direction' | 'actor' | 'subject' | 'inherited' | SysmlConnectionMetaclass

/** What the key says each kind of SysML relationship is (J140), with the sign SysML v2's text writes for it. */
const SYSML_RELATIONSHIP_WORDS: Readonly<Record<SysmlConnectionMetaclass, string>> = {
  Specialization: 'Specialization :>',
  FeatureTyping: 'Feature typing :',
  Subsetting: 'Subsetting :>',
  Redefinition: 'Redefinition :>>',
  Dependency: 'Dependency',
  FeatureMembership: 'Composite membership: the diamond at the owner',
  ...INTERCONNECTION_KEY_WORDS,
  ...REQUIREMENT_RELATIONSHIP_WORDS,
  Succession: 'Succession: first … then …',
  Transition: 'Transition: trigger [guard] / effect',
  ...CASE_RELATIONSHIP_WORDS,
  AllocationUsage: 'Allocation «allocate»: to what it is allocated to',
  AllocationDefinition: 'Allocation def «allocation def»: between the definitions of its ends',
}

/** What the key says each control node of SysML is (SysML 6/10), under which ID: a fork and a join are one entry, as a decision and a merge. */
const SYSML_NODE_KEY: Readonly<Record<SysmlControlNode, { id: string; words: string }>> = {
  StartNode: { id: 'sysml:start', words: 'Start: where it starts' },
  DoneNode: { id: 'sysml:done', words: 'Done: where the action ends' },
  ForkNode: { id: 'sysml:fork-join', words: 'Fork or join' },
  JoinNode: { id: 'sysml:fork-join', words: 'Fork or join' },
  DecisionNode: { id: 'sysml:decide-merge', words: 'Decide or merge' },
  MergeNode: { id: 'sysml:decide-merge', words: 'Decide or merge' },
}


/** The signs of a timing diagram (J115), in the order the key lists them. */
export const TIMING_SIGNS = ['state', 'value', 'constraint'] as const
export type KeyTimingSign = (typeof TIMING_SIGNS)[number]

const TIMING_KEY: Record<KeyTimingSign, string> = {
  state: 'State line: the state it is in over time',
  value: 'Value lifeline: its value between the crossings',
  constraint: 'Duration or time constraint: {t..t+3}',
}
const TIMING_SAID: Record<KeyTimingSign, 'states' | 'values' | 'constraints'> = { state: 'states', value: 'values', constraint: 'constraints' }

/** What a line of a communication diagram (J112) is. */
export const COMMUNICATION_KEY = 'Link: its messages, numbered by nesting (1, 1.1, 2)'

/** The kinds of message the key tells apart (J107), besides a reply. */
export type KeyMessage = 'sync' | 'async' | 'create' | 'destroy'

const MESSAGE_KEY: Record<KeyMessage, string> = {
  sync: 'Synchronous message: the sender waits',
  async: 'Asynchronous message',
  create: 'Create message: makes its lifeline',
  destroy: 'Destroy message: its lifeline ends',
}

/** How an entry is drawn, the same on the canvas and in the export. */
export type KeySign =
  | { type: 'kind'; kind: ElementKind }
  | { type: 'external' }
  /** A card gathered from another workspace says where from (J99). */
  | { type: 'linked' }
  /** The badge of decisions on a card (J101). */
  | { type: 'decisions' }
  /** The dashed boundary of the box around the opened one (J96). */
  | { type: 'enclosing'; kind: ElementKind }
  | { type: 'group' }
  | { type: 'groupStyle'; style: GroupStyleLook }
  | { type: 'groupColour'; style?: GroupStyleLook; colour: LineColour }
  /** An arrow; `colour` a line colour; dashed or dotted by `line`; `open`: in ink with an open head, a relationship not yet of a part. */
  | { type: 'line'; colour?: LineColour; line?: LineStyle; lifted?: true; open?: true }
  | { type: 'umlClass' }
  | { type: 'umlAbstract' }
  | { type: 'umlRelationship'; kind: UmlKeyRelationship }
  /** A node of a UML activity (J106), as the canvas draws it; a flow; a guard; a lightning. */
  | { type: 'umlActivityNode'; node: UmlActivityNode }
  | { type: 'umlFlow'; kind: UmlActivityEdge }
  | { type: 'umlGuard' }
  | { type: 'umlInterrupting' }
  /** A node of an interaction overview (J116): its frame with "ref" or "sd" in the corner. */
  | { type: 'umlInteractionNode'; node: UmlInteractionNode }
  /** A sign of a component diagram or a composite structure (J109), as the canvas draws it (componentNodes.ts). */
  | { type: 'umlStructure'; sign: StructureKeySign }
  | { type: 'fill'; colour: FillColour }
  | { type: 'icon'; name: string; title: string }
  | { type: 'shape'; shape: BoxShape }
  | { type: 'note' }
  | { type: 'instances'; count: string }
  /** A perspective's name (J12), its tags' badges, and a card faded for having no tag of its group. */
  | { type: 'perspective' }
  | { type: 'badge'; colour: LineColour }
  | { type: 'untagged' }
  /** The dashed line down from a participant of a sequence diagram (J97). */
  | { type: 'lifeline' }
  /** A message of a sequence diagram (J107): an open arrow, dashed for a create, a cross for a destroy. */
  | { type: 'message'; kind: KeyMessage }
  | { type: 'activation' }
  /** SysML v2's sequence view (SysML 7/10): an event occurrence, a dot on a lifeline. */
  | { type: 'event' }
  | { type: 'fragment' }
  /** A timing diagram (J115): a state line, a value lifeline, a constraint. */
  | { type: 'timing'; sign: KeyTimingSign }
  /** SysML v2 (J140): a definition's square corners, a usage's rounded ones, a relationship's ends. */
  | { type: 'sysml'; look: SysmlKeyLook }

export interface KeyEntry {
  /** What a meaning is kept under (`Workspace.key`): the same entry on every view has the same ID. */
  id: string
  /** What the entry is, in words. */
  words: string
  sign: KeySign
}

/** A part of an ID from words: "Google Cloud" gives "google-cloud". */
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const styleId = (style: GroupStyleLook) => `${slug(style.cloud)}:${slug(style.label)}`

/** Shapes that are said otherwise: an icon node by its icon, a sticky note as one, a text has no outline. */
const SAID_OTHERWISE: ReadonlySet<BoxShape> = new Set(['icon', 'stickyNote', 'text'])

/** What the key says each sign of a component diagram and a composite structure is (J109), in its order. */
export const STRUCTURE_KEY: Readonly<Record<StructureKeySign, string>> = {
  component: 'Component: «component» and its icon',
  part: 'Part: name : Type [multiplicity]',
  port: "Port: a square on its box's border",
  provided: 'Provided interface',
  required: 'Required interface',
  assembly: 'Assembly connector: ball and socket',
  delegation: 'Delegation connector: «delegate»',
  connector: 'Connector',
}

/** What the key says each node of a UML activity is (J106). */
const ACTIVITY_KEY: Record<UmlActivityNode, string> = {
  Action: 'Action',
  CallBehaviorAction: 'Call behavior action: opens into its activity',
  ObjectNode: 'Object node',
  InitialNode: 'Initial node',
  ActivityFinalNode: 'Activity final node',
  FlowFinalNode: 'Flow final node',
  DecisionNode: 'Decision or merge node',
  MergeNode: 'Decision or merge node',
  ForkNode: 'Fork or join node',
  JoinNode: 'Fork or join node',
}
/** What the key says each node of an interaction overview is (J116), under which ID. */
const INTERACTION_NODE_KEY: Record<UmlInteractionNode, { id: string; words: string }> = {
  InteractionUse: { id: 'uml:interaction-use', words: 'Interaction use: ref, opens into its sequence diagram' },
  Interaction: { id: 'uml:inline-interaction', words: 'Inline interaction: sd, its messages in its frame' },
}
/** The ID of the entry two nodes share: the first one's. */
const ACTIVITY_KEY_ID: Partial<Record<UmlActivityNode, string>> = { MergeNode: 'Decision-Node', JoinNode: 'Fork-Node' }

/** The entries of a diagram's key, in the order they are listed. */
export function keyList(key: DiagramKey): KeyEntry[] {
  const entries: KeyEntry[] = key.kinds.map((kind) => ({ id: `kind:${kind}`, words: KIND_LABEL[kind], sign: { type: 'kind', kind } }))
  for (const { kind, shape } of key.shapes ?? []) {
    if (SAID_OTHERWISE.has(shape)) continue
    entries.push({ id: `shape:${kind}:${shape}`, words: `${KIND_LABEL[kind]}, ${SHAPE_ABOUT[shape].label} shape`, sign: { type: 'shape', shape } })
  }
  for (const { name, title } of key.icons ?? []) entries.push({ id: `icon:${name}`, words: title, sign: { type: 'icon', name, title } })
  for (const colour of key.fills ?? []) entries.push({ id: `fill:${colour}`, words: `Card, ${colour}`, sign: { type: 'fill', colour } })
  if (key.instances !== undefined) entries.push({ id: 'instances', words: 'Number of instances', sign: { type: 'instances', count: key.instances } })
  if (key.external) entries.push({ id: 'external', words: 'External: not ours', sign: { type: 'external' } })
  if (key.linked) entries.push({ id: 'linked', words: 'From another workspace: changed there', sign: { type: 'linked' } })
  if (key.enclosing) entries.push({ id: `enclosing:${key.enclosing}`, words: `${KIND_LABEL[key.enclosing]} boundary`, sign: { type: 'enclosing', kind: key.enclosing } })
  if (key.decisions) entries.push({ id: 'decisions', words: 'Decisions about the box', sign: { type: 'decisions' } })
  if (key.notes) entries.push({ id: 'note', words: 'Sticky note', sign: { type: 'note' } })
  if (key.groups) entries.push({ id: 'group', words: 'Group', sign: { type: 'group' } })
  for (const style of key.groupStyles ?? []) {
    entries.push({ id: `frame:${styleId(style)}`, words: `${style.label} (${style.cloud})`, sign: { type: 'groupStyle', style } })
  }
  for (const { style, colour } of key.groupColours ?? []) {
    entries.push({
      id: `frame-colour:${style ? styleId(style) : 'plain'}:${colour}`,
      words: `${style ? `${style.label} (${style.cloud})` : 'Group'}, ${colour}`,
      sign: { type: 'groupColour', ...(style && { style }), colour },
    })
  }
  if (key.relationships) entries.push({ id: 'relationship', words: 'Relationship', sign: { type: 'line' } })
  // UML (J89): a classifier with its compartments, and each kind of relationship as it is drawn.
  if (key.uml?.classifiers) entries.push({ id: 'uml:class', words: 'Class: attributes, then operations', sign: { type: 'umlClass' } })
  if (key.uml?.abstract) entries.push({ id: 'uml:abstract', words: 'Abstract: its name slanted', sign: { type: 'umlAbstract' } })
  // A profile (UML 15/15): the tagged values of a stereotype, in a compartment of their own.
  if (key.uml?.taggedValues) entries.push({ id: 'uml:tagged-values', words: 'Tagged values of its stereotypes: tag = value', sign: { type: 'umlClass' } })
  // An OCL constraint (UML 10/15): a note stuck on its element, its OCL in braces.
  if (key.uml?.constraints) entries.push({ id: 'uml:constraint', words: 'Constraint: {OCL} in a note', sign: { type: 'note' } })
  // A use case diagram (UML 3/15): an actor has the person's look, a use case is an oval.
  if (key.uml?.actors) entries.push({ id: 'uml:actor', words: 'Actor', sign: { type: 'kind', kind: 'person' } })
  if (key.uml?.useCases) entries.push({ id: 'uml:use-case', words: 'Use case', sign: { type: 'shape', shape: 'circle' } })
  // A state machine (J105): its states, each kind of pseudostate by its sign, its transitions.
  if (key.uml?.states) entries.push({ id: 'uml:state', words: 'State', sign: { type: 'kind', kind: 'box' } })
  for (const vertex of key.uml?.pseudostates ?? []) {
    const shape = vertexShape(vertex === 'final' ? { metaclass: 'FinalState' } : { metaclass: 'Pseudostate', kind: vertex })!
    entries.push({ id: `uml:pseudostate:${slug(vertex)}`, words: VERTEX_WORDS[vertex], sign: { type: 'shape', shape } })
  }
  // The deployment, package and object diagrams (J110): each element by its look.
  for (const element of key.uml?.elements ?? []) entries.push(ELEMENT_KEY[element])
  for (const kind of key.uml?.relationships ?? []) {
    const words = kind === 'Association' && key.uml?.multiplicities ? 'Association, with a multiplicity at each end' : kind === 'Transition' ? 'Transition: trigger [guard] / effect' : kind
    const own = RELATIONSHIP_KEY[kind]
    entries.push({ id: own?.id ?? `uml:${slug(kind)}`, words: own?.words ?? words, sign: { type: 'umlRelationship', kind } })
  }
  // SysML v2 (J140): definitions and usages by their corners, packages, ports, each kind of relationship.
  if (key.sysml?.definitions) entries.push({ id: 'sysml:definition', words: 'Definition: square corners, a keyword such as «part def»', sign: { type: 'sysml', look: 'definition' } })
  if (key.sysml?.usages) entries.push({ id: 'sysml:usage', words: 'Usage: rounded corners, name : Type', sign: { type: 'sysml', look: 'usage' } })
  // The caret, which says nothing to a reader new to SysML v2 (J153).
  if (key.sysml?.inherited) entries.push({ id: 'sysml:inherited', words: '^name: what a part has from its definition, changed there', sign: { type: 'sysml', look: 'inherited' } })
  if (key.sysml?.abstract) entries.push({ id: 'sysml:abstract', words: 'Abstract: its name slanted', sign: { type: 'umlAbstract' } })
  if (key.sysml?.packages) entries.push({ id: 'sysml:package', words: 'Package: a folder', sign: { type: 'shape', shape: 'folder' } })
  if (key.sysml?.actors) entries.push({ id: 'sysml:actor', words: 'Actor: a stick figure in its case', sign: { type: 'sysml', look: 'actor' } })
  if (key.sysml?.subjects) entries.push({ id: 'sysml:subject', words: 'Subject: the frame around its case', sign: { type: 'sysml', look: 'subject' } })
  if (key.sysml?.ports) entries.push({ id: 'sysml:port', words: "Port: a square on its owner's border", sign: { type: 'umlStructure', sign: 'port' } })
  if (key.sysml?.directions) entries.push({ id: 'sysml:port-direction', words: PORT_DIRECTION_KEY, sign: { type: 'sysml', look: 'direction' } })
  if (key.sysml?.junctions) entries.push({ id: 'sysml:junction', words: JUNCTION_KEY, sign: { type: 'umlActivityNode', node: 'DecisionNode' } })
  if (key.sysml?.carried) entries.push({ id: 'sysml:carried', words: CARRIED_KEY, sign: { type: 'sysml', look: 'FlowUsage' } })
  for (const kind of key.sysml?.relationships ?? []) entries.push({ id: `sysml:${slug(kind.replace(/([a-z])([A-Z])/g, '$1-$2'))}`, words: SYSML_RELATIONSHIP_WORDS[kind], sign: { type: 'sysml', look: kind } })
  // Behaviour (SysML 6/10): each control node by UML's sign for it, a pin by a port's square, a guard.
  const nodesSaid = new Set<string>()
  for (const node of key.sysml?.nodes ?? []) {
    const { id, words } = SYSML_NODE_KEY[node]
    if (nodesSaid.has(id)) continue
    nodesSaid.add(id)
    entries.push({ id, words, sign: { type: 'umlActivityNode', node: SYSML_CONTROL_SIGN[node] } })
  }
  // A send and an accept in their outlines (SysML 6/10), as UML draws a send-signal and an accept-event action.
  if (key.sysml?.signals?.includes('SendActionUsage')) entries.push({ id: 'sysml:send', words: 'Send action: a box pointed at its right', sign: { type: 'shape', shape: 'tag' } })
  if (key.sysml?.signals?.includes('AcceptActionUsage')) entries.push({ id: 'sysml:accept', words: 'Accept action: a box with a notch at its left', sign: { type: 'shape', shape: 'odd' } })
  if (key.sysml?.pins) entries.push({ id: 'sysml:pin', words: "Parameter: a pin on its action's border, in left, out right", sign: { type: 'umlStructure', sign: 'port' } })
  if (key.sysml?.guards) entries.push({ id: 'sysml:guard', words: 'Guard, in brackets', sign: { type: 'umlGuard' } })
  // A UML activity (J106): each node once (a decision and a merge share their diamond, a fork and
  // a join their bar), each kind of flow, its guards and the lightning of one that interrupts.
  const said = new Set<string>()
  for (const node of key.activity?.nodes ?? []) {
    const words = ACTIVITY_KEY[node]
    if (said.has(words)) continue
    said.add(words)
    entries.push({ id: `uml:${slug(ACTIVITY_KEY_ID[node] ?? node.replace(/([a-z])([A-Z])/g, '$1-$2'))}`, words, sign: { type: 'umlActivityNode', node } })
  }
  for (const kind of key.activity?.flows ?? []) {
    entries.push({ id: `uml:${slug(kind.replace(/([a-z])([A-Z])/g, '$1-$2'))}`, words: kind === 'ObjectFlow' ? 'Object flow, dashed' : 'Control flow', sign: { type: 'umlFlow', kind } })
  }
  if (key.activity?.guards) entries.push({ id: 'uml:guard', words: 'Guard, in brackets', sign: { type: 'umlGuard' } })
  if (key.activity?.interrupting) entries.push({ id: 'uml:interrupting', words: 'Interrupting edge', sign: { type: 'umlInterrupting' } })
  // An interaction overview (J116): an interaction use and an inline interaction, each by its frame.
  for (const node of key.interactionNodes ?? []) entries.push({ id: INTERACTION_NODE_KEY[node].id, words: INTERACTION_NODE_KEY[node].words, sign: { type: 'umlInteractionNode', node } })
  // A component diagram or a composite structure (J109): each sign once.
  for (const sign of key.structure ?? []) entries.push({ id: `uml:${sign}`, words: STRUCTURE_KEY[sign], sign: { type: 'umlStructure', sign } })
  for (const colour of key.lineColours ?? []) entries.push({ id: `line-colour:${colour}`, words: `Relationship, ${colour}`, sign: { type: 'line', colour } })
  for (const line of key.lineStyles ?? []) entries.push({ id: `line:${line}`, words: LINE_STYLE_LABEL[line], sign: { type: 'line', line } })
  if (key.lifted) entries.push({ id: 'lifted', words: LIFTED_KEY, sign: { type: 'line', lifted: true } })
  if (key.toFrame) entries.push({ id: 'to-frame', words: TO_FRAME_KEY, sign: { type: 'line', line: 'dashed', open: true } })
  // A flow (J13): its lines are its steps, each said with its number.
  if (key.steps) entries.push({ id: 'step', words: STEP_KEY, sign: { type: 'line' } })
  // A flow drawn as a sequence (J97): a reply is dashed, each participant has a lifeline.
  if (key.replies) entries.push({ id: 'reply', words: REPLY_KEY, sign: { type: 'line', line: 'dashed' } })
  if (key.lifelines) entries.push({ id: 'lifeline', words: LIFELINE_KEY, sign: { type: 'lifeline' } })
  // A UML sequence diagram (J107): each kind of message, the activations, the combined fragments.
  for (const kind of key.interaction?.messages ?? []) {
    entries.push({ id: `message:${kind}`, words: MESSAGE_KEY[kind], sign: kind === 'sync' ? { type: 'line' } : { type: 'message', kind } })
  }
  if (key.interaction?.activations) entries.push({ id: 'activation', words: 'Activation: from a call to its reply', sign: { type: 'activation' } })
  if (key.interaction?.fragments) entries.push({ id: 'fragment', words: 'Combined fragment: its operator, a guard per operand', sign: { type: 'fragment' } })
  if (key.interaction?.events) entries.push({ id: 'sysml:event-occurrence', words: 'Event occurrence: a dot on its lifeline, where a message starts or ends at it', sign: { type: 'event' } })
  // A UML communication diagram (J112): a link, its messages numbered by nesting.
  if (key.communication) entries.push({ id: 'uml:link', words: COMMUNICATION_KEY, sign: { type: 'line' } })
  // A UML timing diagram (J115): its state lines, value lifelines and constraints.
  for (const sign of TIMING_SIGNS) if (key.timing?.[TIMING_SAID[sign]]) entries.push({ id: `uml:timing-${sign}`, words: TIMING_KEY[sign], sign: { type: 'timing', sign } })
  // A perspective (J12): its name, each tag's badge, and the cards without one, faded.
  const perspective = key.perspective
  if (perspective) {
    const group = slug(perspective.group)
    entries.push({ id: `perspective:${group}`, words: `Perspective: ${perspective.group}`, sign: { type: 'perspective' } })
    for (const tag of perspective.tags) entries.push({ id: `tag:${group}:${slug(tag.name)}`, words: tag.name, sign: { type: 'badge', colour: tag.colour } })
    if (perspective.untagged) entries.push({ id: `untagged:${group}`, words: `No tag of ${perspective.group}`, sign: { type: 'untagged' } })
  }
  return entries
}

/**
 * A SysML entry's sign (J140) as paths in a box 20 wide and 14 high, for the key on the canvas and
 * in the picture alike: a definition's card with square corners, a usage's with rounded ones, a
 * relationship's line with its ends as the canvas draws them (canvas/sysmlEnds.ts).
 */
export function sysmlKeyParts(look: SysmlKeyLook): { d: string; fill: 'none' | 'line'; dashed?: true }[] {
  if (look === 'definition') return [{ d: 'M1 1H19V13H1Z', fill: 'none' }]
  // A case's subject: a frame, its name in the corner, the case inside it (SysML 7/10).
  if (look === 'subject') return [{ d: 'M0.5 0.5H19.5V13.5H0.5Z', fill: 'none' }, { d: 'M2 3H8', fill: 'none' }, { d: 'M7 5.5H17A2 2 0 0 1 19 7.5V10A2 2 0 0 1 17 12H7A2 2 0 0 1 5 10V7.5A2 2 0 0 1 7 5.5Z', fill: 'none' }]
  if (look === 'actor') return [{ d: 'M8.5 2.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0', fill: 'none' }, { d: 'M10 4V9M6 6H14M10 9L7 13M10 9L13 13', fill: 'none' }]
  // A caret over a usage's rounded card (J153).
  if (look === 'inherited') return [{ d: 'M5 1H15A4 4 0 0 1 19 5V9A4 4 0 0 1 15 13H5A4 4 0 0 1 1 9V5A4 4 0 0 1 5 1Z', fill: 'none' }, { d: 'M7 9L10 5L13 9', fill: 'none' }]
  if (look === 'usage') return [{ d: 'M5 1H15A4 4 0 0 1 19 5V9A4 4 0 0 1 15 13H5A4 4 0 0 1 1 9V5A4 4 0 0 1 5 1Z', fill: 'none' }]
  // A port's square with the arrow of its direction (SysML 4/10).
  if (look === 'direction') return [{ d: 'M0 7H5M15 7H20M5 2H15V12H5Z', fill: 'none' }, { d: 'M13 7L8 4V10Z', fill: 'line' }]
  const triangle = { d: 'M19 7L13 3V11Z', fill: 'none' as const }
  switch (look) {
    case 'Specialization':
    case 'Subsetting':
      return [{ d: 'M0 7H13', fill: 'none' }, triangle]
    case 'FeatureTyping':
      return [{ d: 'M0 7H13', fill: 'none' }, triangle, { d: 'M9.6 4a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M9.6 10a1 1 0 1 0 2 0a1 1 0 1 0 -2 0', fill: 'line' }]
    case 'Redefinition':
      return [{ d: 'M0 7H13', fill: 'none' }, triangle, { d: 'M10 3V11', fill: 'none' }]
    case 'Dependency':
    case 'Satisfy':
    case 'Verify':
    case 'Derivation':
    case 'Refinement':
    case 'Require':
    case 'Assume':
    case 'Include':
    case 'AllocationUsage':
    case 'AllocationDefinition':
      return [{ d: 'M0 7H19', fill: 'none', dashed: true }, { d: 'M14 3.5L19 7L14 10.5', fill: 'none' }]
    case 'FeatureMembership':
      return [{ d: 'M9 7H20', fill: 'none' }, { d: 'M1 7L5 4L9 7L5 10Z', fill: 'line' }]
    case 'Succession':
    case 'Transition':
      return [{ d: 'M0 7H19', fill: 'none' }, { d: 'M14 3.5L19 7L14 10.5', fill: 'none' }]
    // SysML 4/10: a flow's filled arrow, a succession flow's dashed; a binding says =, the others are plain.
    case 'FlowUsage':
      return [{ d: 'M0 7H13', fill: 'none' }, { d: 'M19 7L13 3.5V10.5Z', fill: 'line' }]
    case 'SuccessionFlowUsage':
      return [{ d: 'M0 7H13', fill: 'none', dashed: true }, { d: 'M19 7L13 3.5V10.5Z', fill: 'line' }]
    case 'BindingConnectorAsUsage':
      return [{ d: 'M0 7H7M13 7H20', fill: 'none' }, { d: 'M8 5H12M8 9H12', fill: 'none' }]
    default:
      return [{ d: 'M0 7H20', fill: 'none' }]
  }
}
