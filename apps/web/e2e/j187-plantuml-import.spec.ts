import { test, expect } from './fixtures.ts'

// J187 Import PlantUML: docs/journeys.md#j187-import-plantuml

/** A made-up class diagram as PlantUML writes one: a fill, a realization, a composition, a red dashed association, a note, a skinparam. */
const SHOP = [
  '@startuml',
  'title Shop',
  'skinparam monochrome false',
  'class Order #LightBlue {',
  '  +total : Money',
  '  +place()',
  '}',
  'interface Payable',
  'Order ..|> Payable',
  'Order "1" *-- "1..*" Line',
  'Order -[#red,dashed]-> Customer : belongs to',
  'note right of Order : Checked nightly',
  '@enduml',
].join('\n')

const HELLO = '@startuml\nAlice -> Bob : hello\nBob --> Alice : hi\n@enduml'

const C4 = '@startuml\n!include <C4/C4_Context>\nPerson(customer, "Customer")\nSystem(shop, "Shop")\nRel(customer, shop, "Buys in")\n@enduml'

test('J187 A PlantUML class diagram comes in as it is written, read off the page, and says what it left out', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Already here')
  await editor.openImport('PlantUML')
  const dialog = page.getByRole('dialog', { name: 'Import PlantUML' })
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'shop.puml', mimeType: 'text/plain', buffer: Buffer.from(SHOP) })
  // Read off the page's thread: the button says it works until the diagram is in.
  const busy = await editor.recordAttribute(dialog.getByRole('button', { name: 'Import diagram' }), 'aria-busy')
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  expect(await editor.closeImportReport('PlantUML')).toBe('5 boxes and 3 connections came in, laid out by Drillgram. Left out: 1 skinparam.')
  expect(await busy()).toEqual(['true', 'false'])

  // A class with its members, filled as the file says; the note a sticky note; the association red and dashed.
  await expect(editor.element('Order').locator('[data-fill="blue"]')).toHaveCount(1)
  await expect(editor.element('Order').getByRole('list', { name: 'attributes' }).getByRole('listitem')).toHaveText(['+total: Money'])
  await expect(editor.element('Checked nightly').getByTestId('card-shape')).toHaveAttribute('data-shape', 'stickyNote')
  const belongs = editor.relationship('belongs to')
  await expect(belongs).toHaveAttribute('data-colour', 'red')
  await expect(belongs).toHaveAttribute('data-line', 'dashed')
  await expect(editor.element('Already here')).toBeVisible()

  // One undo takes it all back.
  await editor.undo()
  await expect(editor.element('Order')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

/** The component inside the port, and then the port on the component: one of the two cannot be. */
const DOOR = '@startuml\nport Door {\n  component Shop\n}\ncomponent Shop {\n  port Door\n}\n@enduml'

test('J187 A port that PlantUML puts on a box inside that port comes in at once, where it stood first, and the report says so', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openImport('PlantUML')
  await page.keyboard.insertText(DOOR)
  await page.getByRole('button', { name: 'Import diagram' }).click()
  expect(await editor.closeImportReport('PlantUML')).toBe('2 boxes came in, laid out by Drillgram. Left out: 1 port on a box it holds, kept where it stood first.')
  await expect(editor.element('Door')).toBeVisible()

  // The diagram is stored, and the app opens with it.
  await page.reload()
  await expect(editor.element('Door')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J187 A port on a component in a package stands on that component', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openImport('PlantUML')
  await page.keyboard.insertText('@startuml\npackage Shop {\n  component Orders {\n    port api\n  }\n  component Stock\n}\n@enduml')
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await editor.closeImportReport('PlantUML')
  await editor.drillDown('Shop')
  await expect(editor.openLevel).toHaveText('Shop')

  // On the border of its component, half in and half out, not on the frame around the package.
  const port = editor.element('api')
  await expect(port).toBeVisible()
  await expect
    .poll(async () => {
      const [at, on] = [(await port.boundingBox())!, (await editor.element('Orders').boundingBox())!]
      const middle = { x: at.x + at.width / 2, y: at.y + at.height / 2 }
      const off = Math.min(Math.abs(middle.x - on.x), Math.abs(middle.x - on.x - on.width), Math.abs(middle.y - on.y), Math.abs(middle.y - on.y - on.height))
      return off < 3 && middle.x > on.x - 3 && middle.x < on.x + on.width + 3 && middle.y > on.y - 3 && middle.y < on.y + on.height + 3
    })
    .toBe(true)
  expect(consoleErrors).toEqual([])
})

test('J187 A PlantUML sequence diagram is a sequence diagram of its own; C4-PlantUML is refused in words; PlantUML pasted as Mermaid is read as PlantUML', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const field = await editor.openImport('PlantUML')
  await page.keyboard.insertText(C4)
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await expect(page.getByRole('dialog', { name: 'Import PlantUML' }).getByRole('alert')).toContainText('C4-PlantUML is not read yet')
  await expect(field).toHaveValue(C4)

  await field.fill('')
  await page.keyboard.insertText(HELLO)
  await page.getByRole('button', { name: 'Import diagram' }).click()
  expect(await editor.closeImportReport('PlantUML')).toBe('2 boxes and 2 messages came in, laid out by Drillgram. Nothing was left out.')
  await expect(page.getByRole('tab', { name: 'Sequence diagram', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['hello', 'hi'])

  await editor.openImport('Mermaid')
  await page.keyboard.insertText(SHOP)
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await editor.closeImportReport('PlantUML')
  await expect(editor.element('Payable')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
