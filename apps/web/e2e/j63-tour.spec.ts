import { test, expect } from './fixtures.ts'
import { ENGINE, ENGINE_WAITED_FOR, framesAsEngineComes, holdEngine } from './support/lateEngine.ts'

// J63 A tour on the first visit: docs/journeys.md#j63-a-tour-on-the-first-visit
// A browser the tour was never shown to: every other journey starts after it.
test.use({ tour: true })

/** The workspace each test's user starts in, empty. */
const MINE = 'My workspace'
/** The workspace the tour makes of the example and is told in. */
const EXAMPLE = 'Bookshop example'

test('J63 The first visit starts a tour of five steps, in a workspace of its own, that ends on your own diagram', async ({ page, editor, consoleErrors, hasTouch }) => {
  await editor.open()
  await expect(editor.workspace).toContainText(MINE)
  await expect(editor.tourStep).toHaveText('Welcome to Drillgram')
  await expect(editor.tour).toContainText('five short steps')
  await expect(editor.relationships).toHaveCount(0)
  // The welcome holds the keyboard while the page waits: its button has it, and Tab stays in it.
  // (Not pressed on a touch screen: a key pressed brings a keyboard, and the steps say more then.)
  await expect(editor.tour).toHaveAttribute('aria-modal', 'true')
  const startButton = editor.tour.getByRole('button', { name: 'Start the tour' })
  await expect(startButton).toBeFocused()
  if (!hasTouch) {
    for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key)
      expect(await editor.tour.evaluate((card) => card.contains(document.activeElement)), key).toBe(true)
    }
  }

  // The tour is told on the example, in a workspace of its own: the user's own stays as it is.
  await editor.tourPress('Start the tour')
  await expect(editor.tourStep).toHaveText('Boxes that open')
  await expect(editor.workspace).toContainText(EXAMPLE)
  await expect(editor.tour).toContainText('Step 1 of 5')
  await expect(editor.element('Web Shop')).toBeVisible()
  // The box is selected for the step, and the light is on it and the bar over it together: the
  // card of the tour covers neither.
  await editor.expectTourPointsAt(editor.element('Web Shop'), editor.selectedCardToolbar)
  expect(await editor.underTheTour([editor.element('Web Shop'), editor.selectedCardToolbar])).toEqual([])
  await expect(editor.tour).toContainText('"Open"')

  // Doing what a step asks for leads to the next one.
  await editor.selectedCardButton('Open').click()
  await expect(editor.tourStep).toHaveText('Inside the box')
  await expect(editor.tour).toContainText('Step 2 of 5')
  await expect(editor.element('Shop API')).toBeVisible()
  await editor.expectTourPointsAt(editor.boundary)
  await expect(editor.tour).toContainText('dashed line')
  await editor.tourPress('Next')

  await expect(editor.tourStep).toHaveText('The way back')
  await expect(editor.tour).toContainText('Step 3 of 5')
  await editor.expectTourPointsAt(editor.breadcrumb)
  await editor.backTo('Overview')

  await expect(editor.tourStep).toHaveText('Add a shape')
  await expect(editor.tour).toContainText('Step 4 of 5')
  await editor.expectTourPointsAt(page.getByRole('toolbar', { name: 'Diagram tools' }))
  await editor.addElement('Software System', 'Gift Cards')
  await expect(editor.element('Gift Cards')).toBeVisible()

  // The two cards are brought near, the handle on the lit one shown and big enough to take.
  await expect(editor.tourStep).toHaveText('Connect two cards')
  await expect(editor.tour).toContainText('Step 5 of 5')
  await editor.expectTourPointsAt(editor.element('Customer'))
  expect(await editor.underTheTour([editor.element('Customer'), editor.element('Web Shop')])).toEqual([])
  await editor.expectHandleShown('Customer')
  // The label of the new line is typed before the tour goes on.
  await editor.connectionHandle('Customer').dragTo(editor.element('Web Shop'))
  await expect(page.getByRole('textbox', { name: 'Relationship label' })).toBeVisible()
  await expect(editor.tourStep).toHaveText('Connect two cards')
  await page.getByRole('textbox', { name: 'Relationship label' }).fill('Buys books in')
  await page.keyboard.press('Enter')

  // The end: back to the user's own workspace, as it was, without the bookshop.
  await expect(editor.tourStep).toHaveText('That is the tour')
  await expect(editor.tour).toHaveAttribute('aria-modal', 'true')
  await expect(editor.tour.getByRole('button', { name: 'Keep the example' })).toBeVisible()
  const ownDiagram = editor.tour.getByRole('button', { name: 'Start your own diagram' })
  await expect(ownDiagram).toBeFocused()
  await ownDiagram.click()
  await expect(editor.tour).toHaveCount(0)
  await expect(editor.workspace).toContainText(MINE)
  await expect(page.getByRole('button', { name: 'Take the tour' })).toBeVisible()
  await expect(editor.element('Web Shop')).toHaveCount(0)
  expect(await editor.workspaceNames()).toEqual([MINE])

  // It was seen: it does not come again.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Take the tour' })).toBeVisible()
  await expect(editor.tour).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J63 "Keep the example" keeps the bookshop as a workspace of its own, with what was done in it', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.tourPress('Start the tour')
  await expect(editor.tourStep).toHaveText('Boxes that open')
  await editor.tourPress('Next')
  await editor.tourPress('Next')
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Add a shape')
  await editor.addElement('Software System', 'Gift Cards')
  await expect(editor.tourStep).toHaveText('Connect two cards')
  await editor.tourPress('Next')

  await expect(editor.tourStep).toHaveText('That is the tour')
  await editor.tourPress('Keep the example')
  await expect(editor.tour).toHaveCount(0)
  await expect(editor.workspace).toContainText(EXAMPLE)
  await expect(editor.element('Gift Cards')).toBeVisible()
  expect((await editor.workspaceNames()).sort()).toEqual([EXAMPLE, MINE])

  // The user's own is as it was: empty.
  await editor.openWorkspace(MINE)
  await expect(page.getByRole('button', { name: 'Take the tour' })).toBeVisible()
  await expect(editor.element('Web Shop')).toHaveCount(0)
  await page.reload()
  await expect(editor.tour).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J63 More offers the tour again, and the tour leaves the workspace it began in as it was', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.tourPress('Skip the tour')
  await editor.addElement('Software System', 'Online Shop')
  await expect(editor.element('Online Shop')).toBeVisible()

  // Not only an empty workspace: "More" offers it on any.
  await editor.takeTheTourFromMore()
  await editor.tourPress('Start the tour')
  await expect(editor.tourStep).toHaveText('Boxes that open')
  await expect(editor.workspace).toContainText(EXAMPLE)
  await expect(editor.element('Online Shop')).toHaveCount(0)
  for (const name of ['Inside the box', 'The way back', 'Add a shape', 'Connect two cards', 'That is the tour']) {
    await editor.tourPress('Next')
    await expect(editor.tourStep).toHaveText(name)
  }
  await editor.tourPress('Start your own diagram')
  await expect(editor.workspace).toContainText(MINE)
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.element('Web Shop')).toHaveCount(0)
  expect(await editor.workspaceNames()).toEqual([MINE])
  expect(consoleErrors).toEqual([])
})

