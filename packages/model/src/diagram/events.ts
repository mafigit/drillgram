import { ownOf, put } from '../own'
import { moveSysmlView, setSysmlView, withSysmlViewData } from '../sysml/views'
import type { SysmlView, SysmlViewChange, SysmlViewFiltered } from '../sysml/views'
import { exampleNamed, exampleWorkspace } from './catalogue'
import { addExample } from './addExample'
import type { Diagram, ElementKind, GroupStyle, LineColour, LineStyle, FillColour } from './model'
import { NOTATION_LABEL } from '../uml/model'
import type { UmlConnection, UmlElement, ViewNotation } from '../uml/model'
import { addPort, keptPorts } from '../uml/ports'
import { keptNestedParts } from '../sysml/nesting'
import { keptInheritedFeatures } from '../sysml/inherited'
import type { SysmlConnection } from '../sysml/model'
import { importIcons, removeIconSet } from './customIcons'
import type { IconSetDetails } from './customIcons'
import {
  addContextView,
  enclosingSwitch,
  keptClearOfFrames,
  setViewEnclosing,
  addFlow,
  addFlowStep,
  addObject,
  addView,
  copyObject,
  editFlowStep,
  editGroup,
  groupCards,
  arrangeView,
  connect,
  attachNote,
  fillObject,
  detachNote,
  isStickyNote,
  keptLeftOff,
  withSysmlLayoutsCaptured,
  leaveOff,
  moveFlowStep,
  moveInto,
  changeKind,
  droppedByKindChange,
  kindChangeProblem,
  kindInWords,
  moveObjects,
  openView,
  parseWorkspace,
  placeObject,
  removeCards,
  removeObjects,
  editObject,
  importDiagram,
  removeConnections,
  removeFlowStep,
  stepOnlyEnds,
  removeGroup,
  removeView,
  renameObject,
  renameView,
  resizeCard,
  setObjectIcons,
  setConnectionColour,
  setConnectionLine,
  setConnectionLabel,
  setConnectionUml,
  setConnectionSysml,
  setFlowStyle,
  setViewNotation,
  showAgain,
  viewTitle,
  ungroupCards,
} from './workspace'
import type { ArrangedCard, BoxKind, FlowStyle, ObjectDetails, Point, Size, Workspace } from './workspace'
import { MAX_KEY_MEANING } from './workspace'
import { gatherSources, gatheredChanges } from './gather'
import { sameWorkspace } from './sameWorkspace'
import type { GatheredSource } from './gather'
import { ignoreHint, ignoredHintSubject, keptHintSettings, ruleSetName, switchRuleSet } from './hints'
import { keptTags, removeTag, removeTagGroup, renameTag, renameTagGroup, tagObject, untagObject } from './tags'
import { addDecision, adrName, nextDecisionNumber, editDecision, keptDecisions, linkDecision, removeDecision, setDecisionStatus, unlinkDecision } from './decisions'
import type { DecisionStatus } from './decisions'
import { applyInteractionEvent, describeInteractionEvent, isInteractionEvent } from '../uml/interactionEvents'
import type { InteractionEvent } from '../uml/interactionEvents'
import { importInteractionAnywhere, importNamedInteractions, importedInteractionName, importedInteractionNotation, keptInteractionsAfter, showInteraction } from '../uml/sequenceDiagram'
import { applyProfileEvent, describeProfileEvent, isProfileEvent } from '../uml/profileEvents'
import type { ProfileEvent } from '../uml/profileEvents'
import { applyInteractionOverviewEvent, describeInteractionOverviewEvent, isInteractionOverviewEvent } from '../uml/interactionOverviewEvents'
import type { InteractionOverviewEvent } from '../uml/interactionOverviewEvents'
import { applyTimingEvent, describeTimingEvent, isTimingEvent } from '../uml/timingEvents'
import type { TimingEvent } from '../uml/timingEvents'
import { INTERACTION_DIAGRAM, interactionNotation } from '../uml/interactionViews'
import type { InteractionNotation } from '../uml/interactionViews'
import { applyConstraintEvent, describeConstraintEvent, isConstraintEvent } from '../uml/constraints'
import type { ConstraintEvent } from '../uml/constraints'

/**
 * A change to a workspace, as the change log keeps it. Every change the editor makes is one of
 * these, applied by `applyEvent`: a workspace is its start plus its events, in order.
 * `view` is the diagram the change was made on.
 */
