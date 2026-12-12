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

// J142 SysML v2 text exported: docs/journeys.md#j142-sysml-v2-text-exported
test('J142 A drawn general view exported as SysML v2 comes back the same in a new workspace; a renamed attribute changes its line alone', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // J140's general view: Vehicle with mass, Engine, the part engine inside Vehicle, SportsCar specializing Vehicle.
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

// J142, steps 6 to 9: what the workspace changed in an imported file follows into the text.
test('J142 An imported file exported after a box moved, a short name, a colour and a port of the compartment: the names follow, and all comes back', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(
    `package Vehicles {
    part def Vehicle {
        part engine : Engine;
    }
    part def Engine;
}
package Power {
    part def Battery;
}
`,
    'vehicles.sysml',
  )
  await editor.drillDown('Vehicles')

  // Engine moved into Power: the name that types the part engine must still find it.
  await editor.moveInto('Engine', 'Power')
  await expect(editor.element('Engine')).toHaveCount(0)

  // Vehicle coloured blue, given a short name and a port in its compartment "ports".
  await editor.element('Vehicle').click()
  await editor.element('Vehicle').getByRole('button', { name: 'Colour' }).click()
  await editor.element('Vehicle').getByRole('button', { name: 'Blue' }).click()
  await editor.openEditForm('Vehicle')
  const form = page.getByRole('form', { name: /^Edit / })
  await form.getByRole('textbox', { name: 'Short name' }).fill('V1')
  await form.getByRole('group', { name: 'ports', exact: true }).getByRole('textbox', { name: 'Port', exact: true }).fill('charge : ChargePort')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(editor.element('Vehicle').getByRole('list', { name: 'ports' }).getByRole('listitem')).toHaveText(['charge : ChargePort'])

  // The file is the text imported onto the Overview: exported from there.
  await editor.backTo('Overview')
  const exported = await text(await editor.exportAs('SysML v2'))
  // The row before the members, as a drawn box writes its compartments.
  expect(exported).toContain('    part def <V1> Vehicle {\n        port charge : ChargePort;\n        part engine : Power::Engine;\n    }\n')
  expect(exported).toContain('package Power {\n    part def Battery;\n    part def Engine;\n}')
  expect(exported).toContain('fill = "blue";')
  expect(exported).toContain('compartment = "ports";')

  // Imported into a new workspace: Engine in Power, Vehicle blue with its port a row, no port on its border.
  await editor.newWorkspace('Imported')
  await editor.importSysml(exported, 'vehicles.sysml')
  await editor.drillDown('Vehicles')
  await expect(editor.element('Vehicle').locator('[data-fill="blue"]')).toHaveCount(1)
  await expect(editor.element('Vehicle').getByRole('list', { name: 'ports' }).getByRole('listitem')).toHaveText(['charge : ChargePort'])
  await expect(editor.element('charge')).toHaveCount(0)
  await expect(editor.element('Engine')).toHaveCount(0)
  await editor.backTo('Overview')
  await editor.drillDown('Power')
  await expect(editor.element('Engine')).toBeVisible()
  await editor.backTo('Overview')
  // Exported unedited: the same file.
  expect(await text(await editor.exportAs('SysML v2'))).toBe(exported)
  expect(consoleErrors).toEqual([])
})

// J142, steps 9 to 12: a part moved out of the type a chain goes through, a line added to a header
// whose kept name moved, and the box around a view switched on: every name still finds its box, and
// the switch comes back.
test('J142 An imported file exported after a part left the type a chain goes through, a header got a line and a view drew its box around: the names find their boxes, the switch comes back', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(
    `package Plant {
    part def Vehicle;
    part def Base;
    package Kinds;
    part def Engine {
        port fuelIn;
    }
    part def Tank {
        port fuelOut;
    }
    part def Car :> Vehicle {
        part engine : Engine;
    }
    part def Chassis;
    part def Rig {
        part car : Car;
        part tank : Tank;
        connect tank.fuelOut to car.engine.fuelIn;
        attribute load = car.engine;
    }
}
`,
    'plant.sysml',
  )
  await editor.drillDown('Plant')

  // engine moved out of Car, which car.engine went through, into Chassis.
  await editor.drillDown('Car')
  await editor.moveInto('engine', 'Chassis, in Plant')
  await expect(editor.element('engine')).toHaveCount(0)
  // The connection's end no longer leads to it: a hint says so, and what the text will do.
  await editor.openHints()
  await expect(editor.hints.filter({ hasText: 'car.engine.fuelIn' })).toHaveText([
    "Connection 'tank' to 'car' ends at car.engine.fuelIn, but Part 'engine' no longer stands in what Part 'car' is: it moved to Part def 'Chassis'. SysML v2 text cuts the end to car",
  ])
  await editor.backTo('Plant')

  // Vehicle moved into Kinds; Car specializes Base too: its header is written anew.
  await editor.moveInto('Vehicle', 'Kinds, in Plant')
  await expect(editor.element('Vehicle')).toHaveCount(0)
  await editor.connectSysml('Car', 'Base', 'Specialization')
  await expect(editor.sysmlRelationship('Specialization').first()).toBeVisible()

  // Inside Rig, Plant drawn around it.
  await editor.drillDown('Rig')
  await editor.notation.click()
  await page.getByRole('checkbox', { name: 'Draw Plant around it' }).check()
  await page.keyboard.press('Escape')
  await expect(editor.enclosing).toBeVisible()

  await editor.backTo('Overview')
  const exported = await text(await editor.exportAs('SysML v2'))
  // Car lost its only member: `;` again. The end and the expression are cut to the car: the engine is no feature of it any more.
  expect(exported).toContain('    part def Car :> Kinds::Vehicle, Base;\n')
  expect(exported).toContain('        connect tank.fuelOut to car;\n')
  expect(exported).toContain('        attribute load = car;\n')
  expect(exported).toContain('    part def Chassis {\n        part engine : Engine;\n    }\n')
  expect(exported).toMatch(/viewName = "Plant::Rig";\n[\s\S]*?enclosing = true;\n/)

  // Imported into a new workspace: Plant drawn around Rig's view, the switch on.
  await editor.newWorkspace('Imported')
  await editor.importSysml(exported, 'plant.sysml')
  await editor.drillDown('Plant')
  await editor.drillDown('Rig')
  await expect(editor.enclosing).toBeVisible()
  await expect(editor.enclosing).toContainText('Plant')
  await editor.notation.click()
  await expect(page.getByRole('checkbox', { name: 'Draw Plant around it' })).toBeChecked()
  await page.keyboard.press('Escape')
  await editor.backTo('Overview')
  // Exported unedited: the same file.
  expect(await text(await editor.exportAs('SysML v2'))).toBe(exported)
  expect(consoleErrors).toEqual([])
})
