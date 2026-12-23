import { readFile } from 'node:fs/promises'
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
  const look = await editor.shapeOf(order).evaluate((node, words) => {
    const card = node.getBoundingClientRect()
    const name = words!.getBoundingClientRect()
    const [attributes, operations] = [...node.querySelectorAll('[aria-label="Attributes"], [aria-label="Operations"]')].map((part) => part.getBoundingClientRect())
    return {
      order: name.bottom <= attributes!.top + 1 && attributes!.bottom <= operations!.top + 1,
      inside: operations!.bottom <= card.bottom + 1 && attributes!.left >= card.left - 1,
      line: parseFloat(getComputedStyle(node.querySelector('[aria-label="Operations"]')!).borderTopWidth),
    }
  }, await editor.nameOf(order).elementHandle())
  expect(look).toMatchObject({ order: true, inside: true })
  expect(look.line).toBeGreaterThan(0)

  // An abstract class: its name slanted. And one more class.
  await editor.addClass('Party', { attributes: ['+name: String'], abstract: true })
  await expect(editor.element('Party').getByText('Party', { exact: true })).toHaveCSS('font-style', 'italic')
  await editor.addClass('Customer', { attributes: ['-email: String'] })

  // A generalization: a hollow triangle at the general class. An association: a multiplicity at each end.
  await editor.connectAs('Customer', 'Party', 'Generalization')
  await editor.connectAs('Customer', 'Order', 'Association', { source: '1', target: '1..*', role: 'orders' })
  const generalization = editor.umlRelationship('Generalization')
  const association = editor.umlRelationship('Association')
  await expect(generalization.getByTestId('uml-end-target')).toHaveAttribute('data-mark', 'triangle')
  await expect(association.getByTestId('uml-end-target')).toHaveText(/1\.\.\*/)
  await expect(association.getByTestId('uml-end-target')).toContainText('orders')
  await expect(association.getByTestId('uml-end-source')).toHaveText('1')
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
  await expect(editor.element('Invoice').getByTestId('card-type')).toHaveText('Go struct')

  // Kept over a reload.
  await page.reload()
  await expect(editor.element('Order').getByRole('list', { name: 'Attributes' }).getByRole('listitem')).toHaveText(['-id: UUID', '+total: Money [0..1]'])
  await expect(editor.umlRelationship('Association').getByTestId('uml-end-target')).toHaveText(/1\.\.\*/)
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
  await expect(editor.element('Party').getByText('Party', { exact: true })).toHaveCSS('font-style', 'italic')
  await expect(editor.umlRelationship('Generalization')).toHaveCount(1)
  await expect(editor.umlRelationship('Association').getByTestId('uml-end-target')).toHaveText(/1\.\.\*/)
  await expect(editor.notation).toHaveAccessibleName('Notation: UML class diagram')
  expect(consoleErrors).toEqual([])
})
