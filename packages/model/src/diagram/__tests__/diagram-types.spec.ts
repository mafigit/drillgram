import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { applyEvent, describeEvent } from '../events'
import { flowSequence, sequenceAsMermaid } from '../sequence'
import { d2Format } from '../d2'
import {
  ROOT_VIEW_ID,
  addContextView,
  addFlow,
  addObject,
  addView,
  diagramOfView,
  diagramTitle,
  drillDown,
  effectiveNotation,
  emptyWorkspace,
  ensureViewInside,
  groupCards,
  parseWorkspace,
  serializeWorkspace,
  setViewNotation,
  titleParts,
  validateWorkspace,
  viewTitle,
  viewType,
} from '../workspace'
import type { Workspace } from '../workspace'
import { VIEW_NOTATIONS } from '../../uml/model'

// C4's diagrams are titled with their type and scope ("Container View: Internet Banking
// System"). The model has no diagram types (docs/agents/c4.md): the type is read off what a view
// shows, never kept nor enforced, and only where the view is drawn in the notation C4 (J93).

/** A shop with a web app, a component of it, a plain box, and their first views; the Overview drawn in C4. */
function shop(): Workspace {
  return setViewNotation(plainShop(), ROOT_VIEW_ID, 'c4')
}

/** The same shop in no notation. */
function plainShop(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Ideas')
  ws = ensureViewInside(ws, 'Ideas')
  ws = ensureViewInside(ws, 'OnlineShop')
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'Web App')
  ws = drillDown(ws, 'inside-OnlineShop', 'WebApp')!.workspace
  ws = addObject(ws, 'inside-WebApp', 'component', 'Orders')
  ws = drillDown(ws, 'inside-WebApp', 'Orders')!.workspace
  return ws
}

