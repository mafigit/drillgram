import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  OPENS_AS,
  ROOT_VIEW_ID,
  UML_METACLASSES,
  addFragment,
  addObject,
  applyEvent,
  describeEvent,
  diagramOfView,
  drillDown,
  editFragment,
  elementHas,
  emptyWorkspace,
  inlineMessageLines,
  interactionProblem,
  interactionViewOf,
  notationInside,
  opensOntoInteraction,
  parseWorkspace,
  plantumlFormat,
  plantumlWrites,
  serializeWorkspace,
  specializes,
  tidyUmlElement,
  umlElementProblem,
  validateWorkspace,
  xmiFormat,
  viewOfInteraction,
  viewToOpen,
} from '../../index'
import { xmiProblems } from '../testing/xmiSchema'
import type { Diagram, DiagramElement, Interaction, Relationship, UmlConnection, Workspace, WorkspaceEvent } from '../../index'
import { OVERVIEW_CALLED } from '../testing/xmiDiagrams'
import { CAMEO_REF_XMI } from '../testing/xmiFlavours'
// Reading XMI is an entry of its own (J72): importing it puts the reader in place for `xmiFormat.parse`.
import '../../xmiReadEntry'

// A UML interaction overview (UML 14/15, J116): an activity whose nodes are interaction uses and
// inline interactions, each naming an interaction of the workspace by its id. Opening one opens a
// sequence diagram of that interaction: the one there is, or one made the first time.

const node = (id: string, name: string, metaclass: string, more: Partial<DiagramElement> = {}): DiagramElement => ({ id, kind: 'box', name, uml: { metaclass } as never, ...more })
const flow = (from: string, to: string, uml: Partial<UmlConnection> = {}): Relationship => ({ from, to, uml: { metaclass: 'ControlFlow', ...uml } })

describe('the nodes of an interaction overview (J116)', () => {
  it('are an interaction use and an inline interaction, beside the other metaclasses, each a specialization of an element', () => {
    expect(UML_METACLASSES).toEqual(expect.arrayContaining(['InteractionUse', 'Interaction']))
    expect(specializes('InteractionUse', 'InteractionFragment')).toBe(true)
    expect(specializes('Interaction', 'Behavior')).toBe(true)
  })

  it('name an interaction by its id, a part only they have', () => {
    expect(elementHas('InteractionUse', 'interaction')).toBe(true)
    expect(elementHas('Interaction', 'interaction')).toBe(true)
    expect(elementHas('Action', 'interaction')).toBe(false)
    expect(tidyUmlElement({ metaclass: 'InteractionUse', interaction: ' interaction-2 ' })).toEqual({ metaclass: 'InteractionUse', interaction: 'interaction-2' })
    expect(tidyUmlElement({ metaclass: 'Action', interaction: 'interaction-2' })).toEqual({ metaclass: 'Action' })
    expect(umlElementProblem({ metaclass: 'InteractionUse', interaction: 'interaction-2' })).toBeUndefined()
    expect(umlElementProblem({ metaclass: 'Action', interaction: 'interaction-2' })).toBe('only an interaction use or an interaction names an interaction')
    expect(umlElementProblem({ metaclass: 'InteractionUse', interaction: 'no id' })).toBe('it names an interaction by an invalid id: no id')
  })

  it('open as a sequence diagram (OPENS_AS)', () => {
    expect(OPENS_AS.InteractionUse).toBe('umlSequence')
    expect(notationInside({ metaclass: 'Interaction' })).toBe('umlSequence')
    expect(opensOntoInteraction({ metaclass: 'InteractionUse' })).toBe(true)
    expect(opensOntoInteraction({ metaclass: 'CallBehaviorAction' })).toBe(false)
    expect(opensOntoInteraction(undefined)).toBe(false)
  })
})

