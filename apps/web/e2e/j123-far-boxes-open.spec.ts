import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import { DiagramEditor } from './pages/editor.ts'
import type { DiagramEditor as Editor } from './pages/editor.ts'
import { device } from './support/device.ts'
import { LOOKED_AT } from './support/viewer.ts'

// J123 Far out, a box with parts says so and opens: docs/journeys.md#j123-far-out-a-box-with-parts-says-so-and-opens
test('J123 Far out, a box with parts has a badge to press, and a double-click opens it', async ({ editor, page, consoleErrors }) => {
  test.skip(device() === 'phone', 'The phone runs only the line labels\' test of J123')
  await page.setViewportSize({ width: 1440, height: 900 })
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  await editor.fitToScreen()
  await editor.expectFarOut()

  // "Web Shop" has parts: a badge at its bottom left corner, 24 px of the screen at the least, that opens it.
  const badge = editor.openButton('Web Shop')
  await expect(badge).toBeVisible()
  await expect(badge).toHaveAccessibleName(/^Open Web Shop, \d+ parts$/)
  const size = (await badge.boundingBox())!
  // A hair less for rounding at a fractional zoom.
  expect(size.width).toBeGreaterThanOrEqual(23.9)
  expect(size.height).toBeGreaterThanOrEqual(23.9)
  // It covers neither the kind's chip nor the name.
  const chip = (await (await editor.kindSignOf(editor.element('Web Shop'))).boundingBox())!
  const name = (await editor.nameLook(editor.element('Web Shop'))).box
  for (const other of [chip, name]) {
    const apart = size.x >= other.x + other.width || other.x >= size.x + size.width || size.y >= other.y + other.height || other.y >= size.y + size.height
    expect(apart).toBe(true)
  }

  // The card's own tools keep 24 px of the screen out here too, over its top edge.
  await editor.element('Analytics').hover()
  const tools = editor.element('Analytics').getByRole('button', { name: 'More actions' }).locator('..')
  await expect(tools).toBeVisible()
  for (const button of await tools.getByRole('button').all()) {
    const each = (await button.boundingBox())!
    expect(each.width, (await button.getAttribute('aria-label')) ?? '').toBeGreaterThanOrEqual(23.9)
    expect(each.height, (await button.getAttribute('aria-label')) ?? '').toBeGreaterThanOrEqual(23.9)
  }
  // Selected, the bar over it has their actions, and they wait (J169).
  await editor.element('Analytics').click()
  const bar = page.getByRole('toolbar', { name: 'Selected card' })
  await expect(bar.getByRole('button', { name: 'Edit' })).toBeVisible()
  await expect(tools).toBeHidden()

  // A double-click on a box with parts opens it, on its name too.
  await editor.nameOf(editor.element('Web Shop')).dblclick()
  await expect(editor.title).toHaveText('Web Shop')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveCount(0)
  await editor.backTo('Overview')

  // On a box without parts a double-click writes as before: its name, on the name.
  await editor.nameOf(editor.element('Recommendations')).dblclick()
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor.title).toHaveText('Overview')

  // The badge opens the box it is on.
  await editor.fitToScreen()
  await badge.click()
  await expect(editor.title).toHaveText('Web Shop')
  expect(consoleErrors).toEqual([])
})

