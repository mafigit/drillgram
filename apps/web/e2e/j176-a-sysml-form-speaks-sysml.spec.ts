import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

/** A robot of our own (J152's): a package of definitions, the robot's parts typed by them and connected through their ports. */
const ROBOT = `package Robots {
    port def PowerPort;
    part def Supply {
        port pwrOut : PowerPort;
    }
    part def Robot {
        part supply : Supply;
    }
}
`

/** Its whole text fits in the field: what a field or a list shows is not cut (`text`: its chosen option's, else its placeholder). */
const readsWhole = (field: Locator) =>
  field.evaluate((element: HTMLInputElement | HTMLSelectElement) => {
    const style = getComputedStyle(element)
    const context = document.createElement('canvas').getContext('2d')!
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const text = element instanceof HTMLSelectElement ? element.selectedOptions[0]!.text : element.value || element.placeholder
    // A list keeps room for its arrow on the right.
    const arrow = element instanceof HTMLSelectElement ? 16 : 0
    return context.measureText(text).width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) - arrow <= element.clientWidth + 0.5
  })

/** A field has a label that shows over it, not only a placeholder that typing takes away. */
const labelShown = (field: Locator) =>
  field.evaluate((element: HTMLInputElement) => [...(element.labels ?? [])].some((label) => label.textContent!.trim() !== '' && label.getBoundingClientRect().height > 0))

// J176 A SysML form speaks SysML: docs/journeys.md#j176-a-sysml-form-speaks-sysml
test('J176 The form of a SysML box says what it is first, names each field over it and cuts no word', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addSysml('Part', 'engine', { type: 'Engine' })
  await editor.openEditForm('engine')

  // Its title says what it is in SysML, not "box".
  const form = page.getByRole('form', { name: 'Edit part' })
  await expect(form).toBeVisible()
  // What it is, the first thing after its title, in groups: not a list of every metaclass under "Style".
  const kind = form.getByRole('combobox', { name: 'SysML kind' })
  await expect(kind).toBeVisible()
  await expect(kind).toHaveValue('PartUsage')
  expect(await kind.locator('optgroup').evaluateAll((groups) => groups.map((group) => group.getAttribute('label')))).toEqual(['Structure', 'Interconnection', 'Requirements', 'Cases and occurrences', 'Behaviour'])
  await expect(form.getByRole('button', { name: 'Style', exact: true })).toHaveCount(0)

  // Each field says its name over it: once typed in, a placeholder says nothing.
  const sysml = form.getByRole('group', { name: 'SysML', exact: true })
  for (const name of ['Type', 'Multiplicity', 'Short name', 'Doc']) expect(await labelShown(sysml.getByRole('textbox', { name, exact: true })), name).toBe(true)
  const direction = sysml.getByRole('combobox', { name: 'Direction' })
  expect(await labelShown(direction)).toBe(true)
  expect(await readsWhole(direction), 'the direction reads whole').toBe(true)
  await form.getByRole('button', { name: 'Cancel' }).click()

  // A line between two parts asks what SysML asks of it, not C4's purpose and technology.
  await editor.addSysml('Part', 'tank', { type: 'Tank' })
  await editor.connectionHandle('tank').dragTo(editor.element('engine'))
  const name = page.getByRole('textbox', { name: 'Relationship label' })
  await expect(name).toBeVisible()
  expect(await name.evaluate((field: HTMLInputElement) => field.labels![0]!.textContent!.trim())).toBe('Name')
  await expect(name).not.toHaveAttribute('placeholder', /orders/)
  await expect(page.getByRole('textbox', { name: 'Relationship technology' })).toHaveCount(0)
  await editor.openLineStyle()
  const relationship = page.getByRole('combobox', { name: 'SysML relationship' })
  expect(await labelShown(relationship)).toBe(true)
  await relationship.selectOption('Connection')
  expect(await readsWhole(relationship)).toBe(true)
  for (const chain of ['Source chain', 'Target chain']) {
    const field = page.getByRole('textbox', { name: chain, exact: true })
    expect(await labelShown(field), chain).toBe(true)
    expect(await readsWhole(field), `${chain} reads whole`).toBe(true)
  }
  // Delete stands apart, in a row of no field: a press meant for a field never lands on it.
  const remove = (await page.getByRole('button', { name: 'Delete relationship' }).boundingBox())!
  for (const field of await page.locator('form:has([aria-label="Relationship label"]) :is(input, select):visible').all()) {
    const box = (await field.boundingBox())!
    expect(remove.y >= box.y + box.height || remove.y + remove.height <= box.y, `Delete in no row of ${await field.getAttribute('aria-label')}`).toBe(true)
  }
  expect(consoleErrors).toEqual([])
})

