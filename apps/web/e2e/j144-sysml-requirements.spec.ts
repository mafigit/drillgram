import { readFile } from 'node:fs/promises'
import type { Download } from '@playwright/test'
import { test, expect } from './fixtures.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

/** The lines of a text that differ from another's, as `-old` and `+new`. */
function changed(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  return [...a.filter((line) => !b.includes(line)).map((line) => `-${line}`), ...b.filter((line) => !a.includes(line)).map((line) => `+${line}`)]
}

/**
 * Requirements of our own: two with ids and text, one nested in the other, one with a stakeholder
 * and two concerns it frames, one by name, one of its own with a body; a part that satisfies the first, and a satisfy that ends at a part, which
 * SysML's hints point out.
 */
const MODEL = `part def Vehicle;

part def Engine;

part vehicle : Vehicle;

part engine : Engine;

requirement <'R1'> massLimit {
    doc /* The vehicle shall weigh at most 2000 kg. */
    subject v : Vehicle;
    require constraint { v.mass <= 2000 }
    require power;
    requirement <'R1.1'> fuelLimit {
        doc /* The fuel shall weigh at most 60 kg. */
    }
}

requirement <'R2'> power {
    doc /* The engine shall deliver 100 kW. */
    stakeholder owner : Owner;
    frame economy;
    frame concern noise {
        doc /* Quiet. */
    }
}

satisfy massLimit by vehicle;

satisfy vehicle by engine;
`

const NOT_A_REQUIREMENT = "Satisfy 'engine' to 'vehicle' ends at Part 'vehicle', which is no requirement: SysML's satisfy ends at a requirement"

// J144 SysML requirements: docs/journeys.md#j144-sysml-requirements
test('J144 Requirements with ids and text come in with a satisfy and a nested one; the grid lists what satisfies each; a satisfy drawn is written', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(MODEL, 'requirements.sysml')

  // Each requirement a card with its keyword, its id before its name and its compartments.
  const massLimit = editor.element('massLimit')
  await expect(massLimit.getByTestId('sysml-keyword')).toHaveText('«requirement»')
  await expect(massLimit.getByTestId('sysml-title')).toHaveText('<R1> massLimit')
  await expect(massLimit.getByRole('list', { name: 'doc' }).getByRole('listitem')).toHaveText(['The vehicle shall weigh at most 2000 kg.'])
  await expect(massLimit.getByRole('list', { name: 'subject' }).getByRole('listitem')).toHaveText(['v : Vehicle'])
  await expect(massLimit.getByRole('list', { name: 'require constraints' }).getByRole('listitem')).toHaveText(['{ v.mass <= 2000 }'])
  await expect(editor.element('power').getByTestId('sysml-title')).toHaveText('<R2> power')
  // Its stakeholder and the concern it frames: rows of their compartments, not kept text.
  await expect(editor.element('power').getByRole('list', { name: 'stakeholders' }).getByRole('listitem')).toHaveText(['owner : Owner'])
  // A frame that says more (its own concern, with a body) is a row too: what follows `frame`, its body as { … }.
  await expect(editor.element('power').getByRole('list', { name: 'frames' }).getByRole('listitem')).toHaveText(['economy', 'concern noise { … }'])

  // A require that names a requirement (SysML 7/10): a dashed line with «require» to it, no kept text.
  await expect(editor.line('massLimit to power: «require»')).toBeVisible()
  await expect(editor.sysmlRelationship('Require').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'arrow')
  // The satisfy from vehicle: dashed, an open arrow at the requirement, «satisfy» on it.
  const satisfy = editor.line('vehicle to massLimit: «satisfy»')
  await expect(satisfy).toBeVisible()
  await expect(editor.sysmlRelationship('Satisfy')).toHaveCount(2)
  await expect(editor.sysmlRelationship('Satisfy').first().getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'arrow')

  // The satisfy that ends at a part is kept, and a hint says what is wrong with it.
  await expect(editor.line('engine to vehicle: «satisfy»')).toBeVisible()
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await editor.openHints()
  await expect(editor.hints).toHaveText([NOT_A_REQUIREMENT])
  await editor.hintCount.click()

  // The nested requirement is a box in its owner.
  await editor.drillDown('massLimit')
  await expect(editor.element('fuelLimit').getByTestId('sysml-title')).toHaveText('<R1.1> fuelLimit')
  await expect(editor.element('fuelLimit').getByRole('list', { name: 'doc' }).getByRole('listitem')).toHaveText(['The fuel shall weigh at most 60 kg.'])
  await editor.backTo('Overview')

  // The grid of requirements: id, name, text, what satisfies and what verifies each.
  await editor.modelView('Requirements')
  const grid = page.getByRole('dialog', { name: 'Requirements' })
  const rows = grid.getByRole('table', { name: 'Requirements' }).getByRole('row')
  await expect(rows.first().getByRole('columnheader')).toHaveText(['Id', 'Name', 'Text', 'Satisfied by', 'Verified by'])
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(1).getByRole('cell')).toHaveText(['R1', 'massLimit', 'The vehicle shall weigh at most 2000 kg.', 'vehicle', ''])
  await expect(rows.nth(2).getByRole('cell')).toHaveText(['R1.1', 'fuelLimit', 'The fuel shall weigh at most 60 kg.', '', ''])
  await expect(rows.nth(3).getByRole('cell')).toHaveText(['R2', 'power', 'The engine shall deliver 100 kW.', '', ''])
  await page.keyboard.press('Escape')
  await expect(grid).toBeHidden()

  // A satisfy drawn from engine to power: the grid says it, and the export writes it.
  const original = await text(await editor.exportAs('SysML v2'))
  expect(original).toBe(MODEL)
  await editor.connectSysml('engine', 'power', 'Satisfy')
  await expect(editor.line('engine to power: «satisfy»')).toBeVisible()
  await editor.modelView('Requirements')
  await expect(rows.nth(3).getByRole('cell')).toHaveText(['R2', 'power', 'The engine shall deliver 100 kW.', 'engine', ''])
  await page.keyboard.press('Escape')
  await expect(grid).toBeHidden()

  const exported = await text(await editor.exportAs('SysML v2'))
  expect(changed(original, exported)).toEqual(['+satisfy power by engine;'])

  // A stakeholder added in the form: written after the one there, the frame where it stood.
  await editor.openEditForm('power')
  const form = page.getByRole('form', { name: /^Edit / })
  const stakeholders = form.getByRole('group', { name: 'stakeholders', exact: true }).getByRole('textbox', { name: 'Stakeholder', exact: true })
  await expect(stakeholders.nth(0)).toHaveValue('owner : Owner')
  await stakeholders.nth(0).press('Enter')
  await stakeholders.nth(1).fill('neighbour : Person')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(editor.element('power').getByRole('list', { name: 'stakeholders' }).getByRole('listitem')).toHaveText(['owner : Owner', 'neighbour : Person'])
  const stakes = await text(await editor.exportAs('SysML v2'))
  expect(stakes).toContain("requirement <'R2'> power {\n    doc /* The engine shall deliver 100 kW. */\n    stakeholder owner : Owner;\n    stakeholder neighbour : Person;\n    frame economy;\n    frame concern noise {\n        doc /* Quiet. */\n    }\n}\n")

  // A constraint whose expression has two lines, added at the top: its second line indented from where it is written.
  const light = await editor.addSysml('Constraint def', 'Light')
  await editor.openEditForm('Light')
  await page.getByRole('form', { name: /^Edit / }).getByRole('textbox', { name: 'Expression', exact: true }).fill('mass <= 2000 and\n    mass > 0')
  await page.getByRole('form', { name: /^Edit / }).getByRole('button', { name: 'Save' }).click()
  await expect(light.getByRole('list', { name: 'expression' }).getByRole('listitem')).toContainText('mass > 0')
  const expressed = await text(await editor.exportAs('SysML v2'))
  expect(expressed).toContain('\nconstraint def Light {\n    mass <= 2000 and\n        mass > 0\n}\n')
  expect(consoleErrors).toEqual([])
})

