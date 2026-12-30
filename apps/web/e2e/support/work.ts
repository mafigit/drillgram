import type { Page } from '@playwright/test'
import { CANVAS } from './canvas.ts'
import { hasOwnFrames } from './ownFrames.ts'

// What the page has the browser do, counted and not timed: a time depends on the machine and what else
// runs on it. The styles are what Chromium's own trace says, so for a journey in Chromium.

export interface Work {
  /** The elements whose style was worked out anew, over all times it was. */
  styled: number
  /**
   * The most of them in one go: a frame has one such go, but for what asks where something is halfway through it.
   * Known on the browser's own frames alone (`test.use({ ownFrames: true })`): of the clock's, several are drawn as one.
   */
  atOnce: number | undefined
  /** How often the page was painted anew. */
  painted: number
  /** How often a card on the canvas that is not selected was asked where it is. */
  measured: number
  /** How often something was taken out of the page. */
  removed: number
  /** The most cards that came in one go. */
  together: number
}

type Counted = Pick<Work, 'measured' | 'removed' | 'together'>
type Counting = Window & { counted?: Counted }

/** Counts from now on. */
const count = (page: Page) =>
  page.evaluate(({ surface, card, selected }) => {
    const own = window as Counting
    const before = own.counted
    const counted = { measured: 0, removed: 0, together: 0 }
    own.counted = counted
    if (before) return
    const { getBoundingClientRect } = Element.prototype
    Element.prototype.getBoundingClientRect = function () {
      if (this.matches(card) && !this.classList.contains(selected)) own.counted!.measured++
      return getBoundingClientRect.call(this)
    }
    // Told once after each piece of work.
    new MutationObserver((changes) => {
      own.counted!.removed += changes.filter(({ removedNodes }) => [...removedNodes].some((gone) => gone instanceof Element)).length
      const came = changes.flatMap(({ addedNodes }) => [...addedNodes]).filter((one) => one instanceof Element)
      own.counted!.together = Math.max(own.counted!.together, came.reduce((all, one) => all + (one.matches(card) ? 1 : 0) + one.querySelectorAll(card).length, 0))
    }).observe(document.querySelector(surface)!.parentElement!, { subtree: true, childList: true })
  }, CANVAS)

/** So many frames go by. */
export const frames = (page: Page, count: number) =>
  page.evaluate((count) => new Promise<void>((done) => {
    const next = (left: number) => (left === 0 ? done() : requestAnimationFrame(() => next(left - 1)))
    next(count)
  }), count)

/** What `act` has the browser do, until `done`; and with it the frames that `done` waits for. */
export async function workOf(page: Page, act: () => Promise<unknown>, done: () => Promise<unknown> = () => frames(page, 5)): Promise<Work> {
  const browser = page.context().browser()!
  await count(page)
  await browser.startTracing(page, { categories: ['devtools.timeline'] })
  let trace: Buffer
  try {
    await act()
    await done()
  } finally {
    trace = await browser.stopTracing()
  }
  const { traceEvents } = JSON.parse(trace.toString()) as { traceEvents: { name: string; args?: { elementCount?: number } }[] }
  const of = (name: string) => traceEvents.filter((event) => event.name === name)
  const styled = of('UpdateLayoutTree').map(({ args }) => args?.elementCount ?? 0)
  return { ...(await page.evaluate(() => (window as Counting).counted!)), styled: styled.reduce((all, one) => all + one, 0), atOnce: (await page.evaluate(hasOwnFrames)) ? Math.max(0, ...styled) : undefined, painted: of('Paint').length }
}