// What was typed into a field for a part the kind does not have was gone with "Save", and nothing said so.
test('J176 The form of a SysML box offers only what its kind keeps: all typed into it is there when it opens again', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addSysml('Part', 'engine')
  const form = page.getByRole('form', { name: /^Edit / })
  const typed = form.getByRole('group', { name: 'SysML', exact: true })
  const offered: Record<string, string[]> = {}
  for (const [kind, label] of [['PartUsage', 'Edit part'], ['ActionUsage', 'Edit action'], ['RequirementUsage', 'Edit requirement'], ['StartNode', 'Edit start']] as const) {
    await editor.openEditForm('engine')
    await form.getByRole('combobox', { name: 'SysML kind' }).selectOption(kind)
    await expect(page.getByRole('form', { name: label })).toBeVisible()
    const fields = typed.locator('input:not([type="checkbox"]), textarea, select')
    offered[kind] = await fields.evaluateAll((all) => all.map((field) => field.getAttribute('aria-label')!))
    for (const field of await fields.all()) {
      if (await field.evaluate((element) => element instanceof HTMLSelectElement)) await field.selectOption('in')
      else await field.fill('abc')
    }
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(form).toHaveCount(0)
    await editor.openEditForm('engine')
    for (const name of offered[kind]) await expect(typed.getByLabel(name, { exact: true }), `${kind}: ${name}`).toHaveValue(name === 'Direction' ? 'in' : 'abc')
    await form.getByRole('button', { name: 'Cancel' }).click()
  }
  expect(offered['PartUsage']).toEqual(['Type', 'Multiplicity', 'Direction', 'Attribute', 'Port', 'Short name', 'Doc'])
  // An action's parameters have a direction each, it has none of its own; a start is a dot, which says its name alone.
  expect(offered['ActionUsage']).toEqual(['Type', 'Multiplicity', 'Parameter', 'Short name', 'Doc'])
  expect(offered['RequirementUsage']).not.toContain('Direction')
  expect(offered['StartNode']).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('J176 A SysML keyword reads on the screen, and the mark of a box with parts is no magnifier', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(ROBOT)
  await expect(editor.element('Robots')).toBeVisible()
  await editor.drillDown('Robots')
  await expect(editor.element('Robot')).toBeVisible()

  // Zoomed out, as a larger view opens fitted (not so far that only names are drawn): «part def»
  // at 10 px of the screen or more, as a port's name. It was 7.9 px at a desktop's fit.
  const zoom = () => editor.zoom()
  for (let presses = 0; (await zoom()) > 0.85 && presses < 5; presses++) {
    const was = await zoom()
    await page.getByRole('button', { name: 'Zoom out' }).click()
    await expect.poll(zoom).toBeLessThan(was)
  }
  expect(await zoom()).toBeLessThanOrEqual(0.85)
  expect(await zoom()).toBeGreaterThanOrEqual(0.7)
  for (const { words, size } of await editor.sizesOnScreen('keywords')) expect(size, words).toBeGreaterThanOrEqual(10)

  // "Has parts" has a mark of its own, in the key too; the magnifier stays "Open".
  await editor.expectOpenSign('Robot', 'parts')
  await editor.expectKeySaysParts()
  // An open without parts is a magnifier, 24 px of the screen or more to press.
  const open = editor.openButton('Supply')
  await editor.expectOpenSign('Supply', 'magnifier')
  const box = (await open.boundingBox())!
  // A hair of a pixel is no less: at a fractional zoom a box can be that far off a whole one.
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(23.9)
  expect(consoleErrors).toEqual([])
})
