import { test, expect } from './fixtures.ts'
import type { Locator, Page } from '@playwright/test'
import type { DiagramEditor } from './pages/editor.ts'
import { PAINTED } from './support/asked.ts'

// J193 Moving cards on a diagram: docs/journeys.md#j193-moving-cards-on-a-diagram
// The same on both canvases: the one that paints the view's picture (#119), and Vue Flow's, which a project of its own plays.

type Box = { x: number; y: number; width: number; height: number }
async function boxOf(thing: Locator): Promise<Box> {
  const box = await thing.boundingBox()
  if (!box) throw new Error('Not visible')
  return box
}

/** The made-up bookshop, 22 cards, in a new workspace; the view stands still. */
async function openBookshop(page: Page, editor: DiagramEditor) {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.cards).toHaveCount(22)
  await stands(editor)
}
/** The view stands still: a fit may be on its way. */
async function stands(editor: DiagramEditor) {
  let last = ''
  await expect
    .poll(async () => {
      const before = last
      last = await editor.camera()
      return last === before
    })
    .toBe(true)
}
/** Where a card stands from another one, px of the diagram: whatever the camera does. */
async function from(editor: DiagramEditor, name: string, other = 'Support Desk') {
  const [a, b, zoom] = [await boxOf(editor.element(name)), await boxOf(editor.element(other)), await editor.zoom()]
  return { x: Math.round((a.x - b.x) / zoom), y: Math.round((a.y - b.y) / zoom) }
}
/** How far the end of a line is from a card, px of the diagram: about nothing where it is joined to it. */
async function gapToCard(editor: DiagramEditor, line: Locator, card: string) {
  const [points, box, zoom] = [await editor.pointsAlong(line), await boxOf(editor.element(card)), await editor.zoom()]
  const off = (p: { x: number; y: number }) => Math.hypot(Math.max(box.x - p.x, 0, p.x - box.x - box.width), Math.max(box.y - p.y, 0, p.y - box.y - box.height))
  return Math.min(off(points[0]!), off(points.at(-1)!)) / zoom
}
/** A card comes to be `by` px of the diagram beside where it was, to the nearest place on the grid (or `within` so many px): where it is then. */
async function goes(editor: DiagramEditor, name: string, was: { x: number; y: number }, by: number, within = 10) {
  await expect.poll(async () => Math.abs((await from(editor, name)).x - was.x - by)).toBeLessThanOrEqual(within)
  const now = await from(editor, name)
  expect(now.y).toBe(was.y)
  return now
}
const HELP = 'Asks for help through'

test('J193 Cards and lines are selected one kind at a time: one, several, those in a frame drawn around them', async ({ page, editor, consoleErrors }) => {
  await openBookshop(page, editor)
  await editor.element('Customer').click()
  await editor.expectSelected(editor.element('Customer'))
  await expect(editor.selectedCards).toHaveCount(1)
  // The bar of what can be done with it comes over it.
  await expect(editor.selectedCardToolbar).toBeVisible()
  await editor.element('Support Agent').click()
  await expect(editor.selectedCards).toHaveCount(1)
  await editor.expectSelected(editor.element('Support Agent'))
  await editor.selectAlso('Customer')
  await expect(editor.selectedCards).toHaveCount(2)

  // A line lets the cards go, and a card the line.
  await editor.chooseLine(HELP)
  await expect(editor.selectedCards).toHaveCount(0)
  await editor.element('Customer').click()
  await editor.expectSelected(editor.relationship(HELP), false)
  await editor.clickCanvas()
  await expect(editor.selectedCards).toHaveCount(0)

  // Drawn around the two on top, with Shift: those wholly in it, and no line between them.
  await editor.selectFrame(['Customer', 'Support Agent'])
  await expect(editor.selectedCards).toHaveCount(2)
  await editor.expectSelected(editor.element('Customer'))
  await editor.expectSelected(editor.element('Support Agent'))
  await editor.expectSelected(editor.relationship(HELP), false)
  expect(consoleErrors).toEqual([])
})

