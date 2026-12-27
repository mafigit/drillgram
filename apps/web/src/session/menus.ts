import {
  INTERACTION_OPERATORS,
  MESSAGE_KINDS,
  MESSAGE_KIND_LABEL,
  NOTATION_LABEL,
  SYSML_VIEW_METACLASSES,
  VIEW_NOTATIONS,
  callableOperations,
  canMoveSysmlView,
  effectiveNotation,
  flowAtHand,
  flowSteppable,
  interactionNotation,
  interactionOfView,
  isCommunicationView,
  isInteractionNotation,
  namedInteractions,
  sysmlViewMetaclassProblem,
} from '@drillgram/model'
import type { Connection, InteractionOperator, MessageKind, SequenceNotation, SysmlViewMetaclass, ViewNotation, Workspace } from '@drillgram/model'
import { isSysmlNotation, usesSysml } from '../lib/sysmlInUse'
import { isUmlNotation, usesUml } from '../lib/umlInUse'

// What the editor's menus offer on the open view, beside its canvas: the connections a step of a
// flow goes along, the notations a view is drawn in, what the panel of an interaction (J107) and the
// form of a SysML view (J147) offer. The core says the same (`session_editor`,
// packages/core/src/session/editor.rs), for the native apps.

/** A connection a step can go along, in the words of the list of "Add step". */
export interface StepOffer {
  id: string
  says: string
}

/** A connection said by its ends, its label and its technology: "Web to API: Reads [HTTPS]". */
export function connectionOffer(c: Connection, name: (id: string) => string): StepOffer {
  return { id: c.id, says: `${name(c.from)} to ${name(c.to)}${c.label ? `: ${c.label}` : ''}${c.technology ? ` [${c.technology}]` : ''}` }
}

/**
 * The connections a step of the open flow is offered along (J13), those of the box's diagrams, and
 * the rest it can go along, which that list finds only by a word.
 */
export function stepOffers(ws: Workspace, viewId: string): { along: StepOffer[]; elsewhere: StepOffer[] } {
  const names = new Map<string, string>()
  for (const object of ws.model.objects) if (!names.has(object.id)) names.set(object.id, object.name)
  const says = (c: Connection) => connectionOffer(c, (id) => names.get(id) ?? id)
  const along = flowAtHand(ws, viewId).map(says)
  const atHand = new Set(along.map((offer) => offer.id))
  const rest = flowSteppable(ws, viewId).filter((c) => !atHand.has(c.id))
  return { along, elsewhere: rest.map(says) }
}

/** A notation "Notation" offers; none: any shapes, or as the view around it is drawn. */
export interface NotationChoice {
  notation?: ViewNotation
  label: string
  picked: boolean
}

/** The notations of a language, in a group of their own (J117, J140). */
export interface NotationGroup {
  title: 'UML' | 'SysML'
  /** The workspace uses the language: the group is unfolded. */
  used: boolean
  choices: NotationChoice[]
  /** The sequence its last item adds, a view of its own. */
  sequence: { notation: SequenceNotation; label: string }
}

export interface NotationMenu {
  /** The view's own notation. */
  own?: ViewNotation
  /** The one it is drawn in: its own, else the one it takes on from around it (J93). */
  drawnIn?: ViewNotation
  /** Any shapes, or as around it; and C4. */
  choices: NotationChoice[]
  groups: NotationGroup[]
}

/**
 * What "Notation" offers on a view (J89): C4 first, then UML's and SysML's in groups. None on a
 * flow, which tells steps in no notation of its own, nor on a sequence or a communication diagram.
 */
export function notationMenu(ws: Workspace, viewId: string): NotationMenu | undefined {
  const view = ws.views.find((one) => one.id === viewId)
  if (!view || view.flow !== undefined || interactionNotation(view) === 'umlSequence' || isCommunicationView(view)) return undefined
  const own = view.notation
  const drawnIn = effectiveNotation(ws, viewId)
  /** The notation the view would take on without one of its own: what the first choice says. */
  const aroundIt = own === undefined ? drawnIn : effectiveNotation({ ...ws, views: ws.views.map((one) => (one.id === viewId ? { ...one, notation: undefined } : one)) }, viewId)
  const choice = (notation: ViewNotation): NotationChoice => ({ notation, label: NOTATION_LABEL[notation], picked: own === notation })
  return {
    ...(own !== undefined && { own }),
    ...(drawnIn !== undefined && { drawnIn }),
    choices: [{ label: aroundIt ? `As around it: ${NOTATION_LABEL[aroundIt]}` : 'Any shapes', picked: own === undefined }, choice('c4')],
    groups: [
      {
        title: 'UML',
        used: usesUml(ws),
        choices: VIEW_NOTATIONS.filter((one) => isUmlNotation(one) && !isInteractionNotation(one)).map(choice),
        sequence: { notation: 'umlSequence', label: 'New sequence diagram…' },
      },
      {
        title: 'SysML',
        used: usesSysml(ws),
        choices: VIEW_NOTATIONS.filter((one) => isSysmlNotation(one) && one !== 'sysmlSequence').map(choice),
        sequence: { notation: 'sysmlSequence', label: 'New SysML sequence view…' },
      },
    ],
  }
}

