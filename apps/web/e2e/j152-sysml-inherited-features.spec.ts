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
  await expect(editor.nameOf(sensing).first()).toHaveText('sensing : Sensing')
  await expect(editor.nameOf(editor.element('controller'))).toHaveText('^controller : Controller')
  await expect(editor.nameOf(editor.element('sensor'))).toHaveText('^sensor : Sensor')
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
  // The names of the inherited ports, outside their cards, stand in the sensing part's card too:
  // at full size, and far out, where a name grows to stay readable (J153) and wraps at its spaces
  // to keep to that room (J179), as the fit takes in the supply's lines, routed around the cards.
  const zoom = () => editor.zoom()
  expect(await zoom()).toBeLessThan(0.9)
  /** Whether all of the name beside a port, each line of it, stands in the sensing part's card. */
  const namedIn = async (port: string) => {
    // All at once: a step of the zoom paints another one in its place.
    const lines = await (await editor.portNameOf(editor.element(port))).evaluateAll((all) => all.map((line) => line.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x, y, width, height })))
    const room = await boxOf(sensing)
    return lines.length > 0 && lines.every((line) => line.x >= room.x - 1 && line.y >= room.y - 1 && line.x + line.width <= room.x + room.width + 1 && line.y + line.height <= room.y + room.height + 1)
  }
  for (const port of ['pwrIn', 'sensorIn', 'dataOut', 'pwr']) await expect.poll(() => namedIn(port), `${port} far out`).toBe(true)
  while ((await zoom()) < 1) await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
  for (const port of ['pwrIn', 'sensorIn', 'dataOut', 'pwr']) await expect.poll(() => namedIn(port), port).toBe(true)
  await editor.fitToScreen()

  // What the part has from its definition is changed there: its form here says where, and takes
  // no typing (J172).
  await editor.openEditForm('controller')
  const form = page.getByRole('form', { name: /^Edit / })
  await expect(form.getByRole('note')).toContainText('from its definition "Sensing"')
  await expect(form.getByRole('textbox', { name: 'Title' })).toBeDisabled()
  await form.getByRole('button', { name: 'Close' }).click()
  await expect(editor.nameOf(editor.element('controller'))).toHaveText('^controller : Controller')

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
  await expect(editor.nameOf(editor.element('controller'))).toHaveText('^controller : Controller')
  expect(await runsBetween(editor, toController, editor.element('pwrOut'), editor.element('pwrIn'))).toBe(true)
  expect(consoleErrors).toEqual([])
})

/**
 * A drone of our own whose flight controller has six ports and whose control part has a long
 * name: the controller in it, from its definition, is as tall as its ports need on its sides.
 */
const DRONE = `package Drones {
    port def Cmd;
    part def FlightController {
        port rcIn : ~Cmd;
        port motorOut : Cmd;
        port gimbalOut : Cmd;
        port telemetryOut : Cmd;
        port sensorIn : ~Cmd;
        port pwr : ~Cmd;
    }
    part def Imu {
        port dataOut : Cmd;
        part chip;
    }
    part def FlightControlAndSensing {
        part flightController : FlightController;
        part imu : Imu;
        connect imu.dataOut to flightController.sensorIn;
    }
    part def Radio {
        port c2Out : Cmd;
    }
    part def Drone {
        part flightControl : FlightControlAndSensing;
        part radio : Radio;
        connect radio.c2Out to flightControl.flightController.rcIn;
    }
}
`

/** A name for the control part whose letters are wider than most: more than its card is made wide for. */
const LOUD = 'MAIN COMMAND AND WARNING MODULE OF THE MAIN MAGNETOMETER ROOM'

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

