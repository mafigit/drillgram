import { readFile } from 'node:fs/promises'
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

// J89 A UML class diagram: docs/journeys.md#j89-a-uml-class-diagram
test('J89 Classes with their compartments, a generalization and an association 1..*, kept and read back from Mermaid', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // The view's notation is a hint: "Add shape" opens on the UML library, nothing else is refused.
  // Beside the view tabs, a button no wider than its icon until a notation is picked: the row
  // stays short and covers no more of the canvas.
  const plain = await editor.notation.boundingBox()
  expect(plain!.width).toBeLessThanOrEqual(36)
  await editor.setNotation('UML class diagram')
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'UML', exact: true, selected: true })).toBeVisible()
  const offered = () => page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  await expect.poll(offered).toEqual(['Add Class', 'Add Interface', 'Add Enumeration', 'Add Data Type', 'Add Actor', 'Add Use Case', 'Add Package', 'Add Object'])
  await page.keyboard.press('Escape')

  // A class: its attributes and its operations, a row each, written as UML writes them.
  await editor.addClass('Order', { attributes: ['-id: UUID', '+total: Money [0..1]'], operations: ['+place(): Boolean'] })
  const order = editor.element('Order')
  await expect(order.getByRole('list', { name: 'Attributes' }).getByRole('listitem')).toHaveText(['-id: UUID', '+total: Money [0..1]'])
  await expect(order.getByRole('list', { name: 'Operations' }).getByRole('listitem')).toHaveText(['+place(): Boolean'])
  // Drawn as UML draws a class: the name over a line, then a compartment each, all inside the card.
  const look = await editor.compartmentsOf(order)
  expect(look).toMatchObject({ order: true, inside: true })
  expect(look.line).toBeGreaterThan(0)

  // An abstract class: its name slanted. And one more class.
  await editor.addClass('Party', { attributes: ['+name: String'], abstract: true })
  await expect(await editor.nameDrawnOf(editor.element('Party'))).toHaveCSS('font-style', 'italic')
  await editor.addClass('Customer', { attributes: ['-email: String'] })

  // A generalization: a hollow triangle at the general class. An association: a multiplicity at each end.
  await editor.connectAs('Customer', 'Party', 'Generalization')
  await editor.connectAs('Customer', 'Order', 'Association', { source: '1', target: '1..*', role: 'orders' })
  const generalization = editor.umlRelationship('Generalization')
  const association = editor.umlRelationship('Association')
  await editor.expectEndMark(generalization, 'target', 'triangle')
  await editor.expectEndSays(association, 'target', '1..*')
  await editor.expectEndSays(association, 'target', 'orders')
  await editor.expectEndSays(association, 'source', /^1$/)
  await expect(editor.key).toContainText('Generalization')
  await expect(editor.key).toContainText('Association, with a multiplicity at each end')
  await expect(editor.key).toContainText('Class: attributes, then operations')

  // A piece of code (J46) becomes a UML class in its form, and stays code.
  await editor.addShape('Code', 'Go', 'Invoice')
  await editor.openEditForm('Invoice')
  const edit = page.getByRole('form', { name: 'Edit code' })
  await editor.openBoxStyle(edit)
  await edit.getByRole('combobox', { name: 'UML' }).selectOption('Class')
  await edit.getByRole('group', { name: 'Attributes' }).getByRole('textbox', { name: 'Attribute' }).fill('+number: String')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(editor.element('Invoice').getByRole('list', { name: 'Attributes' })).toHaveText('+number: String')
  await editor.expectType(editor.element('Invoice'), 'Go struct')

  // Kept over a reload.
  await page.reload()
  await expect(editor.element('Order').getByRole('list', { name: 'Attributes' }).getByRole('listitem')).toHaveText(['-id: UUID', '+total: Money [0..1]'])
  await editor.expectEndSays(editor.umlRelationship('Association'), 'target', '1..*')
  await expect(editor.notation).toHaveAccessibleName('Notation: UML class diagram')

  // Mermaid writes it as a class diagram.
  const mermaid = await readFile(await (await editor.exportAs('Mermaid')).path(), 'utf8')
  expect(mermaid).toContain('classDiagram')
  expect(mermaid).toContain('Customer --|> Party')
  expect(mermaid).toContain('Customer "1" -- "1..*" Order')
  expect(mermaid).toMatch(/class Order \{\n\s+-id : UUID\n\s+\+total : Money\[0\.\.1\]\n\s+\+place\(\) Boolean\n\s+\}/)
  expect(mermaid).toMatch(/class Party \{\n\s+<<abstract>>/)

  // Read back onto an empty view: the same classes, compartments and ends.
  await editor.addView('Read back', { empty: true })
  await editor.importMermaid(mermaid)
  await expect(editor.element('Order').getByRole('list', { name: 'Operations' }).getByRole('listitem')).toHaveText(['+place(): Boolean'])
  await expect(await editor.nameDrawnOf(editor.element('Party'))).toHaveCSS('font-style', 'italic')
  await expect(editor.umlRelationship('Generalization')).toHaveCount(1)
  await editor.expectEndSays(editor.umlRelationship('Association'), 'target', '1..*')
  await expect(editor.notation).toHaveAccessibleName('Notation: UML class diagram')
  expect(consoleErrors).toEqual([])
})

