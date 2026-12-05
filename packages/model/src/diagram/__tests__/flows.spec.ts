import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { applyEvent, describeEvent, eventView } from '../events'
import type { WorkspaceEvent } from '../events'
import { record, startHistory } from '../history'
import { DiagramFormatError } from '../model'
import { flowSequence, sequenceAsD2, sequenceAsMermaid } from '../sequence'
import type { FlowSequence } from '../sequence'
import {
  ROOT_VIEW_ID,
  addFlow,
  addFlowStep,
  addObject,
  addView,
  connect,
  connectable,
  diagramOfView,
  editFlowStep,
  emptyWorkspace,
  flowAtHand,
  flowLines,
  flowSteppable,
  liftedConnections,
  moveFlowStep,
  openView,
  parseWorkspace,
  placeObject,
  removeCards,
  removeConnections,
  removeFlowStep,
  removeObjects,
  serializeWorkspace,
  setConnectionLabel,
  setFlowStyle,
  syncView,
  validateWorkspace,
  viewTitle,
  viewsOf,
} from '../workspace'
import type { View, Workspace } from '../workspace'

// A flow is C4's dynamic diagram (c4model.com/diagrams/dynamic): how elements of the static model
// work together at run time for one feature or use case, as numbered steps. It is a view of its
// own (J13): each step goes along a connection of the model, in its direction or back (a reply),
// with a text of its own. The connection's label stays as it is, so nothing of a flow shows on
// the other views.

const viewOf = (ws: Workspace, id: string): View => ws.views.find((v) => v.id === id)!
const stepsOf = (ws: Workspace, id: string) => viewOf(ws, id).flow?.steps ?? []
const cards = (ws: Workspace, id: string) => Object.keys(viewOf(ws, id).positions)

/**
 * The online shop: "Customer" places orders in "Online Shop" (c1); inside the shop the customer
 * uses "Web App" (c2, HTTPS), which calls "API" (c3, JSON/HTTPS).
 */
function shop(): Workspace {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'person', 'Customer')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'OnlineShop', 'Places orders in')
  ws = openView(ws, 'inside-OnlineShop')
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'Web App')
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'API')
  ws = connect(ws, 'inside-OnlineShop', 'Customer', 'WebApp', 'Uses')
  ws = setConnectionLabel(ws, 'c2', 'Uses', 'HTTPS')
  ws = connect(ws, 'inside-OnlineShop', 'WebApp', 'API', 'Calls')
  return setConnectionLabel(ws, 'c3', 'Calls', 'JSON/HTTPS')
}

/** A flow "Place an order" of the Overview (`view-1`) with no steps yet. */
const overviewFlow = () => addFlow(shop(), ROOT_VIEW_ID, 'Place an order')
/** A flow "Checkout" inside the shop (`view-1`) with no steps yet. */
const shopFlow = () => addFlow(shop(), 'inside-OnlineShop', 'Checkout')

describe('addFlow', () => {
  it('adds a named view of the same box that is a flow, with no cards and no steps', () => {
    const ws = overviewFlow()
    const flow = viewOf(ws, 'view-1')
    expect(flow).toEqual({ id: 'view-1', name: 'Place an order', positions: {}, connections: [], flow: { steps: [] } })
    expect(viewTitle(ws, 'view-1')).toBe('Overview: Place an order')
    expect(viewOf(shopFlow(), 'view-1')).toMatchObject({ scope: 'OnlineShop', name: 'Checkout', flow: { steps: [] } })
    expect(viewTitle(shopFlow(), 'view-1')).toBe('Online Shop: Checkout')
    validateWorkspace(ws)
  })

  it('is told apart from other views among the views of its box', () => {
    const ws = addView(overviewFlow(), ROOT_VIEW_ID, 'Deployment', false)
    expect(viewsOf(ws, ROOT_VIEW_ID)).toEqual([
      { id: ROOT_VIEW_ID, name: 'Structure' },
      { id: 'view-1', name: 'Place an order', flow: true },
      { id: 'view-2', name: 'Deployment' },
    ])
  })

  it('is refused without a name or a view to be made from', () => {
    const ws = shop()
    expect(addFlow(ws, ROOT_VIEW_ID, '  ')).toBe(ws)
    expect(addFlow(ws, 'nope', 'Flow')).toBe(ws)
  })
})

