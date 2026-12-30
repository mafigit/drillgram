import type { DisplayItem, DisplayList } from '../scene/display'

// The faces of the page's fonts (assets/fonts/fonts.css, #118) that a drawing uses, for an SVG
// that carries them: a face is a subset of Geist or Geist Mono at a weight, under its
// `unicode-range`. Read from the page's own stylesheet, so the file says what the page says.

/** One @font-face of the page's stylesheet. */
export interface PageFace {
  /** Which of the drawing's fonts it is, and its CSS family. */
  family: 'sans' | 'mono'
  name: string
  weight: number
  /** Its file, as the stylesheet names it (`geist-latin-400.woff2`). */
  file: string
  /** Its `unicode-range` as written, and as [first, last] code points. */
  range: string
  ranges: [number, number][]
}

/** A `unicode-range` as [first, last] code points. */
const rangesOf = (range: string): [number, number][] =>
  range.split(',').map((part) => {
    const [first, last] = part.trim().replace(/^U\+/i, '').split('-')
    return [parseInt(first!, 16), parseInt(last ?? first!, 16)]
  })

/** The faces a stylesheet of the page's fonts declares, in its order; a family is mono when its name says so. */
export function parseFaces(css: string): PageFace[] {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, block]) => {
    const field = (name: string) => {
      const found = new RegExp(`${name}:\\s*([^;]+);`).exec(block!)
      if (!found) throw new Error(`A face of the page's fonts has no ${name}`)
      return found[1]!.trim()
    }
    const name = field('font-family').replace(/^['"]|['"]$/g, '')
    const range = field('unicode-range')
    return {
      family: /\bmono\b/i.test(name) ? 'mono' : 'sans',
      name,
      weight: Number(field('font-weight')),
      file: /url\(\.\/([^)]+)\)/.exec(field('src'))![1]!,
      range,
      ranges: rangesOf(range),
    }
  })
}

/** The weight a browser takes for a wanted one among those a family has (CSS Fonts 4, font matching). */
export function nearestWeight(wanted: number, weights: readonly number[]): number {
  if (weights.includes(wanted)) return wanted
  const up = weights.filter((weight) => weight > wanted).sort((a, b) => a - b)
  const down = weights.filter((weight) => weight < wanted).sort((a, b) => b - a)
  if (wanted >= 400 && wanted <= 500) {
    const toFiveHundred = up.filter((weight) => weight <= 500)
    return toFiveHundred[0] ?? down[0] ?? up[0]!
  }
  return wanted < 400 ? (down[0] ?? up[0]!) : (up[0] ?? down[0]!)
}

function* textsOf(items: readonly DisplayItem[]): Generator<Extract<DisplayItem, { type: 'text' }>> {
  for (const item of items) {
    if (item.type === 'text') yield item
    else if (item.type === 'group') yield* textsOf(item.items)
  }
}

/**
 * The faces a drawing's texts are drawn with: for each text in a family of the page (one that
 * says none is the reader's own), the faces of its weight, as the browser picks it, whose range
 * holds one of its characters. In the stylesheet's order.
 */
export function facesUsed(list: DisplayList, faces: readonly PageFace[]): PageFace[] {
  const used = new Set<PageFace>()
  for (const text of textsOf(list.items)) {
    const family = text.font.family
    if (family === undefined) continue
    const own = faces.filter((face) => face.family === family)
    if (own.length === 0) continue
    const weight = nearestWeight(text.font.weight ?? 400, [...new Set(own.map((face) => face.weight))])
    for (const character of text.text) {
      const point = character.codePointAt(0)!
      for (const face of own) if (face.weight === weight && face.ranges.some(([first, last]) => point >= first && point <= last)) used.add(face)
    }
  }
  return faces.filter((face) => used.has(face))
}

/**
 * A drawing that asks for each face it carries before its first text, with a letter only that face has, painted
 * with nothing. For who paints it as an image: Chromium says it is ready (`decode`) before a face is there that
 * only the second part of a text asks for ("Łódź": "Ł" is in another file than "dz"), and leaves texts out until
 * it is, also texts that do not need that face (J5).
 */
export function facesFirst(svg: string): string {
  const faces = [...svg.matchAll(/@font-face\{font-family:'([^']+)';font-style:normal;font-weight:(\d+);src:url\([^)]*\) format\('woff2'\);unicode-range:([^}]+)\}/g)].map(([, name, weight, range]) => ({ name: name!, weight: weight!, ranges: rangesOf(range!) }))
  const letters = faces.map((face) => {
    const others = faces.filter((other) => other !== face && other.name === face.name && other.weight === face.weight)
    // From "A" on: what is before it is no letter.
    const its = face.ranges.flatMap(([first, last]) => [Math.min(Math.max(first, 0x41), last), last])
    const own = its.find((point) => !others.some((other) => other.ranges.some(([first, last]) => point >= first && point <= last))) ?? its[0]!
    return `<text font-family="'${face.name}'" font-weight="${face.weight}" font-size="1" fill="none">&#x${own.toString(16)};</text>`
  })
  return svg.replace('</defs>', () => `</defs>${letters.join('')}`)
}
