import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Download } from '@playwright/test'
import { test, expect } from './fixtures.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

/**
 * A folder of our own, as a model of several files is kept: each file names what another one
 * says (the port def, the part def it specializes), one in a folder of its own, and a file that
 * is no SysML.
 */
const GARAGE: Record<string, string> = {
  'Vehicle.sysml': 'private import Ports::*;\npart def Vehicle {\n    attribute mass : Real;\n    port fuel : FuelPort;\n}\n',
  'cars/SportsCar.sysml': 'part def SportsCar :> Vehicle;\n',
  'ports/Ports.sysml': 'package Ports {\n    port def FuelPort;\n}\n',
  'README.md': '# Our garage\n\nThe vehicles of the garage.\n',
}

/** A folder whose second file does not read: line 2 has no type after its colon. */
const BROKEN: Record<string, string> = {
  'Car.sysml': 'part def Car;\n',
  'parts/Engine.sysml': 'part def Engine {\n    part piston : ;\n}\n',
}

/** The folder written out under the test's own output, as a user keeps one. */
async function folder(root: string, files: Record<string, string>): Promise<string> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), content)
  }
  return root
}

// J150 A folder of SysML v2 files imported: docs/journeys.md#j150-a-folder-of-sysml-v2-files-imported
test('J150 A folder of .sysml files comes in as one model, names found across its files; a broken file is named on the card', async ({ editor, page, consoleErrors }, testInfo) => {
  await editor.open()
  const garage = await folder(testInfo.outputPath('garage'), GARAGE)

  // The dialog says which files it will read: the .sysml files of the folder and its folders, in order.
  const chosen = await editor.chooseSysmlFolder(garage)
  await expect(chosen).toHaveText(['garage/Vehicle.sysml', 'garage/cars/SportsCar.sysml', 'garage/ports/Ports.sysml'])
  await editor.importChosen()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // One model: the port typed by the port def of another file, the specialization drawn to a part def of another file.
  for (const name of ['Vehicle', 'SportsCar', 'Ports']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML general view')
  await expect(editor.element('fuel').getByTestId('port-name')).toHaveText('fuel : FuelPort')
  await expect(editor.sysmlRelationship('Specialization').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'triangle')
  await expect(editor.element('README')).toHaveCount(0)

  // Exported unedited: the files one after the other, in the order the dialog listed them, byte for byte.
  expect(await text(await editor.exportAs('SysML v2'))).toBe(GARAGE['Vehicle.sysml']! + GARAGE['cars/SportsCar.sysml']! + GARAGE['ports/Ports.sysml']!)

  // One undo takes the whole folder back.
  await editor.undo()
  for (const name of ['Vehicle', 'SportsCar', 'Ports']) await expect(editor.element(name)).toHaveCount(0)

  // A folder with a file that does not read: the dialog says the file, its line and column, and
  // stays open (J153); nothing comes in.
  await editor.chooseSysmlFolder(await folder(testInfo.outputPath('broken'), BROKEN))
  await editor.importChosen()
  const problem = page.getByRole('dialog', { name: 'Import SysML v2' }).getByRole('alert')
  await expect(problem).toContainText('broken/parts/Engine.sysml, line 2, column 19')
  await expect(problem).toContainText('Nothing was imported: mend the file')
  await expect(editor.errors).toHaveCount(0)
  await expect(editor.element('Car')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J150 Several .sysml files picked at once come in as one model', async ({ editor, consoleErrors }) => {
  await editor.open()

  // Where no folder can be picked (a tablet), the files of the model are picked together.
  await editor.importSysmlFiles({ 'Vehicle.sysml': GARAGE['Vehicle.sysml']!, 'SportsCar.sysml': GARAGE['cars/SportsCar.sysml']!, 'Ports.sysml': GARAGE['ports/Ports.sysml']! })
  for (const name of ['Vehicle', 'SportsCar', 'Ports']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.sysmlRelationship('Specialization').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'triangle')
  expect(consoleErrors).toEqual([])
})
