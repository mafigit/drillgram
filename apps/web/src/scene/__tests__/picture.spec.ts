import { describe, expect, it } from 'vitest'
import { EXAMPLES, ROOT_VIEW_ID, decisionCounts, openView, readDiagramFile, writeDiagramFile } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import type { DisplayItem } from '../display'
import { displayListOf } from '../drawing'
import { pictureOfView } from '../picture'
import type { Picture, Piece } from '../picture'
import { sceneOfView } from '../scene'
import type { SceneInput } from '../scene'
import { cut } from '../text'
import { CORPUS_MEASURE } from './corpusMeasure'
import { PICTURE_CASES, itemsIn, pictureFaults, workspaceOf } from './pictureCases'
import type { PictureCase } from './pictureCases'

// The picture of a view a live canvas is painted from (picture.ts, #116): every item in a piece
// that says what it belongs to, every text with its width, its links and all it says, and the
// signs only the canvas has. The core gives the same (packages/core js/__tests__/picture.spec.ts).

const inputOf = (ws: Workspace, more: Partial<SceneInput> = {}): SceneInput => ({
  reader: { hidden: new Set(), notesHidden: false },
  labelSize: (text) => ({ width: 7 * text.length, height: 16 }),
  routes: new Map(),
  frameRoutes: new Map(),
  decisions: decisionCounts(ws),
  iconTitle: (name) => `Icon ${name}`,
  ...more,
})

const drawn = (ws: Workspace, view: string = ROOT_VIEW_ID, more: Partial<SceneInput> = {}, icons: string[] = []): Picture =>
  pictureOfView(openView(ws, view), view, inputOf(ws, more), { measure: CORPUS_MEASURE, icons: new Set(icons) })
const caseDrawn = ({ workspace, view, perspective, icons, locked }: PictureCase) =>
  drawn(workspace, view, { locked, reader: { hidden: new Set(), notesHidden: false, perspective: workspace.tags?.find((one) => one.id === perspective) } }, icons)

const box = (id: string, extra: object = {}) => ({ id, kind: 'box', name: id, ...extra })
const pieceOf = (picture: Picture, id: string): Piece => {
  const piece = picture.pieces.find((one) => one.id === id)
  expect(piece, `${id} among ${picture.pieces.map((one) => one.id).join(', ')}`).toBeDefined()
  return piece!
}
/** The items of a piece whose part is this, those in a group of that part once. */
function partIn(items: readonly DisplayItem[], part: string): DisplayItem[] {
  return items.flatMap((item) => (item.part === part ? [item] : item.type === 'group' ? partIn(item.items, part) : []))
}
const textsOf = (items: readonly DisplayItem[]) => [...itemsIn(items)].flatMap(({ item }) => (item.type === 'text' ? [item] : []))
const onlyText = (piece: Piece, part: string) => {
  const texts = textsOf(partIn(piece.items, part))
  expect(texts, `${piece.id} ${part}`).toHaveLength(1)
  return texts[0]!
}
/** An item of the export as a live picture has it: its texts on their baselines. */
const onBaseline = (item: DisplayItem): DisplayItem => {
  if (item.type === 'group') return { ...item, items: item.items.map(onBaseline) }
  if (item.type !== 'text' || !item.middle) return item
  const { middle: _middle, ...text } = item
  return { ...text, y: item.y + 0.355 * item.font.size }
}
/** An item without what only a live picture says of it. */
function bare(item: DisplayItem): unknown {
  const { part: _part, ...said } = item as DisplayItem & { width?: number; full?: string; links?: unknown }
  if (item.type === 'text') for (const own of ['width', 'full', 'links'] as const) delete said[own]
  return item.type === 'group' ? { ...said, items: item.items.map(bare) } : said
}

