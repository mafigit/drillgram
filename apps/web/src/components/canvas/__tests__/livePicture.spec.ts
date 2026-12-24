import { ROOT_VIEW_ID, openView } from '@drillgram/model'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watch } from 'vue'
import { PageDrawing, PagePicture, pageDraws, same } from '../livePicture'
import { CORPUS_MEASURE } from '../../../scene/__tests__/corpusMeasure'
import { itemsIn, workspaceOf } from '../../../scene/__tests__/pictureCases'
import { CARDS_AT_A_TIME, whole } from '../../../scene/picture'
import type { LiveView, Making, Picture, Piece } from '../../../scene/picture'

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
    const drawn = whole(pageDraws(ws, ROOT_VIEW_ID, input, (name) => (name === 'there' ? 'there.svg' : undefined)) as Making<LiveView>)
    expect(drawn.pieces.flatMap(({ items }) => [...itemsIn(items)]).flatMap(({ item }) => (item.type === 'image' ? [item.icon] : []))).toEqual(['there'])
  })
  it('waits for the fonts of the page, and is drawn in what there is where they do not come', async () => {
    const ws = openView(workspaceOf([{ id: 'a', kind: 'box', name: 'A' }]), ROOT_VIEW_ID)
    const input = { reader: { hidden: new Set<string>(), notesHidden: false }, labelSize: () => ({ width: 0, height: 0 }), routes: new Map(), frameRoutes: new Map(), decisions: new Map(), iconTitle: (name: string) => name }
    const drawn = () => pageDraws(ws, ROOT_VIEW_ID, input, () => undefined)
    const ready = whole(drawn() as Making<LiveView>)
    fonts.ready = false
    for (const load of [() => Promise.resolve(), () => Promise.reject(new DOMException('A network error occurred.', 'NetworkError'))]) {
      fonts.load = load
      const later = drawn()
      expect(later).toBeInstanceOf(Promise)
      // All it holds; what it gives when asked is a function of its own.
      expect(JSON.parse(JSON.stringify(whole(await later)))).toEqual(JSON.parse(JSON.stringify(ready)))
    }
    fonts.ready = true
  })
})

describe('what the page draws of a view', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] }))
  afterEach(() => {
    vi.useRealTimers()
    fonts.ready = true
  })
  const CARDS = 3 * CARDS_AT_A_TIME
  const named = (name: string) => openView(workspaceOf(Array.from({ length: CARDS }, (_, i) => ({ id: `a${i}`, kind: 'box', name: `${name} ${i}`, icons: ['one'] }))), ROOT_VIEW_ID)
  /** With what it showed and how, how often it ended, and how many cards were drawn since that was last asked. */
  function drawing() {
    let cards = 0
    const input = { reader: { hidden: new Set<string>(), notesHidden: false }, labelSize: () => ({ width: 0, height: 0 }), routes: new Map(), frameRoutes: new Map(), decisions: new Map(), iconTitle: (name: string) => (cards++, name) }
    const shown: [name: string, inPieces: boolean][] = []
    let ended = 0
    const it = new PageDrawing(
      ({ pieces }, inPieces) => void shown.push([pieces[0]!.name!.split(' ')[0]!, inPieces]),
      () => void ended++,
    )
    const draw = (name: string, inPieces: boolean) => it.draw([named(name), ROOT_VIEW_ID, input, () => 'one.svg'], inPieces)
    const frame = async () => {
      cards = 0
      vi.advanceTimersToNextFrame()
      await settled()
      return cards
    }
    return { it, draw, shown, frame, ended: () => ended, cards: () => cards }
  }
  /** All that waits for no frame is done. */
  const settled = () => new Promise((done) => setTimeout(done))

  it('is made in one go, or so many cards a frame, and is the same', async () => {
    const { it, draw, shown, frame, ended, cards } = drawing()
    await draw('Whole', false)
    const all = cards()
    expect([all >= CARDS, shown, ended(), it.busy.value]).toEqual([true, [['Whole', false]], 1, false])
    const done = draw('Later', true)
    await settled()
    expect([it.busy.value, shown.length]).toEqual([true, 1])
    const each: number[] = []
    while (it.busy.value) each.push(await frame())
    await done
    expect(Math.max(...each)).toBeLessThanOrEqual(all / 3)
    expect(each.reduce((sum, some) => sum + some, 0)).toBe(all)
    expect([shown[1], ended(), vi.getTimerCount()]).toEqual([['Later', true], 2, 0])
  })

  it('is busy once where it takes frames, and not at all where it is made in one go', async () => {
    const { it, draw, frame } = drawing()
    const said: boolean[] = []
    const stop = watch(it.busy, (now) => void said.push(now), { flush: 'sync' })
    await draw('Whole', false)
    expect(said).toEqual([])
    const done = draw('Later', true)
    while (it.busy.value) await frame()
    await done
    expect(said).toEqual([true, false])
    stop()
  })

  it('comes to its end whatever changes meanwhile, and the last of that is next', async () => {
    const { it, draw, shown, frame, ended } = drawing()
    const all = ['first', 'between', 'last'].map((name) => draw(name, true))
    while (it.busy.value) await frame()
    await Promise.all(all)
    expect([shown, ended()]).toEqual([[['first', true], ['last', true]], 1])
  })

  it('makes way for one that is to be seen at once, and for who draws in its place', async () => {
    const { it, draw, shown, frame, ended } = drawing()
    void draw('old', true)
    await settled()
    await frame()
    await draw('new', false)
    for (let i = 0; i < 9; i++) await frame()
    expect([shown, ended(), it.busy.value]).toEqual([[['new', false]], 1, false])
    void draw('old', true)
    await settled()
    await frame()
    it.stop()
    for (let i = 0; i < 9; i++) await frame()
    expect([shown.length, ended(), it.busy.value, vi.getTimerCount()]).toEqual([1, 1, false, 0])
  })

  it('says of one that cannot be drawn that it cannot, and is not busy with it for ever', async () => {
    const { it, shown, frame, ended } = drawing()
    for (const inPieces of [false, true]) {
      const failed = expect(it.draw([named('A'), 'no such view', undefined as never, () => undefined], inPieces)).rejects.toThrow()
      for (let i = 0; i < 3; i++) await frame()
      await failed
      expect(it.busy.value).toBe(false)
    }
    expect([shown, ended()]).toEqual([[], 2])
  })
})
