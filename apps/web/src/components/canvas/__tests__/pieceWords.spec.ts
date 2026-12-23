import { describe, expect, it } from 'vitest'
import type { DisplayItem, Part } from '../../../scene/display'
import type { Piece } from '../../../scene/picture'
import { openSignOf, placedAs, runsOf, signsOf, wordsOf } from '../pieceWords'

// What a piece of a picture says, for who does not see it (pieceWords.ts): each text once, whole
// where the painting cuts it, lists as lists, and where the text it is written in stands.
const run = (part: Part | undefined, text: string, y: number, more: object = {}): DisplayItem => ({ type: 'text', part, text, x: 100, y, font: { size: 10 }, width: text.length * 6, anchor: 'middle', ...more })
const piece = (...items: DisplayItem[]): Piece => ({ id: 'card:a', of: 'card', box: { x: 0, y: 0, width: 200, height: 100 }, rect: { x: 0, y: 0, width: 200, height: 100 }, items })
const said = (...items: DisplayItem[]) => wordsOf(piece(...items)).map((block) => ('rows' in block ? { [block.name]: block.rows } : 'said' in block ? block.said : block.written))

describe('the words of a piece', () => {
  it('says a text of several lines once, in the order it is painted', () => {
    expect(said(run('title', 'Online', 20), run('title', 'Shop', 34), run('type', 'Container: Vue', 50))).toEqual(['Online Shop', 'Container: Vue'])
  })

  it('says a word that goes on in the next line as one', () => {
    expect(said(run('title', 'flight : Flight', 20, { data: { 'goes-on': '' } }), run('title', 'Controller of', 34), run('title', 'the drone', 48))).toEqual(['flight : FlightController of the drone'])
  })

  it('says what stands on one line in pieces as one, with no space where there is none', () => {
    // A sign of the kind stands between the guillemet and what it opens; a frame's kind beside its name.
    expect(said(run('type', '«', 20, { x: 40, anchor: 'start', width: 6 }), run('type', 'Go struct»', 20, { x: 63, anchor: 'start' }))).toEqual(['«Go struct»'])
    expect(said(run('title', 'Shop', 20, { x: 40, anchor: 'start' }), run('title', 'x2', 20, { x: 70, anchor: 'start' }))).toEqual(['Shop x2'])
  })

  it('says all of a text that is cut', () => {
    expect(wordsOf(piece(run('title', 'A na…', 20, { full: 'A name' }), run('type', 'Con…', 34, { full: 'Container' })))).toMatchObject([{ whole: true }, { whole: true }])
    expect(said(run('title', 'A name', 20), run('title', 'that…', 34, { full: 'A name that goes on' }))).toEqual(['A name that goes on'])
  })

  it('has where the text of a card stands and the room it is seen in, and leaves what it says to who wrote it', () => {
    const words = run(undefined, 'Sells', 10)
    const text = (more: object): DisplayItem => ({ type: 'group', part: 'text', at: { x: 13, y: 40 }, items: [words], ...more })
    expect(wordsOf(piece(run('title', 'Shop', 20), text({}))).at(-1)).toEqual({ part: 'text', written: 'text', box: { x: 13, y: 40, width: 174, height: 60 } })
    // One with room of its own around it, cut off where the card ends.
    expect(wordsOf(piece(text({ full: 'Sells things', clip: { x: -12, y: -6, width: 198, height: 50 } })))).toEqual([{ part: 'text', written: 'text', whole: true, box: { x: 13, y: 40, width: 174, height: 60 }, seen: { x: 1, y: 34, width: 198, height: 50 } }])
  })

  it('stands where the lines are painted', () => {
    const [block] = wordsOf(piece({ type: 'group', at: { x: 10, y: 5 }, scale: 2, items: [run('title', 'Shop', 20)] }))
    // 24 wide about 100, 15 high about its letters: twice as large, and moved.
    expect(block!.box).toEqual({ x: 10 + 2 * 88, y: 5 + 2 * 9, width: 48, height: 30 })
  })

  it("leaves out what is a sign: the badge of code, the kind's", () => {
    expect(said(run('icon', 'S', 20), run('kind', 'x', 20), run('title', 'Order', 34))).toEqual(['Order'])
  })

  it('has the rows of a compartment as a list by its name, and those that have no room as rows of their own', () => {
    const compartment = (name: string, ...items: DisplayItem[]): DisplayItem => ({ type: 'group', part: 'compartment', data: { compartment: name }, items })
    expect(
      said(run('title', 'Order', 10), compartment('attributes', run(undefined, 'id', 30), run(undefined, 'total: Mo…', 44, { full: 'total: Money\npaid: Boolean\nat: Date' })), compartment('tagged-values', run(undefined, 'table = orders', 60))),
    ).toEqual(['Order', { Attributes: ['id', 'total: Money', 'paid: Boolean', 'at: Date'] }, { 'Tagged values': ['table = orders'] }])
  })

  it('has what stands beside another in a row in it, though its letters stand a little higher', () => {
    const cell = (text: string, x: number, y: number) => run('compartment', text, y, { x, anchor: 'start' })
    expect(wordsOf({ ...piece(cell('PK', 10, 28.6), cell('id', 40, 30), cell('uuid', 150, 29.2), cell('total', 40, 44)), data: { shape: 'table' } })[0]).toMatchObject({ rows: ['PK id uuid', 'total'] })
  })

  it("has a table's cells as one row a line, and the parts running in a node as a list", () => {
    const cell = (text: string, x: number, y: number, more: object = {}) => run('compartment', text, y, { x, anchor: 'start', ...more })
    const table = [run('title', 'orders', 10), cell('PK', 10, 30), cell('id', 40, 30), cell('uuid', 150, 30), cell('total', 40, 44, { full: 'total int\npaid bool' }), cell('int', 150, 44)]
    expect(wordsOf({ ...piece(...table), data: { shape: 'table' } })[1]).toMatchObject({ name: 'Columns', rows: ['PK id uuid', 'total int', 'paid bool'] })
    expect(said(run('inside', 'Web App', 30), run('inside', 'Stock', 44))).toEqual([{ Inside: ['Web App', 'Stock'] }])
  })

  it("has a compartment that says its name by that name, and not once more as a row", () => {
    const named = run(undefined, 'ports', 30, { data: { 'compartment-name': '' } })
    expect(said(run('title', 'Vehicle', 10), { type: 'group', part: 'compartment', data: { compartment: 'ports' }, items: [named, run(undefined, 'ports', 44)] })).toEqual(['Vehicle', { ports: ['ports'] }])
  })

  it('has the parts running in a node as a list where they are painted as one group too', () => {
    expect(said({ type: 'group', part: 'inside', items: [run(undefined, 'Web App', 30), run(undefined, 'Stock', 30, { x: 160 }), run(undefined, '+2 more', 44)] })).toEqual([{ Inside: ['Web App', 'Stock', '+2 more'] }])
  })

  it('says that a table has no columns yet, which is no column of it', () => {
    const none = run('compartment', 'No columns yet: double…', 30, { full: 'No columns yet: double-click to add them' })
    expect(wordsOf({ ...piece(run('title', 'orders', 10), none), data: { shape: 'table' } })[1]).toMatchObject({ said: 'No columns yet: double-click to add them' })
  })

  it('says the rows of which there is room for none', () => {
    const none = (full: string, more: object = {}): DisplayItem => ({ type: 'group', at: { x: 10, y: 90 }, clip: { x: 0, y: 0, width: 180, height: 0 }, full, items: [], ...more })
    const compartment = { type: 'group', part: 'compartment', data: { compartment: 'operations' }, items: [none('pay()\nrefund()')] } as const
    expect(wordsOf(piece(run('title', 'Order', 10), compartment)).at(-1)).toEqual({ part: 'compartment', name: 'Operations', rows: ['pay()', 'refund()'], box: { x: 10, y: 90, width: 180, height: 0 } })
    expect(wordsOf({ ...piece(run('title', 'Engine', 10), compartment), data: { sysml: 'definition' } }).at(-1)).toMatchObject({ name: 'operations' })
    expect(wordsOf({ ...piece(run('title', 'orders', 10), none('PK id uuid\ntotal', { part: 'compartment' })), data: { shape: 'table' } })[1]).toMatchObject({ name: 'Columns', rows: ['PK id uuid', 'total'] })
    expect(said(run('title', 'Talk', 10), none('a → b: find()\nb → a: found', { part: 'compartment' }))).toEqual(['Talk', { Messages: ['a → b: find()', 'b → a: found'] }])
  })

  it('keeps the key of the column from which on there is no room', () => {
    const cell = (text: string, x: number, more: object = {}) => run('compartment', text, 30, { x, anchor: 'start', ...more })
    expect(wordsOf({ ...piece(run('compartment', 'PK', 30, { x: 10, font: { size: 8.5, family: 'mono' } }), cell('id', 40, { full: 'id uuid\ntotal' }), run('compartment', 'uuid', 30, { x: 150, anchor: 'end' })), data: { shape: 'table' } })[0]).toMatchObject({ rows: ['PK id uuid', 'total'] })
  })

  it('says the name of a card that is painted without it, and nothing of a drawing or a port', () => {
    const drawing: DisplayItem = { type: 'group', data: { drawn: '' }, items: [run('text', 'two', 20)] }
    expect(wordsOf({ ...piece(drawing, run('type', 'Container', 60)), name: 'sketch' }).map((block) => 'said' in block && [block.part, block.said])).toEqual([['title', 'sketch'], ['type', 'Container']])
    expect(wordsOf({ ...piece(run('title', 'http', 20), run('interfaces', 'Orders', 40)), of: 'port', name: 'http' })).toEqual([])
  })

  it('says a name of one long word as it is, wherever it is broken', () => {
    expect(wordsOf({ ...piece(run('title', 'AClassWith', 10), run('title', 'ALongName', 24)), name: 'AClassWithALongName' })).toMatchObject([{ said: 'AClassWithALongName' }])
  })

  it('names the icons of a card, has the place of one there is none of say why, as large as it is seen with its edge, and a badge none of its own', () => {
    const box = { x: 40, y: 10, width: 26, height: 26 }
    const place = { x: 41, y: 11, width: 24, height: 24, strokeWidth: 2 }
    const missing = (title: string): DisplayItem => ({ type: 'group', part: 'icon', title, items: [{ type: 'rect', ...place }] })
    const badge: DisplayItem = { type: 'group', part: 'badge', title: 'Perspective: Risk - High', items: [{ type: 'rect', ...box }, run('badge', 'High', 20)] }
    expect(signsOf(piece(run('icon', 'S', 20), { type: 'group', at: { x: 5, y: 0 }, items: [{ type: 'image', part: 'icon', icon: 'redis', title: 'Redis', ...box }] }, missing('gone: not in this workspace any more'), missing('No icon yet: press Icons to give it one'), badge))).toEqual([
      { name: 'Redis', title: 'Redis', box: { ...box, x: 45 } },
      { name: 'gone', title: 'gone: not in this workspace any more', box },
      { title: 'No icon yet: press Icons to give it one', box },
    ])
  })

  it('says a badge as the word it is, with what it stands for, as large as it is seen (J12)', () => {
    const box = { x: 40, y: 10, width: 46, height: 16 }
    const badge: DisplayItem = { type: 'group', part: 'badge', title: 'Perspective: Risk - High', items: [{ type: 'rect', ...box }, run('badge', 'High', 20)] }
    expect(wordsOf(piece(run('title', 'Shop', 10), badge)).at(-1)).toEqual({ part: 'badge', said: 'High', title: 'Perspective: Risk - High', box })
  })

  it('knows where a card opens and what its sign says', () => {
    expect(openSignOf(piece(run('title', 'Shop', 10)))).toBeUndefined()
    expect(openSignOf(piece({ type: 'group', part: 'open', title: 'Open Shop, 2 parts', items: [] }))).toBe('Open Shop, 2 parts')
  })
})

