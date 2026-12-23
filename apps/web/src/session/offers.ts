import { boxesAround, placeableObjects } from '@drillgram/model'
import type { ElementKind, Workspace } from '@drillgram/model'

/** A box of the model a view can take, and where it stands: "Overview" or "Inside Web Shop › API". */
export interface Offer {
  id: string
  name: string
  kind: ElementKind
  where: string
}

/**
 * Every object of the model that is not on a view yet, from any depth, and where each is from:
 * the Overview first, then box by box as they come ("Add existing object", J48). The core says the
 * same (`session_look`'s `placeable`, packages/core/src/session/offers.rs).
 */
export function placeableOffers(ws: Workspace, viewId: string): Offer[] {
  const all = placeableObjects(ws, viewId).map((object) => {
    const around = boxesAround(ws, object.id).map((box) => box.name)
    return { ...object, where: around.length === 0 ? 'Overview' : `Inside ${around.join(' › ')}` }
  })
  return [...all.filter((object) => object.where === 'Overview'), ...all.filter((object) => object.where !== 'Overview')]
}
