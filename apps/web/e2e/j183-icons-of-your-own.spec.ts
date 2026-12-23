import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import type { Browser } from './fixtures.ts'

// J183 Icons of your own: docs/journeys.md#j183-icons-of-your-own
// Custom icon sets (#104): SVG files become a set of this browser's library (the space's, J184,
// when the workspace is in one). A workspace holds only the icons put into it, so they go
// wherever it goes: a reload, a second person in the room, the export. Both builds.

// Two icons as an editor saves them: a declaration, a comment, a title, its own data, a style.
// One carries a script and an event handler, which the import leaves out.
const BILLING = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Drawn for Acme -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="24" height="24" viewBox="0 0 24 24" inkscape:version="1.3">
  <title>Billing</title>
  <script>window.ran = true</script>
  <rect x="2" y="4" width="20" height="16" rx="2" style="fill:#2f6fde" onload="window.ran = true"/>
  <path d="M6 10h12M6 14h8" stroke="#ffffff" stroke-width="2"/>
</svg>`
const SHIPPING = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 7h12v10H2zM14 10h4l4 4v3h-8z" fill="#e07b00"/></svg>`
const NOT_AN_ICON = `<html><body>Hello</body></html>`

test('J183 SVG files become a set: a card carries one of them, wherever the workspace goes', async ({ page, editor, browserOf, account, newAccount, server, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Billing')
  await editor.addElement('Software System', 'Shipping')

  // The picker imports SVG files as a set of this browser's own.
  await editor.openIconPicker('Billing')
  const picker = editor.iconPicker
  await picker.getByRole('button', { name: 'Import icons…' }).click()
  const importing = page.getByRole('dialog', { name: 'Import icons' })
  await expect(importing).toContainText("this browser's library")
  await importing.getByLabel('SVG files or an Iconify set').setInputFiles([
    { name: 'billing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(BILLING) },
    { name: 'Shipping.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SHIPPING) },
    { name: 'readme.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(NOT_AN_ICON) },
  ])
  // Read and cleaned off the page's thread: what comes, what is left out and why.
  await expect(importing.getByRole('status')).toHaveText('2 icons are ready: billing, shipping.')
  await expect(importing.getByRole('list', { name: 'Left out' })).toHaveText('readme.svg: This is no SVG.')
  await expect(importing).toContainText('cleaned')
  await importing.getByLabel('Name of the set').fill('Acme symbols')
  await expect(importing.getByLabel('Prefix')).toHaveValue('acme-symbols')
  await importing.getByLabel('Prefix').fill('acme')
  await importing.getByLabel('Licence').selectOption('Own work')
  await importing.getByLabel('Author').fill('Acme Ltd')
  const importButton = importing.getByRole('button', { name: 'Import', exact: true })
  const busy = await editor.recordAttribute(importButton, 'aria-busy')
  await importButton.click()
  await expect(importing).toHaveCount(0)
  expect(await busy()).toContain('true')

  // The set is a tab of its own, after the app's, with its licence and author.
  const tab = picker.getByRole('group', { name: 'Icon set' }).getByRole('button', { name: 'Acme symbols' })
  await expect(tab).toHaveAttribute('aria-pressed', 'true')
  await expect(picker.getByTestId('icon-set-details')).toHaveText('Acme symbols · Own work · by Acme Ltd')
  await expect(picker.getByRole('option')).toHaveCount(2)
  await picker.getByRole('option', { name: 'acme:shipping' }).hover()
  await expect(picker.getByTestId('icon-details')).toHaveText('acme:shipping · Acme symbols · Own work · by Acme Ltd')

  // Pressed, it goes into the workspace and onto the card, as one change.
  await picker.getByRole('option', { name: 'acme:billing' }).click()
  await page.keyboard.press('Escape')
  const icon = editor.element('Billing').getByRole('img', { name: 'acme:billing' })
  await expect(icon).toBeVisible()
  await expect.poll(() => icon.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  // Nothing of the file ran.
  expect(await page.evaluate(() => (window as { ran?: boolean }).ran)).toBeUndefined()

  // The workspace keeps it: after a reload it is there.
  await page.reload()
  await expect(editor.element('Billing').getByRole('img', { name: 'acme:billing' })).toBeVisible()

  // Somebody else in the room sees it, and can pick it, but not the icon that stayed in Ada's browser.
  let ben: Browser
  if (server) {
    const benAccount = await newAccount('Ben')
    await editor.addMember(benAccount.email, 'Editor')
    await page.keyboard.press('Escape')
    ben = await browserOf(benAccount)
    await ben.page.goto(page.url())
  } else {
    const link = await editor.share('Ada')
    ben = await browserOf(account)
    await ben.page.goto(link)
    await ben.editor.join('Ben')
  }
  const seen = ben.editor.element('Billing').getByRole('img', { name: 'acme:billing' })
  await expect(seen).toBeVisible()
  await expect.poll(() => seen.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  await ben.editor.openIconPicker('Shipping')
  await ben.editor.iconPicker.getByRole('group', { name: 'Icon set' }).getByRole('button', { name: 'Acme symbols' }).click()
  await expect(ben.editor.iconPicker.getByRole('option')).toHaveCount(1)
  await ben.editor.iconPicker.getByRole('option', { name: 'acme:billing' }).click()
  await ben.page.keyboard.press('Escape')
  await expect(editor.element('Shipping').getByRole('img', { name: 'acme:billing' })).toBeVisible()

  // The export carries the picture, and says whose it is and under what licence.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toMatch(/<image [^>]*href="data:image\/svg\+xml/)
  expect(svg).toMatch(/<metadata>[^]*acme:billing[^]*Acme symbols[^]*Own work[^]*Acme Ltd[^]*<\/metadata>/)
  expect(svg).not.toContain('<script')

  // Removed from the workspace, the set goes; the cards show a placeholder with the icon's name.
  await editor.openIconPicker('Billing')
  await picker.getByRole('group', { name: 'Icon set' }).getByRole('button', { name: 'Acme symbols' }).click()
  await picker.getByRole('button', { name: 'Remove from the workspace' }).click()
  await page.keyboard.press('Escape')
  const missing = editor.element('Billing').getByTestId('icon-missing')
  await expect(missing).toBeVisible()
  await expect(missing).toHaveAttribute('title', 'acme:billing: not in this workspace any more')
  await expect(ben.editor.element('Shipping').getByTestId('icon-missing')).toBeVisible()
  // Undo brings it back.
  await editor.undo()
  await expect(editor.element('Billing').getByRole('img', { name: 'acme:billing' })).toBeVisible()
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J183 What cannot come says so on a card', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Billing')
  await editor.openIconPicker('Billing')
  await editor.iconPicker.getByRole('button', { name: 'Import icons…' }).click()
  const importing = page.getByRole('dialog', { name: 'Import icons' })
  await importing.getByLabel('SVG files or an Iconify set').setInputFiles([{ name: 'readme.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(NOT_AN_ICON) }])
  await expect(importing.getByRole('list', { name: 'Left out' })).toHaveText('readme.svg: This is no SVG.')
  await expect(importing.getByRole('button', { name: 'Import', exact: true })).toBeDisabled()

  // A prefix of the app's own sets is refused at its field.
  await importing.getByLabel('SVG files or an Iconify set').setInputFiles([{ name: 'billing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(BILLING) }])
  await expect(importing.getByRole('status')).toHaveText('1 icon is ready: billing.')
  await importing.getByLabel('Name of the set').fill('Ours')
  await importing.getByLabel('Prefix').fill('aws')
  await importing.getByLabel('Licence').selectOption('Own work')
  await expect(importing.getByText('The prefix "aws" is that of one of the app\'s own sets.')).toBeVisible()
  await expect(importing.getByRole('button', { name: 'Import', exact: true })).toBeDisabled()
  await importing.getByLabel('Prefix').fill('ours')
  await importing.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(importing).toHaveCount(0)

  // Another set under a prefix the library holds: said at the fields, as what was typed is wrong.
  await editor.iconPicker.getByRole('button', { name: 'Import icons…' }).click()
  await importing.getByLabel('SVG files or an Iconify set').setInputFiles([{ name: 'shipping.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SHIPPING) }])
  await importing.getByLabel('Name of the set').fill('Others')
  await importing.getByLabel('Prefix').fill('ours')
  await importing.getByLabel('Licence').selectOption('MIT')
  await expect(importing.getByText('The library holds another set with the prefix "ours": Ours, Own work.')).toBeVisible()
  await expect(importing.getByRole('button', { name: 'Import', exact: true })).toBeDisabled()
  // Under a prefix of its own, it comes in.
  await importing.getByLabel('Prefix').fill('others')
  await importing.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(importing).toHaveCount(0)
  await expect(editor.iconPicker.getByTestId('icon-set-details')).toHaveText('Others · MIT')
  expect(consoleErrors).toEqual([])
})

test('J183 The placeholder of an icon that went is as large as the icon was, beside a code element\'s name too', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Add shape' }).click()
  await editor.pickLibrary('Code')
  await page.getByRole('button', { name: 'Add Rust', exact: true }).click()
  await page.getByRole('form', { name: 'New code' }).getByRole('textbox', { name: 'Title' }).fill('Invoice')
  await page.keyboard.press('Enter')
  await editor.openIconPicker('Invoice')
  await editor.iconPicker.getByRole('button', { name: 'Import icons…' }).click()
  const importing = page.getByRole('dialog', { name: 'Import icons' })
  await importing.getByLabel('SVG files or an Iconify set').setInputFiles([{ name: 'billing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(BILLING) }])
  await expect(importing.getByRole('status')).toHaveText('1 icon is ready: billing.')
  await importing.getByLabel('Name of the set').fill('Acme symbols')
  await importing.getByLabel('Prefix').fill('acme')
  await importing.getByLabel('Licence').selectOption('Own work')
  await importing.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(importing).toHaveCount(0)
  await editor.iconPicker.getByRole('option', { name: 'acme:billing' }).click()
  const icon = editor.element('Invoice').getByRole('img', { name: 'acme:billing' })
  await expect.poll(() => icon.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  const was = (await icon.boundingBox())!

  await editor.iconPicker.getByRole('button', { name: 'Remove from the workspace' }).click()
  await page.keyboard.press('Escape')
  const missing = editor.element('Invoice').getByTestId('icon-missing')
  await expect(missing).toBeVisible()
  const is = (await missing.boundingBox())!
  expect(is.width).toBeCloseTo(was.width, 0)
  expect(is.height).toBeCloseTo(was.height, 0)
  expect(consoleErrors).toEqual([])
})
