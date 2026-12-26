import { NOTATION_LABEL, VIEW_NOTATIONS, effectiveNotation, flowAtHand, flowSteppable, interactionNotation, isCommunicationView, isInteractionNotation } from '@drillgram/model'
import type { Connection, SequenceNotation, ViewNotation, Workspace } from '@drillgram/model'
import { isSysmlNotation, usesSysml } from '../lib/sysmlInUse'
import { isUmlNotation, usesUml } from '../lib/umlInUse'

// What the editor's menus offer on the open view, beside its canvas: the connections a step of a
// flow goes along, and the notations a view is drawn in. The core says the same (`session_editor`,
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
