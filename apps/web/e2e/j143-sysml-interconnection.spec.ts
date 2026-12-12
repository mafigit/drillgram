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
  await expect(editor.element('demand').getByTestId('port-name')).toHaveText('demand : ~FuelPort')

  // Inside Vehicle: its parts, their ports on their borders with the arrows of their directions,
  // the interface between the right ports. What runs on into the powertrain comes to its card.
  await editor.drillDown('Vehicle')
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML interconnection view')
  for (const name of ['tank', 'powertrain', 'wheels']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.element('fuelOut').getByTestId('port-direction')).toHaveAttribute('data-direction', 'out')
  await expect(editor.element('fuelIn').getByTestId('port-direction')).toHaveAttribute('data-direction', 'in')
  await expect(editor.element('fuelIn').getByTestId('port-name')).toHaveText('fuelIn : ~FuelPort')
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
  await expect(flow.getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'filled-arrow')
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
  // Its label lies under the inlet's port here: the line is opened from the keyboard (J37).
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
