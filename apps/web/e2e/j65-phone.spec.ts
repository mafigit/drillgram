import { test, expect } from './fixtures.ts'
import type { Locator, Page } from '@playwright/test'
import { MODEL_VIEWS } from './pages/editor.ts'

// J65 On a phone: docs/journeys.md#j65-on-a-phone
// A narrow screen and a finger: runs on the phone project only.
test.skip(({ viewport, hasTouch }) => !hasTouch || (viewport?.width ?? Infinity) > 500, 'Phone journey runs on the phone project only')

async function loadExample(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
  await expect(page.locator('.vue-flow__node[aria-label="Web Shop"]')).toBeVisible()
}

// The key as a browser that never touched it shows it: folded on a phone.
test.use({ keyOpened: false })

test('J65 Every button of the top bar is on the screen, and the way back can be pressed', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await loadExample(page)
  // Sharing with others and with an agent too, which the app with a server has now as well.
  for (const name of ['Search', 'Arrange', 'Undo', 'Redo', 'History', 'File', 'Connect agent', 'More', 'Account']) {
    const button = page.getByRole('button', { name, exact: true })
    expect(await editor.onScreen(button), name).toBe(true)
    // A button that cannot be pressed yet (Redo) lets a press through.
    if (await button.isEnabled()) expect(await editor.reachable(button), name).toBe(true)
  }
  // The workspace's name is read on a phone too, shortened, not only a sign (J129).
  expect((await editor.workspace.getByText('My workspace').boundingBox())?.width ?? 0).toBeGreaterThan(30)
  // Nothing of the page lies beyond its right edge.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  // The row of the views wraps rather than run off the screen: its buttons can all be pressed.
  for (const button of [page.getByRole('button', { name: 'New view' }), page.getByRole('button', { name: 'New flow' }), page.getByRole('button', { name: /^Notation/ })]) {
    expect(await editor.onScreen(button), String(button)).toBe(true)
  }

  await editor.drillDown('Web Shop')
  await expect(editor.element('Shop API')).toBeVisible()
  // The open box is named whole, before the way back (#70): "Overvi… > W" said nothing.
  await expect(editor.openLevel).toHaveText('Web Shop')
  await expect(editor.openLevel).toBeVisible()
  await expect.poll(() => editor.whole(editor.openLevel)).toBe(true)
  const back = editor.breadcrumb.getByRole('link', { name: 'Overview' })
  expect(await editor.onScreen(back)).toBe(true)
  expect((await back.boundingBox())!.width).toBeGreaterThan(40)
  await back.tap()
  await expect(editor.element('Customer')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J65 However deep the open box and however long its name, the screen names it', async ({ page, editor }) => {
  await editor.open()
  await loadExample(page)
  // A long name: the breadcrumb has no room for it beside the way back, the title row says it.
  // The example comes in at a zoom whose names read, Order Management beside the part shown (#78).
  await editor.dragIntoSight('Order Management')
  await editor.drillDown('Order Management')
  await editor.expectOpenBoxNamed('Order Management')
  await editor.backTo('Overview')
  // Three levels: two ways back before it.
  await editor.dragIntoSight('Web Shop')
  await editor.drillDown('Web Shop')
  await editor.expectOpenBoxNamed('Web Shop')
  await editor.dragIntoSight('Shop API')
  await editor.element('Shop API').tap()
  await editor.selectedCardButton('Open').tap()
  await editor.expectOpenBoxNamed('Shop API')
  for (const level of ['Overview', 'Web Shop']) {
    expect(await editor.reachable(editor.breadcrumb.getByRole('link', { name: level })), level).toBe(true)
  }
  // The title takes nothing from the views: the open one is on the screen and can be pressed.
  const view = page.getByRole('tablist', { name: 'Views' }).getByRole('tab', { selected: true })
  expect(await editor.onScreen(view)).toBe(true)
  expect(await editor.reachable(view)).toBe(true)
})

