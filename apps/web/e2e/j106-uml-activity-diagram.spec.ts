import { readFile } from 'node:fs/promises'
import type { Download } from '@playwright/test'
import { test, expect } from './fixtures.ts'

const text = async (download: Download) => readFile(await download.path(), 'utf8')

// J106 A UML activity diagram: docs/journeys.md#j106-a-uml-activity-diagram
test('J106 Two partitions, a decision with two guarded branches, a fork and a join and a flow final, kept and exported', async ({ editor, page, consoleErrors }) => {
  // Sixteen cards and lines drawn by hand: WebKit takes its time over each.
  test.slow()
  await editor.open()

  // The view's notation is a hint: "Add shape" opens on the activity's nodes.
  await editor.setNotation('UML activity diagram')
  await page.getByRole('button', { name: 'Add shape' }).click()
  await expect(page.getByRole('tab', { name: 'UML activity', selected: true })).toBeVisible()
  const offered = () => page.getByRole('tabpanel').getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))
  await expect.poll(offered).toEqual([
    'Add Action',
    'Add Call Behavior Action',
    'Add Object Node',
    'Add Initial Node',
    'Add Activity Final Node',
    'Add Flow Final Node',
    'Add Decision Node',
    'Add Merge Node',
    'Add Fork Node',
    'Add Join Node',
  ])
  await page.keyboard.press('Escape')

  // The nodes: actions are rounded boxes with their name, control nodes their sign alone.
  await editor.addActivityNode('Initial Node', 'Start')
  await editor.addActivityNode('Decision Node', 'Paid?')
  await editor.addActivityNode('Flow Final Node', 'Cancelled')
  await editor.addActivityNode('Fork Node', 'Split')
  await editor.addActivityNode('Action', 'Pack items')
  await editor.addActivityNode('Action', 'Send invoice')
  await editor.addActivityNode('Join Node', 'Joined')
  await editor.addActivityNode('Activity Final Node', 'Done')
  await expect(editor.activityNode('Start')).toHaveAttribute('data-node', 'InitialNode')
  await expect(editor.activityNode('Paid?')).toHaveAttribute('data-node', 'DecisionNode')
  await expect(editor.activityNode('Cancelled')).toHaveAttribute('data-node', 'FlowFinalNode')
  await expect(editor.activityNode('Pack items')).toHaveAttribute('data-node', 'Action')
  // A control node is small and shows no name; a fork is a bar.
  const start = (await editor.element('Start').boundingBox())!
  expect(start.width).toBeLessThanOrEqual(60)
  await expect(editor.element('Start').getByText('Start', { exact: true })).toBeHidden()
  const split = (await editor.element('Split').boundingBox())!
  expect(split.width).toBeGreaterThan(3 * split.height)
  await expect(editor.element('Pack items').getByText('Pack items', { exact: true })).toBeVisible()

  // The flows: a decision's branches each with a guard in brackets. The key stands over the
  // bottom left of the canvas, and grows up with each kind of line: where a card lies under it
  // or where it will grow to (a short screen), zoomed out, the cards stand clear of it.
  const underKey = async () => {
    const now = (await editor.key.boundingBox())!
    const key = { ...now, y: now.y - 80, height: now.height + 80 }
    const cards = await Promise.all(['Start', 'Paid?', 'Cancelled', 'Split', 'Pack items', 'Send invoice', 'Joined', 'Done'].map((name) => editor.element(name).boundingBox()))
    return cards.some((card) => card !== null && card.x < key.x + key.width && key.x < card.x + card.width && card.y < key.y + key.height && key.y < card.y + card.height)
  }
  for (let step = 0; step < 3 && (await underKey()); step++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await editor.connectAs('Start', 'Paid?', 'Control flow')
  await editor.connectAs('Paid?', 'Split', 'Control flow', { guard: 'paid' })
  await editor.connectAs('Paid?', 'Cancelled', 'Control flow', { guard: 'else' })
  await editor.connectAs('Split', 'Pack items', 'Control flow')
  await editor.connectAs('Split', 'Send invoice', 'Control flow')
  await editor.connectAs('Pack items', 'Joined', 'Control flow')
  await editor.connectAs('Send invoice', 'Joined', 'Control flow')
  await editor.connectAs('Joined', 'Done', 'Control flow')
  const flows = editor.umlRelationship('ControlFlow')
  await expect(flows).toHaveCount(8)
  await expect(flows.getByTestId('uml-end-target').first()).toHaveAttribute('data-mark', 'arrow')
  const guards = () => editor.umlRelationship('ControlFlow').getByTestId('uml-end-source').evaluateAll((all) => all.map((end) => end.textContent?.trim()).filter(Boolean).sort())
  await expect.poll(guards).toEqual(['[else]', '[paid]'])

  // Two partitions: each lane arranged on its own, the lanes then side by side.
  await editor.groupCards(['Send invoice'], 'Accounting', undefined, 'Partition')
  await editor.groupCards(['Pack items'], 'Warehouse', undefined, 'Partition')
  await expect(editor.group('Accounting')).toHaveAttribute('data-style', 'umlPartition')
  await editor.arrange()
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false')
  const lanesSideBySide = async () => {
    const [a, w] = [(await editor.group('Accounting').boundingBox())!, (await editor.group('Warehouse').boundingBox())!]
    const [left, right] = a.x < w.x ? [a, w] : [w, a]
    return Math.abs(a.y - w.y) <= 2 && left.x + left.width <= right.x + 1
  }
  await expect.poll(lanesSideBySide).toBe(true)

  // The key says what each sign is.
  await expect(editor.key).toContainText('Initial node')
  await expect(editor.key).toContainText('Decision or merge node')
  await expect(editor.key).toContainText('Fork or join node')
  await expect(editor.key).toContainText('Flow final node')
  await expect(editor.key).toContainText('Control flow')
  await expect(editor.key).toContainText('Guard, in brackets')
  await expect(editor.key).toContainText('Partition (UML)')

  // Kept over a reload.
  await page.reload()
  await expect(editor.notation).toHaveAccessibleName('Notation: UML activity diagram')
  await expect(editor.umlRelationship('ControlFlow')).toHaveCount(8)
  await expect.poll(guards).toEqual(['[else]', '[paid]'])
  await expect(editor.activityNode('Split')).toHaveAttribute('data-node', 'ForkNode')
  await expect(editor.group('Warehouse')).toHaveAttribute('data-style', 'umlPartition')
  await expect.poll(lanesSideBySide).toBe(true)

  // PlantUML writes it as an activity diagram: its lanes (all named first, as PlantUML wants
  // them), the decision and the fork as blocks.
  const plantuml = await text(await editor.exportAs('PlantUML'))
  expect(plantuml.startsWith('@startuml\n')).toBe(true)
  expect(plantuml.endsWith('@enduml\n')).toBe(true)
  expect(plantuml).toContain([
    '|Accounting|',
    '|Warehouse|',
    'start',
    'if (Paid?) then ([paid])',
    '  fork',
    '    :Pack items;',
    '  fork again',
    '    |Accounting|',
    '    :Send invoice;',
    '  end fork',
    '  stop',
    'else ([else])',
    '  end',
    'endif',
  ].join('\n'))

  // Mermaid writes it as a flowchart: the lanes are subgraphs, the guards the labels of the arrows.
  const mermaid = await text(await editor.exportAs('Mermaid'))
  expect(mermaid).toMatch(/^flowchart TD\n/)
  expect(mermaid).toContain('Start@{ shape: f-circ, label: "Start" }')
  expect(mermaid).toContain('Paid@{ shape: diam, label: "Paid?" }')
  expect(mermaid).toContain('Split@{ shape: fork, label: "Split" }')
  expect(mermaid).toContain('Done@{ shape: fr-circ, label: "Done" }')
  expect(mermaid).toMatch(/subgraph \w+ \["Accounting"\]\n\s+Sendinvoice\("Send invoice"\)\n\s+end/)
  expect(mermaid).toContain('Paid -->|"[paid]"| Split')
  expect(mermaid).toContain('Paid -->|"[else]"| Cancelled')

  // D2 draws the lanes as containers around their nodes (#44), and reads them back as partitions
  // around the same nodes.
  const d2 = await text(await editor.exportAs('D2'))
  expect(d2).toMatch(/\n"frame-g\d+": "Accounting" \{\n {2}# UML frame umlPartition\n {2}style: \{[^}]*\}\n {2}"Sendinvoice": /)
  expect(d2).toMatch(/\n"frame-g\d+": "Warehouse" \{\n {2}# UML frame umlPartition\n {2}style: \{[^}]*\}\n {2}"Packitems": /)
  await editor.addView('Read back', { empty: true })
  await editor.importDiagram('D2', d2)
  await expect(editor.group('Accounting')).toHaveAttribute('data-style', 'umlPartition')
  await expect(editor.group('Warehouse')).toHaveAttribute('data-style', 'umlPartition')
  const inside = async (card: string, frame: string) => {
    const [c, f] = [(await editor.element(card).boundingBox())!, (await editor.group(frame).boundingBox())!]
    return c.x >= f.x && c.y >= f.y && c.x + c.width <= f.x + f.width && c.y + c.height <= f.y + f.height
  }
  await expect.poll(() => inside('Send invoice', 'Accounting')).toBe(true)
  await expect.poll(() => inside('Pack items', 'Warehouse')).toBe(true)
  expect(await inside('Pack items', 'Accounting')).toBe(false)
  expect(consoleErrors).toEqual([])
})
