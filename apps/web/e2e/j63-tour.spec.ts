import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

// J63 A tour on the first visit: docs/journeys.md#j63-a-tour-on-the-first-visit
// A browser the tour was never shown to: every other journey starts after it.
test.use({ tour: true })

test('J63 The first visit starts a tour that leads through the app on the example', async ({ page, editor, consoleErrors, hasTouch }) => {
  /** The diagram is shown as "Fit to screen" shows it, not at the zoom of the one before: a card of it is as big. */
  async function expectShownWhole(card: Locator) {
    const shown = (await card.boundingBox())!.width
    await editor.fitToScreen()
    // The fit is drawn on the next frames.
    for (let frame = 0; frame < 3; frame++) await page.evaluate(() => new Promise(requestAnimationFrame))
    expect((await card.boundingBox())!.width).toBeCloseTo(shown, -1)
  }
  await editor.open()
  await expect(editor.tourStep).toHaveText('Welcome to Drillgram')
  await expect(editor.tour).toContainText('about four minutes')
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

  // The tour is about the example: starting it loads the bookshop.
  await editor.tourPress('Start the tour')
  await expect(editor.tourStep).toHaveText('Boxes that open')
  // Where the app can share with an agent it says so: a step more. Which it is, the step after
  // the themes tells (the button for an agent comes with the rest of the page, not before).
  const steps = Number(/Step 1 of (\d+)/.exec(await editor.tour.innerText())?.[1])
  await expect(editor.element('Web Shop')).toBeVisible()
  // The box is selected for the step, and the light is on "Open" in the bar of the selected card:
  // the magnifier on the card is too small to see with the whole diagram on the screen.
  await editor.expectTourPointsAt(editor.selectedCardButton('Open'))
  await expect(editor.tour).toContainText('"Open"')

  // Doing what a step asks for leads to the next one.
  await editor.selectedCardButton('Open').click()
  await expect(editor.tourStep).toHaveText('Inside the box')
  await expect(editor.element('Shop API')).toBeVisible()
  await editor.expectTourPointsAt(editor.boundary)
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Several views of one box')
  await editor.expectTourPointsAt(page.getByRole('tablist', { name: 'Views' }), page.getByRole('button', { name: 'New view' }), page.getByRole('button', { name: 'New flow' }))
  await expect(editor.tour).toContainText('New flow')

  // A flow of the example, shown whole and big enough to read, its steps in the light.
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Tell a flow')
  await expect(editor.title).toHaveText('Web Shop - Shop API - Checkout')
  await editor.expectTourPointsAt(page.getByRole('complementary', { name: 'Flow' }))
  // Beside the list of steps, not under it.
  const flowCards = ['Basket', 'Checkout', 'Order Management', 'Basket Cache', 'Payments'].map((name) => editor.element(name))
  const besideTheFlow = { 'list of steps': page.getByRole('complementary', { name: 'Flow' }), toolbar: page.getByRole('toolbar', { name: 'Diagram tools' }) }
  await expect.poll(() => editor.outOfSight(flowCards, besideTheFlow)).toEqual([])
  await expectShownWhole(editor.element('Checkout'))
  await expect(editor.tour).toContainText('Play flow')

  // The tour is C4's and free drawing's: no step on UML (J117).
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('The way back')
  await expect(editor.title).toHaveText('Web Shop')
  await editor.expectTourPointsAt(editor.breadcrumb)
  await editor.backTo('Overview')

  await expect(editor.tourStep).toHaveText('Add a shape')
  await editor.expectTourPointsAt(page.getByRole('toolbar', { name: 'Diagram tools' }))
  await expect(editor.tour).toContainText('Infrastructure Node')
  await editor.addElement('Software System', 'Gift Cards')
  await expect(editor.element('Gift Cards')).toBeVisible()

  await expect(editor.tourStep).toHaveText('Add an existing object')
  await editor.expectTourPointsAt(page.getByRole('button', { name: 'Add existing object' }))
  await editor.tourPress('Next')

  // The label of the new line is typed before the tour goes on.
  await expect(editor.tourStep).toHaveText('Connect two cards')
  await editor.expectTourPointsAt(editor.element('Customer'))
  // The card of the tour is out of the way: the cards a line could go to are in sight.
  const near = ['Customer', 'Support Agent', 'Web Shop', 'Support Desk'].map((name) => editor.element(name))
  expect(await editor.underTheTour(near)).toEqual([])
  await editor.element('Customer').getByTestId('connection-handle').dragTo(editor.element('Web Shop'))
  await expect(page.getByRole('textbox', { name: 'Relationship label' })).toBeVisible()
  await expect(editor.tourStep).toHaveText('Connect two cards')
  await page.getByRole('textbox', { name: 'Relationship label' }).fill('Buys books in')
  await page.keyboard.press('Enter')

  await expect(editor.tourStep).toHaveText('Move a card')
  await editor.expectTourPointsAt(editor.element('Customer'))
  await editor.tourPress('Next')

  await expect(editor.tourStep).toHaveText('Arrange')
  await editor.expectTourPointsAt(editor.arrangeButton)
  await editor.arrange()
  // The step is done once Arrange is: on a busy machine the engine takes 5.4 to 6.1 s for the
  // example (probe 2026-12-11, WebKit with 16 busy processes), past the 5 s an expect waits; the
  // tour then goes on as it should. As J126 does, the end of Arrange is waited for first.
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 })

  await expect(editor.tourStep).toHaveText('Undo and redo')
  await editor.expectTourPointsAt(page.getByRole('button', { name: 'Undo', exact: true }), page.getByRole('button', { name: 'History' }))
  await editor.openHistory()

  // The history itself: the tour stays while it is tried, and the diagram shows itself as it was.
  await expect(editor.tourStep).toHaveText('The history')
  await editor.expectTourPointsAt(page.getByRole('complementary', { name: 'History' }))
  await editor.changes.filter({ hasText: 'Loaded the example' }).getByRole('button').click()
  await expect(editor.element('Gift Cards')).toHaveCount(0)
  await expect(editor.tourStep).toHaveText('The history')
  // On with the tour: back to now, and the history makes room again.
  await editor.tourPress('Next')
  await expect(editor.element('Gift Cards')).toBeVisible()
  await expect(editor.timeline).toHaveCount(0)

  // The steps that only show something: each with its light on what it is about.
  await expect(editor.tourStep).toHaveText('Find anything')
  await editor.expectTourPointsAt(page.getByRole('button', { name: 'Search' }))
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Work on a card')
  await editor.expectTourPointsAt(editor.element('Web Shop'))
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Select several cards')
  await editor.expectTourPointsAt(page.getByRole('toolbar', { name: 'Diagram tools' }))
  await editor.tourPress('Next')
  // The deployment view of the example, whole: frames inside frames, a frame in the light.
  await expect(editor.tourStep).toHaveText('Frames inside frames')
  await expect(editor.title).toHaveText('Overview - Deployment')
  await editor.expectTourPointsAt(editor.group('Amazon EKS'))
  for (const frame of ['Amazon Web Services', 'eu-central-1', 'Amazon EKS', 'Amazon RDS']) {
    await expect.poll(() => editor.onScreen(editor.group(frame)), frame).toBe(true)
  }
  await expectShownWhole(editor.element('Shop API'))
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('The canvas')
  await expect(editor.title).toHaveText('Overview')
  // A touch screen without a keyboard has no keys to list: the light ends at "Fit to screen".
  await editor.expectTourPointsAt(page.getByRole('button', { name: 'Zoom out' }), page.getByRole('button', { name: hasTouch ? 'Fit to screen' : 'Keyboard shortcuts' }))
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('The File menu')
  await editor.expectTourPointsAt(editor.fileButton)
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Themes')
  await editor.expectTourPointsAt(editor.moreButton)
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Work together')
  await editor.expectTourPointsAt(editor.fileButton)
  await editor.tourPress('Next')
  await expect(editor.tourStep).not.toHaveText('Work together')
  const agent = (await editor.tourStep.innerText()) === 'Work with an agent'
  expect(steps).toBe(21 + (agent ? 1 : 0))
  // There where the app has "Connect agent", and only there.
  await expect(page.getByRole('button', { name: 'Connect agent' })).toHaveCount(agent ? 1 : 0)
  if (agent) {
    await editor.expectTourPointsAt(page.getByRole('button', { name: 'Connect agent' }))
    await expect(editor.tour).toContainText('MCP')
    await editor.tourPress('Next')
  }
  await expect(editor.tourStep).toHaveText('Where your diagrams are')
  await expect(editor.tour).toContainText(`Step ${steps} of ${steps}`)
  await editor.expectTourPointsAt(editor.workspace)
  await editor.tourPress('Next')

  await expect(editor.tourStep).toHaveText('That is the tour')
  await editor.tourPress('Done')
  await expect(editor.tour).toHaveCount(0)
  // What was done on the way stays.
  await expect(editor.element('Gift Cards')).toBeVisible()
  // (Its label waits, zoomed far out, until a card at its end is selected: the line is there.)
  await expect(editor.relationship('Buys books in')).toHaveCount(1)

  // It was seen: it does not come again.
  await page.reload()
  await expect(editor.element('Gift Cards')).toBeVisible()
  await expect(editor.tour).toHaveCount(0)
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
  await editor.expectTourPointsAt(editor.selectedCardButton('Open'))

  await editor.tourPress('Next')
  await editor.tourPress('Next')
  // The flow is opened for who does not open it; "Back" from the step after it opens it again.
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Tell a flow')
  await expect(editor.title).toHaveText('Web Shop - Shop API - Checkout')
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('The way back')
  await expect(editor.title).toHaveText('Web Shop')
  await editor.tourPress('Back')
  await expect(editor.title).toHaveText('Web Shop - Shop API - Checkout')
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('The way back')
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Add a shape')
  await expect(editor.title).toHaveText('Overview')

  // The history is opened for who does not open it, and closed again behind its step.
  for (const name of ['Add an existing object', 'Connect two cards', 'Move a card', 'Arrange', 'Undo and redo']) {
    await editor.tourPress('Next')
    await expect(editor.tourStep).toHaveText(name)
  }
  await expect(editor.timeline).toHaveCount(0)
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('The history')
  await expect(editor.timeline).toBeVisible()
  await editor.tourPress('Back')
  await expect(editor.tourStep).toHaveText('Undo and redo')
  await expect(editor.timeline).toHaveCount(0)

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

test('J63 A reload in the middle of the tour goes on at the step it was at', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.tourPress('Start the tour')
  await editor.tourPress('Next')
  await editor.tourPress('Next')
  await expect(editor.tourStep).toHaveText('Several views of one box')

  await page.reload()
  await expect(editor.tourStep).toHaveText('Several views of one box')
  await expect(editor.title).toHaveText('Web Shop')
  await editor.tourPress('End the tour')
  await page.reload()
  await expect(editor.element('Shop API')).toBeVisible()
  await expect(editor.tour).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