export type WorkspaceEvent =
  /** `at`: where the card is wanted; it goes to the usual free place when that is taken. */
  | {
      type: 'objectAdded'
      view: string
      kind: ElementKind
      name: string
      details?: ObjectDetails
      at?: Point
      /** The size of the new card, when its text needs more room than a card has. */
      size?: Size
    }
  /** Cards of a diagram were copied, all in one go; `at` is where each copy is wanted. */
  | { type: 'objectsCopied'; view: string; copies: { object: string; at?: Point }[] }
  /**
   * One more view of the box `view` is about, starting with that view's cards (`copy`) or empty;
   * with `interaction`, one that shows that interaction drawn in `notation`: a communication
   * diagram (J112) when it says none, as a log written before it says, or a timing diagram (J115).
   */
  | { type: 'viewAdded'; view: string; name: string; copy: boolean; interaction?: string; notation?: InteractionNotation; sysml?: SysmlView; expose?: string[] }
  | { type: 'viewRenamed'; view: string; name: string }
  /**
   * A SysML view's filters, viewpoints, type or rendering changed (SysML 8/10): a list given
   * replaces the one there, `null` takes a type or rendering off. With `filtered`, what its filters
   * say of its boxes, worked out where the parser is (`sysmlViewFiltered`): its cards become those.
   */
  | { type: 'viewSysmlSet'; view: string; sysml: SysmlViewChange; filtered?: SysmlViewFiltered }
  /** A SysML view moved into another box, with the views inside it; none: to the Overview (SysML 8/10). */
  | { type: 'viewMoved'; view: string; into?: string }
  | { type: 'viewRemoved'; view: string }
  /** A flow (J13) of the box `view` is about: a view of its own that tells numbered steps. */
  | { type: 'flowAdded'; view: string; name: string }
  /**
   * A step added to the flow `view`, along a connection; `reverse`: back, a reply. `position`: its
   * place in the order, 0 the first; the last without.
   */
  | { type: 'flowStepAdded'; view: string; connection: string; text: string; technology?: string; reverse?: boolean; position?: number }
  /** `technology` empty takes it away; left out, it and `reverse` stay. */
  | { type: 'flowStepEdited'; view: string; step: string; text: string; technology?: string; reverse?: boolean }
  /** A step put at another place in the order of its flow, 0 the first. */
  | { type: 'flowStepMoved'; view: string; step: string; position: number }
  | { type: 'flowStepRemoved'; view: string; step: string }
  /** A flow drawn in another of C4's two styles (J97). */
  | { type: 'flowStyleSet'; view: string; style: FlowStyle }
  /** Cards of a view were put in a frame; `name` of a frame that is there: they joined it. `what`: what the frame is. */
  | { type: 'cardsGrouped'; view: string; objects: string[]; name: string; what?: string; style?: GroupStyle; colour?: LineColour; opacity?: number }
  | { type: 'cardsUngrouped'; view: string; objects: string[] }
  /**
   * `style`: how the frame is drawn, `''` plain; left out (as before frames had styles) it stays.
   * `parent`: the frame it stands in (J79), `''` none; left out, it stays where it is.
   * `colour` (`''` none) and `opacity` (J86): left out, they stay.
   */
  | {
      type: 'groupEdited'
      view: string
      group: string
      name: string
      what: string
      style?: GroupStyle | ''
      parent?: string
      colour?: LineColour | ''
      opacity?: number
    }
  | { type: 'groupRemoved'; view: string; group: string }
  /** An object of the model was put on one more diagram. */
  | { type: 'objectPlaced'; view: string; object: string; at?: Point }
  /** One drag: every card that was dragged along. */
  | { type: 'objectsMoved'; view: string; moves: { object: string; to: Point }[] }
  /** A sticky note was stuck on another card (`object`), and put at `to`: it goes along with that card now. */
  | { type: 'noteAttached'; view: string; note: string; object: string; to?: Point }
  /** The colour of a sticky note's paper; none: yellow again. */
  | { type: 'objectFilled'; object: string; colour?: FillColour }
  /** A sticky note was taken off the card it was stuck on, and put at `to`. */
  | { type: 'noteDetached'; view: string; note: string; to?: Point }
  /**
   * A UML port (J109) was added to the box `object` on the view `view`: a box inside it, stuck on its
   * border there, nearest to `at` (its card's top-left corner). `uml`: its type, multiplicity and
   * the interfaces it provides and requires.
   */
  | { type: 'portAdded'; view: string; object: string; name: string; uml?: Partial<UmlElement>; at?: Point }
  /** A card was made larger or smaller at a corner or side; `to`: its new top-left corner. */
  | { type: 'cardResized'; view: string; object: string; size: Size; to?: Point }
  | { type: 'objectRenamed'; object: string; name: string }
  /** An object's name and details, changed together in its form. */
  | {
      type: 'objectEdited'
      object: string
      name: string
      details: ObjectDetails
      /** The room the card needs for its new text on the diagram it was edited on, and where it then stands. */
      card?: { view: string; size: Size; to?: Point }
    }
  /** The icons on the corner of an object's card, all of them, in their order. */
  | { type: 'objectIconsSet'; object: string; icons: string[] }
  /**
   * Custom icons came into the workspace (#104): some icons of a set, sanitised, by name, with
   * the set's details (customIcons.ts). Refused whole when one cannot come.
   */
  | { type: 'iconsImported'; set: IconSetDetails; icons: Record<string, string> }
  /** A custom icon set and its icons went out of the workspace (#104); the cards keep the names. */
  | { type: 'iconSetRemoved'; prefix: string }
  /** Objects were deleted from the model, from every view: what "Delete" wrote until 2026-11-27, and an agent's `delete_boxes`. */
  | { type: 'objectsRemoved'; objects: string[] }
  /** "Delete" on cards of a view: deleted where the object is at home, else taken off that view only (`removeCards`). */
  | { type: 'cardsRemoved'; view: string; objects: string[] }
  /** `uml`: what it is in UML, when it is drawn as a UML relationship; `sysml` so in SysML v2 (SysML 1/10). */
  | { type: 'connected'; view: string; from: string; to: string; label?: string; technology?: string; uml?: UmlConnection; sysml?: SysmlConnection }
  | { type: 'connectionLabelled'; connection: string; label: string; technology?: string }
  /** The colour of a connection's line; none takes it off. */
  | { type: 'connectionColoured'; connection: string; colour?: LineColour }
  /** The style of a connection's line, dashed or dotted; none: solid again (J85). */
  | { type: 'connectionLined'; connection: string; line?: LineStyle }
  /**
   * What a connection is in UML: an association with its ends, a generalization; none: nothing in
   * UML. With `sysml` (SysML 1/10) it says what the connection is in SysML v2 instead, `null` for
   * nothing, and leaves what it is in UML alone: the two layers are independent.
   */
  | { type: 'connectionTyped'; connection: string; uml?: UmlConnection; sysml?: SysmlConnection | null }
  /** The notation a view is drawn in (a UML class diagram); none: boxes, as ever. A hint only. */
  | { type: 'viewNotationSet'; view: string; notation?: ViewNotation }
  /** The System Context view of a box on the Overview was made (J95): it fills itself. */
  | { type: 'contextViewAdded'; object: string }
  /** The box around the opened box of a view drawn as a boundary, or not (J96); none: as its kind says. */
  | { type: 'viewEnclosingSet'; view: string; shown?: boolean }
  | { type: 'connectionsRemoved'; connections: string[] }
  /**
   * An example of the catalogue (J90) was loaded into an empty workspace: `example` is its id,
   * left out the bookshop, as before there was a catalogue. `edition`: which one of it (the
   * bookshop's: `EXAMPLE_EDITION`); left out, as before there were editions, the first.
   * `start`: the workspace was made from it (on Home): where its history starts, which undo does
   * not take back (J175); left out, loaded into a workspace there was, which undo empties again.
   */
  | { type: 'exampleLoaded'; edition?: number; example?: string; start?: true }
  /**
   * An example of the catalogue (J90) was added to a view of a workspace that has something: its
   * boxes and diagrams join the workspace's, its Overview's cards come onto the view (`addExample`).
   */
  | { type: 'exampleAdded'; view: string; example: string; edition: number }
  /**
   * A whole workspace was put into an empty one: what a browser had kept from before the app
   * had a server, as it stood when its own change log began.
   */
  | { type: 'workspaceBrought'; workspace: Workspace }
  /** The layout engine laid out a diagram: every card it placed, with its place and size. */
  | { type: 'viewArranged'; view: string; cards: ArrangedCard[] }
  /**
   * A diagram written as text (Mermaid, D2) was brought onto a diagram; `places` are where its
   * elements are wanted there, by their ids in the file, and how large where the file says (XMI, #43).
   */
  | {
      type: 'diagramImported'
      view: string
      diagram: Diagram
      places?: Record<string, Point & Partial<Size>>
      /** Where the elements inside others go, each on the view inside the box it stands in (SysML 2/10); where there is room without. */
      inside?: Record<string, Point & Partial<Size>>
      /** The places are a drawing's (J180, J182, J67): each card where it is wanted, on another too; none moved. */
      asDrawn?: true
    }
  /** A rule set of hints (J87) was switched on or off for the workspace, by its id ("c4"). */
  | { type: 'hintsSwitched'; ruleSet: string; on: boolean }
  /** A hint was ignored where it is, by its `hintKey`. */
  | { type: 'hintIgnored'; hint: string }
  /**
   * What an entry of the key means (J92), for the whole workspace, by the entry's ID; none takes
   * the meaning off. `label` is the entry's words when it was said, for the history.
   */
  | { type: 'keyMeaningSet'; entry: string; label: string; meaning?: string }
  /**
   * A box was given a tag of a group (J12), both by their names: made when they are new. Its tag
   * of that group before goes: a box has one of each group.
   */
  | { type: 'objectTagged'; object: string; group: string; tag: string }
  /** A tag was taken off a box. */
  | { type: 'objectUntagged'; object: string; tag: string }
  | { type: 'tagRenamed'; tag: string; name: string }
  /** A tag was deleted, from every box. */
  | { type: 'tagRemoved'; tag: string }
  | { type: 'tagGroupRenamed'; group: string; name: string }
  /** A group of tags was deleted with its tags, from every box. */
  | { type: 'tagGroupRemoved'; group: string }
  /** Cards a view brings by itself, or parts on an added view, were left off it (J94). */
  | { type: 'cardsLeftOff'; view: string; objects: string[] }
  /** A card that was left off a view is shown there again. */
  | { type: 'cardShownAgain'; view: string; object: string }
  /** A box moved into another box, or out to the top without `into` (J121): its id, parts and connections stay. */
  | { type: 'objectMovedInto'; object: string; into?: string }
  /**
   * People and software systems gathered from other workspaces onto the Overview (J99), with what
   * each source said at that moment (`gatherSources`). `update`: "Update from sources", the
   * sources that were gathered before.
   */
  | { type: 'workspacesGathered'; view: string; sources: GatheredSource[]; update?: true }
  /**
   * An architecture decision (J101) was recorded, numbered after the highest there is, dated
   * `date` (a day: 2026-01-01); about the boxes and connections named. Proposed without a status.
   */
  | {
      type: 'decisionAdded'
      title: string
      date: string
      status?: DecisionStatus
      context?: string
      decision?: string
      consequences?: string
      boxes?: string[]
      connections?: string[]
    }
  /** A decision's title, day or sections; what is left out stays, empty text takes a section away. */
  | { type: 'decisionEdited'; number: number; title?: string; date?: string; context?: string; decision?: string; consequences?: string }
  /** A decision's status; `by`: the decision that supersedes it, when superseded. */
  | { type: 'decisionStatusSet'; number: number; status: DecisionStatus; by?: number }
  /** More boxes and connections a decision is about. */
  | { type: 'decisionLinked'; number: number; boxes?: string[]; connections?: string[] }
  /** Boxes and connections a decision is no longer about. */
  | { type: 'decisionUnlinked'; number: number; boxes?: string[]; connections?: string[] }
  | { type: 'decisionRemoved'; number: number }
  /** A change of a UML sequence diagram (J107): uml/interactionEvents.ts. */
  | InteractionEvent
  /** A change of a UML profile (UML 15/15) that is more than one box's: uml/profileEvents.ts. */
  | ProfileEvent
  /** A node of an interaction overview or a ref fragment opened onto its interaction (J116): uml/interactionOverviewEvents.ts. */
  | InteractionOverviewEvent
  /** A change of a UML timing diagram (J115): uml/timingEvents.ts. */
  | TimingEvent
  /** An OCL constraint added to a box (UML 10/15): uml/constraints.ts. */
  | ConstraintEvent
  /**
   * Several changes as one (Tutorial 1/11, "Do it for me"): one entry of the log, so one undo
   * takes all of them back. Each is applied as it would be alone, in its order. `label`: what
   * they did together, in words, for the change log.
   */
  | { type: 'changesApplied'; label: string; events: WorkspaceEvent[] }
  /**
   * A tutorial's checkpoint was loaded (Tutorial 1/11, "jump to a module"): the snapshot it
   * carries takes the place of all that was there, as `workspaceBrought` does in an empty
   * workspace. Replayed from the snapshot it carries, never built from the course anew, so a
   * later change to the course never changes a learner's log. `module`: its number in the
   * course, the first 0.
   */
  | { type: 'checkpointLoaded'; tutorial: string; module: number; workspace: Workspace }
  /**
   * A box became another kind (#58, J122): its kind, outline, UML and SysML metaclass as `BoxKind` says.
   * It keeps its id, name, parts and connections; what the new kind cannot carry goes.
   */
  | ({ type: 'objectKindChanged'; object: string } & BoxKind)

