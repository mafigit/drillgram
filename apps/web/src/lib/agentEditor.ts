import {
  CARD,
  ROOT_VIEW_ID,
  INTERACTION_DIAGRAM,
  exampleNamed,
  isDrawioText,
  isPlantUmlText,
  ownOf,
  textReportText,
  isExcalidrawText,
  whyRefNamesNone,
  cardSize,
  canLeaveOff,
  canMoveInto,
  kindChangeProblem,
  kindChangedEvent,
  mayCarryIcon,
  droppedByKindChange,
  tagsOf,
  contextViewOf,
  enclosingSwitch,
  adrName,
  nextDecisionNumber,
  checkWorkspace,
  connectable,
  dayOf,
  callableOperations,
  decisionsAbout,
  supersededBy,
  dependencyMatrix,
  deploymentDiagramOfView,
  deploymentsOf,
  findUsages,
  diagramOfView,
  interactionViewOf,
  opensOntoInteraction,
  findViewInside,
  flowSequence,
  flowStyle,
  modelGraph,
  flowSteppable,
  framesWithin,
  stepEnds,
  groupable,
  hintKey,
  hintsOnView,
  placeableObjects,
  ruleSetsOf,
  diagramTitle,
  viewTitle,
  viewToOpen,
  viewType,
  composeDrift,
  workspaceSources,
  combinedFragments,
  fragmentAround,
  interactionMessages,
  isMessage,
  placedMessages,
  interactionOfView,
  isCommunicationView,
  isTimingView,
  timelineStyle,
  interactionNotation,
  messageNumbers,
  stateDiagramOfView,
  profilesOf,
  framePorts,
  workspaceAsMarkdown,
  sysmlDiagramOfView,
  canMoveSysmlView,
  sysmlViewMetaclassProblem,
  sysmlRequirements,
  iconsImportProblem,
} from '@drillgram/model'
// OCL's parser and evaluator (J72: not before a workspace opens): the agent's tools are loaded
// when an agent connects, and with them OCL, in place for `check_diagram` too.
import { checkConstraints, parseOcl } from '@drillgram/model/ocl'
import type { Decision, Diagram, HintElement, IconSetDetails, DiagramFile, Interaction, DiagramLayout, ElementKind, ModelObject, ObjectDetails, Point, SysmlConnection, SysmlElement, SysmlView, SysmlViewChange, UmlAttribute, StateChange, TimeConstraint, UmlConnection, UmlElement, View, Workspace, WorkspaceEvent } from '@drillgram/model'
import type { SysmlFile } from '@drillgram/model/sysml-text'

/** The hints of a profile (UML 15/15), which apply_stereotype returns for the box. */
const PROFILE_HINTS: readonly string[] = ['uml.stereotype-metaclass', 'uml.tagged-value', 'uml.profile-applied']
import type { WorkspaceStore } from '../composables/useWorkspaceStore'
import type { IconCatalogue } from '../composables/useIconCatalogue'
import { orGivenUp } from './givenUp'
import { iconPick } from './iconPick'
import { GROUP_STYLE } from '../components/canvas/groupStyles'
import { drawn, fileName, isTextFormat, pictureSize, pngOfSvg, toBase64 } from '../export/download'
import { askedPart } from '../session/closeUp'
import { textOf } from '../export/text'
import { editSysmlViewInBackground, writeSysmlInBackground } from './sysmlImport'
import type { Scene } from '../export/svg'
import { keyList } from '../export/key'
import type { DiagramKey } from '../export/key'
import type { AgentTool } from './agentProtocol'
import type { Landscapes } from './landscapes'
import { loadD2Reader, readDiagramText } from './pastedKind'
import { runTutorialTool } from './agentTutorials'
import { constraintCalled } from '../session/boxes'
import type { Wanted } from '../session/boxes'
import { landed, landingPlace } from '../session/landing'
import { resizedCard } from '../components/canvas/cardResize'
import type { Fits } from '../components/canvas/cardResize'
import type { LandingContext } from '../session/landing'
import type { TutorialTab } from './agentTutorials'

/** The name an agent's comments go out under (J17). */
const AGENT = 'Agent'

export interface AgentEditor {
  store: WorkspaceStore
  workspace: () => Workspace
  view: () => View
  navigate: (viewId: string) => Promise<void>
  addBox: (kind: ElementKind, name: string, details: ObjectDetails, at?: Wanted) => WorkspaceEvent
  editBox: (id: string, name: string, details: ObjectDetails) => WorkspaceEvent
  showAdded: (before: Set<string>) => string | undefined
  copies: (ids: string[]) => { object: string; at: Point }[]
  /** `shortPaths`: short lines before TALA's levels and rows (J131); without it, the editor's choice. */
  arrange: (signal: AbortSignal, boxIds?: string[], shortPaths?: boolean) => Promise<void>
  /** Whether a card may have this size at its place: clear of the opened box's frame and of frames it does not stand in. */
  fits: (boxId: string, size: { width: number; height: number }) => boolean
  /** What a dragged card lands by (session/landing.ts): the open view, what it draws, the engine. */
  landing: () => LandingContext
  /** Whether all of a card's text shows at a size: the platform's `cardFits`, or by the room it needs. */
  cardFits: Fits
  importDiagram: (diagram: Diagram, signal: AbortSignal) => Promise<void>
  /** Import XMI (J114): read, brought onto the visible diagram, and what was read and left out in words. */
  importXmi: (text: string, signal: AbortSignal) => Promise<string>
  /** Read an Excalidraw drawing off the main thread and bring it in as drawn (J180); answers with what came and was left out. */
  importExcalidraw: (text: string, signal: AbortSignal) => Promise<string>
  /** Read PlantUML off the main thread and bring it (J187); answers with what came and what was left out, in words. */
  importPlantUml: (text: string, signal: AbortSignal) => Promise<string>
  /** Read a draw.io diagram off the main thread and bring its first page in as drawn (J182); answers with what came and was left out. */
  importDrawio: (text: string, signal: AbortSignal) => Promise<string>
  /** Import SysML v2 text (J141), or a folder's files as one model (J150): read off the main thread, brought onto the visible diagram; the boxes made, how many members were kept as text, and the lines left out, in words. Throws with the line and column (and file) where it does not read. */
  importSysml: (text: string | readonly SysmlFile[], signal: AbortSignal) => Promise<{ boxes: ModelObject[]; kept: number; leftOut: string[] }>
  /** Once the lines of the open view are laid; false where another view was opened meanwhile. None: they are laid already. */
  linesLaid?: () => Promise<boolean>
  exportScene: () => Scene
  /** The workspace with its name, as the viewer's file holds it (J80): what the Markdown export writes (J135). */
  file: () => DiagramFile
  /** What the visible diagram draws, by the ids of the workspace: the layout XMI writes (#42). */
  drawnView: () => DiagramLayout
  /** What the key of the visible diagram lists (J92). */
  diagramKey: () => DiagramKey
  travel: (position: number) => Promise<boolean>
  /** The workspaces the user can open, but the open one (J99). */
  otherWorkspaces: () => Promise<{ id: string; name: string }[]>
  /** What those workspaces say now (J99, lib/landscapes.ts). */
  readLandscapes: (chosen: { workspace: string; name: string }[]) => Promise<Landscapes>
  /** The lesson of a tutorial beside the canvas and the open workspace's id (Tutorial 3/11): what the tutorial tools work on. */
  tutorials?: Pick<TutorialTab, 'lesson' | 'workspace'>
  /** The custom icon sets of the workspace and its libraries (#104): what search_icons finds and set_box_icons brings in. */
  icons?: Pick<IconCatalogue, 'sets' | 'refresh' | 'picture' | 'details'>
}

/** The rule sets a workspace uses and its hints (J87), or those of one view. */
function checkedSaid(workspace: Workspace, view?: string) {
  const found = checkWorkspace(workspace)
  return {
    rule_sets: ruleSetsOf(workspace),
    hints: (view === undefined ? found : hintsOnView(workspace, found, view)).map(({ rule, ruleSet, severity, element, view: about, message }) => ({
      rule,
      rule_set: ruleSet,
      severity,
      ...(element.kind === 'object' ? { box_id: element.id } : { relationship_id: element.id }),
      ...(about !== undefined && { view_id: about }),
      message,
    })),
  }
}

