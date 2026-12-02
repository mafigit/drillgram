import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  CONTROL_NODE_SIZE,
  ROOT_VIEW_ID,
  UML_ACTIVITY_EDGES,
  UML_ACTIVITY_NODES,
  addObject,
  applyEvent,
  cardSize,
  connect,
  diagramOfView,
  drillDown,
  emptyWorkspace,
  groupCards,
  isClassifier,
  isControlNode,
  notationInside,
  openView,
  parseWorkspace,
  serializeWorkspace,
  setConnectionUml,
  setViewNotation,
  tidyUmlConnection,
  tidyUmlElement,
  umlConnectionProblem,
  umlElementProblem,
  validateWorkspace,
} from '../../index'
import type { UmlConnection, Workspace, WorkspaceEvent } from '../../index'

// UML 5/15 (J106): the activity diagram, as boxes and connections with `uml` data.

/** An order is checked, then paid or cancelled; paid, it is packed and invoiced at once. */
function orders(): Workspace {
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'umlActivity')
  const node = (name: string, metaclass: string) => (ws = addObject(ws, ROOT_VIEW_ID, 'box', name, { uml: { metaclass } as never }))
  node('Start', 'InitialNode')
  node('Check payment', 'Action')
  node('Paid?', 'DecisionNode')
  node('Cancelled', 'FlowFinalNode')
  node('Split', 'ForkNode')
  node('Pack items', 'Action')
  node('Send invoice', 'CallBehaviorAction')
  node('Joined', 'JoinNode')
  node('Done', 'ActivityFinalNode')
  const flow = (from: string, to: string, uml: Partial<UmlConnection> = {}) => (ws = connect(ws, ROOT_VIEW_ID, from, to, undefined, { metaclass: 'ControlFlow', ...uml }))
  flow('Start', 'Checkpayment')
  flow('Checkpayment', 'Paid')
  flow('Paid', 'Split', { guard: 'paid' })
  flow('Paid', 'Cancelled', { guard: 'else' })
  flow('Split', 'Packitems')
  flow('Split', 'Sendinvoice')
  flow('Packitems', 'Joined')
  flow('Sendinvoice', 'Joined')
  flow('Joined', 'Done')
  ws = groupCards(ws, ROOT_VIEW_ID, ['Checkpayment', 'Sendinvoice'], 'Accounting', undefined, 'umlPartition')
  ws = groupCards(ws, ROOT_VIEW_ID, ['Packitems'], 'Warehouse', undefined, 'umlPartition')
  return ws
}

