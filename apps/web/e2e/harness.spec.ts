import { test, expect, FIXED_TIME } from './fixtures.ts'

// The deterministic defaults every journey relies on (docs/agents/testing.md).
test.describe('Harness', () => {
  test('the clock starts at the fixed time and runs', async ({ page, editor }) => {
    await editor.open()

    const now = () => page.evaluate(() => Date.now())
    const first = await now()
    expect(first).toBeGreaterThanOrEqual(FIXED_TIME.getTime())
    expect(first).toBeLessThan(FIXED_TIME.getTime() + 60_000)
    await expect.poll(now).toBeGreaterThan(first)
  })

  test.describe('with the frames of the browser', () => {
    test.use({ ownFrames: true })

    test('the clock is the page\'s still in all but when a frame comes', async ({ page, editor }) => {
      await editor.open()
      const now = () => page.evaluate(() => Date.now())
      const first = await now()
      expect(first).toBeGreaterThanOrEqual(FIXED_TIME.getTime())
      expect(first).toBeLessThan(FIXED_TIME.getTime() + 60_000)

      await page.clock.pauseAt(first + 60_000)
      const rung = () => page.evaluate(() => (window as Window & { rung?: boolean }).rung)
      await page.evaluate(() => setTimeout(() => Object.assign(window, { rung: true }), 5000))
      // A frame comes while the clock stands, and is told the clock's time.
      expect(await page.evaluate(() => new Promise((done) => requestAnimationFrame((at) => done(at === performance.now()))))).toBe(true)
      expect(await now()).toBe(first + 60_000)
      expect(await rung()).toBeUndefined()
      await page.clock.runFor(5000)
      expect(await rung()).toBe(true)
    })
  })

  test('network outside localhost is blocked', async ({ page, editor }) => {
    await editor.open()

    const external = await page.evaluate(() =>
      fetch('https://example.com/').then(
        () => 'loaded',
        () => 'blocked',
      ),
    )
    const local = await page.evaluate(() => fetch('/').then((response) => response.status))

    expect(external).toBe('blocked')
    expect(local).toBe(200)
  })

  // WebKit refuses a read that a page starts while it is being left, and reports it as an error
  // of the page, whatever the app does with the failure (J133 on CI): it is none. A read refused
  // while the page stays is one.
  test('a read refused as the page is left is no error of it, one refused while it stays is', async ({ page, consoleErrors, browserName }) => {
    // A page of the origin without the app: the router keeps its place in the history as the
    // page is left, which WebKit at times takes for a navigation that stops the slow one here.
    await page.route((url) => url.pathname === '/plain', (route) => route.fulfill({ contentType: 'text/html', body: '<p>Plain</p>' }))
    await page.goto('/plain')
    const refused: string[] = []
    page.on('pageerror', (error) => refused.push(error.message))
    // Leaving takes a moment, and a read starts in it.
    await page.route((url) => url.pathname === '/slowly', async (route) => {
      await new Promise((done) => setTimeout(done, 400))
      await route.continue({ url: route.request().url().replace('/slowly', '/') })
    })
    await page.evaluate(() =>
      addEventListener('beforeunload', () =>
        setTimeout(() => {
          void fetch('/api/workspaces').catch(() => {})
          // The file of a worker as well: the one of the hints, started as the page was left (J191 on CI).
          new Worker('/assets/hints.worker.js', { type: 'module' })
        }, 50),
      ),
    )
    await page.goto('/slowly')
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
    if (browserName === 'webkit') expect(refused.length).toBeGreaterThan(1)
    expect(consoleErrors).toEqual([])

    // Another origin answers no read of this one: refused while the page stays.
    const other = new URL(page.url())
    other.hostname = other.hostname === 'localhost' ? '127.0.0.1' : 'localhost'
    await page.evaluate((address) => fetch(address).catch(() => {}), new URL('/api/workspaces', other).href)
    await expect.poll(() => consoleErrors.length).toBeGreaterThan(0)
    const before = consoleErrors.length
    await page.evaluate((address) => import(address).catch(() => {}), new URL('/api/workspaces', other).href)
    await expect.poll(() => consoleErrors.length).toBeGreaterThan(before)
  })

  // A part of the app is still on its way as the page is left: WebKit fails its import, and Vue reports
  // that on the console (the minimap: J192 and J80 on CI, the viewer loaded again).
  test('a part of the app cut off as the page is left is no error of it, one that does not come while it stays is', async ({ page, consoleErrors, browserName }) => {
    const said: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') said.push(message.text())
    })
    let asked = () => {}
    const underWay = new Promise<void>((done) => (asked = done))
    await page.route((url) => url.pathname === '/plain', (route) => route.fulfill({ contentType: 'text/html', body: '<p>Plain</p><script src="/fetches-a-part.js"></script>' }))
    await page.route((url) => url.pathname === '/fetches-a-part.js', (route) => route.fulfill({ contentType: 'text/javascript', body: "import('/assets/part.js').catch((error) => console.error(error))" }))
    // It never comes: only the leaving ends its read.
    await page.route((url) => url.pathname === '/assets/part.js', () => asked())
    // WebKit holds the page's `load` until the part is there.
    await page.goto('/plain', { waitUntil: 'commit' })
    await underWay
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
    if (browserName === 'webkit') expect(said).toEqual([expect.stringContaining('Importing a module script failed')])
    expect(consoleErrors).toEqual([])

    await page.route((url) => url.pathname === '/assets/part.js', (route) => route.abort('failed'))
    await page.goto('/plain')
    await expect.poll(() => consoleErrors.length).toBeGreaterThan(0)
  })

  // A dialog the app fetches ahead of time (AgentConnectionDialog.vue) is cut off as the page is left:
  // WebKit then says that its style sheet did not load, and the app's loader reports that (J191).
  test('a style sheet cut off as the page is left is no error of it, one that fails while it stays is', async ({ page, consoleErrors }) => {
    await page.route((url) => url.pathname === '/plain', (route) => route.fulfill({ contentType: 'text/html', body: '<p>Plain</p>' }))
    const failed = (address: string) => `Unable to preload CSS for ${address}`
    await page.goto('/plain')
    const here = failed(new URL('/assets/Dialog.css', page.url()).href)
    const others = failed('https://example.com/Dialog.css')
    await page.evaluate((words) => addEventListener('beforeunload', () => words.forEach((said) => console.error(new Error(said)))), [here, others])
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
    expect(consoleErrors).toEqual([expect.stringContaining(others)])

    await page.evaluate((said) => console.error(new Error(said)), here)
    await expect.poll(() => consoleErrors.length).toBe(2)
  })

  // The room of the workspace (J134) is entered as the page opens: a page left again at once cuts its
  // connection off, and WebKit says so on the console (J191 on CI).
  test('a connection cut off as the page is left is no error of it, one that fails while it stays is', async ({ page, consoleErrors }) => {
    await page.route((url) => url.pathname === '/plain', (route) => route.fulfill({ contentType: 'text/html', body: '<p>Plain</p>' }))
    const failed = (address: string) => `WebSocket connection to '${address}' failed: WebSocket is closed before the connection is established.`
    await page.goto('/plain')
    const here = failed(new URL('/api/workspaces/one/live', page.url()).href.replace(/^http/, 'ws'))
    const others = failed('wss://example.com/live')
    await page.evaluate((words) => addEventListener('beforeunload', () => words.forEach((said) => console.error(said))), [here, others])
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
    expect(consoleErrors).toEqual([others])

    await page.evaluate((said) => console.error(said), here)
    await expect.poll(() => consoleErrors).toEqual([others, here])
  })

  test('animations and transitions are off', async ({ page, editor }) => {
    await editor.open()

    const style = await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.transition = 'opacity 2s'
      probe.style.animation = 'spin 2s infinite'
      document.body.append(probe)
      const { transitionDuration, animationName } = getComputedStyle(probe)
      return { transitionDuration, animationName }
    })

    expect(style).toEqual({ transitionDuration: '0s', animationName: 'none' })
  })

  // Signed in, each test as a user of its own: the session cookie is the only thing a browser
  // starts with. The first run leaves something behind; the second must not find it.
  for (const run of [1, 2]) {
    test(`browser storage starts without what another test left (${run})`, async ({ page, editor }) => {
      await editor.open()

      expect(await page.evaluate(() => localStorage.getItem('leak'))).toBeNull()
      expect(await page.evaluate(() => sessionStorage.length)).toBe(0)
      expect((await page.context().cookies()).map((cookie) => cookie.name)).toEqual(['drillgram_session'])

      await page.evaluate(() => localStorage.setItem('leak', 'yes'))
      await page.context().addCookies([{ name: 'leak', value: 'yes', url: page.url() }])
    })
  }

  test('every test starts as a user of its own, with an empty workspace', async ({ page, editor, account }) => {
    await editor.open()
    await page.getByRole('button', { name: 'Account' }).click()
    await expect(page.getByRole('menu')).toContainText(account.email)
    await expect(editor.canvas.getByRole('group')).toHaveCount(0)
  })
})
