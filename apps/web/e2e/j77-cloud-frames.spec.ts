import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J77 Frames as a cloud draws them: docs/journeys.md#j77-frames-as-a-cloud-draws-them

test('J77 A frame takes the style of a cloud: its colour, its line and its icon', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  for (const name of ['Web', 'Worker', 'Mail']) await editor.addElement('Box', name)
  // Lower down, so that the frames' names stand clear of the tabs at the top of the canvas.
  for (const name of ['Web', 'Worker', 'Mail']) await editor.move(name, { x: 0, y: 200 })

  // The form offers the frames of each cloud, in groups.
  await editor.element('Web').click()
  await editor.selectAlso('Worker')
  await page.getByRole('button', { name: 'Group', exact: true }).click()
  const form = page.getByRole('form', { name: 'Group the selection' })
  const style = form.getByRole('combobox', { name: 'Style' })
  expect(await style.locator('optgroup').evaluateAll((all) => all.map((g) => g.getAttribute('label')))).toEqual(['AWS', 'Google Cloud', 'Azure', 'Kubernetes', 'UML'])
  expect(await style.locator('optgroup[label="AWS"] option').allTextContents()).toEqual([
    'AWS Cloud',
    'AWS account',
    'Region',
    'Availability Zone',
    'VPC',
    'Public subnet',
    'Private subnet',
    'Security group',
    'Auto Scaling group',
    'Corporate data center',
  ])
  await style.selectOption({ label: 'Public subnet' })
  // No title: the frame is named after its style.
  await form.getByRole('button', { name: 'Group', exact: true }).click()

  const subnet = editor.group('Public subnet')
  await expect(subnet).toHaveAttribute('data-style', 'awsPublicSubnet')
  await expect.poll(async () => (await editor.frameLook(subnet)).dashed).toBe(false)
  await expect.poll(async () => (await editor.frameLook(subnet)).line).toBe('rgb(122, 161, 22)')
  const icon = subnet.getByRole('img', { name: 'Public subnet' })
  await expect(icon).toBeVisible()
  await editor.expectIconDrawn(subnet, 'Public subnet', /public.subnet/i)
  const name = (await subnet.getByRole('button', { name: 'Group Public subnet', exact: true }).boundingBox())!
  expect((await icon.boundingBox())!.x).toBeLessThan(name.x + 4)
  await expect(editor.key).toContainText('Public subnet')

  // Changed in its form, kept, undone.
  await subnet.getByRole('button', { name: 'Group Public subnet', exact: true }).dblclick()
  const edit = page.getByRole('form', { name: 'Edit the group' })
  await expect(edit.getByRole('combobox', { name: 'Style' })).toHaveValue('awsPublicSubnet')
  await edit.getByRole('combobox', { name: 'Style' }).selectOption({ label: 'Private subnet' })
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(editor.groups.first()).toHaveAttribute('data-style', 'awsPrivateSubnet')
  await expect.poll(async () => (await editor.frameLook(editor.groups.first())).line).toBe('rgb(0, 164, 166)')
  await editor.undo()
  await expect(editor.groups.first()).toHaveAttribute('data-style', 'awsPublicSubnet')
  await editor.redo()
  await expect(editor.groups.first()).toHaveAttribute('data-style', 'awsPrivateSubnet')
  await page.reload()
  await expect(editor.groups.first()).toHaveAttribute('data-style', 'awsPrivateSubnet')

  // The export draws it the same: its colour and its icon.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  const drawn = await page.evaluate((text) => {
    const frame = new DOMParser().parseFromString(text, 'image/svg+xml').querySelector('[data-group]')!
    return { stroke: frame.querySelector('rect')!.getAttribute('stroke'), icon: frame.querySelectorAll('image').length }
  }, svg)
  expect(drawn).toEqual({ stroke: '#00a4a6', icon: 1 })

  // Kubernetes draws a namespace with a dashed line.
  await editor.groupCards(['Mail'], 'jobs')
  await editor.group('jobs').getByRole('button', { name: 'Group jobs', exact: true }).dblclick()
  await edit.getByRole('combobox', { name: 'Style' }).selectOption({ label: 'Namespace' })
  await edit.getByRole('button', { name: 'Save' }).click()
  const jobs = editor.group('jobs')
  await expect(jobs).toHaveAttribute('data-style', 'k8sNamespace')
  await expect.poll(async () => (await editor.frameLook(jobs)).dashed).toBe(true)
  await expect(jobs.getByRole('img', { name: 'Namespace' })).toBeVisible()
  await expect(editor.key).toContainText('Namespace')
  expect(consoleErrors).toEqual([])
})

