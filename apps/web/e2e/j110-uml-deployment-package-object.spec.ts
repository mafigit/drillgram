import { readFile } from 'node:fs/promises'
import type { Download, Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

// J110 UML deployment, package and object diagrams:
// docs/journeys.md#j110-uml-deployment-package-and-object-diagrams
test('J110 A node with an artifact that manifests a component, a package that imports another, an object of a class with its slots filled, kept and exported', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const offered = () => page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))

  // A deployment diagram: "Add shape" opens on the nodes and artifacts.
  await editor.setNotation('UML deployment diagram')
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'UML deployment', exact: true, selected: true })).toBeVisible()
  await expect.poll(offered).toEqual(['Add Node', 'Add Execution Environment', 'Add Artifact'])
  await page.keyboard.press('Escape')

  // A UML node is C4's deployment node, drawn as UML's 3D box.
  await editor.addUmlShape('UML deployment', 'Node', 'App server')
  await editor.addUmlShape('UML deployment', 'Node', 'DB server')
  await editor.expectShape(editor.element('App server'), 'cube')
  await expect(editor.element('App server').getByTestId('card-type')).toHaveText('Deployment node')
  // An artifact: «artifact» over its name, and its sign, a sheet with a folded corner.
  await editor.addUmlShape('UML deployment', 'Artifact', 'shop.jar')
  await expect(editor.element('shop.jar').getByTestId('uml-keywords')).toHaveText('«artifact»')
  await expect(await editor.signOn(editor.element('shop.jar'), 'artifact-sign')).toBeVisible()
  await editor.addElement('Component', 'Orders')

  // The artifact manifests the component and is deployed on the node; the nodes talk over a
  // communication path. A manifestation and a deployment are dashed with an open arrow and say
  // their keyword; a communication path is a plain line.
  await editor.connectAs('shop.jar', 'Orders', 'Manifestation')
  await editor.connectAs('shop.jar', 'App server', 'Deployment')
  await editor.connectAs('App server', 'DB server', 'Communication path', { label: 'JDBC' })
  const manifests = editor.umlRelationship('Manifestation')
  await expect(manifests).toHaveCount(1)
  await expect(manifests).toHaveAccessibleName(/«manifest»/)
  await editor.expectEndMark(manifests, 'target', 'arrow')
  await expect(editor.umlRelationship('Deployment')).toHaveAccessibleName(/«deploy»/)
  await editor.expectEndMark(editor.umlRelationship('CommunicationPath'), 'target', 'none')
  await expect(editor.key).toContainText('Node: a 3D box')
  await expect(editor.key).toContainText('Artifact: «artifact»')
  await expect(editor.key).toContainText('Manifestation: «manifest»')
  await expect(editor.key).toContainText('Deployment: «deploy»')
  await expect(editor.key).toContainText('Communication path')

  // Opened, the node is a deployment node's diagram (J83): an execution environment inside it,
  // and the artifact deployed there, in its frame.
  await editor.drillDown('App server')
  await expect(editor.boundaryName).toContainText('App server')
  await editor.addUmlShape('UML deployment', 'Execution Environment', 'JVM')
  await editor.expectShape(editor.element('JVM'), 'cube')
  await expect(editor.element('JVM').getByTestId('uml-keywords')).toHaveText('«executionEnvironment»')
  await editor.addExisting('shop.jar')
  expect(await editor.insideBoundary('shop.jar')).toBe(true)
  await editor.backTo('Overview')

  // A package diagram on a view of its own: a package is a folder, and imports another.
  await editor.addView('Packages', { empty: true })
  await editor.setNotation('UML package diagram')
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'UML', exact: true, selected: true })).toBeVisible()
  await expect.poll(offered).toEqual(expect.arrayContaining(['Add Class', 'Add Package', 'Add Object']))
  await page.keyboard.press('Escape')
  await editor.addUmlShape('UML', 'Package', 'Sales')
  await editor.addUmlShape('UML', 'Package', 'Billing')
  await editor.expectShape(editor.element('Sales'), 'folder')
  await editor.connectAs('Sales', 'Billing', 'Package import')
  await expect(editor.umlRelationship('PackageImport')).toHaveAccessibleName(/«import»/)
  await editor.expectEndMark(editor.umlRelationship('PackageImport'), 'target', 'arrow')
  await expect(editor.key).toContainText('Package: a folder')
  await expect(editor.key).toContainText('Package import: «import»')

  // A package opens with drill-down, onto a package diagram of its own: a class in it.
  await editor.drillDown('Sales')
  await expect(editor.notation).toHaveAccessibleName('Notation: UML package diagram')
  await editor.addClass('Order', { attributes: ['+total: Integer', '+paid: Boolean'] })

  // An object diagram beside it: an object of the class, its slots those of the class's attributes.
  await editor.addView('Objects', { empty: true })
  await editor.setNotation('UML object diagram')
  await editor.addObjectOf('order1', 'Order', { total: '42', paid: 'true' })
  const order1 = editor.element('order1')
  await expect(editor.nameOf(order1)).toHaveText('order1 : Order')
  expect(await (await editor.nameDrawnOf(order1)).evaluate((name) => getComputedStyle(name).textDecorationLine)).toContain('underline')
  await expect(order1.getByRole('list', { name: 'Slots' }).getByRole('listitem')).toHaveText(['total = 42', 'paid = true'])
  await expect(editor.key).toContainText('Object: name : Class, its slots')

  // Kept over a reload.
  await page.reload()
  await expect(editor.notation).toHaveAccessibleName('Notation: UML object diagram')
  await expect(editor.nameOf(editor.element('order1'))).toHaveText('order1 : Order')
  await expect(editor.element('order1').getByRole('list', { name: 'Slots' }).getByRole('listitem')).toHaveText(['total = 42', 'paid = true'])

  // PlantUML writes each in its dialect: the object with its slots.
  const objects = await text(await editor.exportAs('PlantUML'))
  expect(objects.startsWith('@startuml\n')).toBe(true)
  expect(objects).toContain('\nobject "order1 : Order" as order1 {\n  total = 42\n  paid = true\n}\n')
  expect(objects.endsWith('@enduml\n')).toBe(true)

  await editor.backTo('Overview')
  await page.getByRole('tab', { name: 'Packages' }).click()
  await expect(editor.notation).toHaveAccessibleName('Notation: UML package diagram')
  await expect(editor.umlRelationship('PackageImport')).toHaveCount(1)
  const packages = await text(await editor.exportAs('PlantUML'))
  expect(packages).toContain('\npackage Sales {\n}\n')
  expect(packages).toContain('\npackage Billing {\n}\n')
  expect(packages).toContain('\nSales ..> Billing : <<import>>\n')

  await editor.views.first().click()
  await expect(editor.notation).toHaveAccessibleName('Notation: UML deployment diagram')
  await editor.expectShape(editor.element('App server'), 'cube')
  await expect(editor.umlRelationship('Manifestation')).toHaveCount(1)
  const deployment = await text(await editor.exportAs('PlantUML'))
  expect(deployment).toContain('\nnode "App server" as Appserver\n')
  expect(deployment).toContain('\nnode "DB server" as DBserver\n')
  expect(deployment).toContain('\nartifact "shop.jar" as shopjar\n')
  expect(deployment).toContain('\ncomponent Orders\n')
  expect(deployment).toContain('\nshopjar ..> Orders : <<manifest>>\n')
  expect(deployment).toContain('\nshopjar ..> Appserver : <<deploy>>\n')
  expect(deployment).toContain('\nAppserver -- DBserver : JDBC\n')
  expect(consoleErrors).toEqual([])
})

