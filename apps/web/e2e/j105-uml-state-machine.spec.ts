import { readFile } from 'node:fs/promises'
import type { Download, Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

/** The box of the line of a relationship and of a card, on the screen. */
const boxes = async (editor: DiagramEditor, line: Locator, card: Locator) => {
  const path = (await editor.pathOf(line).boundingBox())!
  const of = (await editor.shapeOf(card).boundingBox())!
  return { path, card: of }
}

// J105 A UML state machine diagram: docs/journeys.md#j105-a-uml-state-machine-diagram
test('J105 Initial, Idle with a self-transition, Running with two regions, final: kept and read back from Mermaid', async ({ editor, page, consoleErrors }) => {
  await editor.open()

  // The notation is a hint: "Add shape" opens on the library of a state machine.
  await editor.setNotation('UML state machine diagram')
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'UML state', selected: true })).toBeVisible()
  const offered = () => page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  await expect.poll(offered).toEqual([
    'Add State', 'Add Initial', 'Add Final state', 'Add Choice', 'Add Fork', 'Add Join',
    'Add Shallow history', 'Add Deep history', 'Add Entry point', 'Add Exit point', 'Add Terminate',
  ])
  await page.keyboard.press('Escape')

  // States, and the pseudostates as UML draws them: small, a filled circle, a bull's eye.
  await editor.addShape('UML state', 'Initial', 'Start')
  await editor.addShape('UML state', 'State', 'Idle')
  await editor.addShape('UML state', 'State', 'Running')
  await editor.addShape('UML state', 'Final state', 'Done')
  await editor.expectShape(editor.element('Start'), 'filledCircle')
  await editor.expectShape(editor.element('Done'), 'finalState')
  expect((await editor.element('Start').boundingBox())!.width).toBeLessThanOrEqual(60)

  // A state made a pseudostate says at once which one it is: an initial one, until another is picked.
  await editor.openEditForm('Idle')
  const form = page.getByRole('form', { name: 'Edit box' })
  const uml = form.getByRole('combobox', { name: 'UML', exact: true })
  await uml.selectOption('Pseudostate')
  await expect(form.getByRole('combobox', { name: 'Pseudostate kind' })).toHaveValue('initial')
  await uml.selectOption('State')
  await form.getByRole('button', { name: 'Cancel', exact: true }).click()

  // Transitions: the trigger, the guard and the effect each in a field of their own, said on the
  // line as UML writes them.
  await editor.connectTransition('Start', 'Idle')
  await editor.connectTransition('Idle', 'Running', { trigger: 'start' })
  await editor.connectTransition('Running', 'Done', { trigger: 'stop', effect: 'save()' })
  await expect(editor.relationship('stop / save()')).toHaveCount(1)
  await expect(editor.umlRelationship('Transition')).toHaveCount(3)
  await editor.expectEndMark(editor.umlRelationship('Transition').first(), 'target', 'arrow')

  // A self-transition: drawn from Idle back onto Idle, with a guard. Its line loops out of the
  // card and back, beside it.
  await editor.connectTransition('Idle', 'Idle', { trigger: 'tick', guard: 'ready' })
  const loop = editor.relationship('tick [ready]')
  await expect(loop).toHaveCount(1)
  await expect.poll(async () => {
    const { path, card } = await boxes(editor, loop, editor.element('Idle'))
    // Out of the card on at least one side, and touching it.
    const out = path.x + path.width > card.x + card.width + 4 || path.x < card.x - 4 || path.y < card.y - 4 || path.y + path.height > card.y + card.height + 4
    const touching = path.x <= card.x + card.width + 1 && path.x + path.width >= card.x - 1 && path.y <= card.y + card.height + 1 && path.y + path.height >= card.y - 1
    return out && touching
  }).toBe(true)

  // The guard alone changes, the trigger stays.
  await editor.editTransition('tick [ready]', { guard: 'ready && armed' })
  await expect(editor.relationship('tick [ready && armed]')).toHaveCount(1)

  await expect(editor.key).toContainText('Initial state')
  await expect(editor.key).toContainText('Final state')
  await expect(editor.key).toContainText('Transition: trigger [guard] / effect')

  // A composite state: opened like any box, its regions are frames on its inside.
  await editor.drillDown('Running')
  await expect(editor.notation).toHaveAccessibleName('Notation: UML state machine diagram')
  await editor.addShape('UML state', 'State', 'Fetching')
  await editor.addShape('UML state', 'State', 'Playing')
  await editor.groupCards(['Fetching'], 'Network')
  await editor.groupCards(['Playing'], 'Sound')
  await expect(editor.groups).toHaveCount(2)
  await editor.backTo('Overview')

  // Kept over a reload.
  await page.reload()
  await expect(editor.relationship('tick [ready && armed]')).toHaveCount(1)
  await editor.expectShape(editor.element('Done'), 'finalState')
  await expect(editor.notation).toHaveAccessibleName('Notation: UML state machine diagram')

  // Mermaid writes a stateDiagram-v2: the pseudostates as [*], the regions split by --.
  const mermaid = await text(await editor.exportAs('Mermaid'))
  expect(mermaid).toContain('stateDiagram-v2')
  expect(mermaid).toContain('[*] --> Idle')
  expect(mermaid).toContain('Idle --> Running : start')
  expect(mermaid).toContain('Idle --> Idle : tick [ready && armed]')
  expect(mermaid).toContain('Running --> [*] : stop / save()')
  expect(mermaid).toMatch(/state Running \{\n\s+Fetching\n\s+--\n\s+Playing\n\s+\}/)

  // PlantUML writes the same state machine, written only.
  const plantuml = await text(await editor.exportAs('PlantUML'))
  expect(plantuml).toMatch(/^@startuml\n/)
  expect(plantuml).toContain('Idle --> Idle : tick [ready && armed]')
  expect(plantuml).toMatch(/state Running \{\n\s+state Fetching\n\s+--\n\s+state Playing\n\s*\}/)

  // Read back onto an empty view: the states, the self-transition and the two regions.
  await editor.addView('Read back', { empty: true })
  await editor.importMermaid(mermaid)
  await expect(editor.notation).toHaveAccessibleName('Notation: UML state machine diagram')
  await expect(editor.relationship('tick [ready && armed]')).toHaveCount(1)
  await expect(editor.relationship('stop / save()')).toHaveCount(1)
  await expect(editor.umlRelationship('Transition')).toHaveCount(4)
  await editor.drillDown('Running')
  await expect(editor.groups).toHaveCount(2)
  await expect(editor.element('Fetching')).toBeVisible()
  await expect(editor.element('Playing')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
