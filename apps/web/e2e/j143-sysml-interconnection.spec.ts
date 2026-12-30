import { readFile } from 'node:fs/promises'
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

/**
 * A vehicle of our own: a tank, a powertrain with an engine and a transmission inside it, and
 * wheels; their ports connected across two levels of nesting (`powertrain.transmission.output`),
 * fuel flowing from the tank to the engine; an interface typed by an interface def, and the
 * powertrain's port bound to the engine's port it delegates to.
 */
const VEHICLE = `package VehicleModel {
    item def Fuel;
    port def FuelPort {
        out item fuel : Fuel;
    }
    port def TorquePort;
    interface def FuelLine {
        end port supply : FuelPort;
        end port demand : ~FuelPort;
    }
    part def Vehicle {
        part tank {
            out port fuelOut : FuelPort;
        }
        part powertrain {
            in port fuelIn : ~FuelPort;
            part engine {
                in port inlet : ~FuelPort;
                out port shaft : TorquePort;
            }
            part transmission {
                in port input : ~TorquePort;
                out port output : TorquePort;
            }
            bind fuelIn = engine.inlet;
            connect engine.shaft to transmission.input;
        }
        part wheels[4] {
            in port hub : ~TorquePort;
        }
        interface : FuelLine connect tank.fuelOut to powertrain.fuelIn;
        connect powertrain.transmission.output to wheels.hub;
        flow of Fuel from tank.fuelOut to powertrain.engine.inlet;
    }
}
`

/** Whether a line runs from one card to the other: its first point on the first, its last on the second, give or take 3 px. */
async function runsBetween(editor: DiagramEditor, line: Locator, from: Locator, to: Locator): Promise<boolean> {
  const points = await editor.pointsAlong(line)
  const [first, last] = [points[0]!, points.at(-1)!]
  const on = async (card: Locator, point: { x: number; y: number }) => {
    const box = (await card.boundingBox())!
    return point.x >= box.x - 3 && point.x <= box.x + box.width + 3 && point.y >= box.y - 3 && point.y <= box.y + box.height + 3
  }
  return (await on(from, first)) && (await on(to, last))
}

/** The hint about an end that is no feature of its context (SysML 4/10), for each end of a connection drawn between two definitions. */
const NO_FEATURE = (end: 'starts' | 'ends', at: string) =>
  `Connection 'Vehicle' to 'FuelLine' ${end} at ${at}, which is no feature of its context: ${at} is no usage; SysML connects the features of one context, reached through usages`

