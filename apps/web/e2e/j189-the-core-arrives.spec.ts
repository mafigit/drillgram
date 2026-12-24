import type { BrowserContext, Page, Route } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { Home } from './pages/home.ts'
import { PAINTED } from './support/asked.ts'

// J189 The core arrives with the app: docs/journeys.md#j189-the-core-arrives-with-the-app
// The builds of the journeys await the core before a workspace opens (VITE_CORE_LOG, e2e/serve).
// Run against builds without it (`VITE_CORE_LOG=0`), there is nothing to see here.
test.skip(process.env.VITE_CORE_LOG === '0', 'The app is built without the core')
// The core does not load here, on purpose: the page says so on a card, the console says so too.
test.use({ coreLoads: false })

const CORE = /\/assets\/drillgram_small-[^/]+\.wasm(\?.*)?$/
/** What a page needs of the core to draw and edit a diagram by it (VITE_CORE_CANVAS): in every build with the canvas that paints. */
const CANVAS = /\/assets\/drillgram_canvas-[^/]+\.wasm(\?.*)?$/
const OPENING = 'Opening the workspace. Drillgram is still loading.'

/** What the browser notes when a file does not come, and what the build beside the model says of it. */
const onPurpose = (text: string) => text.startsWith('Failed to load resource') || text.startsWith('The core did not load')

/** Answers for the core's file as told, until told otherwise; without an answer the file comes. */
async function coreAnswers(context: BrowserContext, first: (route: Route) => Promise<void>) {
  let answer: ((route: Route) => Promise<void>) | undefined = first
  await context.route(CORE, (route) => (answer ? answer(route) : route.fallback()))
  return { asItIs: () => (answer = undefined) }
}
const opening = (page: Page) => page.getByRole('main').getByRole('status')

