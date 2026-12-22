import { validateDiagram, withPortsFreed } from '../diagram/model'
import type { Diagram } from '../diagram/model'
import { addObject, addView, findViewInside, isStickyNote, placeObject, placeableObjects, takeCardsOff } from '../diagram/workspace'
import type { View, Workspace } from '../diagram/workspace'
import { tidyUmlElement } from './model'
import { addMessage, combinedFragments, emptyInteraction, interactionMessages, isMessage, keptInteraction } from './interaction'
import type { Interaction, InteractionFragment, MessageInput, MessagePlace } from './interaction'
import { nextInteractionId } from './interactions'
import { interactionNotation, isInteractionNotation } from './interactionViews'
import { interactionOfRef, isInteractionNode } from './interactionOverview'
import { addStateChange, addTimeConstraint, setTimelineStyle, timeConstraintText } from './timing'
import type { InteractionNotation } from './interactionViews'
import { ownOf } from '../own'

// The views of an interaction: a UML sequence diagram (J107) and a communication diagram (J112),
// each an added view that names an interaction of the workspace (`View.interaction`,
// uml/interactions.ts). Their cards are its lifelines: a box added to one of them is one, on every
// view of it; a card taken off one takes its lifeline and its messages along, off every view of
// it (`keptInteractions`, after every change). A sequence diagram draws the cards as heads side by
// side with the messages under them (`interactionLayout.ts`), not where they were put; a
// communication diagram where they were put, with numbered lines (`communication.ts`).

/** Whether a view shows an interaction: a sequence diagram (J107) or a communication diagram (J112). */
export function isInteractionView(view: View | undefined): boolean {
  return view?.interaction !== undefined
}

const findView = (ws: Workspace, viewId: string) => ws.views.find((v) => v.id === viewId)
const withView = (ws: Workspace, view: View): Workspace => ({ ...ws, views: ws.views.map((v) => (v.id === view.id ? view : v)) })
const withInteraction = (ws: Workspace, id: string, interaction: Interaction): Workspace => ({ ...ws, interactions: { ...ws.interactions, [id]: interaction } })

/** The interaction a view shows; none for a view of no interaction. */
export function interactionOfView(ws: Workspace, viewId: string): Interaction | undefined {
  const id = findView(ws, viewId)?.interaction
  return id === undefined ? undefined : ownOf(ws.interactions, id)
}

/** The cards of a view that are lifelines, in their order there: not its sticky notes, which say something about it. */
function lifelineCards(ws: Workspace, view: View): string[] {
  return Object.keys(view.positions).filter((id) => !isStickyNote(ws.model.objects.find((o) => o.id === id)))
}

/** The notations a new interaction is drawn in as a sequence: UML's sequence diagram, SysML's sequence view (SysML 7/10). */
export const SEQUENCE_NOTATIONS = ['umlSequence', 'sysmlSequence'] as const
export type SequenceNotation = (typeof SEQUENCE_NOTATIONS)[number]

/**
 * One more view of the box a view is about that is a sequence diagram of a new interaction, under
 * a name, drawn in UML's notation, or SysML's sequence view (SysML 7/10), drawn the same; the
 * boxes `lifelines` names come onto it as its lifelines, in that order.
 */
export function addInteraction(ws: Workspace, likeViewId: string, name: string, lifelines: readonly string[] = [], notation: SequenceNotation = 'umlSequence'): Workspace {
  const added = addView(ws, likeViewId, name, false)
  if (added === ws) return ws
  const made = added.views.at(-1)!
  const id = nextInteractionId(added.interactions)
  let next = withInteraction(withView(added, { ...made, interaction: id, notation: (SEQUENCE_NOTATIONS as readonly string[]).includes(notation) ? notation : 'umlSequence' }), id, emptyInteraction())
  for (const object of lifelines) next = placeObject(next, made.id, object)
  return keptInteractions(next)
}

