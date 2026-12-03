import { openView } from '../diagram/workspace'
import type { Workspace } from '../diagram/workspace'
import { notationInside, opensOntoInteraction } from './model'
import type { UmlElement } from './model'
import { emptyInteraction } from './interaction'
import { nextInteractionId } from './interactions'
import { viewOfInteraction } from './interactionOverview'
import { INTERACTION_DIAGRAM, isInteractionNotation } from './interactionViews'
import type { InteractionNotation } from './interactionViews'
import { showInteraction } from './sequenceDiagram'

// Opening what stands for an interaction (UML 14/15, J116): a node of an interaction overview (an
// interaction use, an inline interaction) or a `ref` fragment of a sequence diagram. It opens as
// any box opens, onto a view, but a view of the interaction it names, in the notation `OPENS_AS`
// gives (a sequence diagram): the one there is, else one made the first time, as the view inside
// a box is made the first time it is opened. Making it is a change of the workspace, so it is a
// `WorkspaceEvent` (diagram/events.ts): one undo takes it back, and a saved log replays it.

export type InteractionOverviewEvent =
  /**
   * The node `object` or the interaction `interaction` (a ref fragment's) opened from the view
   * `view`: a view that draws the interaction in the notation it opens as, named `name`, beside a
   * view that shows it (else beside `view`), when there is none. A node that names no interaction
   * of the workspace gets a new one first, which it names from then on. Nothing when there is one.
   */
  { type: 'interactionOpened'; view: string; name: string; object?: string; interaction?: string }

export function isInteractionOverviewEvent(event: { type: string }): event is InteractionOverviewEvent {
  return event.type === 'interactionOpened'
}

/**
 * The drawing of its interaction a box opens onto: `OPENS_AS`'s notation for its metaclass, one of
 * `INTERACTION_NOTATIONS` (a sequence diagram); none for a box that opens onto no interaction.
 */
export function interactionDrawingOf(uml: Pick<UmlElement, 'metaclass'> | undefined): InteractionNotation | undefined {
  const notation = notationInside(uml)
  return opensOntoInteraction(uml) && isInteractionNotation(notation) ? notation : undefined
}

/** The view a node of an interaction overview opens onto (`OPENS_AS`); none while there is none, or for any other box. */
export function interactionViewOf(ws: Workspace, objectId: string): string | undefined {
  const uml = ws.model.objects.find((o) => o.id === objectId)?.uml
  const notation = interactionDrawingOf(uml)
  if (uml?.interaction === undefined || notation === undefined) return undefined
  return viewOfInteraction(ws, uml.interaction, notation)
}

/** The interaction drawn in a notation on a view of its own, beside a view that shows it; the same workspace when it is drawn so, or cannot be. */
function drawn(ws: Workspace, fromViewId: string, name: string, interactionId: string, notation: InteractionNotation): Workspace {
  if (viewOfInteraction(ws, interactionId, notation) !== undefined) return ws
  // Its lifelines stand on the views of the box a view of it is about: the new one goes there too.
  const beside = ws.views.find((view) => view.interaction === interactionId)?.id ?? fromViewId
  const opened = openView(ws, beside)
  const shown = showInteraction(opened, beside, name, interactionId, notation)
  return shown === opened ? ws : shown
}

/** The workspace after a node or a ref fragment is opened; the same when it changes nothing or cannot apply. */
export function applyInteractionOverviewEvent(ws: Workspace, event: InteractionOverviewEvent): Workspace {
  const name = typeof event.name === 'string' ? event.name.trim() : ''
  if (name === '') return ws
  if (typeof event.object === 'string') {
    const object = ws.model.objects.find((o) => o.id === event.object)
    const notation = interactionDrawingOf(object?.uml)
    if (!object?.uml || notation === undefined) return ws
    const named = object.uml.interaction
    if (named !== undefined && Object.hasOwn(ws.interactions ?? {}, named)) return drawn(ws, event.view, name, named, notation)
    // The first time: a new interaction, which the node names from then on.
    const id = nextInteractionId(ws.interactions)
    const withNew: Workspace = {
      ...ws,
      interactions: { ...ws.interactions, [id]: emptyInteraction() },
      model: { ...ws.model, objects: ws.model.objects.map((o) => (o.id === object.id ? { ...o, uml: { ...object.uml!, interaction: id } } : o)) },
    }
    const made = drawn(withNew, event.view, name, id, notation)
    return made === withNew ? ws : made
  }
  if (typeof event.interaction === 'string' && Object.hasOwn(ws.interactions ?? {}, event.interaction)) return drawn(ws, event.view, name, event.interaction, 'umlSequence')
  return ws
}

/** The opening in words, for the change log. */
export function describeInteractionOverviewEvent(before: Workspace, event: InteractionOverviewEvent): string {
  const uml = typeof event.object === 'string' ? before.model.objects.find((o) => o.id === event.object)?.uml : undefined
  const notation = interactionDrawingOf(uml) ?? 'umlSequence'
  return `Opened "${String(event.name).trim()}" into its ${INTERACTION_DIAGRAM[notation]}`
}
