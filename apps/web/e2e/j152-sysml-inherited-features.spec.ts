import { readFile } from 'node:fs/promises'
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

/**
 * A robot of our own, kept as a model kept in files keeps it: each part typed by a part def that
 * says its parts and ports, the robot's connections reaching into its parts' types
 * (`sensing.controller.pwrIn`), the sensing's own connection inside its def.
 */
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

type Box = { x: number; y: number; width: number; height: number }
const boxOf = async (locator: Locator): Promise<Box> => (await locator.boundingBox())!

/** Whether one card lies inside another on the screen, give or take a pixel; a port by its middle, as it stands on its owner's border. */
async function liesIn(inner: Locator, outer: Locator, port = false): Promise<boolean> {
  const [a, b] = [await boxOf(inner), await boxOf(outer)]
  if (port) {
    const [x, y] = [a.x + a.width / 2, a.y + a.height / 2]
    return x >= b.x - 1 && x <= b.x + b.width + 1 && y >= b.y - 1 && y <= b.y + b.height + 1
  }
  return a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1
}

/** Whether a line runs from one card to the other: its first point on the first, its last on the second, give or take 3 px. */
async function runsBetween(editor: DiagramEditor, line: Locator, from: Locator, to: Locator): Promise<boolean> {
  const points = await editor.pointsAlong(line)
  const on = async (card: Locator, point: { x: number; y: number }) => {
    const box = await boxOf(card)
    return point.x >= box.x - 3 && point.x <= box.x + box.width + 3 && point.y >= box.y - 3 && point.y <= box.y + box.height + 3
  }
  return (await on(from, points[0]!)) && (await on(to, points.at(-1)!))
}

// J152 A part usage shows what its definition says: docs/journeys.md#j152-a-part-usage-shows-what-its-definition-says
test('J152 A part shows the parts and ports of its definition, its connections end on them; the text comes back as it came in', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(ROBOT, 'robots.sysml')
  await editor.drillDown('Robots')
  await editor.drillDown('Robot')

  // The robot's parts are connected: its view is an interconnection view.
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML interconnection view')

  // The sensing part holds the controller and the sensor its definition says, each with its ports,
  // marked as inherited (^); the supply its port.
  const sensing = editor.element('sensing')
  await expect(sensing.getByTestId('sysml-title').first()).toHaveText('sensing : Sensing')
  await expect(editor.element('controller').getByTestId('sysml-title')).toHaveText('^controller : Controller')
  await expect(editor.element('sensor').getByTestId('sysml-title')).toHaveText('^sensor : Sensor')
  for (const name of ['controller', 'sensor']) expect(await liesIn(editor.element(name), sensing), name).toBe(true)
  for (const [port, owner] of [['pwrIn', 'controller'], ['sensorIn', 'controller'], ['dataOut', 'sensor'], ['pwr', 'sensor'], ['pwrOut', 'supply']] as const) {
    await expect(editor.element(port), port).toBeVisible()
    expect(await liesIn(editor.element(port), editor.element(owner), true), `${port} on ${owner}`).toBe(true)
  }

  // The robot's connections end on the ports their chains name, deep in the sensing part; the
  // sensing's own connection, inherited, runs inside it.
  const toController = editor.relationships.and(page.getByRole('button', { name: 'pwrOut to pwrIn', exact: true }))
  expect(await runsBetween(editor, toController, editor.element('pwrOut'), editor.element('pwrIn'))).toBe(true)
  const toSensor = editor.relationships.and(page.getByRole('button', { name: 'pwrOut to pwr', exact: true }))
  expect(await runsBetween(editor, toSensor, editor.element('pwrOut'), editor.element('pwr'))).toBe(true)
  const inside = editor.relationships.and(page.getByRole('button', { name: 'dataOut to sensorIn', exact: true }))
  expect(await runsBetween(editor, inside, editor.element('dataOut'), editor.element('sensorIn'))).toBe(true)
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  // The names of the inherited ports, outside their cards, stand in the sensing part's card too.
  for (const port of ['pwrIn', 'sensorIn', 'dataOut', 'pwr']) expect(await liesIn(editor.element(port).getByTestId('port-name'), sensing), port).toBe(true)

  // What the part has from its definition is changed there: an edit of it here is refused, saying where.
  await editor.openEditForm('controller')
  const form = page.getByRole('form', { name: /^Edit / })
  await form.getByRole('textbox', { name: 'Title' }).fill('ctl')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(editor.errors.last()).toContainText('from its definition "Sensing"')
  await expect(editor.element('controller').getByTestId('sysml-title')).toHaveText('^controller : Controller')

  // Exported unedited: the text as it came in, nothing of what the parts inherit written into it.
  await editor.backTo('Overview')
  expect(await readFile(await (await editor.exportAs('SysML v2')).path(), 'utf8')).toBe(ROBOT)

  // A port added to the Controller def, inside it from the SysML library: the controller in the
  // sensing part has it too.
  await editor.drillDown('Robots')
  await editor.drillDown('Controller')
  await editor.addSysml('Port', 'debug', { type: 'DataPort' })
  await editor.backTo('Robots')
  await editor.drillDown('Robot')
  await expect(editor.element('debug')).toBeVisible()
  expect(await liesIn(editor.element('debug'), editor.element('controller'), true)).toBe(true)

  // One undo takes it back, everywhere, and shows the def it was added to; a reload keeps the rest.
  await editor.undo()
  await expect(editor.element('debug')).toHaveCount(0)
  await page.reload()
  await editor.backTo('Robots')
  await editor.drillDown('Robot')
  await expect(editor.element('debug')).toHaveCount(0)
  await expect(editor.element('controller').getByTestId('sysml-title')).toHaveText('^controller : Controller')
  expect(await runsBetween(editor, toController, editor.element('pwrOut'), editor.element('pwrIn'))).toBe(true)
  expect(consoleErrors).toEqual([])
})