test('J189 A workspace that is opened while the app still loads says so, and opens when it is there', async ({ page, context, editor, consoleErrors }) => {
  let come: () => void = () => {}
  const there = new Promise<void>((resolve) => (come = resolve))
  await coreAnswers(context, async (route) => {
    await there
    await route.fallback()
  })
  await editor.open()
  await expect(opening(page)).toHaveText(OPENING)
  await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'true')
  // That it takes a while is no error.
  await expect(editor.errors).toHaveCount(0)

  come()
  await expect(editor.title).toHaveText('Overview')
  await editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J189 That a workspace opens is said at once, before the page of the editor has come', async ({ page, context, editor, consoleErrors }) => {
  // A slow line: neither the core nor the editor's page is there.
  const gates: { of: 'core' | 'page'; pass: () => void }[] = []
  const held = (of: 'core' | 'page') => (route: Route) => new Promise<void>((pass) => gates.push({ of, pass })).then(() => route.fallback()).catch(() => {})
  await coreAnswers(context, held('core'))
  await context.route(/\/assets\/WorkspacePage-[^/]+\.js$/, held('page'))
  const said = page.getByRole('status').filter({ hasText: OPENING })
  await page.goto('/')
  const link = new Home(page).recent.getByRole('link').first()
  const address = (await link.getAttribute('href'))!
  await link.click()
  await expect(said).toBeVisible()
  // By its address too, where no page was before.
  await page.goto(address)
  await expect(said).toBeVisible()
  const place = await said.boundingBox()

  // The page of the editor takes over in the same place; then the core comes.
  await expect.poll(() => gates.map((gate) => gate.of)).toEqual(['core', 'page', 'core', 'page'])
  for (const gate of gates) if (gate.of === 'page') gate.pass()
  await expect(page.getByRole('main')).toContainText(OPENING)
  await expect(said).toHaveCount(1)
  expect(await said.boundingBox()).toEqual(place)
  for (const gate of gates) gate.pass()
  await expect(editor.title).toHaveText('Overview')
  await expect(said).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

for (const { name, fails, says } of [
  { name: 'does not come', fails: (route: Route) => route.abort('internetdisconnected'), says: 'A part of Drillgram did not load. Check the connection, then try again.' },
  { name: 'comes broken', fails: (route: Route) => route.fulfill({ contentType: 'application/wasm', body: 'no core at all' }), says: 'A part of Drillgram arrived broken. Try again to fetch it anew.' },
])
  test(`J189 A core that ${name} is said on a card, and "Try again" opens the workspace`, async ({ page, context, editor, consoleErrors }) => {
    const core = await coreAnswers(context, fails)
    await editor.open()
    await expect(editor.errors).toContainText([says])
    // In the top right corner, under the bar, like every card.
    const card = (await editor.errors.boundingBox())!
    expect(page.viewportSize()!.width - (card.x + card.width)).toBeLessThan(40)
    expect(card.y).toBeLessThan(140)
    // Nothing is opened by other means, and nothing pretends to be on its way.
    await expect(page.getByRole('heading', { name: 'The workspace did not open' })).toBeVisible()
    await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false')
    await expect(editor.canvas).toHaveCount(0)

    // Still so: a card again. The press is seen at once.
    const busy = await editor.recordAttribute(page.getByRole('main'), 'aria-busy')
    await editor.errors.getByRole('button', { name: 'Try again' }).click()
    await expect.poll(busy).toEqual(['true', 'false'])
    await expect(editor.errors).toHaveCount(1)

    // The card closed, the page itself has the way on.
    await editor.errors.getByRole('button', { name: 'Close' }).click()
    await expect(editor.errors).toHaveCount(0)
    core.asItIs()
    await page.getByRole('main').getByRole('button', { name: 'Try again' }).click()
    await expect(editor.title).toHaveText('Overview')
    await expect(editor.errors).toHaveCount(0)
    expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
  })

test('J189 "Try again" on the card opens the workspace, with no page load', async ({ page, context, editor }) => {
  const core = await coreAnswers(context, (route) => route.abort())
  await editor.open()
  await expect(editor.errors).toHaveCount(1)
  let loaded = 0
  page.on('request', (request) => {
    if (request.isNavigationRequest()) loaded++
  })
  core.asItIs()
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  await expect(editor.title).toHaveText('Overview')
  await expect(editor.errors).toHaveCount(0)
  expect(loaded).toBe(0)
})

test('J189 A core that went with an update of the site: "Try again" loads the page anew', async ({ page, context, editor, consoleErrors }) => {
  const core = await coreAnswers(context, (route) => route.fulfill({ status: 404, body: 'There is no such file.' }))
  await editor.open()
  await expect(editor.errors).toContainText(['Drillgram was updated since this page was opened. Try again to load the page anew.'])
  const address = page.url()
  core.asItIs()
  const anew = page.waitForRequest((request) => request.isNavigationRequest() && request.frame() === page.mainFrame())
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  expect((await anew).url()).toBe(address)
  await expect(editor.title).toHaveText('Overview')
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J189 A browser that runs no WebAssembly is told so', async ({ page, context, editor }) => {
  // Switched off until the person allows it for this site.
  await context.addInitScript(() => {
    if (!sessionStorage.getItem('allowed')) Reflect.deleteProperty(globalThis, 'WebAssembly')
  })
  await editor.open()
  await expect(editor.errors).toContainText(['This browser does not run a part of Drillgram (WebAssembly)'])
  await page.evaluate(() => sessionStorage.setItem('allowed', 'yes'))
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  await expect(editor.title).toHaveText('Overview')
})

test('J189 Leaving the page while the core is on its way is no error', async ({ page, context, editor, consoleErrors }) => {
  // It never comes: the browser cuts it off as the page is left.
  await coreAnswers(context, () => new Promise(() => {}))
  await page.route((url) => url.pathname === '/plain', async (route) => {
    await new Promise((done) => setTimeout(done, 400))
    await route.fulfill({ contentType: 'text/html', body: '<p>Plain</p>' })
  })
  await editor.open()
  await expect(opening(page)).toHaveText(OPENING)
  const cards = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let seen = 0
        new MutationObserver(() => (seen = Math.max(seen, document.querySelectorAll('[role="alert"]').length))).observe(document.body, { childList: true, subtree: true })
        addEventListener('pagehide', () => resolve(seen))
      }),
  ).catch(() => 0)
  await page.goto('/plain')
  await expect(page.getByText('Plain')).toBeVisible()
  expect(await cards).toBe(0)
  expect(consoleErrors).toEqual([])
})

