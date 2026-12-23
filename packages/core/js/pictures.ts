// Pictures the core keeps for a live canvas (#119, src/display/kept.rs): after a change it says by
// id what of a picture became another one, and gives the pieces of a tile or of what is seen.
import type { ClientMeasure, ClientWidthsGiven, SceneRequestInput } from './index'
import type { CanvasBox } from './canvas'

type RouteGiven = NonNullable<SceneRequestInput['routes']>[string]

/** What a kept picture is of: a workspace, or a history, the open log of one or a session the core keeps, by its handle. */
export type PictureSource = { workspace: unknown } | { history: number } | { log: number } | { session: number }

/** How a view is seen. After the first time what is left out stays as it was given last. */
export interface PictureLook extends ClientWidthsGiven {
  view?: string
  input?: Omit<SceneRequestInput, 'perspective'> & {
    /** `null`: through none any more. */
    perspective?: SceneRequestInput['perspective'] | null
    /** Of the routes only those that are other ones; `null` for a line that has none any more. */
    rerouted?: Record<string, RouteGiven | null>
  }
  measure?: { perEm: number } | 'core'
  icons?: readonly string[]
}

/**
 * What to keep. A session says itself which view is seen, how, and with which icons, and is measured
 * by the core: with one, only `widths` and `forget` are taken. A history, a log or a session is looked
 * at as it is when `keep` is called.
 */
export type PictureKeep = ({ handle?: undefined } & PictureSource & PictureLook) | ({ handle: number } & (PictureSource | object) & PictureLook)

/** What became of a picture (`Changes` of apps/web scene/changes.ts): what is in neither list is painted as it was, where it was. */
export interface PictureChanged {
  handle: number
  title: string
  credits: string[]
  arrowheads: unknown[]
  /** The pieces that are no more, with the room they took. */
  gone: { id: string; was: CanvasBox }[]
  /** The pieces to be painted anew, from back to front: `was`, the room taken before, where it was there; `after`, the piece right under it. */
  put: { id: string; box: CanvasBox; was?: CanvasBox; after?: string }[]
}

/** How much is drawn (`Level` of apps/web scene/levels.ts). */
export type PictureLevel = 'full' | 'names' | 'bars'

export interface CorePictures {
  /**
   * Draws a view and keeps its picture, under the `handle` given or a new one, and says what became
   * of it since: of a new one, all. `{needs}` as `pictureOf` without a `measure`; `{unported}` and
   * an error leave the picture as it was.
   */
  keep(request: PictureKeep, measure?: ClientMeasure): PictureChanged | { unported: string } | { needs: unknown }
  /** The pieces of a kept picture that paint in an area, of those ids, from back to front, at the level of detail of the zoom (1 where unsaid). */
  pieces(handle: number, which?: { area?: CanvasBox; ids?: readonly string[] }, zoom?: number): { level: PictureLevel; pieces: unknown[] }
  free(handle: number): void
  /** How many pictures the core keeps. */
  kept(): number
}