test('J63 The tour can be skipped, stays away and is offered on an empty workspace', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await expect(editor.tourStep).toHaveText('Welcome to Drillgram')

  // Not yet said yes or no to: it is there again.
  await page.reload()
  await expect(editor.tourStep).toHaveText('Welcome to Drillgram')

  // Escape skips it, as "Skip the tour" does.
  await expect(editor.tour.getByRole('button', { name: 'Start the tour' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(editor.tour).toHaveCount(0)
  // Nothing was loaded: the workspace is as empty as it was.
  await expect(page.getByRole('button', { name: 'Open the bookshop example' })).toBeVisible()
  await editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()

  await page.reload()
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.tour).toHaveCount(0)

  // An empty workspace offers it again.
  await editor.delete('Customer')
  await page.getByRole('button', { name: 'Take the tour' }).click()
  await expect(editor.tourStep).toHaveText('Welcome to Drillgram')
  await editor.tourPress('Start the tour')
  await expect(editor.tourStep).toHaveText('Boxes that open')
  await expect(editor.element('Web Shop')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J63 "Next" does what a step asks for, "Back" goes back, and the tour ends at any step', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.tourPress('Start the tour')
  await expect(editor.tourStep).toHaveText('Boxes that open')
  // The first step has nothing before it but the welcome.
  await expect(editor.tour.getByRole('button', { name: 'Back' })).toHaveCount(0)

  // The box is opened for who does not open it.
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Inside the box')
  await expect(editor.title).toHaveText('Web Shop')
  await expect(editor.element('Shop API')).toBeVisible()

  // Back: to the step before, on the diagram it is about.
  await editor.tourPress('Back')
  await expect(editor.tourStep).toHaveText('Boxes that open')
  await expect(editor.title).toHaveText('Overview')
  await editor.expectTourPointsAt(editor.element('Web Shop'), editor.selectedCardToolbar)

  await editor.tourPress('Next')
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('The way back')
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Add a shape')
  await expect(editor.title).toHaveText('Overview')
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Connect two cards')

  // The page under the tour is the app: a card can be worked on while the tour is there.
  await editor.tourPress('End the tour')
  await expect(editor.tour).toHaveCount(0)
  await expect(page.getByTestId('tour-spotlight')).toHaveCount(0)
  await expect(editor.element('Web Shop')).toBeVisible()
  await page.reload()
  await expect(editor.tour).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J63 A workspace that has something in it starts no tour', async ({ page, editor }) => {
  await editor.open()
  await editor.tourPress('Skip the tour')
  await editor.addElement('Software System', 'Online Shop')
  await expect(editor.element('Online Shop')).toBeVisible()

  // Another browser of the same user: the tour was never shown to it, the work is there.
  await page.evaluate(() => window.localStorage.removeItem('drillgram.tour'))
  await page.reload()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.tour).toHaveCount(0)
})

test('J63 A step\'s card stands still once it shows, so a quick "Next" is not missed', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.watchTourCard('Boxes that open')
  await editor.tourPress('Start the tour')
  await expect(editor.tourStep).toHaveText('Boxes that open')
  // The bar over "Web Shop" is part of what step 1 points at: it comes a frame or two after the card is selected.
  await expect(page.getByRole('toolbar', { name: 'Selected card' })).toBeVisible()
  await expect.poll(async () => (await editor.tourCardPlaces()).length).toBeGreaterThan(0)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  expect(await editor.tourCardPlaces()).toHaveLength(1)
  expect(consoleErrors).toEqual([])
})

