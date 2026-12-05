import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { UMLDI_NS as UMLDI, readXmi, xmiProblems } from '../../../packages/model/src/uml/testing/xmiSchema.ts'
import type { XmlElement } from '../../../packages/model/src/uml/testing/xmiSchema.ts'

/** The diagram elements in an element of UMLDI, at any depth. */
const owned = (element: XmlElement): XmlElement[] => element.children.filter((child) => child.local === 'ownedElement').flatMap((child) => [child, ...owned(child)])

/** The bounds of each shape of a diagram, by the element it shows. */
function shapesOf(diagram: XmlElement): Record<string, { x: number; y: number; width: number; height: number }> {
  return Object.fromEntries(
    owned(diagram)
      .filter((element) => element.attributes['xmi:type'] === 'umldi:UMLShape')
      .map((shape) => {
        const bounds = shape.children.find((child) => child.local === 'bounds')!.attributes
        return [shape.attributes.modelElement!, { x: Number(bounds.x), y: Number(bounds.y), width: Number(bounds.width), height: Number(bounds.height) }]
      }),
  )
}

/**
 * The shapes stand to each other as the cards on the canvas do: each card's distance from the
 * first, in widths of the first card, is its shape's, and so is its size.
 */
async function expectSameLayout(editor: DiagramEditor, shapes: Record<string, { x: number; y: number; width: number; height: number }>, idOf: (name: string) => string | undefined) {
  const names = ['Customer', 'Order', 'Party', 'Payable', 'Status']
  const cards = await Promise.all(names.map((name) => editor.element(name).boundingBox()))
  const [first] = cards
  const shape = shapes[idOf(names[0]!)!]!
  names.forEach((name, at) => {
    const card = cards[at]!
    const drawn = shapes[idOf(name)!]!
    expect((drawn.x - shape.x) / shape.width, name).toBeCloseTo((card.x - first!.x) / first!.width, 1)
    expect((drawn.y - shape.y) / shape.width, name).toBeCloseTo((card.y - first!.y) / first!.width, 1)
    expect(drawn.width / shape.width, name).toBeCloseTo(card.width / first!.width, 1)
    expect(drawn.height / shape.width, name).toBeCloseTo(card.height / first!.width, 1)
  })
}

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
  await editor.openBoxStyle(edit)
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

  // The layout (#42): UML's diagram interchange, the view a class diagram, each card a shape with its
  // place and size, each line an edge between two shapes along the points it is drawn through.
  const [diagram, ...others] = model.root.children.filter((element) => element.ns === UMLDI)
  expect(others).toEqual([])
  expect(diagram).toMatchObject({ local: 'UMLClassDiagram' })
  const drawn = shapesOf(diagram!)
  expect(Object.keys(drawn).sort()).toEqual(['Customer', 'Invoice', 'Order', 'Party', 'Payable', 'Status'].map(idOf).sort())
  // Where the canvas draws them: the shapes stand to each other as the cards do.
  await expectSameLayout(editor, drawn, idOf)
  const edges = owned(diagram!).filter((element) => element.attributes['xmi:type'] === 'umldi:UMLEdge')
  expect(edges).toHaveLength(5)
  const placesEdge = edges.find((edge) => edge.attributes.modelElement === places.attributes['xmi:id'])!
  const shapeId = (name: string) => owned(diagram!).find((element) => element.attributes.modelElement === idOf(name))!.attributes['xmi:id']
  expect(placesEdge.attributes).toMatchObject({ source: shapeId('Customer'), target: shapeId('Order') })
  expect(placesEdge.children.filter((child) => child.local === 'waypoint').length).toBeGreaterThanOrEqual(2)

  // XMI is offered for a view in any notation once the workspace uses UML (J117): the boxes of C4 are classes with their stereotypes.
  await editor.setNotation('Any shapes')
  await editor.fileMenu(['Export'])
  await expect(page.getByRole('menuitem', { name: 'XMI' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})

// J108 A UML class diagram as XMI: docs/journeys.md#j108-a-uml-class-diagram-as-xmi
test('J108 Exported as XMI and imported into an empty workspace, the cards stand where they stood', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.importMermaid(CLASSES)
  await expect(editor.notation).toHaveAccessibleName('Notation: UML class diagram')
  // A card made larger by hand keeps its size (#43).
  const card = async (name: string) => (await editor.element(name).boundingBox())!
  const before = await card('Order')
  await editor.resize('Order', 'bottom-right', { x: 60, y: 40 }, 1, 'card')
  await expect.poll(async () => (await card('Order')).width).toBeGreaterThan(before.width)
  await editor.waitUntilSaved()
  const exported = async () => readFile(await (await editor.exportAs('XMI')).path(), 'utf8')
  const layoutOf = (xmi: string) => {
    const file = readXmi(xmi)
    const name = (id: string) => file.byId.get(id)?.attributes.name ?? id
    const diagram = file.root.children.find((element) => element.ns === UMLDI)!
    return { shapes: shapesOf(diagram), idOf: (wanted: string) => Object.keys(shapesOf(diagram)).find((id) => name(id) === wanted) }
  }
  const first = await exported()
  const layoutBefore = layoutOf(first)
  const cards = async () => Promise.all(['Customer', 'Order', 'Party', 'Payable', 'Status'].map(async (name) => [name, await editor.element(name).boundingBox()] as const))
  const drawnBefore = await cards()

  await editor.newWorkspace('From XMI')
  const report = await editor.importXmi(first)
  await expect(report).toContainText('5 elements and 5 relationships read, laid out as in the file.')
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(report).toBeHidden()

  // The same places, the first card where the empty workspace starts: each shape where it was, from the first.
  const after = layoutOf(await exported())
  const offsets = (layout: typeof layoutBefore) => {
    const origin = layout.shapes[layout.idOf('Customer')!]!
    return Object.fromEntries(['Customer', 'Order', 'Party', 'Payable', 'Status'].map((name) => {
      const shape = layout.shapes[layout.idOf(name)!]!
      return [name, { x: shape.x - origin.x, y: shape.y - origin.y }]
    }))
  }
  expect(offsets(after)).toEqual(offsets(layoutBefore))
  // And on the canvas the cards stand to each other as they did.
  await expectSameLayout(editor, after.shapes, after.idOf)
  const drawnAfter = await cards()
  const relative = (drawn: typeof drawnBefore) => drawn.map(([name, box]) => [name, Math.round((box!.x - drawn[0]![1]!.x) / drawn[0]![1]!.width * 10), Math.round((box!.y - drawn[0]![1]!.y) / drawn[0]![1]!.width * 10)])
  expect(relative(drawnAfter)).toEqual(relative(drawnBefore))
  // And as large as they were: the card made larger too (#43).
  const sizes = (drawn: typeof drawnBefore) => drawn.map(([name, box]) => [name, Math.round((box!.width / drawn[0]![1]!.width) * 100), Math.round((box!.height / drawn[0]![1]!.width) * 100)])
  expect(sizes(drawnAfter)).toEqual(sizes(drawnBefore))
  expect(drawnAfter.find(([name]) => name === 'Order')![1]!.width).toBeGreaterThan(drawnAfter[0]![1]!.width)
  expect(consoleErrors).toEqual([])
})

