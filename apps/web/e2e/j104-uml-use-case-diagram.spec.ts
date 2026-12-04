import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J104 A UML use case diagram: docs/journeys.md#j104-a-uml-use-case-diagram
test('J104 An actor and use cases joined by an include and an extend, inside the frame of their subject, kept and exported to PlantUML', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // The subject is a box; the actor stands outside it, on the Overview.
  await editor.addElement('Software System', 'Shop')
  await editor.addShape('UML', 'Actor', 'Customer')
  await expect(editor.element('Customer').getByTestId('card-figure')).toBeVisible()

  // Inside the subject, drawn as a use case diagram: "Add shape" opens on the UML library.
  await editor.drillDown('Shop')
  await editor.setNotation('UML use case diagram')
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'UML', exact: true, selected: true })).toBeVisible()
  await page.keyboard.press('Escape')
  for (const name of ['Place order', 'Pay', 'Apply voucher']) await editor.addShape('UML', 'Use Case', name)
  await editor.addExisting('Customer')

  // A use case is an oval in the subject's frame; the actor a person outside it.
  await expect(editor.element('Place order').getByTestId('card-shape')).toHaveAttribute('data-shape', 'circle')
  await expect(editor.element('Place order').getByRole('list', { name: 'Attributes' })).toHaveCount(0)
  expect(await editor.insideBoundary('Place order')).toBe(true)
  expect(await editor.insideBoundary('Pay')).toBe(true)
  expect(await editor.insideBoundary('Customer')).toBe(false)

  // An association, an include, and an extend at an extension point.
  await editor.connectAs('Customer', 'Place order', 'Association')
  await editor.connectAs('Place order', 'Pay', 'Include')
  await editor.element('Apply voucher').getByTestId('connection-handle').dragTo(editor.element('Pay'))
  await editor.openLineStyle()
  await page.getByRole('combobox', { name: 'UML relationship' }).selectOption('Extend')
  await page.getByRole('textbox', { name: 'Extension point' }).fill('Discount')
  await page.getByRole('textbox', { name: 'Relationship label' }).press('Enter')

  // Dashed, with an open arrow at the target and the keyword as the label.
  const include = editor.umlRelationship('Include')
  const extend = editor.umlRelationship('Extend')
  await expect(include).toContainText('«include»')
  await expect(include.getByTestId('uml-end-target')).toHaveAttribute('data-mark', 'arrow')
  await expect(include.locator('.vue-flow__edge-path')).not.toHaveCSS('stroke-dasharray', 'none')
  await expect(extend).toContainText('«extend» (Discount)')
  await expect(extend.getByTestId('uml-end-target')).toHaveAttribute('data-mark', 'arrow')
  await expect(editor.umlRelationship('Association').getByTestId('uml-end-target')).toHaveAttribute('data-mark', 'none')
  for (const words of ['Actor', 'Use case', 'Include', 'Extend']) await expect(editor.keyEntry(words)).toHaveCount(1)

  // Kept over a reload, and the form of the extend shows its extension point again.
  await page.reload()
  await expect(editor.notation).toHaveAccessibleName('Notation: UML use case diagram')
  await expect(editor.umlRelationship('Include')).toContainText('«include»')
  await expect(editor.umlRelationship('Extend')).toContainText('«extend» (Discount)')
  await expect(editor.element('Customer').getByTestId('card-figure')).toBeVisible()
  expect(await editor.insideBoundary('Customer')).toBe(false)
  await editor.openRelationshipForm('«extend» (Discount)')
  await expect(page.getByRole('textbox', { name: 'Extension point' })).toHaveValue('Discount')
  await page.keyboard.press('Escape')

  // PlantUML: the actor, the subject's frame with its use cases, the relationships with their keywords.
  const plantuml = await readFile(await (await editor.exportAs('PlantUML')).path(), 'utf8')
  expect(plantuml.startsWith('@startuml\n')).toBe(true)
  expect(plantuml).toContain('\nleft to right direction\nactor Customer\n')
  expect(plantuml).toContain('\nrectangle Shop {\n  usecase "Place order" as Placeorder\n  usecase Pay\n  usecase "Apply voucher" as Applyvoucher\n}\n')
  expect(plantuml).toContain('\nCustomer -- Placeorder\n')
  expect(plantuml).toContain('\nPlaceorder ..> Pay : <<include>>\n')
  expect(plantuml).toContain('\nApplyvoucher ..> Pay : <<extend>> (Discount)\n')
  expect(plantuml.endsWith('@enduml\n')).toBe(true)
  expect(consoleErrors).toEqual([])
})
