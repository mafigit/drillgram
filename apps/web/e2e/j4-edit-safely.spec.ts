import { test, expect } from './fixtures.ts'

// J4 Edit safely: docs/journeys.md#j4-edit-safely
test('J4 Rename, move and delete can each be undone and redone', async ({ editor }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop')

  await editor.rename('Shop', 'Online Shop')
  await expect(editor.element('Online Shop')).toBeVisible()
  await editor.undo()
  await expect(editor.element('Shop')).toBeVisible()
  await editor.redo()
  await expect(editor.element('Online Shop')).toBeVisible()

  const place = () => editor.element('Online Shop').boundingBox()
  const before = await place()
  await editor.move('Online Shop', { x: 120, y: 80 })
  await expect.poll(place).not.toEqual(before)
  const moved = await place()
  await editor.undo()
  await expect.poll(place).toEqual(before)
  await editor.redo()
  await expect.poll(place).toEqual(moved)

  await editor.delete('Online Shop')
  await expect(editor.element('Online Shop')).toHaveCount(0)
  await editor.undo()
  await expect(editor.element('Online Shop')).toBeVisible()
  await editor.redo()
  await expect(editor.element('Online Shop')).toHaveCount(0)
})

test('J4 Undo and redo by keyboard', async ({ page, editor }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop')
  // The buttons name the keys of this computer: the command key on a Mac.
  const mod = await page.evaluate(() => (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'))
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveAttribute('title', `Undo (${mod}+Z)`)
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toHaveAttribute('title', `Redo (${mod}+Shift+Z)`)

  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor.element('Shop')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(editor.element('Shop')).toBeVisible()
})

// WCAG 2.2 AA, 1.4.11 (#94): the keyboard's place on the chrome is seen at 3:1, light and dark.
test('J4 The keyboard focus shows on the header and the toolbar', async ({ page, editor }) => {
  const controls = [
    ['Search', page.getByRole('button', { name: 'Search', exact: true })],
    ['History', page.getByRole('button', { name: 'History', exact: true })],
    ['Structure', page.getByRole('tab', { name: 'Structure', exact: true })],
    ['Add shape', page.getByRole('button', { name: 'Add shape' })],
  ] as const
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await editor.open()
    for (const [name, control] of controls) {
      await editor.tabTo(control)
      const { ratio, width } = await editor.focusRing()
      expect(ratio, `${scheme}: ${name}`).toBeGreaterThanOrEqual(3)
      expect(width, `${scheme}: ${name}`).toBeGreaterThanOrEqual(2)
    }
  }
})
