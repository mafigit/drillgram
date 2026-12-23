import type { CanvasCore, ClientMeasure, PictureChanged } from '@drillgram/core'
import { shallowRef } from 'vue'
import { measureNow } from '../../export/measurer'
import { changed, changesOf } from '../../scene/changes'
import type { Changes } from '../../scene/changes'
import type { Arrowhead } from '../../scene/display'
import { UNLIT } from '../../scene/farPlaces'
import type { Lit, Sight } from '../../scene/farPlaces'
import type { Box, Picture, Piece } from '../../scene/picture'
import { MONO, SANS } from '../../scene/text'
import { PagePicture, same } from './livePicture'
import type { Drawn, LivePicture } from './livePicture'

// The picture of a view on the canvas of an editor (PaintedCanvas.vue, #119): the page draws it until
// the core for a canvas is there, and again if that one breaks; from then on the core keeps it, over a
// session that says which view is seen, and how. The canvas sees one picture all along: what the two
// draw alike is not painted anew, and what stands over it stays the same objects.

/** How the page measures what no font of the core draws: each role of a text in the page's own fonts. */
export function pageMeasure({ text }: Pick<CanvasCore, 'text'>): ClientMeasure {
  const fonts = new Map(text.roles().map(({ role, family, weight, size }) => [role, `${weight} ${size}px ${family === 'mono' ? MONO : SANS}`]))
  const measure = measureNow()
  return (runs) => runs.map(([role, run]) => measure(run, fonts.get(role)!))
}

/** A picture the core keeps, by its handle. */
interface CoreKept {
  core: CanvasCore
  handle: number
  measure: ClientMeasure
}

export class ViewPicture implements LivePicture {
  readonly edition = shallowRef<object>()
  private readonly page = new PagePicture()
  private kept?: CoreKept
  /** All pieces as they are drawn near, as `keep` told of them last. */
  private told: readonly Piece[] = []
  /** What the core said became of them since. */
  private news?: PictureChanged
  /** What became of the pieces nobody said in one go: it is found out by comparing them all. */
  private compare = false
  /** What the canvas has put in sight, and which lines are lit, whoever draws. */
  private sight?: Sight
  private lit = UNLIT

  /** The page drew it. */
  show(picture: Picture): void {
    this.compare ||= this.kept !== undefined
    this.kept = this.news = undefined
    this.page.show(picture)
    this.edition.value = {}
  }

  /** The core keeps it, and said this of what became of it. */
  keptBy(core: CanvasCore, news: PictureChanged): void {
    // Of a new one it says that all is new; and what it said before was not looked at yet.
    this.compare ||= this.kept?.handle !== news.handle || this.news !== undefined
    const another = this.kept?.handle !== news.handle || this.kept.core !== core
    if (another) {
      const measure = this.kept?.core === core ? this.kept.measure : pageMeasure(core)
      this.kept = { core, handle: news.handle, measure }
      // A new one knows of none; near there is nothing to draw for it.
      core.pictures.light(news.handle, this.lit, 1, measure)
    }
    this.news = news
    this.edition.value = {}
  }

  /** Everything there is, from back to front, as it is drawn near: a piece nothing became of is the object it was. */
  get things(): readonly Piece[] {
    return this.told
  }

  keep(): Changes & { arrowheads: readonly Arrowhead[] } {
    const { kept, news, told: before } = this
    if (!kept) {
      const { arrowheads, ...changes } = this.page.keep()
      return { ...this.now(this.page.things, this.compare ? undefined : changes), arrowheads }
    }
    this.news = undefined
    if (!news) return { gone: [], put: [], arrowheads: [] }
    const arrowheads = news.arrowheads as Arrowhead[]
    const of = (which: { ids?: readonly string[] }) => kept.core.pictures.pieces(kept.handle, which, 1).pieces as Piece[]
    // Of many at once all are asked for: to put them in one by one would take longer.
    if (this.compare || news.put.length > before.length / 8) return { ...this.now(of({})), arrowheads }
    const { gone, put } = news
    if (gone.length > 0 || put.length > 0) this.told = changed(before, { gone, put }, new Map((put.length > 0 ? of({ ids: put.map(({ id }) => id) }) : []).map((piece) => [piece.id, piece])))
    return { gone, put, arrowheads }
  }

  pieces(area: Box, zoom: number): Drawn {
    const { kept, sight } = this
    return kept ? (kept.core.pictures.pieces(kept.handle, { area, ...(sight && { sight }) }, zoom, kept.measure) as Drawn) : this.page.pieces(area, zoom)
  }

  rest(): { pieces: readonly Piece[]; more: boolean } {
    const { kept } = this
    return kept ? (kept.core.pictures.rest(kept.handle, kept.measure) as { pieces: Piece[]; more: boolean }) : this.page.rest()
  }

  see(sight: Sight): void {
    this.sight = sight
    this.page.see(sight)
  }

  light(lit: Lit, zoom: number): readonly Piece[] {
    const { kept } = this
    this.lit = lit
    // The page is told too: it draws again where the core breaks.
    if (!kept) return this.page.light(lit, zoom)
    this.page.light(lit, 1)
    return kept.core.pictures.light(kept.handle, lit, zoom, kept.measure) as Piece[]
  }

  /** These pieces, of whatever part of the view, from back to front, as they are drawn at this zoom. */
  only(ids: readonly string[], zoom: number): readonly Piece[] {
    const { kept } = this
    if (kept) return kept.core.pictures.pieces(kept.handle, { ids }, zoom, kept.measure).pieces as Piece[]
    return this.page.only(ids, zoom)
  }

  /** All pieces as they are now, and what became of them: found out here where nobody said it. */
  private now(now: readonly Piece[], changes = changesOf(this.told, now, same)): Changes {
    this.compare = false
    const [was, put] = [new Map(this.told.map((piece) => [piece.id, piece])), new Set(changes.put.map(({ id }) => id))]
    this.told = now.map((piece) => (put.has(piece.id) ? piece : was.get(piece.id)!))
    return changes
  }
}
