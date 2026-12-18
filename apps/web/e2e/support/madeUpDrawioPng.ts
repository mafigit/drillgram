// A made-up .drawio.png (J182): a PNG of one grey pixel that carries a draw.io file in a `tEXt`
// chunk with the keyword `mxfile`, its XML a URI component, as draw.io writes it when "Include a
// copy of my diagram" is ticked. Written byte by byte here, CRC32 and all, so that no binary file
// is kept (www.w3.org/TR/png-3).

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes: Uint8Array): number {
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

/** One pixel's scanline (filter 0, grey 0x80) in a zlib stream of one stored block, with its Adler-32. */
const PIXEL = Uint8Array.of(0x78, 0x01, 0x01, 0x02, 0x00, 0xfd, 0xff, 0x00, 0x80, 0x00, 0x82, 0x00, 0x81)

/** A PNG of one grey pixel with the text chunks given (keyword and text) before its picture. */
export function madeUpPng(texts: [keyword: string, text: string][] = []): Uint8Array<ArrayBuffer> {
  const header = new Uint8Array(13)
  new DataView(header.buffer).setUint32(0, 1)
  new DataView(header.buffer).setUint32(4, 1)
  header.set([8, 0, 0, 0, 0], 8)
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', header),
    ...texts.map(([keyword, text]) => chunk('tEXt', latin1(`${keyword}\0${text}`))),
    chunk('IDAT', PIXEL),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  parts.reduce((at, part) => (out.set(part, at), at + part.length), 0)
  return out
}

/** A .drawio.png carrying the draw.io file `xml`, as draw.io saves one. */
export const madeUpDrawioPng = (xml: string) => madeUpPng([['Software', 'draw.io'], ['mxfile', encodeURIComponent(xml)]])