describe('the pieces of a live picture', () => {
  it.each(PICTURE_CASES.map((one) => [one.why, one] as const))('are of a diagram that can be opened: %s', (_, { workspace, view }) => {
    expect(() => readDiagramFile(writeDiagramFile({ name: 'Case', view, workspace }, '2026-01-01T00:00:00Z'))).not.toThrow()
  })

  it('say what each belongs to, its name for who does not see it, and which box it is', () => {
    const ws = workspaceOf(
      [box('Ann', { kind: 'person' }), box('Shop', { kind: 'softwareSystem', fill: 'blue' }), box('Todo', { shape: 'stickyNote' }), box('p', { uml: { metaclass: 'Port' } })],
      [{ id: 'buys', from: 'Ann', to: 'Shop', label: 'Buys from', colour: 'red' }],
      { view: { groups: [{ id: 'g', name: 'Ours', members: ['Shop'] }], attached: { Todo: 'Shop' } } },
    )
    const picture = drawn(ws)
    expect(picture.pieces.map(({ id, of, thing, name }) => ({ id, of, thing, name }))).toEqual([
      { id: 'line:buys', of: 'line', thing: 'buys', name: 'Ann to Shop: Buys from' },
      { id: 'card:Ann', of: 'card', thing: 'Ann', name: 'Ann' },
      { id: 'card:Shop', of: 'card', thing: 'Shop', name: 'Shop' },
      { id: 'tether:Todo', of: 'tether', thing: 'Todo', name: undefined },
      { id: 'group:g', of: 'group', thing: 'g', name: 'Group Ours' },
      // Over the other cards, as on the canvas.
      { id: 'card:Todo', of: 'note', thing: 'Todo', name: 'Todo' },
      { id: 'card:p', of: 'port', thing: 'p', name: 'p' },
    ])
    expect(pieceOf(picture, 'card:Shop')).toMatchObject({ rect: { x: 360, y: 40 }, handles: ['right'], data: { 'card-name': 'Shop', fill: 'blue' } })
    expect(pieceOf(picture, 'card:Todo').data).toEqual({ 'card-name': 'Todo', fill: 'yellow', shape: 'stickyNote' })
    expect(pieceOf(picture, 'line:buys').data).toEqual({ colour: 'red' })
    expect(partIn(pieceOf(picture, 'line:buys').items, 'label').map((item) => item.type)).toEqual(['rect', 'text'])
  })

  it('lie over each other as on the canvas: notes and ports over the other cards', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('notes and ports lie'))!)
    expect(picture.pieces.filter((piece) => piece.id.startsWith('card:')).map((piece) => piece.id)).toEqual(['card:Shop', 'card:Last', 'card:First', 'card:Second', 'card:port'])
  })

  it('lie over each other as on the canvas: a group\'s fill under the lines and the cards, its frame and name over them', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('groups in a colour'))!)
    expect(picture.pieces.map((piece) => piece.id)).toEqual(['groupFill:pale', 'groupFill:strong', 'groupFill:grey', 'groupFill:cloud', 'card:a', 'card:b', 'card:c', 'card:d', 'card:e', 'group:plain', 'group:pale', 'group:strong', 'group:grey', 'group:cloud'])
    expect(pieceOf(picture, 'groupFill:pale')).toMatchObject({ thing: 'pale', items: [{ type: 'rect', fill: { line: 'green' }, fillOpacity: 0.3 }] })
    expect(pieceOf(picture, 'groupFill:grey').items).toMatchObject([{ fill: { token: 'muted-foreground' }, fillOpacity: 0.5 }])
    const frame = (id: string) => [...itemsIn(pieceOf(picture, `group:${id}`).items)].flatMap(({ item }) => (item.type === 'rect' ? [item] : []))
    expect(frame('pale')).toMatchObject([{ fill: 'none', stroke: { line: 'green' } }])
    // On a strong fill the name has the canvas's colour behind it, wide enough for its type.
    expect(frame('strong')).toMatchObject([{ fill: 'none' }, { part: 'title', fill: { token: 'canvas' } }])
    expect(frame('strong')[1]!.width).toBeCloseTo(12 + onlyText(pieceOf(picture, 'group:strong'), 'type').width!)
    expect(onlyText(pieceOf(picture, 'group:strong'), 'title').fill).toEqual({ line: 'red' })
  })

  it('say which cards are faded under a perspective', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('a perspective'))!)
    expect(picture.pieces.filter((piece) => piece.faded).map((piece) => piece.id)).toEqual(['card:Untagged'])
  })

  it('have no side to draw a line from while the workspace is locked', () => {
    const picture = drawn(workspaceOf([box('Shop')]), ROOT_VIEW_ID, { locked: true })
    expect(pieceOf(picture, 'card:Shop')).not.toHaveProperty('handles')
  })

  it('of a system opened: its frame, and a line from a neighbour to it by its words', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('inside a system'))!)
    expect(picture.pieces.map(({ of, name }) => [of, name])).toEqual([
      ['card', 'Customer'],
      ['card', 'Web'],
      ['frame', 'Shop'],
      ['frameLine', 'Customer to Shop: Buys from'],
    ])
    expect(onlyText(pieceOf(picture, 'frame'), 'type').text).toBe('[Software System]')
  })

  it('of a sequence diagram: fragments, lifelines, activations, messages and the cross of a destroyed one', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('a sequence diagram'))!)
    const names = (of: string) => picture.pieces.filter((piece) => piece.of === of).map((piece) => piece.name)
    expect(names('fragment')).toEqual(['Fragment alt', 'Fragment ref Refund elsewhere'])
    expect(names('message')).toEqual(['Shop to Customer: refund()', 'Customer to Shop: thanks', 'Shop to Shop: log', 'Shop to Customer: gone'])
    expect(picture.pieces.filter((piece) => piece.of === 'lifeline')).toHaveLength(2)
    expect(picture.pieces.filter((piece) => piece.of === 'activation')).toHaveLength(1)
    expect(picture.pieces.filter((piece) => piece.of === 'destroyed')).toHaveLength(1)
    // A call and what destroys have filled heads, an answer an open one, as the canvas draws them.
    const heads = picture.pieces.filter((piece) => piece.of === 'message').map((piece) => (piece.items[0] as { end?: { head: string } }).end?.head)
    expect(heads).toEqual(['closed', 'open', 'open', 'closed'])
    expect(picture.arrowheads.map((end) => end.head)).toEqual(['closed', 'open'])
    const fragment = picture.pieces.find((piece) => piece.of === 'fragment')!
    expect(onlyText(fragment, 'operator').text).toBe('alt')
    expect(textsOf(partIn(fragment.items, 'guard')).map((one) => one.text)).toEqual(['[paid]', '[else]'])
  })

  it('of a timing diagram: bands, constraints, the axis, messages and the points where a state changes', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('a timing diagram'))!)
    expect(picture.pieces.filter((piece) => piece.name !== undefined && piece.of !== 'card').map((piece) => piece.name)).toEqual([
      'Shop',
      'Customer',
      'Constraint {d < 4} of Shop',
      'Constraint {t} of Customer',
      'Shop to Customer: serve',
      'State Idle of Shop at 0',
      'State Busy of Shop at 3',
      'State Waiting of Customer at 1',
      'State Served of Customer at 4',
    ])
    expect(picture.pieces.filter((piece) => piece.of === 'timeline').map((piece) => piece.data)).toEqual([
      { style: 'state', name: 'Shop' },
      { style: 'value', name: 'Customer' },
    ])
    expect(picture.pieces.filter((piece) => piece.of === 'axis')).toHaveLength(1)
  })

  it('are named apart where two would have one id', () => {
    const twice = [box('a'), box('b')]
    const picture = drawn(workspaceOf(twice, [{ id: 'x', from: 'a', to: 'b' }, { id: 'x', from: 'b', to: 'a' }]))
    expect(new Set(picture.pieces.map((piece) => piece.id)).size).toBe(picture.pieces.length)
  })
})

