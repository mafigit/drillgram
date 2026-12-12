import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { BOX_SHAPES, DiagramFormatError } from '../model'
import type { ElementKind } from '../model'
import { applyEvent, describeEvent } from '../events'
import { bookshopExample } from '../examples'
import { C4_RULES, checkWorkspace, hintKey, hintsOnView, registerRuleSet, ruleSets, ruleSetsOf } from '../hints'
import type { Hint, RuleSet } from '../hints'
import {
  ROOT_VIEW_ID,
  addFlow,
  addObject,
  addView,
  connect,
  emptyWorkspace,
  ensureViewInside,
  parseWorkspace,
  placeObject,
  serializeWorkspace,
  setConnectionLabel,
  setViewNotation,
  validateWorkspace,
} from '../workspace'
import type { Workspace } from '../workspace'

// Hints (#24): what breaks a rule of the notation a diagram is drawn in, said and never refused.
// A rule set belongs to a shape library (C4 first), checks only its own shapes, is on while the
// workspace uses them and can be switched off; a hint can be ignored where it is.

const L = ROOT_VIEW_ID
type Details = { description?: string; technology?: string; external?: boolean }
const add = (ws: Workspace, kind: ElementKind, name: string, details: Details = {}, view = L) => addObject(ws, view, kind, name, details)
/** An empty workspace whose Overview is drawn in C4: C4's rules check what stands on views in C4 (J128). */
const c4 = () => setViewNotation(emptyWorkspace(), L, 'c4')
/** What the hints say, one line each. */
const said = (ws: Workspace) => checkWorkspace(ws).map((hint) => hint.message)
/** Which rule spoke about what, and where when it is about a place: `c4.technology API`. */
const spoken = (ws: Workspace) => checkWorkspace(ws).map((hint) => `${hint.rule} ${hint.element.id}${hint.view ? ` @${hint.view}` : ''}`)

/** The software system "Shop" with the container "API" (Go), both described. */
function shop(api: Details = { description: 'Serves the shop', technology: 'Go' }): Workspace {
  let ws = add(c4(), 'softwareSystem', 'Shop', { description: 'Sells books' })
  ws = ensureViewInside(ws, 'Shop')
  return add(ws, 'container', 'API', api, 'inside-Shop')
}

