import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { test, expect } from './fixtures.ts'

const NOT_FOUND = "Part 'motor' is typed by 'Moter', which is not found: nothing in the workspace has that name"
const NOT_INHERITED = "Part 'motor' of Part def 'Car' redefines Part 'engine' of Part def 'Vehicle', which Part def 'Car' does not inherit: SysML redefines a feature of what the owner specializes"

/** The model of the journey, as a file of somebody's own: Vehicle owns engine : Engine; Car owns motor : Moter (a typo), which redefines engine, though Car does not specialize Vehicle. */
const MODEL = `part def Vehicle {
    part engine : Engine;
}
part def Engine;
part def Car {
    part motor : Moter :>> Vehicle::engine;
}
`

// J148 SysML hints: docs/journeys.md#j148-sysml-hints
// The model comes in whole from outside the canvas: a .sysml file imported (SysML 2/10, J141). The
// hints work on the workspace's SysML data, whatever made it.
test('J148 A model with an unknown type and a bad redefinition: two hints, nothing refused; the form clears one, a specialization the other', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(MODEL, 'vehicles.sysml')
  for (const name of ['Vehicle', 'Engine', 'Car']) await expect(editor.element(name)).toBeVisible()
  await editor.drillDown('Car')
  await expect(editor.element('motor').getByTestId('sysml-title')).toHaveText('motor : Moter')

  const { url, token } = await editor.connectAgent()
  const client = new Client({ name: 'sysml-hints-journey', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  try {
    // The agent hears the hints too.
    const response = await client.callTool({ name: 'check_diagram', arguments: {} })
    expect(response.isError, JSON.stringify(response.content)).not.toBe(true)
    expect(response.structuredContent).toEqual({
      rule_sets: [{ id: 'sysml', name: 'SysML', on: true }],
      hints: [
        { rule: 'sysml.name-not-found', rule_set: 'sysml', severity: 'warning', box_id: expect.any(String), message: NOT_FOUND },
        { rule: 'sysml.redefinition', rule_set: 'sysml', severity: 'warning', relationship_id: expect.any(String), message: NOT_INHERITED },
      ],
    })
  } finally {
    await client.close()
  }

  // Two hints show; the one about motor on its card.
  await expect(editor.hintCount).toHaveAccessibleName('2 hints')
  await expect(editor.hintMark('motor')).toHaveAccessibleName(`Hint: ${NOT_FOUND}`)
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

  // Car specializes Vehicle: it inherits engine now, and the redefinition's hint goes.
  await editor.backTo('Overview')
  await editor.connectSysml('Car', 'Vehicle', 'Specialization')
  await expect(editor.sysmlRelationship('Specialization')).toBeVisible()
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await expect(editor.hintMarks).toHaveCount(0)

  // Kept over a reload: no hint comes back.
  await page.reload()
  await expect(editor.hintCount).toHaveAccessibleName('No hints')
  await editor.drillDown('Car')
  await expect(editor.element('motor').getByTestId('sysml-title')).toHaveText('motor : Engine')
  expect(consoleErrors).toEqual([])
})

/** A model that names the standard library's quantities as a model kept in files does: through its package's imports. */
const IMPORTS = `package Vehicles {
    private import ISQBase::MassValue;
    private import ISQ::*;
    part def Vehicle {
        attribute mass : MassValue;
        attribute length : LengthValue;
    }
}
`

test('J148 A type the package imports from the standard library is not "not found": a quiet word says it is not checked', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.importSysml(IMPORTS, 'vehicles.sysml')
  await editor.drillDown('Vehicles')

  await expect(editor.hintCount).toHaveAccessibleName('2 hints')
  await editor.openHints()
  await expect(editor.hints).toHaveText([
    "Attribute 'mass' of Part def 'Vehicle' is typed by 'MassValue', from the standard library (ISQBase), not checked",
    "Attribute 'length' of Part def 'Vehicle' is typed by 'LengthValue', from the standard library (ISQ), not checked",
  ])
  expect(consoleErrors).toEqual([])
})
