import { connectable, flowSteppable, interactionNotation, isCommunicationView, isStickyNote } from '@drillgram/model'
import type { BoxShape, ElementKind, WorkspaceEvent } from '@drillgram/model'
import { framedOf } from '../scene/frames'
import type { Opened } from './places'

// What a line drawn from card to card makes (#119, J2), by hand or by "Connect to…". Plain functions
// of the open view; the page opens the form or the list that goes on from there. The core says the
// same (packages/core/src/session/connect.rs).

/**
 * What a line makes: a connection of the model (`event`); on a flow the next step's connection picked,
 * `back` where it runs the other way (J13); on a diagram of an interaction the ends of the next message
 * picked (J107, J112, J115); or why it makes nothing. Nothing of them where nobody needs to be told.
 */
export interface LineDrawn {
  event?: WorkspaceEvent
  step?: { connection: string; back: boolean }
  message?: { from: string; to: string }
  refused?: string
}

/** What a line from one card of the open view to another, or to itself, makes. */
export function lineDrawn(opened: Opened, from: string, to: string): LineDrawn {
  const { workspace, view } = opened
  if (view.flow) return from === to ? {} : stepAlong(opened, from, to)
  if (isCommunicationView(view) || ['umlSequence', 'umlTiming'].includes(interactionNotation(view) ?? '')) return { message: { from, to } }
  if (connectable(workspace, view.id, from, to)) return { event: { type: 'connected', view: view.id, from, to } }
  // Refused: say why at once, a drag that ends in nothing looks like a fault.
  return framedOf(workspace, view.id) && from !== to ? { refused: 'Cards outside the frame are connected on a diagram they are on, not here.' } : {}
}

/** The connection of the model between two cards of a flow, for the next step: connections are made on the diagrams of the model. */
function stepAlong({ workspace, view }: Opened, from: string, to: string): LineDrawn {
  const along = flowSteppable(workspace, view.id)
  const forward = along.find((c) => c.from === from && c.to === to)
  const found = forward ?? along.find((c) => c.from === to && c.to === from)
  if (found) return { step: { connection: found.id, back: !forward } }
  const nameOf = (id: string) => workspace.model.objects.find((object) => object.id === id)?.name ?? id
  return { refused: `"${nameOf(from)}" and "${nameOf(to)}" are not connected. A step goes along a connection: connect them on a diagram of the model first.` }
}

/** A card a line can be drawn to, as "Connect to…" lists it. */
export interface ConnectTarget {
  id: string
  name: string
  kind: ElementKind
}

/** What "Connect to…" on a card lists: every other card of the view but the sticky notes. */
export const connectTargets = (cards: readonly { id: string; data: { name: string; kind: ElementKind; shape?: BoxShape } }[], from: string | undefined): ConnectTarget[] =>
  cards.filter(({ id, data }) => id !== from && !isStickyNote(data)).map(({ id, data: { name, kind } }) => ({ id, name, kind }))
