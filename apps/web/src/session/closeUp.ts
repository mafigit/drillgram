import { enclosingOf } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { framedOf } from '../scene/frames'
import type { Area, Asked } from '../scene/part'
import type { Scene } from '../scene/scene'

/** The most boxes a refusal names. */
const NAMED = 10

/**
 * The part of the open view an agent asks to see close up (J201): an area, or boxes by their ids or names. A name is found as a
 * workspace's is: whatever its case, the whole of it before a part. None asked for: the whole.
 */
export function askedPart(ws: Workspace, viewId: string, scene: Scene, { boxes, area }: { boxes?: readonly string[]; area?: Area }): Asked | undefined {
  if (area) return { area }
  if (!boxes) return undefined
  // The box the view is inside, and the one around that, stand there as frames.
  const frames = new Map<string, Area>()
  const [around, about] = [enclosingOf(ws, viewId)?.box, framedOf(ws, viewId)?.about]
  if (around && scene.enclosing) frames.set(around.id, scene.enclosing)
  if (about && scene.boundary) frames.set(about.id, scene.boundary)
  const cards = new Set(scene.cards.map((card) => card.id))
  const here = ws.model.objects.filter(({ id }) => cards.has(id) || frames.has(id))
  const find = (said: string): string => {
    if (here.some(({ id }) => id === said)) return said
    const name = said.toLowerCase()
    const whole = here.filter((box) => box.name.toLowerCase() === name)
    const elsewhere = ws.model.objects.some((box) => box.id === said || box.name.toLowerCase() === name)
    if (whole.length === 0 && elsewhere) throw new Error(`"${said}" is not on this view. find_usages says which views a box is on: open one of those.`)
    const fit = whole.length > 0 ? whole : here.filter((box) => box.name.toLowerCase().includes(name))
    if (fit.length === 1) return fit[0]!.id
    if (fit.length === 0) throw new Error(`No box on this view fits "${said}". read_diagram lists them.`)
    const listed = fit.slice(0, NAMED).map((box) => `\n- "${box.name}" (${box.kind}): ${box.id}`)
    throw new Error(`${fit.length} boxes on this view fit "${said}". Ask for the one you mean by its ID:${listed.join('')}${fit.length > NAMED ? '\nand more: read_diagram lists them all.' : ''}`)
  }
  return { around: boxes.map(find).map((id) => (cards.has(id) ? id : frames.get(id)!)) }
}
