import type { Page, Route } from '@playwright/test'

/** What the app says of a part of it that did not come (src/lib/partArriving.ts). */
export const NOT_LOADED = 'A part of Drillgram did not load. Check the connection, then try again.'
/** What the browser notes when a file does not come. */
export const onPurpose = (text: string) => text.startsWith('Failed to load resource') || /module script failed|due to access control checks/i.test(text)

/** A part of the app, by its file, is on its way until it is told to fail, and comes for who asks after `asItIs`. */
export async function partWaits(page: Page, file: RegExp) {
  let asked = 0
  let fail: () => void = () => {}
  const failed = new Promise<void>((resolve) => (fail = resolve))
  let answer: ((route: Route) => Promise<void>) | undefined = (route) => failed.then(() => route.abort('internetdisconnected'))
  await page.route(file, async (route) => {
    asked++
    await (answer ? answer(route) : route.fallback())
  })
  return { asked: () => asked, fail, asItIs: () => (answer = undefined) }
}
