import { DiagramFormatError } from './model'

// Raw DEFLATE (RFC 1951, www.rfc-editor.org/rfc/rfc1951), unpacked: draw.io packs a page of a
// file so when asked to (J182), and a reader needs it whole and at once. Our own reading of the
// RFC: blocks stored, or coded with the fixed Huffman codes or codes of their own; lengths and
// distances back into what was unpacked so far.

const CANNOT = 'This packed draw.io page cannot be unpacked. Open it in draw.io and save it again, or turn "Compressed" off in its File > Properties.'

/** Where each length code (257 to 285) starts, and how many more bits it reads. */
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
/** Where each distance code (0 to 29) starts, and how many more bits it reads. */
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
const DISTANCE_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
/** The order the lengths of the code lengths' code come in. */
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

/** A Huffman code, canonical: how many codes there are of each length, and the symbols in order. */
interface Code {
  counts: Uint16Array
  symbols: Uint16Array
}

function codeOf(lengths: ArrayLike<number>): Code {
  const counts = new Uint16Array(16)
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]!]!++
  counts[0] = 0
  const offsets = new Uint16Array(16)
  for (let length = 1; length < 16; length++) offsets[length] = offsets[length - 1]! + counts[length - 1]!
  const symbols = new Uint16Array(lengths.length)
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) symbols[offsets[lengths[i]!]!++] = i
  return { counts, symbols }
}

const FIXED_LITERALS = codeOf(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)))
const FIXED_DISTANCES = codeOf(Array.from({ length: 30 }, () => 5))

/** The bytes of a raw DEFLATE stream, unpacked; throws `DiagramFormatError` where it is none. */
export function inflateRaw(input: Uint8Array): Uint8Array {
  let at = 0
  let bitBuffer = 0
  let bitCount = 0
  let out = new Uint8Array(Math.max(1024, input.length * 4))
  let size = 0
  const fail = (): never => {
    throw new DiagramFormatError(CANNOT)
  }
  const bits = (need: number): number => {
    while (bitCount < need) {
      if (at >= input.length) fail()
      bitBuffer |= input[at++]! << bitCount
      bitCount += 8
    }
    const value = bitBuffer & ((1 << need) - 1)
    bitBuffer >>>= need
    bitCount -= need
    return value
  }
  const room = (more: number) => {
    if (size + more <= out.length) return
    const bigger = new Uint8Array(Math.max(out.length * 2, size + more))
    bigger.set(out.subarray(0, size))
    out = bigger
  }
  const decode = (code: Code): number => {
    let value = 0
    let first = 0
    let index = 0
    for (let length = 1; length < 16; length++) {
      value |= bits(1)
      const count = code.counts[length]!
      if (value - first < count) return code.symbols[index + value - first]!
      index += count
      first = (first + count) << 1
      value <<= 1
    }
    return fail()
  }
  if (input.length === 0) fail()
  for (let last = 0; !last; ) {
    last = bits(1)
    const type = bits(2)
    if (type === 0) {
      // Stored: from the next byte, its length and that length's complement, then the bytes.
      bitBuffer = 0
      bitCount = 0
      if (at + 4 > input.length) fail()
      const length = input[at]! | (input[at + 1]! << 8)
      const complement = input[at + 2]! | (input[at + 3]! << 8)
      at += 4
      if (length !== (~complement & 0xffff) || at + length > input.length) fail()
      room(length)
      out.set(input.subarray(at, at + length), size)
      size += length
      at += length
      continue
    }
    if (type === 3) fail()
    let literals = FIXED_LITERALS
    let distances = FIXED_DISTANCES
    if (type === 2) {
      const literalCount = bits(5) + 257
      const distanceCount = bits(5) + 1
      const lengthCount = bits(4) + 4
      if (literalCount > 286 || distanceCount > 30) fail()
      const codeLengths = new Uint8Array(19)
      for (let i = 0; i < lengthCount; i++) codeLengths[CODE_LENGTH_ORDER[i]!] = bits(3)
      const lengthCode = codeOf(codeLengths)
      const lengths = new Uint8Array(literalCount + distanceCount)
      for (let i = 0; i < lengths.length; ) {
        const symbol = decode(lengthCode)
        if (symbol < 16) lengths[i++] = symbol
        else {
          const [value, repeat] = symbol === 16 ? (i === 0 ? fail() : [lengths[i - 1]!, 3 + bits(2)]) : symbol === 17 ? [0, 3 + bits(3)] : [0, 11 + bits(7)]
          if (i + repeat > lengths.length) fail()
          lengths.fill(value, i, i + repeat)
          i += repeat
        }
      }
      if (lengths[256] === 0) fail()
      literals = codeOf(lengths.subarray(0, literalCount))
      distances = codeOf(lengths.subarray(literalCount))
    }
    for (;;) {
      const symbol = decode(literals)
      if (symbol < 256) {
        room(1)
        out[size++] = symbol
        continue
      }
      if (symbol === 256) break
      const code = symbol - 257
      if (code >= 29) fail()
      const length = LENGTH_BASE[code]! + bits(LENGTH_BITS[code]!)
      const distanceCode = decode(distances)
      if (distanceCode >= 30) fail()
      const distance = DISTANCE_BASE[distanceCode]! + bits(DISTANCE_BITS[distanceCode]!)
      if (distance > size) fail()
      room(length)
      for (let i = 0; i < length; i++, size++) out[size] = out[size - distance]!
    }
  }
  return out.slice(0, size)
}