/**
 * One more view of the box a view is about that shows an interaction that is there, drawn in a
 * notation of an interaction (`INTERACTION_NOTATIONS`): a communication diagram (J112) unless it
 * says another, a sequence diagram (opened from an interaction overview, J116), a timing diagram
 * (J115). Its lifelines come onto it as its cards, each at the next free place. Refused for an
 * interaction that is not there, and where a lifeline cannot stand.
 */
export function showInteraction(ws: Workspace, likeViewId: string, name: string, interactionId: string, notation: InteractionNotation = 'umlCommunication'): Workspace {
  const interaction = ownOf(ws.interactions, interactionId)
  if (!interaction || !Object.hasOwn(ws.interactions!, interactionId) || !isInteractionNotation(notation)) return ws
  const added = addView(ws, likeViewId, name, false)
  if (added === ws) return ws
  const made = added.views.at(-1)!
  let next = withView(added, { ...made, interaction: interactionId, notation })
  for (const lifeline of interaction.lifelines) {
    const placed = placeObject(next, made.id, lifeline.object)
    if (placed === next) return ws
    next = placed
  }
  return keptInteractions(next)
}

/** A view's interaction changed; the workspace as it was when that changes nothing. */
export function onInteraction(ws: Workspace, viewId: string, edit: (interaction: Interaction) => Interaction): Workspace {
  const id = findView(ws, viewId)?.interaction
  const interaction = id === undefined ? undefined : ownOf(ws.interactions, id)
  if (id === undefined || !interaction) return ws
  const changed = edit(interaction)
  return changed === interaction ? ws : withInteraction(ws, id, changed)
}

/**
 * Add a message to a view of an interaction. Its ends come onto it when they are not on it yet,
 * the one it goes from first, as lifelines at the right. Refused as `addMessage` refuses.
 */
export function addInteractionMessage(ws: Workspace, viewId: string, input: MessageInput, place: MessagePlace = {}): Workspace {
  if (!interactionOfView(ws, viewId)) return ws
  let placed = ws
  for (const end of [input.from, input.to]) if (!Object.hasOwn(findView(placed, viewId)!.positions, end)) placed = placeObject(placed, viewId, end)
  const kept = keptInteractions(placed)
  const added = onInteraction(kept, viewId, (interaction) => addMessage(interaction, input, place))
  return added === kept ? ws : added
}

/**
 * Every interaction as the cards of its views and the model say now, and every view of one with
 * its lifelines as its cards: run after every change, as the steps of flows are kept (J13). A
 * lifeline stays while each view of its interaction has its card and its box is there; a card
 * that is no lifeline on one view is a new lifeline, last; then each view gets the cards it lacks
 * and loses those of no lifeline. A message forgets a connection that is gone. The same workspace
 * when nothing changes.
 */
export function keptInteractions(ws: Workspace): Workspace {
  const all = ws.interactions
  if (all === undefined) return ws
  const objects = new Set(ws.model.objects.map((o) => o.id))
  const connections = new Set(ws.model.connections.map((c) => c.id))
  let next = ws
  let interactions = all
  for (const [id, interaction] of Object.entries(all)) {
    const showing = next.views.filter((view) => view.interaction === id)
    const cards = showing.map((view) => lifelineCards(next, view))
    const had = interaction.lifelines.map((lifeline) => lifeline.object)
    const stays = had.filter((object) => objects.has(object) && cards.every((on) => on.includes(object)))
    const fresh = [...new Set(cards.flat())].filter((object) => !had.includes(object))
    const lifelines = [...stays, ...fresh]
    const kept = keptInteraction(interaction, lifelines, connections)
    if (kept !== interaction) interactions = { ...interactions, [id]: kept }
    for (const view of showing) {
      const on = lifelineCards(next, view)
      const off = on.filter((object) => !lifelines.includes(object))
      if (off.length > 0) next = takeCardsOff(next, view.id, off)
      for (const object of lifelines) if (!on.includes(object)) next = placeObject(next, view.id, object)
    }
  }
  return next === ws && interactions === all ? ws : { ...next, interactions }
}

