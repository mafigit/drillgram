import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { ENGINE, holdEngine } from './support/lateEngine.ts'

/** Two packages of our own: part defs with attributes, a port and a part inside, a specialization, and a calc def the general view does not draw. */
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
    calc def Drive;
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

// J141 SysML v2 text imported: docs/journeys.md#j141-sysml-v2-text-imported
test('J141 A .sysml file with two packages comes in arranged and nested as one change; a broken one says its line on a card', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // A broken file: its line and column at the field of the dialog, which stays open with the text
  // to mend (J153), and nothing comes in.
  await editor.importSysml(BROKEN, 'broken.sysml')
  const problem = page.getByRole('dialog', { name: 'Import SysML v2' }).getByRole('alert')
  await expect(problem).toContainText('Line 3, column 19')
  await expect(problem).toContainText('Nothing was imported')
  await expect(editor.errors).toHaveCount(0)
  await expect(editor.element('Vehicles')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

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
  await editor.expectEndMark(editor.sysmlRelationship('Specialization'), 'target', 'triangle')
  await expect(await editor.portNameOf(editor.element('fuel'))).toHaveText('fuel : FuelPort')
  await expect.poll(() => onBorder(editor.element('fuel'), editor.element('Vehicle'))).toBe(true)
  // What the general view does not draw is no box.
  await expect(editor.element('Drive')).toHaveCount(0)

  // Inside the part def: its part, in the frame of its owner.
  await editor.drillDown('Vehicle')
  await expect(editor.nameOf(editor.element('engine'))).toHaveText('engine : Engine')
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

/** A part def of our own with more rows and ports than a card holds at its first size, beside another with one port. */
const PORTED = `package Office {
    port def PowerPort;
    port def VideoPort;
    port def UsbPort;
    part def Laptop {
        attribute mass : Real;
        attribute screenSize : Real;
        attribute batteryLife : Real;
        attribute keyTravel : Real;
        port powerIn : ~PowerPort;
        port hdmiOut : VideoPort;
        port usbA : UsbPort;
        port usbC : UsbPort;
        port headset : UsbPort;
    }
    part def Desk {
        attribute height : Real;
        port powerOut : PowerPort;
    }
}
`

type Box = { x: number; y: number; width: number; height: number }
const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const boxOf = async (locator: Locator): Promise<Box> => (await locator.boundingBox())!

// On a slow line the layout engine's file comes after the page, and an import can be asked for before it.
test('J141 A file imported while the layout engine is still on its way waits for it and is laid out by it, and Arrange works after it', async ({ editor, page, consoleErrors }) => {
  const letGo = await holdEngine(page)
  await editor.open()
  const names = ['Vehicle', 'Car', 'Truck', 'SportsCar', 'Racer', 'Charger']
  const file = 'part def Vehicle;\npart def Car :> Vehicle;\npart def Truck :> Vehicle;\npart def SportsCar :> Car;\npart def Racer :> SportsCar;\npart def Charger;\n'
  await editor.importSysml(file)
  // The dialog says that it is at work, and nothing is there yet.
  await expect(page.getByRole('dialog', { name: 'Import SysML v2' }).getByRole('button', { name: /^Import model$/ })).toHaveAttribute('aria-busy', 'true')
  await expect(editor.element('Vehicle')).toHaveCount(0)
  letGo()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const name of names) await expect(editor.element(name)).toBeVisible()
  // No grid, whose first four stand in a row.
  const tops = await Promise.all(names.slice(0, 4).map(async (name) => Math.round((await editor.element(name).boundingBox())!.y)))
  expect.soft(new Set(tops).size).toBeGreaterThan(1)

  // An Arrange after it has the engine too, and finds the cards where the engine puts them.
  await editor.arrange()
  await expect(editor.changeNote).toHaveText('Already arranged: every card is in place')
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J141 A file comes in as a grid where the layout engine does not load', async ({ editor, page }) => {
  await page.route(ENGINE, (route) => route.abort())
  await editor.open()
  await editor.importSysml('part def Vehicle;\npart def Car :> Vehicle;\npart def Truck :> Vehicle;\n')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const name of ['Vehicle', 'Car', 'Truck']) await expect(editor.element(name)).toBeVisible()
  expect(await apart(editor, ['Vehicle', 'Car', 'Truck'])).toBe(true)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('J141 A header that names a box in vain is told, a line each; a name that may come from outside the file is not', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  // wheel has Vehicle's Engine by way of Power alone, whose header asks for it: SysML finds nothing by the name.
  await editor.importSysml(`part Vehicle {
    part Engine {
        part 'Front Wheel' :> Vehicle;
    }
}
part wheel :> $::wheel::Power {
    part Power :> Engine::'Front Wheel';
}
part rim :> Hubs::Hub, 'Front Wheel';
part trailer : Lib::Trailer {
    part axle :> 'Front Wheel';
}
`)
  expect(await editor.closeImportReport('SysML v2', 15_000)).toBe(
    "wheel::Power refers to Engine::'Front Wheel', which could not be found; the line was left out.\nrim refers to 'Front Wheel', which could not be found; the line was left out.",
  )
  // All the rest came in, and one Undo takes it back.
  await expect(editor.element('Vehicle')).toBeVisible()
  await expect(editor.element('wheel')).toBeVisible()
  await editor.undo()
  await expect(editor.element('wheel')).toHaveCount(0)

  // Where every name finds its box, nothing is said but what came.
  await editor.importSysml("part Vehicle {\n    part Engine;\n}\npart wheel :> Vehicle::Engine, Hubs::Hub;\n")
  await expect(editor.element('wheel')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J141 A part def\'s ports come in on its sides below its name, each name outside the card, the card as large as its rows', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(PORTED, 'office.sysml')
  await editor.drillDown('Office')
  const laptop = editor.element('Laptop')
  await expect(laptop.getByRole('list', { name: 'attributes' }).getByRole('listitem')).toHaveCount(4)

  const card = await boxOf(laptop)
  const title = await boxOf(editor.nameOf(laptop))
  const ports = ['powerIn', 'hdmiOut', 'usbA', 'usbC', 'headset']
  const names: Box[] = []
  for (const port of ports) {
    // On the left or the right side, below the name: the top and the bottom are the name's and the open button's.
    const square = await boxOf(editor.element(port))
    const middle = { x: square.x + square.width / 2, y: square.y + square.height / 2 }
    expect(Math.min(Math.abs(middle.x - card.x), Math.abs(middle.x - (card.x + card.width))), port).toBeLessThanOrEqual(2)
    expect(square.y, port).toBeGreaterThanOrEqual(title.y + title.height)
    expect(square.y + square.height, port).toBeLessThanOrEqual(card.y + card.height)
    // Its name outside the card, on the outer side, where it covers none of the card's text.
    const name = await boxOf(await editor.portNameOf(editor.element(port)))
    expect(overlap(name, card), port).toBe(false)
    names.push(name)
  }
  // The names stand clear of each other and of the other cards.
  for (const [at, name] of names.entries()) {
    for (const other of names.slice(at + 1)) expect(overlap(name, other)).toBe(false)
    for (const neighbour of ['Desk', 'PowerPort', 'VideoPort', 'UsbPort']) expect(overlap(name, await boxOf(editor.element(neighbour))), neighbour).toBe(false)
  }
  // Every row whole in the card, under neither the open button nor a port.
  const open = await boxOf(laptop.getByRole('button', { name: /^Open Laptop/ }))
  for (const row of await laptop.getByRole('list', { name: 'attributes' }).getByRole('listitem').all()) {
    const box = await boxOf(row)
    expect(box.y + box.height).toBeLessThanOrEqual(card.y + card.height)
    expect(overlap(box, open), await row.textContent() ?? '').toBe(false)
    for (const port of ports) expect(overlap(box, await boxOf(editor.element(port))), port).toBe(false)
  }
  expect(consoleErrors).toEqual([])
})

/** Our own: a hub alone in its package, its ports' names long, its rows many, a part inside it. */
const HUB = `package Hubs {
    part def Hub {
        attribute mass : Real;
        attribute width : Real;
        attribute depth : Real;
        attribute height : Real;
        attribute power : Real;
        attribute channels : Integer;
        port upstreamConnection;
        port downstreamConnection;
        part fan;
    }
}
`

test('J141 The frame of a package goes round the names of its cards\' ports; far out the badge of a box with parts lies on none of its rows', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(HUB, 'hubs.sysml')
  await editor.drillDown('Hubs')
  const hub = editor.element('Hub')
  const frame = await boxOf(editor.boundary)
  for (const port of ['upstreamConnection', 'downstreamConnection']) {
    const name = await boxOf(await editor.portNameOf(editor.element(port)))
    expect(name.x >= frame.x && name.x + name.width <= frame.x + frame.width && name.y >= frame.y && name.y + name.height <= frame.y + frame.height, port).toBe(true)
  }

  // Far out: the badge under the last row, as under a name that reaches down there.
  const zoom = () => editor.zoom()
  while ((await zoom()) > 0.6) await page.getByRole('button', { name: 'Zoom out' }).click()
  const badge = hub.getByRole('button', { name: /^Open Hub/ })
  await expect(await editor.hasParts('Hub')).toBeVisible()
  const rows = await hub.getByRole('list', { name: 'attributes' }).getByRole('listitem').all()
  expect(rows).toHaveLength(6)
  for (const row of rows) expect(overlap(await boxOf(row), await boxOf(badge)), await row.textContent() ?? '').toBe(false)
  expect(consoleErrors).toEqual([])
})
