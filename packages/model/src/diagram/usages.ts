import { cardsFor, deployedIn, holdsCard, isDeploymentNode, isStickyNote, removeCards, stepEnds, viewTitle } from './workspace'
import type { Connection, View, Workspace } from './workspace'

// Where a box is used and what depends on it (J88), as MagicDraw's "Used by / Depends on" and its
// dependency matrix: for every box, whatever its kind. Derived from the workspace every time,
// with the rules the diagrams draw by (`cardsFor`, as `liftedConnections`; `deployedIn`), never
// stored. Delete says from the delete itself what goes with it (`deletionImpact`).

/**
 * How a box stands on a view: `card` itself (in the frame, or on a view of no box), `around` the
 * frame of another box, `deployed` in the node the view is inside, or `lifted`: not itself, but a
 * card that holds it, where one of its connections is drawn one level up.
 */
export type ViewUse = 'card' | 'around' | 'deployed' | 'lifted'

/** A view a box stands on (no flow: those are `FlowUsage`). */
export interface ViewUsage {
  view: string
  title: string
  as: ViewUse
  /** The card that stands for the box there: the box itself, or for `lifted` the box that holds it. */
  card: string
}

/** A connection of a box or of one of its parts, with one end in the box and the other outside. */
export interface ConnectionUsage {
  connection: Connection
  /** `outgoing`: from the box (or its part) to the other end. */
  direction: 'outgoing' | 'incoming'
  /** Its end in the box: the box itself or a part of it (for a deployment node, what is deployed in it). */
  end: string
  /** Its end outside the box. */
  other: string
  /** A view that shows it at the box, when one does: where it is opened. */
  view?: string
  /** The card selected there: the box, or the part it is drawn at. */
  card?: string
}

/** A flow (J13) whose steps go through a box or its parts. */
export interface FlowUsage {
  view: string
  title: string
  /** The numbers of those steps, 1 the first. */
  steps: number[]
  /** The card selected when it is opened: the box, or the first of its parts a step ends at. */
  card?: string
}

/** Where a box is used. */
export interface Usages {
  object: string
  views: ViewUsage[]
  connections: ConnectionUsage[]
  flows: FlowUsage[]
  /** The deployment nodes it is deployed in (J83). */
  deployment: string[]
}

const placed = (view: View, id: string) => Object.hasOwn(view.positions, id)

/** Whether an object is a box or inside it: a part at any depth, or deployed in it (a node). */
function within(ws: Workspace, boxId: string, objectId: string): boolean {
  return cardsFor(ws, objectId).some((o) => o.id === boxId)
}

/** The card of a view that stands for an object: itself, a box it is in, or the node it runs in. */
function cardOn(ws: Workspace, view: View, objectId: string): string | undefined {
  return cardsFor(ws, objectId).find((o) => placed(view, o.id))?.id
}

/** Every view a box stands on, its connections and its parts', the flows through it and where it is deployed. `undefined` for no box. */
export function findUsages(ws: Workspace, objectId: string): Usages | undefined {
  if (!ws.model.objects.some((o) => o.id === objectId)) return undefined
  const connections = ws.model.connections.flatMap((connection): ConnectionUsage[] => {
    const from = within(ws, objectId, connection.from)
    const to = within(ws, objectId, connection.to)
    if (from === to) return []
    const [end, other] = from ? [connection.from, connection.to] : [connection.to, connection.from]
    return [{ connection, direction: from ? 'outgoing' : 'incoming', end, other, ...openedAt(ws, objectId, end, other, connection) }]
  })
  const holders = new Set(cardsFor(ws, objectId).map((o) => o.id))
  const views = ws.views.flatMap((view): ViewUsage[] => {
    if (view.flow) return []
    const title = viewTitle(ws, view.id)
    if (placed(view, objectId)) {
      const as: ViewUse =
        view.scope !== undefined && deployedIn(ws, view.scope, objectId)
          ? 'deployed'
          : view.scope !== undefined && !holdsCard(ws, view.id, objectId)
            ? 'around'
            : 'card'
      return [{ view: view.id, title, as, card: objectId }]
    }
    // Not itself: a card that holds it, where a connection of it is drawn between that card and another.
    const card = cardOn(ws, view, objectId)
    if (card === undefined) return []
    const drawn = connections.some(({ other }) => {
      const there = cardOn(ws, view, other)
      return there !== undefined && !holders.has(there)
    })
    return drawn ? [{ view: view.id, title, as: 'lifted', card }] : []
  })
  const flows = ws.views.flatMap((view): FlowUsage[] => {
    if (!view.flow) return []
    const ends: string[] = []
    const steps = view.flow.steps.flatMap((step, i) => {
      const through = Object.values(stepEnds(ws, step) ?? {}).filter((id) => within(ws, objectId, id))
      ends.push(...through)
      return through.length > 0 ? [i + 1] : []
    })
    if (steps.length === 0) return []
    const card = placed(view, objectId) ? objectId : ends[0]
    return [{ view: view.id, title: viewTitle(ws, view.id), steps, ...(card !== undefined && { card }) }]
  })
  const deployment = ws.model.objects.filter((o) => isDeploymentNode(o) && deployedIn(ws, o.id, objectId)).map((o) => o.id)
  return { object: objectId, views, connections, flows, deployment }
}