export async function runAgentTool(tool: AgentTool, editor: AgentEditor, signal: AbortSignal): Promise<Record<string, unknown>> {
  signal.throwIfAborted()
  const { store } = editor
  const workspace = editor.workspace()
  const view = editor.view()
  const viewId = view.id
  const model = workspace.model

  const box = (id: string) => {
    const found = model.objects.find((object) => object.id === id)
    if (!found) throw new Error(`Unknown box: ${id}.`)
    return found
  }
  const visible = (id: string) => {
    if (!Object.hasOwn(view.positions, id)) throw new Error(`Box ${id} is not on this view.`)
  }
  const relationship = (id: string) => {
    const found = model.connections.find((connection) => connection.id === id)
    if (!found) throw new Error(`Unknown relationship: ${id}.`)
    return found
  }
  const note = (id: string) => {
    visible(id)
    if (box(id).shape !== 'stickyNote') throw new Error(`Box ${id} is no sticky note.`)
  }
  const thread = (id: string) => {
    const found = store.comments.value.find((item) => item.id === id)
    if (!found) throw new Error(`Unknown comment thread: ${id}.`)
    return found
  }
  /** A box as the reads give it: where it is deployed, every node (J91), when anywhere. */
  const deployedIn = <T extends { id: string }>(object: T) => {
    const nodes = deploymentsOf(workspace, object.id)
    return nodes.length > 0 ? { ...object, deployed_in: nodes } : object
  }
  const group = (id: string) => {
    const found = view.groups?.find((item) => item.id === id)
    if (!found) throw new Error(`Unknown group on this view: ${id}.`)
    return found
  }

  /** A box as an agent reads it: with the numbers of the decisions about it (J101), when there are any. */
  const withDecisions = <T extends { id: string }>(object: T, ws = workspace) => {
    const numbers = decisionsAbout(ws, object.id)
    return numbers.length > 0 ? { ...object, decisions: numbers } : object
  }
  const decisionAt = (number: number, ws = workspace) => {
    const found = ws.decisions?.find((item) => item.number === number)
    if (!found) throw new Error(`Unknown decision: ${number}. list_decisions names them.`)
    return found
  }
  /** A decision as an agent reads it: in the list, or in full. */
  const decisionSummary = (d: Decision) => ({
    number: d.number,
    adr: adrName(d.number),
    title: d.title,
    status: d.status,
    ...(d.supersededBy !== undefined && { superseded_by: d.supersededBy }),
    date: d.date,
    box_ids: d.boxes ?? [],
    relationship_ids: d.connections ?? [],
  })
  const decisionNow = (number: number) => {
    const ws = editor.workspace()
    const d = decisionAt(number, ws)
    const { box_ids, relationship_ids, ...rest } = decisionSummary(d)
    return {
      ...rest,
      context: d.context ?? '', decision: d.decision ?? '', consequences: d.consequences ?? '',
      box_ids, relationship_ids, supersedes: supersededBy(ws, number),
    }
  }
  /** The boxes and relationships an agent names for a decision, each checked. */
  const aboutOf = ({ box_ids: boxes, relationship_ids: lines }: { box_ids?: string[]; relationship_ids?: string[] }) => {
    boxes?.forEach(box)
    lines?.forEach(relationship)
    return { ...(boxes && { boxes }), ...(lines && { connections: lines }) }
  }

  /** Capture the result of this change before awaiting storage, in case a person edits meanwhile. */
  async function commit(event: WorkspaceEvent, result: () => Record<string, unknown> = () => ({ changed: true })) {
    signal.throwIfAborted()
    const before = store.workspace.value
    const saved = store.dispatchSaved(event)
    if (store.workspace.value === before) return { changed: false }
    const answer = result()
    if (!(await saved)) throw new Error('Drillgram could not save this change. Check the diagram before retrying.')
    return answer
  }

  /**
   * A flow (J13) is a view of its own kind: it tells numbered steps; so is a System Context view
   * (J95), of one box. Inside a box that stands in another, whether that is drawn around (J96).
   * Its C4 type and full title (J93), read off what it shows: none inside a plain box. A flow
   * says its style (J97).
   */
  function viewSummary(of: View) {
    const { id, name, scope, flow, notation, context } = of
    const ws = editor.workspace()
    const type = viewType(ws, id)
    const around = enclosingSwitch(ws, id)
    return {
      id, name, scope, title: viewTitle(ws, id),
      kind: flow ? 'flow' : of.interaction !== undefined ? 'interaction' : context !== undefined ? 'context' : 'view',
      // A sequence diagram (J107) or a communication diagram (J112): the interaction it shows, by its ID.
      ...(of.interaction !== undefined && { interaction_id: of.interaction }),
      ...(context !== undefined && { context_of: context }),
      ...(notation && { notation }),
      ...(around && { enclosing: around.shown }),
      ...(type && { diagram_type: type }), diagram_title: diagramTitle(ws, id),
      ...(flow && { style: flowStyle(of) }),
      ...(of.sysml !== undefined && { sysml: of.sysml }),
    }
  }

  /** The entries of the visible diagram's key (J92), each with what the workspace says it means. */
  function keyNow() {
    const meanings = editor.workspace().key?.meanings ?? {}
    return keyList(editor.diagramKey()).map(({ id, words }) => ({ id, label: words, ...(meanings[id] && { meaning: meanings[id] }) }))
  }
  /** A tag by its ID, with its group (J12). */
  const tag = (id: string) => {
    const group = workspace.tags?.find((item) => item.tags.some((one) => one.id === id))
    if (!group) throw new Error(`Unknown tag: ${id}. read_workspace lists tag_groups with their tag IDs.`)
    return group.tags.find((one) => one.id === id)!
  }
  const tagGroup = (id: string) => {
    const found = workspace.tags?.find((item) => item.id === id)
    if (!found) throw new Error(`Unknown group of tags: ${id}. read_workspace lists tag_groups.`)
    return found
  }
  /** A box's tags, by group and tag name, as they are after a change. */
  const tagsNow = (id: string) => tagsOf(editor.workspace(), id).map(({ group, tag: one }) => ({ group: group.name, group_id: group.id, tag: one.name, tag_id: one.id }))

  /**
   * The profiles of the workspace (UML 15/15) as an agent reads them: whether each is applied to
   * the workspace and to which boxes, the view of its profile diagram, its stereotypes with the
   * metaclasses they extend and their tags.
   */
  const profilesNow = (ws = editor.workspace()) =>
    profilesOf(ws).map((profile) => ({
      id: profile.id,
      name: profile.name,
      applied: profile.applied,
      ...(profile.appliedTo.length > 0 && { applied_to: profile.appliedTo }),
      ...(findViewInside(ws, profile.id) && { view_id: findViewInside(ws, profile.id)!.id }),
      stereotypes: profile.stereotypes.map((one) => ({ id: one.id, name: one.name, extends: one.extends.map((e) => e.metaclass), tags: one.tags })),
    }))

  /** An OCL constraint's box (UML 10/15), by its id. */
  const constraintBox = (id: string) => {
    const found = box(id)
    if (found.uml?.metaclass !== 'Constraint') throw new Error(`Box ${id} is no constraint. read_diagram lists the boxes with uml metaclass Constraint.`)
    return found
  }
  /** A constraint as an agent reads it after a change: its box, name and OCL, and whether that parses (where not). */
  const constraintNow = (id: string | undefined) => {
    const found = editor.workspace().model.objects.find((object) => object.id === id)
    if (!found) return {}
    const specification = found.uml?.specification ?? ''
    const parsed = parseOcl(specification)
    return {
      id: found.id,
      name: found.name,
      ...(found.uml?.connection !== undefined ? { relationship_id: found.uml.connection } : found.parent !== undefined && { box_id: found.parent }),
      specification,
      parses: parsed.ok,
      ...(!parsed.ok && { problem: { line: parsed.error.line, column: parsed.error.column, message: parsed.error.message } }),
    }
  }

  /** The steps of a flow, numbered, each with its relationship and its ends in its direction. */
  function stepsOf(of: View, ws = editor.workspace()) {
    return (of.flow?.steps ?? []).map((step, i) => ({
      id: step.id,
      number: i + 1,
      relationship_id: step.connection,
      ...stepEnds(ws, step),
      text: step.text,
      ...(step.technology && { technology: step.technology }),
      ...(step.reverse && { reverse: true }),
    }))
  }
  const flowOpen = () => {
    if (!view.flow) throw new Error('Open a flow first (create_flow, or open_view with its ID): steps belong to flows.')
    return view.flow
  }
  const step = (id: string) => {
    const found = flowOpen().steps.find((item) => item.id === id)
    if (!found) throw new Error(`Unknown step on this flow: ${id}.`)
    return found
  }
  /** A step as it is after a change, by its ID. */
  const stepNow = (id: string) => stepsOf(editor.view()).find((item) => item.id === id) ?? {}

  /**
   * The interaction of a sequence diagram (J107) or a communication diagram (J112) as an agent
   * reads it: its ID, its lifelines by box, its messages in their rows (numbered, with their number
   * by nesting, each with the fragment and operand it is in), its fragments outer ones first (each
   * operand's guard and the messages directly in it).
   */
  function interactionOf(of: View) {
    const interaction = interactionOfView(editor.workspace(), of.id)
    if (!interaction) return undefined
    // Each message's number by nesting, as a communication diagram (J112) says it.
    const nested = messageNumbers(interaction)
    return {
      id: of.interaction,
      lifelines: interaction.lifelines.map((lifeline) => lifeline.object),
      messages: placedMessages(interaction).map(({ message: m, number, fragment, operand }) => ({
        id: m.id, number, nested_number: nested.get(m.id), kind: m.kind, from: m.from, to: m.to, text: m.text,
        ...(m.operation && { operation: m.operation }), ...(m.connection && { relationship_id: m.connection }), ...(m.at !== undefined && { at: m.at }),
        ...(fragment !== undefined && { fragment_id: fragment, operand: operand! + 1 }),
        // On a gate (#45): which end, its name, the ref whose actual gate it is (none: a formal gate).
        ...(m.gate && { gate: { end: m.gate.end, name: m.gate.name, ...(m.gate.ref !== undefined && { ref_id: m.gate.ref }) } }),
      })),
      fragments: combinedFragments(interaction).map((f) => ({
        id: f.id, operator: f.operator,
        operands: f.operands.map((operand) => ({ ...(operand.guard && { guard: operand.guard }), message_ids: operand.fragments.filter(isMessage).map((m) => m.id) })),
        ...(f.text && { text: f.text }), ...(f.interaction && { interaction_id: f.interaction }), ...(f.covers && { covers: f.covers }),
        // A ref that names no interaction says why (#45).
        ...(f.operator === 'ref' && !f.interaction && { no_interaction: whyRefNamesNone(editor.workspace(), f.text, of.interaction) }),
        // A ref's gates (#45): the messages into it (in) and out of it (out) on its actual gates.
        ...(f.operator === 'ref' && gatesOfRef(interaction, f.id)),
        ...(fragmentAround(interaction, f.id) && { fragment_id: fragmentAround(interaction, f.id)!.id }),
      })),
      // A timing diagram (J115): how each band is drawn, the state changes in the order of time, the constraints.
      ...(isTimingView(of) && { timelines: interaction.lifelines.map((lifeline) => ({ lifeline_id: lifeline.object, style: timelineStyle(lifeline) })) }),
      ...(interaction.stateChanges && { state_changes: interaction.stateChanges.map(stateChangeSaid) }),
      ...(interaction.timeConstraints && { time_constraints: interaction.timeConstraints.map(constraintSaid) }),
    }
  }
  /** A ref's actual gates (#45), each with its message and whether it goes in or out; nothing for a ref without. */
  function gatesOfRef(interaction: Interaction, ref: string) {
    const gates = interactionMessages(interaction).flatMap((m) => (m.gate?.ref === ref ? [{ name: m.gate.name, direction: m.gate.end === 'to' ? 'in' : 'out', message_id: m.id }] : []))
    return gates.length > 0 ? { gates } : {}
  }
  /** A state change and a constraint of a timing diagram (J115) as an agent reads them. */
  const stateChangeSaid = (c: StateChange) => ({ id: c.id, lifeline_id: c.lifeline, at: c.at, state: c.state })
  const constraintSaid = (c: TimeConstraint) => ({ id: c.id, lifeline_id: c.lifeline, from: c.from, ...(c.to !== undefined && { to: c.to }), text: c.text })
  /** A box that is a lifeline of the visible interaction. */
  const lifelineOpen = (object: string) => {
    box(object)
    if (!interactionOpen().lifelines.some((l) => l.object === object)) throw new Error(`Box ${object} is no lifeline here: add_message with it, or place_box, makes it one.`)
  }
  const stateChange = (id: string) => {
    const found = interactionOpen().stateChanges?.find((item) => item.id === id)
    if (!found) throw new Error(`Unknown state change here: ${id}. read_diagram lists the state_changes.`)
    return found
  }
  const interactionOpen = () => {
    const interaction = interactionOfView(workspace, viewId)
    if (!interaction) throw new Error('Open a sequence diagram first (create_interaction, or open_view with its ID), or a communication diagram of one: messages and fragments belong to interactions.')
    return interaction
  }
  const message = (id: string) => {
    const found = interactionMessages(interactionOpen()).find((item) => item.id === id)
    if (!found) throw new Error(`Unknown message on this sequence diagram: ${id}.`)
    return found
  }
  const fragment = (id: string) => {
    const found = combinedFragments(interactionOpen()).find((item) => item.id === id)
    if (!found) throw new Error(`Unknown fragment on this sequence diagram: ${id}.`)
    return found
  }
  const messageNow = (id: string) => interactionOf(editor.view())?.messages.find((item) => item.id === id) ?? {}
  /** An interaction a node or a ref names (J116): one of the workspace, said with the ones there are when it is none. */
  const knownInteraction = (id: string) => {
    if (Object.hasOwn(workspace.interactions ?? {}, id)) return
    const known = Object.keys(workspace.interactions ?? {})
    throw new Error(`Unknown interaction: ${id}. ${known.length > 0 ? `The interactions are ${known.join(', ')}: read_diagram on a sequence diagram names its interaction_id.` : 'Make one with create_interaction.'}`)
  }
  /** What a box's UML data names that must be there: an interaction overview's node its interaction (J116). */
  const umlNamesKnown = (uml: { interaction?: string } | null | undefined) => {
    if (uml?.interaction !== undefined) knownInteraction(uml.interaction)
  }
  const unknownIcon = () => new Error('Unknown icon. Use search_icons to find its name.')
  /** Icons without a prefix are the app's own: each has to be one it has. */
  const appIconsKnown = async (icons: readonly string[]) => {
    const builtIn = icons.filter((name) => !name.includes(':'))
    if (builtIn.length === 0) return
    const { default: library } = await import('virtual:tech-icons')
    if (builtIn.some((name) => !library.some((icon) => icon.name === name))) throw unknownIcon()
    if (editor.workspace() !== workspace) throw new Error('The diagram changed. Try again.')
  }
  /** The icons a box is added or becomes another kind with (J76): the app's, or custom ones the workspace holds. */
  const iconsKnown = async (icons: readonly string[]) => {
    const missing = icons.find((name) => name.includes(':') && !mayCarryIcon(workspace, name))
    if (missing !== undefined) throw new Error(`This workspace holds no icon ${missing}. set_box_icons brings one in from a library.`)
    await appIconsKnown(icons)
  }
  const fragmentNow = (id: string) => interactionOf(editor.view())?.fragments.find((item) => item.id === id) ?? {}
  /** An operation a message names: one the editor offers for its receiver (its class's, an object's classifier's, with those inherited), said with the ones there are when it is none. */
  const operationOf = (receiver: string, operation: string | undefined) => {
    if (!operation) return
    box(receiver)
    const known = callableOperations(model, receiver)
    if (!known.includes(operation)) {
      throw new Error(`Box ${receiver} has no operation ${operation}${known.length > 0 ? `: its operations are ${known.join(', ')}` : ': give it a UML class with operations first (edit_box uml)'}.`)
    }
  }

  switch (tool.name) {
    case 'read_diagram': {
      const placed = new Set(Object.keys(view.positions))
      const connections = new Set(view.connections)
      return {
        ...diagramOfView(workspace, viewId),
        view: viewSummary(view),
        boxes: model.objects.filter(({ id }) => placed.has(id)).map((object) => withDecisions(deployedIn(object))),
        positions: view.positions,
        usual_size: CARD,
        sizes: view.sizes ?? {},
        groups: view.groups ?? [],
        attached: view.attached ?? {},
        // The ports of the box the view is inside, on its frame (J109).
        ...(view.scope !== undefined && { on_frame: framePorts(workspace, viewId) }),
        connections: model.connections.filter(({ id }) => connections.has(id)),
        ...(view.flow && { flow: { style: flowStyle(view), steps: stepsOf(view, workspace) } }),
        // A UML sequence diagram (J107).
        // A UML sequence diagram (J107) or communication diagram (J112): the interaction it shows.
        ...(view.interaction !== undefined && { interaction: interactionOf(view) }),
        key: keyNow(),
        // Left off this view (J94).
        left_off: (view.leftOff ?? []).map((id) => ({ id, name: box(id).name })),
      }
    }
    case 'read_workspace':
      return {
        active_view_id: viewId,
        // Gathered from other workspaces (J99): each box and relationship names its links too.
        sources: workspaceSources(workspace),
        boxes: model.objects.map((object) => withDecisions(deployedIn(object))),
        relationships: model.connections,
        tag_groups: workspace.tags ?? [],
        // The profiles (UML 15/15), read from their boxes: each with its stereotypes.
        profiles: profilesNow(workspace),
        views: workspace.views.map((item) => ({
          ...viewSummary(item),
          ...(item.flow && { steps: stepsOf(item, workspace) }),
          ...(item.leftOff && { left_off: item.leftOff }),
        })),
      }
    case 'read_model_graph':
      return { ...modelGraph(workspace) }
    case 'find_usages': {
      const { box_id: id } = tool.args
      const found = box(id)
      const usages = findUsages(workspace, id)!
      return {
        box: { id, name: found.name, kind: found.kind },
        views: usages.views.map(({ view: at, title, as, card }) => ({ view_id: at, title, as, card_id: card })),
        relationships: usages.connections.map(({ connection, direction, end, other }) => ({
          ...connection, direction, end_box_id: end, other_box_id: other,
        })),
        flows: usages.flows.map(({ view: at, title, steps }) => ({ view_id: at, title, steps })),
        deployment: usages.deployment.map((node) => ({ box_id: node, name: box(node).name })),
      }
    }
    case 'read_dependency_matrix': {
      const scope = tool.args.inside_box_id
      const title = scope === undefined ? 'Overview' : box(scope).name
      const { boxes, cells } = dependencyMatrix(workspace, scope)
      const between = (from: string, to: string) => cells.find((cell) => cell.from === from && cell.to === to)?.connections ?? []
      return {
        scope: { box_id: scope ?? null, title },
        columns: boxes.map((id) => ({ box_id: id, name: box(id).name })),
        rows: boxes.map((from) => ({
          box_id: from,
          name: box(from).name,
          counts: boxes.map((to) => between(from, to).length),
          relationships: Object.fromEntries(
            cells.filter((cell) => cell.from === from).map((cell) => [cell.to, cell.connections.map(({ id }) => id)]),
          ),
        })),
      }
    }
    case 'read_requirements': {
      const ends = (list: { id: string; name: string }[]) => list.map((end) => ({ box_id: end.id, name: end.name }))
      return {
        requirements: sysmlRequirements(workspace).map((row) => ({
          box_id: row.id,
          ...(row.shortName !== undefined && { id: row.shortName }),
          name: row.name,
          metaclass: row.metaclass,
          ...(row.text !== undefined && { text: row.text }),
          ...(row.parent !== undefined && { parent_box_id: row.parent }),
          satisfied_by: ends(row.satisfiedBy),
          verified_by: ends(row.verifiedBy),
        })),
      }
    }
    case 'open_view': {
      // A node of an interaction overview (J116) opens onto its interaction's sequence diagram,
      // made the first time, as the view inside a box is: one change, which can be undone.
      const inside = tool.args.inside_box_id
      if (inside !== undefined && opensOntoInteraction(box(inside).uml) && interactionViewOf(workspace, inside) === undefined) {
        await commit({ type: 'interactionOpened', view: viewId, object: inside, name: box(inside).name })
        const made = interactionViewOf(editor.workspace(), inside)
        if (made === undefined) throw new Error(`${box(inside).name} could not be opened onto a sequence diagram.`)
        await editor.navigate(made)
        return { view: viewSummary(editor.view()) }
      }
      const id = tool.args.view_id ?? viewToOpen(workspace, viewId, tool.args.inside_box_id!)
      if (id === undefined || !store.opened(viewId, id).views.some((item) => item.id === id)) {
        throw new Error('That view or box is not in this workspace.')
      }
      await editor.navigate(id)
      return { view: viewSummary(editor.view()) }
    }
    case 'add_box': {
      const { kind, name, at, uml, sysml, ...rest } = tool.args
      umlNamesKnown(uml)
      if (rest.icons?.length) await iconsKnown(rest.icons)
      const before = new Set(Object.keys(view.positions))
      // What it is in UML, and in SysML v2 (J140), is tidied as the model keeps it (false flags, empty lists left out).
      const details: ObjectDetails = { ...rest, ...(uml && { uml: uml as UmlElement }), ...(sysml && { sysml: sysml as SysmlElement }) }
      return commit(editor.addBox(kind, name, details, at), () => {
        const made = editor.showAdded(before)
        const kept = editor.workspace().model.objects.find((object) => object.id === made)?.sysml
        return { id: made, name, kind, ...(kept && { sysml: kept }) }
      })
    }
    case 'edit_box': {
      const { box_id: id, name, uml, sysml, ...rest } = tool.args
      const old = box(id)
      umlNamesKnown(uml)
      const details: ObjectDetails = { ...rest, ...(uml !== undefined && { uml: uml as UmlElement | null }), ...(sysml !== undefined && { sysml: sysml as SysmlElement | null }) }
      return commit(editor.editBox(id, name ?? old.name, details))
    }
    case 'delete_boxes':
      tool.args.box_ids.forEach(box)
      return commit({ type: 'objectsRemoved', objects: tool.args.box_ids })
    case 'set_box_color': {
      const { box_id: id, color } = tool.args
      box(id)
      return commit({ type: 'objectFilled', object: id, ...(color && { colour: color }) })
    }
    case 'resize_box': {
      const { box_id: id, width, height } = tool.args
      visible(id)
      const size = { width, height }
      const event = { type: 'cardResized', view: viewId, object: id, size } as const
      const same = cardSize(view, id).width === width && cardSize(view, id).height === height
      if (!same && (!store.tried(event, viewId).changed || !editor.fits(id, size))) {
        throw new Error('At that size the card would reach into another card or a frame; it keeps its size.')
      }
      return commit(event)
    }
    case 'attach_note': {
      const { note_id: noteId, box_id: id } = tool.args
      note(noteId)
      visible(id)
      if (noteId === id || box(id).shape === 'stickyNote') throw new Error('A sticky note sticks on a box that is no sticky note.')
      return commit({ type: 'noteAttached', view: viewId, note: noteId, object: id })
    }
    case 'add_port': {
      // A UML port (J109): a box inside the box, stuck on its border on this view; on the view inside the box, on its frame.
      const { box_id: id, name, at, uml } = tool.args
      if (id !== view.scope) visible(id)
      const owner = box(id)
      if (owner.shape === 'stickyNote' || owner.uml?.metaclass === 'Port') throw new Error('A port goes on a box that is no sticky note and no port.')
      const before = new Set(Object.keys(view.positions))
      return commit({ type: 'portAdded', view: viewId, object: id, name, ...(uml && { uml }), ...(at && { at }) }, () => {
        const made = Object.keys(editor.view().positions).find((placed) => !before.has(placed))
        const port = editor.workspace().model.objects.find((object) => object.id === made)
        return { id: made, name, box_id: id, ...(port?.uml && { uml: port.uml }), position: made ? editor.view().positions[made] : undefined }
      })
    }
    case 'detach_note': {
      note(tool.args.note_id)
      if (ownOf(view.attached, tool.args.note_id) === undefined) throw new Error('That sticky note is not stuck on a box.')
      return commit({ type: 'noteDetached', view: viewId, note: tool.args.note_id })
    }
    case 'tag_box': {
      const { box_id: id, group, tag: name } = tool.args
      box(id)
      const result = await commit({ type: 'objectTagged', object: id, group, tag: name })
      return { ...result, box_id: id, tags: tagsNow(id) }
    }
    case 'untag_box': {
      const { box_id: id, tag_id: tagId } = tool.args
      box(id)
      tag(tagId)
      const result = await commit({ type: 'objectUntagged', object: id, tag: tagId })
      return { ...result, box_id: id, tags: tagsNow(id) }
    }
    case 'rename_tag':
      tag(tool.args.tag_id)
      return commit({ type: 'tagRenamed', tag: tool.args.tag_id, name: tool.args.name })
    case 'delete_tag':
      tag(tool.args.tag_id)
      return commit({ type: 'tagRemoved', tag: tool.args.tag_id })
    case 'rename_tag_group':
      tagGroup(tool.args.group_id)
      return commit({ type: 'tagGroupRenamed', group: tool.args.group_id, name: tool.args.name })
    case 'delete_tag_group':
      tagGroup(tool.args.group_id)
      return commit({ type: 'tagGroupRemoved', group: tool.args.group_id })
    case 'leave_off_view': {
      const { box_ids: boxIds } = tool.args
      for (const id of boxIds) {
        visible(id)
        if (!canLeaveOff(workspace, viewId, id)) {
          throw new Error(`Box ${id} cannot be left off this view (a part on the first view of the opened box, or a view that brings nothing): use delete_boxes or remove_boxes_from_view.`)
        }
      }
      return commit({ type: 'cardsLeftOff', view: viewId, objects: boxIds }, () => ({ left_off: editor.view().leftOff ?? [] }))
    }
    case 'show_on_view_again': {
      const { box_id: id } = tool.args
      if (!view.leftOff?.includes(id)) throw new Error(`Box ${id} is not left off this view. read_diagram lists left_off.`)
      return commit({ type: 'cardShownAgain', view: viewId, object: id }, () => ({ id, left_off: editor.view().leftOff ?? [] }))
    }
    case 'remove_boxes_from_view': {
      tool.args.box_ids.forEach(visible)
      // On a node's first view an instance deployed there comes off; the box and its other instances stay (J91).
      const instances = view.deployed ?? []
      if (!view.name && !tool.args.box_ids.every((id) => instances.includes(id))) {
        throw new Error('This is the first view of its scope: use delete_boxes here, or take off only boxes deployed in this node.')
      }
      return commit({ type: 'cardsRemoved', view: viewId, objects: tool.args.box_ids })
    }
    case 'place_box': {
      const { box_id: id, at } = tool.args
      box(id)
      if (!placeableObjects(workspace, viewId).some((object) => object.id === id)) {
        throw new Error('That box is already on this view or cannot be placed here.')
      }
      const before = new Set(Object.keys(view.positions))
      return commit({ type: 'objectPlaced', view: viewId, object: id, at }, () => ({ id: editor.showAdded(before) }))
    }
    case 'duplicate_boxes': {
      tool.args.box_ids.forEach(visible)
      const existing = new Set(model.objects.map(({ id }) => id))
      return commit({ type: 'objectsCopied', view: viewId, copies: editor.copies(tool.args.box_ids) }, () => ({
        boxes: editor.workspace().model.objects.filter(({ id }) => !existing.has(id)),
      }))
    }
    case 'drag_boxes': {
      tool.args.moves.forEach(({ box_id }) => visible(box_id))
      const dropped = landed(editor.landing(), tool.args.moves.map(({ box_id, x, y }) => ({ id: box_id, at: { x, y } })))
      if ('refused' in dropped) throw new Error(dropped.refused)
      return commit(dropped.event, () => ({
        changed: true,
        moved: tool.args.moves.map(({ box_id }) => ({ box_id, ...editor.view().positions[box_id]! })),
      }))
    }
    case 'where_box_lands': {
      const { box_id: id, x, y } = tool.args
      visible(id)
      const { x: landsX, y: landsY } = landingPlace(editor.landing(), id, { x, y })
      return { x: landsX, y: landsY }
    }
    case 'pull_box': {
      const { box_id: id, x, y, width, height } = tool.args
      visible(id)
      const { event, refused } = resizedCard({ workspace, view }, id, { x, y, width, height }, editor.cardFits, store.tried)
      if (refused) throw new Error(refused)
      return event ? commit(event) : { changed: false }
    }
    case 'move_boxes': {
      const moves = tool.args.moves.map(({ box_id, x, y }) => {
        visible(box_id)
        return { object: box_id, to: { x, y } }
      })
      const event = { type: 'objectsMoved', view: viewId, moves } as const
      const { changed, view: moved } = store.tried(event, viewId)
      // Without a view of one that changes something, the log does not take it: `commit` says so.
      const planned = changed ? moved : view
      if (planned && moves.some(({ object, to }) => ownOf(planned.positions, object)?.x !== to.x || ownOf(planned.positions, object)?.y !== to.y)) {
        throw new Error('The requested positions do not fit on this view.')
      }
      return commit(event)
    }
    case 'search_icons': {
      const { default: icons } = await import('virtual:tech-icons')
      const query = tool.args.query.toLowerCase()
      // The custom icons (#104): the workspace's, then its libraries', each where it can be had.
      await editor.icons?.refresh()
      const custom = (editor.icons?.sets.value ?? []).flatMap((set) =>
        set.names.map((name) => ({
          name: `${set.prefix}:${name}`,
          title: name,
          where: set.held.includes(name) ? 'workspace' : set.places.find((place) => place !== 'workspace')!,
          set: set.name,
          licence: set.licence,
          ...(set.author && { author: set.author }),
        })),
      )
      const found = [...custom, ...icons.map(({ name, title, set, licence }) => ({ name, title, set, licence, where: 'app' }))]
      return {
        icons: found.filter((icon) => icon.name.includes(query) || icon.title.toLowerCase().includes(query)).slice(0, tool.args.limit),
      }
    }
    case 'set_box_icons': {
      const { box_id: id, icons } = tool.args
      box(id)
      await appIconsKnown(icons)
      // A custom icon the workspace does not hold comes in from its library in the same change.
      const brought = icons.find((name) => name.includes(':') && !editor.workspace().iconSets?.some((set) => name.startsWith(`${set.prefix}:`) && Object.hasOwn(set.icons, name.slice(set.prefix.length + 1))))
      let from: { svg: string; details: IconSetDetails } | undefined
      if (brought) {
        if (!editor.icons) throw unknownIcon()
        await editor.icons.refresh()
        const svg = await editor.icons.picture(brought)
        const details = editor.icons.details(brought.slice(0, brought.indexOf(':')))
        if (svg === undefined || !details) throw unknownIcon()
        from = { svg, details }
      }
      if (editor.workspace() !== workspace) throw new Error('The diagram changed. Try again.')
      const change = iconPick(workspace, id, icons, store.wouldSay, from)
      if ('problem' in change) throw new Error(change.problem)
      return commit(change)
    }
    case 'import_icons': {
      const { set, icons, iconify } = tool.args
      const { readIconsInBackground } = await import('./iconFiles')
      const read = await readIconsInBackground(iconify !== undefined ? [{ name: 'set.json', text: iconify }] : icons!.map((icon) => ({ name: `${icon.name}.svg`, text: icon.svg })))
      if ('refused' in read) throw new Error(read.refused)
      const details = read.details || set ? { ...read.details, ...set } : undefined
      if (!details?.prefix || !details.name || !details.licence) throw new Error('Name the set: give set with its prefix, name and licence.')
      const names = Object.keys(read.icons).sort()
      const skipped = read.skipped.map(({ name, reason }) => `${name}: ${reason}`)
      if (names.length === 0) throw new Error(`No icon could be cleaned. ${skipped.join(' ')}`)
      if (editor.workspace() !== workspace) throw new Error('The diagram changed. Try again.')
      const event = { type: 'iconsImported', set: { prefix: details.prefix, name: details.name, licence: details.licence, ...(details.author && { author: details.author }) }, icons: read.icons } as const
      const problem = iconsImportProblem(workspace, event.set, event.icons)
      if (problem) throw new Error(problem)
      return commit(event, () => ({ icons: names.map((name) => `${details.prefix}:${name}`), ...(skipped.length > 0 && { skipped }) }))
    }
    case 'remove_icon_set': {
      const { prefix } = tool.args
      if (!workspace.iconSets?.some((set) => set.prefix === prefix)) throw new Error(`This workspace holds no icon set with the prefix "${prefix}". search_icons says where an icon is.`)
      return commit({ type: 'iconSetRemoved', prefix })
    }
    case 'add_relationship': {
      const { from, to, label, technology, uml, sysml } = tool.args
      if (!connectable(workspace, viewId, from, to)) {
        throw new Error('These boxes cannot be connected on this view. Check the diagram and their IDs.')
      }
      return commit({ type: 'connected', view: viewId, from, to, label, technology, ...(uml && { uml: uml as UmlConnection }), ...(sysml && { sysml: sysml as SysmlConnection }) }, () => ({
        ...editor.workspace().model.connections.at(-1)!,
      }))
    }
    case 'edit_relationship': {
      const { relationship_id: id, label, technology, uml, sysml } = tool.args
      const old = relationship(id)
      // Its label, what it is in UML and what it is in SysML v2 (J140) are a change each.
      const labelled = (uml === undefined && sysml === undefined) || label !== undefined || technology !== undefined
        ? await commit({ type: 'connectionLabelled', connection: id, label: label ?? old.label ?? '', technology })
        : { changed: false }
      const typed = uml === undefined ? { changed: false } : await commit({ type: 'connectionTyped', connection: id, ...(uml && { uml: uml as UmlConnection }) })
      const system = sysml === undefined ? { changed: false } : await commit({ type: 'connectionTyped', connection: id, sysml: sysml as SysmlConnection | null })
      if (uml === undefined && sysml === undefined) return labelled
      return { changed: labelled.changed === true || typed.changed === true || system.changed === true }
    }
    case 'set_key_meaning': {
      const { entry_id: id, meaning } = tool.args
      const entry = keyList(editor.diagramKey()).find((item) => item.id === id)
      if (!entry) throw new Error(`The key of this diagram has no entry ${id}: read_diagram lists its entries.`)
      await commit({ type: 'keyMeaningSet', entry: id, label: entry.words, ...(meaning && { meaning }) })
      return keyNow().find((item) => item.id === id)!
    }
    case 'set_enclosing_boundary': {
      const around = enclosingSwitch(workspace, viewId)
      if (!around) throw new Error('Open the view inside a box that stands in another box: only there is a box around to draw.')
      await commit({ type: 'viewEnclosingSet', view: viewId, shown: tool.args.shown })
      return { view: viewSummary(editor.view()) }
    }
    case 'set_view_notation': {
      const { notation } = tool.args
      await commit({ type: 'viewNotationSet', view: viewId, ...(notation !== 'none' && { notation }) })
      return { view: viewSummary(editor.view()) }
    }
    case 'set_relationship_color': {
      const { relationship_id: id, color } = tool.args
      relationship(id)
      return commit({ type: 'connectionColoured', connection: id, colour: color ?? undefined })
    }
    case 'set_relationship_line': {
      const { relationship_id: id, line } = tool.args
      relationship(id)
      return commit({ type: 'connectionLined', connection: id, ...(line !== 'solid' && { line }) })
    }
    case 'delete_relationships':
      tool.args.relationship_ids.forEach(relationship)
      return commit({ type: 'connectionsRemoved', connections: tool.args.relationship_ids })
    case 'group_boxes': {
      const { box_ids: objects, description, style, color, opacity } = tool.args
      const name = tool.args.name ?? GROUP_STYLE[style!].label
      if (groupable(workspace, viewId, objects).length !== objects.length) {
        throw new Error('These boxes cannot all be grouped on this view.')
      }
      return commit({ type: 'cardsGrouped', view: viewId, objects, name, what: description, style, colour: color, opacity }, () => ({
        ...editor.view().groups?.find((item) => item.name === name),
      }))
    }
    case 'edit_group': {
      const { group_id: id, name, description, style, color, opacity, parent_group_id: parent } = tool.args
      const old = group(id)
      if (parent) {
        group(parent)
        if (framesWithin(view.groups ?? [], id).has(parent)) throw new Error('A frame cannot stand in itself or in a frame inside it.')
      }
      return commit({
        type: 'groupEdited', view: viewId, group: id, name: name ?? old.name, what: description ?? old.type ?? '', style, parent, colour: color, opacity,
      })
    }
    case 'ungroup_boxes':
      tool.args.box_ids.forEach(visible)
      return commit({ type: 'cardsUngrouped', view: viewId, objects: tool.args.box_ids })
    case 'delete_group':
      group(tool.args.group_id)
      return commit({ type: 'groupRemoved', view: viewId, group: tool.args.group_id })
    case 'create_view': {
      const { name, copy, context_of: focus, interaction_id: shown, notation } = tool.args
      if (tool.args.view_id !== undefined) {
        // A SysML view changed after it is made (SysML 8/10): its filters worked out off the page's thread.
        const target = workspace.views.find((item) => item.id === tool.args.view_id)
        if (target?.sysml === undefined) throw new Error(`${tool.args.view_id} is no SysML view: create_view with a name and sysml makes one.`)
        const into = tool.args.inside_box_id
        if (into) box(into)
        if (into !== undefined && (into || undefined) !== target.scope && !canMoveSysmlView(workspace, target.id, into || undefined)) {
          throw new Error(`${target.name ?? target.id} cannot move there: only an added SysML view moves, into a box that is no port or sticky note.`)
        }
        const summary = () => ({ ...viewSummary(editor.workspace().views.find((item) => item.id === target.id)!), boxes: Object.keys(editor.workspace().views.find((item) => item.id === target.id)!.positions) })
        let changed = false
        if (tool.args.sysml !== undefined) {
          const { expose, metaclass, filters, viewpoints, type, render, doc, aliases } = tool.args.sysml
          if (expose !== undefined) throw new Error('expose names the boxes of a new view: place_box and remove_boxes_from_view change the boxes on this one.')
          const refused = metaclass === undefined ? undefined : sysmlViewMetaclassProblem(target, metaclass)
          if (refused !== undefined) throw new Error(`${refused}.`)
          const change: SysmlViewChange = {
            ...(filters !== undefined && { filters }),
            ...(viewpoints !== undefined && { viewpoints }),
            ...(type !== undefined && { type }),
            ...(render !== undefined && { render }),
            ...(doc !== undefined && { doc }),
            ...(aliases !== undefined && { aliases }),
            ...(metaclass !== undefined && { metaclass }),
          }
          const answer = await editSysmlViewInBackground(workspace, target.id, change)
          if (answer.problem !== undefined) throw new Error(answer.problem.problem)
          changed = (await commit({ type: 'viewSysmlSet', view: target.id, sysml: change, ...(answer.filtered !== undefined && { filtered: answer.filtered }) })).changed !== false
        }
        if (into !== undefined && (into || undefined) !== target.scope) changed = (await commit({ type: 'viewMoved', view: target.id, ...(into && { into }) })).changed !== false || changed
        return { changed, ...summary() }
      }
      if (shown !== undefined) {
        // A communication diagram (J112) or a timing diagram (J115) of an interaction: beside a view that shows it, where its lifelines stand.
        const beside = workspace.views.find((item) => item.interaction === shown && !isCommunicationView(item)) ?? workspace.views.find((item) => item.interaction === shown)
        knownInteraction(shown)
        const made = await commit({ type: 'viewAdded', view: beside?.id ?? viewId, name: name!, copy: false, interaction: shown, ...(notation && { notation }) }, () => ({
          ...viewSummary(editor.workspace().views.at(-1)!),
        }))
        if (made.changed === false) throw new Error(`The ${INTERACTION_DIAGRAM[notation ?? 'umlCommunication']} could not be added: a lifeline of ${shown} cannot stand on a view of this box.`)
        if (typeof made.id === 'string' && editor.view().id === viewId && !signal.aborted) await editor.navigate(made.id)
        return made
      }
      if (focus !== undefined) {
        const of = box(focus)
        const known = contextViewOf(workspace, focus)
        const made: Record<string, unknown> = known
          ? viewSummary(known)
          : await commit({ type: 'contextViewAdded', object: focus }, () => ({ ...viewSummary(contextViewOf(editor.workspace(), focus)!) }))
        if (made.changed === false) {
          throw new Error(`${of.name} does not stand on the Overview by itself: only such a box has a System Context view.`)
        }
        if (typeof made.id === 'string' && editor.view().id === viewId && !signal.aborted) await editor.navigate(made.id)
        return made
      }
      // A SysML v2 view (SysML 8/10): its data, and the boxes it exposes on it; its filters then applied to them, as an edit of it.
      const { sysml } = tool.args
      const { expose, filters, ...data } = sysml ?? {}
      for (const one of expose ?? []) box(one)
      if (filters !== undefined && filters.length > 0) {
        const problem = (await editSysmlViewInBackground(workspace, viewId, { filters })).problem
        if (problem !== undefined) throw new Error(problem.problem)
      }
      let made = await commit({ type: 'viewAdded', view: viewId, name: name!, copy, ...(sysml && { sysml: { ...data, metaclass: data.metaclass ?? 'ViewUsage' } as SysmlView, expose: expose ?? [] }) }, () => ({
        ...viewSummary(editor.workspace().views.at(-1)!),
      }))
      if (typeof made.id === 'string' && filters !== undefined && filters.length > 0) {
        const id = made.id
        const answer = await editSysmlViewInBackground(editor.workspace(), id, { filters })
        await commit({ type: 'viewSysmlSet', view: id, sysml: { filters }, ...(answer.filtered !== undefined && { filtered: answer.filtered }) })
        made = { ...viewSummary(editor.workspace().views.find((item) => item.id === id)!) }
      }
      if (typeof made.id === 'string' && editor.view().id === viewId && !signal.aborted) await editor.navigate(made.id)
      return made
    }
    case 'create_flow': {
      const { name, inside_box_id: inside } = tool.args
      if (inside !== undefined) box(inside)
      const from = inside === undefined ? viewId : (findViewInside(workspace, inside)?.id ?? `inside-${inside}`)
      const made = await commit({ type: 'flowAdded', view: from, name }, () => ({
        ...viewSummary(editor.workspace().views.at(-1)!),
      }))
      if (typeof made.id === 'string' && editor.view().id === viewId && !signal.aborted) await editor.navigate(made.id)
      return made
    }
    case 'add_flow_step': {
      const { relationship_id: id, text, technology, reverse, position } = tool.args
      const before = new Set(flowOpen().steps.map((item) => item.id))
      relationship(id)
      if (!flowSteppable(workspace, viewId).some((connection) => connection.id === id)) {
        throw new Error('That relationship cannot be a step here: on a flow inside a box, neither end may be that box or a box around it.')
      }
      return commit({
        type: 'flowStepAdded', view: viewId, connection: id, text,
        ...(technology && { technology }), ...(reverse && { reverse }), ...(position !== undefined && { position: position - 1 }),
      }, () => stepsOf(editor.view()).find((item) => !before.has(item.id)) ?? {})
    }
    case 'edit_flow_step': {
      const { step_id: id, text, technology, reverse } = tool.args
      const old = step(id)
      return commit({ type: 'flowStepEdited', view: viewId, step: id, text: text ?? old.text, technology, reverse }, () => stepNow(id))
    }
    case 'move_flow_step':
      step(tool.args.step_id)
      return commit({ type: 'flowStepMoved', view: viewId, step: tool.args.step_id, position: tool.args.position - 1 }, () => stepNow(tool.args.step_id))
    case 'delete_flow_step':
      step(tool.args.step_id)
      return commit({ type: 'flowStepRemoved', view: viewId, step: tool.args.step_id })
    case 'create_interaction': {
      const { name, inside_box_id: inside, lifeline_box_ids: lifelines, notation } = tool.args
      if (inside !== undefined) box(inside)
      lifelines?.forEach(box)
      const from = inside === undefined ? viewId : (findViewInside(workspace, inside)?.id ?? `inside-${inside}`)
      const made = await commit({ type: 'interactionAdded', view: from, name, ...(lifelines && { lifelines }), ...(notation !== undefined && notation !== 'umlSequence' && { notation }) }, () => ({
        ...viewSummary(editor.workspace().views.at(-1)!),
      }))
      if (typeof made.id === 'string' && editor.view().id === viewId && !signal.aborted) await editor.navigate(made.id)
      return made
    }
    case 'add_message': {
      const { from, to, kind, text, operation, relationship_id: along, position, fragment_id: into, operand, at } = tool.args
      const before = new Set(interactionMessages(interactionOpen()).map((item) => item.id))
      box(from)
      box(to)
      operationOf(to, operation)
      if (along !== undefined) relationship(along)
      if (into !== undefined) {
        const found = fragment(into)
        if (!found.operands[(operand ?? 1) - 1]) throw new Error(`Fragment ${into} has ${found.operands.length} operands.`)
      }
      const result = await commit({
        type: 'messageAdded', view: viewId, kind, from, to, text,
        ...(operation && { operation }), ...(along && { connection: along }),
        ...(position !== undefined && { position: position - 1 }),
        ...(into !== undefined && { fragment: into, operand: (operand ?? 1) - 1 }),
        ...(at !== undefined && { at }),
      }, () => interactionOf(editor.view())?.messages.find((item) => !before.has(item.id)) ?? {})
      if (result.changed === false) throw new Error('That message cannot stand here: both its boxes must be able to stand on this sequence diagram.')
      return result
    }
    case 'edit_message': {
      const { message_id: id, kind, from, to, text, operation, relationship_id: along, at } = tool.args
      const old = message(id)
      if (from) box(from)
      if (to) box(to)
      operationOf(to ?? old.to, operation)
      if (along) relationship(along)
      for (const end of [from, to]) if (end !== undefined && !interactionOpen().lifelines.some((l) => l.object === end)) throw new Error(`Box ${end} is no lifeline here: add_message with it, or place_box, makes it one.`)
      return commit({ type: 'messageEdited', view: viewId, message: id, kind, from, to, text, operation, connection: along, ...(at !== undefined && { at }) }, () => messageNow(id))
    }
    case 'move_message':
      message(tool.args.message_id)
      return commit({ type: 'messageMoved', view: viewId, message: tool.args.message_id, position: tool.args.position - 1 }, () => messageNow(tool.args.message_id))
    case 'delete_message':
      message(tool.args.message_id)
      return commit({ type: 'messageRemoved', view: viewId, message: tool.args.message_id })
    case 'add_fragment': {
      const { operator, operands, text, covers, interaction_id: refersTo } = tool.args
      const interaction = interactionOpen()
      if (refersTo !== undefined) knownInteraction(refersTo)
      const before = new Set(combinedFragments(interaction).map((item) => item.id))
      operands.forEach((operand) => operand.message_ids.forEach(message))
      covers?.forEach((object) => {
        if (!interaction.lifelines.some((l) => l.object === object)) throw new Error(`Box ${object} is no lifeline here.`)
      })
      const named = operands.flatMap((operand) => operand.message_ids)
      if (new Set(named).size !== named.length) throw new Error('Name each message in one operand only.')
      const result = await commit({
        type: 'fragmentAdded', view: viewId, operator,
        operands: operands.map((operand) => ({ ...(operand.guard && { guard: operand.guard }), messages: operand.message_ids })),
        ...(text && { text }), ...(covers && { covers }), ...(refersTo && { interaction: refersTo }),
      }, () => interactionOf(editor.view())?.fragments.find((item) => !before.has(item.id)) ?? {})
      if (result.changed === false) throw new Error('That fragment cannot be added: an operator other than ref needs operands, a ref a text.')
      return result
    }
    case 'edit_fragment': {
      const { fragment_id: id, operator, guards, text, covers, interaction_id: refersTo } = tool.args
      const old = fragment(id)
      if (refersTo) knownInteraction(refersTo)
      if (refersTo !== undefined && old.operator !== 'ref') throw new Error('Only a ref names an interaction.')
      if (operator !== undefined && (operator === 'ref') !== (old.operator === 'ref')) throw new Error('A ref stays a ref, and nothing else becomes one: delete_fragment and add_fragment instead.')
      if (guards && guards.length !== old.operands.length) throw new Error(`Give a guard for each of its ${old.operands.length} operands, in order.`)
      return commit({ type: 'fragmentEdited', view: viewId, fragment: id, operator, guards, text, covers, ...(refersTo !== undefined && { interaction: refersTo }) }, () => fragmentNow(id))
    }
    case 'delete_fragment':
      fragment(tool.args.fragment_id)
      return commit({ type: 'fragmentRemoved', view: viewId, fragment: tool.args.fragment_id })
    // A timing diagram (J115): state changes, constraints, how a band is drawn; on any view of the interaction.
    case 'add_state_change': {
      const { lifeline_id: lifeline, at, state } = tool.args
      lifelineOpen(lifeline)
      const result = await commit({ type: 'stateChangeAdded', view: viewId, lifeline, at, state }, () => {
        const made = interactionOfView(editor.workspace(), viewId)?.stateChanges?.find((item) => item.lifeline === lifeline && item.at === at)
        return made ? stateChangeSaid(made) : {}
      })
      if (result.changed === false) {
        const there = interactionOpen().stateChanges?.find((item) => item.lifeline === lifeline && item.at === at)
        if (there) return stateChangeSaid(there)
        throw new Error('That state change cannot be added: give a state and a time of 0 or more.')
      }
      return result
    }
    case 'edit_state_change': {
      const { state_change_id: id, at, state } = tool.args
      const old = stateChange(id)
      if (at !== undefined && at !== old.at && interactionOpen().stateChanges?.some((item) => item.lifeline === old.lifeline && item.at === at)) {
        throw new Error(`Box ${old.lifeline} already changes its state at ${at}: edit or delete that state change.`)
      }
      const result = await commit({ type: 'stateChangeEdited', view: viewId, change: id, ...(at !== undefined && { at }), ...(state !== undefined && { state }) }, () => {
        const now = interactionOfView(editor.workspace(), viewId)?.stateChanges?.find((item) => item.id === id)
        return now ? stateChangeSaid(now) : {}
      })
      return result.changed === false ? stateChangeSaid(old) : result
    }
    case 'delete_state_change':
      stateChange(tool.args.state_change_id)
      return commit({ type: 'stateChangeRemoved', view: viewId, change: tool.args.state_change_id })
    case 'add_time_constraint': {
      const { lifeline_id: lifeline, from, to, text } = tool.args
      lifelineOpen(lifeline)
      const before = new Set((interactionOpen().timeConstraints ?? []).map((item) => item.id))
      const result = await commit({ type: 'timeConstraintAdded', view: viewId, lifeline, from, ...(to !== undefined && { to }), text }, () => {
        const made = interactionOfView(editor.workspace(), viewId)?.timeConstraints?.find((item) => !before.has(item.id))
        return made ? constraintSaid(made) : {}
      })
      if (result.changed === false) throw new Error('That constraint cannot be added: give a text, and a to that is not before from.')
      return result
    }
    case 'delete_time_constraint': {
      const id = tool.args.constraint_id
      if (!interactionOpen().timeConstraints?.some((item) => item.id === id)) throw new Error(`Unknown constraint here: ${id}. read_diagram lists the time_constraints.`)
      return commit({ type: 'timeConstraintRemoved', view: viewId, constraint: id })
    }
    case 'set_timeline': {
      const { lifeline_id: lifeline, style } = tool.args
      lifelineOpen(lifeline)
      await commit({ type: 'timelineStyled', view: viewId, lifeline, style })
      return { lifeline_id: lifeline, style }
    }
    case 'set_flow_style':
      flowOpen()
      await commit({ type: 'flowStyleSet', view: viewId, style: tool.args.style })
      return { view: viewSummary(editor.view()) }
    case 'rename_view':
    case 'delete_view': {
      const id = tool.args.view_id
      const target = workspace.views.find((item) => item.id === id)
      if (!target?.name) throw new Error('Choose an added view. Its first view cannot be renamed or deleted.')
      if (tool.name === 'rename_view') return commit({ type: 'viewRenamed', view: id, name: tool.args.name })
      const fallback = workspace.views.find((item) => item.scope === target.scope && item.name === undefined)
      const result = await commit({ type: 'viewRemoved', view: id })
      if (viewId === id && editor.view().id === ROOT_VIEW_ID && fallback && !signal.aborted) await editor.navigate(fallback.id)
      return result
    }
    case 'arrange_diagram': {
      const { box_ids: ids, short_paths: shortPaths } = tool.args
      ids?.forEach(visible)
      await editor.arrange(signal, ids, shortPaths)
      return { view_id: viewId }
    }
    case 'load_example': {
      const example = exampleNamed(tool.args.example ?? 'bookshop')!
      if (model.objects.length === 0) {
        return commit({ type: 'exampleLoaded', example: example.id, edition: example.edition }, () => {
          editor.showAdded(new Set())
          return { view_id: viewId }
        })
      }
      // A workspace that has something: the example comes onto this view, beside what is there.
      if (view.flow || view.context !== undefined) throw new Error('An example goes onto a diagram of boxes, not a flow or a System Context view. Open another view.')
      const drawn = interactionNotation(view)
      if (drawn !== undefined) throw new Error(`An example goes onto a diagram of boxes: a ${INTERACTION_DIAGRAM[drawn]} draws an interaction, its cards are its lifelines. Open another view.`)
      const before = new Set(Object.keys(view.positions))
      return commit({ type: 'exampleAdded', view: viewId, example: example.id, edition: example.edition }, () => {
        editor.showAdded(before)
        return { view_id: viewId }
      })
    }
    case 'gather_workspaces':
    case 'update_from_sources': {
      const update = tool.name === 'update_from_sources'
      let chosen: { workspace: string; name: string }[]
      if (tool.name === 'update_from_sources') {
        chosen = workspaceSources(workspace)
        if (chosen.length === 0) throw new Error('Nothing was gathered from another workspace yet: use gather_workspaces.')
      } else {
        const known = await editor.otherWorkspaces()
        chosen = tool.args.workspaces.map((asked) => {
          const found = known.find((one) => one.id === asked) ?? known.find((one) => one.name === asked)
          if (!found) throw new Error(`Unknown workspace: ${asked}. The others are: ${known.map((one) => one.name).join(', ') || 'none'}.`)
          return { workspace: found.id, name: found.name }
        })
      }
      const { sources, unread, later, broken } = await editor.readLandscapes(chosen)
      if (unread.length > 0) throw new Error(`Could not read ${unread.join(', ')}: it is gone, or no longer shared with you.`)
      if (later) throw new Error(`Could not read ${later.join(', ')}: it holds a change that this version of Drillgram cannot read.`)
      if (broken) throw new Error(`Could not read ${broken.join(', ')}: something in Drillgram broke over it.`)
      const from = new Set(chosen.map((one) => one.workspace))
      return commit({ type: 'workspacesGathered', view: ROOT_VIEW_ID, sources, ...(update && { update: true as const }) }, () => ({
        sources: workspaceSources(editor.workspace()),
        boxes: editor.workspace().model.objects.filter((object) => object.sources?.some((link) => from.has(link.workspace))),
      }))
    }
    case 'compare_with_compose': {
      const { box_id: id, text } = tool.args
      box(id)
      try {
        return { box_id: id, differences: composeDrift(workspace, id, text) }
      } catch (error) {
        const line = (error as { line?: number }).line
        throw new Error(`${line !== undefined ? `Line ${line}: ` : ''}${error instanceof Error ? error.message : String(error)}`)
      }
    }
    case 'import_diagram': {
      // Another tool's interaction imported where no view of its notation is open is a sequence or
      // timing diagram of its own, which opens (#42): the answer names the view open after the
      // import, the one the diagram came onto otherwise (an overview stays open beside the
      // sequence diagrams of the interactions it names).
      const shown = () => editor.view().id
      // XMI (#37) says what it read and what it left out.
      if (tool.args.format === 'xmi') {
        const report = await editor.importXmi(tool.args.text, signal)
        return { view_id: shown(), report }
      }
      // A draw.io diagram (J182), named so or given as another format, says what it left out.
      if (tool.args.format === 'drawio' || isDrawioText(tool.args.text)) {
        const report = await editor.importDrawio(tool.args.text, signal)
        return { view_id: shown(), report }
      }
      // PlantUML (J187), named so or given as another format, says what it left out.
      if (tool.args.format === 'plantuml' || isPlantUmlText(tool.args.text)) {
        const report = await editor.importPlantUml(tool.args.text, signal)
        return { view_id: shown(), report }
      }
      // An Excalidraw drawing (J180), named so or given as another format, says what it left out.
      if (tool.args.format === 'excalidraw' || isExcalidrawText(tool.args.text)) {
        const report = await editor.importExcalidraw(tool.args.text, signal)
        return { view_id: shown(), report }
      }
      // A text (J185) says what came and what was left out; a Compose file brings its services.
      if (tool.args.format === 'd2') await loadD2Reader()
      const { read } = readDiagramText(tool.args.format, tool.args.text)
      await editor.importDiagram(read.diagram, signal)
      return tool.args.format === 'compose' ? { view_id: shown() } : { view_id: shown(), report: textReportText(read) }
    }
    case 'import_sysml': {
      const { boxes, kept, leftOut } = await editor.importSysml(tool.args.files ?? tool.args.text!, signal)
      return {
        view_id: editor.view().id,
        boxes: boxes.map((box) => ({ id: box.id, name: box.name, metaclass: box.sysml?.metaclass, ...(box.parent !== undefined && { parent: box.parent }) })),
        kept,
        ...(leftOut.length > 0 && { left_out: leftOut }),
      }
    }
    case 'export_diagram': {
      const { format } = tool.args
      if (format === 'markdown') {
        const file = editor.file()
        return { file_name: fileName(file.name, 'llm'), format, text: workspaceAsMarkdown(file) }
      }
      const file_name = fileName(viewTitle(workspace, viewId), format)
      // SysML v2 (J142): the model under the view's boxes, an imported text edited in place, written in a worker.
      if (format === 'sysml') {
        if (flowSequence(workspace, viewId)) throw new Error('SysML v2 is not written for a flow.')
        return { file_name, format, text: await writeSysmlInBackground(sysmlDiagramOfView(workspace, viewId)) }
      }
      // A picture and XMI's layout show how the lines run, which takes seconds to work out on a large diagram.
      // Not longer than the call is waited for: the agent's next one waits for this one.
      if ((!isTextFormat(format) || format === 'xmi') && editor.linesLaid && !(await orGivenUp(editor.linesLaid(), signal))) {
        throw new Error('Another view was opened while the lines of this one were being laid. Export it again.')
      }
      const now = editor.workspace()
      if (isTextFormat(format)) {
        // A flow (J13) as a sequence diagram; PlantUML for a view in a UML notation (issue #41); XMI a UML model (issue #36).
        return { file_name, format, text: textOf(diagramOfView(now, viewId, editor.drawnView()), format, flowSequence(now, viewId), deploymentDiagramOfView(now, viewId), stateDiagramOfView(now, viewId)) }
      }
      const scene = editor.exportScene()
      const { svg, area, whole } = await drawn(scene, { asked: askedPart(now, viewId, scene, tool.args) })
      const shown = { area, diagram_area: whole }
      if (format === 'svg') return { file_name, format, ...shown, text: svg }
      const size = pictureSize(area.width, area.height, tool.args.size ?? 'model')
      const png = await pngOfSvg(svg, size)
      return { file_name, format, width: size.width, height: size.height, scale: Math.round(size.scale * 1000) / 1000, ...shown, png_base64: toBase64(await png.arrayBuffer()) }
    }
    case 'read_comments':
      return {
        threads: store.comments.value.map(({ card, ...thread }) => ({ ...thread, ...(card && { box_id: card.object }) })),
      }
    case 'add_comment': {
      const { text, box_id: on, at } = tool.args
      if (on !== undefined) visible(on)
      const size = on === undefined ? undefined : cardSize(view, on)
      const offset = size && { x: size.width / 2, y: size.height / 2 }
      const place = on === undefined ? at! : { x: view.positions[on]!.x + offset!.x, y: view.positions[on]!.y + offset!.y }
      const id = crypto.randomUUID()
      store.comment({
        type: 'started', thread: id, comment: crypto.randomUUID(), view: viewId, at: place,
        ...(on !== undefined && { card: { object: on, offset: offset! } }), author: AGENT, text,
      })
      return { id, view: viewId, ...(on !== undefined && { box_id: on }) }
    }
    case 'reply_to_comment': {
      thread(tool.args.thread_id)
      store.comment({ type: 'replied', thread: tool.args.thread_id, comment: crypto.randomUUID(), author: AGENT, text: tool.args.text })
      return { changed: true }
    }
    case 'resolve_comment': {
      const found = thread(tool.args.thread_id)
      if (Boolean(found.resolved) === tool.args.resolved) return { changed: false }
      store.comment(tool.args.resolved ? { type: 'resolved', thread: found.id, author: AGENT } : { type: 'reopened', thread: found.id })
      return { changed: true }
    }
    case 'delete_comment':
      thread(tool.args.thread_id)
      store.comment({ type: 'deleted', thread: tool.args.thread_id })
      return { changed: true }
    case 'list_decisions': {
      const { status } = tool.args
      return { decisions: (workspace.decisions ?? []).filter((d) => status === undefined || d.status === status).map(decisionSummary) }
    }
    case 'read_decision':
      decisionAt(tool.args.number)
      return decisionNow(tool.args.number)
    case 'add_decision': {
      const { title, context, decision, consequences, status, ...rest } = tool.args
      const number = nextDecisionNumber(workspace)
      return commit(
        { type: 'decisionAdded', title, date: dayOf(new Date()), context, decision, consequences, ...(status && { status }), ...aboutOf(rest) },
        () => decisionNow(number),
      )
    }
    case 'edit_decision': {
      const { number, status, title, date, context, decision, consequences } = tool.args
      decisionAt(number)
      const text = { title, date, context, decision, consequences }
      const said = Object.values(text).some((value) => value !== undefined)
      if (said) await commit({ type: 'decisionEdited', number, ...text })
      if (status) await commit({ type: 'decisionStatusSet', number, status })
      return decisionNow(number)
    }
    case 'link_decision':
    case 'unlink_decision': {
      const { number, ...rest } = tool.args
      decisionAt(number)
      await commit({ type: tool.name === 'link_decision' ? 'decisionLinked' : 'decisionUnlinked', number, ...aboutOf(rest) })
      return decisionNow(number)
    }
    case 'supersede_decision': {
      const { number, by } = tool.args
      decisionAt(number)
      decisionAt(by)
      if (number === by) throw new Error('A decision cannot supersede itself.')
      await commit({ type: 'decisionStatusSet', number, status: 'superseded', by })
      return decisionNow(number)
    }
    case 'delete_decision':
      decisionAt(tool.args.number)
      return commit({ type: 'decisionRemoved', number: tool.args.number })
    case 'check_diagram': {
      const id = tool.args.view_id
      const checked = id === undefined ? workspace : store.opened(viewId, id)
      if (id !== undefined && !checked.views.some((item) => item.id === id)) throw new Error('That view is not in this workspace.')
      return checkedSaid(checked, id)
    }
    case 'ignore_hint': {
      const { rule, box_id: object, relationship_id: connection, view_id: view } = tool.args
      const element: HintElement = object === undefined ? { kind: 'connection', id: connection! } : { kind: 'object', id: object }
      const hint = hintKey({ rule, element, view })
      if (!checkWorkspace(view === undefined ? workspace : store.opened(viewId, view)).some((one) => hintKey(one) === hint)) {
        throw new Error('There is no such hint now: check_diagram lists them, each with the view_id to give where it has one.')
      }
      await commit({ type: 'hintIgnored', hint })
      return checkedSaid(editor.workspace())
    }
    case 'switch_hints': {
      const { rule_set: ruleSet, on } = tool.args
      if (!ruleSetsOf(workspace).some((set) => set.id === ruleSet)) {
        throw new Error(`This workspace uses no rule set ${ruleSet}: check_diagram lists those it uses.`)
      }
      await commit({ type: 'hintsSwitched', ruleSet, on })
      return checkedSaid(editor.workspace())
    }
    case 'read_history': {
      const { log, cursor } = store.history.value
      const { after, limit } = tool.args
      const words = store.words(after, after + limit)
      return {
        position: cursor,
        total: log.length,
        entries: log.slice(after, after + limit).map(({ at, who }, index) => ({
          position: after + index + 1,
          at,
          text: words[index]!.says,
          // With a server, who made it (#87).
          ...(who && { by: who }),
        })),
      }
    }
    case 'move_history': {
      const { cursor, log } = store.history.value
      const { action, position } = tool.args
      const to = action === 'undo' ? cursor - 1 : action === 'redo' ? cursor + 1 : position
      if (to === undefined || to < 0 || to > log.length) throw new Error('No history entry at that position.')
      if (to !== cursor && !(await editor.travel(to))) throw new Error('Drillgram could not save the history position.')
      return { position: to, total: log.length }
    }
    case 'add_region': {
      // A region of a composite state (J105): a frame on the view inside it, around its own states.
      const { box_id: id, box_ids: objects } = tool.args
      box(id)
      const inside = findViewInside(workspace, id)
      const own = (object: string) => model.objects.find((each) => each.id === object)?.parent === id
      if (!inside || !objects.every(own) || groupable(workspace, inside.id, objects).length !== objects.length) {
        throw new Error('A region holds states inside the box, on the view inside it: add them there first (open_view with inside_box_id).')
      }
      const name = tool.args.name ?? `Region ${(inside.groups?.length ?? 0) + 1}`
      return commit({ type: 'cardsGrouped', view: inside.id, objects, name }, () => ({
        ...findViewInside(editor.workspace(), id)?.groups?.find((item) => item.name === name),
      }))
    }
    case 'define_stereotype': {
      // One change (UML 15/15): the profile, the stereotype with its tags, the metaclasses and the extensions.
      const { profile, name, extends: extended, tags } = tool.args
      const result = await commit({ type: 'stereotypeDefined', profile, stereotype: name, extends: extended, ...(tags && { tags: tags as UmlAttribute[] }) })
      const defined = profilesNow().find((one) => one.name === profile.trim())
      return { ...result, ...(defined && { profile: { ...defined, stereotypes: undefined }, stereotype: defined.stereotypes.find((one) => one.name === name.trim()) }) }
    }
    case 'apply_stereotype': {
      const { box_id: id, tagged_values: values } = tool.args
      const old = box(id)
      if (!old.uml) throw new Error(`Box ${id} is no UML element: give it a metaclass first (edit_box with uml).`)
      const stereotype = tool.args.stereotype.replace(/^(«|<<)\s*(.*?)\s*(»|>>)$/, '$2')
      const had = old.uml.stereotypes ?? []
      const uml: UmlElement = {
        ...old.uml,
        stereotypes: had.includes(stereotype) ? had : [...had, stereotype],
        taggedValues: { ...old.uml.taggedValues, [stereotype]: { ...ownOf(old.uml.taggedValues, stereotype), ...values } },
      }
      const result = await commit(editor.editBox(id, old.name, { uml }))
      const now = editor.workspace()
      const kept = now.model.objects.find((object) => object.id === id)?.uml
      return {
        ...result,
        box_id: id,
        stereotypes: kept?.stereotypes ?? [],
        tagged_values: kept?.taggedValues ?? {},
        hints: checkWorkspace(now).filter((hint) => PROFILE_HINTS.includes(hint.rule) && hint.element.id === id).map((hint) => hint.message),
      }
    }
    case 'add_constraint': {
      // An OCL constraint (UML 10/15): a note stuck on the box, its context; or one beside a line, tied to it (#42).
      const { box_id: id, relationship_id: line, specification, name } = tool.args
      if (line !== undefined) {
        relationship(line)
        if (!view.connections.includes(line)) throw new Error(`Relationship ${line} is not shown on this view.`)
      } else {
        visible(id!)
        if (box(id!).shape === 'stickyNote') throw new Error('A constraint goes on a box that is no sticky note.')
      }
      const before = new Set(model.objects.map((object) => object.id))
      const on = line !== undefined ? { connection: line } : { object: id! }
      const result = await commit({ type: 'constraintAdded', view: viewId, ...on, specification, ...(name && { name }) }, () => ({
        changed: true,
        ...constraintNow(editor.workspace().model.objects.find((object) => !before.has(object.id) && object.uml?.metaclass === 'Constraint')?.id),
      }))
      return result
    }
    case 'edit_constraint': {
      const { constraint_id: id, specification, name } = tool.args
      const old = constraintBox(id)
      const said = specification ?? old.uml!.specification ?? ''
      const uml: UmlElement = { ...old.uml!, specification: said }
      const result = await commit({ type: 'objectEdited', object: id, name: name ?? constraintCalled(old.name, said, old), details: { uml } })
      return { ...result, ...constraintNow(id) }
    }
    case 'delete_constraint':
      constraintBox(tool.args.constraint_id)
      return commit({ type: 'objectsRemoved', objects: [tool.args.constraint_id] })
    case 'check_constraints': {
      const wanted = tool.args.constraint_id
      if (wanted !== undefined) constraintBox(wanted)
      const now = editor.workspace()
      const line = (id: string) => now.model.connections.find((connection) => connection.id === id)
      const named = (id: string) => now.model.objects.find((object) => object.id === id)?.name ?? line(id)?.label ?? id
      // A box or a relationship (#42), by the key an agent passes it with.
      const which = (id: string) => (line(id) ? { relationship_id: id } : { box_id: id })
      return {
        constraints: checkConstraints(now)
          .filter((check) => wanted === undefined || check.id === wanted)
          .map((check) => ({
            id: check.id,
            name: check.name,
            specification: check.specification,
            ...(check.context && { context: { ...(check.context.id !== undefined && which(check.context.id)), name: check.context.name, level: check.context.level } }),
            ...(check.problem && { problem: check.problem }),
            ...(check.unchecked && { unchecked: check.unchecked }),
            // A definition not read (#43): it takes the name of a feature, or of an earlier definition.
            ...(check.conflicts && { conflicts: check.conflicts }),
            results: check.results.map((result) => ({
              ...which(result.element),
              name: named(result.element),
              clause: result.clause,
              ...(result.name !== undefined && result.kind === undefined && { invariant: result.name }),
              ...(result.derivation && { derives: result.derivation.property }),
              // A pre- or postcondition or a body (#42): of which operation, at which call.
              ...(result.kind !== undefined && { clause_kind: result.kind, ...(result.name !== undefined && { clause_name: result.name }), ...(result.operation !== undefined && { operation: result.operation }) }),
              // An initial value at a create message (#43): of which attribute.
              ...(result.initial && { initial: result.initial.property }),
              // A call inside an interaction use (#44): the refs it was reached through, the outermost first.
              ...(result.call && {
                call: {
                  interaction_id: result.call.interaction,
                  message_id: result.call.message,
                  text: result.call.text,
                  ...(result.call.via && { via: result.call.via.map((use) => ({ interaction_id: use.interaction, fragment_id: use.fragment, text: use.text })) }),
                  ...(result.call.gate && { gate: { name: result.call.gate.name, message_id: result.call.gate.message } }),
                },
              }),
              outcome: result.outcome,
              ...(result.reason !== undefined && { reason: result.reason }),
              ...(result.derivation?.said !== undefined && { said: result.derivation.said, derived: result.derivation.value }),
              ...(result.initial?.said !== undefined && { said: result.initial.said, initial_value: result.initial.value }),
              // What a postcondition determined of the receiver after the call, which the next calls see (#43).
              ...(result.determines && { determines: result.determines }),
            })),
          })),
      }
    }
    case 'move_box_into': {
      // Into another box, or out to the top without into_box_id (J121).
      const { box_id: id, into_box_id: into } = tool.args
      box(id)
      if (into !== undefined) box(into)
      if (!canMoveInto(workspace, id, into)) {
        throw new Error(into === undefined
          ? `Box ${id} cannot move out to the top: it stands there already.`
          : `Box ${id} cannot move into ${into}: not into itself, a box inside it, or the box it stands in already.`)
      }
      return commit({ type: 'objectMovedInto', object: id, ...(into !== undefined && { into }) }, () => {
        const parent = editor.workspace().model.objects.find((object) => object.id === id)?.parent
        return { id, ...(parent !== undefined && { parent }) }
      })
    }
    case 'list_tutorials':
    case 'start_tutorial':
    case 'tutorial_status':
    case 'check_tutorial_step':
    case 'solve_tutorial_step':
    case 'load_tutorial_checkpoint': {
      // The tutorials (Tutorial 3/11): on the lesson beside the canvas, which the agent shares with the user.
      if (!editor.tutorials) throw new Error('This tab has no tutorials: open the workspace in the editor, not as a guest or read-only.')
      return runTutorialTool(tool, { ...editor.tutorials, ws: editor.workspace, commit: (event) => commit(event) })
    }
    case 'change_box_kind': {
      // Another kind, keeping its ID, name, parts and relationships (#58, J122).
      const { box_id: id, kind, shape, uml, sysml, technology, icon } = tool.args
      const was = box(id)
      if (icon !== undefined) await iconsKnown([icon])
      const to = {
        kind,
        ...(shape !== undefined && { shape }),
        ...(uml !== undefined && { uml: uml.metaclass, ...(uml.kind !== undefined && { pseudostate: uml.kind }) }),
        ...(sysml !== undefined && { sysml: sysml.metaclass }),
        ...(technology !== undefined && { technology }),
        ...(icon !== undefined && { icon }),
      }
      const problem = kindChangeProblem(workspace, id, to)
      if (problem !== undefined) throw new Error(`Box ${id} cannot change its kind: ${problem}`)
      return commit(kindChangedEvent(workspace, id, to)!, () => {
        const now = editor.workspace().model.objects.find((object) => object.id === id)!
        return {
          id,
          kind: now.kind,
          ...(now.shape !== undefined && { shape: now.shape }),
          ...(now.uml !== undefined && { uml: now.uml }),
          ...(now.sysml !== undefined && { sysml: now.sysml }),
          ...(now.technology !== undefined && { technology: now.technology }),
          ...(now.icons?.[0] !== undefined && { icon: now.icons[0] }),
          dropped: droppedByKindChange(was, now),
        }
      })
    }
    default:
      throw new Error('This tab does not support that tool. Reload Drillgram and start sharing again.')
  }
}
