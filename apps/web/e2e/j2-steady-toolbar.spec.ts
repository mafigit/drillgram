import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

// J2 First diagram, step 8: docs/journeys.md#j2-first-diagram
// The toolbar's buttons stay where they are while a card is selected and let go, on every
// screen: three of a desktop, a tablet held upright and sideways, a phone. A file of its own, so
// that the phone project runs it too (the other J2 journeys are for wider screens).

type Device = 'desktop' | 'tablet' | 'phone'
const deviceOf = (project: string): Device => (project === 'tablet' ? 'tablet' : project === 'phone' ? 'phone' : 'desktop')

const SCREENS: { name: string; on: Device; size?: { width: number; height: number } }[] = [
  { name: 'a desktop at 1024x768', on: 'desktop', size: { width: 1024, height: 768 } },
  { name: 'a desktop at 1280x720', on: 'desktop', size: { width: 1280, height: 720 } },
  { name: 'a desktop at 1440x900', on: 'desktop', size: { width: 1440, height: 900 } },
  // The project's own screen: an iPad Pro 11 held upright.
  { name: 'a tablet held upright', on: 'tablet' },
  { name: 'a tablet held sideways', on: 'tablet', size: { width: 1194, height: 834 } },
  { name: 'a phone', on: 'phone' },
]

/** Where each button of the toolbar stands, by its name. */
async function placesOf(toolbar: Locator): Promise<Map<string, number>> {
  const places = await toolbar.getByRole('button').filter({ visible: true }).evaluateAll((buttons) =>
    // Its name, not the word a phone shows under its sign (J177).
    buttons.map((button) => [button.getAttribute('aria-label') ?? [...button.childNodes].filter((node) => !(node instanceof Element && node.classList.contains('tool-word'))).map((node) => node.textContent).join('').trim(), button.getBoundingClientRect().x] as const),
  )
  return new Map(places)
}

/** The buttons that stood in `before` and stand elsewhere now, or are gone: their names and by how much. */
async function moved(toolbar: Locator, before: Map<string, number>): Promise<string[]> {
  const now = await placesOf(toolbar)
  return [...before].flatMap(([name, x]) => {
    const at = now.get(name)
    return at === undefined ? [`${name} is gone`] : Math.abs(at - x) > 0.5 ? [`${name} by ${(at - x).toFixed(1)} px`] : []
  })
}

for (const screen of SCREENS) {
  test(`J2 The toolbar's buttons stay where they are when a card is selected: ${screen.name}`, async ({ page, editor, hasTouch }, info) => {
    test.skip(deviceOf(info.project.name) !== screen.on, `For ${screen.on === 'desktop' ? 'a desktop' : `the ${screen.on} project`}`)
    if (screen.size) await page.setViewportSize(screen.size)
    const press = (target: Locator) => (hasTouch ? target.tap() : target.click())
    await editor.open()
    await editor.addElement('Software System', 'Online Shop')
    await editor.clickCanvas()
    await expect(editor.element('Online Shop')).not.toHaveClass(/selected/)
    const toolbar = page.getByRole('toolbar', { name: 'Diagram tools' })
    const before = await placesOf(toolbar)
    expect(before.has('Add shape')).toBe(true)

    await press(editor.element('Online Shop'))
    await expect(editor.element('Online Shop')).toHaveClass(/selected/)
    await expect(toolbar.getByRole('button', { name: 'Delete' })).toBeEnabled()
    await expect.poll(() => moved(toolbar, before)).toEqual([])

    // Let go again, nothing moves either.
    await editor.clickCanvas()
    await expect(editor.element('Online Shop')).not.toHaveClass(/selected/)
    await expect.poll(() => moved(toolbar, before)).toEqual([])

    // A card in a frame offers to take it out of there: the toolbar keeps its buttons where they were then too.
    await editor.groupCards(['Online Shop'], 'prod')
    await expect(editor.groups).toHaveCount(1)
    await editor.clickCanvas()
    await press(editor.element('Online Shop'))
    await expect(editor.element('Online Shop')).toHaveClass(/selected/)
    await expect.poll(() => moved(toolbar, before)).toEqual([])
    // The toolbar keeps to the screen, clear of the zoom buttons.
    expect(await editor.onScreen(toolbar)).toBe(true)
    const [bar, zoom] = [(await toolbar.boundingBox())!, (await page.getByRole('button', { name: 'Zoom out' }).boundingBox())!]
    const apart = bar.x + bar.width <= zoom.x || bar.y + bar.height <= zoom.y || zoom.y + zoom.height <= bar.y
    expect(apart).toBe(true)
  })
}

test('J2 With nothing selected, Group and Delete are in the toolbar but cannot be pressed, and say why', async ({ page, editor }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.clickCanvas()
  const toolbar = page.getByRole('toolbar', { name: 'Diagram tools' })
  const [group, remove] = [toolbar.getByRole('button', { name: 'Group', exact: true }), toolbar.getByRole('button', { name: 'Delete' })]
  await expect(group).toBeDisabled()
  await expect(group).toHaveAttribute('title', /^Select the cards to put in a frame/)
  await expect(remove).toBeDisabled()
  await expect(remove).toHaveAttribute('title', /^Select the cards to delete/)

  await editor.element('Online Shop').click()
  await expect(group).toBeEnabled()
  await expect(remove).toBeEnabled()
  // Delete says what it is: in the destructive colour, not as Group is.
  const red = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'))
    probe.style.color = 'var(--destructive)'
    const colour = getComputedStyle(probe).color
    probe.remove()
    return colour
  })
  await expect(remove).toHaveCSS('color', red)
})