test('J65 Nothing on the canvas lies under its toolbar', async ({ page, editor }) => {
  await editor.open()
  await loadExample(page)
  // With the zoom, "Model views": the matrix, the tags, the graph, the tree and the decisions (J88, J12, J98, J101).
  const toolbar = page.getByRole('toolbar', { name: 'Diagram tools' })
  const names = ['Zoom out', 'Zoom in', 'Fit to screen']
  for (const [name, button] of [...names.map((name) => [name, page.getByRole('button', { name, exact: true })] as const), ['Model views', editor.modelViewsButton] as const]) {
    expect(await editor.onScreen(button), name).toBe(true)
    expect(await editor.reachable(button), name).toBe(true)
    expect(await editor.outOfSight([button], { toolbar }), name).toEqual([])
  }
  // No keyboard at hand: no list of its keys.
  await expect(page.getByRole('button', { name: 'Keyboard shortcuts' })).toHaveCount(0)
  // A button with an icon alone: what it opens says what it is, at once.
  await editor.modelViewsButton.tap()
  await expect(editor.modelViewsMenu.getByText('Model views', { exact: true })).toBeVisible()
  for (const name of MODEL_VIEWS) {
    expect(await editor.onScreen(editor.modelViewEntry(name)), name).toBe(true)
    expect(await editor.reachable(editor.modelViewEntry(name)), name).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(editor.modelViewsMenu).toBeHidden()
  const hints = editor.hintCount
  await hints.tap()
  await expect(page.getByRole('complementary', { name: 'Hints' }).getByRole('heading', { name: /^Hints/ })).toBeVisible()
  await hints.tap()
  // The key folds away on a phone; open, all of it can be read.
  await page.getByRole('button', { name: 'Key', exact: true }).tap()
  for (const entry of await editor.key.getByRole('listitem').all()) {
    expect(await editor.reachable(entry), await entry.innerText()).toBe(true)
  }
})

test('J65 A card follows the finger that drags it', async ({ page, editor }) => {
  await editor.open()
  await editor.tapToAdd('Person', 'Customer')
  const before = (await editor.element('Customer').boundingBox())!
  await editor.fingerDrag('Customer', { x: 0, y: 160 })
  const after = (await editor.element('Customer').boundingBox())!
  // It lands on the grid: within a step of it, at the zoom of the screen.
  expect(after.y - before.y).toBeGreaterThan(120)
  await page.reload()
  await expect(editor.element('Customer')).toBeVisible()
})

test('J65 The diagram is in sight when the app opens, and a card that is added comes into sight', async ({ page, editor }) => {
  await editor.open()
  await loadExample(page)
  await page.reload()
  await expect(editor.element('Web Shop')).toBeVisible()
  // As a fit shows it: not all of the example, whose names would be a few pixels high, but the part
  // that reads, the people and the boxes with parts they use first, no card cut by the edge, and
  // the status says the rest is a drag away (#78).
  // A card wholly in the room of the toolbar and the row over it, the bottom 130 px, is covered
  // there, not cut (#82).
  await expect.poll(() => editor.fitFaults({}, [], 130)).toEqual([])
  expect((await editor.cardsShown()).inView).toEqual(expect.arrayContaining(['Customer', 'Web Shop']))
  // The title of the view and its tabs take one row over the canvas: the breadcrumb names the box.
  const [views, notation, canvas] = await Promise.all([
    page.getByRole('tablist', { name: 'Views' }).boundingBox(),
    page.getByRole('button', { name: /^Notation/ }).boundingBox(),
    editor.canvas.boundingBox(),
  ])
  expect(Math.abs(notation!.y + notation!.height / 2 - (views!.y + views!.height / 2))).toBeLessThan(8)
  expect(views!.y + views!.height - canvas!.y).toBeLessThanOrEqual(56)

  // Fit shows the diagram no smaller than can be read, the people in the middle, and says that
  // the rest is a drag away.
  await page.getByRole('button', { name: 'Fit to screen' }).tap()
  const notAll = page.getByRole('status').filter({ hasText: 'The whole diagram does not fit this screen' })
  const nameOnScreen = () =>
    editor.element('Order Management').locator('[data-card-name]').evaluate((name) => {
      const zoom = Number(getComputedStyle(name.closest('.vue-flow')!).getPropertyValue('--zoom'))
      return parseFloat(getComputedStyle(name).fontSize) * zoom
    })
  await expect.poll(nameOnScreen).toBeGreaterThanOrEqual(11.5)
  await expect.poll(() => editor.onScreen(editor.element('Web Shop'))).toBe(true)
  await expect(notAll).toBeVisible()
  await page.getByRole('button', { name: 'Zoom in' }).tap()
  await expect(notAll).toHaveCount(0)
  await editor.addElement('Software System', 'Gift Cards')
  await expect.poll(() => editor.onScreen(editor.element('Gift Cards'))).toBe(true)
})

test('J65 What is typed on the canvas is as big as on any form, however small the diagram is', async ({ page, editor }) => {
  await editor.open()
  await loadExample(page)
  await editor.dragToConnect('Support Agent', 'Web Shop')
  const label = page.getByRole('textbox', { name: 'Relationship label' })
  await expect(label).toBeVisible()
  expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(24)
  expect(await editor.onScreen(label)).toBe(true)
  await label.fill('Looks up orders in')
  await page.keyboard.press('Enter')
  await expect(editor.relationship('Looks up orders in').first()).toBeAttached()
})

test('J65 Adding a shape: its list stays on the screen, the keyboard stays down, its title is no contact to fill in', async ({ page, editor }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Add shape' }).tap()
  const list = page.getByRole('dialog').filter({ has: page.getByRole('searchbox', { name: 'Search shapes' }) })
  const box = (await list.boundingBox())!
  const screen = page.viewportSize()!
  expect(box.x).toBeGreaterThanOrEqual(8)
  expect(box.x + box.width).toBeLessThanOrEqual(screen.width - 8)
  // A finger came: the keyboard would cover the shapes. It comes with a tap on the search.
  await expect(page.getByRole('searchbox', { name: 'Search shapes' })).not.toBeFocused()

  await page.getByRole('tab', { name: 'C4' }).tap()
  await page.getByRole('button', { name: 'Add Person', exact: true }).tap()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveAttribute('autocomplete', 'off')
})

test('J65 A tap selects a card and offers what can be done with it; a double tap writes on it', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await loadExample(page)
  // Shown whole, far out: the card shows its text once selected, and its buttons. The tap is
  // the card's, not theirs: it neither opens the box nor its form.
  await editor.element('Web Shop').tap()
  await expect(editor.element('Web Shop')).toHaveClass(/selected/)
  await expect(editor.element('Customer')).toBeVisible()
  await expect(page.getByRole('form', { name: 'Edit software system' })).toHaveCount(0)
  const bar = page.getByRole('toolbar', { name: 'Selected card' })
  await expect(bar).toBeVisible()
  await bar.getByRole('button', { name: 'Edit' }).tap()
  const form = page.getByRole('form', { name: 'Edit software system' })
  await expect(form).toBeVisible()
  // The form lies over no toolbar, Save in sight, and the bar over the card waits (#80).
  await expect(bar).toBeHidden()
  const save = form.getByRole('button', { name: 'Save' })
  expect(await editor.onScreen(save), 'Save on the screen').toBe(true)
  expect(await editor.reachable(save), 'Save takes a press').toBe(true)
  expect(await editor.apart(form, page.getByRole('toolbar', { name: 'Diagram tools' })), 'the form clear of the toolbar').toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('form', { name: 'Edit software system' })).toHaveCount(0)

  // Two taps one after the other write on the card, as a double-click does. Analytics lies beside
  // the part the example comes in at (#78).
  await editor.dragIntoSight('Analytics')
  await editor.doubleTap('Analytics')
  await expect(editor.element('Analytics').getByRole('textbox')).toBeFocused()
  expect(consoleErrors).toEqual([])
})

