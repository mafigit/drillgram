import type { CommentEvent } from '../comments'
import type { WorkspaceEvent } from '../events'
import { hintWith, insideOf, keyOf } from './facts'
import type { Shot, ThingKind } from './facts'

// Where an event names things by their ids (bringTogether.ts): the fields known to hold one, and of
// what. A name, a text and an id of another workspace are none. The core has the same table in
// packages/core/src/together/ids.rs.

type Field = readonly [path: string, kind: ThingKind]

const DETAILS: readonly Field[] = [['details.uml.interaction', 'interaction'], ['details.uml.connection', 'connection'], ['details.sysml.origin.source', 'source'], ['details.sysml.inherited', 'object']]
const VIEW: Field = ['view', 'view']
const OBJECT: Field = ['object', 'object']
const OBJECTS: Field = ['objects[]', 'object']
const CONNECTION: Field = ['connection', 'connection']
const ABOUT: readonly Field[] = [['number', 'decision'], ['boxes[]', 'object'], ['connections[]', 'connection']]

/**
 * Every kind of change, and its fields that hold ids. One that is not here is one this version does
 * not know: a new kind is refused by the compiler until it says where its ids are.
 */
const CHANGES: Readonly<Record<WorkspaceEvent['type'], readonly Field[]>> = {
  objectAdded: [VIEW, ...DETAILS],
  objectsCopied: [VIEW, ['copies[].object', 'object']],
  viewAdded: [VIEW, ['interaction', 'interaction'], ['expose[]', 'object'], ['sysml.within', 'view'], ['sysml.origin.source', 'source'], ['sysml.undecided[].box', 'object']],
  viewRenamed: [VIEW],
  viewSysmlSet: [VIEW, ['filtered.shown[]', 'object'], ['filtered.undecided[].box', 'object']],
  viewMoved: [VIEW, ['into', 'object']],
  viewRemoved: [VIEW],
  flowAdded: [VIEW],
  flowStepAdded: [VIEW, CONNECTION],
  flowStepEdited: [VIEW, ['step', 'step']],
  flowStepMoved: [VIEW, ['step', 'step']],
  flowStepRemoved: [VIEW, ['step', 'step']],
  flowStyleSet: [VIEW],
  cardsGrouped: [VIEW, OBJECTS],
  cardsUngrouped: [VIEW, OBJECTS],
  groupEdited: [VIEW, ['group', 'frame'], ['parent', 'frame']],
  groupRemoved: [VIEW, ['group', 'frame']],
  objectPlaced: [VIEW, OBJECT],
  objectsMoved: [VIEW, ['moves[].object', 'object']],
  noteAttached: [VIEW, ['note', 'object'], OBJECT],
  objectFilled: [OBJECT],
  noteDetached: [VIEW, ['note', 'object']],
  portAdded: [VIEW, OBJECT, ['uml.interaction', 'interaction'], ['uml.connection', 'connection']],
  cardResized: [VIEW, OBJECT],
  objectRenamed: [OBJECT],
  objectEdited: [OBJECT, ['card.view', 'view'], ...DETAILS],
  objectIconsSet: [OBJECT],
  iconsImported: [],
  iconSetRemoved: [],
  objectsRemoved: [OBJECTS],
  cardsRemoved: [VIEW, OBJECTS],
  connected: [VIEW, ['from', 'object'], ['to', 'object'], ['sysml.inherited', 'connection']],
  connectionLabelled: [CONNECTION],
  connectionColoured: [CONNECTION],
  connectionLined: [CONNECTION],
  connectionTyped: [CONNECTION, ['sysml.inherited', 'connection']],
  viewNotationSet: [VIEW],
  contextViewAdded: [OBJECT],
  viewEnclosingSet: [VIEW],
  connectionsRemoved: [['connections[]', 'connection']],
  exampleLoaded: [],
  exampleAdded: [VIEW],
  workspaceBrought: [],
  viewArranged: [VIEW, ['cards[].object', 'object']],
  // The ids of its diagram are the file's.
  diagramImported: [VIEW],
  hintsSwitched: [],
  hintIgnored: [],
  keyMeaningSet: [],
  // The group and the tag by their names: of those that are there, or new ones.
  objectTagged: [OBJECT],
  objectUntagged: [OBJECT, ['tag', 'tag']],
  tagRenamed: [['tag', 'tag']],
  tagRemoved: [['tag', 'tag']],
  tagGroupRenamed: [['group', 'tagGroup']],
  tagGroupRemoved: [['group', 'tagGroup']],
  cardsLeftOff: [VIEW, OBJECTS],
  cardShownAgain: [VIEW, OBJECT],
  objectMovedInto: [OBJECT, ['into', 'object']],
  // The ids of its sources are other workspaces'.
  workspacesGathered: [VIEW],
  decisionAdded: ABOUT,
  decisionEdited: ABOUT,
  decisionStatusSet: [['number', 'decision'], ['by', 'decision']],
  decisionLinked: ABOUT,
  decisionUnlinked: ABOUT,
  decisionRemoved: ABOUT,
  interactionAdded: [VIEW, ['lifelines[]', 'object']],
  lifelineMoved: [VIEW, OBJECT],
  messageAdded: [VIEW, ['from', 'object'], ['to', 'object'], CONNECTION, ['fragment', 'fragment']],
  messageEdited: [VIEW, ['message', 'message'], ['from', 'object'], ['to', 'object'], CONNECTION],
  messageMoved: [VIEW, ['message', 'message']],
  messageRemoved: [VIEW, ['message', 'message']],
  fragmentAdded: [VIEW, ['operands[].messages[]', 'message'], ['covers[]', 'object'], ['interaction', 'interaction']],
  fragmentEdited: [VIEW, ['fragment', 'fragment'], ['covers[]', 'object'], ['interaction', 'interaction']],
  fragmentRemoved: [VIEW, ['fragment', 'fragment']],
  // A profile and a stereotype by their names.
  stereotypeDefined: [],
  interactionOpened: [VIEW, OBJECT, ['interaction', 'interaction']],
  stateChangeAdded: [VIEW, ['lifeline', 'object']],
  stateChangeEdited: [VIEW, ['change', 'stateChange']],
  stateChangeRemoved: [VIEW, ['change', 'stateChange']],
  timeConstraintAdded: [VIEW, ['lifeline', 'object']],
  timeConstraintRemoved: [VIEW, ['constraint', 'timeConstraint']],
  timelineStyled: [VIEW, ['lifeline', 'object']],
  constraintAdded: [VIEW, OBJECT, CONNECTION],
  // Its changes one by one (`renamedChange`, bringTogether.ts).
  changesApplied: [],
  checkpointLoaded: [],
  objectKindChanged: [OBJECT],
}

