import { test, expect } from './fixtures.ts'

// J55 A connection with a colour: docs/journeys.md#j55-a-connection-with-a-colour
test('J55 A connection takes a colour in its form, at once, and keeps it', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop')
  await editor.addElement('Software System', 'Billing')
  await editor.connect('Shop', 'Billing', 'Calls')
  const line = editor.relationship('Calls')
  const stroke = async () => (await editor.drawnPath(line)).evaluate((path) => getComputedStyle(path).stroke)
  const usual = await stroke()
  await expect(line).not.toHaveAttribute('data-colour')

  // The form of a connection offers the colours; the one in use is ticked.
  await line.getByText('Calls').dblclick({ force: true })
  // Under "Style": the label and its technology come first.
  await editor.openLineStyle()
  const colours = page.getByRole('radiogroup', { name: 'Colour' })
  await expect(colours.getByRole('radio')).toHaveCount(9)
  await expect(colours.getByRole('radio', { name: 'No colour' })).toBeChecked()

  // A press colours the line at once, and its arrowhead; the form stays open.
  await colours.getByRole('radio', { name: 'Orange' }).click()
  await expect(line).toHaveAttribute('data-colour', 'orange')
  await expect(colours.getByRole('radio', { name: 'Orange' })).toBeChecked()
  await expect.poll(stroke).not.toBe(usual)
  const orange = await stroke()
  await colours.getByRole('radio', { name: 'Blue' }).click()
  await expect(line).toHaveAttribute('data-colour', 'blue')
  await expect.poll(stroke).not.toBe(orange)
  await expect(page.getByRole('textbox', { name: 'Relationship label' })).toHaveValue('Calls')
  await page.keyboard.press('Escape')

  // One undo per colour; the colour is kept over a reload and through a new label.
  await editor.undo()
  await expect(line).toHaveAttribute('data-colour', 'orange')
  await editor.redo()
  await editor.relabel('Calls', 'Pays with')
  await page.reload()
  const kept = editor.relationship('Pays with')
  await expect(kept).toHaveAttribute('data-colour', 'blue')

  // "No colour" gives the usual line back.
  await kept.getByText('Pays with').dblclick({ force: true })
  await page.getByRole('radiogroup', { name: 'Colour' }).getByRole('radio', { name: 'No colour' }).click()
  await expect(kept).not.toHaveAttribute('data-colour')
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})

test('J55 A line that is chosen is seen to be, a coloured one in its colour, also once something else has the focus', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importMermaid('flowchart LR\n  api[API] -->|rest| db[(Orders DB)]\n  api -->|events| mq[Broker]\n  linkStyle 1 stroke:#f97316')
  const stroke = async (label: string) => (await editor.drawnPath(editor.relationship(label))).evaluate((path) => getComputedStyle(path).stroke)
  for (const label of ['events', 'rest']) {
    const line = editor.relationship(label)
    await editor.clickCanvas()
    await editor.expectSelected(line, false)
    const colour = await stroke(label)

    // The press gives it the focus as well, which is 3 px of the screen wide (J37).
    await editor.chooseLine(label)
    await expect.poll(() => editor.widthDrawn(line)).toBeGreaterThanOrEqual(2.99)
    // A zoom further out takes the focus along, and the line stays chosen.
    await page.getByRole('button', { name: 'Zoom out' }).click()
    await expect(line).not.toBeFocused()
    await editor.expectSelected(line)
    const chosen = await editor.widthDrawn(line)
    if (label === 'events') expect(await stroke(label)).toBe(colour)
    else expect(await stroke(label)).not.toBe(colour)
    // Focused again there, it is as wide as any line with the focus.
    await line.focus()
    await expect.poll(() => editor.widthDrawn(line)).toBeGreaterThanOrEqual(2.99)

    await editor.clickCanvas()
    await editor.expectSelected(line, false)
    await expect.poll(() => stroke(label)).toBe(colour)
    expect(chosen, `"${label}" is drawn wider while it is chosen`).toBeGreaterThanOrEqual(1.5 * (await editor.widthDrawn(line)))
  }
  expect(consoleErrors).toEqual([])
})

test('J55 The end of a line that is chosen is drawn in the colour of the line, its arrowhead and the signs of UML alike', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const stroke = async (label: string) => (await editor.drawnPath(editor.relationship(label))).evaluate((path) => getComputedStyle(path).stroke)
  /** The colour of a line at rest and chosen; its ends have the same, and no other, each time. */
  const inks = async (label: string) => {
    const line = editor.relationship(label)
    const asTheLine = () => expect.poll(async () => (await editor.endInks(line)).join() === (await stroke(label)), `The ends of "${label}" in the colour of their line`).toBe(true)
    await editor.clickCanvas()
    await editor.expectSelected(line, false)
    await asTheLine()
    const rest = await stroke(label)
    await editor.chooseLine(label)
    await asTheLine()
    const chosen = await stroke(label)
    await editor.clickCanvas()
    await expect.poll(() => stroke(label)).toBe(rest)
    await asTheLine()
    return { rest, chosen }
  }

  await editor.importMermaid('flowchart LR\n  api[API] -->|rest| db[(Orders DB)]\n  api -->|events| mq[Broker]\n  linkStyle 1 stroke:#f97316')
  const atRest: string[] = []
  for (const colorScheme of ['light', 'dark'] as const) {
    // The page asks for the theme of the system as it loads.
    await page.emulateMedia({ colorScheme })
    await page.reload()
    const [plain, coloured] = [await inks('rest'), await inks('events')]
    expect(plain.chosen, 'In ink while it is chosen').not.toBe(plain.rest)
    expect(coloured.chosen, 'In its colour while it is chosen').toBe(coloured.rest)
    atRest.push(plain.rest)
  }
  expect(atRest[1], 'The dark theme has a grey of its own').not.toBe(atRest[0])

  // A line of UML has signs in place of the arrowhead: here the filled diamond of a composition.
  await editor.importMermaid('classDiagram\n  Order *-- Item : holds')
  const holds = await inks('holds')
  expect(holds.chosen, 'In ink while it is chosen').not.toBe(holds.rest)
  expect(consoleErrors).toEqual([])
})

test('J55 A flowchart brings the colours of its arrows along', async ({ editor }) => {
  await editor.open()
  await editor.importMermaid('flowchart LR\n  api[API] -->|rest| db[(Orders DB)]\n  api -->|events| mq[Broker]\n  linkStyle 0 stroke:#22c55e\n  linkStyle 1 stroke:#f97316')
  await expect(editor.relationship('rest')).toHaveAttribute('data-colour', 'green')
  await expect(editor.relationship('events')).toHaveAttribute('data-colour', 'orange')
})
