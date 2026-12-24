import { test, expect } from './fixtures.ts'

// J72 The app opens after an update: docs/journeys.md#j72-the-app-opens-after-an-update

/** What the browser notes when a file the page asked for is not there. */
const notFound = (text: string) => text.includes('404')

test('J72 A file of an earlier build is not found, a page of the app is', async ({ request }) => {
  const gone = await request.get('/assets/index-gone.js')
  expect(gone.status()).toBe(404)
  expect(gone.headers()['content-type'] ?? '').not.toContain('text/html')

  const page = await request.get('/w/some-workspace')
  expect(page.status()).toBe(200)
  expect(page.headers()['content-type']).toContain('text/html')
})

// A page being left has its loads stopped by the browser, and WebKit reports each as failed: that
// is no file gone with a deploy, and the page goes where it was going (J133 on CI: it loaded the
// editor anew instead, which stopped the navigation away from it).
test('J72 A page being left goes where it was going though a file of it fails to load', async ({ page, editor }) => {
  await editor.open()
  await page.route((url) => url.pathname === '/assets/stopped.css', (route) => route.abort())
  await page.route((url) => url.pathname === '/plain', async (route) => {
    await new Promise((done) => setTimeout(done, 400))
    await route.fulfill({ contentType: 'text/html', body: '<p>Plain</p>' })
  })
  // As it is left, a file the page asks for fails, as WebKit has it.
  await page.evaluate(() =>
    addEventListener('beforeunload', () => {
      const sheet = document.createElement('link')
      sheet.rel = 'stylesheet'
      sheet.href = '/assets/stopped.css'
      document.head.append(sheet)
    }),
  )
  await page.goto('/plain')
  await expect(page.getByText('Plain')).toBeVisible()
  await expect(page).toHaveURL(/\/plain$/)
})

// A mailto: link fires beforeunload too, and the page stays: a file of it that fails then is gone
// after all, and the page loads anew a moment later.
test('J72 A page that stays after it was about to be left loads anew when a file of it fails', async ({ page, editor }) => {
  await editor.open()
  await page.route((url) => url.pathname === '/assets/stopped.css', (route) => route.abort())
  const anew = page.waitForRequest((request) => request.isNavigationRequest() && request.frame() === page.mainFrame(), { timeout: 15_000 })
  // And says which file it was, as nothing on the page does.
  const said = page.waitForEvent('console', { predicate: (message) => message.type() === 'warning' && message.text().includes('loaded anew'), timeout: 15_000 })
  await page.evaluate(() => {
    dispatchEvent(new Event('beforeunload'))
    const sheet = document.createElement('link')
    sheet.rel = 'stylesheet'
    sheet.href = '/assets/stopped.css'
    document.head.append(sheet)
  })
  expect(new URL((await anew).url()).pathname).toBe(new URL(page.url()).pathname)
  expect((await said).text()).toMatch(/^The page is loaded anew, as a file of the app did not come: \S+\/assets\/stopped\.css$/)
})

// A page reloaded while a part of the app is on its way: WebKit fails that part, and what the app of
// that page says of it can come once the next page is there. `window` is the next page by then, so
// it is told of a file that is none of its own (J133 and J191 on CI). Here in a frame, whose page
// before can be asked to say it at that moment.
test('J72 A page does not load anew for a file that did not come to the page before it', async ({ page, editor }) => {
  await editor.open()
  const said: string[] = []
  page.on('console', (message) => said.push(message.text()))
  await page.evaluate(async () => {
    type Page = Window & typeof globalThis
    const frame = document.createElement('iframe')
    const there = (go: () => void) => new Promise((done) => ((frame.onload = done), go()))
    /** What the app's loader does on a part that did not come, as the page now in the frame does it. */
    const teller = () =>
      (frame.contentWindow as Page).eval(`(file) => {
        const event = new Event('vite:preloadError', { cancelable: true })
        event.payload = file
        window.dispatchEvent(event)
      }`) as (file: string) => void
    frame.src = location.href
    await there(() => document.body.append(frame))
    const before = teller()
    await there(() => frame.contentWindow!.location.reload())
    before('of the page before')
    teller()('of this page')
  })
  // The page's own is a file gone with a deploy, as ever.
  await expect.poll(() => said.filter((text) => text.includes('loaded anew'))).toEqual(['The page is loaded anew, as a file of the app did not come: of this page'])
})