/**
 * The workspace after a change made by the model's functions keeps its interactions, which those
 * functions do not know (as the decisions and tags are kept, J101, J12), and every view of one is
 * kept to it (`keptInteractions`).
 */
export function keptInteractionsAfter(before: Workspace, after: Workspace): Workspace {
  const carried = Object.hasOwn(after, 'interactions') || before.interactions === undefined ? after : { ...after, interactions: before.interactions }
  return keptInteractions(carried)
}

/**
 * The notation an interaction read from a file is drawn in: a timing diagram's (#42), a
 * communication diagram's (#44, D2's or Mermaid's that say their interaction), else a sequence diagram's.
 */
export const importedInteractionNotation = (diagram: Diagram): InteractionNotation =>
  diagram.notation === 'umlTiming' || diagram.notation === 'umlCommunication' ? diagram.notation : 'umlSequence'

/** What a drawing of an interaction read from a file is called when its file has no title. */
const UNTITLED: Record<InteractionNotation, string> = { umlSequence: 'Sequence diagram', umlCommunication: 'Communication diagram', umlTiming: 'Timing diagram' }

/** What an interaction read from a file is called: its title without UML's "sd " of a frame, else "Sequence diagram" ("Timing diagram", "Communication diagram" for one). */
export function importedInteractionName(diagram: Diagram): string {
  const title = diagram.title?.trim().replace(/^sd\s+/, '').trim()
  return title || UNTITLED[importedInteractionNotation(diagram)]
}

/**
 * Another tool's interaction (Mermaid's `sequenceDiagram`, XMI's) brought in on the view
 * `viewId`, as a person would expect from any view (#42): into it when it draws an interaction in
 * the notation of the file (`importInteraction`: a sequence diagram, or a timing diagram for one
 * read as a timing diagram), else into a view of its own in that notation beside it, named after
 * the file (`importedInteractionName`), a view of the box that view is about. A view that draws
 * its own interaction otherwise keeps it as it was. Refused, as one change, when nothing of it can
 * be brought in. The interactions its refs refer to (`Diagram.referred`, #43) come as sequence
 * diagrams of their own beside the view, its refs naming them (`importNamedInteractions`).
 */
export function importInteractionAnywhere(ws: Workspace, viewId: string, diagram: Diagram): Workspace {
  if (!diagram.interaction) return ws
  const view = findView(ws, viewId)
  if (!view) return ws
  const notation = importedInteractionNotation(diagram)
  /** The refs it brought into the interaction of the view `target`, after those it had, named anew. */
  const withNamed = (imported: Workspace, target: string, had: number) => {
    const into = findView(imported, target)?.interaction
    return into === undefined ? imported : importNamedInteractions(ws, imported, viewId, diagram, { interaction: into, from: had })
  }
  if (view.interaction !== undefined && interactionNotation(view) === notation) {
    const imported = importInteraction(ws, viewId, diagram)
    return imported === ws ? ws : withNamed(imported, viewId, ownOf(ws.interactions, view.interaction)?.fragments.length ?? 0)
  }
  const added = addInteraction(ws, viewId, importedInteractionName(diagram))
  if (added === ws) return ws
  const made = added.views.at(-1)!
  const drawn = notation === 'umlSequence' ? added : withView(added, { ...made, notation })
  const imported = importInteraction(drawn, made.id, diagram)
  return imported === drawn ? ws : withNamed(imported, made.id, 0)
}

/**
 * The interactions a diagram read from a file names (`Diagram.referred`, an overview's nodes, #42),
 * brought in with it on the view `viewId`: each a sequence diagram of its own beside that view,
 * named as the file names it, its lifelines the boxes of their names (`importInteraction`). The
 * boxes the import added (`imported` after `before`) and the refs of those interactions then name
 * them by their ids in the workspace; a ref that names one the file does not carry, or none (the
 * text of D2's and Mermaid's, #45), names the interaction of its name (`interactionOfRef`), else none.
 * `into`: the interaction the diagram's own was brought into (#43), whose fragments from `from` on
 * are the file's, its refs named so too.
 */
