// Pictures the core keeps for a live canvas (#119, src/display/kept.rs): after a change it says by
// id what of a picture became another one, and gives the pieces of a tile or of what is seen.
import type { ClientMeasure, ClientWidthsGiven, SceneRequestInput } from './index'
import type { CanvasBox, CanvasPoint, CanvasSize } from './canvas'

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
 *
 * `rooms`, which the full build alone answers: each of `put` says its `room` too, and one whose room is another than was said last is put as well.
 * It costs a drawing of each card at each step far out, once, and a place for each label at each, for a client that has
 * to know all of a canvas; the page does not ask it.
 */
export type PictureKeep = { rooms?: boolean } & (({ handle?: undefined } & PictureSource & PictureLook) | ({ handle: number } & (PictureSource | object) & PictureLook))

/** What became of a picture (`Changes` of apps/web scene/changes.ts): what is in neither list is painted as it was, where it was. */
export interface PictureChanged {
  handle: number
  title: string
  credits: string[]
  arrowheads: unknown[]
  /** The pieces that are no more, with the room they took. */
  gone: { id: string; was: CanvasBox }[]
  /**
   * The pieces to be painted anew, from back to front: `was`, the room taken before, where it was there; `after`,
   * the piece right under it; `room`, the box round all it paints at any zoom, where that is more than `box` and
   * was asked for (`rooms`).
   */
  put: { id: string; box: CanvasBox; room?: CanvasBox; was?: CanvasBox; after?: string }[]
}

/** How much is drawn (`Level` of apps/web scene/levels.ts). */
export type PictureLevel = 'full' | 'names'

/** What of a picture lies at a point (src/display/hit.rs). */
export interface PictureHit {
  /**
   * The piece a press there takes, none on the empty canvas: `id`, `of` and `thing` its own
   * (`Piece` of apps/web scene/picture.ts).
   */
  hit?: {
    id: string
    of: 'card' | 'port' | 'note' | 'line' | 'message' | 'frameLine' | 'group' | 'fragment' | 'constraint' | 'stateChange'
    thing?: string
    /** Which part of it: a card's or a frame's name, what a card has to press, a line's label, a fragment's operator; else the thing itself. */
    part?: 'title' | 'open' | 'pin' | 'link' | 'label' | 'operator'
    /** Where a link leads. */
    href?: string
    /**
     * What a second press there is for (`pressedTwice`): the card's diagram, its name or its text in
     * place, the form of the card, the line or the frame.
     */
    twice?: 'open' | 'rename' | 'write' | 'form'
  }
  /** The innermost frame around cards the point is in, or the one whose name it is on. */
  frame?: string
}

/** What is in sight where the canvas itself has put the view: far out labels stay clear of its edge and of what covers it, as far as they can. */
export interface PictureSight {
  /** The zoom that view has. */
  zoom: number
  /** What of the diagram shows, clear of what stands at the canvas's edges. */
  part: CanvasBox
  /** What stands over it. */
  panels: readonly CanvasBox[]
}

/** Lines whose labels say all they can: a selected card's, which come first and lie on no other, and the one pointed at or chosen. */
export interface PictureLit {
  lines: readonly string[]
  pointed: readonly string[]
}

/** Cards held by a hand, and the picture they are held on. */
export interface PictureHeld extends ClientWidthsGiven {
  handle: number
  /**
   * The cards held, those that go along too, each with its place in the hand and, resized, its size.
   * `lands`: where a card alone would land, if a line is laid to there. One the picture does not
   * show is passed over.
   */
  cards: readonly { card: string; at: CanvasPoint; size?: CanvasSize; lands?: CanvasPoint }[]
  /** Routes laid for these places, by line and by `frameLine`'s key; `null`: none any more. */
  routes?: Readonly<Record<string, RouteGiven | null>>
  frameRoutes?: Readonly<Record<string, RouteGiven | null>>
  /** Only the pieces that paint in this part of the view, at this zoom's level of detail. */
  area?: CanvasBox
  zoom?: number
}

/** What of a kept picture is otherwise while cards are held. What is in no list is painted as it is kept. */
export interface PictureWhileHeld {
  /** Pieces as they are kept, all of each so far to the right and down, with their room there. */
  moved: { id: string; by: CanvasPoint; box: CanvasBox }[]
  gone: PictureChanged['gone']
  /** Pieces that are other ones, from back to front; `after` only where the kept picture has none of it. */
  put: PictureChanged['put']
  level: PictureLevel
  /** What to paint of `put`. */
  pieces: unknown[]
  /** Arrowheads these end in and the kept picture has none of. */
  arrowheads: unknown[]
}

export interface CorePictures {
  /**
   * Draws a view and keeps its picture, under the `handle` given or a new one, and says what became
   * of it since: of a new one, all. `{needs}` as `pictureOf` without a `measure`; `{unported}` and
   * an error leave the picture as it was.
   */
  keep(request: PictureKeep, measure?: ClientMeasure): PictureChanged | { unported: string } | { needs: unknown }
  /**
   * The pieces of a kept picture that paint in an area, of those ids, from back to front, as they are
   * drawn at the zoom (1 where unsaid). `holds`: the zooms they are drawn so for, `from` one on and
   * below `to`; a piece's `as` says how it is drawn where that is another way than near, so that a
   * painter paints that anew at another zoom which says something else, and nothing more. `sight`: the
   * canvas itself has put the view there (`PictureSight`); it holds until another is said.
   *
   * Far out names and labels are drawn larger, a label where it has found room. Some are looked at in
   * one call: with `more` there are others (`rest`), and a line whose label is one of them says so
   * (`soon`): a painter leaves it as it is painted until it comes. `measure`: for a run of text a name
   * is cut in there and `keep` had no width for; without one that throws.
   */
  pieces(handle: number, which?: { area?: CanvasBox; ids?: readonly string[]; sight?: PictureSight }, zoom?: number, measure?: ClientMeasure): { level: PictureLevel; holds: { from: number; to?: number }; pieces: unknown[]; more?: boolean }
  /** Some of the labels `pieces` left for later, as their lines are drawn now: ask again for as long as there is more. */
  rest(handle: number, measure?: ClientMeasure): { pieces: unknown[]; more: boolean }
  /**
   * Lights these lines and no others, by the ids of their pieces: far out their labels say all they
   * can, as large as the zoom asks for, and those in their way wait. The pieces that are drawn another
   * way for that, or for those lit before.
   */
  light(handle: number, lit: PictureLit, zoom: number, measure?: ClientMeasure): unknown[]
  /**
   * What lies at a point of the view: what has a ground there, the topmost first, else the nearest line
   * no further off than 10 px of the diagram, for a finger 12 px of the screen where that is more. At
   * a zoom far out a thing is as large as `pieces` last gave it there.
   */
  hit(handle: number, at: CanvasPoint, how?: { zoom?: number; finger?: boolean }): PictureHit
  /**
   * A kept picture while cards of it are held, at the cost of what they change: the cards, their
   * lines, frames and tethers. The picture stays as it is kept; each answer is said against that, not
   * against the one before. What a line or a card says stays as it is until the cards are let go. A
   * line whose two ends go the same way goes along with its route.
   */
  held(request: PictureHeld, measure?: ClientMeasure): PictureWhileHeld | { needs: unknown }
  free(handle: number): void
  /** How many pictures the core keeps. */
  kept(): number
}
