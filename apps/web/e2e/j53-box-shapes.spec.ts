import { test, expect } from './fixtures.ts'

// J53 A box with a shape: docs/journeys.md#j53-a-box-with-a-shape

test('J53 A box takes a shape that says what it is: a database is a cylinder', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // The Basic library has the shapes; a search finds them by what they are.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await page.getByRole('tab', { name: 'Basic' }).click()
  const offered = await page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  expect(offered).toEqual(expect.arrayContaining(['Add Box', 'Add Database', 'Add Queue', 'Add Document', 'Add Decision', 'Add Cloud']))
  await page.getByRole('searchbox', { name: 'Search shapes' }).fill('database')
  await page.getByRole('list', { name: 'Shapes found' }).getByRole('listitem', { name: 'Add Database', exact: true }).click()

  // The form starts with that shape; the card is drawn as it.
  const form = page.getByRole('form', { name: 'New box' })
  await expect(form.getByRole('combobox', { name: 'Shape' })).toHaveValue('cylinder')
  await form.getByRole('textbox', { name: 'Title' }).fill('Orders DB')
  await page.keyboard.press('Enter')
  const db = editor.element('Orders DB')
  await editor.expectShape(db, 'cylinder')
  // The outline is the card's size, its two lines the body and the rim of its lid; under it lies no
  // rectangle of the card's own. The name keeps clear of the cylinder's top.
  const look = await editor.shapeLook(db)
  expect(look).toMatchObject({ fits: true, lines: 2 })
  expect(look.clear).toBeGreaterThan(24)
  await editor.expectNoBox(db)

  // Any box says its shape in its form, a C4 container too; "Rectangle" is the plain card again.
  await editor.addElement('Container', 'Events')
  await editor.openEditForm('Events')
  const edit = page.getByRole('form', { name: 'Edit container' })
  await editor.openBoxStyle(edit)
  await edit.getByRole('combobox', { name: 'Shape' }).selectOption({ label: 'Queue' })
  await edit.getByRole('button', { name: 'Save' }).click()
  const events = editor.element('Events')
  await editor.expectShape(events, 'queue')
  await expect(events.getByTestId('card-type')).toHaveText('Container')
  await editor.openEditForm('Orders DB')
  await page.getByRole('form', { name: 'Edit box' }).getByRole('combobox', { name: 'Shape' }).selectOption({ label: 'Rectangle' })
  await page.getByRole('form', { name: 'Edit box' }).getByRole('button', { name: 'Save' }).click()
  await editor.expectShape(db, undefined)

  // A person and a piece of code are drawn their own way: no shape to choose.
  await editor.pickShape('Person')
  await expect(page.getByRole('form', { name: 'New person' }).getByRole('combobox', { name: 'Shape' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // A box with a shape is a box like any other: it connects, is copied with its shape, and is kept.
  await editor.connect('Orders DB', 'Events', 'Publishes to')
  await events.click()
  await events.getByRole('button', { name: 'Duplicate' }).click()
  await editor.expectShape(editor.element('Events copy'), 'queue')
  await page.reload()
  await editor.expectShape(editor.element('Events'), 'queue')
  expect(consoleErrors).toEqual([])
})

test('J53 The Flowchart library has the rest of the shapes; a text has no outline, a comment a brace', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Add shape' }).click()
  await editor.pickLibrary('Flowchart')
  const offered = await page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  expect(offered).toEqual(
    expect.arrayContaining(['Add Trapezoid', 'Add Manual operation', 'Add Documents', 'Add Disk', 'Add Comment', 'Add Browser', 'Add Data store', 'Add Or', 'Add Junction', 'Add Speech bubble']),
  )
  expect(offered).toHaveLength(39)
  await page.getByRole('tab', { name: 'Basic' }).click()
  // The device (#51) is one of Basic's too.
  await expect(page.getByRole('tabpanel').getByRole('button')).toHaveCount(28)

  // A pile of documents: its outline and the edges of the two sheets behind.
  await page.getByRole('searchbox', { name: 'Search shapes' }).fill('pile of documents')
  await page.getByRole('list', { name: 'Shapes found' }).getByRole('listitem', { name: 'Add Documents', exact: true }).click()
  await page.getByRole('form', { name: 'New box' }).getByRole('textbox', { name: 'Title' }).fill('Reports')
  await page.keyboard.press('Enter')
  const reports = editor.element('Reports')
  await editor.expectShape(reports, 'documents')
  expect((await editor.shapeLook(reports)).lines).toBe(3)

  // A text: nothing is drawn around it until it is selected.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await page.getByRole('tab', { name: 'Basic' }).click()
  await page.getByRole('button', { name: 'Add Text', exact: true }).click()
  await page.getByRole('form', { name: 'New box' }).getByRole('textbox', { name: 'Title' }).fill('Only words')
  await page.keyboard.press('Enter')
  const words = editor.element('Only words')
  await editor.expectShape(words, 'text')
  await editor.expectEdge(words, true)
  await editor.canvas.click({ position: { x: 5, y: 200 } })
  await editor.expectEdge(words, false)
  await editor.expectNoGround(words)

  // The form offers every shape, in the two groups; the shape is kept.
  await editor.openEditForm('Only words')
  const shape = page.getByRole('form', { name: 'Edit box' }).getByRole('combobox', { name: 'Shape' })
  await expect(shape.locator('optgroup')).toHaveCount(3)
  // 80, then the state machine's vertices (J105: seven), the deployment's 3D box (J110) and the device (#51).
  await expect(shape.locator('option')).toHaveCount(89)
  await shape.selectOption({ label: 'Comment' })
  await page.getByRole('form', { name: 'Edit box' }).getByRole('button', { name: 'Save' }).click()
  await editor.expectShape(words, 'brace')
  await page.reload()
  await editor.expectShape(editor.element('Only words'), 'brace')
  await editor.expectShape(editor.element('Reports'), 'documents')

  // A flowchart that names its shapes brings them along, under any of Mermaid's names for them.
  await editor.importMermaid('flowchart TD\n  a@{ shape: lin-cyl, label: "Archive" } --> b@{ shape: manual-input, label: "Typed in" }\n  c[/Priority\\]')
  await editor.expectShape(editor.element('Archive'), 'disk')
  await editor.expectShape(editor.element('Typed in'), 'manualInput')
  await editor.expectShape(editor.element('Priority'), 'trapezoid')
  expect(consoleErrors).toEqual([])
})

test('J53 A connector reaches the outline of a shape, not the rectangle around it', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  // A speech bubble, a box below it and a triangle to its right, each connected to it.
  const said = await editor.addShape('Flowchart', 'Speech bubble', 'Said')
  await editor.addElement('Box', 'Speaker')
  await editor.addShape('Flowchart', 'Triangle', 'Extract')
  const at = async (name: string) => (await editor.element(name).boundingBox())!
  const bubble = await at('Said')
  const below = await at('Speaker')
  await editor.move('Speaker', { x: bubble.x - below.x, y: bubble.y + bubble.height + 160 - below.y })
  const right = await at('Extract')
  await editor.move('Extract', { x: bubble.x + bubble.width + 200 - right.x, y: bubble.y + (bubble.height - right.height) / 2 - right.y })
  await editor.connect('Speaker', 'Said', 'Asks')
  await editor.connect('Extract', 'Said', 'Quotes')
  await editor.expectShape(said, 'speechBubble')

  // The arrow from below ends at the bubble's round lower side, not at the corner of its tail's
  // box; the line from the triangle starts at its slanted side.
  await expect.poll(() => editor.gapToOutline(editor.relationship('Asks'), 'end', 'Said')).toBeLessThan(2)
  await expect.poll(() => editor.gapToOutline(editor.relationship('Quotes'), 'start', 'Extract')).toBeLessThan(2)
  // Still upright and level only (J30).
  expect(await editor.slantedPieces(editor.relationship('Asks'))).toBe(0)
  expect(await editor.slantedPieces(editor.relationship('Quotes'))).toBe(0)
  await page.screenshot({ path: test.info().outputPath('outlines.png') })
  expect(consoleErrors).toEqual([])
})