test('J89 A long name of a class or a table goes beside the sign that opens it as far as there is room, and takes no line and no height for it', async ({ editor, page }) => {
  await editor.open()
  // Four rows fill a card of the usual height.
  const ROWS = ['id', 'total', 'paidAt', 'sentAt']
  const addTable = async (name: string, rows: string[]) => {
    await page.getByRole('button', { name: 'Add shape' }).click()
    await page.getByRole('searchbox', { name: 'Search shapes' }).fill('table')
    await page.getByRole('list', { name: 'Shapes found' }).getByRole('listitem', { name: 'Add Table', exact: true }).click()
    const form = page.getByRole('form', { name: 'New box' })
    await form.getByRole('textbox', { name: 'Title', exact: true }).fill(name)
    const columns = form.getByRole('textbox', { name: 'Column', exact: true })
    for (const [at, row] of rows.entries()) {
      if (at > 0) await form.getByRole('button', { name: 'Add column' }).click()
      await columns.nth(at).fill(row)
    }
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    return editor.element(name)
  }
  /** How far the words of a name start from the end of the sign and from the middle of the card, how many lines they take, and how tall the card is, in px of the diagram. */
  const laidOut = async (card: Locator, name: string) => {
    await expect(card).toBeVisible()
    const zoom = await editor.zoom()
    // Further out a card says its name larger, and its sign is elsewhere.
    expect(zoom, `the zoom at ${name}`).toBeGreaterThanOrEqual(0.9)
    const [sign, box, words] = [await editor.openSignBox(name), (await editor.shapeOf(card).boundingBox())!, await editor.nameLaidOn(card)]
    return { clear: (words.left - sign.x - sign.width) / zoom, middle: ((words.left + words.right) / 2 - box.x - box.width / 2) / zoom, lines: words.lines, height: Math.round(box.height / zoom) }
  }
  for (const [kind, add] of [
    ['Classes', (name: string) => editor.addClass(name, { attributes: ROWS })],
    ['Tables', (name: string) => addTable(name, ROWS)],
  ] as const) {
    await editor.addView(kind, { empty: true })
    const [short, near, wide] = [`Order in ${kind}`, `PAYMENT of my ${kind === 'Classes' ? 'HOUSE' : 'HOMES'}`, `Payments of a whole ${kind === 'Classes' ? 'day' : 'era'}`]
    const usual = await laidOut(await add(short), short)
    expect(usual, short).toMatchObject({ lines: 1 })
    expect(Math.abs(usual.middle), `${short} in the middle`).toBeLessThan(1)
    for (const name of [near, wide]) {
      const moved = await laidOut(await add(name), name)
      expect(moved, name).toMatchObject({ lines: 1, height: usual.height })
      expect(moved.middle, `${name} right of the middle`).toBeGreaterThan(2)
      expect(moved.clear, `${name} beside the sign`).toBeGreaterThanOrEqual(0)
    }
    await editor.expectWordsWhole(editor.element(wide), ROWS.at(-1)!)
  }
  // One without columns says so on one line, as before.
  await editor.addView('No columns', { empty: true })
  const empty = 'Payments of a whole age'
  const without = await laidOut(await addTable(empty, []), empty)
  expect(without).toMatchObject({ lines: 1 })
  await expect(editor.element(empty).getByText('No columns yet')).toBeVisible()
})