describe('the texts of a live picture', () => {
  it('stand where the page sets them, on the baselines of its lines, which are not in their very middle', () => {
    const picture = drawn(workspaceOf([box('Shop', { sources: [{ workspace: 'w', workspaceName: 'Core team', id: 'x' }] }), box('Order', { uml: { metaclass: 'Class', attributes: [{ name: 'id' }] } })], [], { view: { sizes: { Shop: { width: 220, height: 100 }, Order: { width: 220, height: 100 } }, positions: { Shop: { x: 40, y: 40 }, Order: { x: 400, y: 40 } } } }))
    const card = pieceOf(picture, 'card:Shop')
    // The room within the border and the padding is 57 to 131, the name's line 18.75 px, that under it 12.5 px with a gap of 4.
    const top = 57 + (74 - 18.75 - 16.5) / 2
    expect(onlyText(card, 'title').y).toBeCloseTo(top + 14)
    expect(onlyText(card, 'origin').y).toBeCloseTo(top + 18.75 + 4 + 9)
    const [row] = textsOf(partIn(pieceOf(picture, 'card:Order').items, 'compartment'))
    expect(row!.y).toBeCloseTo(41 + 8 + 18.75 + 6 + 1 + 3 + 12)
  })

  it('have the keywords of a box in the outline of what it is over its name, with room of their own, and how many there are in the corner', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('boxes in the outline'))!)
    for (const id of ['Runtime', 'Orders', 'Stop']) {
      const card = pieceOf(picture, `card:${id}`)
      expect(onlyText(card, 'title').y - onlyText(card, 'keywords').y, id).toBeCloseTo(12.6 - 10 + 4 + 14)
    }
    expect(onlyText(pieceOf(picture, 'card:Orders'), 'keywords').full).toBe('«domain» «aStereotypeThatIsLongerThanItsFolderIsWide»')
    const node = pieceOf(picture, 'card:Server')
    const count = onlyText(node, 'instances')
    expect([node.rect!.x + 220 - count.x, node.rect!.y + 140 - count.y]).toEqual([9, 9])
  })

  it('are a name over all the lines it takes, broken where the page breaks it, and a word too long for its line cut off at the card', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('names longer'))!)
    const titleOf = (id: string) => textsOf(partIn(pieceOf(picture, `card:${id}`).items, 'title'))
    // 9 px a letter, in the 200 px between the borders and the padding of a card of 220, less 12 px a side on a class.
    const long = titleOf('box0')
    expect(long.map((one) => one.text)).toEqual(['A name that goes on', 'for far longer than', 'the two lines there', 'are on a card for it'])
    expect(long.slice(1).map((one, at) => one.y - long[at]!.y)).toEqual([18.75, 18.75, 18.75])
    expect(long.every((one) => one.anchor === 'middle' && one.full === undefined)).toBe(true)
    // What stands under it moves down with it.
    const [short, tall] = ['class2', 'class0'].map((id) => pieceOf(picture, `card:${id}`))
    const idOf = (piece: Piece) => onlyText(piece, 'compartment').y - piece.rect!.y
    expect(idOf(tall!) - idOf(short!)).toBeCloseTo((titleOf('class0').length - 1) * 18.75)
    expect(titleOf('box3').map((one) => one.text)).toEqual(['Customer', 'Relationship', 'PlatformGateway'])
    expect(titleOf('box4').map((one) => one.text)).toEqual(['the-payment/', 'settlement_service.', 'of.everyone in the', 'north'])

    // One word is cut off where the card ends and starts at its left; a code element's breaks anywhere.
    for (const [id, pad] of [['box1', 0], ['class1', 12], ['table1', 12]] as const) {
      const piece = pieceOf(picture, `card:${id}`)
      const [cutOff] = partIn(piece.items, 'title') as Extract<DisplayItem, { type: 'group' }>[]
      expect(cutOff, id).toMatchObject({ type: 'group', full: 'Donaudampfschifffahrtsgesellschaft', clip: { x: -pad, y: 0, height: 18.75 } })
      expect(titleOf(id)[0], id).toMatchObject({ text: 'Donaudampfschifffahrtsgesellschaft', x: 0, anchor: 'start' })
    }
    expect(titleOf('code1').length).toBeGreaterThan(1)
    expect(titleOf('code1').map((one) => one.text).join('')).toBe('Donaudampfschifffahrtsgesellschaft')
  })

  it('go beside the sign in the corner of a class and a table as far as there is room, never on a line more, and stay in the middle clear of it', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('names longer'))!)
    const linesOf = (id: string) => {
      const { rect, items } = pieceOf(picture, `card:${id}`)
      return textsOf(partIn(items, 'title')).map((one) => ({ text: one.text, from: one.x - one.width! / 2 - rect!.x, middle: one.x - rect!.x }))
    }
    for (const kind of ['class', 'table']) expect(linesOf(`${kind}2`), kind).toEqual([{ text: 'Orders', from: 110 - 27, middle: 110 }])
    for (const kind of ['near', 'nearTable']) {
      // 171 px of the 194 there are: 4.5 px further right than in the middle, where the sign ends.
      expect(linesOf(`${kind}0`), kind).toEqual([{ text: 'PAYMENT of my HOUSE', from: 29, middle: 114.5 }])
      // 189 px leave 5: on one line all the same, at the end of its room.
      expect(linesOf(`${kind}1`), kind).toEqual([{ text: 'Payments of one house', from: 13 + 5, middle: 112.5 }])
      // One that wraps stays as it is.
      expect(linesOf(`${kind}2`).map((one) => one.middle), kind).toEqual([110, 110])
    }
    // An icon stands beside the sign as well, and a name as wide as its room after it: as much is free on its right.
    const { rect, items } = pieceOf(picture, 'card:class1')
    const icon = [...itemsIn(items)].find(({ item }) => item.type === 'image')!.item as { x: number }
    const [cutOff] = partIn(items, 'title') as Extract<DisplayItem, { type: 'group' }>[]
    expect([icon.x - rect!.x, cutOff!.at!.x - rect!.x]).toEqual([29, 29 + 32])
  })

  it('have on a class that is a code element what it is on top and its badge beside its name', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('names longer'))!)
    const yOf = (id: string, part: string) => Math.min(...textsOf(partIn(pieceOf(picture, `card:${id}`).items, part)).map((one) => one.y - pieceOf(picture, `card:${id}`).rect!.y))
    // 2 px and a line of 12.5 for what it is, 4 under it, then the 8 over a name.
    expect(yOf('codeClass', 'type')).toBeCloseTo(1 + 2 + 9)
    expect(yOf('codeClass', 'title')).toBeCloseTo(1 + 18.5 + 8 + 14)
    const card = pieceOf(picture, 'card:codeClass')
    const [badge, title] = [onlyText(card, 'icon'), onlyText(card, 'title')]
    expect(badge.text).toBe('C')
    // The badge, a gap, its language's icon, a gap; the name's own room of 12 px.
    expect(title.x - (title.width! / 2) - (badge.x - 9)).toBeCloseTo(18 + 6 + 18 + 6 + 12)
    // The same on a plain code element, whose name has no room of its own, and with two icons, the second over the first's edge.
    const plain = pieceOf(picture, 'card:codeTwo')
    const [one, two] = partIn(plain.items, 'icon').filter((item) => item.type === 'image') as Extract<DisplayItem, { type: 'image' }>[]
    expect(two!.x - one!.x).toBe(18 - 8)
    expect(onlyText(plain, 'title').x - onlyText(plain, 'title').width! / 2 - (two!.x + 18)).toBeCloseTo(6)
  })

  it('have a code element\'s logos as wide as they are, up to 44 px, and its name after them', () => {
    const { workspace } = PICTURE_CASES.find((one) => one.why.startsWith('names longer'))!
    const ratios: Record<string, number> = { go: 2, rust: 5 }
    const rowOf = (icons: string[], more: Partial<SceneInput>) => {
      const card = pieceOf(drawn(workspace, ROOT_VIEW_ID, more, icons), 'card:codeTwo')
      const title = onlyText(card, 'title')
      const logos = partIn(card.items, 'icon').filter((item) => item.type === 'image') as Extract<DisplayItem, { type: 'image' }>[]
      return { logos, name: title.x - title.width! / 2 }
    }
    const { logos: [go, rust], name } = rowOf(['go', 'rust'], { iconRatio: (icon) => ratios[icon] })
    expect([go!.width, go!.height, rust!.width, rust!.height]).toEqual([36, 18, 44, 18])
    expect(rust!.x - go!.x).toBeCloseTo(36 - 8)
    expect(name - (rust!.x + 44)).toBeCloseTo(6)
    // One of which nothing is said is a square, and so is the sign for a picture there is none of.
    expect(rowOf(['go', 'rust'], {}).logos.map((one) => one.width)).toEqual([18, 18])
    expect(rowOf(['rust'], { iconRatio: (icon) => ratios[icon] }).logos.map((one) => one.width)).toEqual([44])
  })

  it('start at the left of their room where a line is cut short, as the page has them', () => {
    const { workspace } = PICTURE_CASES.find((one) => one.why.startsWith('texts cut short'))!
    const picture = drawn(workspace)
    const card = pieceOf(picture, 'card:u')
    const keywords = onlyText(card, 'keywords')
    expect(keywords.full).toBeDefined()
    expect([keywords.anchor, keywords.x - card.rect!.x]).toEqual(['start', 13])
    expect(textsOf(partIn(card.items, 'title')).map((one) => one.anchor)).toEqual(['middle', 'middle', 'middle'])
  })

  it('of a timing diagram start at the left of their room, as the page has them', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('a timing diagram'))!)
    const band = picture.pieces.find((piece) => piece.of === 'timeline' && piece.name === 'Shop')!
    const levels = partIn(band.items, 'level').flatMap((item) => (item.type === 'path' ? [Number(/^M\S+ (\S+)H/.exec(item.d)![1])] : []))
    const names = textsOf(partIn(band.items, 'level'))
    expect(names.map((one) => one.anchor)).toEqual(['start', 'start'])
    expect(names.map((one, at) => one.y - levels[at]!)).toEqual([4, 4])
    expect(textsOf(picture.pieces.filter((piece) => piece.of === 'constraint').flatMap((piece) => piece.items)).map((one) => one.anchor)).toEqual(['start', 'start'])
  })

  it('say how wide each run is', () => {
    const title = onlyText(pieceOf(drawn(workspaceOf([box('Shop')])), 'card:Shop'), 'title')
    expect(title).toMatchObject({ text: 'Shop', width: 4 * 15 * 0.6 })
    expect(title).not.toHaveProperty('full')
  })

  it('keep the blank before "…" where a line is cut short at one, as the browsers do, and not in the export', () => {
    const one = PICTURE_CASES.find(({ why }) => why.startsWith('containers on an'))!
    const nameIn = (items: readonly DisplayItem[]) => textsOf(items).find((line) => (line.full ?? line.text).startsWith('A trailer'))!
    // 27 letters and the "…" are 252 px, in a room of 258.
    expect(nameIn(pieceOf(caseDrawn(one), 'card:trailer').items).text).toBe('A trailer with a name that …')
    expect(cut('A trailer with a name that runs on', 258, '15px sans', CORPUS_MEASURE).text).toBe('A trailer with a name that…')
  })

  it('say all of it where the line is cut short', () => {
    const { workspace } = PICTURE_CASES.find((one) => one.why.startsWith('texts cut short'))!
    const picture = drawn(workspace)
    const fullIn = (id: string, part: string) => textsOf(partIn(pieceOf(picture, id).items, part)).map((one) => one.full)
    // A name takes all the lines it needs.
    expect(fullIn('card:n', 'title').filter((full) => full !== undefined)).toEqual([])
    expect(fullIn('card:n', 'type')).toEqual(['Container: A technology that is as long as the name is'])
    expect(fullIn('group:g1', 'title')).toEqual(['A group whose name is longer than its frame is wide, which takes some words to say'])
    expect(fullIn('group:g1', 'type')).toEqual(['[A type that is as long as that name, near enough, to be cut as well]'])
    expect(fullIn('card:u', 'keywords')).toEqual(['«aStereotype» «andAnother» «andOneMoreThatIsLong»'])
    // A card's text is cut off where there is no room for more, and says all of it.
    const cutOff = (id: string) => (partIn(pieceOf(picture, id).items, 'text') as Extract<DisplayItem, { type: 'group' }>[]).map(({ clip, full }) => [clip !== undefined, full])
    expect(cutOff('card:c')).toEqual([[true, expect.stringMatching(/^Field0 int\n(.|\n)*Field29 int$/)]])
    expect(cutOff('card:d')).toEqual([[true, expect.stringMatching(/^(word ){199}word$/)]])
    expect(cutOff('card:s')).toEqual([[true, expect.stringMatching(/^(note ){199}note$/)]])
    expect(cutOff('card:o')).toEqual([[true, expect.stringMatching(/^\{context Order/)]])
    expect(fullIn('card:t', 'compartment').filter((full) => full !== undefined).at(-1)).toMatch(/^c\d int\n(.|\n)*c19 int$/)
  })

  describe('say what their card has no room for', () => {
    const { workspace } = PICTURE_CASES.find((one) => one.why.startsWith('cards without room'))!
    const picture = drawn(workspace)
    /** What a card says, top to bottom: each text, in full where it is cut or has what follows it with it. */
    const saidBy = (items: readonly DisplayItem[]): string[] =>
      items.flatMap((item) => (item.type === 'group' ? (item.full === undefined ? saidBy(item.items) : [item.full]) : item.type === 'text' ? [item.full ?? item.text] : []))
    const said = (id: string) => saidBy(pieceOf(picture, `card:${id}`).items)
    /** What of it is painted. */
    const painted = (id: string) => textsOf(pieceOf(picture, `card:${id}`).items).map((one) => one.text)

    it('on the last row there is, each one that follows on a line', () => {
      expect(painted('someClass')).toEqual(['someClass', 'id: String'])
      expect(said('someClass')).toEqual(['someClass', 'id: String\ntotal: String\npaidAt: String', 'pay()\nrefund()', 'Kept for ten years.'])
      expect(painted('somePart')).toEqual(['«part def»', 'somePart', 'attributes'])
      expect(said('somePart')).toEqual(['«part def»', 'somePart', 'attributes', 'mass : Real\nlength : Real', 'Built twice.'])
      expect(said('someTable')).toEqual(['someTable', 'One row an order.', 'PK', 'id uuid\nFK customer uuid\ntotal', 'uuid'])
      expect(said('someTalk')).toEqual(['sd', 'someTalk', 'someClass → someTable: find()\nsomeClass → someTable: found\nsomeClass → someTable: keep()'])
    })

    it('where not one row is, without a mark on the card', () => {
      expect(painted('noneClass')).toEqual(['noneClass'])
      expect(said('noneClass')).toEqual(['noneClass', 'id: String\ntotal: String\npaidAt: String', 'pay()\nrefund()', 'Kept for ten years.'])
      expect(said('nonePart')).toEqual(['«part def»', 'nonePart', 'mass : Real\nlength : Real', 'Built twice.'])
      expect(painted('noneTable')).toEqual(['noneTable'])
      expect(said('noneTable')).toEqual(['noneTable', 'One row an order.', 'PK id uuid\nFK customer uuid\ntotal'])
      expect(said('noneTalk')).toEqual(['sd', 'noneTalk', 'someClass → someTable: find()\nsomeClass → someTable: found\nsomeClass → someTable: keep()'])
      for (const { item } of picture.pieces.flatMap((piece) => [...itemsIn(piece.items)])) if (item.type === 'group' && item.items.length === 0) expect(item.clip!.height).toBeLessThan(1)
    })

    it('on the last name of what runs inside', () => {
      expect(partIn(pieceOf(picture, 'card:host').items, 'inside').flatMap((one) => saidBy([one]))).toEqual(['The first of the services', 'The second of the services\nThe third of the services\nThe fourth of the services\nThe fifth\nThe sixth'])
    })

    it('and nothing of it in the export', () => {
      const list = displayListOf(sceneOfView(workspace, ROOT_VIEW_ID, inputOf(workspace)), { measure: CORPUS_MEASURE })
      expect([...itemsIn(list.items)].filter(({ item }) => 'full' in item || (item.type === 'group' && item.items.length === 0))).toEqual([])
    })
  })

  it('say the links of their Markdown and where each stands in its line', () => {
    const { workspace } = PICTURE_CASES.find((one) => one.why.startsWith('links in Markdown'))!
    const picture = drawn(workspace)
    const linksOf = (id: string) => textsOf(pieceOf(picture, id).items).flatMap((one) => (one.links ?? []).map((link) => [one.text.slice(link.from, link.to), link.href]))
    expect(linksOf('card:Links')).toEqual([
      ['the shop', 'https://shop.example/a?b=c'],
      ['https://docs.example/start', 'https://docs.example/start'],
      ['me@example.org', 'mailto:me@example.org'],
      ['two', '/there'],
      ['lines', '/there'],
    ])
    // Over the lines of the card a link is one in each.
    expect(linksOf('card:Long').map(([said]) => said).join(' ')).toBe('with a link that goes on and on over the lines of the card')
    expect(linksOf('card:Order')).toEqual([['order', 'https://order.example']])
    expect(linksOf('card:Repo')).toEqual([['string', 'https://go.example'], ['error', 'https://err.example']])
    expect(linksOf('card:Note')).toEqual([['Ann', 'https://ann.example']])
    // What is no link, or one that could run code, is none.
    expect(linksOf('card:No')).toEqual([])
    const [before, run] = textsOf(pieceOf(picture, 'card:Note').items)
    expect(before).toMatchObject({ text: 'Ask', font: { size: 13 } })
    expect(run).toMatchObject({ text: 'Ann', font: { size: 13 }, underline: true, fill: { token: 'primary' }, links: [{ from: 0, to: 3, x: 0 }] })
    expect(run!.x - before!.x).toBeCloseTo(4 * 13 * 0.6)
    expect(run!.width).toBeCloseTo(3 * 13 * 0.6)
  })

  it('are a card\'s Markdown as the canvas has it: weights, slants, code, bullets, numbers, tasks, quotes, tables', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('Markdown as it is written'))!)
    const text = partIn(pieceOf(picture, 'card:Card').items, 'text')[0] as Extract<DisplayItem, { type: 'group' }>
    expect(text).not.toHaveProperty('clip')
    expect(text).toMatchObject({ unported: 'pictures' })
    const runs = textsOf([text])
    const looks = (said: string) => runs.filter((one) => one.text === said).map(({ font, italic, struck, underline }) => [font.family, font.size, font.weight, ...(italic ? ['italic'] : []), ...(struck ? ['struck'] : []), ...(underline ? ['underline'] : [])])
    expect(looks('bold')).toEqual([['sans', 11, 700]])
    expect(looks('slanted')).toEqual([['sans', 11, 400, 'italic']])
    expect(looks('struck')).toEqual([['sans', 11, 400, 'struck']])
    expect(looks('both')).toEqual([['sans', 11, 700, 'italic']])
    expect(looks('code')).toEqual([['mono', 10, 400]])
    expect(looks('bold link')).toEqual([['sans', 11, 700, 'underline']])
    expect(looks('First')).toEqual([['sans', 14, 600]])
    expect(looks('Second')).toEqual([['sans', 13, 600]])
    expect(looks('Third')).toEqual([['sans', 12, 700]])
    expect(looks('Fourth')).toEqual([['sans', 11, 600]])
    expect(looks('else')).toEqual([['mono', 10, 400, 'italic']])
    expect(looks('Name')).toEqual([['sans', 10, 600]])
    const xOf = (said: string) => runs.find((one) => one.text === said)!.x
    // A bullet for each of the first list's own two items, numbers for what is counted, the box of a task where its bullet would be.
    expect(text.items.filter((item) => item.type === 'circle')).toHaveLength(3)
    expect(['1.', '2.', '9.', '10.'].map((number) => runs.filter((one) => one.text === number).length)).toEqual([1, 1, 1, 1])
    expect(xOf('inner')).toBeGreaterThan(xOf('two'))
    expect(xOf('done')).toBeCloseTo(xOf('one') - Math.floor(1.3 * 11 * 64) / 64 + 12 + 11 * 0.6)
    // Code wider than its block is cut off there.
    expect(text.items.filter((item) => item.type === 'group')).toMatchObject([{ clip: { width: 254 } }])
    // Paper is light in every theme: its dots are in its ink too.
    const paper = partIn(pieceOf(picture, 'card:Paper').items, 'text')[0] as Extract<DisplayItem, { type: 'group' }>
    expect(paper.items.filter((item) => item.type === 'circle').map((item) => item.fill)).toEqual(Array(3).fill({ token: 'note-ink' }))
    // A table with more columns than its card has room for reaches out of it, and is cut off.
    const narrow = partIn(pieceOf(picture, 'card:Narrow').items, 'text')[0]
    expect(narrow).toMatchObject({ clip: { width: 74 }, full: `${Array(12).fill('head').join(' | ')}\n${Array(12).fill('cell').join(' | ')}` })
  })
})