// J143 A SysML interconnection view: docs/journeys.md#j143-a-sysml-interconnection-view
test('J143 A vehicle imported onto an interconnection view: its ports connected across two levels, its fuel flowing, its chains written as they came in', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('SysML interconnection view')
  await editor.importSysml(VEHICLE, 'vehicle.sysml')
  await expect(editor.element('VehicleModel')).toBeVisible()
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML interconnection view')

  // The package: the interface def a definition, its ends ports on its border.
  await editor.drillDown('VehicleModel')
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML interconnection view')
  await expect(editor.element('FuelLine').getByTestId('sysml-keyword')).toHaveText('«interface def»')
  await expect(await editor.portNameOf(editor.element('demand'))).toHaveText('demand : ~FuelPort')

  // Inside Vehicle: its parts, their ports on their borders with the arrows of their directions,
  // the interface between the right ports. What runs on into the powertrain comes to its card.
  await editor.drillDown('Vehicle')
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML interconnection view')
  for (const name of ['tank', 'powertrain', 'wheels']) await expect(editor.element(name)).toBeVisible()
  await editor.expectPortDirection(editor.element('fuelOut'), 'out', editor.element('tank'))
  await editor.expectPortDirection(editor.element('fuelIn'), 'in', editor.element('powertrain'))
  await expect(await editor.portNameOf(editor.element('fuelIn'))).toHaveText('fuelIn : ~FuelPort')
  const iface = editor.sysmlRelationship('InterfaceUsage')
  await expect(iface).toHaveAccessibleName('fuelOut to fuelIn: «interface» : FuelLine')
  expect(await runsBetween(editor, iface, editor.element('fuelOut'), editor.element('fuelIn'))).toBe(true)
  await expect(editor.relationships.and(page.locator('[data-lifted]'))).toHaveCount(3)
  await expect(editor.keyEntry('Interface: «interface» between ports')).toBeVisible()
  await expect(editor.keyEntry('Port direction: the arrow in its square, into its owner or out of it')).toBeVisible()

  // Inside the powertrain: its port on the frame bound to the engine's inlet, the engine's shaft
  // connected to the transmission; and, two levels down from Vehicle, the transmission's output
  // connected to the wheels' hub and the fuel flowing in from the tank, around the frame.
  await editor.drillDown('powertrain')
  const binding = editor.sysmlRelationship('BindingConnectorAsUsage')
  await expect(binding).toHaveAccessibleName('fuelIn to inlet: =')
  expect(await runsBetween(editor, binding, editor.element('fuelIn'), editor.element('inlet'))).toBe(true)
  const shaft = editor.relationships.and(page.getByRole('button', { name: 'shaft to input', exact: true }))
  expect(await runsBetween(editor, shaft, editor.element('shaft'), editor.element('input'))).toBe(true)
  const torque = editor.relationships.and(page.getByRole('button', { name: 'output to hub', exact: true }))
  await expect(torque).toHaveAttribute('data-sysml', 'ConnectionUsage')
  expect(await runsBetween(editor, torque, editor.element('output'), editor.element('hub'))).toBe(true)
  const flow = editor.sysmlRelationship('FlowUsage')
  await expect(flow).toHaveAccessibleName('fuelOut to inlet: of Fuel')
  await editor.expectEndMark(flow, 'target', 'filled-arrow')
  expect(await runsBetween(editor, flow, editor.element('fuelOut'), editor.element('inlet'))).toBe(true)
  await expect(editor.keyEntry('Flow: of Item, the arrow the way it flows')).toBeVisible()
  await expect(editor.keyEntry('Binding: = , both ends the same')).toBeVisible()

  // Exported unedited: the chains as they came in, the text byte for byte.
  await editor.backTo('Overview')
  const exported = await editor.exportAs('SysML v2')
  expect(await readFile(await exported.path(), 'utf8')).toBe(VEHICLE)

  // A connection drawn between two definitions: a hint on each end, nothing refused; undone, none.
  await editor.drillDown('VehicleModel')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await editor.connectSysml('Vehicle', 'FuelLine', 'Connection')
  await expect(editor.sysmlRelationship('ConnectionUsage')).toHaveAccessibleName('Vehicle to FuelLine')
  await expect(editor.hintCount).toHaveAccessibleName('2 hints')
  if ((await editor.hintsPanel.count()) === 0) await editor.openHints()
  await expect(editor.hints).toHaveText([NO_FEATURE('starts', "Part def 'Vehicle'"), NO_FEATURE('ends', "Interface def 'FuelLine'")])
  await editor.undo()
  await expect(editor.sysmlRelationship('ConnectionUsage')).toHaveCount(0)
  await expect(editor.hintCount).toHaveAccessibleName('No hints')

  // The flow's item and the chain of its end edited in its form, as an agent can: the line says
  // them at once, and the export writes the flow anew with them, the chain going on into the port's
  // type (`inlet.fuel`, the item of FuelPort).
  await editor.drillDown('Vehicle')
  await editor.drillDown('powertrain')
  // An item the model does not have: a hint on the line, nothing refused; undone, none.
  // Its label lies under the inlet's port here: the line is opened from the keyboard (J37).
  await editor.line('fuelOut to inlet: of Fuel').focus()
  await page.keyboard.press('Enter')
  await editor.openLineStyle()
  await page.getByRole('textbox', { name: 'Item', exact: true }).fill('Water')
  await page.getByRole('textbox', { name: 'Item', exact: true }).press('Enter')
  await expect(editor.sysmlRelationship('FlowUsage')).toHaveAccessibleName('fuelOut to inlet: of Water')
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  if ((await editor.hintsPanel.count()) === 0) await editor.openHints()
  await expect(editor.hints).toHaveText(["Flow 'fuelOut' to 'inlet' carries 'Water', which is not found: nothing in the workspace has that name"])
  await editor.undo()
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await editor.line('fuelOut to inlet: of Fuel').focus()
  await page.keyboard.press('Enter')
  await editor.openLineStyle()
  await expect(page.getByRole('textbox', { name: 'Item', exact: true })).toHaveValue('Fuel')
  await expect(page.getByRole('textbox', { name: 'Source chain', exact: true })).toHaveValue('tank.fuelOut')
  await expect(page.getByRole('textbox', { name: 'Target chain', exact: true })).toHaveValue('powertrain.engine.inlet')
  await page.getByRole('textbox', { name: 'Item', exact: true }).fill('fuel : Fuel')
  await page.getByRole('textbox', { name: 'Target chain', exact: true }).fill('powertrain.engine.inlet.fuel')
  await page.getByRole('textbox', { name: 'Target chain', exact: true }).press('Enter')
  await expect(editor.sysmlRelationship('FlowUsage')).toHaveAccessibleName('fuelOut to inlet: of fuel : Fuel')
  await editor.backTo('Overview')
  const edited = await readFile(await (await editor.exportAs('SysML v2')).path(), 'utf8')
  expect(edited).not.toContain('flow of Fuel from')
  expect(edited).toContain('        flow of fuel : Fuel from tank.fuelOut to powertrain.engine.inlet.fuel;\n')
  expect(consoleErrors).toEqual([])
})

