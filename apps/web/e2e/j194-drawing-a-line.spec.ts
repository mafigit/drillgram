import { test, expect } from './fixtures.ts'
import type { Page } from '@playwright/test'
import type { DiagramEditor } from './pages/editor.ts'
import { PAINTED } from './support/asked.ts'

// J194 Drawing a line: docs/journeys.md#j194-drawing-a-line
// The same on both canvases, as J193. What a line's form asks for is J2's, a line refused J49's.

/** The made-up bookshop, 22 cards, in a new workspace, and how many lines it has. */
async function openBookshop(page: Page, editor: DiagramEditor): Promise<number> {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.cards).toHaveCount(22)
  await expect(editor.relationships.first()).toBeAttached()
  await editor.takesHands()
  return editor.relationships.count()
}
const middleOf = async (editor: DiagramEditor, name: string) => {
  const box = (await editor.element(name).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
/** A point of the window clear of every card by 40 px, and of the edges, where the view would go along. */
async function emptySpot(editor: DiagramEditor) {
  const canvas = (await editor.canvas.boundingBox())!
  const cards = await editor.cards.evaluateAll((all) => all.map((card) => card.getBoundingClientRect().toJSON() as { left: number; right: number; top: number; bottom: number }))
  for (let y = canvas.y + 120; y < canvas.y + canvas.height - 120; y += 20)
    for (let x = canvas.x + 120; x < canvas.x + canvas.width - 120; x += 20)
      if (!cards.some((card) => x > card.left - 40 && x < card.right + 40 && y > card.top - 40 && y < card.bottom + 40)) return { x, y }
  throw new Error('No empty spot on the canvas')
}
/** The line drawn here, which has no label. */
const drawnLine = (editor: DiagramEditor) => editor.lines.and(editor.canvas.getByLabel('Customer to Support Agent', { exact: true }))
/** How far its ends are from a card, px of the screen: about nothing where it is joined to it. */
async function gapTo(editor: DiagramEditor, name: string) {
  const [points, box] = [await editor.pointsAlong(drawnLine(editor)), (await editor.element(name).boundingBox())!]
  const off = (p: { x: number; y: number }) => Math.hypot(Math.max(box.x - p.x, 0, p.x - box.x - box.width), Math.max(box.y - p.y, 0, p.y - box.y - box.height))
  return Math.min(off(points[0]!), off(points.at(-1)!))
}

test('J194 A line goes from a card\'s handle with the hand, and joins the card it is let go on', async ({ page, editor, consoleErrors }) => {
  const lines = await openBookshop(page, editor)
  await editor.openHistory()
  const changes = await editor.changes.count()
  const to = await middleOf(editor, 'Support Agent')
  await editor.holdLine('Customer', to)
  await expect(editor.handLine).toBeAttached()
  await expect(editor.relationships).toHaveCount(lines)
  if (PAINTED) {
    // The card that would take it is marked.
    const [marked, card] = [(await editor.canvas.getByTestId('takes-line').boundingBox())!, (await editor.element('Support Agent').boundingBox())!]
    expect(Math.abs(marked.x - card.x) + Math.abs(marked.y - card.y)).toBeLessThan(4)
  }
  await page.mouse.up()
  await expect(editor.handLine).toHaveCount(0)
  await expect(editor.relationships).toHaveCount(lines + 1)
  await expect(editor.changes).toHaveCount(changes + 1)
  // Its label is asked for (J2): it goes without one.
  await page.keyboard.press('Escape')
  for (const name of ['Customer', 'Support Agent']) await expect.poll(() => gapTo(editor, name), name).toBeLessThan(4)

  await editor.undo()
  await expect(editor.changeNote).toHaveText(/^Undid: Connected "Customer" to "Support Agent"/)
  await expect(editor.relationships).toHaveCount(lines)
  await editor.redo()
  await expect(editor.relationships).toHaveCount(lines + 1)
  await page.reload()
  await expect(editor.cards).toHaveCount(22)
  await expect(editor.relationships).toHaveCount(lines + 1)
  expect(consoleErrors).toEqual([])
})

test('J194 A line let go on the empty canvas, back on its own card or never drawn out makes nothing', async ({ page, editor, consoleErrors }) => {
  const lines = await openBookshop(page, editor)
  const card = (await editor.element('Customer').boundingBox())!
  const empty = await emptySpot(editor)
  // Out of its card by 4 px of the diagram it has not left it; further out and back is a line to itself (J105).
  const beside = { x: card.x + card.width + 4 * (await editor.zoom()), y: card.y + card.height / 2 }
  for (const way of [[empty], [beside, await middleOf(editor, 'Customer')], []]) {
    await editor.holdLine('Customer', ...way)
    await page.mouse.up()
    await expect(editor.handLine).toHaveCount(0)
    await expect(editor.relationships).toHaveCount(lines)
    await expect(page.getByRole('textbox', { name: 'Relationship label' })).toHaveCount(0)
    // Nor is anything selected that it went over: Safari takes that in the hand at the next press, and the line stays there.
    // Its text says nothing of it, which is empty where the cards' words cannot be selected.
    expect(await page.evaluate(() => getSelection()!.type)).not.toBe('Range')
  }
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J194 At the edge of the canvas the view goes along with the line', async ({ page, editor, consoleErrors }) => {
  await openBookshop(page, editor)
  const before = await editor.camera()
  const canvas = (await editor.canvas.boundingBox())!
  await editor.holdLine('Customer', { x: canvas.x + canvas.width - 5, y: canvas.y + canvas.height / 2 })
  await expect.poll(() => editor.camera()).not.toBe(before)
  await expect(editor.handLine).toBeAttached()
  await page.mouse.up()
  await expect(editor.handLine).toHaveCount(0)
  // Let go, it stands still.
  const after = await editor.camera()
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  expect(await editor.camera()).toBe(after)
  expect(consoleErrors).toEqual([])
})

test.describe('on the canvas that paints the diagram', () => {
  test.skip(!PAINTED, 'Vue Flow draws a line on through Escape, and needs no part of the core.')

  test('J194 Escape calls a line off', async ({ page, editor, consoleErrors }) => {
    const lines = await openBookshop(page, editor)
    await editor.holdLine('Customer', await middleOf(editor, 'Support Agent'))
    await expect(editor.handLine).toBeAttached()
    await page.keyboard.press('Escape')
    await expect(editor.handLine).toHaveCount(0)
    await page.mouse.up()
    await expect(editor.relationships).toHaveCount(lines)
    expect(consoleErrors).toEqual([])
  })

  test('J194 The handles are there from the start; without the core\'s part a line says why there is none', async ({ page, editor }) => {
    let fail!: () => void
    const failing = new Promise<void>((resolve) => (fail = resolve))
    await page.route('**/drillgram_canvas*.wasm', async (route) => {
      await failing
      await route.abort()
    })
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.cards).toHaveCount(22)
    // One that came later would take the press a finger is on its way to give the line beside it.
    const handle = editor.element('Customer').getByTestId('connection-handle')
    await editor.element('Customer').hover()
    await expect(handle).toBeVisible()
    await handle.dragTo(editor.element('Support Agent'))
    await expect(editor.errors).toContainText('No line can be drawn just yet: a part of Drillgram is still loading.')
    fail()
    // Said once the core has failed: until then it is still loading.
    await expect(async () => {
      await handle.dragTo(editor.element('Support Agent'))
      await expect(editor.errors.last()).toContainText('No line can be drawn: a part of Drillgram did not load.', { timeout: 1000 })
    }).toPass()
  })
})
