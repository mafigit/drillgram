import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

/** A robot of our own: its parts typed by part defs with ports, its lines reaching into its parts' types. */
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

/** Whether a line runs from one card to the other: its first point on the first, its last on the second, give or take 3 px. */
async function runsBetween(editor: DiagramEditor, line: Locator, from: Locator, to: Locator): Promise<boolean> {
  const points = await editor.pointsAlong(line)
  const on = async (card: Locator, point: { x: number; y: number }) => {
    const box = await boxOf(card)
    return point.x >= box.x - 3 && point.x <= box.x + box.width + 3 && point.y >= box.y - 3 && point.y <= box.y + box.height + 3
  }
  return (await on(from, points[0]!)) && (await on(to, points.at(-1)!))
}

// J172 What a part has from its definition is shown, and opens there: docs/journeys.md#j172-what-a-part-has-from-its-definition-is-shown-and-opens-there
test('J172 Lines leave a part\'s ports around its cards; an inherited part\'s form shows it, read-only, and opens its definition', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(ROBOT, 'robots.sysml')
  await editor.drillDown('Robots')
  await editor.drillDown('Robot')
  await expect(editor.element('controller').getByTestId('sysml-title')).toHaveText('^controller : Controller')

  // Routed around the cards: the supply's lines to the ports inside the sensing part cross none
  // of the cards that hold no other, the supply they start from among them.
  const cards = await Promise.all(['supply', 'controller', 'sensor'].map(async (name) => ({ name, box: await boxOf(editor.element(name)) })))
  const within = (point: { x: number; y: number }, box: Box) => point.x > box.x + 1 && point.x < box.x + box.width - 1 && point.y > box.y + 1 && point.y < box.y + box.height - 1
  for (const [name, from, to] of [['pwrOut to pwrIn', 'pwrOut', 'pwrIn'], ['pwrOut to pwr', 'pwrOut', 'pwr']] as const) {
    const line = editor.relationships.and(page.getByRole('button', { name, exact: true }))
    await expect.poll(() => runsBetween(editor, line, editor.element(from), editor.element(to)), name).toBe(true)
    const crossed = (await editor.pointsAlong(line)).flatMap((point) => cards.filter((card) => within(point, card.box)).map((card) => card.name))
    expect([...new Set(crossed)], `${name} crosses`).toEqual([])
  }

  // The form of what "sensing" has from "Sensing": said so, nothing to type in, no Save.
  await editor.openEditForm('controller')
  const form = page.getByRole('form', { name: /^Edit / })
  await expect(form.getByRole('note')).toHaveText('"sensing" has this from its definition "Sensing": change it there.')
  await expect(form.getByRole('textbox', { name: 'Title' })).toBeDisabled()
  await expect(form.getByRole('button', { name: 'Save' })).toHaveCount(0)
  // Its way there: the view inside "Sensing".
  await form.getByRole('button', { name: 'Open Sensing' }).click()
  await expect(form).toHaveCount(0)
  await expect(editor.heading).toHaveText(/Sensing$/)
  await expect(editor.element('controller')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
