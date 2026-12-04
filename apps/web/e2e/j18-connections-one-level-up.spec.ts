import { readFile } from 'node:fs/promises'
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

/** How a path is dashed, as numbers: "12px, 3px" and "12 3" are the same; empty when solid. */
const dashesOf = (path: Locator) =>
  path.evaluate((element) => {
    const said = getComputedStyle(element).strokeDasharray
    return said === 'none' ? '' : said.split(/[\s,]+/).map((part) => String(parseFloat(part))).join(' ')
  })

// J18 A connection made inside a box shows one level up: docs/journeys.md#j18-a-connection-made-inside-a-box-shows-one-level-up
test('J18 Connections of the parts of a box show as one line between the boxes above, which says what it stands for', async ({ editor }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payment Service')

  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')
  await editor.addElement('Container', 'API')
  await editor.addExisting('Payment Service')
  await editor.connect('Web App', 'Payment Service', 'Starts payment')
  await editor.backTo('Overview')

  // The first connection of a part makes the line above, which says it: C4 labels every
  // relationship.
  await expect(editor.relationships).toHaveCount(1)
  await expect(editor.relationships).toHaveAccessibleName('Online Shop to Payment Service: Starts payment')
  await expect(editor.relationships).toHaveText('Starts payment')

  // It is not drawn as a line drawn here is: it has a stroke of its own, which none of the line
  // styles a person picks has (J85), and the key draws its sample so, as does the export.
  await expect(editor.relationships).toHaveAttribute('data-lifted', 'true')
  const drawn = await dashesOf(editor.relationships.locator('path.vue-flow__edge-path'))
  expect(drawn).not.toBe('')
  const sample = editor.keyEntry('Relationship of their parts, one level down').getByTestId('key-sign').locator('path').first()
  expect(await dashesOf(sample)).toBe(drawn)
  expect(await dashesOf(editor.keyEntry('Relationship').getByTestId('key-sign').locator('path').first())).toBe('')
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain(`stroke-dasharray="${drawn}"`)

  // A second one adds no line above: the line says how many it stands for.
  await editor.drillDown('Online Shop')
  await editor.connect('API', 'Payment Service', 'Confirms payment')
  await expect(editor.relationships).toHaveCount(2)
  await editor.backTo('Overview')
  await expect(editor.relationships).toHaveCount(1)
  await expect(editor.relationships).toHaveAccessibleName('Online Shop to Payment Service: 2 connections')

  // The line stays while one of them is left, and goes with the last.
  await editor.drillDown('Online Shop')
  // Its line runs around the API and above the cards: bring all of it on screen first.
  await editor.fitToScreen()
  await editor.deleteRelationship('Starts payment')
  await editor.backTo('Overview')
  await expect(editor.relationships).toHaveCount(1)
  await expect(editor.relationships).toHaveAccessibleName('Online Shop to Payment Service: Confirms payment')
  await editor.drillDown('Online Shop')
  await editor.deleteRelationship('Confirms payment')
  await editor.backTo('Overview')
  await expect(editor.relationships).toHaveCount(0)
})

test('J18 A connection drawn between two boxes is not doubled when a part takes it', async ({ editor }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payment Service')
  await editor.connect('Online Shop', 'Payment Service', 'Takes payments through')

  // Inside, the connection of the box runs to the frame until a part has it.
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')
  await expect(editor.boundaryRelationships).toHaveText(['Takes payments through'])
  await editor.connect('Web App', 'Payment Service', 'Starts payment')
  await expect(editor.boundaryRelationships).toHaveCount(0)

  // Above there is still the one line that was drawn there, with its label.
  await editor.backTo('Overview')
  await expect(editor.relationships).toHaveCount(1)
  await expect(editor.relationship('Takes payments through')).toBeVisible()
})