/** A sequence diagram "Refund" of the Overview, and an overview "Order process" beside it with two interaction uses. */
function overview(): { ws: Workspace; refund: string; refundView: string; process: string } {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'person', 'Customer')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Shop')
  ws = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Refund', lifelines: ['Customer', 'Shop'] })
  const refundView = ws.views.at(-1)!.id
  const refund = ws.views.at(-1)!.interaction!
  ws = applyEvent(ws, { type: 'messageAdded', view: refundView, kind: 'async', from: 'Shop', to: 'Customer', text: 'refund()' })
  ws = applyEvent(ws, { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Order process', copy: false })
  const process = ws.views.at(-1)!.id
  const events: WorkspaceEvent[] = [
    { type: 'viewNotationSet', view: process, notation: 'umlInteractionOverview' },
    { type: 'objectAdded', view: process, kind: 'box', name: 'Checkout', details: { uml: { metaclass: 'InteractionUse' } } },
    { type: 'objectAdded', view: process, kind: 'box', name: 'Refunding', details: { uml: { metaclass: 'InteractionUse', interaction: refund } } },
  ]
  for (const event of events) ws = applyEvent(ws, event)
  return { ws, refund, refundView, process }
}

const boxNamed = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!

describe('opening a node of an interaction overview (J116)', () => {
  it('opens the sequence diagram of the interaction it names, and makes none', () => {
    const { ws, refundView, process } = overview()
    const use = boxNamed(ws, 'Refunding').id
    expect(interactionViewOf(ws, use)).toBe(refundView)
    expect(drillDown(ws, process, use)).toEqual({ workspace: ws, viewId: refundView })
    expect(viewToOpen(ws, process, use)).toBe(refundView)
    expect(applyEvent(ws, { type: 'interactionOpened', view: process, object: use, name: 'Refunding' })).toBe(ws)
  })

  it('opens a view of the interaction drawn as a sequence diagram whatever its notation says, as the editor draws it (INTERACTION_NOTATIONS)', () => {
    const { ws, refundView, process } = overview()
    const use = boxNamed(ws, 'Refunding').id
    // A view of an interaction in a notation of no drawing of one is drawn as a sequence diagram (interactionNotation).
    for (const notation of [undefined, 'umlClass'] as const) {
      const renotated = applyEvent(ws, { type: 'viewNotationSet', view: refundView, ...(notation && { notation }) })
      expect(viewOfInteraction(renotated, boxNamed(ws, 'Refunding').uml!.interaction!, 'umlSequence')).toBe(refundView)
      expect(drillDown(renotated, process, use)).toEqual({ workspace: renotated, viewId: refundView })
      expect(applyEvent(renotated, { type: 'interactionOpened', view: process, object: use, name: 'Refunding' })).toBe(renotated)
    }
  })

  it('gives one that names no interaction a new one the first time, with its sequence diagram beside the overview, as one change', () => {
    const { ws, refund, process } = overview()
    const use = boxNamed(ws, 'Checkout').id
    expect(interactionViewOf(ws, use)).toBeUndefined()
    // Nothing to open until it has its interaction: not the view inside the box.
    expect(drillDown(ws, process, use)).toBeUndefined()
    expect(viewToOpen(ws, process, use)).toBeUndefined()
    const event: WorkspaceEvent = { type: 'interactionOpened', view: process, object: use, name: 'Checkout' }
    const opened = applyEvent(ws, event)
    const made = opened.views.at(-1)!
    expect(made).toMatchObject({ name: 'Checkout', notation: 'umlSequence' })
    expect(made.interaction).not.toBe(refund)
    expect(boxNamed(opened, 'Checkout').uml).toEqual({ metaclass: 'InteractionUse', interaction: made.interaction })
    expect(interactionViewOf(opened, use)).toBe(made.id)
    expect(drillDown(opened, process, use)?.viewId).toBe(made.id)
    expect(describeEvent(ws, event)).toBe('Opened "Checkout" into its sequence diagram')
    expect(() => validateWorkspace(opened)).not.toThrow()
    expect(parseWorkspace(serializeWorkspace(opened))).toEqual(opened)
    // The second time it opens that one.
    expect(applyEvent(opened, event)).toBe(opened)
  })

  it('draws an interaction no sequence diagram shows as one again, with its lifelines, beside a view that shows it', () => {
    const { ws: made, refund, refundView, process } = overview()
    const links = applyEvent(made, { type: 'viewAdded', view: refundView, name: 'Refund links', copy: false, interaction: refund })
    const ws = applyEvent(links, { type: 'viewRemoved', view: refundView })
    const use = boxNamed(ws, 'Refunding').id
    expect(interactionViewOf(ws, use)).toBeUndefined()
    const opened = applyEvent(ws, { type: 'interactionOpened', view: process, object: use, name: 'Refunding' })
    const view = opened.views.at(-1)!
    expect(view).toMatchObject({ name: 'Refunding', notation: 'umlSequence', interaction: refund })
    expect(Object.keys(view.positions).sort()).toEqual(['Customer', 'Shop'])
    expect(boxNamed(opened, 'Refunding').uml).toEqual({ metaclass: 'InteractionUse', interaction: refund })
    expect(() => validateWorkspace(opened)).not.toThrow()
  })

  it('opens the interaction a ref fragment names, as a node does', () => {
    const { ws: made, refund, refundView } = overview()
    const ws = applyEvent(made, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Checkout', lifelines: ['Customer'] })
    const checkout = ws.views.at(-1)!.id
    const withRef = applyEvent(ws, { type: 'fragmentAdded', view: checkout, operator: 'ref', operands: [], text: 'Refund', interaction: refund })
    const ref = withRef.interactions![withRef.views.at(-1)!.interaction!]!.fragments[0]!
    expect(ref).toMatchObject({ operator: 'ref', text: 'Refund', interaction: refund })
    expect(viewOfInteraction(withRef, refund, 'umlSequence')).toBe(refundView)
    // One whose sequence diagram is gone gets one again, beside the view it is opened from.
    const gone = applyEvent(withRef, { type: 'viewRemoved', view: refundView })
    const opened = applyEvent(gone, { type: 'interactionOpened', view: checkout, interaction: refund, name: 'Refund' })
    expect(opened.views.at(-1)).toMatchObject({ name: 'Refund', notation: 'umlSequence', interaction: refund })
    // An interaction that is not there opens nothing.
    expect(applyEvent(gone, { type: 'interactionOpened', view: checkout, interaction: 'nothing', name: 'Nothing' })).toBe(gone)
  })

  it('stays loadable after any openings, deletions and namings', () => {
    const { ws, process } = overview()
    const uses = ['Checkout', 'Refunding'].map((name) => boxNamed(ws, name).id)
    const event = fc.oneof(
      fc.record({ type: fc.constant('interactionOpened' as const), view: fc.constant(process), object: fc.constantFrom(...uses), name: fc.constantFrom('A', 'B') }),
      fc.record({ type: fc.constant('viewRemoved' as const), view: fc.constantFrom('view-1', 'view-3', 'view-4') }),
      fc.record({ type: fc.constant('objectsRemoved' as const), objects: fc.constantFrom(uses.slice(0, 1), uses.slice(1)) }),
    )
    fc.assert(
      fc.property(fc.array(event, { maxLength: 8 }), (events) => {
        let now = ws
        for (const each of events) now = applyEvent(now, each as WorkspaceEvent)
        validateWorkspace(now)
        // Opening twice is opening once.
        for (const use of uses.filter((id) => now.model.objects.some((o) => o.id === id))) {
          const once = applyEvent(now, { type: 'interactionOpened', view: process, object: use, name: 'X' })
          expect(applyEvent(once, { type: 'interactionOpened', view: process, object: use, name: 'X' })).toBe(once)
        }
      }),
    )
  })
})

describe('a ref fragment that names its interaction (J116)', () => {
  const two = (): Interaction => ({ lifelines: [{ object: 'A' }, { object: 'B' }], fragments: [] })

  it('keeps the interaction a ref refers to by its id, and changes or takes it away', () => {
    const ref = addFragment(two(), 'ref', [], { text: 'Refund', interaction: 'interaction-2' })
    expect(ref.fragments[0]).toEqual({ id: 'f1', operator: 'ref', operands: [], text: 'Refund', interaction: 'interaction-2' })
    expect(interactionProblem(ref, new Set(['A', 'B']))).toBeUndefined()
    expect(editFragment(ref, 'f1', { interaction: 'interaction-3' }).fragments[0]).toMatchObject({ interaction: 'interaction-3' })
    expect(editFragment(ref, 'f1', { interaction: '' }).fragments[0]).not.toHaveProperty('interaction')
  })

  it('names one on a ref only', () => {
    const alt = addFragment({ ...two(), fragments: [{ id: 'm1', kind: 'async', from: 'A', to: 'B', text: 'a' }] }, 'alt', [{ messages: ['m1'] }], { interaction: 'interaction-2' })
    expect(alt.fragments[0]).not.toHaveProperty('interaction')
    const wrong = { ...two(), fragments: [{ id: 'f1', operator: 'alt', operands: [{ fragments: [] }], interaction: 'interaction-2' }] }
    expect(interactionProblem(wrong, new Set(['A', 'B']))).toBe('has a fragment that names an interaction and is no ref: f1')
  })
})

describe('an interaction overview in PlantUML (J116)', () => {
  /** J116's overview: two interaction uses behind a decision, met again at a merge. */
  const ORDER: Diagram = {
    level: 'context',
    title: 'Order process',
    notation: 'umlInteractionOverview',
    elements: [
      node('Start', 'Start', 'InitialNode'),
      node('Paid', 'Paid?', 'DecisionNode'),
      node('Checkout', 'Checkout', 'InteractionUse'),
      node('Refund', 'Refund', 'Interaction'),
      node('Settled', 'Settled', 'MergeNode'),
      node('Done', 'Done', 'ActivityFinalNode'),
    ],
    relationships: [
      flow('Start', 'Paid'),
      flow('Paid', 'Checkout', { guard: 'paid' }),
      flow('Paid', 'Refund', { guard: 'else' }),
      flow('Checkout', 'Settled'),
      flow('Refund', 'Settled'),
      flow('Settled', 'Done'),
    ],
  }

  it('is written for a view drawn as an interaction overview', () => {
    expect(plantumlWrites('umlInteractionOverview')).toBe(true)
  })

  it('writes an activity whose steps say ref and sd before the interaction', () => {
    expect(plantumlFormat.serialize(ORDER)).toBe(`@startuml
title Order process
start
if (Paid?) then ([paid])
  :ref Checkout;
else ([else])
  :sd Refund;
endif
stop
@enduml
`)
  })

  it('writes an inline interaction\'s messages in its step, a line each under its name (#42)', () => {
    const inline: Diagram = { ...ORDER, inlineMessages: { Refund: ['Shop → Customer: refund()', 'Customer → Shop: thanks; bye'] } }
    expect(plantumlFormat.serialize(inline)).toContain('  :sd Refund\\nShop → Customer: refund()\\nCustomer → Shop: thanks, bye;\n')
    // An interaction use is drawn elsewhere: its messages are not in its step.
    expect(plantumlFormat.serialize({ ...ORDER, inlineMessages: { Checkout: ['A → B: x'] } })).toContain('  :ref Checkout;\n')
  })

  it('gives the writers each inline interaction\'s messages, by the id of its node, as its frame shows them (#42)', () => {
    const { ws, refund, process } = overview()
    const inline = applyEvent(ws, { type: 'objectAdded', view: process, kind: 'box', name: 'Refund inline', details: { uml: { metaclass: 'Interaction', interaction: refund } } })
    const node = boxNamed(inline, 'Refund inline').id
    const diagram = diagramOfView(inline, process)
    expect(diagram.inlineMessages).toEqual({ [node]: ['Shop → Customer: refund()'] })
    const nameOf = (id: string) => inline.model.objects.find((o) => o.id === id)!.name
    expect(inlineMessageLines(inline.interactions![refund], nameOf)).toEqual(['Shop → Customer: refund()'])
    expect(inlineMessageLines(undefined, nameOf)).toEqual([])
    // An overview without one gives none.
    expect(diagramOfView(ws, process)).not.toHaveProperty('inlineMessages')
  })
})

describe('an interaction overview in XMI (J116)', () => {
  it('keeps the interaction a node names in Drillgram\'s extension, until a slice maps it', () => {
    const diagram: Diagram = { level: 'context', elements: [{ id: 'Checkout', kind: 'box', name: 'Checkout', uml: { metaclass: 'InteractionUse', interaction: 'interaction-2' } }], relationships: [] }
    const xmi = xmiFormat.serialize(diagram)
    expect(xmiProblems(xmi)).toEqual([])
    expect(xmi).toMatch(/<drillgram [^>]*metaclass="InteractionUse"[^>]*interaction="interaction-2"/)
  })
})

describe('the interactions an overview names, written and brought in whole (#42)', () => {
  it('gives the writers each interaction a node or a ref names, whole, by its id: its name, the boxes of its lifelines, what happens in it', () => {
    const { ws, refund, process } = overview()
    const diagram = diagramOfView(ws, process)
    const shop = boxNamed(ws, 'Shop').id
    const customer = boxNamed(ws, 'Customer').id
    expect(diagram.referred).toEqual({
      [refund]: {
        name: 'Refund',
        boxes: [
          { id: customer, kind: 'person', name: 'Customer' },
          { id: shop, kind: 'softwareSystem', name: 'Shop' },
        ],
        interaction: { lifelines: [{ object: customer }, { object: shop }], fragments: [{ id: 'm1', kind: 'async', from: shop, to: customer, text: 'refund()' }] },
      },
    })
    // A ref names one the same way, and what that one refers to comes along: Checkout's ref names Refund.
    const opened = applyEvent(ws, { type: 'interactionOpened', view: process, object: boxNamed(ws, 'Checkout').id, name: 'Checkout' })
    const checkout = opened.views.at(-1)!
    const withRef = applyEvent(
      applyEvent(opened, { type: 'objectPlaced', view: checkout.id, object: shop }),
      { type: 'fragmentAdded', view: checkout.id, operator: 'ref', operands: [], text: 'Refund', interaction: refund },
    )
    expect(Object.keys(diagramOfView(withRef, checkout.id).referred ?? {})).toEqual([refund])
    // One that names no interaction, or an empty one, gives none.
    expect(diagramOfView(opened, process).referred).toEqual(diagramOfView(ws, process).referred)
  })

  it('brings in an overview read from a file with each interaction it names as a sequence diagram beside it, its nodes naming them', () => {
    let ws = applyEvent(emptyWorkspace(), { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Process', copy: false })
    const process = ws.views.at(-1)!.id
    ws = applyEvent(ws, { type: 'diagramImported', view: process, diagram: OVERVIEW_CALLED })
    const view = ws.views.find((v) => v.id === process)!
    expect(view.notation).toBe('umlInteractionOverview')
    const made = ws.views.filter((v) => v.interaction !== undefined)
    expect(made.map((v) => [v.name, v.notation])).toEqual([
      ['Checkout', 'umlSequence'],
      ['Refund', 'umlSequence'],
    ])
    const [checkout, refund] = made.map((v) => v.interaction!)
    expect(boxNamed(ws, 'Checkout').uml).toEqual({ metaclass: 'InteractionUse', interaction: checkout })
    expect(boxNamed(ws, 'Refund').uml).toEqual({ metaclass: 'Interaction', interaction: refund })
    // Each whole: its lifelines boxes of their names, its messages, its ref naming the other one, a timing diagram's parts.
    const nameOf = (id: string) => ws.model.objects.find((o) => o.id === id)!.name
    expect(inlineMessageLines(ws.interactions![checkout], nameOf)).toEqual(['Cart → Payments: pay()', 'Payments → Cart: paid'])
    expect(ws.interactions![checkout]!.fragments.at(-1)).toMatchObject({ operator: 'ref', text: 'Refund', interaction: refund })
    expect(ws.interactions![refund]).toMatchObject({ stateChanges: [{ state: 'Waiting' }], timeConstraints: [{ text: '{0..2}' }] })
    expect(drillDown(ws, process, boxNamed(ws, 'Checkout').id)?.viewId).toBe(made[0]!.id)
    expect(describeEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: OVERVIEW_CALLED })).toBe('Imported 4 objects and 2 sequence diagrams')
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
    // Written again, the overview names them whole.
    expect(Object.values(diagramOfView(ws, process).referred ?? {}).map((one) => one.name)).toEqual(['Checkout', 'Refund'])
  })

  it('round-trips an overview through XMI into another workspace: the same nodes, flows and sequence diagrams', () => {
    const { ws, process } = overview()
    const text = xmiFormat.serialize(diagramOfView(ws, process))
    let other = applyEvent(emptyWorkspace(), { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Copy', copy: false })
    const copy = other.views.at(-1)!.id
    other = applyEvent(other, { type: 'diagramImported', view: copy, diagram: xmiFormat.parse(text) })
    expect(boxNamed(other, 'Refunding').uml?.metaclass).toBe('InteractionUse')
    const refunding = other.views.find((v) => v.interaction === boxNamed(other, 'Refunding').uml?.interaction)!
    expect(refunding).toMatchObject({ name: 'Refund', notation: 'umlSequence' })
    expect(other.interactions![refunding.interaction!]!.fragments).toMatchObject([{ kind: 'async', text: 'refund()' }])
    expect(() => validateWorkspace(other)).not.toThrow()
  })

  it("brings in another tool's sequence diagram whose ref refers to an interaction of the file: each a sequence diagram, the ref naming the other (#43)", () => {
    const diagram = xmiFormat.parse(CAMEO_REF_XMI)
    const ws = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram })
    const made = ws.views.filter((v) => v.interaction !== undefined)
    // The file's own first, then the one its ref names.
    expect(made.map((v) => [v.name, v.notation])).toEqual([
      ['Checkout', 'umlSequence'],
      ['Pay', 'umlSequence'],
    ])
    const [checkout, pay] = made.map((v) => v.interaction!)
    expect(ws.interactions![checkout]!.fragments.find((one) => 'operator' in one)).toMatchObject({ operator: 'ref', text: 'Pay', interaction: pay })
    const nameOf = (id: string) => ws.model.objects.find((o) => o.id === id)!.name
    expect(inlineMessageLines(ws.interactions![pay], nameOf)).toEqual(['Cart → Bank: charge()', 'Bank → Cart: charged'])
    // The ref opens the one it names.
    expect(viewOfInteraction(ws, pay, 'umlSequence')).toBe(made[1]!.id)
    expect(() => validateWorkspace(ws)).not.toThrow()

    // Into a sequence diagram that is open: into it, and the one its ref names beside it.
    let open = applyEvent(emptyWorkspace(), { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Mine', lifelines: [] })
    const mine = open.views.at(-1)!
    open = applyEvent(open, { type: 'diagramImported', view: mine.id, diagram })
    const views = open.views.filter((v) => v.interaction !== undefined)
    expect(views.map((v) => v.name)).toEqual(['Mine', 'Pay'])
    const ref = open.interactions![mine.interaction!]!.fragments.find((one) => 'operator' in one)
    expect(ref).toMatchObject({ operator: 'ref', interaction: views[1]!.interaction })
    expect(() => validateWorkspace(open)).not.toThrow()
  })
})