test('J123 What opens a box is pressed on its card and on its sign, and no further beside them, near and far out', async ({ editor, page, consoleErrors }, testInfo) => {
  test.skip(device() === 'phone', 'The phone runs only the line labels\' test of J123')
  // Far out a chip on its corner opens the first, and a badge the last; the middle one has neither.
  await editor.open()
  await editor.addElement('Software System', 'Shop')
  await editor.addElement('Box', 'Plain')
  await editor.addElement('Software System', 'Bank')
  await editor.drillDown('Bank')
  await editor.addElement('Container', 'Ledger')
  await editor.backTo('Overview')
  // On the canvas that paints a view: the editor's own, or the viewer's.
  const { url, parts } = LOOKED_AT.find(({ painted }) => painted)!
  let on = editor
  if (url !== undefined) {
    const file = testInfo.outputPath('bank.json')
    await (await editor.exportAs('Viewer')).saveAs(file)
    await page.route(`${url}/bank.json`, (route) => route.fulfill({ contentType: 'application/json', path: file }))
    await page.goto(`${url}/viewer.html?src=bank.json`)
    on = new DiagramEditor(page, parts)
    await expect(on.element('Shop')).toBeVisible()
  }
  const steps = async (name: string, more: () => Promise<boolean>) => {
    while (await more()) {
      const before = await on.zoom()
      await page.getByRole('button', { name, exact: true }).click()
      await expect.poll(() => on.zoom()).not.toBe(before)
    }
  }
  const finger = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  await steps('Zoom in', async () => (await on.zoom()) < 0.9)
  for (const zoom of [undefined, 0.85, 0.67, 0.45, 0.3]) {
    if (zoom !== undefined) await steps('Zoom out', async () => (await on.zoom()) > zoom)
    for (const name of ['Shop', 'Plain', 'Bank']) {
      await expect(async () => {
        const { beside, size } = await on.openReach(name)
        // To half a pixel, and as much again for what a screen makes of one.
        expect(beside, `${name} at ${await on.zoom()}, px beside it`).toBeLessThanOrEqual(1.5)
        // Far out a finger has the bar over the card too; the furthest out a sign shrinks with its card.
        const least = zoom === undefined && finger ? 44 : (await on.zoom()) > 0.31 ? 23 : 20
        expect(Math.min(size.width, size.height), `${name} at ${await on.zoom()}, px across`).toBeGreaterThanOrEqual(least)
        // By itself too, not only with what is around it: it is this that is pressed and let go of.
        if ((await on.zoom()) > 0.31) expect(Math.round((await on.openButton(name).boundingBox())!.width), `${name} at ${await on.zoom()}, px of its own`).toBe(24)
      }).toPass({ timeout: 10_000 })
    }
  }
  expect(consoleErrors).toEqual([])
})