test('J77 The bar over a card in a frame lies over none of the frame\'s buttons: its name opens with a finger', async ({ editor, page, hasTouch, consoleErrors }) => {
  test.skip(!hasTouch, 'The bar over a selected card is for a finger zoomed far out: the tablet project')
  await editor.open()
  await editor.addElement('Box', 'Mail')
  await editor.move('Mail', { x: 0, y: 200 })
  await editor.groupCards(['Mail'], 'jobs')
  // Zoomed far out the bar over a selected card comes: over the card it lay over the frame's name
  // and its button that takes the frame away (#57).
  const bar = page.getByRole('toolbar', { name: 'Selected card' })
  for (let press = 0; press < 3; press++) await page.getByRole('button', { name: 'Zoom out' }).tap()
  await editor.element('Mail').tap()
  await expect(bar).toBeVisible()
  const controls = editor.group('jobs').getByRole('button')
  await expect(controls.first()).toBeVisible()
  await expect(async () => {
    for (const control of await controls.all()) expect(await editor.apart(bar, control), `the bar lies over "${await control.getAttribute('aria-label')}"`).toBe(true)
  }).toPass()
  await editor.group('jobs').getByRole('button', { name: 'Group jobs', exact: true }).dblclick()
  await expect(page.getByRole('form', { name: 'Edit the group' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J77 A frame that comes around a card under the bar over it: the bar is off the frame\'s buttons before they are seen', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Box', 'Mail')
  await editor.move('Mail', { x: 0, y: 200 })
  for (let press = 0; press < 3; press++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await editor.element('Mail').click()
  await expect(page.getByRole('toolbar', { name: 'Selected card' })).toBeVisible()
  // The bar stood over the frame's new name until it was next looked after: the second press of a
  // double click there went to its "Open". What a frame shows is read once that is painted.
  const seen = await editor.barOverFrames()
  await editor.groupCards(['Mail'], 'jobs')
  await expect.poll(async () => (await seen()).length).toBeGreaterThan(30)
  expect((await seen()).filter((under) => under !== '')).toEqual([])
  await editor.group('jobs').getByRole('button', { name: 'Group jobs', exact: true }).dblclick()
  await expect(page.getByRole('form', { name: 'Edit the group' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J77 A frame that a redo brings back around a selected card: the bar is off its buttons before they are seen', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  // One frame stays, so that the key says no more with the other one.
  for (const name of ['Web', 'Mail']) await editor.addElement('Box', name)
  for (const name of ['Web', 'Mail']) await editor.move(name, { x: 0, y: 200 })
  await editor.groupCards(['Web'], 'pages')
  await editor.groupCards(['Mail'], 'jobs')
  await editor.undo()
  await expect(editor.group('jobs')).toHaveCount(0)
  for (let press = 0; press < 3; press++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await editor.element('Mail').click()
  await expect(page.getByRole('toolbar', { name: 'Selected card' })).toBeVisible()
  // No form closes, and the card and the panels stay as they are: only the frame is new. The bar stayed over its name for good.
  const seen = await editor.barOverFrames()
  await editor.redo()
  await expect.poll(async () => (await seen()).length).toBeGreaterThan(30)
  expect((await seen()).filter((under) => under !== '')).toEqual([])
  await editor.group('jobs').getByRole('button', { name: 'Group jobs', exact: true }).dblclick()
  await expect(page.getByRole('form', { name: 'Edit the group' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})
