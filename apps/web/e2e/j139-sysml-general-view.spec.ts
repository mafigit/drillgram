import { readFile } from 'node:fs/promises'
import type { Download, Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'

/** The corner of a card as it is drawn: square for a definition, rounded for a usage. */
const corner = (element: Locator) => element.evaluate((node) => parseFloat(getComputedStyle(node.querySelector('[data-sysml]')!).borderTopLeftRadius))

const text = async (download: Download) => readFile(await download.path(), 'utf8')

/** What an SVG export draws of SysML: each card with its look, corner and texts by compartment, each port, the marks at the lines' ends. */
const drawnSysml = (page: Page, svg: string) =>
  page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
    return {
      cards: [...doc.querySelectorAll('[data-sysml-card]')].map((card) => ({
        name: card.getAttribute('data-sysml-card'),
        look: card.getAttribute('data-sysml'),
        corner: card.querySelector('rect')?.getAttribute('rx'),
        heading: [...card.querySelectorAll(':scope > text')].map((t) => t.textContent),
        compartments: [...card.querySelectorAll('[data-compartment]')].map((part) => [part.getAttribute('data-compartment'), [...part.querySelectorAll('[data-feature]')].map((t) => t.textContent)]),
      })),
      ports: [...doc.querySelectorAll('[data-sysml-port]')].map((port) => port.querySelector('text')?.textContent),
      ends: [...doc.querySelectorAll('[data-sysml-end]')].map((end) => end.getAttribute('data-sysml-end')),
    }
  }, svg)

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
  // The general view's shapes, then the interconnection view's (SysML 4/10, J142), then the requirements' (SysML 5/10, J143), then the behaviour's (SysML 6/10) and cases' (SysML 7/10, J145).
  await expect.poll(async () => (await offered()).slice(0, 15)).toEqual([
    'Add Part def', 'Add Part', 'Add Port def', 'Add Port', 'Add Attribute def', 'Add Item def', 'Add Item', 'Add Package',
    'Add Connection def', 'Add Interface def', 'Add Flow def',
    'Add Requirement def', 'Add Requirement', 'Add Constraint def', 'Add Constraint',
  ])
  await expect.poll(offered).toEqual(expect.arrayContaining(['Add Use case def', 'Add Actor', 'Add Verification def']))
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

  // The SVG draws what the canvas draws: a definition square, its keyword over its name, its
  // compartment; the port a square on the border; the specialization's hollow triangle. The PNG paints it.
  expect(await drawnSysml(page, await text(await editor.exportAs('SVG')))).toEqual({
    cards: expect.arrayContaining([
      { name: 'Vehicle', look: 'definition', corner: '0', heading: ['«part def»', 'Vehicle'], compartments: [['attributes', ['mass : Real']]] },
      { name: 'SportsCar', look: 'definition', corner: '0', heading: ['«part def»', 'SportsCar'], compartments: [] },
    ]),
    ports: ['fuel : FuelPort'],
    ends: ['triangle'],
  })
  const png = await readFile(await (await editor.exportAs('PNG')).path())
  expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])

  await editor.drillDown('Vehicle')
  await expect(editor.element('engine').getByTestId('sysml-title')).toHaveText('engine : Engine')
  // A usage rounded, titled with its type.
  expect((await drawnSysml(page, await text(await editor.exportAs('SVG')))).cards).toContainEqual({ name: 'engine', look: 'usage', corner: '14', heading: ['«part»', 'engine : Engine'], compartments: [] })
  await editor.backTo('Overview')

  // "Change kind…" offers SysML's metaclasses; a part def becomes an item def and keeps what both have, its attribute.
  await editor.cardAction('Vehicle', 'Change kind…')
  const kinds = editor.kindDialog('Vehicle')
  await expect(kinds.getByRole('group', { name: 'SysML' })).toBeVisible()
  await expect(kinds.getByRole('option', { name: 'Part def (SysML), now', exact: true })).toHaveAttribute('aria-disabled', 'true')
  await kinds.getByRole('option', { name: 'Item def (SysML)', exact: true }).click()
  await expect(vehicle.getByTestId('sysml-keyword')).toHaveText('«item def»')
  await expect(vehicle.getByRole('list', { name: 'attributes' }).getByRole('listitem')).toHaveText(['mass : Real'])
  await expect(editor.sysmlRelationship('Specialization').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'triangle')
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/Changed "Vehicle" from a SysML part definition to a SysML item definition/)
  await editor.openHistory()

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