test('J193 A card goes with the hand, its lines and the place it will land on with it; let go it stays there, one step to undo, after a reload too', async ({ page, editor, consoleErrors }) => {
  await openBookshop(page, editor)
  const [preview, guides] = [editor.canvas.getByTestId('drop-preview'), editor.canvas.getByTestId('alignment-guide')]
  const [was, zoom] = [await from(editor, 'Customer'), await editor.zoom()]
  const line = editor.relationship(HELP)
  expect(await gapToCard(editor, line, 'Customer')).toBeLessThan(4)

  // Held 160 px further right, in line with the card on that side still: it is under the hand, on the
  // grid (20 px), and an outline says where it lands: right there, the place is free.
  await editor.hold('Customer', { x: 160, y: 0 }, zoom)
  const held = await goes(editor, 'Customer', was, 160)
  await expect(preview).toBeVisible()
  await expect.poll(async () => Math.abs((await boxOf(preview)).x - (await boxOf(editor.element('Customer'))).x)).toBeLessThan(2)
  await expect(guides.first()).toBeVisible()
  await expect.poll(() => gapToCard(editor, line, 'Customer')).toBeLessThan(4)
  await editor.expectSelected(editor.element('Customer'))

  await page.mouse.up()
  await expect(preview).toHaveCount(0)
  await expect(guides).toHaveCount(0)
  await expect.poll(() => from(editor, 'Customer')).toEqual(held)
  await expect.poll(() => gapToCard(editor, line, 'Customer')).toBeLessThan(4)

  // One change: one step back, one forth.
  await editor.undo()
  await expect(editor.changeNote).toHaveText('Undid: Moved "Customer"')
  await expect.poll(() => from(editor, 'Customer')).toEqual(was)
  await expect(editor.cards).toHaveCount(22)
  await editor.redo()
  await expect.poll(() => from(editor, 'Customer')).toEqual(held)
  await page.reload()
  await expect(editor.cards).toHaveCount(22)
  await expect.poll(() => from(editor, 'Customer')).toEqual(held)
  await expect.poll(() => gapToCard(editor, line, 'Customer')).toBeLessThan(4)
  expect(consoleErrors).toEqual([])
})

test('J193 Several selected go together, the others stay; and one that is not selected goes alone', async ({ page, editor, consoleErrors }) => {
  await openBookshop(page, editor)
  const zoom = await editor.zoom()
  const [customer, agent] = [await from(editor, 'Customer'), await from(editor, 'Support Agent')]
  await editor.selectFrame(['Customer', 'Support Agent'])
  await expect(editor.selectedCards).toHaveCount(2)
  await editor.hold('Customer', { x: 100, y: 0 }, zoom)
  await goes(editor, 'Customer', customer, 100)
  await goes(editor, 'Support Agent', agent, 100)
  // The outline is for one card: each of several finds its own place.
  await expect(editor.canvas.getByTestId('drop-preview')).toHaveCount(0)
  await page.mouse.up()
  // Each lands on the grid, which the two are not beside each other in the same way: a step of it off at most.
  await goes(editor, 'Customer', customer, 100, 20)
  await goes(editor, 'Support Agent', agent, 100, 20)
  await expect(editor.selectedCards).toHaveCount(2)
  await editor.undo()
  await expect.poll(async () => [await from(editor, 'Customer'), await from(editor, 'Support Agent')]).toEqual([customer, agent])

  // Vue Flow lays one rectangle over several selected cards: a press beside them lets go of them first.
  await editor.clickCanvas()
  await expect(editor.selectedCards).toHaveCount(0)
  await editor.element('Support Agent').click()
  await editor.move('Customer', { x: 100 * zoom, y: 0 })
  await expect.poll(() => from(editor, 'Customer').then(({ x }) => x)).toBeGreaterThan(customer.x)
  expect(await from(editor, 'Support Agent')).toEqual(agent)
  await editor.expectSelected(editor.element('Customer'))
  await editor.expectSelected(editor.element('Support Agent'), false)

  // With Ctrl held it is taken along with those selected.
  const beside = await from(editor, 'Customer')
  await page.keyboard.down('ControlOrMeta')
  await editor.move('Support Agent', { x: 100 * zoom, y: 0 })
  await page.keyboard.up('ControlOrMeta')
  await goes(editor, 'Customer', beside, 100, 20)
  await goes(editor, 'Support Agent', agent, 100, 20)
  await expect(editor.selectedCards).toHaveCount(2)
  expect(consoleErrors).toEqual([])
})

test('J193 A screen reader is told where a card was let go, and that it stayed where it was', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  for (const name of ['Shop', 'Bank']) await editor.addElement('Software System', name)
  const [shop, bank] = [await boxOf(editor.element('Shop')), await boxOf(editor.element('Bank'))]
  const heard = await editor.listen()
  // From beside the shop to under it.
  await editor.hold('Bank', { x: (shop.x - bank.x) / (await editor.zoom()), y: 200 }, await editor.zoom())
  expect(await heard()).toEqual([])
  await page.mouse.up()
  await expect.poll(heard).toEqual([expect.stringMatching(/^"Bank" moved (left and down|down and left), below "Shop"\.$/)])
  // Let go where it was taken: it moved out and came back.
  const now = await boxOf(editor.element('Bank'))
  await editor.hold('Bank', { x: 80, y: 0 }, await editor.zoom())
  await page.mouse.move(now.x + now.width / 2 - 3, now.y + now.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => (await heard()).slice(1)).toEqual(['"Bank" stayed where it was.'])
  // A press that moves nothing says nothing of a move.
  await editor.element('Shop').click()
  await editor.expectSelected(editor.element('Shop'))
  expect(await heard()).toHaveLength(2)
  expect(consoleErrors).toEqual([])
})