/**
 * A rig of our own (SysML 4/10's gaps): a tank, an engine and a cooler joined by one connection of
 * three ends, drawn as a diamond with a line to each end; fuel flowing along a connection from the
 * tank to the engine, a message going back.
 */
const RIG = `package Plant {
    part def Rig {
        part tank {
            out port fuelOut;
        }
        part engine {
            in port fuelIn;
        }
        part cooler {
            port coolant;
        }
        connection circuit : Circuit connect (tank.fuelOut, engine.fuelIn, cooler.coolant);
        connection feed connect tank.fuelOut to engine.fuelIn {
            flow of Fuel from source.self to target.self;
            message of Ping from target to source;
        }
    }
}
`

test('J143 A connection of three ends is a diamond with a line to each end; a flow and a message on a connection; exported, as it came in; an end taken off, written anew; the flows edited in the line\'s form', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('SysML interconnection view')
  await editor.importSysml(RIG, 'rig.sysml')
  await editor.drillDown('Plant')
  await editor.drillDown('Rig')

  // The n-ary connection: its junction a diamond, its name and type beside it, a line to each end.
  const circuit = editor.element('circuit')
  await editor.expectNode(circuit, 'ConnectionUsage')
  await expect(editor.junctionNameOf(circuit)).toHaveText('circuit : Circuit')
  await expect(editor.sysmlRelationship('EndFeatureMembership')).toHaveCount(3)
  for (const end of ['fuelOut', 'fuelIn', 'coolant']) {
    const line = editor.line(`circuit to ${end}`)
    await expect(line).toHaveAttribute('data-sysml', 'EndFeatureMembership')
    expect(await runsBetween(editor, line, circuit, editor.element(end))).toBe(true)
  }
  await expect(editor.keyEntry('N-ary connection: a diamond, a line to each of its ends')).toBeVisible()
  // Nothing inside it to open.
  await expect(circuit.getByRole('button', { name: 'Open circuit' })).toHaveCount(0)

  // The flow and the message the connection carries: said on its line, a small arrow each the way it runs.
  const feed = editor.line('fuelOut to fuelIn: feed; flow of Fuel; message of Ping')
  await expect(feed).toHaveAttribute('data-sysml', 'ConnectionUsage')
  await expect.poll(() => editor.flowsAlong(feed)).toEqual(['forward', 'back'])
  await expect(editor.keyEntry('Flow on a connection: its item on the line, a small arrow the way it flows')).toBeVisible()

  // Exported unedited: as it came in, byte for byte.
  await editor.backTo('Overview')
  expect(await readFile(await (await editor.exportAs('SysML v2')).path(), 'utf8')).toBe(RIG)

  // The cooler's end taken off: the connection written anew in its place, with the two ends left.
  await editor.drillDown('Plant')
  await editor.drillDown('Rig')
  await editor.line('circuit to coolant').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Delete relationship' }).click()
  await expect(editor.sysmlRelationship('EndFeatureMembership')).toHaveCount(2)

  // The flows the connection carries edited in its form: the fuel's item, the message taken off, a
  // flow of oil added. The line says them at once; the export writes only what changed, in its place.
  await feed.focus()
  await page.keyboard.press('Enter')
  await editor.openLineStyle()
  await expect(page.getByRole('combobox', { name: 'Flow 1 kind' })).toHaveValue('flow')
  await expect(page.getByRole('textbox', { name: 'Flow 1 item' })).toHaveValue('Fuel')
  await expect(page.getByRole('combobox', { name: 'Flow 2 kind' })).toHaveValue('message')
  await expect(page.getByRole('combobox', { name: 'Flow 2 runs' })).toHaveValue('back')
  await page.getByRole('textbox', { name: 'Flow 1 item' }).fill('Diesel')
  await page.getByRole('button', { name: 'Remove flow 2' }).click()
  await page.getByRole('button', { name: 'Add flow' }).click()
  await expect(page.getByRole('textbox', { name: 'Flow 2 item' })).toBeFocused()
  await page.keyboard.type('Oil')
  await page.keyboard.press('Enter')
  const fed = editor.line('fuelOut to fuelIn: feed; flow of Diesel; flow of Oil')
  await expect.poll(() => editor.flowsAlong(fed)).toHaveLength(2)

  await editor.backTo('Overview')
  const edited = await readFile(await (await editor.exportAs('SysML v2')).path(), 'utf8')
  expect(edited).toContain('        connection circuit : Circuit connect (tank.fuelOut, engine.fuelIn);\n')
  expect(edited).toContain(`        connection feed connect tank.fuelOut to engine.fuelIn {
            flow of Diesel from source.self to target.self;
            flow of Oil from source.self to target.self;
        }
`)
  expect(consoleErrors).toEqual([])
})

