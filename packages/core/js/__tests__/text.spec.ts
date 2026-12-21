// The core's lines and cuts against apps/web's `scene/text.ts` (#116, slice 5): every text of the
// scene corpus as the display list lays it out (a card's name at its width in two lines at most,
// each plain line of its text, a line's label), broken and cut by both, text.ts measuring with the
// core's own widths. They give the same lines, crafted texts of clusters of many UTF-16 units too:
// both break and cut between grapheme clusters, never inside one (src/text/wrap.rs; text.ts since
// slice 6b, before which it cut between UTF-16 units).
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { truncate, wrap } from '../../../../apps/web/src/scene/text'
import { loadCore } from '../index'
import type { ClientMeasure, Core, TextAsk, TextRole } from '../index'
import { sceneTexts } from './sceneTexts'
import type { SceneText } from './sceneTexts'

let core: Core
let texts: SceneText[]

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  texts = await sceneTexts()
}, 120_000)

const clusters = (text: string) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((part) => part.segment)
/** Whether a text has a cluster of more than one UTF-16 unit, which a cut by units would fall into. */
const cuttable = (text: string) => clusters(text).some((cluster) => cluster.length > 1)

/**
 * A client for the runs the core's fonts do not draw: an em a code point, so that a part of a
 * cluster is narrower than all of it, as a browser draws a family of emoji cut short as its people.
 */
const SIZE: Partial<Record<TextRole, number>> = { name: 15, description: 11, label: 12 }
const client: ClientMeasure = (runs) => runs.map(([role, run]) => [...run].length * SIZE[role]!)

/** text.ts's measure: the core's width, the font text.ts passes on being the role. */
function coreMeasure(): (text: string, font: string) => number {
  const known = new Map<string, number>()
  return (text, font) => {
    const key = `${font}\u0000${text}`
    let width = known.get(key)
    if (width === undefined) {
      width = core.text.width(font as TextRole, text, client)
      known.set(key, width)
    }
    return width
  }
}

/** Awkward texts the corpus may lack: clusters a cut by UTF-16 units would fall into. */
const CRAFTED: SceneText[] = [
  { role: 'name', text: '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'.repeat(12), width: 120, most: 2 },
  { role: 'name', text: `Flags ${'\u{1f1e9}\u{1f1ea}\u{1f1eb}\u{1f1f7}'.repeat(8)}`, width: 120, most: 2 },
  { role: 'description', text: 'e\u0301'.repeat(12), width: 30 },
  { role: 'label', text: `Thumbs ${'\u{1f44d}\u{1f3fd}'.repeat(20)}`, width: 100, most: 2 },
]

describe('the core lays text out as apps/web text.ts does (#116, slice 5)', () => {
  it('breaks and cuts every text of the scene corpus as text.ts does, at clusters both', () => {
    const measure = coreMeasure()
    const all = [...texts, ...CRAFTED]
    const asks: TextAsk[] = all.flatMap((text): TextAsk[] => [
      { op: 'wrap', role: text.role, text: text.text, width: text.width, ...(text.most !== undefined && { most: text.most }) },
      { op: 'truncate', role: text.role, text: text.text, width: text.width },
    ])
    const answers = core.text.layout(asks, client)
    let clustered = 0
    const otherwise: string[] = []
    all.forEach((text, i) => {
      const lines = answers[2 * i] as string[]
      const cut = answers[2 * i + 1] as string
      const theirs = wrap(text.text, text.width, text.most ?? Infinity, text.role, measure)
      const theirCut = truncate(text.text, text.width, text.role, measure)
      if (cuttable(text.text) && (lines.length > 1 || cut !== text.text)) clustered++
      if (JSON.stringify(lines) === JSON.stringify(theirs) && cut === theirCut) return
      otherwise.push(`${text.role} at ${text.width}: ${JSON.stringify(text.text.slice(0, 60))}: the core ${JSON.stringify(lines)} ${JSON.stringify(cut)}, text.ts ${JSON.stringify(theirs)} ${JSON.stringify(theirCut)}`)
    })
    expect(texts.length).toBeGreaterThan(3_000)
    expect(otherwise.slice(0, 12), `of ${all.length} texts, ${otherwise.length} laid out otherwise`).toEqual([])
    // Texts of clusters of many units broken or cut, the crafted ones at least: where cuts by units and by clusters part.
    expect(clustered).toBeGreaterThanOrEqual(CRAFTED.length)
  })

  it('never cuts a cluster, never starts a line with a mark', () => {
    const asks: TextAsk[] = [...texts, ...CRAFTED].map((text) => ({ op: 'wrap', role: text.role, text: text.text, width: text.width }))
    const answers = core.text.layout(asks, client) as string[][]
    answers.forEach((lines, i) => {
      const text = (asks[i] as { text: string }).text
      const words = clusters(text).filter((cluster) => cluster.trim() !== '')
      expect(lines.flatMap(clusters).filter((cluster) => cluster.trim() !== ''), text).toEqual(words)
      for (const line of lines) expect(/^\p{M}/u.test(line), `${JSON.stringify(line)} starts with a mark`).toBe(false)
    })
  })
})
