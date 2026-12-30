import type { Page, Route } from '@playwright/test'
import { test, expect } from './fixtures.ts'

// J195 Other formats come when they are asked for: docs/journeys.md#j195-other-formats-come-when-they-are-asked-for
// What reads and writes the formats of other tools is no part of the page a workspace opens with.

const FORMATS = /\/assets\/otherFormats-[^/]+\.js$/
/** The core's part for a canvas, the last a diagram needs. */
const CANVAS = /\/assets\/drillgram_canvas-[^/]+\.wasm(\?.*)?$/
const NOT_LOADED = 'A part of Drillgram did not load. Check the connection, then try again.'
const FLOWCHART = 'flowchart LR\n  a[Shop] --> b[Bank]'
const PLANTUML = '@startuml\nclass Order\nclass Item\nOrder --> Item\n@enduml'

/** What the browser notes when a file does not come. */
const onPurpose = (text: string) => text.startsWith('Failed to load resource') || /module script failed|due to access control checks/i.test(text)

/** Holds the file back or fails it as told, until it may come. */
async function answers(page: Page, file: RegExp, first: (route: Route) => Promise<unknown>) {
  let answer: ((route: Route) => Promise<unknown>) | undefined = first
  let asked = 0
  await page.route(file, async (route) => {
    asked++
    await (answer ? answer(route) : route.fallback())
  })
  return { asked: () => asked, asItIs: () => (answer = undefined) }
}
const abort = (route: Route) => route.abort('internetdisconnected')

test('J195 A diagram is made without what reads and writes other formats, which comes once: as the File menu opens, before a format is chosen', async ({ editor, page, consoleErrors }) => {
  const scripts: string[] = []
  page.on('response', async (response) => {
    if (/\/assets\/[^/]+\.js$/.test(response.url())) scripts.push(response.url())
  })
  // By itself it comes behind all a diagram needs, whose last is the core's part for a canvas.
  await page.route(CANVAS, () => {})
  await editor.open()
  await editor.addElement('Software System', 'Till')
  expect(scripts.filter((url) => FORMATS.test(url))).toEqual([])
  // Not under another name: neither YAML's parser nor what reads Mermaid, nor what shares under a link (J19).
  let size = 0
  for (const url of new Set(scripts)) {
    const text = await (await page.request.get(url)).text()
    expect(text, url).not.toMatch(/Nested mappings are not allowed|The import reads Mermaid flowcharts|Trying the meeting point/)
    size += text.length
  }
  // What it is made with stays this small, unpacked (3 MB with the readers and writers): lowered as it falls, never raised.
  expect(size).toBeLessThan(2_700_000)

  const coming = page.waitForResponse(FORMATS)
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await coming
  await page.keyboard.press('Escape')
  await editor.importDiagram('Mermaid', FLOWCHART)
  await expect(editor.element('Shop')).toBeVisible()
  expect((await editor.exportAs('Mermaid')).suggestedFilename()).toMatch(/\.mmd$/)
  expect(scripts.filter((url) => FORMATS.test(url))).toHaveLength(1)
  expect(consoleErrors).toEqual([])
})

