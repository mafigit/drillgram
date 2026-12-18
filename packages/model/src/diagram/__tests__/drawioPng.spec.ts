/// <reference types="node" />
import { deflateRawSync, deflateSync } from 'node:zlib'
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { drawioOfPng, isPngBytes } from '../drawioPng'
import { readDrawio } from '../drawioRead'

// A .drawio.png (J182): draw.io saves a PNG that carries its diagram in a text chunk, a `tEXt`
// with the keyword `mxfile` and the file's XML written as a URI component; older files a `zTXt`,
// `mxGraphModel`, packed. PNG's chunks (www.w3.org/TR/png-3): a length, a type, the data, a CRC32.
// The PNGs here are built by the test, their chunks and CRCs written byte by byte.

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (bytes: Uint8Array) => {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const latin1 = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0))

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(latin1(type), 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
/** A 1 by 1 grey PNG with the chunks given between its header and its picture. */
function png(...chunks: Uint8Array[]): Uint8Array {
  const header = new Uint8Array(13)
  new DataView(header.buffer).setUint32(0, 1)
  new DataView(header.buffer).setUint32(4, 1)
  header.set([8, 0, 0, 0, 0], 8)
  const parts = [SIGNATURE, chunk('IHDR', header), ...chunks, chunk('IDAT', deflateSync(Uint8Array.of(0, 0x80))), chunk('IEND', new Uint8Array())]
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  parts.reduce((at, part) => (out.set(part, at), at + part.length), 0)
  return out
}
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  parts.reduce((at, part) => (out.set(part, at), at + part.length), 0)
  return out
}
/** A `tEXt` chunk: its keyword, a zero, its text in Latin-1. */
const text = (keyword: string, value: string) => chunk('tEXt', latin1(`${keyword}\0${value}`))
/** A `zTXt` chunk: its keyword, a zero, the method (0, deflate), the text packed. */
const ztext = (keyword: string, packed: Uint8Array) => chunk('zTXt', join(latin1(`${keyword}\0\0`), packed))

const XML =
  '<mxfile host="app.diagrams.net"><diagram id="p" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
  '<mxCell id="a" value="Größe &amp; 1+1" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="120" height="60" as="geometry"/></mxCell>' +
  '</root></mxGraphModel></diagram></mxfile>'
/** What Java's URLEncoder wrote in old files: spaces as `+`, every other byte not a letter or digit as `%XX`. */
const javaUrlEncoded = (value: string) => encodeURIComponent(value).replace(/%20/g, '+').replace(/[!'()~*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)

describe('isPngBytes', () => {
  it('knows a PNG by its signature', () => {
    expect(isPngBytes(png())).toBe(true)
    expect(isPngBytes(latin1('<mxfile/>'))).toBe(false)
    expect(isPngBytes(SIGNATURE.subarray(0, 7))).toBe(false)
  })
})

describe('drawioOfPng', () => {
  it('reads the diagram draw.io writes today: tEXt mxfile, its XML a URI component', () => {
    const file = png(text('Software', 'draw.io'), text('mxfile', encodeURIComponent(XML)))
    expect(drawioOfPng(file)).toBe(XML)
  })

  it('gives what the draw.io import then reads as the diagram', () => {
    const read = readDrawio(drawioOfPng(png(text('mxfile', encodeURIComponent(XML)))))
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['Größe & 1+1'])
  })

  it('reads older files: zTXt mxGraphModel, packed with zlib, as Java URL-encoded it', () => {
    expect(drawioOfPng(png(ztext('mxGraphModel', deflateSync(Buffer.from(javaUrlEncoded(XML))))))).toBe(XML)
  })

  it('reads a zTXt packed raw, without zlib header, as draw.io itself unpacks it', () => {
    expect(drawioOfPng(png(ztext('mxGraphModel', deflateRawSync(Buffer.from(javaUrlEncoded(XML))))))).toBe(XML)
  })

  it('reads XML written as it is, and text encoded twice', () => {
    expect(drawioOfPng(png(text('mxGraphModel', '<mxGraphModel><root/></mxGraphModel>')))).toBe('<mxGraphModel><root/></mxGraphModel>')
    expect(drawioOfPng(png(text('mxfile', encodeURIComponent(encodeURIComponent(XML)))))).toBe(XML)
  })

  it('finds the diagram after the picture too, and skips text chunks of other keywords', () => {
    const file = png(text('Comment', 'mxfile in a comment'), ztext('Title', deflateSync(Buffer.from('A title'))))
    const end = file.length - 12
    const late = join(file.subarray(0, end), text('mxfile', encodeURIComponent(XML)), file.subarray(end))
    expect(drawioOfPng(late)).toBe(XML)
  })

  it('gives back any text it was given, through tEXt and zTXt', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', minLength: 1, maxLength: 200 }), (value) => {
        const xml = `<mxfile>${value}</mxfile>`
        expect(drawioOfPng(png(text('mxfile', encodeURIComponent(xml))))).toBe(xml)
        expect(drawioOfPng(png(ztext('mxGraphModel', deflateSync(Buffer.from(javaUrlEncoded(xml))))))).toBe(xml)
      }),
      { numRuns: 100 },
    )
  })

  it('refuses a PNG without a diagram in plain words', () => {
    expect(() => drawioOfPng(png(text('Software', 'An editor')))).toThrow(/This PNG holds no draw\.io diagram/)
  })

  it('refuses what is no PNG, or is cut short, in plain words', () => {
    expect(() => drawioOfPng(latin1('<mxfile/>'))).toThrow(/This is no PNG/)
    const file = png(text('mxfile', encodeURIComponent(XML)))
    expect(() => drawioOfPng(file.subarray(0, 60))).toThrow(/This PNG is cut short/)
    expect(() => drawioOfPng(png(text('mxfile', '%E0%A4%A')))).toThrow(/cannot be read/)
  })
})
