import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { DiagramEditor } from './pages/editor.ts'
import { VIEWERS } from './support/viewer.ts'

// J135 The workspace as Markdown for an LLM: docs/journeys.md#j135-the-workspace-as-markdown-for-an-llm
test('J135 The whole workspace is exported as Markdown for an LLM, by the app and by the viewer', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop', { description: 'Sells books online' })
  await editor.connect('Customer', 'Online Shop', 'Places orders in')
  await editor.tag('Online Shop', 'Ownership', 'Team A')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')

  // From inside "Online Shop": the whole workspace all the same, named after it.
  const download = await editor.exportAs('LLM')
  expect(download.suggestedFilename()).toBe('my-workspace.md')
  const text = await readFile(await download.path(), 'utf8')
  expect(text).toMatch(/^# My workspace\n/)
  expect(text).toContain('- **Customer** (person, id `Customer`)')
  expect(text).toContain('- **Online Shop** (software system, id `OnlineShop`): Sells books online\n  - Tags: Ownership: Team A\n  - **Web App** (container, id `WebApp`)')
  expect(text).toContain('- Customer → Online Shop: Places orders in')
  expect(text).toMatch(/- \*\*Overview\*\* \(id `landscape`\): Customer, Online Shop/)
  expect(text).toContain('- **Online Shop** (id `inside-OnlineShop`): Customer, Web App')
  expect(text).toContain('- **Ownership**\n  - Team A: Online Shop')
  expect(text).not.toMatch(/"x"|position/i)

  // The viewer, read-only, gives the same text, on either canvas.
  const viewerFile = await editor.exportAs('Viewer')
  const json = await readFile(await viewerFile.path(), 'utf8')
  for (const { url, parts } of VIEWERS) {
    await page.route(`${url}/diagrams/online-shop.json`, (route) => route.fulfill({ contentType: 'application/json', body: json }))
    const viewer = new DiagramEditor(page, parts)
    await page.goto(`${url}/viewer.html?src=diagrams/online-shop.json`)
    await expect(viewer.element('Web App')).toBeVisible()
    const fromViewer = await viewer.exportAs('LLM')
    expect(fromViewer.suggestedFilename()).toBe('my-workspace.md')
    expect(await readFile(await fromViewer.path(), 'utf8')).toBe(text)
  }
  expect(consoleErrors).toEqual([])
})
