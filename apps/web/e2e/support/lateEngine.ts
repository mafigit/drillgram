import type { Page } from '@playwright/test'

/** The layout engine's own file (packages/layout). */
export const ENGINE = /\/assets\/tidy_layout-[^/]+\.wasm$/
/** The longest the app waits for it, in ms (`WAITED_FOR` in useLayoutEngine.ts). */
export const ENGINE_WAITED_FOR = 5_000

/**
 * On the page to be opened the layout engine's file comes only once it is let go: the lines run
 * straight until then. On a machine at work the app's own patience ran out before a journey's steps up to
 * there were done: here the engine is late, not too late, however long they take.
 */
export async function holdEngine(page: Page): Promise<() => void> {
  let letGo = () => {}
  const held = new Promise<void>((resolve) => (letGo = resolve))
  await page.route(ENGINE, async (route) => {
    await held
    await route.continue()
  })
  await page.addInitScript((most) => {
    const real = window.setTimeout
    window.setTimeout = ((run: TimerHandler, after?: number, ...given: unknown[]) => (after === most ? 0 : real(run, after, ...given))) as typeof window.setTimeout
  }, ENGINE_WAITED_FOR)
  return letGo
}

/**
 * On the page to be opened the frames that were asked for come at every turn between the engine being
 * there and the page being drawn anew with it. Playwright's clock did that by chance in WebKit: a frame
 * found the lines laid, and still drawn straight.
 */
export async function framesAsEngineComes(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const [ask, cancel] = [window.requestAnimationFrame, window.cancelAnimationFrame]
    const asked = new Map<number, FrameRequestCallback>()
    window.requestAnimationFrame = (draw) => {
      const id = ask((now) => {
        asked.delete(id)
        draw(now)
      })
      asked.set(id, draw)
      return id
    }
    window.cancelAnimationFrame = (id) => {
      asked.delete(id)
      cancel(id)
    }
    const frame = () => {
      const now = [...asked]
      asked.clear()
      for (const [id, draw] of now) {
        cancel(id)
        draw(performance.now())
      }
    }
    /** More turns than there are from the engine being compiled to the page being drawn. */
    const TURNS = 20
    const { instantiate } = WebAssembly
    WebAssembly.instantiate = (async (...given: Parameters<typeof instantiate>) => {
      const made = await instantiate.apply(WebAssembly, given)
      void (async () => {
        for (let turn = 0; turn < TURNS; turn++) {
          await undefined
          frame()
        }
      })()
      return made
    }) as typeof instantiate
  })
}
