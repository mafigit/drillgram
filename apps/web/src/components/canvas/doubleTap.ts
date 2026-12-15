// A finger's double-click (J8): WebKit sends no dblclick for two taps, so a card counts them
// itself. Two taps are one double tap when the second comes soon after the first and near it,
// and is the next click on the page: a press between them (the card's "More actions", an entry
// of its menu, a form's button) ends the pair however quick it was (J113 on a fast tablet).

/** A tap on a card: when and where, and which click of the page it was. */
export interface Tap {
  at: number
  x: number
  y: number
  click: number
  /**
   * When the page was free again after the tap, done with what it set off (J8): on a slow tablet
   * that is long after the tap, and a second tap is only sent, or stamped, once the page is free.
   */
  answered?: number
}

export const DOUBLE_TAP_MS = 500
export const DOUBLE_TAP_PX = 24

/** Whether `now` is the second tap of a double tap: the half second counts from when the page answered `before`. */
export function isDoubleTap(before: Tap | undefined, now: Tap): boolean {
  if (!before || now.click !== before.click + 1) return false
  return now.at - Math.max(before.at, before.answered ?? before.at) <= DOUBLE_TAP_MS && Math.hypot(now.x - before.x, now.y - before.y) <= DOUBLE_TAP_PX
}

const counters = new WeakMap<EventTarget, () => number>()

/**
 * Counts the clicks on `page`, as they go down to their target: one a button stops on its way up
 * is counted too. One count for a page however often it is asked for.
 */
export function clickCounter(page: EventTarget = document): () => number {
  const known = counters.get(page)
  if (known) return known
  let clicks = 0
  page.addEventListener('click', () => clicks++, { capture: true, passive: true })
  const count = () => clicks
  counters.set(page, count)
  return count
}