test('J189 Who goes elsewhere in the app while a workspace waits for the core is not in it, and hears nothing of it', async ({ page, context, editor, server }) => {
  let come: () => void = () => {}
  const there = new Promise<void>((resolve) => (come = resolve))
  const core = await coreAnswers(context, async (route) => {
    await there
    await route.abort()
  })
  // The room of the workspace (J134): who is in it is seen by the others.
  let rooms = 0
  page.on('websocket', (socket) => {
    if (socket.url().endsWith('/live')) rooms++
  })
  await editor.open()
  await expect(opening(page)).toHaveText(OPENING)
  const home = new Home(page)
  await page.goBack()
  await expect(home.recent).toBeVisible()
  await page.evaluate(() => {
    const seen = window as unknown as { cards: number }
    seen.cards = 0
    new MutationObserver(() => (seen.cards += document.querySelectorAll('[data-testid="error-card"]').length)).observe(document.body, { childList: true, subtree: true })
  })
  const failed = page.waitForEvent('requestfailed', (request) => CORE.test(request.url()))
  come()
  await failed

  // Needed again, it is asked for again: no card in between, and one visit is one person.
  core.asItIs()
  await home.recent.getByRole('link').first().click()
  await expect(editor.title).toHaveText('Overview')
  expect(await page.evaluate(() => (window as unknown as { cards: number }).cards)).toBe(0)
  await expect.poll(() => rooms).toBe(server ? 1 : 0)
})

test('J189 Who left before the core came is not in the workspace either', async ({ page, context, editor, server }) => {
  test.skip(!server, 'Without a server nobody sees who has a workspace open')
  let come: () => void = () => {}
  const there = new Promise<void>((resolve) => (come = resolve))
  await coreAnswers(context, async (route) => {
    await there
    await route.fallback()
  })
  const rooms: { closed: boolean }[] = []
  page.on('websocket', (socket) => {
    if (!socket.url().endsWith('/live')) return
    const room = { closed: false }
    rooms.push(room)
    socket.on('close', () => (room.closed = true))
  })
  await editor.open()
  await expect(opening(page)).toHaveText(OPENING)
  await page.goBack()
  const home = new Home(page)
  await expect(home.recent).toBeVisible()
  come()
  await home.recent.getByRole('link').first().click()
  await expect(editor.title).toHaveText('Overview')
  // At most the one of this visit is open.
  await expect.poll(() => rooms.filter((room) => !room.closed).length).toBe(1)
})

test('J189 A guest whose app is not whole joins nobody until it is', async ({ editor, browserOf, account, server }) => {
  test.skip(server, 'With a server, working together is by account (J134)')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const link = await editor.share('Ada')
  const ben = await browserOf(account)
  const core = await coreAnswers(ben.context, (route) => route.abort())
  await ben.page.goto(link)
  const form = ben.page.getByRole('form', { name: 'Join' })
  await form.getByRole('textbox', { name: 'Your name' }).fill('Ben')
  await form.getByRole('button', { name: 'Join' }).click()
  await expect(ben.editor.errors).toContainText(['A part of Drillgram did not load.'])
  await expect(editor.people).toHaveCount(1)

  core.asItIs()
  await ben.editor.errors.getByRole('button', { name: 'Try again' }).click()
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(ben.editor.errors).toHaveCount(0)
  await expect(editor.people).toHaveCount(2)
})

test('J189 The core goes out packed and is kept, and the notices name what is compiled into it', async ({ page, editor, request, server }) => {
  const asked: string[] = []
  page.on('request', (sent) => {
    if (CORE.test(sent.url())) asked.push(sent.url())
  })
  await editor.open()
  await expect(editor.title).toHaveText('Overview')
  // One fetch: who starts it with the page and who awaits it share it.
  expect(asked).toHaveLength(1)
  const address = asked[0]!
  const answer = await request.get(address, { headers: { 'Accept-Encoding': 'gzip, br' } })
  expect(answer.headers()['content-type']).toBe('application/wasm')
  // Cloudflare packs what it sends; its local runtime does not (context/operations.md).
  if (server) {
    expect(answer.headers()['content-encoding']).toMatch(/^(br|gzip)$/)
    expect(answer.headers()['cache-control']).toContain('immutable')
  }
  const notices = await (await request.get('/THIRD-PARTY-NOTICES.txt')).text()
  expect(notices).toContain("What is compiled into Drillgram's core")
  expect(notices).toMatch(/^unicode-segmentation \d+\.\d+\.\d+ \(MIT OR Apache-2\.0\)$/m)
})

