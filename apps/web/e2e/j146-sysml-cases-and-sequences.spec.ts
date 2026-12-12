import { readFile } from 'node:fs/promises'
import type { Download } from '@playwright/test'
import { test, expect } from './fixtures.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

/**
 * A use case of our own: "Drive Vehicle" with its subject, a driver and an objective, which includes
 * "Start Engine"; a requirement for a verification case to verify; and the messages of an ignition,
 * the first from an event occurrence of the key's holder to one of the engine, a check that a
 * succession puts before it.
 */
const MODEL = `part def Vehicle;

part def Driver;

requirement <'R1'> massLimit {
    doc /* The vehicle shall weigh at most 2000 kg. */
}

use case def 'Drive Vehicle' {
    subject vehicle : Vehicle;
    actor driver : Driver;
    objective {
        doc /* Get the driver where they want to go. */
        frame concern safety {
            doc /* Nobody gets hurt. */
        }
    }
    include use case 'start engine' : 'Start Engine';
}

use case def 'Start Engine' {
    subject vehicle : Vehicle;
}

part def Ignition {
    part holder : Driver {
        event occurrence seated;
        event occurrence turnKey;
    }
    part engine : Vehicle {
        event occurrence fire;
    }
    message start of StartCmd from holder.turnKey to engine.fire;
    then message running from engine to holder;
    message check from holder to engine;
    first check then start;
}
`

// J146 SysML cases and sequences: docs/journeys.md#j146-sysml-cases-and-sequences
test('J146 A use case with a driver and an include comes in; a verification case verifies a requirement; a sequence of two lifelines is drawn; each exported', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(MODEL, 'driving.sysml')

  // The use case: «use case def», its objective in a compartment, its subject the frame around it
  // (named in its top left corner, the case under the name); the include a dashed line with «include».
  const drive = editor.element('Drive Vehicle')
  await expect(drive.getByTestId('sysml-keyword')).toHaveText('«use case def»')
  const subject = drive.getByRole('img', { name: 'Subject vehicle : Vehicle', exact: true })
  await expect(subject).toHaveText('vehicle : Vehicle')
  await expect(drive.getByRole('list', { name: 'subject' })).toHaveCount(0)
  const [frameName, keyword, card] = [(await subject.boundingBox())!, (await drive.getByTestId('sysml-keyword').boundingBox())!, (await drive.boundingBox())!]
  expect(frameName.y - card.y).toBeLessThan(8)
  expect(frameName.x - card.x).toBeLessThan(16)
  expect(keyword.y).toBeGreaterThanOrEqual(frameName.y + frameName.height)
  await expect(editor.keyEntry('Subject: the frame around its case')).toBeVisible()
  await expect(drive.getByRole('list', { name: 'objective' }).getByRole('listitem')).toHaveText(['Get the driver where they want to go.'])
  // The concern its objective frames is a row of the case; one with a body shows it as { … }.
  await expect(drive.getByRole('list', { name: 'frames' }).getByRole('listitem')).toHaveText(['concern safety { … }'])
  await expect(editor.line('Drive Vehicle to Start Engine: «include» start engine')).toBeVisible()
  await expect(editor.sysmlRelationship('Include').getByTestId('sysml-end-target')).toHaveAttribute('data-mark', 'arrow')

  // Its actor stands in it, a stick figure: «actor» driver : Driver.
  await editor.drillDown('Drive Vehicle')
  const driver = editor.element('driver')
  await expect(driver.getByTestId('sysml-keyword')).toHaveText('«actor»')
  await expect(driver.getByTestId('sysml-title')).toHaveText('driver : Driver')
  await expect(driver.getByTestId('sysml-stick-figure')).toBeVisible()
  await editor.backTo('Overview')
  const original = await text(await editor.exportAs('SysML v2'))
  expect(original).toBe(MODEL)

  // An actor typed by a requirement: a hint says what SysML types an actor by, nothing is refused; undone, none.
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await editor.drillDown('Drive Vehicle')
  await editor.addSysml('Actor', 'mechanic', { type: 'massLimit' })
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await editor.openHints()
  await expect(editor.hints).toHaveText(["Actor 'mechanic' is typed by Requirement 'massLimit', a usage: SysML types an actor by a part or item definition"])
  await editor.undo()
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  // The hints hold the corner a sequence view's panel takes: closed, by their count.
  await editor.hintCount.click()
  await expect(editor.hintsPanel).toBeHidden()
  await editor.backTo('Overview')

  // The ignition's sequence view: each event occurrence a dot on its lifeline, at the row of the
  // message that starts or ends at it, its name beside it; the key says what the dot is.
  await editor.drillDown('Ignition')
  await editor.views.and(page.locator('[data-interaction="true"]')).click()
  // The succession puts "check" before "start", "running" stays after "start" (`then`).
  await expect(editor.interactionMessages).toHaveText(['check', 'start of StartCmd', 'running'])
  const turnKey = editor.canvas.getByRole('img', { name: 'Event occurrence turnKey of holder', exact: true })
  await expect(turnKey).toBeVisible()
  await expect(editor.canvas.getByRole('img', { name: 'Event occurrence fire of engine', exact: true })).toBeVisible()
  // One no message meets is drawn on its lifeline too, before the one after it.
  const seated = editor.canvas.getByRole('img', { name: 'Event occurrence seated of holder', exact: true })
  await expect(seated).toBeVisible()
  await expect(editor.canvas.getByTestId('event-occurrence')).toHaveCount(3)
  const dot = (await turnKey.boundingBox())!
  const before = (await seated.boundingBox())!
  expect(Math.abs(before.x - dot.x)).toBeLessThan(1)
  expect(before.y).toBeLessThan(dot.y)
  const holderLine = (await editor.canvas.getByTestId('lifeline').first().boundingBox())!
  const start = (await editor.interactionMessages.nth(1).getByTestId('message-line').boundingBox())!
  expect(Math.abs(dot.x + dot.width / 2 - (holderLine.x + holderLine.width / 2))).toBeLessThan(2)
  expect(Math.abs(dot.y + dot.height / 2 - (start.y + start.height / 2))).toBeLessThan(2)
  await expect(editor.keyEntry('Event occurrence: a dot on its lifeline, where a message starts or ends at it')).toBeVisible()
  await editor.backTo('Overview')

  // A verification case that verifies the requirement: the grid says so, the export writes its objective.
  const test = await editor.addSysml('Verification def', 'Mass Test')
  await expect(test.getByTestId('sysml-keyword')).toHaveText('«verification def»')
  await editor.connectSysml('Mass Test', 'massLimit', 'Verify')
  await expect(editor.line('Mass Test to massLimit: «verify»')).toBeVisible()
  await editor.modelView('Requirements')
  const grid = page.getByRole('dialog', { name: 'Requirements' })
  await expect(grid.getByRole('row').nth(1).getByRole('cell')).toHaveText(['R1', 'massLimit', 'The vehicle shall weigh at most 2000 kg.', '', 'Mass Test'])
  await page.keyboard.press('Escape')
  await expect(grid).toBeHidden()
  const verified = await text(await editor.exportAs('SysML v2'))
  expect(verified.startsWith(MODEL)).toBe(true)
  expect(verified).toContain("\nverification def 'Mass Test' {\n    objective {\n        verify massLimit;\n    }\n}\n")

  // A SysML sequence view of two lifelines and a message between them.
  await editor.newSysmlSequenceView('Start up')
  await expect(page.getByRole('tab', { name: 'Start up' })).toHaveAttribute('data-interaction', 'true')
  await editor.addSysml('Part', 'person', { type: 'Driver' })
  await editor.addSysml('Part', 'car', { type: 'Vehicle' })
  await expect(editor.canvas.getByTestId('lifeline')).toHaveCount(2)
  await editor.addMessage('person', 'car', 'Asynchronous message', 'start of StartCmd')
  await expect(editor.interactionMessages).toHaveText(['start of StartCmd'])
  await expect(editor.element('car').getByTestId('sysml-keyword')).toHaveText('«part»')
  // A reply: drawn with UML's dashed line and open arrow; SysML has no word for its kind, the package at the end keeps it.
  await editor.addMessage('car', 'person', 'Reply', 'ready')
  await expect(editor.interactionMessages).toHaveText(['start of StartCmd', 'ready'])
  await expect(editor.interactionMessages.nth(0)).toHaveAttribute('data-kind', 'async')
  await expect(editor.interactionMessages.nth(1)).toHaveAttribute('data-kind', 'reply')
  const sequence = await text(await editor.exportAs('SysML v2'))
  expect(sequence.startsWith('part person : Driver;\n\npart car : Vehicle;\n\nmessage start of StartCmd from person to car;\n\nmessage ready from car to person;\n')).toBe(true)
  expect(sequence).toContain('    metadata DiagramMessage {\n        sequence = "";\n        place = 2;\n        kind = "reply";\n    }\n')
  expect(consoleErrors).toEqual([])
})