/**
 * The workspace after an event. Never mutates; an event that cannot apply or changes nothing
 * returns its input. Must stay deterministic: saved logs are replayed through it.
 */
export function applyEvent(ws: Workspace, event: WorkspaceEvent): Workspace {
  switch (event.type) {
    case 'hintsSwitched':
      return switchRuleSet(ws, event.ruleSet, event.on)
    case 'hintIgnored':
      return ignoreHint(ws, event.hint)
    case 'keyMeaningSet':
      return meanKeyEntry(ws, event.entry, event.meaning)
    // The changes of tags (J12) make the groups of tags themselves: none to keep from before.
    case 'objectTagged':
      return keptKey(ws, keptHintSettings(ws, tagObject(ws, event.object, event.group, event.tag)))
    case 'objectUntagged':
      return keptKey(ws, keptHintSettings(ws, untagObject(ws, event.object, event.tag)))
    case 'tagRenamed':
      return keptKey(ws, keptHintSettings(ws, renameTag(ws, event.tag, event.name)))
    case 'tagRemoved':
      return keptKey(ws, keptHintSettings(ws, removeTag(ws, event.tag)))
    case 'tagGroupRenamed':
      return keptKey(ws, keptHintSettings(ws, renameTagGroup(ws, event.group, event.name)))
    case 'tagGroupRemoved':
      return keptKey(ws, keptHintSettings(ws, removeTagGroup(ws, event.group)))
    case 'decisionAdded':
      return addDecision(ws, event, { boxes: event.boxes, connections: event.connections }, event.status)
    case 'decisionEdited':
      return editDecision(ws, event.number, event)
    case 'decisionStatusSet':
      return setDecisionStatus(ws, event.number, event.status, event.by)
    case 'decisionLinked':
      return linkDecision(ws, event.number, event)
    case 'decisionUnlinked':
      return unlinkDecision(ws, event.number, event)
    case 'decisionRemoved':
      return removeDecision(ws, event.number)
    case 'iconsImported':
      return importIcons(ws, event.set, event.icons)
    case 'iconSetRemoved':
      return removeIconSet(ws, event.prefix)
    // Each event of these goes through all that follows itself, and keeps the settings as alone.
    case 'changesApplied':
      return appliedTogether(ws, event.events)
    case 'checkpointLoaded':
      return loadedCheckpoint(ws, event.workspace)
  }
  const after = applied(ws, event)
  // Every other change keeps the settings of hints, the key's meanings, the groups of tags and the
  // decisions (J101), which the model's functions do not know; a decision lets go of what is
  // deleted, and a view forgets leaving off a card that is on it after all (J94).
  // A SysML part usage has what its definition says (J152). The interactions too, and each view of
  // one keeps to its lifelines (J107, J112); then, last,
  // ports stay on their boxes' borders (J109), wherever the change before put their cards. One
  // chain, in this order: what moves a card comes before what sticks a port back on its box. A
  // frame of an opened box that grew over a card outside it has it moved out first, but where
  // the change brings views as they were saved.
  if (after === ws) return ws
  const kept = keptInteractionsAfter(ws, keptLeftOff(keptInheritedFeatures(ws, keptSysmlSources(ws, keptTags(ws, keptDecisions(ws, keptIconSets(ws, keptKey(ws, keptHintSettings(ws, after)))))))))
  const ported = keptPorts(LOADS.has(event.type) ? kept : keptClearOfFrames(ws, kept))
  // An interconnection view's parts go into their owners' cards (SysML 4/10), their ports with them;
  // then the ports of a container that grew follow its border.
  const nested = keptNestedParts(ws, ported, event.type === 'viewArranged' ? { view: event.view, cards: new Set(event.cards.map((card) => card.object)) } : undefined)
  const done = nested === ported ? ported : keptPorts(nested)
  // An imported text keeps what its export writes now, so it comes back as it was read.
  return event.type === 'diagramImported' ? withSysmlLayoutsCaptured(ws, done) : done
}

