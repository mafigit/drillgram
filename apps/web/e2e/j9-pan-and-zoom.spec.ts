import { test, expect } from './fixtures.ts'

// J9 Pan and zoom: docs/journeys.md#j9-pan-and-zoom
test('J9 Zoom, pan and fit the diagram to the screen', async ({ editor, hasTouch }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop', { description: 'Sells books' })
  const shop = editor.element('Online Shop')
  const box = async () => {
    const found = await shop.boundingBox()
    if (!found) throw new Error('"Online Shop" is not visible')
    return found
  }

  const before = await box()
  if (hasTouch) await editor.pinch(2)
  else await editor.zoomWithWheel(-300)
  await expect.poll(async () => (await box()).width).toBeGreaterThan(before.width)

  const zoomed = await box()
  if (hasTouch) await editor.touchPan({ x: -150, y: -100 })
  else await editor.pan({ x: -150, y: -100 })
  await expect.poll(async () => (await box()).x).toBeLessThan(zoomed.x)

  await editor.fitToScreen()
  await expect(shop).toBeInViewport({ ratio: 1 })

  // Zoomed far out a card says its name larger, and its kind by its chip; its description, drawn
  // at 10 px of the screen or more, where it fits whole.
  await editor.clickCanvas()
  const size = async () => (await editor.nameLook(shop)).box.height
  await editor.expectText(shop, 'Sells books')
  const near = await size()
  for (let out = 0; out < 3; out++) await editor.page.getByRole('button', { name: 'Zoom out' }).click()
  await editor.expectText(shop, 'Sells books')
  await expect.poll(() => editor.descriptionFaults()).toEqual([])
  // Its kind is its chip alone.
  await expect(await editor.kindSignOf(shop)).toBeVisible()
  await expect.poll(size).toBeGreaterThan(near * 0.8)
  for (let back = 0; back < 3; back++) await editor.page.getByRole('button', { name: 'Zoom in' }).click()
  await editor.expectText(shop, 'Sells books')
  // One step out, below 0.9, the description grows to 10 px of the screen and still fits.
  const zoom = () => editor.zoom()
  await editor.page.getByRole('button', { name: 'Zoom out' }).click()
  await expect.poll(zoom).toBeLessThan(0.9)
  expect(await zoom()).toBeGreaterThan(0.7)
  await editor.expectText(shop, 'Sells books')
  await expect.poll(() => editor.descriptionFaults()).toEqual([])
})

test('J9 Two fingers in exactly one point move the diagram and leave its zoom', async ({ editor, hasTouch }) => {
  test.skip(!hasTouch, 'Two fingers take a touch screen')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const box = async () => (await editor.element('Online Shop').boundingBox())!
  const before = await box()
  await editor.touchPan({ x: 60, y: 40 }, 2)
  await expect.poll(async () => Math.round((await box()).x - before.x)).toBe(60)
  const after = await box()
  expect([after.y - before.y, after.width, after.height].map(Math.round)).toEqual([40, before.width, before.height].map(Math.round))
  // And the next pinch zooms as ever.
  await editor.pinch(1.5)
  await expect.poll(async () => (await box()).width).toBeGreaterThan(before.width)
})

