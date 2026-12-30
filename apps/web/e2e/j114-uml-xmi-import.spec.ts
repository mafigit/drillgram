import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'
import type { DiagramEditor } from './pages/editor.ts'
import { CAMEO_GATE_XMI, CAMEO_PARTS_XMI, CAMEO_REF_XMI, EA_XMI } from '../../../packages/model/src/uml/testing/xmiFlavours.ts'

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

/** Where a port's middle is on a box, as parts of the box's width and height (0 and 1 its sides), as J109 has it. */
async function offset(port: Locator, box: Locator) {
  const [p, b] = [(await port.boundingBox())!, (await box.boundingBox())!]
  const part = (at: number, from: number, length: number) => Math.round(((at - from) / length) * 100) / 100
  return { x: part(p.x + p.width / 2, b.x, b.width), y: part(p.y + p.height / 2, b.y, b.height) }
}

/** Whether a port's middle is on its box's border, give or take a little. */
const onBorder = ({ x, y }: { x: number; y: number }) => {
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.02
  const within = (at: number) => at >= -0.02 && at <= 1.02
  return ((near(x, 0) || near(x, 1)) && within(y)) || ((near(y, 0) || near(y, 1)) && within(x))
}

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
  await (await editor.openImport('XMI')).fill('<nothing/>')
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await expect(page.getByRole('dialog', { name: 'Import XMI' }).getByRole('alert')).toContainText('no UML model')
  expect(consoleErrors).toEqual([])
})

/** A package only its owner sees, a class in it and one beside it. */
const PRIVATE_PACKAGE = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101">
  <uml:Model xmi:type="uml:Model" xmi:id="shop" name="Shop">
    <packagedElement xmi:type="uml:Package" xmi:id="sales" name="Sales" visibility="private">
      <packagedElement xmi:type="uml:Class" xmi:id="order" name="Order"/>
    </packagedElement>
    <packagedElement xmi:type="uml:Class" xmi:id="customer" name="Customer"/>
  </uml:Model>
