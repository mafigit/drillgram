import type { ClientMeasure, PictureChanged, PictureHeld, SessionSettings } from '@drillgram/core'
import type { Workspace } from '@drillgram/model'
import type { CanvasPlace } from '../../lib/onCanvas'
import { iconsOfBox } from '../../scene/cards'
import type { Routes } from '../../scene/frames'
import type { HandCore } from './cardsInHand'
import type { CanvasSeen } from './editorCanvas'
import { GROUP_STYLE } from './groupStyles'
import { same } from './livePicture'
import { pageMeasure } from './viewPicture'

// A view of the open log in the core for a canvas (PaintedCanvas.vue, #119): a session says what is
// seen, and how, and a picture is kept of that. Of the workspace nothing crosses; what the page alone
// has does, the routes its engine laid and what it knows of icons, and only as it is another.

/** What the page knows of icons: titles and proportions, and which there is a picture of. */
export type IconsKnown = Required<Pick<NonNullable<SessionSettings['platform']>, 'iconTitles' | 'iconRatios' | 'icons'>>
/** The icons any view of a workspace may show: of its boxes, and of the frames that are drawn as a cloud's. */
export const iconsNamed = (workspace: Workspace): ReadonlySet<string> => new Set([...workspace.model.objects.flatMap(iconsOfBox), ...Object.values(GROUP_STYLE).flatMap(({ icon }) => icon ?? [])])
type RoutesGiven = NonNullable<NonNullable<SessionSettings['platform']>['routes']>

const plainly = (routes: Routes) => Object.fromEntries(routes) as unknown as RoutesGiven
type Laid = Routes extends ReadonlyMap<string, infer Of> ? Of : never
/** What a line laid anew was held against last, and whether it runs as that did: of 5,000 all were looked through with each step of a card in the hand. */
const held = new WeakMap<Laid, { was: Laid; same: boolean }>()
function runsAs(was: Laid | undefined, now: Laid): boolean {
  if (was === now) return true
  if (!was) return false
  const known = held.get(now)
  if (known?.was === was) return known.same
  const said = same(was, now)
  held.set(now, { was, same: said })
  return said
}
/** The routes that are other ones than before, `null` for a line that has none any more; nothing where all are as they were. */
function otherwise(was: Routes, now: Routes): Record<string, RoutesGiven[string] | null> | undefined {
  if (was === now) return undefined
  const other = [
    ...[...now].filter(([id, route]) => !runsAs(was.get(id), route)),
    ...[...was.keys()].filter((id) => !now.has(id)).map((id) => [id, null] as const),
  ]
  return other.length > 0 ? (Object.fromEntries(other) as unknown as Record<string, RoutesGiven[string] | null>) : undefined
}

export class CoreView {
  readonly place: CanvasPlace
  private readonly session: number
  private readonly measure: ClientMeasure
  private picture?: number
  /** What crossed last of what the page has. */
  private given?: { routes: Routes; frameRoutes: Routes; icons: IconsKnown }

  constructor(place: CanvasPlace) {
    this.place = place
    const session = place.core.sessions.open({ log: place.log })
    if (typeof session !== 'number') throw new Error(`No session on the log: ${JSON.stringify(session)}`)
    this.session = session
    // What is done on it is done by who works at the page, not by an agent.
    place.core.sessions.set(session, { person: true })
    this.measure = pageMeasure(place.core)
  }

  /** The picture of what is seen now, and what became of it since it was kept last. */
  keep({ view, lens, notesHidden, routes, frameRoutes }: CanvasSeen, locked: boolean, icons: IconsKnown): PictureChanged {
    const { sessions, pictures } = this.place.core
    const { given } = this
    const known = given?.routes === routes && given.frameRoutes === frameRoutes && same(given.icons, icons)
    sessions.set(this.session, { view, lens, notesHidden, locked, ...(!known && { platform: { ...icons, routes: plainly(routes), frameRoutes: plainly(frameRoutes) } }) })
    this.given = { routes, frameRoutes, icons }
    const kept = pictures.keep(this.picture === undefined ? { session: this.session } : { handle: this.picture }, this.measure)
    if (!('handle' in kept)) throw new Error(`No picture of ${view}: ${JSON.stringify(kept).slice(0, 200)}`)
    this.picture = kept.handle
    return kept
  }

  /** What a hand does its work with, once there is a picture. */
  get hand(): HandCore | undefined {
    const { place, session, picture, measure } = this
    return picture === undefined ? undefined : { core: place.core, session, picture, measure, take: () => place.take(session) }
  }

  /** The routes seen now that the picture was not kept with. */
  laid({ routes, frameRoutes }: CanvasSeen): Pick<PictureHeld, 'routes' | 'frameRoutes'> {
    const { given } = this
    if (!given) return {}
    const [lines, toFrame] = [otherwise(given.routes, routes), otherwise(given.frameRoutes, frameRoutes)]
    return { ...(lines && { routes: lines }), ...(toFrame && { frameRoutes: toFrame }) }
  }

  /** Nothing is asked of it any more. Not of a core that broke, which has nothing left to let go of. */
  free(): void {
    const { core } = this.place
    if (this.picture !== undefined) core.pictures.free(this.picture)
    core.sessions.free(this.session)
  }
}