describe('the engine of hints', () => {
  it('has nothing to say about a workspace of plain boxes, whatever their shapes and lines', () => {
    const boxes = fc.array(fc.record({ name: fc.string({ minLength: 1, maxLength: 12 }), shape: fc.constantFrom(undefined, ...BOX_SHAPES) }), { maxLength: 12 })
    fc.assert(
      fc.property(boxes, fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 12 }), (made, lines) => {
        let ws = emptyWorkspace()
        for (const { name, shape } of made) ws = addObject(ws, L, 'box', name, shape ? { shape } : {})
        const ids = ws.model.objects.map((o) => o.id)
        for (const [a, b] of lines) if (ids.length > 1) ws = connect(ws, L, ids[a % ids.length]!, ids[b % ids.length]!)
        expect(checkWorkspace(ws)).toEqual([])
        expect(ruleSetsOf(ws)).toEqual([])
      }),
    )
  })

  it('has a rule set on only while the workspace uses its shapes', () => {
    expect(ruleSetsOf(emptyWorkspace())).toEqual([])
    const boxes = add(c4(), 'box', 'Web')
    expect(ruleSetsOf(boxes)).toEqual([])
    expect(ruleSetsOf(add(boxes, 'person', 'Customer'))).toEqual([{ id: 'c4', name: 'C4', on: true }])
    // Code is the shape library of its own (J46), no C4 shape.
    expect(ruleSetsOf(add(boxes, 'code', 'Order', { technology: 'Go struct' }))).toEqual([])
  })

  it('lets C4 speak only of what stands on a view drawn in C4, its own notation or one taken on', () => {
    const plain = add(emptyWorkspace(), 'container', 'API', { description: 'Serves' })
    expect(ruleSetsOf(plain)).toEqual([])
    expect(checkWorkspace(plain)).toEqual([])
    const drawn = setViewNotation(plain, L, 'c4')
    expect(ruleSetsOf(drawn)).toEqual([{ id: 'c4', name: 'C4', on: true }])
    expect(spoken(drawn)).toEqual(['c4.technology API', 'c4.outside API'])
    // Inside a box the Overview's C4 is taken on; a view of a UML notation there is no C4.
    let ws = ensureViewInside(add(c4(), 'softwareSystem', 'Shop', { description: 'Sells books' }), 'Shop')
    ws = add(ws, 'container', 'Worker', { description: 'Works' }, 'inside-Shop')
    expect(spoken(ws)).toEqual(['c4.technology Worker'])
    expect(spoken(setViewNotation(ws, 'inside-Shop', 'umlComponent'))).toEqual([])
  })

  it('lets a rule set speak only of its own shapes and the lines between them', () => {
    const loud: RuleSet = {
      id: 'loud',
      name: 'Loud',
      owns: (object) => object.kind === 'person',
      rules: [
        (ws) => [
          ...ws.model.objects.map((o): Hint => ({ ruleSet: 'loud', rule: 'loud.object', severity: 'info', element: { kind: 'object', id: o.id }, message: o.name })),
          ...ws.model.connections.map((c): Hint => ({ ruleSet: 'loud', rule: 'loud.line', severity: 'info', element: { kind: 'connection', id: c.id }, message: c.id })),
        ],
      ],
    }
    let ws = add(add(add(emptyWorkspace(), 'person', 'Ann'), 'person', 'Bob'), 'box', 'Web')
    ws = connect(connect(ws, L, 'Ann', 'Bob'), L, 'Ann', 'Web')
    expect(checkWorkspace(ws, [loud]).map((hint) => hint.message)).toEqual(['Ann', 'Bob', 'c1'])
  })

  it('takes the rule sets of later notations beside C4, UML, OCL and SysML, one per id', () => {
    const later: RuleSet = { id: 'later', name: 'Later', owns: () => false, rules: [] }
    registerRuleSet(later)
    registerRuleSet({ ...later, name: 'Later, again' })
    expect(ruleSets().map((set) => [set.id, set.name])).toEqual([
      ['c4', 'C4'],
      ['uml', 'UML'],
      ['ocl', 'OCL'],
      ['sysml', 'SysML'],
      ['later', 'Later, again'],
    ])
    expect(ruleSets()[0]).toBe(C4_RULES)
  })

  it('leaves out a rule set switched off in the workspace, and a hint ignored there, after a reload too', () => {
    let ws = add(shop({ description: 'Serves the shop' }), 'container', 'Queue', { description: 'Holds orders' }, 'inside-Shop')
    expect(spoken(ws)).toEqual(['c4.technology API', 'c4.technology Queue'])

    const off = applyEvent(ws, { type: 'hintsSwitched', ruleSet: 'c4', on: false })
    expect(checkWorkspace(off)).toEqual([])
    expect(ruleSetsOf(off)).toEqual([{ id: 'c4', name: 'C4', on: false }])
    expect(describeEvent(ws, { type: 'hintsSwitched', ruleSet: 'c4', on: false })).toBe('Switched the C4 hints off')
    const on = applyEvent(off, { type: 'hintsSwitched', ruleSet: 'c4', on: true })
    expect(spoken(on)).toEqual(spoken(ws))
    expect(on).toEqual(ws)
    // Switching what is so already changes nothing.
    expect(applyEvent(ws, { type: 'hintsSwitched', ruleSet: 'c4', on: true })).toBe(ws)

    const [api] = checkWorkspace(ws)
    const key = hintKey(api!)
    expect(key).toBe('c4.technology:object:API')
    const ignored = applyEvent(ws, { type: 'hintIgnored', hint: key })
    expect(spoken(ignored)).toEqual(['c4.technology Queue'])
    expect(applyEvent(ignored, { type: 'hintIgnored', hint: key })).toBe(ignored)
    expect(describeEvent(ws, { type: 'hintIgnored', hint: key })).toBe('Ignored a hint on "API"')

    // Kept by every other change, and over a reload.
    ws = applyEvent(applyEvent(ignored, { type: 'hintsSwitched', ruleSet: 'c4', on: false }), { type: 'objectAdded', view: L, kind: 'person', name: 'Customer' })
    expect(ws.hints).toEqual({ off: ['c4'], ignored: [key] })
    const reloaded = parseWorkspace(serializeWorkspace(ws))
    expect(reloaded).toEqual(ws)
    expect(checkWorkspace(applyEvent(reloaded, { type: 'hintsSwitched', ruleSet: 'c4', on: true })).map((hint) => hint.element.id)).toEqual(['Queue', 'Customer'])
  })

  it('forgets a hint ignored on what was deleted', () => {
    const ws = applyEvent(shop({ description: 'Serves the shop' }), { type: 'hintIgnored', hint: 'c4.technology:object:API' })
    expect(applyEvent(ws, { type: 'objectsRemoved', objects: ['API'] }).hints).toBeUndefined()
    // Deleting the system takes its container along, and the hint with it.
    expect(applyEvent(ws, { type: 'objectsRemoved', objects: ['Shop'] }).hints).toBeUndefined()
    // Anything else keeps it.
    expect(applyEvent(ws, { type: 'objectRenamed', object: 'Shop', name: 'Book Shop' }).hints).toEqual({ ignored: ['c4.technology:object:API'] })
  })

  it('refuses a workspace whose settings of hints are no lists of names', () => {
    const ws = shop()
    validateWorkspace({ ...ws, hints: { off: ['c4'], ignored: ['c4.technology:object:API'] } })
    expect(() => validateWorkspace({ ...ws, hints: { off: [1] } } as unknown as Workspace)).toThrow(DiagramFormatError)
    expect(() => validateWorkspace({ ...ws, hints: { ignored: 'all' } } as unknown as Workspace)).toThrow(DiagramFormatError)
    expect(() => validateWorkspace({ ...ws, hints: [] } as unknown as Workspace)).toThrow(DiagramFormatError)
  })

  it('says which hints are about a view: what stands on it, and what is about it', () => {
    let ws = shop({ description: 'Serves the shop' })
    ws = add(ws, 'person', 'Admin', { description: 'Runs the shop' })
    ws = placeObject(ws, 'inside-Shop', 'Admin')
    const hints = checkWorkspace(ws)
    expect(spoken(ws)).toEqual(['c4.technology API', 'c4.directly-connected Admin @inside-Shop'])
    expect(hintsOnView(ws, hints, 'inside-Shop').map((hint) => hint.rule)).toEqual(['c4.technology', 'c4.directly-connected'])
    expect(hintsOnView(ws, hints, L)).toEqual([])
    // A hint about a place is ignored there.
    expect(hintKey(hints[1]!)).toBe('c4.directly-connected:object:Admin@inside-Shop')
  })
})

