import { onScopeDispose, shallowRef, watch } from 'vue'
import type { ShallowRef } from 'vue'

// What Vue Flow's canvas is given of a list in which much changed at once: an undo of "Arrange" on
// a thousand cards, a step back in the history. Drawn in one go it held the page for a second, and
// longer than its parts: Vue looks through all that waits to be drawn for each component it draws.
// So it is given in pieces, one with each frame, what is in sight first. Who works something out
// of the cards goes by the whole list, which is there from the start.

/** So many things are drawn in one piece; where no more changed, nothing waits. */
export const PIECE = 30

type Thing = { id: string }

/**
 * What of a list waits to be drawn: nothing, something, or where something in sight stands. `flush`: no more
 * than the page still draws in this same go. Who measures what is drawn waits for that too; to say of it that
 * the canvas is busy would be on and off within a frame, which a screen reader reads out (J25).
 */
export type Waits = 'nothing' | 'flush' | 'some' | 'places'

export interface InPieces<T extends Thing> {
  /** The list as it is to be drawn now: what waits is in it as it was. */
  drawn: Readonly<ShallowRef<T[]>>
  /** What waits, as it is to be. */
  waiting: () => ReadonlyMap<string, T>
  waits: Readonly<ShallowRef<Waits>>
  /** The canvas said this list itself, from what it draws: nothing new in it waits, nor do `these` any longer. */
  said: (list: T[], these: readonly string[]) => void
}

export interface PiecesOptions<T> {
  /** Whether a thing that changed is, or was, where the reader looks; those are drawn first. */
  inSight: (thing: T, was: T) => boolean
  /** Whether it stands elsewhere now: who takes a place beside what is drawn waits for those. */
  moved: (thing: T, was: T) => boolean
  /** Whether it answers a press: where a piece holds all that do, they do not wait. */
  pressed?: (thing: T, was: T) => boolean
}

export function useInPieces<T extends Thing>(list: () => T[], { inSight, moved, pressed = () => false }: PiecesOptions<T>): InPieces<T> {
  const drawn = shallowRef(list())
  const waits = shallowRef<Waits>('nothing')
  let waiting = new Map<string, T>()
  /** Those of them that stand elsewhere, in sight. */
  let moving = new Set<string>()
  let own: T[] | undefined
  let frame: number | undefined

  function done(id: string) {
    waiting.delete(id)
    moving.delete(id)
  }
  const say = () => (waits.value = moving.size > 0 ? 'places' : waiting.size > 0 ? 'some' : 'nothing')
  function draw(now: T[]) {
    const was = new Map(drawn.value.map((thing) => [thing.id, thing]))
    const next = waiting.size === 0 ? now : now.map((thing) => (waiting.has(thing.id) ? was.get(thing.id)! : thing))
    // Another list of the very same things is none: the canvas says what it is given back, and would be
    // given that once more, without end.
    if (next.length !== drawn.value.length || next.some((thing, at) => thing !== drawn.value[at])) drawn.value = next
  }
  function next() {
    frame = undefined
    for (const id of [...waiting.keys()].slice(0, PIECE)) done(id)
    draw(list())
    say()
    if (waiting.size > 0) frame = requestAnimationFrame(next)
  }
  watch(list, (now) => {
    if (now === drawn.value) return
    const was = new Map(drawn.value.map((thing) => [thing.id, thing]))
    // What is new or gone never waits: only what is there already, in another state.
    const changed = now.filter((thing) => was.has(thing.id) && was.get(thing.id) !== thing)
    // What waited goes on waiting, in its order; more that changed since joins it, unless it is little.
    const late = changed.filter(({ id }) => waiting.has(id))
    const fresh = now === own ? [] : changed.filter(({ id }) => !waiting.has(id))
    const [near, far]: [T[], T[]] = [[], []]
    if (fresh.length > PIECE) {
      const first = new Set(fresh.filter((thing) => pressed(thing, was.get(thing.id)!)))
      for (const thing of fresh) if (first.size > PIECE || !first.has(thing)) (inSight(thing, was.get(thing.id)!) ? near : far).push(thing)
    }
    const byId = new Map(late.map((thing) => [thing.id, thing]))
    const order = [...waiting.keys()].flatMap((id) => byId.get(id) ?? [])
    // The first piece comes with the next frame as well: the change itself has work enough.
    waiting = new Map([...near, ...order, ...far].map((thing) => [thing.id, thing]))
    // Of all that wait, those too that waited for how they look alone.
    moving = new Set([...waiting.values()].filter((thing) => moved(thing, was.get(thing.id)!) && inSight(thing, was.get(thing.id)!)).map(({ id }) => id))
    draw(now)
    say()
    if (waiting.size > 0) frame ??= requestAnimationFrame(next)
  })
  onScopeDispose(() => frame !== undefined && cancelAnimationFrame(frame))
  return {
    drawn,
    waiting: () => waiting,
    waits,
    said: (now, these) => {
      own = now
      for (const id of these) done(id)
      say()
    },
  }
}