/** The changes that bring views as they were saved, or as another workspace or a file has them: their cards are where those put them. */
const LOADS: ReadonlySet<WorkspaceEvent['type']> = new Set(['exampleLoaded', 'exampleAdded', 'workspaceBrought', 'diagramImported', 'workspacesGathered'])

/** The workspace with what an entry of the key means (J92); a blank meaning takes it off. */
function meanKeyEntry(ws: Workspace, entry: string, meaning: string | undefined): Workspace {
  const said = meaning?.trim().slice(0, MAX_KEY_MEANING)
  const meanings = { ...ws.key?.meanings }
  if ((said || undefined) === ownOf(meanings, entry)) return ws
  if (said) put(meanings, entry, said)
  else delete meanings[entry]
  const { key: _old, ...rest } = ws
  return Object.keys(meanings).length === 0 ? rest : { ...rest, key: { meanings } }
}

/** A change made by the model's functions keeps the key's meanings (J92), unless it brings its own (a workspace brought along). */
/** The SysML v2 texts imported (SysML 2/10) go along with every change that does not set them. */
function keptSysmlSources(before: Workspace, after: Workspace): Workspace {
  if (Object.hasOwn(after, 'sysmlSources') || before.sysmlSources === undefined) return after
  return { ...after, sysmlSources: before.sysmlSources }
}

/** The custom icons (#104) go along with every change that does not bring its own. */
function keptIconSets(before: Workspace, after: Workspace): Workspace {
  if (Object.hasOwn(after, 'iconSets') || before.iconSets === undefined) return after
  return { ...after, iconSets: before.iconSets }
}

function keptKey(before: Workspace, after: Workspace): Workspace {
  if (Object.hasOwn(after, 'key') || before.key === undefined) return after
  return { ...after, key: before.key }
}