const THREAD: Field = ['thread', 'thread']
const COMMENTS: Readonly<Record<CommentEvent['type'], readonly Field[]>> = {
  started: [VIEW, ['card.object', 'object']],
  replied: [THREAD],
  resolved: [THREAD],
  reopened: [THREAD],
  deleted: [THREAD],
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether this version knows a change, and those in it. */
export function isKnownChange(event: unknown): event is WorkspaceEvent {
  if (!isObject(event) || typeof event.type !== 'string' || !Object.hasOwn(CHANGES, event.type)) return false
  return event.type !== 'changesApplied' || (Array.isArray(event.events) && event.events.every(isKnownChange))
}
export const isKnownComment = (event: unknown): event is CommentEvent => isObject(event) && typeof event.type === 'string' && Object.hasOwn(COMMENTS, event.type)

/** A thing an event names that is not there on the other side. */
export interface Lost {
  kind: ThingKind
  id: string
  origin: string
}

const FRAMED: ReadonlySet<ThingKind> = new Set(['frame', 'step'])
const PLAYED: ReadonlySet<ThingKind> = new Set(['message', 'fragment', 'stateChange', 'timeConstraint'])

const byOrigin = new WeakMap<object, ReadonlyMap<string, string>>()
/** The id of a thing by its kind and origin. */
export function idIn({ origins }: Shot, kind: ThingKind, origin: string): string | undefined {
  let ids = byOrigin.get(origins)
  if (!ids) {
    const found = new Map<string, string>()
    for (const [key, one] of origins) {
      const [of, , id] = key.split('\n') as [string, string, string]
      found.set(`${of}\n${one}`, id)
    }
    byOrigin.set(origins, (ids = found))
  }
  return ids.get(`${kind}\n${origin}`)
}

/**
 * The id the same thing has in another workspace. An id of nothing here stays as it is, and so does
 * that of a thing that is not there, which `lost` is told.
 */
function idThere(kind: ThingKind, id: string, within: string, here: Shot, there: Shot, lost: Lost[]): string {
  const origin = here.origins.get(keyOf(kind, id, within))
  if (origin !== undefined) {
    const found = idIn(there, kind, origin)
    if (found !== undefined) return found
    // The view inside a box is there as soon as somebody looks.
    const box = kind === 'view' ? insideOf(id) : undefined
    if (box === undefined) {
      lost.push({ kind, id, origin })
      return id
    }
  }
  const box = kind === 'view' ? insideOf(id) : undefined
  return box === undefined ? id : `inside-${idThere('object', box, '', here, there, lost)}`
}

/** A value with what is at a path said another way; the same value where nothing is. */
function withAt(value: unknown, path: readonly string[], change: (id: unknown) => unknown): unknown {
  const [step, ...rest] = path
  if (step === undefined) return change(value)
  if (step === '[]') {
    if (!Array.isArray(value)) return value
    const items = value.map((item) => withAt(item, rest, change))
    return items.some((item, i) => item !== value[i]) ? items : value
  }
  if (!isObject(value) || !Object.hasOwn(value, step)) return value
  const changed = withAt(value[step], rest, change)
  return changed === value[step] ? value : { ...value, [step]: changed }
}
const stepsOf = (path: string) => path.split('.').flatMap((step) => (step.endsWith('[]') ? [step.slice(0, -2), '[]'] : [step]))

/** An event with the ids of the workspace it was made in (`here`) said as those the same things have in another (`there`). */
export function renamed<E extends WorkspaceEvent | CommentEvent>(event: E, here: Shot, there: Shot, lost: Lost[]): E {
  const fields = (Object.hasOwn(CHANGES, event.type) ? CHANGES[event.type as WorkspaceEvent['type']] : COMMENTS[event.type as CommentEvent['type']]) ?? []
  const view = 'view' in event && typeof event.view === 'string' ? event.view : ''
  const interaction = here.ws.views.find((v) => v.id === view)?.interaction ?? ''
  let changed: unknown = event
  for (const [path, kind] of fields) {
    const within = FRAMED.has(kind) ? view : PLAYED.has(kind) ? interaction : ''
    changed = withAt(changed, stepsOf(path), (id) => {
      // A decision is named by its number; an empty id takes a reference away.
      if (kind === 'decision') return typeof id === 'number' ? Number(idThere(kind, String(id), '', here, there, lost)) : id
      return typeof id === 'string' && id !== '' ? idThere(kind, id, within, here, there, lost) : id
    })
  }
  if (event.type === 'hintIgnored' && typeof event.hint === 'string') {
    const hint = hintWith(event.hint, (kind, id) => idThere(kind, id, '', here, there, lost))
    if (hint !== event.hint) return { ...event, hint }
  }
  return changed as E
}

/** The boxes a change puts on a view, or gives a place or a size there, itself: of any other card those are the view's to say. */
export function placedBy(event: WorkspaceEvent): string[] {
  switch (event.type) {
    case 'objectsMoved':
      return (event.moves ?? []).map((move) => move.object)
    case 'viewArranged':
      return (event.cards ?? []).map((card) => card.object)
    case 'cardResized':
    case 'objectPlaced':
    case 'cardShownAgain':
      return [event.object]
    case 'objectsCopied':
      return (event.copies ?? []).map((copy) => copy.object)
    case 'objectEdited':
      return event.card ? [event.object] : []
    case 'noteAttached':
    case 'noteDetached':
      return event.to ? [event.note] : []
    case 'changesApplied':
      return event.events.flatMap(placedBy)
    default:
      return []
  }
}