describe('the signs of the canvas in a live picture', () => {
  const { workspace } = PICTURE_CASES[0]!
  const picture = drawn(workspace)
  const has = (id: string, part: string) => partIn(pieceOf(picture, `card:${id}`).items, part)

  it('has the kind of a card in its colour before what it is, where the kind says something', () => {
    expect(has('Shop', 'kind')).toMatchObject([{ items: [{ type: 'rect', fill: { token: 'kind-softwareSystem' }, fillOpacity: 0.14 }, { type: 'shape', name: 'kind:softwareSystem' }] }])
    for (const id of ['Bank', 'Ann', 'Repo', 'Pump', 'Pack']) expect(has(id, 'kind'), id).toHaveLength(1)
    for (const id of ['Plain', 'Note', 'Start', 'end', 'Order', 'p']) expect(has(id, 'kind'), id).toEqual([])
  })

  it('has where a card opens, and how many parts there are', () => {
    expect(has('Shop', 'open')).toMatchObject([{ title: 'Open Shop, 2 parts' }])
    expect(has('Bank', 'open')).toMatchObject([{ title: 'Open Bank' }])
    for (const id of ['Ann', 'Note', 'Start', 'end', 'p']) expect(has(id, 'open'), id).toEqual([])
  })

  it('has a note as its text alone, and ink on paper', () => {
    expect(has('Note', 'title')).toEqual([])
    expect(has('Note', 'text')).toMatchObject([{ type: 'group', items: [{ text: 'Note', font: { size: 13 }, fill: { token: 'note-ink' } }] }])
    expect(has('Ann', 'title')).toMatchObject([{ fill: { token: 'note-ink' } }])
    expect(has('Shop', 'title')).toMatchObject([{ fill: { token: 'card-foreground' } }])
  })

  it('has a placeholder that says why for an icon there is no picture of, and the title of one there is', () => {
    const icons = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('icons nobody'))!)
    const titles = (id: string) => partIn(pieceOf(icons, `card:${id}`).items, 'icon').map((one) => (one as { title?: string }).title)
    expect(titles('Two')).toEqual(['Icon redis', 'gone: not in this workspace any more'])
    expect(titles('Bare')).toEqual(['No icon yet: press Icons to give it one'])
    expect(titles('Lost')).toEqual(['gone: not in this workspace any more'])
    expect(titles('Order')).toEqual(['Icon redis'])
  })

  it('has a table\'s text and type, that it has no columns yet, and where a card was gathered from', () => {
    const tables = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('tables'))!)
    expect(onlyText(pieceOf(tables, 'card:orders'), 'type').text).toBe('Component: PostgreSQL')
    expect(textsOf(partIn(pieceOf(tables, 'card:orders').items, 'text')).map((one) => one.text)).toEqual(['Every', 'order', 'ever made.'])
    // As many lines as it takes, and the text under them.
    const none = textsOf(partIn(pieceOf(tables, 'card:said').items, 'compartment'))
    expect(none.map((one) => one.text).join(' ')).toBe('No columns yet: double-click to add them')
    expect(none.map((one) => one.y - none[0]!.y)).toEqual([0, 16.5])
    expect(textsOf(partIn(pieceOf(tables, 'card:empty').items, 'compartment'))).toHaveLength(2)
    const gathered = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('what was gathered'))!)
    for (const id of ['Card', 'Order', 'Repo', 'orders', 'Note']) expect(onlyText(pieceOf(gathered, `card:${id}`), 'origin').text, id).toMatch(/^from Payments team/)
  })

  it('has the shadow of a card that is a box, and of nothing else', () => {
    const shadow = (from: Picture, id: string) => [...itemsIn(pieceOf(from, `card:${id}`).items)].flatMap(({ item }) => (item.type === 'rect' && item.fillOpacity === 0.035 ? [item] : []))
    const { rect } = pieceOf(picture, 'card:Shop')
    expect(shadow(picture, 'Shop')).toEqual([{ type: 'rect', x: rect!.x - 0.5, y: rect!.y, width: rect!.width + 1, height: rect!.height + 1.5, r: 15, fill: { colour: '#000000' }, fillOpacity: 0.035 }])
    expect(pieceOf(picture, 'card:Shop').items[0]).toEqual(shadow(picture, 'Shop')[0])
    expect(['Repo', 'Order', 'Pump', 'Plain'].map((id) => shadow(picture, id)[0]?.r)).toEqual([5, 5, 1, 15])
    for (const id of ['Note', 'Start', 'end', 'p', 'Pack']) expect(shadow(picture, id), id).toEqual([])
    const kept = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('cards kept'))!)
    expect(shadow(kept, 'sketch')).toEqual([])
    const containers = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('containers on an'))!)
    expect(['car', 'engine'].map((id) => shadow(containers, id).length)).toEqual([0, 1])
  })

  describe('has the shadow of a sticky note, as `drop-shadow(0 2px 3px rgb(0 0 0 / 0.18))` has it', () => {
    type Path = Extract<DisplayItem, { type: 'path' }>
    /** The points of a closed outline of lines, curves and quarter circles, clockwise. */
    const pointsOf = (d: string): [number, number][] => {
      const points: [number, number][] = []
      let [x, y, level] = [0, 0, true]
      for (const [, command, said] of d.matchAll(/([MHVQAZ])([^MHVQAZ]*)/g)) {
        const v = said!.trim().split(/[ ,]+/).map(Number)
        const [fx, fy] = [x, y]
        if (command === 'M') [x, y] = [v[0]!, v[1]!]
        if (command === 'H') [x, level] = [v[0]!, true]
        if (command === 'V') [y, level] = [v[0]!, false]
        if (command === 'Q' || command === 'A') {
          ;[x, y] = v.slice(-2) as [number, number]
          for (let i = 1; i < 16; i++) {
            const t = i / 16
            const [slow, fast] = [1 - Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2)]
            if (command === 'A') points.push([fx + (x - fx) * (level ? fast : slow), fy + (y - fy) * (level ? slow : fast)])
            else points.push([(1 - t) ** 2 * fx + 2 * t * (1 - t) * v[0]! + t * t * x, (1 - t) ** 2 * fy + 2 * t * (1 - t) * v[1]! + t * t * y])
          }
          if (command === 'A') level = !level
        }
        points.push([x, y])
      }
      return points
    }
    const isIn = (points: readonly [number, number][], x: number, y: number) => {
      let odd = false
      points.forEach(([ax, ay], i) => {
        const [bx, by] = points[(i + 1) % points.length]!
        if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) odd = !odd
      })
      return odd
    }
    const partsOf = (from: Picture, id: string) => {
      const outline = pieceOf(from, `card:${id}`).items.flatMap(function find(item): Extract<DisplayItem, { type: 'group' }>[] {
        return item.type !== 'group' ? [] : item.scale !== undefined && item.items.some((one) => one.type === 'path') ? [item] : item.items.flatMap(find)
      })[0]!
      const [shadow, paper] = outline.items as [Extract<DisplayItem, { type: 'group' }>, Path]
      return { shadow, paper }
    }
    const papers = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('notes of every size'))!)

    it.each(['Wide', 'Small', 'Tall'])('as strong at each pixel around it but for a hundredth or so: %s', (id) => {
      const { shadow, paper } = partsOf(papers, id)
      expect(shadow).toMatchObject({ type: 'group', at: { x: 0, y: 2 }, fill: { colour: '#000000' }, stroke: 'none' })
      const note = pointsOf(paper.d)
      const sheets = shadow.items.map((one) => pointsOf((one as Path).d))
      const [width, height] = [Math.max(...note.map(([x]) => x)), Math.max(...note.map(([, y]) => y))]
      const blur = [...Array(23)].map((_, i) => Math.exp(-((i - 11) ** 2) / 18))
      const all = blur.reduce((sum, one) => sum + one, 0) ** 2
      let [worst, sum, count] = [0, 0, 0]
      for (let y = -9.5; y < height + 12; y += 2)
        for (let x = -9.5; x < width + 10; x += 2) {
          // Under the note nobody sees it, and its long sides are the same all along.
          if (isIn(note, x, y) || (x > 25 && x < width - 35) || (y > 25 && y < height - 35)) continue
          let page = 0
          blur.forEach((a, i) => blur.forEach((b, j) => (page += isIn(note, x + i - 11, y - 2 + j - 11) ? a * b : 0)))
          let ours = 0
          for (const dx of [-0.375, -0.125, 0.125, 0.375])
            for (const dy of [-0.375, -0.125, 0.125, 0.375]) ours += 1 - (1 - shadow.fillOpacity!) ** sheets.filter((sheet) => isIn(sheet, x + dx, y - 2 + dy)).length
          const off = Math.abs((0.18 * page) / all - ours / 16)
          ;[worst, sum, count] = [Math.max(worst, off), sum + off, count + 1]
        }
      expect(count).toBeGreaterThan(200)
      expect(worst).toBeLessThan(0.014)
      expect(sum / count).toBeLessThan(0.004)
    })

    it('under a note alone, in every colour, and a constraint\'s; not in the export', () => {
      const shadows = (items: readonly DisplayItem[]) => [...itemsIn(items)].filter(({ item }) => item.type === 'group' && item.fillOpacity === 0.02).length
      expect(['Wide', 'Pink', 'rule', 'Shop', 'Store'].map((id) => shadows(pieceOf(papers, `card:${id}`).items))).toEqual([1, 1, 1, 0, 0])
      const { workspace, view } = PICTURE_CASES.find((one) => one.why.startsWith('notes of every size'))!
      expect(shadows(displayListOf(sceneOfView(workspace, view, inputOf(workspace)), { measure: CORPUS_MEASURE }).items)).toBe(0)
    })
  })

  describe('has the grounds and borders the page has', () => {
    const grounds = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('grounds and borders'))!)
    const boxesOf = (from: Picture, id: string) => [...itemsIn(pieceOf(from, `card:${id}`).items)].flatMap(({ item }) => (item.type === 'rect' && item.fillOpacity !== 0.035 ? [item] : []))
    const outlineOf = (id: string) => [...itemsIn(pieceOf(grounds, `card:${id}`).items)].flatMap(({ item }) => (item.type === 'path' ? [item] : []))[0]!

    it('a ground under all of a card\'s border, which is seen through in the dark, and the border half a pixel in', () => {
      const { rect } = pieceOf(picture, 'card:Shop')
      const { x, y, width, height } = rect!
      expect(boxesOf(picture, 'Shop').slice(0, 2)).toEqual([
        { type: 'rect', x, y, width, height, r: 14, fill: { token: 'card' } },
        { type: 'rect', x: x + 0.5, y: y + 0.5, width: width - 1, height: height - 1, r: 13.5, fill: 'none', stroke: { token: 'border' } },
      ])
      const corners = (from: Picture, id: string) => boxesOf(from, id).slice(0, 2).map((one) => one.r)
      expect(['Repo', 'Order', 'Pump', 'orders', 'Data', 'Pay'].map((id) => corners(grounds, id))).toEqual([[4, 3.5], [4, 3.5], [0, 0], [6, 5.5], [2, 1.5], [0, 0]])
      // So has a person's figure, and what runs inside a node.
      expect(boxesOf(grounds, 'Ann').filter((one) => one.part === 'figure').map((one) => [one.width, one.stroke])).toEqual([[28, undefined], [27, { token: 'border' }]])
      const inside = [...itemsIn(partIn(pieceOf(grounds, 'card:Host').items, 'inside'))].flatMap(({ item }) => (item.type === 'rect' ? [item] : []))
      expect(inside.map((one) => [one.r, one.fill])).toEqual([[6, { token: 'card' }], [5.5, 'none']])
    })

    it('what is not ours on its own colour, on every look; a colour of the card before it, but on a person\'s figure', () => {
      const ground = (id: string) => boxesOf(grounds, id)[0]!.fill
      for (const id of ['Bank', 'Ann', 'Order', 'Pump', 'orders', 'Data']) expect(ground(id), id).toEqual({ token: 'external' })
      expect(outlineOf('Store').fill).toEqual({ token: 'external' })
      const figure = (id: string) => boxesOf(grounds, id).find((one) => one.part === 'figure')!.fill
      expect([ground('Bob'), figure('Bob'), figure('Ann')]).toEqual([{ fill: 'yellow' }, { token: 'card' }, { token: 'external' }])
    })

    it('the outline of a card with a shape within the card\'s border, as large as there is room', () => {
      const { rect, items } = pieceOf(grounds, 'card:Store')
      const outline = [...itemsIn(items)].flatMap(({ item }) => (item.type === 'group' && item.scale !== undefined ? [item] : []))[0]!
      const scale = Math.min((rect!.width - 2) / rect!.width, (rect!.height - 2) / rect!.height)
      expect(outline.scale).toBeCloseTo(scale)
      expect(outline.at!.x + (rect!.width / 2 - 0.5) * scale).toBeCloseTo(rect!.x + rect!.width / 2)
      expect(outline.at!.y + (rect!.height / 2 - 0.5) * scale).toBeCloseTo(rect!.y + rect!.height / 2)
    })

    it('a sign all of one colour in the muted one, or the card\'s own; the lines of a device paler', () => {
      expect(['Start', 'Fork', 'Join'].map((id) => outlineOf(id).fill)).toEqual([{ token: 'muted-foreground' }, { token: 'external' }, { fill: 'green' }])
      expect(outlineOf('Router')).toMatchObject({ stroke: { token: 'muted-foreground' }, strokeOpacity: 0.75 })
    })

    it('the head of a table that is not ours in grey, the frame of an interaction in ink, and no sign of the kind where the look says it', () => {
      expect([...itemsIn(pieceOf(grounds, 'card:orders').items)].flatMap(({ item }) => (item.fillOpacity === 0.09 ? [item.fill] : []))).toEqual([{ token: 'muted-foreground' }])
      expect(boxesOf(grounds, 'Pay')[1]!.stroke).toEqual({ token: 'foreground' })
      expect(['Bank', 'orders', 'Data', 'Order'].map((id) => partIn(pieceOf(grounds, `card:${id}`).items, 'kind').length)).toEqual([1, 1, 0, 0])
      expect(textsOf(partIn(pieceOf(grounds, 'card:Data').items, 'type')).map((one) => one.text)).toEqual(['External system'])
    })

    it('a light ground under the name of a port and of a junction, 2 px wider on either side, a port\'s 2 px from its square, or 1 over or under it, a junction\'s 2; none in the export', () => {
      const one = PICTURE_CASES.find(({ why }) => why.startsWith('names beside a sign'))!
      const from = caseDrawn(one)
      /** Where the ground is, seen from the card's box, and where its name begins, ends or has its middle in it. */
      const beside = (id: string) => {
        const { rect, items } = pieceOf(from, `card:${id}`)
        const all = [...itemsIn(items)].map(({ item }) => item)
        const ground = all.find((item) => item.type === 'rect' && item.fillOpacity === 0.85) as Extract<DisplayItem, { type: 'rect' }>
        const name = all.find((item) => item.type === 'text' && item.part === 'title') as Extract<DisplayItem, { type: 'text' }>
        expect(ground, id).toMatchObject({ part: 'title', height: 13.97, r: 2, fill: { token: 'card' } })
        expect(all.indexOf(ground), id).toBeLessThan(all.indexOf(name))
        expect(ground.width, id).toBeCloseTo(CORPUS_MEASURE(name.text, '11px sans') + 4)
        const inIt = { start: ground.x + 2, middle: ground.x + ground.width / 2, end: ground.x + ground.width - 2 }
        expect(name.x, id).toBeCloseTo(inIt[name.anchor ?? 'start'])
        const { x, y, width, height } = rect!
        const [right, below] = [ground.x + ground.width, ground.y + ground.height]
        const middle = Math.abs(ground.y + ground.height / 2 - y - height / 2) < 0.01 ? 'across' : Math.abs(ground.x + ground.width / 2 - x - width / 2) < 0.01 ? 'along' : 'nowhere'
        const gap = middle === 'across' ? (ground.x > x ? { right: ground.x - x - width } : { left: x - right }) : ground.y > y ? { below: ground.y - y - height } : { above: y - below }
        return [middle, ...Object.entries(gap).map(([side, px]) => `${side} ${px.toFixed(1)}`)].join(' ')
      }
      const names = ['right', 'left', 'top', 'bottom', 'east', 'west', 'north', 'south', 'alone', 'hub']
      expect(Object.fromEntries(names.map((id) => [id, beside(id)]))).toEqual({
        right: 'across left 2.0', left: 'across right 2.0', top: 'along below 1.0', bottom: 'along above 1.0',
        east: 'across right 2.0', west: 'across left 2.0', north: 'along above 1.0', south: 'along below 1.0',
        alone: 'along above 1.0', hub: 'along below 2.0',
      })
      const exported = displayListOf(sceneOfView(one.workspace, one.view, inputOf(one.workspace)), { measure: CORPUS_MEASURE })
      expect([...itemsIn(exported.items)].filter(({ item }) => item.fillOpacity === 0.85)).toEqual([])
    })

    it('a logo on white in the dark: how much of it is around it, and its corners', () => {
      const tiles = (id: string) => [...itemsIn(pieceOf(grounds, id).items)].flatMap(({ item }) => (item.type === 'image' ? [item.tile] : []))
      expect(tiles('card:Repo')).toEqual([{ pad: 2, r: 6 }])
      expect(tiles('card:Logo')).toEqual([{ pad: 4, r: 10 }])
      expect(tiles('group:cloud')).toEqual([{ pad: 1, r: 6 }])
    })
  })

  it('has a card that steps back still to be read, where the export has it paler', () => {
    const { workspace } = PICTURE_CASES.find((one) => one.why.startsWith('a perspective'))!
    const input = inputOf(workspace, { reader: { hidden: new Set(), notesHidden: false, perspective: workspace.tags![0] } })
    const pale = (items: readonly DisplayItem[]) => [...itemsIn(items)].flatMap(({ item }) => (item.type === 'group' && item.data?.faded === '' ? [item.opacity] : []))
    expect(pale(pictureOfView(workspace, ROOT_VIEW_ID, input, { measure: CORPUS_MEASURE }).pieces.flatMap((piece) => piece.items))).toEqual([0.55])
    expect(pale(displayListOf(sceneOfView(workspace, ROOT_VIEW_ID, input), { measure: CORPUS_MEASURE }).items)).toEqual([0.25])
  })

  it('shows what stands in a container through it, unless it has a colour of its own', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('containers on an'))!)
    const cards = picture.pieces.filter((piece) => piece.of === 'card')
    const ground = (piece: Piece) => [...itemsIn(piece.items)].flatMap(({ item }) => (item.type === 'rect' && item.x === piece.rect!.x ? [item] : []))[0]!
    expect(cards.filter((card) => card.data?.container === 'true').map((card) => ground(card).fill)).toEqual([{ token: 'card' }, { fill: 'blue' }, { token: 'card' }])
    expect(cards.filter((card) => card.data?.container === 'true').map((card) => ground(card).fillOpacity)).toEqual([0.4, undefined, 0.4])
    expect(cards.filter((card) => !card.data?.container).map((card) => ground(card).fillOpacity)).toEqual([undefined, undefined, undefined])
    const long = cards.find((card) => card.data?.container && card.name!.startsWith('A plain'))!
    // On one line, whatever it says: what it holds starts under that.
    const lines = textsOf(partIn(long.items, 'title'))
    const [said] = lines
    expect(lines).toHaveLength(1)
    expect(said).toMatchObject({ text: expect.stringMatching(/^A plain box with a name.*…$/), full: 'A plain box with a name that runs on for longer than its card is wide', anchor: 'start', x: long.rect!.x + 1 + 12 + 16 })
    expect(said!.width!).toBeLessThanOrEqual(long.rect!.width - 2 * (1 + 12) - 16)
    // At its top: the line 17 px under it, 14 px to its letters' ground.
    expect(lines[0]!.y - long.rect!.y).toBeCloseTo(1 + 16 + 14)
  })

  it('says the name of every container on one line, whatever its card looks like', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('other containers'))!)
    const titles = picture.pieces.filter((piece) => piece.data?.container === 'true').map((piece) => textsOf(partIn(piece.items, 'title')))
    expect(titles.map((lines) => lines.length)).toEqual([1, 1, 1, 1, 1])
    // All but the last, whose name just fits.
    for (const [line] of titles.slice(0, 4)) {
      expect(line!.text).toMatch(/…$/)
      expect(line!.full).toMatch(/onger ?.*ide$/i)
      expect(line!.anchor).toBe('start')
    }
  })

  it('starts the name of a container beside the sign in its corner, not under it, and has a short one in the middle all the same', () => {
    const one = PICTURE_CASES.find(({ why }) => why.startsWith('other containers'))!
    /** Where its name and its first icon start in a card, and the sign and the middle of the card. */
    const lineOf = (picture: Picture, id: string) => {
      const { rect, items } = pieceOf(picture, `card:${id}`)
      const [line] = textsOf(partIn(items, 'title'))
      const icon = [...itemsIn(items)].find(({ item }) => item.type === 'image')
      return { from: line!.x - (line!.anchor === 'middle' ? line!.width! / 2 : 0) - rect!.x, icon: icon && (icon.item as { x: number }).x - rect!.x }
    }
    const long = caseDrawn(one)
    // The border, 12 px beside it and 16 more, where the sign ends; its icons first, 32 px and a gap for two of them.
    expect(lineOf(long, 'class')).toEqual({ from: 29, icon: undefined })
    expect(lineOf(long, 'table')).toEqual({ from: 29, icon: undefined })
    expect(lineOf(long, 'iconed')).toEqual({ from: 29 + 2 * 18 + 14, icon: 29 })

    const named = (names: Record<string, string>): Workspace => ({ ...one.workspace, model: { ...one.workspace.model, objects: one.workspace.model.objects.map((object) => ({ ...object, name: names[object.id] ?? object.name })) } })
    const short = caseDrawn({ ...one, workspace: named({ class: 'Order', table: 'orders', iconed: 'Shop' }) })
    for (const id of ['class', 'table', 'iconed']) {
      const { rect, items } = pieceOf(short, `card:${id}`)
      expect(textsOf(partIn(items, 'title'))[0], id).toMatchObject({ anchor: 'middle', x: rect!.x + 150 })
    }
    // One that hardly fits its line, 252 px of 258, moves just as far as it must.
    expect(lineOf(long, 'hardly')).toEqual({ from: 29, icon: undefined })
    expect(textsOf(partIn(pieceOf(long, 'card:hardly').items, 'title'))[0]).toMatchObject({ text: 'Shop WITH ITS OWN WAREHOUSES', width: 252 })
  })

  it('sets the name of an inline interaction in the middle beside its tag, and its messages within its border', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('cards without room'))!)
    const talk = pieceOf(picture, 'card:someTalk')
    const { x, y, width } = talk.rect!
    // The card's border and 12 px beside its name, 2.25rem more on the left; the border and 16 px over it.
    expect(onlyText(talk, 'title')).toMatchObject({ anchor: 'middle', x: x + (1 + 12 + 36 + width - 12 - 1) / 2 })
    expect(onlyText(talk, 'title').y - y).toBeCloseTo(1 + 16 + 14, 0)
    expect(onlyText(talk, 'compartment')).toMatchObject({ anchor: 'start', x: x + 1 + 9.6 })
  })

  it('shows what stands in a container through it, whatever its card looks like', () => {
    const picture = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('other containers'))!)
    const grounds = picture.pieces.filter((piece) => piece.data?.container === 'true').map((piece) => [...itemsIn(piece.items)].flatMap(({ item }) => (item.type === 'rect' && item.x === piece.rect!.x && item.height === piece.rect!.height ? [item.fillOpacity] : [])))
    expect(grounds).toEqual([[0.4], [0.4], [0.4], [0.4], [0.4]])
  })

  it('has the figures of a card kept as drawn', () => {
    const kept = caseDrawn(PICTURE_CASES.find((one) => one.why.startsWith('cards kept'))!)
    const sketch = pieceOf(kept, 'card:sketch')
    expect(sketch.data).toMatchObject({ drawn: 'true' })
    expect([...itemsIn(sketch.items)].flatMap(({ item }) => (item.type === 'image' ? [item.href] : []))).toEqual(['data:image/png;base64,iVBORw0KGgo='])
    expect(textsOf(sketch.items).map((one) => one.text)).toEqual(['two', 'lines', 'right', 'left'])
  })
})

