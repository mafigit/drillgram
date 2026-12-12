import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { test, expect } from './fixtures.ts'

const NOT_FOUND = "Part 'motor' is typed by 'Moter', which is not found: nothing in the workspace has that name"
const NOT_INHERITED = "Part 'motor' of Part def 'Car' redefines Part 'engine' of Part def 'Vehicle', which Part def 'Car' does not inherit: SysML redefines a feature of what the owner specializes"

// J147 SysML hints: docs/journeys.md#j147-sysml-hints
// The model comes in whole from outside the canvas, as an import would bring it. SysML text import
// (SysML 2/10, #93) is not in yet, so an agent brings it through the MCP tools here; once it is,
// step 1 can import a file with the same model instead (the hints work on the workspace's SysML
// data, whatever made it).
test('J147 A model with an unknown type and a bad redefinition: two hints, nothing refused; the form clears one, a specialization the other', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'sysml-hints-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const response = await client.callTool({ name, arguments: args })
    // Nothing is refused for SysML's rules.
    expect(response.isError, JSON.stringify(response.content)).not.toBe(true)
    return response.structuredContent as Record<string, unknown>
  }

  try {
    // Vehicle owns engine : Engine; Car owns motor : Moter (a typo), which redefines engine, though
    // Car does not specialize Vehicle. The owners are drawn by lines of membership.
    await call('set_view_notation', { notation: 'sysmlGeneral' })
    const vehicle = await call('add_box', { name: 'Vehicle', sysml: { metaclass: 'PartDefinition' } })
    await call('add_box', { name: 'Engine', sysml: { metaclass: 'PartDefinition' } })
    const car = await call('add_box', { name: 'Car', sysml: { metaclass: 'PartDefinition' } })
    const engine = await call('add_box', { name: 'engine', sysml: { metaclass: 'PartUsage', type: 'Engine' } })
    const motor = await call('add_box', { name: 'motor', sysml: { metaclass: 'PartUsage', type: 'Moter' } })
    await call('add_relationship', { from: vehicle.id, to: engine.id, sysml: { metaclass: 'FeatureMembership' } })
    await call('add_relationship', { from: car.id, to: motor.id, sysml: { metaclass: 'FeatureMembership' } })
    const redefinition = await call('add_relationship', { from: motor.id, to: engine.id, sysml: { metaclass: 'Redefinition' } })
    await expect(editor.element('motor').getByTestId('sysml-title')).toHaveText('motor : Moter')
    await expect(editor.sysmlRelationship('Redefinition')).toBeVisible()

    // The agent hears the hints too.
    expect(await call('check_diagram')).toEqual({
      rule_sets: [{ id: 'sysml', name: 'SysML', on: true }],
      hints: [
        { rule: 'sysml.name-not-found', rule_set: 'sysml', severity: 'warning', box_id: motor.id, message: NOT_FOUND },
        { rule: 'sysml.redefinition', rule_set: 'sysml', severity: 'warning', relationship_id: redefinition.id, message: NOT_INHERITED },
      ],
    })
  } finally {
    await client.close()
  }

  // Two hints show, on the card and on the line.
  await expect(editor.hintCount).toHaveAccessibleName('2 hints')
  await expect(editor.hintMark('motor')).toHaveAccessibleName(`Hint: ${NOT_FOUND}`)
  await expect(editor.hintMarks).toHaveCount(2)
  await editor.openHints()
  await expect(editor.ruleSet('SysML')).toHaveAttribute('aria-checked', 'true')
  await expect(editor.hints).toHaveText([NOT_FOUND, NOT_INHERITED])

  // Fixing the name in the form clears its hint.
  await editor.editHint(NOT_FOUND)
  const form = page.getByRole('form', { name: /^Edit / })
  await form.getByRole('group', { name: 'SysML', exact: true }).getByRole('textbox', { name: 'Type', exact: true }).fill('Engine')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(editor.element('motor').getByTestId('sysml-title')).toHaveText('motor : Engine')
  await expect(editor.hintCount).toHaveAccessibleName('1 hint')
  await expect(editor.hintMark('motor')).toHaveCount(0)
  if ((await editor.hintsPanel.count()) === 0) await editor.openHints()
  await expect(editor.hints).toHaveText([NOT_INHERITED])
  await page.keyboard.press('Escape')

  // Car specializes Vehicle: it inherits engine now, and the redefinition's hint goes. The form
  // brought motor into sight; Vehicle is to be seen too.
  await editor.fitToScreen()
  await editor.connectSysml('Car', 'Vehicle', 'Specialization')
  await expect(editor.sysmlRelationship('Specialization')).toBeVisible()
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await expect(editor.hintMarks).toHaveCount(0)

  // Kept over a reload: no hint comes back.
  await page.reload()
  await expect(editor.element('motor').getByTestId('sysml-title')).toHaveText('motor : Engine')
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  expect(consoleErrors).toEqual([])
})
