import { test, expect } from './fixtures.ts'

// J186 D2 written anywhere comes in as it is written: docs/journeys.md#j186-d2-written-anywhere-comes-in-as-it-is-written

/** A made-up shop as D2's own examples write one: a person, a container round two boxes, styles, a tooltip, a direction. */
const SHOP = [
  'direction: right',
  'title: Shop {shape: text; near: top-center}',
  'users: Customers {shape: person}',
  'shop: Shop {',
  '  web: Web App {style.fill: "#bfdbfe"}',
  '  db: Orders {shape: cylinder}',
  '  web -> db: reads {style.stroke: red; style.stroke-dash: 3}',
  '}',
  'users -> shop.web: browses',
  'users.tooltip: Everyone who buys',
].join('\n')

test('J186 D2 of another tool comes in with its shapes, fills, nesting and dashed lines, and says what it left out', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openImport('D2')
  await page.keyboard.insertText(SHOP)
  await page.getByRole('dialog', { name: 'Import D2' }).getByRole('button', { name: 'Import diagram' }).click()
  expect(await editor.closeImportReport('D2')).toBe('4 boxes and 2 connections came in, laid out by Drillgram. Left out: the direction "right" and 1 tooltip.')

  // A person, and a container: a box with what stands in it inside, the line made inside shown one level up.
  await expect(editor.element('Customers')).toBeVisible()
  await expect(editor.element('Shop')).toBeVisible()
  await expect(editor.relationship('browses')).toBeVisible()
  await editor.drillDown('Shop')
  await editor.expectFill(editor.element('Web App'), 'blue')
  await editor.expectShape(editor.element('Orders'), 'cylinder')
  const reads = editor.relationship('reads')
  await expect(reads).toHaveAttribute('data-line', 'dashed')
  await expect(reads).toHaveAttribute('data-colour', 'red')
  expect(consoleErrors).toEqual([])
})

/** Drillgram's own D2 of a class drawn as a cylinder: an agent makes one of a table. */
const STORE = `vars: {
  c4-level: context
}
"OrderStore": "«table»\\nOrder store" {
  shape: cylinder
  # UML Class
  # UML {"stereotypes":["table"]}
}
`

test('J186 A class that came in as a cylinder is one still after its form is saved with nothing typed', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importDiagram('D2', STORE)
  const store = editor.element('Order store')
  await editor.expectShape(store, 'cylinder')

  await editor.openEditForm('Order store')
  const form = page.getByRole('form', { name: 'Edit box' })
  await expect(form.getByRole('textbox', { name: 'Stereotypes' })).toHaveValue('table')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toBeHidden()
  await editor.expectShape(store, 'cylinder')
  expect(consoleErrors).toEqual([])
})
