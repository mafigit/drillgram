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
 * Requirements of our own: two with ids and text, one nested in the other; a part that satisfies
 * the first, and a satisfy that ends at a part, which SysML's hints point out.
 */
const MODEL = `part def Vehicle;

part def Engine;

part vehicle : Vehicle;

part engine : Engine;

requirement <'R1'> massLimit {
    doc /* The vehicle shall weigh at most 2000 kg. */
    subject v : Vehicle;
    require constraint { v.mass <= 2000 }
    requirement <'R1.1'> fuelLimit {
        doc /* The fuel shall weigh at most 60 kg. */
    }
}

requirement <'R2'> power {
    doc /* The engine shall deliver 100 kW. */
}

satisfy massLimit by vehicle;

satisfy vehicle by engine;
`

const NOT_A_REQUIREMENT = "Satisfy 'engine' to 'vehicle' ends at Part 'vehicle', which is no requirement: SysML's satisfy ends at a requirement"

// J143 SysML requirements: docs/journeys.md#j143-sysml-requirements
test('J143 Requirements with ids and text come in with a satisfy and a nested one; the grid lists what satisfies each; a satisfy drawn is written', async ({ editor, page, consoleErrors }) => {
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
  expect(consoleErrors).toEqual([])
})
