import { DiagramFormatError } from './model'
import { inflateRaw } from './inflate'

// A .drawio.png (J182): draw.io saves a picture that carries its diagram, in a text chunk of the
// PNG (www.w3.org/TR/png-3, "tEXt", "zTXt"). Today it writes a `tEXt` with the keyword `mxfile`
// and the file's XML as a URI component; older files have a `zTXt` with the keyword
// `mxGraphModel`, packed, its XML URL-encoded as Java does (spaces as `+`). draw.io reads the
// packed text as raw DEFLATE; a zlib stream (a 2-byte header, raw DEFLATE, a 4-byte check) is
// read too. What it finds is the text the draw.io import reads, as a .drawio file's.

const NO_PNG = 'This is no PNG. Open a .drawio.png that draw.io saved, or the .drawio file.'
const NO_DIAGRAM =
  'This PNG holds no draw.io diagram. In draw.io, export it as PNG with "Include a copy of my diagram" ticked, or open the .drawio file.'
const CUT = 'This PNG is cut short: it holds no whole draw.io diagram. Save it from draw.io again, or open the .drawio file.'
const UNREADABLE = 'The draw.io diagram in this PNG cannot be read. Save it from draw.io again, or open the .drawio file.'

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** The keywords draw.io writes its diagram under. */
const KEYWORDS = new Set(['mxfile', 'mxGraphModel'])

/** Whether the bytes start as a PNG does. */
export function isPngBytes(bytes: Uint8Array): boolean {
  return bytes.length >= SIGNATURE.length && SIGNATURE.every((byte, i) => bytes[i] === byte)
}

const latin1 = (bytes: Uint8Array) => {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return text
}

/** A zTXt's packed text: zlib where it has zlib's header, else raw DEFLATE, as draw.io reads it. */
function unpacked(packed: Uint8Array): Uint8Array {
  const zlib = packed.length > 2 && (packed[0]! & 0x0f) === 8 && packed[0]! >> 4 <= 7 && ((packed[0]! << 8) | packed[1]!) % 31 === 0
  if (zlib) {
    try {
      return inflateRaw(packed.subarray(2))
    } catch {
      // Raw DEFLATE whose first bytes look like zlib's header: read it whole.
    }
  }
  return inflateRaw(packed)
}

/** The text as draw.io takes it: a URI component decoded, once or twice, as draw.io does. */
function decoded(text: string): string {
  try {
    for (let times = 0; times < 2 && text.startsWith('%'); times++) text = decodeURIComponent(text)
  } catch {
    throw new DiagramFormatError(UNREADABLE)
  }
  return text
}

/**
 * The draw.io diagram a PNG carries, as the text of its file (`<mxfile>` or `<mxGraphModel>`);
 * throws `DiagramFormatError` in words where the bytes are no PNG or carry no diagram.
 */
export function drawioOfPng(bytes: Uint8Array): string {
  if (!isPngBytes(bytes)) throw new DiagramFormatError(NO_PNG)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = SIGNATURE.length
  while (at < bytes.length) {
    if (at + 8 > bytes.length) throw new DiagramFormatError(CUT)
    const length = view.getUint32(at)
    const type = latin1(bytes.subarray(at + 4, at + 8))
    const start = at + 8
    const end = start + length
    if (end + 4 > bytes.length) throw new DiagramFormatError(CUT)
    if (type === 'IEND') break
    if (type === 'tEXt' || type === 'zTXt') {
      const data = bytes.subarray(start, end)
      const zero = data.indexOf(0)
      if (zero > 0 && KEYWORDS.has(latin1(data.subarray(0, zero)))) {
        if (type === 'tEXt') return decoded(latin1(data.subarray(zero + 1)))
        // A zTXt: its keyword, a zero, the method (0, deflate), the text packed.
        const text = new TextDecoder().decode(unpacked(data.subarray(zero + 2)))
        // Java's URL encoding wrote a space as `+`; a `+` of the text itself as `%2B`.
        return text.startsWith('%') ? decoded(text.replace(/\+/g, ' ')) : text
      }
    }
    at = end + 4
  }
  throw new DiagramFormatError(NO_DIAGRAM)
}