describe('addFlowStep', () => {
  it('goes along a connection and puts both its ends on the flow, in its direction', () => {
    const ws = addFlowStep(overviewFlow(), 'view-1', 'c1', ' Submits the cart ', { technology: ' HTTPS ' })
    expect(stepsOf(ws, 'view-1')).toEqual([{ id: 's1', connection: 'c1', text: 'Submits the cart', technology: 'HTTPS' }])
    expect(cards(ws, 'view-1')).toEqual(['Customer', 'OnlineShop'])
    validateWorkspace(ws)
  })

  it('goes against it as a reply, and puts what it starts from first', () => {
    const ws = addFlowStep(overviewFlow(), 'view-1', 'c1', 'Confirms the order', { reverse: true })
    expect(stepsOf(ws, 'view-1')).toEqual([{ id: 's1', connection: 'c1', text: 'Confirms the order', reverse: true }])
    expect(cards(ws, 'view-1')).toEqual(['OnlineShop', 'Customer'])
  })

  it('goes at the end, or at a place in the order; a card already there stays where it is', () => {
    let ws = addFlowStep(overviewFlow(), 'view-1', 'c1', 'Submits the cart')
    const before = viewOf(ws, 'view-1').positions
    ws = addFlowStep(ws, 'view-1', 'c1', 'Confirms the order', { reverse: true })
    ws = addFlowStep(ws, 'view-1', 'c1', 'Opens the shop', {}, 0)
    ws = addFlowStep(ws, 'view-1', 'c1', 'Leaves', {}, 99)
    expect(stepsOf(ws, 'view-1').map((s) => [s.id, s.text])).toEqual([
      ['s3', 'Opens the shop'],
      ['s1', 'Submits the cart'],
      ['s2', 'Confirms the order'],
      ['s4', 'Leaves'],
    ])
    expect(viewOf(ws, 'view-1').positions).toEqual(before)
  })

  it('puts parts of boxes on the flow as themselves, at any depth', () => {
    let ws = addFlowStep(overviewFlow(), 'view-1', 'c2', 'Opens the shop')
    ws = addFlowStep(ws, 'view-1', 'c3', 'Asks for the cart')
    expect(cards(ws, 'view-1')).toEqual(['Customer', 'WebApp', 'API'])
    validateWorkspace(ws)
  })

  it('is refused for what is no flow, a connection that is not there, a text that says nothing, and an end the view cannot show', () => {
    const ws = shopFlow()
    expect(addFlowStep(shop(), ROOT_VIEW_ID, 'c1', 'Submits')).toEqual(shop())
    expect(addFlowStep(ws, 'view-1', 'c9', 'Submits')).toBe(ws)
    expect(addFlowStep(ws, 'view-1', 'c2', '   ')).toBe(ws)
    expect(addFlowStep(ws, 'nope', 'c2', 'Submits')).toBe(ws)
    // Inside the shop the shop itself is the frame, not a card: c1 ends at it.
    expect(addFlowStep(ws, 'view-1', 'c1', 'Submits')).toBe(ws)
    expect(flowSteppable(ws, 'view-1').map((c) => c.id)).toEqual(['c2', 'c3'])
    expect(flowSteppable(overviewFlow(), 'view-1').map((c) => c.id)).toEqual(['c1', 'c2', 'c3'])
    expect(flowSteppable(shop(), ROOT_VIEW_ID)).toEqual([])
  })
})

describe('flowAtHand', () => {
  it('offers the connections drawn on the diagrams of the box, not every one of the model', () => {
    expect(flowAtHand(overviewFlow(), 'view-1').map((c) => c.id)).toEqual(['c1'])
    expect(flowAtHand(shopFlow(), 'view-1').map((c) => c.id)).toEqual(['c2', 'c3'])
    expect(flowAtHand(shop(), ROOT_VIEW_ID)).toEqual([])
  })

  it('counts another view of the box, and a connection whose ends both stand on the flow', () => {
    let ws = addView(shop(), ROOT_VIEW_ID, 'Shop only', false)
    ws = placeObject(ws, 'view-1', 'WebApp')
    ws = placeObject(ws, 'view-1', 'API')
    ws = syncView(openView(ws, 'view-1'), 'view-1')
    ws = addFlow(ws, ROOT_VIEW_ID, 'Place an order')
    expect(flowAtHand(ws, 'view-2').map((c) => c.id)).toEqual(['c1', 'c3'])

    const told = addFlowStep(overviewFlow(), 'view-1', 'c2', 'Opens the shop')
    expect(flowAtHand(told, 'view-1').map((c) => c.id)).toEqual(['c1', 'c2'])
  })
})