/**
 * The rig again, its connection of three ends named and counted: fuel carried from the tank's end,
 * "supply", to the engine's, "demand", in its body.
 */
const NAMED_RIG = `package Plant {
    item def Fuel;
    part def Rig {
        part tank {
            out port fuelOut;
        }
        part engine {
            in port fuelIn;
        }
        part cooler {
            port coolant;
        }
        connection circuit[1] connect ([1] supply ::> tank.fuelOut, demand ::> engine.fuelIn, cooler.coolant) {
            flow of Fuel from supply.self to demand.self;
        }
    }
}
`

test('J143 A connection of three named ends carries fuel between two of them: drawn on their lines, exported as it came in, its form saved unchanged too, an end\'s multiplicity edited', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('SysML interconnection view')
  await editor.importSysml(NAMED_RIG, 'rig.sysml')
  await editor.drillDown('Plant')
  await editor.drillDown('Rig')

  // The diamond says its name, multiplicity and the flow; each end's line its multiplicity and name.
  const circuit = editor.element('circuit')
  await expect(editor.junctionNameOf(circuit)).toHaveText('circuit[1]; flow of Fuel')
  const supply = editor.line('circuit to fuelOut: [1] supply')
  const demand = editor.line('circuit to fuelIn: demand')
  // The fuel leaves the tank's end toward the diamond, and comes from it to the engine's.
  await expect.poll(() => editor.flowsAlong(supply)).toEqual(['back'])
  await expect.poll(() => editor.flowsAlong(demand)).toEqual(['forward'])
  await expect.poll(() => editor.flowsAlong(editor.line('circuit to coolant'))).toHaveLength(0)

  // Exported unedited: as it came in, byte for byte.
  await editor.backTo('Overview')
  expect(await readFile(await (await editor.exportAs('SysML v2')).path(), 'utf8')).toBe(NAMED_RIG)

  // The diamond's form says what it is, and saved with nothing typed it takes nothing away: the fuel still flows, the file is the same.
  await editor.drillDown('Plant')
  await editor.drillDown('Rig')
  await editor.openEditForm('circuit')
  const form = page.getByRole('form', { name: 'Edit connection (n-ary)' })
  await expect(form.getByRole('combobox', { name: 'SysML kind' }).locator('option:checked')).toHaveText('Connection (n-ary)')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toBeHidden()
  await expect(editor.junctionNameOf(circuit)).toHaveText('circuit[1]; flow of Fuel')
  await editor.backTo('Overview')
  expect(await readFile(await (await editor.exportAs('SysML v2')).path(), 'utf8')).toBe(NAMED_RIG)

  // The supply's multiplicity edited in its line's form: said at once, written in its place, the body as it was.
  await editor.drillDown('Plant')
  await editor.drillDown('Rig')
  await supply.focus()
  await page.keyboard.press('Enter')
  await editor.openLineStyle()
  await expect(page.getByRole('textbox', { name: 'End multiplicity' })).toHaveValue('1')
  await page.getByRole('textbox', { name: 'End multiplicity' }).fill('0..1')
  await page.getByRole('textbox', { name: 'End multiplicity' }).press('Enter')
  await expect.poll(() => editor.flowsAlong(editor.line('circuit to fuelOut: [0..1] supply'))).toHaveLength(1)
  await editor.backTo('Overview')
  const edited = await readFile(await (await editor.exportAs('SysML v2')).path(), 'utf8')
  expect(edited).toBe(NAMED_RIG.replace('[1] supply', '[0..1] supply'))
  expect(consoleErrors).toEqual([])
})

