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

  // Straight inside: the box is the frame there, not a card.
  await editor.drillDown('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.breadcrumb).toContainText('Online Shop')
  await expect(editor.boundary).toContainText('Online Shop')
  await expect(editor.element('Online Shop')).toHaveCount(0)
  // Empty, it says what is missing and how to give it parts.
  await expect(editor.page.getByText('Nothing inside "Online Shop" yet. "Add shape" below gives it parts.')).toBeVisible()
  await editor.addElement('Container', 'Web App')

  // Any kind inside any kind, as deep as wanted: a person and a plain box in the container, a box
  // in the box. A person is someone, not a thing with parts: it does not open.
  await editor.drillDown('Web App')
  // A container's diagram names its system first (J93).
  await expect(editor.title).toHaveText('Web App')
  await editor.addElement('Person', 'Operator')
  await expect(editor.element('Operator').getByRole('button', { name: /^Open/ })).toHaveCount(0)
  await editor.addElement('Box', 'Runbook')
  await editor.drillDown('Runbook')
  await expect(editor.title).toHaveText('Runbook')
  await editor.addElement('Box', 'Checklist')
  await expect(editor.breadcrumb).toHaveText(/Overview.*Online Shop.*Web App.*Runbook/)
  // Each way back can be pressed: no button of the top bar lies on it, on a tablet neither.
  for (const level of ['Overview', 'Online Shop', 'Web App']) {
    expect(await editor.reachable(editor.breadcrumb.getByRole('link', { name: level })), level).toBe(true)
  }

  await editor.backTo('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  await expect(editor.element('Web App')).toBeVisible()
  await expect(editor.element('Runbook')).toHaveCount(0)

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
  // In the ink of the page, 2 px of the screen however the diagram is zoomed (WCAG 1.4.11: 3:1).
  const ring = await editor.element('Online Shop').evaluate((card) => {
    const probe = document.body.appendChild(document.createElement('span'))
    probe.style.color = 'var(--foreground)'
    const ink = getComputedStyle(probe).color
    probe.remove()
    const zoom = Number(getComputedStyle(card.closest('.vue-flow')!).getPropertyValue('--zoom'))
    return { ink, colour: getComputedStyle(card).outlineColor, onScreen: Math.round(parseFloat(getComputedStyle(card).outlineWidth) * zoom * 10) / 10 }
  })
  expect(ring.colour).toBe(ring.ink)
  expect(ring.onScreen).toBeCloseTo(2, 0)
  await editor.page.keyboard.press('Enter')
  await expect(editor.title).toHaveText('Online Shop')
  await editor.page.keyboard.press('Alt+ArrowUp')
  await expect(editor.title).toHaveText('Overview')
})

test('J3 A box with nothing inside opens fitted, its frame out of the corner and clear of the title', async ({ editor, page }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Load an example' }).click()
  await expect(editor.element('Recommendations')).toBeVisible()
  await editor.drillDown('Recommendations')
  await expect(editor.title).toHaveText('Recommendations')
  // The frame is out of the top left corner the Overview's zoom left it in, nothing under the title.
  const canvas = (await editor.canvas.boundingBox())!
  await expect
    .poll(async () => {
      const frame = (await editor.boundary.boundingBox())!
      return frame.x + frame.width / 2 > canvas.x + canvas.width / 4 && frame.y + frame.height / 2 > canvas.y + canvas.height / 4
    })
    .toBe(true)
  expect(await editor.outOfSight(await editor.cards.all(), { title: page.getByRole('heading', { level: 2 }) })).toEqual([])
})