test.describe("the core's part for a canvas", () => {
  test.skip(!PAINTED, 'This build does not hold it')
  // It waits for a network, and the checks run on a machine without one but its own (bin/ci-check),
  // where a browser says that there is none.
  test.beforeEach(({ context }) => context.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => true })))

  test('J189 It is asked for once, after the diagram is drawn, and not on Home', async ({ page, context, editor, request, consoleErrors }) => {
    await editor.open()
    await editor.addElement('Person', 'Customer')
    const address = page.url()
    // What comes first in the page: that the card is seen, or that the file is asked for.
    await context.addInitScript((file) => {
      const order: string[] = ((window as unknown as { order: string[] }).order = [])
      const look = () => {
        const card = location.pathname.startsWith('/w/') && [...document.querySelectorAll('main *')].find((one) => one.childElementCount === 0 && one.textContent === 'Customer')
        if (card && card.checkVisibility({ visibilityProperty: true, opacityProperty: true })) order.push('card')
        else requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
      const { fetch } = window
      window.fetch = (...asked) => {
        if (new RegExp(file).test(String(asked[0]))) order.push('file')
        return fetch(...asked)
      }
    }, CANVAS.source)
    const order = () => page.evaluate(() => (window as unknown as { order: string[] }).order)
    const asked: string[] = []
    page.on('request', (sent) => {
      if (CANVAS.test(sent.url())) asked.push(sent.url())
    })

    // By its address.
    await page.goto(address)
    await expect(editor.element('Customer')).toBeVisible()
    await expect.poll(order).toEqual(['card', 'file'])
    expect(asked).toHaveLength(1)

    // From Home, which has no diagram to draw: a quiet moment there asks for nothing.
    await page.goto('/')
    const link = new Home(page).recent.getByRole('link').first()
    await expect(link).toBeVisible()
    await page.evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => requestIdleCallback(() => resolve()))))
    expect(await order()).toEqual([])
    await link.click()
    await expect(editor.element('Customer')).toBeVisible()
    await expect.poll(order).toEqual(['card', 'file'])

    const answer = await request.get(asked[0]!)
    expect(answer.headers()['content-type']).toBe('application/wasm')
    // In the copy for use without a network too: a diagram is edited by it.
    expect((await (await request.get('/sw.js')).text()).includes('drillgram_canvas')).toBe(true)
    expect(consoleErrors).toEqual([])
  })

  test('J189 The workspace goes on in it once it is there, and back as it breaks: no change is lost, none is made twice', async ({ page, context, editor, consoleErrors }) => {
    await context.addInitScript(() => {
      const watched = Object.assign(window, { asked: [] as string[], breaks: false })
      const { instantiate } = WebAssembly
      WebAssembly.instantiate = (async (module: WebAssembly.Module, imports?: WebAssembly.Imports) => {
        const { exports } = (await instantiate(module, imports)) as unknown as WebAssembly.Instance
        // Only the part for a canvas can take a log over.
        const of = 'log_fill' in exports ? 'canvas' : 'first'
        const seen = Object.entries(exports).map(([name, own]) => {
          if (typeof own !== 'function' || !name.startsWith('log_')) return [name, own]
          const call = own as (...given: number[]) => bigint
          return [
            name,
            (...given: number[]) => {
              watched.asked.push(`${of} ${name}`)
              // The first change it is given takes as long as a stretch may, as it does where that core has just been
              // made ready, and then a hand is at the page: the others wait until that has let go (coreCanvas.ts).
              if (of === 'canvas' && name === 'log_give' && !watched.asked.slice(0, -1).includes('canvas log_give')) {
                const now = performance.now.bind(performance)
                performance.now = () => now() + 10
                dispatchEvent(new PointerEvent('pointermove', { buttons: 1 }))
              }
              if (of === 'canvas' && name === 'log_give' && watched.breaks) throw new WebAssembly.RuntimeError('unreachable')
              return call(...given)
            },
          ]
        })
        return { exports: Object.fromEntries(seen) }
      }) as typeof WebAssembly.instantiate
    })
    const asked = () => page.evaluate(() => (window as unknown as { asked: string[] }).asked)
    /** How many changes the part for a canvas has more than the first one, after each it was given: none while it is still handed what the first one had, some once it has the log and the first one follows. */
    const ahead = (all: string[]) => {
      let by = 0
      return all.map((one) => (by += one === 'canvas log_give' ? 1 : one === 'first log_give' ? -1 : 0))
    }
    /** Whether the part for a canvas is given a change as it is made, before the first one has it. */
    const takesIt = async (change: () => Promise<unknown>) => {
      const before = (await asked()).length
      await change()
      const all = await asked()
      const by = ahead(all)
      return all.some((one, at) => at >= before && one === 'canvas log_give' && by[at]! > 0)
    }

    // One change while it is still on its way.
    let come: () => void = () => {}
    const there = new Promise<void>((resolve) => (come = resolve))
    await context.route(CANVAS, (route) => there.then(() => route.fallback()))
    await editor.open()
    expect(await takesIt(() => editor.addElement('Person', 'Customer'))).toBe(false)
    come()
    // As it takes over, the page draws and is changed as ever.
    await expect.poll(asked).toContain('canvas log_fill')
    await editor.addElement('Software System', 'Shop')
    // It has the log once it was given all that the first one was, not with the first of it.
    await expect.poll(async () => ahead(await asked()).at(-1)).toBeGreaterThanOrEqual(0)
    expect(await asked()).toContain('canvas log_give')
    expect(await takesIt(() => editor.addElement('Software System', 'Bank'))).toBe(true)
    expect(await takesIt(() => editor.undo())).toBe(true)
    await expect(editor.element('Bank')).toHaveCount(0)
    expect(await takesIt(() => editor.redo())).toBe(true)
    for (const name of ['Customer', 'Shop', 'Bank']) await expect(editor.element(name)).toHaveCount(1)

    // It breaks at a change: that is made all the same, and nobody hears of it.
    const before = await page.evaluate(() => Object.assign(window as unknown as { asked: string[] }, { breaks: true }).asked.length)
    await editor.addElement('Software System', 'Mail')
    await expect(editor.element('Mail')).toHaveCount(1)
    await editor.undo()
    await expect(editor.element('Mail')).toHaveCount(0)
    await editor.redo()
    const since = (await asked()).slice(before).filter((one) => one.startsWith('canvas'))
    expect(since.slice(since.indexOf('canvas log_give'))).toEqual(['canvas log_give'])
    await expect(editor.errors).toHaveCount(0)

    await page.reload()
    for (const name of ['Customer', 'Shop', 'Bank', 'Mail']) await expect(editor.element(name)).toHaveCount(1)
    expect(consoleErrors).toEqual([])
  })

  test('J189 A diagram is worked on while it is on its way; it comes in the middle of that, and nothing is lost or jumps', async ({ page, context, editor, consoleErrors }) => {
    let come!: () => void
    const coming = new Promise<void>((resolve) => (come = resolve))
    await context.route(CANVAS, (route) => coming.then(() => route.fallback()))
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.cards).toHaveCount(22)
    /** Where the cards stand on the screen and the camera, once nothing moves by itself. */
    const standing = async () => {
      let last = ''
      await expect
        .poll(async () => {
          const before = last
          const boxes = await editor.cards.evaluateAll((all) => all.map((card) => [card.getAttribute('aria-label'), ...Object.values(card.getBoundingClientRect().toJSON() as Record<string, number>).map(Math.round)]).sort())
          last = JSON.stringify([await editor.camera(), boxes])
          return last === before
        })
        .toBe(true)
      return last
    }
    const there = await standing()

    // A press selects; a pull says why nothing moves; a new card, undo and redo are done at once.
    await editor.element('Customer').click()
    await expect(editor.selectedCards).toHaveCount(1)
    const { x, y, width, height } = (await editor.element('Customer').boundingBox())!
    await page.mouse.move(x + width / 2, y + height / 2)
    await page.mouse.down()
    await page.mouse.move(x + width / 2 - 60, y + height / 2, { steps: 5 })
    await expect(editor.errors).toContainText('still loading')
    await page.mouse.up()
    expect(await standing()).toBe(there)
    await editor.addElement('Person', 'Bookbinder')
    await editor.undo()
    await expect(editor.element('Bookbinder')).toHaveCount(0)
    await editor.redo()
    await expect(editor.element('Bookbinder')).toHaveCount(1)

    // A box opens, and the name of one of its parts is being written as the core comes.
    await editor.drillDown('Web Shop')
    await expect(editor.element('Shop API')).toBeVisible()
    await standing()
    // On the name as it is painted: far out, as on a tablet, it stands elsewhere than near.
    const painted = (await editor.canvas.getByTestId('painting').getByText('Search Index', { exact: true }).boundingBox())!
    await page.mouse.dblclick(painted.x + painted.width / 2, painted.y + painted.height / 2)
    const name = page.getByRole('textbox', { name: 'Title' })
    await name.fill('Search')
    const inside = await standing()
    come()
    await editor.takesHands()
    await expect(name).toBeFocused()
    await expect(name).toHaveValue('Search')
    expect(await standing()).toBe(inside)
    await page.keyboard.type(' Words')
    await page.keyboard.press('Enter')
    await expect(editor.element('Search Words')).toBeVisible()

    // What was done before is undone after, each in its own step.
    await editor.undo()
    await expect(editor.element('Search Index')).toBeVisible()
    await editor.backTo('Overview')
    await expect(editor.element('Bookbinder')).toHaveCount(1)
    await editor.undo()
    await expect(editor.cards).toHaveCount(22)
    // The view was fitted again on the way back, to one card more. A card in the middle: at the edge the view goes along.
    const back = await standing()
    await editor.move('Support Desk', { x: -60 * (await editor.zoom()), y: 0 })
    await expect.poll(standing).not.toBe(back)
    await editor.undo()
    await expect.poll(standing).toBe(back)
    expect(consoleErrors).toEqual([])
  })

  /** The core for a canvas held back until `come`, which gives back once the page has it and has been quiet since. */
  async function heldBack(page: Page): Promise<() => Promise<void>> {
    await page.addInitScript(() => {
      const { instantiate } = WebAssembly
      WebAssembly.instantiate = (async (module: WebAssembly.Module, imports?: WebAssembly.Imports) => {
        const made = (await instantiate(module, imports)) as unknown as WebAssembly.Instance
        if ('log_fill' in made.exports) Object.assign(window, { hasCanvasCore: true })
        return made
      }) as typeof WebAssembly.instantiate
    })
    let come!: () => void
    const coming = new Promise<void>((resolve) => (come = resolve))
    await page.route(CANVAS, (route) => coming.then(() => route.fallback()))
    return async () => {
      come()
      await page.waitForFunction(() => 'hasCanvasCore' in window)
      const quiet = () => page.evaluate(() => new Promise<void>((resolve) => ('requestIdleCallback' in window ? requestIdleCallback(() => resolve()) : setTimeout(resolve, 16))))
      for (let moment = 0; moment < 5; moment++) await quiet()
    }
  }

  test('J189 It waits for a hand that moves the view, and takes over once that lets go: the view stands where the hand left it', async ({ page, editor, consoleErrors }) => {
    const come = await heldBack(page)
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.cards).toHaveCount(22)
    const at = async () => {
      const [, x, y, zoom] = /translate\((\S+)px, (\S+)px\) scale\((\S+)\)/.exec(await editor.camera())!.map(Number)
      return { x: x!, y: y!, zoom: zoom! }
    }
    const still = async () => {
      let last = ''
      await expect.poll(async () => last === (last = await editor.camera())).toBe(true)
      return at()
    }
    const was = await still()
    // How far the view goes with a hand, with nothing on its way.
    await editor.pan({ x: -60, y: 40 })
    const after = await still()
    await editor.pan({ x: 60, y: -40 })
    expect(await still()).toEqual(was)
    await editor.pan({ x: -60, y: 40 }, async () => {
      await come()
      expect(await editor.takesHandsNow(), 'It waits for the hand').toBe(false)
    })
    expect(await at()).toEqual(after)
    await editor.takesHands()
    expect(await at()).toEqual(after)
    expect(consoleErrors).toEqual([])
  })

  test('J189 It waits for a frame that is drawn around cards: they are selected, and go together with the next pull', async ({ page, editor, consoleErrors }) => {
    const come = await heldBack(page)
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.cards).toHaveCount(22)
    await editor.selectFrame(['Customer', 'Support Agent'], async () => {
      await come()
      expect(await editor.takesHandsNow(), 'It waits for the hand').toBe(false)
    })
    await expect(editor.selectedCards).toHaveCount(2)
    await editor.takesHands()
    await expect(editor.selectedCards).toHaveCount(2)
    const places = async () => Promise.all(['Customer', 'Support Agent', 'Support Desk'].map(async (name) => (await editor.element(name).boundingBox())!.y))
    const [customer, agent, desk] = await places()
    await editor.move('Customer', { x: 0, y: -80 * (await editor.zoom()) })
    await expect.poll(async () => (await places()).map((y, i) => Math.sign(Math.round(y - [customer, agent, desk][i]!)))).toEqual([-1, -1, 0])
    expect(consoleErrors).toEqual([])
  })

  test('J189 What somebody else changes while it waits, and as it takes over, is there for both, once', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
    test.skip(!server, 'Without a server nobody else has it open.')
    const come = await heldBack(page)
    const other = await newAccount('Ben')
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.cards).toHaveCount(22)
    await editor.addMember(other.email, 'Editor')
    await page.keyboard.press('Escape')
    const ben = await browserOf(other)
    await ben.page.goto(new URL(page.url()).pathname)
    await expect(ben.editor.cards).toHaveCount(22)
    /** Where every card stands from one that nobody moves, px of the diagram. */
    const places = async (who: DiagramEditor) => {
      const zoom = await who.zoom()
      const boxes = await who.cards.evaluateAll((all) => all.map((card) => ({ name: card.getAttribute('aria-label')!, x: card.getBoundingClientRect().x, y: card.getBoundingClientRect().y })))
      const from = boxes.find(({ name }) => name === 'Support Desk')!
      return Object.fromEntries(boxes.map(({ name, x, y }) => [name, [Math.round((x - from.x) / zoom), Math.round((y - from.y) / zoom)]] as const).sort(([a], [b]) => a.localeCompare(b)))
    }
    const was = await places(editor)

    let last!: Promise<unknown>
    await editor.pan({ x: -60, y: 40 }, async () => {
      await come()
      // The core is there and has only what was before; what comes now is seen at once, and it gets it after.
      await ben.editor.move('Customer', { x: 0, y: -80 * (await ben.editor.zoom()) })
      await ben.editor.addElement('Person', 'Bookbinder')
      await expect(editor.element('Bookbinder')).toHaveCount(1)
      await expect.poll(async () => (await places(editor)).Customer).not.toEqual(was.Customer)
      expect(await editor.takesHandsNow(), 'It waits for the hand').toBe(false)
      // And one that is on its way as the hand lets go.
      last = ben.editor.addElement('Person', 'Printer')
    })
    await editor.takesHands()
    await last
    await expect(editor.element('Printer')).toHaveCount(1)
    await expect(editor.cards).toHaveCount(24)
    expect(await places(editor)).toEqual(await places(ben.editor))
    // From then on as ever, both ways.
    await editor.addElement('Person', 'Reader')
    await expect(ben.editor.element('Reader')).toHaveCount(1)
    await ben.editor.addElement('Person', 'Writer')
    await expect(editor.element('Writer')).toHaveCount(1)
    await editor.waitUntilSaved()
    await page.reload()
    await expect(editor.cards).toHaveCount(26)
    expect(await places(editor)).toEqual(await places(ben.editor))
    expect(consoleErrors).toEqual([])
  })

  test('J189 One that does not come is not missed: the diagram is drawn and changed as before', async ({ page, context, editor, consoleErrors }) => {
    await context.route(CANVAS, (route) => route.abort('internetdisconnected'))
    const failed = page.waitForEvent('requestfailed', (request) => CANVAS.test(request.url()))
    await editor.open()
    await failed
    await editor.addElement('Person', 'Customer')
    await expect(editor.element('Customer')).toBeVisible()
    await expect(editor.errors).toHaveCount(0)
    expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
  })
})