export function importNamedInteractions(before: Workspace, imported: Workspace, viewId: string, diagram: Diagram, into?: { interaction: string; from: number }): Workspace {
  const named = Object.entries(diagram.referred ?? {})
  if (imported === before || (named.length === 0 && into === undefined)) return imported
  let next = keptInteractionsAfter(before, imported)
  const made = new Map<string, string>()
  // The boxes the import made, in the order of the diagram's elements (after a boundary's frame).
  const fresh = imported.model.objects.filter((object) => !before.model.objects.some((old) => old.id === object.id))
  const offset = fresh.length - diagram.elements.length
  const objectOf = (element: string) => (offset < 0 ? undefined : fresh[diagram.elements.findIndex((one) => one.id === element) + offset]?.id)
  for (const [id, one] of named) {
    // A SysML sequence view (SysML 7/10) is a view of the box its messages stand in, beside the view inside it.
    const owner = one.owner === undefined ? undefined : objectOf(one.owner)
    const like = (owner === undefined ? undefined : findViewInside(next, owner)?.id) ?? viewId
    const notation = one.notation === 'sysmlSequence' ? one.notation : 'umlSequence'
    const added = addInteraction(next, like, one.name.trim() || 'Sequence diagram', [], notation)
    if (added === next) continue
    const view = added.views.at(-1)!
    // A SysML sequence's lifelines are the boxes the import made (#103: a part nested deeper too): on
    // the view first, so that a box of the same name elsewhere is not taken for one.
    let placed = added
    for (const box of notation === 'sysmlSequence' ? one.boxes : []) {
      const object = objectOf(box.id)
      if (object !== undefined) placed = placeObject(placed, view.id, object)
    }
    next = importInteraction(placed, view.id, { level: 'context', elements: one.boxes, relationships: [], interaction: one.interaction })
    made.set(id, view.interaction!)
  }
  const brought = next
  const madeIds = new Set(made.values())
  // A ref names the interaction the file names by its id, now by its id in the workspace; one the
  // file names none of (D2's, Mermaid's, which say its text only, #45) the interaction of its name,
  // those just brought counted too, when exactly one other than its own has it.
  const byName = (text: string | undefined, inside: string) => {
    const target = interactionOfRef(brought, text ?? '', inside)
    return 'interaction' in target ? target.interaction : undefined
  }
  const renamed = (fragments: readonly InteractionFragment[], inside: string): InteractionFragment[] =>
    fragments.map((fragment) => {
      if (isMessage(fragment)) return fragment
      const { interaction, ...rest } = fragment
      const now = (interaction === undefined ? undefined : made.get(interaction)) ?? (fragment.operator === 'ref' ? byName(fragment.text, inside) : undefined)
      return { ...rest, ...(now !== undefined && { interaction: now }), operands: fragment.operands.map((operand) => ({ ...operand, fragments: renamed(operand.fragments, inside) })) }
    })
  const interactions = Object.fromEntries(
    Object.entries(next.interactions ?? {}).map(([id, one]) => {
      if (madeIds.has(id)) return [id, { ...one, fragments: renamed(one.fragments, id) }]
      if (id === into?.interaction) return [id, { ...one, fragments: [...one.fragments.slice(0, into.from), ...renamed(one.fragments.slice(into.from), id)] }]
      return [id, one]
    }),
  )
  const objects = next.model.objects.map((object, at) => {
    const names = at >= before.model.objects.length && isInteractionNode(object.uml?.metaclass) ? object.uml?.interaction : undefined
    return names !== undefined && made.has(names) ? { ...object, uml: { ...object.uml!, interaction: made.get(names)! } } : object
  })
  return { ...next, model: { ...next.model, objects }, interactions }
}

