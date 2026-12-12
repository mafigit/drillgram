import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

/** Two packages of our own: part defs with attributes, a port and a part inside, a specialization, and an action def the general view does not draw. */
const VEHICLES = `package Vehicles {
    doc /* Cars and what drives them. */
    part def Vehicle {
        attribute mass : Real;
        port fuel : FuelPort;
        part engine : Engine;
    }
    part def Engine;
    part def SportsCar :> Vehicle;
    port def FuelPort;
    action def Drive;
}
package Power {
    part def Battery {
        attribute capacity : Real;
    }
    part def Charger;
}
`

/** The same with where each view draws its boxes, as SysML v2 metadata (the layout annotation). */
const LAID_OUT = `${VEHICLES}package DiagramLayouts {
    doc /* Where each view draws its elements: qualified name, x, y, width and height. Not part of the model: delete this package to drop the layout. */
    metadata def DiagramLayout {
        attribute viewName : ScalarValues::String;
        attribute boxes : Base::Anything[0..*] ordered nonunique;
    }
    metadata DiagramLayout {
        viewName = "Overview";
        boxes = (
            ("Power", 40, 40, 220, 120),
            ("Vehicles", 640, 40, 220, 120)
        );
    }
    metadata DiagramLayout {
        viewName = "Vehicles";
        boxes = (
            ("Vehicles::Engine", 40, 40, 220, 120),
            ("Vehicles::Vehicle", 640, 400, 220, 160)
        );
    }
}
`

/** A file that does not read: line 3 has no type after its colon. */
const BROKEN = `package Vehicles {
    part def Vehicle;
    part engine : ;
}
`

/** Whether no two of the cards lie on each other. */
async function apart(editor: DiagramEditor, names: string[]): Promise<boolean> {
  const boxes = await Promise.all(names.map((name) => editor.element(name).boundingBox()))
  return boxes.every((a, i) =>
    boxes.slice(i + 1).every((b) => a!.x + a!.width <= b!.x || b!.x + b!.width <= a!.x || a!.y + a!.height <= b!.y || b!.y + b!.height <= a!.y),
  )
}

/** Whether a port's middle is on its box's border, give or take 2 px. */
async function onBorder(port: Locator, box: Locator): Promise<boolean> {
  const [p, b] = [(await port.boundingBox())!, (await box.boundingBox())!]
  const [x, y] = [p.x + p.width / 2, p.y + p.height / 2]
  const near = (a: number, c: number) => Math.abs(a - c) <= 2
  const within = (at: number, from: number, length: number) => at >= from - 2 && at <= from + length + 2
  return ((near(x, b.x) || near(x, b.x + b.width)) && within(y, b.y, b.height)) || ((near(y, b.y) || near(y, b.y + b.height)) && within(x, b.x, b.width))
}

// J140 SysML v2 text imported: docs/journeys.md#j140-sysml-v2-text-imported
test('J140 A .sysml file with two packages comes in arranged and nested as one change; a broken one says its line on a card', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // A broken file: an error card with its line and column, and nothing comes in.
  await editor.importSysml(BROKEN, 'broken.sysml')
  await expect(editor.errors).toContainText('Line 3, column 19')
  await expect(editor.errors).toContainText('Nothing was imported')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(editor.element('Vehicles')).toHaveCount(0)

  // The file: each package a folder on the open view, which becomes a SysML general view.
  await editor.importSysml(VEHICLES, 'vehicles.sysml')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(editor.element('Vehicles')).toBeVisible()
  await expect(editor.element('Power')).toBeVisible()
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML general view')
  expect(await apart(editor, ['Vehicles', 'Power'])).toBe(true)

  // Inside a package: its definitions, arranged, with their attributes, a port on its owner's border and a specialization.
  await editor.drillDown('Vehicles')
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML general view')
  for (const name of ['Vehicle', 'Engine', 'SportsCar', 'FuelPort']) await expect(editor.element(name)).toBeVisible()
  expect(await apart(editor, ['Vehicle', 'Engine', 'SportsCar', 'FuelPort'])).toBe(true)
  await expect(editor.element('Vehicle').getByTestId('sysml-keyword')).toHaveText('«part def»')
  await expect(editor.element('Vehicle').getByRole('list', { name: 'attributes' }).getByRole('listitem')).toHaveText(['mass : Real'])
  await expect(editor.element('FuelPort').getByTestId('sysml-keyword')).toHaveText('«port def»')
  await expect(editor.sysmlRelationship('Specialization').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'triangle')
  await expect(editor.element('fuel').getByTestId('port-name')).toHaveText('fuel : FuelPort')
  await expect.poll(() => onBorder(editor.element('fuel'), editor.element('Vehicle'))).toBe(true)
  // What the general view does not draw is no box.
  await expect(editor.element('Drive')).toHaveCount(0)

  // Inside the part def: its part, in the frame of its owner.
  await editor.drillDown('Vehicle')
  await expect(editor.element('engine').getByTestId('sysml-title')).toHaveText('engine : Engine')
  expect(await editor.insideBoundary('engine')).toBe(true)
  await editor.backTo('Overview')
  await editor.drillDown('Power')
  await expect(editor.element('Battery').getByRole('list', { name: 'attributes' }).getByRole('listitem')).toHaveText(['capacity : Real'])
  await editor.backTo('Overview')

  // One undo takes the whole file back.
  await editor.undo()
  await expect(editor.element('Vehicles')).toHaveCount(0)
  await expect(editor.element('Power')).toHaveCount(0)

  // SysML v2 text pasted where another format was chosen is read as SysML v2.
  await editor.importDiagram('Mermaid', VEHICLES)
  await expect(editor.element('Vehicles')).toBeVisible()
  await editor.drillDown('Vehicles')
  await expect(editor.element('SportsCar').getByTestId('sysml-keyword')).toHaveText('«part def»')

  // A file with a layout: each box where the file has it, on the open view and inside a package.
  await editor.newWorkspace('Laid out')
  await editor.importSysml(LAID_OUT, 'laid-out.sysml')
  await expect(editor.element('Vehicles')).toBeVisible()
  // The layout's own package is no box.
  await expect(editor.element('DiagramLayouts')).toHaveCount(0)
  const [power, vehicles] = await Promise.all(['Power', 'Vehicles'].map((name) => editor.element(name).boundingBox()))
  expect(vehicles!.x).toBeGreaterThan(power!.x + power!.width)
  await editor.drillDown('Vehicles')
  const [engine, vehicle] = await Promise.all(['Engine', 'Vehicle'].map((name) => editor.element(name).boundingBox()))
  expect(vehicle!.x).toBeGreaterThan(engine!.x + engine!.width)
  expect(vehicle!.y).toBeGreaterThan(engine!.y + engine!.height)
  // Those the file places nowhere are arranged beside them, on no other card.
  expect(await apart(editor, ['Vehicle', 'Engine', 'SportsCar', 'FuelPort'])).toBe(true)
  expect(consoleErrors).toEqual([])
})
