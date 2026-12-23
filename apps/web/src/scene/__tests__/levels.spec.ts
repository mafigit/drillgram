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
  it('is all of it while the small print is 4 px of the screen, the names while they are, and bars beyond', () => {
    expect([2, 1, 0.79, 0.4].map(levelAt)).toEqual(['full', 'full', 'full', 'full'])
    expect([0.399, 0.3, 4 / 15].map(levelAt)).toEqual(['names', 'names', 'names'])
    expect([0.266, 0.1, 0].map(levelAt)).toEqual(['bars', 'bars', 'bars'])
  })
})

describe('a run of text far out', () => {
  it('is a bar as wide as it, half as high as its font, where its small letters are', () => {
    expect(itemsAt([text({})], 'names')).toEqual([bar({})])
    expect(itemsAt([text({ middle: true })], 'names')).toEqual([bar({ y: 47.5 })])
    expect(itemsAt([text({ anchor: 'middle' })], 'names')).toEqual([bar({ x: 60 })])
    expect(itemsAt([text({ anchor: 'end' })], 'names')).toEqual([bar({ x: 20 })])
  })
  it('stays a text at the level of the names from their size on, and is a bar at the last', () => {
    const name = text({ font: { size: 15 } })
    expect(itemsAt([name], 'names')).toEqual([name])
    expect(itemsAt([name], 'bars')).toEqual([bar({ y: 41, height: 7.5, r: 1.875 })])
  })
  it('says what part of its piece it is, as it did', () => {
    expect(itemsAt([text({ part: 'description', data: { a: 'b' } })], 'bars')).toEqual([bar({ part: 'description', data: { a: 'b' } })])
  })
  it('is one in a group too, and what is no text stays as it is', () => {
    const line: DisplayItem = { type: 'line', x1: 0, y1: 0, x2: 1, y2: 1 }
    const group = (items: DisplayItem[]): DisplayItem => ({ type: 'group', at: { x: 1, y: 2 }, items })
    expect(itemsAt([group([text({}), line])], 'bars')).toEqual([group([bar({}) as DisplayItem, line])])
  })
})

describe('a piece at a level', () => {
  const ws = workspaceOf([{ id: 'shop', kind: 'container', name: 'Shop', technology: 'Vue', description: 'Sells things to people who buy them' }])
  const input = { reader: { hidden: new Set<string>(), notesHidden: false }, labelSize: () => ({ width: 1, height: 1 }), routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(ws), iconTitle: String }
  const piece = pictureOfView(ws, ROOT_VIEW_ID, input, { measure: CORPUS_MEASURE, icons: new Set() }).pieces.find((one) => one.id === 'card:shop')!
  const texts = (level: 'full' | 'names' | 'bars') => [...itemsIn(pieceAt(piece, level).items)].flatMap(({ item }) => (item.type === 'text' ? [item.text] : []))
  it('has all its text, its name alone, none; and as many items, its id and its room as before', () => {
    expect(texts('full').length).toBeGreaterThan(2)
    expect(texts('names')).toEqual(['Shop'])
    expect(texts('bars')).toEqual([])
    const { items, ...rest } = pieceAt(piece, 'bars')
    expect({ ...rest, items: piece.items }).toEqual(piece)
    expect([...itemsIn(items)]).toHaveLength([...itemsIn(piece.items)].length)
  })
})
