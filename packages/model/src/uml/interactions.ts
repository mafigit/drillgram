import { DiagramFormatError } from '../diagram/model'
import type { View, Workspace } from '../diagram/workspace'
import { INTERACTION_ID, interactionProblem } from './interaction'
import type { Interaction } from './interaction'

// The interactions of a workspace (J107, J112): model data, as the boxes are, each by an id of its
// own (`Workspace.interactions`). A view shows one by naming its id (`View.interaction`): a
// sequence diagram and a communication diagram are two views of one interaction, and what is
// changed in either is changed in it. Later diagrams address an interaction by the same id: a
// timing diagram (UML 13/15) shows its lifelines as bands, an interaction overview (UML 14/15)
// names it from a node. An interaction no view shows stays, as a box on no view does.
//
// Pure: what is kept and what is well formed. `sequenceDiagram.ts` puts an interaction on views.

/** How an interaction's id looks: `interaction-1` (interaction.ts, where a ref fragment names one by it too). */
export { INTERACTION_ID } from './interaction'

/** The id of an interaction to add: past every number one has, so that an id is not given twice. */
export function nextInteractionId(interactions: Readonly<Record<string, unknown>> | undefined): string {
  const numbers = Object.keys(interactions ?? {}).map((id) => Number(/^interaction-(\d+)$/.exec(id)?.[1] ?? 0))
  return `interaction-${Math.max(0, ...numbers) + 1}`
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A workspace saved while a sequence diagram held its interaction itself (J107, until 2026-12-02):
 * each such interaction moves into the workspace under an id of its own, which the view names.
 */
export function interactionsApart(ws: Workspace): Workspace {
  const views = ws.views as (Omit<View, 'interaction'> & { interaction?: unknown })[]
  if (!views.some((view) => isObject(view.interaction))) return ws
  const interactions: Record<string, Interaction> = isObject(ws.interactions) ? { ...ws.interactions } : {}
  const moved = views.map((view) => {
    if (!isObject(view.interaction)) return view
    const id = nextInteractionId(interactions)
    interactions[id] = view.interaction as unknown as Interaction
    return { ...view, interaction: id }
  })
  return { ...ws, views: moved as View[], interactions }
}

/** The interactions of a workspace, each well formed and its lifelines boxes of the model. */
export function validateInteractions(ws: Workspace, objects: ReadonlySet<string>): void {
  if (ws.interactions === undefined) return
  if (!isObject(ws.interactions)) throw new DiagramFormatError('The interactions are no list of interactions by their ids')
  for (const [id, interaction] of Object.entries(ws.interactions)) {
    if (!INTERACTION_ID.test(id)) throw new DiagramFormatError(`Invalid interaction id: ${JSON.stringify(id)}`)
    const problem = interactionProblem(interaction, objects)
    if (problem) throw new DiagramFormatError(`The interaction ${id} ${problem}`)
  }
}

/** A view that shows an interaction, as the editor makes them: an added view, no flow, no connection of the model, an interaction that is there. */
export function validateInteractionView(ws: Workspace, view: View): void {
  if (typeof view.interaction !== 'string' || !Object.hasOwn(ws.interactions ?? {}, view.interaction)) {
    throw new DiagramFormatError(`View ${view.id} shows an interaction that is not there: ${JSON.stringify(view.interaction)}`)
  }
  if (view.name === undefined) throw new DiagramFormatError(`View ${view.id} shows an interaction without a name`)
  if (view.flow !== undefined) throw new DiagramFormatError(`View ${view.id} is a flow and shows an interaction`)
  if (view.connections.length > 0) throw new DiagramFormatError(`View ${view.id} shows an interaction and connections`)
}
