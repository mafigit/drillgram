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

// J146 SysML allocations and views: docs/journeys.md#j146-sysml-allocations-and-views
test('J146 SysML views open as views with the boxes they expose; a box added to one is exposed in the exported text', async ({ editor, page, consoleErrors }) => {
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

  // The allocation view: the two parts it exposes, and the allocation between them, «allocate» on a dashed line with an arrow at the physical side.
  await editor.goToView('allocationView')
  for (const name of ['torqueGenerator', 'engine']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.element('alternator')).toHaveCount(0)
  const allocations = editor.sysmlRelationship('AllocationUsage')
  await expect(allocations).toHaveCount(1)
  await expect(allocations).toHaveAttribute('aria-label', 'torqueGenerator to engine: «allocate» torqueAllocation')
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
