import type { Workspace } from '@drillgram/model'
import { shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import { facesReady, measureNow, measurer } from '../../export/measurer'
import { changesOf, piecesIn } from '../../scene/changes'
import type { Changes } from '../../scene/changes'
import type { Arrowhead, Measure } from '../../scene/display'
import { farAt, holdsAt, levelAt, pieceAt } from '../../scene/levels'
import type { Holds, Level } from '../../scene/levels'
import { UNLIT } from '../../scene/farPlaces'
import type { Lit, Sight } from '../../scene/farPlaces'
import { liveViewInPieces, whole } from '../../scene/picture'
import type { Box, LiveView, Making, Picture, Piece } from '../../scene/picture'
import type { SceneInput } from '../../scene/scene'

// The picture of a view as the canvas paints it (painter.ts, #105): somebody keeps it, says what
// became of it since it was last asked, and gives the pieces of a part of the view. That is what
// `core.pictures` does (`keep` and `pieces`, packages/core js/pictures.ts); until the core takes it
// over, the page keeps the picture itself here (`PagePicture`), by the functions the core is held to
// (scene/changes.ts, scene/levels.ts).

export interface LivePicture {
  /** Another one each time the picture may have changed: when to ask `keep` again. */
  readonly edition: Readonly<ShallowRef<unknown>>
  /** What became of it since `keep` was last asked may be seen some frames later; `much`: it is so much that it is to be, in pieces. */
  readonly mayWait?: boolean
  readonly much?: boolean
  /** Which pieces are gone and which are to be painted anew since this was last asked: the first time, all. */
  keep(): Changes & { arrowheads: readonly Arrowhead[] }
  /**
   * The pieces that paint in this part of the view, from back to front, as they are drawn at this
   * zoom: of the picture `keep` told of last. `holds`: the zooms they are drawn so for. `more`: not
   * all of them yet, the lines whose labels have no place so far say so (`Piece.soon`).
   */
  pieces(area: Box, zoom: number): Drawn
  /** All of them, from back to front, as they are drawn near. */
  readonly things: readonly Piece[]
  /** These, of whatever part of the view, as they are drawn at this zoom. */
  only(ids: readonly string[], zoom: number): readonly Piece[]
  /** Some of what `pieces` had to leave for later: ask again for as long as there is more. */
  rest(): { pieces: readonly Piece[]; more: boolean }
  /** What is in sight now, where the canvas itself has put the view: labels far out stay clear of its edge and of what covers it. */
  see(sight: Sight): void
  /** Lights these lines and no others at a zoom: the pieces that are drawn another way for it. */
  light(lit: Lit, zoom: number): readonly Piece[]
}

export interface Drawn {
  level: Level
  holds: Holds
  pieces: readonly Piece[]
  more?: boolean
}

/** How many labels are placed at a time: some milliseconds' worth, so that no step of the zoom holds a frame up. */
const AT_A_TIME = 200

/** Whether two plain values say the same: told at the first thing that differs. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  const [one, two] = [Object.entries(a), b as Record<string, unknown>]
  return one.length === Object.keys(b).length && one.every(([key, value]) => key in two && same(value, two[key]))
}

/** One that is not drawn from a view has no other way to be drawn far out than its level. */
type Shown = Picture & Partial<LiveView>

/** The picture the page made last, kept for its canvas. */
export class PagePicture implements LivePicture {
  readonly edition = shallowRef<Shown>()
  private told: Shown = { title: '', credits: [], arrowheads: [], pieces: [] }
  private sight?: Sight
  private lit = UNLIT

  show(picture: Shown): void {
    this.edition.value = picture
  }

  keep(): Changes & { arrowheads: readonly Arrowhead[] } {
    const now = this.edition.value ?? this.told
    const changes = changesOf(this.told.pieces, now.pieces, same)
    this.told = now
    return { ...changes, arrowheads: now.arrowheads }
  }

  pieces(area: Box, zoom: number): Drawn {
    const [level, holds, { told }] = [levelAt(zoom), holdsAt(zoom), this]
    // Near, all is as it is; and who asks for that has not left where the picture is far out.
    if (!told.within || !farAt(zoom)) return { level, holds, pieces: piecesIn(told, area).map((piece) => pieceAt(piece, level)) }
    told.goTo!(zoom, this.sight, this.lit)
    const { more } = this.rest()
    return { level, holds, pieces: told.within(area), more }
  }

  rest(): { pieces: readonly Piece[]; more: boolean } {
    return this.told.place?.(AT_A_TIME) ?? { pieces: [], more: false }
  }

  see(sight: Sight): void {
    this.sight = sight
  }

  light(lit: Lit, zoom: number): readonly Piece[] {
    this.lit = lit
    return farAt(zoom) ? (this.told.light?.(lit, zoom) ?? []) : []
  }

  get things(): readonly Piece[] {
    return this.told.pieces
  }

  only(ids: readonly string[], zoom: number): readonly Piece[] {
    const [level, wanted, { told }] = [levelAt(zoom), new Set(ids), this]
    const pieces = told.pieces.filter(({ id }) => wanted.has(id))
    if (!told.at || !farAt(zoom)) return pieces.map((piece) => pieceAt(piece, level))
    told.goTo!(zoom, this.sight, this.lit)
    return pieces.map((piece) => told.at!(piece))
  }
}

/** The icons there is a picture of, found out as they are asked for: a view names few of thousands. */
class Pictured extends Set<string> {
  private readonly url: (icon: string) => string | undefined

  constructor(url: (icon: string) => string | undefined) {
    super()
    this.url = url
  }

  override has(icon: string): boolean {
    if (super.has(icon)) return true
    if (this.url(icon) === undefined) return false
    this.add(icon)
    return true
  }
}

/** The picture of a view as this page makes it, `icon` giving the URL of an icon's, to be made in one go or in pieces: at once where the page's fonts are loaded, else once they are, or in what there is where they do not come. */
export function pageDraws(ws: Workspace, viewId: string, input: SceneInput, icon: (name: string) => string | undefined): Making<LiveView> | Promise<Making<LiveView>> {
  const drawn = (measure: Measure) => liveViewInPieces(ws, viewId, input, { measure, icons: new Pictured(icon) })
  const texts = JSON.stringify(ws)
  return facesReady(texts) ? drawn(measureNow()) : measurer(texts).catch(measureNow).then(drawn)
}

/** With each frame some of it, for as long as somebody waits for it. */
function inFrames<T>(making: Making<T>, wanted: () => boolean): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const some = () => {
      if (!wanted()) return resolve(undefined)
      try {
        const { done, value } = making.next()
        if (done) resolve(value)
        else requestAnimationFrame(some)
      } catch (failure) {
        reject(failure)
      }
    }
    requestAnimationFrame(some)
  })
}

