<script setup lang="ts">
import { computed, defineAsyncComponent, markRaw, nextTick, onBeforeUnmount, onScopeDispose, provide, ref, shallowRef, useTemplateRef, watch, watchEffect } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { until, useElementSize, useEventListener, useMediaQuery, useRafFn, useResizeObserver, watchDebounced } from '@vueuse/core'
import {
  CopyPlusIcon,
  ImagePlusIcon,
  PaletteIcon,
  CopyIcon,
  PencilIcon,
  SplineIcon,
  ZoomInIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  StickyNoteIcon,
  HistoryIcon,
  LightbulbIcon,
  MessageSquarePlusIcon,
  MessagesSquareIcon,
  LayoutDashboardIcon,
  PencilRulerIcon,
  ChevronDownIcon,
  ListChecksIcon,
  LoaderCircleIcon,
  LockIcon,
  CompassIcon,
  GraduationCapIcon,
  RouteIcon,
  LockOpenIcon,
  Redo2Icon,
  Trash2Icon,
  GroupIcon,
  ChartNoAxesGanttIcon,
  WaypointsIcon,
  SquarePlusIcon,
  XIcon,
  Undo2Icon,
  ScrollTextIcon,
  CheckIcon,
  ShapesIcon,
} from '@lucide/vue'
import { Background, EdgeLabelRenderer, MarkerType, MiniMap, Panel, VueFlow } from '@xyflow/vue'
import { DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuItemIndicator, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import type { Connection, EdgeChange, NodeDragEvent, NodeMouseEvent } from '@xyflow/vue'
import '@xyflow/vue/style.css'
import {
  CARD_GAP,
  ELEMENT_KINDS,
  applyEvent,
  dayOf,
  decisionCounts,
  decisionsMarkdown,
  FRAME,
  GROUP_FRAME,
  ROOT_VIEW_ID,
  STICKY_NOTE,
  isStickyNote,
  isPort,
  isDeploymentNode,
  deployedIn,
  portPlace,
  portSide,
  framePorts,
  noteTitle,
  constraintName,
  isConstraint,
  notesOn,
  boxesAround,
  moveTargets,
  kindChangeProblem,
  connectable,
  exampleNamed,
  groupable,
  breadcrumb,
  cardSize,
  flowStyle,
  modelGraph,
  modelTree,
  describeEvent,
  deploymentDiagramOfView,
  diagramOfView,
  drillDown,
  UML_INTERACTION_NODES,
  interactionViewOf,
  opensOntoInteraction,
  viewOfInteraction,
  eventView,
  fitsOnView,
  groupFramesStayClear,
  cardsWithin,
  frameBoxes,
  stickyNotes,
  holdsCard,
  importedLines,
  framesWithin,
  flowLines,
  flowSequence,
  flowAtHand,
  flowSteppable,
  stepEnds,
  hintKey,
  hintsOnView,
  ruleSetsOf,
  openView,
  liftedConnections,
  liftedLabel,
  placeableObjects,
  reachesCard,
  canLeaveOff,
  taggedWith,
  tagsOf,
  viewTitle,
  viewsOf,
  diagramTitle,
  titleParts,
  FILL_COLOURS,
  LINE_COLOURS,
  contextable,
  contextViewOf,
  enclosingOf,
  enclosingStaysClear,
  enclosingSwitch,
  ENCLOSING_FRAME,
  LINE_STYLES,
  deletionImpact,
  dependencyMatrix,
  findUsages,
  findViewInside,
  impactText,
  NOTATION_LABEL,
  effectiveNotation,
  UML_ACTIVITY_EDGES,
  UML_ACTIVITY_NODES,
  VIEW_NOTATIONS,
  isActivityEdge,
  isActivityNode,
  classifierAttributes,
  isClassifier,
  isControlNode,
  isViewNotation,
  parseTransitionLabel,
  plantumlWrites,
  stateDiagramOfView,
  sameUml,
  sameSysml,
  SYSML_CONNECTION_METACLASSES,
  SYSML_CONTROL_NODES,
  isSysmlDefinition,
  isSysmlUsage,
  isSysmlBehaviourLine,
  isInterconnectionJunction,
  nestedCards,
  NESTED_HEAD,
  sysmlSign,
  isSysmlPin,
  tidySysmlConnection,
  tidySysmlElement,
  tidyUmlElement,
  umlLineKeyword,
  interconnectionLabel,
  JUNCTION_END,
  junctionEndFlows,
  allocationLabel,
  sysmlLineKeyword,
  sysmlEventMarks,
  sysmlLifelineEventsOf,
  sysmlSubjectFrame,
  sysmlRequirements,
  composeDrift,
  driftView,
  linkedFrom,
  workspaceSources,
  combinedFragments,
  whyRefNamesNone,
  fragmentName,
  interactionLayout,
  interactionOfView,
  communicationLabel,
  isCommunicationView,
  interactionNotation,
  INTERACTION_DIAGRAM,
  isInteractionNotation,
  timingLayout,
  timelineStyle,
  messageNumbers,
  placedMessages,
  interactionMessages,
  SELF_MESSAGE,
  profilesOf,
  callableOperations,
  stereotypesAvailable,
  xmiReportText,
  excalidrawReportText,
  textReportText,
  drawioReportText,
  ownSize,
  sysmlDiagramOfView,
  canMoveSysmlView,
  sysmlViewMetaclassProblem,
  inheritedChangeProblem,
  inheritedFrom,
  outsideNameBox,
  portNameOutside,
  sysmlTitle,
} from '@drillgram/model'
import type { DriftEntry } from '@drillgram/model'
import type { BorderSide, BoxShape, Connection as ModelConnection, Diagram, DiagramFile, DiagramLayout, DrawnBox, ElementKind, FrameLook, GroupStyle, Hint, ModelObject, ObjectDetails, Point, PseudostateKind, SequenceNotation, Size, SysmlConnection, SysmlConnectionMetaclass, SysmlMetaclass, SysmlViewChange, UmlConnection, UmlMetaclass, ViewGroup, WorkspaceEvent } from '@drillgram/model'
import { UML_STRUCTURE_KEY } from './canvas/structureShapes'
import { drawnAsClassifier, emptyUmlForm, endsFormOf, relationshipKindOf, umlFormOf, umlOfForm, umlOfKind } from './canvas/umlForm'
import type { EndsForm, RelationshipKind, UmlForm } from './canvas/umlForm'
import { drawnAsSysml, drawnInSysmlOutline, emptySysmlForm, sysmlFormOf, sysmlOfForm } from './canvas/sysmlForm'
import type { SysmlForm } from './canvas/sysmlForm'
import { sysmlLineFieldsOf, sysmlLineFormOf, sysmlOfLineForm } from './canvas/sysmlLineForm'
import type { SysmlLineForm } from './canvas/sysmlLineForm'
import { GROUP_STYLE } from './canvas/groupStyles'
import { MIN_ZOOM, MIN_ZOOM_NARROW, coveredStrip } from './canvas/fit'
import { STRUCTURE_KEY_SIGNS } from './canvas/componentNodes'
import type { StructureKeySign } from './canvas/componentNodes'
import { inlineMessageLines, namedInteractions } from './canvas/interactionNodes'
import { packLanes } from './canvas/lanes'
import { iconUrl } from '../composables/useTechIcons'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import AddObjectForm from './AddObjectForm.vue'
import AppHeader from './AppHeader.vue'
import ExistingObjectPicker from './ExistingObjectPicker.vue'
import ClearWorkspace from './ClearWorkspace.vue'
import ExportMenu from './ExportMenu.vue'
import FileMenu from './FileMenu.vue'
import FullScreenButton from './FullScreenButton.vue'
import ImportMenu from './ImportMenu.vue'
import ExampleCatalogue from './ExampleCatalogue.vue'
import GatherDialog from './GatherDialog.vue'
import ConnectToDialog from './ConnectToDialog.vue'
import MoveIntoDialog from './MoveIntoDialog.vue'
import ChangeKindDialog from './ChangeKindDialog.vue'
import ComposeDriftPanel from './ComposeDriftPanel.vue'
import { readLandscapes } from '../lib/landscapes'
import HistoryPanel from './HistoryPanel.vue'
import HintsPanel from './HintsPanel.vue'
import TagsPanel from './TagsPanel.vue'
import type { ShownTagGroup } from './TagsPanel.vue'
import TagForm from './TagForm.vue'
import { hiddenByLens, knownTags, tagColour, useTagLens } from '../composables/useTagLens'
import { useHints } from '../composables/useHints'
import { useBreadcrumbRoom } from '../composables/useBreadcrumbRoom'
import { elementKey, holdHints } from '../lib/holdHints'
import IconPicker from './IconPicker.vue'
import { provideIconPictures } from '../composables/useIconPictures'
import { useIconCatalogue } from '../composables/useIconCatalogue'
import { iconPick } from '../lib/iconPick'
import ObjectSearch from './ObjectSearch.vue'
import ShapePicker from './ShapePicker.vue'
import ShareMenu from './ShareMenu.vue'
import TourGuide from './TourGuide.vue'
import ViewTabs from './ViewTabs.vue'
import ModelViewsMenu from './ModelViewsMenu.vue'
import NewSequenceDiagram from './NewSequenceDiagram.vue'
import SysmlViewForm from './SysmlViewForm.vue'
import UsagesPanel from './UsagesPanel.vue'
import type { ShownUsages } from './UsagesPanel.vue'
import DependencyMatrix from './DependencyMatrix.vue'
import ModelGraph from './ModelGraph.vue'
import ModelTree from './ModelTree.vue'
import RequirementsGrid from './RequirementsGrid.vue'
import { sequenceLayout } from './canvas/sequenceLayout'
import type { MatrixCellShown } from './DependencyMatrix.vue'
import FlowSteps from './FlowSteps.vue'
import InteractionPanel from './InteractionPanel.vue'
import type { ShownFragment, ShownMessage } from './InteractionPanel.vue'
import InteractionLayer from './canvas/InteractionLayer.vue'
import type { InteractionItem } from './canvas/InteractionLayer.vue'
import TimingLayer from './canvas/TimingLayer.vue'
import type { TimingItem } from './canvas/TimingLayer.vue'
import TimingPanel from './TimingPanel.vue'
import type { ShownConstraint, ShownStateChange } from './TimingPanel.vue'
import type { InteractionNotation } from '@drillgram/model'
import type { ShownStep } from './FlowSteps.vue'
import GroupForm from './GroupForm.vue'
import type { Found } from './ObjectSearch.vue'
import CanvasControls from './canvas/CanvasControls.vue'
import CanvasKey from './canvas/CanvasKey.vue'
import CanvasPointers from './canvas/CanvasPointers.vue'
import CanvasSelections from './canvas/CanvasSelections.vue'
import CanvasQuickMenu from './canvas/CanvasQuickMenu.vue'
import CardMenu from './canvas/CardMenu.vue'
import { cardMenu, inGroups } from './canvas/cardMenu'
import type { CardMenuItem } from './canvas/cardMenu'
import CanvasToolDrop from './canvas/CanvasToolDrop.vue'
import CanvasMarks from './canvas/CanvasMarks.vue'
import MinimapMarks from './canvas/MinimapMarks.vue'
import type { CameraMarks } from './canvas/cameraMarks'
import CanvasComments from './comments/CanvasComments.vue'
import CommentsPanel from './comments/CommentsPanel.vue'
import DecisionsPanel from './decisions/DecisionsPanel.vue'
import { useComments } from './comments/useComments'
import type { QuickMenuItem } from './canvas/CanvasQuickMenu.vue'
import ConnectionEdgeView from './canvas/ConnectionEdge.vue'
import ObjectNodeView from './canvas/ObjectNode.vue'
import { gapsFor, guidesFor, sizesFor } from './canvas/alignment'
import { besideTheirCards } from './canvas/besideFrame'
import type { Side } from './canvas/besideFrame'
import type { ColumnRow } from './canvas/columns'
import type { Guide } from './canvas/alignment'
import { CARD, elbow } from './canvas/geometry'
import { placeInSight } from './canvas/cardPlace'
import { cardFormRoom, floatingPanels, placeForm } from './canvas/formPlace'
import { placeBeside, placeDocked } from './canvas/barPlace'
import type { Box } from './canvas/geometry'
import { joins, routePath } from './canvas/routePath'
import { toOutlines } from './canvas/outlineEnds'
import { routeWithClearLabels } from './canvas/routeLabels'
import { portRequest } from './canvas/portRoutes'
import { nearestPlace, placeBlock } from './canvas/blockPlace'
import { LINES_STOP, enterLines } from './canvas/lineFocus'
import { useCanvasKeys } from './canvas/useCanvasKeys'
import { LINE_DASHES } from './canvas/lineStyles'
import { cardFits, cardRoom } from './canvas/cardRoom'
import type { CardText } from './canvas/cardRoom'
import { languageIcon } from './canvas/codeLanguages'
import { clearErrors, showError } from '../composables/useErrors'
import { useLock } from '../composables/useLock'
import { useShortLines } from '../composables/useShortLines'
import { COLOUR_PREVIEWS, useColourPreview } from '../composables/useColourPreview'
import { useNotesHidden } from '../composables/useNotesHidden'
import { startToolDrag } from '../composables/useToolDrag'
import type { DragTool } from '../composables/useToolDrag'
import { useNarrow, useTouch } from '../composables/useTouch'
import { KIND_ICON, KIND_LABEL, SHAPE_LIBRARIES, cardType, iconLibraries, kindLibraries } from './canvas/kinds'
import type { Shape } from './canvas/kinds'
import { MOD } from './canvas/shortcuts'
import { recentShapes, rememberShape } from './canvas/recentShapes'
import { labelSize, textWidth } from './canvas/labelSize'
import { LEGIBLE_LABEL, LIT_LABEL, boxOfPlace, farLabels, litLabels, outOfTheWay, pointedLabel } from './canvas/farLabels'
import type { FarLabel, FarLabelInput } from './canvas/farLabels'
import { boundaryNameAt, boundaryNameBox, clearOf, frameTag, groupNameAt, groupNameBox, namesInTheWay, type GrownGroupName } from './canvas/frameNames'
import { CANVAS_ACTIONS, CANVAS_AGENT_TOUCHED, CANVAS_DECISIONS, CANVAS_DRAG, CANVAS_FADED, CANVAS_FAR_LABELS, CANVAS_LIT_LABELS, CANVAS_POINTED_LABELS, CANVAS_HINTS, CANVAS_NOTE_TARGET, CANVAS_STEREOTYPES } from './canvas/types'
import { clearOfCards, noteTarget, tether, tetherToLine } from './canvas/notes'
import type { CanvasActions, ConnectionEdge, ObjectNode } from './canvas/types'
import { arrangeInBackground, routeInBackground, useLayoutEngine } from '../composables/useLayoutEngine'
import { laidOnPage } from '../lib/lineRouter'
import type { Routes } from 'tidy-layout'
import { arrangeNested } from '../lib/arrangeNested'
import type { Reach } from '../lib/arrangeNested'
import { readXmiInBackground } from '../lib/xmiImport'
import { editSysmlViewInBackground, readSysmlFilesInBackground, readSysmlInBackground } from '../lib/sysmlImport'
import type { SysmlFile } from '@drillgram/model/sysml-text'
import { drawnPlaces, placesInside } from '../lib/drawnPlaces'
import { laidOut } from '../lib/laidOut'
import { readExcalidrawInBackground } from '../lib/excalidrawImport'
import { readPlantUmlInBackground } from '../lib/plantumlImport'
import { readDrawioInBackground } from '../lib/drawioImport'
import { sysmlPlaces } from '../lib/sysmlPlaces'
import { sysmlViewPlaces } from '../lib/sysmlViewPlaces'
import type { SysmlArrange } from '../lib/sysmlPlaces'
import type { Scene, SceneConnector } from '../export/svg'
import { timingBoxes } from '../export/timingSvg'
import { keyList } from '../export/key'
import type { DiagramKey, KeyEntry, UmlKeyRelationship } from '../export/key'
import { useTechIcons } from '../composables/useTechIcons'
import { save } from '../export/download'
import { useWorkspaceStore } from '../composables/useWorkspaceStore'
import type { WorkspaceStore } from '../composables/useWorkspaceStore'
import { touchedBy } from '../lib/agentTouched'
// Types alone: the agent's tools load when an agent connects.
import type { AgentEditor } from '../lib/agentEditor'
import { failureText } from '../lib/api'
import { agentSharingAvailable } from '../lib/agentSharing'
import type { AgentTool } from '../lib/agentProtocol'
import { isUmlNotation, usesUml } from '../lib/umlInUse'
import { isSysmlNotation, usesSysml } from '../lib/sysmlInUse'
import { BROUGHT_KEY, localHistory } from '../lib/localWorkspace'
import { viewPathOf } from '../lib/viewPath'
import { useWorkspaces } from '../composables/useWorkspaces'
import { TOUR_BOX, TOUR_WORKSPACE } from '../tour/steps'
import type { TourPlace, TourScene } from '../tour/steps'
// The tutorials (Tutorial 2/11): the lesson beside the canvas and the catalogue.
import type { Nav } from '@drillgram/model'
import { customIcon, deletedText, iconSetInWords } from '@drillgram/model'
import type { History } from '@drillgram/model'
import LessonPanel from './tutorial/LessonPanel.vue'
import { keepPreview, previewOfWorkspace } from '../lib/previews'
import TutorialCatalogue from './tutorial/TutorialCatalogue.vue'
import { useLesson } from '../composables/useLesson'
import { bookmarkInWorkspace } from '../tutorials/bookmark'
import type { CourseEntry } from '../tutorials/catalogue'

/** The view to show, from the address; the Overview when absent or unknown. */
const props = defineProps<{ viewId?: string }>()

/**
 * The shapes "Add shape" offers, on every diagram alike: a box of any kind may stand anywhere, in
 * any other box. C4's elements are shapes like the plain box; no kind says what lives in what.
 */
const KINDS: ElementKind[] = [...ELEMENT_KINDS]

// Every change goes through `dispatch`, which logs it: that is what undo, redo and the timeline
// step through.
const store = useWorkspaceStore()
const { history } = store
// Locked (J66): the workspace is looked at, not changed, in this browser. The controls that
// change it are not offered, and a change of the editor that comes through anyway is not made.
// An agent (J7) writes to the store itself and is not held back.
const route = useRoute()
const workspaceKey = String(route.params.workspace ?? route.params.room ?? '')
/** In the viewer (J80): locked for good, with nothing on screen that changes anything. */
const readOnly = store.readOnly === true
/** With a server, a member who may only look (J134): locked for good too, the rest of the editor as ever. */
const viewer = store.role === 'viewer'
const locked = readOnly || viewer ? ref(true) : useLock(workspaceKey)
// Viewing the past (J149): the timeline of the history went back. The diagram is looked at, as
// when locked, until "Back to now" or "Restore this version"; undo and redo step along the log as
// ever, and so does an agent's own move_history, which enters no viewing. Reaching now ends it.
const viewingPast = ref(false)
watch(() => history.value.cursor >= history.value.log.length, (now) => now && (viewingPast.value = false), { flush: 'sync' })
/** The editor changes nothing now: locked (J66), or viewing the past (J149). */
const frozen = computed(() => locked.value || viewingPast.value)
/** Why an edit control is disabled while viewing the past (J149). */
const PAST = 'Viewing the past: Back to now or Restore this version'
/** Arrange puts short lines first (J131): this browser's choice, in the menu "More". */
const shortLines = useShortLines()
/** Where a view of this workspace is, by the address of the one that is open. */
const viewPath = (viewId: string, rootViewId: string) => viewPathOf(route, viewId, rootViewId)
/** Tool calls of an agent at work through the editor (an import, "Arrange"): their changes are the agent's (J7). */
let agentWork = 0
const dispatch = (event: WorkspaceEvent) => {
  if (frozen.value) return
  // What a SysML part has from its definition is changed there (J152): said, not made.
  const inherited = inheritedChangeProblem(workspace.value, event)
  if (inherited !== undefined) {
    showError(inherited)
    return
  }
  const was = history.value
  store.dispatch(event, agentWork > 0 ? 'agent' : undefined)
  sayDeleted(was)
}
/** Working on this workspace with others; a guest is in somebody else's (collab/, J19). */
const sharing = store.sharing
const guest = sharing?.role === 'guest'
const router = useRouter()

// What is on screen: the workspace with the view of the address opened, that is created the first
// time and filled from the model where C4 defines its content (the Overview, System Context).
// Opening is no change and is not saved; `applyEvent` opens the view of a change the same way.
const workspace = computed(() => openView(store.workspace.value, props.viewId ?? ROOT_VIEW_ID))

// The diagram on screen: one view of the model.
const view = computed(() => {
  const views = workspace.value.views
  return views.find((v) => v.id === props.viewId) ?? views.find((v) => v.id === ROOT_VIEW_ID)!
})
const viewId = computed(() => view.value.id)
// Comments (J17): pins on the diagram, kept in the log but no change of it; taken also while locked.
const comments = useComments(store, workspace, view, sharing)
const showComments = ref(false)
watch(viewId, () => {
  comments.placing.value = false
  comments.opened.value = undefined
})

// Tags and perspectives (J12): the tags are the workspace's; the focus, the hidden tags and the
// perspective are the reader's (useTagLens), kept in this browser and on every view until
// switched off. A box the focus or a hidden tag leaves out is not drawn, nor its lines.
const tagLens = useTagLens(workspaceKey)
const showTags = ref(false)
/** The boxes the reader's focus and hidden tags leave out, on every view. */
const hiddenByTags = computed(() => {
  const lens = tagLens.value
  if (lens.focus.length === 0 && lens.hidden.length === 0) return new Set<string>()
  const known = knownTags(workspace.value)
  return new Set(workspace.value.model.objects.filter((o) => hiddenByLens(lens, o.tags, known)).map((o) => o.id))
})
/** The group of tags of the perspective the reader looks through, while it is there. */
const perspectiveGroup = computed(() => workspace.value.tags?.find((group) => group.id === tagLens.value.perspective))
/** A box's badge under the perspective: its tag of the group, in that tag's colour. */
function badgeOf(objectId: string) {
  const group = perspectiveGroup.value
  const tag = group && tagsOf(workspace.value, objectId).find((each) => each.group.id === group.id)?.tag
  return group && tag ? { group: group.name, tag: tag.name, colour: tagColour(group, tag.id) } : undefined
}
/** Put a tag in a list of the lens, or take it out. */
function toggleTag(list: 'focus' | 'hidden', tagId: string) {
  const now = tagLens.value[list]
  tagLens.value = { ...tagLens.value, [list]: now.includes(tagId) ? now.filter((id) => id !== tagId) : [...now, tagId] }
}
function togglePerspective(groupId: string) {
  const { perspective, ...rest } = tagLens.value
  tagLens.value = perspective === groupId ? rest : { ...rest, perspective: groupId }
}
/** The groups of tags as the panel lists them, each tag with how many boxes carry it. */
const tagGroups = computed<ShownTagGroup[]>(() =>
  (workspace.value.tags ?? []).map((group) => ({
    id: group.id,
    name: group.name,
    tags: group.tags.map((tag) => ({ id: tag.id, name: tag.name, boxes: taggedWith(workspace.value, tag.id).length, colour: tagColour(group, tag.id) })),
  })),
)
// The tags of one box: its card's "Tags" opens them where it was pressed.
const tagsOfBox = ref<{ id: string; at: Point }>()
const tagFormStyle = computed(() => {
  const at = tagsOfBox.value?.at
  if (!at) return undefined
  const [width, height] = [300, 260]
  const within = (value: number, room: number) => Math.max(8, Math.min(value, room - 8))
  return { left: `${within(at.x + 8, window.innerWidth - width)}px`, top: `${within(at.y - 40, window.innerHeight - height)}px` }
})
const boxTags = computed(() =>
  tagsOfBox.value ? tagsOf(workspace.value, tagsOfBox.value.id).map(({ group, tag }) => ({ id: tag.id, name: tag.name, group: group.name })) : [],
)
const offeredTags = computed(() => (workspace.value.tags ?? []).map((group) => ({ name: group.name, tags: group.tags.map((tag) => tag.name) })))
function tagBox(group: string, tag: string) {
  const id = tagsOfBox.value?.id
  tagsOfBox.value = undefined
  if (id !== undefined) dispatch({ type: 'objectTagged', object: id, group, tag })
}

// Left off this view (J94): what the open view leaves off, named in a note beside the key.
const leftOff = computed(() => (view.value.leftOff ?? []).map((id) => ({ id, name: objectName(id) })))

const kinds = computed(() => KINDS)
const trail = computed(() => breadcrumb(workspace.value, viewId.value))
const title = computed(() => viewTitle(workspace.value, viewId.value))
// The room the breadcrumb needs for the open box's name, and whether the bar has it (#70).
const crumbList = useTemplateRef<{ $el: HTMLElement }>('crumbList')
const { room: crumbRoom, tight: crumbTight } = useBreadcrumbRoom(() => crumbList.value?.$el, () => trail.value.map((entry) => entry.label).join('\n'))
/**
 * The title C4 gives the diagram, its type and its scope (J93): "Container View: Online Shop".
 * The heading, the export and the text formats say it; file names keep the short `title`.
 */
const fullTitle = computed(() => diagramTitle(workspace.value, viewId.value))
const heading = computed(() => titleParts(workspace.value, viewId.value))
/**
 * What the heading says to a screen reader (J155): as it is written, "System Landscape View:
 * Overview". Read from what it shows, the type came out in capitals and apart from its colon.
 */
const headingSaid = computed(() => `${heading.value.type ? `${heading.value.type}: ` : ''}${heading.value.box}${heading.value.view}`)

/** "Skip to the diagram tools" (J155): the focus on the first of them that takes it. */
function skipToTools() {
  const first = toolbar.value?.querySelector<HTMLElement>('button:not(:disabled), [href], input, [tabindex]:not([tabindex="-1"])')
  first?.focus()
}

// Views: the box that is open can have several, each with its own cards and layout. The tabs
// beside the title go from one to the other; every view has its own address.
const views = computed(() => viewsOf(workspace.value, viewId.value).map((v) => ({ ...v, to: viewPath(v.id, ROOT_VIEW_ID) })))
/**
 * The System Context view of a box on the Overview (J95): made the first time, opened after. It
 * fills itself with what the box and its parts are connected to.
 */
function openContextView(objectId: string) {
  if (!contextViewOf(workspace.value, objectId) && !frozen.value) dispatch({ type: 'contextViewAdded', object: objectId })
  const made = contextViewOf(workspace.value, objectId)
  if (made) router.push(viewPath(made.id, ROOT_VIEW_ID))
}

function addView(name: string, copy: boolean) {
  const before = new Set(workspace.value.views.map((v) => v.id))
  dispatch({ type: 'viewAdded', view: viewId.value, name, copy })
  const made = workspace.value.views.find((v) => !before.has(v.id))
  if (made) router.push(viewPath(made.id, ROOT_VIEW_ID))
}

function renameView(id: string, name: string) {
  dispatch({ type: 'viewRenamed', view: id, name })
}

/** A deleted view leaves for the first view of its box. One undo brings it back. */
function removeView(id: string) {
  // Asked before the change: afterwards the view on screen is no longer this one.
  const [first, open] = [views.value[0]?.id ?? ROOT_VIEW_ID, viewId.value]
  dispatch({ type: 'viewRemoved', view: id })
  if (id === open) router.replace(viewPath(first, ROOT_VIEW_ID))
}

// Flows (J13): C4's dynamic diagram. A flow is a view of the box beside its other views; each of
// its steps goes along a connection of the model with a text of its own, and only the steps are
// drawn there, numbered (`flowLines`). The list of steps beside the canvas changes them; "Play
// flow" goes through them, the line of the step that is on in focus.
/** Whether the open view is a flow. */
const flowView = computed(() => view.value.flow !== undefined)

// A flow is drawn in one of C4's two styles of a dynamic diagram (J97): collaboration, numbered
// lines between its cards, or sequence: its cards side by side, a lifeline down from each, the
// steps top to bottom. The style is the flow's, kept and shared (`flowStyleSet`).
/** The open flow is drawn as a sequence diagram. */
const sequenceStyle = computed(() => flowStyle(view.value) === 'sequence')
function setStyle(style: 'collaboration' | 'sequence') {
  if (flowStyle(view.value) === style) return
  dispatch({ type: 'flowStyleSet', view: viewId.value, style })
  // The cards stand elsewhere now: all of them are brought into sight.
  const first = Object.keys(view.value.positions)[0]
  if (first !== undefined) void nextTick(() => (added.value = { id: first, whole: true }))
}
/**
 * The open flow as a sequence diagram: where its cards stand, their lifelines, its steps and the
 * boundary of its box around the cards inside it. Worked out from the workspace, never kept.
 */
const sequence = computed(() => {
  if (!sequenceStyle.value) return undefined
  const ws = workspace.value
  const told = flowSequence(ws, viewId.value)
  if (!told) return undefined
  const scoped = view.value.scope !== undefined
  return sequenceLayout(
    {
      participants: told.participants.map((p) => ({ id: p.id, size: cardSize(view.value, p.id), inside: scoped && holdsCard(ws, viewId.value, p.id) })),
      messages: told.messages.map((m) => ({
        id: String(m.number),
        from: m.from,
        to: m.to,
        label: `${m.number}. ${m.text}${m.technology ? ` [${m.technology}]` : ''}`,
        reply: m.reply,
      })),
    },
    labelSize,
  )
})

// A UML sequence diagram (J107): a view whose cards are lifelines, drawn side by side as their
// heads with the messages and combined fragments under them (`interactionLayout`). The list
// beside the canvas adds and changes messages and fragments; on the canvas a lifeline is dragged
// to another column, a message to another row, and a message or a fragment is selected and
// deleted. Every change is an event, so undo, the history and a shared session know it.
/** Whether the open view is a sequence diagram. */
const interactionView = computed(() => interactionNotation(view.value) === 'umlSequence')
// A communication diagram (J112): a view of an interaction too, its lifelines cards placed as any
// are, its messages on numbered lines between them (`flowLines`). The list beside the canvas is
// the sequence diagram's, each message said by its number by nesting.
/** Whether the open view is a communication diagram. */
const communicationView = computed(() => isCommunicationView(view.value))
/** A line of a communication diagram is a UML link: a plain line, its messages' arrows in its label. */
const COMMUNICATION_LINK: UmlConnection = { metaclass: 'Link' }
/** The interaction the open view shows, as a sequence diagram or a communication diagram. */
const viewInteraction = computed(() => interactionOfView(workspace.value, viewId.value))
// A timing diagram (J115): a view of an interaction too, its lifelines bands along a time axis
// (`timingLayout`), their cards at their left; a card is dragged to another band, a state change or
// a message to another time. The list beside the canvas is the sequence diagram's, with the
// timelines, state changes and constraints first (TimingPanel.vue).
/** Whether the open view is a timing diagram. */
const timingView = computed(() => interactionNotation(view.value) === 'umlTiming')
/** How the open view draws its interaction, for the list beside the canvas. */
const drawing = computed(() => interactionNotation(view.value))
/** The open timing diagram laid out: worked out from the workspace, never kept. */
const timingLaid = computed(() => {
  const interaction = timingView.value ? viewInteraction.value : undefined
  if (!interaction) return undefined
  const lifelines = interaction.lifelines.filter((l) => Object.hasOwn(view.value.positions, l.object))
  return timingLayout({ lifelines: lifelines.map((l) => ({ id: l.object, size: cardSize(view.value, l.object) })), interaction }, labelSize)
})
/** The state change, message or constraint selected on a timing diagram, which Delete deletes. */
const timingSelected = ref<TimingItem>()
watch(viewId, () => (timingSelected.value = undefined))
watch(timingLaid, (laid) => {
  const item = timingSelected.value
  if (!item || !laid) return
  const there =
    item.type === 'message' ? laid.messages.some((m) => m.id === item.id) : item.type === 'constraint' ? laid.constraints.some((c) => c.id === item.id) : laid.bands.some((b) => b.changes.some((c) => c.id === item.id))
  if (!there) timingSelected.value = undefined
})
function selectTimingItem(item: TimingItem | undefined) {
  timingSelected.value = item
  if (item && nodes.value.some((node) => node.selected)) nodes.value = nodes.value.map((node) => (node.selected ? { ...node, selected: false } : node))
}
function removeTimingItem() {
  const item = timingSelected.value
  if (!item || frozen.value) return
  timingSelected.value = undefined
  const on = viewId.value
  dispatch(
    item.type === 'message'
      ? { type: 'messageRemoved', view: on, message: item.id }
      : item.type === 'constraint'
        ? { type: 'timeConstraintRemoved', view: on, constraint: item.id }
        : { type: 'stateChangeRemoved', view: on, change: item.id },
  )
}
/** A lifeline's card let go after a drag: its band takes the place nearest to where it was let go. */
function dropBand(id: string, y: number) {
  const laid = timingLaid.value
  if (!laid) return
  const middle = y + cardSize(view.value, id).height / 2
  const position = laid.bands.filter((band) => band.id !== id && band.box.y + band.box.height / 2 < middle).length
  if (position !== laid.order.indexOf(id)) dispatch({ type: 'lifelineMoved', view: viewId.value, object: id, position })
}
const shownTimelines = computed(() => (viewInteraction.value?.lifelines ?? []).map((l) => ({ id: l.object, name: objectName(l.object), style: timelineStyle(l) })))
const shownStateChanges = computed<ShownStateChange[]>(() => viewInteraction.value?.stateChanges ?? [])
const shownConstraints = computed<ShownConstraint[]>(() => viewInteraction.value?.timeConstraints ?? [])
/** The open sequence diagram laid out: worked out from the workspace, never kept. */
const interactionLaid = computed(() => {
  const interaction = interactionView.value ? viewInteraction.value : undefined
  if (!interaction) return undefined
  const lifelines = interaction.lifelines.filter((l) => Object.hasOwn(view.value.positions, l.object))
  return interactionLayout({ lifelines: lifelines.map((l) => ({ id: l.object, size: cardSize(view.value, l.object) })), interaction }, labelSize)
})
/**
 * SysML v2's event occurrences its messages start and end at, on their lifelines (SysML 7/10); on a
 * SysML sequence view also those no message meets, as each lifeline's box declares them.
 */
const interactionEvents = computed(() => {
  if (!interactionLaid.value || !viewInteraction.value) return []
  // Those of the parts nested in a lifeline that are no lifelines of their own too (#103).
  const lifelines = new Set(viewInteraction.value.lifelines.map((lifeline) => lifeline.object))
  const declared = view.value.notation === 'sysmlSequence' ? (lifeline: string) => sysmlLifelineEventsOf(workspace.value.model.objects, lifeline, lifelines) : undefined
  return sysmlEventMarks(viewInteraction.value, interactionLaid.value, declared)
})
/** The message or fragment selected on the canvas, which Delete deletes. */
const interactionSelected = ref<InteractionItem>()
watch(viewId, () => (interactionSelected.value = undefined))
watch(interactionLaid, (laid) => {
  const item = interactionSelected.value
  if (!item || !laid) return
  const there = item.type === 'message' ? laid.messages.some((m) => m.id === item.id) : laid.fragments.some((f) => f.id === item.id)
  if (!there) interactionSelected.value = undefined
})
function selectInteractionItem(item: InteractionItem | undefined) {
  interactionSelected.value = item
  // One selection at a time: a selected card would else be deleted with it.
  if (item && nodes.value.some((node) => node.selected)) nodes.value = nodes.value.map((node) => (node.selected ? { ...node, selected: false } : node))
}
function removeInteractionItem() {
  const item = interactionSelected.value
  if (!item || frozen.value) return
  interactionSelected.value = undefined
  dispatch(item.type === 'message' ? { type: 'messageRemoved', view: viewId.value, message: item.id } : { type: 'fragmentRemoved', view: viewId.value, fragment: item.id })
}
const interactionPanel = ref<InstanceType<typeof InteractionPanel>>()
const lifelineNames = computed(() => Object.fromEntries(workspace.value.model.objects.map((o) => [o.id, o.name])))
const shownLifelines = computed(() => (viewInteraction.value?.lifelines ?? []).map((l) => ({ id: l.object, name: objectName(l.object) })))
const shownMessages = computed<ShownMessage[]>(() => {
  const interaction = viewInteraction.value
  if (!interaction) return []
  const nested = communicationView.value ? messageNumbers(interaction) : undefined
  const fragments = new Map(combinedFragments(interaction).map((f) => [f.id, f]))
  return placedMessages(interaction).map(({ message, number, fragment, operand }) => {
    const around = fragment === undefined ? undefined : fragments.get(fragment)
    const guard = around && operand !== undefined ? around.operands[operand]?.guard : undefined
    return {
      id: message.id,
      number,
      kind: message.kind,
      from: message.from,
      to: message.to,
      text: message.text,
      ...(message.operation && { operation: message.operation }),
      ends: `${objectName(message.from)} to ${objectName(message.to)}${message.gate ? `, through the gate ${message.gate.name}` : ''}`,
      ...(around && { within: `${fragmentName(around)}${guard ? ` [${guard}]` : ''}` }),
      ...(nested && { label: nested.get(message.id) }),
      ...(message.at !== undefined && { at: message.at }),
    }
  })
})
const shownFragments = computed<ShownFragment[]>(() =>
  combinedFragments(viewInteraction.value ?? { lifelines: [], fragments: [] }).map((f) => ({
    id: f.id,
    name: fragmentName(f),
    operator: f.operator,
    guards: f.operands.map((operand) => operand.guard),
    ...(f.interaction !== undefined && { interaction: f.interaction }),
    // A ref that names no interaction says why (#45).
    ...(f.operator === 'ref' && f.interaction === undefined && { unnamed: `Names no interaction: ${whyRefNamesNone(workspace.value, f.text, view.value.interaction)}` }),
    ...(f.operator === 'ref' && refGates(f.id) && { gates: refGates(f.id) }),
  })),
)
/** A ref's gates (#45) as the list of fragments says them: "Gates: pay (in from Shop), paid (out to Shop)". */
function refGates(ref: string): string | undefined {
  const through = interactionMessages(viewInteraction.value ?? { lifelines: [], fragments: [] }).filter((message) => message.gate?.ref === ref)
  if (through.length === 0) return undefined
  return `Gates: ${through.map((m) => (m.gate!.end === 'to' ? `${m.gate!.name} (in from ${objectName(m.from)})` : `${m.gate!.name} (out to ${objectName(m.to)})`)).join(', ')}`
}
/** What a message to each lifeline can call: the operations of its box's class, an object's of its classifier, with those inherited. */
const lifelineOperations = computed(() =>
  Object.fromEntries(shownLifelines.value.map((l) => [l.id, callableOperations(workspace.value.model, l.id)])),
)
/** An entry of "Model views" (ModelViewsMenu.vue): a dialog opens, a panel opens or closes. */
function openModelView(view: 'matrix' | 'graph' | 'tree' | 'tags' | 'decisions' | 'requirements') {
  if (view === 'matrix') matrixOpen.value = true
  else if (view === 'requirements') requirementsOpen.value = true
  else if (view === 'graph') graphOpen.value = true
  else if (view === 'tree') treeOpen.value = true
  else if (view === 'tags') showTags.value = !showTags.value
  else if (showDecisions.value) showDecisions.value = false
  else openDecisions()
}

function addInteraction(name: string, notation: SequenceNotation = 'umlSequence') {
  const before = new Set(workspace.value.views.map((v) => v.id))
  dispatch({ type: 'interactionAdded', view: viewId.value, name, ...(notation !== 'umlSequence' && { notation }) })
  const made = workspace.value.views.find((v) => !before.has(v.id))
  if (made) router.push(viewPath(made.id, ROOT_VIEW_ID))
}
/** The open interaction drawn again in another notation (a communication diagram, J112; a timing diagram, J115): a view of its own, which opens. */
function drawAgain(notation: InteractionNotation, name: string) {
  const interaction = view.value.interaction
  if (interaction === undefined) return
  const before = new Set(workspace.value.views.map((v) => v.id))
  dispatch({ type: 'viewAdded', view: viewId.value, name, copy: false, interaction, notation })
  const made = workspace.value.views.find((v) => !before.has(v.id))
  if (made) router.push(viewPath(made.id, ROOT_VIEW_ID))
  else showError(`The ${INTERACTION_DIAGRAM[notation]} could not be added: a lifeline of this interaction cannot stand on a view of this box.`)
}
/** A lifeline let go after a drag: it takes the column nearest to where it was let go. */
function dropLifeline(id: string, x: number) {
  const laid = interactionLaid.value
  if (!laid) return
  const middle = x + cardSize(view.value, id).width / 2
  const others = laid.lifelines.filter((line) => line.id !== id)
  const position = others.filter((line) => line.x < middle).length
  if (position !== laid.order.indexOf(id)) dispatch({ type: 'lifelineMoved', view: viewId.value, object: id, position })
}
/**
 * A sequence diagram read from a file (J107): into the one that is open, else into a sequence
 * diagram of its own beside the open view, which opens (#42), as from any view a person expects.
 */
async function bringInteraction(diagram: Diagram, signal?: AbortSignal) {
  const was = store.workspace.value
  const before = new Set(workspace.value.views.map((v) => v.id))
  // The interaction the open view draws: when the import goes into it, it stays open, though the
  // interactions the file's refs name come as sequence diagrams of their own beside it (#43).
  const open = view.value.interaction
  const drawnBefore = open === undefined ? undefined : workspace.value.interactions?.[open]
  signal?.throwIfAborted()
  const event: WorkspaceEvent = { type: 'diagramImported', view: viewId.value, diagram }
  const saved = signal ? store.dispatchSaved(event) : dispatch(event)
  if (store.workspace.value === was) throw new Error('Nothing of this sequence diagram could be brought here.')
  const into = open !== undefined && workspace.value.interactions?.[open] !== drawnBefore
  const made = into ? undefined : workspace.value.views.find((v) => !before.has(v.id) && v.interaction !== undefined)
  if (made) await router.push(viewPath(made.id, ROOT_VIEW_ID))
  if (saved && !(await saved)) throw new Error('Drillgram could not save the imported diagram.')
}

function addFlow(name: string) {
  const before = new Set(workspace.value.views.map((v) => v.id))
  dispatch({ type: 'flowAdded', view: viewId.value, name })
  const made = workspace.value.views.find((v) => !before.has(v.id))
  if (made) router.push(viewPath(made.id, ROOT_VIEW_ID))
}

const objectName = (id: string) => workspace.value.model.objects.find((o) => o.id === id)?.name ?? id
/** The steps of the open flow as its list shows them. */
const shownSteps = computed<ShownStep[]>(() =>
  (view.value.flow?.steps ?? []).map((step, i) => {
    const ends = stepEnds(workspace.value, step)
    return {
      id: step.id,
      number: i + 1,
      text: step.text,
      ...(step.technology && { technology: step.technology }),
      reverse: step.reverse === true,
      ends: ends ? `${objectName(ends.from)} to ${objectName(ends.to)}` : '',
    }
  }),
)
const saysConnection = (c: ModelConnection) => ({
  id: c.id,
  says: `${objectName(c.from)} to ${objectName(c.to)}${c.label ? `: ${c.label}` : ''}${c.technology ? ` [${c.technology}]` : ''}`,
})
/** The connections a step of the open flow is offered along, as the list of "Add step" says them. */
const stepAlong = computed(() => flowAtHand(workspace.value, viewId.value).map(saysConnection))
/** The rest it can go along, which that list finds only by a word. */
const stepElsewhere = computed(() => {
  const atHand = new Set(stepAlong.value.map((option) => option.id))
  return flowSteppable(workspace.value, viewId.value)
    .filter((c) => !atHand.has(c.id))
    .map(saysConnection)
})
const flowSteps = ref<InstanceType<typeof FlowSteps>>()

function addStep(connection: string, text: string, technology: string, reverse: boolean) {
  const before = new Set(Object.keys(view.value.positions))
  dispatch({ type: 'flowStepAdded', view: viewId.value, connection, text, ...(technology.trim() && { technology }), ...(reverse && { reverse }) })
  // The ends that came onto the flow with it are brought into sight.
  const came = Object.keys(view.value.positions).filter((id) => !before.has(id))
  if (came.length > 0) added.value = { id: came.at(-1)!, whole: true }
}

/**
 * A connection drawn on a flow from one card to another: the connection of the model between
 * them is picked for the next step (back, as a reply, when it runs the other way). Connections
 * are made on the diagrams of the model.
 */
function pickStep(from: string, to: string) {
  const along = flowSteppable(workspace.value, viewId.value)
  const forward = along.find((c) => c.from === from && c.to === to)
  const back = forward ? undefined : along.find((c) => c.from === to && c.to === from)
  const found = forward ?? back
  if (!found) {
    showError(`"${objectName(from)}" and "${objectName(to)}" are not connected. A step goes along a connection: connect them on a diagram of the model first.`)
    return
  }
  void flowSteps.value?.pick(found.id, back !== undefined)
}

/** The step being played, by its place in the order; none while the flow is not played. */
const playing = ref<number>()
function play(at: number | undefined) {
  const count = shownSteps.value.length
  playing.value = at === undefined || count === 0 ? undefined : Math.max(0, Math.min(at, count - 1))
}
watch(viewId, () => (playing.value = undefined))
// A step that is gone (undo, another browser) ends the play where it can no longer go on.
watch(
  () => shownSteps.value.length,
  (count) => {
    if (playing.value !== undefined && playing.value >= count) playing.value = count === 0 ? undefined : count - 1
  },
)
/** The line of the step that is on, and its two cards. */
const playedLine = computed(() => {
  const step = playing.value === undefined ? undefined : view.value.flow?.steps[playing.value]
  const ends = step && stepEnds(workspace.value, step)
  return ends && { id: `flow ${ends.from} ${ends.to}`, ...ends }
})

/** Open an object: the diagram that looks inside it. Any box can be opened. */
function open(objectId: string) {
  // A node of an interaction overview (J116) opens onto a sequence diagram of its interaction,
  // made the first time it is opened, as the view inside a box is.
  const object = workspace.value.model.objects.find((o) => o.id === objectId)
  if (object && opensOntoInteraction(object.uml) && interactionViewOf(workspace.value, objectId) === undefined && !frozen.value) {
    dispatch({ type: 'interactionOpened', view: viewId.value, object: objectId, name: object.name })
  }
  const opened = drillDown(workspace.value, viewId.value, objectId)
  if (opened) {
    const parts = (nodes.value.find((node) => node.id === objectId)?.data as { parts?: number } | undefined)?.parts ?? 0
    arriving = { at: viewId.value, opened: { name: object?.name ?? '', parts } }
    router.push(viewPath(opened.viewId, ROOT_VIEW_ID))
  } else if (object && opensOntoInteraction(object.uml)) showError(`"${object.name}" has no sequence diagram yet: unlock the diagram to make one by opening it.`)
}
/** A ref fragment's interaction (J116) opened, as a node of an interaction overview opens: its sequence diagram, made when there is none. */
function openInteraction(interaction: string, name: string) {
  if (viewOfInteraction(workspace.value, interaction, 'umlSequence') === undefined && !frozen.value) dispatch({ type: 'interactionOpened', view: viewId.value, interaction, name })
  const shown = viewOfInteraction(workspace.value, interaction, 'umlSequence')
  if (shown !== undefined) router.push(viewPath(shown, ROOT_VIEW_ID))
  else showError(`"${name}" has no sequence diagram yet: unlock the diagram to make one by opening it.`)
}
/** The interactions a node or a ref fragment can name (J116), by the names of their sequence diagrams. */
const interactionChoices = computed(() => namedInteractions(workspace.value))
/** What a ref fragment of the open sequence diagram can name (J116): the other interactions. */
const otherInteractions = computed(() => interactionChoices.value.filter((choice) => choice.id !== view.value.interaction))
/** An inline interaction's messages (J116), a line each, by the names of the lifelines' boxes. */
function inlineLinesOf(interaction: string | undefined): string[] {
  const nameOf = (id: string) => workspace.value.model.objects.find((o) => o.id === id)?.name ?? id
  return inlineMessageLines(interaction === undefined ? undefined : workspace.value.interactions?.[interaction], nameOf)
}
/** What the key says of an interaction overview (J116): the nodes that stand for an interaction there are. */
const interactionNodesKey = computed(() => UML_INTERACTION_NODES.filter((node) => nodes.value.some((n) => !n.data.shape && n.data.uml?.metaclass === node)))

// Adding a shape: pick it, then say what it is: its name, what it
// does, its technology (containers and components) and whether it is ours (people and systems).
const addingKind = ref<ElementKind | null>(null)
const newName = ref('')
const newDetails = ref<{ description: string; technology: string; instances: string; external: boolean; shape: BoxShape | ''; columns: ColumnRow[]; uml: UmlForm; sysml: SysmlForm }>({ description: '', technology: '', instances: '', external: false, shape: '', columns: [], uml: emptyUmlForm(), sysml: emptySysmlForm() })

/** Where the next card is wanted: the point the quick menu was opened at. The usual place without. */
const addingAt = ref<Point>()
/** The icon the new box starts with: a shape of a cloud's library is its icon (J76). */
const addingIcon = ref<string>()
/** The point of the diagram a button of the toolbar was dragged to: the new card's middle. */
const droppedAt = ref<Point>()

/** The box a port is being added to (J109): its form is open, and Add puts the port on that box's border. */
const addingPortOn = ref<string>()

/** "Add port" on a card (J109): the form of a new port, which goes on that card's border. */
function startAddingPort(objectId: string) {
  if (frozen.value) return
  startAdding('box', undefined, '', '', undefined, 'Port')
  addingPortOn.value = objectId
}

/**
 * The box or the line a constraint is being added to (UML 10/15, #42): its form is open, and Add
 * sticks the note on that box, or ties it to that line.
 */
const addingConstraintOn = ref<{ object: string } | { connection: string }>()

/** "Add constraint" on a card (UML 10/15): the form of an OCL constraint, a note stuck on that card. */
function startAddingConstraint(objectId: string) {
  if (frozen.value) return
  notesHidden.value = false
  startAdding('box', undefined, '', 'stickyNote', undefined, 'Constraint')
  addingConstraintOn.value = { object: objectId }
}

/** "Add constraint" in the form of a line (#42): what was typed there is saved, then the form of a constraint on that line. */
function constrainLabelled() {
  const connection = labelling.value
  if (frozen.value || connection === null) return
  commitLabel()
  notesHidden.value = false
  startAdding('box', undefined, '', 'stickyNote', undefined, 'Constraint')
  addingConstraintOn.value = { connection }
}

function startAdding(kind: ElementKind, at?: Point, technology = '', shape: BoxShape | '' = '', icon?: string, uml?: UmlMetaclass, pseudostate?: PseudostateKind, sysml?: SysmlMetaclass, pin?: 'in' | 'out') {
  addingPortOn.value = undefined
  addingConstraintOn.value = undefined
  if (!at) floatAt.value = undefined
  addingKind.value = kind
  addingAt.value = at
  // Only an icon node keeps the icon it was picked with: a code shape's icon is its language's,
  // which the card takes from what the code is in (and changes with it).
  addingIcon.value = shape === 'icon' ? icon : undefined
  droppedAt.value = undefined
  newName.value = ''
  // Code starts as Go's most usual thing unless a language was picked: the form says which.
  // A pin of the library "SysML action" (#103): a parameter of its action, in or out.
  const sysmlForm = pin === undefined ? emptySysmlForm(sysml) : { ...emptySysmlForm(sysml), direction: pin, isParameter: true }
  newDetails.value = { description: '', technology: technology || (kind === 'code' ? 'Go struct' : ''), instances: '', external: false, shape, columns: [], uml: emptyUmlForm(uml, pseudostate), sysml: sysmlForm }
}

/** The card that was just put on the diagram, so the canvas can bring it into view. */
const added = ref<{ id: string; whole?: boolean; fitted?: boolean }>()
/** Each new one says the key took another size: the canvas may show the diagram again, clear of it (CanvasControls.vue). */
const keyResized = shallowRef<object>()
/** The cards to select when the cards are next rebuilt: the ones just added. */
let selectNext: string[] | undefined

/** Make a change that puts one more object on the view, and remember which one. */
function addToView(event: WorkspaceEvent): string | undefined {
  const before = new Set(Object.keys(view.value.positions))
  dispatch(event)
  return showAdded(before)
}

function showAdded(before: Set<string>): string | undefined {
  const id = Object.keys(view.value.positions).find((key) => !before.has(key))
  if (!id) return
  added.value = { id }
  // A new card is the selected one: what comes next (connect, move, delete) is about it.
  selectNext = [id]
  return id
}

/** A card's node once it is drawn: it comes on one of the next turns, or not at all. */
async function cardNodeOnScreen(id: string, turns = 3): Promise<HTMLElement | undefined> {
  for (let turn = 0; turn < turns; turn++) {
    await nextTick()
    const node = [...document.querySelectorAll<HTMLElement>('.vue-flow__node')].find((el) => el.dataset.id === id)
    if (node) return node
  }
}

/** Give a card the keyboard focus once it is drawn. */
async function focusCard(id: string) {
  ;(await cardNodeOnScreen(id))?.focus({ preventScroll: true })
}

// Opening a box and going back up (WCAG 2.4.3): the keyboard goes on from the box's first part (its
// frame while it is empty), or from the box it came out of; a screen reader hears where it is.
const whereYouAre = ref('')
/** The frame of the opened box, which takes the focus while nothing is inside. */
const openedFrame = ref<HTMLElement>()
/** Set just before the view changes by opening a box or going up; `at`: the view it leaves. */
let arriving: { at: string; opened?: { name: string; parts: number }; from?: string } | undefined

/** Go up to a view of the breadcrumb, the keyboard then on the box this view is inside. */
function goUp(event?: MouseEvent) {
  if (event && (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return
  arriving = { at: viewId.value, from: view.value.scope }
}

function say(words: string) {
  whereYouAre.value = ''
  void nextTick(() => (whereYouAre.value = words))
}

/** Focus what `find` gives once it is drawn and can take it (Vue Flow shows a card once measured), within some frames. */
async function focusWhenDrawn(find: () => HTMLElement | undefined, frames = 30) {
  for (let turn = 0; turn < frames; turn++) {
    await nextTick()
    const target = find()
    target?.focus({ preventScroll: true })
    if (target && document.activeElement === target) return
    await new Promise((done) => requestAnimationFrame(done))
  }
}

watch(viewId, (_now, before) => {
  const arrival = arriving
  arriving = undefined
  if (!arrival || arrival.at !== before) return
  const node = (id: string) => [...document.querySelectorAll<HTMLElement>('.vue-flow__node')].find((el) => el.dataset.id === id)
  if (arrival.opened) {
    const { name, parts } = arrival.opened
    say(parts === 0 ? `Opened ${name}, nothing inside yet` : `Opened ${name}, ${parts} ${parts === 1 ? 'part' : 'parts'}`)
    // Its own parts: the boxes from outside that stand around it are not where the keyboard goes on.
    const isPart = (id: string) => Object.hasOwn(view.value.positions, id) && (framed.value?.isInside(id) ?? true)
    const empty = !Object.keys(view.value.positions).some(isPart)
    void focusWhenDrawn(() => (empty ? openedFrame.value : [...document.querySelectorAll<HTMLElement>('.vue-flow__node')].find((el) => isPart(el.dataset.id ?? ''))))
    return
  }
  say(`Back on ${title.value}`)
  const from = arrival.from
  const back = from === undefined ? undefined : [from, ...boxesAround(workspace.value, from).reverse().map((box) => box.id)].find((id) => Object.hasOwn(view.value.positions, id))
  if (back !== undefined) void focusWhenDrawn(() => node(back))
})

const AgentConnectionDialog = agentSharingAvailable && !readOnly && !viewer
  ? defineAsyncComponent(() => import('./AgentConnectionDialog.vue'))
  : undefined

/**
 * While the person views the past (J149) an agent changes nothing: it is told so, and how to bring
 * the person back to now.
 */
function refuseWhileViewing() {
  if (!viewingPast.value) return
  const { cursor, log } = history.value
  throw new Error(
    `The person is viewing the past in the history (change ${cursor} of ${log.length}): Drillgram changes nothing until they press "Back to now" or "Restore this version". `
      + `move_history with go_to ${log.length} goes back to now.`,
  )
}
/** The agent's changes, logged as its own (J7). */
const agentStore: WorkspaceStore = {
  ...store,
  dispatch: (event) => {
    refuseWhileViewing()
    const inherited = inheritedChangeProblem(workspace.value, event)
    if (inherited !== undefined) throw new Error(inherited)
    const was = history.value
    store.dispatch(event, 'agent')
    sayDeleted(was)
  },
  dispatchSaved: (event) => {
    refuseWhileViewing()
    const inherited = inheritedChangeProblem(workspace.value, event)
    if (inherited !== undefined) throw new Error(inherited)
    const was = history.value
    const saved = store.dispatchSaved(event, 'agent')
    sayDeleted(was)
    return saved
  },
  restore: () => {
    refuseWhileViewing()
    store.restore()
  },
}
/** Work of the editor done for an agent: what it dispatches meanwhile is the agent's. */
function asAgent<F extends (...args: never[]) => unknown>(work: F): F {
  return ((...args: Parameters<F>) => {
    refuseWhileViewing()
    agentWork++
    const done = () => agentWork--
    try {
      const result = work(...args)
      if (result instanceof Promise) result.then(done, done)
      else done()
      return result
    } catch (error) {
      done()
      throw error
    }
  }) as F
}
// What an agent changed is ringed a moment on the canvas (J7).
const agentTouched = shallowRef<ReadonlySet<string>>(new Set())
provide(CANVAS_AGENT_TOUCHED, agentTouched)
let ringGoes: ReturnType<typeof setTimeout> | undefined
function ringTouched(ids: ReadonlySet<string>) {
  if (ids.size === 0) return
  agentTouched.value = ids
  clearTimeout(ringGoes)
  ringGoes = setTimeout(() => (agentTouched.value = new Set()), 1600)
}
onBeforeUnmount(() => clearTimeout(ringGoes))

async function onAgentTool(tool: AgentTool, signal: AbortSignal) {
  const { runAgentTool } = await import('../lib/agentEditor')
  const before = store.workspace.value
  try {
    return await runAgentTool(tool, agentEditorOf(), signal)
  } finally {
    ringTouched(touchedBy(before, store.workspace.value, viewId.value))
  }
}

function agentEditorOf(): AgentEditor {
  return {
    store: agentStore,
    icons: iconCatalogue,
    workspace: () => workspace.value,
    view: () => view.value,
    async navigate(id) {
      await router.push(viewPath(id, ROOT_VIEW_ID))
    },
    addBox: (kind, name, details, at) => {
      const event = addBoxEvent(kind, name, details, at)
      const seen = at === undefined && event.type === 'objectAdded' ? placeSeen(event).at : undefined
      return seen && event.type === 'objectAdded' ? { ...event, at: seen } : event
    },
    editBox: editBoxEvent,
    showAdded,
    copies: copyPlacements,
    arrange: asAgent(arrange),
    fits: (id, size) => {
      const at = view.value.positions[id]
      return at !== undefined && frameStaysClear(id, at, size) && groupFramesStayClear(view.value, { [id]: { ...at, ...size } }, noteIds.value)
    },
    importDiagram: asAgent(bringDiagram),
    importXmi: asAgent(bringXmi),
    importExcalidraw: asAgent(bringExcalidraw),
    importPlantUml: asAgent(bringPlantUml),
    importDrawio: asAgent(bringDrawio),
    importSysml: asAgent(bringSysml),
    exportScene,
    file: viewerFile,
    drawnView,
    diagramKey: () => diagramKey.value,
    travel: async (position) => (await travel(position, true)) ?? false,
    otherWorkspaces: async () => (await loadWorkspaces()).filter((known) => known.id !== workspaceKey).map(({ id, name }) => ({ id, name })),
    readLandscapes,
    ...(!guest && !readOnly && { tutorials: { lesson, workspace: workspaceKey } }),
  }
}

/** Place copies beside their originals, with room for the other copies in the same change. */
function copyPlacements(ids: readonly string[]) {
  const taken: Box[] = []
  return ids
    .filter((id) => Object.hasOwn(view.value.positions, id))
    .map((object) => {
      const size = cardSize(view.value, object)
      const from = view.value.positions[object]!
      const at = freePlaceNear({ x: from.x + size.width + 3 * SNAP_GRID, y: from.y }, size, taken)
      taken.push({ ...at, ...size })
      return { object, at }
    })
}

function copyCards(ids: readonly string[]) {
  const copies = copyPlacements(ids)
  if (copies.length === 0) return
  const before = new Set(Object.keys(view.value.positions))
  dispatch({ type: 'objectsCopied', view: viewId.value, copies })
  const made = Object.keys(view.value.positions).filter((key) => !before.has(key))
  if (made.length === 0) return
  selectNext = made
  added.value = { id: made.at(-1)! }
  rebuildNodes()
}

// Search: every object of the model, by a part of its name. Picking one opens a diagram it is on
// (the open one if it is there) and selects it, which also brings it into view.
const searching = ref(false)
/** The diagram to go to for an object: the open one if it is on it, else the first that has it. */
function viewShowing(objectId: string): string | undefined {
  if (Object.hasOwn(view.value.positions, objectId)) return viewId.value
  return workspace.value.views.find((v) => Object.hasOwn(v.positions, objectId))?.id
}
const searchable = computed<Found[]>(() =>
  workspace.value.model.objects.flatMap((object) => {
    const on = viewShowing(object.id)
    if (on === undefined) return []
    const where = on === viewId.value ? undefined : viewTitle(workspace.value, on)
    return [{ id: object.id, name: object.name, kind: object.kind, where }]
  }),
)

/** The card the search went to: the canvas brings it to its middle. */
const found = ref<{ id: string }>()

function goTo(objectId: string) {
  const on = viewShowing(objectId)
  if (on === undefined) return
  selectNext = [objectId]
  found.value = { id: objectId }
  if (on === viewId.value) rebuildNodes()
  else router.push(viewPath(on, ROOT_VIEW_ID))
}

// Where used (J88): a card's "Where used" opens the panel of its box in the top right corner. An
// entry opens its view with the card that stands for the box selected. Read-only, so also locked.
const usagesOf = ref<string>()
const usagesShown = computed<ShownUsages | undefined>(() => {
  const id = usagesOf.value
  const ws = workspace.value
  const found = id === undefined ? undefined : findUsages(ws, id)
  if (id === undefined || !found) return undefined
  const names = (part: string) => (part === id ? undefined : objectName(part))
  const how = { card: undefined, around: 'Around the frame', deployed: 'Deployed here' } as const
  return {
    name: objectName(id),
    views: found.views.map((entry) => ({
      view: entry.view,
      title: entry.title,
      how: entry.as === 'lifted' ? `As ${objectName(entry.card)}` : how[entry.as],
      card: entry.card,
    })),
    connections: found.connections.map(({ connection, direction, end, other, view, card }) => ({
      id: connection.id,
      outgoing: direction === 'outgoing',
      text: `${objectName(other)}${connection.label ? `: ${connection.label}` : ''}${connection.technology ? ` [${connection.technology}]` : ''}`,
      ...(names(end) && { part: names(end) }),
      ...(view !== undefined && { view, card }),
    })),
    flows: found.flows,
    deployment: found.deployment.map((node) => ({ node, name: objectName(node), view: findViewInside(ws, node)?.id, card: id })),
  }
})

function showUsages(objectId: string) {
  usagesOf.value = objectId
  driftOf.value = undefined
  showHistory.value = false
  showComments.value = false
  showHints.value = false
}

// Compare with Docker Compose (J100): what differs between a file and the containers of a box,
// in the corner of "Where used". The lists follow the model, so a fix or an undo shows at once.
const driftOf = ref<{ box: string; text?: string }>()
const drift = computed<{ entries?: DriftEntry[]; problem?: string }>(() => {
  const asked = driftOf.value
  if (asked?.text === undefined) return {}
  try {
    return { entries: composeDrift(workspace.value, asked.box, asked.text) }
  } catch (error) {
    const line = (error as { line?: number }).line
    return { problem: `${line !== undefined ? `Line ${line}: ` : ''}${error instanceof Error ? error.message : String(error)}` }
  }
})
function showDrift(objectId: string) {
  driftOf.value = { box: objectId }
  usagesOf.value = undefined
  showTags.value = false
  showDecisions.value = false
  showHistory.value = false
  showComments.value = false
  showHints.value = false
}
/** Open the box with a container of the comparison selected. */
function goToDrift(objectId: string) {
  if (driftOf.value) goToCard(driftView(workspace.value, driftOf.value.box), objectId)
}
function addFromCompose(entry: DriftEntry & { kind: 'missing' }) {
  const box = driftOf.value?.box
  if (box === undefined || frozen.value) return
  dispatch({
    type: 'objectAdded',
    view: driftView(workspace.value, box),
    kind: 'container',
    name: entry.service,
    details: { ...(entry.technology && { technology: entry.technology }), ...(entry.description && { description: entry.description }) },
  })
}
function updateFromCompose(entry: DriftEntry & { kind: 'differing' }) {
  if (frozen.value) return
  dispatch({ type: 'objectEdited', object: entry.box, name: entry.name, details: { technology: entry.file ?? '' } })
}

// "From other workspaces" (J99): the landscape of other workspaces, read through the API, comes
// onto the Overview as one change. A workspace that cannot be read is said on a card.
const gatherDialog = useTemplateRef<InstanceType<typeof GatherDialog>>('gatherDialog')
// The File menu (FileMenu.vue) shows the entries of these; their dialogs are theirs.
const importMenu = useTemplateRef<InstanceType<typeof ImportMenu>>('importMenu')
const exportMenu = useTemplateRef<InstanceType<typeof ExportMenu>>('exportMenu')
const shareMenu = useTemplateRef<InstanceType<typeof ShareMenu>>('shareMenu')
const clearMenu = useTemplateRef<InstanceType<typeof ClearWorkspace>>('clearMenu')
const gatheredSources = computed(() => workspaceSources(store.workspace.value))
async function gatherWorkspaces(chosen: { workspace: string; name: string }[], update: boolean) {
  const { sources, unread } = await readLandscapes(chosen)
  if (unread.length > 0) showError(`${unread.join(', ')} could not be read: it is gone, or no longer shared with you. What came from it stays as it was.`)
  if (sources.length === 0) throw new Error('No workspace could be read. Try again in a moment.')
  dispatch({ type: 'workspacesGathered', view: ROOT_VIEW_ID, sources, ...(update && { update: true as const }) })
}

// Decisions (J101): why the boxes are as they are, kept beside them. "Decisions" with the zoom
// opens them in the top right corner; the badge on a card opens those about its box. Read-only
// when locked and in the viewer.
const showDecisions = ref(false)
/** The box whose decisions alone the panel lists; none: all of them. */
const decisionsAboutBox = ref<string>()
function openDecisions(about?: string) {
  decisionsAboutBox.value = about
  showDecisions.value = true
  showHistory.value = false
  showComments.value = false
  showHints.value = false
  usagesOf.value = undefined
  showTags.value = false
  driftOf.value = undefined
}
/** "Record decision" on a card (J101): the form of a new decision about its box. */
const decisionsPanel = useTemplateRef<{ startNew: (about?: readonly string[]) => void }>('decisionsPanel')
async function recordDecision(objectId: string) {
  openDecisions()
  await nextTick()
  decisionsPanel.value?.startNew([objectId])
}
/** "Decisions" in the header, beside History and Comments: all of them, or closed. */
function toggleDecisions() {
  if (showDecisions.value) showDecisions.value = false
  else openDecisions()
}
const decisionsCounted = computed(() => decisionCounts(workspace.value))
provide(CANVAS_DECISIONS, decisionsCounted)
// The stereotypes of the workspace's profiles (UML 15/15) for the form of the box being edited, or
// added on this view: those of a profile applied there are offered, the tags of all are shown.
provide(
  CANVAS_STEREOTYPES,
  computed(() => {
    const ws = workspace.value
    const available = new Set(stereotypesAvailable(ws, editing.value ? editing.value.id : { inside: view.value.scope }).map((one) => one.id))
    return profilesOf(ws).flatMap((profile) => profile.stereotypes).map((stereotype) => ({ stereotype, available: available.has(stereotype.id) }))
  }),
)
const connectionSaid = (id: string) => {
  const connection = workspace.value.model.connections.find((c) => c.id === id)
  return connection ? saysConnection(connection).says : id
}
/** A box of a decision was pressed: the view where it stands opens, with it selected. */
function goToDecisionBox(objectId: string) {
  const on = viewShowing(objectId)
  if (on === undefined) {
    showError(`"${objectName(objectId)}" stands on no view yet: add it to one with "Add existing object".`)
    return
  }
  goToCard(on, objectId)
}
/** Every decision as one Markdown document of ADRs (J101), saved as a file. */
function exportDecisions() {
  const ws = workspace.value
  const kind = (id: string) => ws.model.objects.find((o) => o.id === id)?.kind
  const text = decisionsMarkdown(ws, {
    box: (id) => (kind(id) ? `${objectName(id)} (${KIND_LABEL[kind(id)!]})` : objectName(id)),
    connection: connectionSaid,
  })
  save(new Blob([text], { type: 'text/markdown' }), 'decisions.md')
}

/** Open a view with a card selected, brought to the middle; an entry of "Where used" was pressed. */
function goToCard(on: string, objectId: string | undefined) {
  selectNext = objectId === undefined ? [] : [objectId]
  if (objectId !== undefined) found.value = { id: objectId }
  if (on === viewId.value) rebuildNodes()
  else router.push(viewPath(on, ROOT_VIEW_ID))
}

// The dependency matrix (J88) of the box that is open, or of the Overview: read-only.
const matrixOpen = ref(false)
const matrix = computed(() => {
  if (!matrixOpen.value) return undefined
  const ws = workspace.value
  const scope = view.value.scope
  const of = dependencyMatrix(ws, scope)
  return {
    title: scope === undefined ? 'Overview' : objectName(scope),
    boxes: of.boxes.map((id) => ({ id, name: objectName(id) })),
    cells: of.cells.map<MatrixCellShown>((cell) => ({ from: cell.from, to: cell.to, lines: cell.connections.map((c) => saysConnection(c).says) })),
  }
})

// The grid of SysML's requirements (SysML 5/10), read-only, where the workspace uses SysML.
const requirementsOpen = ref(false)
const requirementRows = computed(() => (requirementsOpen.value ? sysmlRequirements(workspace.value) : []))

// Other views of the model (J98): the whole of it as a force-directed graph and as a tree.
// Read-only, also when locked and in the viewer. A box pressed there opens on its diagram.
const graphOpen = ref(false)
const treeOpen = ref(false)
const EMPTY_GRAPH = { nodes: [], edges: [] }
const graphShown = computed(() => (graphOpen.value ? modelGraph(workspace.value) : EMPTY_GRAPH))
const treeShown = computed(() => (treeOpen.value ? modelTree(workspace.value) : []))
/**
 * Open a box on its diagram, selected: the first view it stands on as itself (`findUsages`, J88),
 * or else the inside of the box it is in.
 */
function showOnItsDiagram(id: string) {
  const object = workspace.value.model.objects.find((o) => o.id === id)
  if (!object) return
  const at = findUsages(workspace.value, id)?.views.find((use) => use.as === 'card')
  goToCard(at?.view ?? (object.parent === undefined ? ROOT_VIEW_ID : `inside-${object.parent}`), id)
}

// The quick menu: a right-click on the empty canvas offers the shapes picked last (the plain box
// before any), around the pointer, and the new card lands there, its middle on the point. On a
// card it offers what the bar over a selected card does, and Delete (J34).
const quickMenuAt = ref<Point>()
/** The card the quick menu was opened on. */
const quickMenuCard = ref<string>()
function closeQuickMenu() {
  quickMenuAt.value = undefined
  quickMenuCard.value = undefined
}
function onNodeContextMenu({ event, node }: NodeMouseEvent) {
  event.preventDefault()
  if (node.type !== 'object' || !('clientX' in event)) return
  selectNext = [node.id]
  rebuildNodes()
  quickMenuCard.value = node.id
  quickMenuAt.value = { x: event.clientX, y: event.clientY }
}
const cardMenuItems = computed<QuickMenuItem[]>(() => {
  const card = nodes.value.find((node) => node.id === quickMenuCard.value)
  if (!card) return []
  const data = card.data as { opens?: boolean; shape?: BoxShape }
  return [
    ...(data.opens ? [{ key: 'open', label: 'Open', icon: ZoomInIcon }] : []),
    ...(frozen.value
      ? []
      : [
          { key: 'edit', label: 'Edit', icon: PencilIcon },
          ...(data.shape === 'stickyNote' ? [] : [{ key: 'icons', label: 'Icons', icon: ImagePlusIcon }]),
          { key: 'connect', label: 'Connect to…', icon: SplineIcon },
          { key: 'delete', label: 'Delete', icon: Trash2Icon, tint: 'var(--destructive)' },
        ]),
  ]
})
async function runCardAction(id: string, key: string) {
  if (key === 'open') return open(id)
  if (key === 'connect') return void (connectingFrom.value = id)
  if (key === 'delete') return removeSelected([id])
  const at = await cardCornerOnScreen(id)
  if (key === 'edit') startEditing(id, at)
  else if (key === 'icons') iconsOf.value = { id, at }
}
const quickMenuShapes = computed(() => (recentShapes.value.length > 0 ? recentShapes.value : [{ ...SHAPE_LIBRARIES[0]!.shapes[0]!, library: SHAPE_LIBRARIES[0]!.name }]))
const quickMenuItems = computed<QuickMenuItem[]>(() => [
  ...quickMenuShapes.value.map((shape, i) => ({
    key: String(i),
    // In sentence case, as a menu says it (J154): "Add box", "Add software system"; a product's
    // icon keeps its name as it is written ("Add AWS Lambda").
    label: `Add ${shape.icon ? shape.label : shape.label.toLowerCase()}`,
    icon: KIND_ICON[shape.kind],
    image: shape.icon,
    shape: shape.shape,
    tint: `var(--kind-${shape.kind})`,
  })),
  { key: 'existing', label: 'Add existing object', icon: CopyPlusIcon, disabled: existing.value.length === 0 },
])

/**
 * Where on the screen the form or the list of what the quick menu started floats: at the point
 * the ring was opened. Without it they are in the toolbar.
 */
const floatAt = ref<Point>()
/** Room the floating panel needs, so it never leaves the window. */
const FLOAT = { width: 340, height: 300 }
const floatStyle = computed(() => {
  const at = floatAt.value
  if (!at) return undefined
  const within = (value: number, room: number) => Math.max(8, Math.min(value, room - 8))
  const top = within(at.y - 28, window.innerHeight - FLOAT.height)
  return {
    left: `${within(at.x - FLOAT.width / 2, window.innerWidth - FLOAT.width)}px`,
    top: `${top}px`,
    // A form taller than the room under it (a UML class's compartments, J89) scrolls in itself.
    ...floatRoom(top),
  }
})

/** The height a floating form may take from where it stands: the window's, less a margin; it scrolls inside. */
function floatRoom(top: number) {
  return { maxHeight: `calc(100dvh - ${top + 8}px)`, overflowY: 'auto' as const }
}

/** Leave the form or the list without adding anything. */
function stopAdding() {
  addingKind.value = null
  addingPortOn.value = undefined
  addingConstraintOn.value = undefined
  pickingExisting.value = false
  addingAt.value = undefined
  droppedAt.value = undefined
  floatAt.value = undefined
}

function onQuickMenuPick(key: string, at: Point) {
  const card = quickMenuCard.value
  if (card !== undefined) {
    closeQuickMenu()
    return runCardAction(card, key)
  }
  floatAt.value = quickMenuAt.value
  quickMenuAt.value = undefined
  const corner = freePlaceNear({ x: at.x - CARD.width / 2, y: at.y - CARD.height / 2 })
  const shape = quickMenuShapes.value[Number(key)]
  if (key === 'existing') {
    addingAt.value = corner
    pickingExisting.value = true
  } else if (shape) {
    rememberShape(shape)
    startAdding(shape.kind, corner, shape.technology, shape.shape, shape.icon, shape.uml, shape.pseudostate, shape.sysml, shape.pin)
  }
}

/** Fill an empty workspace with an example (J90), the made-up bookshop unless another is named. */
function loadExample(id = 'bookshop') {
  const example = exampleNamed(id)
  if (!example) return
  dispatch({ type: 'exampleLoaded', example: example.id, edition: example.edition })
  // Far too big for the screen at full size: asking for its last card makes the canvas fit it all.
  const last = Object.keys(view.value.positions).at(-1)
  if (last) added.value = { id: last, whole: true }
}

// The catalogue of examples (J90). An example fills this workspace when it is empty, and else
// comes onto the diagram that is open, beside what is there: one change, which Undo takes back.
const showCatalogue = ref(false)
const addingExample = ref<string>()
const catalogueHere = computed(() => workspace.value.model.objects.length === 0)
async function addExample(id: string) {
  const example = exampleNamed(id)
  if (!example || addingExample.value !== undefined || frozen.value) return
  if (catalogueHere.value) {
    showCatalogue.value = false
    // The Overview's first view, where the example shows all of itself.
    if (viewId.value !== ROOT_VIEW_ID) await router.push(viewPath(ROOT_VIEW_ID, ROOT_VIEW_ID))
    loadExample(id)
    return
  }
  if (view.value.flow || view.value.context !== undefined || drawing.value !== undefined) {
    // Said over the canvas: the catalogue would hide the card.
    showCatalogue.value = false
    const why = view.value.flow
      ? 'a flow shows its steps'
      : drawing.value !== undefined
        ? `a ${INTERACTION_DIAGRAM[drawing.value]} draws an interaction, its cards are its lifelines`
        : 'a System Context view fills itself'
    showError(`An example goes onto a diagram of boxes: ${why}. Open another view and add it there.`)
    return
  }
  const before = new Set(Object.keys(view.value.positions))
  dispatch({ type: 'exampleAdded', view: viewId.value, example: example.id, edition: example.edition })
  showCatalogue.value = false
  // What is there and the example beside it, all on the screen.
  const last = Object.keys(view.value.positions).filter((card) => !before.has(card)).at(-1)
  if (last) added.value = { id: last, whole: true }
}

// What this browser kept from before the app had a server (lib/localWorkspace.ts): offered on a
// workspace nothing was done in yet, until it was brought once.
const kept = shallowRef(window.localStorage.getItem(BROUGHT_KEY) === null ? localHistory() : undefined)
function bringKept() {
  if (!kept.value) return
  store.bring(kept.value)
  window.localStorage.setItem(BROUGHT_KEY, new Date().toISOString())
  kept.value = undefined
}

function addBoxEvent(kind: ElementKind, given: string, details: ObjectDetails, wanted?: Point, middle?: Point): WorkspaceEvent {
  // A sticky note is its text alone, named by its first line (J69).
  const name = details.shape === 'stickyNote' ? noteTitle(details.description ?? '') : given
  // The card is as tall as its text needs (Markdown): measured here, kept with the change.
  const room = cardRoom({ name, kind, ...details, uml: tidyUmlElement(details.uml), sysml: tidySysmlElement(details.sysml), icons: 0 })
  const size = room === CARD ? undefined : room
  const at = middle ? droppedPlace(middle, room, details.shape === 'stickyNote') : wanted && size ? freePlaceNear(wanted, size) : wanted
  return { type: 'objectAdded', view: viewId.value, kind, name, details, at, ...(size && { size }) }
}

/** "Sticky note" in the toolbar: a note's name, then it is on the diagram, shown. */
function startAddingNote() {
  notesHidden.value = false
  startAdding('box', undefined, '', 'stickyNote')
}

/**
 * Where a card dragged from the toolbar lands: its middle on the point. A note right there, on
 * anything; another card at the free place nearest to it.
 */
function droppedPlace(middle: Point, size: Size, note: boolean): Point {
  const corner = { x: middle.x - size.width / 2, y: middle.y - size.height / 2 }
  return note ? onTheGrid(corner) : freePlaceNear(corner, size)
}

/** A button of the toolbar let go on the canvas: its form floats there, and the card lands there. */
function onToolDropped(tool: DragTool, screen: Point, at: Point) {
  if (frozen.value) return
  if (tool === 'note') notesHidden.value = false
  floatAt.value = screen
  startAdding('box', { x: at.x - CARD.width / 2, y: at.y - CARD.height / 2 }, '', tool === 'note' ? 'stickyNote' : '')
  droppedAt.value = at
}

/** The canvas's controls: they move the view clear of a new box's form, and back (`uncover`). */
const controls = useTemplateRef<{ uncover: () => Promise<boolean> }>('controls')
/** The form's "Add": the view back where it was first, so the new card is placed in sight of it, as without the form. */
async function addFromForm() {
  if (await controls.value?.uncover()) await nextTick()
  commitAdding()
}

function commitAdding() {
  const kind = addingKind.value
  // A port (J109): on the border of the box it was asked for on, whatever the form says it is.
  const owner = addingPortOn.value
  if (kind && owner) {
    const uml = umlOfForm(newDetails.value.uml) ?? undefined
    addToView({ type: 'portAdded', view: viewId.value, object: owner, name: newName.value, ...(uml && { uml }) })
    stopAdding()
    return
  }
  // An OCL constraint (UML 10/15): a note stuck on the box it was asked for on. Without its OCL the
  // form stays open, its field to be typed into.
  const constrained = addingConstraintOn.value
  if (kind && constrained) {
    const specification = newDetails.value.uml.specification?.trim() ?? ''
    if (specification === '') return
    addToView({ type: 'constraintAdded', view: viewId.value, ...constrained, specification })
    stopAdding()
    return
  }
  if (kind) {
    // A shape of a cloud's library starts with its icon (J76).
    const icons = addingIcon.value ? [addingIcon.value] : undefined
    // What it is in UML (J89), from the rows of its form.
    const uml = umlOfForm(newDetails.value.uml) ?? undefined
    // What it is in SysML v2 (J140), from its fields and rows.
    const sysml = sysmlOfForm(newDetails.value.sysml) ?? undefined
    let event = addBoxEvent(kind, newName.value, { ...newDetails.value, uml, sysml, ...(icons && { icons }) }, addingAt.value, droppedAt.value)
    // Asked for nowhere in particular ("Add shape"): in sight, beside the last card (J124).
    const seen = addingAt.value === undefined && droppedAt.value === undefined ? placeSeen(event) : {}
    if (seen.at && event.type === 'objectAdded') event = { ...event, at: seen.at }
    const id = addToView(event)
    if (id && seen.unseen) void markArrived(id)
    // Added by a person: the keyboard goes on from the new card, not from the top of the page.
    if (id) void focusCard(id)
    // A note let go on a card sticks on it (J69), as one dragged there does.
    const to = event.type === 'objectAdded' ? event.at : undefined
    if (id && to && droppedAt.value && isNoteCard(id)) {
      const on = cardUnderNote(id, to)
      if (on !== undefined) {
        dispatch({ type: 'noteAttached', view: viewId.value, note: id, object: on, to })
        rebuildNodes()
      }
    }
  }
  stopAdding()
}

/**
 * Where a card asked for nowhere in particular goes (J124): beside the card that is selected, else
 * the one added last, else the last there is (on its right where that is free); the first of a
 * diagram in the middle of the canvas, the first part of a box where its empty frame stands.
 * Always wholly in sight and under none of the panels that float over the canvas (the title too),
 * at the free place nearest to that (cardPlace.ts), clear of
 * the frames of groups; beside a card, a free place past the edge of the canvas is kept, so a row
 * stays a row. Inside a box the cards beside are its parts, and its frame must be in sight and stay
 * clear of the boxes around it. `unseen` where it is not on the canvas: the canvas then goes to it
 * (CanvasControls.vue `reveal`) and it is marked. Not on a flow or an interaction,
 * which place their cards themselves. An agent's box without a place comes this way too (J7).
 */
function placeSeen(event: WorkspaceEvent): { at?: Point; unseen?: boolean } {
  const canvas = document.querySelector<HTMLElement>('.vue-flow')
  const pane = canvas?.querySelector<HTMLElement>('.vue-flow__viewport')
  if (event.type !== 'objectAdded' || !canvas || !pane || typeof DOMMatrixReadOnly === 'undefined') return {}
  if (view.value.flow || drawing.value !== undefined || view.value.context !== undefined) return {}
  const before = new Set(Object.keys(view.value.positions))
  const trial = applyEvent(workspace.value, event).views.find((v) => v.id === viewId.value)
  const id = trial && Object.keys(trial.positions).find((key) => !before.has(key))
  if (!trial || id === undefined) return {}
  const size = cardSize(trial, id)
  const matrix = new DOMMatrixReadOnly(getComputedStyle(pane).transform)
  const camera = { x: matrix.e, y: matrix.f, zoom: matrix.a }
  const room = canvas.getBoundingClientRect()
  const inside = framed.value?.isInside
  const own = (card: string) => Object.hasOwn(view.value.positions, card) && !isAttached(card) && (inside?.(card) ?? true)
  const beside = [selected.value.length === 1 ? selected.value[0] : undefined, added.value?.id, Object.keys(view.value.positions).filter(own).at(-1)].find(
    (card): card is string => card !== undefined && own(card),
  )
  // As far right of it as the diagram's own places are apart (320 from card to card): room for a line's label.
  // The first part of an opened box goes where its empty frame stands, which opened in sight.
  if (inside && beside === undefined) return {}
  const wanted = beside
    ? { x: view.value.positions[beside]!.x + cardSize(view.value, beside).width + 5 * SNAP_GRID, y: view.value.positions[beside]!.y }
    : { x: (room.width / 2 - camera.x) / camera.zoom - size.width / 2, y: (room.height / 2 - camera.y) / camera.zoom - size.height / 2 }
  const usual = onTheGrid(wanted)
  const at = placeInSight({
    usual,
    size,
    cards: [
      ...Object.entries(view.value.positions)
        .filter(([card]) => !isAttached(card))
        .map(([card, p]) => ({ ...p, ...cardSize(view.value, card) })),
      ...groupFrames.value,
    ],
    gap: CARD_GAP,
    camera,
    room,
    panels: floatingPanels(canvas, room),
    grid: SNAP_GRID,
    // Beside a card a row stays a row: past the edge of the canvas the view goes to it.
    beyond: beside !== undefined,
    ...(inside && { around: BOUNDARY_ROOM, allowed: (p: Point) => frameStaysClear(id, p, size) }),
  })
  if (!at) return { at: usual, unseen: true }
  const [x, y] = [at.x * camera.zoom + camera.x, at.y * camera.zoom + camera.y]
  const onCanvas = x >= 0 && y >= 0 && x + size.width * camera.zoom <= room.width && y + size.height * camera.zoom <= room.height
  return onCanvas ? { at } : { at, unseen: true }
}

/** A card the view had to go to: a ring round it for a moment, so the eye finds it. */
async function markArrived(id: string) {
  const card = (await cardNodeOnScreen(id))?.querySelector<HTMLElement>('.object-card')
  if (!card?.animate) return
  const ring = getComputedStyle(card).getPropertyValue('--ring').trim() || 'currentColor'
  const width = 6 / (Number(getComputedStyle(card).getPropertyValue('--zoom')) || 1)
  card.animate([{ boxShadow: `0 0 0 ${width}px ${ring}` }, { boxShadow: `0 0 0 ${width}px transparent` }], { duration: 1600, easing: 'ease-out' })
}

// Adding an object that is already in the model: pick it from a list.
const pickingExisting = ref(false)
// Every object of the model that is not here yet, from any depth, and where each is from: the
// Overview first, then box by box as they come.
const existing = computed(() => {
  const all = placeableObjects(workspace.value, viewId.value).map((object) => {
    const around = boxesAround(workspace.value, object.id).map((box) => box.name)
    return { ...object, where: around.length === 0 ? 'Overview' : `Inside ${around.join(' › ')}` }
  })
  return [...all.filter((object) => object.where === 'Overview'), ...all.filter((object) => object.where !== 'Overview')]
})

function placeExisting(objectId: string) {
  const id = addToView({ type: 'objectPlaced', view: viewId.value, object: objectId, at: addingAt.value })
  stopAdding()
  if (id) void focusCard(id)
}

// Icons: the picker floats at the corner of the card it was opened from. Every press in it is
// one change: the object's icons, all of them.
const iconsOf = ref<{ id: string; at: Point }>()
const iconsAttached = computed(
  () => workspace.value.model.objects.find((object) => object.id === iconsOf.value?.id)?.icons ?? [],
)
// Custom icons (#104): the cards show the workspace's own pictures; the picker offers the sets of
// the workspace and of its libraries, and a picked icon of a library comes into the workspace.
provideIconPictures(workspace)
const iconCatalogue = useIconCatalogue(workspace, store.space)
function pickIcons(icons: string[]): void {
  const object = iconsOf.value?.id
  if (!object) return
  const name = icons.find((icon) => icon.includes(':') && !customIcon(workspace.value, icon))
  const prefix = name?.split(':')[0]
  const svg = name && iconCatalogue.svg(name)
  const details = prefix && iconCatalogue.details(prefix)
  const change = iconPick(workspace.value, object, icons, svg && details ? { svg, details } : undefined)
  if ('problem' in change) showError(change.problem)
  else dispatch(change)
}
const iconsStyle = computed(() => {
  const at = iconsOf.value?.at
  if (!at) return undefined
  const [width, height] = [360, 430]
  const within = (value: number, room: number) => Math.max(8, Math.min(value, room - 8))
  return {
    left: `${within(at.x + 8, window.innerWidth - width)}px`,
    top: `${within(at.y - 40, window.innerHeight - height)}px`,
  }
})
watch(viewId, () => {
  iconsOf.value = undefined
  editing.value = undefined
})

// Connecting: drag from an object's handle onto another object, then type the label on the line.
/** Id of the connection whose label is being typed. */
const labelling = ref<string | null>(null)
const newLabel = ref('')
const newTechnology = ref('')
/** The multiplicities and roles at the ends of the connection whose form is open (J89). */
const newEnds = ref<EndsForm>(endsFormOf(undefined))
/** The item, type and chains of a SysML line of the interconnection view whose form is open (J143), however it was opened. */
const newSysmlLine = ref<SysmlLineForm>(sysmlLineFormOf(undefined))
watch(labelling, (id) => {
  newSysmlLine.value = sysmlLineFormOf(id === null ? undefined : workspace.value.model.connections.find((c) => c.id === id)?.sysml)
})

function onConnect(connection: Connection) {
  // On a flow a drawn line picks the connection for the next step (J13).
  if (flowView.value) {
    if (connection.source !== connection.target) pickStep(connection.source, connection.target)
    return
  }
  // On a sequence diagram (J107), a communication diagram (J112) and a timing diagram (J115) a drawn line picks the lifelines of the next message.
  if (interactionView.value || communicationView.value || timingView.value) {
    void interactionPanel.value?.pick(connection.source, connection.target)
    return
  }
  // Refused: say why at once, a drag that ends in nothing looks like a fault.
  if (!connectable(workspace.value, viewId.value, connection.source, connection.target)) {
    if (framed.value && connection.source !== connection.target) {
      showError('Cards outside the frame are connected on a diagram they are on, not here.')
    }
    return
  }
  const before = view.value.connections.length
  dispatch({ type: 'connected', view: viewId.value, from: connection.source, to: connection.target })
  if (view.value.connections.length === before) return
  labelling.value = view.value.connections.at(-1) ?? null
  newLabel.value = ''
  newTechnology.value = ''
  newEnds.value = endsFormOf(undefined)
}


// "Connect to…" (a card's actions): the line a drag would draw, its other end picked from the
// cards of the view; then its label is asked for, as after a drag.
const connectingFrom = ref<string>()
const connectFrom = computed(() => {
  const id = connectingFrom.value
  return id === undefined ? undefined : { id, name: objectName(id) }
})
const connectTargets = computed(() =>
  nodes.value
    .filter((node) => node.type === 'object' && node.id !== connectingFrom.value && !isStickyNote(node.data))
    .map((node) => ({ id: node.id, name: (node.data as { name: string }).name, kind: (node.data as { kind: ElementKind }).kind })),
)
function connectTo(to: string) {
  const from = connectingFrom.value
  connectingFrom.value = undefined
  if (from !== undefined) onConnect({ source: from, target: to, sourceHandle: null, targetHandle: null })
  if (labelling.value !== null) void typeAheadIntoLabel()
}

// "Move into…" (a card's actions, J121): the box goes into another box of the model, or out to the
// top, as one change; its card leaves this view when this view no longer holds it.
const movingBox = ref<string>()
const moveBox = computed(() => {
  const id = movingBox.value
  return id === undefined ? undefined : { id, name: objectName(id) }
})
const moveTop = computed(() => movingBox.value !== undefined && workspace.value.model.objects.find((o) => o.id === movingBox.value)?.parent !== undefined)
const movePlaces = computed(() => {
  const id = movingBox.value
  if (id === undefined) return []
  const ws = workspace.value
  return moveTargets(ws, id).map((o) => ({ id: o.id, name: o.name, kind: o.kind, within: boxesAround(ws, o.id).map((around) => around.name) }))
})
function moveInto(into: string | undefined) {
  const object = movingBox.value
  movingBox.value = undefined
  if (object !== undefined) dispatch({ type: 'objectMovedInto', object, ...(into !== undefined && { into }) })
}

// "Change kind…" (a card's actions, #58, J122): the box becomes another kind as one change, keeping
// its id, name, parts and lines. The kinds offered are those of the libraries the workspace uses;
// a cloud's only when its icons are on a box, since its library is the large icon library.
const kindOfBox = ref<string>()
const kindBox = computed(() => workspace.value.model.objects.find((o) => o.id === kindOfBox.value))
const kindChoices = computed(() => {
  if (kindOfBox.value === undefined) return []
  const ws = workspace.value
  const clouds = ws.model.objects.some((o) => o.shape === 'icon') ? iconLibraries(useTechIcons().value.values()) : []
  return kindLibraries(ws, drawnIn.value, [...SHAPE_LIBRARIES, ...clouds])
})
function changeKindTo(shape: Shape) {
  const object = kindOfBox.value
  kindOfBox.value = undefined
  if (object === undefined) return
  const to = {
    kind: shape.kind,
    ...(shape.shape !== undefined && { shape: shape.shape }),
    ...(shape.uml !== undefined && { uml: shape.uml }),
    ...(shape.pseudostate !== undefined && { pseudostate: shape.pseudostate }),
    ...(shape.sysml !== undefined && { sysml: shape.sysml }),
    ...(shape.technology !== undefined && { technology: shape.technology }),
    ...(shape.shape === 'icon' && shape.icon !== undefined && { icon: shape.icon }),
  }
  // What the model refuses is said in words; else one change, which one undo takes back.
  const problem = kindChangeProblem(workspace.value, object, to)
  if (problem !== undefined) showError(problem)
  else dispatch({ type: 'objectKindChanged', object, ...to })
}

// The line's form can come some frames after the pick (WebKit on Linux: 700 ms). What is typed
// meanwhile is its label (the keydown handler keeps it here), not keys of the canvas: "a"
// arranged the diagram, "c" placed a comment.
let typedAhead: { text: string; commit: boolean } | undefined
async function typeAheadIntoLabel() {
  typedAhead = { text: '', commit: false }
  const field = () => document.querySelector<HTMLInputElement>('.vue-flow__edgelabel-renderer form input') ?? undefined
  await focusWhenDrawn(field, 120)
  const ahead = typedAhead
  typedAhead = undefined
  const input = field()
  if (!ahead || !input || document.activeElement !== input) return
  if (ahead.text !== '') {
    // Before what went into the field itself once it was there.
    input.value = ahead.text + input.value
    input.setSelectionRange(input.value.length, input.value.length)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  if (ahead.commit) input.form?.requestSubmit()
}

// A double-click on a connector opens its label as it is, to change it or to delete the
// connector. The first click makes Vue Flow draw the label again, so the second one can land
// on the canvas behind it: the double-click counts for the connector the first click was on.
let clickedEdge: { id: string; x: number; y: number; at: number } | undefined

// A line pressed or tapped is chosen (Vue Flow's selection of it): far out its label shows, at
// 11 px of the screen or more, as one pointed at does (main.css), where nothing can point (#72).
// A line to the opened box's frame is no line of Vue Flow's: it is chosen here when pressed, and
// pointed at while the pointer is over it. A card selected, or the canvas pressed, lets it go.
const chosenLine = ref<string>()
const pointedFrameLine = ref<string>()
function onEdgesChange(changes: EdgeChange[]) {
  for (const change of changes) {
    if (change.type !== 'select') continue
    if (change.selected) chosenLine.value = change.id
    else if (chosenLine.value === change.id) chosenLine.value = undefined
  }
}
function chooseFrameLine(key: string) {
  chosenLine.value = frameLabelId(key)
  if (nodes.value.some((node) => node.selected)) nodes.value = nodes.value.map((node) => (node.selected ? { ...node, selected: false } : node))
}
// The line a mouse or a pen points at (#79): far out its label says all it says, placed clear of
// the names as a selected card's are. Not a finger, whose tap leaves no pointer behind: a tapped
// line is chosen. The line under the pointer, or none, as the pointer moves over the canvas.
const pointedLine = ref<string>()
// Nor the line under a pointer that rests where it was as the view moved (CanvasControls.vue
// `resting`, #78): the browser says the pointer is over a line the view brought under it.
const pointerResting = ref(false)
function onCanvasPointerOver(event: PointerEvent) {
  if (event.pointerType === 'touch') return
  pointedLine.value = (event.target as Element).closest?.('.vue-flow__edge')?.getAttribute('data-id') ?? undefined
}
watch(viewId, () => (chosenLine.value = pointedFrameLine.value = pointedLine.value = undefined))

function onCanvasClick(event: MouseEvent) {
  const id = (event.target as Element).closest?.('.vue-flow__edge')?.getAttribute('data-id')
  if (id) clickedEdge = { id, x: event.clientX, y: event.clientY, at: event.timeStamp }
}

function onCanvasDoubleClick(event: MouseEvent) {
  const first = clickedEdge
  clickedEdge = undefined
  if (frozen.value) return
  if (!first || event.timeStamp - first.at > 600) return
  if (Math.hypot(event.clientX - first.x, event.clientY - first.y) > 8) return
  const connection = workspace.value.model.connections.find((c) => c.id === first.id)
  if (connection) editLine(connection)
}

/** Open a line's form with what it says now. */
function editLine(connection: { id: string; label?: string; technology?: string; uml?: UmlConnection; sysml?: SysmlConnection }) {
  newLabel.value = connection.label ?? ''
  newTechnology.value = connection.technology ?? ''
  newEnds.value = endsFormOf(connection.uml)
  // A SysML succession or transition (SysML 6/10): its parts in the fields of a transition.
  if (!connection.uml && isSysmlBehaviourLine(connection.sysml?.metaclass)) {
    newEnds.value = { ...newEnds.value, trigger: connection.sysml!.trigger ?? '', guard: connection.sysml!.guard ?? '', effect: connection.sysml!.effect ?? '' }
  }
  labelling.value = connection.id
}

// One form at a time (J127): a line drawn closes the form of a new box, which added nothing yet.
watch(labelling, (now) => {
  if (now !== null && addingKind.value) stopAdding()
})

// A line's form opened from the keyboard gives the focus back to the line when it closes.
let lineToRefocus: string | undefined
watch(labelling, (now) => {
  const id = lineToRefocus
  if (now === id) return
  lineToRefocus = undefined
  if (now !== null || id === undefined) return
  void nextTick(() => document.querySelector<SVGElement>(`.vue-flow__edge[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }))
})

/** Enter on the line with the focus opens its form, Delete deletes it: as the double-click and "Delete relationship" do. */
function lineKey(id: string, key: 'enter' | 'delete') {
  const connection = workspace.value.model.connections.find((c) => c.id === id)
  if (!connection || frozen.value) return
  if (key === 'delete') {
    dispatch({ type: 'connectionsRemoved', connections: [id] })
    // The keyboard goes on from the card the line came from.
    void focusCard(connection.from)
    return
  }
  editLine(connection)
  lineToRefocus = id
}

// Editing a card: the form it was made with, filled with what it says now, floating at its
// corner. Saving is one change.
const editing = ref<{ id: string; kind: ElementKind; at: Point }>()
const editName = ref('')
const editDetails = ref<{ description: string; technology: string; instances: string; external: boolean; shape: BoxShape | ''; columns: ColumnRow[]; uml: UmlForm; sysml: SysmlForm }>({ description: '', technology: '', instances: '', external: false, shape: '', columns: [], uml: emptyUmlForm(), sysml: emptySysmlForm() })

function startEditing(objectId: string, at: Point) {
  if (frozen.value) return
  const object = workspace.value.model.objects.find((o) => o.id === objectId)
  if (!object) return
  editName.value = object.name
  editDetails.value = {
    description: object.description ?? '',
    technology: object.technology ?? '',
    instances: object.instances ?? '',
    external: object.external === true,
    shape: object.shape ?? '',
    columns: (object.columns ?? []).map((column) => ({ name: column.name, type: column.type ?? '', key: column.key ?? '' })),
    uml: umlFormOf(object.uml),
    sysml: sysmlFormOf(object.sysml),
  }
  editing.value = { id: objectId, kind: object.kind, at }
}

/**
 * What the card being edited has from its definition (J152): its form shows it read-only and
 * offers that definition (J172), where it offered Save and the change was then refused.
 */
const editingFrom = computed(() => (editing.value === undefined ? undefined : inheritedFrom(workspace.value, editing.value.id)))
const editingInherited = computed(() => {
  const from = editingFrom.value
  return from && { usage: from.usage?.name ?? from.copy.name, ...(from.definition && { definition: from.definition.name }) }
})
/** "Open Sensing" in the form of what a part has from it: the view inside the definition, where it is changed. */
function openEditedDefinition() {
  const definition = editingFrom.value?.definition
  editing.value = undefined
  if (definition) open(definition.id)
}

function commitEditing() {
  const now = editing.value
  editing.value = undefined
  const object = workspace.value.model.objects.find((o) => o.id === now?.id)
  const before = object?.uml
  // A box that was no SysML and is none now says nothing of SysML: its edit leaves it alone.
  const sysml = editDetails.value.sysml.metaclass === '' && object?.sysml === undefined ? undefined : sysmlOfForm(editDetails.value.sysml, object?.sysml)
  if (now) saveEdit(now.id, editName.value, { ...editDetails.value, uml: umlOfForm(editDetails.value.uml, before), sysml })
}

/** Change what a card says, as one change, and with it the room the card has for its text. */
function saveEdit(objectId: string, name: string, details: ObjectDetails) {
  dispatch(editBoxEvent(objectId, name, details))
}

function editBoxEvent(objectId: string, given: string, details: ObjectDetails): WorkspaceEvent {
  const object = workspace.value.model.objects.find((o) => o.id === objectId)
  const description = details.description ?? object?.description ?? ''
  // An OCL constraint's note (UML 10/15) is named by its OCL, as any other note by its text.
  const constraint = details.uml === undefined ? object?.uml : details.uml
  const name = constraint?.metaclass === 'Constraint' ? constraintName(constraint.specification ?? '') : (details.shape ?? object?.shape) === 'stickyNote' ? noteTitle(description) : given
  // Another text needs another room: the card grows or shrinks with it, on this diagram, and
  // moves to the nearest free place where it would otherwise reach into another card.
  let card: { view: string; size: Size; to?: Point } | undefined
  // A table's rows are text of the card too, and a card that becomes or stops being a table
  // is laid out another way.
  const shape = details.shape ?? object?.shape
  // So are the compartments of a UML classifier (J89).
  const uml = details.uml === undefined ? object?.uml : tidyUmlElement(details.uml)
  // And those of a SysML element (J140).
  const sysml = details.sysml === undefined ? object?.sysml : tidySysmlElement(details.sysml)
  const rowsChanged = shape === 'table' || object?.shape === 'table' || !sameUml(uml, object?.uml) || uml !== undefined || !sameUml(sysml, object?.sysml) || sysml !== undefined
  if (object && Object.hasOwn(view.value.positions, objectId) && ((object.description ?? '') !== description.trim() || rowsChanged)) {
    const size = cardRoom({
      columns: details.columns ?? object.columns,
      name,
      kind: object.kind,
      technology: details.technology ?? object.technology,
      external: details.external ?? object.external,
      description,
      icons: object.icons?.length ?? 0,
      shape: details.shape ?? object.shape,
      uml,
      sysml,
    })
    const before = cardSize(view.value, objectId)
    if (size.width !== before.width || size.height !== before.height) {
      card = { view: viewId.value, size, to: placeForSize(objectId, size) }
    }
  }
  return { type: 'objectEdited', object: objectId, name, details, ...(card && { card }) }
}

/** Where a card stands with another size: where it is if it keeps its gap there, else the nearest free place. */
function placeForSize(objectId: string, size: Size): Point | undefined {
  const here = view.value.positions[objectId]
  if (!here || !engine.value) return undefined
  try {
    const { x, y } = engine.value.snap({
      cards: Object.entries(view.value.positions).map(([id, p]) => ({ id, ...p, ...(id === objectId ? size : cardSize(view.value, id)) })),
      connections: [],
      moving: objectId,
      wanted: here,
      cellSize: SNAP_GRID,
    })
    return { x, y }
  } catch (error) {
    console.warn('The layout engine could not place the larger card:', error)
    return undefined
  }
}
// The form floats by the card's corner, inside the canvas and over no toolbar (#80): in the room
// cardFormRoom gives it, down to the toolbar under it. A spacer over it gives way first: the form
// starts where it wants to and comes up as far as it needs to show all of it; higher than the
// room, its fields scroll under Save and Cancel (AddObjectForm.vue).
const editRoom = computed(() => {
  const at = editing.value?.at
  if (!at) return undefined
  const bar = toolbar.value
  const box = (r: DOMRect) => ({ x: r.left, y: r.top, width: r.width, height: r.height })
  const canvas = bar?.parentElement ? box(bar.parentElement.getBoundingClientRect()) : { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }
  const room = cardFormRoom({ at, width: FLOAT.width, canvas, toolbar: bar ? box(bar.getBoundingClientRect()) : undefined })
  return { style: { left: `${room.left}px`, top: `${room.top}px`, height: `${room.height}px` }, offset: `0 1 ${room.offset}px` }
})

function commitLabel() {
  if (labelling.value !== null) {
    const before = labelledUml.value
    // A SysML succession or transition says its parts (SysML 6/10): they are its label too.
    const system = workspace.value.model.connections.find((c) => c.id === labelling.value)?.sysml
    if (!before && system && isSysmlBehaviourLine(system.metaclass)) {
      const { trigger, guard, effect } = newEnds.value
      const after = tidySysmlConnection({ metaclass: system.metaclass, trigger, guard, effect })
      if (after && !sameSysml(after, system)) dispatch({ type: 'connectionTyped', connection: labelling.value, sysml: after })
      labelling.value = null
      return
    }
    // A transition's line says its parts (J105): they are its label.
    if (before?.metaclass !== 'Transition') {
      dispatch({
        type: 'connectionLabelled',
        connection: labelling.value,
        label: newLabel.value,
        technology: newTechnology.value,
      })
    }
    // The ends of a UML relationship, and the parts of a transition, when they were changed in the form (J89, J105).
    const after = before && umlOfKind(relationshipKindOf(before), newEnds.value, before)
    if (before && after && !sameUml(endsFormOf(after), endsFormOf(before))) {
      dispatch({ type: 'connectionTyped', connection: labelling.value, uml: after })
    }
    commitSysmlLine(labelling.value)
  }
  labelling.value = null
}

/** A SysML line's item, type and chains (J143), when they were changed in its form. */
function commitSysmlLine(id: string) {
  const sysml = workspace.value.model.connections.find((c) => c.id === id)?.sysml
  if (!sysml || sysmlLineFieldsOf(sysml.metaclass).length === 0) return
  const after = sysmlOfLineForm(newSysmlLine.value, sysml)
  if (!sameSysml(after, sysml)) dispatch({ type: 'connectionTyped', connection: id, sysml: after })
}

/** What the connection whose form is open is in UML. */
const labelledUml = computed<UmlConnection | undefined>(() => workspace.value.model.connections.find((c) => c.id === labelling.value)?.uml)

/** Make the connection whose form is open another kind of SysML relationship (J140), at once; `''`: none. What it is in UML stays. */
function setSysmlKind(kind: SysmlConnectionMetaclass | '') {
  if (labelling.value === null) return
  // A line made a succession or a transition (SysML 6/10) keeps what it said, read as its parts.
  if (isSysmlBehaviourLine(kind)) {
    const ends = newEnds.value
    if (!ends.trigger && !ends.guard && !ends.effect) {
      const said = parseTransitionLabel(newLabel.value)
      newEnds.value = kind === 'Transition' ? { ...ends, trigger: said.trigger ?? '', guard: said.guard ?? '', effect: said.effect ?? '' } : { ...ends, guard: said.guard ?? '' }
    }
    const { trigger, guard, effect } = newEnds.value
    dispatch({ type: 'connectionTyped', connection: labelling.value, sysml: tidySysmlConnection({ metaclass: kind, trigger, guard, effect })! })
    return
  }
  dispatch({ type: 'connectionTyped', connection: labelling.value, sysml: kind === '' ? null : { metaclass: kind } })
}

/** Make the connection whose form is open another kind of UML relationship, at once, with the ends typed so far; `''`: none. */
function setRelationshipKind(kind: RelationshipKind | '') {
  if (labelling.value === null) return
  // A line made a transition (J105) keeps what it said, read as its parts.
  const ends = newEnds.value
  if (kind === 'Transition' && !ends.trigger && !ends.guard && !ends.effect) {
    const said = parseTransitionLabel(newLabel.value)
    newEnds.value = { ...ends, trigger: said.trigger ?? '', guard: said.guard ?? '', effect: said.effect ?? '' }
  }
  const uml = umlOfKind(kind, newEnds.value, labelledUml.value)
  dispatch({ type: 'connectionTyped', connection: labelling.value, ...(uml && { uml }) })
}

// The notation of the view (J89): a hint that picks the library "Add shape" opens on and the
// dialect the export writes. It never limits what the view holds.
const notation = computed(() => view.value.notation)
/** The notation the view is drawn in: its own, else the one it takes on from around it (J93), which "Add shape" opens on. */
const drawnIn = computed(() => effectiveNotation(workspace.value, viewId.value))
/** UML only where it is in use (J117): the view is drawn in a UML notation; the workspace uses UML anywhere. */
const umlView = computed(() => isUmlNotation(drawnIn.value))
const umlUsed = computed(() => usesUml(workspace.value))
/** SysML so (J140): the view is drawn in SysML's notation; the workspace uses SysML anywhere. */
const sysmlView = computed(() => isSysmlNotation(drawnIn.value))
const sysmlUsed = computed(() => usesSysml(workspace.value))
/** The notation the view would take on without one of its own: what "Notation" offers as none. */
const aroundIt = computed(() =>
  notation.value === undefined
    ? drawnIn.value
    : effectiveNotation({ ...workspace.value, views: workspace.value.views.map((one) => (one.id === viewId.value ? { ...one, notation: undefined } : one)) }, viewId.value),
)
const notationOpen = ref(false)
/** "Notation" offers C4 first, then UML's in a group of their own (J117); a sequence diagram is a view of its own. */
const UML_NOTATIONS = VIEW_NOTATIONS.filter((one) => isUmlNotation(one) && !isInteractionNotation(one))
/** SysML's notations, under "SysML…" (J140): the general view; a sequence view is a view of its own (SysML 7/10). */
const SYSML_NOTATIONS = VIEW_NOTATIONS.filter((one) => isSysmlNotation(one) && one !== 'sysmlSequence')
const NEW_SEQUENCE = 'new-sequence'
const NEW_SYSML_SEQUENCE = 'new-sysml-sequence'
/** "New sequence diagram…" picked in "Notation" (J117): its form, over the notation's button. */
const sequenceFromNotation = ref(false)
/** The notation of the sequence that form adds: UML's sequence diagram, or SysML's sequence view (SysML 7/10). */
const sequenceNotation = ref<SequenceNotation>('umlSequence')
const notationButton = useTemplateRef<{ $el: HTMLElement }>('notationButton')
/** UML's notations unfolded in "Notation": by a press, or while the workspace uses UML (J117). */
const umlUnfolded = ref(false)
const umlChoicesShown = computed(() => umlUnfolded.value || umlUsed.value)
/** SysML's notations unfolded in "Notation": by a press, or while the workspace uses SysML (J140). */
const sysmlUnfolded = ref(false)
const sysmlChoicesShown = computed(() => sysmlUnfolded.value || sysmlUsed.value)
watch(notationOpen, (open) => {
  if (!open) umlUnfolded.value = false
  if (!open) sysmlUnfolded.value = false
})
// A SysML view's filters and viewpoints (SysML 8/10, J147): read and worked out off the page's
// thread, then one event; a line that does not read is said at its field.
const sysmlViewBusy = ref(false)
const sysmlViewProblem = ref<{ field: 'filters' | 'viewpoints' | 'aliases'; problem: string }>()
watch(viewId, () => (sysmlViewProblem.value = undefined))
/** The boxes a SysML view can be moved into: by name. */
const sysmlViewHomes = computed(() =>
  view.value.sysml === undefined
    ? []
    : workspace.value.model.objects
        .filter((object) => object.id === view.value.scope || canMoveSysmlView(workspace.value, viewId.value, object.id))
        .map((object) => ({ id: object.id, name: object.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
)
async function saveSysmlView(change: SysmlViewChange, into: string | null | undefined) {
  const id = viewId.value
  sysmlViewBusy.value = true
  sysmlViewProblem.value = undefined
  try {
    if (Object.keys(change).length > 0) {
      const answer = await editSysmlViewInBackground(workspace.value, id, change)
      if (answer.problem !== undefined) {
        sysmlViewProblem.value = answer.problem
        return
      }
      dispatch({ type: 'viewSysmlSet', view: id, sysml: change, ...(answer.filtered !== undefined && { filtered: answer.filtered }) })
    }
    if (into !== undefined) dispatch({ type: 'viewMoved', view: id, ...(into !== null && { into }) })
  } catch {
    showError('The SysML view could not be saved. Try again.')
  } finally {
    sysmlViewBusy.value = false
  }
}

function setNotation(value: string) {
  if (value === NEW_SEQUENCE || value === NEW_SYSML_SEQUENCE) {
    sequenceNotation.value = value === NEW_SEQUENCE ? 'umlSequence' : 'sysmlSequence'
    notationOpen.value = false
    void nextTick(() => (sequenceFromNotation.value = true))
    return
  }
  dispatch({ type: 'viewNotationSet', view: viewId.value, ...(isViewNotation(value) && { notation: value }) })
}

// "Leave off this view" on one card of several selected (J94): all of the selection that can be
// left off, as one change; else the card alone.
function leavingWith(objectId: string): string[] {
  const chosen = nodes.value.filter((n) => n.selected)
  if (chosen.length < 2 || !chosen.some((n) => n.id === objectId)) return [objectId]
  return chosen.filter((n) => n.type === 'object' && (n.data as ObjectNode['data']).leavable === true).map((n) => n.id)
}

const canvasActions: CanvasActions = {
  locked: frozen,
  frozenWhy: computed(() => (viewingPast.value && !locked.value ? PAST : undefined)),
  umlView,
  sysmlView,
  open,
  rename: (objectId, name) => dispatch({ type: 'objectRenamed', object: objectId, name }),
  pickIcons: (objectId, at) => frozen.value || (iconsOf.value = { id: objectId, at }),
  edit: startEditing,
  copy: (objectId) => copyCards([objectId]),
  remove: (objectId) => removeSelected([objectId]),
  colourAsked: ref<string>(),
  whereUsed: showUsages,
  connectFrom: (id: string) => (connectingFrom.value = id),
  moveInto: (id: string) => frozen.value || (movingBox.value = id),
  changeKind: (id: string) => frozen.value || (kindOfBox.value = id),
  tags: (objectId, at) => frozen.value || (tagsOfBox.value = { id: objectId, at }),
  leaveOff: (objectId) => frozen.value || dispatch({ type: 'cardsLeftOff', view: viewId.value, objects: leavingWith(objectId) }),
  leaveCount: (objectId) => leavingWith(objectId).length,
  contextView: openContextView,
  compareCompose: showDrift,
  detach: (noteId) => frozen.value || dispatch({ type: 'noteDetached', view: viewId.value, note: noteId }),
  addPort: startAddingPort,
  addConstraint: startAddingConstraint,
  fillObject: (objectId, colour) => frozen.value || dispatch({ type: 'objectFilled', object: objectId, ...(colour && { colour }) }),
  resize: (objectId, box) => resizeCardTo(objectId, box),
  resizing: resizingCard,
  describe: (objectId, text) => {
    const object = workspace.value.model.objects.find((o) => o.id === objectId)
    if (object) saveEdit(objectId, object.name, { description: text })
  },
  removeLabelled: () => {
    if (labelling.value !== null) dispatch({ type: 'connectionsRemoved', connections: [labelling.value] })
    labelling.value = null
  },
  constrainLabelled,
  newLabel,
  newTechnology,
  commitLabel,
  cancelLabel: () => (labelling.value = null),
  labelColour: computed(() => workspace.value.model.connections.find((c) => c.id === labelling.value)?.colour),
  // At once, as a change of its own: the form stays open for the label.
  setColour: (colour) => {
    if (labelling.value !== null) dispatch({ type: 'connectionColoured', connection: labelling.value, ...(colour && { colour }) })
  },
  labelLine: computed(() => workspace.value.model.connections.find((c) => c.id === labelling.value)?.line),
  setLine: (line) => {
    if (labelling.value !== null) dispatch({ type: 'connectionLined', connection: labelling.value, ...(line && { line }) })
  },
  showHints: () => openHints(true),
  showDecisions: (objectId) => openDecisions(objectId),
  recordDecision,
  labelKind: computed(() => relationshipKindOf(labelledUml.value)),
  setKind: setRelationshipKind,
  labelSysmlKind: computed(() => workspace.value.model.connections.find((c) => c.id === labelling.value)?.sysml?.metaclass ?? ''),
  setSysmlKind,
  newEnds,
  newSysmlLine,
}
provide(CANVAS_ACTIONS, canvasActions)

// Drawing: Vue Flow owns pan, zoom, selection and dragging. The workspace stays the truth: nodes
// are rebuilt from it, and a finished drag is written back to it.
const nodeTypes = { object: markRaw(ObjectNodeView) }
const edgeTypes = { connection: markRaw(ConnectionEdgeView) }

const nodes = ref<ObjectNode[]>([])
// A card selected lets a chosen line go (`chosenLine`).
watch(
  () => nodes.value.some((node) => node.selected),
  (any) => {
    if (any) chosenLine.value = undefined
  },
)
/** Sticky notes are hidden (J69): not drawn, nor their lines; still in the workspace. */
const notesHidden = useNotesHidden()
/** Whether the open diagram has sticky notes, shown or not. */
const notesHere = computed(() => Object.keys(view.value.positions).some((id) => isNoteCard(id)))
// Selecting several: a click with Ctrl, Cmd or Shift adds a card (any of them, on any system; a
// learner tried Shift first, #57), and a frame drawn on the canvas with Shift held takes the cards
// inside it (Vue Flow's default; it picks those alone, whatever was selected before).
const ALSO_SELECT = ['Meta', 'Control', 'Shift']
// A finger has no Ctrl and no Shift: "Select several" in the toolbar holds the key down for it,
// and a tap adds a card to the selection or takes it out.
const touch = useTouch()
/** A phone zooms out further (fit.ts). */
const narrow = useNarrow()
/** The people on the diagram: a phone's fit shows them first (CanvasControls). */
const peopleShown = computed(() => nodes.value.filter((n) => n.data.kind === 'person' && !n.data.uml).map((n) => n.id))
const selectSeveral = ref(false)

function rebuildNodes() {
  const selected = new Set(selectNext ?? nodes.value.filter((n) => n.selected).map((n) => n.id))
  selectNext = undefined
  const names = new Map(workspace.value.model.objects.map((object) => [object.id, object.name]))
  const parts = new Map<string | undefined, number>()
  // A port stands on its box's border, not inside it: a box with ports alone has nothing inside to open (J153).
  for (const object of workspace.value.model.objects) if (!isPort(object)) parts.set(object.parent, (parts.get(object.parent) ?? 0) + 1)
  // The systems with containers: they offer to be compared with a Compose file, which holds containers (J177).
  const withContainers = new Set(workspace.value.model.objects.filter((object) => object.kind === 'container').map((object) => object.parent))
  // A sticky note stuck on a card has a pin (J69); a port stuck on its box (J109) its side instead.
  const stuckOn = (object: ModelObject) => {
    const on = view.value.attached?.[object.id]
    return on === undefined || isPort(object) ? undefined : names.get(on)
  }
  const sideOf = (object: ModelObject) => {
    const on = view.value.attached?.[object.id]
    if (on === undefined || !isPort(object) || !Object.hasOwn(view.value.positions, on)) return undefined
    return portSide({ ...view.value.positions[on]!, ...cardSize(view.value, on) }, { ...view.value.positions[object.id]!, ...cardSize(view.value, object.id) })
  }
  // What runs inside a deployment node (J83), as its card draws it nested: its own nodes and what is
  // deployed in it, in the order they stand on its diagram, row by row.
  const inside = new Map<string, string[]>()
  for (const node of workspace.value.model.objects) {
    if (!isDeploymentNode(node) || !Object.hasOwn(view.value.positions, node.id)) continue
    const ws = workspace.value
    const inner = findViewInside(ws, node.id)
    const held = ws.model.objects.filter((o) => (o.parent === node.id && !isStickyNote(o) && !isPort(o)) || deployedIn(ws, node.id, o.id))
    const at = (id: string) => inner?.positions[id] ?? { x: Infinity, y: Infinity }
    if (held.length > 0) inside.set(node.id, held.sort((a, b) => at(a.id).y - at(b.id).y || at(a.id).x - at(b.id).x).map((o) => o.name))
  }
  // A part in its owner's card on an interconnection view (SysML 4/10): over it, the deeper the higher.
  const nesting = nestedCards(workspace.value, view.value)
  const depthOf = (id: string) => {
    let depth = 0
    for (let at = nesting.get(id); at !== undefined && depth <= nesting.size; at = nesting.get(at)) depth++
    return depth
  }
  const holders = new Set(nesting.values())
  nodes.value = workspace.value.model.objects
    .filter(
      (object) =>
        Object.hasOwn(view.value.positions, object.id) && !(notesHidden.value && isStickyNote(object)) && !hiddenByTags.value.has(object.id),
    )
    .map((object) => ({
      id: object.id,
      type: 'object' as const,
      // As a sequence diagram (J97) the cards stand where the sequence puts them, and stay there;
      // a lifeline's head (J107) where its column is, dragged only to another column.
      position: { ...(sequence.value?.cards[object.id] ?? interactionLaid.value?.cards[object.id] ?? timingLaid.value?.cards[object.id] ?? view.value.positions[object.id]!) },
      ...(sequence.value?.cards[object.id] && { draggable: false }),
      // A known size: Vue Flow need not measure the card before it shows it. Most cards are
      // CARD; one that "Arrange" made larger for its connections has its own.
      ...cardSize(view.value, object.id),
      selected: selected.has(object.id),
      // A sticky note lies over the cards, a selected one too (Vue Flow lifts those by 1000); a
      // port over its box's border (J109).
      ...((isStickyNote(object) || isPort(object)) && { zIndex: 1001 }),
      ...(!isStickyNote(object) && !isPort(object) && nesting.has(object.id) && { zIndex: depthOf(object.id) }),
      ariaLabel: object.name,
      // Kept as drawn (J181): so marked for what reads the page.
      ...(object.svg && { domAttributes: { 'data-drawn': 'true' } as ObjectNode['domAttributes'] }),
      data: {
        name: object.name,
        kind: object.kind,
        description: object.description,
        technology: object.technology,
        ...(object.instances && { instances: object.instances }),
        ...(inside.has(object.id) && { inside: inside.get(object.id) }),
        ...(holders.has(object.id) && { holds: true }),
        external: object.external === true,
        shape: object.shape,
        columns: object.columns,
        ...(object.uml && { uml: object.uml }),
        ...(object.sysml && { sysml: object.sysml }),
        // A sticky note is a note, not a box with an inside (J69).
        // A control node of a UML activity (J106), or of SysML (SysML 6/10), has nothing inside it to open.
        // A port (J109) neither: it is a point of its box's border.
        // A person (owner's call, 2026-12-04) neither: someone, not a thing with parts; one that has
        // parts already, from before, still opens to them.
        opens: !isStickyNote(object) && !isControlNode(object.uml?.metaclass) && !(object.uml === undefined && sysmlSign(object.sysml?.metaclass) !== undefined) && !isPort(object) && (object.kind !== 'person' || parts.has(object.id)),
        // A box on the Overview has a System Context view (J95); locked, only one there is opens.
        context: contextable(object) && (!frozen.value || contextViewOf(workspace.value, object.id) !== undefined),
        ...(withContainers.has(object.id) && { containers: true }),
        parts: parts.get(object.id) ?? 0,
        // A code element without an icon of its own shows its language's.
        icons: object.icons ?? (object.kind === 'code' ? [languageIcon(object.technology)].filter((icon) => icon !== undefined) : []),
        stuckOn: stuckOn(object),
        ...(sideOf(object) && { portSide: sideOf(object) }),
        // An inline interaction (J116): its interaction drawn small, a line per message.
        ...(object.uml?.metaclass === 'Interaction' && { inlineMessages: inlineLinesOf(object.uml.interaction) }),
        ...(object.fill && { fill: object.fill }),
        // A perspective (J12) puts the box's tag of its group on the card.
        ...(perspectiveGroup.value && { perspective: badgeOf(object.id) }),
        // A card the diagram brings by itself can be left off the view (J94).
        leavable: canLeaveOff(workspace.value, viewId.value, object.id),
        // Gathered from other workspaces (J99): where it came from.
        ...(object.sources && { linkedFrom: linkedFrom(object) }),
        ...(object.svg && { svg: object.svg }),
        // Its text a drawing's (J180): far out, shown small as the drawing shows it.
        ...(object.drawnText && { drawnText: true as const }),
      },
    }))
    // The containers first, so the picture draws what is in them over them.
    .sort((a, b) => (nesting.size === 0 ? 0 : depthOf(a.id) - depthOf(b.id)))
}
watch([workspace, viewId, notesHidden, hiddenByTags, perspectiveGroup, frozen, sequence, interactionLaid, timingLaid], rebuildNodes, { immediate: true })

// The boundary: inside an object (a system's Container diagram, a container's Component diagram)
// the object itself is not a card but a frame around its parts, with its name on it, as C4 draws
// a boundary. It goes around the cards that belong to the object, where they are now, a dragged
// one included; a card from elsewhere that was added to the diagram stands outside or on it.
const BOUNDARY_ROOM = FRAME
/** The object the open diagram is about, when it is drawn as a frame, and what is inside it. */
const framed = computed(() => {
  const { scope } = view.value
  if (scope === undefined) return undefined
  const objects = new Map(workspace.value.model.objects.map((object) => [object.id, object]))
  const about = objects.get(scope)
  if (!about) return undefined
  // Its parts; inside a deployment node also what is deployed in it (J83).
  const ws = workspace.value
  const viewOf = view.value.id
  const isInside = (id: string) => holdsCard(ws, viewOf, id)
  // A SysML view shows what it exposes (SysML 8/10): where that is none of its box's own, the box
  // is no frame around it, which would stand empty over its cards.
  if (view.value.sysml !== undefined && !Object.keys(view.value.positions).some(isInside)) return undefined
  // What the frame is drawn around: its cards, no sticky note (J69).
  const sizes = (id: string) => isInside(id) && !isStickyNote(objects.get(id))
  return { about, isInside, sizes, parentOf: (id: string) => objects.get(id)?.parent }
})
/**
 * What runs between two cards inside the frame is inside too: the connector's line (its points)
 * and its label. The frame is drawn around them as around its cards.
 */
function linesInside(
  isInside: (id: string) => boolean,
  routeOf: (link: (typeof links.value)[number]) => { route: readonly Point[]; labelAt?: Point } | undefined,
): Box[] {
  const found: Box[] = []
  for (const link of links.value) {
    if (!isInside(link.from) || !isInside(link.to)) continue
    const drawn = routeOf(link)
    for (const point of drawn?.route ?? []) found.push({ ...point, width: 0, height: 0 })
    if (drawn?.labelAt && link.label) found.push({ ...drawn.labelAt, ...labelSize(link.label) })
  }
  return found
}

/** The opened box has no part here yet, whatever stands around it: its frame says so (J3). */
const frameEmpty = computed(() => {
  const inside = framed.value?.isInside
  return inside !== undefined && !sequence.value && !flowView.value && !Object.keys(view.value.positions).some(inside)
})

/** The ports of the opened box, which stand on its frame (J109; placed there below, `framePortPlaces`). */
const onFrame = computed(() => new Set(framePorts(workspace.value, viewId.value)))
const boundary = computed(() => {
  if (!framed.value) return undefined
  // As a sequence diagram (J97): around the participants inside the box and their lifelines; none without any.
  if (sequence.value) {
    const around = sequence.value.boundary
    const { about } = framed.value
    return around && { name: about.name, kind: about.kind, tag: frameTag(about), instances: about.instances, ...around }
  }
  const { about, sizes } = framed.value
  // The box's own ports stand on its frame (J109), not in it: the frame is around the rest.
  const ports = onFrame.value
  const within = (id: string) => sizes(id) && !ports.has(id)
  const boxOf = (node: (typeof nodes.value)[number]) => ({
    ...node.position,
    width: typeof node.width === 'number' ? node.width : CARD.width,
    height: typeof node.height === 'number' ? node.height : CARD.height,
  })
  const byId = new Map(nodes.value.map((node) => [node.id, node]))
  const objects = new Map(workspace.value.model.objects.map((object) => [object.id, object]))
  const inner = nodes.value.filter((node) => within(node.id))
  // The names of their ports that stand outside them (SysML) are inside it too.
  const names = inner.flatMap((node) => {
    const port = objects.get(node.id)
    const owner = port?.parent === undefined ? undefined : byId.get(port.parent)
    return port && owner && portNameOutside(port) ? [outsideNameBox(boxOf(owner), boxOf(node), sysmlTitle(port.name, port.sysml))] : []
  })
  const cards = [...inner.map(boxOf), ...names]
  return { name: about.name, kind: about.kind, tag: frameTag(about), instances: about.instances, ...frameAround(cards, linesInside(within, (link) => routes.value.get(link.id))) }
})

/**
 * What the frame of the opened box offers in its "More actions": what the box's card offers that
 * belongs on the frame. A port (J109) goes on the frame, as `add_port` with the box's ID puts it
 * there; not on a sequence, communication or timing diagram, whose frame stands round lifelines.
 */
const frameActions = computed(() => {
  const about = framed.value?.about
  // A port is UML's (J117): where UML is in use, on the view or on the box.
  if (!about || frozen.value || isPort(about) || isStickyNote(about) || !(umlView.value || about.uml)) return []
  if (sequence.value || interactionView.value || communicationView.value || timingView.value) return []
  return [{ id: 'port', label: 'Add port', icon: SquarePlusIcon, run: () => startAddingPort(about.id) }]
})

/**
 * The frame of the opened box around its cards and what runs between them (`linesInside`). With
 * nothing inside yet it stands where the first card will.
 */
function frameAround(cards: readonly Box[], lines: readonly Box[]): Box {
  const all = [...(cards.length > 0 ? cards : [{ x: 40, y: 40, ...CARD }]), ...lines]
  const left = Math.min(...all.map((card) => card.x)) - BOUNDARY_ROOM.side
  const top = Math.min(...all.map((card) => card.y)) - BOUNDARY_ROOM.top
  const right = Math.max(...all.map((card) => card.x + card.width)) + BOUNDARY_ROOM.side
  const bottom = Math.max(...all.map((card) => card.y + card.height)) + BOUNDARY_ROOM.bottom
  return { x: left, y: top, width: right - left, height: bottom - top }
}

// The box around the opened one (J96, the book's Fig 5-4): a dashed boundary around the frame and
// the cards of its other parts, as C4 draws the software system around a container's components.
// Everything else stands outside it; the model keeps it so (`enclosingStaysClear`).
const enclosure = computed(() => {
  const frame = boundary.value
  const around = frame && enclosingOf(workspace.value, viewId.value)
  if (!frame || !around) return undefined
  const members = new Set(around.members)
  const boxes = [
    frame,
    ...nodes.value
      .filter((node) => members.has(node.id))
      .map((node) => ({
        ...node.position,
        width: typeof node.width === 'number' ? node.width : CARD.width,
        height: typeof node.height === 'number' ? node.height : CARD.height,
      })),
  ]
  const x = Math.min(...boxes.map((b) => b.x)) - ENCLOSING_FRAME.side
  const y = Math.min(...boxes.map((b) => b.y)) - ENCLOSING_FRAME.top
  const right = Math.max(...boxes.map((b) => b.x + b.width)) + ENCLOSING_FRAME.side
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + ENCLOSING_FRAME.bottom
  return { name: around.box.name, kind: around.box.kind, tag: frameTag(around.box), members, x, y, width: right - x, height: bottom - y }
})
/** The card the boundary around stands as among the cards outside it, for the layout engine. */
const ENCLOSURE_CARD = '\u0000enclosure'

/** Whether the open view can draw the box around its box (J96), and whether it does: the switch beside the notation. */
const enclosingShown = computed(() => enclosingSwitch(workspace.value, viewId.value))
function showEnclosing(shown: boolean) {
  dispatch({ type: 'viewEnclosingSet', view: viewId.value, shown })
}

// Groups: frames of this view around some of its cards (a deployment node, a zone), with a
// name on them. A frame is drawn around its cards where they are now, a dragged one included,
// so it goes with them; it is no card itself. A press on its name selects its cards, a
// double-click opens it.
// The frames of the groups, where the cards are now (a dragged one too): each around its cards
// and the frames that stand in it (J79, `frameBoxes`). An outer frame first, so that it is drawn
// under those in it.
const groupFrames = computed(() => {
  const groups = view.value.groups ?? []
  const now = Object.fromEntries(
    nodes.value.map((node) => [
      node.id,
      {
        ...node.position,
        width: typeof node.width === 'number' ? node.width : CARD.width,
        height: typeof node.height === 'number' ? node.height : CARD.height,
      },
    ]),
  )
  const boxes = frameBoxes(view.value, now, noteIds.value)
  const depth = (group: ViewGroup): number => {
    let found = 0
    for (let at = group.parent; at !== undefined && found < groups.length; at = groups.find((g) => g.id === at)?.parent) found++
    return found
  }
  return groups
    .flatMap((group) => {
      const box = boxes.get(group.id)
      if (!box) return []
      const style = group.style && { id: group.style, ...GROUP_STYLE[group.style] }
      // A colour of its own goes over its style's (J86); one without an opacity has a light fill.
      const colour = group.colour
      const opacity = group.opacity ?? (colour ? 10 : undefined)
      return [{ id: group.id, name: group.name, type: group.type, style, colour, opacity, parent: group.parent, depth: depth(group), members: group.members, ...box }]
    })
    .sort((a, b) => a.depth - b.depth)
})

// What the key says of the frames: each look on the diagram once. A frame with a colour of its
// own (J86) is that look in that colour, not its plain or cloud look.
const frameKey = computed(() => {
  const frames = groupFrames.value
  const own = frames.filter((frame) => !frame.colour)
  const coloured = new Map(frames.flatMap((frame) => (frame.colour ? [[`${frame.style?.id ?? ''}-${frame.colour}`, { ...(frame.style && { style: frame.style }), colour: frame.colour }]] : [])))
  return {
    groups: own.some((frame) => !frame.style),
    groupStyles: [...new Map(own.flatMap((frame) => (frame.style ? [[frame.style.id, frame.style]] : []))).values()],
    groupColours: [...coloured.values()],
  }
})

// Sticky notes (J69): a note dropped on a card sticks there and goes where the card goes. A
// dashed line runs from it to that card, under the cards, where they are now (a dragged one too).
const tethers = computed(() => {
  const boxes = new Map(
    nodes.value.map((node) => [
      node.id,
      {
        ...node.position,
        width: typeof node.width === 'number' ? node.width : CARD.width,
        height: typeof node.height === 'number' ? node.height : CARD.height,
      },
    ]),
  )
  if (notesHidden.value) return []
  // A port (J109) stands on its box's border: no line.
  const stuck = Object.entries(view.value.attached ?? {}).flatMap(([note, on]) => {
    if (!isNoteCard(note)) return []
    const [a, b] = [boxes.get(note), boxes.get(on)]
    const line = a && b ? tether(a, b) : undefined
    return line ? [{ note, ...line }] : []
  })
  // A constraint on a line (#42): from its note to the middle of the line, where the view shows both.
  const onLines = nodes.value.flatMap((node) => {
    const on = node.data.uml?.metaclass === 'Constraint' ? node.data.uml.connection : undefined
    const link = on === undefined ? undefined : links.value.find((one) => one.id === on)
    const [note, from, to] = [boxes.get(node.id), link && boxes.get(link.from), link && boxes.get(link.to)]
    if (!link || !note || !from || !to) return []
    const middle = routePath(courseOf(link, from, to))
    const line = tetherToLine(note, { x: middle.labelX, y: middle.labelY })
    return line ? [{ note: node.id, ...line }] : []
  })
  return [...stuck, ...onLines]
})

/**
 * The points a connector runs through, from the outline of one card to the other's: along the
 * route the engine laid when it fits the cards, else with one bend (canvas/ConnectionEdge.vue).
 */
function courseOf(link: { id: string; from: string; to: string }, from: Box, to: Box): Point[] {
  const drawn = routes.value.get(link.id)
  const shape = (id: string) => nodes.value.find((node) => node.id === id)?.data.shape
  return toOutlines(drawn !== undefined && joins(drawn.route, from, to) ? drawn.route : elbow(from, to), { ...from, shape: shape(link.from) }, { ...to, shape: shape(link.to) })
}

/** The form that puts the selected cards in a frame is open (the toolbar's "Group"). */
const grouping = ref(false)
/** The selected cards that can stand in a frame here: inside a box, only its own (not what is outside its frame). */
const selectedGroupable = computed(() => groupable(workspace.value, viewId.value, selected.value))

/**
 * What "Group" does, or why it cannot: nothing selected, or only what stands in no frame here
 * (sticky notes, cards from outside the opened box). Its title, and Ctrl+G's card.
 */
const groupTitle = computed(() =>
  selectedGroupable.value.length > 0
    ? 'Put the selected cards in a frame with a name (Ctrl or Cmd with G)'
    : selected.value.length === 0
      ? 'Select the cards to put in a frame first (Ctrl or Cmd with G)'
      : selected.value.every((id) => noteIds.value.has(id))
        ? 'A sticky note stands in no frame.'
        : 'Cards outside the frame are grouped on a diagram they are on, not here.',
)

function groupSelected(name: string, what: string, style: GroupStyle | '', _parent: string | undefined, look: FrameLook) {
  dispatch({
    type: 'cardsGrouped',
    view: viewId.value,
    objects: selectedGroupable.value,
    name,
    ...(what.trim() && { what }),
    ...(style && { style }),
    ...(look.colour && { colour: look.colour }),
    ...(look.opacity !== undefined && { opacity: look.opacity }),
  })
  grouping.value = false
}

function deleteGroupFrame(groupId: string) {
  dispatch({ type: 'groupRemoved', view: viewId.value, group: groupId })
}

function ungroupSelected() {
  dispatch({ type: 'cardsUngrouped', view: viewId.value, objects: selected.value })
  grouping.value = false
}

/** A frame's name pressed: every card in it is selected, at any depth (J79); with Shift (or Ctrl, Cmd) besides what is. */
function selectGroup(groupId: string, besides = false) {
  const groups = view.value.groups ?? []
  if (!groups.some((group) => group.id === groupId)) return
  const cards = cardsWithin(groups, groupId)
  selectNext = besides ? [...new Set([...selected.value, ...cards])] : cards
  chosenFrame.value = groupId
  rebuildNodes()
}

/** The frame that is being changed, and where on the screen its form floats. */
const groupEditing = ref<{ id: string; at: Point }>()
const groupEdited = computed(() => view.value.groups?.find((group) => group.id === groupEditing.value?.id))
/** The frames a frame can be put in (J79): every other one but those that stand in it. */
function groupsOutside(groupId: string): { id: string; name: string }[] {
  const groups = view.value.groups ?? []
  const within = framesWithin(groups, groupId)
  return groups.filter((group) => !within.has(group.id)).map(({ id, name }) => ({ id, name }))
}
const groupEditStyle = computed(() => {
  const at = groupEditing.value?.at
  if (!at) return undefined
  const within = (value: number, room: number) => Math.max(8, Math.min(value, room - 8))
  // Room for the whole form below the point: title, what it is, style, colour, opacity, where it stands, buttons.
  return { left: `${within(at.x, window.innerWidth - 290)}px`, top: `${within(at.y + 12, window.innerHeight - 370)}px` }
})

function saveGroup(name: string, what: string, style: GroupStyle | '', parent: string | undefined, look: FrameLook) {
  if (groupEditing.value) {
    dispatch({
      type: 'groupEdited',
      view: viewId.value,
      group: groupEditing.value.id,
      name,
      what,
      style,
      ...(parent !== undefined && { parent }),
      colour: look.colour ?? '',
      ...(look.opacity !== undefined && { opacity: look.opacity }),
    })
  }
  groupEditing.value = undefined
}

function deleteGroup() {
  if (groupEditing.value) dispatch({ type: 'groupRemoved', view: viewId.value, group: groupEditing.value.id })
  groupEditing.value = undefined
}

// The connections of the framed object itself, made a level up ("Customer buys from Online
// Shop"): the other end stands on the diagram as a card outside the frame (the model puts it
// there), and the connector runs between that card and the frame. Once a connection between
// that card and a card inside says it more exactly, the one to the frame is left out.
// Around the frame, the frame is a card of its own: the layout engine routes these connectors
// between it and the cards outside, and "Arrange" lays those cards out around it.
/** The frame's id when it stands as a card among its neighbours: no object has it. */
const FRAME_CARD = '\u0000frame'
/** The frame's connections: one per card outside and direction, however many it stands for. */
const frameLinks = computed(() => {
  // A flow draws its steps only (J13).
  if (!framed.value || flowView.value) return []
  const { about, isInside, parentOf } = framed.value
  const outside = new Map(nodes.value.filter((node) => !isInside(node.id)).map((node) => [node.id, node.data.name]))
  const explicit = new Set<string>()
  for (const link of links.value) {
    if (isInside(link.from) && !isInside(link.to)) explicit.add(link.to)
    if (isInside(link.to) && !isInside(link.from)) explicit.add(link.from)
  }
  const found = new Map<string, { other: string; inwards: boolean; labels: string[] }>()
  for (const connection of workspace.value.model.connections) {
    const inwards = connection.to === about.id
    const end = inwards ? connection.from : connection.from === about.id ? connection.to : undefined
    // The other end as the diagram shows it: itself, or what it is a part of (a container of
    // another system stands here as that system).
    let other = end
    while (other !== undefined && !outside.has(other)) other = parentOf(other)
    if (other === undefined || explicit.has(other)) continue
    // An infrastructure node is drawn only where it stands itself, and no box stands for it (J82).
    if (!reachesCard(workspace.value, end!, other)) continue
    const key = `${other} ${inwards}`
    const text = [connection.label, connection.technology && `[${connection.technology}]`].filter(Boolean).join(' ')
    const entry = found.get(key) ?? { other, inwards, labels: [] }
    entry.labels.push(text)
    found.set(key, entry)
  }
  return [...found.entries()].map(([key, { other, inwards, labels }]) => {
    const label = labels.length === 1 ? labels[0]! : `${labels.length} connections`
    const [from, to] = inwards ? [outside.get(other)!, about.name] : [about.name, outside.get(other)!]
    return { key, other, inwards, label, says: `${from} to ${to}${label ? `: ${label}` : ''}` }
  })
})

/** The cards outside the frame, where they are (a dragged one where it would land). */
const outsideCards = computed(() => {
  if (!framed.value) return []
  return nodes.value
    .filter((node) => !framed.value!.isInside(node.id) && !isAttached(node.id))
    .map((node) => ({
      id: node.id,
      ...(drag.value?.id === node.id ? drag.value.place : node.position),
      width: typeof node.width === 'number' ? node.width : CARD.width,
      height: typeof node.height === 'number' ? node.height : CARD.height,
    }))
})

const overlaps = (a: Box, b: Box) =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height

/** What the frame's connections are laid for now: laid here when they are few, else `lay` hands it to the worker, as `lineWork` does. */
const frameLineWork = computed(() => {
  const frame = boundary.value
  const laying = engine.value
  if (!laying || !frame || frameLinks.value.length === 0) return undefined
  // A card dragged onto the frame has no way to it, and the engine takes no cards that touch.
  const cards = outsideCards.value.filter((card) => !overlaps(card, frame))
  const standing = new Set(cards.map((card) => card.id))
  const routed = frameLinks.value.filter((link) => standing.has(link.other))
  if (routed.length === 0) return undefined
  const request = {
    cards: [...cards, { id: FRAME_CARD, x: frame.x, y: frame.y, width: frame.width, height: frame.height }],
    connections: routed.map((link) => ({
      from: link.inwards ? link.other : FRAME_CARD,
      to: link.inwards ? FRAME_CARD : link.other,
      label: link.label ? labelSize(link.label) : undefined,
    })),
  }
  const finish = (answer: Routes): LaidLines => new Map(routed.map((link, i) => [link.key, { route: answer.routes[i] ?? [], labelAt: answer.labels[i] ?? undefined }]))
  // Few: laid here, at once (`lineWork`).
  if (laidOnPage(request)) {
    try {
      return { laid: finish(routeWithClearLabels(laying, request)) }
    } catch (error) {
      // The connectors then run from card to frame with one bend at most.
      console.warn('The layout engine could not route the connectors to the frame:', error)
      return { laid: new Map() as LaidLines }
    }
  }
  const lay = async () => {
    const answer = await routeInBackground('frame', { request })
    return answer && finish(answer)
  }
  return { lay }
})
/** The routes of the frame's connections the worker laid last, by their key. */
const frameLaidInBackground = shallowRef<LaidLines>(new Map())
/** The routes of the frame's connections, by their key: laid here, else as the worker laid them last (`boundaryLinks` takes one only where it still joins its card and the frame). */
const frameRoutes = computed((): LaidLines => frameLineWork.value?.laid ?? (frameLineWork.value ? frameLaidInBackground.value : new Map()))
/** The frame's connections are being laid anew in the worker. */
const layingFrameLines = ref(false)

const boundaryLinks = computed(() => {
  const frame = boundary.value
  if (!frame || !framed.value) return []
  const outside = new Map(outsideCards.value.map((card) => [card.id, card]))
  return frameLinks.value.flatMap((link) => {
    const card = outside.get(link.other)
    if (!card || overlaps(card, frame)) return []
    const [from, to] = link.inwards ? [card, frame] : [frame, card]
    const drawn = frameRoutes.value.get(link.key)
    let points: readonly Point[] = elbow(from, to)
    let line = routePath(points)
    if (drawn && joins(drawn.route, from, to)) {
      points = drawn.route
      line = routePath(points)
      if (drawn.labelAt && link.label) {
        const size = labelSize(link.label)
        line = { ...line, labelX: drawn.labelAt.x + size.width / 2, labelY: drawn.labelAt.y + size.height / 2 }
      }
    }
    // The card and the way round, and the points it runs through, for the layout in XMI (#42).
    return [{ key: link.key, ...line, label: link.label, says: link.says, other: link.other, inwards: link.inwards, points }]
  })
})

/**
 * The connections around the frame, with the frame as one card: its own, and those of cards
 * inside with cards outside, which run to the frame at this level. For "Arrange" and for a card
 * dropped outside the frame.
 */
function aroundTheFrame() {
  if (!framed.value) return []
  const { isInside } = framed.value
  const end = (id: string) => (isInside(id) ? FRAME_CARD : id)
  const around = links.value
    .filter((link) => !(isInside(link.from) && isInside(link.to)))
    .map((link) => ({ from: end(link.from), to: end(link.to), label: link.label ? labelSize(link.label) : undefined }))
  for (const link of frameLinks.value) {
    around.push({
      from: link.inwards ? link.other : FRAME_CARD,
      to: link.inwards ? FRAME_CARD : link.other,
      label: link.label ? labelSize(link.label) : undefined,
    })
  }
  return around.filter((link) => link.from !== link.to)
}

// Dropping a card: it lands on the free place nearest to where it is let go, on a grid, keeping
// its gap to the other cards. The layout engine finds that place; while the card is dragged a
// preview shows it. Without the engine (not loaded yet) the model still refuses a bad place.
const SNAP_GRID = 20
const engine = useLayoutEngine()
/** The card being dragged and the place it would land on now. */
const drag = ref<{ id: string; place: Point }>()
provide(CANVAS_DRAG, drag)

// Lining up: a dragged card moves on the grid (Vue Flow snaps it), so it comes to lie exactly in
// the column or row of another card without aiming. A guide through the cards shows when it does.
// Equal distances are marked the same way: the gaps beside the card that are as wide as the next
// gap along its row or column.
// Several cards dragged together show them as well, each card of the group against the cards
// that stay.
/** The cards dragged together, where the hand has them now; one card alone is `drag`. */
const groupDrag = ref<{ id: string; place: Point }[]>()
const hints = computed(() => {
  const sizes = sizeHints()
  if (sizes) return { guides: [], gaps: [], sizes }
  const moving = drag.value ? [drag.value] : (groupDrag.value ?? [])
  if (moving.length === 0) return { guides: [], gaps: [], sizes: [] }
  const ids = new Set(moving.map((card) => card.id))
  const others = Object.entries(view.value.positions)
    .filter(([id]) => !ids.has(id))
    .map(([id, place]) => ({ ...place, ...cardSize(view.value, id) }))
  // The same line found for two cards of the group is drawn once.
  const once = (lines: Guide[]) => [
    ...new Map(lines.map((line) => [`${line.upright} ${line.at} ${line.from} ${line.to}`, line])).values(),
  ]
  const cards = moving.map((card) => ({ ...card.place, ...cardSize(view.value, card.id) }))
  return {
    guides: once(cards.flatMap((card) => guidesFor(card, others))),
    gaps: once(cards.flatMap((card) => gapsFor(card, others))),
    sizes: [],
  }
})

// Resizing (J68): while a card is resized, a size that is the same as that of a card nearby is
// marked across both, as a gap is while dragging. Only a size being changed counts: one that
// has changed since the card was taken hold of.
const resize = ref<{ id: string; box: Point & Size; width: boolean; height: boolean }>()
function resizingCard(objectId: string, box: (Point & Size) | undefined) {
  if (!box) {
    resize.value = undefined
    return
  }
  const was = cardSize(view.value, objectId)
  const before = resize.value?.id === objectId ? resize.value : undefined
  resize.value = {
    id: objectId,
    box: { x: box.x, y: box.y, width: box.width, height: box.height },
    width: (before?.width ?? false) || box.width !== was.width,
    height: (before?.height ?? false) || box.height !== was.height,
  }
}
function sizeHints(): Guide[] | undefined {
  const now = resize.value
  if (!now) return undefined
  const notes = new Set(workspace.value.model.objects.filter((o) => o.shape === 'stickyNote').map((o) => o.id))
  if (notes.has(now.id)) return []
  const others = Object.entries(view.value.positions)
    .filter(([id]) => id !== now.id && !notes.has(id))
    .map(([id, place]) => ({ ...place, ...cardSize(view.value, id) }))
  return sizesFor(now.box, others, now)
}
/** How long the end marks of a gap are, across it. */
const GAP_MARK = 12
/** How far a guide reaches past the outermost cards, so it reads as a line and not as an edge. */
const GUIDE_OVERSHOOT = 24

/**
 * Whether the frame keeps the gap to every card outside it with a card of its own at a place:
 * the frame reaches further than its cards (`FRAME`), so a card inside can be clear of a card
 * outside while the frame around it is not.
 */
function frameStaysClear(objectId: string, place: Point, size?: Size): boolean {
  if (!framed.value) return true
  const { isInside, sizes } = framed.value
  const all = Object.entries(view.value.positions).map(([id, p]) => ({
    id,
    ...(id === objectId ? place : p),
    ...(id === objectId && size ? size : cardSize(view.value, id)),
  }))
  // A card not here yet is a new part (`placeSeen`).
  const fresh = Object.hasOwn(view.value.positions, objectId) ? [] : [{ id: objectId, ...place, ...(size ?? CARD) }]
  // The ports on the frame stand on it, not in it (J109).
  const own = [...all.filter((card) => sizes(card.id) && !onFrame.value.has(card.id)), ...fresh]
  if (own.length === 0) return true
  const left = Math.min(...own.map((card) => card.x)) - FRAME.side
  const top = Math.min(...own.map((card) => card.y)) - FRAME.top
  const right = Math.max(...own.map((card) => card.x + card.width)) + FRAME.side
  const bottom = Math.max(...own.map((card) => card.y + card.height)) + FRAME.bottom
  return all
    .filter((card) => !isInside(card.id) && !isAttached(card.id))
    .every(
      (card) =>
        card.x >= right + CARD_GAP ||
        card.x + card.width + CARD_GAP <= left ||
        card.y >= bottom + CARD_GAP ||
        card.y + card.height + CARD_GAP <= top,
    )
}

/**
 * Where a dragged card lands: `nearTo` what the engine finds best, unless a frame would then run
 * over a card outside it: the frame of the opened box, or of a group (a card of the group moved
 * out, or a card outside moved in). Then the nearest place where neither the card nor a frame is
 * in the way of another card; with none near, the card stays where it is. `alone`: the card is
 * dragged by itself; cards dragged together are checked against the groups' frames together
 * (`onNodeDragStop`), where they all land.
 */
function landingPlace(objectId: string, wanted: Point, alone = true): Point {
  const place = bestPlace(objectId, wanted)
  const inside = framed.value?.isInside(objectId) ?? false
  const clear = (at: Point) =>
    (!inside || frameStaysClear(objectId, at)) &&
    (!alone || groupFramesStayClear(view.value, { [objectId]: at }, noteIds.value)) &&
    (!alone || enclosingStaysClear(workspace.value, viewId.value, { [objectId]: at }))
  if (clear(place)) return place
  const fits = (at: Point) => fitsOnView(workspace.value, viewId.value, objectId, at) && clear(at)
  return nearestPlace(wanted, SNAP_GRID, fits) ?? { ...view.value.positions[objectId]! }
}

function bestPlace(objectId: string, wanted: Point): Point {
  const fallback = { x: Math.round(wanted.x), y: Math.round(wanted.y) }
  if (!engine.value) return fallback
  // Notes stuck on cards are in nobody's way (J69).
  const cards = Object.entries(view.value.positions)
    .filter(([id]) => id === objectId || !isAttached(id))
    .map(([id, p]) => ({ id, ...p, ...cardSize(view.value, id) }))
  // A card outside the frame lands among the other cards outside and the frame, one card; one
  // outside the boundary around (J96) among the others and that boundary, one card.
  const frame = boundary.value
  const outside = framed.value && frame && !framed.value.isInside(objectId)
  const around = enclosure.value
  if (outside && around && !around.members.has(objectId)) {
    const held = (id: string) => framed.value!.isInside(id) || around.members.has(id)
    try {
      const { x, y } = engine.value.snap({
        cards: [...cards.filter((card) => !held(card.id)), { id: ENCLOSURE_CARD, x: around.x, y: around.y, width: around.width, height: around.height }],
        connections: aroundTheFrame()
          .map((link) => ({ ...link, from: link.from === FRAME_CARD || held(link.from) ? ENCLOSURE_CARD : link.from, to: link.to === FRAME_CARD || held(link.to) ? ENCLOSURE_CARD : link.to }))
          .filter((link) => link.from !== link.to),
        moving: objectId,
        wanted,
        cellSize: SNAP_GRID,
      })
      return { x, y }
    } catch (error) {
      console.warn('The layout engine could not place the card:', error)
      return fallback
    }
  }
  try {
    const { x, y } = engine.value.snap({
      cards: outside
        ? [
            ...cards.filter((card) => !framed.value!.isInside(card.id)),
            { id: FRAME_CARD, x: frame.x, y: frame.y, width: frame.width, height: frame.height },
          ]
        : cards,
      connections: outside
        ? aroundTheFrame()
        : links.value.map((link) => ({
            from: link.from,
            to: link.to,
            // A label gets room between its two cards.
            label: link.label ? labelSize(link.label) : undefined,
          })),
      moving: objectId,
      wanted,
      cellSize: SNAP_GRID,
    })
    return { x, y }
  } catch (error) {
    console.warn('The layout engine could not place the card:', error)
    return fallback
  }
}

/** The free place on the grid nearest to a wanted one, for a card that is not on the diagram yet. */
function freePlaceNear(wanted: Point, size: Size = CARD, alsoTaken: readonly Box[] = []): Point {
  const NEW = '\u0000new'
  const onGrid = { x: Math.round(wanted.x / SNAP_GRID) * SNAP_GRID, y: Math.round(wanted.y / SNAP_GRID) * SNAP_GRID }
  if (!engine.value) return onGrid
  try {
    const { x, y } = engine.value.snap({
      cards: [
        ...Object.entries(view.value.positions)
          .filter(([id]) => !isAttached(id))
          .map(([id, p]) => ({ id, ...p, ...cardSize(view.value, id) })),
        ...alsoTaken.map((box, index) => ({ id: `\u0000taken${index}`, ...box })),
        { id: NEW, ...onGrid, ...size },
      ],
      connections: [],
      moving: NEW,
      wanted: onGrid,
      cellSize: SNAP_GRID,
    })
    return { x, y }
  } catch (error) {
    // The model then puts the card at its usual free place if this one is taken.
    console.warn('The layout engine could not place the new card:', error)
    return onGrid
  }
}

/** The card a dragged sticky note is over: let go, the note sticks on it. */
const noteOver = ref<string>()
provide(CANVAS_NOTE_TARGET, noteOver)

const isNoteCard = (id: string) => isStickyNote(workspace.value.model.objects.find((object) => object.id === id))
/** The sticky notes of the workspace: they make no frame of a group larger (J69). */
const noteIds = computed(() => stickyNotes(workspace.value))
const onTheGrid = (at: Point): Point => ({ x: Math.round(at.x / SNAP_GRID) * SNAP_GRID, y: Math.round(at.y / SNAP_GRID) * SNAP_GRID })

/**
 * A sticky note stuck on a card, a port stuck on its box or on the frame of the opened box (J109):
 * it may lie over anything and is in nobody's way.
 */
function isAttached(id: string): boolean {
  return view.value.attached?.[id] !== undefined || onFrame.value.has(id)
}

/** The card a sticky note at a place would be stuck on, were it let go there. */
function cardUnderNote(noteId: string, at: Point): string | undefined {
  const cards = Object.entries(view.value.positions)
    .filter(([id]) => id !== noteId)
    .map(([id, p]) => ({ id, ...p, ...cardSize(view.value, id), note: isNoteCard(id) }))
  return noteTarget({ ...at, ...cardSize(view.value, noteId) }, cards)
}

/**
 * The notes stuck on dragged cards come along while the hand moves, the same way; the model
 * puts them where they land (`moveObject`). A note dragged itself is not taken along.
 */
function notesAlong(moved: readonly { id: string; position: Point }[]) {
  const dragged = new Set(moved.map((card) => card.id))
  const along = new Map<string, Point>()
  for (const card of moved) {
    const from = view.value.positions[card.id]
    if (!from) continue
    for (const note of notesOn(view.value, card.id)) {
      const at = view.value.positions[note]
      if (at && !dragged.has(note)) along.set(note, { x: at.x + card.position.x - from.x, y: at.y + card.position.y - from.y })
    }
  }
  // A new list, where only the notes are new: Vue Flow takes a list, not a change inside one.
  if (along.size > 0) nodes.value = nodes.value.map((node) => (along.has(node.id) ? { ...node, position: along.get(node.id)! } : node))
}

function onNodeDrag({ node, nodes: moved }: NodeDragEvent) {
  // A lifeline's head (J107) goes to a column when it is let go: no place on the grid to show.
  if ((interactionView.value || timingView.value) && !isNoteCard(node.id)) return
  notesAlong(moved)
  noteOver.value = moved.length === 1 && isNoteCard(node.id) ? cardUnderNote(node.id, node.position) : undefined
  // The preview is for one card; several dragged together each land on their own, and only
  // show where they are in line.
  if (moved.length !== 1) {
    drag.value = undefined
    groupDrag.value = moved.map((card) => ({ id: card.id, place: { ...card.position } }))
    return
  }
  groupDrag.value = undefined
  // A note stuck on a card, or let go on one, stays right where it is let go: on anything.
  const sticks = isAttached(node.id) || noteOver.value !== undefined
  const place = sticks ? onTheGrid(node.position) : landingPlace(node.id, node.position)
  // The same place as before changes nothing: the connectors need no new routes.
  const before = drag.value
  if (before?.id !== node.id || before.place.x !== place.x || before.place.y !== place.y) {
    drag.value = { id: node.id, place }
  }
}

function onNodeDragStop({ nodes: moved }: NodeDragEvent) {
  drag.value = undefined
  groupDrag.value = undefined
  noteOver.value = undefined
  const [only] = moved
  // A lifeline's head (J107): its column changes, or it goes back.
  if (interactionView.value && only && !isNoteCard(only.id)) {
    if (moved.length === 1) dropLifeline(only.id, only.position.x)
    rebuildNodes()
    return
  }
  // A lifeline's card on a timing diagram (J115): its band changes place, or it goes back.
  if (timingView.value && only && !isNoteCard(only.id)) {
    if (moved.length === 1) dropBand(only.id, only.position.y)
    rebuildNodes()
    return
  }
  // A sticky note let go over a card sticks on it, right there (J69). One that is stuck stays
  // stuck wherever it is moved: its pin takes it off.
  if (moved.length === 1 && only && isNoteCard(only.id)) {
    const on = cardUnderNote(only.id, only.position)
    if (on !== undefined && on !== view.value.attached?.[only.id]) {
      dispatch({ type: 'noteAttached', view: viewId.value, note: only.id, object: on, to: onTheGrid(only.position) })
      rebuildNodes()
      return
    }
  }
  // One drag is one change, however many cards went along.
  const moves = moved.map((node) => ({
    object: node.id,
    to: isAttached(node.id) ? onTheGrid(node.position) : landingPlace(node.id, node.position, moved.length === 1),
  }))
  // Several cards: where they all land, a group's frame must not run over a card outside it.
  // Then none of them moves, and a card says why.
  const landed = Object.fromEntries(moves.map((move) => [move.object, move.to]))
  if (moves.length > 1 && !(groupFramesStayClear(view.value, landed, noteIds.value) && enclosingStaysClear(workspace.value, viewId.value, landed))) {
    showError('A frame would run over a card that is not in it there, so the cards stay where they were.')
  } else {
    dispatch({ type: 'objectsMoved', view: viewId.value, moves })
  }
  // Also when nothing moved in the model (a refused place): the card goes back to where it is.
  rebuildNodes()
}

/**
 * Shift and an arrow key on a card (J174): it moves a step of the grid, and the cards selected with
 * it too, as a drag of it would; one press is one change, kept and undone as a drag's.
 */
function moveByKey(id: string, by: Point) {
  if (frozen.value || comments.placing.value) return
  const card = nodes.value.find((node) => node.id === id)
  if (!card || card.draggable === false) return
  const going = card.selected ? nodes.value.filter((node) => node.selected && node.draggable !== false) : [card]
  onNodeDragStop({ nodes: going.map((node) => ({ ...node, position: { x: node.position.x + by.x, y: node.position.y + by.y } })) } as unknown as NodeDragEvent)
}

/** What a card shows of its object, to measure it by. */
function textOf(objectId: string): CardText | undefined {
  const object = workspace.value.model.objects.find((o) => o.id === objectId)
  if (!object) return undefined
  const { name, kind, description, technology, external, shape, columns, uml } = object
  return { name, kind, description, technology, external, shape, columns, uml, icons: object.icons?.length ?? 0 }
}

// Resizing (J68): a corner or side of the selected card was pulled. The sides that moved land on
// the grid, the others stay; a card that would then reach into another one, or take its frame
// over one outside, keeps its size and says so.
function resizeCardTo(objectId: string, box: Point & Size) {
  const at = view.value.positions[objectId]
  if (!at) return
  const was = { ...at, ...cardSize(view.value, objectId) }
  const onGrid = (value: number) => Math.round(value / SNAP_GRID) * SNAP_GRID
  const moved = (a: number, b: number) => Math.abs(a - b) > 0.5
  let left = moved(box.x, was.x) ? onGrid(box.x) : was.x
  let top = moved(box.y, was.y) ? onGrid(box.y) : was.y
  let right = moved(box.x + box.width, was.x + was.width) ? onGrid(box.x + box.width) : was.x + was.width
  let bottom = moved(box.y + box.height, was.y + was.height) ? onGrid(box.y + box.height) : was.y + was.height
  // Never smaller than its text: a side pulled in goes back out a step of the grid at a time,
  // the height first, until all of the text shows. A card already too small for it may grow.
  const text = textOf(objectId)
  for (let step = 0; text && step < 100; step++) {
    const lower = bottom - top < was.height
    const narrower = right - left < was.width
    if (!(lower || narrower) || cardFits(text, { width: right - left, height: bottom - top })) break
    if (lower && moved(box.y, was.y)) top -= SNAP_GRID
    else if (lower) bottom += SNAP_GRID
    else if (moved(box.x, was.x)) left -= SNAP_GRID
    else right += SNAP_GRID
  }
  const size = { width: right - left, height: bottom - top }
  const to = { x: left, y: top }
  const same = to.x === was.x && to.y === was.y && size.width === was.width && size.height === was.height
  if (!same) {
    const changed = { [objectId]: { ...to, ...size } }
    if (frameStaysClear(objectId, to, size) && groupFramesStayClear(view.value, changed, noteIds.value) && enclosingStaysClear(workspace.value, viewId.value, changed)) {
      dispatch({ type: 'cardResized', view: viewId.value, object: objectId, size, ...((to.x !== was.x || to.y !== was.y) && { to }) })
    }
    const now = { ...view.value.positions[objectId]!, ...cardSize(view.value, objectId) }
    if (!frozen.value && (now.width !== size.width || now.height !== size.height)) {
      const name = workspace.value.model.objects.find((o) => o.id === objectId)?.name ?? objectId
      showError(`"${name}" would reach into another card at that size, so it keeps its size.`)
    }
  }
  // Also when nothing changed in the model: the card goes back to its size. After Vue Flow's own
  // last change of the resize, which comes after this one.
  void nextTick(rebuildNodes)
}

// Arrange: the layout engine lays the whole view out as TALA does (the best of its three seeds)
// and the cards move there in one change, which one undo takes back. A card with many
// connections may come back larger: TALA gives them room on its sides.
// The engine needs a moment, so it works in the background and the press shows at once
// (docs/agents/design.md): the button spins and the cards shuffle on the spot ("thinking"), then
// they glide to their new places ("gliding").
// With two or more cards selected only those are arranged, by the connections among them. They
// stay where they are as a group, and move aside as one when a card that stays is in the way.
const arrangeSome = computed(() => selected.value.length > 1)
// A sequence diagram lays itself out (J97).
const canArrange = computed(() => engine.value !== undefined && Object.keys(view.value.positions).length > 1 && !sequenceStyle.value && !interactionView.value && !timingView.value)
const arranging = ref<'thinking' | 'gliding'>()
// Why a press changed nothing ("Arrange" found no layout, a connection is not drawn here) is said
// on an error card (composables/useErrors.ts). The cards are about the diagram as it was: they
// go with the next change.
watch([workspace, viewId], clearErrors)
/** The shuffle is shown at least this long, in ms: shorter, it would only flicker. */
const THINKING_AT_LEAST = 300
/** How long the cards take to their new places, in ms: the glide in main.css with its delays. */
const GLIDE = 750
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Room around the frame's cards that its own connectors may take, in px. */
const FRAME_SLACK = 20
/** How far a card stands off the frame it was arranged around, beyond that room: space for a connector's label. */
const NEIGHBOUR_GAP = 60
/** Room beside a label at either end, between a card and the frame: a label clear of both. */
const LABEL_ROOM = 12

/**
 * The cards outside the frame laid out around it, the frame being one card of its own around the
 * cards inside, which are already arranged and move along with it. Every card, inside and
 * outside; `undefined` when the engine finds no layout (the cards outside then stay).
 */
async function arrangeAroundFrame(inside: readonly (Box & { id: string })[], outside: (Box & { id: string })[], shortPaths: boolean) {
  // The frame is drawn around the lines and labels between its cards too, and a long label
  // reaches past them: the block is as large as the frame will be drawn.
  const drawn = [...inside, ...linesInsideAt(inside)]
  const box =
    inside.length > 0
      ? {
          x: Math.min(...drawn.map((card) => card.x)) - BOUNDARY_ROOM.side - FRAME_SLACK,
          y: Math.min(...drawn.map((card) => card.y)) - BOUNDARY_ROOM.top - FRAME_SLACK,
          right: Math.max(...drawn.map((card) => card.x + card.width)) + BOUNDARY_ROOM.side + FRAME_SLACK,
          bottom: Math.max(...drawn.map((card) => card.y + card.height)) + BOUNDARY_ROOM.bottom + FRAME_SLACK,
        }
      : boundary.value && {
          x: boundary.value.x - FRAME_SLACK,
          y: boundary.value.y - FRAME_SLACK,
          right: boundary.value.x + boundary.value.width + FRAME_SLACK,
          bottom: boundary.value.y + boundary.value.height + FRAME_SLACK,
        }
  if (!box) return undefined
  const frame = { id: FRAME_CARD, x: box.x, y: box.y, width: box.right - box.x, height: box.bottom - box.y }
  try {
    const laid = new Set([...outside.map((card) => card.id), FRAME_CARD])
    const answer = await arrangeInBackground({ cards: [...outside, frame], connections: aroundTheFrame().filter((link) => laid.has(link.from) && laid.has(link.to)), shortPaths })
    const placed = answer.cards.find((card) => card.id === FRAME_CARD)
    if (!placed) return undefined
    const by = { x: placed.x - frame.x, y: placed.y - frame.y }
    const around = answer.cards.filter((card) => card.id !== FRAME_CARD)
    // A frame that holds nothing has no cards to take along: it is drawn where its first card
    // will stand, wherever the engine put it. So its neighbours come to it instead, in whole
    // steps of the grid.
    if (inside.length === 0) {
      const back = { x: Math.round(by.x / SNAP_GRID) * SNAP_GRID, y: Math.round(by.y / SNAP_GRID) * SNAP_GRID }
      return around.map((card) => ({ ...card, x: card.x - back.x, y: card.y - back.y }))
    }
    const moved = inside.map((card) => ({ ...card, x: card.x + by.x, y: card.y + by.y }))
    // The engine laid the frame out as one card: it cannot know where in the frame the card of
    // a neighbour stands. So each neighbour goes to the side nearest to the cards it connects
    // to, level with them, and its connectors are short.
    // A card beside the frame keeps the room the longest label of its lines into the frame takes
    // between them, beyond what the frame keeps around its cards (J42).
    const toFrame = aroundTheFrame()
    const offFrame = (card: { id: string }, side: Side) => {
      const along = side === 'left' || side === 'right' ? 'width' : 'height'
      const room = toFrame
        .filter((link) => (link.from === card.id && link.to === FRAME_CARD) || (link.to === card.id && link.from === FRAME_CARD))
        .map((link) => (link.label ? link.label[along] + 2 * LABEL_ROOM - FRAME_SLACK : 0))
      return Math.max(NEIGHBOUR_GAP, ...room)
    }
    const beside = besideTheirCards({ ...frame, x: placed.x, y: placed.y }, moved, around, links.value, NEIGHBOUR_GAP, SNAP_GRID, offFrame)
    return [...moved, ...(beside ?? around)]
  } catch (error) {
    console.warn('The layout engine could not lay out the cards around the frame:', error)
    return undefined
  }
}

/**
 * The cards outside the frame laid out around it, with the boundary of the box around (J96) kept
 * whole: first the frame among the cards that boundary holds, then that boundary, one card of its
 * own, among the rest. Without such a boundary as `arrangeAroundFrame`.
 */
async function arrangeAroundEnclosure(inside: readonly (Box & { id: string })[], outside: (Box & { id: string })[], shortPaths: boolean) {
  const around = enclosure.value
  if (!around) return arrangeAroundFrame(inside, outside, shortPaths)
  const siblings = outside.filter((card) => around.members.has(card.id))
  const others = outside.filter((card) => !around.members.has(card.id))
  const first = siblings.length > 0 ? await arrangeAroundFrame(inside, siblings, shortPaths) : [...inside]
  if (!first || others.length === 0) return first
  // The block: the frame as it will be drawn, its lines and labels too, and the cards held, with
  // the boundary's room around them, up to the grid.
  const ids = new Set(inside.map((card) => card.id))
  const own = first.filter((card) => ids.has(card.id))
  const frame = own.length > 0 ? frameAround(own, linesInsideAt(own)) : boundary.value
  if (!frame) return undefined
  const boxes = [frame, ...first.filter((card) => !ids.has(card.id))]
  const up = (value: number) => Math.ceil(value / SNAP_GRID) * SNAP_GRID
  const x = Math.min(...boxes.map((b) => b.x)) - up(ENCLOSING_FRAME.side) - FRAME_SLACK
  const y = Math.min(...boxes.map((b) => b.y)) - up(ENCLOSING_FRAME.top) - FRAME_SLACK
  const right = Math.max(...boxes.map((b) => b.x + b.width)) + up(ENCLOSING_FRAME.side) + FRAME_SLACK
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + up(ENCLOSING_FRAME.bottom) + FRAME_SLACK
  const block = { id: ENCLOSURE_CARD, x, y, width: right - x, height: bottom - y }
  const held = (id: string) => id === FRAME_CARD || around.members.has(id)
  const laid = new Set([...others.map((card) => card.id), ENCLOSURE_CARD])
  const connections = aroundTheFrame()
    .map((link) => ({ ...link, from: held(link.from) ? ENCLOSURE_CARD : link.from, to: held(link.to) ? ENCLOSURE_CARD : link.to }))
    .filter((link) => link.from !== link.to && laid.has(link.from) && laid.has(link.to))
  try {
    const answer = await arrangeInBackground({ cards: [...others, block], connections, shortPaths })
    const placed = answer.cards.find((card) => card.id === ENCLOSURE_CARD)
    if (!placed) return undefined
    // The block's cards on the grid with it.
    const by = { x: Math.round((placed.x - block.x) / SNAP_GRID) * SNAP_GRID, y: Math.round((placed.y - block.y) / SNAP_GRID) * SNAP_GRID }
    return [...first.map((card) => ({ ...card, x: card.x + by.x, y: card.y + by.y })), ...answer.cards.filter((card) => card.id !== ENCLOSURE_CARD)]
  } catch (error) {
    console.warn('The layout engine could not lay out the cards around the boundary:', error)
    return undefined
  }
}

/** The lines and labels between the frame's cards, routed for the places the cards are arranged to. */
function linesInsideAt(cards: readonly (Box & { id: string })[]): Box[] {
  if (!engine.value || cards.length < 2) return []
  const ids = new Set(cards.map((card) => card.id))
  const among = links.value.filter((link) => ids.has(link.from) && ids.has(link.to))
  if (among.length === 0) return []
  try {
    const answer = routeWithClearLabels(engine.value, {
      cards: [...cards],
      connections: among.map((link) => ({ from: link.from, to: link.to, label: link.label ? labelSize(link.label) : undefined })),
    })
    const routed = new Map(among.map((link, i) => [link.id, { route: answer.routes[i] ?? [], labelAt: answer.labels[i] ?? undefined }]))
    return linesInside((id) => ids.has(id), (link) => routed.get(link.id))
  } catch (error) {
    console.warn('The layout engine could not route the connectors inside the frame:', error)
    return []
  }
}

/** The room a frame's block takes around its cards when it is arranged: the frame's own, up to the grid, so its cards stay on it. */
const GROUP_BLOCK = {
  side: Math.ceil(GROUP_FRAME.side / SNAP_GRID) * SNAP_GRID,
  top: Math.ceil(GROUP_FRAME.top / SNAP_GRID) * SNAP_GRID,
  bottom: Math.ceil(GROUP_FRAME.bottom / SNAP_GRID) * SNAP_GRID,
}

/**
 * Arrange cards, the frames around some of them (groups) kept whole: the cards of each frame are
 * laid out among themselves first, then every frame is one card among the others, as large as
 * its cards with the frame around them, and its cards move with it. A frame inside a frame (J79)
 * is such a card inside the one around it, laid out first. A frame of which only some cards are
 * arranged is no block: those cards are arranged as any other.
 */
async function arrangeWithGroups(
  cards: (Box & { id: string })[],
  connections: { from: string; to: string; label?: Size }[],
  shortPaths: boolean,
): Promise<(Box & { id: string })[]> {
  const asked = new Set(cards.map((card) => card.id))
  const groups = view.value.groups ?? []
  const whole = groups.filter((group) => {
    const all = cardsWithin(groups, group.id)
    return all.length > 0 && all.every((id) => asked.has(id))
  })
  if (whole.length === 0) return (await arrangeInBackground({ cards, connections, shortPaths })).cards
  const isWhole = new Set(whole.map((group) => group.id))
  const blockId = (group: ViewGroup) => `\u0000group ${group.id}`
  // The block the lanes of an activity stand in, side by side (J106).
  const LANES_ID = '\u0000lanes'

  /**
   * Cards and frames laid out side by side, each frame a block that brings its cards along: the
   * cards where they land, and what was laid out (the cards and the frames' blocks).
   */
  async function lay(own: (Box & { id: string })[], frames: ViewGroup[]): Promise<{ cards: (Box & { id: string })[]; items: Box[] }> {
    const framed = await Promise.all(frames.map(block))
    // The partitions of a UML activity (J106): each lane was laid out on its own, as any frame;
    // the lanes then stand side by side in their order, as one block (lanes.ts).
    const isLane = frames.map((frame) => frame.style === 'umlPartition')
    const lanes = framed.filter((_, at) => isLane[at])
    const packing = lanes.length > 1
    const blocks = packing ? [...framed.filter((_, at) => !isLane[at]), laneBlock(lanes)] : framed
    const holder = new Map<string, string>()
    frames.forEach((frame, at) => cardsWithin(groups, frame.id).forEach((id) => holder.set(id, packing && isLane[at] ? LANES_ID : blockId(frame))))
    const here = new Set([...own.map((card) => card.id), ...holder.keys()])
    const end = (id: string) => holder.get(id) ?? id
    const between = connections
      .filter((link) => here.has(link.from) && here.has(link.to))
      .map((link) => ({ ...link, from: end(link.from), to: end(link.to) }))
      .filter((link) => link.from !== link.to)
    const items = [...own, ...blocks.map((b) => b.box)]
    const placed = items.length > 1 ? (await arrangeInBackground({ cards: items, connections: between, shortPaths })).cards : items
    const inside = new Map(blocks.map((b) => [b.box.id, b.inside]))
    return {
      cards: placed.flatMap((item) => inside.get(item.id)?.map((card) => ({ ...card, x: item.x + card.x, y: item.y + card.y })) ?? [item]),
      items: placed,
    }
  }

  /** A frame as one block: its cards and the frames in it laid out, the frame's room around them. */
  async function block(group: ViewGroup): Promise<{ box: Box & { id: string }; inside: (Box & { id: string })[] }> {
    const { cards: laid, items } = await lay(
      cards.filter((card) => group.members.includes(card.id)),
      whole.filter((g) => g.parent === group.id),
    )
    const x = Math.min(...items.map((item) => item.x)) - GROUP_BLOCK.side
    const y = Math.min(...items.map((item) => item.y)) - GROUP_BLOCK.top
    const right = Math.max(...items.map((item) => item.x + item.width)) + GROUP_BLOCK.side
    const bottom = Math.max(...items.map((item) => item.y + item.height)) + GROUP_BLOCK.bottom
    return {
      box: { id: blockId(group), x, y, width: right - x, height: bottom - y },
      // Where each card stands in its block.
      inside: laid.map((card) => ({ ...card, x: card.x - x, y: card.y - y })),
    }
  }

  /** Lanes laid out each on its own, next to each other: one block, its cards where their lanes put them. */
  function laneBlock(lanes: { box: Box & { id: string }; inside: (Box & { id: string })[] }[]): { box: Box & { id: string }; inside: (Box & { id: string })[] } {
    const packed = packLanes(lanes.map((lane) => lane.box), 0)
    return {
      box: { id: LANES_ID, x: 0, y: 0, width: Math.max(...packed.map((lane) => lane.x + lane.width)), height: Math.max(...packed.map((lane) => lane.height)) },
      inside: lanes.flatMap((lane, at) => lane.inside.map((card) => ({ ...card, x: card.x + packed[at]!.x, y: card.y + packed[at]!.y }))),
    }
  }

  // A card of a frame that is not whole is arranged as any other.
  const loose = cards.filter((card) => !whole.some((group) => group.members.includes(card.id)))
  const outermost = whole.filter((group) => group.parent === undefined || !isWhole.has(group.parent))
  return (await lay(loose, outermost)).cards
}

/** `shortPaths`: short lines before TALA's levels and rows (J131); without it, the tick in the menu "More". */
/** How far the ports on a card's border reach out of it on each side (J109): a container is sized around them too. */
function reachOfPorts(id: string): Reach {
  const at = view.value.positions[id]
  const reach = { left: 0, top: 0, right: 0, bottom: 0 }
  if (at === undefined) return reach
  const size = cardSize(view.value, id)
  for (const [port, on] of Object.entries(view.value.attached ?? {})) {
    const p = on === id ? view.value.positions[port] : undefined
    if (p === undefined) continue
    const own = cardSize(view.value, port)
    reach.left = Math.max(reach.left, at.x - p.x)
    reach.top = Math.max(reach.top, at.y - p.y)
    reach.right = Math.max(reach.right, p.x + own.width - at.x - size.width)
    reach.bottom = Math.max(reach.bottom, p.y + own.height - at.y - size.height)
  }
  return reach
}

async function arrange(signal?: AbortSignal, boxIds?: string[], shortPaths = shortLines.value) {
  if (frozen.value && !signal) return
  if (boxIds && boxIds.length < 2) throw new Error('Choose at least two boxes to arrange a selection.')
  if (!canArrange.value || arranging.value) {
    if (signal && sequenceStyle.value) throw new Error('A flow drawn as a sequence lays itself out: set_flow_style collaboration to arrange its cards.')
    if (signal && interactionView.value) throw new Error('A sequence diagram lays itself out: its lifelines stand in their order, its messages in theirs.')
    if (signal && timingView.value) throw new Error('A timing diagram lays itself out: its lifelines are bands in their order, along its time axis.')
    if (signal) throw new Error('Arrange needs a diagram with cards and an idle layout engine.')
    return
  }
  const asked = { workspace: workspace.value, view: viewId.value }
  const every = Object.entries(view.value.positions).map(([id, p]) => ({ id, ...p, ...cardSize(view.value, id) }))
  // Sticky notes (J69) are no part of the layout: the cards are laid out as if they were not
  // there, and the notes are then only made clear of them (`clearOfCards`). A port stuck on its
  // box (J109) goes along with it as a stuck note does.
  const rides = (id: string) => isNoteCard(id) || isAttached(id)
  const all = every.filter((card) => !rides(card.id))
  const notes = every.filter((card) => rides(card.id))
  // On a diagram with a frame, the cards inside it: its neighbours stay around it.
  const own = framed.value ? all.filter((card) => framed.value!.isInside(card.id)) : all
  const selection = boxIds ?? (!signal && arrangeSome.value ? selected.value : undefined)
  const chosen = new Set((selection ?? own.map((card) => card.id)).filter((id) => !rides(id)))
  // A connection of a port is laid out as one of its box.
  const end = (id: string) => (isNoteCard(id) ? id : (view.value.attached?.[id] ?? id))
  arranging.value = 'thinking'
  clearErrors()
  const staying = all.filter((card) => !chosen.has(card.id))
  // People are laid out as every other box is, next to what they use (J126).
  const laying = all.filter((card) => chosen.has(card.id))
  const among = (link: { from: string; to: string }) => chosen.has(end(link.from)) && chosen.has(end(link.to)) && end(link.from) !== end(link.to)
  try {
    const [laid] = await Promise.all([
      // A part inside its owner's card (SysML's interconnection view) is laid out inside it (#103).
      arrangeNested(
        laying,
        links.value
          .filter(among)
          .map((link) => ({
            from: end(link.from),
            to: end(link.to),
            label: link.label ? labelSize(link.label) : undefined,
          })),
        nestedCards(workspace.value, view.value),
        (cards, connections) => arrangeWithGroups(cards, connections, shortPaths),
        reachOfPorts,
      ),
      wait(THINKING_AT_LEAST),
    ])
    const answer = { cards: laid }
    // With a frame, the whole diagram: then the frame, a card of its own, among its neighbours.
    const whole = framed.value && !selection && staying.length > 0
    const around = whole ? await arrangeAroundEnclosure(answer.cards, staying, shortPaths) : undefined
    const cards = around ?? answer.cards
    const by = placeBlock(cards, around ? [] : staying, CARD_GAP, SNAP_GRID)
    if (!by) {
      if (signal) throw new Error('Arrange found no free place for the cards.')
      showError('Arrange found no free place for the selected cards.')
      return
    }
    // The answer is for the diagram as it was when asked.
    if (workspace.value !== asked.workspace || viewId.value !== asked.view) {
      if (signal) throw new Error('The diagram changed while it was arranged. Try again.')
      showError('The diagram changed while it was arranged. Press Arrange again.')
      return
    }
    arranging.value = 'gliding'
    const moved = cards.map((card) => ({ ...card, x: card.x + by.x, y: card.y + by.y }))
    // A note stuck on a card goes the same way, on anything; a loose note is made clear of the
    // cards and the loose notes, nothing else.
    const now = new Map(moved.map((card) => [card.id, card]))
    const along = notes.flatMap((note) => {
      const on = view.value.attached?.[note.id]
      const [to, was] = [on === undefined ? undefined : now.get(on), on === undefined ? undefined : view.value.positions[on]]
      return to && was ? [{ ...note, x: note.x + to.x - was.x, y: note.y + to.y - was.y }] : []
    })
    const loose = notes.filter((note) => !isAttached(note.id))
    const notesNow = [...along, ...clearOfCards([...moved, ...staying], loose, CARD_GAP, SNAP_GRID)].filter((note) => {
      const was = view.value.positions[note.id]!
      return note.x !== was.x || note.y !== was.y
    })
    const event: WorkspaceEvent = {
      type: 'viewArranged',
      view: asked.view,
      cards: [...moved, ...notesNow].map((card) => ({
        object: card.id,
        to: { x: card.x, y: card.y },
        size: { width: card.width, height: card.height },
      })),
    }
    if (signal) {
      signal.throwIfAborted()
      const before = store.workspace.value
      const saved = store.dispatchSaved(event)
      if (store.workspace.value !== before && !(await saved)) throw new Error('Drillgram could not save the arrangement.')
    } else {
      const was = store.workspace.value
      dispatch(event)
      if (store.workspace.value !== was) sayChange(`Arranged ${chosen.size === 1 ? '1 card' : `${chosen.size} cards`}`, history.value.cursor)
      // The engine gives the same answer for the same diagram: a second press moves nothing.
      else sayChange('Already arranged: every card is in place')
    }
    await wait(GLIDE)
  } catch (error) {
    if (signal) throw error
    console.warn('The layout engine could not arrange the diagram:', error)
    showError('Arrange found no layout that keeps the cards apart.')
  } finally {
    arranging.value = undefined
  }
}

// Import: a diagram written as text comes onto the open one as one change. The layout engine lays
// it out on its own first (in the background, as "Arrange"), and the block goes right of the cards
// that are there, on the first free place.
async function bringDiagram(
  diagram: Diagram,
  signal?: AbortSignal,
  given: Readonly<Record<string, Point & Partial<Size>>> = {},
  /** Where the elements inside others go, each on the view inside the one it stands in (SysML's import, J141). */
  inside: Readonly<Record<string, Point & Partial<Size>>> = {},
) {
  // A sequence diagram (J107) goes into the one that is open: its participants are boxes, its messages its own.
  if (diagram.interaction) return bringInteraction(diagram, signal)
  // A file that draws its boxes (a drawing of Excalidraw, a Miro board: J180, J67) comes in as it
  // is drawn: each card where it stands and as large, unless the caller places them itself. The
  // places go with the change; the layout itself is the file's, not the workspace's.
  // Its places are the drawing: where its shapes lie on each other (a text over a box's edge, a
  // box's shadow) they stay so; nothing is spread or moved apart.
  const drawing = diagram.layout !== undefined && Object.keys(given).length === 0 && Object.keys(inside).length === 0
  if (drawing) ({ given, inside } = drawnPlaces(diagram))
  if (diagram.layout) {
    const { layout: _drawn, ...rest } = diagram
    diagram = rest
  }
  const asked = { workspace: workspace.value, view: viewId.value }
  // What comes onto this diagram: the elements that stand inside no other of the file (a
  // flowchart's subgraphs hold the rest, each on the diagram inside its box).
  const onDiagram = diagram.elements.filter((element) => element.inside === undefined)
  // Sticky notes are no part of the layout (J69): they come after it, made clear of the cards.
  const noteElements = onDiagram.filter((element) => element.shape === 'stickyNote')
  // A port stands on its box (J109): where the file has it, else the model puts it on the side its
  // connectors go to (#44), never in a row of cards nor laid out as one.
  const portOnBox = (element: Diagram['elements'][number]) => element.attachedTo !== undefined && isPort(element)
  const cardElements = onDiagram.filter((element) => element.shape !== 'stickyNote' && !(portOnBox(element) && given[element.id] === undefined))
  const inFile = new Set(cardElements.map((element) => element.id))
  const boxOfPort = new Map(onDiagram.flatMap((element) => (portOnBox(element) && !inFile.has(element.id) ? [[element.id, element.attachedTo!] as const] : [])))
  // Where the file had them (XMI's layout, J114), spread as far as the cards need; those it has no
  // place for in a row under them. The layout engine arranges a file with no layout.
  const sized = await sizedByFile(cardElements, given)
  signal?.throwIfAborted()
  // A note the file places (a drawing's, J180) goes where it is, with the cards; it is no reason to
  // spread them. Nor is what is kept as drawn (J181): an underline lies under its text, as drawn.
  // Nor is anything of a drawing.
  const placedNotes = noteElements.filter((element) => given[element.id] !== undefined)
  const placed = laidOut(
    [...cardElements, ...placedNotes].map((element) => element.id),
    sized.places,
    new Set([...cardElements, ...placedNotes].flatMap((element) => (drawing || element.attachedTo !== undefined || element.shape === 'stickyNote' || element.svg !== undefined ? [element.id] : []))),
  )
  let laid = placed ?? cardElements.map((element, i) => ({
    id: element.id,
    x: (i % 4) * (CARD.width + 100),
    y: Math.floor(i / 4) * (CARD.height + 60),
    ...CARD,
  }))
  if (!placed && laid.length > 1 && engine.value) {
    try {
      const answer = await arrangeInBackground({
        cards: laid,
        // The lines as the diagram will draw them: one level up, one per pair of boxes and way
        // round for what is inside them, with what it says (J15, J81).
        // A line to a port is one to its box.
        connections: importedLines(workspace.value, viewId.value, diagram)
          .map((line) => ({ ...line, from: boxOfPort.get(line.from) ?? line.from, to: boxOfPort.get(line.to) ?? line.to }))
          .filter((line, at, all) => inFile.has(line.from) && inFile.has(line.to) && line.from !== line.to && all.findIndex((one) => one.from === line.from && one.to === line.to) === at)
          .map((line) => ({ from: line.from, to: line.to, label: line.label ? labelSize(line.label) : undefined })),
      })
      laid = answer.cards.map((card) => ({ ...card, ...CARD }))
    } catch (error) {
      // The grid then: the diagram still comes in.
      console.warn('The layout engine could not lay out the imported diagram:', error)
    }
  }
  const staying = Object.entries(view.value.positions).map(([id, p]) => ({ ...p, ...cardSize(view.value, id) }))
  const left = laid.length > 0 ? Math.min(...laid.map((card) => card.x)) : 0
  const top = laid.length > 0 ? Math.min(...laid.map((card) => card.y)) : 0
  const start =
    staying.length === 0
      ? { x: 40, y: 40 }
      : {
          x: Math.max(...staying.map((card) => card.x + card.width)) + 4 * CARD_GAP,
          y: Math.min(...staying.map((card) => card.y)),
        }
  const shifted = laid.map((card) => ({ ...card, x: card.x - left + start.x, y: card.y - top + start.y }))
  const by = placeBlock(shifted, staying, CARD_GAP, SNAP_GRID) ?? { x: 0, y: 0 }
  const cardsNow = shifted.map((card) => ({ ...card, x: card.x + by.x, y: card.y + by.y }))
  // A note stuck on a card lies over its top right corner, as on a board; a loose one goes in a
  // row under the cards, clear of them.
  const under = cardsNow.length > 0 ? Math.max(...cardsNow.map((card) => card.y + card.height)) + 2 * CARD_GAP : start.y
  const from = cardsNow.length > 0 ? Math.min(...cardsNow.map((card) => card.x)) : start.x
  let row = 0
  const onCards: (Box & { id: string })[] = []
  const looseNotes: (Box & { id: string })[] = []
  for (const element of noteElements) {
    if (placed && placedNotes.includes(element)) continue
    const on = cardsNow.find((card) => card.id === element.attachedTo)
    if (on) onCards.push({ id: element.id, x: on.x + on.width - STICKY_NOTE.width / 2, y: on.y - STICKY_NOTE.height / 2, ...STICKY_NOTE })
    else looseNotes.push({ id: element.id, x: from + row++ * (STICKY_NOTE.width + CARD_GAP), y: under, ...STICKY_NOTE })
  }
  const notesNow = [...onCards, ...clearOfCards([...cardsNow, ...staying], looseNotes, CARD_GAP, SNAP_GRID)]
  // A card the file gives a size keeps it (#43).
  const places = Object.fromEntries([...cardsNow, ...notesNow].map((card) => [card.id, { x: card.x, y: card.y, ...(sized.kept.has(card.id) && { width: card.width, height: card.height }) }]))
  if (workspace.value !== asked.workspace || viewId.value !== asked.view) {
    throw new Error('The diagram changed meanwhile. Import it again.')
  }
  const before = new Set(Object.keys(view.value.positions))
  const was = store.workspace.value
  signal?.throwIfAborted()
  const event: WorkspaceEvent = {
    type: 'diagramImported',
    view: viewId.value,
    diagram,
    places,
    ...(Object.keys(inside).length > 0 && { inside: { ...inside } }),
    ...(drawing && { asDrawn: true as const }),
  }
  const saved = signal ? store.dispatchSaved(event) : dispatch(event)
  if (store.workspace.value === was) {
    throw new Error(
      'Nothing of this diagram fits here: its containers or components need a system or container to live in. Open the diagram inside one, or frame them in the file.',
    )
  }
  const shown = Object.keys(view.value.positions).filter((id) => !before.has(id))
  if (shown.length > 0) added.value = { id: shown.at(-1)!, whole: true }
  if (saved && !(await saved)) throw new Error('Drillgram could not save the imported diagram.')
}

/**
 * The places a file gives its cards with the sizes it gives them (XMI's layout, #43; a drawing, J180):
 * a card is as large as the file says, but never smaller than its text needs (`cardFits`, else
 * `cardRoom`), as a card resized by
 * hand (J68); one that has a size of its own (a port, a sticky note, a pseudostate, a control node)
 * keeps that. `kept`: the cards whose size the file gives, which the import keeps.
 */
async function sizedByFile(
  elements: readonly Diagram['elements'][number][],
  given: Readonly<Record<string, Point & Partial<Size>>>,
): Promise<{ places: Record<string, Point & Partial<Size>>; kept: Set<string> }> {
  const kept = new Set<string>()
  const byId = new Map(elements.map((element) => [element.id, element]))
  const places: Record<string, Point & Partial<Size>> = {}
  // Each text measured in the page: a few at a time, so that a large file never holds the page up
  // (docs/agents/design.md; J180: 6,000 boxes of a drawing). The same text in the same size is measured once.
  const measured = new Map<string, Point & Size>()
  let probes = 0
  for (const [id, at] of Object.entries(given)) {
    const element = byId.get(id)
    if (!element || at.width === undefined || at.height === undefined || ownSize(element)) {
      places[id] = at
      continue
    }
    // Kept as drawn (J181): as large as its figures, which have no text of ours to make room for.
    if (element.svg !== undefined) {
      kept.add(id)
      places[id] = at
      continue
    }
    const { name, kind, description, technology, external, shape, columns, uml } = element
    const text = { name, kind, description, technology, external, shape, columns, uml, icons: 0 }
    kept.add(id)
    const key = JSON.stringify([text, at.width, at.height])
    let size = measured.get(key)
    if (!size) {
      if (++probes % 50 === 0) await new Promise((resolve) => setTimeout(resolve))
      // As the file draws it where its text shows whole there (a small box of a drawing, J180).
      const room = cardFits(text, { width: at.width, height: at.height }) ? { width: at.width, height: at.height } : cardRoom(text)
      size = { x: 0, y: 0, width: Math.max(at.width, room.width), height: Math.max(at.height, room.height) }
      measured.set(key, size)
    }
    // A text on its own has no outline: grown, it grows round its middle, so its words stay where
    // they were drawn (an underline kept as drawn stays under them, J181).
    const [dx, dy] = shape === 'text' ? [(size.width - at.width) / 2, (size.height - at.height) / 2] : [0, 0]
    places[id] = { x: at.x - dx, y: at.y - dy, width: size.width, height: size.height }
  }
  return { places, kept }
}



/**
 * Import XMI (J114): read off the main thread (the open sequence diagram takes the file's
 * interaction), brought as any diagram, at the file's places when it has them. Says in words what
 * was read and what left out.
 */
async function bringXmi(text: string, signal?: AbortSignal): Promise<string> {
  const read = await readXmiInBackground(text, interactionView.value)
  signal?.throwIfAborted()
  // What stands in a package goes on the view inside it, where the file draws it there, as large as
  // its text needs at least.
  const inside = await sizedByFile(read.diagram.elements, placesInside(read.diagram.elements, read.inside ?? {}))
  signal?.throwIfAborted()
  await bringDiagram(read.diagram, signal, read.places, inside.places)
  return xmiReportText(read.report)
}

/**
 * Import PlantUML (J187): read off the main thread, brought as any diagram (a sequence diagram as one
 * of its own), laid out by the engine. Says in words what came and what was left out.
 */
async function bringPlantUml(text: string, signal?: AbortSignal): Promise<string> {
  const read = await readPlantUmlInBackground(text)
  signal?.throwIfAborted()
  await bringDiagram(read.diagram, signal)
  return textReportText(read)
}

/**
 * Import an Excalidraw drawing (J180): read off the main thread, brought as any diagram at the
 * drawing's places. Says in words what came and what was left out.
 */
async function bringExcalidraw(text: string, signal?: AbortSignal): Promise<string> {
  const read = await readExcalidrawInBackground(text)
  signal?.throwIfAborted()
  await bringDiagram(read.diagram, signal)
  return excalidrawReportText(read)
}

/**
 * Import a draw.io diagram (J182): its first page read off the main thread, brought as any diagram
 * at its places. Says in words what came and what was left out.
 */
async function bringDrawio(text: string, signal?: AbortSignal): Promise<string> {
  const read = await readDrawioInBackground(text)
  signal?.throwIfAborted()
  await bringDiagram(read.diagram, signal)
  return drawioReportText(read)
}

/**
 * Import SysML v2 text (J141): read off the main thread, every package a folder with what is in it
 * on the view inside it; each view's boxes where the text's layout annotation places them, the rest
 * arranged by the layout engine beside them (`sysmlPlaces`). One change. Throws with the line and
 * the column where the text does not read, and nothing comes in. Answers with the boxes it made.
 * The files of a folder (J150) come in the same way, as one model; where one does not read, the
 * error names it.
 */
async function bringSysml(text: string | readonly SysmlFile[], signal?: AbortSignal): Promise<{ boxes: ModelObject[]; kept: number }> {
  // The workspace's other texts: a filter of a view finds a name in them through the text's imports (#103).
  const context = (workspace.value.sysmlSources ?? []).map((source) => source.text)
  const read = await (typeof text === 'string' ? readSysmlInBackground(text, context) : readSysmlFilesInBackground(text, context))
  signal?.throwIfAborted()
  const { diagram } = read
  // The room each card's text needs, measured in the page: a few cards at a time, so that a large
  // file never holds the page up (docs/agents/design.md).
  const rooms = new Map<string, Size>()
  for (const [at, element] of diagram.elements.entries()) {
    if (at > 0 && at % 20 === 0) await new Promise((resolve) => setTimeout(resolve))
    rooms.set(element.id, cardRoom({ name: element.name, kind: element.kind, ...(element.shape !== undefined && { shape: element.shape }), ...(element.sysml !== undefined && { sysml: element.sysml }), icons: 0 }))
  }
  signal?.throwIfAborted()
  const sizeOf = (element: Diagram['elements'][number]) => rooms.get(element.id) ?? CARD
  const arrange: SysmlArrange = async (cards, lines) => {
    try {
      return (await arrangeInBackground({ cards, connections: lines })).cards
    } catch (error) {
      // A grid then: the file still comes in.
      console.warn('The layout engine could not lay out the imported SysML:', error)
      return cards.map((card, i) => ({ ...card, x: (i % 4) * (CARD.width + 100), y: Math.floor(i / 4) * (CARD.height + 60) }))
    }
  }
  const places = await sysmlPlaces(diagram, read.places, sizeOf, arrange)
  // SysML's views (SysML 8/10): the boxes each exposes, placed on it the same way.
  const sysmlViews = await sysmlViewPlaces(diagram, sizeOf, arrange)
  if (sysmlViews !== undefined) diagram.sysmlViews = sysmlViews
  signal?.throwIfAborted()
  const top = new Set(diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(places).filter(([id]) => top.has(id) === onTop))
  const before = workspace.value.model.objects.length
  await bringDiagram(diagram, signal, pick(true), pick(false))
  return { boxes: workspace.value.model.objects.slice(before), kept: read.kept }
}

/**
 * The import dialog's SysML v2 (J141): a model that comes in says what it brought, with an Undo
 * that takes it all back (J175); it may land on another view than the eye is on.
 */
async function importSysml(text: string | readonly SysmlFile[]) {
  const lines = workspace.value.model.connections.length
  const { boxes } = await bringSysml(text)
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  const brought = `${count(boxes.length, 'element')} and ${count(workspace.value.model.connections.length - lines, 'connection')}`
  sayChange(`Imported ${brought} from SysML v2`, history.value.cursor, 'Undo importing')
}

/**
 * What the view draws between its cards: the connections made on it, and, one level up, that
 * two cards are connected by what is inside them (`liftedConnections`): one line per pair and
 * direction, however many connections there are. It says its one connection, with the
 * technology, or how many it stands for (`liftedLabel`): C4 labels every relationship. Such a
 * line is no connection of this diagram: it is changed where it was made (its id is none of the
 * model's).
 */
// Hints (J87): what breaks a rule of the notation the workspace's shapes come from (C4 today).
// Soft: a marker on the card or line, a count in the header and a panel, never a refused edit nor
// an error card. Worked out off the main thread a moment after an edit (`useHints`); what is
// switched off or ignored goes at once, without waiting for that.
const hintsFound = readOnly ? shallowRef<readonly Hint[]>([]) : useHints(() => workspace.value)
/** The rule sets the workspace uses: the count shows while there is one. None in the viewer (J80). */
const hintRuleSets = computed(() => (readOnly ? [] : ruleSetsOf(workspace.value)))
/**
 * The count's room in the header, once it has shown in this workspace: it stays while the workspace
 * is open, empty where no shapes with rules are left (J175). An undo that took the last of them
 * away moved every button beside it by its width; a workspace that never had them keeps the room
 * for its breadcrumb (J3).
 */
const hintsRoom = ref(hintRuleSets.value.length > 0)
watch(hintRuleSets, (sets) => sets.length > 0 && (hintsRoom.value = true))
const notationHints = computed(() => {
  const on = new Set(hintRuleSets.value.filter((set) => set.on).map((set) => set.id))
  const ignored = new Set(workspace.value.hints?.ignored ?? [])
  return hintsFound.value.filter((hint) => on.has(hint.ruleSet) && !ignored.has(hintKey(hint)))
})
// A new hint waits until its card's or line's form has closed and a moment has passed (J128): a
// card is said in steps, and flagged at its first one the count climbed while it was typed in.
// One shown stays.
/** When each element was last made or its form closed. */
const hintTouched = new Map<string, number>()
const touchHints = (element: string) => hintTouched.set(element, Date.now())
watch(editing, (now, before) => before && before.id !== now?.id && touchHints(`object:${before.id}`), { flush: 'sync' })
watch(labelling, (now, before) => before !== null && before !== now && touchHints(`connection:${before}`), { flush: 'sync' })
watch(
  () => [workspace.value.model.objects, workspace.value.model.connections] as const,
  ([objects, connections], [objectsBefore, connectionsBefore]) => {
    const old = new Set([...objectsBefore.map((o) => `object:${o.id}`), ...connectionsBefore.map((c) => `connection:${c.id}`)])
    for (const element of [...objects.map((o) => `object:${o.id}`), ...connections.map((c) => `connection:${c.id}`)]) if (!old.has(element)) touchHints(element)
  },
  { flush: 'sync' },
)
const hintsShown = shallowRef<readonly Hint[]>([])
/** A course keeps the hints quiet until the step that teaches them (J166): set from the lesson, below. */
const hintsQuiet = ref(false)
const hintsDue = ref(0)
let hintsShownKeys = new Set<string>()
let hintsTimer: ReturnType<typeof setTimeout> | undefined
watchEffect(() => {
  void hintsDue.value
  const busy = new Set<string>()
  if (editing.value) busy.add(elementKey({ kind: 'object', id: editing.value.id }))
  if (labelling.value !== null) busy.add(elementKey({ kind: 'connection', id: labelling.value }))
  const now = Date.now()
  const held = holdHints(hintsQuiet.value ? [] : notationHints.value, { shown: hintsShownKeys, busy, touched: hintTouched }, now)
  hintsShownKeys = held.shown
  hintsShown.value = held.hints
  clearTimeout(hintsTimer)
  if (held.wakeAt !== undefined) hintsTimer = setTimeout(() => hintsDue.value++, held.wakeAt - now)
})
onScopeDispose(() => clearTimeout(hintsTimer))
/** The words the count says before any hint: its button is never narrower than these (its digits all as wide). */
const HINT_COUNT_WIDEST = ['Hints off', 'No hints', '0 hints']
const hintCount = computed(() => {
  if (hintRuleSets.value.every((set) => !set.on)) return 'Hints off'
  const n = hintsShown.value.length
  // None: the icon alone, named so (J87).
  return n === 0 ? 'No hints' : n === 1 ? '1 hint' : `${n} hints`
})
const showHints = ref(false)
/** Open the hints, in the corner the history and the comments take; `open` false closes them. */
function openHints(open = !showHints.value) {
  showHints.value = open
  if (!open) return
  showHistory.value = false
  showComments.value = false
}
/** What the hints of the open view say, by card and by line. */
const hintsHere = computed(() => {
  const cards = new Map<string, string[]>()
  const lines = new Map<string, string[]>()
  for (const hint of hintsOnView(workspace.value, hintsShown.value, viewId.value)) {
    const into = hint.element.kind === 'object' ? cards : lines
    into.set(hint.element.id, [...(into.get(hint.element.id) ?? []), hint.message])
  }
  return { cards, lines }
})
provide(CANVAS_HINTS, computed(() => hintsHere.value.cards))

/**
 * A hint was pressed: its view opens, the one it is about or the first that shows its element.
 * A card is selected and brought into sight; a line's label opens, to be typed.
 */
async function showHint(hint: Hint) {
  const { kind, id } = hint.element
  if (kind === 'object') {
    const on = hint.view ?? viewShowing(id)
    if (on === undefined) return
    selectNext = [id]
    found.value = { id }
    if (on === viewId.value) rebuildNodes()
    else await router.push(viewPath(on, ROOT_VIEW_ID))
    return
  }
  const connection = workspace.value.model.connections.find((c) => c.id === id)
  const on = hint.view ?? (view.value.connections.includes(id) ? viewId.value : workspace.value.views.find((v) => v.connections.includes(id))?.id)
  if (!connection || on === undefined) return
  if (on !== viewId.value) await router.push(viewPath(on, ROOT_VIEW_ID))
  if (frozen.value) return
  newLabel.value = connection.label ?? ''
  newTechnology.value = connection.technology ?? ''
  labelling.value = id
}

/** "Open its form" on a hint: its view opens with the card and the card's form beside it, or with the line's form. */
async function editHint(hint: Hint) {
  if (frozen.value) return
  await showHint(hint)
  // A line's form is what pressing its hint opens.
  if (hint.element.kind !== 'object') return
  // Another view comes after the route's change and its layout.
  const node = await cardNodeOnScreen(hint.element.id, 20)
  if (!node) return
  const corner = node.getBoundingClientRect()
  startEditing(hint.element.id, { x: corner.right, y: corner.top })
}

const links = computed(() => {
  const shown = new Set(view.value.connections)
  // A relationship says what it is for and, where it applies, how: "Sends orders to [HTTPS]". An
  // include or an extend says its keyword first (UML 3/15): "«extend» (Discount)".
  // A connection or a flow of SysML (4/10) says its keyword, its name and type, and its item: "of Fuel";
  // an allocation (8/10) its name and type: "«allocate» torque : LogicalToPhysical".
  const says = (c: { label?: string; technology?: string; uml?: UmlConnection; sysml?: SysmlConnection }) =>
    [
      umlLineKeyword(c.uml) ?? (c.uml ? undefined : sysmlLineKeyword(c.sysml)),
      (!c.uml && (interconnectionLabel(c.label, c.sysml) ?? allocationLabel(c.label, c.sysml))) || c.label,
      c.technology && `[${c.technology}]`,
    ].filter(Boolean).join(' ') || undefined
  // A junction's line to an end (SysML 4/10) draws the flows the junction carries from or to that end, by its name.
  const junctions = new Map(workspace.value.model.objects.flatMap((o) => (isInterconnectionJunction(o.sysml?.metaclass) ? [[o.id, o.sysml] as const] : [])))
  const carried = (c: { from: string; label?: string; sysml?: SysmlConnection }) =>
    c.sysml?.metaclass === JUNCTION_END && junctions.has(c.from) ? { ...c.sysml, flows: junctionEndFlows(junctions.get(c.from), c.label) } : c.sysml
  const own = workspace.value.model.connections
    .filter((c) => shown.has(c.id))
    .map((c) => ({ id: c.id, from: c.from, to: c.to, label: says(c), colour: c.colour, line: c.line, uml: c.uml, sysml: carried(c), lifted: false }))
  const lifted = liftedConnections(workspace.value, viewId.value).map((line) => ({
    id: `lifted ${line.from} ${line.to}`,
    from: line.from,
    to: line.to,
    label: says(liftedLabel(line)),
    colour: undefined,
    line: undefined,
    uml: undefined,
    sysml: undefined,
    lifted: true,
  }))
  // A flow (J13): its steps, one line per pair of cards and way round, numbered. A communication
  // diagram (J112): one link per pair of lifelines, a plain line, each message on it with an
  // arrow towards its receiver where the two cards stand.
  const communicating = communicationView.value
  const middle = (id: string): Point => {
    const at = view.value.positions[id] ?? { x: 0, y: 0 }
    const size = cardSize(view.value, id)
    return { x: at.x + size.width / 2, y: at.y + size.height / 2 }
  }
  const steps = (sequenceStyle.value ? [] : flowLines(workspace.value, viewId.value)).map((line) => ({
    id: `flow ${line.from} ${line.to}`,
    from: line.from,
    to: line.to,
    label: communicating ? communicationLabel(line, middle(line.from), middle(line.to)) : line.label,
    colour: undefined,
    line: undefined,
    uml: communicating ? COMMUNICATION_LINK : undefined,
    sysml: undefined,
    lifted: false,
  }))
  // A box the reader's tags leave out goes with its lines (J12).
  const out = hiddenByTags.value
  return [...own, ...lifted, ...steps].filter((link) => !out.has(link.from) && !out.has(link.to))
})

// Routes: the layout engine lays every connector around the cards, for the places the cards have
// in the workspace, and finds the place for every label. While one card is dragged it counts at
// the place it would land on: all connectors, its own too, already run as they will after the
// drop.
/** What a line's label keeps off: the cards and the names of frames, and per line the frames' lines it may not lie across. */
interface LabelObstacles {
  obstacles: readonly Box[]
  keepOff: ReadonlyMap<string, readonly Box[]>
}
/** Laid lines: per line its route and the place of its label. */
type LaidLines = Map<string, { route: readonly Point[]; labelAt?: Point }>
const NO_LINES = { found: new Map() as LaidLines, around: { obstacles: [], keepOff: new Map() } as LabelObstacles }
/**
 * What the lines are laid for now, worked out here from the cards and the frames: laid here at
 * once where the diagram is small, else `lay` hands it to the worker (`lib/lineRouter.ts`), which
 * takes seconds on a big diagram. Every reactive value is read here, not in `lay`: what is read
 * there is not watched.
 */
const lineWork = computed(() => {
  const laying = engine.value
  if (!laying || links.value.length === 0) return undefined
  // A port on its owner's border (J109, J140) is routed to as its owner's card stays in the way,
  // and a container (SysML 4/10) by its head, around what it holds (portRoutes.ts). A sticky note
  // on a card is no card to route around (J69): it may lie over anything; nor is a port of the
  // opened box, on its frame.
  const objects = new Map(workspace.value.model.objects.map((object) => [object.id, object]))
  const owners = new Map(
    Object.entries(view.value.attached ?? {}).filter(([id, on]) => isPort(objects.get(id)) && !onFrame.value.has(id) && Object.hasOwn(view.value.positions, on)),
  )
  const containers = nestedCards(workspace.value, view.value)
  const places = Object.fromEntries(Object.entries(view.value.positions).filter(([id]) => owners.has(id) || !isAttached(id)))
  if (drag.value && Object.hasOwn(places, drag.value.id)) {
    // What goes with a dragged card goes with it here too: its ports, what it holds and their ports.
    const was = places[drag.value.id]!
    const [dx, dy] = [drag.value.place.x - was.x, drag.value.place.y - was.y]
    const moves = (id: string): boolean => id === drag.value!.id || (owners.has(id) ? moves(owners.get(id)!) : containers.has(id) && moves(containers.get(id)!))
    for (const [id, at] of Object.entries(places)) if (moves(id)) places[id] = { x: at.x + dx, y: at.y + dy }
  }
  // A connector of such a note runs straight, from card to card.
  const placed = links.value.filter((link) => Object.hasOwn(places, link.from) && Object.hasOwn(places, link.to))
  if (placed.length === 0) return undefined
  const placedCards = Object.entries(places).map(([id, p]) => ({ id, ...p, ...cardSize(view.value, id) }))
  const portAsked = portRequest(
    placedCards,
    placed,
    { owners, containers, head: NESTED_HEAD },
  )
  const routed = placed.filter((_, i) => portAsked.ends[i] !== undefined)
  const drawnOf = placed.flatMap((_, i) => (portAsked.ends[i] !== undefined ? [i] : []))
  if (routed.length === 0) return undefined
  const cards = portAsked.cards
  const connections = routed.map((link, i) => ({ ...portAsked.ends[drawnOf[i]!]!, label: link.label ? labelSize(link.label) : undefined }))
  // The names of the frames are in the way of the lines as cards are, and of the labels (J42,
  // J79): the frames around cards where the cards are routed, and the frame of the opened box.
  // A line still crosses a frame, into it and out of it; its label stands inside the frame or
  // outside, not across the frame's line, unless the frame holds both its ends.
  const groups = groupFramesAt(drag.value ? { [drag.value.id]: drag.value.place } : {})
  const opened = framed.value
  const inside = opened ? placedCards.filter((card) => opened.sizes(card.id) && !owners.has(card.id)) : []
  const asked = (frame?: Box) => {
    const about = opened?.about
    const boundaryName = frame && about ? [boundaryNameBox(frame, { name: about.name, kind: frameTag(about), instances: about.instances }, textWidth)] : []
    const names = namesInTheWay([...groups.map((group) => group.name), ...boundaryName], cards)
    const holds = (isInside: (id: string) => boolean, link: (typeof routed)[number]) => isInside(link.from) && isInside(link.to)
    const keepOff = routed.map((link) => [
      ...groups.flatMap((group) => (holds((id) => group.cards.has(id), link) ? [] : frameLines(group.frame))),
      ...(frame && opened && !holds(opened.isInside, link) ? frameLines(frame) : []),
    ])
    const obstacles = [...cards, ...names.map((box, i) => ({ id: `\u0000name ${i}`, ...box }))]
    const finish = (answer: Routes): typeof NO_LINES => ({
      found: new Map(routed.map((link, i) => [link.id, { route: portAsked.drawn(drawnOf[i]!, answer.routes[i] ?? []), labelAt: answer.labels[i] ?? undefined }])),
      around: { obstacles, keepOff: new Map(routed.map((link, i) => [link.id, keepOff[i]!])) },
    })
    return { request: { cards: obstacles, connections }, keepOff, finish }
  }
  // The frame is drawn around the lines and labels inside it too: where they run is known after
  // routing. So once more where they took the frame further than its cards.
  const first = opened && frameAround(inside, [])
  const grown = (laid: typeof NO_LINES) => {
    if (!opened || !first) return undefined
    const drawn = frameAround(inside, linesInside(opened.sizes, (link) => laid.found.get(link.id)))
    return drawn.x !== first.x || drawn.y !== first.y || drawn.width !== first.width || drawn.height !== first.height ? drawn : undefined
  }
  // A small diagram is laid here, at once, as the cards move: in a few ms.
  if (laidOnPage(asked(first).request)) {
    const route = (frame?: Box) => {
      const { request, keepOff, finish } = asked(frame)
      return finish(routeWithClearLabels(laying, request, (i) => keepOff[i] ?? []))
    }
    try {
      const laid = route(first)
      const again = grown(laid)
      return { laid: again ? route(again) : laid }
    } catch (error) {
      // The connectors then run from card to card with one bend at most, not around other cards.
      console.warn('The layout engine could not route the connectors:', error)
      return { laid: NO_LINES }
    }
  }
  // A big one in the worker: seconds, while the page goes on.
  const route = async (frame?: Box) => {
    const { request, keepOff, finish } = asked(frame)
    const answer = await routeInBackground('lines', { request, keepOff })
    return answer && finish(answer)
  }
  const lay = async () => {
    const laid = await route(first)
    const again = laid && grown(laid)
    return again ? route(again) : laid
  }
  // Where each line's cards stand now, as the canvas draws them (`drawnConnector`).
  const at = new Map(placedCards.map((card) => [card.id, card]))
  return { lay, ends: new Map(routed.map((link) => [link.id, [at.get(link.from)!, at.get(link.to)!] as const])) }
})
/** The lines as the worker last laid them, for the newest ask; until then as they were. */
const laidInBackground = shallowRef(NO_LINES)
/** The lines are being laid anew in the worker: the canvas says so (`aria-busy`) until it answers. */
const layingLines = ref(false)
let layings = 0
watch(
  lineWork,
  async (work) => {
    const mine = ++layings
    if (!work?.lay) {
      layingLines.value = false
      return
    }
    layingLines.value = true
    let laid: typeof NO_LINES | undefined
    try {
      laid = await work.lay()
    } catch (error) {
      // The connectors then run from card to card with one bend at most, not around other cards.
      console.warn('The layout engine could not route the connectors:', error)
      laid = NO_LINES
    }
    // A newer ask overtook this one: its answer comes.
    if (mine !== layings || !laid) return
    laidInBackground.value = laid
    layingLines.value = false
  },
  { immediate: true },
)
/**
 * The lines' routes and their labels' places. Of those the worker laid, only the ones that still
 * run between their cards where they stand: until its answer to the newest ask comes, one laid
 * for an earlier place, or on another diagram, counts nowhere (a fit, the frame around them; J3).
 */
const routing = computed((): typeof NO_LINES => {
  const work = lineWork.value
  if (!work) return NO_LINES
  if (work.laid) return work.laid
  const { found, around } = laidInBackground.value
  const kept: LaidLines = new Map()
  for (const [id, drawn] of found) {
    const ends = work.ends.get(id)
    if (ends && joins(drawn.route, ...ends)) kept.set(id, drawn)
  }
  return { found: kept, around }
})
const routes = computed(() => routing.value.found)
// The frame's lines are laid once the diagram's are known: the frame reaches around those (`boundary`).
let frameLayings = 0
watch(
  frameLineWork,
  async (work) => {
    const mine = ++frameLayings
    if (!work?.lay) {
      layingFrameLines.value = false
      return
    }
    layingFrameLines.value = true
    let laid: LaidLines | undefined
    try {
      laid = await work.lay()
    } catch (error) {
      // The connectors then run from card to frame with one bend at most.
      console.warn('The layout engine could not route the connectors to the frame:', error)
      laid = new Map()
    }
    if (mine !== frameLayings || !laid) return
    frameLaidInBackground.value = laid
    layingFrameLines.value = false
  },
  { immediate: true },
)

// The ports of the opened box (J109): on the border of its frame, as UML draws a composite
// structure, stuck on no card. The model keeps them on its own frame, around the cards
// (`frameOfView`); the one drawn here reaches around the lines too and goes with a dragged card,
// so each is put on the nearest point of this frame's border, from where the model has it.
const framePortPlaces = computed(() => {
  const frame = boundary.value
  const found = new Map<string, { at: Point; side: BorderSide }>()
  if (!frame || sequence.value) return found
  for (const id of onFrame.value) {
    const wanted = view.value.positions[id]
    if (!wanted) continue
    const size = cardSize(view.value, id)
    const at = portPlace(frame, size, wanted)
    found.set(id, { at, side: portSide(frame, { ...at, ...size }) })
  }
  return found
})
watch(framePortPlaces, (places) => {
  if (places.size === 0) return
  let changed = false
  const next = nodes.value.map((node) => {
    const place = places.get(node.id)
    // A port being dragged goes where the hand takes it; let go, back onto the frame.
    if (!place || drag.value?.id === node.id) return node
    if (node.position.x === place.at.x && node.position.y === place.at.y && node.data.portSide === place.side) return node
    changed = true
    return { ...node, position: { ...place.at }, data: { ...node.data, portSide: place.side } }
  })
  // A new list, where only the ports are new: Vue Flow takes a list, not a change inside one.
  if (changed) nodes.value = next
}, { immediate: true })

/**
 * The frames around cards (groups) with the cards where `changed` puts them: each frame, where
 * its name is drawn, and the cards it holds at any depth (J79).
 */
function groupFramesAt(changed: Record<string, Point>): { frame: Box; name: Box; cards: Set<string> }[] {
  const groups = view.value.groups ?? []
  const boxes = frameBoxes(view.value, changed, noteIds.value)
  return groups.flatMap((group) => {
    const frame = boxes.get(group.id)
    const style = group.style && GROUP_STYLE[group.style]
    if (!frame) return []
    const name = groupNameBox(frame, { name: group.name, type: group.type, icon: style?.icon !== undefined }, textWidth)
    return [{ frame, name, cards: new Set(cardsWithin(groups, group.id)) }]
  })
}

/** The line of a frame, as four boxes without a width: a label lies on it, or not. */
function frameLines(frame: Box): Box[] {
  const { x, y, width, height } = frame
  return [
    { x, y, width, height: 0 },
    { x, y: y + height, width, height: 0 },
    { x, y, width: 0, height },
    { x: x + width, y, width: 0, height },
  ]
}

/** Where the labels of the lines are drawn, the lines to the frame's too: a fit shows them whole (J13). */
const labelBoxes = computed<Box[]>(() => [
  // A UML sequence diagram (J107): its labels, its lifelines and its fragments.
  ...(interactionLaid.value?.messages.map((m) => m.labelBox) ?? []),
  ...(interactionLaid.value?.lifelines.map((line) => ({ x: line.x, y: line.top, width: 1, height: line.bottom - line.top })) ?? []),
  ...(interactionLaid.value?.fragments.map((fragment) => fragment.box) ?? []),
  // A UML timing diagram (J115): its bands, its labels and its axis.
  ...(timingLaid.value ? timingBoxes(timingLaid.value) : []),
  ...(timingLaid.value?.messages.map((m) => m.labelBox) ?? []),
  // A sequence diagram (J97): its labels, and its lifelines, which reach below the cards.
  ...(sequence.value?.messages.map((m) => m.labelBox) ?? []),
  ...(sequence.value?.lifelines.map((line) => ({ x: line.x, y: line.top, width: 1, height: line.bottom - line.top })) ?? []),
  ...(sequence.value?.boundary ? [sequence.value.boundary] : []),
  ...links.value.flatMap((link) => {
    const at = routes.value.get(link.id)?.labelAt
    return at && link.label ? [{ ...at, ...labelSize(link.label) }] : []
  }),
  ...boundaryLinks.value.flatMap((link) => {
    if (!link.label) return []
    const size = labelSize(link.label)
    return [{ x: link.labelX - size.width / 2, y: link.labelY - size.height / 2, ...size }]
  }),
])

// Zoomed out, the lines' labels drawn larger, at 10 px of the screen or more, saying their words
// without the technology, each where it has room (farLabels.ts, #77); one without room waits as
// ever. The size comes in steps from the zoom (CanvasControls.vue), so this is worked out again
// only at a step, or when the diagram changes.
// Not on a flow or a communication: their labels are the diagram and always show, at their own
// size, which Arrange leaves room for beside the steps and the frame (J13, J42).
const labelFont = ref(12)
/**
 * The part of the diagram on the canvas while not all of it is (CanvasControls.vue, #78): far
 * labels are placed in it, the view's, a selected card's and one pointed at, so that none is cut by
 * the canvas's edge or lies under the title or the toolbar. It comes in steps, as the view moves.
 */
const fitPart = ref<Box>()
/** The panels floating over the canvas, px of the diagram (CanvasControls.vue): far labels keep clear of them, as of the cards they hide. */
const canvasPanels = ref<Box[]>([])
const farPlaces = computed(() => farPlacesAt(labelFont.value))
/** What farLabels.ts places for these lines: each one's words, its line and the engine's place for it; none where one has no route yet. */
function farInputs(labelled: readonly (typeof links.value)[number][]): FarLabelInput[] | undefined {
  const { found, around } = routing.value
  const labels: FarLabelInput[] = []
  for (const link of labelled) {
    const drawn = found.get(link.id)
    if (!drawn || drawn.route.length < 2) return undefined
    const size = labelSize(link.label!)
    const middle = routePath(drawn.route)
    const at = drawn.labelAt ? { x: drawn.labelAt.x + size.width / 2, y: drawn.labelAt.y + size.height / 2 } : { x: middle.labelX, y: middle.labelY }
    labels.push({ id: link.id, text: link.label!, route: drawn.route, at, keepOff: around.keepOff.get(link.id) })
  }
  return labels
}
/**
 * Where far labels may go: what any fit shows, every card and every frame. Not the labels at their
 * own size, which a fit leaves out where some wait (#66): a label placed out there was cut by the
 * canvas's edge (#79).
 */
const labelRoom = computed<Box>(() => {
  const shown = [
    ...Object.entries(view.value.positions).map(([id, at]) => ({ ...at, ...cardSize(view.value, id) })),
    ...(enclosure.value ? [...groupFrames.value, enclosure.value] : groupFrames.value),
    ...(boundary.value ? [boundary.value] : []),
  ]
  const left = Math.min(...shown.map((box) => box.x))
  const top = Math.min(...shown.map((box) => box.y))
  return { x: left, y: top, width: Math.max(...shown.map((box) => box.x + box.width)) - left, height: Math.max(...shown.map((box) => box.y + box.height)) - top }
})
// Far out, the opened box's name on its frame is 12 px of the screen or more, as a card's name
// (#76): grown about its top left, in steps (CanvasControls.vue `nameFont`), with its kind where
// the frame is wide enough, else the name alone; else it waits, and the view's title says it.
const nameFont = ref(14)
const frameName = computed(() => {
  const frame = boundary.value
  if (!frame) return undefined
  const name = { name: frame.name, kind: frame.tag, instances: frame.instances }
  const at = boundaryNameAt(frame, name, nameFont.value, textWidth)
  // What labels drawn larger keep off, where it is larger than the layout engine knew it.
  const box = at && at.scale > 1 ? boundaryNameBox(frame, at.kind ? name : { name: name.name }, textWidth, at.scale) : undefined
  return { at, box }
})

// Far out, the names of the frames around cards grow too, as a card's name does (J136), what each
// frame is with it: each to the largest step up to `groupFont` that lies on nothing, up past its
// frame's line where the room above its cards is too small (frameNames.ts `groupNameAt`); outer
// frames first. None near in.
const groupFont = ref(12)
// The map from before where nothing changed: a card measured or moved needs no new places for
// the labels drawn larger (`farObstacles`), which would be worked out again for each new map.
const grownGroupNames = computed<ReadonlyMap<string, GrownGroupName>>((before) => {
  const grown = growGroupNames()
  return before && sameGrown(before, grown) ? before : grown
})
function sameGrown(a: ReadonlyMap<string, GrownGroupName>, b: ReadonlyMap<string, GrownGroupName>): boolean {
  if (a.size !== b.size) return false
  for (const [id, one] of a) {
    const other = b.get(id)
    if (!other || other.font !== one.font || other.top !== one.top) return false
    if (other.box.x !== one.box.x || other.box.y !== one.box.y || other.box.width !== one.box.width || other.box.height !== one.box.height) return false
  }
  return true
}
function growGroupNames(): Map<string, GrownGroupName> {
  const grown = new Map<string, GrownGroupName>()
  const font = groupFont.value
  const frames = groupFrames.value
  if (font <= 12 || frames.length === 0) return grown
  // The cards where they are now, a dragged one too, as the frames are drawn around them.
  const cards = nodes.value.map((node) => ({
    ...node.position,
    width: typeof node.width === 'number' ? node.width : CARD.width,
    height: typeof node.height === 'number' ? node.height : CARD.height,
  }))
  const names = frames.map((frame) => groupNameBox(frame, { name: frame.name, type: frame.type, icon: frame.style?.icon !== undefined }, textWidth))
  const opened = boundary.value
  const otherFrames = [...(opened ? [opened] : []), ...(enclosure.value ? [enclosure.value] : [])]
  const openedName = opened && (frameName.value?.box ?? boundaryNameBox(opened, { name: opened.name, kind: opened.tag, instances: opened.instances }, textWidth))
  const lines = [
    ...links.value.flatMap((link) => {
      const route = routes.value.get(link.id)?.route
      return route && route.length > 1 ? [route] : []
    }),
    ...boundaryLinks.value.map((link) => link.points),
  ]
  // The lines' labels where they stand at their own size: near in, and on a flow or a
  // communication. Further out they are placed anew, and keep off these names (`farObstacles`).
  const ownLabels = labelFont.value <= 12 || flowView.value || communicationView.value
  const labels = ownLabels
    ? [
        ...links.value.flatMap((link) => {
          const at = routes.value.get(link.id)?.labelAt
          return at && link.label ? [{ ...at, ...labelSize(link.label) }] : []
        }),
        ...boundaryLinks.value.flatMap((link) => {
          if (!link.label) return []
          const size = labelSize(link.label)
          return [{ x: link.labelX - size.width / 2, y: link.labelY - size.height / 2, ...size }]
        }),
      ]
    : []
  frames.forEach((frame, i) => {
    const boxes = [
      ...cards,
      ...labels,
      ...(openedName ? [openedName] : []),
      // The names of the frames before it as they are drawn, and of those after it at their own size.
      ...frames.flatMap((other, j) => (j === i ? [] : [grown.get(other.id)?.box ?? names[j]!])),
      // Its own line it may cross: its name stands on it then. No other frame's.
      ...frames.flatMap((other) => (other.id === frame.id ? [] : frameLines(other))),
      ...otherFrames.flatMap(frameLines),
    ]
    const at = groupNameAt(frame, { name: frame.name, type: frame.type, icon: frame.style?.icon !== undefined }, font, (box) => clearOf(box, boxes, lines), textWidth)
    if (at) grown.set(frame.id, at)
  })
  return grown
}
/** How a frame's name and a cloud's icon are drawn grown (`grownGroupNames`): moved and scaled about their top left, as `groupNameAt` has them. */
function grownLook(id: string, part: 'name' | 'icon', icon: boolean): Record<string, string> | undefined {
  const at = grownGroupNames.value.get(id)
  if (!at) return undefined
  const scale = at.font / 12
  const grown = { scale: String(scale), transformOrigin: '0 0' }
  return part === 'icon' ? { ...grown, top: `${at.top + 2 * scale}px` } : { ...grown, top: `${at.top}px`, left: `${6 + (icon ? 26 : 0) * scale}px` }
}

/** The id farLabels.ts knows a line to the opened box's frame by: none of a line between cards. */
const frameLabelId = (key: string) => `\u0000frame ${key}`
/**
 * What farLabels.ts places for the lines to the opened box's frame (#72): as for the others, and
 * each kept off the frame, as the layout engine kept it, where it says what a line outside does.
 */
function frameInputs(labelled: readonly (typeof boundaryLinks.value)[number][]): FarLabelInput[] {
  const frame = boundary.value
  return labelled.map((link) => ({ id: frameLabelId(link.key), text: link.label!, route: link.points, at: { x: link.labelX, y: link.labelY }, keepOff: frame ? [frame] : [] }))
}
/**
 * What a label drawn larger keeps off: the cards and the frames' names, as the engine had them,
 * and the opened box's name as it is drawn far out (#76), larger than the engine knew it.
 */
const farObstacles = computed(() => {
  const grown = frameName.value?.box
  const groups = [...grownGroupNames.value.values()].map((name) => name.box)
  return grown || groups.length > 0 ? [...routing.value.around.obstacles, ...(grown ? [grown] : []), ...groups] : routing.value.around.obstacles
})
/**
 * What a label drawn at `font` px of the diagram keeps off: `farObstacles`, and the badges of the
 * boxes with parts, which stand on a card's bottom edge or under its name, half out of the card
 * (main.css `.card-open.has-parts`): 24 px of the screen at the zoom the font is for, `least` px
 * of the screen (#77: "Reserves stock in" lay under the badge of "Order Management").
 */
function obstaclesFor(font: number, least: number): Box[] {
  const zoom = least / font
  const size = Math.min(24 / zoom, 80)
  const badges = nodes.value.flatMap((node) => {
    if (!((node.data as { parts?: number } | undefined)?.parts ?? 0) || !Object.hasOwn(view.value.positions, node.id)) return []
    const card = { ...view.value.positions[node.id]!, ...cardSize(view.value, node.id) }
    return [{ x: card.x + Math.min(14 / zoom, 46), y: card.y + card.height - size / 2, width: size, height: 1.5 * size }]
  })
  // The panels over the canvas hide what lies under them.
  return [...farObstacles.value, ...badges, ...canvasPanels.value]
}
/** What farLabels.ts places for all the lines, those to the opened box's frame too; none where one has no route yet. */
const allInputs = computed(() => {
  const labels = farInputs(links.value.filter((link) => link.label))
  return labels && [...labels, ...frameInputs(boundaryLinks.value.filter((link) => link.label))]
})
/** Where the lines' labels go drawn at `font` px of the diagram, those to the opened box's frame too, and which wait; none near in. */
function farPlacesAt(font: number) {
  const labels = allInputs.value
  if (font <= 12 || !labels?.length || flowView.value || communicationView.value) return undefined
  const placed = farLabels({ labels, obstacles: obstaclesFor(font, LEGIBLE_LABEL), room: labelRoom.value, font, within: fitPart.value })
  return placed && { font, ...placed }
}
/** The boxes the labels shown far out take, the view's and the selected card's, but those of these lines. */
function shownBoxesBut(lines: ReadonlySet<string>): Box[] {
  const [far, lit] = [farShown.value, litPlaced.value]
  return [
    ...(far ? [...far.places].flatMap(([id, place]) => (lines.has(id) ? [] : [boxOfPlace(place, far.font)])) : []),
    ...(lit ? [...lit.places].flatMap(([id, place]) => (lines.has(id) ? [] : [boxOfPlace(place, lit.font)])) : []),
  ]
}
// Far out (below 0.7), the labels of a selected card's lines show at 11 px of the screen or more,
// with their technology: each where it lies on no card, no name and no other of them, whole or
// without its technology (#69). They come first: a label of another line in their way waits
// while the card is selected (`farShown`). One without such room keeps its words where the
// view's labels have them, where that is clear of them; else it waits, and the bar over the card
// says it. Not on a flow or a communication, whose labels always show at their own size.
const litFont = ref(12)
const litPlaced = computed(() => {
  const font = litFont.value
  if (font <= 12 || flowView.value || communicationView.value) return undefined
  const lit = links.value.filter((link) => link.label && faded.value.flowing.has(link.id))
  // A line to the opened box's frame, of a selected card outside it (#72).
  const chosen = new Set(nodes.value.filter((node) => node.selected).map((node) => node.id))
  const toFrame = boundaryLinks.value.filter((link) => link.label && chosen.has(link.other))
  const labels = farInputs(lit)
  if (!labels || labels.length + toFrame.length === 0) return undefined
  return { font, ...litLabels({ labels: [...labels, ...frameInputs(toFrame)], obstacles: obstaclesFor(font, LIT_LABEL), room: labelRoom.value, font, within: fitPart.value }) }
})
/** The labels of the whole view drawn larger far out, but those in the way of a selected card's (`litPlaced`) and those it shows itself. */
const farShown = computed(() => {
  const [far, lit] = [farPlaces.value, litPlaced.value]
  return far && lit ? { ...far, places: outOfTheWay(far, lit) } : far
})
/** The selected card's labels far out, and those that wait: with no room of their own, nor their words shown with the view's. */
const litPlaces = computed(() => {
  const lit = litPlaced.value
  const shown = farShown.value?.places
  return lit && { ...lit, waiting: new Set([...lit.waiting].filter((id) => !shown?.has(id))) }
})
/**
 * Far out, the labels of the lines pointed at or chosen (#79): whole, at 11 px of the screen or
 * more as a selected card's, each where it lies on no card and no name, beside its line, on no
 * other label shown where it can. One with no such room says its words where they stand
 * (`farPlaces`), else it is grown where it is (main.css), as before.
 */
const pointedPlaces = computed(() => {
  const font = litFont.value
  const ids = new Set([pointerResting.value ? undefined : pointedLine.value, pointedFrameLine.value, chosenLine.value].filter((id) => id !== undefined))
  const lines = allInputs.value
  if (font <= 12 || flowView.value || communicationView.value) return undefined
  const places = new Map<string, FarLabel>()
  const obstacles = obstaclesFor(font, LIT_LABEL)
  for (const label of lines?.filter((line) => ids.has(line.id)) ?? []) {
    const place = pointedLabel({ label, lines, obstacles, room: labelRoom.value, font, taken: shownBoxesBut(new Set([label.id])), within: fitPart.value })
    if (place) places.set(label.id, place)
  }
  return { font, places, pointed: ids }
})
/**
 * The labels of the lines to the opened box's frame, as the canvas draws them (#72): far out,
 * drawn larger where the view has room for all labels (`is-legible`), or, of a selected card
 * outside the frame, where it has room for them (`is-placed`); else they wait (main.css), shown
 * at 11 px of the screen or more while the line is pointed at or chosen.
 */
const frameLabels = computed(() =>
  boundaryLinks.value.map((link) => {
    const id = frameLabelId(link.key)
    const pointed = chosenLine.value === id || pointedFrameLine.value === id
    // Pointed at or chosen: all it says, where it has room (#79); else as a selected card's, else as the view's.
    const near = pointed ? pointedPlaces.value?.places.get(id) : undefined
    const lit = near ? undefined : litPlaces.value?.places.get(id)
    const legible = near || lit ? undefined : farShown.value?.places.get(id)
    const place = near ?? lit ?? legible
    // Drawn larger, the size it was placed at; else its own, which main.css grows while it is pointed at.
    const scale = legible ? farShown.value!.font / 12 : near || lit ? litFont.value / 12 : undefined
    return { key: link.key, says: link.says, text: place?.text ?? link.label ?? '', at: place?.at ?? { x: link.labelX, y: link.labelY }, scale, legible: legible !== undefined, placed: (near ?? lit) !== undefined, pointed }
  }),
)
provide(CANVAS_LIT_LABELS, litPlaces)
provide(CANVAS_FAR_LABELS, farShown)
provide(CANVAS_POINTED_LABELS, pointedPlaces)
/**
 * Whether the lines' labels are drawn at their own size, where the engine put them, at this size
 * of a label zoomed out (CanvasControls.vue): always on the diagrams whose labels are the diagram
 * (a flow, a communication, the lifelines' messages). Elsewhere far out they are drawn larger
 * beside their lines, within the cards' and frames' bounds and the air a fit leaves (`labelRoom`,
 * #77), or they wait: a fit need not show where they would stand at their own size (#66). So a
 * fit does not change with which of them have room, as a card is deleted (#79).
 */
function labelsDrawnAt(): boolean {
  return Boolean(flowView.value || communicationView.value || interactionLaid.value || timingLaid.value || sequence.value)
}

// Focus: clicking a card keeps it, its connectors and the cards at their other ends clear, and
// fades the rest; a card with no connector fades nothing. Clicking the empty canvas takes the selection, and with it the focus, away.
const faded = computed(() => {
  // Playing a flow (J13): the step that is on, its line and its two cards, in focus.
  const played = playedLine.value
  if (played) {
    return {
      cards: new Set(nodes.value.map((n) => n.id).filter((id) => id !== played.from && id !== played.to)),
      edges: new Set(links.value.filter((link) => link.id !== played.id).map((link) => link.id)),
      flowing: new Set([played.id]),
    }
  }
  const selected = new Set(nodes.value.filter((n) => n.selected).map((n) => n.id))
  const clear = new Set(selected)
  const edges = new Set<string>()
  // The connectors of a selected card flow, from source to target: which way they run.
  const flowing = new Set<string>()
  if (selected.size > 0) {
    // A sticky note and the card it is stuck on are clear together.
    for (const [note, on] of Object.entries(view.value.attached ?? {})) {
      if (selected.has(note) || selected.has(on)) clear.add(note).add(on)
    }
    for (const link of links.value) {
      if (selected.has(link.from) || selected.has(link.to)) {
        clear.add(link.from).add(link.to)
        flowing.add(link.id)
      } else edges.add(link.id)
    }
  }
  // A selection connected to nothing has nothing to bring forward: nothing fades then.
  if (flowing.size === 0) return { cards: new Set<string>(), edges: new Set<string>(), flowing }
  const cards = nodes.value.map((n) => n.id).filter((id) => !clear.has(id))
  return { cards: new Set(cards), edges, flowing }
})
/** Under a perspective (J12) the cards without a tag of its group fade; sticky notes are no boxes to tag. */
const perspectiveFaded = computed(() =>
  perspectiveGroup.value === undefined ? new Set<string>() : new Set(nodes.value.filter((n) => n.data.perspective === undefined && !isStickyNote(n.data)).map((n) => n.id)),
)
provide(CANVAS_FADED, computed(() => (perspectiveFaded.value.size === 0 ? faded.value.cards : new Set([...faded.value.cards, ...perspectiveFaded.value]))))
/** What the key says of the perspective: its group, the tags on the view with their colours, and whether a card fades. */
const perspectiveKey = computed(() => {
  const group = perspectiveGroup.value
  if (!group) return undefined
  const shown = new Set(nodes.value.map((n) => n.data.perspective?.tag))
  return {
    group: group.name,
    tags: group.tags.filter((tag) => shown.has(tag.name)).map((tag) => ({ name: tag.name, colour: tagColour(group, tag.id) })),
    untagged: perspectiveFaded.value.size > 0,
  }
})

const edges = computed<ConnectionEdge[]>(() => {
  const name = new Map(workspace.value.model.objects.map((o) => [o.id, o.name]))
  return links.value.map(({ id, from, to, label, colour, line, uml, sysml, lifted }) => ({
    id,
    source: from,
    target: to,
    type: 'connection',
    label,
    class: [faded.value.edges.has(id) && 'faded', agentTouched.value.has(id) && 'agent-touched'].filter(Boolean).join(' '),
    // The line and its arrowhead in the connection's colour, the usual grey without one. A UML
    // relationship draws its own ends (J89): a triangle, a diamond, an open arrow or none.
    ...(!uml && !sysml && {
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 16,
        height: 16,
        color: colour ? `var(--line-${colour})` : 'var(--muted-foreground)',
      },
    }),
    // A line of this diagram is reached by the keyboard (WCAG 2.1.1, J37): a button named after its
    // ends and its label, not Vue Flow's `group` (the cards are those) nor its "edge". A lifted
    // line is changed on the diagram its connections are on.
    focusable: !lifted,
    // Pressed or tapped (#72): Vue Flow's selection, kept here, as the lines are worked out anew.
    selected: chosenLine.value === id,
    ariaLabel: `${name.get(from)} to ${name.get(to)}${label ? `: ${label}` : ''}`,
    domAttributes: {
      // `tabindex` in lower case: Vue Flow writes `tabIndex`, which an SVG element does not know.
      // -1: the lines come after the cards, through the stop after them (canvas/lineFocus.ts).
      ...(!lifted && { tabindex: '-1', role: 'button', 'aria-roledescription': undefined, 'aria-describedby': 'line-keys' }),
      'data-testid': 'relationship',
      ...(colour && { 'data-colour': colour }),
      ...(line && { 'data-line': line }),
      ...(lifted && { 'data-lifted': 'true' }),
      ...(uml && { 'data-uml': uml.metaclass }),
      ...(sysml && { 'data-sysml': sysml.metaclass }),
      // The line of the flow's step that is being played (J13).
      ...(playedLine.value?.id === id && { 'data-current': 'true' }),
    } as ConnectionEdge['domAttributes'],
    data: {
      labelling: labelling.value === id,
      colour,
      line,
      ...(lifted && { lifted }),
      ...(uml && { uml }),
      ...(sysml && { sysml }),
      flowing: faded.value.flowing.has(id),
      // A flow's numbered steps and a communication's messages are the diagram: their labels stay zoomed far out.
      ...((flowView.value || communicationView.value) && { keepLabel: true }),
      ...routes.value.get(id),
      ...(hintsHere.value.lines.has(id) && { hints: hintsHere.value.lines.get(id) }),
    },
  }))
})

// Deleting: on the first view of its box a card's object leaves the model, with its connections,
// on every diagram; on any other view only the card is taken off (`removeCards`). An infrastructure
// node goes with its last card (J82).
const selected = computed(() => nodes.value.filter((n) => n.selected).map((n) => n.id))

// A frame's × shows while the frame is pointed at, has the focus (CSS), or is chosen by its name
// while its cards stay selected (#90): never at rest, where eleven of them stood on a cloud's
// diagram, one click from deleting a frame.
const chosenFrame = ref<string>()
watch(selected, (cards) => {
  const id = chosenFrame.value
  if (id === undefined) return
  const within = cardsWithin(view.value.groups ?? [], id)
  if (within.length === 0 || within.some((card) => !cards.includes(card))) chosenFrame.value = undefined
})
watch(viewId, () => (chosenFrame.value = pointedFrame.value = undefined))
/**
 * The frame under a mouse or a pen: the one whose name or button it is on (a name can stand above
 * its frame), else the innermost around it. A frame lets the pointer through to the canvas, so it
 * is found by where the pointer is.
 */
const pointedFrame = ref<string>()
let framePointing = 0
function onCanvasPointerMove(event: PointerEvent) {
  if (event.pointerType === 'touch' || (view.value.groups ?? []).length === 0) return
  const own = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-frame]')?.dataset.frame : undefined
  if (own !== undefined) {
    cancelAnimationFrame(framePointing)
    framePointing = 0
    pointedFrame.value = own
    return
  }
  if (framePointing !== 0) return
  const [canvas, x, y] = [event.currentTarget as HTMLElement, event.clientX, event.clientY]
  framePointing = requestAnimationFrame(() => {
    framePointing = 0
    let found: { id?: string; area: number } = { area: Infinity }
    for (const frame of canvas.querySelectorAll<HTMLElement>('[data-frame]')) {
      const box = frame.getBoundingClientRect()
      const area = box.width * box.height
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom && area < found.area) found = { id: frame.dataset.frame, area }
    }
    pointedFrame.value = found.id
  })
}
function onCanvasPointerLeave() {
  cancelAnimationFrame(framePointing)
  framePointing = 0
  pointedLine.value = pointedFrame.value = undefined
}
onBeforeUnmount(() => cancelAnimationFrame(framePointing))

// What this browser has selected is said to the others who have the workspace open (J134):
// the reader's own state, no change of the workspace, so a viewer's too. Said when it changes.
let selectionSaid = ''
watch(
  [selected, viewId],
  ([cards, view]) => {
    const said = cards.length > 0 ? `${view}\n${cards.join('\n')}` : ''
    if (said === selectionSaid) return
    selectionSaid = said
    sharing?.select(cards.length > 0 ? { view, cards: [...cards] } : undefined)
  },
  { immediate: true },
)

/** Whether a selected card stands in a frame: then "Ungroup" has something to do. */
const selectedGrouped = computed(() => selected.value.some((id) => view.value.groups?.some((group) => group.members.includes(id))))

// One card selected: its main actions in a bar of their own, at full size however far out the
// diagram is (its buttons on the card shrink with the zoom; WCAG 2.5.8), a finger's (40 px) where
// the pointer is one. While a line's form is open the bar waits: it lay over the form (#57).
const soleCard = computed(() => {
  if (frozen.value || selected.value.length !== 1) return undefined
  const node = nodes.value.find((n) => n.id === selected.value[0])
  if (!node || node.type !== 'object' || isStickyNote(node.data)) return undefined
  const data = node.data as { opens?: boolean; kind: ElementKind; external?: boolean; technology?: string; description?: string; inside?: string[] }
  // What the card says under its name, which zoomed far out it does not: its kind, what runs inside
  // a node (its card shows what it has room for, insideList.ts) and its description.
  const kind = cardType({ kind: data.kind, external: data.external === true, technology: data.technology })
  const inside = data.inside?.length ? `Inside: ${data.inside.join(', ')}` : undefined
  const about = [kind, inside, data.description?.replace(/\s+/g, ' ').trim()].filter(Boolean).join(' · ')
  return { id: node.id, opens: data.opens === true, about, lines: linesWaiting(node.id), data: node.data as ObjectNode['data'] }
})
/**
 * The labels of a card's lines that wait far out, with no room on the canvas (#69): what the bar
 * over it says of each, the card at its other end first ("To Recommendations: Gets suggestions from [gRPC]").
 */
function linesWaiting(card: string): string[] {
  const waiting = litPlaces.value?.waiting
  if (!waiting?.size) return []
  const name = (id: string) => workspace.value.model.objects.find((object) => object.id === id)?.name ?? ''
  // Its lines to the opened box's frame too (#72): the box is at their other end.
  const box = boundary.value?.name ?? ''
  const toFrame = boundaryLinks.value
    .filter((link) => link.other === card && waiting.has(frameLabelId(link.key)))
    .map((link) => (link.inwards ? `To ${box}: ${link.label}` : `From ${box}: ${link.label}`))
  return [
    ...links.value
      .filter((link) => waiting.has(link.id) && (link.from === card || link.to === card))
      .map((link) => (link.from === card ? `To ${name(link.to)}: ${link.label}` : `From ${name(link.from)}: ${link.label}`)),
    ...toFrame,
  ]
}
// Its "More actions" (cardMenu.ts), as the card's own button has them: Move into…, Change kind…
// and the rest a finger's size away while the card's own buttons are a few px (#57).
const soleCardMore = useTemplateRef<{ $el: HTMLElement }>('soleCardMore')
function soleCardMenu() {
  const card = soleCard.value
  if (!card) return []
  const tagsAt = () => {
    const corner = soleCardMore.value?.$el.getBoundingClientRect()
    return corner ? { x: corner.right, y: corner.bottom } : { x: window.innerWidth / 2, y: window.innerHeight / 3 }
  }
  const items = cardMenu({ id: card.id, data: card.data, umlHere: umlView.value || card.data.uml !== undefined, tagsAt }, canvasActions)
  // What the card's own chip has besides (J154): the chip waits for the pointer while this bar
  // shows, so that a selected card has one bar. In the toolbar's row "Icons" is in this list
  // rather than a button of its own, as "Connect to…" always is: the row has room for the card's
  // name, Delete and letting it go besides (#83).
  const changes = !frozen.value
  const own: CardMenuItem[] = [
    ...(changes && selectionBarInRow.value ? [{ id: 'icons', label: 'Icons', icon: ImagePlusIcon, run: iconsOfSoleCard }] : []),
    ...(changes ? [{ id: 'colour', label: 'Colour…', icon: PaletteIcon, run: () => (canvasActions.colourAsked!.value = card.id) }] : []),
    ...(changes ? [{ id: 'duplicate', label: 'Duplicate', icon: CopyIcon, run: () => canvasActions.copy(card.id) }] : []),
  ]
  return inGroups([...own, ...items])
}
/** Let the selected card go, from the bar in the toolbar's row: the toolbar comes back at once (#83). */
function letGoOfCard() {
  selectNext = []
  rebuildNodes()
}
// The bar stands beside the card, as the card is on the screen now (it follows a pan, a zoom, a
// drag): at most 24 px off it, above it first, then below, right or left (barPlace.ts). It never
// covers the card it is about, nor another card, any control on the canvas a finger presses or
// drags (FINGER_TARGETS), the card's own tools, the key or another panel over the canvas, nor a
// label of the card's own lines; a line it may lie over, and another line's label where no place
// clear of the labels is that near.
// Where no place is that near
// (a dense view), it stands further off (formPlace.ts) and its first line names the card, so
// the link to the card is not lost (#73). Only zoomed far out (below 0.9, CanvasControls.vue
// `is-far`), where the card's own buttons shrink below 24 px; nearer they are big enough, and
// the bar would stand on the cards around it.
/** What the bar keeps clear of on the canvas: the cards, and whatever a finger presses or drags there. */
const FINGER_TARGETS = [
  '.vue-flow__node',
  'button',
  '[role="button"]',
  '[role="switch"]',
  '[role="checkbox"]',
  'a[href]',
  'input',
  'select',
  'textarea',
  '.vue-flow__edge-textwrapper',
].join(', ')
const selectionBar = useTemplateRef<HTMLElement>('selectionBar')
const canvasRoot = useTemplateRef<HTMLElement>('canvasRoot')
// What a screen reader is told of the keys on a card (Vue Flow's description, which said the arrow
// keys move it); both of its texts, as it shows one or the other.
const CARD_KEY_TEXT = 'The arrow keys go to the next card that way; Shift and an arrow key move this one. Enter opens it, Space selects it, Tab goes on.'
const CARD_KEYS = { 'node.a11yDescription.default': CARD_KEY_TEXT, 'node.a11yDescription.keyboardDisabled': CARD_KEY_TEXT }
// The keyboard on the canvas (J174): the cards one stop with the arrow keys between them, Shift and
// an arrow key to move one, Tab into the bar over a selected card, the lines the next stop.
const canvasKeys = useCanvasKeys({
  canvas: computed(() => canvasRoot.value ?? undefined),
  bar: computed(() => selectionBar.value ?? undefined),
  barFor: () => (soleCard.value && selectionBarShown.value ? soleCard.value.id : undefined),
  enabled: () => playing.value === undefined,
  move: moveByKey,
})
const selectionBarStyle = ref<Record<string, string>>({ visibility: 'hidden' })
/** Whether the bar stands further off than beside its card: then its first line names the card (#73). */
const selectionBarNames = ref(false)
/**
 * Whether its buttons say their words where the pointer is a mouse's (#75): they do however low
 * the screen, and say their signs alone only where the bar with words has no place beside the
 * card and the bar without them has. On a touch screen the screen's size decides (the template).
 */
const selectionBarWords = ref(true)
/**
 * Whether the bar takes the row of the toolbar at the bottom of the canvas (#83): on a phone, where
 * the part a fit shows leaves no room near the card. The diagram tools give way while it is there, and come back when the card
 * is let go.
 */
const selectionBarInRow = ref(false)
/** Whether the bar over the selected card is drawn (the template's `v-if`). */
const selectionBarShown = computed(() => !!soleCard.value && !labelling.value && editing.value?.id !== soleCard.value.id)
/** Whether the diagram tools give way to the bar in their row. */
const toolsGiveWay = computed(() => selectionBarShown.value && selectionBarInRow.value)
const finePointer = useMediaQuery('(pointer: fine)')
/** Its buttons: a finger's height, and in the toolbar's row a little narrower, to leave the card's name its room (#83). */
const barButtonClass = computed(() => (selectionBarInRow.value ? 'min-w-8 pointer-coarse:h-10 pointer-coarse:min-w-9' : 'min-w-8 pointer-coarse:h-10 pointer-coarse:min-w-10'))
const barWordClass = computed(() => (selectionBarWords.value ? 'pointer-coarse:max-lg:sr-only pointer-coarse:[@media(max-height:700px)]:sr-only' : 'sr-only'))
/** What the bar was last placed for: the card, the bar and the panels, where they were. */
let selectionBarFor = ''
/** Between the bar in the toolbar's row and the canvas's sides, in px: the toolbar's `max-w-[calc(100%-2rem)]`. */
const ROW_EDGE = 16
const { pause: stopFollowing, resume: followCard } = useRafFn(
  () => {
    const bar = selectionBar.value
    const id = soleCard.value?.id
    const card = id === undefined ? undefined : document.querySelector<HTMLElement>(`.vue-flow__node[data-id="${CSS.escape(id)}"]`)
    const canvas = card?.closest('.vue-flow')
    if (!bar || !card || !canvas || !bar.parentElement) return
    if (!canvas.classList.contains('is-far')) {
      if (selectionBarStyle.value.display !== 'none') selectionBarStyle.value = { display: 'none' }
      selectionBarInRow.value = false
      selectionBarFor = ''
      return
    }
    // On a phone it takes the toolbar's row, a place of its own that names the card (#83): beside
    // the card the part a fit shows left it no room, and docked it lay over the key and the status.
    // Not while the toolbar holds a new box's form, nor on a canvas as narrow beside a lesson on a
    // wider screen, whose steps ask for "Add shape" with a card still selected (J120).
    if (narrow.value && coveredStrip(canvas.getBoundingClientRect().width) > 0 && !(addingKind.value && !floatAt.value)) {
      selectionBarInRow.value = true
      selectionBarNames.value = true
      // Its buttons' signs alone, with a mouse too: their words left the row no room for the name.
      selectionBarWords.value = false
      selectionBarFor = ''
      // Where the toolbar stands, as wide and high, so that it covers nothing the toolbar left in
      // sight: wider only where the toolbar is narrower than the card's whole name and the buttons.
      const [room, tools] = [bar.parentElement.getBoundingClientRect(), toolbar.value?.getBoundingClientRect()]
      if (!tools) return
      const name = bar.querySelector<HTMLElement>('[data-bar-line]')
      const style = getComputedStyle(bar)
      const rest = [...bar.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child !== name && child.tagName !== 'UL')
      const gap = parseFloat(style.columnGap) || 0
      const need =
        rest.reduce((sum, child) => sum + child.offsetWidth + gap, 1) +
        (name ? (name.firstElementChild as HTMLElement | null)?.scrollWidth ?? 0 : 0) +
        (name ? parseFloat(getComputedStyle(name).paddingLeft) + parseFloat(getComputedStyle(name).paddingRight) : 0) +
        parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
      const width = Math.min(room.width - 2 * ROW_EDGE, Math.max(tools.width, Math.ceil(need)))
      const left = Math.max(ROW_EDGE, Math.min(tools.left - room.left + (tools.width - width) / 2, room.width - ROW_EDGE - width))
      // To the half px the toolbar stands at (it is centred): rounded, the bar stood half a px past it.
      const px = (value: number) => `${Math.round(value * 2) / 2}px`
      const placed = { left: px(left), width: px(width), bottom: px(room.bottom - tools.bottom), minHeight: px(tools.height) }
      if (Object.entries(placed).some(([key, value]) => selectionBarStyle.value[key] !== value)) selectionBarStyle.value = placed
      return
    }
    if (selectionBarInRow.value) {
      selectionBarInRow.value = false
      selectionBarStyle.value = { visibility: 'hidden' }
    }
    // Its first place beside the card waits for the lines laid in the worker (a big diagram, the
    // tour's example): the labels of the card's lines, which it keeps clear of, move when they come,
    // and the bar with them, and the tour's card beside it (J63). Once placed, it follows the card.
    if (selectionBarStyle.value.visibility === 'hidden' && (layingLines.value || layingFrameLines.value)) return
    const [room, at] = [bar.parentElement.getBoundingClientRect(), card.getBoundingClientRect()]
    const panels = floatingPanels(canvas, room)
    const size = { width: bar.offsetWidth, height: bar.offsetHeight }
    // The card's own tools float over its top edge (J123). While the bar shows they wait (main.css
    // `.has-card-bar`, J169): the bar has what they have, and a selected card has one set of
    // actions. Only brought back by the keyboard or an open menu of theirs, the bar stands clear of them.
    const chipOf = card.querySelector('.card-tools')
    const chip = chipOf?.checkVisibility({ visibilityProperty: true }) ? chipOf.getBoundingClientRect() : undefined
    const tools = chip && chip.width > 0 && chip.height > 0 ? chip : undefined
    // The labels of the card's own lines, brought out by its selection to be read: they come a
    // moment after it (farLabels.ts), and the bar beside the card never lies over them.
    const ownLabels = [...canvas.querySelectorAll('.edge-label.is-lit .vue-flow__edge-textwrapper')]
      .map((label) => label.getBoundingClientRect())
      .filter((label) => label.width > 0 && label.height > 0)
    const asked = JSON.stringify([at, size, panels, room.width, room.height, tools, ownLabels])
    if (asked === selectionBarFor) return
    selectionBarFor = asked
    const box = (r: DOMRect) => ({ x: r.left - room.left, y: r.top - room.top, width: r.width, height: r.height })
    // What a finger presses or drags on the canvas: every other card, and every control drawn on
    // it outside the card: a frame's name and its button, a boundary's title, a port, a line's
    // label and its hints, a message of a sequence, a timing constraint (#57: one by one the bar
    // lay over a message's label, then a frame's name, and the press went to the bar). A control
    // that waits (zoomed far out) takes no room, nor does one hidden: the tools of the other cards
    // over their top edges, until the pointer is on them (they kept the bar 160 px off, #73). A
    // line is no place to press: the bar may lie over it, and beside its card over a line's label too.
    const targets = [...canvas.querySelectorAll(FINGER_TARGETS)].filter(
      (target) => target !== card && !card.contains(target) && !bar.contains(target) && !target.matches('.vue-flow__edge') && target.checkVisibility({ visibilityProperty: true }),
    )
    const shown = (elements: Element[]) => elements.map((target) => box(target.getBoundingClientRect())).filter((other) => other.width > 0 && other.height > 0)
    const isLabel = (target: Element) => target.matches('.vue-flow__edge-textwrapper')
    const [cards, labels] = [shown(targets.filter((target) => !isLabel(target))), shown(targets.filter(isLabel))]
    const own = ownLabels.map(box)
    // The bar as it stands beside the card, without the card's name (its line, where the card has
    // nothing more to say), and its width with the words of its buttons and with their signs alone:
    // a word takes its own width and the gap before it.
    const line = bar.querySelector<HTMLElement>('[data-bar-line]')
    const onlyName = selectionBarNames.value && !soleCard.value?.about && line
    const plain = { width: size.width, height: size.height - (onlyName ? onlyName.offsetHeight + (parseFloat(getComputedStyle(bar).rowGap) || 0) : 0) }
    const words = [...bar.querySelectorAll<HTMLElement>('[data-bar-word]')].reduce(
      (sum, word) => sum + (selectionBarWords.value ? word.offsetWidth : word.scrollWidth) + (parseFloat(getComputedStyle(word.parentElement!).columnGap) || 0),
      0,
    )
    const beside = (width: number) => {
      const near = placeBeside({ card: box(at), size: { width, height: plain.height }, cards, labels, own, tools: tools && box(tools), panels, room })
      return near && { middle: near, width, height: plain.height }
    }
    const [withWords, withSigns] = selectionBarWords.value ? [plain.width, plain.width - words] : [plain.width + words, plain.width]
    const near = finePointer.value ? beside(withWords) ?? (words > 0 ? beside(withSigns) : undefined) : beside(plain.width)
    let place = near
    if (!place) {
      // No place beside it: further off, clear of every label too, as near as there is room. Where
      // that bar with words finds no free place at all (a low screen), the narrower one may. Where
      // neither has one (the whole of a box on a phone), it may stand over a panel (the toolbar,
      // the key, the zoom buttons) rather than over a card: never over another card's name (#73).
      const far = (width: number, over: readonly ReturnType<typeof box>[]) => {
        const covers = (middle: { x: number; y: number }, others: readonly ReturnType<typeof box>[]) => {
          const b = { x: middle.x - width / 2, y: middle.y - size.height / 2, width, height: size.height }
          return others.some((c) => b.x < c.x + c.width && c.x < b.x + b.width && b.y < c.y + c.height && c.y < b.y + b.height)
        }
        const from = (ends: ReturnType<typeof box>[]) =>
          placeForm({ at: { x: at.left + at.width / 2 - room.left, y: at.top + at.height / 2 - room.top }, across: true, above: true, size: { width, height: size.height }, ends, cards: [...cards, ...labels], room, panels: over })
        // Clear of the card's own tools where there is room; where there is none (a low screen) it
        // may lie over them rather than over the next card: it holds what they do (J98).
        let middle = from([box(at), ...(tools ? [box(tools)] : [])])
        if (tools && covers(middle, cards)) {
          const without = from([box(at)])
          if (!covers(without, cards)) middle = without
        }
        return { middle, width, height: size.height, free: !covers(middle, [...cards, ...over]) }
      }
      const widths = finePointer.value && words > 0 ? [withWords, withSigns] : [finePointer.value ? withWords : plain.width]
      const tries = [...widths.map((width) => () => far(width, panels)), ...widths.map((width) => () => far(width, []))]
      let found: ReturnType<typeof far> | undefined
      for (const attempt of tries) {
        const tried = attempt()
        found ??= tried
        if (tried.free) {
          found = tried
          break
        }
      }
      // Clear of the cards nowhere (a dense part of a diagram): it docks where it lies on no other
      // card's name, nor on the card or its tools, over as little of the rest as it can (#82).
      if (!found!.free) {
        const names = [...canvas.querySelectorAll('.vue-flow__node [data-card-name]')]
          .filter((name) => !card.contains(name) && name.checkVisibility({ visibilityProperty: true }))
          .flatMap((name) => {
            const range = document.createRange()
            range.selectNodeContents(name)
            return [...range.getClientRects()].map(box).filter((line) => line.width > 0 && line.height > 0)
          })
        for (const width of widths) {
          const docked = placeDocked({ card: box(at), size: { width, height: size.height }, names, tools: tools && box(tools), covers: [...cards, ...labels, ...panels], room })
          if (docked) {
            found = { middle: docked, width, height: size.height, free: true }
            break
          }
        }
      }
      place = found!
    }
    selectionBarNames.value = !near
    selectionBarWords.value = !finePointer.value || place.width === withWords
    const style = { left: `${Math.round(place.middle.x - place.width / 2)}px`, top: `${Math.round(place.middle.y - place.height / 2)}px` }
    if (style.left !== selectionBarStyle.value.left || style.top !== selectionBarStyle.value.top) selectionBarStyle.value = style
  },
  { immediate: false },
)
// The bar comes where the pointer may be: over a frame's name, whose first click of a double-click
// selected the card (J79). It takes no press for as long as a double-click may take.
const selectionBarReady = ref(false)
/** Whether the bar shows the labels of the card's lines that wait (#69): folded for each card anew. */
const linesOpen = ref(false)
let selectionBarWaits: ReturnType<typeof setTimeout> | undefined
watch(
  () => soleCard.value?.id,
  (id) => {
    selectionBarStyle.value = { visibility: 'hidden' }
    selectionBarReady.value = false
    linesOpen.value = false
    clearTimeout(selectionBarWaits)
    selectionBarFor = ''
    if (id === undefined) stopFollowing()
    else {
      followCard()
      selectionBarWaits = setTimeout(() => (selectionBarReady.value = true), 500)
    }
  },
)

// The bar waits while the card's form is open (#80), and comes back placed anew, beside the card as it is now.
watch(
  () => editing.value?.id,
  (id) => {
    if (id === undefined) selectionBarFor = ''
  },
)

/** Where the card's own buttons would open a form: its top right corner on the screen. */
async function cardCornerOnScreen(id: string): Promise<Point> {
  const corner = (await cardNodeOnScreen(id))?.getBoundingClientRect()
  return corner ? { x: corner.right, y: corner.top } : { x: window.innerWidth / 2, y: window.innerHeight / 3 }
}
async function editSoleCard() {
  if (soleCard.value) startEditing(soleCard.value.id, await cardCornerOnScreen(soleCard.value.id))
}
async function iconsOfSoleCard() {
  if (soleCard.value) iconsOf.value = { id: soleCard.value.id, at: await cardCornerOnScreen(soleCard.value.id) }
}

// A box used elsewhere (on another view, in a flow) is not deleted at once: the delete says first
// what goes with it (J88), counted from the delete itself.
const deleting = ref<{ cards: string[]; title: string; text: string }>()

// Inside a box a card from outside its frame is not deleted there: Delete offers to leave it off
// this view (J94); so does a neighbour on a System Context view (J95), which would come back by
// itself. Parts selected with it are deleted after. A part keeps its Delete everywhere: on an added
// view it is left off with "Leave off this view" in its "More actions".
const leaving = ref<{ cards: string[]; rest: string[]; title: string }>()

function removeSelected(given?: string[] | Event) {
  const cards = Array.isArray(given) ? given : selected.value
  if (cards.length === 0 || frozen.value) return
  const off = view.value.scope === undefined && view.value.context === undefined ? [] : cards.filter((id) => canLeaveOff(workspace.value, viewId.value, id) && !holdsCard(workspace.value, viewId.value, id))
  if (off.length > 0) {
    const title = off.length === 1 ? `Leave "${objectName(off[0]!)}" off this view?` : `Leave ${off.length} cards off this view?`
    leaving.value = { cards: off, rest: cards.filter((id) => !off.includes(id)), title }
    return
  }
  return removeCardsOf(cards)
}

/** The line Delete deletes while no card is selected (#90): the chosen one, a connection of the model. */
const lineToDelete = computed(() => workspace.value.model.connections.find((c) => c.id === chosenLine.value))
/** What the toolbar's Delete deletes, in its title. */
const deleteTitle = computed(() => {
  if (viewingPast.value) return PAST
  const cards = selected.value
  if (cards.length > 0) return cards.length === 1 ? `Delete "${objectName(cards[0]!)}"` : `Delete ${cards.length} cards`
  const line = lineToDelete.value
  return line ? `Delete the line "${objectName(line.from)}" to "${objectName(line.to)}"` : 'Select the cards to delete first, or a line'
})
/** Delete, from the toolbar or the key: the selected cards, else the chosen line. */
function deleteSelection() {
  if (selected.value.length > 0 || frozen.value) return removeSelected()
  const line = lineToDelete.value
  if (!line) return
  dispatch({ type: 'connectionsRemoved', connections: [line.id] })
  chosenLine.value = undefined
}

function confirmLeaveOff() {
  const asked = leaving.value
  leaving.value = undefined
  if (!asked) return
  dispatch({ type: 'cardsLeftOff', view: viewId.value, objects: asked.cards })
  if (asked.rest.length > 0) return removeCardsOf(asked.rest)
}

function removeCardsOf(cards: string[]) {
  const impact = deletionImpact(workspace.value, viewId.value, cards)
  const text = impactText(impact, cards.length)
  if (text !== undefined && (impact.views > 0 || impact.steps > 0)) {
    deleting.value = { cards, title: cards.length === 1 ? `Delete "${objectName(cards[0]!)}"?` : `Delete ${cards.length} cards?`, text }
    return
  }
  return removeCardsNow(cards)
}

function confirmDelete() {
  const cards = deleting.value?.cards
  deleting.value = undefined
  if (cards) return removeCardsNow(cards)
}

async function removeCardsNow(cards: string[]) {
  if (frozen.value) return
  dispatch({ type: 'cardsRemoved', view: viewId.value, objects: cards })
  // Inside a box a card from outside its frame stays. Said after the change has closed the cards before it.
  await nextTick()
  if (cards.some((id) => Object.hasOwn(view.value.positions, id))) {
    showError('Cards outside the frame are deleted on their own diagram, not here.')
  }
}

// History: undo, redo and the timeline move along the change log. The diagram follows to where
// the change was made, so that it is seen to go or to come back.
const showHistory = ref(false)
const changes = computed(() =>
  history.value.log.map((entry, i) => ({
    text: (entry.by === 'agent' ? 'Agent: ' : '') + describeEvent(history.value.states[i]!, entry.event),
    at: entry.at,
    who: entry.who,
  })),
)

// Cards that a step in the history moves glide there, as after "Arrange"; the connectors step
// back for that moment, as their new routes would jump.
const travelling = ref(false)
let travelEnd: ReturnType<typeof setTimeout> | undefined

/** Whether a card stands on both views, at another place or with another size. */
function movesCards(before: typeof view.value, after: typeof view.value): boolean {
  return Object.entries(before.positions).some(([id, was]) => {
    const now = after.positions[id]
    if (!now) return false
    const [a, b] = [cardSize(before, id), cardSize(after, id)]
    return was.x !== now.x || was.y !== now.y || a.width !== b.width || a.height !== b.height
  })
}

/**
 * A panel holds the top right corner: the history, the comments, the hints, "Where used" (J88),
 * the tags (J12), the comparison with Docker Compose (J100) or the decisions (J101). One at a
 * time: each takes it from the others. The minimap and a flow's steps stay out of it then.
 */
const cornerTaken = computed(
  () =>
    showHistory.value || showComments.value || showHints.value || usagesShown.value || showTags.value || driftOf.value !== undefined || showDecisions.value,
)

// The minimap stands in the top right corner, over the canvas, while the diagram does not fit
// (J45): some card or frame out of sight. A card that is added or comes into a newly opened
// diagram under it counts as out of sight: the view then fits itself, and the minimap goes.
// On a flow (J13) the list of its steps takes that corner. A diagram with camera marks (J73)
// keeps it: the marks are on it.
const minimapRoom = computed(
  () => nodes.value.length > 0 && !cornerTaken.value && !flowView.value && !interactionView.value && !communicationView.value && !timingView.value,
)
/** Whether the whole diagram is in sight, as CanvasControls says. */
const diagramFits = ref(true)
const minimapKept = computed(() => minimapRoom.value && Object.keys(cameraMarks.value).length > 0)
const minimapShown = computed(() => minimapRoom.value && (minimapKept.value || !diagramFits.value))
// The history, the comments and the hints take the corner of "Where used" (J88); a box that is gone takes its panel along.
watch([showHistory, showComments, showHints, usagesShown], ([history, comments, hints, usages]) => {
  if (history || comments || hints || !usages) usagesOf.value = undefined
  // And the corner of the tags (J12).
  if (history || comments || hints || usages) showTags.value = false
})
watch(showTags, (shown) => {
  if (!shown) return
  showHistory.value = false
  showComments.value = false
  showHints.value = false
  usagesOf.value = undefined
  driftOf.value = undefined
  showDecisions.value = false
})
watch(viewId, () => (tagsOfBox.value = undefined))
// The comparison with a Compose file goes when the box does, or another panel takes its corner.
watch(
  [showHistory, showComments, showHints, showTags, showDecisions, () => driftOf.value && workspace.value.model.objects.some((o) => o.id === driftOf.value!.box)],
  ([history, comments, hints, tags, decisions, there]) => {
    if (history || comments || hints || tags || decisions || !there) driftOf.value = undefined
  },
)
// Any other panel of the corner takes it from the decisions (J101).
watch([showHistory, showComments, showHints, usagesOf, showTags, driftOf], (now) => {
  if (now.some(Boolean)) showDecisions.value = false
})
/** Closes the panel in the top right corner, whichever it is. */
function closeCorner() {
  showHistory.value = showComments.value = showHints.value = showTags.value = showDecisions.value = false
  usagesOf.value = undefined
  driftOf.value = undefined
}
/** The list of a flow's steps with the space around it, in px of the screen, as it is now: as the minimap's room. */
const flowStepsSize = useElementSize(() => (flowSteps.value ?? interactionPanel.value)?.$el as HTMLElement | undefined, undefined, { box: 'border-box' })
const flowStepsRoom = computed(() => {
  const element = (flowSteps.value ?? interactionPanel.value)?.$el as HTMLElement | undefined
  if (!element || flowStepsSize.width.value === 0) return undefined
  // It stands at the right, 12 px in, and as far down as its top.
  return { width: flowStepsSize.width.value + 24, height: element.offsetTop + flowStepsSize.height.value + 12 }
})
/**
 * The minimap with the space around it, in px of the screen. A phone shows no minimap
 * (`max-sm:hidden`): there it takes no room, and a fit keeps no card from its corner (#82).
 */
const MINIMAP_ROOM = { width: 210, height: 150 }
/** A flow's steps or the messages of an interaction stand in the top right corner of this view. */
const cornerPanelShown = computed(() => (flowView.value || interactionView.value || communicationView.value || timingView.value) && !cornerTaken.value)
/**
 * The diagram the canvas is told is open (CanvasControls shows it whole when a card is out of
 * sight): once the panel in its corner is measured, a frame after it is drawn, so that the fit
 * keeps the cards beside it. Told at once, the canvas fitted a sequence diagram as if its
 * list of messages were not there, and on a tablet the list covered half of it (#43). Unset until
 * then on a reload onto such a diagram, which the canvas had decided about as soon as its cards
 * were there, with the list unmeasured: the list covered "Shop" and "Order" (#44).
 */
const cameraView = ref<string>()
watch(
  [viewId, () => !cornerPanelShown.value || flowStepsRoom.value !== undefined],
  ([id, measured]) => {
    if (measured) cameraView.value = id
  },
  { immediate: true },
)
/** The camera marks of the open diagram (J73), kept by CanvasMarks and drawn on the minimap. */
const cameraMarks = ref<CameraMarks>({})
const marksLit = ref(false)

// Starting over: everything in the workspace and its change log go, on the server, and the
// editor is back on the empty Overview. The workspace itself stays, with its name and members.
const canClear = computed(
  () =>
    history.value.log.length > 0 ||
    store.workspace.value.model.objects.length > 0 ||
    store.workspace.value.model.connections.length > 0,
)

async function clearWorkspace() {
  if (frozen.value) return
  labelling.value = null
  stopAdding()
  editing.value = undefined
  iconsOf.value = undefined
  showHistory.value = false
  try {
    await store.clear()
  } catch (failure) {
    showError(`The workspace was not cleared. ${failureText(failure)}`)
    return
  }
  if (viewId.value !== ROOT_VIEW_ID || props.viewId !== undefined) router.replace(viewPath(ROOT_VIEW_ID, ROOT_VIEW_ID))
}

/** `confirm`: asked by an agent, which a lock does not hold back. */
function travel(to: number, confirm = false) {
  if (locked.value && !confirm) return undefined
  const from = history.value.cursor
  const before = { view: view.value, id: viewId.value }
  const saved = confirm ? store.goToSaved(to) : store.goTo(to)
  const now = history.value.cursor
  if (now === from) return saved
  if (viewId.value === before.id && movesCards(before.view, view.value)) {
    travelling.value = true
    clearTimeout(travelEnd)
    travelEnd = setTimeout(() => (travelling.value = false), GLIDE)
  }
  labelling.value = null
  // Going back: the nearest change that was undone. Going forward: the last one applied.
  const entry = history.value.log[now < from ? now : now - 1]
  const target = entry && eventView(entry.event)
  if (target === undefined || target === viewId.value) return saved
  const exists = openView(store.workspace.value, target).views.some((v) => v.id === target)
  if (exists) {
    const navigated = router.replace(viewPath(target, ROOT_VIEW_ID))
    if (saved) return Promise.all([saved, navigated]).then(([ok]) => ok)
  }
  return saved
}
/** The timeline of the history, or a change picked in its list (J149): going back there is viewing the past. */
function lookBack(position: number) {
  const done = travel(position)
  if (history.value.cursor < history.value.log.length) viewingPast.value = true
  return done
}
/** "Back to now" (J149): the last change, and the editor edits again. */
function backToNow() {
  travel(history.value.log.length)
}
/** "Restore this version" (J149): asks first, with how many later changes go. */
const restoring = ref(false)
const laterChanges = computed(() => history.value.log.length - history.value.cursor)
function restoreVersion() {
  restoring.value = false
  if (locked.value || !viewingPast.value) return
  store.restore()
  viewingPast.value = false
}
/** The change the past shows, for the bar over the canvas (J149): its time, none at the start. */
const pastAt = computed(() => {
  const entry = history.value.log[history.value.cursor - 1]
  return entry && new Date(entry.at).toLocaleTimeString()
})
/** A step back or on along the history, said in words (J125). */
function step(by: -1 | 1) {
  // Where the workspace starts (an example it was made from, J175) is as far back as undo goes.
  if (by < 0 && !store.canUndo.value) return undefined
  const from = history.value.cursor
  const entry = changes.value[by < 0 ? from - 1 : from]
  const done = travel(from + by)
  if (entry && history.value.cursor !== from) sayChange(`${by < 0 ? 'Undid' : 'Redid'}: ${entry.text}`)
  return done
}
const undo = () => step(-1)
const redo = () => step(1)

// What undo, redo and Arrange changed, said for a moment over the canvas (J125): a change seen
// only as cards that glide, or a line that is gone, is easily missed. It takes no focus.
const changeNote = shallowRef<{ text: string; undoes?: number; undoLabel?: string }>()
const CHANGE_NOTE_FOR = 5000
let changeNoteEnd: ReturnType<typeof setTimeout> | undefined
/** `undoes`: the cursor of the change its "Undo" takes back; `undoLabel`: what that Undo says it does. */
function sayChange(text: string, undoes?: number, undoLabel = 'Undo arranging') {
  changeNote.value = { text, undoes, undoLabel }
  holdChangeNote(false)
}
/**
 * Every delete answers with the same chip and its Undo (#90): a card, a line, a frame, a view,
 * several at once, from the toolbar, a key, a menu or an agent. `was`: the history before the
 * change; nothing is said when it was not logged.
 */
function sayDeleted(was: History) {
  const now = history.value
  if (now === was || now.cursor === 0 || now.cursor !== now.log.length) return
  const text = deletedText(now.states[now.cursor - 1]!, now.log[now.cursor - 1]!.event)
  if (text !== undefined) sayChange(text, now.cursor, 'Undo deleting')
}
/** Held while the pointer or the keyboard is on it, so its "Undo" does not go away under it. */
function holdChangeNote(held: boolean) {
  clearTimeout(changeNoteEnd)
  if (!held) changeNoteEnd = setTimeout(() => (changeNote.value = undefined), CHANGE_NOTE_FOR)
}
const changeNoteUndo = useTemplateRef<{ $el: HTMLElement }>('changeNoteUndo')
const redoButton = useTemplateRef<{ $el: HTMLElement }>('redoButton')
function undoFromNote() {
  const was = changeNote.value
  const keyboard = changeNoteUndo.value?.$el === document.activeElement
  if (was?.undoes === undefined || history.value.cursor !== was.undoes) {
    changeNote.value = undefined
    return
  }
  undo()
  // Its button is gone: the keyboard goes on from Redo, what comes next.
  if (keyboard) void nextTick(() => redoButton.value?.$el.focus())
}

// Locking leaves what was open to change something, and the history: going along it is a change too.
watch(locked, (now) => {
  if (!now) return
  stopAdding()
  editing.value = undefined
  iconsOf.value = undefined
  groupEditing.value = undefined
  grouping.value = false
  labelling.value = null
  closeQuickMenu()
  showHistory.value = false
})

// Viewing the past (J149) leaves what was open to change something; the history stays open.
watch(viewingPast, (now) => {
  if (!now) return
  stopAdding()
  editing.value = undefined
  iconsOf.value = undefined
  groupEditing.value = undefined
  grouping.value = false
  labelling.value = null
  connectingFrom.value = undefined
  closeQuickMenu()
})

// The tour (J63, TourGuide.vue): it is told on the example, in a workspace of its own that it
// makes and loads it into (#92), and follows what is done here to know when a step was answered.
const tour = ref<InstanceType<typeof TourGuide>>()
/** Nothing was ever done in this workspace: the tour starts by itself there, once in a browser. Not where a course opened (Tutorial 2/11). */
const fresh = !guest && !readOnly && !viewer && store.workspace.value.model.objects.length === 0 && history.value.log.length === 0 && !bookmarkInWorkspace(workspaceKey)
/** The tour makes a workspace of its own: not for a guest in somebody else's, nor in the viewer (J80). */
const tourOffered = !guest && !readOnly
/** The diagrams of the example the tour opens, by what they are to it, while the example is there. */
const tourViews = computed(() => {
  const box = workspace.value.model.objects.find((object) => object.name === TOUR_BOX)
  const views: Partial<Record<TourPlace, string>> = { overview: ROOT_VIEW_ID, inside: box && `inside-${box.id}` }
  return views
})
const tourScene = computed<TourScene>(() => ({
  at: (Object.keys(tourViews.value) as TourPlace[]).find((place) => tourViews.value[place] === viewId.value) ?? 'elsewhere',
  objects: workspace.value.model.objects.length,
  connections: workspace.value.model.connections.length,
  typing: labelling.value !== null,
}))
/** The workspace the tour is told in, made empty: the tour loads the example into it there. */
async function tourMake(): Promise<string> {
  return (await workspaceList.create(TOUR_WORKSPACE)).id
}
/** Opens a workspace for the tour; whether it was (an agent connected here asks first, J7). */
async function tourOpen(id: string): Promise<boolean> {
  return (await router.push(`/w/${id}`)) === undefined
}
/** Takes the example's workspace away when the tour leads back to the user's own. */
const tourDrop = (id: string) => workspaceList.remove(id)
// The toolbar stands in the middle, and keeps to the screen. Its width is the same with a card
// selected or none (Group and Delete are always there, #71), so no button moves under the pointer.
const toolbar = useTemplateRef<HTMLElement>('toolbar')
// On a phone a panel beside the canvas opens below the view's title row (#81, main.css
// `.side-panel`): where the row ends, in px of the canvas, as `--title-below`. It is one row or two
// (the box's name in a row of its own, #70).
const titleRow = useTemplateRef<{ $el: HTMLElement }>('titleRow')
const titleBelow = ref<string>()
useResizeObserver(
  () => titleRow.value?.$el,
  ([entry]) => {
    const room = toolbar.value?.parentElement
    if (entry && room) titleBelow.value = `${Math.round(entry.target.getBoundingClientRect().bottom - room.getBoundingClientRect().top)}px`
  },
)
/** "Add shape" asked to open from elsewhere: N or / (J41), the empty workspace (J21). */
const shapesAsked = shallowRef<{ byKey: boolean }>()
const { width: toolbarWidth, height: toolbarHeight } = useElementSize(toolbar, undefined, { box: 'border-box' })
// A new box's form grows the toolbar upwards over the canvas (J127): where it lies, in px of the
// canvas, so that the view moves the cards under it clear of it (CanvasControls `cover`).
const formCover = computed(() => {
  const bar = toolbar.value
  const canvas = bar && addingKind.value && !floatAt.value && toolbarHeight.value > 0 ? document.querySelector<HTMLElement>('.vue-flow') : null
  if (!bar || !canvas) return undefined
  const [at, room] = [bar.getBoundingClientRect(), canvas.getBoundingClientRect()]
  return { x: at.left - room.left, y: at.top - room.top, width: at.width, height: at.height }
})
const toolbarRoom = useElementSize(() => toolbar.value?.parentElement ?? undefined).width
const toolbarStyle = computed(() => {
  const [width, room] = [toolbarWidth.value, toolbarRoom.value]
  const bar = toolbar.value
  // Only the tools: a new box's form and the locked toolbar stand in the middle as they are.
  if (room === 0 || !bar || locked.value || (addingKind.value && !floatAt.value)) return undefined
  // On a wider screen the zoom buttons stand bottom right (CanvasControls.vue): it keeps clear of
  // them, left of the middle where it needs to (a desktop at 1024 px with its words beside the signs).
  const EDGE = 16
  const canvas = bar.parentElement!.getBoundingClientRect()
  const zoom = room >= 640 ? bar.parentElement!.querySelector('[aria-label="Zoom out"]')?.parentElement?.getBoundingClientRect() : undefined
  const right = zoom ? zoom.left - canvas.left - 8 : room - EDGE
  return { left: `${Math.max(EDGE, Math.min(room / 2 - width / 2, right - width))}px`, translate: 'none' }
})

/** The cards a step of the tour asks to work on, brought near on a phone (CanvasControls). */
const tourNear = shallowRef<{ ids: string[]; room: number; most?: number }>()
async function tourBringNear(names: string[], room: number, most?: number) {
  // The example the tour just loaded is drawn on the next turn.
  await nextTick()
  const ids = names.flatMap((name) => workspace.value.model.objects.filter((object) => object.name === name && nodes.value.some((node) => node.id === object.id)).map((object) => object.id))
  if (ids.length === 0) return
  tourNear.value = { ids, room, ...(most !== undefined && { most }) }
  await nextTick()
}

/** Selects a card of the example for a step of the tour, by its name. */
async function tourSelect(name: string) {
  await nextTick()
  const id = workspace.value.model.objects.find((object) => object.name === name && nodes.value.some((node) => node.id === object.id))?.id
  if (id === undefined) return
  selectNext = [id]
  rebuildNodes()
  await nextTick()
}

/** Opens the diagram a step of the tour is about; stays where it is when that is not there. */
async function tourGo(where: TourPlace) {
  const to = tourViews.value[where]
  if (to) await router.push(viewPath(to, ROOT_VIEW_ID))
}
/** Asks the canvas to show the whole diagram (CanvasControls), for a step that opened a small one. */
const tourWhole = shallowRef<object>()
async function tourShowWhole() {
  await nextTick()
  // A flow's list of steps is measured after it is drawn: the fit keeps the diagram beside it.
  if (flowView.value) await until(flowStepsRoom).toBeTruthy({ timeout: 1000 })
  tourWhole.value = {}
  await nextTick()
}

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  // Escape leaves a quiz's pick mode (Tutorial 2/11), before anything else it would do.
  if (event.key === 'Escape' && lesson.picking.value) {
    lesson.picking.value = false
    return
  }

  // Typed while the form of a line drawn by "Connect to…" is on its way: its label.
  const nowhere = event.target === document.body || (event.target instanceof Element && event.target.closest('[role=dialog][data-state=closed]'))
  if (typedAhead && nowhere && !event.ctrlKey && !event.metaKey && !event.altKey) {
    if (event.key === 'Escape') {
      typedAhead = undefined
      labelling.value = null
    } else if (event.key === 'Enter') typedAhead.commit = true
    else if (event.key === 'Backspace') typedAhead.text = typedAhead.text.slice(0, -1)
    else if (event.key.length === 1) typedAhead.text += event.key
    else return
    event.preventDefault()
    return
  }
  // Escape leaves the icons, wherever the cursor is.
  if (event.key === 'Escape' && iconsOf.value) {
    iconsOf.value = undefined
    return
  }
  // The search opens from anywhere, a field included.
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    searching.value = true
    return
  }
  // A modal dialog (the tour's welcome) has the keys while the page waits behind it.
  if (event.target instanceof Element && event.target.closest('[aria-modal=true]')) return
  // A field being typed in keeps its own undo and its own Delete.
  const field = 'input:not([type=range], [type=checkbox]), textarea, select, [contenteditable]'
  if (event.target instanceof Element && event.target.matches(field)) return
  // Playing a flow (J13): the arrow keys go on and back, Escape stops. A locked workspace plays too.
  if (playing.value !== undefined && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }
    const by = keys[event.key]
    const to = by === undefined ? undefined : playing.value + by
    if (to !== undefined || event.key === 'Escape') {
      event.preventDefault()
      play(event.key === 'Escape' ? undefined : to)
      return
    }
  }
  // Escape closes the form that is open, wherever the cursor went (J127); a dialog or menu keeps its own.
  if (event.key === 'Escape' && (labelling.value !== null || editing.value || addingKind.value) && !(event.target instanceof Element && event.target.closest('[role=dialog], [role=menu]'))) {
    if (labelling.value !== null) labelling.value = null
    else if (editing.value) editing.value = undefined
    else stopAdding()
    return
  }
  // Escape closes the panel in the top right corner, as its button does; a dialog or menu keeps its own.
  if (event.key === 'Escape' && cornerTaken.value && !(event.target instanceof Element && event.target.closest('[role=dialog], [role=menu]'))) {
    closeCorner()
    return
  }
  // On the line with the focus (J37): Enter opens its form, Delete deletes it. The line itself, not its marker of hints.
  const onLine = event.target instanceof Element && event.target.matches('.vue-flow__edge') && !event.ctrlKey && !event.metaKey && !event.altKey
  const lineKeyed = event.key === 'Enter' ? 'enter' : event.key === 'Delete' || event.key === 'Backspace' ? 'delete' : undefined
  const lineId = onLine ? (event.target as Element).getAttribute('data-id') : null
  if (lineId && lineKeyed) {
    event.preventDefault()
    lineKey(lineId, lineKeyed)
    return
  }
  // Enter opens the card with the focus, Alt+↑ goes up a level: as the magnifier and the breadcrumb do.
  if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey && event.target instanceof HTMLElement && event.target.matches('.vue-flow__node')) {
    const card = nodes.value.find((node) => node.id === (event.target as HTMLElement).dataset.id)
    if (card?.type === 'object' && (card.data as { opens?: boolean }).opens) {
      event.preventDefault()
      open(card.id)
      return
    }
  }
  if (event.key === 'ArrowUp' && event.altKey && !event.ctrlKey && !event.metaKey) {
    const up = trail.value.at(-2)
    if (up) {
      event.preventDefault()
      goUp()
      void router.push(viewPath(up.viewId, ROOT_VIEW_ID))
    }
    return
  }
  // "C" places a comment (J17): that is no change, a locked workspace takes it too.
  if (!readOnly && !viewer && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'c') {
    comments.placing.value = !comments.placing.value
    return
  }
  // The other keys change the workspace.
  if (locked.value) return
  const key = event.key.toLowerCase()
  // Viewing the past (J149): undo and redo step along the log as ever; nothing else changes it.
  if (viewingPast.value && !((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y'))) return
  if (event.ctrlKey || event.metaKey) {
    // Copy the selection: before the browser takes the key for a bookmark.
    const copy = key === 'd' && selected.value.length > 0 ? () => copyCards(selected.value) : undefined
    // Group the selection; with only cards from outside the frame selected, say why not.
    const group =
      key !== 'g' || selected.value.length === 0
        ? undefined
        : selectedGroupable.value.length > 0
          ? () => (grouping.value = true)
          : () => showError(groupTitle.value)
    const step = key === 'z' ? (event.shiftKey ? redo : undo) : key === 'y' ? redo : (copy ?? group)
    if (!step) return
    event.preventDefault()
    step()
  } else if (event.altKey) {
    return
  } else if (key === 'delete' || key === 'backspace') {
    // A message or fragment of a sequence diagram (J107), a state change, message or constraint of a timing diagram (J115), else the selected cards.
    if (interactionSelected.value) removeInteractionItem()
    else if (timingSelected.value) removeTimingItem()
    else deleteSelection()
  } else if (key === 'a' && event.shiftKey) {
    // The same as the button: canvas/shortcuts.ts lists the keys for the legend. Not A alone: a
    // letter that changes the whole diagram is too easily pressed by mistake (WCAG 2.1.4).
    void arrange()
  } else if (key === 'n' || key === '/') {
    event.preventDefault()
    shapesAsked.value = { byKey: true }
  }
})

// Export: the diagram as the canvas shows it, every card, connector and frame, wherever the view is
// panned to. A connector runs along its route to the cards' outlines, as canvas/ConnectionEdge.vue draws it.
/** The diagrams as they are now, for the viewer (J80), opening on the one on screen. */
const workspaceList = useWorkspaces()
const { workspaces, load: loadWorkspaces } = workspaceList
function viewerFile(): DiagramFile {
  const name = store.name ?? workspaces.value.find((known) => known.id === workspaceKey)?.name ?? title.value
  return { name, view: viewId.value, workspace: workspace.value }
}

/**
 * A card where the canvas draws it: a sequence diagram's where the sequence puts it (J97), a port
 * of the opened box on its frame (J109).
 */
function drawnCard(id: string): Box {
  return { ...(sequence.value?.cards[id] ?? interactionLaid.value?.cards[id] ?? timingLaid.value?.cards[id] ?? framePortPlaces.value.get(id)?.at ?? view.value.positions[id]!), ...cardSize(view.value, id) }
}

/** A connector as the canvas draws it: along its route, else with one bend, to the cards' outlines; the route when it has one. */
function drawnConnector(link: { id: string; from: string; to: string }): { points: Point[]; routed?: { route: readonly Point[]; labelAt?: Point } } {
  const [from, to] = [drawnCard(link.from), drawnCard(link.to)]
  const drawn = routes.value.get(link.id)
  const routed = drawn !== undefined && joins(drawn.route, from, to)
  const shape = (id: string) => nodes.value.find((node) => node.id === id)?.data.shape
  const points = toOutlines(routed ? drawn.route : elbow(from, to), { ...from, shape: shape(link.from) }, { ...to, shape: shape(link.to) })
  return { points, ...(routed && { routed: drawn }) }
}

/** The points a message of a sequence diagram (J107) runs through: one to itself a loop. */
function messagePoints(message: { direction: 'left' | 'right' | 'self'; x1: number; x2: number; y: number }): Point[] {
  return (
    message.direction === 'self'
      ? [
          { x: message.x1, y: message.y },
          { x: message.x1 + SELF_MESSAGE.width, y: message.y },
          { x: message.x1 + SELF_MESSAGE.width, y: message.y + SELF_MESSAGE.height },
          { x: message.x1, y: message.y + SELF_MESSAGE.height },
        ]
      : [
          { x: message.x1, y: message.y },
          { x: message.x2, y: message.y },
        ]
  )
}

function exportScene(): Scene {
  // As the canvas draws it (`drawnCard`, `drawnConnector`).
  const box = drawnCard
  const told = sequence.value
  const laid = interactionLaid.value
  const timed = timingLaid.value
  const connectors = links.value.flatMap((link): SceneConnector[] => {
    if (!Object.hasOwn(view.value.positions, link.from) || !Object.hasOwn(view.value.positions, link.to)) return []
    const { points, routed: drawn } = drawnConnector(link)
    const routed = drawn !== undefined
    const line = routePath(points)
    const corner = routed ? drawn.labelAt : undefined
    const labelAt =
      corner && link.label
        ? { x: corner.x + labelSize(link.label).width / 2, y: corner.y + labelSize(link.label).height / 2 }
        : { x: line.labelX, y: line.labelY }
    return [{ path: line.path, points, label: link.label, labelAt, ...(link.colour && { colour: link.colour }), ...(link.line && { line: link.line }), ...(link.lifted && { lifted: true }), ...(link.uml && { uml: link.uml }), ...(link.sysml && { sysml: link.sysml }) }]
  })
  for (const message of told?.messages ?? []) {
    const points = [
      { x: message.x1, y: message.y },
      { x: message.x2, y: message.y },
    ]
    connectors.push({
      path: `M ${message.x1} ${message.y} H ${message.x2}`,
      points,
      label: message.label,
      labelAt: { x: message.labelBox.x + message.labelBox.width / 2, y: message.labelBox.y + message.labelBox.height / 2 },
      ...(message.reply && { line: 'dashed' as const }),
    })
  }
  // A UML sequence diagram's messages (J107): a reply and a create dashed; one to itself a loop.
  for (const message of laid?.messages ?? []) {
    const points = messagePoints(message)
    connectors.push({
      path: `M ${points.map((p) => `${p.x} ${p.y}`).join(' L ')}`,
      points,
      label: message.text,
      labelAt: { x: message.labelBox.x + message.labelBox.width / 2, y: message.labelBox.y + message.labelBox.height / 2 },
      ...((message.kind === 'reply' || message.kind === 'create') && { line: 'dashed' as const }),
    })
  }
  // A UML timing diagram's messages (J115): at their times, from line to line; a reply and a create dashed.
  for (const message of timed?.messages ?? []) {
    connectors.push({
      path: `M ${message.points.map((p) => `${p.x} ${p.y}`).join(' L ')}`,
      points: message.points,
      label: message.text,
      labelAt: { x: message.labelBox.x + message.labelBox.width / 2, y: message.labelBox.y + message.labelBox.height / 2 },
      ...((message.kind === 'reply' || message.kind === 'create') && { line: 'dashed' as const }),
    })
  }
  for (const link of boundaryLinks.value) {
    connectors.push({ path: link.path, points: [], label: link.label || undefined, labelAt: { x: link.labelX, y: link.labelY }, toFrame: true })
  }
  return {
    title: fullTitle.value,
    file: title.value,
    cards: nodes.value.map((node) => ({ ...box(node.id), ...node.data, ...(perspectiveFaded.value.has(node.id) && { faded: true }) })),
    // What the view leaves off (J94).
    ...(leftOff.value.length > 0 && { leftOff: leftOff.value.map((each) => each.name) }),
    // The workspace's own icons (#104), with whose they are.
    ...(workspace.value.iconSets?.length && {
      customIcons: Object.fromEntries(workspace.value.iconSets.flatMap((set) => Object.entries(set.icons).map(([name, svg]) => [`${set.prefix}:${name}`, { svg, credit: iconSetInWords(set) }]))),
    }),
    connectors,
    tethers: tethers.value.map(({ from, to }) => ({ from, to })),
    ...(told && { lifelines: told.lifelines.map(({ x, top, bottom }) => ({ x, top, bottom })) }),
    ...(laid && {
      lifelines: laid.lifelines.map(({ x, top, bottom }) => ({ x, top, bottom })),
      interaction: {
        fragments: laid.fragments,
        activations: laid.activations,
        destroyed: laid.lifelines.filter((l) => l.destroyed).map((l) => ({ x: l.x, y: l.bottom })),
        events: interactionEvents.value.map(({ x, y, name }) => ({ x, y, name })),
      },
    }),
    ...(timed && { timing: { bands: timed.bands, constraints: timed.constraints, axis: timed.axis } }),
    boundary: boundary.value,
    ...(enclosure.value && {
      enclosing: { name: enclosure.value.name, kind: enclosure.value.kind, tag: enclosure.value.tag, x: enclosure.value.x, y: enclosure.value.y, width: enclosure.value.width, height: enclosure.value.height },
    }),
    // Outer frames first (`groupFrames` keeps that order), so the export draws them under the frames in them.
    groups: groupFrames.value.map(({ name, type, style, colour, opacity, x, y, width, height }) => ({
      name,
      ...(type && { type }),
      ...(style && { style }),
      ...(colour && { colour }),
      ...(opacity !== undefined && { opacity }),
      x,
      y,
      width,
      height,
    })),
    // The picture draws classifiers and the ends of UML relationships as the canvas does (issue #41).
    key: { ...diagramKey.value, decisions: undefined, relationships: links.value.some((link) => !link.uml) && !flowView.value },
    meanings: keyMeanings.value,
  }
}

/**
 * What the canvas draws, by the ids of the workspace (#42): every card, the frame of the opened box
 * and the box around it, the frames of the groups, every line as `exportScene` draws it; a sequence
 * diagram's lifelines, messages and fragments. XMI writes it as UML's diagram interchange.
 */
function drawnView(): DiagramLayout {
  const size = ({ x, y, width, height }: Box): DrawnBox => ({ x, y, width, height })
  const boxes: Record<string, DrawnBox> = Object.fromEntries(nodes.value.map((node) => [node.id, size(drawnCard(node.id))]))
  const about = framed.value?.about
  if (about && boundary.value) boxes[about.id] = size(boundary.value)
  const around = enclosure.value && enclosingOf(workspace.value, viewId.value)
  if (around && enclosure.value) boxes[around.box.id] = size(enclosure.value)
  for (const group of groupFrames.value) boxes[group.id] = size(group)
  const placed = (id: string) => Object.hasOwn(view.value.positions, id)
  const lines = [
    ...links.value.filter((link) => placed(link.from) && placed(link.to)).map((link) => ({ from: link.from, to: link.to, points: drawnConnector(link).points })),
    ...(about ? boundaryLinks.value.map((link) => ({ from: link.inwards ? link.other : about.id, to: link.inwards ? about.id : link.other, points: [...link.points] })) : []),
  ]
  const laid = interactionLaid.value
  if (!laid) return { boxes, lines }
  return {
    boxes,
    lines,
    lifelines: Object.fromEntries(laid.lifelines.flatMap((lifeline) => {
      const head = laid.cards[lifeline.id]
      return head ? [[lifeline.id, { x: head.x, y: head.y, width: head.width, height: Math.max(head.height, lifeline.bottom - head.y) }]] : []
    })),
    messages: Object.fromEntries(laid.messages.map((message) => [message.id, messagePoints(message)])),
    fragments: Object.fromEntries(laid.fragments.map((fragment) => [fragment.id, size(fragment.box)])),
  }
}

// The key lists only what is on the diagram. A box that is a UML classifier is listed as one (J89),
// a person that is an actor as an actor (UML 3/15), a sticky note as a note (J92).
const keyKinds = computed(() =>
  KINDS.filter((kind) =>
    nodes.value.some((n) => n.data.kind === kind && !(kind === 'box' && (n.data.uml || n.data.sysml || isStickyNote(n.data))) && !(kind === 'person' && n.data.uml?.metaclass === 'Actor')),
  ),
)

/** The icon library, for the names of the icons in the key; asked for only when a card has icons. */
const iconLibrary = computed(() => (nodes.value.some((node) => node.data.icons.length > 0) ? useTechIcons().value : undefined))

/**
 * What the key lists (J92): every colour, shape, icon and line on the diagram, each once. The
 * canvas and the export draw the same list (export/key.ts); an agent reads it (`read_diagram`).
 */
const diagramKey = computed((): DiagramKey => {
  const cards = nodes.value.map((node) => node.data)
  const plain = cards.filter((card) => !isStickyNote(card))
  const shapes = new Map(plain.flatMap((card) => (card.shape && !card.uml && !card.sysml ? [[`${card.kind}:${card.shape}`, { kind: card.kind, shape: card.shape }]] : [])))
  const lines = flowView.value || communicationView.value ? [] : links.value
  // SysML v2 (J140): what of its notation the diagram shows.
  const sysmlCards = plain.filter((card) => card.sysml !== undefined)
  const sysmlDrawn = sysmlCards.filter((card) => drawnAsSysml(card))
  const sysmlKey = {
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
    relationships: SYSML_CONNECTION_METACLASSES.filter((kind) => lines.some((link) => !link.uml && link.sysml?.metaclass === kind)),
    // Behaviour (SysML 6/10): its control nodes, an action's pins, a guard on a line.
    nodes: SYSML_CONTROL_NODES.filter((node) => sysmlCards.some((card) => !card.uml && !card.shape && card.sysml!.metaclass === node)),
    // SysML 4/10: the diamond of an n-ary connection.
    junctions: sysmlCards.some((card) => !card.uml && !card.shape && isInterconnectionJunction(card.sysml!.metaclass)),
    carried: lines.some((link) => !link.uml && (link.sysml?.flows?.length ?? 0) > 0),
    pins: sysmlDrawn.some((card) => (card.sysml!.parameters?.length ?? 0) > 0) || sysmlCards.some((card) => isSysmlPin(card.sysml)),
    guards: lines.some((link) => !link.uml && link.sysml?.guard !== undefined),
    signals: (['SendActionUsage', 'AcceptActionUsage'] as const).filter((metaclass) => sysmlCards.some((card) => card.sysml!.metaclass === metaclass && drawnInSysmlOutline(card))),
  }
  // A deployment node's count (J84), on a card or on the frame of the opened node.
  const count = cards.find((card) => card.instances)?.instances ?? boundary.value?.instances
  return {
    kinds: keyKinds.value,
    external: cards.some((card) => card.external),
    relationships: lines.some((link) => !link.uml && !link.sysml),
    steps: flowView.value && (links.value.length > 0 || (sequence.value?.messages.length ?? 0) > 0),
    // A communication diagram (J112): its lines are links, its messages numbered by nesting.
    communication: communicationView.value && links.value.length > 0,
    // A flow drawn as a sequence (J97): replies dashed, a lifeline from each card; and a UML
    // sequence diagram (J107), whose messages, activations and fragments say more.
    replies: (sequence.value?.messages.some((m) => m.reply) ?? false) || (interactionLaid.value?.messages.some((m) => m.kind === 'reply') ?? false) || (timingLaid.value?.messages.some((m) => m.kind === 'reply') ?? false),
    lifelines: (sequence.value?.lifelines.length ?? 0) > 0 || (interactionLaid.value?.lifelines.length ?? 0) > 0,
    ...(interactionLaid.value && {
      interaction: {
        messages: (['sync', 'async', 'create', 'destroy'] as const).filter((kind) => interactionLaid.value!.messages.some((m) => m.kind === kind)),
        activations: interactionLaid.value.activations.length > 0,
        fragments: interactionLaid.value.fragments.length > 0,
        events: interactionEvents.value.length > 0,
      },
    }),
    // A UML timing diagram (J115): its kinds of message, its state lines, value lifelines and constraints.
    ...(timingLaid.value && {
      interaction: { messages: (['sync', 'async', 'create', 'destroy'] as const).filter((kind) => timingLaid.value!.messages.some((m) => m.kind === kind)), activations: false, fragments: false },
      timing: {
        states: timingLaid.value.bands.some((band) => band.style === 'state' && band.changes.length > 0),
        values: timingLaid.value.bands.some((band) => band.style === 'value' && band.changes.length > 0),
        constraints: timingLaid.value.constraints.length > 0,
      },
    }),
    // Gathered from other workspaces (J99): a card says where from.
    linked: cards.some((card) => card.linkedFrom !== undefined),
    // The badge of decisions on a card (J101).
    decisions: nodes.value.some((node) => decisionsCounted.value.has(node.id)),
    toFrame: boundaryLinks.value.length > 0,
    ...(enclosure.value && { enclosing: enclosure.value.kind }),
    ...frameKey.value,
    lineStyles: LINE_STYLES.filter((style) => lines.some((link) => link.line === style)),
    lineColours: LINE_COLOURS.filter((colour) => lines.some((link) => link.colour === colour)),
    fills: FILL_COLOURS.filter((colour) => cards.some((card) => card.fill === colour)),
    icons: [...new Set(cards.flatMap((card) => card.icons))].map((name) => ({ name, title: iconLibrary.value?.get(name)?.title ?? name })),
    shapes: [...shapes.values()],
    // A constraint's note is said by an entry of its own (UML 10/15).
    notes: cards.some((card) => isStickyNote(card) && !isConstraint(card)),
    lifted: lines.some((link) => link.lifted),
    ...(count && { instances: count }),
    uml: umlKey.value,
    ...(Object.values(sysmlKey).some((said) => said === true || (Array.isArray(said) && said.length > 0)) && { sysml: sysmlKey }),
    ...(activityKey.value && { activity: activityKey.value }),
    ...(interactionNodesKey.value.length > 0 && { interactionNodes: interactionNodesKey.value }),
    ...(structureKey.value.length > 0 && { structure: structureKey.value }),
    ...(perspectiveKey.value && { perspective: perspectiveKey.value }),
  }
})
const keyEntries = computed(() => keyList(diagramKey.value))
/** What the entries of the key mean (J92): the workspace's, the same on every view. */
const keyMeanings = computed(() => workspace.value.key?.meanings ?? {})

/** Say what an entry of the key means, for the whole workspace (J92); empty words take it off. */
function mean(entry: KeyEntry, meaning: string) {
  if (frozen.value) return
  dispatch({ type: 'keyMeaningSet', entry: entry.id, label: entry.words, ...(meaning && { meaning }) })
}

/**
 * The UML notation on the diagram, for the key (J89): classifiers, each kind of relationship,
 * multiplicities; actors and use cases in their own look (UML 3/15).
 */
const umlKey = computed(() => {
  // The flows of an activity are the activity's key's (J106), the connectors a composite structure's (J109).
  const relationships = links.value.flatMap((link) => (link.uml && !isActivityEdge(link.uml.metaclass) && link.uml.metaclass !== 'Connector' ? [{ kind: relationshipKindOf(link.uml) as UmlKeyRelationship, uml: link.uml }] : []))
  // An artifact (J110) is drawn as a classifier, and said by an entry of its own.
  const classifiers = nodes.value.filter((n) => drawnAsClassifier(n.data) && !(UML_STRUCTURE_KEY as readonly string[]).includes(n.data.uml!.metaclass))
  const ownLook = nodes.value.filter((n) => n.data.uml && !drawnAsClassifier(n.data)).map((n) => n.data.uml?.metaclass)
  return {
    classifiers: classifiers.length > 0,
    abstract: classifiers.some((n) => n.data.uml?.isAbstract),
    actors: ownLook.includes('Actor'),
    useCases: ownLook.includes('UseCase'),
    relationships: [...new Set(relationships.map((r) => r.kind))],
    multiplicities: relationships.some(({ uml }) => uml.source?.multiplicity !== undefined || uml.target?.multiplicity !== undefined),
    // A state machine (J105): its states, and each kind of pseudostate there is, a final state too.
    states: nodes.value.some((n) => n.data.uml?.metaclass === 'State'),
    // The deployment, package and object diagrams (J110): each of their elements there is.
    elements: UML_STRUCTURE_KEY.filter((metaclass) => nodes.value.some((n) => n.data.uml?.metaclass === metaclass)),
    pseudostates: [...new Set(nodes.value.flatMap((n) => (n.data.uml?.metaclass === 'FinalState' ? ['final' as const] : n.data.uml?.kind ? [n.data.uml.kind] : [])))],
    // Tagged values of a stereotype (UML 15/15), in a compartment of a classifier.
    taggedValues: classifiers.some((n) => Object.keys(n.data.uml?.taggedValues ?? {}).length > 0),
    // An OCL constraint (UML 10/15): a note, its OCL in braces.
    constraints: nodes.value.some((n) => n.data.uml?.metaclass === 'Constraint'),
  }
})
/**
 * The classes of the workspace for the form of an object (J110): each classifier that has
 * attributes, with them and those it inherits, so that its objects get a slot for each.
 */
const umlClasses = computed(() =>
  workspace.value.model.objects
    .filter((o) => isClassifier(o.uml?.metaclass) && o.uml?.metaclass !== 'Actor' && o.uml?.metaclass !== 'UseCase')
    .map((o) => ({ name: o.name, attributes: classifierAttributes(workspace.value.model, o.id).map((attribute) => attribute.name) })),
)
/**
 * What the key says of a component diagram and a composite structure (J109): a component, a part,
 * a port, the interfaces provided and required, each kind of connector; each when there is one.
 */
const structureKey = computed(() => {
  const umls = nodes.value.flatMap((n) => (n.data.uml ? [n.data.uml] : []))
  const connectors = links.value.flatMap((link) => (link.uml?.metaclass === 'Connector' ? [link.uml] : []))
  const there: Record<StructureKeySign, boolean> = {
    component: nodes.value.some((n) => n.data.uml?.metaclass === 'Component' && drawnAsClassifier(n.data)),
    part: umls.some((uml) => uml.metaclass === 'Property'),
    port: umls.some((uml) => uml.metaclass === 'Port'),
    provided: umls.some((uml) => (uml.provided?.length ?? 0) > 0),
    required: umls.some((uml) => (uml.required?.length ?? 0) > 0),
    assembly: connectors.some((uml) => uml.kind === 'assembly'),
    delegation: connectors.some((uml) => uml.kind === 'delegation'),
    connector: connectors.some((uml) => uml.kind === undefined),
  }
  return STRUCTURE_KEY_SIGNS.filter((sign) => there[sign])
})
/** What the key says of a UML activity (J106): its nodes in the library's order, its flows, guards and lightnings. */
const activityKey = computed(() => {
  const nodes_ = new Set(nodes.value.flatMap((n) => (isActivityNode(n.data.uml?.metaclass) && !n.data.shape ? [n.data.uml!.metaclass] : [])))
  const flows = links.value.flatMap((link) => (link.uml && isActivityEdge(link.uml.metaclass) ? [link.uml] : []))
  if (nodes_.size === 0 && flows.length === 0) return undefined
  return {
    nodes: UML_ACTIVITY_NODES.filter((node) => nodes_.has(node)),
    flows: UML_ACTIVITY_EDGES.filter((kind) => flows.some((uml) => uml.metaclass === kind)),
    guards: flows.some((uml) => uml.guard !== undefined),
    interrupting: flows.some((uml) => uml.interrupting),
  }
})

// The tutorials (Tutorial 2/11, useLesson): the lesson of the course this workspace opened for,
// a column beside the canvas; "Courses" opens the catalogue. Its checks get where the learner is:
// the open view, the breadcrumb, the panel open beside the canvas and the perspective (a setting
// of this browser), and the key's entries of the open view as the canvas lists them.
const openPanel = computed(() => {
  if (showHistory.value) return 'history'
  if (showComments.value) return 'comments'
  if (showHints.value) return 'hints'
  if (usagesShown.value) return 'usages'
  if (showTags.value) return 'tags'
  if (driftOf.value) return 'drift'
  if (showDecisions.value) return 'decisions'
  return undefined
})
const { preview: colourPreview, set: setColourPreview } = useColourPreview()
const lessonNav = computed(
  (): Nav => ({
    view: viewId.value,
    trail: trail.value.map((level) => level.viewId),
    ...(openPanel.value && { panel: openPanel.value }),
    ...(tagLens.value.perspective !== undefined && { lens: tagLens.value.perspective }),
    // A preview of colour vision (#51), a setting of this browser: module 13 of the C4 course asks for one.
    ...(colourPreview.value !== 'none' && { preview: colourPreview.value }),
  }),
)
const lessonKey = computed(() => keyEntries.value.map(({ id, words }) => ({ id, words })))
/** Where "Do it for me" takes the learner: a view to open, a panel; the panel `none` closes the one open (#62). */
async function lessonGo(to: Partial<Nav>) {
  if (to.view && to.view !== viewId.value) await router.push(viewPath(to.view, ROOT_VIEW_ID))
  if (to.panel === 'none') closeCorner()
  else if (to.panel === 'hints') openHints(true)
  else if (to.panel === 'history') showHistory.value = true
  else if (to.panel === 'tags') showTags.value = true
  else if (to.panel === 'decisions') showDecisions.value = true
  const preview = COLOUR_PREVIEWS.find((known) => known.id === to.preview)
  if (preview) setColourPreview(preview.id)
}
/** A module begins as the course is played: no panel beside the canvas, and no perspective (#57: the one of a module before stayed on). */
function lessonFreshModule() {
  closeCorner()
  if (tagLens.value.perspective === undefined) return
  tagLens.value = { focus: tagLens.value.focus, hidden: tagLens.value.hidden }
}
/**
 * The cards "Do it for me" put on the open view, brought into sight: on a phone they landed off it,
 * and there the card is what is shown, above the sheet (J167). Beside a wider canvas the view is
 * fitted, never one card zoomed in on: the next step reads it whole, the key clear of it (J120).
 */
function lessonReveal(objects: string[]) {
  const id = [...objects].reverse().find((one) => one in view.value.positions)
  if (id !== undefined) added.value = narrow.value ? { id } : { id, fitted: true }
}
const lesson = useLesson({ store, workspace: workspaceKey, router, nav: lessonNav, keyEntries: lessonKey, go: lessonGo, closePanel: lessonFreshModule, fit: tourShowWhole, reveal: lessonReveal })
const lessonShown = computed(() => !guest && !readOnly && !viewer && lesson.shown.value)
watchEffect(() => (hintsQuiet.value = lessonShown.value && lesson.hintsQuiet.value))
/** The course of this workspace, its lesson closed: the top bar resumes it for as long as it is (J168). */
const lessonResumable = computed(() => !guest && !readOnly && !viewer && !lesson.shown.value && lesson.bookmark.value !== undefined)
// Home shows a workspace's Overview as this browser last saw it (J160): kept as it changes, and as the editor is left.
if (route.params.workspace !== undefined && !readOnly) {
  const writePreview = () => keepPreview(workspaceKey, previewOfWorkspace(store.workspace.value))
  writePreview()
  watchDebounced(() => store.workspace.value, writePreview, { debounce: 400, maxWait: 2000 })
  onBeforeUnmount(writePreview)
}
// A course opens with its diagram shown whole, beside the column that just took its room.
watch(lesson.tutorial, (now, before) => {
  if (now && !before) void tourShowWhole()
})
// So does a jump to a module, the learner's or an agent's: another diagram in place of this one.
watch(
  () => store.history.value.log[store.history.value.cursor - 1],
  (now, before) => {
    if (now && now !== before && now.event.type === 'checkpointLoaded') void tourShowWhole()
  },
)
/** The catalogue of tutorials is open. */
const learning = ref(false)
function startCourse(course: CourseEntry) {
  learning.value = false
  void lesson.start(course)
}
function resumeCourse(course: CourseEntry, options: { review?: boolean } = {}) {
  learning.value = false
  void lesson.resume(course, options)
}
/** A quiz's pick mode: a press on a card answers, instead of selecting it or opening it. */
function onPickPress(event: PointerEvent | MouseEvent) {
  if (!lesson.picking.value) return
  const card = (event.target as Element).closest?.('.vue-flow__node')
  if (!card) return
  event.preventDefault()
  event.stopPropagation()
  const id = card.getAttribute('data-id')
  if (event.type === 'click' && id) lesson.pick(id)
}
</script>

<template>
  <div class="flex h-full flex-col">
    <AppHeader :bare="readOnly" :room="crumbRoom">
      <Breadcrumb aria-label="Breadcrumb">
        <!-- One line (#70): the open box's name whole, the levels above it shorten first, down to
             a way back that keeps room to be pressed (more for a finger), then the workspace's
             name (`room`). Where even that is too little, the open name is cut and the title over
             the canvas says it; on a phone, where it would be cut to nothing, it gives its room
             back to the levels above, and the last separator says there is one more. -->
        <BreadcrumbList ref="crumbList" class="flex flex-nowrap items-center gap-1.5 text-sm">
          <template v-for="(entry, i) in trail" :key="entry.viewId">
            <BreadcrumbSeparator v-if="i > 0" class="text-muted-foreground" />
            <!-- The last level is where the editor is, in ink whichever of its views is open; on an
                 added view it still leads to the first one. -->
            <BreadcrumbItem :class="i < trail.length - 1 ? 'min-w-8 shrink-[100] pointer-coarse:min-w-12' : crumbTight ? 'min-w-0 max-sm:sr-only' : 'shrink-0'">
              <BreadcrumbPage v-if="entry.viewId === viewId" class="truncate font-medium">
                {{ entry.label }}
              </BreadcrumbPage>
              <BreadcrumbLink v-else as-child class="truncate" :class="i === trail.length - 1 ? 'text-foreground font-medium' : 'text-muted-foreground'">
                <RouterLink :to="viewPath(entry.viewId, ROOT_VIEW_ID)" :aria-current="i === trail.length - 1 ? 'location' : undefined" @click="goUp">{{ entry.label }}</RouterLink>
              </BreadcrumbLink>
            </BreadcrumbItem>
          </template>
        </BreadcrumbList>
      </Breadcrumb>
      <template v-if="AgentConnectionDialog || hintsRoom" #status>
        <!-- Hints (J87): how many, while the workspace uses the shapes of a notation with rules. On a
             wide screen only: on a tablet the header has no room left, even for the number alone,
             and the breadcrumb's way back lay under a button (J3). There the count stands with the
             controls of the view, bottom right. Once shown its room stays, empty where no such
             shapes are left: the buttons beside it jumped by its width when an undo took the last
             one away (J175). -->
        <Button
          v-if="hintsRoom"
          variant="ghost"
          size="sm"
          :aria-label="hintCount"
          title="Hints: where the diagrams break the rules of their notation"
          :aria-pressed="showHints"
          :aria-hidden="hintRuleSets.length === 0 || undefined"
          :inert="hintRuleSets.length === 0"
          class="max-lg:hidden"
          :class="{ 'bg-accent': showHints, invisible: hintRuleSets.length === 0 }"
          @click="openHints()"
        >
          <LightbulbIcon :class="{ 'hint-icon': hintsShown.length > 0 }" aria-hidden="true" />
          <!-- Never narrower than "0 hints", what it says before the hints come in: the buttons
               beside it stay where they are when they come, a moment after a change (a press
               meant for History landed on Redo; #45). A count of many hints may be wider. It says
               what its name says, "No hints" too: an empty room beside the bulb looked unfinished (J154). -->
          <span class="grid text-left tabular-nums">
            <span v-for="widest in HINT_COUNT_WIDEST" :key="widest" class="invisible col-start-1 row-start-1">{{ widest }}</span>
            <span class="col-start-1 row-start-1">{{ hintCount }}</span>
          </span>
        </Button>
        <AgentConnectionDialog v-if="AgentConnectionDialog" :run-tool="onAgentTool" />
      </template>
      <template #more>
        <!-- The tour (J63), on any workspace: it is told in one of its own (#92). -->
        <DropdownMenuItem
          v-if="tourOffered"
          class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none"
          title="Five short steps on a made-up bookshop, in a workspace of its own"
          @select="tour?.start()"
        >
          <CompassIcon class="text-muted-foreground size-4" aria-hidden="true" />
          Take the tour
        </DropdownMenuItem>
        <!-- The courses (Tutorial 2/11), beside the tour (J168): a course opens in a workspace of its own. -->
        <DropdownMenuItem
          v-if="!guest && !readOnly"
          class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none"
          title="Courses: learn by doing, each in a workspace of its own"
          @select="learning = true"
        >
          <GraduationCapIcon class="text-muted-foreground size-4" aria-hidden="true" />
          Courses
        </DropdownMenuItem>
        <!-- The lock (J66) is of this browser: the viewer has none. -->
        <DropdownMenuCheckboxItem
          v-if="!readOnly && !viewer"
          :model-value="locked"
          class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none"
          title="Look at the workspace without changing it"
          @update:model-value="(on: boolean | 'indeterminate') => (locked = on === true)"
        >
          <LockIcon class="text-muted-foreground size-4" aria-hidden="true" />
          Lock
          <DropdownMenuItemIndicator class="ml-auto"><CheckIcon class="size-4" aria-hidden="true" /></DropdownMenuItemIndicator>
        </DropdownMenuCheckboxItem>
        <!-- How Arrange lays out (J131), in this browser. -->
        <DropdownMenuCheckboxItem
          v-if="!readOnly"
          :model-value="shortLines"
          class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none"
          title="Arrange keeps the lines short rather than putting cards in levels and rows"
          @update:model-value="(on: boolean | 'indeterminate') => (shortLines = on === true)"
        >
          <RouteIcon class="text-muted-foreground size-4" aria-hidden="true" />
          Arrange for short lines
          <DropdownMenuItemIndicator class="ml-auto"><CheckIcon class="size-4" aria-hidden="true" /></DropdownMenuItemIndicator>
        </DropdownMenuCheckboxItem>
        <DropdownMenuItem class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none lg:hidden" @select="toggleDecisions">
          <ScrollTextIcon class="text-muted-foreground size-4" aria-hidden="true" />
          Decisions
        </DropdownMenuItem>
        <DropdownMenuSeparator class="bg-border -mx-1 my-1 h-px" />
      </template>
      <template #actions>
        <!-- A closed lesson, one press away for as long as it is closed (J168): its note goes after a while. -->
        <Button
          v-if="lessonResumable"
          variant="ghost"
          size="icon"
          class="xl:w-auto xl:gap-1.5 xl:px-2.5"
          aria-label="Resume lesson"
          title="Resume lesson: the course of this workspace, where you left it"
          @click="lesson.reopen()"
        >
          <GraduationCapIcon aria-hidden="true" />
          <span class="max-xl:hidden">Resume lesson</span>
        </Button>
        <ObjectSearch v-model:open="searching" :objects="searchable" @pick="goTo" />
        <template v-if="!readOnly">
        <!-- Its name beside its sign where the bar has room (J129). -->
        <Button
          variant="ghost"
          size="icon"
          class="xl:w-auto xl:gap-1.5 xl:px-2.5"
          aria-label="Arrange"
          :title="sequenceStyle ? 'A sequence lays itself out' : arrangeSome ? `Arrange the ${selected.length} selected cards (Shift+A)` : 'Arrange the diagram (Shift+A)'"
          :disabled="frozen || !canArrange || arranging !== undefined"
          :class="{ 'disabled:opacity-100': arranging }"
          :aria-busy="arranging !== undefined"
          @click="arrange()"
        >
          <LoaderCircleIcon v-if="arranging" class="animate-spin" aria-hidden="true" />
          <LayoutDashboardIcon v-else aria-hidden="true" />
          <span class="max-xl:hidden">Arrange</span>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Undo"
          :title="`Undo (${MOD}+Z)`"
          :disabled="locked || !store.canUndo.value"
          @click="undo"
        >
          <Undo2Icon aria-hidden="true" />
        </Button>
        <Button
          ref="redoButton"
          variant="ghost"
          size="icon"
          aria-label="Redo"
          :title="`Redo (${MOD}+Shift+Z)`"
          :disabled="locked || !store.canRedo.value"
          @click="redo"
        >
          <Redo2Icon aria-hidden="true" />
        </Button>
        <!-- The record (J154): History, Comments and Decisions side by side as one, each with its
             name in words where the header has room; on a narrow screen their signs, Decisions in
             "More". At 1360 px and wider: below, the breadcrumb needs the room (J3). -->
        <div role="group" aria-label="Record" class="flex items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon"
          class="min-[1360px]:w-auto min-[1360px]:gap-1.5 min-[1360px]:px-2.5"
          aria-label="History"
          title="History: the timeline and the change log"
          :disabled="locked"
          :aria-pressed="showHistory"
          :class="{ 'bg-accent': showHistory }"
          @click="(showHistory = !showHistory), (showComments = false), (showHints = false)"
        >
          <HistoryIcon aria-hidden="true" />
          <span class="max-[1359px]:hidden">History</span>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Comments"
          title="Comments: the open and the resolved ones of this diagram"
          class="relative min-[1360px]:w-auto min-[1360px]:gap-1.5 min-[1360px]:px-2.5"
          :aria-pressed="showComments"
          :class="{ 'bg-accent': showComments }"
          @click="(showComments = !showComments), (showHistory = false), (showHints = false)"
        >
          <MessagesSquareIcon aria-hidden="true" />
          <span class="max-[1359px]:hidden">Comments</span>
          <span
            v-if="comments.pins.value.length > 0"
            class="bg-primary text-primary-foreground absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 text-[10px] leading-4 font-semibold"
            aria-hidden="true"
            >{{ comments.pins.value.length }}</span
          >
        </Button>
        <!-- Decisions (J101) beside History and Comments; on a narrow screen in "More". -->
        <Button
          variant="ghost"
          size="icon"
          class="max-lg:hidden min-[1360px]:w-auto min-[1360px]:gap-1.5 min-[1360px]:px-2.5"
          aria-label="Decisions"
          title="Decisions: why the boxes are as they are"
          :aria-pressed="showDecisions"
          :class="{ 'bg-accent': showDecisions }"
          @click="toggleDecisions"
        >
          <ScrollTextIcon aria-hidden="true" />
          <span class="max-[1359px]:hidden">Decisions</span>
        </Button>
        </div>
        <ImportMenu
          ref="importMenu"
          :bring="bringDiagram"
          :bring-xmi="bringXmi"
          :bring-excalidraw="bringExcalidraw"
          :bring-plant-uml="bringPlantUml"
          :bring-drawio="bringDrawio"
          :bring-sysml="importSysml"
          :gather="viewId === ROOT_VIEW_ID && !guest"
          @examples="showCatalogue = true"
          @gather="gatherDialog?.start()"
        />
        <GatherDialog v-if="viewId === ROOT_VIEW_ID && !guest" ref="gatherDialog" :current="workspaceKey" :sources="gatheredSources" :gather="gatherWorkspaces" />
        <ClearWorkspace ref="clearMenu" @clear="clearWorkspace" />
        </template>
        <FullScreenButton v-if="readOnly" />
        <ExportMenu
          ref="exportMenu"
          :scene="exportScene"
          :diagram="() => diagramOfView(workspace, viewId, drawnView())"
          :viewer="viewerFile"
          :sequence="() => flowSequence(workspace, viewId)"
          :deployment="() => deploymentDiagramOfView(workspace, viewId)"
          :states="() => stateDiagramOfView(workspace, viewId)"
          :flow="flowView"
          :plantuml="!flowView && plantumlWrites(notation)"
          :xmi="umlUsed"
          :sysml="() => sysmlDiagramOfView(workspace, viewId)"
          :sysml-used="sysmlUsed"
        />
        <!-- To empty a shared workspace is for the one who shares it. -->
        <FileMenu
          :imports="readOnly ? undefined : (importMenu?.entries ?? [])"
          :import-disabled="frozen"
          :exports="exportMenu?.entries ?? []"
          :export-disabled="nodes.length === 0"
          :exporting="exportMenu?.working"
          :share="sharing && shareMenu ? { on: sharing.state.value === 'on', open: shareMenu.open, members: sharing.role === 'member' } : undefined"
          :clear="readOnly ? undefined : { disabled: frozen || !canClear || guest || (store.role !== undefined && store.role !== 'owner'), ask: () => clearMenu?.ask() }"
        />
        <ShareMenu v-if="sharing" ref="shareMenu" :sharing="sharing" :workspace="workspaceKey" :role="store.role" />
      </template>
    </AppHeader>

    <!-- The lesson of a tutorial (Tutorial 2/11) is a column beside the canvas, a sheet under it on
         a phone: the canvas gives it room, and the key, the bar, the zoom and "Fit" keep to its edge. -->
    <!-- The page's main part (J155): a landmark a screen reader goes to. First in it, for the
         keyboard, a way past the cards to the tools: Tab goes through every card and line first. -->
    <main class="relative flex min-h-0 flex-1 max-sm:flex-col">
    <a
      v-if="!readOnly"
      href="#diagram-tools"
      class="bg-popover text-foreground sr-only z-50 rounded-lg border px-3 py-2 text-sm shadow-lg focus:not-sr-only focus:absolute focus:top-4 focus:left-4"
      @click.prevent="skipToTools"
    >Skip to the diagram tools</a>
    <LessonPanel v-if="lessonShown" class="max-sm:order-last" :lesson="lesson" :narrow="narrow" :touch="touch" :name-of="objectName" :panel-open="!!cornerTaken" />
    <!-- The lesson closed: its place is kept, said with the way back, for as long as a card (J159);
         "Resume lesson" in the top bar stays after it (J168). On a phone over the toolbar, not the tabs (J167). -->
    <div
      v-if="!lessonShown && lesson.closed.value"
      role="status"
      class="bg-popover text-popover-foreground ring-foreground/10 absolute top-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg py-1.5 pr-1.5 pl-3 text-sm whitespace-nowrap shadow-md ring-1 max-sm:top-auto max-sm:bottom-20"
    >
      Lesson closed. Your place is kept.
      <Button variant="ghost" size="sm" @click="lesson.reopen()">Reopen</Button>
    </div>
    <div class="@container relative min-h-0 min-w-0 flex-1" :style="{ '--title-below': titleBelow }">
      <div
        ref="canvasRoot"
        class="absolute inset-0"
        :class="[
          arranging && [`is-${arranging}`, arrangeSome && 'is-partial'],
          travelling && !arranging && 'is-gliding is-travelling',
          lesson.picking.value && 'is-picking',
          // One bar for a selected card far out (J154): its own chip waits for the pointer (main.css).
          soleCard && selectionBarShown && 'has-card-bar',
        ]"
        role="application"
        aria-label="Diagram canvas"
        :aria-busy="arranging !== undefined || travelling || layingLines || layingFrameLines"
        @click.capture="(event: MouseEvent) => (onPickPress(event), onCanvasClick(event))"
        @pointerdown.capture="onPickPress"
        @pointerover="onCanvasPointerOver"
        @pointermove="onCanvasPointerMove"
        @pointerleave="onCanvasPointerLeave"
        @dblclick.capture="onCanvasDoubleClick"
        @focusin="canvasKeys.onFocusIn"
        @keydown.capture="canvasKeys.onKeyDown"
      >
        <VueFlow
          v-model:nodes="nodes"
          :edges="edges"
          :node-types="nodeTypes"
          :edge-types="edgeTypes"
          :min-zoom="narrow ? MIN_ZOOM_NARROW : MIN_ZOOM"
          :max-zoom="2"
          pan-on-scroll
          :zoom-on-scroll="false"
          :zoom-on-double-click="false"
          :delete-key-code="null"
          :multi-selection-key-code="selectSeveral || ALSO_SELECT"
          :edges-focusable="false"
          :aria-label-config="CARD_KEYS"
          snap-to-grid
          :snap-grid="[SNAP_GRID, SNAP_GRID]"
          :nodes-draggable="!frozen && !comments.placing.value"
          :nodes-connectable="!frozen"
          :pro-options="{ hideAttribution: true }"
          @connect="onConnect"
          @edges-change="onEdgesChange"
          @pane-click="chosenLine = undefined"
          @pane-context-menu="(event: MouseEvent) => (event.preventDefault(), quickMenuCard = undefined, frozen || (quickMenuAt = { x: event.clientX, y: event.clientY }))"
          @node-context-menu="onNodeContextMenu"
          @node-drag="onNodeDrag"
          @node-drag-stop="onNodeDragStop"
        >
          <!-- After the cards: the way on to the lines (J37). It never keeps the focus. -->
          <span v-if="edges.some((edge) => edge.focusable)" :[LINES_STOP]="''" tabindex="0" class="sr-only" aria-label="Lines" @focus="enterLines" />
          <Background variant="dots" :gap="24" :size="1.5" />
          <!-- The minimap: the whole diagram small, with the part on screen marked. Dragging in it
               moves the view, the wheel over it zooms. Not on an empty diagram, not on a phone
               (no room) nor under 500 px high (a phone held sideways: a quarter of the canvas, J158), and
               it makes room for the history, which opens in the same corner. -->
          <MiniMap
            v-if="minimapShown"
            position="top-right"
            aria-label="Minimap"
            class="canvas-minimap max-sm:hidden [@media(max-height:499px)]:hidden"
            :width="180"
            :height="120"
            :offset-scale="20"
            pannable
            zoomable
          >
            <!-- Every card, drawn here and not by Vue Flow, so that the frame of an opened box
                 can be drawn with them: under the cards, in the slot of the first one. The
                 minimap's picture is in the diagram's own measures, so the frame fits as it is. -->
            <template #node-object="card">
              <rect
                v-if="boundary && card.id === nodes[0]?.id"
                data-testid="minimap-frame"
                class="minimap-frame"
                :x="boundary.x"
                :y="boundary.y"
                :width="boundary.width"
                :height="boundary.height"
                rx="24"
              />
              <rect
                data-testid="minimap-card"
                class="vue-flow__minimap-node"
                :class="{ 'is-selected': card.selected }"
                :x="card.position.x"
                :y="card.position.y"
                :width="card.dimensions.width"
                :height="card.dimensions.height"
                rx="12"
              />
              <MinimapMarks v-if="card.id === nodes.at(-1)?.id" :marks="cameraMarks" :lit="marksLit" :width="180" :height="120" />
            </template>
          </MiniMap>
          <!-- The title and, beside it, the views of this box: in one row, so that the panel
               stays as low as the title and covers no card. The title shows the box only (the
               tab says which view, as the heading does to a screen reader): it is as wide on
               every view, and the tabs stay in place. The type of the diagram (J93) stands small
               over the box's name, in the room above the row: the row grows no wider for it. -->
          <!-- A faint ground of the canvas behind it: a card panned under the title does not print through. -->
          <Panel ref="titleRow" position="top-left" class="view-title-panel -m-1 flex max-w-[calc(100%-30px)] items-center gap-2.5 rounded-lg p-1" :class="{ 'max-sm:flex-wrap': crumbTight }">
            <!-- On a phone in words to a screen reader only: the breadcrumb says the box there too,
                 and the tabs keep to the title's row, over less of the canvas. Where the
                 breadcrumb has no room for the box's name, the title says it, in a row of its own
                 over the tabs, which keep their room (#70). -->
            <h2 :aria-label="headingSaid" class="relative shrink-0 text-base font-semibold whitespace-nowrap" :class="crumbTight ? 'max-sm:basis-full max-sm:whitespace-normal' : 'max-sm:sr-only'">
              <span
                v-if="heading.type"
                data-testid="view-type"
                class="text-muted-foreground pointer-events-none absolute bottom-full left-0 mb-px text-xs leading-none font-medium tracking-wide whitespace-nowrap uppercase"
              >{{ heading.type }}<span class="sr-only">: </span></span>
              <span data-testid="view-scope">{{ heading.box }}<span v-if="heading.view" class="sr-only">{{ heading.view }}</span></span>
            </h2>
            <ViewTabs :views="views" :current="viewId" :locked="frozen" @add="addView" @add-flow="addFlow" @rename="renameView" @remove="removeView" />
            <!-- A flow tells steps, in no notation of its own. A button no wider than its icon
                 until a notation is picked: the row stays short and covers no more of the canvas. -->
            <Popover v-if="!flowView && !interactionView && !communicationView" v-model:open="notationOpen">
              <PopoverTrigger as-child>
                <Button
                  ref="notationButton"
                  variant="ghost"
                  size="sm"
                  class="text-muted-foreground h-7 gap-1 px-1.5 text-xs"
                  :aria-label="notation ? `Notation: ${NOTATION_LABEL[notation]}` : drawnIn ? `Notation: ${NOTATION_LABEL[drawnIn]}, taken on from around it` : 'Notation'"
                  :title="
                    notation
                      ? `Drawn as a ${NOTATION_LABEL[notation]}`
                      : drawnIn
                        ? `Drawn as a ${NOTATION_LABEL[drawnIn]}, as the view around it`
                        : 'Notation: C4, UML or any shapes'
                  "
                  :disabled="frozen"
                >
                  <PencilRulerIcon aria-hidden="true" />
                  <!-- Taken on from around it (J93): said too, muted as no choice of this view's own; its own in ink. -->
                  <span v-if="drawnIn" :class="{ 'text-foreground': notation }">{{ drawnIn === 'c4' ? 'C4' : isSysmlNotation(drawnIn) ? 'SysML' : 'UML' }}</span>
                </Button>
              </PopoverTrigger>
              <!-- As tall as the room below its button, then it scrolls: a SysML view's form is long (#103). -->
              <PopoverContent align="start" class="flex max-h-(--reka-popover-content-available-height) w-64 flex-col gap-2 overflow-y-auto p-2">
                <!-- Any shapes or C4; UML's under "UML…", folded while the workspace uses none (J117). -->
                <div role="radiogroup" aria-label="Notation" class="flex flex-col gap-px text-sm">
                  <button
                    v-for="one in ['', 'c4']"
                    :key="one"
                    type="button"
                    role="radio"
                    :aria-checked="(notation ?? '') === one"
                    class="notation-choice"
                    @click="setNotation(one)"
                  >
                    {{ one === 'c4' ? NOTATION_LABEL.c4 : aroundIt ? `As around it: ${NOTATION_LABEL[aroundIt]}` : 'Any shapes' }}
                  </button>
                  <button
                    type="button"
                    class="notation-choice text-muted-foreground"
                    :aria-expanded="umlChoicesShown"
                    aria-controls="notation-uml"
                    @click="umlUnfolded = !umlChoicesShown"
                  >
                    UML…
                    <ChevronDownIcon class="ml-auto size-3.5 transition-transform" :class="{ 'rotate-180': umlChoicesShown }" aria-hidden="true" />
                  </button>
                  <div v-if="umlChoicesShown" id="notation-uml" role="group" aria-label="UML" class="flex max-h-64 flex-col gap-px overflow-y-auto pl-2">
                    <button
                      v-for="one in UML_NOTATIONS"
                      :key="one"
                      type="button"
                      role="radio"
                      :aria-checked="notation === one"
                      class="notation-choice"
                      @click="setNotation(one)"
                    >
                      {{ NOTATION_LABEL[one] }}
                    </button>
                    <button v-if="!readOnly" type="button" class="notation-choice" @click="setNotation(NEW_SEQUENCE)">New sequence diagram…</button>
                  </div>
                  <!-- SysML v2's under "SysML…", folded while the workspace uses none (J140). -->
                  <button
                    type="button"
                    class="notation-choice text-muted-foreground"
                    :aria-expanded="sysmlChoicesShown"
                    aria-controls="notation-sysml"
                    @click="sysmlUnfolded = !sysmlChoicesShown"
                  >
                    SysML…
                    <ChevronDownIcon class="ml-auto size-3.5 transition-transform" :class="{ 'rotate-180': sysmlChoicesShown }" aria-hidden="true" />
                  </button>
                  <div v-if="sysmlChoicesShown" id="notation-sysml" role="group" aria-label="SysML" class="flex flex-col gap-px pl-2">
                    <button
                      v-for="one in SYSML_NOTATIONS"
                      :key="one"
                      type="button"
                      role="radio"
                      :aria-checked="notation === one"
                      class="notation-choice"
                      @click="setNotation(one)"
                    >
                      {{ NOTATION_LABEL[one] }}
                    </button>
                    <button v-if="!readOnly" type="button" class="notation-choice" @click="setNotation(NEW_SYSML_SEQUENCE)">New SysML sequence view…</button>
                  </div>
                </div>
                <p class="text-muted-foreground text-xs">Picks the shapes offered first and how exports write the view.</p>
                <!-- A SysML view's own filters and viewpoints (SysML 8/10, J147). -->
                <SysmlViewForm v-if="view.sysml" :sysml="view.sysml" :busy="sysmlViewBusy" :problem="sysmlViewProblem" :locked="frozen" :scope="view.scope" :boxes="sysmlViewHomes" :def-problem="sysmlViewMetaclassProblem(view, 'ViewDefinition')" @save="saveSysmlView" />
                <!-- Inside a box that stands in another (J96): that box as a boundary around this one. -->
                <label v-if="enclosingShown" class="flex items-center gap-2 border-t pt-2 text-xs">
                  <input
                    type="checkbox"
                    class="accent-primary size-3.5"
                    :checked="enclosingShown.shown"
                    @change="showEnclosing(($event.target as HTMLInputElement).checked)"
                  />
                  Draw {{ enclosingShown.box.name }} around it
                </label>
              </PopoverContent>
            </Popover>
            <NewSequenceDiagram v-model:open="sequenceFromNotation" :anchor="notationButton?.$el" :sysml="sequenceNotation === 'sysmlSequence'" @add="(name: string) => addInteraction(name, sequenceNotation)" />
            <!-- A flow's style (J97): C4's two ways of drawing a dynamic diagram, the same steps. -->
            <div
              v-if="flowView"
              role="radiogroup"
              aria-label="Flow style"
              class="bg-muted/60 flex items-center rounded-md p-0.5 text-xs"
            >
              <button
                v-for="style in (['collaboration', 'sequence'] as const)"
                :key="style"
                type="button"
                role="radio"
                :aria-checked="(sequenceStyle ? 'sequence' : 'collaboration') === style"
                :disabled="frozen"
                :aria-label="style === 'sequence' ? 'Sequence' : 'Collaboration'"
                :title="style === 'sequence' ? 'Sequence: the cards side by side, the steps top to bottom' : 'Collaboration: numbered lines between the cards'"
                class="text-muted-foreground aria-checked:bg-background aria-checked:text-foreground flex items-center gap-1 rounded px-1.5 py-0.5 font-medium capitalize aria-checked:shadow-sm disabled:opacity-60"
                @click="setStyle(style)"
              >
                <!-- Words where there is room; a tablet's row beside the list of steps has only room for the signs. -->
                <ChartNoAxesGanttIcon v-if="style === 'sequence'" class="size-3.5" aria-hidden="true" />
                <WaypointsIcon v-else class="size-3.5" aria-hidden="true" />
                <span class="max-xl:hidden">{{ style }}</span>
              </button>
            </div>
          </Panel>
          <CanvasKey
            :entries="keyEntries"
            :meanings="keyMeanings"
            :editable="!frozen"
            :hints="hintsHere.cards.size > 0 || hintsHere.lines.size > 0"
            :parts="nodes.some((node) => node.type === 'object' && (node.data as { opens?: boolean; parts?: number }).opens && ((node.data as { parts?: number }).parts ?? 0) > 0)"
            @mean="mean"
            @resize="keyResized = {}"
            :left-off="leftOff"
            :locked="frozen"
            @show-again="(id: string) => dispatch({ type: 'cardShownAgain', view: viewId, object: id })"
          />
          <CanvasControls ref="controls" :reveal="added" :centre="found" :key-resized="keyResized" :diagram="cameraView" :corner="minimapKept && !narrow ? MINIMAP_ROOM : cornerPanelShown ? flowStepsRoom : undefined" :minimap="minimapRoom && !minimapKept && !narrow ? MINIMAP_ROOM : undefined" @fits="(all: boolean) => (diagramFits = all)" @label-font="(font: number) => (labelFont = font)" @name-font="(font: number) => (nameFont = font)" @group-font="(font: number) => (groupFont = font)" @lit-font="(font: number) => (litFont = font)" @part="(part?: Box) => (fitPart = part)" @panels="(boxes: Box[]) => (canvasPanels = boxes)" @resting="(on: boolean) => (pointerResting = on)" :framed="boundary !== undefined" :boundary="boundary" :labels-drawn-at="labelsDrawnAt" :frames="enclosure ? [...groupFrames, enclosure] : groupFrames" :labels="labelBoxes" :near="tourNear" :whole="tourWhole" :read-only="readOnly" :top="interactionView" :people="peopleShown" :cover="formCover">
            <!-- The other views of the model (J98), one menu named in words: the dependency matrix
                 (J88), the graph and the tree, read-only, also when locked and in the viewer; tags
                 and perspectives (J12) and the decisions (J101), the reader's; "New sequence
                 diagram" (J107), which changes the workspace, so not while locked nor in the
                 viewer. With the controls of the view, not beside the tabs: there the row grew
                 over the labels of connectors near the top of the canvas (J37, J85); the header
                 has no room left on a tablet. -->
            <ModelViewsMenu
              :sequence="!frozen && !readOnly && umlUsed"
              :tags="showTags"
              :tagged="tagLens.focus.length > 0 || tagLens.hidden.length > 0 || perspectiveGroup !== undefined"
              :decisions="showDecisions"
              :requirements="sysmlUsed"
              @open="openModelView"
              @sequence="addInteraction"
            />
            <!-- The count of hints (J87) where the header has no room for it: the marker and the
                 number, its name in words. -->
            <Button
              v-if="hintRuleSets.length > 0"
              variant="ghost"
              size="icon"
              class="relative lg:hidden"
              :aria-label="hintCount"
              title="Hints: where the diagrams break the rules of their notation"
              :aria-pressed="showHints"
              :class="{ 'bg-accent': showHints }"
              @click="openHints()"
            >
              <LightbulbIcon :class="{ 'hint-icon': hintsShown.length > 0 }" aria-hidden="true" />
              <span class="tool-word" aria-hidden="true">Hints</span>
              <!-- The number on the marker, taking no room of its own: the controls beside it stay
                   where they are when it comes and goes (#45). -->
              <span
                v-if="hintsShown.length > 0"
                aria-hidden="true"
                class="bg-background absolute -top-1 -right-1 min-w-4 rounded-full px-0.5 text-center text-[10px] leading-4 font-semibold tabular-nums"
                >{{ hintsShown.length }}</span
              >
            </Button>
          </CanvasControls>
          <CanvasSelections v-if="sharing" :sharing="sharing" :view="viewId" />
          <CanvasPointers v-if="sharing" :sharing="sharing" :view="viewId" />
          <CanvasToolDrop @drop="onToolDropped" />
          <CanvasMarks v-model:marks="cameraMarks" v-model:lit="marksLit" :workspace="workspaceKey" :view="viewId" />
          <CanvasComments :comments="comments" />
          <CanvasQuickMenu
            :items="quickMenuCard === undefined ? quickMenuItems : cardMenuItems"
            :open-at="quickMenuAt"
            @pick="onQuickMenuPick"
            @close="closeQuickMenu"
          />
          <!-- The fills of frames (J86), under the connectors and the cards: the frames themselves
               are in the label layer, over the cards, where a strong fill would hide them. -->
          <template #zoom-pane>
            <div class="pointer-events-none absolute top-0 left-0 -z-1">
              <div
                v-for="frame in groupFrames.filter((each) => each.opacity !== undefined)"
                :key="frame.id"
                data-testid="group-fill"
                :data-group="frame.name"
                class="card-group-fill absolute top-0 left-0 rounded-2xl"
                :style="{
                  transform: `translate(${frame.x}px, ${frame.y}px)`,
                  width: `${frame.width}px`,
                  height: `${frame.height}px`,
                  opacity: frame.opacity! / 100,
                  ...((frame.colour || frame.style) && { '--group-colour': frame.colour ? `var(--line-${frame.colour})` : frame.style!.colour }),
                }"
              />
            </div>
          </template>
          <!-- The label layer moves and zooms with the diagram, which the preview must too. Its
               own wrapper is hidden: only the teleported outline shows. -->
          <div class="hidden">
            <EdgeLabelRenderer>
              <!-- From each sticky note stuck on a card to that card (J69): dashed, a dot at the card. -->
              <svg v-if="tethers.length > 0" class="pointer-events-none absolute top-0 left-0 size-px overflow-visible" aria-hidden="true">
                <g v-for="line in tethers" :key="line.note" data-testid="note-tether">
                  <path class="note-tether" :d="`M${line.from.x} ${line.from.y}L${line.to.x} ${line.to.y}`" />
                  <circle class="note-tether-end" :cx="line.to.x" :cy="line.to.y" r="3.5" />
                </g>
              </svg>
              <!-- The frames around cards (groups): under the cards, their names over the frame's top. -->
              <div
                v-for="frame in groupFrames"
                :key="frame.id"
                data-testid="card-group"
                :data-frame="frame.id"
                class="card-group group/frame pointer-events-none absolute top-0 left-0 rounded-2xl border"
                :class="[
                  frame.style || frame.colour ? 'is-styled' : '',
                  frame.style && !frame.style.dashed ? 'border-solid' : 'border-dashed',
                  frame.style?.tinted && 'is-tinted',
                  frame.opacity !== undefined && 'is-filled',
                ]"
                :data-style="frame.style?.id"
                :data-colour="frame.colour"
                :style="{
                  transform: `translate(${frame.x}px, ${frame.y}px)`,
                  width: `${frame.width}px`,
                  height: `${frame.height}px`,
                  ...((frame.colour || frame.style) && { '--group-colour': frame.colour ? `var(--line-${frame.colour})` : frame.style!.colour }),
                }"
              >
                <!-- A cloud's frame (J77): its icon as it is, before the name. -->
                <img
                  v-if="frame.style?.icon"
                  :src="iconUrl(frame.style.icon)"
                  :alt="frame.style.label"
                  :title="`${frame.style.cloud}: ${frame.style.label}`"
                  class="card-group-icon absolute top-1.5 left-1.5 size-6"
                  :class="(grownGroupNames.get(frame.id)?.top ?? 0) < 0 && 'card-group-out'"
                  :style="grownLook(frame.id, 'icon', true)"
                  draggable="false"
                />
                <button
                  type="button"
                  :aria-label="`Group ${frame.name}`"
                  title="Press to select its cards, double-click to change it"
                  class="nodrag nopan hover:bg-accent/60 pointer-events-auto absolute top-1 flex flex-col items-start rounded-md px-1.5 py-0.5 text-left"
                  :class="[frame.style?.icon ? 'left-8 max-w-[calc(100%-62px)]' : 'left-1.5 max-w-[calc(100%-36px)]', (frame.opacity ?? 0) >= 50 && 'card-group-label-on-fill', (grownGroupNames.get(frame.id)?.top ?? 0) < 0 && 'card-group-out']"
                  :style="grownLook(frame.id, 'name', frame.style?.icon !== undefined)"
                  @click.stop="(event: MouseEvent) => selectGroup(frame.id, event.shiftKey || event.ctrlKey || event.metaKey)"
                  @dblclick.stop="(event: MouseEvent) => frozen || (groupEditing = { id: frame.id, at: { x: event.clientX, y: event.clientY } })"
                >
                  <strong class="card-group-name max-w-full truncate text-xs leading-tight font-semibold">{{ frame.name }}</strong>
                  <span v-if="frame.type" class="text-muted-foreground max-w-full truncate text-[10px] leading-tight">[{{ frame.type }}]</span>
                </button>
                <!-- On the frame itself while it is pointed at, focused or chosen (#90): the cards stay, the
                     chip's Undo brings the frame back. 24 px of the screen whatever the zoom, 44 for a finger, and a
                     pixel to spare: the zoom's division rounds down. -->
                <button
                  v-if="!frozen"
                  type="button"
                  :aria-label="`Delete the group ${frame.name}`"
                  title="Delete this frame: its cards stay"
                  class="nodrag nopan text-muted-foreground hover:bg-accent hover:text-foreground pointer-events-auto absolute top-1 right-1 grid size-[calc(25px/var(--zoom,1))] place-items-center rounded-md pointer-coarse:size-[calc(45px/var(--zoom,1))]"
                  :class="pointedFrame === frame.id || chosenFrame === frame.id ? 'visible' : 'invisible group-focus-within/frame:visible'"
                  @click.stop="deleteGroupFrame(frame.id)"
                  @dblclick.stop
                >
                  <XIcon class="size-[calc(14px/var(--zoom,1))]" aria-hidden="true" />
                </button>
              </div>
              <!-- The box around the opened one (J96): its boundary, dashed, around the frame and the
                   cards of its other parts, its name and kind at its top. -->
              <div
                v-if="enclosure"
                data-testid="enclosing"
                class="enclosing pointer-events-none absolute top-0 left-0 rounded-[28px] border-2 border-dashed"
                :style="{
                  transform: `translate(${enclosure.x}px, ${enclosure.y}px)`,
                  width: `${enclosure.width}px`,
                  height: `${enclosure.height}px`,
                }"
              >
                <p data-testid="enclosing-name" class="flex w-fit items-center gap-2 px-4 pt-3 text-sm">
                  <component :is="KIND_ICON[enclosure.kind]" class="text-muted-foreground size-3.5" aria-hidden="true" />
                  <strong class="font-semibold">{{ enclosure.name }}</strong>
                  <span class="text-muted-foreground text-xs">{{ enclosure.tag }}</span>
                </p>
              </div>
              <div
                v-if="boundary"
                ref="openedFrame"
                data-testid="boundary"
                tabindex="-1"
                class="boundary pointer-events-none absolute top-0 left-0 rounded-3xl border-2 border-dashed"
                :style="{
                  '--kind': `var(--kind-${boundary.kind})`,
                  transform: `translate(${boundary.x}px, ${boundary.y}px)`,
                  width: `${boundary.width}px`,
                  height: `${boundary.height}px`,
                }"
              >
                <!-- The name as wide as it is written: lines and labels go around it. Far out it grows,
                     about the top left of its chip, to 12 px of the screen or more, without its kind
                     where the frame is too narrow for both, or waits (#76, `frameName`). -->
                <p
                  v-show="frameName?.at"
                  data-testid="boundary-name"
                  class="flex w-fit origin-[20px_16px] items-center gap-2 px-5 pt-4 text-sm"
                  :style="frameName?.at && frameName.at.scale > 1 ? { scale: String(frameName.at.scale) } : undefined"
                >
                  <span class="kind-chip grid size-6 place-items-center rounded-md">
                    <component :is="KIND_ICON[boundary.kind]" class="size-3.5" aria-hidden="true" />
                  </span>
                  <strong class="font-semibold">{{ boundary.name }}</strong>
                  <template v-if="frameName?.at?.kind !== false">
                    <span class="text-muted-foreground text-xs">{{ boundary.tag }}</span>
                    <span v-if="boundary.instances" class="text-muted-foreground font-mono text-xs font-semibold">x{{ boundary.instances }}</span>
                  </template>
                </p>
                <!-- Empty: where the first part will stand. -->
                <p v-if="frameEmpty" class="text-muted-foreground absolute text-center text-sm" :style="{ top: `${BOUNDARY_ROOM.top}px`, left: `${BOUNDARY_ROOM.side}px`, right: `${BOUNDARY_ROOM.side}px` }">Nothing inside "{{ boundary.name }}" yet.{{ frozen ? '' : ' "Add shape" below gives it parts.' }}</p>
                <!-- What the box's card offers on its frame (J109: "Add port"), in a menu as on the card. -->
                <DropdownMenuRoot v-if="frameActions.length > 0" :modal="false">
                  <DropdownMenuTrigger as-child>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      class="nodrag nopan text-muted-foreground pointer-events-auto absolute top-3 right-3"
                      aria-label="More actions"
                      :title="`More actions on ${boundary.name}`"
                      @click.stop
                    >
                      <EllipsisIcon aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuContent
                      align="end"
                      :side-offset="4"
                      class="bg-popover text-popover-foreground ring-foreground/10 z-50 min-w-48 rounded-lg p-1 text-sm shadow-md ring-1"
                    >
                      <DropdownMenuItem
                        v-for="action in frameActions"
                        :key="action.id"
                        class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none"
                        @select="action.run()"
                      >
                        <component :is="action.icon" class="text-muted-foreground size-4" aria-hidden="true" />
                        {{ action.label }}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenuPortal>
                </DropdownMenuRoot>
              </div>
              <!-- A UML sequence diagram (J107): its fragments, lifelines, activations and messages. -->
              <InteractionLayer
                v-if="interactionLaid"
                :layout="interactionLaid"
                :names="lifelineNames"
                :selected="interactionSelected"
                :locked="frozen"
                :events="interactionEvents"
                @select="selectInteractionItem"
                @move-message="(message: string, position: number) => dispatch({ type: 'messageMoved', view: viewId, message, position })"
              />
              <!-- A UML timing diagram (J115): its bands, state changes, constraints, messages and time axis. -->
              <TimingLayer
                v-if="timingLaid"
                :layout="timingLaid"
                :names="lifelineNames"
                :selected="timingSelected"
                :locked="frozen"
                @select="selectTimingItem"
                @move-state-change="(change: string, at: number) => dispatch({ type: 'stateChangeEdited', view: viewId, change, at })"
                @move-message="(message: string, at: number) => dispatch({ type: 'messageEdited', view: viewId, message, at })"
              />
              <!-- A flow as a sequence diagram (J97): a dashed lifeline down from each card, and
                   each step a horizontal arrow from lifeline to lifeline, its label over it. -->
              <template v-if="sequence">
                <div
                  v-for="line in sequence.lifelines"
                  :key="line.id"
                  data-testid="lifeline"
                  class="sequence-lifeline pointer-events-none absolute top-0 left-0"
                  :class="{ faded: playing !== undefined && !(playedLine?.from === line.id || playedLine?.to === line.id) }"
                  :style="{ transform: `translate(${line.x}px, ${line.top}px)`, height: `${line.bottom - line.top}px` }"
                />
                <div
                  v-for="(message, i) in sequence.messages"
                  :key="message.id"
                  data-testid="sequence-message"
                  class="sequence-message pointer-events-none absolute top-0 left-0 flex flex-col items-center"
                  :class="{ faded: playing !== undefined && playing + 1 !== Number(message.id) }"
                  :aria-label="`${objectName(message.from)} to ${objectName(message.to)}: ${message.label}`"
                  :data-reply="message.reply ? 'true' : undefined"
                  :data-direction="message.direction"
                  :data-current="playing !== undefined && playing + 1 === Number(message.id) ? 'true' : undefined"
                  :data-index="i"
                  :style="{
                    transform: `translate(${Math.min(message.x1, message.x2)}px, ${message.labelBox.y}px)`,
                    width: `${Math.abs(message.x2 - message.x1)}px`,
                  }"
                >
                  <p data-testid="sequence-label" class="vue-flow__edge-text sequence-label rounded px-1.5 py-0.5 whitespace-nowrap" :style="{ height: `${message.labelBox.height}px` }">{{ message.label }}</p>
                  <svg data-testid="sequence-line" class="sequence-line block overflow-visible" :width="Math.abs(message.x2 - message.x1)" height="10" aria-hidden="true">
                    <path
                      :d="message.direction === 'right' ? `M0 5H${Math.abs(message.x2 - message.x1) - 2}` : `M${Math.abs(message.x2 - message.x1)} 5H2`"
                      stroke="currentColor"
                      stroke-width="1.5"
                      fill="none"
                      :stroke-dasharray="message.reply ? '6 4' : undefined"
                    />
                    <path
                      :d="message.direction === 'right' ? `M${Math.abs(message.x2 - message.x1) - 9} 1L${Math.abs(message.x2 - message.x1)} 5L${Math.abs(message.x2 - message.x1) - 9} 9z` : 'M9 1L0 5L9 9z'"
                      fill="currentColor"
                    />
                  </svg>
                </div>
              </template>
              <!-- The framed object's own connections: lines of our own between a card and the
                   frame, as the frame is no card for Vue Flow to connect. No part of the object
                   has them yet: not done, nothing wrong, so dashed ink with an open head, not red. -->
              <svg v-if="boundaryLinks.length > 0" class="pointer-events-none absolute top-0 left-0 size-px overflow-visible">
                <defs>
                  <marker id="boundary-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse">
                    <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="var(--foreground)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                  </marker>
                </defs>
                <path
                  v-for="link in boundaryLinks"
                  :key="link.key"
                  data-testid="boundary-connector"
                  :d="link.path"
                  fill="none"
                  stroke="var(--foreground)"
                  stroke-width="1.5"
                  :stroke-dasharray="LINE_DASHES.dashed"
                  marker-end="url(#boundary-arrow)"
                />
                <!-- Where a pointer or a finger finds the line, wider than it is drawn (main.css
                     `.boundary-hit`): far out, pointed at or pressed, its label shows (#72). -->
                <path
                  v-for="link in boundaryLinks"
                  :key="`hit ${link.key}`"
                  class="boundary-hit"
                  :d="link.path"
                  @pointerenter="(event: PointerEvent) => event.pointerType !== 'touch' && (pointedFrameLine = frameLabelId(link.key))"
                  @pointerleave="pointedFrameLine === frameLabelId(link.key) && (pointedFrameLine = undefined)"
                  @click="chooseFrameLine(link.key)"
                />
              </svg>
              <!-- Its label, far out drawn larger, or waiting till its line is pointed at (#72, `frameLabels`). -->
              <div
                v-for="label in frameLabels"
                :key="label.key"
                data-testid="boundary-relationship"
                role="img"
                :aria-label="label.says"
                class="boundary-label text-foreground pointer-events-none absolute top-0 left-0 origin-top-left rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap"
                :class="{ 'is-legible': label.legible, 'is-placed': label.placed, 'is-pointed': label.pointed }"
                :style="{ '--label-scale': label.scale, transform: `translate(${label.at.x}px, ${label.at.y}px) scale(var(--label-scale, 1)) translate(-50%, -50%)` }"
              >
                {{ label.text }}
              </div>
              <div
                v-for="guide in hints.guides"
                :key="`${guide.upright} ${guide.at} ${guide.from}`"
                data-testid="alignment-guide"
                class="pointer-events-none absolute top-0 left-0 bg-(--line-green)"
                :style="
                  guide.upright
                    ? {
                        transform: `translate(${guide.at}px, ${guide.from - GUIDE_OVERSHOOT}px)`,
                        width: '1px',
                        height: `${guide.to - guide.from + 2 * GUIDE_OVERSHOOT}px`,
                      }
                    : {
                        transform: `translate(${guide.from - GUIDE_OVERSHOOT}px, ${guide.at}px)`,
                        width: `${guide.to - guide.from + 2 * GUIDE_OVERSHOOT}px`,
                        height: '1px',
                      }
                "
              />
              <div
                v-for="gap in hints.gaps"
                :key="`${gap.upright} ${gap.from}`"
                data-testid="spacing-guide"
                class="pointer-events-none absolute top-0 left-0 flex items-center justify-center border-(--line-green)"
                :class="gap.upright ? 'border-y-2' : 'border-x-2'"
                :style="
                  gap.upright
                    ? {
                        transform: `translate(${gap.at - GAP_MARK / 2}px, ${gap.from}px)`,
                        width: `${GAP_MARK}px`,
                        height: `${gap.to - gap.from}px`,
                      }
                    : {
                        transform: `translate(${gap.from}px, ${gap.at - GAP_MARK / 2}px)`,
                        width: `${gap.to - gap.from}px`,
                        height: `${GAP_MARK}px`,
                      }
                "
              >
                <div class="bg-(--line-green)" :class="gap.upright ? 'h-full w-0.5' : 'h-0.5 w-full'" />
              </div>
              <div
                v-for="mark in hints.sizes"
                :key="`${mark.upright} ${mark.at} ${mark.from}`"
                data-testid="size-guide"
                class="pointer-events-none absolute top-0 left-0 flex items-center justify-center border-(--line-green)"
                :class="mark.upright ? 'border-y-2' : 'border-x-2'"
                :style="
                  mark.upright
                    ? {
                        transform: `translate(${mark.at - GAP_MARK / 2}px, ${mark.from}px)`,
                        width: `${GAP_MARK}px`,
                        height: `${mark.to - mark.from}px`,
                      }
                    : {
                        transform: `translate(${mark.from}px, ${mark.at - GAP_MARK / 2}px)`,
                        width: `${mark.to - mark.from}px`,
                        height: `${GAP_MARK}px`,
                      }
                "
              >
                <div class="bg-(--line-green)" :class="mark.upright ? 'h-full w-0.5' : 'h-0.5 w-full'" />
              </div>
              <div
                v-if="drag"
                data-testid="drop-preview"
                class="border-primary/70 bg-primary/5 pointer-events-none absolute rounded-xl border-2 border-dashed"
                :style="{
                  transform: `translate(${drag.place.x}px, ${drag.place.y}px)`,
                  width: `${cardSize(view, drag.id).width}px`,
                  height: `${cardSize(view, drag.id).height}px`,
                }"
              />
            </EdgeLabelRenderer>
          </div>
        </VueFlow>
      </div>

      <CommentsPanel v-if="showComments" class="side-panel absolute top-3 right-3 z-20 max-h-[calc(100%-7.5rem)] overflow-y-auto max-sm:max-h-[30vh]" :comments="comments" />
      <!-- Where a box is used (J88), in the same corner. -->
      <UsagesPanel
        v-if="usagesShown && !showHistory && !showComments && !showHints"
        class="side-panel absolute top-3 right-3 z-20 max-h-[calc(100%-7.5rem)] overflow-y-auto max-sm:max-h-[40vh] max-sm:w-[calc(100%-1.5rem)]"
        :usages="usagesShown"
        @go="goToCard"
        @close="usagesOf = undefined"
      />
      <ComposeDriftPanel
        v-if="driftOf && !showHistory && !showComments && !showHints"
        class="side-panel absolute top-3 right-3 z-20 max-h-[calc(100%-7.5rem)] overflow-y-auto max-sm:max-h-[40vh] max-sm:w-[calc(100%-1.5rem)]"
        :name="objectName(driftOf.box)"
        :entries="drift.entries"
        :problem="drift.problem"
        :locked="frozen"
        @compare="(text: string) => driftOf && (driftOf = { box: driftOf.box, text })"
        @select="goToDrift"
        @add="addFromCompose"
        @update="updateFromCompose"
        @close="driftOf = undefined"
      />
      <DependencyMatrix v-if="matrix" v-model:open="matrixOpen" :title="matrix.title" :boxes="matrix.boxes" :cells="matrix.cells" />
      <ModelGraph v-if="graphOpen" v-model:open="graphOpen" :name="viewerFile().name" :graph="graphShown" @show="showOnItsDiagram" />
      <RequirementsGrid v-if="requirementsOpen" v-model:open="requirementsOpen" :rows="requirementRows" @show="showOnItsDiagram" />
      <ModelTree v-if="treeOpen" v-model:open="treeOpen" :lines="treeShown" :objects="workspace.model.objects" @show="showOnItsDiagram" />
      <!-- A delete that takes more than what is on screen asks first (J88). -->
      <Dialog :open="deleting !== undefined" @update:open="(open: boolean) => open || (deleting = undefined)">
        <DialogContent v-if="deleting" class="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{{ deleting.title }}</DialogTitle>
            <DialogDescription>{{ deleting.text }} Undo brings it back.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" @click="deleting = undefined">Cancel</Button>
            <Button variant="destructive" @click="confirmDelete">Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <!-- Leaving a card off the view (J94): what Delete offers outside the frame. -->
      <Dialog :open="leaving !== undefined" @update:open="(open: boolean) => open || (leaving = undefined)">
        <DialogContent v-if="leaving" class="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{{ leaving.title }}</DialogTitle>
            <DialogDescription>
              A card outside the frame is deleted on its own diagram. Here it can be left off: the note "Left off this view"
              beside the key names it, and the view no longer brings it. Undo brings it back.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" @click="leaving = undefined">Cancel</Button>
            <Button @click="confirmLeaveOff">Leave off</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <!-- The messages and fragments of a sequence diagram (J107) or a communication diagram (J112), where a flow's steps stand. -->
      <InteractionPanel
        v-if="(interactionView || communicationView || timingView) && !cornerTaken"
        ref="interactionPanel"
        class="side-panel absolute top-3 right-3 z-20 max-h-[calc(100%-7.5rem)] overflow-y-auto max-sm:max-h-[40vh] max-sm:w-[calc(100%-1.5rem)]"
        :lifelines="shownLifelines"
        :messages="shownMessages"
        :fragments="shownFragments"
        :operations="lifelineOperations"
        :drawing="drawing"
        :locked="frozen"
        @draw-again="drawAgain"
        @add="(message) => dispatch({ type: 'messageAdded', view: viewId, ...message })"
        @edit="(message: string, changes) => dispatch({ type: 'messageEdited', view: viewId, message, ...changes })"
        @move="(message: string, position: number) => dispatch({ type: 'messageMoved', view: viewId, message, position })"
        @remove="(message: string) => dispatch({ type: 'messageRemoved', view: viewId, message })"
        :interactions="otherInteractions"
        @open-interaction="openInteraction"
        @add-fragment="(operator, operands, text, interaction) => dispatch({ type: 'fragmentAdded', view: viewId, operator, operands, ...(text && { text }), ...(interaction && { interaction }) })"
        @edit-fragment="(fragment: string, guards: string[]) => dispatch({ type: 'fragmentEdited', view: viewId, fragment, guards })"
        @remove-fragment="(fragment: string) => dispatch({ type: 'fragmentRemoved', view: viewId, fragment })"
      >
        <TimingPanel
          v-if="timingView"
          :lifelines="shownTimelines"
          :state-changes="shownStateChanges"
          :constraints="shownConstraints"
          :locked="frozen"
          @style="(lifeline, style) => dispatch({ type: 'timelineStyled', view: viewId, lifeline, style })"
          @add-state-change="(change) => dispatch({ type: 'stateChangeAdded', view: viewId, ...change })"
          @remove-state-change="(change: string) => dispatch({ type: 'stateChangeRemoved', view: viewId, change })"
          @add-constraint="(constraint) => dispatch({ type: 'timeConstraintAdded', view: viewId, ...constraint })"
          @remove-constraint="(constraint: string) => dispatch({ type: 'timeConstraintRemoved', view: viewId, constraint })"
        />
      </InteractionPanel>
      <!-- The steps of a flow (J13), in the corner the history and the comments take when they are open. -->
      <FlowSteps
        v-if="flowView && !cornerTaken"
        ref="flowSteps"
        class="side-panel absolute top-3 right-3 z-20 max-h-[calc(100%-7.5rem)] overflow-y-auto max-sm:max-h-[40vh] max-sm:w-[calc(100%-1.5rem)]"
        :steps="shownSteps"
        :along="stepAlong"
        :elsewhere="stepElsewhere"
        :locked="frozen"
        :playing="playing"
        @add="addStep"
        @edit="(step: string, text: string, technology: string, reverse: boolean) => dispatch({ type: 'flowStepEdited', view: viewId, step, text, technology, reverse })"
        @move="(step: string, position: number) => dispatch({ type: 'flowStepMoved', view: viewId, step, position })"
        @remove="(step: string) => dispatch({ type: 'flowStepRemoved', view: viewId, step })"
        @play="play"
      />
      <TagsPanel
        v-if="showTags"
        class="side-panel absolute top-3 right-3 z-20 max-h-[calc(100%-7.5rem)] overflow-y-auto max-sm:max-h-[40vh] max-sm:w-[calc(100%-1.5rem)]"
        :groups="tagGroups"
        :focus="tagLens.focus"
        :hidden="tagLens.hidden"
        :perspective="perspectiveGroup?.id"
        :locked="frozen"
        @focus="(tag: string) => toggleTag('focus', tag)"
        @hide="(tag: string) => toggleTag('hidden', tag)"
        @perspective="togglePerspective"
        @clear="tagLens = { focus: [], hidden: [] }"
        @rename-tag="(tag: string, name: string) => dispatch({ type: 'tagRenamed', tag, name })"
        @remove-tag="(tag: string) => dispatch({ type: 'tagRemoved', tag })"
        @rename-group="(group: string, name: string) => dispatch({ type: 'tagGroupRenamed', group, name })"
        @remove-group="(group: string) => dispatch({ type: 'tagGroupRemoved', group })"
        @close="showTags = false"
      />
      <HintsPanel
        v-if="showHints"
        class="side-panel absolute top-3 right-3 z-20 max-h-[calc(100%-7.5rem)] overflow-y-auto max-sm:max-h-[40vh] max-sm:w-[calc(100%-1.5rem)]"
        :hints="hintsShown"
        :rule-sets="hintRuleSets"
        :locked="frozen"
        @go="showHint"
        @edit="editHint"
        @ignore="(hint: Hint) => dispatch({ type: 'hintIgnored', hint: hintKey(hint) })"
        @switch="(ruleSet: string, on: boolean) => dispatch({ type: 'hintsSwitched', ruleSet, on })"
        @close="showHints = false"
      />
      <DecisionsPanel
        v-if="showDecisions"
        ref="decisionsPanel"
        v-model:about="decisionsAboutBox"
        class="side-panel absolute top-3 right-3 z-20 max-h-[calc(100%-7.5rem)] overflow-y-auto max-sm:max-h-[55vh] max-sm:w-[calc(100%-1.5rem)]"
        :workspace="workspace"
        :locked="frozen"
        :selected="selected"
        :box-name="objectName"
        :connection-name="connectionSaid"
        :today="() => dayOf(new Date())"
        @dispatch="dispatch"
        @go="goToDecisionBox"
        @export="exportDecisions"
        @close="showDecisions = false"
      />
      <HistoryPanel
        v-if="showHistory"
        class="side-panel absolute top-3 right-3 z-20 max-h-[calc(100%-7.5rem)] max-sm:max-h-[30vh]"
        :entries="changes"
        :cursor="history.cursor"
        :viewing="viewingPast"
        @go="lookBack"
      />
      <!-- Viewing the past (J149): over the canvas, with the history closed too, until now again.
           Above the toolbar; on a phone one short row under the view's title, where the key and the
           zoom buttons leave it room, and not while the history, which takes that place, is open. -->
      <section
        v-if="viewingPast"
        aria-label="Viewing the past"
        class="bg-popover/90 text-popover-foreground absolute bottom-20 left-1/2 z-[21] flex max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-1 rounded-2xl border py-1 pr-1 pl-3 text-sm shadow-lg backdrop-blur max-sm:top-16 max-sm:bottom-auto max-sm:flex-nowrap max-sm:pl-2"
        :class="{ 'max-sm:hidden': showHistory }"
      >
        <HistoryIcon class="text-muted-foreground size-4 shrink-0 max-sm:hidden" aria-hidden="true" />
        <span class="font-medium whitespace-nowrap"><span class="max-sm:sr-only">Viewing change </span>{{ history.cursor }} of {{ history.log.length }}</span>
        <template v-if="pastAt">
          <span class="text-muted-foreground max-sm:hidden" aria-hidden="true">·</span>
          <span class="text-muted-foreground whitespace-nowrap max-sm:hidden">{{ pastAt }}</span>
        </template>
        <Button variant="ghost" size="sm" @click="backToNow">Back to now</Button>
        <Button variant="ghost" size="sm" :disabled="locked" @click="restoring = true">Restore this version</Button>
      </section>
      <Dialog v-model:open="restoring">
        <DialogContent class="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Restore this version?</DialogTitle>
            <DialogDescription>
              The diagram goes back to change {{ history.cursor }}, and the
              {{ laterChanges === 1 ? 'later change goes' : `${laterChanges} later changes go` }} from the history for good.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" @click="restoring = false">Cancel</Button>
            <Button variant="destructive" @click="restoreVersion">Restore</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <!-- What undo, redo or Arrange just changed (J125), below Undo and Redo: a live region that
           is always there, so that what comes into it is read out. -->
      <div role="status" class="pointer-events-none absolute top-3 right-3 z-30 flex max-w-[calc(100%-1.5rem)] justify-end">
        <div
          v-if="changeNote"
          data-change-note
          class="bg-popover/90 text-popover-foreground flex min-w-0 items-center gap-1 rounded-xl border py-1 pl-3 text-sm shadow-lg backdrop-blur"
          :class="changeNote.undoes === undefined ? 'pr-3' : 'pointer-events-auto pr-1'"
          @pointerenter="holdChangeNote(true)"
          @pointerleave="holdChangeNote(false)"
          @focusin="holdChangeNote(true)"
          @focusout="holdChangeNote(false)"
        >
          <span data-testid="change-note" class="truncate">{{ changeNote.text }}</span>
          <template v-if="changeNote.undoes !== undefined">
            <span class="text-muted-foreground" aria-hidden="true">·</span>
            <Button ref="changeNoteUndo" variant="ghost" size="sm" :aria-label="changeNote.undoLabel" @click="undoFromNote">Undo</Button>
          </template>
        </div>
      </div>

      <!-- Inside a box its frame says what is missing (`frameEmpty`). -->
      <div
        v-if="nodes.length === 0 && !frameEmpty"
        class="text-muted-foreground pointer-events-none absolute inset-0 grid place-content-center justify-items-center gap-3 text-sm"
      >
        <!-- Scrubbed to the start of a history that has changes (J149): no fresh start offered, the way back. -->
        <div v-if="viewingPast && history.cursor === 0" role="group" aria-label="Start of the history" class="flex flex-col items-center gap-2 *:pointer-events-auto">
          <p>Start of the history</p>
          <Button variant="outline" @click="backToNow">Back to now</Button>
        </div>
        <p v-else-if="flowView">No steps yet. Add the first in the list of steps: its cards come with it.</p>
        <p v-else-if="viewingPast">Nothing here at this change.</p>
        <p v-else>Nothing here yet. Add something from the bar below.</p>
        <!-- One main action, then the example, then the tour and the tutorials; the catalogue is in File, Import. Not while viewing the past (J149): there it would drop every change. -->
        <div v-if="workspace.model.objects.length === 0 && !frozen" role="group" aria-label="Start" class="flex flex-col items-center gap-2 *:pointer-events-auto">
          <Button @click="shapesAsked = { byKey: false }">
            <ShapesIcon aria-hidden="true" />
            Add your first box
          </Button>
          <!-- Beside a lesson the lesson leads (J162): an example or the tour would take the learner off it. -->
          <template v-if="!lessonShown">
            <Button variant="outline" @click="loadExample()">Open the bookshop example</Button>
            <Button v-if="tourOffered" variant="link" class="text-muted-foreground" @click="tour?.start()">Take the tour</Button>
            <Button v-if="!guest" variant="link" class="text-muted-foreground" @click="learning = true">Courses</Button>
          </template>
        </div>
        <Button
          v-if="kept && !locked && workspace.model.objects.length === 0 && history.log.length === 0"
          variant="outline"
          class="pointer-events-auto"
          title="The diagrams this browser kept before the app had a server, with their change log"
          @click="bringKept"
        >
          Bring the diagrams of this browser
        </Button>
      </div>

      <!-- What the quick menu started floats where the ring was. The sheet under it takes the
           click that leaves it. -->
      <Teleport to="body">
        <div v-if="floatAt && (addingKind || pickingExisting)" class="fixed inset-0 z-50" @pointerdown.self="stopAdding">
          <div
            class="float-panel bg-popover text-popover-foreground absolute rounded-2xl border p-1.5 shadow-xl"
            :style="floatStyle"
            @keydown.esc="stopAdding"
          >
            <AddObjectForm
              v-if="addingKind"
              v-model:name="newName"
              v-model:details="newDetails"
              :kind="addingKind"
              :classes="umlClasses"
              :interactions="interactionChoices"
              :uml-in-use="umlView"
              :sysml-in-use="sysmlView"
              @add="addFromForm"
              @cancel="stopAdding"
            />
            <ExistingObjectPicker v-else class="w-72" :objects="existing" @pick="placeExisting" />
          </div>
        </div>
      </Teleport>

      <Teleport to="body">
        <div v-if="groupEditing && groupEdited" class="fixed inset-0 z-50" @pointerdown.self="groupEditing = undefined">
          <div class="float-panel bg-popover text-popover-foreground absolute rounded-2xl border p-2.5 shadow-xl" :style="groupEditStyle">
            <GroupForm :key="groupEditing.id" :edit="groupEdited" :frames="groupsOutside(groupEditing.id)" @submit="saveGroup" @remove="deleteGroup" />
          </div>
        </div>
        <div v-if="editing" class="fixed inset-0 z-50" @pointerdown.self="editing = undefined">
          <!-- The room it may take (editRoom); a press beside the form goes through it to the sheet. -->
          <div v-if="editRoom" class="pointer-events-none absolute flex flex-col" :style="editRoom.style">
            <div class="min-h-0" :style="{ flex: editRoom.offset }" />
            <div class="float-panel bg-popover text-popover-foreground pointer-events-auto flex max-h-full shrink-0 flex-col rounded-2xl border p-1.5 shadow-xl">
              <AddObjectForm
                v-model:name="editName"
                v-model:details="editDetails"
                :kind="editing.kind"
                :classes="umlClasses"
                :interactions="interactionChoices"
                :uml-in-use="umlView"
                :sysml-in-use="sysmlView"
                :linked="linkedFrom(workspace.model.objects.find((o) => o.id === editing!.id))"
                :inherited="editingInherited"
                edit
                @add="commitEditing"
                @cancel="editing = undefined"
                @open-definition="openEditedDefinition"
              />
            </div>
          </div>
        </div>
      </Teleport>

      <Teleport to="body">
        <div v-if="tagsOfBox" class="fixed inset-0 z-50" @pointerdown.self="tagsOfBox = undefined">
          <div class="float-panel bg-popover text-popover-foreground absolute rounded-2xl border shadow-xl" :style="tagFormStyle">
            <TagForm
              :name="objectName(tagsOfBox.id)"
              :tags="boxTags"
              :groups="offeredTags"
              @add="tagBox"
              @remove="(tag: string) => tagsOfBox && dispatch({ type: 'objectUntagged', object: tagsOfBox.id, tag })"
              @close="tagsOfBox = undefined"
            />
          </div>
        </div>
      </Teleport>

      <Teleport to="body">
        <div v-if="iconsOf" class="fixed inset-0 z-50" @pointerdown.self="iconsOf = undefined">
          <div class="float-panel bg-popover text-popover-foreground absolute rounded-2xl border shadow-xl" :style="iconsStyle">
            <IconPicker
              :attached="iconsAttached"
              :catalogue="iconCatalogue"
              :can-change="!frozen"
              @change="pickIcons"
              @remove-from-workspace="(prefix: string) => dispatch({ type: 'iconSetRemoved', prefix })"
              @close="iconsOf = undefined"
            />
          </div>
        </div>
      </Teleport>

      <!-- What a screen reader hears of where it is after opening a box or going up (J3). -->
      <p role="status" aria-live="polite" aria-label="Where you are" class="sr-only">{{ whereYouAre }}</p>
      <!-- What the keys do on a line with the focus (J37), for a screen reader. -->
      <p id="line-keys" hidden>Enter opens its form, Delete deletes it.</p>
      <ConnectToDialog :from="connectFrom" :cards="connectTargets" @pick="connectTo" @close="connectingFrom = undefined" />
      <MoveIntoDialog :box="moveBox" :top="moveTop" :places="movePlaces" @pick="moveInto" @close="movingBox = undefined" />
      <ChangeKindDialog :box="kindBox" :libraries="kindChoices" @pick="changeKindTo" @close="kindOfBox = undefined" />
      <ExampleCatalogue v-model:open="showCatalogue" :here="catalogueHere" :adding="addingExample" @add="addExample" />
      <TutorialCatalogue v-if="!guest && !readOnly && !viewer" v-model:open="learning" :starting="lesson.starting.value" @start="startCourse" @resume="resumeCourse" />
      <TourGuide
        v-if="tourOffered"
        ref="tour"
        :scene="tourScene"
        :fresh="fresh"
        :workspace="workspaceKey"
        :load="loadExample"
        :make="tourMake"
        :open="tourOpen"
        :drop="tourDrop"
        :go="tourGo"
        :near="tourBringNear"
        :learn="viewer ? undefined : () => (learning = true)"
        :select="tourSelect"
      />

      <!-- The bar over the selected card zoomed far out (J98). With a mouse its buttons say their
           names however low the screen, and their signs alone only where the bar with words has no
           place beside the card (#75); on a touch screen below 1024 px wide or 700 px high, their
           signs alone: a dense diagram on a low screen left it no room clear of the cards around.
           Where it stands further off than beside the card, its first line names the card (#73).
           Over the toolbar beside it, where it may stand when it has no other place: z-25. While the
           card's form is open the bar waits: it lay over the form (#80). On a phone it takes the
           toolbar's row, its name, the count of its waiting line labels and its buttons in one line,
           and the toolbar gives way until the card is let go (#83). -->
      <div
        v-if="soleCard && selectionBarShown"
        ref="selectionBar"
        role="toolbar"
        aria-label="Selected card"
        @keydown="canvasKeys.onBarKeyDown"
        @focusin="canvasKeys.onBarFocusIn"
        class="bg-popover/90 absolute z-[25] flex flex-wrap items-center gap-0.5 rounded-xl border p-1 shadow-lg backdrop-blur"
        :class="[selectionBarInRow ? 'max-w-[calc(100%-2rem)] rounded-2xl py-0.5' : 'max-w-[calc(100%-1.5rem)]', { 'pointer-events-none': !selectionBarReady }]"
        :style="selectionBarStyle"
      >
        <!-- What the card is, under the buttons; where the bar stands further off, first, after the
             card's name: one line for both, which on a phone left it room above the diagram (#73). -->
        <p
          v-if="soleCard.about || selectionBarNames"
          data-bar-line
          class="text-muted-foreground truncate px-2 text-xs"
          :class="selectionBarInRow ? 'order-first flex min-w-0 flex-1' : ['w-0 min-w-full', selectionBarNames ? 'order-first pt-0.5' : 'order-last pb-0.5']"
          :title="selectionBarNames ? [soleCard.data.name, soleCard.about].filter(Boolean).join(' · ') : soleCard.about"
        ><!-- In the toolbar's row the name goes short last: what the card is gives way first (#83). --><template v-if="selectionBarInRow"><span class="text-foreground max-w-full shrink-0 truncate font-medium">{{ soleCard.data.name }}</span><span v-if="soleCard.about" class="min-w-0 truncate">&nbsp;· {{ soleCard.about }}</span></template><template v-else><template v-if="selectionBarNames"><span class="text-foreground font-medium">{{ soleCard.data.name }}</span><template v-if="soleCard.about"> · </template></template>{{ soleCard.about }}</template></p>
        <!-- The labels of its lines that wait, with no room on the canvas far out (#69): folded under
             a row that says how many, each on a line of its own when opened. Open at once they
             made the bar as high as a phone's whole diagram, over the card it is about. -->
        <Button
          v-if="soleCard.lines.length > 0"
          variant="ghost"
          size="sm"
          class="text-muted-foreground h-7 text-xs font-normal pointer-coarse:h-10"
          :class="selectionBarInRow ? 'order-first shrink-0 gap-1 px-1.5' : 'order-last w-0 min-w-full justify-start px-2'"
          :aria-expanded="linesOpen"
          aria-controls="selected-card-lines"
          title="The labels of its lines that have no room on the canvas this far out"
          @click="linesOpen = !linesOpen"
        >
          <!-- In the toolbar's row beside the card's name and the buttons (#83): "3 labels" on the
               screen, a number and an arrow alone said nothing (J177); "3 line labels" its name. -->
          <template v-if="selectionBarInRow">{{ soleCard.lines.length }}<span class="sr-only"> line</span>{{ soleCard.lines.length === 1 ? ' label' : ' labels' }}</template>
          <template v-else>{{ soleCard.lines.length === 1 ? '1 line label' : `${soleCard.lines.length} line labels` }}</template>
          <!-- In the row its words say it, with no room to spare for the arrow: the bar covered names at its ends the toolbar had left in sight (J123). -->
          <ChevronDownIcon v-if="!selectionBarInRow" data-icon="inline-end" class="transition-transform" :class="{ 'rotate-180': linesOpen }" aria-hidden="true" />
        </Button>
        <ul
          v-if="linesOpen && soleCard.lines.length > 0"
          id="selected-card-lines"
          class="text-muted-foreground w-0 min-w-full px-2 text-xs"
          :class="selectionBarInRow ? 'order-[-10000] pt-0.5' : 'order-last pb-0.5'"
        >
          <li v-for="line in soleCard.lines" :key="line" class="truncate leading-5" :title="line">{{ line }}</li>
        </ul>
        <Button v-if="soleCard.opens" variant="ghost" size="sm" :class="barButtonClass" aria-label="Open" title="Open it: the diagram inside (Enter)" @click="open(soleCard.id)">
          <ZoomInIcon aria-hidden="true" /><span data-bar-word :class="barWordClass">Open</span>
        </Button>
        <Button variant="ghost" size="sm" :class="barButtonClass" aria-label="Edit" :title="viewingPast ? PAST : 'Edit its name, description and more'" :disabled="viewingPast" @click="editSoleCard">
          <PencilIcon aria-hidden="true" /><span data-bar-word :class="barWordClass">Edit</span>
        </Button>
        <Button v-if="!selectionBarInRow" variant="ghost" size="sm" :class="barButtonClass" aria-label="Icons" :title="viewingPast ? PAST : 'Give it icons'" :disabled="viewingPast" @click="iconsOfSoleCard">
          <ImagePlusIcon aria-hidden="true" /><span data-bar-word :class="barWordClass">Icons</span>
        </Button>
        <Button v-if="!selectionBarInRow" variant="ghost" size="sm" :class="barButtonClass" aria-label="Connect to…" :title="viewingPast ? PAST : 'Draw a line from it to another card, without a drag'" :disabled="viewingPast" @click="connectingFrom = soleCard.id">
          <SplineIcon aria-hidden="true" /><span data-bar-word :class="barWordClass">Connect to…</span>
        </Button>
        <CardMenu :items="soleCardMenu">
          <Button ref="soleCardMore" variant="ghost" size="sm" :class="barButtonClass" aria-label="More actions" title="More actions: tags, leave it off, move it into another box, change its kind and more">
            <EllipsisIcon aria-hidden="true" /><span data-bar-word :class="barWordClass">More</span>
          </Button>
        </CardMenu>
        <!-- In the toolbar's row, what the toolbar held for the card while it gives way (#83): Delete,
             as the quick menu's (J34), and letting the card go, which brings the toolbar back. -->
        <template v-if="selectionBarInRow">
          <Button
            v-if="!locked"
            variant="ghost"
            size="sm"
            :class="barButtonClass"
            class="text-destructive hover:bg-destructive/10 hover:text-destructive"
            aria-label="Delete"
            :title="viewingPast ? PAST : 'Delete it'"
            :disabled="viewingPast"
            @click="removeSelected([soleCard.id])"
          >
            <Trash2Icon aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="sm" :class="barButtonClass" :aria-label="`Done with ${soleCard.data.name}`" title="Let it go: the toolbar comes back" @click="letGoOfCard">
            <XIcon aria-hidden="true" />
          </Button>
        </template>
      </div>
      <div
        id="diagram-tools"
        ref="toolbar"
        role="toolbar"
        aria-label="Diagram tools"
        class="bg-popover/90 absolute bottom-4 left-1/2 z-20 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-1 rounded-2xl border p-1.5 shadow-lg backdrop-blur max-[359px]:gap-0"
        :class="{ invisible: toolsGiveWay }"
        :style="toolbarStyle"
      >
        <template v-if="locked">
          <p v-if="readOnly" class="text-muted-foreground flex items-center gap-2 px-2 text-sm">
            <EyeIcon class="size-4" aria-hidden="true" />
            Read-only
          </p>
          <p v-else-if="viewer" class="text-muted-foreground flex items-center gap-2 px-2 text-sm" title="You are a viewer of this workspace: its owner can make you an editor">
            <EyeIcon class="size-4" aria-hidden="true" />
            View only: you can look, not change
          </p>
          <template v-else>
          <p class="text-muted-foreground flex items-center gap-2 px-2 text-sm">
            <LockIcon class="size-4" aria-hidden="true" />
            Locked: look, don't change
          </p>
          <Button variant="ghost" size="lg" @click="locked = false">
            <LockOpenIcon aria-hidden="true" />
            Unlock
          </Button>
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label="Comment"
            title="Comment: click where it goes, on the canvas or a card (C)"
            :aria-pressed="comments.placing.value"
            :class="{ 'bg-accent': comments.placing.value }"
            @click="comments.placing.value = !comments.placing.value"
          >
            <MessageSquarePlusIcon aria-hidden="true" />
          </Button>
          </template>
          <Button
            v-if="notesHere"
            variant="ghost"
            size="icon-lg"
            :aria-label="notesHidden ? 'Show sticky notes' : 'Hide sticky notes'"
            :title="notesHidden ? 'Show sticky notes' : 'Hide sticky notes'"
            :aria-pressed="notesHidden"
            @click="notesHidden = !notesHidden"
          >
            <component :is="notesHidden ? EyeIcon : EyeOffIcon" aria-hidden="true" />
          </Button>
        </template>
        <AddObjectForm
          v-else-if="addingKind && !floatAt"
          v-model:name="newName"
          v-model:details="newDetails"
          :kind="addingKind"
          :classes="umlClasses"
          :interactions="interactionChoices"
          :uml-in-use="umlView"
          :sysml-in-use="sysmlView"
          @add="addFromForm"
          @cancel="stopAdding"
        />

        <template v-else>
          <ShapePicker
            :ask="shapesAsked"
            :kinds="kinds"
            :notation="drawnIn"
            :disabled="viewingPast ? PAST : undefined"
            @pick="(kind: ElementKind, technology?: string, shape?: BoxShape, icon?: string, uml?: UmlMetaclass, pseudostate?: PseudostateKind, sysml?: SysmlMetaclass, pin?: 'in' | 'out') => startAdding(kind, undefined, technology, shape, icon, uml, pseudostate, sysml, pin)"
          />
          <!-- Sticky notes (J69): a button of their own, and a way to hide them all. -->
          <Button
            variant="ghost"
            size="lg"
            aria-label="Add sticky note"
            :title="viewingPast ? PAST : 'Add a sticky note, or drag it where it goes: let go on a shape, it sticks there'"
            :disabled="viewingPast"
            @click="startAddingNote"
            @pointerdown="(event: PointerEvent) => viewingPast || startToolDrag('note', event)"
          >
            <StickyNoteIcon aria-hidden="true" />
            <span class="max-lg:sr-only">Sticky note</span>
            <span class="tool-word" aria-hidden="true">Note</span>
          </Button>
          <Button
            v-if="notesHere"
            variant="ghost"
            size="icon-lg"
            :aria-label="notesHidden ? 'Show sticky notes' : 'Hide sticky notes'"
            :title="notesHidden ? 'Show sticky notes' : 'Hide sticky notes'"
            :aria-pressed="notesHidden"
            :class="{ 'bg-accent': notesHidden }"
            @click="notesHidden = !notesHidden"
          >
            <component :is="notesHidden ? EyeIcon : EyeOffIcon" aria-hidden="true" />
            <span class="tool-word" aria-hidden="true">{{ notesHidden ? 'Show' : 'Hide' }}</span>
          </Button>

          <Button
            variant="ghost"
            size="lg"
            aria-label="Comment"
            title="Comment: click where it goes, on the canvas or a card (C)"
            :aria-pressed="comments.placing.value"
            :class="{ 'bg-accent': comments.placing.value }"
            @click="comments.placing.value = !comments.placing.value"
          >
            <MessageSquarePlusIcon aria-hidden="true" />
            <span class="max-lg:sr-only">Comment</span>
            <span class="tool-word" aria-hidden="true">Comment</span>
          </Button>

          <!-- Below 360 px (a 320 px phone) the bar keeps to the screen without its gaps: its buttons
               keep their size, the lines between the groups say where one ends (J158). -->
          <span class="bg-border mx-1 h-5 w-px max-[359px]:mx-0" aria-hidden="true" />

          <Popover :open="pickingExisting && !floatAt" @update:open="(open: boolean) => (open ? (pickingExisting = true) : stopAdding())">
            <PopoverTrigger as-child>
              <!-- On a phone the toolbar keeps to the screen: the buttons after "Add shape" show their signs only.
                   This one, the longest, already on a tablet: else the toolbar covers the zoom buttons. -->
              <Button variant="ghost" size="lg" :disabled="viewingPast || existing.length === 0" aria-label="Add existing object" :title="viewingPast ? PAST : 'Add existing object'">
                <CopyPlusIcon aria-hidden="true" />
                <span class="max-lg:sr-only">Add existing object</span>
                <span class="tool-word" aria-hidden="true">Existing</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent side="top" class="w-72 p-0">
              <ExistingObjectPicker :objects="existing" @pick="placeExisting" />
            </PopoverContent>
          </Popover>

          <Button
            v-if="touch"
            variant="ghost"
            size="icon-lg"
            aria-label="Select several"
            title="Select several: a tap adds a card or takes it out"
            :aria-pressed="selectSeveral"
            :class="{ 'bg-accent': selectSeveral }"
            @click="selectSeveral = !selectSeveral"
          >
            <ListChecksIcon aria-hidden="true" />
            <span class="tool-word" aria-hidden="true">Several</span>
          </Button>

          <!-- What a selection does: always there, disabled while it has nothing to do, so that the
               toolbar keeps its width and no button moves under the pointer when a card is
               selected or let go (#71). On a narrow screen the two show their signs only. -->
          <span class="bg-border mx-0.5 h-5 w-px max-[359px]:mx-0" aria-hidden="true" />
          <Popover v-model:open="grouping">
            <PopoverTrigger as-child>
              <Button variant="ghost" size="lg" :disabled="viewingPast || selectedGroupable.length === 0" :title="viewingPast ? PAST : groupTitle">
                <GroupIcon aria-hidden="true" />
                <span class="max-lg:sr-only">Group</span>
                <span class="tool-word" aria-hidden="true">Group</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent side="top" align="center" class="w-auto">
              <GroupForm :existing="view.groups ?? []" :ungroup="selectedGrouped" @submit="groupSelected" @ungroup="ungroupSelected" />
            </PopoverContent>
          </Popover>
          <!-- Red only while it has something to delete, and a step apart from Group (J154): a red
               button at rest beside Group read as a danger at hand. -->
          <Button
            variant="ghost"
            size="lg"
            class="enabled:text-destructive enabled:hover:bg-destructive/10 enabled:hover:text-destructive ml-1.5 max-[359px]:ml-0"
            aria-label="Delete"
            :title="deleteTitle"
            :disabled="viewingPast || (selected.length === 0 && !lineToDelete)"
            @click="deleteSelection"
          >
            <Trash2Icon aria-hidden="true" />
            <span class="max-sm:sr-only">Delete</span>
            <span class="tool-word" aria-hidden="true">Delete</span>
          </Button>
        </template>
      </div>
    </div>
    </main>
  </div>
</template>
