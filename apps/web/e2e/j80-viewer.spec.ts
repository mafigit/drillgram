import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { DiagramEditor } from './pages/editor.ts'
import { VIEWERS } from './support/viewer.ts'

// J80 Diagrams in a page of your own, read-only: docs/journeys.md#j80-diagrams-in-a-page-of-your-own-read-only
// Played on both canvases of the viewer: the one that paints the diagram itself, which ships, and Vue Flow (#119).
for (const { canvas, url: viewerURL, parts, painted } of VIEWERS) {
  test(`J80 What the viewer is made of is named beside it, for who passes it on, on ${canvas}`, async ({ request }) => {
    const notices = await (await request.get(`${viewerURL}/THIRD-PARTY-NOTICES.txt`)).text()
    expect(notices).toContain('reka-ui')
    expect(notices.includes('@xyflow/vue')).toBe(!painted)
  })

  test(`J80 An exported diagram is shown read-only by the viewer, in a page of its own, on ${canvas}`, async ({ page, editor, consoleErrors }, testInfo) => {
    await editor.open()
    await editor.addElement('Person', 'Customer')
    await editor.addElement('Software System', 'Online Shop')
    await editor.addElement('Software System', 'Billing')
    await editor.connect('Customer', 'Online Shop', 'Places orders in')
    await editor.drillDown('Online Shop')
    await editor.addElement('Container', 'Web App')
    await editor.addElement('Container', 'Database')

    // The file: named after the open diagram, a diagram for the viewer, without the log.
    const download = await editor.exportAs('Viewer')
    expect(download.suggestedFilename()).toBe('online-shop.json')
    const file = testInfo.outputPath('online-shop.json')
    await download.saveAs(file)
    const text = await readFile(file, 'utf8')
    const saved = JSON.parse(text) as { format: string; version: number; name: string; view: string; workspace: { model: { objects: { name: string }[] } } }
    expect(saved).toMatchObject({ format: 'drillgram-diagram', version: 1, name: 'My workspace' })
    expect(saved.view).toMatch(/^inside-/)
    expect(saved.workspace.model.objects.map((object) => object.name).sort()).toEqual(['Billing', 'Customer', 'Database', 'Online Shop', 'Web App'])
    expect(text).not.toContain('"entries"')

    // Beside the viewer, on a static host.
    const served: string[] = []
    await page.route(`${viewerURL}/diagrams/online-shop.json`, (route) => (served.push(route.request().url()), route.fulfill({ contentType: 'application/json', body: text })))
    const viewer = new DiagramEditor(page, parts)
    await page.goto(`${viewerURL}/viewer.html?src=diagrams/online-shop.json`)
    await expect(viewer.element('Web App')).toBeVisible()
    await expect(viewer.title).toHaveText('Online Shop')
    await expect(page).toHaveTitle('My workspace')

    // Nothing that changes anything is there.
    for (const name of ['Lock', 'Arrange', 'Undo', 'Redo', 'History', 'Import', 'Clear workspace', 'New view', 'Comments']) {
      await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
    }
    const tools = page.getByRole('toolbar', { name: 'Diagram tools' })
    await expect(tools).toContainText('Read-only')
    await expect(tools.getByRole('button', { name: 'Unlock' })).toHaveCount(0)
    await expect(tools.getByRole('button', { name: 'Add shape' })).toHaveCount(0)
    await expect(tools.getByRole('button', { name: 'Comment' })).toHaveCount(0)

    // Nothing changes the diagram, and nothing opens a field or a menu.
    const webApp = viewer.element('Web App')
    await webApp.getByText('Web App', { exact: true }).dblclick()
    await expect(page.getByRole('textbox')).toHaveCount(0)
    await webApp.click()
    for (const name of ['Edit', 'Icons', 'Duplicate']) await expect(webApp.getByRole('button', { name })).toHaveCount(0)
    await page.keyboard.press('Delete')
    await page.keyboard.press('ControlOrMeta+z')
    await page.keyboard.press('c')
    await expect(viewer.element('Web App')).toBeVisible()
    await expect(viewer.element('Database')).toBeVisible()
    await viewer.openQuickMenu(await viewer.canvasPoint(0.8, 0.8))
    await expect(viewer.quickMenu).toHaveCount(0)
    await expect(viewer.errors).toHaveCount(0)

    // The keyboard's legend names only what works here.
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
    const legend = page.getByRole('list', { name: 'Keyboard shortcuts' })
    await expect(legend).toContainText('Search')
    await expect(legend).toContainText('Jump to a camera mark')
    await expect(legend).toContainText('Add to the selection')
    for (const gone of ['Arrange', 'Comment', 'Undo', 'Redo', 'Duplicate', 'Group', 'Delete', 'Double-click', 'Quick menu']) await expect(legend).not.toContainText(gone)
    await page.keyboard.press('Escape')

    // Looking around works as in the app, and the address follows.
    await viewer.searchAndOpen('Billing')
    await expect(viewer.title).not.toHaveText('Online Shop')
    await expect(viewer.element('Billing')).toBeVisible()
    await expect(viewer.relationship('Places orders in')).toBeVisible()
    await viewer.drillDown('Online Shop')
    await expect(viewer.title).toHaveText('Online Shop')
    await viewer.backTo('Overview')
    await expect(viewer.element('Customer')).toBeVisible()
    await viewer.drillDown('Online Shop')
    // Its File menu exports, and imports nothing.
    await viewer.fileButton.click()
    await expect(viewer.page.getByRole('menuitem', { name: 'Export', exact: true })).toBeEnabled()
    await expect(viewer.page.getByRole('menuitem', { name: 'Import', exact: true })).toHaveCount(0)
    await viewer.page.keyboard.press('Escape')
    await page.reload()
    await expect(viewer.title).toHaveText('Online Shop')
    await expect(viewer.element('Database')).toBeVisible()

    // In a page of one's own: one script and one element.
    await page.route(`${viewerURL}/docs/architecture.html`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html><head><title>Architecture</title></head><body style="margin:0;font:16px serif">
<h1 id="heading">Our architecture</h1>
<script src="../embed.js"></script>
<div data-drillgram="../diagrams/online-shop.json" style="width:700px;height:420px"></div>
</body></html>`,
      }),
    )
    await page.goto(`${viewerURL}/docs/architecture.html`)
    const frame = page.frameLocator('iframe[title="My workspace"]')
    const card = (name: string) => frame.getByRole('application', { name: 'Diagram canvas' }).getByRole('group', { name, exact: true })
    await expect(card('Web App')).toBeVisible()
    // The whole diagram is shown at once, in a frame smaller than the editor was.
    for (const name of ['Customer', 'Web App', 'Database']) await expect(card(name)).toBeInViewport({ ratio: 0.99 })
    const box = (await page.locator('iframe').boundingBox())!
    expect([Math.round(box.width), Math.round(box.height)]).toEqual([700, 420])
    // The viewer's styles stay in its frame.
    expect(await page.locator('#heading').evaluate((heading) => getComputedStyle(heading).fontFamily)).toBe('serif')
    expect(served.length).toBeGreaterThanOrEqual(3)

    // A small frame in the page opens to the whole screen, and back; where the browser lets a page
    // do that (not an iPhone, nor Playwright's iPad).
    const whole = frame.getByRole('button', { name: 'Full screen' })
    const viewerFrame = page.frames().find((one) => one.url().includes('viewer.html'))!
    if (await viewerFrame.evaluate(() => document.fullscreenEnabled)) {
      await whole.click()
      await expect(whole).toHaveAttribute('aria-pressed', 'true')
      await expect.poll(() => page.evaluate(() => document.fullscreenElement?.tagName)).toBe('IFRAME')
      await expect(frame.getByRole('application', { name: 'Diagram canvas' })).toBeVisible()
      await whole.click()
      await expect(whole).toHaveAttribute('aria-pressed', 'false')
      await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull()
    } else {
      await expect(whole).toHaveCount(0)
    }

    // Opened on the Overview, where the editor left the cards in a row along the top: all of it is
    // shown, clear of the minimap, in the middle of the screen.
    const overview = JSON.stringify({ ...saved, view: 'landscape' })
    await page.route(`${viewerURL}/diagrams/overview.json`, (route) => route.fulfill({ contentType: 'application/json', body: overview }))
    await page.goto(`${viewerURL}/viewer.html?src=diagrams/overview.json`)
    await page.setViewportSize({ width: 800, height: 500 })
    await page.reload()
    await expect(viewer.element('Billing')).toBeVisible()
    const minimap = viewer.canvas.getByRole('img', { name: 'Minimap' })
    // Shown whole, there is no minimap (J45); where there is one, the cards are clear of it.
    const [billing, map] = [(await viewer.element('Billing').boundingBox())!, (await minimap.count()) > 0 ? await minimap.boundingBox() : null]
    expect(!map || billing.x + billing.width <= map.x || billing.y >= map.y + map.height).toBe(true)

    // On a large screen, where every card would be in sight where it stands: the diagram is in the
    // middle all the same.
    await page.setViewportSize({ width: 1800, height: 1000 })
    await page.reload()
    await expect(viewer.element('Billing')).toBeVisible()
    const [customer, shop, canvas] = [(await viewer.element('Customer').boundingBox())!, (await viewer.element('Billing').boundingBox())!, (await viewer.canvas.boundingBox())!]
    expect(Math.abs((customer.x + shop.x + shop.width) / 2 - (canvas.x + canvas.width / 2))).toBeLessThan(4)

    // A file that is not there says so.
    await page.goto(`${viewerURL}/viewer.html?src=diagrams/missing.json`)
    await expect(page.getByRole('alert')).toContainText('could not be loaded')
    consoleErrors.splice(0, consoleErrors.length, ...consoleErrors.filter((error) => !error.includes('404')))
    expect(consoleErrors).toEqual([])
  })
}