test('J65 Far out a line keeps its label for its selected card, in the bar over it where it has no room', async ({ page, editor }) => {
  await editor.open()
  await loadExample(page)
  // Zoomed out past where a fit stops (#78), as far as the example came in before.
  const zoom = () => editor.canvas.evaluate((canvas) => Number(getComputedStyle(canvas.querySelector('.vue-flow')!).getPropertyValue('--zoom')))
  while ((await zoom()) > 0.14) await page.getByRole('button', { name: 'Zoom out' }).tap()
  // A few pixels high at this zoom: no more than noise.
  const label = editor.relationship('Places orders in').locator('.vue-flow__edge-text')
  await expect(label).toBeHidden()
  await editor.element('Web Shop').tap()
  // Its card selected, a label at 11 px of the screen has no room this far out clear of the names
  // and the other labels: it waits, and the bar over the card says it (#69).
  const bar = page.getByRole('toolbar', { name: 'Selected card' })
  const lineLabels = bar.getByRole('button', { name: /line labels$/ })
  await lineLabels.tap()
  await expect(bar.getByText('To Order Management: Places orders in [HTTPS/JSON]')).toBeVisible()
  await expect(label).toBeHidden()
  // Folded again, they leave the canvas free.
  await lineLabels.tap()
  await expect(bar.getByText('To Order Management: Places orders in [HTTPS/JSON]')).toBeHidden()
  await editor.canvas.tap({ position: { x: 200, y: 300 } })
  await expect(label).toBeHidden()
})