describe('the activity diagram on the box model (J106)', () => {
  it('takes the nodes and edges of an activity as well-formed UML, and nothing else new', () => {
    for (const metaclass of UML_ACTIVITY_NODES) expect(umlElementProblem({ metaclass })).toBeUndefined()
    for (const metaclass of UML_ACTIVITY_EDGES) expect(umlConnectionProblem({ metaclass, guard: 'ok', interrupting: true })).toBeUndefined()
    expect(umlElementProblem({ metaclass: 'Swimlane' })).toMatch(/unknown UML metaclass/)
    expect(umlConnectionProblem({ metaclass: 'ControlFlow', guard: '' })).toBe('its guard is empty')
    expect(umlConnectionProblem({ metaclass: 'ControlFlow', interrupting: false })).toBe('its interrupting is not true')
    expect(isClassifier('Action')).toBe(false)
    expect(isClassifier('Class')).toBe(true)
    expect(isControlNode('DecisionNode')).toBe(true)
    expect(isControlNode('Action')).toBe(false)
  })

  it('keeps a guard without its brackets, and an interrupting flow as true or nothing', () => {
    expect(tidyUmlConnection({ metaclass: 'ControlFlow', guard: ' [ paid ] ', interrupting: true })).toEqual({ metaclass: 'ControlFlow', guard: 'paid', interrupting: true })
    expect(tidyUmlConnection({ metaclass: 'ObjectFlow', guard: '[]', interrupting: false })).toEqual({ metaclass: 'ObjectFlow' })
    expect(tidyUmlElement({ metaclass: 'CallBehaviorAction' })).toEqual({ metaclass: 'CallBehaviorAction' })
  })

  it('gives a control node the small card of its sign on every view, a fork a bar', () => {
    const ws = orders()
    const view = ws.views[0]!
    expect(cardSize(view, 'Start')).toEqual(CONTROL_NODE_SIZE.InitialNode)
    expect(cardSize(view, 'Split')).toEqual({ width: 160, height: 20 })
    expect(cardSize(view, 'Paid')).toEqual({ width: 60, height: 60 })
    expect(cardSize(view, 'Checkpayment')).toEqual({ width: 220, height: 120 })
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('opens a call behavior action into its activity: the view inside it is an activity diagram', () => {
    const ws = orders()
    expect(notationInside({ metaclass: 'CallBehaviorAction' })).toBe('umlActivity')
    expect(notationInside({ metaclass: 'Action' })).toBeUndefined()
    const opened = drillDown(ws, ROOT_VIEW_ID, 'Sendinvoice')!
    expect(openView(opened.workspace, opened.viewId).views.find((view) => view.id === opened.viewId)?.notation).toBe('umlActivity')
    // An action is opened as any box: its view has no notation of its own.
    const action = drillDown(ws, ROOT_VIEW_ID, 'Packitems')!
    expect(action.workspace.views.find((view) => view.id === action.viewId)?.notation).toBeUndefined()
  })

  it('gives the writers the frames of the view: its partitions with their nodes', () => {
    const diagram = diagramOfView(orders(), ROOT_VIEW_ID)
    expect(diagram.notation).toBe('umlActivity')
    expect(diagram.frames).toEqual([
      { id: 'g1', name: 'Accounting', style: 'umlPartition', members: ['Checkpayment', 'Sendinvoice'] },
      { id: 'g2', name: 'Warehouse', style: 'umlPartition', members: ['Packitems'] },
    ])
    expect(diagram.relationships.find((r) => r.from === 'Paid' && r.to === 'Split')?.uml).toEqual({ metaclass: 'ControlFlow', guard: 'paid' })
  })

  it('keeps an activity over a save and a load', () => {
    const ws = setConnectionUml(orders(), 'c4', { metaclass: 'ObjectFlow', guard: 'paid', interrupting: true })
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('stays valid after any sequence of edits to what boxes and lines are in an activity', () => {
    const metaclass = fc.constantFrom(...UML_ACTIVITY_NODES)
    const edit: fc.Arbitrary<(ws: Workspace) => WorkspaceEvent> = fc.oneof(
      fc.tuple(fc.constantFrom('Start', 'Checkpayment', 'Paid', 'Split'), metaclass).map(([object, kind]) => (ws: Workspace) => {
        const box = ws.model.objects.find((o) => o.id === object)!
        return { type: 'objectEdited', object, name: box.name, details: { uml: { metaclass: kind } } } as WorkspaceEvent
      }),
      fc.tuple(fc.integer({ min: 0, max: 8 }), fc.constantFrom(...UML_ACTIVITY_EDGES), fc.option(fc.string({ maxLength: 8 })), fc.boolean()).map(
        ([at, kind, guard, interrupting]) =>
          (ws: Workspace) => ({ type: 'connectionTyped', connection: ws.model.connections[at]!.id, uml: tidyUmlConnection({ metaclass: kind, guard, interrupting }) }) as WorkspaceEvent,
      ),
    )
    fc.assert(
      fc.property(fc.array(edit, { maxLength: 12 }), (edits) => {
        let ws = orders()
        for (const make of edits) ws = applyEvent(ws, make(ws))
        expect(() => validateWorkspace(ws)).not.toThrow()
      }),
    )
  })
})