/**
 * An interaction read from a file (Mermaid's `sequenceDiagram`, XMI's) brought into the view of an
 * interaction `viewId`: each participant is the box of that name it can show, else a new box; its
 * messages and fragments come after those it has, and what a timing diagram says (#42). Refused on
 * a view of no interaction.
 */
export function importInteraction(ws: Workspace, viewId: string, diagram: Diagram): Workspace {
  const view = findView(ws, viewId)
  diagram = withPortsFreed(diagram)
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
    // addObject knows no interactions: they are carried over, as `applyEvent` carries them.
    const had = next
    next = addObject(next, viewId, element.kind, name || element.id, {
      ...(element.description !== undefined && { description: element.description }),
      ...(uml && { uml }),
    })
    if (!Object.hasOwn(next, 'interactions') && had.interactions !== undefined) next = { ...next, interactions: had.interactions }
    const made = next.model.objects.find((o) => !before.has(o.id))
    if (made) ids.set(element.id, made.id)
  }
  next = keptInteractions(next)
  const here = interactionOfView(next, viewId)!
  // Fresh ids after those the diagram has; ends by the boxes they are now.
  const highest = (prefix: string) =>
    Math.max(0, ...[...interactionMessages(here), ...combinedFragments(here)].map((f) => (f.id.startsWith(prefix) ? Number(/^.(\d+)$/.exec(f.id)?.[1] ?? 0) : 0)))
  let message = highest('m')
  let fragment = highest('f')
  const lifeline = (id: string) => ids.get(id) ?? id
  // The fragments' fresh ids, for a message on a gate of a ref (#45), which may stand before it.
  const refIds = new Map<string, string>()
  let counted = fragment
  for (const one of combinedFragments(diagram.interaction)) refIds.set(one.id, `f${++counted}`)
  const fresh = (items: readonly InteractionFragment[]): InteractionFragment[] =>
    items.map((item) => {
      if (isMessage(item)) {
        const { connection: _no, gate, ...rest } = item
        const ref = gate?.ref === undefined ? undefined : refIds.get(gate.ref)
        return { ...rest, id: `m${++message}`, from: lifeline(item.from), to: lifeline(item.to), ...(gate && { gate: ref === undefined ? gate : { ...gate, ref } }) }
      }
      return {
        ...item,
        id: refIds.get(item.id) ?? `f${++fragment}`,
        operands: item.operands.map((operand) => ({ ...operand, fragments: fresh(operand.fragments) })),
        ...(item.covers && { covers: item.covers.map(lifeline) }),
      }
    })
  const ordered = diagram.interaction.lifelines.map((l) => lifeline(l.object))
  // What a timing diagram adds (J115) stays: how a lifeline is drawn, its state changes. The file's
  // comes after it (#42): a lifeline it draws as a value lifeline is one, a state change at the time
  // of one there gives that one its state, a constraint the same as one there is not added twice.
  const lifelines = [...here.lifelines.filter((l) => !ordered.includes(l.object)), ...ordered.map((object) => here.lifelines.find((l) => l.object === object) ?? { object })]
  const timed = (interaction: Interaction): Interaction => {
    let result = interaction
    for (const one of diagram.interaction!.lifelines) if (one.timeline === 'value') result = setTimelineStyle(result, lifeline(one.object), 'value')
    for (const change of diagram.interaction!.stateChanges ?? []) result = addStateChange(result, { lifeline: lifeline(change.lifeline), at: change.at, state: change.state })
    for (const constraint of diagram.interaction!.timeConstraints ?? []) {
      const input = { ...constraint, lifeline: lifeline(constraint.lifeline), text: timeConstraintText(constraint.text) }
      const same = (result.timeConstraints ?? []).some((one) => one.lifeline === input.lifeline && one.from === input.from && one.to === input.to && one.text === input.text)
      if (!same) result = addTimeConstraint(result, input)
    }
    return result
  }
  const imported = onInteraction(next, viewId, (interaction) => timed({ ...interaction, lifelines, fragments: [...interaction.fragments, ...fresh(diagram.interaction!.fragments)] }))
  return keptInteractions(imported)
}

