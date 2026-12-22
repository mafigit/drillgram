import type { ModelObject, View, Workspace } from './workspace'

/**
 * How many lists of objects have an index at once: the workspace before a change, the one after it
 * and what lies between. A history holds up to a thousand lists, each of which would keep its own:
 * the one used longest ago goes when another needs its place (some 60 kB for 2,000 boxes).
 */
const KEPT = 4

/** Where each object of a list stands in it, by its id. */
type Places = ReadonlyMap<string, number>

/** The lists looked through last, the newest first. A list is never changed, only replaced, so its index stays right. */
const kept: { objects: readonly ModelObject[]; places: Places }[] = []

function placesIn(objects: readonly ModelObject[]): Places {
  if (kept[0]?.objects === objects) return kept[0].places
  const at = kept.findIndex((one) => one.objects === objects)
  const found = at < 0 ? { objects, places: placesOf(objects) } : kept.splice(at, 1)[0]!
  kept.unshift(found)
  kept.length = Math.min(kept.length, KEPT)
  return found.places
}

function placesOf(objects: readonly ModelObject[]): Places {
  const places = new Map<string, number>()
  // The first of an id, as a search finds it: a workspace that is not checked yet may have two.
  objects.forEach(({ id }, at) => places.has(id) || places.set(id, at))
  return places
}

/**
 * The object of a workspace by its id, in one look: a change asks for each card of each view and
 * each end of each connection, and a search through all objects for each of them made it slower
 * with the square of the workspace (2,000 boxes: over half a second for one box added).
 */
export function objectById({ model: { objects } }: Pick<Workspace, 'model'>, id: string | undefined): ModelObject | undefined {
  const at = id === undefined ? undefined : placesIn(objects).get(id)
  return at === undefined ? undefined : objects[at]
}

/** Some objects of a workspace by their ids, each once and in the model's order; what is not there is left out. */
export function objectsInOrder({ model: { objects } }: Pick<Workspace, 'model'>, ids: Iterable<string>): ModelObject[] {
  const places = placesIn(objects)
  return [...new Set(ids)]
    .flatMap((id) => places.get(id) ?? [])
    .sort((a, b) => a - b)
    .map((at) => objects[at]!)
}

/** The objects that stand on a view, in the model's order. */
export const objectsOn = (ws: Pick<Workspace, 'model'>, view: Pick<View, 'positions'>): ModelObject[] => objectsInOrder(ws, Object.keys(view.positions))
