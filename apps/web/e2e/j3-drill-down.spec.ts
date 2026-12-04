import { test, expect } from './fixtures.ts'

// J3 Open a box and go back: docs/journeys.md#j3-open-a-box-and-go-back
test('J3 Any box opens to the diagram inside it, and the breadcrumb leads back', async ({ editor }) => {
  await editor.open()
  await expect(editor.title).toHaveText('Overview')
  await editor.addElement('Software System', 'Online Shop')
  // The magnifier is grey while nothing is inside a box, green once something is.
  const GREEN = 'rgb(22, 163, 74)'
  await expect(editor.openButton('Online Shop')).not.toHaveCSS('color', GREEN)
  await expect(editor.openButton('Online Shop')).toHaveAccessibleName('Open Online Shop')
  await expect(editor.openButton('Online Shop').getByTestId('has-parts')).toHaveCount(0)
  // Big enough to press however small the diagram is shown (WCAG 2.5.8: 24 px).
  for (let out = 0; out < 3; out++) await editor.page.getByRole('button', { name: 'Zoom out' }).click()
  await expect.poll(async () => (await editor.openButton('Online Shop').boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(24)

  // Straight inside: the box is the frame there, not a card.
  await editor.drillDown('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.breadcrumb).toContainText('Online Shop')
  await expect(editor.boundary).toContainText('Online Shop')
  await expect(editor.element('Online Shop')).toHaveCount(0)
  await editor.addElement('Container', 'Web App')

  // Any kind inside any kind, as deep as wanted: a person in the container, a plain box in the person.
  await editor.drillDown('Web App')
  // A container's diagram names its system first (J93).
  await expect(editor.title).toHaveText('Web App')
  await editor.addElement('Person', 'Operator')
  await editor.drillDown('Operator')
  await expect(editor.title).toHaveText('Operator')
  await editor.addElement('Box', 'Checklist')
  await expect(editor.breadcrumb).toHaveText(/Overview.*Online Shop.*Web App.*Operator/)
  // Each way back can be pressed: no button of the top bar lies on it, on a tablet neither.
  for (const level of ['Overview', 'Online Shop', 'Web App']) {
    expect(await editor.reachable(editor.breadcrumb.getByRole('link', { name: level })), level).toBe(true)
  }

  await editor.backTo('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.element('Web App')).toBeVisible()
  await expect(editor.element('Operator')).toHaveCount(0)

  await editor.backTo('Overview')
  await expect(editor.title).toHaveText('Overview')
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.openButton('Online Shop')).toHaveCSS('color', GREEN)
  await expect(editor.element('Web App')).toHaveCount(0)
  // Not by colour alone: a mark on the magnifier, its name and the key say it too.
  await expect(editor.openButton('Online Shop')).toHaveAccessibleName('Open Online Shop, 1 part')
  await expect(editor.openButton('Online Shop').getByTestId('has-parts')).toBeVisible()
  await expect(editor.canvas.getByTestId('key-parts')).toHaveText('Has parts')

  // From the keyboard: the card with the focus shows it, Enter opens it and Alt+↑ goes back up.
  // Tab to its magnifier and back: focus that came by the keyboard, in every browser.
  await editor.element('Online Shop').focus()
  await editor.page.keyboard.press('Tab')
  await editor.page.keyboard.press('Shift+Tab')
  await expect(editor.element('Online Shop')).toBeFocused()
  await expect(editor.element('Online Shop')).toHaveCSS('outline-style', 'solid')
  await editor.page.keyboard.press('Enter')
  await expect(editor.title).toHaveText('Online Shop')
  await editor.page.keyboard.press('Alt+ArrowUp')
  await expect(editor.title).toHaveText('Overview')
})
