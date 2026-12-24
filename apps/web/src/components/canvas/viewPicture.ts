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
import { MOST } from './cardMotion'
import { PagePicture, same } from './livePicture'
import type { Drawn, LivePicture } from './livePicture'
import { A_FRAME } from './painter'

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

/** What became of the pieces there were, for them to be `now`: all of a picture the core keeps, as `news` said of it. */
interface Compared {
  news: PictureChanged
  now: readonly Piece[]
  changes: Changes
}

/** What became of the pieces first, then what became of them since, as one: which are gone and which are other ones. */
function both(first: PictureChanged, then: PictureChanged): PictureChanged {
  const [put, gone] = [new Set(then.put.map(({ id }) => id)), new Set(then.gone.map(({ id }) => id))]
  return { ...then, gone: [...first.gone.filter(({ id }) => !put.has(id)), ...then.gone], put: [...first.put.filter(({ id }) => !put.has(id) && !gone.has(id)), ...then.put] }
}

export class ViewPicture implements LivePicture {
  readonly edition = shallowRef<object>()
  private readonly page = new PagePicture()
  private kept?: CoreKept
  /** All pieces as they are drawn near, but for what `owed` says of them. */
  private told: readonly Piece[] = []
  /** What `keep` said became of `told`: the pieces are asked for once somebody wants them all, which is much for one go with the painting. `several`: said at more than one time. */
  private owed?: { changes: PictureChanged; several: boolean }
  /** What the core said became of them since `keep` was asked. */
  private news?: PictureChanged
  /** That may be seen some frames later. */
  private late = false
  /** What became of the pieces nobody said in one go: it is found out by comparing them all. */
  private compare = false
  /** They were, before the core's picture is seen for the first time (`ready`): said of what is `told`, and gone with that. */
  private compared?: Compared
  /** What the canvas has put in sight, and which lines are lit, whoever draws. */
  private sight?: Sight
  private lit = UNLIT

  /** The page drew it; `mayWait`: it is to be seen in pieces, some frames later. */
  show(picture: Picture, mayWait = false): void {
    this.late = mayWait
    this.compare ||= this.kept !== undefined
    this.kept = this.news = this.owed = undefined
    this.page.show(picture)
    this.edition.value = {}
  }

  /**
   * The core has a picture that takes this one's place, and said this of it: all of it is asked for and compared
   * with what is shown, which is much for one go with the rest. `keptBy` goes by it, unless there is another by then.
   */
  ready(core: CanvasCore, news: PictureChanged): void {
    const now = core.pictures.pieces(news.handle, {}, 1).pieces as Piece[]
    this.compared = { news, now, changes: changesOf(this.told, now, same) }
  }

  /** The core keeps it, and said this of what became of it; `mayWait`: a frame more or less, or several, is nothing to who sees it. */
  keptBy(core: CanvasCore, news: PictureChanged, mayWait = false): void {
    if (this.kept?.handle !== news.handle || this.kept.core !== core) {
      const measure = this.kept?.core === core ? this.kept.measure : pageMeasure(core)
      this.kept = { core, handle: news.handle, measure }
      // Of a new one it says that all is new. It knows of no line that is lit; near there is nothing to draw for it.
      ;[this.compare, this.news] = [true, undefined]
      core.pictures.light(news.handle, this.lit, 1, measure)
    }
    this.late = mayWait && (this.news === undefined || this.late)
    this.news = this.news ? both(this.news, news) : news
    this.edition.value = {}
  }

  get mayWait(): boolean {
    return this.late && (!this.compare || this.found !== undefined)
  }

  /** More cards than glide to where they are (cardMotion.ts), which are there from the start; or lines alone, more than are painted in a frame. */
  get much(): boolean {
    // Of what the page drew nobody says what became of it before all of it is compared.
    if (!this.kept) return this.late
    const { put } = (this.compare ? this.found?.changes : this.news) ?? { put: [] }
    const cards = put.filter(({ id }) => id.startsWith('card:')).length
    return cards > MOST || (cards === 0 && put.length > A_FRAME)
  }

  /** Everything there is, from back to front, as it is drawn near: a piece nothing became of is the object it was. */
  get things(): readonly Piece[] {
    const { owed, news, kept, told: before } = this
    if (!owed || !kept) return this.told
    this.owed = undefined
    const of = (which: { ids?: readonly string[] }) => kept.core.pictures.pieces(kept.handle, which, 1).pieces as Piece[]
    // The core has them as they are by now, which `keep` may not have told of yet.
    const { gone, put } = news ? both(owed.changes, news) : owed.changes
    // Of many at once all are asked for: to put them in one by one would take longer.
    if (owed.several || news || put.length > before.length / 8) this.now(of({}), { gone, put })
    else if (gone.length > 0 || put.length > 0) this.told = changed(before, { gone, put }, new Map((put.length > 0 ? of({ ids: put.map(({ id }) => id) }) : []).map((piece) => [piece.id, piece])))
    return this.told
  }

  keep(): Changes & { arrowheads: readonly Arrowhead[] } {
    const { kept, news, owed, found } = this
    if (!kept) {
      const { arrowheads, ...changes } = this.page.keep()
      return { ...this.now(this.page.things, this.compare ? undefined : changes), arrowheads }
    }
    this.news = undefined
    if (!news) return { gone: [], put: [], arrowheads: [] }
    const arrowheads = news.arrowheads as Arrowhead[]
    if (this.compare) {
      this.owed = undefined
      if (found) return { ...this.now(found.now, found.changes), arrowheads }
      return { ...this.now(kept.core.pictures.pieces(kept.handle, {}, 1).pieces as Piece[]), arrowheads }
    }
    this.owed = owed ? { changes: both(owed.changes, news), several: true } : { changes: news, several: false }
    return { gone: news.gone, put: news.put, arrowheads }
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

  /** What `ready` found out, where it is of the picture the core has by now. */
  private get found(): Compared | undefined {
    return this.compared?.news === this.news ? this.compared : undefined
  }

  /** All pieces as they are now, and what became of them: found out here where nobody said it. */
  private now(now: readonly Piece[], changes = changesOf(this.told, now, same)): Changes {
    this.compare = false
    this.compared = undefined
    const [was, put] = [new Map(this.told.map((piece) => [piece.id, piece])), new Set(changes.put.map(({ id }) => id))]
    this.told = now.map((piece) => (put.has(piece.id) ? piece : was.get(piece.id)!))
    return changes
  }
}
