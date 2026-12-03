import { readFile } from 'node:fs/promises'
import type { Download } from '@playwright/test'
import { test, expect } from './fixtures.ts'

/** The class diagram of J89, with an interface, an enumeration, a composition and a dependency. */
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
    +count()$ int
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
  Order ..> Party
`

const text = async (download: Download) => readFile(await download.path(), 'utf8')

// J102 A UML class diagram exported: docs/journeys.md#j102-a-uml-class-diagram-exported
test('J102 The class diagram of J89 as PlantUML, D2, SVG and PNG, with an end that is not navigable', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importMermaid(CLASSES)
  await expect(editor.notation).toHaveAccessibleName('Notation: UML class diagram')

  // The ends of the association in the form of its line: a role, and the navigability of each end.
  await editor.openRelationshipForm('places')
  await page.getByRole('textbox', { name: 'Target role' }).fill('orders')
  await page.getByRole('combobox', { name: 'Source navigability' }).selectOption({ label: 'Not navigable' })
  await page.getByRole('combobox', { name: 'Target navigability' }).selectOption({ label: 'Navigable' })
  await page.getByRole('textbox', { name: 'Relationship label' }).press('Enter')
  const places = editor.relationship('places')
  await expect(places.getByTestId('uml-end-source')).toHaveAttribute('data-mark', 'cross')
  await expect(places.getByTestId('uml-end-target')).toHaveAttribute('data-mark', 'arrow')
  await expect(places.getByTestId('uml-end-target')).toContainText('orders')

  // Kept over a reload, and the form shows it again.
  await page.reload()
  await expect(editor.relationship('places').getByTestId('uml-end-source')).toHaveAttribute('data-mark', 'cross')
  await expect(editor.relationship('places').getByTestId('uml-end-target')).toHaveAttribute('data-mark', 'arrow')
  await editor.openRelationshipForm('places')
  await expect(page.getByRole('combobox', { name: 'Source navigability' })).toHaveValue('no')
  await expect(page.getByRole('combobox', { name: 'Target navigability' })).toHaveValue('yes')
  await page.keyboard.press('Escape')

  // Mermaid writes the navigable end as an arrow; it has no cross for the other.
  const mermaid = await text(await editor.exportAs('Mermaid'))
  expect(mermaid).toContain('Customer "1" --> "1..*" Order : places')

  // PlantUML: the classes with their compartments, the four kinds of relationship with their ends.
  const plantuml = await text(await editor.exportAs('PlantUML'))
  expect(plantuml.startsWith('@startuml\n')).toBe(true)
  expect(plantuml.endsWith('@enduml\n')).toBe(true)
  expect(plantuml).toContain('abstract class Party {\n  +name: String\n}')
  expect(plantuml).toContain('class Order {\n  -id: UUID\n  +total: Money [0..1]\n  +place(): Boolean\n  {static} +count(): int\n}')
  expect(plantuml).toContain('interface Payable <<interface>> {\n  +pay(amount: Money): Boolean\n}')
  expect(plantuml).toContain('enum Status <<enumeration>> {\n  OPEN\n  PAID\n}')
  expect(plantuml).toContain('Customer --|> Party')
  expect(plantuml).toContain('Customer "1" x--> "orders\\n1..*" Order : places')
  expect(plantuml).toContain('Order ..|> Payable')
  expect(plantuml).toContain('Order *-- Status')
  expect(plantuml).toContain('Order ..> Party')

  // D2: each class a class, its features fields and methods; the lines with their arrowheads and
  // ends, an end that is not navigable with D2's cross.
  const d2 = await text(await editor.exportAs('D2'))
  expect(d2).toContain('"Order": "Order" {\n  shape: class\n  "-id": "UUID"\n  "+total [0..1]": "Money"\n  "+place()": "Boolean"\n  "+count() {static}": "int"\n')
  expect(d2).toContain('"Payable": "«interface»\\nPayable" {\n  shape: class\n')
  expect(d2).toContain('"Customer" -> "Party": {\n  # UML Generalization\n  target-arrowhead: {shape: triangle; style.filled: false}\n}')
  expect(d2).toContain('"Customer" <-> "Order": "places" {\n  # UML Association\n  source-arrowhead: "1" {shape: cross}\n  target-arrowhead: "orders\\n1..*" {shape: arrow}\n}')

  // SVG: what the canvas shows, the compartments and the ends of the lines.
  const svg = await text(await editor.exportAs('SVG'))
  const drawn = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
    const said = (selector: string) => [...doc.querySelectorAll(selector)].map((node) => node.textContent)
    const order = doc.querySelector('[data-uml-card="Order"]')
    return {
      order: [...(order?.querySelectorAll('[data-compartment]') ?? [])].map((part) => [part.getAttribute('data-compartment'), [...part.querySelectorAll('text')].map((t) => t.textContent)]),
      count: [...(order?.querySelectorAll('text') ?? [])].find((t) => t.textContent === '+count(): int')?.getAttribute('text-decoration'),
      party: [...doc.querySelectorAll('[data-uml-card="Party"] text')].find((t) => t.textContent === 'Party')?.getAttribute('font-style'),
      keywords: said('[data-uml-card="Payable"] text').slice(0, 2),
      ends: [...doc.querySelectorAll('[data-uml-end]')].map((end) => end.getAttribute('data-uml-end')).sort(),
      endTexts: said('[data-uml-end-text]').sort(),
      key: said('text').filter((t) => t === 'Generalization' || t === 'Realization' || t === 'Composition' || t === 'Dependency'),
    }
  }, svg)
  expect(drawn).toEqual({
    order: [
      ['attributes', ['-id: UUID', '+total: Money [0..1]']],
      ['operations', ['+place(): Boolean', '+count(): int']],
    ],
    count: 'underline',
    party: 'italic',
    keywords: ['«interface»', 'Payable'],
    ends: ['arrow', 'arrow', 'cross', 'filled-diamond', 'triangle', 'triangle'],
    endTexts: ['1', '1..*', 'orders'],
    key: expect.arrayContaining(['Generalization', 'Realization', 'Composition', 'Dependency']),
  })

  // PNG: the same drawing, painted.
  const png = await readFile(await (await editor.exportAs('PNG')).path())
  expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])

  // PlantUML is offered for a view drawn in a UML notation only.
  await editor.setNotation('Any shapes')
  await editor.exportButton.click()
  await expect(page.getByRole('menuitem', { name: 'Mermaid' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'PlantUML' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})