test.describe('with the service worker', () => {
  // Service-worker inspection is reliable only in Chromium (spike #1).
  test.skip(({ browserName }) => browserName !== 'chromium', 'Service-worker tests run in Chromium only')
  // About the service worker: it runs here (blocked in the other journeys, playwright.config.ts).
  test.use({ serviceWorkers: 'allow' })

  test('J72 The app opens when the copy the browser keeps asks for files that are gone', async ({ page, editor, consoleErrors }) => {
    await editor.open()
    await expect(editor.title).toHaveText('Overview')
    await editor.waitForServiceWorker()
    await page.reload()
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)

    // The kept page is of an earlier build: every file it names has gone with a later deploy.
    const stale = await page.evaluate(async () => {
      for (const name of await caches.keys()) {
        const cache = await caches.open(name)
        for (const key of await cache.keys()) {
          if (new URL(key.url).pathname !== '/index.html') continue
          const kept = await cache.match(key)
          const html = (await kept!.text()).replaceAll('/assets/', '/assets/gone-')
          await cache.put(key, new Response(html, { headers: kept!.headers }))
          return true
        }
      }
      return false
    })
    expect(stale).toBe(true)

    await page.reload()
    await expect(editor.title).toHaveText('Overview')
    await expect(page.getByRole('heading', { name: 'Drillgram' })).toBeVisible()
    expect(consoleErrors.filter((text) => !notFound(text))).toEqual([])
  })

  test('J72 The app opens when a part it loads later is gone', async ({ page, context, editor, consoleErrors }) => {
    // While the first page is open, the part is not there: the deploy it was of was replaced.
    let pages = 0
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) pages++
    })
    await context.route(/\/assets\/WorkspacePage-[^/]+\.js$/, (route) =>
      pages === 1 ? route.fulfill({ status: 404, body: 'There is no such file.' }) : route.fallback(),
    )

    const said = page.waitForEvent('console', (message) => message.text().includes('loaded anew'))
    await editor.open()
    await expect(editor.title).toHaveText('Overview')
    expect(pages).toBe(2)
    expect((await said).text()).toContain('/assets/WorkspacePage-')
    // The import that was refused on purpose, and nothing else.
    expect(consoleErrors.filter((text) => !notFound(text) && !text.startsWith('TypeError: Failed to fetch dynamically imported module'))).toEqual([])
  })

  test('J72 The app opens when a part it loads later is gone while the browser still fills its copy', async ({ page, context, editor, consoleErrors }) => {
    // The first visit: the browser fills its copy of the app (the service worker installs) while
    // the part is not there. One file of that copy comes only once the app has loaded anew: the
    // copy is still being filled when the app loads anew, as it is when the copy is large.
    let pages = 0
    let loadedAnew: () => void = () => {}
    const anew = new Promise<void>((resolve) => (loadedAnew = resolve))
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame() && ++pages === 2) loadedAnew()
    })
    await context.route(/\/assets\/tidy_layout-[^/]+\.wasm(\?.*)?$/, async (route) => {
      if (pages === 1) await anew
      await route.fallback()
    })
    await context.route(/\/assets\/WorkspacePage-[^/]+\.js$/, (route) =>
      pages === 1 ? route.fulfill({ status: 404, body: 'There is no such file.' }) : route.fallback(),
    )

    await editor.open()
    await expect(editor.title).toHaveText('Overview')
    expect(pages).toBe(2)
    expect(consoleErrors.filter((text) => !notFound(text) && !text.startsWith('TypeError: Failed to fetch dynamically imported module'))).toEqual([])
  })
})
