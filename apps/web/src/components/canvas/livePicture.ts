import type { Workspace } from '@drillgram/model'
import { shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import { facesReady, measureNow, measurer } from '../../export/measurer'
import { changesOf, piecesIn } from '../../scene/changes'
import type { Changes } from '../../scene/changes'
import type { Arrowhead, Measure } from '../../scene/display'
import { holdsAt, levelAt, pieceAt } from '../../scene/levels'
import type { Holds, Level } from '../../scene/levels'
import { pictureOfView } from '../../scene/picture'
import type { Box, Picture, Piece } from '../../scene/picture'
import type { SceneInput } from '../../scene/scene'

// The picture of a view as the canvas paints it (painter.ts, #105): somebody keeps it, says what
// became of it since it was last asked, and gives the pieces of a part of the view. That is what
// `core.pictures` does (`keep` and `pieces`, packages/core js/pictures.ts); until the core takes it
// over, the page keeps the picture itself here (`PagePicture`), by the functions the core is held to
// (scene/changes.ts, scene/levels.ts).

export interface LivePicture {
  /** Another one each time the picture may have changed: when to ask `keep` again. */
  readonly edition: Readonly<ShallowRef<unknown>>
  /** Which pieces are gone and which are to be painted anew since this was last asked: the first time, all. */
  keep(): Changes & { arrowheads: readonly Arrowhead[] }
  /**
   * The pieces that paint in this part of the view, from back to front, as they are drawn at this
   * zoom: of the picture `keep` told of last. `holds`: the zooms they are drawn so for.
   */
  pieces(area: Box, zoom: number): Drawn
  /** All of them, from back to front, as they are drawn near. */
  readonly things: readonly Piece[]
  /** These, of whatever part of the view, as they are drawn at this zoom. */
  only(ids: readonly string[], zoom: number): readonly Piece[]
}

export interface Drawn {
  level: Level
  holds: Holds
  pieces: readonly Piece[]
}

/** Whether two plain values say the same: told at the first thing that differs. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  const [one, two] = [Object.entries(a), b as Record<string, unknown>]
  return one.length === Object.keys(b).length && one.every(([key, value]) => key in two && same(value, two[key]))
}

/** The picture the page made last, kept for its canvas. */
export class PagePicture implements LivePicture {
  readonly edition = shallowRef<Picture>()
  private told: Picture = { title: '', credits: [], arrowheads: [], pieces: [] }

  show(picture: Picture): void {
    this.edition.value = picture
  }

  keep(): Changes & { arrowheads: readonly Arrowhead[] } {
    const now = this.edition.value ?? this.told
    const changes = changesOf(this.told.pieces, now.pieces, same)
    this.told = now
    return { ...changes, arrowheads: now.arrowheads }
  }

  pieces(area: Box, zoom: number): Drawn {
    const level = levelAt(zoom)
    return { level, holds: holdsAt(zoom), pieces: piecesIn(this.told, area).map((piece) => pieceAt(piece, level)) }
  }

  get things(): readonly Piece[] {
    return this.told.pieces
  }

  only(ids: readonly string[], zoom: number): readonly Piece[] {
    const [level, wanted] = [levelAt(zoom), new Set(ids)]
    return this.told.pieces.filter(({ id }) => wanted.has(id)).map((piece) => pieceAt(piece, level))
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

/** The picture of a view as this page makes it, `icon` giving the URL of an icon's: at once where the page's fonts are loaded, else once they are, or in what there is where they do not come. */
export function pageDraws(ws: Workspace, viewId: string, input: SceneInput, icon: (name: string) => string | undefined): Picture | Promise<Picture> {
  const drawn = (measure: Measure) => pictureOfView(ws, viewId, input, { measure, icons: new Pictured(icon) })
  const texts = JSON.stringify(ws)
  return facesReady(texts) ? drawn(measureNow()) : measurer(texts).catch(measureNow).then(drawn)
}
