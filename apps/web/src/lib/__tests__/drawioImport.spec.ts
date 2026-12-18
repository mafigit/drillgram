import { describe, expect, it } from 'vitest'
import { drawioFileText } from '../drawioImport'
import { madeUpDrawioPng, madeUpPng } from '../../../e2e/support/madeUpDrawioPng'

// A file opened for the draw.io import (J182): a .drawio file's text, or the diagram a .drawio.png
// carries, read from its bytes.

const XML = '<mxfile host="app.diagrams.net"><diagram id="p" name="Page-1"><mxGraphModel><root><mxCell id="0"/></root></mxGraphModel></diagram></mxfile>'

describe('drawioFileText', () => {
  it('gives a .drawio file its text', async () => {
    expect(await drawioFileText(new File([XML], 'shop.drawio'))).toBe(XML)
  })

  it('gives the diagram a .drawio.png carries, read from its bytes, whatever its name', async () => {
    expect(await drawioFileText(new File([madeUpDrawioPng(XML)], 'shop.drawio.png', { type: 'image/png' }))).toBe(XML)
    expect(await drawioFileText(new File([madeUpDrawioPng(XML)], 'shop'))).toBe(XML)
  })

  it('refuses a PNG without a diagram in plain words', async () => {
    await expect(drawioFileText(new File([madeUpPng([['Software', 'An editor']])], 'photo.png'))).rejects.toThrow(
      /This PNG holds no draw\.io diagram/,
    )
  })
})
