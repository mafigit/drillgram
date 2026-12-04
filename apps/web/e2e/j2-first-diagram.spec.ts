import { test, expect } from './fixtures.ts'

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
  // What it is in UML comes after the technology: most boxes are no UML element.
  const after = await page.getByRole('textbox', { name: 'Technology' }).evaluate(
    (technology) => !!(technology.compareDocumentPosition(document.querySelector('select[aria-label="UML"]')!) & Node.DOCUMENT_POSITION_FOLLOWING),
  )
  expect(after).toBe(true)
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

test('J2 The form for a new line\'s label stands beside the line, not on it', async ({ page, editor }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop')
  const form = page.getByRole('textbox', { name: 'Relationship label' }).locator('xpath=ancestor::form[1]')
  await expect(form).toBeVisible()
  const line = editor.canvas.locator('.vue-flow__edge').last().locator('path.vue-flow__edge-path')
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
  const style = [page.getByRole('radio', { name: 'Orange' }), page.getByRole('combobox', { name: 'UML relationship' }), page.getByRole('radio', { name: 'Dotted' })]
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
  // Label, technology, Delete and "Style": colour, line, UML and constraint wait under it.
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
  await expect(page.getByRole('combobox', { name: 'UML relationship' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add constraint' })).toBeVisible()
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

test('J2 The toolbar\'s buttons stay where they are when a card is selected', async ({ page, editor, viewport }) => {
  test.skip((viewport?.width ?? 0) < 1024, 'Narrower, the toolbar with Group and Delete needs the room up to the zoom buttons: it moves left to keep clear of them')
  // A desktop's screen: at 1280 px the toolbar with Group and Delete reaches nearly to the zoom buttons.
  await page.setViewportSize({ width: 1440, height: 900 })
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.clickCanvas()
  const toolbar = page.getByRole('toolbar', { name: 'Diagram tools' })
  const addShape = toolbar.getByRole('button', { name: 'Add shape' })
  await expect(toolbar.getByRole('button', { name: 'Delete' })).toHaveCount(0)
  const before = (await addShape.boundingBox())!
  await editor.element('Online Shop').click()
  await expect(toolbar.getByRole('button', { name: 'Delete' })).toBeVisible()
  await expect.poll(async () => Math.round((await addShape.boundingBox())!.x)).toBe(Math.round(before.x))
  // Delete says what it is: in the destructive colour, not as Group is.
  const red = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'))
    probe.style.color = 'var(--destructive)'
    const colour = getComputedStyle(probe).color
    probe.remove()
    return colour
  })
  await expect(toolbar.getByRole('button', { name: 'Delete' })).toHaveCSS('color', red)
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
  const from = (await handle('Customer').boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 60, from.y + 120, { steps: 6 })
  await expect(handle('Online Shop')).toHaveCSS('opacity', '1')
  await page.mouse.up()
})
