import { readFile } from 'node:fs/promises'
import type { Download, Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import { readXmi, xmiProblems } from '../../../packages/model/src/uml/testing/xmiSchema.ts'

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
  await expect(await editor.signOn(editor.element('Order Service'), 'component-icon')).toBeVisible()

  // A port each, on its component's border: Checkout's requires IOrders, the Order Service's provides it.
  const orders = await editor.addPort('Checkout', 'orders', { required: 'IOrders' })
  const api = await editor.addPort('Order Service', 'api', { type: 'OrdersApi', provided: 'IOrders' })
  await expect(await editor.portNameOf(api)).toHaveText('api : OrdersApi')
  expect(onBorder(await offset(orders, editor.element('Checkout')))).toBe(true)
  expect(onBorder(await offset(api, editor.element('Order Service')))).toBe(true)
  await editor.expectInterface(orders, 'required', 'IOrders')
  await editor.expectInterface(api, 'provided', 'IOrders')

  // An assembly joins them: a ball and a socket in the middle of the line.
  await editor.connectAs('orders', 'api', 'AssemblyConnector', { label: 'IOrders' })
  const connectors = editor.umlRelationship('Connector')
  await expect(connectors).toHaveCount(1)
  await expect(await editor.signOn(connectors, 'uml-assembly')).toHaveCount(1)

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
  await expect(await editor.signOn(editor.umlRelationship('Connector'), 'uml-assembly')).toHaveCount(1)
  await expect.poll(() => offset(editor.element('orders'), editor.element('Checkout'))).toEqual(before)
  await editor.expectInterface(editor.element('api'), 'provided', 'IOrders')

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
  // The assembly's own line is kept but not drawn (#44): it is drawn through a ball in a socket.
  expect(d2).toContain('"orders" -- "api": "IOrders" {\n  # UML Connector\n  # UML {"kind":"assembly"}\n  style.opacity: 0\n}')
  expect(d2).toContain('"orders" -- "orders-assembly-1": {\n  # UML drawn only\n}')
  expect(d2).toContain('"orders-assembly-1" -- "api": "IOrders" {\n  # UML drawn only\n}')
  expect(d2).toMatch(/"orders-assembly-1": "" \{\n {2}shape: image\n {2}icon: "data:image\/svg\+xml;base64,/)
  // The interface the port provides is drawn as a lollipop beside it, a small circle with the
  // interface's name under it (#43); the one the other requires as a socket, a half circle (#44).
  expect(d2).toContain('"api-provides-1": "IOrders" {\n  shape: circle\n')
  expect(d2).toContain('"api" -- "api-provides-1": {\n  # UML drawn only\n}')
  expect(d2).toMatch(/"orders-requires-1": "IOrders" \{\n {2}shape: image\n {2}icon: "data:image\/svg\+xml;base64,/)
  expect(d2).toContain('"orders-requires-1" -- "orders": {\n  # UML drawn only\n}')

  // Read back onto a view of its own, it is the same component diagram.
  await editor.addView('Read back', { empty: true })
  await editor.importDiagram('D2', d2)
  await expect(editor.element('Checkout').getByTestId('uml-keywords')).toHaveText('«component»')
  await expect(await editor.portNameOf(editor.element('api'))).toHaveText('api : OrdersApi')
  await editor.expectInterface(editor.element('api'), 'provided', 'IOrders')
  await editor.expectInterface(editor.element('orders'), 'required', 'IOrders')
  await expect(await editor.signOn(editor.umlRelationship('Connector'), 'uml-assembly')).toHaveCount(1)
  // D2 keeps the box a port is on (#43): the ports come back on their components' borders, as from XMI.
  await expect.poll(async () => onBorder(await offset(editor.element('orders'), editor.element('Checkout')))).toBe(true)
  await expect.poll(async () => onBorder(await offset(editor.element('api'), editor.element('Order Service')))).toBe(true)
  expect(consoleErrors).toEqual([])
})

/** The element of the XMI of a type with a name. */
function named(file: ReturnType<typeof readXmi>, type: string, name: string) {
  const found = [...file.byId.values()].find((one) => one.attributes['xmi:type'] === `uml:${type}` && one.attributes.name === name)
  if (!found) throw new Error(`No uml:${type} ${name} in the XMI`)
  return found
}

/** The connectors of an XMI file, each with the box that owns it and its ends: [role, partWithPort], by name. */
/** The name of the file's model: the diagram's title. */
const modelName = (file: ReturnType<typeof readXmi>) => [...file.byId.values()].find((one) => one.local === 'Model')?.attributes.name

function connectorsOf(file: ReturnType<typeof readXmi>) {
  const name = (id: string | undefined) => (id === undefined ? undefined : file.byId.get(id)?.attributes.name)
  return [...file.byId.values()]
    .filter((one) => one.attributes['xmi:type'] === 'uml:Connector')
    .map((one) => ({
      owner: one.parent?.attributes.name,
      ends: one.children.filter((child) => child.local === 'end').map((end) => [end.attributes['xmi:type'], name(end.attributes.role), name(end.attributes.partWithPort)]),
    }))
}

test('J109 The view inside a component draws its ports on its frame, a delegation runs to a part\'s port; XMI writes both connectors with their ends', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('UML component diagram')
  await editor.addShape('UML component', 'Component', 'Checkout')
  await editor.addShape('UML component', 'Component', 'Order Service')
  await editor.addPort('Checkout', 'orders', { required: 'IOrders' })
  await editor.addPort('Order Service', 'api', { provided: 'IOrders' })
  await editor.connectAs('orders', 'api', 'AssemblyConnector', { label: 'IOrders' })

  // Between ports of two components the assembly is a UML connector, its ends the two ports.
  const overviewXmi = await text(await editor.exportAs('XMI'))
  expect(xmiProblems(overviewXmi)).toEqual([])
  const overview = readXmi(overviewXmi)
  // No component owns both ports: UML asks the owner of a connector to own its roles, or the parts
  // whose ports they are (`roles`, 11.8.10). A class of the file's own, named after the diagram, has
  // the two components as its parts, and each end reaches its port through its part (#43).
  expect(connectorsOf(overview)).toEqual([{ owner: `${modelName(overview)} context`, ends: [['uml:ConnectorEnd', 'orders', 'Checkout'], ['uml:ConnectorEnd', 'api', 'Order Service']] }])
  expect([...overview.byId.values()].filter((one) => one.attributes['xmi:type'] === 'uml:Dependency')).toEqual([])

  // Opened, the component is the frame of its composite structure: its port sits on that frame.
  await editor.drillDown('Checkout')
  await expect(editor.notation).toHaveAccessibleName('Notation: UML composite structure diagram')
  await expect(editor.element('orders')).toBeVisible()
  expect(onBorder(await offset(editor.element('orders'), editor.boundary))).toBe(true)
  await editor.expectInterface(editor.element('orders'), 'required', 'IOrders')

  // A part with a port; the component's port delegates to it.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await page.getByRole('tab', { name: 'UML component', exact: true }).click()
  await page.getByRole('button', { name: 'Add Part', exact: true }).click()
  const form = page.getByRole('form', { name: 'New box' })
  await form.getByRole('textbox', { name: 'Title' }).fill('engine')
  await form.getByRole('textbox', { name: 'Type', exact: true }).fill('Engine')
  await form.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(editor.element('engine').getByText('engine : Engine', { exact: true })).toBeVisible()
  await editor.addPort('engine', 'shaft')
  await editor.connectAs('orders', 'shaft', 'DelegationConnector')
  // The Order Service stands around the frame, its port with it, joined to "orders" by the assembly.
  await expect(editor.umlRelationship('Connector')).toHaveCount(2)
  await expect(editor.element('api')).toBeVisible()

  // One more port of the component, added on its frame from the frame's "More actions", as on its card.
  const audit = await editor.addPortOnFrame('audit', { provided: 'IAudit' })
  expect(onBorder(await offset(audit, editor.boundary))).toBe(true)
  await editor.expectInterface(audit, 'provided', 'IAudit')

  // The frame grows around its parts, and the port stays on it.
  await editor.move('engine', { x: 160, y: 200 })
  await expect.poll(async () => onBorder(await offset(editor.element('orders'), editor.boundary))).toBe(true)
  // Dragged into the frame, it goes back onto the frame's border.
  await editor.move('orders', { x: 120, y: 40 })
  await expect.poll(async () => onBorder(await offset(editor.element('orders'), editor.boundary))).toBe(true)
  await page.reload()
  await expect.poll(async () => onBorder(await offset(editor.element('orders'), editor.boundary))).toBe(true)
  await expect.poll(async () => onBorder(await offset(editor.element('audit'), editor.boundary))).toBe(true)

  // The delegation is a connector of the component: its own port, and the part's port with the part.
  const insideXmi = await text(await editor.exportAs('XMI'))
  expect(xmiProblems(insideXmi)).toEqual([])
  const inside = readXmi(insideXmi)
  expect(connectorsOf(inside)).toEqual([
    { owner: 'Checkout', ends: [['uml:ConnectorEnd', 'orders', undefined], ['uml:ConnectorEnd', 'shaft', 'engine']] },
    { owner: `${modelName(inside)} context`, ends: [['uml:ConnectorEnd', 'orders', 'Checkout'], ['uml:ConnectorEnd', 'api', 'Order Service']] },
  ])
  // The port added on the frame is the component's own.
  expect(named(inside, 'Port', 'audit').parent!.attributes).toMatchObject({ 'xmi:type': 'uml:Component', name: 'Checkout' })
  // A part's port is one of the part's type.
  expect(named(inside, 'Port', 'shaft').parent!.attributes).toMatchObject({ 'xmi:type': 'uml:Class', name: 'Engine' })
  expect(named(inside, 'Property', 'engine').attributes.type).toBe(named(inside, 'Class', 'Engine').attributes['xmi:id'])

  // Read in elsewhere, the ports come back on their components' borders, joined as before.
  await editor.newWorkspace('Read back')
  const report = await editor.importXmi(overviewXmi)
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(editor.element('orders')).toBeVisible()
  await expect.poll(async () => onBorder(await offset(editor.element('orders'), editor.element('Checkout')))).toBe(true)
  await expect.poll(async () => onBorder(await offset(editor.element('api'), editor.element('Order Service')))).toBe(true)
  await expect(await editor.signOn(editor.umlRelationship('Connector'), 'uml-assembly')).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

test('J109 A component placed on another view brings its ports along, where they are on its border; Delete takes a port away', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('UML component diagram')
  await editor.addShape('UML component', 'Component', 'Checkout')
  await editor.addPort('Checkout', 'orders', { required: 'IOrders' })
  const where = await offset(editor.element('orders'), editor.element('Checkout'))

  await editor.addView('Payments', { empty: true })
  await editor.addExisting('Checkout')
  await expect(editor.element('orders')).toBeVisible()
  await expect.poll(() => offset(editor.element('orders'), editor.element('Checkout'))).toEqual(where)
  await page.reload()
  await expect.poll(() => offset(editor.element('orders'), editor.element('Checkout'))).toEqual(where)

  // A port is a point of its box's border: deleted, it is gone from the box on every view.
  await editor.delete('orders')
  const asking = page.getByRole('dialog', { name: 'Delete "orders"?' })
  await expect(asking).toContainText('Takes it off 1 view.')
  await asking.getByRole('button', { name: 'Delete' }).click()
  await expect(editor.element('orders')).toHaveCount(0)
  await editor.views.nth(0).click()
  await expect(editor.element('Checkout')).toBeVisible()
  await expect(editor.element('orders')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J109 The form of a port that is made a sticky note still asks for its name, stays open, and adds the port once it has one', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('UML component diagram')
  await editor.addShape('UML component', 'Component', 'Checkout')

  // Made no UML and a sticky note, which goes by its text elsewhere: a port has none.
  await editor.cardAction('Checkout', 'Add port')
  const form = page.getByRole('form', { name: /^New/ })
  await editor.openBoxStyle(form)
  await form.getByRole('combobox', { name: 'UML' }).selectOption('')
  await form.getByRole('combobox', { name: 'Shape' }).selectOption('stickyNote')
  await form.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(form.getByText('Give it a name.')).toBeVisible()
  const title = form.getByRole('textbox', { name: 'Title' })
  await expect(title).toHaveAttribute('aria-invalid', 'true')
  await expect(title).toBeFocused()

  await title.fill('orders')
  await expect(form.getByText('Give it a name.')).toHaveCount(0)
  await form.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect.poll(async () => onBorder(await offset(editor.element('orders'), editor.element('Checkout')))).toBe(true)
  expect(consoleErrors).toEqual([])
})
