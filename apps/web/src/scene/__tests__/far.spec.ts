import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, decisionCounts, openView } from '@drillgram/model'
import type { Point } from '@drillgram/model'
import type { DisplayItem, Measure } from '../display'
import { reaches } from '../changes'
import { farAt, holdsAt } from '../levels'
import { liveViewOf } from '../picture'
import type { Box, LiveView, Piece } from '../picture'
import { UNLIT } from '../farPlaces'
import type { Lit, Sight } from '../farPlaces'
import type { SceneInput } from '../scene'
import { plainLines } from '../../lib/markdown'
import { CORPUS_MEASURE } from './corpusMeasure'
import { CARD, laidField } from './labelField'
import { PICTURE_CASES, itemsIn, pictureFaults, workspaceOf } from './pictureCases'
import type { PictureCase } from './pictureCases'

// A live picture far out (levels.ts, #119): names and labels drawn larger, so that they are read
// down to a zoom of 0.35 (J9, J130, J136), each card drawn once for every step of the zoom.

/** One zoom of each step, and the borders of some. */
const ZOOMS = [0.899, 0.8, 0.75, 0.7, 0.65, 0.6, 0.51, 0.48, 0.45, 0.42, 0.41, 0.4, 0.36, 0.35, 0.33, 0.3, 0.29, 0.1]

/** The corpus' letters, a place where a line may break taking no room, as in a browser. */
const MEASURE: Measure = (text, font) => CORPUS_MEASURE(text.replace(/[\u200b\u00ad]/g, ''), font)

const viewOf = ({ workspace, view, perspective, icons, locked }: PictureCase, more: Partial<SceneInput> = {}): LiveView =>
  liveViewOf(
    openView(workspace, view),
    view,
    { reader: { hidden: new Set(), notesHidden: false, perspective: workspace.tags?.find((one) => one.id === perspective) }, labelSize: (text) => ({ width: 7 * text.length, height: 16 }), routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(workspace), iconTitle: (name) => `Icon ${name}`, locked, ...more },
    { measure: MEASURE, icons: new Set(icons) },
  )
/** The Overview with these boxes, `size` each. */
const boxes = (objects: object[], size?: { width: number; height: number }) =>
  viewOf({ why: '', view: ROOT_VIEW_ID, icons: ['go'], workspace: workspaceOf(objects.map((one) => ({ kind: 'box', ...one })), [], size && { view: { sizes: Object.fromEntries(objects.map((one) => [(one as { id: string }).id, size])) } }) })
/** A piece as it is drawn at a zoom, with all labels placed. */
function atZoom(view: LiveView, piece: Piece, zoom: number): Piece {
  view.goTo(zoom)
  view.place()
  return view.at(piece)
}
const cardAt = (view: LiveView, id: string, zoom: number): Piece => atZoom(view, view.pieces.find((one) => one.id === `card:${id}`)!, zoom)

interface Run {
  text: string
  size: number
  left: number
  right: number
  y: number
  full?: string
}
/** What a part of a piece says, run by run as they are painted. */
function runsOf(items: readonly DisplayItem[], part: string): Run[] {
  const groups = items.flatMap(function find(item): DisplayItem[] {
    return item.part === part ? [item] : item.type === 'group' ? item.items.flatMap(find).map((one) => ({ type: 'group', at: item.at, scale: item.scale, items: [one] }) as DisplayItem) : []
  })
  return [...itemsIn(groups)].flatMap(({ item, x, y }) => {
    if (item.type !== 'text') return []
    const width = item.width!
    const left = item.anchor === 'middle' ? item.x - width / 2 : item.anchor === 'end' ? item.x - width : item.x
    return [{ text: item.text, size: ((x(1) - x(0)) || 1) * item.font.size, left: x(left), right: x(left + width), y: y(item.y), full: item.full }]
  })
}
const has = (piece: Piece, part: string) => [...itemsIn(piece.items)].some(({ item }) => item.part === part)
/** A name over lines as one again. */
const joined = (runs: readonly Run[]) => runs.map(({ text }) => text).join(' ').replace(/- /g, '').replace(/\s/g, '')

describe('the sizes of what is read far out', () => {
  it('are 12 px of the screen for a name and 10 for a label or a text at the least, as long as 34 px of the diagram are that, and never more than those', () => {
    expect([1, 0.9].map(farAt)).toEqual([undefined, undefined])
    for (let zoom = 0.899; zoom > 0.02; zoom *= 0.995) {
      const far = farAt(zoom)!
      expect(far.name.least * zoom, `a name at ${zoom}`).toBeGreaterThanOrEqual(Math.min(12, 34 * zoom) - 1e-9)
      // Hardly larger than it has to be, but for the size a name has where it fits in one line.
      if (zoom > 0.36) expect(far.name.least * zoom, `a name at ${zoom}`).toBeLessThan(12 * 1.15)
      expect(far.name.most).toBe(Math.max(22, far.name.least))
      expect(far.name.least).toBeLessThanOrEqual(34)
      for (const size of [far.small, far.label]) if (size !== undefined) expect(size * zoom, `at ${zoom}`).toBeGreaterThanOrEqual(10 - 1e-9)
      expect(far.small === undefined, `at ${zoom}`).toBe(zoom < 10 / 34)
      expect(far.label === undefined, `at ${zoom}`).toBe(zoom >= 0.7 || zoom < 10 / 34)
      expect(far.waits, `at ${zoom}`).toBe(zoom < 10 / 34)
    }
  })

  it('change in steps, and for a name whose word would break at half of one, of which the next holds a little when the zoom turns back', () => {
    let steps = 0
    let holds = holdsAt(1)
    for (let zoom = 1; zoom > 0.02; zoom -= 0.0001) {
      if (zoom >= holds.from) continue
      steps++
      expect(farAt(zoom)).not.toEqual(farAt(zoom + 0.0001))
      holds = holdsAt(zoom)
      expect(holds.to! / (zoom + 0.0001)).toBeGreaterThan(1.059)
    }
    expect(steps).toBe(18)
  })
})

