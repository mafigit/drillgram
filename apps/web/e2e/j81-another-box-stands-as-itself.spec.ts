import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J81 Inside a box, a part of another box stands there as that box:
// docs/journeys.md#j81-inside-a-box-a-part-of-another-box-stands-there-as-that-box
test('J81 Inside a box, what its parts reach inside another box stands there as that box, the line with its label', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')
  await editor.drillDown('Web App')
  await editor.addElement('Component', 'Checkout')

  // Inside "Payments" its container is connected to by a container and a component of the shop.
  await editor.backTo('Overview')
  await editor.drillDown('Payments')
  await editor.addElement('Container', 'Card API')
  await editor.addExisting('Web App')
  await editor.addExisting('Checkout')
  await editor.connect('Web App', 'Card API', 'Charges cards with', 'HTTPS')
  await editor.connect('Checkout', 'Card API', 'Pays with', 'JSON/HTTPS')

  // The Overview: one line between the two systems, which says how many it stands for.
  await editor.backTo('Overview')
  await expect(editor.relationships).toHaveCount(1)
  await expect(editor.relationships).toHaveAccessibleName('Online Shop to Payments: 2 connections')

  // Inside "Online Shop" (a Container diagram) the other system stands as the system, not as its
  // container, and the line from the part says how many connections it stands for.
  await editor.drillDown('Online Shop')
  await expect(editor.element('Payments')).toBeVisible()
  await expect(editor.element('Card API')).toHaveCount(0)
  await expect(editor.relationships).toHaveCount(1)
  await expect(editor.relationships).toHaveAccessibleName('Web App to Payments: 2 connections')
  await expect(editor.boundaryRelationships).toHaveCount(0)

  // Inside "Web App" (a Component diagram) too: one connection, so the line says what it is for
  // and how. The container's own connection to "Payments" is said by that line already: no red
  // line to the frame.
  const check = async () => {
    await expect(editor.title).toHaveText('Web App')
    await expect(editor.element('Payments')).toBeVisible()
    await expect(editor.element('Card API')).toHaveCount(0)
    await expect(editor.relationships).toHaveCount(1)
    await expect(editor.relationships).toHaveAccessibleName('Checkout to Payments: Pays with [JSON/HTTPS]')
    await expect(editor.relationship('Pays with [JSON/HTTPS]')).toBeVisible()
    await expect(editor.boundaryRelationships).toHaveCount(0)
    await expect(editor.key).not.toContainText('Relationship of the box, not yet of a part')
  }
  await editor.drillDown('Web App')
  await check()

  // The export shows the same cards and the same labelled line.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('Payments')
  expect(svg).toContain('Pays with [JSON/HTTPS]')
  expect(svg).not.toContain('Card API')
  const mermaid = await readFile(await (await editor.exportAs('Mermaid')).path(), 'utf8')
  expect(mermaid).toContain('Rel(Checkout, Payments, "Pays with", "JSON/HTTPS")')
  expect(mermaid).not.toContain('CardAPI')
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toContain('"Checkout" -> "Payments": "Pays with\\n[JSON/HTTPS]"')
  expect(d2).not.toContain('CardAPI')

  // After a reload the diagram is as it was.
  await editor.page.reload()
  await check()
  expect(consoleErrors).toEqual([])
})