describe('viewType', () => {
  it('is none without the notation C4: opening a box is no C4 level', () => {
    let ws = plainShop()
    ws = addView(ws, 'inside-OnlineShop', 'Runtime', true)
    ws = addFlow(ws, 'inside-OnlineShop', 'Place an order')
    for (const view of ws.views) expect(viewType(ws, view.id)).toBeUndefined()
    expect(diagramTitle(ws, ROOT_VIEW_ID)).toBe('Overview')
    expect(diagramTitle(ws, 'inside-OnlineShop')).toBe('Online Shop')
    expect(diagramTitle(ws, 'inside-WebApp')).toBe('Web App')
    expect(titleParts(ws, 'inside-OnlineShop')).toEqual({ box: 'Online Shop', view: '' })
    expect(diagramOfView(ws, 'inside-OnlineShop').title).toBe('Online Shop')
  })

  it('takes C4 from the nearest view up the boxes that has a notation', () => {
    let ws = setViewNotation(plainShop(), 'inside-OnlineShop', 'c4')
    expect(viewType(ws, ROOT_VIEW_ID)).toBeUndefined()
    expect(viewType(ws, 'inside-OnlineShop')).toBe('Container')
    expect(viewType(ws, 'inside-Orders')).toBe('Code')
    ws = setViewNotation(ws, 'inside-WebApp', 'umlClass')
    expect(viewType(ws, 'inside-WebApp')).toBeUndefined()
    expect(viewType(ws, 'inside-Orders')).toBeUndefined()
    ws = addView(ws, 'inside-OnlineShop', 'Runtime', true)
    expect(viewType(ws, ws.views.at(-1)!.id)).toBe('Container')
  })

  it('reads the C4 type off the box a first view is inside', () => {
    const ws = shop()
    expect(viewType(ws, ROOT_VIEW_ID)).toBe('System Landscape')
    expect(viewType(ws, 'inside-OnlineShop')).toBe('Container')
    expect(viewType(ws, 'inside-WebApp')).toBe('Component')
    expect(viewType(ws, 'inside-Orders')).toBe('Code')
    expect(viewType(ws, 'inside-Ideas')).toBeUndefined()
    expect(viewType(ws, 'no-such-view')).toBeUndefined()
  })

  it('gives an added view its box\'s type, a flow Dynamic and a view of deployment nodes Deployment', () => {
    let ws = shop()
    ws = addView(ws, 'inside-OnlineShop', 'Runtime', true)
    ws = addFlow(ws, 'inside-OnlineShop', 'Place an order')
    ws = addView(ws, ROOT_VIEW_ID, 'Live', false)
    ws = addFlow(ws, 'inside-Ideas', 'Brainstorm')
    const [runtime, order, live, brainstorm] = ws.views.slice(-4).map((v) => v.id)
    expect(viewType(ws, runtime!)).toBe('Container')
    expect(viewType(ws, order!)).toBe('Dynamic')
    expect(viewType(ws, brainstorm!)).toBe('Dynamic')
    expect(viewType(ws, live!)).toBe('System Landscape')
    // Deployment nodes drawn as frames around the cards (J52), as the examples have them.
    const framed = { ...ws, views: ws.views.map((v) => (v.id === live ? { ...v, groups: [{ id: 'g1', name: 'AWS', type: 'Deployment Node: Amazon Web Services', members: [] }] } : v)) }
    expect(viewType(framed, live!)).toBe('Deployment')
    const team = { ...ws, views: ws.views.map((v) => (v.id === live ? { ...v, groups: [{ id: 'g1', name: 'Team', members: [] }] } : v)) }
    expect(viewType(team, live!)).toBe('System Landscape')
    ws = addObject(ws, live!, 'deploymentNode', 'Data centre')
    expect(viewType(ws, live!)).toBe('Deployment')
    ws = drillDown(ws, live!, 'Datacentre')!.workspace
    expect(viewType(ws, 'inside-Datacentre')).toBe('Deployment')
  })

  it('calls the view of one box on the Overview System Context (J95), whatever it shows, in a workspace in no notation too', () => {
    let ws = addContextView(plainShop(), 'OnlineShop')
    const context = ws.views.at(-1)!.id
    expect(viewType(ws, context)).toBe('System Context')
    ws = addObject(ws, context, 'deploymentNode', 'Data centre')
    expect(viewType(ws, context)).toBe('System Context')
  })

  it('is kept nowhere: the workspace saved is the same with or without it', () => {
    const ws = shop()
    expect(serializeWorkspace(ws)).not.toContain('Container')
    expect(viewType(parseWorkspace(serializeWorkspace(ws)), 'inside-OnlineShop')).toBe('Container')
  })
})

describe('effectiveNotation', () => {
  // The notation a view is drawn in, for the library "Add shape" opens on: its own, else the
  // nearest one up the boxes, as decides whether it is drawn in C4 (J93). Nothing is written.
  it('is none in no notation, the view\'s own, else the nearest up the boxes', () => {
    expect(plainShop().views.map((view) => effectiveNotation(plainShop(), view.id))).toEqual(plainShop().views.map(() => undefined))
    let ws = shop()
    expect(effectiveNotation(ws, ROOT_VIEW_ID)).toBe('c4')
    expect(effectiveNotation(ws, 'inside-OnlineShop')).toBe('c4')
    expect(effectiveNotation(ws, 'inside-Orders')).toBe('c4')
    expect(ws.views.find((view) => view.id === 'inside-OnlineShop')!.notation).toBeUndefined()
    ws = setViewNotation(ws, 'inside-WebApp', 'umlClass')
    expect(effectiveNotation(ws, 'inside-WebApp')).toBe('umlClass')
    expect(effectiveNotation(ws, 'inside-Orders')).toBe('umlClass')
    expect(effectiveNotation(ws, 'inside-OnlineShop')).toBe('c4')
    // An added view takes its box's.
    ws = addView(ws, 'inside-WebApp', 'Runtime', true)
    expect(effectiveNotation(ws, ws.views.at(-1)!.id)).toBe('umlClass')
    expect(effectiveNotation(ws, 'no-such-view')).toBeUndefined()
  })

  it('is C4 wherever the view is drawn in C4, and a view\'s own wins', () => {
    const views = plainShop().views.map((view) => view.id)
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom(...views), fc.option(fc.constantFrom(...VIEW_NOTATIONS), { nil: undefined }))), (picks) => {
        let ws = plainShop()
        for (const [view, notation] of picks) ws = setViewNotation(ws, view, notation)
        for (const view of ws.views) {
          if (view.notation !== undefined) expect(effectiveNotation(ws, view.id)).toBe(view.notation)
          if (viewType(ws, view.id) !== undefined) expect(effectiveNotation(ws, view.id)).toBe('c4')
        }
      }),
    )
  })
})

