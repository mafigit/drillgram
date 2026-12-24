import type { Box, Picture, Piece } from './picture'

// What became of a live picture (#119): which pieces of it are gone, which are other ones or stand
// elsewhere in the order, so that a painter paints those anew and nothing else. The core keeps a
// picture and says the same of it (packages/core src/display/kept.rs).

/** A piece to be painted anew: new, another one than before, or over or under others than before. */
export interface Put {
  id: string
  /** The room it takes. */
  box: Box
  /** The room it took, where it was there before. */
  was?: Box
  /** The piece right under it now; none for the lowest. */
  after?: string
}

export interface Changes {
  /** The pieces that are no more, with the room they took. */
  gone: { id: string; was: Box }[]
  /** From back to front. */
  put: Put[]
}

/**
 * The longest run of places that are in order already: of the pieces kept, those that stay where
 * they are while the others are taken out and put in again. Of two as long, the one that ends lowest.
 */
export function inOrder(places: readonly number[]): Set<number> {
  // ends[k]: the index of the lowest place a run of k + 1 ends in; before[i]: the one before it in its run.
  const ends: number[] = []
  const before: number[] = []
  places.forEach((place, i) => {
    let [low, high] = [0, ends.length]
    while (low < high) {
      const middle = (low + high) >> 1
      if (places[ends[middle]!]! < place) low = middle + 1
      else high = middle
    }
    before[i] = low > 0 ? ends[low - 1]! : -1
    ends[low] = i
  })
  const kept = new Set<number>()
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before[i]!) kept.add(places[i]!)
  return kept
}

/** What to do to a picture painted as `before` for it to be `after`. */
export function changesOf(before: readonly Piece[], after: readonly Piece[], same: (a: Piece, b: Piece) => boolean): Changes {
  const was = new Map(before.map((piece, at) => [piece.id, { piece, at }]))
  const stays = inOrder(after.flatMap((piece) => (was.has(piece.id) ? [was.get(piece.id)!.at] : [])))
  const now = new Set(after.map((piece) => piece.id))
  return {
    gone: before.filter((piece) => !now.has(piece.id)).map(({ id, box }) => ({ id, was: box })),
    put: after.flatMap((piece, at) => {
      const old = was.get(piece.id)
      if (old && stays.has(old.at) && same(old.piece, piece)) return []
      return [{ id: piece.id, box: piece.box, ...(old && { was: old.piece.box }), ...(at > 0 && { after: after[at - 1]!.id }) }]
    }),
  }
}

/** A picture kept up by its changes: the pieces painted before, with what `put` names taken from `pieces`. */
export function changed(before: readonly Piece[], { gone, put }: Changes, pieces: ReadonlyMap<string, Piece>): Piece[] {
  const out = new Set([...gone.map((one) => one.id), ...put.map((one) => one.id)])
  const kept = before.filter((piece) => !out.has(piece.id))
  for (const { id, after } of put) kept.splice(after === undefined ? 0 : kept.findIndex((piece) => piece.id === after) + 1, 0, pieces.get(id)!)
  return kept
}

/** Whether a piece paints anything in this part of the view. */
export const reaches = (piece: Pick<Piece, 'box'>, area: Box): boolean =>
  piece.box.x < area.x + area.width && piece.box.x + piece.box.width > area.x && piece.box.y < area.y + area.height && piece.box.y + piece.box.height > area.y

/** How far a card's signs and a frame's name reach out of what they have near, px of the diagram: a badge under a long name on a low card. */
const FURTHER = 128
/** A part of the view with so much round it that a piece whose box lies near in none of it paints nothing in that part far out either, but for the label of a line. `wide`: how wide it is near, where it may be a port: its name grows to twice that at the most. */
export const farAround = ({ x, y, width, height }: Box, wide = 0): Box => {
  const more = FURTHER + wide
  return { x: x - more, y: y - more, width: width + 2 * more, height: height + 2 * more }
}

/** What of a picture is to be painted in a part of the view, a tile or what of it is seen. */
export const piecesIn = (picture: Picture, area: Box): Piece[] => picture.pieces.filter((piece) => reaches(piece, area))
