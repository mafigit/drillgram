import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

// J34 Quick menu on the canvas: docs/journeys.md#j34-quick-menu-on-the-canvas
test('J34 A right-click on the canvas opens a round menu that adds a card there', async ({ editor, consoleErrors }) => {
  await editor.open()
  const at = await editor.canvasPoint(0.3, 0.35)

  await editor.openQuickMenu(at)
  // No shape picked yet: the plain box only.
  await expect(editor.quickMenu.getByRole('menuitem')).toHaveText(['Add box', 'Add existing object'])
  // Nothing in the model yet: there is no existing object to add.
  await expect(editor.quickMenu.getByRole('menuitem', { name: 'Add existing object' })).toBeDisabled()
  // The items stand around the point that was clicked.
  for (const item of await editor.quickMenu.getByRole('menuitem').all()) {
    const box = (await item.boundingBox())!
    const distance = Math.hypot(box.x + box.width / 2 - at.x, box.y + box.height / 2 - at.y)
    expect(distance).toBeGreaterThan(40)
    expect(distance).toBeLessThan(150)
  }

  // Escape closes it and adds nothing.
  await editor.page.keyboard.press('Escape')
  await expect(editor.quickMenu).toHaveCount(0)

  await editor.openQuickMenu(at)
  await editor.quickMenu.getByRole('menuitem', { name: 'Add box' }).click()
  await expect(editor.quickMenu).toHaveCount(0)
  // The form floats where the ring was, not down in the toolbar.
  const form = (await editor.page.getByRole('form', { name: 'New box' }).boundingBox())!
  expect(at.x).toBeGreaterThan(form.x)
  expect(at.x).toBeLessThan(form.x + form.width)
  expect(at.y).toBeGreaterThan(form.y)
  expect(at.y).toBeLessThan(form.y + form.height)
  await editor.page.getByRole('textbox', { name: 'Title' }).fill('Online Shop')
  await editor.page.keyboard.press('Enter')
  // The card lands where the menu was opened.
  const shop = editor.element('Online Shop')
  await expect
    .poll(async () => {
      const box = await shop.boundingBox()
      return box !== null && at.x > box.x && at.x < box.x + box.width && at.y > box.y && at.y < box.y + box.height
    })
    .toBe(true)
  expect(consoleErrors).toEqual([])
})

test('J34 A box larger than most lies with its own middle where the menu was opened', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Billing')
  await editor.element('Billing').click()
  await page.keyboard.press('Delete')
  const at = await editor.canvasPoint(0.45, 0.4)
  await editor.openQuickMenu(at)
  await editor.quickMenu.getByRole('menuitem', { name: 'Add software system' }).click()
  await page.getByRole('textbox', { name: 'Title' }).fill('Online Shop')
  await page.getByRole('textbox', { name: 'Description' }).fill(['Sells:', ...Array.from({ length: 9 }, (_, i) => `- books of shelf ${i}`)].join('\n'))
  await page.getByRole('form', { name: 'New software system' }).locator('button[type=submit]').click()
  const shop = editor.element('Online Shop')
  // On the grid: at most half a step of it off, each way.
  const off = async () => {
    const box = (await shop.boundingBox())!
    return Math.max(Math.abs(box.x + box.width / 2 - at.x), Math.abs(box.y + box.height / 2 - at.y)) / (await editor.zoom())
  }
  await expect.poll(off).toBeLessThanOrEqual(11)
  expect((await shop.boundingBox())!.height / (await editor.zoom())).toBeGreaterThan(200)
  expect(consoleErrors).toEqual([])
})

test('J34 A box of the model picked in the menu lies with its own middle where it was opened', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')
  await page.getByRole('toolbar', { name: 'Diagram tools' }).getByRole('button', { name: 'Add sticky note' }).click()
  await page.getByRole('textbox', { name: 'Note' }).fill('Ask legal')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(editor.element('Ask legal')).toBeVisible()
  await editor.backTo('Overview')
  // A note is narrower and taller than a box. Both clear of the key and the buttons: the view would fit itself again.
  for (const [name, x] of [['Ask legal', 0.8], ['Web App', 0.2]] as const) {
    const at = await editor.canvasPoint(x, 0.5)
    await editor.openQuickMenu(at)
    await editor.quickMenu.getByRole('menuitem', { name: 'Add existing object' }).click()
    await page.getByRole('option', { name }).click()
    const card = editor.element(name)
    // On the grid: at most half a step of it off, each way.
    const off = async () => {
      const box = (await card.boundingBox())!
      return Math.max(Math.abs(box.x + box.width / 2 - at.x), Math.abs(box.y + box.height / 2 - at.y)) / (await editor.zoom())
    }
    await expect.poll(off, name).toBeLessThanOrEqual(11)
  }
  expect(consoleErrors).toEqual([])
})