describe('a flow view', () => {
  const told = () => {
    let ws = addFlowStep(overviewFlow(), 'view-1', 'c1', 'Submits the cart', { technology: 'HTTPS' })
    ws = addFlowStep(ws, 'view-1', 'c1', 'Confirms the order', { reverse: true })
    return addFlowStep(ws, 'view-1', 'c1', 'Pays')
  }

  it('shows no connection of the model, and none one level up: only its steps', () => {
    let ws = told()
    ws = placeObject(ws, 'view-1', 'WebApp')
    ws = syncView(openView(ws, 'view-1'), 'view-1')
    expect(viewOf(ws, 'view-1').connections).toEqual([])
    expect(liftedConnections(ws, 'view-1')).toEqual([])
    // Connecting is done on the diagrams of the model.
    expect(connectable(ws, 'view-1', 'Customer', 'OnlineShop')).toBe(false)
    expect(connect(ws, 'view-1', 'Customer', 'WebApp', 'Uses')).toBe(ws)
  })

  it('draws one line per pair of cards and way round, saying its steps by their numbers', () => {
    const lines = flowLines(told(), 'view-1')
    expect(lines.map(({ from, to, label }) => ({ from, to, label }))).toEqual([
      { from: 'Customer', to: 'OnlineShop', label: '1. Submits the cart [HTTPS] / 3. Pays' },
      { from: 'OnlineShop', to: 'Customer', label: '2. Confirms the order' },
    ])
    expect(lines[0]!.steps.map((s) => [s.number, s.step.id])).toEqual([[1, 's1'], [3, 's3']])
    expect(flowLines(shop(), ROOT_VIEW_ID)).toEqual([])
  })

  it('never changes the connection: its label stays, and the other views do not say the step', () => {
    const ws = told()
    expect(ws.model).toEqual(shop().model)
    expect(diagramOfView(ws, ROOT_VIEW_ID).relationships).toEqual(diagramOfView(shop(), ROOT_VIEW_ID).relationships)
    expect(JSON.stringify(diagramOfView(openView(ws, 'inside-OnlineShop'), 'inside-OnlineShop'))).not.toContain('Submits')
  })

  it('is written as the canvas draws it: its cards and its numbered lines', () => {
    expect(diagramOfView(told(), 'view-1')).toEqual({
      level: 'context',
      title: 'Overview: Place an order',
      elements: [
        { id: 'Customer', kind: 'person', name: 'Customer' },
        { id: 'OnlineShop', kind: 'softwareSystem', name: 'Online Shop' },
      ],
      relationships: [
        { from: 'Customer', to: 'OnlineShop', label: '1. Submits the cart [HTTPS] / 3. Pays' },
        { from: 'OnlineShop', to: 'Customer', label: '2. Confirms the order' },
      ],
    })
  })
})

describe('changing a step', () => {
  const two = () => addFlowStep(addFlowStep(overviewFlow(), 'view-1', 'c1', 'Submits the cart', { technology: 'HTTPS' }), 'view-1', 'c2', 'Opens the shop')

  it('gives it another text, technology and way round; what is not said stays', () => {
    let ws = editFlowStep(two(), 'view-1', 's1', ' Sends the cart ', {})
    expect(stepsOf(ws, 'view-1')[0]).toEqual({ id: 's1', connection: 'c1', text: 'Sends the cart', technology: 'HTTPS' })
    ws = editFlowStep(ws, 'view-1', 's1', 'Sends the cart', { technology: '', reverse: true })
    expect(stepsOf(ws, 'view-1')[0]).toEqual({ id: 's1', connection: 'c1', text: 'Sends the cart', reverse: true })
    ws = editFlowStep(ws, 'view-1', 's1', 'Sends the cart', { reverse: false, technology: 'gRPC' })
    expect(stepsOf(ws, 'view-1')[0]).toEqual({ id: 's1', connection: 'c1', text: 'Sends the cart', technology: 'gRPC' })
  })

  it('changes nothing when it says the same, a text says nothing, or the step is not there', () => {
    const ws = two()
    expect(editFlowStep(ws, 'view-1', 's1', 'Submits the cart', { technology: 'HTTPS', reverse: false })).toBe(ws)
    expect(editFlowStep(ws, 'view-1', 's1', ' ', {})).toBe(ws)
    expect(editFlowStep(ws, 'view-1', 's9', 'X', {})).toBe(ws)
  })

  it('moves it to another place in the order', () => {
    const ws = two()
    expect(stepsOf(moveFlowStep(ws, 'view-1', 's2', 0), 'view-1').map((s) => s.id)).toEqual(['s2', 's1'])
    expect(stepsOf(moveFlowStep(ws, 'view-1', 's1', 7), 'view-1').map((s) => s.id)).toEqual(['s2', 's1'])
    expect(moveFlowStep(ws, 'view-1', 's1', 0)).toBe(ws)
    expect(moveFlowStep(ws, 'view-1', 's9', 0)).toBe(ws)
  })

  it('deletes it, and takes off the card that no other step goes through: what it alone brought', () => {
    expect(cards(two(), 'view-1')).toEqual(['Customer', 'OnlineShop', 'WebApp'])
    const ws = removeFlowStep(two(), 'view-1', 's1')
    expect(stepsOf(ws, 'view-1').map((s) => s.id)).toEqual(['s2'])
    // "Customer" stays: step 2 starts there. "Online Shop" was step 1's alone.
    expect(cards(ws, 'view-1')).toEqual(['Customer', 'WebApp'])
    expect(removeFlowStep(ws, 'view-1', 's1')).toBe(ws)
    expect(cards(removeFlowStep(ws, 'view-1', 's2'), 'view-1')).toEqual([])
    validateWorkspace(ws)
  })

  it('leaves a card that was no end of the step where it is, and the box in the model', () => {
    const placed = placeObject(two(), 'view-1', 'API')
    const ws = removeFlowStep(placed, 'view-1', 's2')
    expect(cards(ws, 'view-1')).toEqual(['Customer', 'OnlineShop', 'API'])
    expect(ws.model).toEqual(placed.model)
  })

  it('keeps both ends of a step when another step goes along the same connection back', () => {
    const replied = addFlowStep(overviewFlow(), 'view-1', 'c1', 'Submits the cart')
    const ws = addFlowStep(replied, 'view-1', 'c1', 'Confirms the order', { reverse: true })
    expect(cards(removeFlowStep(ws, 'view-1', 's2'), 'view-1')).toEqual(['Customer', 'OnlineShop'])
  })
})

