import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, decisionCounts } from '@drillgram/model'
import type { DisplayItem } from '../display'
import { itemsAt, levelAt, pieceAt } from '../levels'
import { pictureOfView } from '../picture'
import { CORPUS_MEASURE } from './corpusMeasure'
import { itemsIn, workspaceOf } from './pictureCases'

// How much of a live picture is drawn far out (levels.ts, #119).

const text = (more: object): DisplayItem => ({ type: 'text', x: 100, y: 50, text: 'Sells things', width: 80, font: { size: 10 }, fill: { token: 'muted-foreground' }, ...more })
const bar = (more: object) => ({ type: 'rect', x: 100, y: 44, width: 80, height: 5, r: 1.25, fill: { token: 'muted-foreground' }, fillOpacity: 0.35, ...more })

describe('the level of detail of a zoom', () => {
  it('is all of it while the small print is 4 px of the screen, and the names and labels alone beyond', () => {
    expect([2, 1, 0.79, 0.4].map(levelAt)).toEqual(['full', 'full', 'full', 'full'])
    expect([0.399, 0.3, 0.1, 0].map(levelAt)).toEqual(['names', 'names', 'names', 'names'])
  })
})

describe('a run of text far out', () => {
  it('is a bar as wide as it, half as high as its font, where its small letters are', () => {
    expect(itemsAt([text({})], 'names')).toEqual([bar({})])
    expect(itemsAt([text({ middle: true })], 'names')).toEqual([bar({ y: 47.5 })])
    expect(itemsAt([text({ anchor: 'middle' })], 'names')).toEqual([bar({ x: 60 })])
    expect(itemsAt([text({ anchor: 'end' })], 'names')).toEqual([bar({ x: 20 })])
  })
  it('stays a text where it is a name, a label or the keywords over a name, however small it is', () => {
    const read = ['title', 'label', 'keywords'].map((part) => text({ part, font: { size: 11 } }))
    expect(itemsAt(read, 'names')).toEqual(read)
    // A name with a word too long for its card is a group that cuts it off: its lines say no part of their own.
    const cut = { type: 'group', part: 'title', clip: { x: 0, y: 0, width: 80, height: 19 }, items: [text({})] } as DisplayItem
    expect(itemsAt([cut], 'names')).toEqual([cut])
  })
  it('stays a text where it is as large as a name', () => {
    const heading = text({ font: { size: 15 } })
    expect(itemsAt([heading], 'names')).toEqual([heading])
    expect(itemsAt([text({ font: { size: 14 } })], 'names')).toMatchObject([{ type: 'rect', height: 7 }])
  })
  it('says what part of its piece it is, as it did', () => {
    expect(itemsAt([text({ part: 'text', data: { a: 'b' } })], 'names')).toEqual([bar({ part: 'text', data: { a: 'b' } })])
  })
  it('is one in a group too, and what is no text stays as it is', () => {
    const line: DisplayItem = { type: 'line', x1: 0, y1: 0, x2: 1, y2: 1 }
    const group = (items: DisplayItem[]): DisplayItem => ({ type: 'group', at: { x: 1, y: 2 }, items })
    expect(itemsAt([group([text({}), line])], 'names')).toEqual([group([bar({}) as DisplayItem, line])])
  })
})

describe('a piece at a level', () => {
  const ws = workspaceOf([{ id: 'shop', kind: 'container', name: 'Shop', technology: 'Vue', description: 'Sells things to people who buy them' }])
  const input = { reader: { hidden: new Set<string>(), notesHidden: false }, labelSize: () => ({ width: 1, height: 1 }), routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(ws), iconTitle: String }
  const piece = pictureOfView(ws, ROOT_VIEW_ID, input, { measure: CORPUS_MEASURE, icons: new Set() }).pieces.find((one) => one.id === 'card:shop')!
  const texts = (level: 'full' | 'names') => [...itemsIn(pieceAt(piece, level).items)].flatMap(({ item }) => (item.type === 'text' ? [item.text] : []))
  it('has all its text, or its name alone; and as many items, its id and its room as before', () => {
    expect(texts('full').length).toBeGreaterThan(2)
    expect(texts('names')).toEqual(['Shop'])
    const { items, ...rest } = pieceAt(piece, 'names')
    expect({ ...rest, items: piece.items }).toEqual(piece)
    expect([...itemsIn(items)]).toHaveLength([...itemsIn(piece.items)].length)
  })
})