</xmi:XMI>
`

test('J114 A package\'s form saved with nothing typed takes nothing from it: its visibility, which the form shows nowhere, is in the file again', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await (await editor.importXmi(PRIVATE_PACKAGE)).getByRole('button', { name: 'Close' }).click()
  await expect(editor.element('Sales')).toBeVisible()
  const before = await exported(editor)
  expect(before).toMatch(/<packagedElement xmi:type="uml:Package"[^>]* name="Sales" visibility="private"/)

  await editor.openEditForm('Sales')
  const form = page.getByRole('form', { name: 'Edit box' })
  await expect(form).toBeVisible()
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toBeHidden()
  expect(await exported(editor)).toBe(before)
  expect(consoleErrors).toEqual([])
})

test("J114 Another tool's connectors between ports of parts come onto those parts' borders, and a box as large as the file has it (#43)", async ({ editor, consoleErrors }) => {
  await editor.open()
  // MagicDraw's file (made up, xmiFlavours.ts): a car of an engine and two wheels, wired port to port through its parts.
  const report = await editor.importXmi(CAMEO_PARTS_XMI)
  await expect(report).toContainText('15 elements and 3 relationships read, laid out as in the file.')
  await report.getByRole('button', { name: 'Close' }).click()
  // The car as large as MagicDraw drew it (760 by 420); the classes it has no shape of as cards are.
  const [car, engine] = await Promise.all(['Car', 'Engine'].map((name) => editor.element(name).boundingBox()))
  expect(car!.width / car!.height).toBeCloseTo(760 / 420, 1)
  expect(car!.width / engine!.width).toBeCloseTo(760 / 220, 1)
  // The ports the file places nowhere (#44): the engine's two on its border, apart, not in a row under the cards.
  const sideOf = ({ x, y }: { x: number; y: number }) => (Math.abs(x) <= 0.02 ? 'left' : Math.abs(x - 1) <= 0.02 ? 'right' : Math.abs(y) <= 0.02 ? 'top' : 'bottom')
  const typePorts = await Promise.all(['intake', 'axle'].map((port) => offset(editor.element(port), editor.element('Engine'))))
  for (const at of typePorts) expect(onBorder(at)).toBe(true)
  expect(sideOf(typePorts[0]!)).not.toBe(sideOf(typePorts[1]!))
  expect(onBorder(await offset(editor.element('hub'), editor.element('Wheel')))).toBe(true)

  // Inside the car: each connector between the ports of the parts it reaches them through.
  await editor.drillDown('Car')
  await expect(editor.element('engine')).toBeVisible()
  await expect(editor.umlRelationship('Connector')).toHaveCount(3)
  for (const port of ['intake', 'axle']) await expect.poll(async () => onBorder(await offset(editor.element(port), editor.element('engine'))), port).toBe(true)
  // Each on the side its connector goes to (#44): the intake towards the pedal on the left, the axle towards the wheels.
  expect(sideOf(await offset(editor.element('intake'), editor.element('engine')))).toBe('left')
  expect(sideOf(await offset(editor.element('axle'), editor.element('engine')))).toBe('right')
  // A hub on each wheel: the port of their type, once for each part.
  const hubs = editor.element('hub')
  await expect(hubs).toHaveCount(2)
  const wheelsOfHubs = async () => {
    const wheels: string[] = []
    for (const hub of await hubs.all()) {
      for (const wheel of ['front', 'rear']) if (onBorder(await offset(hub, editor.element(wheel)))) wheels.push(wheel)
    }
    return wheels.sort()
  }
  await expect.poll(wheelsOfHubs).toEqual(['front', 'rear'])
  // Each hub towards the axle, on its wheel's left (#44).
  for (const hub of await hubs.all()) {
    const sides = await Promise.all(['front', 'rear'].map(async (wheel) => offset(hub, editor.element(wheel))))
    expect(sides.filter(onBorder).map(sideOf)).toEqual(['left'])
  }
  expect(consoleErrors).toEqual([])
})

test("J114 Another tool's sequence diagram whose ref refers to an interaction of the file: both come as sequence diagrams, the ref opens the other (#43)", async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const tab = (name: string) => page.getByRole('tab', { name, exact: true })
  // MagicDraw's file (made up): "Pay" written first, "Checkout" refers to it.
  const report = await editor.importXmi(CAMEO_REF_XMI)
  await expect(report).not.toContainText('skipped')
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(tab('Checkout')).toHaveAttribute('aria-selected', 'true')
  await expect(tab('Pay')).toHaveCount(1)
  await expect(editor.interactionMessages).toHaveText(['buy()', 'done'])
  await expect(editor.canvas.getByTestId('interaction-fragment')).toContainText('ref')
  // The ref opens the interaction it refers to.
  await page.getByRole('button', { name: 'Open fragment ref Pay' }).click()
  await expect(tab('Pay')).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['charge()', 'charged'])
  expect(consoleErrors).toEqual([])
})

test("J114 Another tool's ref with gates keeps them: the list of fragments names each gate with its message, which reaches the lifeline on the other side (#45)", async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const tab = (name: string) => page.getByRole('tab', { name, exact: true })
  // MagicDraw's file (made up): Checkout's shop pays into ref Pay's gate "pay", and is paid out of its gate "paid".
  const report = await editor.importXmi(CAMEO_GATE_XMI)
  // Pay's log() goes out through a gate that binds to nothing: left out, and said.
  await expect(report).toContainText('1 message skipped: on a gate that binds to no message.')
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(tab('Checkout')).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['buy()', 'pay(30)', 'paid', 'done'])
  await expect(page.getByText('Gates: pay (in from Shop), paid (out to Shop)')).toBeVisible()
  await expect(page.getByText('Shop to Bank, through the gate pay')).toBeVisible()
  // Inside Pay, the same messages come in and go out through its own gates.
  await page.getByRole('button', { name: 'Open fragment ref Pay' }).click()
  await expect(tab('Pay')).toHaveAttribute('aria-selected', 'true')
  await expect(editor.interactionMessages).toHaveText(['pay(amount)', 'paid'])
  await expect(page.getByText('Bank to Shop, through the gate paid')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