describe('the words of a card where they are painted far out', () => {
  const near = piece(run('title', 'Online', 20), run('title', 'Shop', 34), run('type', 'Container', 50), { type: 'group', part: 'text', at: { x: 13, y: 60 }, items: [] })
  const blocks = wordsOf(near)

  it('are the same words, each where it is, a name all of itself where it is cut there', () => {
    const now = placedAs(blocks, piece(run('title', 'Onli…', 30, { full: 'Online Shop', font: { size: 20 }, width: 60 })))
    expect(now.map((block) => 'said' in block && block.said)).toEqual(['Online Shop', 'Container', false])
    expect(now[0]).toMatchObject({ whole: true, box: { x: 70, y: 8, width: 60, height: 30 } })
    // What is not painted there stands where it is near, and says that it waits.
    expect(now.slice(1)).toEqual(blocks.slice(1).map((block) => ({ ...block, waits: true })))
  })

  it('have the room of a text as many times as large as it is painted', () => {
    const [text] = placedAs(blocks.slice(2), piece({ type: 'group', part: 'text', at: { x: 20, y: 40 }, scale: 2, items: [] }))
    expect(text).toEqual({ part: 'text', written: 'text', scale: 2, box: { x: 20, y: 40, width: 80, height: 30 } })
  })
})

describe('the runs of a piece', () => {
  it('has each where it is painted, whole where it is cut', () => {
    const fragment = piece(run('operator', 'alt', 20, { x: 10, anchor: 'start' }), { type: 'group', at: { x: 5, y: 50 }, items: [run('guard', '[pa…', 20, { full: '[paid]', anchor: 'start' })] })
    expect(runsOf(fragment)).toEqual([
      { part: 'operator', said: 'alt', box: { x: 10, y: 9, width: 18, height: 15 } },
      { part: 'guard', said: '[paid]', box: { x: 105, y: 59, width: 24, height: 15 } },
    ])
  })
})
