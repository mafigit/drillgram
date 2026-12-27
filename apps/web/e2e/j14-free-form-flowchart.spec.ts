import { test, expect } from './fixtures.ts'

// J14 Free-form flowchart: docs/journeys.md#j14-free-form-flowchart
// Wanted, not built. In a workspace drawn in no notation every diagram is free-form already. Beside C4's
// diagrams none can be: a view added there takes on the Overview's notation, and "Notation" offers "As
// around it: C4 diagram" where "Any shapes" would stand. The lines marked "not yet" fail, without them
// the journey passes. How a person says it, there or as they add the view, is for who builds it.
test.fixme('J14 A free-form flowchart snaps shapes and survives a reload', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('C4 diagram')
  await editor.addElement('Software System', 'Online Shop')

  // A diagram beside the architecture that is none of C4's.
  await editor.addView('Checkout', { empty: true })
  await editor.setNotation('Any shapes') // not yet: no such choice
  await expect(editor.heading).toHaveText('Overview: Checkout') // not yet: "System Landscape View: Overview - Checkout"

  const start = await editor.addShape('Basic', 'Pill', 'Start')
  const validate = await editor.addShape('Basic', 'Box', 'Validate cart')
  const inStock = await editor.addShape('Basic', 'Decision', 'In stock?')
  await editor.connect('Start', 'Validate cart')
  await page.keyboard.press('Escape')
  await editor.connect('Validate cart', 'In stock?')
  await page.keyboard.press('Escape')
  await expect(editor.relationships).toHaveCount(2)

  // Well below "Start" first, then dropped 4 px off level with it: close enough to snap.
  const middle = async (card: typeof start) => {
    const box = await card.boundingBox()
    if (!box) throw new Error('The shape is not visible')
    return box.y + box.height / 2
  }
  const level = async () => (await middle(validate)) - (await middle(start))
  const zoom = await editor.zoom()
  await editor.hold('Validate cart', { x: 0, y: 160 }, zoom)
  await page.mouse.up()
  await expect.poll(async () => Math.round((await level()) / zoom)).toBe(160)
  await editor.hold('Validate cart', { x: 0, y: 4 - 160 }, zoom)
  await page.mouse.up()
  await expect.poll(async () => Math.round((await level()) / zoom)).toBe(0)

  await page.reload()

  await editor.expectShape(start, 'stadium')
  await editor.expectShape(validate, undefined)
  await editor.expectShape(inStock, 'diamond')
  await expect(editor.relationships).toHaveCount(2)
  expect(Math.round(await level())).toBe(0)
  await expect(editor.heading).toHaveText('Overview: Checkout') // not yet
  expect(consoleErrors).toEqual([])
})
