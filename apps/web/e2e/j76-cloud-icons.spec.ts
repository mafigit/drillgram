import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J76 Draw with a cloud's own icons: docs/journeys.md#j76-draw-with-a-clouds-own-icons

test('J76 Each cloud has a library of its icons; a shape from it is its icon with the name under it', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Add shape' }).click()
  await page.getByRole('button', { name: 'More libraries' }).click()
  await expect(page.getByRole('tablist', { name: 'Shape libraries' }).getByRole('tab')).toHaveText([
    'Basic',
    'Flowchart',
    'C4',
    'Code',
    'Network',
    'AWS',
    'Azure',
    'Google Cloud',
    'Kubernetes',
    'Cloudflare',
    'UML',
    'UML state',
    'UML activity',
    'UML component',
    'UML deployment',
    'UML profile',
    'UML interaction overview',
    'SysML',
    'SysML action',
    'SysML state',
  ])
  await page.getByRole('tab', { name: 'AWS' }).click()
  const aws = page.getByRole('tabpanel')
  await expect(aws.getByRole('button', { name: 'Add Amazon EC2', exact: true })).toBeVisible()
  // Its group icons go on frames, not on boxes.
  await expect(aws.getByRole('button', { name: 'Add Virtual private cloud VPC', exact: true })).toHaveCount(0)

  // Found by name, it is a box that shows its icon large, the name under it.
  await page.getByRole('searchbox', { name: 'Search shapes' }).fill('lambda')
  await page.getByRole('list', { name: 'Shapes found' }).getByRole('listitem', { name: 'Add AWS Lambda (AWS)', exact: true }).click()
  const form = page.getByRole('form', { name: 'New box' })
  await expect(form.getByRole('combobox', { name: 'Shape' })).toHaveValue('icon')
  await form.getByRole('textbox', { name: 'Title' }).fill('Resize images')
  await page.keyboard.press('Enter')
  const lambda = editor.element('Resize images')
  await expect(lambda.getByTestId('card-shape')).toHaveAttribute('data-shape', 'icon')
  const icon = lambda.getByRole('img', { name: 'AWS Lambda' })
  await expect(icon).toBeVisible()
  await expect.poll(() => icon.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  const at = (await icon.boundingBox())!
  const name = (await lambda.getByText('Resize images', { exact: true }).boundingBox())!
  expect(at.width).toBeGreaterThanOrEqual(40)
  expect(at.y + at.height).toBeLessThanOrEqual(name.y + 1)
  expect(Math.abs(at.x + at.width / 2 - (name.x + name.width / 2))).toBeLessThan(4)
  // No outline until the card is selected.
  await editor.canvas.click({ position: { x: 5, y: 200 } })
  await expect(lambda.locator('.card-shape-outline')).toHaveCSS('stroke', 'none')

  await editor.addShape('Google Cloud', 'Cloud Run', 'API')
  await expect(editor.element('API').getByRole('img', { name: 'Cloud Run' })).toBeVisible()
  await editor.connect('API', 'Resize images', 'Sends uploads to')
  await page.reload()
  await expect(editor.element('Resize images').getByRole('img', { name: 'AWS Lambda' })).toBeVisible()
  await expect(editor.relationship('Sends uploads to')).toBeVisible()

  // The export draws each icon as a picture above its name.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  const drawn = await page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    const name = [...doc.querySelectorAll('text')].find((t) => t.textContent === 'Resize images')!
    const images = [...doc.querySelectorAll('image')].map((image) => ({ y: Number(image.getAttribute('y')), size: Number(image.getAttribute('width')) }))
    return { images, nameY: Number(name.getAttribute('y')) }
  }, svg)
  // The key draws each icon once more, small (J92): the cards' are the big ones.
  const onCards = drawn.images.filter((image) => image.size >= 40)
  expect(onCards).toHaveLength(2)
  expect(drawn.images).toHaveLength(4)
  expect(Math.min(...onCards.map((image) => image.y + image.size))).toBeLessThan(drawn.nameY)
  expect(consoleErrors).toEqual([])
})

test('J76 Any box can be an icon node: a dashed square until it has its icon', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const db = await editor.addElement('Box', 'Orders DB')
  await editor.openEditForm('Orders DB')
  const form = page.getByRole('form', { name: 'Edit box' })
  await editor.openBoxStyle(form)
  await form.getByRole('combobox', { name: 'Shape' }).selectOption({ label: 'Icon' })
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(db.getByTestId('card-shape')).toHaveAttribute('data-shape', 'icon')
  await expect(db.getByTestId('icon-placeholder')).toBeVisible()

  await editor.openIconPicker('Orders DB')
  await editor.iconPicker.getByRole('combobox', { name: 'Find an icon' }).fill('postgres')
  await editor.iconPicker.getByRole('option', { name: 'PostgreSQL', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(db.getByTestId('icon-placeholder')).toHaveCount(0)
  const icon = db.getByRole('img', { name: 'PostgreSQL' })
  expect((await icon.boundingBox())!.width).toBeGreaterThanOrEqual(40)
  expect(consoleErrors).toEqual([])
})