test('J152 A part from a definition is as tall as its ports need; a container keeps its title and its badge clear of what it holds', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(DRONE, 'drones.sysml')
  await editor.drillDown('Drones')
  await editor.drillDown('Drone')
  const control = editor.element('flightControl')
  const controller = editor.element('flightController')
  await expect(editor.nameOf(controller)).toHaveText('^flightController : FlightController')

  // Its six ports stand on its left and right sides, below its name: none on its top or bottom.
  const card = await boxOf(controller)
  const title = (await editor.nameLook(controller)).box
  for (const port of ['rcIn', 'motorOut', 'gimbalOut', 'telemetryOut', 'sensorIn', 'pwr']) {
    const at = await boxOf(editor.element(port))
    const middle = { x: at.x + at.width / 2, y: at.y + at.height / 2 }
    const onSide = Math.abs(middle.x - card.x) <= 2 || Math.abs(middle.x - card.x - card.width) <= 2
    expect(onSide, `${port} on a side`).toBe(true)
    expect(middle.y > title.y + title.height && middle.y < card.y + card.height, `${port} below the name`).toBe(true)
  }

  // The control part's whole title stands above the cards it holds, none of them over it.
  const head = (await editor.nameLook(control)).box
  for (const name of ['flightController', 'imu']) expect(overlaps(head, await boxOf(editor.element(name))), `${name} over the title`).toBe(false)

  // Given a name in capitals, wider than its card was made for, the control part still says its title
  // on one line, cut short with "…", clear of what it holds; pointed at, the title says all of it.
  await editor.openEditForm('flightControl')
  const form = page.getByRole('form', { name: /^Edit / })
  await form.getByRole('textbox', { name: 'Title' }).fill(LOUD)
  await form.getByRole('button', { name: 'Save' }).click()
  const loud = editor.nameOf(editor.element(LOUD))
  await expect(loud).toHaveText(`${LOUD} : FlightControlAndSensing`)
  const cut = await editor.nameLook(editor.element(LOUD))
  expect(cut.lines, 'its lines').toHaveLength(1)
  expect(cut.box.height).toBeLessThanOrEqual(head.height + 0.5)
  for (const name of ['flightController', 'imu']) expect(overlaps(cut.box, await boxOf(editor.element(name))), `${name} over the title in capitals`).toBe(false)
  await loud.hover()
  await expect(loud).toHaveAttribute('title', `${LOUD} : FlightControlAndSensing`)

  // Far out, its "has parts" badge is clear of the badges of the cards it holds.
  const zoom = () => editor.zoom()
  while ((await zoom()) > 0.6) await page.getByRole('button', { name: 'Zoom out' }).click()
  const badge = editor.openButton(LOUD)
  await expect(await editor.hasParts(LOUD)).toBeVisible()
  const inner = editor.openButton('imu')
  await expect(await editor.hasParts('imu')).toBeVisible()
  expect(overlaps(await boxOf(badge), await boxOf(inner))).toBe(false)
  expect(consoleErrors).toEqual([])
})

/**
 * A small satellite of our own: a camera beside a bus that holds the computer and the power unit,
 * every connection between ports from the definitions, one between two parts.
 */
const SATELLITE = `package Satellites {
    port def Power;
    port def Telemetry;
    port def CameraControl;
    part def CameraPayload {
        port control : ~CameraControl;
        port videoOut : Telemetry;
        port pwr : ~Power;
    }
    part def Computer {
        port camCtl : CameraControl;
        port tmIn : ~Telemetry;
        port pwrIn : ~Power;
    }
    part def PowerUnit {
        port busOut : Power;
    }
    part def Bus {
        part obc : Computer;
        part eps : PowerUnit;
    }
    part def Satellite {
        part camera : CameraPayload;
        part bus : Bus;
        connect bus.obc.camCtl to camera.control;
        connect camera.videoOut to bus.obc.tmIn;
        connect bus.eps.busOut to camera.pwr;
        connect bus.eps.busOut to bus.obc.pwrIn;
        connect camera to bus.eps;
    }
}
`

test('J152 A connection to a port comes to it from outside its owner, around the cards', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(SATELLITE, 'satellites.sysml')
  await editor.drillDown('Satellites')
  await editor.drillDown('Satellite')
  await expect(editor.nameOf(editor.element('obc'))).toHaveText('^obc : Computer')

  // The cards a line may not cross: every part that holds no other, the ports' owners among them.
  const cards = await Promise.all(['camera', 'obc', 'eps'].map(async (name) => ({ name, box: await boxOf(editor.element(name)) })))
  const within = (point: { x: number; y: number }, box: Box) => point.x > box.x + 1 && point.x < box.x + box.width - 1 && point.y > box.y + 1 && point.y < box.y + box.height - 1
  const lines = [
    ['camCtl to control', 'camCtl', 'control'],
    ['videoOut to tmIn', 'videoOut', 'tmIn'],
    ['busOut to pwr', 'busOut', 'pwr'],
    ['busOut to pwrIn', 'busOut', 'pwrIn'],
    ['camera to eps', 'camera', 'eps'],
  ] as const
  for (const [name, from, to] of lines) {
    const line = editor.relationships.and(page.getByRole('button', { name, exact: true }))
    // It ends on the ports it names...
    await expect.poll(() => runsBetween(editor, line, editor.element(from), editor.element(to)), name).toBe(true)
    // ...and runs around the cards, its ports' owners too: it leaves a port on the side away from
    // its owner, never through the card the port stands on.
    const crossed = (await editor.pointsAlong(line)).flatMap((point) => cards.filter((card) => within(point, card.box)).map((card) => card.name))
    expect([...new Set(crossed)], `${name} crosses`).toEqual([])
  }
  expect(consoleErrors).toEqual([])
})
