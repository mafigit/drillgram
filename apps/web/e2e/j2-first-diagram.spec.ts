import type { Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { frames } from './support/work.ts'

// J2 First diagram: docs/journeys.md#j2-first-diagram
test('J2 First diagram survives a reload', async ({ page, editor }) => {
  await editor.open()

  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop', 'Places orders in')

  await page.reload()

  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.relationship('Places orders in')).toBeVisible()
})

test('J2 A box without a title is not added, and the form says why', async ({ page, editor }) => {
  await editor.open()

  await editor.pickShape('Container')
  // It asks nothing of UML: most boxes are no UML element, and UML shows only where it is in use (J117).
  await expect(page.getByRole('textbox', { name: 'Technology' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'UML' })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Technology' }).fill('Node.js')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  const title = page.getByRole('textbox', { name: 'Title' })
  await expect(title).toBeVisible()
  await expect(title).toHaveAttribute('aria-invalid', 'true')
  await expect(title).toHaveAccessibleDescription('Give it a name.')
  await expect(page.getByRole('textbox', { name: 'Technology' })).toHaveValue('Node.js')
  await expect(title).toBeFocused()

  await title.fill('Shop API')
  await expect(title).not.toHaveAttribute('aria-invalid', 'true')
  await page.keyboard.press('Enter')
  await expect(editor.element('Shop API')).toBeVisible()
  // The keyboard goes on from the new card.
  await expect(editor.element('Shop API')).toBeFocused()
})

for (const [what, open, opened] of [
  ['menu opened', (editor, page) => editor.fileButton.click(), (page) => page.getByRole('menuitem', { name: 'Share' })],
  ['search asked for by key', (editor, page) => page.keyboard.press('ControlOrMeta+k'), (page) => page.getByRole('dialog').getByRole('combobox')],
] as [string, (editor: DiagramEditor, page: Page) => Promise<void>, (page: Page) => Locator][])
  test(`J2 A new card that is drawn late takes the keyboard from no ${what} meanwhile`, async ({ page, editor }) => {
    // On a slow line the card waits for its fonts. Held by what the page asks the browser, not by their
    // files: WebKit says of a font on its way that it is there.
    await page.addInitScript(() => {
      const { fonts } = document
      const [check, load] = [fonts.check.bind(fonts), fonts.load.bind(fonts)]
      let here = false
      let come = () => {}
      const held = new Promise<void>((resolve) => (come = resolve))
      fonts.check = (...asked) => here && check(...asked)
      fonts.load = (...asked) => held.then(() => load(...asked))
      Object.assign(window, { fontsCome: () => ((here = true), come()) })
    })
    await editor.open()
    await editor.addElement('Software System', 'Online Shop')
    await open(editor, page)
    await expect(opened(page)).toBeVisible()
    await expect(editor.element('Online Shop')).toHaveCount(0)

    await page.evaluate(() => (window as unknown as { fontsCome: () => void }).fontsCome())
    await expect(editor.element('Online Shop')).toHaveCount(1)
    await frames(page, 5)
    await expect(opened(page)).toBeVisible()
    await expect(editor.element('Online Shop')).not.toBeFocused()
  })

// The click a drag ends with presses nothing, and Enter in a form is a click on its button: on a busy page, whose
// timers come late, the label was not saved (J120 in WebKit on CI). Its clock stands from the drop on: no timer comes.
test('J2 What is typed for a new line is saved by an Enter that comes while the page is still busy with the drop', async ({ page, editor }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  const shop = (await editor.element('Online Shop').boundingBox())!
  const to = { x: shop.x + shop.width / 2, y: shop.y + shop.height / 2 }
  await editor.holdLine('Customer', { x: to.x - 20, y: to.y }, to)
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5000)
  await page.mouse.up()
  await page.getByRole('textbox', { name: 'Relationship label' }).fill('Places orders in')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Relationship label' })).toHaveCount(0)
  await page.clock.resume()
  await expect(editor.relationship('Places orders in')).toBeVisible()
})

test('J2 The form for a new line\'s label stands beside the line, not on it', async ({ page, editor }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop')
  const form = page.getByRole('textbox', { name: 'Relationship label' }).locator('xpath=ancestor::form[1]')
  await expect(form).toBeVisible()
  const line = editor.pathOf(editor.lines.last())
  const covered = async () => {
    const box = (await form.boundingBox())!
    const points = await editor.pointsOfPath(line)
    return points.filter((p) => p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height).length
  }
  await expect.poll(covered).toBe(0)
  await expect.poll(async () => editor.outOfSight([editor.element('Online Shop'), editor.element('Customer')], { form })).toEqual([])
})

