import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

/** A robot of our own (J152's): a package of definitions, the robot's parts typed by them and connected through their ports. */
const ROBOT = `package Robots {
    port def PowerPort;
    port def DataPort;
    part def Sensor {
        port dataOut : DataPort;
        port pwr : ~PowerPort;
    }
    part def Controller {
        port sensorIn : ~DataPort;
        port pwrIn : ~PowerPort;
    }
    part def Sensing {
        part controller : Controller;
        part sensor : Sensor;
        connect sensor.dataOut to controller.sensorIn;
    }
    part def Supply {
        port pwrOut : PowerPort;
    }
    part def Robot {
        part sensing : Sensing;
        part supply : Supply;
        connect supply.pwrOut to sensing.controller.pwrIn;
        connect supply.pwrOut to sensing.sensor.pwr;
    }
}
`

/** The same robot typed with a slip on its third line: a part with no type after its colon. */
const SLIPPED = ROBOT.replace('    port def DataPort;', '    part dataPort : ;')

/** The size its text is drawn at on the screen, px: its own size at the canvas's zoom. */
const screenFont = (text: Locator) =>
  text.evaluate((element: HTMLElement) => parseFloat(getComputedStyle(element).fontSize) * (element.getBoundingClientRect().height / element.offsetHeight))

// J153 A SysML model reads as SysML: docs/journeys.md#j153-a-sysml-model-reads-as-sysml
test('J153 A slip in pasted SysML is mended in the dialog; the model comes in clear of the title row, its frames say their keywords', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // Pasted with a slip: the dialog stays open with the text in it, what is wrong at the field,
  // the cursor on the line it names; no card, nothing comes in.
  const field = await editor.openImport('SysML v2')
  const dialog = page.getByRole('dialog', { name: 'Import SysML v2' })
  await field.fill(SLIPPED)
  await editor.importChosen()
  const problem = dialog.getByRole('alert')
  await expect(problem).toContainText('Line 3, column 21')
  await expect(problem).toContainText('mend the text')
  await expect(field).toHaveValue(SLIPPED)
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(field).toBeFocused()
  expect(await field.evaluate((area: HTMLTextAreaElement) => area.value.slice(0, area.selectionStart).split('\n').length)).toBe(3)
  await expect(editor.errors).toHaveCount(0)
  await expect(editor.element('Robots')).toHaveCount(0)

  // Mended there, it comes in, and the package stands whole below the view's title row.
  await field.fill(ROBOT)
  await expect(problem).toHaveCount(0)
  await editor.importChosen()
  await expect(dialog).toHaveCount(0)
  const robots = editor.element('Robots')
  await expect(robots).toBeVisible()
  const title = (await editor.titleRow.boundingBox())!
  const card = (await robots.boundingBox())!
  const canvas = (await editor.canvas.boundingBox())!
  expect(card.y, 'the package below the title row').toBeGreaterThanOrEqual(title.y + title.height)
  expect(card.y + card.height, 'the package whole on the canvas').toBeLessThanOrEqual(canvas.y + canvas.height)

  // Opened, its frame says what it is in SysML's words, not "[Box]".
  await editor.drillDown('Robots')
  await expect(editor.boundaryName).toContainText('«package»')
  await expect(editor.boundaryName).not.toContainText('[Box]')

  // A definition with ports only has nothing inside to open: no "has parts" mark; one with parts has it.
  await expect(editor.element('Sensor').getByTestId('has-parts')).toHaveCount(0)
  await expect(editor.element('Robot').getByTestId('has-parts')).toHaveCount(1)
  // The key says what a definition's keyword is in words, nothing that reads as cut off.
  await expect(editor.keyPanel).not.toContainText('…')

  await editor.drillDown('Robot')
  await expect(editor.boundaryName).toContainText('«part def»')
  await expect(editor.boundaryName).not.toContainText('[Box]')

  // The caret of what a part has from its definition is in the key.
  await expect(editor.keyPanel).toContainText('^')
  // Port names are read on the screen as it opens: 10 px or more.
  await expect(editor.canvas.getByTestId('port-name')).not.toHaveCount(0)
  for (const name of await editor.canvas.getByTestId('port-name').all()) expect(await screenFont(name), (await name.textContent()) ?? '').toBeGreaterThanOrEqual(10)
  expect(consoleErrors).toEqual([])
})