test('J193 The frame of an opened box goes with a card held in it', async ({ page, editor, consoleErrors }) => {
  await openBookshop(page, editor)
  await editor.drillDown('Web Shop')
  await expect(editor.element('Shop API')).toBeVisible()
  await stands(editor)
  // The part furthest to the left, 160 px further: the frame reaches as far, from a card that stays.
  const cards = await Promise.all((await editor.cards.all()).map(async (card) => ({ name: (await card.getAttribute('aria-label'))!, box: await boxOf(card) })))
  const frame = await boxOf(editor.boundary)
  const inside = cards.filter(({ box }) => box.x > frame.x && box.y > frame.y && box.x + box.width < frame.x + frame.width && box.y + box.height < frame.y + frame.height).sort((a, b) => a.box.x - b.box.x)
  const [{ name }, stays] = [inside[0]!, inside.at(-1)!.name]
  const reach = async () => ((await boxOf(editor.element(stays))).x - (await boxOf(editor.boundary)).x) / (await editor.zoom())
  const was = await reach()
  await editor.hold(name, { x: -160, y: 0 }, await editor.zoom())
  await expect.poll(reach).toBeGreaterThan(was + 60)
  await page.mouse.up()
  await expect(editor.canvas.getByTestId('drop-preview')).toHaveCount(0)
  // It lands where the frame keeps clear of the card beside it: not as far, but further than before.
  await expect.poll(reach).toBeGreaterThan(was + 20)
  expect(consoleErrors).toEqual([])
})

test('J193 A card let go is saved, one change in the history, and there for who else has the workspace open', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server nobody else has it open.')
  const other = await newAccount('Ben')
  await openBookshop(page, editor)
  await editor.addMember(other.email, 'Editor')
  await page.keyboard.press('Escape')
  const ben = await browserOf(other)
  await ben.page.goto(new URL(page.url()).pathname)
  await expect(ben.editor.cards).toHaveCount(22)
  const was = await from(ben.editor, 'Customer')
  await editor.openHistory()
  const changes = await editor.changes.count()
  await editor.move('Customer', { x: 0, y: -80 * (await editor.zoom()) })
  await expect(editor.changes).toHaveCount(changes + 1)
  await expect.poll(async () => (await from(ben.editor, 'Customer')).y).toBeLessThan(was.y)
  expect(await from(ben.editor, 'Customer')).toEqual(await from(editor, 'Customer'))
  await editor.waitUntilSaved()
  expect(consoleErrors).toEqual([])
})

test('J193 A hand that goes over the panels around the canvas selects none of their words, and the next one holds a card too', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  for (const name of ['Shop', 'Bank', 'Post']) await editor.addElement('Software System', name)
  await editor.connect('Shop', 'Post', 'Sends parcels to')
  const selected = () => page.evaluate(() => getSelection()?.toString() ?? '')
  const top = async () => (await boxOf(editor.element('Bank'))).y
  const [card, tools] = [await boxOf(editor.element('Bank')), await boxOf(page.getByRole('toolbar', { name: 'Diagram tools' }))]
  // Held at its lower edge, and let go with the hand on the toolbar beside its buttons: most of the card is clear of it.
  await editor.takesHands()
  await page.mouse.move(card.x + card.width / 2, card.y + card.height - 10)
  await page.mouse.down()
  await page.mouse.move(card.x + card.width / 2, tools.y + 4, { steps: 6 })
  await page.mouse.up()
  await expect.poll(top).toBeGreaterThan(card.y + 40)
  expect(await selected()).toBe('')
  const low = await top()
  await editor.hold('Bank', { x: 0, y: -120 })
  await expect.poll(top).toBeLessThan(low - 40)
  await page.mouse.up()
  // The view, moved with the hand over the same words, selects none either.
  await page.mouse.move(tools.x + 40, card.y - 80)
  await page.mouse.down()
  await page.mouse.move(tools.x + 40, tools.y + 4, { steps: 5 })
  await page.mouse.up()
  expect(await selected()).toBe('')
  expect(consoleErrors).toEqual([])
})

