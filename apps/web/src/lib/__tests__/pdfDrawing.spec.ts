// @vitest-environment node
import { describe, expect, it } from 'vitest'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { miroPdfDiagram, validateDiagram } from '@drillgram/model'
import { drawingOfPage } from '../pdfDrawing'
import type { PdfOps, PdfPage } from '../pdfDrawing'
import { madeUpBoardPdf } from '../../../e2e/support/madeUpBoardPdf'

async function drawing(data = madeUpBoardPdf()) {
  const document = await pdfjs.getDocument({ data, verbosity: 0 }).promise
  return drawingOfPage((await document.getPage(1)) as unknown as PdfPage, pdfjs.OPS as unknown as PdfOps)
}

/** A page of 600 by 400 points that draws `content`, with a graphics state `/Dashed` that dashes the line, 4 on and 2 off. */
function pagePdf(content: string): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Contents 4 0 R /Resources << /ExtGState << /Dashed 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream${content}endstream`,
    '<< /Type /ExtGState /D [[4 2] 0] >>',
  ]
  let file = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((object, i) => {
    offsets.push(file.length)
    file += `${i + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = file.length
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) file += `${String(offset).padStart(10, '0')} 00000 n \n`
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(file)
}

describe('drawingOfPage', () => {
  it('gives the paths and texts of a page from its top-left corner, y down', async () => {
    const page = await drawing()
    expect(page).toMatchObject({ width: 600, height: 400 })
    // The frame: white, 220 wide, its top 400 - 340 = 60 from the top of the page.
    const frame = page.paths.find((path) => path.fill === '#ffffff')!
    const xs = frame.pieces[0]!.points.map((p) => p.x)
    const ys = frame.pieces[0]!.points.map((p) => p.y)
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([300, 520, 60, 340])
    const line = page.paths.find((path) => path.stroke === '#333333' && !path.pieces[0]!.closed)!
    expect(line.pieces[0]!.points).toEqual([{ x: 380, y: 110 }, { x: 434, y: 110 }])
    const cart = page.texts.find((text) => text.text === 'Cart')!
    expect(cart.x).toBeCloseTo(340)
    expect(cart.y).toBeCloseTo(400 - 287 - 8)
  })

  it('gives a drawing in which the board is found', async () => {
    const diagram = miroPdfDiagram(await drawing())
    validateDiagram(diagram)
    const named = (name: string) => diagram.elements.find((element) => element.name === name)
    expect(named('Frame')).toBeDefined()
    expect(named('Cart')?.inside).toBe(named('Frame')!.id)
    expect(named('Pay')?.inside).toBe(named('Frame')!.id)
    expect(named('Orders DB')).toMatchObject({ shape: 'circle' })
    expect(named('Decide')).toMatchObject({ shape: 'diamond' })
    expect(named('Notes for later')).toMatchObject({ shape: 'text' })
    expect(diagram.relationships).toEqual(
      expect.arrayContaining([
        { from: named('Cart')!.id, to: named('Pay')!.id, label: 'Goes to' },
        { from: named('Orders DB')!.id, to: named('Cart')!.id, colour: 'red' },
      ]),
    )
    expect(diagram.relationships).toHaveLength(2)
  })

  it('gives the dashes a line is drawn with, in points on the page, and none for a solid one', async () => {
    const page = await drawing(
      pagePdf(`
0 0 0 RG 1 w 10 10 m 100 10 l S
[6 3] 0 d 10 50 m 100 50 l S
2 0 0 2 0 0 cm [1 2] 0 d 10 50 m 50 50 l S
[] 0 d 10 70 m 50 70 l S
1 0 0 1 0 0 cm /Dashed gs 10 90 m 50 90 l S
`),
    )
    expect(page.paths.map((path) => path.dash)).toEqual([undefined, [6, 3], [2, 4], undefined, [8, 4]])
  })
})