describe('diagramTitle', () => {
  it('says the type and the scope, an added view\'s name after a dash; without a type the view title', () => {
    let ws = shop()
    ws = addView(ws, 'inside-OnlineShop', 'Runtime', true)
    ws = addView(ws, ROOT_VIEW_ID, 'Live', false)
    const [runtime, live] = ws.views.slice(-2).map((v) => v.id)
    ws = addObject(ws, live!, 'deploymentNode', 'Data centre')
    ws = drillDown(ws, live!, 'Datacentre')!.workspace
    expect(diagramTitle(ws, ROOT_VIEW_ID)).toBe('System Landscape View: Overview')
    expect(diagramTitle(ws, 'inside-OnlineShop')).toBe('Container View: Online Shop')
    expect(diagramTitle(ws, runtime!)).toBe('Container View: Online Shop - Runtime')
    // A Component diagram names the system too, as the book does: "Internet Banking System - API Application".
    expect(diagramTitle(ws, 'inside-WebApp')).toBe('Component View: Online Shop - Web App')
    expect(titleParts(ws, 'inside-WebApp')).toEqual({ type: 'Component View', box: 'Online Shop - Web App', view: '' })
    expect(diagramTitle(ws, 'inside-Orders')).toBe('Code View: Orders')
    expect(diagramTitle(ws, live!)).toBe('Deployment View: Overview - Live')
    expect(diagramTitle(ws, 'inside-Datacentre')).toBe('Deployment View: Data centre')
    expect(diagramTitle(ws, 'inside-Ideas')).toBe('Ideas')
    // The short title stays as it was, for the tabs, the history and the breadcrumb.
    expect(viewTitle(ws, runtime!)).toBe('Online Shop: Runtime')
  })

  it('names the container alone when it stands in no box, and an added view of it after both', () => {
    let ws = shop()
    ws = addView(ws, 'inside-WebApp', 'Runtime', true)
    const runtime = ws.views.at(-1)!.id
    expect(diagramTitle(ws, runtime)).toBe('Component View: Online Shop - Web App - Runtime')
    expect(titleParts(ws, runtime)).toEqual({ type: 'Component View', box: 'Online Shop - Web App', view: ' - Runtime' })
    ws = addObject(ws, ROOT_VIEW_ID, 'container', 'Loose')
    ws = ensureViewInside(ws, 'Loose')
    expect(diagramTitle(ws, 'inside-Loose')).toBe('Component View: Loose')
  })

  it('titles a System Context view (J95) after its box alone, as the book does; its tab keeps its name', () => {
    const ws = addContextView(shop(), 'OnlineShop')
    const context = ws.views.at(-1)!.id
    expect(diagramTitle(ws, context)).toBe('System Context View: Online Shop')
    expect(titleParts(ws, context)).toEqual({ type: 'System Context View', box: 'Online Shop', view: '' })
    expect(diagramOfView(ws, context).title).toBe('System Context View: Online Shop')
    expect(viewTitle(ws, context)).toBe('Online Shop: System Context')
  })

  it('is the title the text formats write, a flow\'s sequence too', () => {
    let ws = shop()
    expect(diagramOfView(ws, 'inside-OnlineShop').title).toBe('Container View: Online Shop')
    ws = addFlow(ws, 'inside-OnlineShop', 'Place an order')
    const flow = ws.views.at(-1)!.id
    expect(flowSequence(ws, flow)!.title).toBe('Dynamic View: Online Shop - Place an order')
    expect(sequenceAsMermaid(flowSequence(ws, flow)!)).toContain('Dynamic View: Online Shop - Place an order')
  })
})