test('J123 Nearer, a card\'s tools float over its top edge on a paper chip, 24 px of the screen each', async ({ editor, page, consoleErrors }) => {
  test.skip(device() === 'phone', 'The phone runs only the line labels\' test of J123')
  await editor.open()
  await page.getByRole('button', { name: 'Add shape' }).click()
  await page.getByRole('searchbox', { name: 'Search shapes' }).fill('database')
  await page.getByRole('list', { name: 'Shapes found' }).getByRole('listitem', { name: 'Add Database', exact: true }).click()
  await page.getByRole('textbox', { name: 'Title' }).fill('Orders DB')
  await page.keyboard.press('Enter')
  const card = editor.element('Orders DB')
  await expect(card).toBeVisible()
  await editor.clickCanvas()
  await card.hover()
  const tools = card.getByRole('button', { name: 'Edit' }).locator('..')
  await expect(tools).toBeVisible()
  // Above the card, not on the outline's lines: its bottom at the card's top edge, give or take a few pixels.
  const [row, box] = [(await tools.boundingBox())!, (await card.boundingBox())!]
  expect(row.y + row.height).toBeLessThanOrEqual(box.y + 6)
  // On paper: the card's ground and a shadow under it.
  expect(await tools.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
  expect(await tools.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe('none')
  for (const button of await tools.getByRole('button').all()) {
    const size = (await button.boundingBox())!
    expect(size.width, await button.getAttribute('aria-label') ?? '').toBeGreaterThanOrEqual(23.9)
    expect(size.height, await button.getAttribute('aria-label') ?? '').toBeGreaterThanOrEqual(23.9)
  }
  // From the card up onto the chip the tools stay: the pointer reaches them.
  await card.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByRole('form', { name: /Edit/ })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J123 A card\'s tools go under it where the title lies over the place above it', async ({ editor, page, consoleErrors, hasTouch }) => {
  test.skip(device() === 'phone', 'The phone runs only the line labels\' test of J123')
  test.skip(hasTouch, 'A finger does not point at a card')
  await editor.open()
  const notes = await editor.addElement('Box', 'Notes')
  const title = page.getByRole('heading', { level: 2 })
  const [card, heading] = [(await notes.boundingBox())!, (await title.boundingBox())!]
  await editor.move('Notes', { x: heading.x + 40 - card.x, y: heading.y - card.y })
  await editor.clickCanvas()
  // Its top edge in the title's row: no room for the tools above it.
  expect((await notes.boundingBox())!.y).toBeLessThan(heading.y + heading.height + 36)
  await notes.hover()
  const tools = notes.getByRole('button', { name: 'Edit' }).locator('..')
  await expect(tools).toBeVisible()
  const [row, box] = [(await tools.boundingBox())!, (await notes.boundingBox())!]
  expect(row.y).toBeGreaterThanOrEqual(box.y + box.height)
  await notes.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByRole('form', { name: /Edit/ })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

// Far out, the labels of a selected card's lines are shown at 11 px of the screen: each lies on
// no card's name and on no other label. Where it has no room it says its words without the
// technology, or waits and is said in the bar over the card (#69).
async function selectFar(editor: Editor, page: Page, hasTouch: boolean, card: string) {
  // On a phone the example and an opened box come in as "Fit to screen" shows them: the part
  // that reads, the people and the boxes with parts (#78).
  if (device() !== 'phone') await editor.fitToScreen()
  await editor.expectFarLabels()
  // The part that reads may leave the card beside it (#78).
  await editor.dragIntoSight(card)
  await (hasTouch ? editor.element(card).tap() : editor.element(card).click())
  await expect(page.getByRole('toolbar', { name: 'Selected card' })).toBeVisible()
  // Each of its lines says what it is for: on the screen, or in the bar.
  await expect.poll(() => editor.linesUnsaid(card)).toEqual([])
  await expect.poll(() => editor.lineLabelClashes()).toEqual([])
}

const screens = [{ width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]
test.describe('J123 line labels', () => {
  // The key as a browser that never touched it shows it: folded on a narrow screen, where open it
  // lay over the Shop API on a phone.
  test.use({ keyOpened: false })
  for (const screen of [...screens, undefined]) {
    const at = screen ? `at ${screen.width}x${screen.height}` : 'on a touch screen'
    test(`J123 Far out ${at}, a selected card's line labels lie on no name and on no other label`, async ({ editor, page, hasTouch, consoleErrors }) => {
      test.skip(screen ? hasTouch : !hasTouch, screen ? 'The screen sizes are a desktop\'s' : 'A touch screen\'s own size')
      if (screen) await page.setViewportSize(screen)
      await editor.open()
      const example = page.getByRole('button', { name: 'Open the bookshop example' })
      await (hasTouch ? example.tap() : example.click())
      await expect(editor.element('Web Shop')).toBeVisible()
      await selectFar(editor, page, hasTouch, 'Web Shop')

      // Inside the Web Shop, its Shop API.
      const open = page.getByRole('toolbar', { name: 'Selected card' }).getByRole('button', { name: 'Open' })
      await (hasTouch ? open.tap() : open.click())
      await expect(editor.title).toHaveText('Web Shop')
      await expect(editor.element('Shop API')).toBeVisible()
      await selectFar(editor, page, hasTouch, 'Shop API')
      expect(consoleErrors).toEqual([])
    })
  }
})

// Far out the badge of a box with parts lies on no letter of its name, on any screen: in the
// overview, where "Order Management" takes two lines, and inside the Web Shop (#74).
test.describe('J123 badges', () => {
  test.use({ keyOpened: false })
  for (const screen of [...screens.slice(0, 2), undefined]) {
    const at = screen ? `at ${screen.width}x${screen.height}` : 'on a touch screen'
    test(`J123 Far out ${at}, the badge of a box with parts lies on no letter of its name`, async ({ editor, page, hasTouch, consoleErrors }) => {
      test.skip(screen ? hasTouch : !hasTouch, screen ? 'The screen sizes are a desktop\'s' : 'A touch screen\'s own size')
      if (screen) await page.setViewportSize(screen)
      await editor.open()
      const example = page.getByRole('button', { name: 'Open the bookshop example' })
      await (hasTouch ? example.tap() : example.click())
      await expect(editor.element('Web Shop')).toBeVisible()
      // On a phone the example comes in as "Fit to screen" shows it (#78).
      if (device() !== 'phone') await editor.fitToScreen()
      await editor.expectFarOut()
      await expect(await editor.hasParts('Order Management')).toBeVisible()
      await expect.poll(() => editor.badgesOnNames()).toEqual([])

      const open = editor.openButton('Web Shop')
      await (hasTouch ? open.tap() : open.click())
      await expect(editor.title).toHaveText('Web Shop')
      await expect(await editor.hasParts('Shop API')).toBeVisible()
      await expect.poll(() => editor.badgesOnNames()).toEqual([])
      expect(consoleErrors).toEqual([])
    })
  }
})

// Far out, the bar over a selected card stands beside it, at most 24 px off, where it may lie over
// lines and their labels but on no other card's name; where nothing is that near, its first line
// starts with the card's name (#73). With a pointer it keeps its words however low the screen
// (#75). On a phone, where the whole Web Shop leaves it little room, it takes the toolbar's row and
// names the card there (#83).
async function barBeside(editor: Editor, card: string) {
  if (device() === 'phone') {
    // The toolbar as it stands, given way to the bar.
    const row = await editor.toolbarPlace.evaluate((tools) => {
      const { x, y, width, height } = tools.getBoundingClientRect()
      return { x, y, width, height }
    })
    await expect.poll(() => editor.selectedCardBarInRow(row, 80)).toEqual([])
    await expect.poll(async () => (await editor.selectedCardBar(card))?.first ?? '').toMatch(new RegExp(`^${card}\\b`))
    return
  }
  await expect
    .poll(async () => {
      const bar = await editor.selectedCardBar(card)
      if (!bar) return ['not placed']
      return [...(bar.gap > 24 && !bar.first.startsWith(card) ? [`${bar.gap} px off, its first line "${bar.first}"`] : []), ...bar.onNames.map((name) => `on the name "${name}"`)]
    })
    .toEqual([])
}

test.describe('J123 the bar over a selected card', () => {
  test.use({ keyOpened: false })
  for (const screen of [...screens, { width: 1280, height: 650 }, undefined]) {
    const at = screen ? `at ${screen.width}x${screen.height}` : 'on a touch screen'
    test(`J123 Far out ${at}, the bar over a selected card stands beside it or names it`, async ({ editor, page, hasTouch, consoleErrors }) => {
      test.skip(screen ? hasTouch : !hasTouch, screen ? 'The screen sizes are a desktop\'s' : 'A touch screen\'s own size')
      if (screen) await page.setViewportSize(screen)
      await editor.open()
      const example = page.getByRole('button', { name: 'Open the bookshop example' })
      await (hasTouch ? example.tap() : example.click())
      await expect(editor.element('Web Shop')).toBeVisible()
      if (device() !== 'phone') await editor.fitToScreen()
      await editor.expectFarOut()
      await (hasTouch ? editor.element('Web Shop').tap() : editor.element('Web Shop').click())
      await barBeside(editor, 'Web Shop')

      const bar = page.getByRole('toolbar', { name: 'Selected card' })
      await (hasTouch ? bar.getByRole('button', { name: 'Open' }).tap() : bar.getByRole('button', { name: 'Open' }).click())
      await expect(editor.title).toHaveText('Web Shop')
      await expect(editor.element('Shop API')).toBeVisible()
      if (device() !== 'phone') await editor.fitToScreen()
      // On a phone the whole Web Shop, which leaves the bar little room: zoomed out past where a fit
      // stops, as it came in before #78.
      if (device() === 'phone') {
        const zoom = () => editor.zoom()
        while ((await zoom()) > 0.2) await page.getByRole('button', { name: 'Zoom out' }).tap()
      }
      await editor.dragIntoSight('Shop API')
      await (hasTouch ? editor.element('Shop API').tap() : editor.element('Shop API').click())
      await barBeside(editor, 'Shop API')
      expect(consoleErrors).toEqual([])
    })
  }

  test('J123 Far out on a low laptop, the bar keeps the words of its buttons', async ({ editor, page, hasTouch, consoleErrors }) => {
    test.skip(hasTouch, 'A screen with a pointer')
    await page.setViewportSize({ width: 1280, height: 650 })
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.element('Web Shop')).toBeVisible()
    await editor.fitToScreen()
    await editor.expectFarOut()
    // A card whose bar with words has a place beside it: the Web Shop's bar has a row more since
    // its label "Gets suggestions from" waits rather than stand off its line (#79), and with words
    // finds no place beside it here, where with signs alone it does (#75).
    await editor.element('Analytics').click()
    const edit = page.getByRole('toolbar', { name: 'Selected card' }).getByRole('button', { name: 'Edit' })
    await expect(edit).toBeVisible()
    // The word itself on the screen, not only the button's name.
    await expect.poll(async () => (await edit.getByText('Edit', { exact: true }).boundingBox())?.width ?? 0).toBeGreaterThan(16)
    expect(consoleErrors).toEqual([])
  })

  // Inside the Web Shop as a fit shows it on a touch screen, the Shop API among its parts: on a
  // phone no place beside it or further off is clear of the cards around it, and the bar docks
  // where it lies on no other card's name (#82).
  test('J123 Far out on a touch screen, inside a box as a fit shows it, the bar lies on no other card\'s name', async ({ editor, page, hasTouch, consoleErrors }) => {
    test.skip(!hasTouch, 'A touch screen\'s own size')
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
    await expect(editor.element('Web Shop')).toBeVisible()
    await editor.element('Web Shop').focus()
    await page.keyboard.press('Enter')
    await expect(editor.title).toHaveText('Web Shop')
    await page.getByRole('button', { name: 'Fit to screen' }).tap()
    await editor.expectFarOut()
    await editor.dragIntoSight('Shop API')
    await editor.element('Shop API').tap()
    await barBeside(editor, 'Shop API')
    expect(consoleErrors).toEqual([])
  })

  // On a phone the part a fit shows leaves no room near a card: the bar takes the toolbar's row,
  // names the card there, and lies on no button that shows and on no card's name the toolbar left
  // in sight. The toolbar gives way to it, and comes back where it was when the card is let go,
  // by Escape or by a tap on the empty canvas (#83). Docked, it lay over the key and the status.
  test('J123 Far out on a phone, the bar over a selected card takes the toolbar\'s row', async ({ editor, page, consoleErrors }) => {
    test.skip(device() !== 'phone', 'A phone\'s own row')
    const tools = page.getByRole('toolbar', { name: 'Diagram tools' })
    const bar = page.getByRole('toolbar', { name: 'Selected card' })
    // The bottom row of the canvas: the toolbar's 80 px (fit.ts TOOLBAR_HEIGHT).
    const ROW = 80
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
    await expect(editor.element('Web Shop')).toBeVisible()
    await editor.expectFarOut()
    const inRow = async (card: string) => {
      await expect(tools).toBeVisible()
      const row = (await tools.boundingBox())!
      await editor.element(card).tap()
      await expect(bar).toBeVisible()
      await expect(tools).toBeHidden()
      await expect.poll(() => editor.selectedCardBarInRow(row, ROW)).toEqual([])
      await expect.poll(async () => (await editor.selectedCardBar(card))?.first ?? '').toMatch(new RegExp(`^${card}\\b`))
      // It takes presses a moment after it came (J79).
      await expect.poll(() => editor.reachable(bar.getByRole('button', { name: 'Edit' })), { message: 'Edit takes a press' }).toBe(true)
      return row
    }
    const back = async (row: { x: number; y: number; width: number; height: number }) => {
      await expect(bar).toHaveCount(0)
      await expect(tools).toBeVisible()
      expect(await tools.boundingBox()).toEqual(row)
    }

    const row = await inRow('Customer')
    await page.keyboard.press('Escape')
    await back(row)

    // Inside the Web Shop, as a fit shows it: no place near the Shop API is clear of its neighbours.
    await editor.element('Web Shop').focus()
    await page.keyboard.press('Enter')
    await expect(editor.title).toHaveText('Web Shop')
    await page.getByRole('button', { name: 'Fit to screen' }).tap()
    await editor.expectFarOut()
    await editor.dragIntoSight('Shop API')
    const inside = await inRow('Shop API')
    await editor.tapEmptyCanvas()
    await back(inside)
    expect(consoleErrors).toEqual([])
  })

  // In the toolbar's row the bar holds what the toolbar held for the card: Delete, as the quick
  // menu's (J34), and a way to let the card go, which brings the toolbar back at once (#83).
  test('J123 Far out on a phone, the bar in the toolbar\'s row deletes the card and lets it go', async ({ editor, page, consoleErrors }) => {
    test.skip(device() !== 'phone', 'A phone\'s own row')
    const tools = page.getByRole('toolbar', { name: 'Diagram tools' })
    const bar = page.getByRole('toolbar', { name: 'Selected card' })
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
    await expect(editor.element('Web Shop')).toBeVisible()
    await editor.expectFarOut()
    const row = (await tools.boundingBox())!
    const select = async () => {
      await editor.element('Customer').tap()
      await expect(tools).toBeHidden()
      // Its buttons, the new ones too, a thumb's size and on nothing in sight; the card's name shown whole.
      await expect.poll(() => editor.selectedCardBarInRow(row, 80)).toEqual([])
      for (const name of ['Delete', 'Done with Customer']) {
        const button = bar.getByRole('button', { name, exact: true })
        await expect.poll(() => editor.reachable(button), { message: `${name} takes a press` }).toBe(true)
        expect((await button.boundingBox())!.width, name).toBeGreaterThanOrEqual(36)
      }
      expect(await bar.getByText('Customer', { exact: true }).evaluate((name) => name.scrollWidth <= name.clientWidth), 'the name shown whole').toBe(true)
    }

    await select()
    await bar.getByRole('button', { name: 'Delete', exact: true }).tap()
    // As the quick menu's Delete: where the card is used elsewhere, it asks first.
    const asked = page.getByRole('dialog', { name: 'Delete "Customer"?' })
    await expect(asked).toBeVisible()
    await asked.getByRole('button', { name: 'Delete' }).tap()
    await expect(editor.element('Customer')).toHaveCount(0)
    await expect(bar).toHaveCount(0)
    await expect(tools).toBeVisible()
    await page.getByRole('button', { name: 'Undo', exact: true }).tap()
    await expect(editor.element('Customer')).toBeVisible()

    await select()
    await bar.getByRole('button', { name: 'Done with Customer' }).tap()
    await expect(bar).toHaveCount(0)
    await expect(tools).toBeVisible()
    await expect(editor.selectedCards).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  })
})

// A fit shows no card's name under 12 px of the screen and cuts no card at the canvas's edge:
// where the whole does not fit at that zoom, it shows the part that reads, the people and the
// boxes with parts, and says that the rest is a drag away. The press that loaded the example
// points at no line, whatever lies under it afterwards (#78).
test.describe('J123 a fit that reads', () => {
  test.use({ keyOpened: false })
  for (const screen of [{ width: 1024, height: 768 }, undefined]) {
    const at = screen ? `at ${screen.width}x${screen.height}` : 'on a touch screen'
    test(`J123 ${at}, a fit shows names of 12 px or more and cuts no card`, async ({ editor, page, hasTouch, consoleErrors }) => {
      test.skip(screen ? hasTouch : !hasTouch, screen ? 'The screen size is a desktop\'s' : 'A touch screen\'s own size')
      if (screen) await page.setViewportSize(screen)
      await editor.open()
      const example = page.getByRole('button', { name: 'Open the bookshop example' })
      await (hasTouch ? example.tap() : example.click())
      await expect(editor.element('Web Shop')).toBeVisible()
      // The press that loaded it is no pointing: a line under it shows no more than far out a line
      // says unpointed, its words where they have room (#77), never its whole label grown.
      await editor.expectNoLinePointedAt()
      // Nor is a line the view brought under it: the browser says the pointer is over the line that
      // came there, though the pointer never moved (a race the journey lost one time in ten).
      if (!hasTouch) await editor.expectNoAnswerToALineUnderTheMouse()

      const notAll = page.getByRole('status').filter({ hasText: 'The whole diagram does not fit this screen: drag to see the rest.' })
      // On a phone a card wholly in the room of the toolbar and the row over it (the bottom 130 px)
      // is covered there, not cut; the part that reads uses the free height: where cards lie below,
      // the first stands within 40 px under the title, not low with an empty band above (#82).
      const phone = device() === 'phone'
      const strip = phone ? 130 : 0
      const reads = async (shown: string[]) => {
        // 12 px of the screen, as 12 px / zoom * zoom comes out of the browser (11.9999997).
        await expect.poll(async () => (await editor.cardsShown(strip)).smallestName).toBeGreaterThanOrEqual(11.99)
        await expect.poll(async () => (await editor.cardsShown(strip)).cut).toEqual([])
        const { inView, band, below } = await editor.cardsShown(strip)
        for (const name of shown) expect(inView, name).toContain(name)
        if (inView.length < (await editor.cards.count())) {
          await expect(notAll).toBeVisible()
          // It takes the room the fit left it before it was there (canvas/fit.ts `SAID`): else the
          // next fit, with it there, showed another part.
          const [status, canvas] = [(await notAll.boundingBox())!, (await editor.canvas.boundingBox())!]
          expect(Math.round(canvas.x + canvas.width - status.x)).toBe(239)
          expect(Math.round(status.height) + 6).toBe(48)
        }
        if (phone && below.length > 0) expect(band, `the band over the first card, with ${below.join(', ')} below`).toBeLessThanOrEqual(40)
      }
      // As it comes in, and fitted: on a phone the people and the box with parts they use first.
      await reads(phone ? ['Customer', 'Web Shop'] : [])
      const fit = page.getByRole('button', { name: 'Fit to screen' })
      await (hasTouch ? fit.tap() : fit.click())
      await reads(phone ? ['Customer', 'Web Shop'] : [])

      // Inside the Web Shop too, with its frame.
      await editor.element('Web Shop').focus()
      await page.keyboard.press('Enter')
      await expect(editor.title).toHaveText('Web Shop')
      await expect(editor.element('Shop API')).toBeVisible()
      await reads([])
      await (hasTouch ? fit.tap() : fit.click())
      await reads([])
      expect(consoleErrors).toEqual([])
    })
  }
})