/**
 * A cruise control of our own (#103): a message of no ends whose lifelines' event occurrences say
 * where it starts and ends, a message to an event occurrence of a part nested in another, and an
 * event occurrence of a part nested in a lifeline.
 */
const CRUISE = `part def Cruise {
    part driver {
        event setSpeed.sourceEvent;
        part hand {
            event occurrence wave;
        }
    }
    part vehicle {
        part controller {
            event setSpeed.targetEvent;
            event occurrence sensed;
        }
        part engine {
            event occurrence fuelled;
        }
    }
    message setSpeed of SetSpeed;
    then message fuel from vehicle.controller to vehicle.engine.fuelled;
}
`

test('J146 A message of no ends and one between nested parts are drawn on their lifelines, with the event occurrences of a nested part', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(CRUISE, 'cruise.sysml')
  await editor.drillDown('Cruise')
  await editor.views.and(page.locator('[data-interaction="true"]')).click()

  // The lifelines are the parts the messages run between, the nested ones too; not "vehicle".
  await expect(editor.interactionMessages).toHaveText(['setSpeed of SetSpeed', 'fuel'])
  await expect(editor.canvas.getByTestId('lifeline')).toHaveCount(3)
  await expect(editor.canvas.getByRole('img', { name: 'Event occurrence fuelled of engine', exact: true })).toBeVisible()
  await expect(editor.canvas.getByRole('img', { name: 'Event occurrence sensed of controller', exact: true })).toBeVisible()
  // The event occurrence of the hand, a part of the driver's that is no lifeline: on the driver's lifeline.
  await expect(editor.canvas.getByRole('img', { name: 'Event occurrence hand.wave of driver', exact: true })).toBeVisible()
  await editor.backTo('Overview')
  expect(await text(await editor.exportAs('SysML v2'))).toBe(CRUISE)
  expect(consoleErrors).toEqual([])
})