function applied(ws: Workspace, event: WorkspaceEvent): Workspace {
  switch (event.type) {
    case 'objectAdded':
      return onView(ws, event.view, (w) => addObject(w, event.view, event.kind, event.name, event.details, event.at, event.size))
    case 'viewAdded':
      // A communication diagram (J112) or a timing diagram (J115): a view of an interaction that is there.
      if (typeof event.interaction === 'string') return onView(ws, event.view, (w) => showInteraction(w, event.view, event.name, event.interaction!, event.notation))
      // A SysML view (SysML 8/10): its data and the boxes it exposes.
      if (event.sysml !== undefined || event.expose !== undefined) {
        return onView(ws, event.view, (w) => {
          const added = addView(w, event.view, event.name, event.copy)
          return added === w ? w : withSysmlViewData(added, added.views.at(-1)!.id, event.sysml, event.expose)
        })
      }
      return onView(ws, event.view, (w) => addView(w, event.view, event.name, event.copy))
    case 'viewRenamed':
      return renameView(ws, event.view, event.name)
    case 'viewSysmlSet':
      return setSysmlView(ws, event.view, event.sysml, event.filtered)
    case 'viewMoved':
      return moveSysmlView(ws, event.view, event.into)
    case 'viewRemoved':
      return removeView(ws, event.view)
    case 'flowAdded':
      return onView(ws, event.view, (w) => addFlow(w, event.view, event.name))
    case 'flowStepAdded':
      return onView(ws, event.view, (w) =>
        addFlowStep(w, event.view, event.connection, event.text, { technology: event.technology, reverse: event.reverse }, event.position),
      )
    case 'flowStepEdited':
      return editFlowStep(ws, event.view, event.step, event.text, { technology: event.technology, reverse: event.reverse })
    case 'flowStepMoved':
      return moveFlowStep(ws, event.view, event.step, event.position)
    case 'flowStepRemoved':
      return removeFlowStep(ws, event.view, event.step)
    case 'flowStyleSet':
      return setFlowStyle(ws, event.view, event.style)
    case 'cardsGrouped':
      return onView(ws, event.view, (w) => groupCards(w, event.view, event.objects, event.name, event.what, event.style, { colour: event.colour, opacity: event.opacity }))
    case 'cardsUngrouped':
      return onView(ws, event.view, (w) => ungroupCards(w, event.view, event.objects))
    case 'groupEdited':
      return onView(ws, event.view, (w) => editGroup(w, event.view, event.group, event.name, event.what, event.style, event.parent, { colour: event.colour, opacity: event.opacity }))
    case 'groupRemoved':
      return onView(ws, event.view, (w) => removeGroup(w, event.view, event.group))
    case 'objectsCopied':
      return onView(ws, event.view, (w) => event.copies.reduce((made, { object, at }) => copyObject(made, event.view, object, at), w))
    case 'objectPlaced':
      return onView(ws, event.view, (w) => placeObject(w, event.view, event.object, event.at))
    case 'objectsMoved':
      return onView(ws, event.view, (w) => moveObjects(w, event.view, event.moves))
    case 'noteAttached':
      return onView(ws, event.view, (w) => attachNote(w, event.view, event.note, event.object, event.to))
    case 'noteDetached':
      return onView(ws, event.view, (w) => detachNote(w, event.view, event.note, event.to))
    case 'portAdded':
      return onView(ws, event.view, (w) => addPort(w, event.view, event.object, event.name, event.uml, event.at))
    case 'objectFilled':
      return fillObject(ws, event.object, event.colour)
    case 'cardResized':
      return onView(ws, event.view, (w) => resizeCard(w, event.view, event.object, event.size, event.to))
    case 'objectEdited': {
      const edited = editObject(ws, event.object, event.name, event.details)
      const card = event.card
      return card ? onView(edited, card.view, (w) => resizeCard(w, card.view, event.object, card.size, card.to)) : edited
    }
    case 'connectionsRemoved':
      return removeConnections(ws, event.connections)
    case 'objectIconsSet':
      return setObjectIcons(ws, event.object, event.icons)
    case 'objectRenamed':
      return renameObject(ws, event.object, event.name)
    case 'objectsRemoved':
      return removeObjects(ws, event.objects)
    case 'cardsRemoved':
      return onView(ws, event.view, (w) => removeCards(w, event.view, event.objects))
    case 'connected':
      return onView(ws, event.view, (w) => {
        const drawn = connect(w, event.view, event.from, event.to, event.label, event.uml, event.sysml)
        const id = drawn.model.connections.at(-1)?.id
        if (drawn === w || id === undefined || event.technology === undefined) return drawn
        return setConnectionLabel(drawn, id, event.label ?? '', event.technology)
      })
    case 'connectionLabelled':
      return setConnectionLabel(ws, event.connection, event.label, event.technology)
    case 'connectionColoured':
      return setConnectionColour(ws, event.connection, event.colour)
    case 'connectionLined':
      return setConnectionLine(ws, event.connection, event.line)
    case 'connectionTyped':
      if (event.sysml !== undefined) return setConnectionSysml(ws, event.connection, event.sysml ?? undefined)
      return setConnectionUml(ws, event.connection, event.uml)
    case 'viewNotationSet':
      return onView(ws, event.view, (w) => setViewNotation(w, event.view, event.notation))
    case 'contextViewAdded':
      return addContextView(ws, event.object)
    case 'viewEnclosingSet':
      return onView(ws, event.view, (w) => setViewEnclosing(w, event.view, event.shown))
    case 'exampleLoaded':
      return ws.model.objects.length === 0 ? (exampleWorkspace(event.example, event.edition ?? 1) ?? ws) : ws
    case 'exampleAdded':
      return onView(ws, event.view, (w) => addExample(w, event.view, event.example, event.edition))
    case 'workspaceBrought':
      return ws.model.objects.length === 0 ? (brought(event.workspace) ?? ws) : ws
    case 'viewArranged':
      return onView(ws, event.view, (w) => arrangeView(w, event.view, event.cards))
    case 'diagramImported':
      // A sequence diagram (J107) goes into the one that is open, else into one of its own beside
      // the view (#42), a timing diagram likewise; its participants the boxes of their names. The
      // interactions a diagram names (an overview's nodes) come as sequence diagrams of their own.
      if (event.diagram?.interaction) return onView(ws, event.view, (w) => importInteractionAnywhere(w, event.view, event.diagram))
      return onView(ws, event.view, (w) => importNamedInteractions(w, importDiagram(w, event.view, event.diagram, event.places, event.inside, event.asDrawn === true), event.view, event.diagram))
    case 'cardsLeftOff':
      return onView(ws, event.view, (w) => leaveOff(w, event.view, event.objects))
    case 'cardShownAgain':
      return onView(ws, event.view, (w) => showAgain(w, event.view, event.object))
    case 'objectMovedInto':
      return moveInto(ws, event.object, event.into)
    case 'objectKindChanged':
      return changeKind(ws, event.object, kindOf(event))
    case 'workspacesGathered':
      return Array.isArray(event.sources) ? onView(ws, event.view, (w) => gatherSources(w, event.sources)) : ws
    default:
      if (isProfileEvent(event)) return applyProfileEvent(ws, event)
      if (isInteractionOverviewEvent(event)) return applyInteractionOverviewEvent(ws, event)
      if (isTimingEvent(event)) return applyTimingEvent(ws, event)
      if (isConstraintEvent(event)) return onView(ws, event.view, (w) => applyConstraintEvent(w, event))
      return isInteractionEvent(event) ? applyInteractionEvent(ws, event) : ws
  }
}

/** The workspace after several events, each applied as it would be alone; what is no event is passed over. */
function appliedTogether(ws: Workspace, events: unknown): Workspace {
  if (!Array.isArray(events)) return ws
  let after = ws
  for (const event of events) {
    if (typeof event === 'object' && event !== null && typeof (event as { type?: unknown }).type === 'string') after = applyEvent(after, event as WorkspaceEvent)
  }
  return after
}

/**
 * The snapshot of a checkpoint in place of the workspace. The workspace itself when it is the
 * snapshot already, so that loading it again is no change, and when the snapshot is no workspace.
 * The same whatever the order of the keys of its objects (`sameWorkspace`): a workspace made by
 * other steps writes them in another, and the core in Rust keeps no such order (#111).
 */
function loadedCheckpoint(ws: Workspace, snapshot: unknown): Workspace {
  const loaded = brought(snapshot)
  return loaded === undefined || sameWorkspace(loaded, ws) ? ws : loaded
}

/** A workspace that came in an event, checked as one that was saved is; none when it is no workspace. */
function brought(workspace: unknown): Workspace | undefined {
  try {
    return parseWorkspace(JSON.stringify(workspace))
  } catch {
    return undefined
  }
}

/**
 * An edit on a view as the editor shows it: opened first (see `openView`). Opening alone is no
 * change: when the edit does nothing, the workspace stays as it was.
 */
function onView(ws: Workspace, viewId: string, edit: (opened: Workspace) => Workspace): Workspace {
  const opened = openView(ws, viewId)
  const edited = edit(opened)
  return edited === opened ? ws : edited
}

/** The kind an `objectKindChanged` names, without what the event itself is. */
function kindOf(event: { kind: BoxKind['kind'] } & Partial<BoxKind>): BoxKind {
  return {
    kind: event.kind,
    ...(event.shape !== undefined && { shape: event.shape }),
    ...(event.uml !== undefined && { uml: event.uml }),
    ...(event.pseudostate !== undefined && { pseudostate: event.pseudostate }),
    ...(event.sysml !== undefined && { sysml: event.sysml }),
    ...(event.technology !== undefined && { technology: event.technology }),
    ...(event.icon !== undefined && { icon: event.icon }),
  }
}

/**
 * The change that makes a box that kind (#58), as a course's solution or an agent sends it:
 * `objectKindChanged` with what `to` says. Nothing when the model refuses it (`kindChangeProblem`),
 * the box being that kind already among it.
 */
export function kindChangedEvent(ws: Workspace, objectId: string, to: BoxKind): WorkspaceEvent | undefined {
  if (kindChangeProblem(ws, objectId, to) !== undefined) return undefined
  return { type: 'objectKindChanged', object: objectId, ...kindOf(to) }
}

