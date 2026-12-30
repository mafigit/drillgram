// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { facesFirst, facesUsed, nearestWeight, parseFaces } from '../fonts'
import { svgOf } from '../svg'
import type { PageFace } from '../fonts'
import { MONO, SANS } from '../../scene/text'
import type { DisplayItem, DisplayList } from '../../scene/display'
import { LABEL_FONT } from '../../components/canvas/labelSize'
import { boundaryNameBox, groupNameBox } from '../../components/canvas/frameNames'

// The page draws with the fonts the core measures with (#118): its stylesheet declares the core's
// faces (packages/core/fonts/faces.json), drawn, and main.css draws with the families the page
// measures in (scene/text.ts).

const FONTS = new URL('../../assets/fonts/', import.meta.url)
const css = readFileSync(new URL('fonts.css', FONTS), 'utf8')
const mainCss = readFileSync(new URL('../../assets/main.css', import.meta.url), 'utf8')
const described = JSON.parse(readFileSync(new URL('../../../../../packages/core/fonts/faces.json', import.meta.url), 'utf8')) as {
  families: Record<'sans' | 'mono', { faces: { subset: string; files: Record<string, string>; ranges: [number, number][] }[] }>
}
const faces = parseFaces(css)
const first = (families: string) => families.split(',')[0]!.trim().replace(/^['"]|['"]$/g, '')

describe("the page's fonts", () => {
  it("are the core's faces, drawn: each subset at each weight, under its range, in the order of faces.json", () => {
    for (const family of ['sans', 'mono'] as const) {
      const expected = described.families[family].faces.flatMap((face) =>
        Object.entries(face.files).map(([weight, file]) => ({ weight: Number(weight), file: file.replace(/\.ttf$/, '.woff2'), ranges: face.ranges })),
      )
      expect(faces.filter((face) => face.family === family).map(({ weight, file, ranges }) => ({ weight, file, ranges }))).toEqual(expected)
    }
    expect(faces).toHaveLength(27)
    for (const face of faces) expect(existsSync(new URL(face.file, FONTS)), face.file).toBe(true)
    for (const face of faces) expect(readFileSync(new URL(face.file, FONTS)).subarray(0, 4).toString('latin1'), face.file).toBe('wOF2')
  })

  it('are declared under the families the page measures in, and nothing else', () => {
    expect(new Set(faces.filter((face) => face.family === 'sans').map((face) => face.name))).toEqual(new Set([first(SANS)]))
    expect(new Set(faces.filter((face) => face.family === 'mono').map((face) => face.name))).toEqual(new Set([first(MONO)]))
    expect(first(SANS)).not.toMatch(/variable/i)
    expect(first(MONO)).not.toMatch(/variable/i)
  })

  it('are what main.css draws with: its sans and mono are the families the page measures in, and it names no other font', () => {
    expect(mainCss).toMatch(/@import "\.\/fonts\/fonts\.css";/)
    expect(mainCss).not.toMatch(/fontsource|Geist Variable/)
    expect(/--font-sans:\s*([^;]+);/.exec(mainCss)?.[1]).toBe(SANS)
    expect(/--font-mono:\s*([^;]+);/.exec(mainCss)?.[1]).toBe(MONO)
    const families = [...mainCss.matchAll(/font-family:\s*([^;]+);/g)].map((found) => found[1])
    expect(families.length).toBeGreaterThan(0)
    for (const family of families) expect(family).toMatch(/^var\(--font-(sans|mono)\)$/)
  })
})

describe('what the canvas measures', () => {
  it("is measured in the families the page draws with: a line's label, and the names on frames", () => {
    expect(LABEL_FONT.endsWith(` ${SANS}`)).toBe(true)
    const fonts: string[] = []
    const measure = (text: string, font: string) => {
      fonts.push(font)
      return text.length * 7
    }
    const frame = { x: 0, y: 0, width: 400, height: 300 }
    groupNameBox(frame, { name: 'Payments', type: 'AWS account' }, measure)
    boundaryNameBox(frame, { name: 'Shop', kind: 'Software System', instances: '3' }, measure)
    expect(fonts.length).toBeGreaterThan(3)
    for (const font of fonts) expect(font.endsWith(` ${SANS}`), font).toBe(true)
  })
})

describe('the weight a browser takes', () => {
  it('is the one asked for when the family has it, else the nearest as CSS matches it', () => {
    expect(nearestWeight(500, [400, 500, 600])).toBe(500)
    expect(nearestWeight(700, [400, 500, 600])).toBe(600)
    expect(nearestWeight(500, [400, 600])).toBe(400)
    expect(nearestWeight(450, [400, 500, 600])).toBe(500)
    expect(nearestWeight(300, [400, 600])).toBe(400)
    expect(nearestWeight(550, [400, 500])).toBe(500)
    // Over 500, the nearest heavier first.
    expect(nearestWeight(550, [400, 500, 600])).toBe(600)
  })
})

describe('the faces a drawing uses', () => {
  const text = (value: string, family: 'sans' | 'mono' | undefined, weight?: number): DisplayItem => ({
    type: 'text', x: 0, y: 0, text: value, font: { ...(family && { family }), size: 12, ...(weight !== undefined && { weight }) },
  }) as DisplayItem
  const list = (items: DisplayItem[]): DisplayList => ({ title: 'T', width: 10, height: 10, credits: [], arrowheads: [], items }) as unknown as DisplayList
  const picked = (items: DisplayItem[]) => facesUsed(list(items), faces).map((face: PageFace) => face.file)

  it('are the faces of each text, at its weight, whose range holds one of its characters', () => {
    expect(picked([text('Shop', 'sans', 600), text('+total: Money', 'mono', 400)])).toEqual(['geist-latin-600.woff2', 'geist-mono-latin-400.woff2'])
    // Unsaid, a weight is 400; Cyrillic is its own subset, and a text in two scripts takes both.
    expect(picked([text('Магазин Shop', 'sans')])).toEqual(['geist-cyrillic-400.woff2', 'geist-latin-400.woff2'])
  })

  it('take a weight the fonts lack as the browser does, look into groups, and leave out the texts of the reader\'s own font', () => {
    expect(picked([text('Bold', 'sans', 700), text('mid', 'mono', 500)])).toEqual(['geist-latin-600.woff2', 'geist-mono-latin-400.woff2'])
    expect(picked([{ type: 'group', items: [text('In a group', 'sans', 500)] } as unknown as DisplayItem])).toEqual(['geist-latin-500.woff2'])
    expect(picked([text('Unsaid', undefined)])).toEqual([])
    expect(picked([])).toEqual([])
  })
})

describe('the faces a drawing asks for before its first text, to be painted as an image (J5)', () => {
  const list: DisplayList = { width: 40, height: 20, title: 'One </defs>', credits: [], arrowheads: [], items: [{ type: 'text', x: 1, y: 9, text: 'Łódź', font: { size: 9, family: 'sans' }, fill: 'none' }] }
  const written = (used: readonly PageFace[]) => svgOf(list, { fonts: used.map((face) => ({ ...face, url: 'data:font/woff2;base64,AAAA' })) })

  it('are all it carries, each by a letter that no other of its family and weight has', () => {
    const svg = written(faces)
    const [before, asked, after] = /^(.*<\/defs>)((?:<text [^>]*fill="none">&#x[0-9a-f]+;<\/text>)+)(.*)$/s.exec(facesFirst(svg))!.slice(1)
    expect(before! + after!, 'the drawing, but for them').toBe(svg)
    const letters = [...asked!.matchAll(/font-family="'([^']+)'" font-weight="(\d+)" font-size="1" fill="none">&#x([0-9a-f]+);/g)].map(([, name, weight, point]) => {
      const has = parseInt(point!, 16)
      return faces.filter((face) => face.name === name && face.weight === Number(weight) && face.ranges.some(([first, last]) => has >= first && has <= last)).map((face) => face.file)
    })
    expect(letters).toEqual(faces.map((face) => [face.file]))
  })

  it('are none in a drawing without a font', () => {
    expect(facesFirst(written([]))).toBe(written([]))
  })
})
