import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { cardsOfView } from '../cards'
import { keyOfView, perspectiveFadedOf } from '../key'
import type { KeyInput } from '../key'
import { interactionEventsOf, interactionLaidOf, sequenceOfView } from '../layouts'
import { linesOfView } from '../lines'

// The key of a view (#112, J92): only what is on the diagram, each once, worked out from what the
// view draws. The canvas, the export and an agent's `read_diagram` read the same key.

const play = (events: WorkspaceEvent[], ws: Workspace = emptyWorkspace()) => events.reduce(applyEvent, ws)
const SIZE = (text: string) => ({ width: text.length * 7, height: 16 })

/** The key of the view `viewId` of `ws`, as the editor makes it, with what `more` says beside. */
function keyOf(ws: Workspace, viewId: string, more: Partial<KeyInput> = {}) {
  const opened = openView(ws, viewId)
  const view = opened.views.find((v) => v.id === viewId)!
  const sequence = sequenceOfView(opened, viewId, SIZE)
  const interaction = interactionLaidOf(opened, viewId, SIZE)
  const cards = cardsOfView(opened, viewId, { hidden: new Set(), notesHidden: false, perspective: more.perspective }, { sequence: sequence?.cards, interaction: interaction?.cards }, false)
  return keyOfView({
    cards,
    lines: linesOfView(opened, viewId, new Set()),
    flow: view.flow !== undefined,
    communication: false,
    sequence,
    interaction,
    events: interactionEventsOf(opened, viewId, interaction),
    toFrame: false,
    groups: [],
    decisions: new Map(),
    iconTitle: (name) => name.toUpperCase(),
    ...more,
  })
}

/** A customer who uses a shop, which sends mail. */
function shop() {
  return play([
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Customer' },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Shop' },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Mail' },
    { type: 'connected', view: ROOT_VIEW_ID, from: 'Customer', to: 'Shop', label: 'Uses' },
    { type: 'connected', view: ROOT_VIEW_ID, from: 'Shop', to: 'Mail', label: 'Sends' },
  ])
}

describe('keyOfView', () => {
  it('lists the kinds of card and the lines on the view, each once', () => {
    const key = keyOfView({ ...emptyInput(), cards: [] })
    expect(key.kinds).toEqual([])
    const shopKey = keyOf(shop(), ROOT_VIEW_ID)
    expect(shopKey.kinds).toEqual(['person', 'softwareSystem'])
    expect(shopKey.relationships).toBe(true)
    expect(shopKey.steps).toBe(false)
    expect(shopKey.lifelines).toBe(false)
  })

  it('lists the fills and icons the cards carry, an icon by its title', () => {
    const ws = play([
      { type: 'objectFilled', object: 'Shop', colour: 'green' },
      { type: 'objectIconsSet', object: 'Mail', icons: ['postgresql'] },
    ], shop())
    const key = keyOf(ws, ROOT_VIEW_ID)
    expect(key.fills).toEqual(['green'])
    expect(key.icons).toEqual([{ name: 'postgresql', title: 'POSTGRESQL' }])
  })

  it('says a sequence diagram has lifelines and replies, and which kinds of message', () => {
    let ws = play([{ type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Pay', lifelines: ['Shop', 'Mail'] }], shop())
    const view = ws.views.at(-1)!.id
    ws = play([
      { type: 'messageAdded', view, kind: 'async', from: 'Shop', to: 'Mail', text: 'send()' },
      { type: 'messageAdded', view, kind: 'reply', from: 'Mail', to: 'Shop', text: 'sent' },
    ], openView(ws, view))
    const key = keyOf(ws, view)
    expect(key.lifelines).toBe(true)
    expect(key.replies).toBe(true)
    expect(key.interaction).toEqual({ messages: ['async'], activations: expect.any(Boolean), fragments: false, events: false })
  })

  it('marks the badge of decisions only when a card on the view has one', () => {
    const ws = shop()
    expect(keyOf(ws, ROOT_VIEW_ID, { decisions: new Map([['Shop', 1]]) }).decisions).toBe(true)
    expect(keyOf(ws, ROOT_VIEW_ID, { decisions: new Map([['Elsewhere', 1]]) }).decisions).toBe(false)
  })

  it('says the perspective, its tags on the view and that an untagged card fades', () => {
    const ws = play([{ type: 'objectTagged', object: 'Shop', group: 'Team', tag: 'Checkout' }], shop())
    const group = ws.tags!.find((g) => g.name === 'Team')!
    const key = keyOf(ws, ROOT_VIEW_ID, { perspective: group })
    expect(key.perspective).toMatchObject({ group: 'Team', tags: [{ name: 'Checkout' }], untagged: true })
    expect(keyOf(ws, ROOT_VIEW_ID).perspective).toBeUndefined()
  })
})

describe('perspectiveFadedOf', () => {
  it('fades the cards without a tag of the perspective, none without one', () => {
    const ws = play([{ type: 'objectTagged', object: 'Shop', group: 'Team', tag: 'Checkout' }], shop())
    const group = ws.tags!.find((g) => g.name === 'Team')!
    const cards = cardsOfView(ws, ROOT_VIEW_ID, { hidden: new Set(), notesHidden: false, perspective: group }, {}, false)
    expect([...perspectiveFadedOf(cards, group)].sort()).toEqual(['Customer', 'Mail'])
    expect(perspectiveFadedOf(cards, undefined).size).toBe(0)
  })
})

function emptyInput(): KeyInput {
  return { cards: [], lines: [], flow: false, communication: false, events: [], toFrame: false, groups: [], decisions: new Map(), iconTitle: (name) => name }
}
