import { test, expect } from './fixtures.ts'

// J3 Open a box and go back: docs/journeys.md#j3-open-a-box-and-go-back
test('J3 Any box opens to the diagram inside it, and the breadcrumb leads back', async ({ editor, page }) => {
  await editor.open()
  await expect(editor.title).toHaveText('Overview')
  await editor.addElement('Software System', 'Online Shop')
  // The magnifier is grey while nothing is inside a box, in ink once something is (J154: green was
  // the Infrastructure Node's).
  const INK = await page.locator('body').evaluate((body) => getComputedStyle(body).color)
  await expect(editor.openButton('Online Shop')).not.toHaveCSS('color', INK)
  await expect(editor.openButton('Online Shop')).toHaveAccessibleName('Open Online Shop')
  await expect(editor.openButton('Online Shop').getByTestId('has-parts')).toHaveCount(0)

  // Straight inside: the box is the frame there, not a card.
  await editor.drillDown('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.breadcrumb).toContainText('Online Shop')
  await expect(editor.boundary).toContainText('Online Shop')
  await expect(editor.element('Online Shop')).toHaveCount(0)
  // Empty, it says what is missing and how to give it parts.
  await expect(editor.page.getByText('Nothing inside "Online Shop" yet. "Add shape" below gives it parts.')).toBeVisible()
  // The keyboard goes on from the frame, and a screen reader hears where it is (WCAG 2.4.3).
  await expect(editor.boundary).toBeFocused()
  await expect(editor.announcement).toHaveText('Opened Online Shop, nothing inside yet')
  await editor.addElement('Container', 'Web App')

  // Any kind inside any kind, as deep as wanted: a person and a plain box in the container, a box
  // in the box. A person is someone, not a thing with parts: it does not open.
  await editor.drillDown('Web App')
  // A container's diagram names its system first (J93).
  await expect(editor.title).toHaveText('Web App')
  await editor.addElement('Person', 'Operator')
  await expect(editor.element('Operator').getByRole('button', { name: /^Open/ })).toHaveCount(0)
  await editor.addElement('Box', 'Runbook')
  await editor.drillDown('Runbook')
  await expect(editor.title).toHaveText('Runbook')
  await editor.addElement('Box', 'Checklist')
  await expect(editor.breadcrumb).toHaveText(/Overview.*Online Shop.*Web App.*Runbook/)
  // Each way back can be pressed: no button of the top bar lies on it, on a tablet neither.
  for (const level of ['Overview', 'Online Shop', 'Web App']) {
    expect(await editor.reachable(editor.breadcrumb.getByRole('link', { name: level })), level).toBe(true)
  }

  await editor.backTo('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.element('Web App')).toBeVisible()
  // Back up, the keyboard is on the box it came out of.
  await expect(editor.element('Web App')).toBeFocused()
  await expect(editor.announcement).toHaveText('Back on Online Shop')
  await expect(editor.element('Runbook')).toHaveCount(0)

  await editor.backTo('Overview')
  await expect(editor.title).toHaveText('Overview')
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.openButton('Online Shop')).toHaveCSS('color', INK)
  await expect(editor.element('Web App')).toHaveCount(0)
  // Not by colour alone: a mark on the magnifier, its name and the key say it too.
  await expect(editor.openButton('Online Shop')).toHaveAccessibleName('Open Online Shop, 1 part')
  await expect(editor.openButton('Online Shop').getByTestId('has-parts')).toBeVisible()
  await expect(editor.canvas.getByTestId('key-parts')).toHaveText('Has parts')

  // From the keyboard: the card with the focus shows it, Enter opens it and Alt+↑ goes back up.
  // A card is one stop of Tab: its magnifier is not one, Enter opens the card.
  await expect(editor.openButton('Online Shop')).toHaveAttribute('tabindex', '-1')
  // Tab away and back: focus that came by the keyboard, in every browser.
  await editor.element('Online Shop').focus()
  await editor.page.keyboard.press('Tab')
  await editor.page.keyboard.press('Shift+Tab')
  await expect(editor.element('Online Shop')).toBeFocused()
  await expect(editor.element('Online Shop')).toHaveCSS('outline-style', 'solid')
  // In the ink of the page, 2 px of the screen however the diagram is zoomed (WCAG 1.4.11: 3:1).
  const ring = await editor.element('Online Shop').evaluate((card) => {
    const probe = document.body.appendChild(document.createElement('span'))
    probe.style.color = 'var(--foreground)'
    const ink = getComputedStyle(probe).color
    probe.remove()
    const zoom = Number(getComputedStyle(card.closest('.vue-flow')!).getPropertyValue('--zoom'))
    return { ink, colour: getComputedStyle(card).outlineColor, onScreen: Math.round(parseFloat(getComputedStyle(card).outlineWidth) * zoom * 10) / 10 }
  })
  expect(ring.colour).toBe(ring.ink)
  expect(ring.onScreen).toBeCloseTo(2, 0)
  await editor.page.keyboard.press('Enter')
  await expect(editor.title).toHaveText('Online Shop')
  // Opened: the keyboard is on its first part, and the level is said.
  await expect(editor.element('Web App')).toBeFocused()
  await expect(editor.announcement).toHaveText('Opened Online Shop, 1 part')
  await editor.page.keyboard.press('Alt+ArrowUp')
  await expect(editor.title).toHaveText('Overview')
  await expect(editor.element('Online Shop')).toBeFocused()
  await expect(editor.announcement).toHaveText('Back on Overview')
})

test('J3 The cards are one stop of Tab, the arrow keys go between them', async ({ editor, hasTouch }) => {
  test.skip(hasTouch, 'The keyboard\'s: a touch screen has none at hand')
  await editor.open()
  // Described: a card with a hint (J87) has its marker as a stop of its own.
  await editor.addElement('Software System', 'Online Shop', { description: 'Sells books' })
  await editor.addElement('Software System', 'Billing', { description: 'Sends invoices' })
  await editor.clickCanvas()
  await editor.element('Online Shop').focus()
  // Tab leaves the cards (J174): "Billing" is no stop of its own.
  await editor.page.keyboard.press('Tab')
  await expect(editor.element('Billing')).not.toBeFocused()
  await expect(editor.element('Online Shop')).not.toBeFocused()
  await editor.element('Online Shop').focus()
  const [shop, billing] = [(await editor.element('Online Shop').boundingBox())!, (await editor.element('Billing').boundingBox())!]
  await editor.page.keyboard.press(billing.x > shop.x ? 'ArrowRight' : 'ArrowDown')
  await expect(editor.element('Billing')).toBeFocused()
})

test('J3 A box with nothing inside opens fitted, its frame out of the corner and clear of the title', async ({ editor, page }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Recommendations')).toBeVisible()
  // On an upright tablet the fit leaves it beside the part that reads (#78).
  await editor.dragIntoSight('Recommendations')
  await editor.drillDown('Recommendations')
  await expect(editor.title).toHaveText('Recommendations')
  // The frame is out of the top left corner the Overview's zoom left it in, nothing under the title.
  const canvas = (await editor.canvas.boundingBox())!
  await expect
    .poll(async () => {
      const frame = (await editor.boundary.boundingBox())!
      return frame.x + frame.width / 2 > canvas.x + canvas.width / 4 && frame.y + frame.height / 2 > canvas.y + canvas.height / 4
    })
    .toBe(true)
  expect(await editor.outOfSight(await editor.cards.all(), { title: page.getByRole('heading', { level: 2 }) })).toEqual([])
})

test('J3 An empty box with boxes around it says so in its frame, and Enter on a box goes to its first part', async ({ editor, page }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Recommendations')).toBeVisible()
  // On an upright tablet the fit leaves it beside the part that reads (#78).
  await editor.dragIntoSight('Recommendations')
  await editor.drillDown('Recommendations')
  await expect(editor.title).toHaveText('Recommendations')
  // Its neighbours stand around it, its frame is empty: the frame says so, inside it.
  const said = page.getByText('Nothing inside "Recommendations" yet. "Add shape" below gives it parts.')
  await expect(said).toBeVisible()
  const [text, frame] = [(await said.boundingBox())!, (await editor.boundary.boundingBox())!]
  expect(text.x).toBeGreaterThanOrEqual(frame.x)
  expect(text.y).toBeGreaterThanOrEqual(frame.y)
  expect(text.x + text.width).toBeLessThanOrEqual(frame.x + frame.width)
  expect(text.y + text.height).toBeLessThanOrEqual(frame.y + frame.height)
  await expect(editor.boundary).toBeFocused()

  // "Web Shop" has a neighbour from outside ("Customer") first on its diagram: Enter goes to a part.
  await editor.backTo('Overview')
  await editor.element('Web Shop').focus()
  await page.keyboard.press('Enter')
  await expect(editor.title).toHaveText('Web Shop')
  const focused = page.locator('.vue-flow__node:focus')
  await expect(focused).toHaveCount(1)
  await expect(focused).not.toHaveAccessibleName('Customer')
  const [part, around] = [(await focused.boundingBox())!, (await editor.boundary.boundingBox())!]
  expect(part.x).toBeGreaterThanOrEqual(around.x)
  expect(part.y).toBeGreaterThanOrEqual(around.y)
  expect(part.x + part.width).toBeLessThanOrEqual(around.x + around.width)
  expect(part.y + part.height).toBeLessThanOrEqual(around.y + around.height)
})

test.describe('on a screen 1024 wide', () => {
  test.use({ viewport: { width: 1024, height: 768 } })

  test('J3 The breadcrumb names the open box whole, before the levels above it and the workspace', async ({ editor, page }) => {
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.element('Web Shop')).toBeVisible()
    await editor.drillDown('Web Shop')
    await expect(editor.title).toHaveText('Web Shop')
    // Whole (#70): before, the buttons of the bar left it no room at all.
    await expect(editor.openLevel).toHaveText('Web Shop')
    await expect(editor.openLevel).toBeVisible()
    await expect.poll(() => editor.whole(editor.openLevel)).toBe(true)
    // The way back keeps room to be pressed.
    expect(await editor.reachable(editor.breadcrumb.getByRole('link', { name: 'Overview' }))).toBe(true)

    // Three levels: the levels above shorten first, the open one stays named.
    await editor.drillDown('Shop API')
    await editor.expectOpenBoxNamed('Shop API')
    for (const level of ['Overview', 'Web Shop']) {
      expect(await editor.reachable(editor.breadcrumb.getByRole('link', { name: level })), level).toBe(true)
    }

  })

  test('J3 However deep the open box and however long the names, the screen names it', async ({ editor, page }) => {
    await editor.open()
    // Four levels of long names: where the bar has no room for the open one, the title over the canvas says it.
    const names = ['Customer Notification Platform', 'Delivery Window Scheduling Service', 'Carrier Handover Rules Engine']
    for (const name of names) {
      await editor.addElement('Box', name)
      await editor.drillDown(name)
      await editor.expectOpenBoxNamed(name)
    }
    // The levels above stay a way back, and nothing of the bar runs off the screen.
    for (const level of ['Overview', ...names.slice(0, -1)]) {
      expect(await editor.reachable(editor.breadcrumb.getByRole('link', { name: level })), level).toBe(true)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024)
  })
})

