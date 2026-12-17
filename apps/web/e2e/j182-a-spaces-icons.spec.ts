import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J182 A space's icons: docs/journeys.md#j182-a-spaces-icons
// Custom icon sets (#104): a space keeps a library of icon sets for all its workspaces, on the
// server. Picking one of its icons copies it into the workspace, so a workspace moved out of the
// space keeps its icons. With a server only: without one there are no spaces.

// A small set in Iconify's JSON form, made by hand: what `@iconify-json/*` packages hold.
const DEMO = JSON.stringify({
  prefix: 'demo',
  info: { name: 'Demo Icons', author: { name: 'Demo Studio' }, license: { title: 'MIT', spdx: 'MIT' } },
  width: 24,
  height: 24,
  icons: {
    house: { body: '<path d="M3 11L12 3l9 8v10H3z" fill="#2f6fde"/>' },
    gear: { body: '<circle cx="12" cy="12" r="8" fill="none" stroke="#444" stroke-width="3"/>' },
    leaf: { body: '<path d="M4 20C4 9 11 4 20 4c0 9-5 16-16 16z" fill="#2a9d4b"/>' },
  },
  aliases: { home: { parent: 'house' } },
})

test('J182 A set in a space is for all its workspaces, and a picked icon stays with the workspace', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server there are no spaces: J181 has the library of the browser.')
  await page.request.patch('/api/me', { data: { name: 'Ada' } })
  const benAccount = await newAccount('Ben')
  const home = new Home(page)
  await home.open()
  await home.newSpace('Platform')
  await home.addMember(benAccount.email, 'Editor')
  await page.getByRole('button', { name: 'New workspace in Platform', exact: true }).click()
  const naming = page.getByRole('dialog', { name: 'New workspace' })
  await naming.getByLabel('Name').fill('Checkout')
  await naming.getByRole('button', { name: 'Create' }).click()
  await expect(editor.canvas).toBeVisible()
  const checkout = page.url()

  // In a workspace of the space, the import fills the space's library: an Iconify set says its
  // name, licence and author itself.
  await editor.addElement('Software System', 'Storefront')
  await editor.openIconPicker('Storefront')
  await editor.iconPicker.getByRole('button', { name: 'Import icons…' }).click()
  const importing = page.getByRole('dialog', { name: 'Import icons' })
  await expect(importing).toContainText('the library of the space Platform')
  await importing.getByLabel('SVG files or an Iconify set').setInputFiles([{ name: 'icons.json', mimeType: 'application/json', buffer: Buffer.from(DEMO) }])
  await expect(importing.getByRole('status')).toHaveText('3 icons are ready: gear, house, leaf.')
  await expect(importing.getByLabel('Name of the set')).toHaveValue('Demo Icons')
  await expect(importing.getByLabel('Prefix')).toHaveValue('demo')
  await expect(importing.getByLabel('Licence')).toHaveValue('MIT')
  await expect(importing.getByLabel('Author')).toHaveValue('Demo Studio')
  await importing.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(importing).toHaveCount(0)
  await expect(editor.iconPicker.getByTestId('icon-set-details')).toHaveText('Demo Icons · MIT · by Demo Studio')
  await expect(editor.iconPicker.getByRole('option')).toHaveCount(3)
  // Nothing of it is in the workspace before an icon is picked.
  await expect(editor.iconPicker.getByRole('button', { name: 'Remove from the workspace' })).toHaveCount(0)
  await expect(editor.iconPicker.getByRole('button', { name: 'Remove from the space' })).toBeVisible()
  await page.keyboard.press('Escape')

  // Ben, an editor of the space, opens the workspace and finds the set there: it is the space's,
  // not Ada's browser's. He picks one of its icons for a box of his own.
  const ben = await browserOf(benAccount)
  await ben.page.goto(checkout)
  await ben.editor.addElement('Software System', 'Payments')
  await ben.editor.openIconPicker('Payments')
  await ben.editor.iconPicker.getByRole('group', { name: 'Icon set' }).getByRole('button', { name: 'Demo Icons' }).click()
  await ben.editor.iconPicker.getByRole('combobox', { name: 'Find an icon' }).fill('lea')
  await ben.editor.iconPicker.getByRole('option', { name: 'demo:leaf' }).click()
  await ben.page.keyboard.press('Escape')
  await expect(ben.editor.element('Payments').getByRole('img', { name: 'demo:leaf' })).toBeVisible()
  await expect(editor.element('Payments').getByRole('img', { name: 'demo:leaf' })).toBeVisible()

  // Ada moves the workspace out of the space: it keeps the icon, which is its own now.
  await home.open()
  await home.go('Browse')
  await home.moveToSpace(home.list('All workspaces'), 'Checkout', 'No space')
  await page.goto(checkout)
  const kept = editor.element('Payments').getByRole('img', { name: 'demo:leaf' })
  await expect(kept).toBeVisible()
  await expect.poll(() => kept.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  // Out of the space, its library is not offered any more: only what the workspace holds.
  await editor.openIconPicker('Storefront')
  await editor.iconPicker.getByRole('group', { name: 'Icon set' }).getByRole('button', { name: 'Demo Icons' }).click()
  await expect(editor.iconPicker.getByRole('option')).toHaveCount(1)
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
