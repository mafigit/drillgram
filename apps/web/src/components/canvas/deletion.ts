import { canLeaveOff, deletionImpact, holdsCard, impactText } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'

// What Delete does with what is selected, from the toolbar, a card's own button or the key. An item
// of a sequence or a timing diagram comes first, then the cards, then the chosen line (#90).

/** Cards to delete: at once, or after a question that says what goes with them. */
export type Removal = { do: 'remove'; cards: string[] } | { do: 'ask'; cards: string[]; title: string; text: string }
/** Cards that Delete offers to leave off the view instead; the `rest` of the selection is deleted after. */
export type LeavingOff = { do: 'leaveOff'; cards: string[]; rest: string[]; title: string }

const nameOf = (ws: Workspace, id: string) => ws.model.objects.find((object) => object.id === id)?.name ?? id

/**
 * Inside a box a card from outside its frame is not deleted there: Delete offers to leave it off
 * this view (J94); so does a neighbour on a System Context view (J95), which would come back by
 * itself. Parts selected with it are deleted after. A part keeps its Delete everywhere: on an added
 * view it is left off with "Leave off this view" in its "More actions".
 */
export function deletionOf(ws: Workspace, viewId: string, cards: string[]): Removal | LeavingOff {
  const view = ws.views.find((one) => one.id === viewId)
  const off = view?.scope === undefined && view?.context === undefined ? [] : cards.filter((id) => canLeaveOff(ws, viewId, id) && !holdsCard(ws, viewId, id))
  if (off.length === 0) return removalOf(ws, viewId, cards)
  const title = off.length === 1 ? `Leave "${nameOf(ws, off[0]!)}" off this view?` : `Leave ${off.length} cards off this view?`
  return { do: 'leaveOff', cards: off, rest: cards.filter((id) => !off.includes(id)), title }
}

/**
 * A box used elsewhere (on another view, in a flow) is not deleted at once: the delete says first
 * what goes with it (J88), counted from the delete itself.
 */
export function removalOf(ws: Workspace, viewId: string, cards: string[]): Removal {
  const impact = deletionImpact(ws, viewId, cards)
  const text = impactText(impact, cards.length)
  if (text === undefined || (impact.views === 0 && impact.steps === 0)) return { do: 'remove', cards }
  return { do: 'ask', cards, title: cards.length === 1 ? `Delete "${nameOf(ws, cards[0]!)}"?` : `Delete ${cards.length} cards?`, text }
}

/** What Delete deletes, in the title of its button: the selected cards, else the chosen line. */
export function deletionTitle(ws: Workspace, cards: readonly string[], line?: { from: string; to: string }): string {
  if (cards.length > 0) return cards.length === 1 ? `Delete "${nameOf(ws, cards[0]!)}"` : `Delete ${cards.length} cards`
  return line ? `Delete the line "${nameOf(ws, line.from)}" to "${nameOf(ws, line.to)}"` : 'Select the cards to delete first, or a line'
}

/** What is selected on a sequence or a communication diagram, and on a timing diagram. */
export type InteractionItem = { type: 'message' | 'fragment'; id: string }
export type TimingItem = { type: 'stateChange' | 'message' | 'constraint'; id: string }

/** An item of a sequence or a timing diagram taken away. */
export function itemRemoval(view: string, item: InteractionItem | TimingItem): WorkspaceEvent {
  switch (item.type) {
    case 'message':
      return { type: 'messageRemoved', view, message: item.id }
    case 'fragment':
      return { type: 'fragmentRemoved', view, fragment: item.id }
    case 'constraint':
      return { type: 'timeConstraintRemoved', view, constraint: item.id }
    case 'stateChange':
      return { type: 'stateChangeRemoved', view, change: item.id }
  }
}