test('J2 The form for a new line\'s label keeps clear of the key, the toolbar and the other panels', async ({ page, editor }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  // Both low on the canvas, "Online Shop" bottom left, just right of the key: under the line
  // there is only the key and the toolbar.
  const canvas = (await editor.canvas.boundingBox())!
  const key = (await editor.key.boundingBox())!
  const putAt = async (name: string, x: number, bottom: number) => {
    const box = (await editor.element(name).boundingBox())!
    await editor.move(name, { x: x - box.x, y: bottom - (box.y + box.height) })
  }
  await putAt('Online Shop', key.x + key.width + 24, canvas.y + canvas.height - 40)
  await putAt('Customer', key.x + key.width + 400, canvas.y + canvas.height - 40)
  await editor.connect('Customer', 'Online Shop')
  const label = page.getByRole('textbox', { name: 'Relationship label' })
  await expect(label).toBeVisible()
  const over = {
    key: editor.key,
    toolbar: page.getByRole('toolbar', { name: 'Diagram tools' }),
    'zoom buttons': page.getByRole('button', { name: 'Zoom in' }),
    minimap: editor.canvas.getByRole('img', { name: 'Minimap' }),
    title: editor.title,
  }
  const fields = [label, page.getByRole('textbox', { name: 'Relationship technology' }), page.getByRole('button', { name: 'Delete relationship' }), page.getByRole('button', { name: 'Style' })]
  await expect.poll(async () => editor.outOfSight(fields, over)).toEqual([])
  // Opened, its style too.
  await page.getByRole('button', { name: 'Style' }).click()
  const style = [page.getByRole('radio', { name: 'Orange' }), page.getByRole('radio', { name: 'Dotted' })]
  await expect.poll(async () => editor.outOfSight([...fields, ...style], over)).toEqual([])
})

test('J2 The form for a line\'s label asks for the label and technology first, its style under "Style"', async ({ page, editor }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.connect('Customer', 'Online Shop')
  const label = page.getByRole('textbox', { name: 'Relationship label' })
  const style = page.getByRole('button', { name: 'Style' })
  // Label, technology, Delete and "Style": colour and line wait under it (UML only where it is in use, J117).
  await expect(label).toBeFocused()
  await expect(page.getByRole('textbox', { name: 'Relationship technology' })).toBeVisible()
  await expect(style).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('radiogroup', { name: 'Colour' })).toHaveCount(0)
  await expect(page.getByRole('radiogroup', { name: 'Line' })).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'UML relationship' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add constraint' })).toHaveCount(0)
  // Enter saves the label.
  await label.fill('Places orders in')
  await label.press('Enter')
  await expect(editor.relationship('Places orders in')).toBeVisible()

  // "Style" opens them, and stays open for the next line while the browser is open.
  await editor.openRelationshipForm('Places orders in')
  await expect(style).toHaveAttribute('aria-expanded', 'false')
  await style.click()
  await expect(style).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('radiogroup', { name: 'Colour' })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Line' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'UML relationship' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add constraint' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await editor.connect('Online Shop', 'Payments')
  await expect(style).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await page.reload()
  await editor.openRelationshipForm('Places orders in')
  await expect(style).toHaveAttribute('aria-expanded', 'true')

  // Closed, it stays closed; a line with a colour of its own opens it by itself.
  await page.getByRole('radiogroup', { name: 'Colour' }).getByRole('radio', { name: 'Orange' }).click()
  await style.click()
  await expect(style).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Escape')
  await editor.openRelationshipForm('Places orders in')
  await expect(style).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('radio', { name: 'Orange' })).toBeChecked()
})

test('J2 Two cards are connected without a drag: "Connect to…" in a card\'s actions', async ({ page, editor }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.cardAction('Customer', 'Connect to…')
  const picker = page.getByRole('dialog', { name: 'Connect "Customer" to' })
  await expect(picker.getByRole('textbox', { name: 'Find a card' })).toBeFocused()
  await expect(picker.getByRole('option', { name: /Online Shop/ })).toBeVisible()
  // Itself is not offered; the keyboard picks the other.
  await expect(picker.getByRole('option', { name: /Customer/ })).toHaveCount(0)
  await page.keyboard.type('Online')
  await page.keyboard.press('Enter')
  // The line is drawn and its label asked for, as after a drag: typed at once, nothing is lost
  // to the closing picker.
  await page.keyboard.type('Places orders in')
  await expect(page.getByRole('textbox', { name: 'Relationship label' })).toHaveValue('Places orders in')
  await expect(page.getByRole('textbox', { name: 'Relationship label' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(editor.relationship('Places orders in')).toHaveCount(1)
})

test('J2 A card\'s handle to connect shows on hover, on the selected card and while a line is drawn', async ({ page, editor, hasTouch }) => {
  test.skip(hasTouch, 'A touch screen has no hover: there the handle is always shown')
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.clickCanvas()
  const handle = (name: string) => editor.element(name).getByTestId('connection-handle')
  await page.mouse.move(0, 0)
  await expect(handle('Customer')).toHaveCSS('opacity', '0')
  await expect(handle('Online Shop')).toHaveCSS('opacity', '0')

  await editor.element('Customer').hover()
  await expect(handle('Customer')).toHaveCSS('opacity', '1')
  await expect(handle('Online Shop')).toHaveCSS('opacity', '0')

  await editor.element('Online Shop').click()
  await page.mouse.move(0, 0)
  await expect(handle('Online Shop')).toHaveCSS('opacity', '1')
  await expect(handle('Customer')).toHaveCSS('opacity', '0')
  await editor.clickCanvas()

  // While a line is drawn every card shows where lines start and end.
  await editor.takesHands()
  const from = (await handle('Customer').boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 60, from.y + 120, { steps: 6 })
  await expect(handle('Online Shop')).toHaveCSS('opacity', '1')
  await page.mouse.up()
})