test('J9 Far out a description that does not fit its card waits; one that fits stays', async ({ editor, page }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop', { description: 'Sells books' })
  const long = 'Keeps the stock of every book, takes the orders from the shop and sends the parcels out.'
  await editor.addElement('Software System', 'Warehouse', { description: long })
  await editor.fitToScreen()
  await editor.clickCanvas()
  const warehouse = editor.element('Warehouse')
  await editor.expectText(warehouse, long)
  const zoom = () => editor.zoom()
  for (let out = 0; out < 3; out++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await expect.poll(zoom).toBeLessThan(0.7)
  // Drawn large enough to read it would not fit its card whole: it waits, never cut short.
  await editor.expectText(warehouse, long, false)
  await editor.expectText(editor.element('Online Shop'), 'Sells books')
  await expect.poll(() => editor.descriptionFaults()).toEqual([])
  // Selected, the bar over the card says it (J98).
  await warehouse.click()
  await expect(page.getByRole('toolbar', { name: 'Selected card' })).toBeVisible()
  await editor.expectText(warehouse, long, false)
  // Back near, it is there again.
  await editor.clickCanvas()
  for (let back = 0; back < 3; back++) await page.getByRole('button', { name: 'Zoom in' }).click()
  await editor.expectText(warehouse, long)
})

test('J9 Fit keeps the cards clear of the key and of the title', async ({ editor, page }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  const title = page.getByRole('heading', { level: 2 })
  await expect(editor.key).toBeVisible()
  // The key's panel with its name, not its list alone.
  const key = editor.key.locator('xpath=..')
  // As the diagram opens, and after "Fit to screen": all of it, or where that is not at a zoom whose
  // names read (an upright tablet), the part that does and the status that says so (#78).
  await expect.poll(async () => editor.fitFaults({ key, title })).toEqual([])
  await editor.fitToScreen()
  await expect.poll(async () => editor.fitFaults({ key, title })).toEqual([])
})

test('J9 After a reload the whole diagram is in sight, not the corner of it at full size', async ({ editor, page }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  await page.reload()
  await expect(editor.element('Web Shop')).toBeVisible()
  await expect(editor.key).toBeVisible()
  const key = editor.key.locator('xpath=..')
  // Where all of it is not at a zoom whose names read (an upright tablet), the part that does (#78).
  await expect.poll(async () => editor.fitFaults({ key })).toEqual([])
})

test('J9 Fitted far out, names stay readable and lines keep their labels for the selected card', async ({ editor, page, hasTouch }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  // A name at least 12 px of the screen (a hair less for rounding), down to the zoom where 34 px of
  // the diagram, three lines in a card, is the most it takes.
  const onScreen = async () => (await editor.nameLook(editor.element('Order Management'))).size - Math.min(12, 34 * (await editor.zoom()))
  await expect.poll(onScreen).toBeGreaterThanOrEqual(-0.5)
  // A line's label says its words without the technology where it has room, else it waits for a
  // pointer (#77); the lines of the selected card say all of theirs where they have room.
  const label = await editor.shownLabelOf(editor.relationship('Places orders in'))
  if (await label.isVisible()) await expect(label).toHaveText('Places orders in')
  await editor.element('Web Shop').click()
  // Each of its lines says what it is for: on the screen, or, with no room beside its line (a
  // tablet's whole example), in the bar over the card (#69, #79).
  await expect.poll(() => editor.linesUnsaid('Web Shop')).toEqual([])
  // Shown whole, it can be read: at least 11 px of the screen (its box a little higher than its letters).
  if (!hasTouch) await expect(label).toHaveText('Places orders in [HTTPS/JSON]')
  if ((await label.isVisible()) && (await label.textContent())?.includes('[')) await expect.poll(async () => (await label.boundingBox())!.height).toBeGreaterThanOrEqual(13)
})

test('J9 Far out a card says its whole name and its kind, and keeps saying it when selected', async ({ editor, page, hasTouch }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  const long = 'Customer Relationship Management Integration Platform'
  await editor.addElement('Software System', long)
  await editor.fitToScreen()
  const nameOnScreen = async (card: string) => (await editor.nameLook(editor.element(card))).size
  // 12 px of the screen, or 34 px of the diagram where that is less (a tablet's fit), a hair less for rounding.
  const zoom = await editor.zoom()
  const least = Math.min(12, 34 * zoom) - 0.5
  await expect.poll(() => nameOnScreen('Recommendations')).toBeGreaterThanOrEqual(least)

  // No name is cut mid-letter: a long word goes on in the next line ("Recommendations"), never
  // leaving fewer than 3 of its letters on a line ("Mon" / "ey", #62).
  await expect.poll(() => editor.namesCut()).toEqual([])
  await expect.poll(() => editor.namesWithStrandedLetters()).toEqual([])
  // A name longer than the card has room for says itself whole where it is pointed at.
  if (!hasTouch) {
    const longName = editor.nameOf(editor.element(long))
    await longName.hover()
    await expect(longName).toHaveAttribute('title', long)
  }

  // The kind: its chip at 12 px of the screen or more, in its own colour; a person's is not a system's.
  const chip = (card: string) => editor.kindSignOf(editor.element(card))
  for (const card of ['Customer', 'Web Shop', 'Ad Network']) {
    await expect(await chip(card), card).toBeVisible()
    expect((await (await chip(card)).boundingBox())!.height, card).toBeGreaterThanOrEqual(least)
  }
  const colour = async (card: string) => (await editor.kindSignLook(editor.element(card))).ink
  expect(await colour('Customer')).not.toEqual(await colour('Web Shop'))
  // Its top edge in the kind's colour; an external system's in grey, not in a system's.
  const edge = (card: string) => editor.topEdgeOf(editor.element(card))
  expect(await edge('Web Shop')).not.toEqual(await edge('Ad Network'))
  expect(await edge('Web Shop')).not.toEqual(await edge('Customer'))

  // Every description shown is shown whole, at 10 px of the screen or more; one without the room waits.
  await expect.poll(() => editor.descriptionFaults()).toEqual([])
  // Selected, the card keeps its far look: its name as large, its description shown whole or not
  // at all (the bar over it says it, J98).
  await editor.element('Web Shop').click()
  await expect(page.getByRole('toolbar', { name: 'Selected card' })).toBeVisible()
  await expect.poll(() => editor.descriptionFaults()).toEqual([])
  expect(await nameOnScreen('Web Shop')).toBeGreaterThanOrEqual(least)
  await expect(await chip('Web Shop')).toBeVisible()
})

test('J9 Far out on a laptop a long word stays whole on its line, and the kind is where the card opens', async ({ editor, page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  await editor.fitToScreen()
  await editor.expectFarOut()
  // Its name is all the card says: it takes the card's width, "Recommendations" on one line.
  const nameBox = async () => (await editor.nameLook(editor.element('Recommendations'))).box
  await expect
    .poll(async () => { const { width, height } = await nameBox(); return Math.round((height / width) * 10) })
    .toBeLessThan(3)
  // The magnifier does not peek out from under the kind's chip: the chip is where a box without
  // parts opens; one with parts has its badge (J123), clear of the chip.
  await editor.expectNoMagnifier('Inventory')
  await expect(await editor.hasParts('Web Shop')).toBeVisible()
})

test('J9 Far out, a view with room for its line labels draws them, at 10 px of the screen or more', async ({ editor, page, hasTouch }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Warehouse')
  // Far apart: a label two or three times its size has room between them. On a tablet, where
  // the cards come in at the top and the minimap stands to the right, below.
  if (hasTouch) await editor.fingerDrag('Warehouse', { x: 0, y: 400 })
  // Let go of inside the page: held by its edge the view goes along with the card, the further the longer that takes.
  else await editor.move('Warehouse', { x: 340, y: 0 }, { x: 0.1, y: 0.5 })
  // Both in sight, to draw the line between them.
  await editor.fitToScreen()
  await editor.connect('Online Shop', 'Warehouse', 'Sends orders to')
  const label = await editor.shownLabelOf(editor.relationship('Sends orders to'))
  await expect(label).toBeVisible()
  const zoom = () => editor.zoom()
  // Out below 0.4, where today's label waits on a touch screen too.
  await editor.clickCanvas()
  // Step by step, as how large both are shown at first is the screen's; below 0.294 the labels wait (J130).
  while ((await zoom()) >= 0.4) {
    const before = await zoom()
    await page.getByRole('button', { name: 'Zoom out' }).click()
    await expect.poll(zoom).toBeLessThan(before)
  }
  await expect(label).toBeVisible()
  // Its letters on the screen: the size of its font, as large as the diagram is drawn there.
  const onScreen = () => editor.labelSizeOf(editor.relationship('Sends orders to'))
  await expect.poll(onScreen).toBeGreaterThanOrEqual(10 - 0.01)
  // It lies on neither card.
  const [shop, warehouse, box] = [await editor.element('Online Shop').boundingBox(), await editor.element('Warehouse').boundingBox(), await label.boundingBox()]
  for (const card of [shop!, warehouse!]) expect(box!.x + box!.width <= card.x || card.x + card.width <= box!.x || box!.y + box!.height <= card.y || card.y + card.height <= box!.y).toBe(true)
  // A card at one end selected, it says all it says at 11 px of the screen, as a selected card's
  // labels do (#69, #77): placed anew at that size, not grown where it was, on neither card.
  await editor.element('Online Shop').click()
  await expect(page.getByRole('toolbar', { name: 'Selected card' })).toBeVisible()
  await expect(label).toBeVisible()
  await expect.poll(onScreen).toBeGreaterThanOrEqual(11 - 0.01)
  const lit = await label.boundingBox()
  for (const card of [shop!, warehouse!]) expect(lit!.x + lit!.width <= card.x || card.x + card.width <= lit!.x || lit!.y + lit!.height <= card.y || card.y + card.height <= lit!.y).toBe(true)
})

for (const screen of [{ width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
  test(`J9 Far out at ${screen.width}x${screen.height} a name never leaves fewer than 3 letters on a line`, async ({ editor, page, hasTouch }) => {
    test.skip(hasTouch, 'The screen sizes are a desktop\'s')
    await page.setViewportSize(screen)
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.element('Web Shop')).toBeVisible()
    await editor.fitToScreen()
    await editor.expectFarOut()
    // The letters of each line of each name, as they are drawn.
    const lines = await Promise.all((await editor.cards.all()).map(async (card) => (await editor.nameLook(card)).lines))
    expect(lines.length).toBeGreaterThan(0)
    const short = lines.filter((rows) => rows.length > 1 && rows.some((row) => row.length < 3))
    expect(short).toEqual([])
  })
}
