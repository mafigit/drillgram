import type { Box } from './geometry'

// The bar over a selected card (barPlace.ts) is placed clear of all that stands around it: at 1,000
// cards, far out, that asked 500 of them where they are and took most of a frame. So it is not placed
// anew with each step of a drag, a pan or a zoom: it goes along with its card, as far from it as it
// was, and is placed once that has come to rest. Nor does it come while a hand is on the canvas: the
// frame a hand draws around several cards has a single one in it for a moment.

/** So many frames alike are a rest: a tenth of a second. */
export const RESTS_FOR = 6
/** While all rests it is looked after once in so many frames: labels come late, panels open. Not for what comes to be pressed (`others`): a double click there had its second press on the bar. */
export const LOOKS_EACH = 15

export interface Followed {
  /** Where the card is on the screen. */
  at: Box
  /** What else it is placed by that costs nothing to ask: its own size, the canvas's, how often other things came to stand there. */
  others: string
  /** It has a place already. */
  placed: boolean
  /** A hand is on the canvas. */
  held: boolean
}

/** `look`: whether it is to be placed anew; `shift`: it goes as far as its card went. */
export function follower(): (now: Followed) => 'look' | 'shift' | 'wait' {
  let last: Followed | undefined
  let [moved, still] = [false, 0]
  return (now) => {
    // It has never been anywhere: it comes as the hand lets go.
    if (now.held && !now.placed) return 'wait'
    const before = last
    last = now
    still++
    const here = before && (['x', 'y', 'width', 'height'] as const).every((side) => before.at[side] === now.at[side])
    if (before && !here) {
      ;[moved, still] = [true, 0]
      return now.placed ? 'shift' : 'wait'
    }
    if (moved && now.placed && (now.held || still < RESTS_FOR)) return 'wait'
    const look = !before || moved || !now.placed || before.others !== now.others || still >= LOOKS_EACH
    if (!look) return 'wait'
    ;[moved, still] = [false, 0]
    return 'look'
  }
}

/** So long nothing moves until the bar is no longer looked after, in ms: longer than a card that glides to its place waits for its turn (cardMotion.ts). */
export const SLEEPS_AFTER = 500

/** What a frame found: something had moved, or all was as before; `looking`: it did not look at all there is. */
export type Found = 'moved' | 'looking' | 'still'

/**
 * Whether the bar needs no frame any more until something wakes it. Only at a look that found all as it was:
 * what comes from then on wakes it, what came since an earlier look would not be seen.
 */
export function sleeper(): { wake: () => void; after: (found: Found, at: number) => boolean } {
  let since: number | undefined
  return {
    wake: () => (since = undefined),
    after(found, at) {
      if (found === 'moved') since = at
      since ??= at
      return found === 'still' && at - since >= SLEEPS_AFTER
    },
  }
}
