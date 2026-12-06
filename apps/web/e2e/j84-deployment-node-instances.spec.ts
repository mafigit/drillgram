import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J84 A deployment node says how many instances it runs:
// docs/journeys.md#j84-a-deployment-node-says-how-many-instances-it-runs
test('J84 A deployment node says how many instances it runs, on its card and its frame', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addView('Deployment', { empty: true })
  await editor.pickShape('Deployment Node')
  const form = page.getByRole('form', { name: 'New deployment node' })
  await form.getByRole('textbox', { name: 'Technology' }).fill('Docker')
  await form.getByRole('textbox', { name: 'Instances' }).fill('1..10')
  await form.getByRole('textbox', { name: 'Title' }).fill('Backend container')
  await page.keyboard.press('Enter')
  const node = editor.element('Backend container')
  await expect(node.getByTestId('card-type')).toHaveText('Deployment node: Docker')
  await expect(node.getByTestId('card-instances')).toHaveText('x1..10')
  // The type keeps clear of the count: its text ends before the count begins.
  const clear = await node.evaluate((card) => {
    const type = card.querySelector('[data-testid="card-type"]')!
    const count = card.querySelector('[data-testid="card-instances"]')!
    const end = type.getBoundingClientRect().right - parseFloat(getComputedStyle(type).paddingRight)
    return end <= count.getBoundingClientRect().left
  })
  expect(clear).toBe(true)
  // The key says what the count means, its sign as wide as the count, beside its words, not over them.
  const instances = editor.keyPanel.getByRole('listitem').filter({ hasText: 'Number of instances' })
  await expect(instances.getByTestId('key-sign')).toHaveText('x1..10')
  expect(await editor.apart(instances.getByTestId('key-sign'), instances.getByText('Number of instances'))).toBe(true)
  expect(await instances.getByTestId('key-sign').evaluate((sign) => sign.scrollWidth <= sign.clientWidth), 'the count fits its sign').toBe(true)

  // No other kind has instances.
  await editor.pickShape('Container')
  await expect(page.getByRole('textbox', { name: 'Instances' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // Changed in its form; the frame of the opened node says it too.
  await editor.openEditForm('Backend container')
  const edit = page.getByRole('form', { name: 'Edit deployment node' })
  await expect(edit.getByRole('textbox', { name: 'Instances' })).toHaveValue('1..10')
  await edit.getByRole('textbox', { name: 'Instances' }).fill('3')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(node.getByTestId('card-instances')).toHaveText('x3')
  await editor.drillDown('Backend container')
  await expect(editor.boundaryName).toContainText('x3')
  await editor.backTo('Overview')
  await editor.views.nth(1).click()

  // The exports.
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toContain('"Backendcontainer": "Backend container\\n[Deployment Node: Docker] x3"')
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('x3')

  // Kept; cleared as one change.
  await page.reload()
  await expect(node.getByTestId('card-instances')).toHaveText('x3')
  await editor.openEditForm('Backend container')
  await edit.getByRole('textbox', { name: 'Instances' }).fill('')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(node.getByTestId('card-instances')).toHaveCount(0)
  await editor.undo()
  await expect(node.getByTestId('card-instances')).toHaveText('x3')
  expect(consoleErrors).toEqual([])
})