describe('a card far out', () => {
  it.each(PICTURE_CASES)('says its name larger, whole or cut and saying the rest, its text whole or not, and nothing outside its room: $why', (one) => {
    const view = viewOf(one)
    for (const zoom of ZOOMS) {
      const far = farAt(zoom)!
      const pieces = view.pieces.map((piece) => atZoom(view, piece, zoom))
      expect(pictureFaults({ ...view, pieces }), `at ${zoom}`).toEqual([])
      for (const [at, near] of view.pieces.entries()) {
        const piece = pieces[at]!
        const { items: _, box: __, as: ___, ...rest } = piece
        expect({ ...rest, items: near.items, box: near.box }, 'nothing else becomes another').toEqual(near)
        if (near.of !== 'card' || piece === near) continue
        const where = `${piece.id} at ${zoom}`
        const [was, now] = [runsOf(near.items, 'title'), runsOf(piece.items, 'title')]
        expect(now.length > 0, where).toBe(was.length > 0)
        if (near.data!.drawn === undefined) expect(has(piece, 'type'), where).toBe(false)
        const under = near.data!.shape === undefined && !near.data!['card-name']!.match(/^\s*$/) ? near.rect! : undefined
        // The name of a junction stands under it and is wider than that near too.
        const beside = under !== undefined && was.some(({ left, right }) => left < under.x || right > under.x + under.width)
        for (const { size, left, right } of now) {
          expect(size, where).toBeGreaterThanOrEqual(Math.min(far.name.least, far.port) - 1e-6)
          if (under && !beside) expect(left >= under.x - 0.01 && right <= under.x + under.width + 0.01, `${where}: ${left} to ${right}`).toBe(true)
        }
        // What stands in a card starts under one line of its name.
        if (near.data!.container !== undefined) expect(now.length, where).toBe(1)
        const cut = now.find(({ full }) => full !== undefined)
        const whole = (runs: readonly Run[]) => (runs.find(({ full }) => full !== undefined)?.full ?? joined(runs)).replace(/\s/g, '')
        if (now.length > 0 && !cut) expect(joined(now).replaceAll('-', ''), where).toBe(whole(was).replaceAll('-', ''))
        for (const text of [...itemsIn(piece.items)].flatMap(({ item }) => (item.type === 'group' && item.part === 'text' && near.data!.shape !== 'stickyNote' && item.data?.['drawn-text'] === undefined ? [item] : []))) expect(text.full, `${where}: a text is whole or it waits`).toBeUndefined()
      }
    }
  })

  it('has its name in three lines at the most, larger where its longest word leaves the room, and breaks a word too wide at its least, never within 3 letters of its ends', () => {
    const size = { width: 220, height: 120 }
    const view = boxes([
      { id: 'shop', name: 'Shop' },
      { id: 'word', name: 'Recommendations' },
      { id: 'joined', name: 'PerMinuteTariff' },
      { id: 'long', name: 'Donaudampfschifffahrtsgesellschaft' },
      { id: 'many', name: 'Customer Relationship Management Integration Platform of all the regions' },
    ], size)
    const named = (id: string, zoom: number) => runsOf(cardAt(view, id, zoom).items, 'title')
    expect(named('shop', 0.75)).toMatchObject([{ text: 'Shop', size: 22 }])
    // A letter is 0.6 of its font wide here: 15 of them fit at 22 px.
    expect(named('word', 0.75)).toMatchObject([{ text: 'Recommendations', size: 22 }])
    expect(named('word', 0.45)[0]!.size).toBe(farAt(0.45)!.name.least)
    expect(named('word', 0.36).map(({ text }) => text)).toEqual(['Recommen-', 'dations'])
    expect(named('joined', 0.36).map(({ text }) => text)).toEqual(['PerMinute', 'Tariff'])
    for (const zoom of ZOOMS) {
      for (const id of ['word', 'joined', 'long', 'many']) {
        const lines = named(id, zoom)
        expect(lines.length).toBeLessThanOrEqual(3)
        const top = Math.min(...lines.map((line) => line.y - 0.75 * line.size))
        const card = view.pieces.find((one) => one.id === `card:${id}`)!.rect!
        expect(top, `${id} at ${zoom}`).toBeGreaterThan(card.y)
        expect(Math.max(...lines.map((line) => line.y)), `${id} at ${zoom}`).toBeLessThan(card.y + card.height)
        for (const { text } of id === 'many' ? [] : lines) expect(text.replace(/[-…]/g, '').length, `${id} at ${zoom}: ${text}`).toBeGreaterThanOrEqual(3)
      }
      const many = named('many', zoom)
      expect(many.at(-1)!.text.endsWith('…')).toBe(many.at(-1)!.full !== undefined)
      if (many.at(-1)!.full) expect(many.at(-1)!.full).toBe('Customer Relationship Management Integration Platform of all the regions')
    }
    expect(named('many', 0.35).at(-1)!.full).toBeDefined()
  })

  it('breaks no word that has room at 12 px of the screen and a little more, and is another one just where it says so', () => {
    const names = ['Recommendations', 'Order Management', 'Fulfilments', 'Shop Subscriptions', 'Notifications Desk']
    const view = boxes(names.map((name, at) => ({ id: `n${at}`, name })), { width: 220, height: 120 })
    const shown = new Map<string, readonly DisplayItem[]>()
    for (let zoom = 0.899; zoom > 0.36; zoom *= 0.997) {
      for (const [at, name] of names.entries()) {
        const card = cardAt(view, `n${at}`, zoom)
        const lines = runsOf(card.items, 'title')
        const where = `${name} at ${zoom}: ${lines.map(({ text }) => text).join('|')}`
        expect(Math.min(...lines.map(({ size }) => size)) * zoom, where).toBeGreaterThanOrEqual(12 - 1e-9)
        // The room of a name is the card's, less its edge and 4 px on both sides.
        const longest = Math.max(...name.split(' ').map((word) => MEASURE(word, '600 15px sans-serif')))
        if ((longest * 1.01 * (12 * 1.065)) / zoom / 15 <= 210) expect(lines.every(({ text }) => !text.endsWith('-')), where).toBe(true)
        // On a card as tall as this three lines are not cut either.
        expect(lines.every(({ full }) => full === undefined), where).toBe(true)
        const said = `${at} ${card.as}`
        expect(card.items, where).toEqual(shown.get(said) ?? card.items)
        shown.set(said, card.items)
      }
    }
    // Some of them at one half of a step alone.
    expect([...shown.keys()].filter((said) => said.endsWith('+')).length).toBeGreaterThan(0)
  })

  it('says its text larger where all of it has room under the name, and else not at all', () => {
    const view = boxes([
      { id: 'short', name: 'Online Shop', description: 'Sells books' },
      { id: 'long', name: 'Warehouse', description: `Keeps ${'every book there is and '.repeat(6)} more.` },
      { id: 'code', name: 'Order', kind: 'code', technology: 'Go struct', description: 'ID int' },
      { id: 'class', name: 'Order', uml: { metaclass: 'Class' }, description: 'One' },
    ], { width: 220, height: 160 })
    const said = (id: string, zoom: number) => runsOf(cardAt(view, id, zoom).items, 'text')
    for (const zoom of [0.8, 0.6]) {
      expect(said('short', zoom).map(({ text }) => text).join(' '), String(zoom)).toBe(plainLines('Sells books')[0])
      for (const id of ['short', 'code', 'class']) for (const { size } of said(id, zoom)) expect(size).toBeCloseTo(farAt(zoom)!.small!, 6)
      expect(said('code', zoom).length + said('class', zoom).length).toBeGreaterThan(1)
      expect(said('long', zoom)).toEqual([])
    }
    // Further out than its letters are read: none.
    for (const id of ['short', 'code', 'class']) expect(said(id, 0.29)).toEqual([])
  })

  it('says the text of a drawing as it was drawn, small, and as much of it as there is room for (J180)', () => {
    const said = 'Sells books and keeps them'
    const long = Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n\n')
    const looks = [{ id: 'plain' }, { id: 'code', kind: 'code', technology: 'Go struct' }, { id: 'class', uml: { metaclass: 'Class' } }, { id: 'table', shape: 'table' }]
    const drawn = (more: object) => boxes(looks.map((look) => ({ name: 'Shop', ...look, ...more })), { width: 260, height: 220 })
    const texts = (view: LiveView, id: string, zoom: number) => runsOf(cardAt(view, id, zoom).items, 'text')
    const [small, full, ours] = [drawn({ description: said, drawnText: true }), drawn({ description: long, drawnText: true }), drawn({ description: long })]
    for (const { id } of looks) {
      const [near, nearLong] = [texts(small, id, 1), texts(full, id, 1)]
      expect(near.length, id).toBeGreaterThan(0)
      for (const zoom of ZOOMS) {
        const where = `${id} at ${zoom}`
        expect(texts(small, id, zoom).map(({ text, size }) => ({ text, size })), where).toEqual(near.map(({ text, size }) => ({ text, size })))
        const some = texts(full, id, zoom)
        expect(some.length, where).toBeGreaterThan(0)
        expect(some.map(({ text }) => text), where).toEqual(nearLong.slice(0, some.length).map(({ text }) => text))
        expect(texts(ours, id, zoom), `${where}, of ours`).toEqual([])
      }
    }
  })

  it('has its kind as a chip on its corner as large as its name can be, its top edge in that colour, and where it opens there too; a badge at its foot where it has parts', () => {
    const view = boxes([
      { id: 'shop', name: 'Shop', kind: 'softwareSystem' },
      { id: 'web', name: 'Web', kind: 'container', parent: 'shop' },
      { id: 'bank', name: 'Bank', kind: 'softwareSystem', external: true },
      { id: 'plain', name: 'Plain' },
      { id: 'store', name: 'Store', kind: 'container', shape: 'cylinder' },
      { id: 'buyer', name: 'Buyer', kind: 'person' },
    ])
    for (const zoom of ZOOMS) {
      const far = farAt(zoom)!
      const card = (id: string) => cardAt(view, id, zoom)
      const rect = (id: string) => card(id).rect!
      const boxOf = (id: string, part: string) => {
        const found = [...itemsIn(card(id).items)].filter(({ item }) => item.part === part)
        const inside = found.flatMap(({ item }) => (item.type === 'group' ? [...itemsIn([item])] : []))
        const xs = inside.flatMap(({ item, x, y }) => (item.type === 'rect' ? [{ left: x(item.x), top: y(item.y), right: x(item.x + item.width), bottom: y(item.y + item.height) }] : item.type === 'circle' ? [{ left: x(item.cx - item.r), top: y(item.cy - item.r), right: x(item.cx + item.r), bottom: y(item.cy + item.r) }] : []))
        return { left: Math.min(...xs.map((one) => one.left)), top: Math.min(...xs.map((one) => one.top)), right: Math.max(...xs.map((one) => one.right)), bottom: Math.max(...xs.map((one) => one.bottom)) }
      }
      expect(['shop', 'bank', 'store'].map((id) => has(card(id), 'kind')), String(zoom)).toEqual([true, true, true])
      expect(has(card('plain'), 'kind')).toBe(false)
      const chip = boxOf('bank', 'kind')
      expect(chip.right - chip.left).toBeGreaterThanOrEqual(far.name.most)
      expect(chip.right - chip.left).toBeLessThan(far.name.most + 2)
      expect(chip.left).toBeLessThan(rect('bank').x)
      // What has no parts opens where the chip is; what has, by a badge of 24 px of the screen half out of its foot.
      expect(boxOf('bank', 'open')).toEqual(chip)
      const badge = boxOf('shop', 'open')
      expect((badge.right - badge.left) * zoom).toBeGreaterThanOrEqual(Math.min(24, 80 * zoom) - 1e-9)
      expect(badge.top).toBeLessThan(rect('shop').y + rect('shop').height)
      expect(badge.bottom).toBeGreaterThan(rect('shop').y + rect('shop').height)
      const edgeOf = (id: string) => [...itemsIn(card(id).items)].flatMap(({ item }) => (item.type === 'path' && item.data?.edge !== undefined ? [item.fill] : []))
      expect(['shop', 'bank', 'plain', 'store', 'buyer'].map(edgeOf)).toEqual([[{ token: 'kind-softwareSystem' }], [{ token: 'muted-foreground' }], [], [], [{ token: 'kind-person' }]])
      // A person's figure stands over that edge, whole.
      const parts = [...itemsIn(card('buyer').items)].flatMap(({ item }) => (item.type === 'path' && item.data?.edge !== undefined ? ['edge'] : item.part === 'figure' ? ['figure'] : []))
      expect([parts[0], parts.slice(1).every((part) => part === 'figure'), parts.length > 1]).toEqual(['edge', true, true])
    }
  })

  it('says the name of a container clear of the chip of its kind on its corner and of the badge at its foot, in the middle where it is short, its icons beside it', () => {
    const one = PICTURE_CASES.find(({ why }) => why.startsWith('other containers'))!
    const named = (name: string): PictureCase => ({ ...one, workspace: { ...one.workspace, model: { ...one.workspace.model, objects: one.workspace.model.objects.map((object) => (object.parent ? object : { ...object, name, kind: object.id === 'hardly' ? 'softwareSystem' : object.id === 'table' ? 'component' : object.kind })) } } })
    const reach = (items: readonly DisplayItem[], part: string) => {
      const inside = [...itemsIn(items)].flatMap(({ item }) => (item.part === part && item.type === 'group' ? [...itemsIn([item])] : []))
      const all = inside.flatMap(({ item, x, y }) => (item.type === 'rect' ? [{ right: x(item.x + item.width), top: y(item.y) }] : item.type === 'circle' ? [{ right: x(item.cx + item.r), top: y(item.cy - item.r) }] : []))
      return { right: Math.max(...all.map(({ right }) => right)), top: Math.min(...all.map(({ top }) => top)) }
    }
    const [long, short] = [viewOf(named('A name that runs on for much longer than its card is wide')), viewOf(named('Shop'))]
    for (const zoom of ZOOMS) {
      for (const id of ['class', 'code', 'table', 'iconed', 'hardly']) {
        const { items, rect } = cardAt(long, id, zoom)
        const where = `${id} at ${zoom}`
        const [line, ...more] = runsOf(items, 'title')
        expect(more, where).toEqual([])
        expect(line!.full, where).toBeDefined()
        expect(reach(items, 'open').top, where).toBeGreaterThan(line!.y)
        const chip = reach(items, 'kind').right
        expect(has(cardAt(long, id, zoom), 'kind'), where).toBe(['code', 'table', 'hardly'].includes(id))
        const icon = [...itemsIn(items)].flatMap(({ item }) => (item.type === 'image' ? [item.x] : []))[0]
        if (id !== 'code') for (const from of [line!.left, icon ?? Infinity]) expect(from, where).toBeGreaterThanOrEqual(Math.max(chip, rect!.x + 5) - 0.01)
        // Of one with neither, all its room is its name's: nothing is in its corner.
        if (id === 'class') expect(line!.left - rect!.x, where).toBeLessThan(5 + line!.size)
        const [own] = runsOf(cardAt(short, id, zoom).items, 'title')
        if (id !== 'code') expect((own!.left + own!.right) / 2, where).toBeCloseTo(rect!.x + 150, 6)
      }
    }
  })

  it('has the name of a port outside its box no wider than near: it wraps at its spaces, beside the port around its middle, over and under it away from it (J179)', () => {
    const port = (id: string, more: object = {}) => ({ id, name: id, parent: 'engine', kind: 'box', sysml: { metaclass: 'PortUsage', type: '~PowerPort' }, ...more })
    const sides = { left: { x: 28, y: 90 }, right: { x: 248, y: 90 }, top: { x: 140, y: 28 }, bottom: { x: 140, y: 188 } }
    const small = { width: 24, height: 24 }
    const objects = [{ id: 'engine', name: 'engine', kind: 'box', sysml: { metaclass: 'PartUsage' } }, ...Object.keys(sides).map((side) => port(side)), port('inner', { uml: { metaclass: 'Port', type: 'Power Port' }, sysml: undefined })]
    const view = viewOf({ why: '', view: ROOT_VIEW_ID, icons: [], workspace: workspaceOf(objects, [], { view: { positions: { engine: { x: 40, y: 40 }, ...sides, inner: { x: 248, y: 130 } }, sizes: { engine: { width: 220, height: 160 }, left: small, right: small, top: small, bottom: small, inner: small } } }) })
    const pieceOf = (id: string) => view.pieces.find((one) => one.id === `card:${id}`)!
    for (const [id, at] of Object.entries(sides)) {
      const piece = pieceOf(id)
      const [near] = runsOf(piece.items, 'title')
      let most = 1
      for (const zoom of ZOOMS) {
        const where = `${id} at ${zoom}`
        const runs = runsOf(atZoom(view, piece, zoom).items, 'title')
        most = Math.max(most, runs.length)
        expect(joined(runs), where).toBe(joined([near!]))
        // As wide as near for all its letters are estimated, 6.6 px each; a word wider alone stays whole.
        for (const { text, left, right, size } of runs) {
          expect(size, where).toBeCloseTo(farAt(zoom)!.port, 6)
          if (text.includes(' ')) expect(right - left, where).toBeLessThanOrEqual(6.6 * near!.text.length + 1)
        }
        const [top, foot] = [Math.min(...runs.map((run) => run.y - run.size)), Math.max(...runs.map((run) => run.y + 0.3 * run.size))]
        const { x, y, width, height } = piece.rect!
        if (id === 'top') expect(foot, where).toBeLessThanOrEqual(y)
        if (id === 'bottom') expect(top, where).toBeGreaterThanOrEqual(y + height - 1)
        if (id === 'left') expect(Math.max(...runs.map(({ right }) => right)), where).toBeLessThanOrEqual(x)
        if (id === 'right') expect(Math.min(...runs.map(({ left }) => left)), where).toBeGreaterThanOrEqual(x + width)
        if (id === 'left' || id === 'right') expect(Math.abs((runs[0]!.y + runs.at(-1)!.y) / 2 - (near!.y + (runs[0]!.size - near!.size) * 0.36)), where).toBeLessThan(2)
      }
      expect(most, `${id}, ${JSON.stringify(at)}`).toBeGreaterThan(1)
    }
    // Over its box it lies on its own ground, in one line.
    for (const zoom of ZOOMS) expect(runsOf(atZoom(view, pieceOf('inner'), zoom).items, 'title')).toHaveLength(1)
  })

  it('says a note as it is near, however small, a constraint too; where it was gathered from is our small print (J69)', () => {
    const [text, rule] = ['Ask **legal**\n\n- call them', 'context Order inv: self.total > 0']
    const view = boxes([
      { id: 'note', name: 'Ask legal', shape: 'stickyNote', description: text },
      { id: 'brought', name: 'Ask legal', shape: 'stickyNote', description: text, sources: [{ workspace: 'w1', workspaceName: 'Bank', id: 'o1' }] },
      { id: 'rule', name: '', shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: rule } },
    ])
    const words = (piece: Piece) => [...itemsIn(piece.items)].flatMap(({ item }) => (item.type === 'text' && item.part !== 'origin' ? [[item.text, item.font.size]] : []))
    const origin = (piece: Piece) => [...itemsIn(piece.items)].flatMap(({ item }) => (item.part === 'origin' ? [item.type] : []))
    for (const id of ['note', 'brought', 'rule']) {
      const near = view.pieces.find((one) => one.id === `card:${id}`)!
      expect(words(near).length, id).toBeGreaterThan(1)
      for (const zoom of ZOOMS) {
        const piece = cardAt(view, id, zoom)
        expect(words(piece), `${id} at ${zoom}`).toEqual(words(near))
        expect(origin(piece), `${id} at ${zoom}`).toEqual(id === 'brought' ? [zoom < 0.4 ? 'rect' : 'text'] : [])
      }
    }
  })

  it('names what runs inside a node, as many as it has room for whole, then how many more, else how many there are, else nothing', () => {
    const inside = ['Web Shop', 'Order Service', 'Payment Gateway', 'Mail', 'Search', 'Stock']
    const node = (height: number) =>
      boxes([{ id: 'host', name: 'Host', kind: 'deploymentNode' }, ...inside.map((name, i) => ({ id: `in${i}`, name, kind: 'container', parent: 'host' }))], { width: 240, height })
    const said = (height: number, zoom: number) => runsOf(cardAt(node(height), 'host', zoom).items, 'inside')
    const all = new Set<string>()
    for (const height of [90, 120, 200, 300]) {
      for (const zoom of ZOOMS) {
        const runs = said(height, zoom)
        all.add(runs.map(({ text }) => text).join('|'))
        for (const { text, size, full } of runs) {
          expect(size).toBeCloseTo(farAt(zoom)!.small!, 6)
          expect(inside.includes(text) || /^(\+\d more|6 inside)$/.test(text), text).toBe(true)
          if (inside.includes(text)) expect(full).toBeUndefined()
        }
        const names = runs.filter(({ text }) => inside.includes(text)).length
        if (names > 0) expect(runs.at(-1)!.text).toBe(`+${6 - names} more`)
      }
    }
    expect([...all]).toEqual(expect.arrayContaining(['', '6 inside', 'Web Shop|Order Service|Payment Gateway|Mail|+2 more']))
  })

  it('is drawn anew at each step but where nothing of it changes: a sticky note keeps its words as they are', () => {
    const view = boxes([{ id: 'shop', name: 'Shop' }, { id: 'note', name: 'Note', shape: 'stickyNote', description: 'Remember' }, { id: 'start', name: 'Start', uml: { metaclass: 'InitialNode' } }])
    const [shop, note, start] = ['shop', 'note', 'start'].map((id) => view.pieces.find((one) => one.id === `card:${id}`)!)
    expect(new Set(ZOOMS.map((zoom) => atZoom(view, shop!, zoom).as)).size).toBe(12)
    for (const zoom of ZOOMS) expect(atZoom(view, start!, zoom)).toBe(start)
    for (const zoom of ZOOMS) expect(atZoom(view, note!, zoom)).toBe(note)
    for (const zoom of [1, 0.9]) expect(atZoom(view, shop!, zoom)).toBe(shop)
  })
})