test.describe('on an upright tablet', () => {
  test.use({ viewport: { width: 834, height: 1194 } })

  test('J3 The bar holds still whatever the open box is called, its workspace name long', async ({ editor, page }) => {
    await editor.open()
    await editor.newWorkspace('The C4 model: your system')
    // Names of many widths, each a fraction of a pixel apart from a whole one: where the bar gives
    // the open box's name its room by shortening the workspace's, the room is measured as the name
    // is wide, not as wide as the bar cuts it, or the two take turns each frame and nothing on the
    // bar can be pressed (#118, J120 on a tablet).
    const names = ['Allotment Booking', 'Library Website', 'Loans Store', 'Mail Service', 'Ride Platform', 'Payments Gateway', 'Stock Ledger', 'Carrier Rules', 'Bike Share Docks', 'Member Accounts']
    await editor.addElement('Box', names[0]!)
    for (const [i, name] of names.entries()) {
      if (i > 0) await editor.rename(names[i - 1]!, name)
      await editor.drillDown(name)
      await editor.expectOpenBoxNamed(name)
      const frames = await page.evaluate(async () => {
        const bar = document.querySelector('button[aria-label^="Workspace:"]')!
        const seen = new Set<string>()
        for (let frame = 0; frame < 8; frame++) {
          await new Promise((next) => requestAnimationFrame(next))
          const { x, width } = bar.getBoundingClientRect()
          seen.add(`${x} ${width}`)
        }
        return [...seen]
      })
      expect(frames, `the workspace's name holds still beside "${name}"`).toHaveLength(1)
      await editor.backTo('Overview')
    }
  })
})
