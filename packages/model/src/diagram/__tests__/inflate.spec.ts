/// <reference types="node" />
import { deflateRawSync } from 'node:zlib'
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { inflateRaw } from '../inflate'

// Raw DEFLATE (RFC 1951), unpacked by our own reader: draw.io packs a page so (J182). Checked
// against Node's zlib, which packs: stored, fixed and dynamic Huffman blocks, at every level.

describe('inflateRaw', () => {
  it('unpacks what zlib packed, at every level, of any bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 3000 }), fc.integer({ min: 0, max: 9 }), (bytes, level) => {
        expect(inflateRaw(deflateRawSync(bytes, { level }))).toEqual(bytes)
      }),
      { numRuns: 200 },
    )
  })

  it('unpacks long texts that repeat, far back too', () => {
    const text = Buffer.from(Array.from({ length: 4000 }, (_, i) => `<mxCell id="c${i % 97}" value="Box ${i % 13}"/>`).join(''))
    expect(Buffer.from(inflateRaw(deflateRawSync(text)))).toEqual(text)
    const random = Buffer.from(Array.from({ length: 70_000 }, (_, i) => (i * 7919) % 251))
    expect(Buffer.from(inflateRaw(deflateRawSync(Buffer.concat([random, random]))))).toEqual(Buffer.concat([random, random]))
  })

  it('refuses what is no deflate stream, in words', () => {
    expect(() => inflateRaw(new Uint8Array([0xff, 0xff, 0xff]))).toThrow(/cannot be unpacked/)
    expect(() => inflateRaw(new Uint8Array([]))).toThrow(/cannot be unpacked/)
    const cut = deflateRawSync(Buffer.from('hello hello hello hello'))
    expect(() => inflateRaw(cut.subarray(0, cut.length - 3))).toThrow(/cannot be unpacked/)
  })
})
