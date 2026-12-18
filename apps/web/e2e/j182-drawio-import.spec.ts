import { deflateRawSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import { madeUpDrawioPng, madeUpPng } from './support/madeUpDrawioPng.ts'

// J182 Import a draw.io diagram: docs/journeys.md#j182-import-a-drawio-diagram

/** A tiny PNG of the diagram's own, as draw.io keeps an image pasted into it. */
const PIXEL = 'data:image/png,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/**
 * A made-up diagram, as draw.io saves it: a swimlane "Backend" round a blue rounded rectangle "Web
 * App" and a cylinder "Orders DB", a dashed edge "Reads from" between them; an AWS icon "Resize" of
 * a library we have no shape for, an edge from it that ends nowhere; an image; a text "Notes". A
 * second page, "Other".
 */
const PAGE = [
  '<mxGraphModel dx="1000" dy="600" grid="1" gridSize="10"><root>',
  '<mxCell id="0"/><mxCell id="1" parent="0"/>',
  '<mxCell id="lane" value="Backend" style="swimlane;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="520" height="220" as="geometry"/></mxCell>',
  '<mxCell id="web" value="Web &lt;b&gt;App&lt;/b&gt;" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;" vertex="1" parent="lane"><mxGeometry x="20" y="60" width="160" height="80" as="geometry"/></mxCell>',
  '<mxCell id="db" value="Orders DB" style="shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;size=15;" vertex="1" parent="lane"><mxGeometry x="340" y="50" width="120" height="100" as="geometry"/></mxCell>',
  '<mxCell id="reads" value="Reads from" style="edgeStyle=orthogonalEdgeStyle;dashed=1;html=1;" edge="1" parent="lane" source="web" target="db"><mxGeometry relative="1" as="geometry"/></mxCell>',
  '<mxCell id="resize" value="Resize" style="sketch=0;outlineConnect=0;fillColor=#ED7100;strokeColor=#ffffff;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda;" vertex="1" parent="1"><mxGeometry x="640" y="80" width="78" height="78" as="geometry"/></mxCell>',
  '<mxCell id="loose" style="endArrow=classic;html=1;" edge="1" parent="1" source="resize"><mxGeometry relative="1" as="geometry"><mxPoint x="760" y="240" as="targetPoint"/></mxGeometry></mxCell>',
  `<mxCell id="pic" style="shape=image;aspect=fixed;image=${PIXEL};" vertex="1" parent="1"><mxGeometry x="640" y="300" width="40" height="40" as="geometry"/></mxCell>`,
  '<mxCell id="notes" value="Notes" style="text;html=1;align=left;" vertex="1" parent="1"><mxGeometry x="40" y="320" width="80" height="30" as="geometry"/></mxCell>',
  '</root></mxGraphModel>',
].join('')
const OTHER = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="x" value="Elsewhere" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="120" height="60" as="geometry"/></mxCell></root></mxGraphModel>'

const FILE = `<mxfile host="app.diagrams.net"><diagram id="p1" name="Page-1">${PAGE}</diagram><diagram id="p2" name="Other">${OTHER}</diagram></mxfile>`
/** The same, its pages packed as draw.io packs them when asked to: deflated, in base64, of the URI-encoded XML. */
const pack = (xml: string) => deflateRawSync(Buffer.from(encodeURIComponent(xml))).toString('base64')
const PACKED = `<mxfile host="app.diagrams.net" compressed="true"><diagram id="p1" name="Page-1">${pack(PAGE)}</diagram><diagram id="p2" name="Other">${pack(OTHER)}</diagram></mxfile>`

const REPORT =
  '6 boxes, 1 connection and 1 frame came in, each where the diagram has it. 3 boxes are kept as drawn, marked red until they are converted to Drillgram shapes. Left out: 1 other page ("Other") and 1 outline colour.'

async function closeReport(page: Page, says: string) {
  const report = page.getByRole('dialog', { name: 'Imported from draw.io' })
  await expect(report).toContainText(says)
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('J182 A draw.io diagram comes in as it is drawn, what we have no shape for kept as drawn', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Already here')
  await editor.openImport('draw.io')
  const dialog = page.getByRole('dialog', { name: 'Import draw.io' })
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'shop.drawio', mimeType: 'application/xml', buffer: Buffer.from(FILE) })
  // Read off the page's thread: the button says it works until the diagram is in.
  const busy = await editor.recordAttribute(dialog.getByRole('button', { name: 'Import diagram' }), 'aria-busy')
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  await closeReport(page, REPORT)
  expect(await busy()).toEqual(['true', 'false'])

  // Its shapes are ours where we have them: their outline, fill and place.
  await expect(editor.element('Web App')).toBeVisible()
  await expect(editor.element('Web App').locator('[data-fill="blue"]')).toHaveCount(1)
  await expect(editor.element('Orders DB').getByTestId('card-shape')).toHaveAttribute('data-shape', 'cylinder')
  await expect(editor.element('Notes').getByTestId('card-shape')).toHaveAttribute('data-shape', 'text')
  await expect(editor.group('Backend')).toBeVisible()
  const reads = editor.relationship('Reads from')
  await expect(reads).toHaveAttribute('data-line', 'dashed')
  await expect(editor.line('Web App to Orders DB: Reads from')).toHaveCount(1)
  const [web, db] = await Promise.all(['Web App', 'Orders DB'].map(async (name) => (await editor.element(name).boundingBox())!))
  expect(web.x + web.width).toBeLessThan(db.x)
  expect(Math.abs(web.y + web.height / 2 - (db.y + db.height / 2))).toBeLessThan(12)

  // The icon of a library we have no shape for, the image and the edge that ends nowhere are kept
  // as drawn: red, each with its button.
  for (const name of ['Resize', 'Image', 'Arrow']) {
    await expect(editor.element(name)).toHaveAttribute('data-drawn', 'true')
    await expect(editor.element(name).getByRole('button', { name: 'Convert to Drillgram shape' })).toBeVisible()
  }
  await expect(editor.element('Resize').getByTestId('card-drawing').locator('text')).toHaveText('Resize')
  await expect(editor.element('Image').getByTestId('card-drawing').locator('image')).toHaveAttribute('href', PIXEL.replace('data:image/png,', 'data:image/png;base64,'))
  await expect(editor.element('Web App')).not.toHaveAttribute('data-drawn', 'true')
  // The other page does not come.
  await expect(editor.element('Elsewhere')).toHaveCount(0)

  // One change: one undo takes it all back.
  await editor.undo()
  await expect(editor.element('Web App')).toHaveCount(0)
  await expect(editor.element('Already here')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J182 A packed draw.io file comes in as a plain one; what is no draw.io diagram is said at the field', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const field = await editor.openImport('draw.io')
  await page.keyboard.insertText('<mxfile><nothing/></mxfile>')
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('no draw.io diagram')
  await expect(page.getByRole('dialog')).toHaveCount(1)

  await field.fill(PACKED)
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await closeReport(page, REPORT)
  await expect(editor.element('Web App')).toBeVisible()
  await expect(editor.element('Resize').getByTestId('card-drawing')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J182 A .drawio.png brings the diagram it carries; a PNG without one is said at the field', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openImport('draw.io')
  const dialog = page.getByRole('dialog', { name: 'Import draw.io' })
  // A picture that carries no diagram: said where the file was given, nothing comes in.
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(madeUpPng()) })
  await expect(dialog.getByRole('alert')).toContainText('This PNG holds no draw.io diagram')
  // The one draw.io exported with "Include a copy of my diagram": read as the file itself is.
  await dialog.getByLabel('Open a file').setInputFiles({ name: 'shop.drawio.png', mimeType: 'image/png', buffer: Buffer.from(madeUpDrawioPng(FILE)) })
  const busy = await editor.recordAttribute(dialog.getByRole('button', { name: 'Import diagram' }), 'aria-busy')
  await dialog.getByRole('button', { name: 'Import diagram' }).click()
  await closeReport(page, REPORT)
  expect(await busy()).toEqual(['true', 'false'])
  await expect(editor.element('Web App')).toBeVisible()
  await expect(editor.element('Resize').getByTestId('card-drawing')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J182 A draw.io diagram pasted where another format was chosen is read as one', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.openImport('Mermaid')
  await page.keyboard.insertText(FILE)
  await page.getByRole('button', { name: 'Import diagram' }).click()
  await closeReport(page, '6 boxes, 1 connection and 1 frame came in')
  await expect(editor.group('Backend')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