test('J34 The menu offers the last six shapes picked, the latest first', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const at = await editor.canvasPoint(0.3, 0.35)
  // Away from where the cards land.
  const elsewhere = await editor.canvasPoint(0.7, 0.7)
  const offered = async () => {
    await editor.openQuickMenu(elsewhere)
    await expect(editor.quickMenu.getByRole('menuitem', { name: 'Add existing object' })).toBeVisible()
    const names = await editor.quickMenu.getByRole('menuitem').allTextContents()
    await page.keyboard.press('Escape')
    return names
  }

  for (const [library, shape] of [
    ['C4', 'Person'],
    ['C4', 'Software System'],
    ['C4', 'Container'],
    ['C4', 'Component'],
    ['Basic', 'Database'],
    ['Basic', 'Queue'],
    ['Basic', 'Cloud'],
  ]) {
    await page.getByRole('button', { name: 'Add shape' }).click()
    await page.getByRole('tab', { name: library }).click()
    await page.getByRole('button', { name: `Add ${shape}`, exact: true }).click()
    await page.keyboard.press('Escape')
  }
  // Seven picked: the first one is no longer offered.
  expect(await offered()).toEqual(['Add cloud', 'Add queue', 'Add database', 'Add component', 'Add container', 'Add software system', 'Add existing object'])

  // A shape picked in the ring comes first, and starts the form as itself.
  await editor.openQuickMenu(at)
  await editor.quickMenu.getByRole('menuitem', { name: 'Add database' }).click()
  await expect(page.getByRole('form', { name: 'New box' }).getByRole('combobox', { name: 'Shape' })).toHaveValue('cylinder')
  await page.getByRole('textbox', { name: 'Title' }).fill('Orders DB')
  await page.keyboard.press('Enter')
  await expect(editor.element('Orders DB')).toBeVisible()
  const latest = ['Add database', 'Add cloud', 'Add queue', 'Add component', 'Add container', 'Add software system', 'Add existing object']
  expect(await offered()).toEqual(latest)

  // The browser keeps them.
  await page.reload()
  await expect(editor.element('Orders DB')).toBeVisible()
  expect(await offered()).toEqual(latest)

  // Found by a thing of its language, a shape is offered as that thing and starts as it.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await page.getByRole('searchbox', { name: 'Search shapes' }).fill('trait')
  await page.getByRole('list', { name: 'Shapes found' }).getByRole('listitem', { name: 'Add Rust trait', exact: true }).click()
  await page.keyboard.press('Escape')
  expect(await offered()).toEqual(['Add Rust trait', ...latest.slice(0, 5), 'Add existing object'])
  await editor.openQuickMenu(elsewhere)
  await editor.quickMenu.getByRole('menuitem', { name: 'Add Rust trait' }).click()
  await expect(page.getByRole('form').getByRole('combobox', { name: 'What it is' })).toHaveValue('trait')
  expect(consoleErrors).toEqual([])
})

test('J34 A card that was just added is the selected one', async ({ editor }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Billing')
  // Delete takes the selection away: that is "Billing", the card added last, and only it.
  await editor.page.keyboard.press('Delete')
  await expect(editor.element('Billing')).toHaveCount(0)
  await expect(editor.element('Online Shop')).toBeVisible()
})

test('J34 A right-click on a card opens its actions', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Billing')
  await editor.clickCanvas()
  await editor.element('Online Shop').click({ button: 'right' })
  await expect(editor.quickMenu.getByRole('menuitem')).toHaveText(['Open', 'Edit', 'Icons', 'Connect to…', 'Delete'])
  // The card it is about is the selected one.
  await editor.expectSelected(editor.element('Online Shop'))
  await page.keyboard.press('Escape')
  await expect(editor.quickMenu).toHaveCount(0)

  await editor.element('Online Shop').click({ button: 'right' })
  await editor.quickMenu.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(page.getByRole('form', { name: 'Edit software system' })).toBeVisible()
  await page.keyboard.press('Escape')

  await editor.element('Online Shop').click({ button: 'right' })
  await editor.quickMenu.getByRole('menuitem', { name: 'Connect to…' }).click()
  await expect(page.getByRole('combobox', { name: 'Find a card' }).or(page.getByRole('textbox', { name: 'Find a card' }))).toBeVisible()
  await page.keyboard.press('Escape')

  await editor.element('Billing').click({ button: 'right' })
  await editor.quickMenu.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(editor.element('Billing')).toHaveCount(0)

  await editor.element('Online Shop').click({ button: 'right' })
  await editor.quickMenu.getByRole('menuitem', { name: 'Open' }).click()
  await expect(editor.title).toHaveText('Online Shop')
  expect(consoleErrors).toEqual([])
})

// A press on a card that is on its way has it stand, and its click is the card's wherever the card went meanwhile
// (J32). A right-click has no click: the next one, on the menu it opened, is the menu's own.
for (const [how, open] of [
  ['a click', (editor) => editor.quickMenu.getByRole('menuitem', { name: 'Open' }).click()],
  ['Enter', (editor) => editor.page.keyboard.press('Enter')],
] as [string, (editor: DiagramEditor) => Promise<void>][])
  test(`J34 The ring of a card right-clicked on its way to its place does what ${how} picks in it`, async ({ editor, consoleErrors }) => {
    await editor.open()
    const shop = await editor.addElement('Software System', 'Online Shop')
    const first = await editor.middleDrawn(shop)
    await editor.move('Online Shop', { x: 80, y: 0 })
    await expect.poll(async () => (await editor.middleDrawn(shop)).x - first.x).toBeGreaterThan(40)
    await editor.holdMotion()
    await editor.undo()
    await expect(editor.canvas).toHaveAttribute('aria-busy', 'true')
    // On its way, with its middle over the card where it goes, too.
    const at = await editor.middleDrawn(shop)
    expect(at.x - first.x).toBeGreaterThan(40)
    await editor.openQuickMenu(at)
    await expect(editor.quickMenu.getByRole('menuitem', { name: 'Open' })).toBeFocused()
    // The ring has opened.
    await editor.motionAt(1000)
    await open(editor)
    await editor.motionGoesOn()
    await expect(editor.title).toHaveText('Online Shop')
    expect(consoleErrors).toEqual([])
  })
