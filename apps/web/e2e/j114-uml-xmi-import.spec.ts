import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { EA_XMI } from '../../../packages/model/src/uml/testing/xmiFlavours.ts'

/** A class diagram as in J108: an abstract class, an interface, an enumeration, an association, a composition. */
const CLASSES = `classDiagram
  class Party {
    <<abstract>>
    +name : String
  }
  class Customer {
    -email : String
  }
  class Order {
    -id : UUID
    +total : Money[0..1]
    +place() Boolean
  }
  class Payable {
    <<interface>>
    +pay(amount : Money) Boolean
  }
  class Status {
    <<enumeration>>
    OPEN
    PAID
  }
  Customer --|> Party
  Customer "1" -- "1..*" Order : places
  Order ..|> Payable
  Order *-- Status
`

const exported = async (editor: DiagramEditor) => readFile(await (await editor.exportAs('XMI')).path(), 'utf8')

// J114 A UML model from XMI: docs/journeys.md#j114-a-uml-model-from-xmi
test('J114 A diagram exported as XMI comes back the same into an empty workspace, and a file of Enterprise Architect imports with a report', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importMermaid(CLASSES)
  await expect(editor.notation).toHaveAccessibleName('Notation: UML class diagram')
  const first = await exported(editor)

  // Into an empty workspace: the same boxes, lines and notation, and the same file when exported again.
  await editor.newWorkspace('From XMI')
  await expect(editor.element('Order')).toHaveCount(0)
  const report = await editor.importXmi(first)
  // Its own layout with it (#42): the cards where they stood.
  await expect(report).toContainText('5 elements and 4 relationships read, laid out as in the file.')
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(report).toBeHidden()
  for (const name of ['Party', 'Customer', 'Order', 'Payable', 'Status']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.notation).toHaveAccessibleName('Notation: UML class diagram')
  await expect(editor.element('Order').getByRole('list', { name: 'Attributes' })).toContainText('+total: Money')
  expect(await exported(editor)).toBe(first)

  // A made-up file of Enterprise Architect (XMI 2.1): read as far as it goes, laid out as its diagram,
  // and what was left out said.
  await editor.newWorkspace('From EA')
  const told = await editor.importXmi(EA_XMI)
  await expect(told).toContainText('6 elements and 3 relationships read, laid out as in the file.')
  // Its timing diagram is read as the interaction it shows (#42): it shows none, so nothing is said of it.
  await expect(told).not.toContainText('diagram skipped')
  await expect(told).toContainText('1 InformationFlow skipped: not supported.')
  await told.getByRole('button', { name: 'Close' }).click()
  for (const name of ['Customer', 'Order', 'Party', 'Clerk', 'Pay', 'Log in']) await expect(editor.element(name)).toBeVisible()
  // Where EA had them: Order right of Customer, Party under it.
  const [customer, order, party] = await Promise.all(['Customer', 'Order', 'Party'].map((name) => editor.element(name).boundingBox()))
  expect(order!.x).toBeGreaterThan(customer!.x + customer!.width)
  expect(party!.y).toBeGreaterThan(customer!.y + customer!.height)
  await expect(editor.element('Customer').getByRole('list', { name: 'Attributes' })).toContainText('-email: String')

  // What is no XMI is said at the field, and nothing comes in.
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByRole('menuitem', { name: 'XMI' }).click()
  await page.getByRole('textbox', { name: 'XMI', exact: true }).fill('<nothing/>')
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await expect(page.getByRole('dialog', { name: 'Import XMI' }).getByRole('alert')).toContainText('no UML model')
  expect(consoleErrors).toEqual([])
})
