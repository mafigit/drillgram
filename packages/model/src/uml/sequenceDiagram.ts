import { validateDiagram } from '../diagram/model'
import type { Diagram } from '../diagram/model'
import { addObject, addView, isStickyNote, placeObject, placeableObjects } from '../diagram/workspace'
import type { View, Workspace } from '../diagram/workspace'
import { tidyUmlElement } from './model'
import { addMessage, combinedFragments, emptyInteraction, interactionMessages, isMessage, keptInteraction } from './interaction'
import type { Interaction, InteractionFragment, MessageInput, MessagePlace } from './interaction'

// A UML sequence diagram (J107): an added view that holds an interaction (`View.interaction`).
// Its cards are its lifelines (a box added there is one, a card deleted there takes its messages
// along: `keptInteractions`, after every change), drawn as heads side by side with the messages
// under them (`interactionLayout.ts`), not where the cards were put.

/** Whether a view is a sequence diagram (J107). */
export function isInteractionView(view: View | undefined): boolean {
  return view?.interaction !== undefined
}

const findView = (ws: Workspace, viewId: string) => ws.views.find((v) => v.id === viewId)
const withView = (ws: Workspace, view: View): Workspace => ({ ...ws, views: ws.views.map((v) => (v.id === view.id ? view : v)) })

/** The cards of a view that are lifelines, in their order there: not its sticky notes, which say something about it. */
function lifelineCards(ws: Workspace, view: View): string[] {
  return Object.keys(view.positions).filter((id) => !isStickyNote(ws.model.objects.find((o) => o.id === id)))
}

/**
 * One more view of the box a view is about that is a sequence diagram, under a name, drawn in
 * UML's notation; the boxes `lifelines` names come onto it as its lifelines, in that order.
 */
export function addInteraction(ws: Workspace, likeViewId: string, name: string, lifelines: readonly string[] = []): Workspace {
  const added = addView(ws, likeViewId, name, false)
  if (added === ws) return ws
  const made = added.views.at(-1)!
  let next = withView(added, { ...made, interaction: emptyInteraction(), notation: 'umlSequence' })
  for (const id of lifelines) next = placeObject(next, made.id, id)
  return keptInteractions(next)
}

/** A sequence diagram with its interaction changed; the workspace as it was when that changes nothing. */
export function onInteraction(ws: Workspace, viewId: string, edit: (interaction: Interaction) => Interaction): Workspace {
  const view = findView(ws, viewId)
  if (!view?.interaction) return ws
  const changed = edit(view.interaction)
  return changed === view.interaction ? ws : withView(ws, { ...view, interaction: changed })
}

/**
 * Add a message to a sequence diagram. Its ends come onto it when they are not on it yet, the one
 * it goes from first, as lifelines at the right. Refused as `addMessage` refuses.
 */
export function addInteractionMessage(ws: Workspace, viewId: string, input: MessageInput, place: MessagePlace = {}): Workspace {
  const view = findView(ws, viewId)
  if (!view?.interaction) return ws
  let placed = ws
  for (const end of [input.from, input.to]) if (!Object.hasOwn(findView(placed, viewId)!.positions, end)) placed = placeObject(placed, viewId, end)
  const kept = keptInteractions(placed)
  const added = onInteraction(kept, viewId, (interaction) => addMessage(interaction, input, place))
  return added === kept ? ws : added
}

/**
 * Every sequence diagram as its cards and the model say now (`keptInteraction`): run after every
 * change, as the steps of flows are kept (J13). The same workspace when nothing changes.
 */
export function keptInteractions(ws: Workspace): Workspace {
  if (!ws.views.some((view) => view.interaction)) return ws
  const connections = new Set(ws.model.connections.map((c) => c.id))
  let changed = false
  const views = ws.views.map((view) => {
    if (!view.interaction) return view
    const kept = keptInteraction(view.interaction, lifelineCards(ws, view), connections)
    if (kept === view.interaction) return view
    changed = true
    return { ...view, interaction: kept }
  })
  return changed ? { ...ws, views } : ws
}

/**
 * A sequence diagram read from a file (Mermaid's `sequenceDiagram`) brought into the sequence
 * diagram `viewId`: each participant is the box of that name it can show, else a new box; its
 * messages and fragments come after those it has. Refused on a view that is no sequence diagram.
 */
export function importInteraction(ws: Workspace, viewId: string, diagram: Diagram): Workspace {
  const view = findView(ws, viewId)
  if (!view?.interaction || !diagram.interaction) return ws
  try {
    validateDiagram(diagram)
  } catch {
    return ws
  }
  let next = ws
  const ids = new Map<string, string>()
  for (const element of diagram.elements) {
    const name = element.name.trim()
    const here = (w: Workspace) => findView(w, viewId)!
    const onView = next.model.objects.find((o) => o.name === name && Object.hasOwn(here(next).positions, o.id))
    const known = onView ?? placeableObjects(next, viewId).find((o) => o.name === name && !isStickyNote(o))
    if (known) {
      if (!onView) next = placeObject(next, viewId, known.id)
      ids.set(element.id, known.id)
      continue
    }
    const before = new Set(next.model.objects.map((o) => o.id))
    const uml = tidyUmlElement(element.uml)
    next = addObject(next, viewId, element.kind, name || element.id, {
      ...(element.description !== undefined && { description: element.description }),
      ...(uml && { uml }),
    })
    const made = next.model.objects.find((o) => !before.has(o.id))
    if (made) ids.set(element.id, made.id)
  }
  next = keptInteractions(next)
  const here = findView(next, viewId)!.interaction!
  // Fresh ids after those the diagram has; ends by the boxes they are now.
  const highest = (prefix: string) =>
    Math.max(0, ...[...interactionMessages(here), ...combinedFragments(here)].map((f) => (f.id.startsWith(prefix) ? Number(/^.(\d+)$/.exec(f.id)?.[1] ?? 0) : 0)))
  let message = highest('m')
  let fragment = highest('f')
  const lifeline = (id: string) => ids.get(id) ?? id
  const fresh = (items: readonly InteractionFragment[]): InteractionFragment[] =>
    items.map((item) => {
      if (isMessage(item)) {
        const { connection: _no, ...rest } = item
        return { ...rest, id: `m${++message}`, from: lifeline(item.from), to: lifeline(item.to) }
      }
      return {
        ...item,
        id: `f${++fragment}`,
        operands: item.operands.map((operand) => ({ ...operand, fragments: fresh(operand.fragments) })),
        ...(item.covers && { covers: item.covers.map(lifeline) }),
      }
    })
  const ordered = diagram.interaction.lifelines.map((l) => lifeline(l.object))
  const lifelines = [...here.lifelines.filter((l) => !ordered.includes(l.object)), ...ordered.map((object) => ({ object }))]
  const imported = onInteraction(next, viewId, (interaction) => ({ lifelines, fragments: [...interaction.fragments, ...fresh(diagram.interaction!.fragments)] }))
  return keptInteractions(imported)
}