/** A concern def, a viewpoint def that frames it, with their stakeholders (#103): requirements too, so boxes with rows. */
const VIEWPOINTS = `concern def Modularity {
    stakeholder se : 'Systems Engineer';
}

viewpoint def StructureViewpoint {
    stakeholder se : 'Systems Engineer';
    frame modularity;
}

concern modularity : Modularity;
`

test('J144 A concern def and a viewpoint come in as boxes with their stakeholders and frames as rows, edited in the form', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(VIEWPOINTS, 'viewpoints.sysml')

  // Each a card with its keyword; its stakeholders and the concerns it frames are rows, not kept text.
  const viewpoint = editor.element('StructureViewpoint')
  await expect(viewpoint.getByTestId('sysml-keyword')).toHaveText('«viewpoint def»')
  await expect(viewpoint.getByRole('list', { name: 'stakeholders' }).getByRole('listitem')).toHaveText(["se : 'Systems Engineer'"])
  await expect(viewpoint.getByRole('list', { name: 'frames' }).getByRole('listitem')).toHaveText(['modularity'])
  await expect(editor.element('Modularity').getByTestId('sysml-keyword')).toHaveText('«concern def»')
  await expect(editor.element('Modularity').getByRole('list', { name: 'stakeholders' }).getByRole('listitem')).toHaveText(["se : 'Systems Engineer'"])
  await expect(editor.element('modularity').getByTestId('sysml-keyword')).toHaveText('«concern»')
  expect(await text(await editor.exportAs('SysML v2'))).toBe(VIEWPOINTS)

  // A frame added in the form: written after the one there.
  await editor.openEditForm('StructureViewpoint')
  const form = page.getByRole('form', { name: /^Edit / })
  const frames = form.getByRole('group', { name: 'frames', exact: true }).getByRole('textbox', { name: 'Frame', exact: true })
  await expect(frames.nth(0)).toHaveValue('modularity')
  await frames.nth(0).press('Enter')
  await frames.nth(1).fill('cost')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(viewpoint.getByRole('list', { name: 'frames' }).getByRole('listitem')).toHaveText(['modularity', 'cost'])
  expect(changed(VIEWPOINTS, await text(await editor.exportAs('SysML v2')))).toEqual(['+    frame cost;'])
  expect(consoleErrors).toEqual([])
})

/** A requirement that requires another with a multiplicity, assumes one by name and a constraint with metadata (#103). */
const ASSUMES = `requirement def Swappable {
    require modular [0..*];
    assume cheap;
    assume #goal constraint quiet;
}

requirement modular;

requirement cheap;

metadata def goal;
`

test('J144 A require with a multiplicity and an assume that names a requirement are lines; an assume with metadata a row', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(ASSUMES, 'assumes.sysml')

  // Dashed lines with their keyword, the require's multiplicity after it.
  await expect(editor.line('Swappable to modular: «require» [0..*]')).toBeVisible()
  await expect(editor.line('Swappable to cheap: «assume»')).toBeVisible()
  await expect(editor.sysmlRelationship('Assume').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'arrow')
  // The assume with metadata is a row of its compartment, as written after its keyword.
  await expect(editor.element('Swappable').getByRole('list', { name: 'assume constraints' }).getByRole('listitem')).toHaveText(['#goal constraint quiet'])
  expect(await text(await editor.exportAs('SysML v2'))).toBe(ASSUMES)
  expect(consoleErrors).toEqual([])
})