/** The same laid out: `laidField`, with its lines where they run. */
function field(...of: Parameters<typeof laidField>): { view: LiveView; cards: Map<string, Box>; routes: Map<string, Point[]> } {
  const { workspace, cards, routes } = laidField(...of)
  const laid = new Map([...routes].map(([id, route]) => [id, { route }]))
  return { view: viewOf({ why: '', view: ROOT_VIEW_ID, icons: [], workspace }, { routes: laid }), cards, routes }
}
const linesOf = (view: LiveView) => view.pieces.filter(({ of }) => of === 'line' || of === 'frameLine')
/** What a line's label says and the ground it stands on, where it has one. */
function labelOf(piece: Piece): { text: string; size: number; box: Box } | undefined {
  const [ground] = piece.items.flatMap((item) => (item.type === 'rect' && item.part === 'label' ? [item] : []))
  const [said] = piece.items.flatMap((item) => (item.type === 'text' && item.part === 'label' ? [item] : []))
  return ground && said ? { text: said.text, size: said.font.size, box: ground } : undefined
}
const lies = (a: Box, b: Box) => a.x < b.x + b.width - 1e-6 && b.x < a.x + a.width - 1e-6 && a.y < b.y + b.height - 1e-6 && b.y < a.y + a.height - 1e-6
const within = (a: Box, b: Box) => a.x >= b.x - 1e-6 && a.y >= b.y - 1e-6 && a.x + a.width <= b.x + b.width + 1e-6 && a.y + a.height <= b.y + b.height + 1e-6
/** The labels shown at a zoom by the ids of their lines, all of them placed. */
function shownAt(view: LiveView, zoom: number, sight?: Sight, lit?: Lit): Map<string, NonNullable<ReturnType<typeof labelOf>>> {
  view.goTo(zoom, sight, lit)
  view.place()
  return new Map(linesOf(view).flatMap((piece) => (labelOf(view.at(piece)) ? [[piece.thing!, labelOf(view.at(piece))!] as const] : [])))
}
/** How far a box is from a line. */
const offLine = (box: Box, points: readonly Point[]) =>
  Math.min(...points.slice(1).map((to, i) => Math.hypot(Math.max(0, Math.min(points[i]!.x, to.x) - box.x - box.width, box.x - Math.max(points[i]!.x, to.x)), Math.max(0, Math.min(points[i]!.y, to.y) - box.y - box.height, box.y - Math.max(points[i]!.y, to.y)))))

