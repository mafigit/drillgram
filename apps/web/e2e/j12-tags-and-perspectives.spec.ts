import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J12 Tags and perspectives: docs/journeys.md#j12-tags-and-perspectives
test('J12 Focus on a tag and hide a tag', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payment Service')
  await editor.connect('Online Shop', 'Payment Service', 'Pays with')
  await editor.tag('Payment Service', 'Compliance', 'PCI')

  await editor.toggleTag('Focus', 'PCI')
  await expect(editor.element('Payment Service')).toBeVisible()
  await expect(editor.element('Online Shop')).toBeHidden()
  // A line to a box that is not shown goes with it.
  await expect(editor.relationships).toHaveCount(0)
  await editor.toggleTag('Focus', 'PCI')
  await expect(editor.element('Online Shop')).toBeVisible()

  await editor.toggleTag('Hide', 'PCI')
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.element('Payment Service')).toBeHidden()

  // The reader's setting, not a change of the workspace: none in the history, and kept in this
  // browser over a reload, also on the view inside a box.
  await editor.openHistory()
  await expect(editor.changes).toHaveCount(4)
  await expect(editor.changes.last()).toHaveText(/Tagged "Payment Service" PCI \(Compliance\)/)
  await page.reload()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.element('Payment Service')).toBeHidden()
  await editor.toggleTag('Hide', 'PCI')
  await expect(editor.element('Payment Service')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J12 A perspective shows the tag of its group on every card, fades the rest and is explained in the key', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payment Service')
  await editor.addElement('Software System', 'Warehouse')
  await editor.tag('Online Shop', 'Ownership', 'Team A')
  await editor.tag('Payment Service', 'Ownership', 'Team B')
  await editor.tag('Payment Service', 'Compliance', 'PCI')

  // A box has one tag of a group at most: another one takes its place.
  await editor.tag('Online Shop', 'Ownership', 'Team B')
  await editor.openTags()
  await expect(editor.tagEntry('Team B')).toContainText('2 boxes')
  await editor.undo()
  await expect(editor.tagEntry('Team A')).toContainText('1 box')

  await editor.perspective('Ownership')
  await expect(editor.perspectiveBadge('Online Shop')).toHaveText('Team A')
  await expect(editor.perspectiveBadge('Online Shop')).toHaveAttribute('title', 'Perspective: Ownership - Team A')
  await expect(editor.perspectiveBadge('Payment Service')).toHaveText('Team B')
  await expect(editor.perspectiveBadge('Warehouse')).toHaveCount(0)
  await expect.poll(() => editor.opacityOf(editor.element('Warehouse'))).toBe(0.55)
  await expect.poll(() => editor.opacityOf(editor.element('Online Shop'))).toBe(1)
  await expect(editor.key).toContainText('Perspective: Ownership')
  await expect(editor.key).toContainText('Team A')
  await expect(editor.key).toContainText('No tag of Ownership')

  // The export draws what is shown: the badges and the key.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('Perspective: Ownership')
  expect(svg).toContain('Team A')

  // Kept in this browser over a reload, and the tags with the workspace.
  await page.reload()
  await expect(editor.perspectiveBadge('Online Shop')).toHaveText('Team A')

  // Renamed and deleted in the panel, as changes of the workspace.
  await editor.openTags()
  await editor.renameTag('Team A', 'Storefront')
  await expect(editor.perspectiveBadge('Online Shop')).toHaveText('Storefront')
  await editor.tagsPanel.getByRole('button', { name: 'Delete the tag group Compliance' }).click()
  await expect(editor.tagsPanel).not.toContainText('PCI')
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/Deleted the tag group Compliance/)
  await editor.undo()
  await editor.openTags()
  await expect(editor.tagsPanel).toContainText('PCI')

  // Switched off, the cards are as before.
  await editor.perspective('Ownership')
  await expect(editor.perspectiveBadge('Online Shop')).toHaveCount(0)
  await expect.poll(() => editor.opacityOf(editor.element('Warehouse'))).toBe(1)
  expect(consoleErrors).toEqual([])
})