/** Has the page draw what a canvas shows, the last it is told: in one go, or in pieces where that is seen soon enough. */
export class PageDrawing {
  /** Whether the picture there is to be takes frames, or fonts that are still to load. */
  readonly busy = shallowRef(false)
  /** Whether it is not there yet, also where it is made in one go. */
  readonly toCome = shallowRef(false)
  /** What is drawn now, and what is after it. */
  private now?: { inPieces: boolean }
  private next?: Parameters<typeof pageDraws>

  /** `ended`: nothing more is drawn, as all is or as it cannot be. */
  constructor(
    private readonly show: (picture: LiveView, inPieces: boolean) => void,
    private readonly ended: () => void,
  ) {}

  /** What comes while another is drawn in pieces waits for that: with a key held down each would be let go of for the one after it, and none ever seen. */
  async draw(of: Parameters<typeof pageDraws>, inPieces: boolean): Promise<void> {
    this.next = of
    if (inPieces && this.now?.inPieces) return
    const mine = (this.now = { inPieces })
    const wanted = () => this.now === mine
    this.toCome.value = true
    try {
      while (wanted() && this.next) {
        const seen = this.next
        this.next = undefined
        try {
          const drawn = pageDraws(...seen)
          this.busy.value = inPieces || drawn instanceof Promise
          const making = await drawn
          const picture = inPieces ? await inFrames(making, wanted) : wanted() ? whole(making) : undefined
          if (picture && wanted()) this.show(picture, inPieces)
        } catch (failure) {
          // One that is not wanted any more is nobody's trouble.
          if (wanted() && !this.next) throw failure
        }
      }
    } finally {
      if (wanted()) {
        this.stop()
        this.ended()
      }
    }
  }

  /** Nothing is to be drawn: somebody else does it. */
  stop(): void {
    this.now = this.next = undefined
    this.busy.value = this.toCome.value = false
  }
}