/** Whether a line starts and ends in a frame, and whether a label lies on the line of one. */
const holdsBoth = (frame: Box, points: readonly Point[]) => [points[0]!, points.at(-1)!].every(({ x, y }) => x > frame.x && x < frame.x + frame.width && y > frame.y && y < frame.y + frame.height)
const crosses = (box: Box, frame: Box) => lies(box, frame) && !within(box, frame)

describe('the labels of lines far out', () => {
  it('say their words, 10 px of the screen or more, beside their line, on no card, no name, no badge and no other label, or they wait', () => {
    let shown = 0
    let lines = 0
    for (let seed = 0; seed < 12; seed++) {
      const { view, cards, routes } = field(seed, 5, 4, { groups: seed % 2 === 0 })
      for (const zoom of [0.69, 0.55, 0.42, 0.36, 0.3]) {
        const labels = shownAt(view, zoom)
        shown += labels.size
        lines += routes.size
        const groups = view.pieces.filter(({ of }) => of === 'group')
        const names = groups.flatMap((piece) => runsOf(view.at(piece).items, 'title')).map(({ left, right, y, size }) => ({ x: left, y: y - size, width: right - left, height: 1.2 * size }))
        for (const [id, { text, size, box }] of labels) {
          const where = `${id} at ${zoom} of ${seed}`
          expect(size * zoom, where).toBeGreaterThanOrEqual(10 - 1e-9)
          expect(text, where).not.toContain('[')
          expect(offLine(box, routes.get(id)!) * zoom, where).toBeLessThan(4)
          expect(offLine(box, routes.get(id)!), where).toBeGreaterThan(0)
          for (const [card, at] of cards) expect(lies(box, at), `${where}, ${card}`).toBe(false)
          for (const name of names) expect(lies(box, name), `${where}, a name`).toBe(false)
          for (const { rect } of groups) if (!holdsBoth(rect!, routes.get(id)!)) expect(crosses(box, rect!), `${where}, a frame it leaves`).toBe(false)
          for (const [other, its] of labels) if (other !== id) expect(lies(box, its.box), `${where}, ${other}`).toBe(false)
        }
      }
      // Further out they would be larger than the names.
      expect(shownAt(view, 0.29).size).toBe(0)
      expect(view.at(linesOf(view)[0]!).as).toMatch(/^waits/)
      for (const zoom of [0.71, 0.8]) expect(shownAt(view, zoom).size).toBe(routes.size)
    }
    expect(shown / lines).toBeGreaterThan(0.3)
  })

  it('keep off the line of a frame their own line leaves, and may lie across that of one that holds both its ends, as near (J130)', () => {
    const places = { top: { x: 0, y: 0 }, under: { x: 0, y: 260 }, beside: { x: -420, y: 130 }, away: { x: 700, y: 130 } }
    const boxes = Object.keys(places).map((id) => ({ id, kind: 'box', name: id }))
    const route = [{ x: 190, y: 120 }, { x: 190, y: 260 }]
    const shown = (...cards: string[]) => {
      const group = { id: 'g', name: 'G', members: cards }
      // What is left of the line is taken up to it, so that a label has the room right of it alone.
      const sizes = { top: { width: 200, height: 120 }, under: { width: 200, height: 120 }, beside: { width: 600, height: 120 }, away: { width: 200, height: 120 } }
      const workspace = workspaceOf(boxes, [{ id: 'asks', from: 'top', to: 'under', label: 'Asks for rides' }], { view: { positions: places, sizes, groups: [group] } })
      const view = viewOf({ why: '', view: ROOT_VIEW_ID, workspace }, { routes: new Map([['asks', { route }]]) })
      const frame = view.pieces.find(({ of }) => of === 'group')!.rect!
      const label = shownAt(view, 0.6).get('asks')
      return label && (crosses(label.box, frame) ? 'across its line' : 'clear of it')
    }
    expect(shown('top', 'under')).toBe('across its line')
    expect(shown('top')).not.toBe('across its line')
    expect(shown('under')).not.toBe('across its line')
  })

  it('are placed some at a time: which wait for a place says so, and at the end they stand as if all had been placed at once', () => {
    const { view } = field(3, 6, 6)
    const [whole, lines] = [shownAt(view, 0.4), linesOf(view)]
    const ways = lines.map((piece) => view.at(piece).as)
    view.goTo(1)
    view.goTo(0.4)
    expect(lines.map((piece) => view.at(piece).soon)).toEqual(lines.map(() => true))
    const told = new Map<string, Piece>()
    for (let i = 0, more = true; more; i++) {
      const some = view.place(7)
      expect(some.pieces.length).toBe(some.more ? 7 : lines.length % 7 || 7)
      for (const piece of some.pieces) told.set(piece.id, piece)
      expect(lines.filter((piece) => view.at(piece).soon)).toHaveLength(lines.length - told.size)
      more = some.more
      expect(i).toBeLessThan(20)
    }
    expect(lines.map((piece) => view.at(piece).as)).toEqual(ways)
    expect(lines.map((piece) => told.get(piece.id))).toEqual(lines.map((piece) => view.at(piece)))
    expect(shownAt(view, 0.4)).toEqual(whole)
    expect(view.place()).toEqual({ pieces: [], more: false })
  })

  it('wait at once on a line with a slanting piece, which has no side to stand at', () => {
    const boxes = [{ id: 'shop', kind: 'box', name: 'Shop' }, { id: 'bank', kind: 'box', name: 'Bank' }]
    const size = { width: 200, height: 120 }
    const workspace = workspaceOf(boxes, [{ id: 'pays', from: 'shop', to: 'bank', label: 'Pays' }], { view: { positions: { shop: { x: 0, y: 0 }, bank: { x: 400, y: 200 } }, sizes: { shop: size, bank: size } } })
    const route = [{ x: 200, y: 60 }, { x: 260, y: 60 }, { x: 340, y: 260 }, { x: 400, y: 260 }]
    const view = viewOf({ why: '', view: ROOT_VIEW_ID, workspace }, { routes: new Map([['pays', { route }]]) })
    view.goTo(0.5)
    expect(linesOf(view).map((piece) => view.at(piece)).map(({ as, soon }) => ({ as, soon }))).toEqual([{ as: 'waits', soon: undefined }])
    expect(view.place()).toEqual({ pieces: [], more: false })
  })

  it('stand where they stood while the view moves, and clear of its edge and what covers it where the canvas has put it', () => {
    for (let seed = 0; seed < 12; seed++) {
      const { view, cards, routes } = field(seed, 6, 5)
      const zoom = [0.69, 0.5, 0.4, 0.33][seed % 4]!
      const free = shownAt(view, zoom)
      for (const share of [0.5, 0.8, 3]) {
        const all = [...cards.values()].at(-1)!
        const part = { x: -100, y: -80, width: (all.x + CARD.width) * share + 100, height: (all.y + CARD.height) * share + 80 }
        const panels = [{ x: part.x, y: part.y, width: 200 / zoom, height: 50 / zoom }, { x: 300, y: part.y + part.height - 60 / zoom, width: 300 / zoom, height: 60 / zoom }]
        const labels = shownAt(view, zoom, { zoom, part, panels })
        const sees = (points: Point[]) => points.some(({ x, y }) => x > part.x && x < part.x + part.width && y > part.y && y < part.y + part.height)
        expect(labels.size).toBeGreaterThan(0)
        for (const [id, { box }] of labels) {
          expect(within(box, part) || !lies(box, part), `${id} of ${seed} is cut`).toBe(true)
          for (const panel of panels) expect(lies(box, panel), `${id} of ${seed} is under a panel`).toBe(false)
          if (free.get(id) && !sees(routes.get(id)!)) expect(lies(box, part)).toBe(false)
        }
        // The view as it was put at another step of the zoom has no say in this one.
        expect(shownAt(view, zoom, { zoom: zoom / 2, part, panels })).toEqual(free)
      }
    }
  })

  it('are drawn as they are near where they are the diagram: the steps of a flow', () => {
    const steps = [{ id: 's1', connection: 'c0.0 c1.0', name: 'Asks' }]
    const { view } = field(1, 3, 1, { view: { flow: { steps } } })
    for (const zoom of [0.6, 0.3]) expect(linesOf(view).map((piece) => labelOf(atZoom(view, piece, zoom)))).toEqual(linesOf(view).map(labelOf))
  })

  it('say all they can, 11 px of the screen or more, of the lines of a selected card, and those in their way wait; nothing else moves', () => {
    let hidden = 0
    for (let seed = 0; seed < 12; seed++) {
      const { view, cards, routes } = field(seed, 5, 4)
      const lines = linesOf(view)
      const chosen = lines.filter(({ thing }) => thing!.split(' ').includes('c2.2')).map(({ id }) => id)
      for (const zoom of [0.6, 0.4, 0.32, 0.2]) {
        const before = shownAt(view, zoom)
        const was = new Map(lines.map((piece) => [piece.id, view.at(piece)]))
        const told = new Map(view.light({ lines: chosen, pointed: [] }, zoom).map((piece) => [piece.id, piece]))
        const now = new Map(lines.map((piece) => [piece.id, view.at(piece)]))
        for (const [id, piece] of now) expect(told.get(id) ?? was.get(id), `${id} at ${zoom} of ${seed}`).toEqual(piece)
        const lit = chosen.flatMap((id) => (now.get(id)!.as?.startsWith('waits') ? [] : [{ id, ...labelOf(now.get(id)!)! }]))
        for (const { id, size, box, text } of lit) {
          const words = labelOf(lines.find((piece) => piece.id === id)!)!.text
          expect([words, words.replace(/ \[.*/, '')]).toContain(text)
          const own = before.get(id.slice('line:'.length))
          // With no room for that its words stay where the view had them.
          if (size * zoom < 11 - 1e-9) expect({ text, size, box }).toEqual(own)
          for (const at of cards.values()) expect(lies(box, at)).toBe(false)
        }
        for (const [id, piece] of now) {
          if (chosen.includes(id)) continue
          const [label, had] = [labelOf(piece), before.get(piece.thing!)]
          if (label) expect(label).toEqual(had)
          else if (had) {
            hidden++
            expect(lit.some(({ box }) => lies({ x: had.box.x - 13, y: had.box.y - 13, width: had.box.width + 26, height: had.box.height + 26 }, box))).toBe(true)
          }
          for (const one of lit) if (label) expect(lies(label.box, one.box)).toBe(false)
        }
        // Let go, all is as it was.
        view.light(UNLIT, zoom)
        for (const piece of lines) expect(view.at(piece)).toEqual(was.get(piece.id))
      }
      expect(routes.size).toBe(lines.length)
    }
    expect(hidden).toBeGreaterThan(0)
  })

  it('say all of it on a line pointed at, over the others where there is no room beside them', () => {
    const { view } = field(5, 5, 4)
    for (const zoom of [0.6, 0.33, 0.15]) {
      shownAt(view, zoom)
      for (const piece of linesOf(view)) {
        const [lit] = view.light({ lines: [], pointed: [piece.id] }, zoom).filter(({ id }) => id === piece.id)
        const label = labelOf(lit ?? view.at(piece))!
        expect(label.size * zoom, `${piece.id} at ${zoom}`).toBeGreaterThanOrEqual(10 - 1e-9)
        expect(labelOf(piece)!.text.startsWith(label.text)).toBe(true)
      }
    }
    // Near, all labels are read as they are.
    shownAt(view, 0.8)
    expect(view.light({ lines: [], pointed: [linesOf(view)[0]!.id] }, 0.8)).toEqual([])
  })
})

describe('the names of frames far out', () => {
  it('grow to 12 px of the screen where they lie on nothing and stay in their frame, what they are with them', () => {
    let grown = 0
    for (let seed = 0; seed < 12; seed++) {
      const { view, cards, routes } = field(seed, 4, 4, { groups: true })
      const groups = view.pieces.filter(({ of }) => of === 'group')
      for (const zoom of [0.85, 0.6, 0.42, 0.36, 0.2]) {
        const labels = shownAt(view, zoom)
        const drawn = groups.map((piece) => view.at(piece))
        const boxes = drawn.map((piece) => [...runsOf(piece.items, 'title'), ...runsOf(piece.items, 'type')].map(({ left, right, y, size }) => ({ x: left, y: y - 0.75 * size, width: right - left, height: 0.8 * size })))
        drawn.forEach((piece, i) => {
          const [name, type] = [runsOf(piece.items, 'title')[0]!, runsOf(piece.items, 'type')[0]]
          const near = groups[i]!
          if (piece === near) return
          const where = `${piece.id} at ${zoom} of ${seed}`
          if (name.size === 12) return
          grown++
          expect(name.size * zoom, where).toBeLessThan(12 * 1.2)
          // As small print of a name that found no more room it may be a bar.
          if (type || name.size >= 18) expect(type!.size / name.size, where).toBeCloseTo(10 / 12, 9)
          expect(name.right, where).toBeLessThan(piece.rect!.x + piece.rect!.width - 30)
          for (const box of boxes[i]!) {
            expect(within(box, piece.box), where).toBe(true)
            for (const at of cards.values()) expect(lies(box, at), where).toBe(false)
            for (const points of routes.values()) expect(offLine(box, points), where).toBeGreaterThan(0)
            for (const label of labels.values()) expect(lies(box, label.box), where).toBe(false)
            for (const other of boxes.filter((_, j) => j !== i).flat()) expect(lies(box, other), where).toBe(false)
          }
        })
      }
    }
    expect(grown).toBeGreaterThan(20)
  })

  it("is the opened box's as large as it is read, without its kind where the frame has no room for it, and waits where it has none for the name", () => {
    const parts = Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, kind: 'container', name: `Part ${i}`, parent: 'shop' }))
    const opened = (name: string) => {
      const workspace = workspaceOf([{ id: 'shop', kind: 'softwareSystem', name }, ...parts], [])
      const view = { id: 'shop view', scope: 'shop', positions: Object.fromEntries(parts.slice(0, name.length > 40 ? 1 : 3).map(({ id }, i) => [id, { x: i * 300, y: 0 }])), connections: [] }
      return viewOf({ why: '', view: view.id, icons: [], workspace: { ...workspace, views: [...workspace.views, view] } as never })
    }
    const said = (view: LiveView, zoom: number) => {
      const frame = atZoom(view, view.pieces.find(({ of }) => of === 'frame')!, zoom)
      expect(pictureFaults({ ...view, pieces: [frame] })).toEqual([])
      return ['title', 'type'].map((part) => runsOf(frame.items, part).map(({ size }) => size)[0])
    }
    const short = opened('Online Shop')
    expect(said(short, 1)).toEqual([14, 12])
    expect(said(short, 0.6)[0]! * 0.6).toBeGreaterThanOrEqual(12)
    expect(said(short, 0.6)[1]).toBeCloseTo((said(short, 0.6)[0]! * 12) / 14, 9)
    const long = opened('A shop whose name is about as long as its frame')
    const seen = ZOOMS.map((zoom) => said(long, zoom))
    expect(seen.some(([name, kind]) => name === undefined && kind === undefined)).toBe(true)
    expect(said(opened('Shop'), 0.1)).toEqual([undefined, undefined])
    // Down to the zoom at which it is 12 px of the screen in the room above its cards.
    expect(ZOOMS.filter((zoom) => zoom > 3 / 7 && !said(short, zoom)[0])).toEqual([])
    expect(said(short, 0.43)[0]! * 0.43).toBeGreaterThanOrEqual(12)
  })
})