test('J193 A locked diagram is dragged as a whole, by a card too', async ({ page, editor, consoleErrors }) => {
  await openBookshop(page, editor)
  await editor.toggleLock()
  const [was, card] = [await from(editor, 'Customer'), await boxOf(editor.element('Customer'))]
  await editor.hold('Customer', { x: 60, y: 20 })
  await page.mouse.up()
  await expect.poll(async () => (await boxOf(editor.element('Customer'))).x).toBeGreaterThan(card.x + 40)
  expect(await from(editor, 'Customer')).toEqual(was)
  expect(consoleErrors).toEqual([])
})

test.describe('on the canvas that paints the diagram', () => {
  test.skip(!PAINTED, 'Vue Flow keeps a card in the hand through Escape, and needs no part of the core.')

  test('J193 Escape puts a card back that is in the hand, and nothing happened', async ({ page, editor, consoleErrors }) => {
    await openBookshop(page, editor)
    const was = await from(editor, 'Customer')
    await editor.openHistory()
    const changes = await editor.changes.count()
    await editor.hold('Customer', { x: 100, y: 0 }, await editor.zoom())
    await expect.poll(() => from(editor, 'Customer')).not.toEqual(was)
    await page.keyboard.press('Escape')
    await expect.poll(() => from(editor, 'Customer')).toEqual(was)
    await expect(editor.canvas.getByTestId('drop-preview')).toHaveCount(0)
    await page.mouse.up()
    expect(await from(editor, 'Customer')).toEqual(was)
    await expect(editor.changes).toHaveCount(changes)
    expect(consoleErrors).toEqual([])
  })

  for (const [where, least] of [['near', 50], ['far out', 25]] as const) {
    test(`J193 All that is written on the diagram stands where it was first drawn as the core comes, and is drawn as wide as it was measured, ${where}`, async ({ page, editor, consoleErrors }) => {
      let come!: () => void
      const coming = new Promise<void>((resolve) => (come = resolve))
      await page.route('**/drillgram_canvas*.wasm', async (route) => {
        await coming
        await route.continue()
      })
      await openBookshop(page, editor)
      await editor.drillDown('Web Shop')
      await stands(editor)
      // Far out it says the names and what the lines say, larger and elsewhere (J9, J130); near all there is, the small print too.
      expect(await editor.zoom()).toBeLessThan(0.7)
      while (where === 'near' && (await editor.zoom()) < 0.9) {
        const before = await editor.zoom()
        await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
        await expect.poll(() => editor.zoom()).toBeGreaterThan(before)
      }
      const first = await editor.writtenOnIt()
      expect(first.length).toBeGreaterThan(least)
      // Every name is there, whatever lines it is on.
      const said = first.map(({ says }) => says).join(' ').replaceAll('- ', '')
      for (const name of ['Customer', 'Recommendations', 'Customer Accounts', 'Order Management', 'Payments', 'Inventory', 'Single-Page App', 'Mobile App', 'Shop API', 'Product Database', 'Search Index', 'Basket Cache', 'Web Shop']) expect(said).toContain(name)
      expect(first.filter(({ off }) => off > 0.1), 'Drawn wider or narrower than measured').toEqual([])
      come()
      await editor.takesHands()
      // The core's picture is painted by now, or in the next frames.
      await page.waitForFunction(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))
      expect(await editor.writtenOnIt()).toEqual(first)
      expect(consoleErrors).toEqual([])
    })
  }

  test('J193 Before the core is there a card says that it cannot be moved yet; it does not jump as the core comes', async ({ page, editor, consoleErrors }) => {
    let come!: () => void
    const coming = new Promise<void>((resolve) => (come = resolve))
    await page.route('**/drillgram_canvas*.wasm', async (route) => {
      await coming
      await route.continue()
    })
    await openBookshop(page, editor)
    // To select needs no core: neither a press nor a frame drawn around cards.
    await editor.selectFrame(['Customer', 'Support Agent'])
    await expect(editor.selectedCards).toHaveCount(2)
    await expect(editor.errors).toHaveCount(0)
    await editor.clickCanvas()
    const was = await from(editor, 'Customer')
    const grab = await boxOf(editor.element('Customer'))
    const [x, y] = [grab.x + grab.width / 2, grab.y + grab.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 40, y, { steps: 5 })
    await expect(editor.errors).toContainText('still loading')
    come()
    // In the hand it stays, or it goes on from where the hand is: no further than that moves from now on.
    await page.mouse.move(x + 45, y, { steps: 5 })
    expect(Math.abs((await from(editor, 'Customer')).x - was.x)).toBeLessThanOrEqual(5 / (await editor.zoom()) + 20)
    await page.mouse.up()
    await editor.move('Customer', { x: 100 * (await editor.zoom()), y: 0 })
    await expect.poll(async () => (await from(editor, 'Customer')).x).toBeGreaterThan(was.x)
    expect(consoleErrors).toEqual([])
  })
})