/** The diagram a change was made on; `undefined` for a change to the model as a whole. */
export function eventView(event: WorkspaceEvent): string | undefined {
  return 'view' in event ? event.view : undefined
}

const KIND: Record<ElementKind, string> = {
  box: 'box',
  person: 'person',
  softwareSystem: 'software system',
  container: 'container',
  component: 'component',
  code: 'code element',
  infrastructureNode: 'infrastructure node',
  deploymentNode: 'deployment node',
}

/** The deletions that can take steps of flows along (J13): what goes along with them is said too. */
const DELETING: ReadonlySet<WorkspaceEvent['type']> = new Set(['connectionsRemoved', 'objectsRemoved', 'cardsRemoved'])

/** What an event changed, in words, for the change log. `before` is the workspace it applied to. */
export function describeEvent(before: Workspace, event: WorkspaceEvent): string {
  const said = described(before, event)
  return DELETING.has(event.type) ? said + stepsTakenAlong(before, applyEvent(before, event)) : said
}

/** Every change that deletes something the person can see: a box, a card, a line, a frame, a view, a step. */
const DELETES: ReadonlySet<WorkspaceEvent['type']> = new Set(['cardsRemoved', 'objectsRemoved', 'connectionsRemoved', 'groupRemoved', 'viewRemoved', 'flowStepRemoved'])

/**
 * What a delete did, in words, for the change chip with its Undo (#90): the history's words, and
 * the lines that went with a card: 'Deleted "Payments" and 1 line'. A line itself is a line
 * there: 'Deleted the line "Shop" to "Payments"'. `undefined` for a change that deletes nothing.
 * `before` is the workspace it applied to.
 */
export function deletedText(before: Workspace, event: WorkspaceEvent): string | undefined {
  if (!DELETES.has(event.type)) return undefined
  const after = applyEvent(before, event)
  const along = DELETING.has(event.type) ? stepsTakenAlong(before, after) : ''
  if (event.type === 'connectionsRemoved') {
    const name = (id: string) => `"${before.model.objects.find((o) => o.id === id)?.name ?? id}"`
    const connection = event.connections.length === 1 ? before.model.connections.find((c) => c.id === event.connections[0]) : undefined
    return (connection ? `Deleted the line ${name(connection.from)} to ${name(connection.to)}` : `Deleted ${event.connections.length} lines`) + along
  }
  const lines = before.model.connections.length - after.model.connections.length
  const withLines = (event.type === 'cardsRemoved' || event.type === 'objectsRemoved') && lines > 0 ? ` and ${lines} ${lines === 1 ? 'line' : 'lines'}` : ''
  return described(before, event) + withLines + along
}

/**
 * The steps of flows a change took along, in words, to follow what it said: ", and step 3 of the
 * flow "Place an order"", ", and 3 steps of 2 flows". Nothing when it took none.
 */
function stepsTakenAlong(before: Workspace, after: Workspace): string {
  const lost = before.views.flatMap((view) => {
    if (!view.flow) return []
    const left = new Set(after.views.find((v) => v.id === view.id)?.flow?.steps.map((step) => step.id))
    const gone = view.flow.steps.flatMap((step, i) => (left.has(step.id) ? [] : [i + 1]))
    return gone.length === 0 ? [] : [{ name: view.name ?? view.id, gone }]
  })
  const count = lost.reduce((all, flow) => all + flow.gone.length, 0)
  if (count === 0) return ''
  const steps = count === 1 ? `step ${lost[0]!.gone[0]}` : `${count} steps`
  return lost.length === 1 ? `, and ${steps} of the flow "${lost[0]!.name}"` : `, and ${steps} of ${lost.length} flows`
}