test('J195 An import that waits for it shows so at once, on a slow line', async ({ editor, page, consoleErrors }) => {
  let come: () => void = () => {}
  const there = new Promise<void>((resolve) => (come = resolve))
  await answers(page, FORMATS, (route) => there.then(() => route.fallback()))
  await editor.open()
  await (await editor.openImport('Mermaid')).fill(FLOWCHART)
  const button = page.getByRole('button', { name: 'Import diagram' })
  await button.click()
  await expect(button).toHaveAttribute('aria-busy', 'true')
  await expect(button).toBeDisabled()
  await expect(editor.cards).toHaveCount(0)
  come()
  await expect(page.getByRole('dialog', { name: 'Imported from Mermaid' })).toBeVisible()
  await editor.closeImportReport()
  await expect(editor.element('Bank')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J195 An import whose part does not come says so in its dialog, keeps the text, and "Try again" brings it in', async ({ editor, page, consoleErrors }) => {
  const formats = await answers(page, FORMATS, abort)
  await editor.open()
  const field = await editor.openImport('Mermaid')
  await field.fill(FLOWCHART)
  const dialog = page.getByRole('dialog', { name: 'Import Mermaid' })
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  await expect(dialog.getByRole('alert')).toHaveText(NOT_LOADED)
  await expect(dialog.getByRole('button', { name: 'Import diagram' })).toBeEnabled()
  // As long as it does not come it is said again; the page is not loaded anew over the text.
  const asked = formats.asked()
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(formats.asked).toBeGreaterThan(asked)
  await expect(dialog.getByRole('alert')).toHaveText(NOT_LOADED)
  await expect(field).toHaveValue(FLOWCHART)

  formats.asItIs()
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('dialog', { name: 'Imported from Mermaid' })).toBeVisible()
  await editor.closeImportReport()
  await expect(editor.element('Shop')).toBeVisible()
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J195 An import whose reader in the background does not come says so, and the next try reads', async ({ editor, page, consoleErrors }) => {
  const reader = await answers(page, /\/assets\/plantuml\.worker-[^/]+\.js$/, abort)
  await editor.open()
  await (await editor.openImport('PlantUML')).fill(PLANTUML)
  const dialog = page.getByRole('dialog', { name: 'Import PlantUML' })
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  await expect(dialog.getByRole('alert')).toHaveText(NOT_LOADED)
  reader.asItIs()
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('dialog', { name: 'Imported from PlantUML' })).toBeVisible()
  await editor.closeImportReport()
  await expect(editor.element('Order')).toBeVisible()
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J195 An export whose part does not come says so on a card, and "Try again" saves the file', async ({ editor, page, consoleErrors }) => {
  const formats = await answers(page, FORMATS, abort)
  await editor.open()
  await editor.addElement('Software System', 'Till')
  await editor.fileMenu(['Export', 'D2'])
  await expect(editor.errors).toContainText([NOT_LOADED])
  await expect(page.getByRole('button', { name: 'File', exact: true })).toHaveAttribute('aria-busy', 'false')
  formats.asItIs()
  const file = page.waitForEvent('download')
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  expect((await file).suggestedFilename()).toMatch(/\.d2$/)
  await expect(editor.errors).toHaveCount(0)
  // The page is the one it was: not loaded anew.
  await expect(editor.element('Till')).toBeVisible()
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J195 A comparison with Docker Compose whose part does not come says so on a card, and "Try again" compares', async ({ editor, page, consoleErrors }) => {
  const formats = await answers(page, FORMATS, abort)
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  await editor.compareWithCompose('Web Shop', 'services:\n  api:\n    image: acme/api:1.4\n')
  await expect(editor.errors).toContainText([NOT_LOADED])
  formats.asItIs()
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('list', { name: 'Not in the model' })).toContainText('api')
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J195 A part that went with an update says so, and "Try again" loads the page anew', async ({ editor, page, consoleErrors }) => {
  const formats = await answers(page, FORMATS, (route) => route.fulfill({ status: 404, body: 'Not found' }))
  await editor.open()
  await editor.addElement('Software System', 'Till')
  // The site has another build by now.
  const newer = (url: URL) => url.href === page.url()
  await page.route(newer, async (route) => {
    if (route.request().isNavigationRequest()) return route.fallback()
    const answer = await route.fetch()
    await route.fulfill({ response: answer, body: (await answer.text()).replace(/\/assets\/index-[^"]+\.js/, '/assets/index-newer.js') })
  })
  await editor.fileMenu(['Export', 'Mermaid'])
  await expect(editor.errors).toContainText(['Drillgram was updated since this page was opened. Try again to load the page anew.'])
  formats.asItIs()
  await page.unroute(newer)
  const anew = page.waitForEvent('load')
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  await anew
  await expect(editor.element('Till')).toBeVisible()
  expect((await editor.exportAs('Mermaid')).suggestedFilename()).toMatch(/\.mmd$/)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test.describe('with the offline copy', () => {
  // Service-worker inspection is reliable only in Chromium (spike #1).
  test.skip(({ browserName }) => browserName !== 'chromium', 'Offline journey runs in Chromium only')
  test.use({ serviceWorkers: 'allow' })

  test('J195 An import and an export work without a network, though neither was used before', async ({ editor, page, context }) => {
    // On the very first visit the page has it, once it has come by itself.
    const come = page.waitForResponse(FORMATS)
    await editor.open()
    await editor.addElement('Software System', 'Till')
    await (await come).finished()
    // The offline copy is whole before the network goes: a copy cut short is made anew at the next visit.
    await editor.waitForServiceWorker()
    await context.setOffline(true)
    await editor.importDiagram('Mermaid', FLOWCHART)
    await expect(editor.element('Shop')).toBeVisible()
    expect((await editor.exportAs('Mermaid')).suggestedFilename()).toMatch(/\.mmd$/)

    // From the next visit on the offline copy has every reader.
    await context.setOffline(false)
    await page.reload()
    await expect(editor.element('Till')).toBeVisible()
    await context.setOffline(true)
    await (await editor.openImport('PlantUML')).fill(PLANTUML)
    await editor.importChosen()
    await expect(page.getByRole('dialog', { name: 'Imported from PlantUML' })).toBeVisible()
    await editor.closeImportReport()
    expect((await editor.exportAs('D2')).suggestedFilename()).toMatch(/\.d2$/)
  })
})
