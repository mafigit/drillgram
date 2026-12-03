import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { readXmi, xmiProblems } from '../../../packages/model/src/uml/testing/xmiSchema.ts'
import type { XmlElement } from '../../../packages/model/src/uml/testing/xmiSchema.ts'

/** The class diagram of J89, with an interface, an enumeration, a composition and a dependency (as J102). */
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

// J108 A UML class diagram as XMI: docs/journeys.md#j108-a-uml-class-diagram-as-xmi
test('J108 The class diagram of J89 exported as XMI 2.5.1, valid, with a C4 kind kept as a stereotype', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importMermaid(CLASSES)
  await expect(editor.notation).toHaveAccessibleName('Notation: UML class diagram')

  // A piece of code (J46) that is a UML class too, as in J89.
  await editor.addShape('Code', 'Go', 'Invoice')
  await editor.openEditForm('Invoice')
  const edit = page.getByRole('form', { name: 'Edit code' })
  await edit.getByRole('combobox', { name: 'UML' }).selectOption('Class')
  await edit.getByRole('group', { name: 'Attributes' }).getByRole('textbox', { name: 'Attribute' }).fill('+number: String')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(editor.element('Invoice').getByRole('list', { name: 'Attributes' })).toHaveText('+number: String')

  const download = await editor.exportAs('XMI')
  expect(download.suggestedFilename()).toMatch(/\.xmi$/)
  const xmi = await readFile(await download.path(), 'utf8')

  // Valid against UML 2.5.1's XMI, as the structural check says (xmiSchema.ts).
  expect(xmiProblems(xmi)).toEqual([])

  const model = readXmi(xmi)
  const all = [...model.byId.values()]
  const named = (name: string) => all.find((element) => element.local === 'packagedElement' && element.attributes.name === name)!
  const parts = (element: XmlElement, property: string) => element.children.filter((child) => child.local === property)
  const idOf = (name: string) => named(name).attributes['xmi:id']

  // The classifiers as their metaclasses, with their features.
  expect(named('Party').attributes).toMatchObject({ 'xmi:type': 'uml:Class', isAbstract: 'true' })
  expect(named('Payable').attributes['xmi:type']).toBe('uml:Interface')
  expect(named('Status').attributes['xmi:type']).toBe('uml:Enumeration')
  expect(parts(named('Status'), 'ownedLiteral').map((literal) => literal.attributes.name)).toEqual(['OPEN', 'PAID'])
  const order = named('Order')
  expect(parts(order, 'ownedAttribute').map((attribute) => [attribute.attributes.name, attribute.attributes.visibility])).toEqual([
    ['id', 'private'],
    ['total', 'public'],
  ])
  const total = parts(order, 'ownedAttribute')[1]!
  expect([parts(total, 'lowerValue')[0]?.attributes.value, parts(total, 'upperValue')[0]?.attributes.value]).toEqual(['0', '1'])
  expect(parts(order, 'ownedOperation').map((operation) => [operation.attributes.name, operation.attributes.isStatic])).toEqual([
    ['place', undefined],
    ['count', 'true'],
  ])

  // The relationships: a generalization in the specific class, the association with its ends, the
  // realization of the interface, the composition's diamond on the end of the part, the dependency.
  expect(parts(named('Customer'), 'generalization')[0]?.attributes.general).toBe(idOf('Party'))
  const places = named('places')
  expect(places.attributes['xmi:type']).toBe('uml:Association')
  const ends = places.attributes.memberEnd!.split(' ').map((id) => model.byId.get(id)!)
  expect(ends.map((end) => [end.attributes.type, parts(end, 'lowerValue')[0]?.attributes.value, parts(end, 'upperValue')[0]?.attributes.value])).toEqual([
    [idOf('Customer'), '1', '1'],
    [idOf('Order'), '1', '*'],
  ])
  expect(parts(order, 'interfaceRealization')[0]?.attributes).toMatchObject({ contract: idOf('Payable'), implementingClassifier: idOf('Order') })
  const composition = all.find((element) => element.attributes['xmi:type'] === 'uml:Association' && element !== places)!
  const partEnd = composition.attributes.memberEnd!.split(' ').map((id) => model.byId.get(id)!).find((end) => end.attributes.type === idOf('Status'))
  expect(partEnd?.attributes.aggregation).toBe('composite')
  expect(all.find((element) => element.attributes['xmi:type'] === 'uml:Dependency')?.attributes).toMatchObject({ client: idOf('Order'), supplier: idOf('Party') })

  // The C4 kind of the piece of code is a stereotype of the profile C4, with its technology.
  const invoice = named('Invoice')
  expect(invoice.attributes['xmi:type']).toBe('uml:Class')
  expect(parts(invoice, 'ownedAttribute')[0]?.attributes.name).toBe('number')
  const stereotype = model.root.children.find((element) => element.attributes.base_Element === invoice.attributes['xmi:id'])
  expect(stereotype).toMatchObject({ ns: 'https://github.com/mafigit/drillgram/xmi/C4', local: 'Code', attributes: { technology: 'Go struct' } })

  // XMI is offered for a view in any notation: the boxes of C4 are classes with their stereotypes.
  await editor.setNotation('Any shapes')
  await editor.exportButton.click()
  await expect(page.getByRole('menuitem', { name: 'XMI' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})