// A tap on the line itself, clear of the cards, selects it, and its label shows, as a pointer over
// it shows it on a desktop (#72). Until #69 this journey tapped the line's first point, at the
// edge of Web Shop, and the tap selected Web Shop, whose selection showed the label.
test('J65 Far out a tap on a line shows its label', async ({ page, editor }) => {
  await editor.open()
  await loadExample(page)
  const label = editor.relationship('Places orders in').locator('.vue-flow__edge-text')
  // Far out it says its words where it has room, else it waits (#77): not all it says.
  expect((await label.isVisible()) ? await label.textContent() : 'nothing').not.toBe('Places orders in [HTTPS/JSON]')
  // The line, tapped where no card and no other line is: a finger's width from any card.
  const others = await editor.relationships.evaluateAll((lines) => lines.length)
  expect(others).toBeGreaterThan(1)
  const points = await editor.pointsAlong(editor.relationship('Places orders in'))
  const free = await page.evaluate((points) => {
    const cards = [...document.querySelectorAll('.vue-flow__node')].map((card) => card.getBoundingClientRect())
    const clear = (p: { x: number; y: number }) => cards.every((card) => p.x < card.left - 12 || p.x > card.right + 12 || p.y < card.top - 12 || p.y > card.bottom + 12)
    return points.find((p) => clear(p) && document.elementFromPoint(p.x, p.y)?.closest('[data-testid="relationship"]')?.textContent?.includes('Places orders in'))
  }, points)
  expect(free).toBeDefined()
  await page.touchscreen.tap(free!.x, free!.y)
  await expect(label).toBeVisible()
  await expect(label).toHaveText('Places orders in [HTTPS/JSON]')
  // Shown, it can be read: at least 11 px of the screen.
  await expect.poll(async () => (await label.boundingBox())!.height).toBeGreaterThanOrEqual(13)
})

test('J65 Several cards are selected by tapping them one after the other', async ({ page, editor }) => {
  await editor.open()
  await editor.tapToAdd('Person', 'Customer')
  await editor.tapToAdd('Software System', 'Online Shop')
  // The card just added is the selected one: a tap on the canvas lets it go, where nothing stands
  // over it: a fit now keeps the cards above "Model views" and the zoom (#78), and the bar over the
  // selected card lay where this tap was.
  await editor.tapEmptyCanvas()
  await expect(editor.element('Online Shop')).not.toHaveClass(/selected/)
  await page.getByRole('button', { name: 'Select several' }).tap()
  await expect(page.getByRole('button', { name: 'Select several' })).toHaveAttribute('aria-pressed', 'true')
  await editor.element('Customer').tap()
  await editor.element('Online Shop').tap()
  await expect(editor.element('Customer')).toHaveClass(/selected/)
  await expect(editor.element('Online Shop')).toHaveClass(/selected/)
  await expect(page.getByRole('button', { name: 'Group' })).toBeVisible()
  // With what the selection offers the toolbar still keeps to the screen.
  expect(await editor.onScreen(page.getByRole('toolbar', { name: 'Diagram tools' }))).toBe(true)
  // A second tap takes a card out again.
  await editor.element('Online Shop').tap()
  await expect(editor.element('Online Shop')).not.toHaveClass(/selected/)
  await expect(editor.element('Customer')).toHaveClass(/selected/)
})