/**
 * Where a connection of a box is opened: the first view that has the box's card and a card for
 * its other end, so it is drawn there (itself or one level up); else the first view that shows
 * the connection itself, at its end in the box.
 */
function openedAt(ws: Workspace, objectId: string, end: string, other: string, connection: Connection): { view?: string; card?: string } {
  const holders = new Set(cardsFor(ws, objectId).map((o) => o.id))
  for (const view of ws.views) {
    if (view.flow || !placed(view, objectId)) continue
    const there = cardOn(ws, view, other)
    if (there !== undefined && !holders.has(there)) return { view: view.id, card: objectId }
  }
  const shows = ws.views.find((view) => !view.flow && view.connections.includes(connection.id))
  return shows ? { view: shows.id, card: cardOn(ws, shows, end) ?? end } : {}
}

/** One cell of a dependency matrix that is not empty: the connections from its row to its column. */
export interface MatrixCell {
  from: string
  to: string
  connections: Connection[]
}

/** The dependency matrix of a box's parts, or of the Overview. */
export interface DependencyMatrix {
  /** The box; absent for the Overview. */
  scope?: string
  /** Its rows and its columns, in the model's order. */
  boxes: string[]
  /** The cells that are not empty, in the order of their first connection. */
  cells: MatrixCell[]
}

/**
 * The boxes in a box, in the model's order: its parts, and of a deployment node also what is
 * deployed in it (J83); of the Overview (`undefined`) those that stand in no other. No sticky note.
 * The rows of the dependency matrix and the lines under a box of the model's tree (J98).
 */
export function boxesIn(ws: Workspace, scope?: string): string[] {
  return ws.model.objects
    .filter((o) => !isStickyNote(o) && (o.parent === scope || (scope !== undefined && deployedIn(ws, scope, o.id))))
    .map((o) => o.id)
}

/**
 * The boxes of a box (of the Overview: those that stand in no other; of a deployment node also what
 * is deployed in it), no sticky note among them, and per pair the connections from one to the
 * other, its parts' included. A connection counts at the first box of the matrix that holds its
 * end, as a diagram draws it one level up; one inside a single box counts nowhere.
 */
export function dependencyMatrix(ws: Workspace, scope?: string): DependencyMatrix {
  const boxes = boxesIn(ws, scope)
  const rows = new Set(boxes)
  const boxOf = (id: string) => cardsFor(ws, id).find((o) => rows.has(o.id))?.id
  const cells = new Map<string, MatrixCell>()
  for (const connection of ws.model.connections) {
    const from = boxOf(connection.from)
    const to = boxOf(connection.to)
    if (from === undefined || to === undefined || from === to) continue
    const key = `${from} ${to}`
    const cell = cells.get(key) ?? { from, to, connections: [] }
    cell.connections.push(connection)
    cells.set(key, cell)
  }
  return { ...(scope !== undefined && { scope }), boxes, cells: [...cells.values()] }
}

/** What a delete takes with it besides the cards it was asked for. */
export interface DeletionImpact {
  /** Connections deleted from the model. */
  connections: number
  /** Steps of flows deleted, on the flows that stay. */
  steps: number
  /** Other views that lose a card, and stay. */
  views: number
}

/** What "Delete" on cards of a view takes with it: the delete itself (`removeCards`), counted. */
export function deletionImpact(ws: Workspace, viewId: string, objectIds: readonly string[]): DeletionImpact {
  const after = removeCards(ws, viewId, objectIds)
  const kept = new Map(after.views.map((view) => [view.id, view]))
  let steps = 0
  let views = 0
  for (const view of ws.views) {
    const now = kept.get(view.id)
    if (!now) continue
    steps += (view.flow?.steps.length ?? 0) - (now.flow?.steps.length ?? 0)
    if (view.id !== viewId && Object.keys(view.positions).some((id) => !placed(now, id))) views++
  }
  return { connections: ws.model.connections.length - after.model.connections.length, steps, views }
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * A delete's impact in words, for `cards` cards: "Deletes 4 connections and 2 flow steps, and
 * takes it off 3 views." `undefined` when it takes nothing with it.
 */
export function impactText(impact: DeletionImpact, cards: number): string | undefined {
  const deletes = [
    ...(impact.connections > 0 ? [counted(impact.connections, 'connection', 'connections')] : []),
    ...(impact.steps > 0 ? [counted(impact.steps, 'flow step', 'flow steps')] : []),
  ]
  const off = impact.views > 0 ? `takes ${cards === 1 ? 'it' : 'them'} off ${counted(impact.views, 'view', 'views')}` : undefined
  if (deletes.length === 0 && off === undefined) return undefined
  const said = deletes.length > 0 ? `Deletes ${deletes.join(' and ')}${off ? `, and ${off}` : ''}` : off!.charAt(0).toUpperCase() + off!.slice(1)
  return `${said}.`
}