test("J108 A part of no type with a port: written as UML has a port, of a class of the part's own, and its connector with the part; read back the same (#43)", async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('UML component diagram')
  await editor.addShape('UML component', 'Component', 'Checkout')
  await editor.addPort('Checkout', 'orders')
  await editor.drillDown('Checkout')
  // A part with no type, and a port on it.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await page.getByRole('tab', { name: 'UML component', exact: true }).click()
  await page.getByRole('button', { name: 'Add Part', exact: true }).click()
  const form = page.getByRole('form', { name: 'New box' })
  await form.getByRole('textbox', { name: 'Title' }).fill('engine')
  await form.getByRole('button', { name: 'Add', exact: true }).click()
  await editor.addPort('engine', 'shaft')
  await editor.connectAs('orders', 'shaft', 'DelegationConnector')
  await expect(editor.umlRelationship('Connector')).toHaveCount(1)

  const xmi = await readFile(await (await editor.exportAs('XMI')).path(), 'utf8')
  expect(xmiProblems(xmi)).toEqual([])
  const file = readXmi(xmi)
  const all = [...file.byId.values()]
  const named = (type: string, name: string) => all.find((one) => one.attributes['xmi:type'] === `uml:${type}` && one.attributes.name === name)!
  // The part's port is a port of a class of the part's own, named as the part: in UML a port is a classifier's.
  const shaft = named('Port', 'shaft')
  expect(shaft.parent!.attributes).toMatchObject({ 'xmi:type': 'uml:Class', name: 'engine' })
  expect(named('Property', 'engine').attributes.type).toBe(shaft.parent!.attributes['xmi:id'])
  // The delegation a connector, its end at the port reached through the part.
  const connector = all.find((one) => one.attributes['xmi:type'] === 'uml:Connector')!
  const ends = connector.children.filter((child) => child.local === 'end').map((end) => [file.byId.get(end.attributes.role!)?.attributes.name, file.byId.get(end.attributes.partWithPort ?? '')?.attributes.name])
  expect(ends).toEqual([['orders', undefined], ['shaft', 'engine']])

  // Read back into an empty workspace: the part has no type, its port is on it, the connector between them.
  await editor.newWorkspace('Read back')
  const report = await editor.importXmi(xmi)
  await report.getByRole('button', { name: 'Close' }).click()
  // The frame of the file is the component, with its parts inside it.
  await editor.drillDown('Checkout')
  await expect(editor.element('engine')).toBeVisible()
  await expect(editor.element('engine').getByText('engine', { exact: true })).toBeVisible()
  await expect(editor.element('shaft')).toBeVisible()
  await expect(editor.umlRelationship('Connector')).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})
