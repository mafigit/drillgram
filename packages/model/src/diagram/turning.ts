/**
 * The sine and cosine of an angle within a turn or two, alike in every engine and on every machine:
 * where a turned figure lies is a sum of them, and an import must give the same places everywhere.
 * `Math.sin` does not: V8 built for arm64 fuses its multiplications and additions and gives another
 * last bit for about one angle in a hundred, JavaScriptCore takes the system's. This is fdlibm
 * (Sun Microsystems, 1993) as V8 on x86-64 computes it, to the last bit; JavaScript never fuses, so
 * it is the same everywhere. The core's is `packages/core/src/import/turning.rs`.
 */

const bits = new DataView(new ArrayBuffer(8))

/** The upper half of a number's bits, which orders numbers above 0 as the numbers are. */
function upper(n: number): number {
  bits.setFloat64(0, Math.abs(n))
  return bits.getUint32(0)
}

const exponent = (n: number) => upper(n) >>> 20

/** A number whose upper half is `top` and whose lower half is 0. */
function fromUpper(top: number): number {
  bits.setUint32(0, top)
  bits.setUint32(4, 0)
  return bits.getFloat64(0)
}

/** π/2: its first 33 bits, the next 33, the next 33, and after each of them what is left. */
const QUARTER: [number, number][] = [
  [1.5707963267341256, 6.077100506506192e-11],
  [6.077100506303966e-11, 2.0222662487959506e-21],
  [2.0222662487111665e-21, 8.4784276603689e-32],
]

/** An angle as quarter turns and what is left of it, in two parts, the second what the first rounds off. */
function reduced(angle: number): [number, number, number] {
  const far = Math.abs(angle)
  const top = upper(angle)
  // An eighth of a turn at most.
  if (top <= 0x3fe921fb) return [0, angle, 0]
  const turns = top < 0x4002d97c ? 1 : Math.trunc(far * 0.6366197723675814 + 0.5)
  let rest = far - turns * QUARTER[0]![0]
  let lost = turns * QUARTER[0]![1]
  let first = rest - lost
  // Near a quarter turn the difference has few bits left: more of π/2.
  for (const [step, most] of [[1, 16], [2, 49]] as const) {
    if (exponent(angle) - exponent(first) <= most) break
    const before = rest
    lost = turns * QUARTER[step]![0]
    rest = before - lost
    lost = turns * QUARTER[step]![1] - (before - rest - lost)
    first = rest - lost
  }
  const second = rest - first - lost
  return angle < 0 ? [-turns, -first, -second] : [turns, first, second]
}

/** The sine of what is left, within an eighth of a turn. */
function sine(x: number, y: number): number {
  if (upper(x) < 0x3e400000) return x
  const z = x * x
  const cube = z * x
  const r = 8.33333333332249e-3 + z * (-1.984126982985795e-4 + z * (2.7557313707070068e-6 + z * (-2.5050760253406863e-8 + z * 1.58969099521155e-10)))
  const THIRD = -1.6666666666666632e-1
  return y === 0 ? x + cube * (THIRD + z * r) : x - (z * (0.5 * y - cube * r) - y - cube * THIRD)
}

/** The cosine of what is left, within an eighth of a turn. */
function cosine(x: number, y: number): number {
  const top = upper(x)
  if (top < 0x3e400000) return 1
  const z = x * x
  const r = z * (4.16666666666666e-2 + z * (-1.388888888887411e-3 + z * (2.480158728947673e-5 + z * (-2.7557314351390663e-7 + z * (2.087572321298175e-9 + z * -1.1359647557788195e-11)))))
  const rest = z * r - x * y
  // From 0.3 on a part of the half square is taken off first, which one step does without rounding.
  if (top < 0x3fd33333) return 1 - (0.5 * z - rest)
  const part = top > 0x3fe90000 ? 0.28125 : fromUpper(top - 0x00200000)
  return 1 - part - (0.5 * z - part - rest)
}

/** `Math.sin(angle)` as V8 on x86-64 says it. */
export function sin(angle: number): number {
  const [turns, x, y] = reduced(angle)
  switch (turns & 3) {
    case 0:
      return sine(x, y)
    case 1:
      return cosine(x, y)
    case 2:
      return -sine(x, y)
    default:
      return -cosine(x, y)
  }
}

/** `Math.cos(angle)` as V8 on x86-64 says it. */
export function cos(angle: number): number {
  const [turns, x, y] = reduced(angle)
  switch (turns & 3) {
    case 0:
      return cosine(x, y)
    case 1:
      return -sine(x, y)
    case 2:
      return -cosine(x, y)
    default:
      return sine(x, y)
  }
}