/** Whether two cards overlap on the screen, more than a pixel. */
async function overlaps(one: Locator, other: Locator): Promise<boolean> {
  const [a, b] = [(await one.boundingBox())!, (await other.boundingBox())!]
  return a.x + 1 < b.x + b.width && b.x + 1 < a.x + a.width && a.y + 1 < b.y + b.height && b.y + 1 < a.y + a.height
}

/** Whether one card lies inside another on the screen, give or take a pixel. */
async function liesIn(inner: Locator, outer: Locator): Promise<boolean> {
  const [a, b] = [(await inner.boundingBox())!, (await outer.boundingBox())!]
  return a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1
}

test('J143 A part put on the view where its owner is stands in its owner\'s card, which grows around it and takes it along', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('SysML interconnection view')
  await editor.importSysml(VEHICLE, 'vehicle.sysml')
  await editor.drillDown('VehicleModel')
  await editor.drillDown('Vehicle')
  // Before: the flow to the engine's inlet comes to the powertrain's card.
  await expect(editor.element('engine')).toHaveCount(0)

  // The engine and the transmission put on Vehicle's view: inside the powertrain's card, as they
  // stand inside it, their ports on their borders; the powertrain a container around them.
  await editor.addExisting('engine')
  await editor.addExisting('transmission')
  const powertrain = editor.element('powertrain')
  await expect(editor.shapeOf(powertrain)).toHaveAttribute('data-container', 'true')
  for (const name of ['engine', 'transmission', 'inlet', 'shaft']) expect(await liesIn(editor.element(name), powertrain), name).toBe(true)
  expect(await liesIn(editor.element('tank'), powertrain)).toBe(false)
  // The lines run to the parts in it now: the flow to the engine's inlet, the shaft to the transmission's input.
  const flow = editor.sysmlRelationship('FlowUsage')
  expect(await runsBetween(editor, flow, editor.element('fuelOut'), editor.element('inlet'))).toBe(true)
  const shaft = editor.relationships.and(page.getByRole('button', { name: 'shaft to input', exact: true }))
  expect(await runsBetween(editor, shaft, editor.element('shaft'), editor.element('input'))).toBe(true)

  // Arranged: the engine and the transmission laid out inside the powertrain's card, which is laid
  // out as one card among the others, sized around them, clear of them (#103).
  /** Where the cards stand from the tank, whatever part of the canvas is in sight. */
  const standing = async () => {
    const [from, ...others] = await Promise.all(['tank', 'powertrain', 'engine', 'transmission', 'wheels'].map(async (name) => (await editor.element(name).boundingBox())!))
    return others.map((box) => [Math.round(box.x - from!.x), Math.round(box.y - from!.y)])
  }
  const unarranged = await standing()
  // What it says stays 5 s, and WebKit on a busy machine takes seconds over a press: it is watched
  // for from before the press.
  const arrangeSays = (said: string) => Promise.all([expect(editor.changeNote).toHaveText(said, { timeout: 15_000 }), editor.arrange()])
  await arrangeSays('Arranged 5 cards')
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 })
  expect(await standing()).not.toEqual(unarranged)
  for (const name of ['engine', 'transmission', 'inlet', 'shaft']) expect(await liesIn(editor.element(name), powertrain), name).toBe(true)
  for (const name of ['tank', 'wheels']) expect(await overlaps(editor.element(name), powertrain), name).toBe(false)
  // The layout the engine gave is the one kept: arranged again, nothing moves.
  await arrangeSays('Already arranged: every card is in place')
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 })

  // The powertrain dragged aside, where there is room, which a narrow page has after a pan: what is in it
  // comes along. Seen from the tank, which stays.
  await editor.pan({ x: -200, y: 0 })
  const engineFromTank = async () => (await standing())[1]![0]!
  const before = await engineFromTank()
  const box = (await powertrain.getByTestId('sysml-keyword').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await engineFromTank()) - before).toBeGreaterThan(40)
  for (const name of ['engine', 'transmission']) expect(await liesIn(editor.element(name), powertrain), name).toBe(true)

  // The model is as it was: the export writes the same text, the places in its layout.
  await editor.backTo('Overview')
  const exported = await readFile(await (await editor.exportAs('SysML v2')).path(), 'utf8')
  const layout = exported.indexOf('package DiagramLayouts')
  expect(layout < 0 ? exported : `${exported.slice(0, layout).trimEnd()}\n`).toBe(VEHICLE)
  expect(consoleErrors).toEqual([])
})