test.describe('with the copy the browser keeps', () => {
  // The app opens a workspace without a network only where the browser keeps it, so without a server
  // (J62). Service workers are looked into reliably only in Chromium (spike #1).
  test.skip(({ server }) => server, 'With a server the workspaces are on it')
  test.use({ serviceWorkers: 'allow' })

  test('J189 Without a network the copy of the app holds the core and opens the workspace', async ({ page, context, editor, consoleErrors }) => {
    await editor.open()
    await editor.addElement('Person', 'Customer')
    await editor.waitForServiceWorker()
    // Not from what the browser remembers of the site besides: from the copy alone.
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.clearBrowserCache')
    await context.setOffline(true)
    const core = page.waitForResponse(CORE)
    await page.reload()
    expect((await core).fromServiceWorker()).toBe(true)
    await expect(editor.element('Customer')).toBeVisible()
    await editor.addElement('Software System', 'Billing')
    await expect(editor.element('Billing')).toBeVisible()
    expect(consoleErrors).toEqual([])
  })

  test('J189 A core that is broken in the copy is fetched anew, and the copy is whole again', async ({ page, context, editor }) => {
    await editor.open()
    await editor.addElement('Person', 'Customer')
    await editor.waitForServiceWorker()
    const broken = await page.evaluate(async () => {
      let found = 0
      for (const name of await caches.keys()) {
        const copy = await caches.open(name)
        for (const key of await copy.keys()) {
          if (!key.url.includes('/assets/drillgram_small-')) continue
          found++
          await copy.put(key, new Response('no core at all', { headers: { 'Content-Type': 'application/wasm' } }))
        }
      }
      return found
    })
    expect(broken).toBe(1)
    await page.reload()
    await expect(editor.element('Customer')).toBeVisible()

    await context.setOffline(true)
    await page.reload()
    await expect(editor.element('Customer')).toBeVisible()
  })

  test('J189 After an update new code runs with its own core, and the kept copy with the one it was built with', async ({ page, context, editor }) => {
    await editor.open()
    await editor.addElement('Person', 'Customer')
    await editor.waitForServiceWorker()

    // The site is updated: every file of the app has another name, each named by the files that ask
    // for it. The browser's copy is of the build before.
    const hashed = /-([\w-]{8})\.(js|css|wasm)\b/g
    const updated = /-next\.(js|css|wasm)$/
    const cores: { file: string; fromTheCopy: boolean }[] = []
    page.on('response', (response) => {
      const { pathname } = new URL(response.url())
      if (CORE.test(pathname)) cores.push({ file: pathname, fromTheCopy: response.fromServiceWorker() && !updated.test(pathname) })
    })
    let online = true
    const renamed = async (route: Route, url: string) => {
      if (!online) return route.abort('internetdisconnected')
      const answer = await route.fetch({ url })
      const isText = /html|javascript|css/.test(answer.headers()['content-type'] ?? '')
      await route.fulfill(isText ? { response: answer, body: (await answer.text()).replace(hashed, '-$1-next.$2') } : { response: answer })
    }
    await context.route((url) => updated.test(url.pathname), (route) => renamed(route, route.request().url().replace('-next.', '.')))
    await context.route((url) => url.pathname.startsWith('/w/'), (route) => renamed(route, route.request().url()))
    await page.reload()
    await expect(editor.element('Customer')).toBeVisible()
    expect(cores).toEqual([{ file: expect.stringMatching(updated), fromTheCopy: false }])

    // Without a network the copy answers, whole: its page, its code and its core.
    cores.length = 0
    online = false
    await context.setOffline(true)
    await page.reload()
    await expect(editor.element('Customer')).toBeVisible()
    expect(cores).toEqual([{ file: expect.not.stringMatching(updated), fromTheCopy: true }])

    // A file the page asked for before it was reloaded may be on its way through `renamed` still.
    await context.unrouteAll({ behavior: 'wait' })
  })
})
