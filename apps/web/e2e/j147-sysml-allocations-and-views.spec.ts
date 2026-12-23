import { readFile } from 'node:fs/promises'
import type { Download } from '@playwright/test'
import { test, expect } from './fixtures.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

/** A file of our own: a logical and a physical architecture, allocations between them, and two views that expose parts. */
const VEHICLE = `package Vehicle {
    package Logical {
        part def LogicalElement;
        part torqueGenerator : LogicalElement;
        part electricalGenerator : LogicalElement;
    }
    package Physical {
        part def PhysicalElement;
        part engine : PhysicalElement;
        part alternator : PhysicalElement;
    }
    allocation def LogicalToPhysical {
        end logical : Logical::LogicalElement;
        end physical : Physical::PhysicalElement;
    }
    allocation torqueAllocation : LogicalToPhysical allocate Logical::torqueGenerator to Physical::engine;
    allocate Logical::electricalGenerator to Physical::alternator;
    view logicalView {
        expose Logical::*;
    }
    view allocationView {
        expose Logical::torqueGenerator;
        expose Physical::engine;
        render Views::asInterconnectionDiagram;
    }
}
`

// J147 SysML allocations and views: docs/journeys.md#j147-sysml-allocations-and-views
test('J147 SysML views open as views with the boxes they expose; a box added to one is exposed in the exported text', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(VEHICLE, 'vehicle.sysml')
  await editor.drillDown('Vehicle')

  // Each SysML view of the package is a view of it, beside the package's own.
  await expect(editor.views.filter({ hasText: /^(logicalView|allocationView)$/ })).toHaveCount(2)

  // The logical view: what Logical owns, nothing of the physical side.
  await editor.goToView('logicalView')
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML general view')
  for (const name of ['LogicalElement', 'torqueGenerator', 'electricalGenerator']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.element('engine')).toHaveCount(0)

  // The allocation view: the two parts it exposes, and the allocation between them, «allocate» on a dashed line with an arrow at the physical side, with its name and the allocation def it is typed by.
  await editor.goToView('allocationView')
  for (const name of ['torqueGenerator', 'engine']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.element('alternator')).toHaveCount(0)
  const allocations = editor.sysmlRelationship('AllocationUsage')
  await expect(allocations).toHaveCount(1)
  await expect(allocations).toHaveAttribute('aria-label', 'torqueGenerator to engine: «allocate» torqueAllocation : LogicalToPhysical')
  await expect(allocations.getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'arrow')

  // Exported unedited: the file as it came in, byte for byte.
  await editor.backTo('Overview')
  const first = await text(await editor.exportAs('SysML v2'))
  expect(first).toBe(VEHICLE)

  // A box added to the allocation view: exposed by the view in the text; the rest of the model as it was.
  await editor.drillDown('Vehicle')
  await editor.goToView('allocationView')
  await editor.addExisting('alternator')
  await expect(editor.element('alternator')).toBeVisible()
  await editor.backTo('Overview')
  const second = await text(await editor.exportAs('SysML v2'))
  // Where the view's cards now stand comes at the end, in the layout's package.
  const layout = second.indexOf('package DiagramLayouts')
  const model = layout < 0 ? second : second.slice(0, layout).trimEnd() + '\n'
  expect(model).toBe(VEHICLE.replace('        expose Physical::engine;\n', '        expose Physical::engine;\n        expose Physical::alternator;\n'))
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

/** Our own: parts marked with metadata, and views that filter them. */
const CAR = `package Car {
    metadata def Hazard {
        attribute critical : ScalarValues::Boolean;
    }
    part seat {
        @Hazard { critical = true; }
    }
    part horn {
        @Hazard { critical = false; }
    }
    part radio;
    view hazards {
        expose Car::*[@Hazard];
    }
    view critical {
        expose Car::*;
        filter @Hazard and (as Hazard).critical;
    }
    view measured {
        expose Car::*;
        filter size(radio) > 0;
    }
}
`

const UNDECIDED = "The filter 'size(radio) > 0' of the view 'measured' is not evaluated for Part 'radio' ('size(radio)' is not evaluated by the app): it stays on the view"

test('J147 A view’s filters decide which boxes are on it; one the app cannot evaluate keeps its boxes and says so', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(CAR, 'car.sysml')
  await editor.drillDown('Car')

  // A filter in brackets: the parts with the metadata Hazard.
  await editor.goToView('hazards')
  for (const name of ['seat', 'horn']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.element('radio')).toHaveCount(0)

  // The view's own filter, with a feature of the metadata: the critical one alone.
  await editor.goToView('critical')
  await expect(editor.element('seat')).toBeVisible()
  await expect(editor.element('horn')).toHaveCount(0)
  await expect(editor.element('radio')).toHaveCount(0)

  // A call the app does not evaluate: every box stays, each with a hint that says why.
  await editor.goToView('measured')
  for (const name of ['seat', 'horn', 'radio']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.hintMark('radio')).toHaveAccessibleName(`Hint: ${UNDECIDED}`)

  // Nothing edited: the file comes back as it was.
  await editor.backTo('Overview')
  expect(await text(await editor.exportAs('SysML v2'))).toBe(CAR)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J147 A view’s filters and viewpoints are edited in its form: applied to its boxes, written into the text', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(CAR, 'car.sysml')
  await editor.drillDown('Car')
  await editor.goToView('hazards')

  // A filter that does not read: said at its field, nothing changed.
  await editor.editSysmlView({ filters: '@@' })
  await expect(editor.sysmlViewForm.getByRole('textbox', { name: 'Filters' })).toHaveAccessibleDescription(/The filter '@@' does not read as a SysML expression/)
  await expect(editor.element('horn')).toBeVisible()

  // The critical hazards only, and a viewpoint: the horn leaves the view; the save shows it is busy, then done.
  const busy = await editor.recordAttribute(editor.sysmlViewForm.getByRole('button', { name: 'Save the view' }), 'aria-busy')
  await editor.editSysmlView({ filters: '(as Hazard).critical', viewpoints: 'satisfy requirement safety : SafetyConcern;' })
  expect(await busy()).toEqual(['true', 'false'])
  await page.keyboard.press('Escape')
  await expect(editor.element('horn')).toHaveCount(0)
  await expect(editor.element('seat')).toBeVisible()

  // Written into the text, after the expose; the rest as it was.
  await editor.backTo('Overview')
  const written = await text(await editor.exportAs('SysML v2'))
  const layout = written.indexOf('package DiagramLayouts')
  expect(layout < 0 ? written : written.slice(0, layout).trimEnd() + '\n').toBe(
    CAR.replace('        expose Car::*[@Hazard];\n', '        expose Car::*[@Hazard];\n        filter (as Hazard).critical;\n        satisfy requirement safety : SafetyConcern;\n'),
  )

  // The filter taken off again: the horn comes back.
  await editor.drillDown('Car')
  await editor.goToView('hazards')
  await editor.editSysmlView({ filters: '' })
  await page.keyboard.press('Escape')
  await expect(editor.element('horn')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J147 A view’s doc and aliases are edited in its form, written into the text where they changed; one that exposes boxes stays a view', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(CAR, 'car.sysml')
  await editor.drillDown('Car')
  await editor.goToView('hazards')

  // An alias that does not read: said at its field, nothing changed.
  await editor.editSysmlView({ aliases: 'part x' })
  await expect(editor.sysmlViewForm.getByRole('textbox', { name: 'Aliases' })).toHaveAccessibleDescription(/The alias 'part x' does not read/)

  // A view def exposes nothing in SysML 2.0: the choice waits, saying why.
  const viewDef = editor.sysmlViewForm.getByRole('combobox', { name: 'Is a' }).getByRole('option', { name: 'view def' })
  await expect(viewDef).toHaveJSProperty('disabled', true)
  await expect(viewDef).toHaveAttribute('title', /A view def exposes nothing in SysML 2.0/)

  await editor.editSysmlView({ doc: 'What can hurt.', aliases: 'Loud for Car::horn' })
  await page.keyboard.press('Escape')
  await expect(editor.element('horn')).toBeVisible()
  await editor.backTo('Overview')
  const written = await text(await editor.exportAs('SysML v2'))
  const layout = written.indexOf('package DiagramLayouts')
  expect(layout < 0 ? written : written.slice(0, layout).trimEnd() + '\n').toBe(
    CAR.replace('    view hazards {\n', '    view hazards {\n        doc /* What can hurt. */\n        alias Loud for Car::horn;\n'),
  )
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J147 A box added by hand to a filtered view stays on it after the next import: the view\'s own filter goes into its other expose', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(CAR, 'car.sysml')
  await editor.drillDown('Car')
  await editor.goToView('critical')
  await expect(editor.element('radio')).toHaveCount(0)

  // The radio, which has no Hazard, added by hand.
  await editor.addExisting('radio')
  await expect(editor.element('radio')).toBeVisible()
  await editor.backTo('Overview')
  const written = await text(await editor.exportAs('SysML v2'))
  const layout = written.indexOf('package DiagramLayouts')
  expect(layout < 0 ? written : written.slice(0, layout).trimEnd() + '\n').toBe(
    CAR.replace('        expose Car::*;\n        filter @Hazard and (as Hazard).critical;\n', '        expose Car::*[@Hazard and (as Hazard).critical];\n        expose radio;\n'),
  )

  // Imported again, into a workspace of its own: the radio is on the view, beside the seat; the horn is not.
  await editor.newWorkspace('Again')
  await editor.importSysml(written, 'car.sysml')
  await editor.drillDown('Car')
  await editor.goToView('critical')
  for (const name of ['seat', 'radio']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.element('horn')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

/** Our own: a view typed by a view def whose filter keeps the hazards alone. */
const TYPED = `package Car {
    metadata def Hazard;
    part seat {
        @Hazard;
    }
    part radio;
    view def HazardView {
        filter @Hazard;
    }
    view hazards : HazardView {
        expose Car::*;
    }
}
`

test('J147 A box added by hand that the filter of the view\'s view def leaves out stays: an unnamed view inside the view exposes it', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(TYPED, 'car.sysml')
  await editor.drillDown('Car')
  await editor.goToView('hazards')
  await expect(editor.element('radio')).toHaveCount(0)

  // The radio, which has no Hazard, added by hand: the view def's filter cannot go into brackets.
  await editor.addExisting('radio')
  await expect(editor.element('radio')).toBeVisible()
  await editor.backTo('Overview')
  const written = await text(await editor.exportAs('SysML v2'))
  const layout = written.indexOf('package DiagramLayouts')
  expect(layout < 0 ? written : written.slice(0, layout).trimEnd() + '\n').toBe(
    TYPED.replace('        expose Car::*;\n    }\n}\n', '        expose Car::*;\n        view {\n            expose radio;\n        }\n    }\n}\n'),
  )

  // Imported again: the radio is on the view beside the seat, and the unnamed view is no tab of its own.
  await editor.newWorkspace('Again')
  await editor.importSysml(written, 'car.sysml')
  await editor.drillDown('Car')
  await editor.goToView('hazards')
  for (const name of ['seat', 'radio']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.views.filter({ hasText: /^view$/ })).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

/** Our own: a library of metadata in a file of its own, and a model that imports it. */
const LIB = `package Lib {
    metadata def Hazard;
    metadata def Brake :> Hazard;
}
`
const BRAKES = `package Brakes {
    private import Lib::*;
    part abs {
        @Brake;
    }
    part radio;
    view hazards {
        expose Brakes::*;
        filter @Hazard;
    }
}
`

test('J147 A view’s filter finds its names in another file of the workspace, through the file’s imports', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(LIB, 'lib.sysml')
  await editor.importSysml(BRAKES, 'brakes.sysml')
  await editor.drillDown('Brakes')
  await editor.goToView('hazards')
  // abs is marked Brake, which the library says is a Hazard.
  await expect(editor.element('abs')).toBeVisible()
  await expect(editor.element('radio')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

/** Our own: a view with two views inside it. */
const TABLES = `package Car {
    part engine;
    part wheel;
    view tables {
        expose Car::engine;
        view engines {
            expose Car::engine;
        }
        view wheels {
            expose Car::wheel;
        }
    }
}
`

test('J147 A view inside a view is a view of its own: a tab of the box, its own boxes; it goes on with the view around it gone', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(TABLES, 'tables.sysml')
  await editor.drillDown('Car')
  await expect(editor.views.filter({ hasText: /^(tables|engines|wheels)$/ })).toHaveCount(3)
  await editor.goToView('wheels')
  await expect(editor.element('wheel')).toBeVisible()
  await expect(editor.element('engine')).toHaveCount(0)
  await editor.backTo('Overview')
  expect(await text(await editor.exportAs('SysML v2'))).toBe(TABLES)

  // The view around them deleted: the two stay, written in the package.
  await editor.drillDown('Car')
  await editor.goToView('tables')
  await editor.deleteView('tables')
  await expect(editor.views.filter({ hasText: /^(engines|wheels)$/ })).toHaveCount(2)
  await editor.backTo('Overview')
  const written = await text(await editor.exportAs('SysML v2'))
  const end = written.indexOf('package DiagramLayouts')
  expect(end < 0 ? written : written.slice(0, end).trimEnd() + '\n').toBe(
    'package Car {\n    part engine;\n    part wheel;\n    view engines {\n        expose engine;\n    }\n    view wheels {\n        expose wheel;\n    }\n}\n',
  )
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J147 A view moved to another box in its form is a view of that box, and is moved in the text too', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(VEHICLE, 'vehicle.sysml')
  await editor.drillDown('Vehicle')
  await editor.goToView('allocationView')
  await editor.editSysmlView({ viewOf: 'Logical' })
  await page.keyboard.press('Escape')
  // A view of Logical now: its tab beside Logical's own, no longer beside Vehicle's.
  await expect(editor.views.filter({ hasText: /^allocationView$/ })).toHaveCount(1)
  await expect(page.getByTestId('view-scope')).toHaveText(/^Logical/)
  await editor.backTo('Overview')
  const written = await text(await editor.exportAs('SysML v2'))
  const end = written.indexOf('package DiagramLayouts')
  const view = '        view allocationView {\n            expose Logical::torqueGenerator;\n            expose Physical::engine;\n            render Views::asInterconnectionDiagram;\n        }\n'
  expect(end < 0 ? written : written.slice(0, end).trimEnd() + '\n').toBe(
    VEHICLE.replace('    view allocationView {\n        expose Logical::torqueGenerator;\n        expose Physical::engine;\n        render Views::asInterconnectionDiagram;\n    }\n', '').replace(
      '        part electricalGenerator : LogicalElement;\n',
      `        part electricalGenerator : LogicalElement;\n${view}`,
    ),
  )
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

/** Our own: a package of views that show the parts of another package, none of their own. */
const ELSEWHERE = `package Parts {
    part def Wheel;
    part def Seat;
}
package Views {
    view partsView {
        expose Parts::*;
    }
}
`

test('J147 A view that shows the boxes of another package draws no empty frame of its own package over them', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(ELSEWHERE, 'views.sysml')
  await editor.drillDown('Views')
  await editor.goToView('partsView')
  for (const name of ['Wheel', 'Seat']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.boundary).toHaveCount(0)

  // A line between the two is none of this view's, which holds neither: it says so.
  await editor.element('Wheel').getByTestId('connection-handle').dragTo(editor.element('Seat'))
  await expect(editor.errors).toHaveText(['Cards outside the frame are connected on a diagram they are on, not here.'])
  await expect(editor.relationships).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