describe('a view drawn in C4', () => {
  it('is written as C4 writes it, as one in no notation: no frames, its C4 level, the notation kept for the way back', () => {
    let ws = addObject(shop(), 'inside-OnlineShop', 'container', 'API')
    ws = groupCards(ws, 'inside-OnlineShop', ['WebApp', 'API'], 'Backend')
    const diagram = diagramOfView(ws, 'inside-OnlineShop')
    expect(diagram.frames ?? []).toEqual([])
    expect(diagram.notation).toBe('c4')
    const text = d2Format.serialize(diagram)
    expect(text.split('\n')[0]).toBe('# C4 container diagram')
    expect(d2Format.parse(text).notation).toBe('c4')
  })
})

// A key's entry says what it means, for the whole workspace (J92).
describe('keyMeaningSet', () => {
  it('says what an entry means, takes it off with none, and is one change each', () => {
    const ws = shop()
    const meant = applyEvent(ws, { type: 'keyMeaningSet', entry: 'fill:blue', label: 'Card, blue', meaning: 'Changes in this release' })
    expect(meant.key).toEqual({ meanings: { 'fill:blue': 'Changes in this release' } })
    expect(describeEvent(ws, { type: 'keyMeaningSet', entry: 'fill:blue', label: 'Card, blue', meaning: 'Changes in this release' })).toBe(
      'Said "Card, blue" means "Changes in this release"',
    )
    expect(applyEvent(meant, { type: 'keyMeaningSet', entry: 'fill:blue', label: 'Card, blue', meaning: 'Changes in this release' })).toBe(meant)
    const off = applyEvent(meant, { type: 'keyMeaningSet', entry: 'fill:blue', label: 'Card, blue' })
    expect(off.key).toBeUndefined()
    expect(describeEvent(meant, { type: 'keyMeaningSet', entry: 'fill:blue', label: 'Card, blue' })).toBe('Took the meaning off "Card, blue"')
    // Blank is none.
    expect(applyEvent(ws, { type: 'keyMeaningSet', entry: 'fill:blue', label: 'Card, blue', meaning: '   ' })).toBe(ws)
  })

  it('is kept through every other change, over a save and a reload', () => {
    let ws = applyEvent(shop(), { type: 'keyMeaningSet', entry: 'line-colour:orange', label: 'Relationship, orange', meaning: 'Async via Kafka' })
    ws = applyEvent(ws, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Customer' })
    ws = applyEvent(ws, { type: 'hintsSwitched', ruleSet: 'c4', on: false })
    expect(ws.key?.meanings).toEqual({ 'line-colour:orange': 'Async via Kafka' })
    const reloaded = parseWorkspace(serializeWorkspace(ws))
    expect(reloaded.key?.meanings).toEqual({ 'line-colour:orange': 'Async via Kafka' })
  })

  it('refuses a saved key whose meanings are no texts', () => {
    const bad = { ...shop(), key: { meanings: { 'fill:blue': 3 } } } as unknown as Workspace
    expect(() => validateWorkspace(bad)).toThrow(/key/)
  })

  it('gives a workspace validateWorkspace accepts, whatever is meant', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ entry: fc.constantFrom('fill:blue', 'relationship', 'icon:postgresql'), meaning: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }) })),
        (said) => {
          const ws = said.reduce<Workspace>((at, { entry, meaning }) => applyEvent(at, { type: 'keyMeaningSet', entry, label: entry, ...(meaning !== undefined && { meaning }) }), shop())
          validateWorkspace(ws)
          expect(Object.values(ws.key?.meanings ?? {}).every((meaning) => meaning.trim() !== '')).toBe(true)
        },
      ),
    )
  })
})
