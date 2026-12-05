import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'

// J128 Hints wait until a card is done, and C4's only in C4: docs/journeys.md#j128-hints-wait-until-a-card-is-done-and-c4s-only-in-c4

/** The page's clock now, in ms: the fixtures' clock, which runs. */
const now = (page: Page) => page.evaluate(() => Date.now())

/** Note each name the count of hints takes, with the page's time it took it. */
async function recordCount(page: Page): Promise<() => Promise<[number, string][]>> {
  const seen = await page.evaluateHandle(() => {
    const values: [number, string][] = []
    const said = () =>
      [...document.querySelectorAll('button[aria-label]')].map((b) => b.getAttribute('aria-label')!).find((name) => /^(\d+ hints?|No hints|Hints off)$/.test(name)) ?? ''
    let last = said()
    new MutationObserver(() => {
      const name = said()
      if (name !== last) values.push([Date.now(), (last = name)])
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label'] })
    return values
  })
  return () => seen.jsonValue()
}

/** When the count first said this. */
async function firstSaid(values: () => Promise<[number, string][]>, name: string): Promise<number> {
  const at = (await values()).find(([, said]) => said === name)
  if (!at) throw new Error(`The count never said "${name}"`)
  return at[0]
}

const HOLD = 2000
// What the page's timers may take beyond the wait: a frame or two, and the worker's answer.
const SLACK = 100

test('J128 C4 hints only in C4; a new card, a card just changed and a new line wait a moment before theirs show', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop')

  // In "Any shapes" C4's rules say nothing: no count. Picking C4 brings Shop's hint.
  await editor.setNotation('C4 diagram')
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await editor.setNotation('Any shapes')
  await expect(editor.hintCount).toHaveCount(0)
  await editor.setNotation('C4 diagram')
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')

  // A new card: its hint once the form has closed and a few quiet seconds have passed.
  let values = await recordCount(page)
  await editor.pickShape('Software System')
  await page.getByRole('textbox', { name: 'Title' }).fill('Payments')
  const added = await now(page)
  await page.keyboard.press('Enter')
  await expect(editor.element('Payments')).toBeVisible()
  await expect(editor.hintCount).toHaveAccessibleName('2 hints')
  expect(await firstSaid(values, '2 hints')).toBeGreaterThanOrEqual(added + HOLD - SLACK)

  // A description clears Shop's hint at once; taken out again, the hint waits as a new card's.
  await editor.openEditForm('Shop')
  let form = page.getByRole('form', { name: 'Edit software system' })
  await form.getByRole('textbox', { name: 'Description' }).fill('Sells books')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  values = await recordCount(page)
  await editor.openEditForm('Shop')
  form = page.getByRole('form', { name: 'Edit software system' })
  await form.getByRole('textbox', { name: 'Description' }).fill('')
  const saved = await now(page)
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(editor.hintCount).toHaveAccessibleName('2 hints')
  expect(await firstSaid(values, '2 hints')).toBeGreaterThanOrEqual(saved + HOLD - SLACK)

  // A line: not while its form is open, and a moment after it closed.
  values = await recordCount(page)
  await editor.element('Shop').getByTestId('connection-handle').dragTo(editor.element('Payments'))
  const label = page.getByRole('textbox', { name: 'Relationship label' })
  await expect(label).toBeFocused()
  const closed = await now(page)
  await label.press('Escape')
  await expect(editor.hintCount).toHaveAccessibleName('3 hints')
  expect(await firstSaid(values, '3 hints')).toBeGreaterThanOrEqual(closed + HOLD - SLACK)
  // A hint shown stays: the count went only up.
  expect((await values()).map(([, said]) => said)).toEqual(['3 hints'])
  expect(consoleErrors).toEqual([])
})
