import type { Page } from '@playwright/test'

/**
 * On the page to be opened, the layout engine works on every Arrange without an end, as it does on
 * a large diagram for minutes: its worker is given no request, until `answers`. Counted: the
 * requests made (`asked`) and the workers ended with one (`ended`).
 */
export async function holdArrange(page: Page): Promise<{ asked: () => Promise<number>; ended: () => Promise<number>; answers: () => Promise<void> }> {
  type Held = { heldArrange: { asked: number; ended: number; answers: boolean } }
  await page.addInitScript(() => {
    const held = { asked: 0, ended: 0, answers: false }
    Object.assign(window as unknown as Held, { heldArrange: held })
    const working = new WeakSet<Worker>()
    const { postMessage: post, terminate } = Worker.prototype
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      if ((message as { request?: { cards?: unknown } } | undefined)?.request?.cards) {
        held.asked++
        working.add(this)
        if (!held.answers) return
      }
      ;(post as (...args: unknown[]) => void).call(this, message, ...rest)
    }
    Worker.prototype.terminate = function (this: Worker) {
      if (working.delete(this)) held.ended++
      terminate.call(this)
    }
  })
  const read = (what: 'asked' | 'ended') => page.evaluate((key) => (window as unknown as Held).heldArrange[key], what)
  return {
    asked: () => read('asked'),
    ended: () => read('ended'),
    answers: () => page.evaluate(() => void ((window as unknown as Held).heldArrange.answers = true)),
  }
}