test.describe('a browser the tour was never shown to', () => {
  test.use({ tour: true })

test('J65 The tour fits the phone and speaks of fingers', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.tourPress('Start the tour')
  const screen = page.viewportSize()!
  const light = page.getByTestId('tour-spotlight')

  // The box it asks to open is near enough to press its magnifier.
  await expect(editor.tourStep).toHaveText('Boxes that open')
  const open = editor.element('Web Shop').getByRole('button', { name: 'Open' })
  await expect.poll(async () => (await open.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(16)
  await open.tap()
  await expect(editor.tourStep).toHaveText('Inside the box')

  // Every step there is in this build (agents and shared sessions where it has them, J63).
  const steps = Number(/Step \d+ of (\d+)/.exec(await editor.tour.innerText())?.[1])
  expect(steps).toBeGreaterThanOrEqual(21)
  for (let step = 2; step <= steps; step++) {
    const title = await editor.tourStep.innerText()
    const text = await editor.tour.innerText()
    expect(text, title).not.toMatch(/\b(Ctrl|Cmd|click|right-click|Shift|Scroll)\b/i)
    if (await light.count()) {
      const box = (await light.boundingBox())!
      expect(box.x, title).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width, title).toBeLessThanOrEqual(screen.width)
    }
    if (title === 'The way back') {
      await editor.backTo('Overview')
      await expect(editor.tourStep).toHaveText('Add a shape')
      continue
    }
    if (title === 'The history') {
      // The diagram under the history stays in sight, to see it go back in time.
      expect(await editor.underTheTour([page.getByRole('complementary', { name: 'History' })])).toEqual([])
      const [card, history, canvas] = await Promise.all([editor.tour.boundingBox(), page.getByRole('complementary', { name: 'History' }).boundingBox(), editor.canvas.boundingBox()])
      const covered = (card!.height + history!.height) / canvas!.height
      expect(covered).toBeLessThan(0.8)
    }
    await editor.tourPress('Next')
  }
  await expect(editor.tourStep).toHaveText('That is the tour')
  expect(consoleErrors).toEqual([])
})
})

test('J65 With a card selected every button of the toolbar is on the screen', async ({ page, editor }) => {
  await editor.open()
  await editor.tapToAdd('Software System', 'Online Shop')
  await expect(editor.element('Online Shop')).toHaveClass(/selected/)
  const toolbar = page.getByRole('toolbar', { name: 'Diagram tools' })
  await expect(toolbar.getByRole('button', { name: 'Delete' })).toBeVisible()
  // Its box keeps to the screen (above); its buttons do too, not squeezed out past its edge.
  for (const button of await toolbar.getByRole('button').filter({ visible: true }).all()) {
    expect(await editor.onScreen(button), (await button.getAttribute('aria-label')) ?? (await button.innerText())).toBe(true)
  }
  // "Add shape" says its name in its title then; the sign alone stands in the row.
  await expect(toolbar.getByRole('button', { name: 'Add shape' })).toBeVisible()
})

// A panel opened beside the canvas reads on its own (#81): below the title row of the view, not
// over it, and on paper of its own. At 90% the row printed through it and ran into its heading
// ("History" over "Deployment", "C4" into "1 of 1").
test('J65 A panel beside the canvas opens below the title row of the view, on paper of its own', async ({ page, editor }) => {
  await editor.open()
  await loadExample(page)
  const row = [page.getByRole('tab'), page.getByRole('button', { name: 'New view' }), page.getByRole('button', { name: 'New flow' }), page.getByRole('button', { name: /^Notation/ })]
  /** What of the title row the panel lies over. */
  const over = async (panel: Locator) => {
    const under: string[] = []
    for (const things of row) {
      for (const thing of await things.all()) {
        if ((await thing.isVisible()) && !(await editor.apart(panel, thing))) under.push((await thing.getAttribute('aria-label')) ?? (await thing.innerText()))
      }
    }
    return under
  }
  /** The alpha of its background: 1 is paper of its own. */
  const alpha = (panel: Locator) =>
    panel.evaluate((aside) => {
      const colour = getComputedStyle(aside).backgroundColor
      const slash = /\/\s*([\d.]+)(%?)\s*\)$/.exec(colour)
      if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1)
      const rgba = /^rgba\(.*,\s*([\d.]+)\)$/.exec(colour)
      return rgba ? Number(rgba[1]) : 1
    })
  const history = page.getByRole('button', { name: 'History', exact: true })
  await history.tap()
  await expect(editor.history).toBeVisible()
  expect(await over(editor.history), 'History').toEqual([])
  expect(await alpha(editor.history), 'History').toBe(1)
  await history.tap()
  await expect(editor.history).toHaveCount(0)

  await editor.hintCount.tap()
  await expect(editor.hintsPanel).toBeVisible()
  expect(await over(editor.hintsPanel), 'Hints').toEqual([])
  expect(await alpha(editor.hintsPanel), 'Hints').toBe(1)
  await editor.hintCount.tap()
  await expect(editor.hintsPanel).toHaveCount(0)

  await editor.openTags()
  expect(await over(editor.tagsPanel), 'Tags').toEqual([])
  expect(await alpha(editor.tagsPanel), 'Tags').toBe(1)
})