describe('every live picture', () => {
  it.each(PICTURE_CASES)('holds what each must: $why', (one) => {
    const picture = caseDrawn(one)
    expect(picture.pieces.length).toBeGreaterThan(0)
    expect(pictureFaults(picture)).toEqual([])
  })

  it('holds it of every view of every example, and draws its lines and diagrams as the export does', () => {
    const faults: string[] = []
    let views = 0
    let lines = 0
    for (const example of EXAMPLES) {
      const ws = example.build(example.edition)
      for (const { id } of ws.views) {
        const opened = openView(ws, id)
        const picture = pictureOfView(opened, id, inputOf(ws), { measure: CORPUS_MEASURE })
        faults.push(...pictureFaults(picture).map((fault) => `${example.id} ${id}: ${fault}`))
        // All but the cards, the frames, whose names stand within their borders on the canvas, a timing diagram's bands, whose texts start at the left there, the points of state changes, which only that has, and the heads of messages.
        const own = ['card', 'note', 'port', 'stateChange', 'frame', 'enclosing', 'group', 'groupFill', 'timeline', 'constraint', 'axis']
        const headless = (item: unknown) => JSON.stringify(item).replace(/"head":"open"/g, '"head":"closed"')
        const list = displayListOf(sceneOfView(opened, id, inputOf(ws)), { measure: CORPUS_MEASURE })
        const exported = new Set((list.items[2] as Extract<DisplayItem, { type: 'group' }>).items.map(onBaseline).map(headless))
        const live = picture.pieces.filter((piece) => !own.includes(piece.of)).flatMap((piece) => piece.items.map((item) => headless(bare(item))))
        expect(live.filter((item) => !exported.has(item)), `${example.id} ${id}`).toEqual([])
        lines += live.length
        views++
      }
    }
    expect(faults.slice(0, 10)).toEqual([])
    expect(views).toBeGreaterThan(EXAMPLES.length)
    expect(lines).toBeGreaterThan(20 * views)
  }, 120_000)
})