describe('what a step goes along goes', () => {
  const told = () => {
    let ws = addFlowStep(overviewFlow(), 'view-1', 'c1', 'Submits the cart')
    ws = addFlowStep(ws, 'view-1', 'c2', 'Opens the shop')
    return addFlowStep(ws, 'view-1', 'c3', 'Asks for the cart')
  }

  it('a deleted connection takes its steps along', () => {
    const ws = removeConnections(told(), ['c2'])
    expect(stepsOf(ws, 'view-1').map((s) => s.id)).toEqual(['s1', 's3'])
    validateWorkspace(ws)
  })

  it('a deleted object takes the steps of its connections along', () => {
    const ws = removeObjects(told(), ['API'])
    expect(stepsOf(ws, 'view-1').map((s) => s.id)).toEqual(['s1', 's2'])
    validateWorkspace(ws)
  })

  it('a card taken off the flow takes the steps that end at it along', () => {
    const ws = removeCards(told(), 'view-1', ['WebApp'])
    expect(stepsOf(ws, 'view-1').map((s) => s.id)).toEqual(['s1'])
    expect(ws.model.objects.map((o) => o.id)).toContain('WebApp')
    validateWorkspace(ws)
  })
})

describe('flow events', () => {
  const apply = (events: WorkspaceEvent[], ws = shop()) => events.reduce(applyEvent, ws)
  const made: WorkspaceEvent = { type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Place an order' }
  const submits: WorkspaceEvent = { type: 'flowStepAdded', view: 'view-1', connection: 'c1', text: 'Submits the cart', technology: 'HTTPS' }
  const confirms: WorkspaceEvent = { type: 'flowStepAdded', view: 'view-1', connection: 'c1', text: 'Confirms the order', reverse: true }

  it('give what the editing functions give', () => {
    const ws = apply([made, submits, confirms])
    let expected = addFlow(shop(), ROOT_VIEW_ID, 'Place an order')
    expected = addFlowStep(expected, 'view-1', 'c1', 'Submits the cart', { technology: 'HTTPS' })
    expected = addFlowStep(expected, 'view-1', 'c1', 'Confirms the order', { reverse: true })
    expect(ws).toEqual(expected)
    expect(apply([{ type: 'flowStepEdited', view: 'view-1', step: 's2', text: 'Confirms', technology: 'SMTP' }], ws)).toEqual(
      editFlowStep(ws, 'view-1', 's2', 'Confirms', { technology: 'SMTP' }),
    )
    expect(apply([{ type: 'flowStepMoved', view: 'view-1', step: 's2', position: 0 }], ws)).toEqual(moveFlowStep(ws, 'view-1', 's2', 0))
    expect(apply([{ type: 'flowStepRemoved', view: 'view-1', step: 's1' }], ws)).toEqual(removeFlowStep(ws, 'view-1', 's1'))
    expect(apply([{ ...submits, view: 'view-1', position: 0 }], ws)).toEqual(addFlowStep(ws, 'view-1', 'c1', 'Submits the cart', { technology: 'HTTPS' }, 0))
  })

  it('name the flow they were made on, so the history goes there', () => {
    expect(eventView(submits)).toBe('view-1')
    expect(eventView({ type: 'flowStepRemoved', view: 'view-1', step: 's1' })).toBe('view-1')
  })

  it('say what changed, in words', () => {
    const ws = apply([made, submits, confirms])
    expect(describeEvent(shop(), made)).toBe('Added the flow "Place an order"')
    expect(describeEvent(apply([made]), submits)).toBe('Added step 1 "Submits the cart" to the flow "Place an order"')
    expect(describeEvent(ws, { ...submits, position: 0 })).toBe('Added step 1 "Submits the cart" to the flow "Place an order"')
    expect(describeEvent(ws, { type: 'flowStepEdited', view: 'view-1', step: 's2', text: 'Confirms' })).toBe(
      'Changed step 2 of the flow "Place an order"',
    )
    expect(describeEvent(ws, { type: 'flowStepMoved', view: 'view-1', step: 's2', position: 0 })).toBe(
      'Moved step 2 of the flow "Place an order" to 1',
    )
    expect(describeEvent(ws, { type: 'flowStepRemoved', view: 'view-1', step: 's2' })).toBe(
      'Deleted step 2 "Confirms the order" of the flow "Place an order"',
    )
    // A card that goes with it is named too: one, or both ends of a step that was alone.
    const opened = apply([{ type: 'flowStepAdded', view: 'view-1', connection: 'c2', text: 'Opens the shop' }], ws)
    expect(describeEvent(opened, { type: 'flowStepRemoved', view: 'view-1', step: 's3' })).toBe(
      'Deleted step 3 "Opens the shop" of the flow "Place an order", and its card "Web App"',
    )
    const alone = apply([made, submits])
    expect(describeEvent(alone, { type: 'flowStepRemoved', view: 'view-1', step: 's1' })).toBe(
      'Deleted step 1 "Submits the cart" of the flow "Place an order", and its cards "Customer" and "Online Shop"',
    )
    expect(describeEvent(ws, { type: 'viewRenamed', view: 'view-1', name: 'Order' })).toBe('Renamed the flow "Place an order" to "Order"')
    expect(describeEvent(ws, { type: 'viewRemoved', view: 'view-1' })).toBe('Deleted the flow "Place an order"')
  })

  it('a deletion that takes steps along says so', () => {
    const ws = apply([made, submits, confirms, { type: 'flowStepAdded', view: 'view-1', connection: 'c2', text: 'Opens the shop' }])
    expect(describeEvent(ws, { type: 'connectionsRemoved', connections: ['c1'] })).toBe(
      'Deleted the connection "Customer" to "Online Shop", and 2 steps of the flow "Place an order"',
    )
    expect(describeEvent(ws, { type: 'objectsRemoved', objects: ['WebApp'] })).toBe(
      'Deleted "Web App", and step 3 of the flow "Place an order"',
    )
    expect(describeEvent(ws, { type: 'cardsRemoved', view: 'view-1', objects: ['WebApp'] })).toBe(
      'Took "Web App" off the diagram, and step 3 of the flow "Place an order"',
    )
    const twice = apply([{ type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Pay' }, { type: 'flowStepAdded', view: 'view-2', connection: 'c1', text: 'Pays' }], ws)
    expect(describeEvent(twice, { type: 'connectionsRemoved', connections: ['c1'] })).toBe(
      'Deleted the connection "Customer" to "Online Shop", and 3 steps of 2 flows',
    )
    expect(describeEvent(ws, { type: 'connectionsRemoved', connections: ['c3'] })).toBe('Deleted the connection "Web App" to "API"')
  })

  it('are logged, undone and replayed like any change', () => {
    let history = startHistory(shop())
    for (const event of [made, submits, confirms]) history = record(history, event, '2026-11-30T12:00:00.000Z')
    expect(history.log).toHaveLength(3)
    expect(history.states[3]).toEqual(apply([made, submits, confirms]))
    // A step that cannot be added is no change.
    expect(record(history, { ...submits, connection: 'c9' }, '2026-11-30T12:00:00.000Z')).toBe(history)
  })
})

describe('a saved flow', () => {
  const told = () => addFlowStep(addFlowStep(overviewFlow(), 'view-1', 'c1', 'Submits the cart', { technology: 'HTTPS' }), 'view-1', 'c1', 'Confirms', { reverse: true })
  const saved = (change: (view: Record<string, unknown>) => void) => {
    const ws = JSON.parse(serializeWorkspace(told())) as { views: Record<string, unknown>[] }
    change(ws.views.find((v) => v.id === 'view-1')!)
    return ws as unknown as Workspace
  }
  const steps = (view: Record<string, unknown>) => (view.flow as { steps: Record<string, unknown>[] }).steps

  it('loads as it was saved', () => {
    expect(parseWorkspace(serializeWorkspace(told()))).toEqual(told())
  })

  it('is refused when it is not a flow as the editor makes them', () => {
    const refused: [string, (view: Record<string, unknown>) => void][] = [
      ['a flow without a name', (view) => delete view.name],
      ['a flow that shows connections', (view) => (view.connections = ['c1'])],
      ['steps that are no list', (view) => (view.flow = { steps: 'x' })],
      ['a step without text', (view) => (steps(view)[0]!.text = ' ')],
      ['a step id twice', (view) => (steps(view)[1]!.id = 's1')],
      ['a technology that says nothing', (view) => (steps(view)[0]!.technology = '')],
      ['a way round that is no yes', (view) => (steps(view)[0]!.reverse = 'yes')],
      ['a step whose end is not on the flow', (view) => delete (view.positions as Record<string, unknown>).Customer],
    ]
    for (const [what, change] of refused) {
      expect(() => validateWorkspace(saved(change)), what).toThrow(DiagramFormatError)
    }
    const first = JSON.parse(serializeWorkspace(shop())) as Workspace
    first.views[0]!.flow = { steps: [] }
    expect(() => validateWorkspace(first), 'the Overview as a flow').toThrow(DiagramFormatError)
  })

  it('is mended when a step goes along a connection that is not there: the step is left out', () => {
    const ws = saved((view) => steps(view)[0]!.connection = 'c9')
    const loaded = parseWorkspace(JSON.stringify(ws))
    expect(stepsOf(loaded, 'view-1').map((s) => s.id)).toEqual(['s2'])
  })

  it('leaves a workspace without flows as it was', () => {
    const text = serializeWorkspace(shop())
    expect(serializeWorkspace(parseWorkspace(text))).toBe(text)
  })
})

describe('the style a flow is drawn in (J97)', () => {
  const told = () => addFlowStep(overviewFlow(), 'view-1', 'c1', 'Submits the cart')

  it('is collaboration until it is set to sequence, and back; a view that is no flow has none', () => {
    const ws = told()
    expect(viewOf(ws, 'view-1').flow).toEqual({ steps: [expect.objectContaining({ id: 's1' })] })
    const sequence = setFlowStyle(ws, 'view-1', 'sequence')
    expect(viewOf(sequence, 'view-1').flow).toMatchObject({ style: 'sequence' })
    expect(setFlowStyle(sequence, 'view-1', 'sequence')).toBe(sequence)
    expect(setFlowStyle(sequence, 'view-1', 'collaboration')).toEqual(ws)
    expect(setFlowStyle(ws, 'view-1', 'collaboration')).toBe(ws)
    expect(setFlowStyle(ws, ROOT_VIEW_ID, 'sequence')).toBe(ws)
    expect(setFlowStyle(ws, 'view-1', 'other' as 'sequence')).toBe(ws)
  })

  it('stays when the steps change, and when a card or a connection goes', () => {
    let ws = setFlowStyle(told(), 'view-1', 'sequence')
    ws = addFlowStep(ws, 'view-1', 'c1', 'Confirms', { reverse: true })
    ws = editFlowStep(ws, 'view-1', 's2', 'Confirms the order')
    ws = moveFlowStep(ws, 'view-1', 's2', 0)
    ws = removeFlowStep(ws, 'view-1', 's1')
    expect(viewOf(ws, 'view-1').flow?.style).toBe('sequence')
    expect(viewOf(removeConnections(ws, ['c1']), 'view-1').flow).toEqual({ style: 'sequence', steps: [] })
  })

  it('is an event that is undone like any change and says so in words', () => {
    const ws = told()
    const event: WorkspaceEvent = { type: 'flowStyleSet', view: 'view-1', style: 'sequence' }
    expect(applyEvent(ws, event)).toEqual(setFlowStyle(ws, 'view-1', 'sequence'))
    expect(eventView(event)).toBe('view-1')
    expect(describeEvent(ws, event)).toBe('Drew the flow "Place an order" as a sequence diagram')
    expect(describeEvent(ws, { ...event, style: 'collaboration' })).toBe('Drew the flow "Place an order" as a collaboration diagram')
    let history = record(startHistory(ws), event, '2026-12-01T12:00:00.000Z')
    expect(history.states[1]).toEqual(applyEvent(ws, event))
    history = record(history, event, '2026-12-01T12:00:00.000Z')
    expect(history.log).toHaveLength(1)
  })

  it('is kept, and a style the editor does not know is refused', () => {
    const ws = setFlowStyle(told(), 'view-1', 'sequence')
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
    const saved = JSON.parse(serializeWorkspace(ws)) as Workspace
    ;(saved.views.find((v) => v.id === 'view-1')!.flow as unknown as Record<string, unknown>).style = 'gantt'
    expect(() => validateWorkspace(saved)).toThrow(DiagramFormatError)
    ;(saved.views.find((v) => v.id === 'view-1')!.flow as unknown as Record<string, unknown>).style = 'collaboration'
    expect(() => validateWorkspace(saved), 'collaboration is said by no style').toThrow(DiagramFormatError)
  })
})

describe('a flow as a sequence diagram', () => {
  const told = () => {
    let ws = addFlowStep(overviewFlow(), 'view-1', 'c1', 'Submits the cart', { technology: 'HTTPS' })
    ws = addFlowStep(ws, 'view-1', 'c2', 'Opens the shop')
    return addFlowStep(ws, 'view-1', 'c1', 'Confirms the order', { reverse: true })
  }
  const sequence: FlowSequence = {
    title: 'Overview: Place an order',
    participants: [
      { id: 'Customer', kind: 'person', name: 'Customer' },
      { id: 'OnlineShop', kind: 'softwareSystem', name: 'Online Shop' },
      { id: 'WebApp', kind: 'container', name: 'Web App' },
    ],
    messages: [
      { number: 1, from: 'Customer', to: 'OnlineShop', text: 'Submits the cart', technology: 'HTTPS', reply: false },
      { number: 2, from: 'Customer', to: 'WebApp', text: 'Opens the shop', reply: false },
      { number: 3, from: 'OnlineShop', to: 'Customer', text: 'Confirms the order', reply: true },
    ],
  }

  it('has the cards as participants, in the order they take part, and the steps as messages', () => {
    expect(flowSequence(told(), 'view-1')).toEqual(sequence)
    expect(flowSequence(shop(), ROOT_VIEW_ID)).toBeUndefined()
  })

  it('is written as a Mermaid sequence diagram', () => {
    expect(sequenceAsMermaid(sequence)).toBe(
      [
        '---',
        'title: "Overview: Place an order"',
        '---',
        'sequenceDiagram',
        '  actor Customer as Customer',
        '  participant OnlineShop as Online Shop',
        '  participant WebApp as Web App',
        '  Customer->>OnlineShop: 1. Submits the cart [HTTPS]',
        '  Customer->>WebApp: 2. Opens the shop',
        '  OnlineShop-->>Customer: 3. Confirms the order',
        '',
      ].join('\n'),
    )
  })

  it('escapes for Mermaid what would end a message, and renames ids that are its words', () => {
    const text = sequenceAsMermaid({
      title: 'A "quoted" \\ title',
      participants: [
        { id: 'end', kind: 'box', name: 'The; end #1' },
        { id: 'end_', kind: 'box', name: 'Other' },
      ],
      messages: [{ number: 1, from: 'end', to: 'end_', text: 'Line\none; #2', reply: false }],
    })
    expect(text).toContain('title: "A \\"quoted\\" \\\\ title"')
    expect(text).toContain('  participant end__ as The#59; end #35;1')
    expect(text).toContain('  participant end_ as Other')
    expect(text).toContain('  end__->>end_: 1. Line one#59; #35;2')
  })

  it('is written as a D2 sequence diagram', () => {
    expect(sequenceAsD2(sequence)).toBe(
      [
        '# Overview: Place an order: a flow, as a sequence diagram',
        'flow: {',
        '  label: "Overview: Place an order"',
        '  shape: sequence_diagram',
        '  "Customer": "Customer" {shape: person}',
        '  "OnlineShop": "Online Shop"',
        '  "WebApp": "Web App"',
        '  "Customer" -> "OnlineShop": "1. Submits the cart [HTTPS]"',
        '  "Customer" -> "WebApp": "2. Opens the shop"',
        '  "OnlineShop" -> "Customer": "3. Confirms the order" {style.stroke-dash: 3}',
        '}',
        '',
      ].join('\n'),
    )
  })
})

describe('any edits with flows', () => {
  const objectAt = (ws: Workspace, n: number) => ws.model.objects[n % (ws.model.objects.length || 1)]?.id ?? 'x'
  const viewAt = (ws: Workspace, n: number) => ws.views[n % ws.views.length]!.id
  const connectionAt = (ws: Workspace, n: number) => ws.model.connections[n % (ws.model.connections.length || 1)]?.id ?? 'x'
  const cardAt = (ws: Workspace, viewId: string, n: number) => {
    const placed = Object.keys(viewOf(ws, viewId).positions)
    return placed[n % (placed.length || 1)] ?? 'x'
  }
  const stepAt = (ws: Workspace, viewId: string, n: number) => {
    const steps = viewOf(ws, viewId).flow?.steps ?? []
    return steps[n % (steps.length || 1)]?.id ?? 'x'
  }
  const kinds = fc.constantFrom('box', 'person', 'softwareSystem', 'container')
  const name = fc.constantFrom('Web', 'API', 'Shop', ' ')
  const text = fc.constantFrom('Asks', 'Answers', ' ')
  // Weighted towards what brings cards, connections and steps; the events, so the log is tested too.
  const step: fc.Arbitrary<(ws: Workspace) => WorkspaceEvent> = fc.oneof(
    { weight: 4, arbitrary: fc.tuple(fc.nat(), kinds, name).map(([v, kind, name]) => (ws: Workspace): WorkspaceEvent => ({ type: 'objectAdded', view: viewAt(ws, v), kind, name })) },
    { weight: 2, arbitrary: fc.tuple(fc.nat(), fc.nat()).map(([v, n]) => (ws: Workspace): WorkspaceEvent => ({ type: 'objectPlaced', view: viewAt(ws, v), object: objectAt(ws, n) })) },
    {
      weight: 4,
      arbitrary: fc.tuple(fc.nat(), fc.nat(), fc.nat()).map(([v, a, b]) => (ws: Workspace): WorkspaceEvent => {
        const view = viewAt(ws, v)
        return { type: 'connected', view, from: cardAt(ws, view, a), to: cardAt(ws, view, b), label: 'uses' }
      }),
    },
    { weight: 1, arbitrary: fc.tuple(fc.nat(), name).map(([v, name]) => (ws: Workspace): WorkspaceEvent => ({ type: 'flowAdded', view: viewAt(ws, v), name })) },
    { weight: 1, arbitrary: fc.tuple(fc.nat(), fc.boolean()).map(([v, copy]) => (ws: Workspace): WorkspaceEvent => ({ type: 'viewAdded', view: viewAt(ws, v), name: 'Copy', copy })) },
    {
      weight: 5,
      arbitrary: fc.tuple(fc.nat(), fc.nat(), text, fc.boolean(), fc.option(fc.nat(5), { nil: undefined })).map(
        ([v, c, text, reverse, position]) => (ws: Workspace): WorkspaceEvent => ({ type: 'flowStepAdded', view: viewAt(ws, v), connection: connectionAt(ws, c), text, reverse, position }),
      ),
    },
    {
      weight: 2,
      arbitrary: fc.tuple(fc.nat(), fc.nat(), text, fc.option(fc.constantFrom('', 'HTTPS'), { nil: undefined }), fc.option(fc.boolean(), { nil: undefined })).map(
        ([v, s, text, technology, reverse]) => (ws: Workspace): WorkspaceEvent => {
          const view = viewAt(ws, v)
          return { type: 'flowStepEdited', view, step: stepAt(ws, view, s), text, technology, reverse }
        },
      ),
    },
    {
      weight: 2,
      arbitrary: fc.tuple(fc.nat(), fc.nat(), fc.nat(5)).map(([v, s, position]) => (ws: Workspace): WorkspaceEvent => {
        const view = viewAt(ws, v)
        return { type: 'flowStepMoved', view, step: stepAt(ws, view, s), position }
      }),
    },
    {
      weight: 1,
      arbitrary: fc.tuple(fc.nat(), fc.nat()).map(([v, s]) => (ws: Workspace): WorkspaceEvent => {
        const view = viewAt(ws, v)
        return { type: 'flowStepRemoved', view, step: stepAt(ws, view, s) }
      }),
    },
    { weight: 1, arbitrary: fc.nat().map((c) => (ws: Workspace): WorkspaceEvent => ({ type: 'connectionsRemoved', connections: [connectionAt(ws, c)] })) },
    { weight: 1, arbitrary: fc.nat().map((n) => (ws: Workspace): WorkspaceEvent => ({ type: 'objectsRemoved', objects: [objectAt(ws, n)] })) },
    {
      weight: 1,
      arbitrary: fc.tuple(fc.nat(), fc.nat()).map(([v, n]) => (ws: Workspace): WorkspaceEvent => {
        const view = viewAt(ws, v)
        return { type: 'cardsRemoved', view, objects: [cardAt(ws, view, n)] }
      }),
    },
    { weight: 1, arbitrary: fc.nat().map((v) => (ws: Workspace): WorkspaceEvent => ({ type: 'viewRemoved', view: viewAt(ws, v) })) },
    {
      weight: 1,
      arbitrary: fc.tuple(fc.nat(), fc.constantFrom('sequence', 'collaboration', 'other')).map(
        ([v, style]) => (ws: Workspace): WorkspaceEvent => ({ type: 'flowStyleSet', view: viewAt(ws, v), style: style as 'sequence' }),
      ),
    },
    {
      weight: 1,
      arbitrary: fc.tuple(fc.nat(), fc.nat()).map(([v, n]) => (ws: Workspace): WorkspaceEvent => ({ type: 'objectPlaced', view: `inside-${objectAt(ws, n)}`, object: objectAt(ws, v) })),
    },
  )
  const steps = fc.array(step, { minLength: 20, maxLength: 60 })

  it('keep the workspace valid, survive saving and loading, and leave no step without its connection or its cards', () => {
    fc.assert(
      fc.property(steps, (all) => {
        let history = startHistory(emptyWorkspace())
        for (const make of all) history = record(history, make(history.states[history.cursor]!), '2026-11-30T12:00:00.000Z')
        const ws = history.states[history.cursor]!
        validateWorkspace(ws)
        expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
        const connections = new Map(ws.model.connections.map((c) => [c.id, c]))
        for (const view of ws.views) {
          if (view.flow) expect(view.connections).toEqual([])
          for (const s of view.flow?.steps ?? []) {
            const connection = connections.get(s.connection)
            expect(connection, `${view.id} ${s.id}`).toBeDefined()
            expect(Object.hasOwn(view.positions, connection!.from) && Object.hasOwn(view.positions, connection!.to)).toBe(true)
          }
        }
        // Every description can be said.
        history.log.forEach((entry, i) => expect(typeof describeEvent(history.states[i]!, entry.event)).toBe('string'))
      }),
      { numRuns: 200 },
    )
  })
})
