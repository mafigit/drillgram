import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

/** The corner of a card as it is drawn: square for a definition, rounded for a usage. */
const corner = (element: Locator) => element.evaluate((node) => parseFloat(getComputedStyle(node.querySelector('[data-sysml]')!).borderTopLeftRadius))

// J139 A SysML general view: docs/journeys.md#j139-a-sysml-general-view
test('J139 Part defs with an attribute, a part inside its owner and a specialization on a SysML general view, kept over a reload; no SysML on a C4 view', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // SysML waits under "SysML…" in the notation picker while the workspace uses none.
  await editor.notation.click()
  const fold = page.getByRole('radiogroup', { name: 'Notation' }).getByRole('button', { name: 'SysML…' })
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Escape')
  await editor.setNotation('SysML general view')
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML general view')

  // The notation opens "Add shape" on the SysML library.
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'SysML', exact: true, selected: true })).toBeVisible()
  const offered = () => page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  await expect.poll(offered).toEqual(['Add Part def', 'Add Part', 'Add Port def', 'Add Port', 'Add Attribute def', 'Add Item def', 'Add Item', 'Add Package'])
  await page.keyboard.press('Escape')

  // Part def Vehicle with its attribute in the compartment "attributes"; part def Engine.
  const vehicle = await editor.addSysml('Part def', 'Vehicle', { attributes: ['mass : Real'] })
  await expect(vehicle.getByTestId('sysml-keyword')).toHaveText('«part def»')
  await expect(vehicle.getByRole('list', { name: 'attributes' }).getByRole('listitem')).toHaveText(['mass : Real'])
  // A definition has square corners.
  expect(await corner(vehicle)).toBe(0)
  await editor.addSysml('Part def', 'Engine')

  // Inside Vehicle, the part engine typed by Engine: a usage, with rounded corners; and a port on its border.
  await editor.drillDown('Vehicle')
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML general view')
  const engine = await editor.addSysml('Part', 'engine', { type: 'Engine' })
  await expect(engine.getByTestId('sysml-keyword')).toHaveText('«part»')
  await expect(engine.getByTestId('sysml-title')).toHaveText('engine : Engine')
  expect(await corner(engine)).toBeGreaterThan(0)
  expect(await editor.insideBoundary('engine')).toBe(true)
  await editor.addSysml('Port', 'fuel', { type: 'FuelPort' })
  await expect(editor.element('fuel').getByTestId('port-name')).toHaveText('fuel : FuelPort')
  await editor.backTo('Overview')
  // On the view outside, the port stands on Vehicle's border as a small square.
  const port = await editor.element('fuel').boundingBox()
  const owner = await vehicle.boundingBox()
  expect(port!.width).toBeLessThan(40)
  expect(Math.min(Math.abs(port!.x + port!.width / 2 - owner!.x), Math.abs(port!.x + port!.width / 2 - (owner!.x + owner!.width)), Math.abs(port!.y + port!.height / 2 - owner!.y), Math.abs(port!.y + port!.height / 2 - (owner!.y + owner!.height)))).toBeLessThan(2)

  // Part def SportsCar specializes Vehicle: a hollow triangle at Vehicle.
  await editor.addSysml('Part def', 'SportsCar')
  await editor.connectSysml('SportsCar', 'Vehicle', 'Specialization')
  await expect(editor.sysmlRelationship('Specialization').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'triangle')
  await expect(editor.key).toContainText('Definition: square corners')
  await expect(editor.key).toContainText('Specialization')

  // Kept over a reload.
  await page.reload()
  await expect(editor.element('Vehicle').getByRole('list', { name: 'attributes' }).getByRole('listitem')).toHaveText(['mass : Real'])
  await expect(editor.element('SportsCar').getByTestId('sysml-keyword')).toHaveText('«part def»')
  await expect(editor.sysmlRelationship('Specialization').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'triangle')
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML general view')
  await editor.drillDown('Vehicle')
  await expect(editor.element('engine').getByTestId('sysml-title')).toHaveText('engine : Engine')
  await editor.backTo('Overview')

  // The workspace uses SysML now: the picker shows SysML's choice unfolded.
  await editor.notation.click()
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')

  // A plain C4 view: "Add shape" shows neither UML's nor SysML's tab, a box's form says nothing of them.
  await editor.addView('Context', { empty: true })
  await editor.setNotation('C4 diagram')
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'C4', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'SysML', exact: true })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'UML', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await editor.addElement('Person', 'Customer')
  await editor.openEditForm('Customer')
  const form = page.getByRole('form', { name: 'Edit person' })
  if ((await form.getByRole('button', { name: 'Style', exact: true }).count()) > 0) await editor.openBoxStyle(form)
  await expect(form.getByRole('combobox', { name: 'SysML' })).toHaveCount(0)
  await form.getByRole('button', { name: 'Cancel' }).click()
  expect(consoleErrors).toEqual([])
})