describe('a part of the view far out', () => {
  it('has all that paints in it: a frame by its name, a card by its badge or its chip, a port by its name, a line by its label alone', () => {
    const word = 'Donaudampfschifffahrtsgesellschaft'
    const alone = [
      { id: 'port', name: word, uml: { metaclass: 'Port' } },
      { id: 'wraps', name: `${word} ${word} of all of them`, uml: { metaclass: 'Port' } },
      { id: 'low', name: word, uml: { metaclass: 'Class', stereotypes: ['one', 'two'], attributes: ['a', 'b', 'c', 'd', 'e'].map((name) => ({ name })) } },
      ...[1, 2, 3].map((i) => ({ id: `in ${i}`, name: `Part ${i}`, parent: 'low' })),
    ].map((one) => ({ kind: 'box', ...one }))
    const views = [boxes(alone, { width: 130, height: 40 }), ...[0, 1, 2, 3].map((seed) => field(seed, 4, 4, { groups: true }).view)]
    let byThat = 0
    for (const [i, view] of views.entries())
      for (const zoom of ZOOMS) {
        view.goTo(zoom)
        view.place()
        const drawn = view.pieces.map((piece) => view.at(piece))
        for (const { id, box: { x, y, width, height } } of drawn) {
          // What is a pixel in from each of its edges, as a tile that ends or begins there has it.
          const strips = [{ x: x - 99, y, width: 100, height }, { x: x + width - 1, y, width: 100, height }, { x, y: y - 99, width, height: 100 }, { x, y: y + height - 1, width, height: 100 }]
          for (const [side, area] of strips.entries()) {
            // The box round a line and its label has corners where neither is: it may be there or not.
            const [paints, may] = [(piece: Piece) => reaches({ box: labelOf(piece)?.box ?? piece.box }, area), (piece: Piece) => reaches(piece, area)]
            const found = view.within(area)
            expect(found.filter(paints).map((piece) => piece.id), `beside ${id} at ${zoom} of ${i}, ${side}`).toEqual(drawn.filter(paints).map((piece) => piece.id))
            expect(found.every(may)).toBe(true)
            if (!reaches(view.pieces.find((piece) => piece.id === id)!, area)) byThat++
          }
        }
      }
    // Many are there by what is drawn larger alone.
    expect(byThat).toBeGreaterThan(500)
  })
})
