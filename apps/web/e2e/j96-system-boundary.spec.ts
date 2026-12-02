import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J96 Inside a container, its software system is a boundary around its siblings:
// docs/journeys.md#j96-inside-a-container-its-software-system-is-a-boundary-around-its-siblings
test('J96 Inside a container its system is a dashed boundary around the frame and the sibling containers', async ({ editor, page, consoleErrors, browserName }) => {
  test.slow(browserName === 'webkit', 'A model built by hand down to its components: near 30 seconds in WebKit on a CI runner.')
  await editor.open()
  await editor.addElement('Software System', 'Internet Banking')
  await editor.addElement('Software System', 'Core Banking')
  await editor.drillDown('Internet Banking')
  await editor.addElement('Container', 'Web App')
  await editor.addElement('Container', 'Backend')
  await editor.addElement('Container', 'Database')
  await editor.connect('Web App', 'Backend', 'Makes API calls to')
  await editor.connect('Backend', 'Database', 'Reads from')

  await editor.drillDown('Backend')
  await editor.addElement('Component', 'Sign-in API')
  await editor.addElement('Component', 'Security')
  await editor.connect('Sign-in API', 'Security', 'Validates with')
  await editor.addExisting('Core Banking')
  await editor.connect('Security', 'Core Banking', 'Gets accounts from')

  const holds = async () => {
    await expect(editor.enclosing).toBeVisible()
    await expect(editor.enclosing).toContainText('Internet Banking')
    await expect(editor.enclosing).toContainText('[Software System]')
    // The frame of "Backend" and its siblings inside, everything else outside.
    const frame = await editor.boundary.boundingBox()
    const around = await editor.enclosing.boundingBox()
    expect(frame && around && frame.x > around.x && frame.y > around.y).toBe(true)
    expect(frame!.x + frame!.width < around!.x + around!.width && frame!.y + frame!.height < around!.y + around!.height).toBe(true)
    expect(await editor.insideEnclosing('Web App')).toBe(true)
    expect(await editor.insideEnclosing('Database')).toBe(true)
    expect(await editor.outsideEnclosing('Core Banking')).toBe(true)
  }
  await holds()
  await expect(editor.key).toContainText('Software System boundary')

  // A card that is not in it does not go in; a sibling dragged away takes it along.
  const target = (await editor.element('Database').boundingBox())!
  const bank = (await editor.element('Core Banking').boundingBox())!
  await editor.move('Core Banking', { x: target.x + target.width + 40 - bank.x, y: target.y - bank.y })
  await holds()
  await editor.move('Web App', { x: 0, y: -260 })
  await holds()
  await editor.arrange()
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false')
  await holds()

  // Switched off and on again for this view.
  await editor.notation.click()
  const shown = page.getByRole('checkbox', { name: 'Draw Internet Banking around it' })
  await expect(shown).toBeChecked()
  await shown.uncheck()
  await expect(editor.enclosing).toHaveCount(0)
  await shown.check()
  await page.keyboard.press('Escape')
  await holds()

  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('data-enclosing="Internet Banking"')
  expect(svg).toContain('[Software System]')
  const mermaid = await readFile(await (await editor.exportAs('Mermaid')).path(), 'utf8')
  expect(mermaid).toMatch(/System_Boundary\(InternetBanking, "Internet Banking"\) \{[\s\S]*Container\(WebApp[\s\S]*Container_Boundary\(Backend, "Backend"\) \{/)
  expect(mermaid).not.toMatch(/System_Boundary[\s\S]*CoreBanking[\s\S]*Container_Boundary/)
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toContain('"InternetBanking": "Internet Banking\\n[Software System]" {')
  expect(d2).toContain('"InternetBanking"."Backend"."Security" -> "CoreBanking"')

  await page.reload()
  await holds()
  expect(consoleErrors).toEqual([])
})
