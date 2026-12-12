import { readFile } from 'node:fs/promises'
import type { Download, Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

/** The lines of a text that differ from another's, as `-old` and `+new`. */
function changed(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  return [...a.filter((line) => !b.includes(line)).map((line) => `-${line}`), ...b.filter((line) => !a.includes(line)).map((line) => `+${line}`)]
}

/** Whether a pin's middle is on its box's border, give or take a little, as parts of the box's width and height (J109's way). */
async function onBorder(pin: Locator, box: Locator): Promise<boolean> {
  const [p, b] = [(await pin.boundingBox())!, (await box.boundingBox())!]
  const [x, y] = [(p.x + p.width / 2 - b.x) / b.width, (p.y + p.height / 2 - b.y) / b.height]
  const near = (a: number, c: number) => Math.abs(a - c) <= 0.02
  const within = (at: number) => at >= -0.02 && at <= 1.02
  return ((near(x, 0) || near(x, 1)) && within(y)) || ((near(y, 0) || near(y, 1)) && within(x))
}

/** A file of our own: an action that provides power, forked into two actions that join again, and a vehicle's states. */
const VEHICLE = `package Vehicle {
    item def Fuel;
    item def Torque;
    item def StartSignal;
    item def OffSignal;
    item def Heat;
    action def ProvidePower {
        in item fuel : Fuel;
        out item torque : Torque;
        first start;
        then fork splitPower;
            then generateTorque;
            then cool;
        action generateTorque {
            out item hot : Heat;
        }
        action cool {
            in item warm : Heat;
        }
        flow of Heat from generateTorque.hot to cool.warm;
        first generateTorque then joinPower;
        first cool then joinPower;
        join joinPower;
        then done;
    }
    state def VehicleStates {
        entry; then Off;
        state Off;
        state Starting {
            entry action ignite;
        }
        state On;
        transition first Off accept StartSignal then Starting;
        transition first Starting if fuelOk then On;
        transition first On accept OffSignal then Off;
    }
    action def CheckFuel {
        first start;
        then decide enough;
            if fuelOk then done;
            else refuel;
        action refuel;
        then action tanked accept full : Fuel;
        then action notify send new Torque();
    }
}
`

// J145 SysML behaviour: docs/journeys.md#j145-sysml-behaviour
test('J145 An imported action flow and state machine show in their views; a transition drawn is in the exported text; an else is a line, a stray transition a hint', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(VEHICLE, 'vehicle.sysml')
  await editor.drillDown('Vehicle')

  // The definitions of behaviour are boxes of the package, each with its keyword; an action's parameters are pins on its border,
  // each a square of its own as a port is (#98's gaps; rows of a compartment before), its direction the arrow in it.
  await expect(editor.element('ProvidePower').getByTestId('sysml-keyword')).toHaveText('«action def»')
  await expect(editor.element('VehicleStates').getByTestId('sysml-keyword')).toHaveText('«state def»')
  await expect(editor.element('ProvidePower').getByRole('list', { name: 'parameters' })).toHaveCount(0)
  for (const [pin, direction, title] of [['fuel', 'in', 'fuel : Fuel'], ['torque', 'out', 'torque : Torque']]) {
    await expect(editor.element(pin).getByTestId('port-direction')).toHaveAttribute('data-direction', direction!)
    await expect(editor.element(pin).getByTestId('port-name')).toHaveText(title!)
    await expect.poll(() => onBorder(editor.element(pin!), editor.element('ProvidePower'))).toBe(true)
  }

  // The action flow view: the start, a fork into two actions, their join, the done; successions between them.
  await editor.drillDown('ProvidePower')
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML action flow view')
  for (const name of ['generateTorque', 'cool']) await expect(editor.element(name).getByTestId('sysml-keyword')).toHaveText('«action»')
  for (const [name, node] of [['start', 'StartNode'], ['splitPower', 'ForkNode'], ['joinPower', 'JoinNode'], ['done', 'DoneNode']]) {
    await expect(editor.element(name).getByTestId('sysml-node')).toHaveAttribute('data-node', node)
  }
  const split = (await editor.element('splitPower').boundingBox())!
  expect(split.width).toBeGreaterThan(3 * split.height)
  const successions = editor.sysmlRelationship('Succession')
  await expect(successions).toHaveCount(6)
  await expect(successions.getByTestId('sysml-end-target').first()).toHaveAttribute('data-mark', 'arrow')
  // The action's own parameters stand on the frame; the flow of heat runs from one action's pin to the other's, not between the actions.
  await expect.poll(() => onBorder(editor.element('fuel'), editor.boundary)).toBe(true)
  await expect.poll(() => onBorder(editor.element('hot'), editor.element('generateTorque'))).toBe(true)
  await expect.poll(() => onBorder(editor.element('warm'), editor.element('cool'))).toBe(true)
  await expect(editor.sysmlRelationship('FlowUsage')).toHaveAccessibleName('hot to warm: of Heat')
  await expect(editor.sysmlRelationship('FlowUsage').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'filled-arrow')
  await editor.backTo('Vehicle')

  // The state transition view: the states, the initial one marked by a start, transitions with their triggers and guard.
  await editor.drillDown('VehicleStates')
  await expect(editor.notation).toHaveAccessibleName('Notation: SysML state transition view')
  for (const name of ['Off', 'Starting', 'On']) await expect(editor.element(name).getByTestId('sysml-keyword')).toHaveText('«state»')
  await expect(editor.element('Starting').getByRole('list', { name: 'actions' }).getByRole('listitem')).toHaveText(['entry action ignite'])
  await expect(editor.element('start').getByTestId('sysml-node')).toHaveAttribute('data-node', 'StartNode')
  await expect(editor.sysmlRelationship('Succession')).toHaveCount(1)
  const transitions = editor.sysmlRelationship('Transition')
  await expect(transitions).toHaveCount(3)
  const labels = () => transitions.evaluateAll((all) => all.map((line) => line.getAttribute('aria-label') ?? '').sort())
  await expect.poll(labels).toEqual(['Off to Starting: StartSignal', 'On to Off: OffSignal', 'Starting to On: [fuelOk]'])

  // Exported from the view it was imported onto, unedited: the file as it came in, byte for byte.
  await editor.backTo('Overview')
  const first = await text(await editor.exportAs('SysML v2'))
  expect(first).toBe(VEHICLE)

  // One more transition drawn: it is in the text, and nothing else changed.
  await editor.drillDown('Vehicle')
  await editor.drillDown('VehicleStates')
  await editor.connectSysmlTransition('Starting', 'Off', { trigger: 'Abort' })
  await expect(transitions).toHaveCount(4)
  await expect.poll(labels).toContain('Starting to Off: Abort')
  await editor.backTo('Overview')
  const second = await text(await editor.exportAs('SysML v2'))
  expect(changed(first, second)).toEqual(['+        transition first Starting accept Abort then Off;'])
  expect(second).toContain('        transition first On accept OffSignal then Off;\n        transition first Starting accept Abort then Off;\n    }')

  // A decision's else is a line, "[else]"; a transition drawn between an action and a decision is a hint, not refused.
  await editor.drillDown('Vehicle')
  await editor.drillDown('CheckFuel')
  const flow = editor.sysmlRelationship('Succession')
  const flowLabels = () => flow.evaluateAll((all) => all.map((line) => line.getAttribute('aria-label') ?? '').sort())
  await expect.poll(flowLabels).toContain('enough to refuel: [else]')
  // A send and an accept in SysML's own outlines, as UML draws them: a box pointed at its right, one with a notch at its left; each with its keyword.
  await expect(editor.element('notify').getByTestId('card-shape')).toHaveAttribute('data-shape', 'tag')
  await expect(editor.element('tanked').getByTestId('card-shape')).toHaveAttribute('data-shape', 'odd')
  await expect(editor.element('notify').getByTestId('sysml-keyword')).toHaveText('«send»')
  await expect(editor.element('tanked').getByTestId('sysml-keyword')).toHaveText('«accept»')
  await expect(editor.key).toContainText('Send action: a box pointed at its right')
  await expect(editor.key).toContainText('Accept action: a box with a notch at its left')
  await editor.connectSysmlTransition('refuel', 'enough')
  await expect(editor.sysmlRelationship('Transition')).toHaveCount(1)
  await editor.openHints()
  await expect(editor.hints.filter({ hasText: "Transition 'refuel' to 'enough'" })).toHaveText([
    "Transition 'refuel' to 'enough' starts at Action 'refuel', which is no state: SysML's transition runs from a state to a state",
    "Transition 'refuel' to 'enough' ends at Decide 'enough', which is no state: SysML's transition runs from a state to a state",
  ])
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J145 A pin from "Add shape" stands on its action\'s frame by its direction; its form says it is a parameter', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(VEHICLE, 'vehicle.sysml')
  await editor.drillDown('Vehicle')
  await editor.drillDown('ProvidePower')
  const frame = editor.boundary

  // An in pin and an out pin from the library "SysML action": on the left and on the right of the frame.
  const water = await editor.addShape('SysML action', 'In pin', 'water')
  const power = await editor.addShape('SysML action', 'Out pin', 'power')
  await expect.poll(() => onBorder(water, frame)).toBe(true)
  await expect.poll(() => onBorder(power, frame)).toBe(true)
  const middle = async (one: Locator) => {
    const [p, f] = [(await one.boundingBox())!, (await frame.boundingBox())!]
    return (p.x + p.width / 2 - f.x) / f.width
  }
  await expect.poll(() => middle(water)).toBeLessThan(0.05)
  await expect.poll(() => middle(power)).toBeGreaterThan(0.95)
  await expect(water.getByTestId('port-direction')).toHaveAttribute('data-direction', 'in')

  // Its form: a parameter, its type set there; still a pin after the save.
  await editor.openEditForm('water')
  const parameter = page.getByRole('checkbox', { name: 'Parameter: a pin on its action' })
  await expect(parameter).toBeChecked()
  await page.getByRole('textbox', { name: 'Type' }).fill('Water')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(water.getByTestId('port-name')).toHaveText('water : Water')
  await expect.poll(() => onBorder(water, frame)).toBe(true)

  // Written as the action's parameters.
  await editor.backTo('Overview')
  const written = await text(await editor.exportAs('SysML v2'))
  expect(written).toContain('in item water : Water;')
  expect(written).toContain('out item power;')
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