describe('the rules of C4', () => {
  it('asks every relationship between its shapes for a label', () => {
    let ws = add(add(c4(), 'person', 'Customer', { description: 'Buys books' }), 'softwareSystem', 'Shop', { description: 'Sells books' })
    ws = connect(ws, L, 'Customer', 'Shop')
    expect(said(ws)).toEqual(["Relationship 'Customer' to 'Shop' has no label: C4 asks every relationship to say what it is for"])
    expect(checkWorkspace(ws)[0]).toMatchObject({ ruleSet: 'c4', rule: 'c4.relationship-label', severity: 'info', element: { kind: 'connection', id: 'c1' } })
    expect(said(setConnectionLabel(ws, 'c1', 'Buys books in'))).toEqual([])
    // A line to a plain box is no C4 relationship.
    expect(said(connect(add(ws, 'box', 'Note'), L, 'Customer', 'Note')).length).toBe(1)
  })

  it('asks a relationship between containers for its technology', () => {
    let ws = add(shop(), 'container', 'Web', { description: 'Shows the shop', technology: 'Vue' }, 'inside-Shop')
    ws = connect(ws, 'inside-Shop', 'Web', 'API', 'Calls')
    expect(said(ws)).toEqual(["Relationship 'Web' to 'API' has no technology: C4 asks for the protocol between containers"])
    expect(said(setConnectionLabel(ws, 'c1', 'Calls', 'HTTPS'))).toEqual([])
    // Not between a person and a container.
    ws = add(ws, 'person', 'Admin', { description: 'Runs it' })
    ws = placeObject(ws, 'inside-Shop', 'Admin')
    ws = connect(setConnectionLabel(ws, 'c1', 'Calls', 'HTTPS'), 'inside-Shop', 'Admin', 'Web', 'Uses')
    expect(said(ws)).toEqual([])
  })

  it('asks every container and component for its technology', () => {
    let ws = shop({ description: 'Serves the shop' })
    expect(said(ws)).toEqual(["Container 'API' has no technology: C4 asks for one on every container"])
    ws = ensureViewInside(add(shop(), 'container', 'Jobs', { description: 'Runs jobs', technology: 'Go' }, 'inside-Shop'), 'Jobs')
    ws = add(ws, 'component', 'Scheduler', { description: 'Starts jobs' }, 'inside-Jobs')
    expect(said(ws)).toEqual(["Component 'Scheduler' has no technology: C4 asks for one on every component"])
  })

  it('asks every element of C4 for a description, and nothing of a plain box or code', () => {
    let ws = add(c4(), 'person', 'Customer')
    expect(said(ws)).toEqual(["Person 'Customer' has no description: C4 asks every element for a short one"])
    ws = add(add(add(c4(), 'box', 'Web'), 'code', 'Order', { technology: 'Go struct' }), 'person', 'Customer', { description: 'Buys books' })
    expect(said(ws)).toEqual([])
    expect(spoken(add(ws, 'softwareSystem', 'Shop'))).toEqual(['c4.description Shop'])
  })

  it('wants infrastructure and deployment nodes on deployment views only', () => {
    let ws = add(c4(), 'infrastructureNode', 'Load Balancer', { description: 'Spreads requests', technology: 'nginx' })
    expect(said(ws)).toEqual(["Infrastructure Node 'Load Balancer' stands on 'Overview', which is no deployment view: C4 draws it on deployment diagrams only"])
    expect(checkWorkspace(ws)[0]).toMatchObject({ severity: 'warning', view: L })
    // On an added view (a deployment view, J51), and inside a deployment node (J83): no hint.
    ws = addView(c4(), L, 'Production', false)
    ws = add(ws, 'deploymentNode', 'Cluster', { description: 'Runs it all', technology: 'Kubernetes' }, 'view-1')
    ws = ensureViewInside(ws, 'Cluster')
    ws = add(ws, 'deploymentNode', 'Node', { description: 'One machine', technology: 'Ubuntu' }, 'inside-Cluster')
    ws = add(ws, 'infrastructureNode', 'Firewall', { description: 'Lets HTTPS in', technology: 'pf' }, 'inside-Cluster')
    expect(said(ws)).toEqual([])
    // A flow is no deployment view.
    ws = addFlow(add(ws, 'softwareSystem', 'Shop', { description: 'Sells books' }), L, 'Checkout')
    ws = placeObject(ws, 'view-2', 'Cluster')
    expect(spoken(ws)).toEqual(['c4.deployment-only Cluster @view-2'])
  })

  it('wants a container in a software system and a component in a container', () => {
    expect(said(add(c4(), 'container', 'API', { description: 'Serves', technology: 'Go' }))).toEqual([
      "Container 'API' stands in no Software System: C4 makes every container a part of one",
    ])
    let ws = ensureViewInside(shop(), 'API')
    ws = add(ws, 'component', 'Orders', { description: 'Takes orders', technology: 'Go' }, 'inside-API')
    ws = add(ws, 'component', 'Stray', { description: 'Lost', technology: 'Go' }, 'inside-Shop')
    expect(said(ws)).toEqual(["Component 'Stray' stands in no Container: C4 makes every component a part of one"])
    // In a plain box inside the system is inside the system.
    ws = add(shop(), 'box', 'Backend', {}, 'inside-Shop')
    ws = add(ensureViewInside(ws, 'Backend'), 'container', 'Worker', { description: 'Works', technology: 'Go' }, 'inside-Backend')
    expect(said(ws)).toEqual([])
  })

  it('wants a person or software system on a Container or Component diagram connected to something on it', () => {
    let ws = add(shop(), 'person', 'Admin', { description: 'Runs the shop' })
    ws = placeObject(ws, 'inside-Shop', 'Admin')
    expect(said(ws)).toEqual(["Person 'Admin' is connected to nothing on 'Shop': a Container diagram shows only the people and software systems directly connected to it"])
    expect(checkWorkspace(ws)[0]).toMatchObject({ severity: 'warning', view: 'inside-Shop', element: { kind: 'object', id: 'Admin' } })
    // Connected to a container of it, or to the system itself (a line to the frame).
    expect(said(connect(ws, 'inside-Shop', 'Admin', 'API', 'Watches'))).toEqual([])
    expect(said(connect(ws, L, 'Admin', 'Shop', 'Runs'))).toEqual([])
    // Not on the Overview, and not on an added view.
    ws = add(add(shop(), 'person', 'Admin', { description: 'Runs the shop' }), 'softwareSystem', 'Mail', { description: 'Sends mail' })
    ws = placeObject(addView(ws, 'inside-Shop', 'Production', false), 'view-1', 'Admin')
    expect(said(ws)).toEqual([])
    // On a Component diagram too.
    ws = placeObject(ensureViewInside(ws, 'API'), 'inside-API', 'Mail')
    expect(said(ws)).toEqual(["Software System 'Mail' is connected to nothing on 'API': a Component diagram shows only the people and software systems directly connected to it"])
  })

  it('finds nothing to say about the example', () => {
    expect(checkWorkspace(bookshopExample())).toEqual([])
  })
})