/** A kind of message, in the words of the panel's "Kind". */
export interface MessageKindChoice {
  kind: MessageKind
  label: string
}

/**
 * An operator of "Add fragment", what it says, and what the form asks for with it: the interaction a
 * `ref` names (its text, and one of `interactions` or none), one operand (its guard, its messages),
 * or operands, to which more can be added.
 */
export interface OperatorChoice {
  operator: InteractionOperator
  help: string
  asks: 'operands' | 'operand' | 'interaction'
}

/** What the panel of a sequence, communication or timing diagram offers for its messages and fragments. */
export interface InteractionMenu {
  kinds: readonly MessageKindChoice[]
  /** The operations a message to each lifeline can call, by the lifeline's id; an empty list: the form asks for none. */
  operations: Record<string, string[]>
  operators: readonly OperatorChoice[]
  /** The other interactions of the workspace, by the names of their diagrams: what a `ref` can name (J116). */
  interactions: { id: string; name: string }[]
  /** A message is sent at a time, which the form asks: on a timing diagram (J115). */
  timed: boolean
}

const KINDS: readonly MessageKindChoice[] = MESSAGE_KINDS.map((kind) => ({ kind, label: MESSAGE_KIND_LABEL[kind] }))

const OPERATOR: Record<InteractionOperator, Omit<OperatorChoice, 'operator'>> = {
  alt: { help: 'alt: one of its operands happens, the one whose guard holds', asks: 'operands' },
  opt: { help: 'opt: happens only when its guard holds', asks: 'operand' },
  loop: { help: 'loop: happens again while its guard holds', asks: 'operand' },
  par: { help: 'par: its operands happen at the same time', asks: 'operands' },
  break: { help: 'break: happens instead of the rest, when its guard holds', asks: 'operand' },
  critical: { help: 'critical: happens without anything in between', asks: 'operands' },
  ref: { help: 'ref: another interaction happens here', asks: 'interaction' },
}
const OPERATORS: readonly OperatorChoice[] = INTERACTION_OPERATORS.map((operator) => ({ operator, ...OPERATOR[operator] }))

/** What the panel of the open interaction offers (J107, J112, J115); none on a view of no interaction. */
export function interactionMenu(ws: Workspace, viewId: string): InteractionMenu | undefined {
  const view = ws.views.find((one) => one.id === viewId)
  const drawing = view && interactionNotation(view)
  if (!view || drawing === undefined) return undefined
  const lifelines = interactionOfView(ws, viewId)?.lifelines ?? []
  return {
    kinds: KINDS,
    operations: Object.fromEntries(lifelines.map(({ object }) => [object, callableOperations(ws.model, object)])),
    operators: OPERATORS,
    interactions: namedInteractions(ws).filter((one) => one.id !== view.interaction),
    timed: drawing === 'umlTiming',
  }
}

/** What a SysML view "Is a"; `problem`: why it cannot become that one now. */
export interface MetaclassChoice {
  metaclass: SysmlViewMetaclass
  label: string
  picked: boolean
  problem?: string
}

/** A box a SysML view is or can be "A view of"; no `id`: the Overview. */
export interface HomeChoice {
  id?: string
  name: string
  picked: boolean
}

/** What the form of a SysML view offers to pick from. */
export interface SysmlViewMenu {
  metaclasses: MetaclassChoice[]
  homes: HomeChoice[]
}

const METACLASS_LABEL: Record<SysmlViewMetaclass, string> = { ViewUsage: 'view', ViewDefinition: 'view def' }

/** What the form of the open SysML view offers (J147): the Overview first, then the boxes by name; none on a view of no SysML data. */
export function sysmlViewMenu(ws: Workspace, viewId: string): SysmlViewMenu | undefined {
  const view = ws.views.find((one) => one.id === viewId)
  if (view?.sysml === undefined) return undefined
  const { metaclass: own } = view.sysml
  return {
    metaclasses: SYSML_VIEW_METACLASSES.map((metaclass) => {
      const problem = sysmlViewMetaclassProblem(view, metaclass)
      return { metaclass, label: METACLASS_LABEL[metaclass], picked: metaclass === own, ...(problem !== undefined && { problem }) }
    }),
    homes: [
      { name: 'The Overview', picked: view.scope === undefined },
      ...ws.model.objects
        .filter((object) => object.id === view.scope || canMoveSysmlView(ws, viewId, object.id))
        .map((object) => ({ id: object.id, name: object.name, picked: object.id === view.scope }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    ],
  }
}
