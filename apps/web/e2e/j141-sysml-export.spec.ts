import { readFile } from 'node:fs/promises'
import type { Download } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

/**
 * Where each card is drawn, against Vehicle: its corner from Vehicle's and its size, in Vehicle's
 * widths, so that the camera's zoom and place do not count.
 */
async function drawn(editor: DiagramEditor, names: string[]): Promise<Record<string, number[]>> {
  await editor.fitToScreen()
  const boxes = await Promise.all(['Vehicle', ...names].map((name) => editor.element(name).boundingBox()))
  const [vehicle] = boxes
  return Object.fromEntries(names.map((name, at) => {
    const box = boxes[at + 1]!
    return [name, [box.x - vehicle!.x, box.y - vehicle!.y, box.width, box.height].map((length) => length / vehicle!.width)]
  }))
}

/** The lines of a text that differ from another's, as `-old` and `+new`. */
function changed(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  return [...a.filter((line) => !b.includes(line)).map((line) => `-${line}`), ...b.filter((line) => !a.includes(line)).map((line) => `+${line}`)]
}

// J141 SysML v2 text exported: docs/journeys.md#j141-sysml-v2-text-exported
test('J141 A drawn general view exported as SysML v2 comes back the same in a new workspace; a renamed attribute changes its line alone', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // J139's general view: Vehicle with mass, Engine, the part engine inside Vehicle, SportsCar specializing Vehicle.
  await editor.setNotation('SysML general view')
  await editor.addSysml('Part def', 'Vehicle', { attributes: ['mass : Real'] })
  await editor.addSysml('Part def', 'Engine')
  await editor.drillDown('Vehicle')
  await editor.addSysml('Part', 'engine', { type: 'Engine' })
  await editor.backTo('Overview')
  await editor.addSysml('Part def', 'SportsCar')
  await editor.connectSysml('SportsCar', 'Vehicle', 'Specialization')
  await expect(editor.sysmlRelationship('Specialization')).toBeVisible()
  const before = await drawn(editor, ['Vehicle', 'Engine', 'SportsCar'])

  // File, Export, SysML v2: clean text of the model, the layout at its end.
  const exported = await editor.exportAs('SysML v2')
  expect(exported.suggestedFilename()).toBe('overview.sysml')
  const first = await text(exported)
  expect(first).toContain('part def Vehicle {\n    attribute mass : Real;\n    part engine : Engine;\n}\n')
  expect(first).toContain('part def SportsCar :> Vehicle;\n')
  expect(first).toContain('package DiagramLayouts {')

  // Imported into a new workspace: the same boxes, the same line, the same places.
  await editor.newWorkspace('Imported')
  await editor.importSysml(first, 'overview.sysml')
  for (const name of ['Vehicle', 'Engine', 'SportsCar']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.element('Vehicle').getByRole('list', { name: 'attributes' }).getByRole('listitem')).toHaveText(['mass : Real'])
  await expect(editor.sysmlRelationship('Specialization').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'triangle')
  const after = await drawn(editor, ['Vehicle', 'Engine', 'SportsCar'])
  for (const name of Object.keys(before)) {
    for (const [at, side] of ['x', 'y', 'width', 'height'].entries()) expect(Math.abs(after[name]![at]! - before[name]![at]!), `${name} ${side}`).toBeLessThan(0.01)
  }
  await editor.drillDown('Vehicle')
  await expect(editor.element('engine').getByTestId('sysml-title')).toHaveText('engine : Engine')
  await editor.backTo('Overview')

  // Exported unedited: the file as it came in, byte for byte.
  expect(await text(await editor.exportAs('SysML v2'))).toBe(first)

  // The attribute renamed in the form: only its line changes.
  await editor.openEditForm('Vehicle')
  const form = page.getByRole('form', { name: /^Edit / })
  await form.getByRole('group', { name: 'attributes', exact: true }).getByRole('textbox', { name: 'Attribute', exact: true }).fill('weight : Real')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(editor.element('Vehicle').getByRole('list', { name: 'attributes' }).getByRole('listitem')).toHaveText(['weight : Real'])
  const second = await text(await editor.exportAs('SysML v2'))
  expect(changed(first, second)).toEqual(['-    attribute mass : Real;', '+    attribute weight : Real;'])
  expect(second.split('\n')).toHaveLength(first.split('\n').length)
  expect(consoleErrors).toEqual([])
})