test('J110 The slots an object gets are those of the class typed, not of one whose name it begins with, nor of the one it was of', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('UML class diagram')
  await editor.addClass('Order', { attributes: ['+id: Integer', '+total: Integer'] })
  await editor.addClass('OrderLine', { attributes: ['+id: Integer', '+amount: Integer'] })
  const slots = (form: Locator) => form.getByRole('group', { name: 'Slots' }).getByRole('textbox', { name: 'Slot', exact: true })

  // Typed letter by letter: "Order" is one of the classes on the way.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await editor.pickLibrary('UML')
  await page.getByRole('button', { name: 'Add Object', exact: true }).click()
  const added = page.getByRole('form', { name: 'New box' })
  await added.getByRole('textbox', { name: 'Title' }).fill('line1')
  const classOf = added.getByRole('combobox', { name: 'Instance of' })
  await classOf.pressSequentially('Order')
  await expect(slots(added)).toHaveCount(2)
  expect(await slots(added).evaluateAll((all) => all.map((field) => (field as HTMLInputElement).value))).toEqual(['id = ', 'total = '])
  await classOf.pressSequentially('Line')
  await expect(slots(added).nth(1)).toHaveValue('amount = ')
  await expect(slots(added)).toHaveCount(2)
  await expect(slots(added).first()).toHaveValue('id = ')
  await slots(added).first().fill('id = 7')
  await added.getByRole('button', { name: 'Add', exact: true }).click()
  const listed = editor.element('line1').getByRole('list', { name: 'Slots' }).getByRole('listitem')
  await expect(listed).toHaveText(['id = 7', 'amount'])

  // Made one of the other class: what says something stays, the empty slot of the old class goes.
  await editor.openEditForm('line1')
  const edited = page.getByRole('form', { name: 'Edit box' })
  await edited.getByRole('combobox', { name: 'Instance of' }).fill('Order')
  await expect(slots(edited).nth(1)).toHaveValue('total = ')
  await edited.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(listed).toHaveText(['id = 7', 'total'])
  expect(consoleErrors).toEqual([])
})

test('J110 Keywords too long for a node end in "…" inside it', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.addUmlShape('UML deployment', 'Node', 'App server', { stereotypes: 'runsInTheDataCentreOfTheNorth, isPatchedEveryNight' })
  const [card, keywords] = [editor.element('App server'), editor.element('App server').getByTestId('uml-keywords')]
  await expect(keywords).toHaveText('«runsInTheDataCentreOfTheNorth» «isPatchedEveryNight»')
  const [around, line] = [(await card.boundingBox())!, (await keywords.boundingBox())!]
  expect(line.x).toBeGreaterThanOrEqual(around.x)
  expect(line.x + line.width).toBeLessThanOrEqual(around.x + around.width)
  await editor.expectCut(card, 'uml-keywords')
  expect(consoleErrors).toEqual([])
})