// The layout engine's file comes after the page, on a slow line seconds after. The lines run straight
// until then, with their labels where no place was looked for: beside those the bar over the card
// had its first place, and it moved as the lines were laid, the tour's card with it.
test('J63 Step 1 waits for the lines to be laid, and stands still, where the layout engine comes late', async ({ page, editor, consoleErrors }) => {
  const letGo = await holdEngine(page)
  await editor.open()
  await editor.watchTourCard('Boxes that open')
  await editor.tourPress('Start the tour')
  // Meanwhile the example and the light on its card are there, and the canvas says that it is at work.
  await expect(editor.element('Web Shop')).toBeVisible()
  await expect(page.getByTestId('tour-spotlight')).toBeVisible()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'true')
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  expect(await editor.tourCardPlaces()).toEqual([])
  await expect(editor.selectedCardToolbar).toBeHidden()

  await editor.watchCardBar()
  letGo()
  await expect(editor.tour).toBeVisible()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
  await editor.expectTourPointsAt(editor.element('Web Shop'), editor.selectedCardToolbar)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  expect(await editor.tourCardPlaces()).toHaveLength(1)
  // Nor did the bar move: it takes its place once the lines are drawn, not as soon as they are known.
  expect(await editor.cardBarPlaces()).toHaveLength(1)
  expect(consoleErrors).toEqual([])
})

test('J63 Step 1 stands still too where a frame comes between the lines being laid and being drawn', async ({ page, editor, consoleErrors }) => {
  const letGo = await holdEngine(page)
  await framesAsEngineComes(page)
  await editor.open()
  await editor.watchTourCard('Boxes that open')
  await editor.watchCardBar()
  await editor.tourPress('Start the tour')
  await expect(page.getByTestId('tour-spotlight')).toBeVisible()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'true')

  letGo()
  await editor.expectTourPointsAt(editor.element('Web Shop'), editor.selectedCardToolbar)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  expect.soft(await editor.cardBarPlaces()).toHaveLength(1)
  expect.soft(await editor.tourCardPlaces()).toHaveLength(1)
  expect(consoleErrors).toEqual([])
})

for (const [how, never] of [['does not load', false], ['never answers', true]] as const) {
  test(`J63 Step 1 comes all the same where the layout engine ${how}`, async ({ page, editor }) => {
    await page.route(ENGINE, (route) => (never ? undefined : route.abort()))
    await editor.open()
    await editor.watchTourCard('Boxes that open')
    await editor.tourPress('Start the tour')
    await expect(editor.element('Web Shop')).toBeVisible()
    // Nobody waits for longer than this for a line that stalls.
    if (never) await page.clock.fastForward(ENGINE_WAITED_FOR)
    await expect(editor.tour).toBeVisible()
    await editor.expectTourPointsAt(editor.element('Web Shop'), editor.selectedCardToolbar)
    await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
    expect(await editor.tourCardPlaces()).toHaveLength(1)
  })
}

test('J63 A reload in the middle of the tour goes on at the step it was at', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.tourPress('Start the tour')
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Inside the box')

  await page.reload()
  await expect(editor.tourStep).toHaveText('Inside the box')
  await expect(editor.title).toHaveText('Web Shop')
  await expect(editor.workspace).toContainText(EXAMPLE)
  await editor.tourPress('End the tour')
  await page.reload()
  await expect(editor.element('Shop API')).toBeVisible()
  await expect(editor.tour).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