function described(before: Workspace, event: WorkspaceEvent): string {
  const name = (id: string) => `"${before.model.objects.find((o) => o.id === id)?.name ?? id}"`
  const groupName = (view: string, id: string) => `"${before.views.find((v) => v.id === view)?.groups?.find((g) => g.id === id)?.name ?? id}"`
  const viewName = (id: string) => `"${before.views.find((v) => v.id === id)?.name ?? id}"`
  const viewWord = (id: string) => (before.views.find((v) => v.id === id)?.flow ? 'flow' : 'view')
  /** A step of a flow by its number there, and the flow's name. */
  const stepOf = (view: string, step: string) => {
    const steps = before.views.find((v) => v.id === view)?.flow?.steps ?? []
    const at = steps.findIndex((s) => s.id === step)
    return { number: at + 1, text: steps[at]?.text ?? step, flow: viewName(view) }
  }
  const tagName = (id: string) => before.tags?.flatMap((group) => group.tags).find((tag) => tag.id === id)?.name ?? id
  const tagGroupName = (id: string) => before.tags?.find((group) => group.id === id)?.name ?? id
  const some = (ids: string[]) => (ids.length === 1 ? name(ids[0]!) : `${ids.length} objects`)
  /** What a decision is linked to or unlinked from (J101): "API", "2 boxes", the connection "API" to "DB". */
  const about = ({ boxes = [], connections = [] }: { boxes?: string[]; connections?: string[] }) => {
    if (connections.length === 0) return boxes.length === 1 ? name(boxes[0]!) : `${boxes.length} boxes`
    if (boxes.length > 0) return `${boxes.length + connections.length} boxes and connections`
    const connection = before.model.connections.find((c) => c.id === connections[0])
    if (connections.length > 1 || !connection) return `${connections.length} connections`
    return `the connection ${name(connection.from)} to ${name(connection.to)}`
  }
  const says = (label?: string, technology?: string) => {
    const text = [label?.trim(), technology?.trim() && `[${technology.trim()}]`].filter(Boolean).join(' ')
    return text && `: ${text}`
  }
  switch (event.type) {
    case 'objectAdded':
      // A sticky note (J69) is a box only to the model.
      if (event.details?.shape === 'stickyNote' && event.details.uml === undefined) return `Added a sticky note "${event.name.trim()}"`
      return `Added ${KIND[event.kind]} "${event.name.trim()}"`
    case 'viewAdded':
      return `Added the ${event.interaction === undefined ? 'view' : (INTERACTION_DIAGRAM[event.notation ?? 'umlCommunication'] ?? 'view')} "${event.name.trim()}"`
    case 'viewRenamed':
      return `Renamed the ${viewWord(event.view)} ${viewName(event.view)} to "${event.name.trim()}"`
    case 'viewSysmlSet':
      return `Changed the SysML view ${viewName(event.view)}: its filters, viewpoints, type, rendering, doc, aliases or metaclass`
    case 'viewMoved':
      return event.into === undefined ? `Moved the view ${viewName(event.view)} to the Overview` : `Moved the view ${viewName(event.view)} into ${name(event.into)}`
    case 'viewRemoved':
      return `Deleted the ${viewWord(event.view)} ${viewName(event.view)}`
    case 'flowAdded':
      return `Added the flow "${event.name.trim()}"`
    case 'flowStepAdded': {
      const steps = before.views.find((v) => v.id === event.view)?.flow?.steps.length ?? 0
      const at = event.position === undefined ? steps : Math.max(0, Math.min(Math.floor(event.position), steps))
      return `Added step ${at + 1} "${event.text.trim()}" to the flow ${viewName(event.view)}`
    }
    case 'flowStepEdited': {
      const { number, flow } = stepOf(event.view, event.step)
      return `Changed step ${number} of the flow ${flow}`
    }
    case 'flowStepMoved': {
      const { number, flow } = stepOf(event.view, event.step)
      const last = before.views.find((v) => v.id === event.view)?.flow?.steps.length ?? 1
      return `Moved step ${number} of the flow ${flow} to ${Math.max(0, Math.min(Math.floor(event.position), last - 1)) + 1}`
    }
    case 'flowStepRemoved': {
      const { number, text, flow } = stepOf(event.view, event.step)
      const alone = stepOnlyEnds(before, event.view, event.step).map((id) => name(id))
      const cards = alone.length === 0 ? '' : alone.length === 1 ? `, and its card ${alone[0]}` : `, and its cards ${alone.slice(0, -1).join(', ')} and ${alone.at(-1)}`
      return `Deleted step ${number} "${text}" of the flow ${flow}${cards}`
    }
    case 'cardsGrouped':
      return `Grouped ${some(event.objects)} as "${event.name.trim()}"`
    case 'cardsUngrouped':
      return `Took ${some(event.objects)} out of ${event.objects.length === 1 ? 'its group' : 'their groups'}`
    case 'groupEdited':
      return `Changed the group ${groupName(event.view, event.group)}`
    case 'groupRemoved':
      return `Deleted the group ${groupName(event.view, event.group)}`
    case 'objectsCopied':
      return `Copied ${some(event.copies.map((copy) => copy.object))}`
    case 'objectPlaced':
      return `Added existing object ${name(event.object)}`
    case 'objectsMoved':
      return `Moved ${some(event.moves.map((move) => move.object))}`
    case 'cardResized':
      return `Resized ${name(event.object)}`
    case 'noteAttached':
      return `Stuck ${name(event.note)} on ${name(event.object)}`
    case 'portAdded':
      return `Added the port ${event.name.trim()} to ${name(event.object)}`
    case 'objectFilled': {
      const note = isStickyNote(before.model.objects.find((o) => o.id === event.object))
      if (note && (event.colour === undefined || event.colour === 'yellow')) return `Made ${name(event.object)} yellow again`
      return event.colour === undefined ? `Took the colour off ${name(event.object)}` : `Coloured ${name(event.object)} ${event.colour}`
    }
    case 'noteDetached': {
      const on = ownOf(before.views.find((v) => v.id === event.view)?.attached, event.note)
      return on === undefined ? `Moved ${name(event.note)}` : `Took ${name(event.note)} off ${name(on)}`
    }
    case 'objectEdited':
      return `Edited ${name(event.object)}`
    case 'connectionsRemoved': {
      const ends = (id: string) => {
        const connection = before.model.connections.find((c) => c.id === id)
        return connection ? `${name(connection.from)} to ${name(connection.to)}` : id
      }
      return event.connections.length === 1
        ? `Deleted the connection ${ends(event.connections[0]!)}`
        : `Deleted ${event.connections.length} connections`
    }
    case 'objectIconsSet':
      return `Changed the icons of ${name(event.object)}`
    case 'iconsImported': {
      const names = Object.keys(event.icons)
      if (names.length === 1) return `Brought the icon ${event.set.prefix}:${names[0]} into the workspace`
      return `Brought ${names.length} icons of the set "${event.set.name.trim()}" into the workspace`
    }
    case 'iconSetRemoved': {
      const set = before.iconSets?.find((candidate) => candidate.prefix === event.prefix)
      return `Removed the icon set "${set?.name ?? event.prefix}" from the workspace`
    }
    case 'objectRenamed':
      return `Renamed ${name(event.object)} to "${event.name.trim()}"`
    case 'objectsRemoved':
      return `Deleted ${some(event.objects)}`
    case 'cardsRemoved': {
      // Deleted from the model, or only taken off the diagram: by what is left afterwards.
      const after = applyEvent(before, event)
      const left = new Set(after.model.objects.map((o) => o.id))
      const cards = (ws: Workspace) => ws.views.find((v) => v.id === event.view)?.positions ?? {}
      const [had, has] = [cards(openView(before, event.view)), cards(after)]
      const deleted = event.objects.filter((id) => Object.hasOwn(had, id) && !left.has(id))
      const taken = event.objects.filter((id) => Object.hasOwn(had, id) && left.has(id) && !Object.hasOwn(has, id))
      if (taken.length === 0) return `Deleted ${some(deleted)}`
      const off = `${some(taken)} off the diagram`
      return deleted.length === 0 ? `Took ${off}` : `Deleted ${some(deleted)} and took ${off}`
    }
    case 'connected':
      return `Connected ${name(event.from)} to ${name(event.to)}${says(event.label, event.technology)}`
    case 'connectionLabelled': {
      const connection = before.model.connections.find((c) => c.id === event.connection)
      const ends = connection ? `${name(connection.from)} to ${name(connection.to)}` : event.connection
      return `Labelled ${ends}${says(event.label, event.technology)}`
    }
    case 'connectionColoured': {
      const connection = before.model.connections.find((c) => c.id === event.connection)
      const ends = connection ? `${name(connection.from)} to ${name(connection.to)}` : event.connection
      return event.colour === undefined ? `Took the colour off ${ends}` : `Coloured ${ends} ${event.colour}`
    }
    case 'connectionLined': {
      const connection = before.model.connections.find((c) => c.id === event.connection)
      const ends = connection ? `${name(connection.from)} to ${name(connection.to)}` : event.connection
      return event.line === undefined ? `Drew ${ends} solid` : `Drew ${ends} ${event.line}`
    }
    case 'connectionTyped': {
      const connection = before.model.connections.find((c) => c.id === event.connection)
      const ends = connection ? `${name(connection.from)} to ${name(connection.to)}` : event.connection
      if (event.sysml === null) return `Made ${ends} no SysML relationship`
      if (event.sysml !== undefined) return `Made ${ends} a SysML ${event.sysml.metaclass.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}`
      if (event.uml === undefined) return `Made ${ends} no UML relationship`
      return connection?.uml?.metaclass === event.uml.metaclass ? `Changed the ends of ${ends}` : `Made ${ends} a UML ${event.uml.metaclass.toLowerCase()}`
    }
    case 'flowStyleSet':
      return `Drew the flow ${viewName(event.view)} as a ${event.style} diagram`
    case 'viewNotationSet': {
      const title = `"${viewTitle(before, event.view)}"`
      return event.notation === undefined ? `Drew ${title} in no notation` : `Drew ${title} as a ${NOTATION_LABEL[event.notation]}`
    }
    case 'exampleLoaded': {
      // The bookshop was the only one before the catalogue (J90), and is still just "the example".
      const example = event.example === undefined || event.example === 'bookshop' ? undefined : exampleNamed(event.example)
      return example ? `Loaded the example "${example.name}"` : 'Loaded the example'
    }
    case 'exampleAdded':
      return `Added the example "${exampleNamed(event.example)?.name ?? event.example}"`
    case 'contextViewAdded':
      return `Added the System Context view of ${name(event.object)}`
    case 'viewEnclosingSet': {
      const around = enclosingSwitch(before, event.view)?.box
      const shown = event.shown ?? (around !== undefined && enclosingSwitch(setViewEnclosing(before, event.view, undefined), event.view)?.shown)
      return `${shown ? 'Drew' : 'Hid'} the boundary of ${around ? name(around.id) : 'the box around'} on ${viewTitle(before, event.view)}`
    }
    case 'workspaceBrought':
      return 'Brought the diagrams of this browser'
    case 'viewArranged': {
      // All cards of the diagram, or only some of them (the selected ones).
      // Sticky notes only make room: they do not count.
      const plain = (id: string) => !isStickyNote(before.model.objects.find((o) => o.id === id))
      const onView = Object.keys(openView(before, event.view).views.find((v) => v.id === event.view)?.positions ?? {}).filter(plain)
      const listed = event.cards.filter((card) => plain(card.object))
      const part = listed.length > 0 && listed.length < onView.length
      return part ? `Arranged ${some(listed.map((card) => card.object))}` : 'Arranged the diagram'
    }
    case 'diagramImported': {
      // An interaction imported where no view of its notation is open is one of its own (#42).
      const on = before.views.find((v) => v.id === event.view)
      const drawn = importedInteractionNotation(event.diagram)
      if (event.diagram.interaction && interactionNotation(on) !== drawn) {
        return `Imported the ${INTERACTION_DIAGRAM[drawn]} "${importedInteractionName(event.diagram)}"`
      }
      const count = event.diagram.elements.length
      // The interactions it names come as sequence diagrams (#42).
      const named = event.diagram.interaction ? 0 : Object.keys(event.diagram.referred ?? {}).length
      return `Imported ${count === 1 ? '1 object' : `${count} objects`}${named === 0 ? '' : ` and ${named === 1 ? '1 sequence diagram' : `${named} sequence diagrams`}`}`
    }
    case 'workspacesGathered': {
      const names = event.sources.map((source) => `"${source.name}"`)
      const from = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      const said = gatheredChanges(before, applyEvent(before, event))
      return event.update ? `Updated from ${names.length === 1 ? from : `${names.length} workspaces`}${said}` : `Gathered from ${from}${said}`
    }
    case 'hintsSwitched':
      return `Switched the ${ruleSetName(event.ruleSet)} hints ${event.on ? 'on' : 'off'}`
    case 'hintIgnored':
      return `Ignored a hint on ${ignoredHintSubject(before, event.hint)}`
    case 'keyMeaningSet':
      return event.meaning?.trim() ? `Said "${event.label}" means "${event.meaning.trim()}"` : `Took the meaning off "${event.label}"`
    case 'objectTagged':
      return `Tagged ${name(event.object)} ${event.tag.trim()} (${event.group.trim()})`
    case 'objectUntagged':
      return `Took the tag ${tagName(event.tag)} off ${name(event.object)}`
    case 'tagRenamed':
      return `Renamed the tag ${tagName(event.tag)} to "${event.name.trim()}"`
    case 'tagRemoved':
      return `Deleted the tag ${tagName(event.tag)}`
    case 'tagGroupRenamed':
      return `Renamed the tag group ${tagGroupName(event.group)} to "${event.name.trim()}"`
    case 'tagGroupRemoved':
      return `Deleted the tag group ${tagGroupName(event.group)}`
    case 'cardsLeftOff':
      return `Left ${some(event.objects)} off "${viewTitle(before, event.view)}"`
    case 'cardShownAgain':
      return `Showed ${name(event.object)} again on "${viewTitle(before, event.view)}"`
    case 'objectMovedInto': {
      const from = before.model.objects.find((o) => o.id === event.object)?.parent
      return event.into === undefined
        ? `Moved ${name(event.object)} out of ${from === undefined ? 'its box' : name(from)} to the top`
        : `Moved ${name(event.object)} into ${name(event.into)}`
    }
    case 'decisionAdded':
      return `Added the decision ${adrName(nextDecisionNumber(before))} "${event.title.trim()}"`
    case 'decisionEdited':
      return `Changed ${adrName(event.number)}`
    case 'decisionStatusSet':
      return event.status === 'superseded' && event.by !== undefined
        ? `Marked ${adrName(event.number)} superseded by ${adrName(event.by)}`
        : `Marked ${adrName(event.number)} ${event.status}`
    case 'decisionLinked':
      return `Linked ${adrName(event.number)} to ${about(event)}`
    case 'decisionUnlinked':
      return `Took ${about(event)} off ${adrName(event.number)}`
    case 'decisionRemoved': {
      const title = before.decisions?.find((d) => d.number === event.number)?.title
      return `Deleted ${adrName(event.number)}${title === undefined ? '' : ` "${title}"`}`
    }
    case 'changesApplied': {
      const label = typeof event.label === 'string' ? event.label.trim() : ''
      const count = Array.isArray(event.events) ? event.events.length : 0
      return label !== '' ? label : `Made ${count === 1 ? '1 change' : `${count} changes`}`
    }
    case 'checkpointLoaded':
      return `Went to the start of module ${event.module} of the tutorial "${event.tutorial}"`
    case 'objectKindChanged': {
      const was = before.model.objects.find((o) => o.id === event.object)
      const now = applyEvent(before, event).model.objects.find((o) => o.id === event.object)
      if (!was || !now) return `Changed the kind of ${name(event.object)}`
      const dropped = droppedByKindChange(was, now)
      const without = dropped.length === 0 ? '' : `, without ${dropped.length === 1 ? dropped[0] : `${dropped.slice(0, -1).join(', ')} and ${dropped.at(-1)}`}`
      return `Changed ${name(event.object)} from ${kindInWords(was)} to ${kindInWords(now)}${without}`
    }
    default:
      if (isProfileEvent(event)) return describeProfileEvent(before, event)
      if (isInteractionOverviewEvent(event)) return describeInteractionOverviewEvent(before, event)
      if (isTimingEvent(event)) return describeTimingEvent(before, event)
      if (isConstraintEvent(event)) return describeConstraintEvent(before, event)
      return isInteractionEvent(event) ? describeInteractionEvent(before, event) : 'Changed the workspace'
  }
}
