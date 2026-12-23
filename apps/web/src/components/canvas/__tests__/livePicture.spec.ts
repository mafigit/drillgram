import { ROOT_VIEW_ID, openView } from '@drillgram/model'
import { describe, expect, it, vi } from 'vitest'
import { PagePicture, pageDraws, same } from '../livePicture'
import { CORPUS_MEASURE } from '../../../scene/__tests__/corpusMeasure'
import { itemsIn, workspaceOf } from '../../../scene/__tests__/pictureCases'
import type { Picture, Piece } from '../../../scene/picture'

const fonts = vi.hoisted(() => ({ ready: true, load: () => Promise.resolve() }))
vi.mock('../../../export/measurer', () => ({ facesReady: () => fonts.ready, measureNow: () => CORPUS_MEASURE, measurer: () => fonts.load().then(() => CORPUS_MEASURE) }))

// The picture a page keeps for its canvas (livePicture.ts), as the core keeps one.
const piece = (id: string, x = 0, text = id): Piece => ({ id, of: 'card', box: { x, y: 0, width: 100, height: 50 }, items: [{ type: 'text', x, y: 0, text, font: { size: 10 }, width: 60 }] })
const picture = (...pieces: Piece[]): Picture => ({ title: '', credits: [], arrowheads: [], pieces })
const ids = (ones: readonly { id: string }[]) => ones.map(({ id }) => id)

describe('the picture a page keeps', () => {
  it('says all of it the first time, then what became of it since it was last asked, whatever was between', () => {
    const it = new PagePicture()
    expect(it.keep()).toEqual({ gone: [], put: [], arrowheads: [] })
    const edition = it.edition.value
    it.show(picture(piece('a'), piece('b')))
    expect(it.edition.value).not.toBe(edition)
    expect(ids(it.keep().put)).toEqual(['a', 'b'])
    expect(it.keep()).toMatchObject({ gone: [], put: [] })
    // Two pictures before it is asked again: the canvas has not seen the first of them.
    it.show(picture(piece('a'), piece('c')))
    it.show(picture(piece('a'), piece('b', 0, 'another'), piece('d')))
    const { gone, put } = it.keep()
    expect([ids(gone), ids(put)]).toEqual([[], ['b', 'd']])
  })

  it('gives the pieces of the picture it told of last, a part of them, as they are drawn at the zoom', () => {
    const it = new PagePicture()
    const area = { x: 0, y: 0, width: 200, height: 200 }
    it.show(picture(piece('far', 900), piece('b', 50), piece('a')))
    expect(it.pieces(area, 1)).toEqual({ level: 'full', holds: { from: 0.9 }, pieces: [] })
    it.keep()
    const { level, pieces } = it.pieces(area, 1)
    expect([level, ids(pieces)]).toEqual(['full', ['b', 'a']])
    expect(it.pieces(area, 0.2)).toMatchObject({ level: 'names', holds: { from: 0 }, pieces: [{ as: 'names', items: [{ type: 'rect' }] }, { items: [{ type: 'rect' }] }] })
    it.show(picture(piece('a')))
    expect(ids(it.pieces(area, 1).pieces)).toEqual(['b', 'a'])
  })

  it('knows two values that say the same from two that do not', () => {
    const one = { a: [1, { b: 'x' }], c: undefined }
    expect(same(one, structuredClone(one))).toBe(true)
    for (const other of [{ a: [1, { b: 'y' }], c: undefined }, { a: [1], c: undefined }, { a: [1, { b: 'x' }], d: undefined }, { a: [1, { b: 'x' }], c: null }, { a: [1, { b: 'x' }] }, null, 'a', [1]]) {
      expect(same(one, other), JSON.stringify(other)).toBe(false)
      expect(same(other, one), JSON.stringify(other)).toBe(false)
    }
  })

  it('draws an icon there is a picture of, and leaves one there is none of its place', () => {
    const ws = openView(workspaceOf([{ id: 'a', kind: 'box', name: 'A', icons: ['there', 'unknown'] }]), ROOT_VIEW_ID)
    const input = { reader: { hidden: new Set<string>(), notesHidden: false }, labelSize: () => ({ width: 0, height: 0 }), routes: new Map(), frameRoutes: new Map(), decisions: new Map(), iconTitle: (name: string) => name }
    const drawn = pageDraws(ws, ROOT_VIEW_ID, input, (name) => (name === 'there' ? 'there.svg' : undefined)) as Picture
    expect(drawn.pieces.flatMap(({ items }) => [...itemsIn(items)]).flatMap(({ item }) => (item.type === 'image' ? [item.icon] : []))).toEqual(['there'])
  })
  it('waits for the fonts of the page, and is drawn in what there is where they do not come', async () => {
    const ws = openView(workspaceOf([{ id: 'a', kind: 'box', name: 'A' }]), ROOT_VIEW_ID)
    const input = { reader: { hidden: new Set<string>(), notesHidden: false }, labelSize: () => ({ width: 0, height: 0 }), routes: new Map(), frameRoutes: new Map(), decisions: new Map(), iconTitle: (name: string) => name }
    const drawn = () => pageDraws(ws, ROOT_VIEW_ID, input, () => undefined)
    const ready = drawn()
    fonts.ready = false
    for (const load of [() => Promise.resolve(), () => Promise.reject(new DOMException('A network error occurred.', 'NetworkError'))]) {
      fonts.load = load
      const later = drawn()
      expect(later).toBeInstanceOf(Promise)
      // All it holds; what it gives when asked is a function of its own.
      expect(JSON.parse(JSON.stringify(await later))).toEqual(JSON.parse(JSON.stringify(await ready)))
    }
    fonts.ready = true
  })
})