test('J143 A box that is no SysML element says its name above what it holds, beside its "has parts" sign', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.setNotation('SysML interconnection view')
  await editor.addElement('Box', 'Trailer')
  await editor.drillDown('Trailer')
  await editor.addElement('Box', 'Axle')
  await editor.backTo('Overview')
  await editor.addExisting('Axle')
  const [trailer, axle] = [editor.element('Trailer'), editor.element('Axle')]
  await expect(editor.shapeOf(trailer)).toHaveAttribute('data-container', 'true')
  expect(await liesIn(axle, trailer)).toBe(true)
  const [name, held] = [(await trailer.getByText('Trailer', { exact: true }).boundingBox())!, (await axle.boundingBox())!]
  expect(name.y + name.height).toBeLessThanOrEqual(held.y)

  // A name that takes all of its line starts beside the sign in the card's corner, not under it.
  const LONG = 'TRAILER WITH A CRANE AND A BED FOR LONG LOADS MADE OF WOOD AND STEEL'
  await trailer.getByText('Trailer', { exact: true }).click()
  await trailer.getByRole('button', { name: 'Edit', exact: true }).click()
  const form = page.getByRole('form', { name: /^Edit / })
  await form.getByRole('textbox', { name: 'Title' }).fill(LONG)
  await form.getByRole('button', { name: 'Save' }).click()
  const long = (await editor.element(LONG).getByText(LONG, { exact: true }).boundingBox())!
  const sign = await editor.openSignBox(LONG)
  expect(sign.y + sign.height, 'on the line of the name').toBeGreaterThan(long.y)
  expect(long.x, 'the name beside the sign').toBeGreaterThanOrEqual(sign.x + sign.width)

  // Far out the sign is a badge at the card's foot, and the name has all of its line.
  while ((await editor.zoom()) > 0.6) await page.getByRole('button', { name: 'Zoom out', exact: true }).click()
  const far = async () => {
    const [card, name, badge] = [(await editor.element(LONG).boundingBox())!, (await editor.element(LONG).getByText(LONG, { exact: true }).boundingBox())!, await editor.openSignBox(LONG)]
    return { 'the badge at the foot': badge.y + badge.height > card.y + card.height, 'under the name': badge.y >= name.y + name.height - 1, 'the name over all of its line': name.width > 0.9 * card.width }
  }
  await expect.poll(far).toEqual({ 'the badge at the foot': true, 'under the name': true, 'the name over all of its line': true })
  expect(consoleErrors).toEqual([])
})
