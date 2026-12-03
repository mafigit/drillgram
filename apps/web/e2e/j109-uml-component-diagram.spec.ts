import { readFile } from 'node:fs/promises'
import type { Download, Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

/**
 * Where a port's middle is on its box, as parts of the box's width and height from its top left
 * corner (0 and 1 are its sides): the same however far the canvas is zoomed.
 */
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

// J109 A UML component diagram: docs/journeys.md#j109-a-uml-component-diagram
test('J109 Two components with ports, one providing and one requiring an interface, joined by an assembly; the ports follow their component, kept and exported', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // The view's notation is a hint: "Add shape" opens on the component diagram's shapes.
  await editor.setNotation('UML component diagram')
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'UML component', selected: true })).toBeVisible()
  const offered = () => page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  await expect.poll(offered).toEqual(['Add Component', 'Add Interface', 'Add Part'])
  await page.keyboard.press('Escape')

  // Two components: «component» and UML's icon of a component.
  await editor.addShape('UML component', 'Component', 'Checkout')
  await editor.addShape('UML component', 'Component', 'Order Service')
  await expect(editor.element('Checkout').getByTestId('uml-keywords')).toHaveText('«component»')
  await expect(editor.element('Order Service').getByTestId('component-icon')).toBeVisible()

  // A port each, on its component's border: Checkout's requires IOrders, the Order Service's provides it.
  const orders = await editor.addPort('Checkout', 'orders', { required: 'IOrders' })
  const api = await editor.addPort('Order Service', 'api', { type: 'OrdersApi', provided: 'IOrders' })
  await expect(api.getByTestId('port-name')).toHaveText('api : OrdersApi')
  expect(onBorder(await offset(orders, editor.element('Checkout')))).toBe(true)
  expect(onBorder(await offset(api, editor.element('Order Service')))).toBe(true)
  await expect(orders.getByTestId('uml-required')).toHaveAttribute('data-interface', 'IOrders')
  await expect(api.getByTestId('uml-provided')).toHaveAttribute('data-interface', 'IOrders')

  // An assembly joins them: a ball and a socket in the middle of the line.
  await editor.connectAs('orders', 'api', 'AssemblyConnector', { label: 'IOrders' })
  const connectors = editor.umlRelationship('Connector')
  await expect(connectors).toHaveCount(1)
  await expect(connectors.getByTestId('uml-assembly')).toHaveCount(1)

  // The key says what each sign is.
  await expect(editor.key).toContainText('Component: «component» and its icon')
  await expect(editor.key).toContainText("Port: a square on its box's border")
  await expect(editor.key).toContainText('Provided interface')
  await expect(editor.key).toContainText('Required interface')
  await expect(editor.key).toContainText('Assembly connector: ball and socket')

  // Moved, a component takes its port along: the port stays where it was on its border.
  const before = await offset(orders, editor.element('Checkout'))
  await editor.move('Checkout', { x: 0, y: 220 }, { x: 0.3, y: 0.6 })
  await expect.poll(() => offset(orders, editor.element('Checkout'))).toEqual(before)

  // Kept over a reload.
  await page.reload()
  await expect(editor.notation).toHaveAccessibleName('Notation: UML component diagram')
  await expect(editor.umlRelationship('Connector')).toHaveCount(1)
  await expect(editor.umlRelationship('Connector').getByTestId('uml-assembly')).toHaveCount(1)
  await expect.poll(() => offset(editor.element('orders'), editor.element('Checkout'))).toEqual(before)
  await expect(editor.element('api').getByTestId('uml-provided')).toHaveAttribute('data-interface', 'IOrders')

  // PlantUML writes it as a component diagram: the ports in their components, the interfaces as a
  // lollipop and a socket, the assembly as PlantUML's ball and socket.
  const plantuml = await text(await editor.exportAs('PlantUML'))
  expect(plantuml.startsWith('@startuml\n')).toBe(true)
  expect(plantuml.endsWith('@enduml\n')).toBe(true)
  expect(plantuml).toContain(['component Checkout {', '  port orders', '}'].join('\n'))
  expect(plantuml).toContain(['component "Order Service" as OrderService {', '  port "api : OrdersApi" as api', '}'].join('\n'))
  expect(plantuml).toContain(['() IOrders', 'orders --( IOrders', 'api -- IOrders', 'api -0)- orders : IOrders'].join('\n'))

  // D2 draws what it can (a component's keyword, a port with its type) and keeps in comments what
  // it cannot draw: a port's interfaces, the box it is on, the kind of a connector (issue #42).
  const d2 = await text(await editor.exportAs('D2'))
  expect(d2).toContain('"Checkout": "«component»\\nCheckout" {\n  shape: class\n')
  expect(d2).toMatch(/"api": "api : OrdersApi" \{\n {2}# UML Port\n {2}# UML \{"type":"OrdersApi","provided":\["IOrders"\]\}\n {2}# UML port of OrderService\w*\n/)
  expect(d2).toContain('"orders" -- "api": "IOrders" {\n  # UML Connector\n  # UML {"kind":"assembly"}\n}')

  // Read back onto a view of its own, it is the same component diagram.
  await editor.addView('Read back', { empty: true })
  await editor.importDiagram('D2', d2)
  await expect(editor.element('Checkout').getByTestId('uml-keywords')).toHaveText('«component»')
  await expect(editor.element('api').getByTestId('port-name')).toHaveText('api : OrdersApi')
  await expect(editor.element('api').getByTestId('uml-provided')).toHaveAttribute('data-interface', 'IOrders')
  await expect(editor.element('orders').getByTestId('uml-required')).toHaveAttribute('data-interface', 'IOrders')
  await expect(editor.umlRelationship('Connector').getByTestId('uml-assembly')).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})
