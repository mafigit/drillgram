import { readFile } from 'node:fs/promises'
import type { Download } from '@playwright/test'
import { test, expect } from './fixtures.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

/**
 * A use case of our own: "Drive Vehicle" with its subject, a driver and an objective, which includes
 * "Start Engine"; a requirement for a verification case to verify; and the messages of an ignition,
 * the first from an event occurrence of the key's holder to one of the engine.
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
    }
    include use case 'start engine' : 'Start Engine';
}

use case def 'Start Engine' {
    subject vehicle : Vehicle;
}

part def Ignition {
    part holder : Driver {
        event occurrence turnKey;
    }
    part engine : Vehicle {
        event occurrence fire;
    }
    message start of StartCmd from holder.turnKey to engine.fire;
    then message running from engine to holder;
}
`

// J146 SysML cases and sequences: docs/journeys.md#j146-sysml-cases-and-sequences
test('J146 A use case with a driver and an include comes in; a verification case verifies a requirement; a sequence of two lifelines is drawn; each exported', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(MODEL, 'driving.sysml')

  // The use case: «use case def», its subject and objective in compartments; the include a dashed line with «include».
  const drive = editor.element('Drive Vehicle')
  await expect(drive.getByTestId('sysml-keyword')).toHaveText('«use case def»')
  await expect(drive.getByRole('list', { name: 'subject' }).getByRole('listitem')).toHaveText(['vehicle : Vehicle'])
  await expect(drive.getByRole('list', { name: 'objective' }).getByRole('listitem')).toHaveText(['Get the driver where they want to go.'])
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
  await expect(editor.interactionMessages).toHaveText(['start of StartCmd', 'running'])
  const turnKey = editor.canvas.getByRole('img', { name: 'Event occurrence turnKey of holder', exact: true })
  await expect(turnKey).toBeVisible()
  await expect(editor.canvas.getByRole('img', { name: 'Event occurrence fire of engine', exact: true })).toBeVisible()
  await expect(editor.canvas.getByTestId('event-occurrence')).toHaveCount(2)
  const dot = (await turnKey.boundingBox())!
  const holderLine = (await editor.canvas.getByTestId('lifeline').first().boundingBox())!
  const start = (await editor.interactionMessages.first().getByTestId('message-line').boundingBox())!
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
  const sequence = await text(await editor.exportAs('SysML v2'))
  expect(sequence.startsWith('part person : Driver;\n\npart car : Vehicle;\n\nmessage start of StartCmd from person to car;\n')).toBe(true)
  expect(consoleErrors).toEqual([])
})
