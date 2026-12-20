import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, cardSize, emptyWorkspace, openView } from '@drillgram/model'
import type { ElementKind, ObjectDetails, Workspace, WorkspaceEvent } from '@drillgram/model'
import { cardsOfView } from '../cards'
import type { CardsReader } from '../cards'

// The cards a view shows (#112): where each stands, how big it is, what it says and offers.

const play = (events: WorkspaceEvent[], ws: Workspace = emptyWorkspace()) => events.reduce(applyEvent, ws)
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const add = (name: string, kind: ElementKind = 'softwareSystem', details?: ObjectDetails): WorkspaceEvent => ({
  type: 'objectAdded',
  view: ROOT_VIEW_ID,
  kind,
  name,
  ...(details && { details }),
})
const READER: CardsReader = { hidden: new Set(), notesHidden: false }
const shop = () => openView(play([add('Shop'), add('Ann', 'person'), add('Remember', 'softwareSystem', { shape: 'stickyNote' }), add('Parser', 'code', { technology: 'Go struct' })]), ROOT_VIEW_ID)
const cards = (ws: Workspace, reader: CardsReader = READER, locked = false, laid = {}) => cardsOfView(ws, ROOT_VIEW_ID, reader, laid, locked)

describe('cardsOfView', () => {
  it('gives each card of the view where it stands and its size', () => {
    const ws = shop()
    const view = ws.views.find((v) => v.id === ROOT_VIEW_ID)!
    expect(cards(ws).map(({ id, position, width, height }) => ({ id, position, width, height }))).toEqual(
      ['Shop', 'Ann', 'Remember', 'Parser'].map((name) => ({ id: idOf(ws, name), position: view.positions[idOf(ws, name)], ...cardSize(view, idOf(ws, name)) })),
    )
  })

  it('leaves out the cards the reader does not see: by tags, and sticky notes when hidden', () => {
    const ws = shop()
    expect(cards(ws, { hidden: new Set([idOf(ws, 'Shop')]), notesHidden: true }).map((card) => card.data.name)).toEqual(['Ann', 'Parser'])
  })

  it('puts a sticky note over the cards, and says what opens', () => {
    const ws = shop()
    const by = Object.fromEntries(cards(ws).map((card) => [card.data.name, card]))
    expect(by.Remember!.zIndex).toBe(1001)
    expect(by.Shop!.zIndex).toBeUndefined()
    expect([by.Shop!.data.opens, by.Ann!.data.opens, by.Remember!.data.opens]).toEqual([true, false, false])
  })

  it("shows a code element's language icon, and the parts in a box", () => {
    let ws = shop()
    const inside = `inside-${idOf(ws, 'Shop')}`
    ws = openView(play([{ type: 'objectAdded', view: inside, kind: 'container', name: 'Web' }], openView(ws, inside)), ROOT_VIEW_ID)
    const by = Object.fromEntries(cards(ws).map((card) => [card.data.name, card]))
    expect(by.Parser!.data.icons).toEqual(['go'])
    expect([by.Shop!.data.parts, by.Ann!.data.parts]).toEqual([1, 0])
  })

  it('offers a System Context view on the Overview; locked, only one there is', () => {
    const ws = shop()
    expect(cards(ws).find((card) => card.data.name === 'Shop')!.data.context).toBe(true)
    expect(cards(ws, READER, true).find((card) => card.data.name === 'Shop')!.data.context).toBe(false)
  })

  it('stands a card where a sequence puts it, and keeps it there', () => {
    const ws = shop()
    const at = { x: 400, y: 20 }
    const card = cards(ws, READER, false, { sequence: { [idOf(ws, 'Shop')]: at } }).find((each) => each.data.name === 'Shop')!
    expect(card.position).toEqual(at)
    expect(card.draggable).toBe(false)
    expect(cards(ws, READER, false, { timing: { [idOf(ws, 'Shop')]: at } }).find((each) => each.data.name === 'Shop')!.draggable).toBeUndefined()
  })

  it("puts the box's tag of the perspective's group on the card", () => {
    let ws = shop()
    ws = play([{ type: 'objectTagged', object: idOf(ws, 'Shop'), group: 'Team', tag: 'Payments' }], ws)
    const group = ws.tags![0]!
    const badges = cards(ws, { ...READER, perspective: group }).map((card) => card.data.perspective)
    expect(badges[0]).toEqual({ group: 'Team', tag: 'Payments', colour: expect.any(String) })
    expect(badges[1]).toBeUndefined()
    expect(cards(ws).every((card) => !('perspective' in card.data))).toBe(true)
  })
})
