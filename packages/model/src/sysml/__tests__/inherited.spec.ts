import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, cardSize, frameOfView, portNameBoxes, sysmlTitle, checkWorkspace, effectiveNotation, emptyWorkspace, findViewInside, nestedCards, sysmlDiagramOfView, sysmlElementProblem, sysmlConnectionProblem, tidySysmlElement, validateWorkspace } from '../../index'
import type { ModelObject, Workspace } from '../../index'
import { readSysmlDiagram, writeSysmlDiagram } from '../text/index'
import { asWritten, inheritedChangeProblem, inheritedFrom, keptInheritedFeatures, ownEnd } from '../inherited'

// What a part usage has from its definition (J152): copies of the def's parts and ports, its lines
// between them, a line's chain followed into them; none of it written into the text or hinted at.

/** A robot of our own, as J152 has it: parts typed by defs, connections reaching into the parts' types. */
const ROBOT = `package Robots {
    port def PowerPort;
    port def DataPort;
    part def Sensor {
        port dataOut : DataPort;
        port pwr : ~PowerPort;
    }
    part def Controller {
        port sensorIn : ~DataPort;
        port pwrIn : ~PowerPort;
    }
    part def Sensing {
        part controller : Controller;
        part sensor : Sensor;
        connect sensor.dataOut to controller.sensorIn;
    }
    part def Supply {
        port pwrOut : PowerPort;
    }
    part def Robot {
        part sensing : Sensing;
        part supply : Supply;
        connect supply.pwrOut to sensing.controller.pwrIn;
        connect supply.pwrOut to sensing.sensor.pwr;
    }
}
`

function imported(text: string): Workspace {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((e) => e.inside === undefined).map((e) => e.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  return applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read.diagram, places: pick(true), inside: pick(false) })
}

const box = (ws: Workspace, id: string) => ws.model.objects.find((o) => o.id === id)
const ends = (ws: Workspace) => ws.model.connections.map((c) => `${c.from} -> ${c.to}`)

describe('what a part usage inherits from its definition', () => {
  const ws = imported(ROBOT)

  it('gives a part copies of its definition\'s parts and their ports, and of its ports, each marked with what it stands for', () => {
    expect(box(ws, 'sensing__controller')).toEqual({ id: 'sensing__controller', kind: box(ws, 'controller')!.kind, name: 'controller', parent: 'sensing', sysml: { metaclass: 'PartUsage', type: 'Controller', inherited: 'controller' } })
    expect(box(ws, 'sensing__sensor')?.parent).toBe('sensing')
    // A copy typed by a def has that def's members in turn: its id says the way down, its mark the member it stands for.
    expect(box(ws, 'sensing__controller__pwrIn')).toMatchObject({ parent: 'sensing__controller', name: 'pwrIn', sysml: { metaclass: 'PortUsage', type: 'PowerPort', isConjugated: true, inherited: 'pwrIn' } })
    expect(box(ws, 'sensing__sensor__dataOut')?.parent).toBe('sensing__sensor')
    expect(box(ws, 'supply__pwrOut')).toMatchObject({ parent: 'supply', sysml: { inherited: 'pwrOut' } })
    // In the def, its own parts have their types' ports too.
    expect(box(ws, 'controller__pwrIn')?.parent).toBe('controller')
    // Nothing of the text is copied: no origin, no kept text.
    expect(box(ws, 'sensing__controller')!.sysml!.origin).toBeUndefined()
    expect(() => validateWorkspace(JSON.parse(JSON.stringify(ws)))).not.toThrow()
  })

  it('runs each connection to the box its chain names, deep in the copies, and copies the def\'s own', () => {
    const robot = ws.model.connections.filter((c) => c.sysml?.sourceChain === 'supply.pwrOut')
    expect(robot.map((c) => `${c.from} -> ${c.to}`)).toEqual(['supply__pwrOut -> sensing__controller__pwrIn', 'supply__pwrOut -> sensing__sensor__pwr'])
    expect(ends(ws)).toContain('sensor__dataOut -> controller__sensorIn')
    const copied = ws.model.connections.find((c) => c.sysml?.inherited !== undefined)!
    expect(copied).toMatchObject({ from: 'sensing__sensor__dataOut', to: 'sensing__controller__sensorIn', sysml: { metaclass: 'ConnectionUsage', sourceChain: 'sensor.dataOut' } })
    expect(copied.id).toBe(`sensing__${copied.sysml!.inherited}`)
  })

  it('opens a def whose parts are connected onto an interconnection view, with the copies in their owners\' cards', () => {
    const inside = findViewInside(ws, 'Robot')!
    expect(effectiveNotation(ws, inside.id)).toBe('sysmlInterconnection')
    expect(effectiveNotation(ws, findViewInside(ws, 'Sensing')!.id)).toBe('sysmlInterconnection')
    // A def whose parts are not connected keeps the general view.
    expect(effectiveNotation(ws, findViewInside(ws, 'Sensor')!.id)).toBe('sysmlGeneral')
    const nested = nestedCards(ws, inside)
    expect(nested.get('sensing__controller')).toBe('sensing')
    expect(nested.get('sensing__sensor')).toBe('sensing')
    for (const port of ['sensing__controller__pwrIn', 'sensing__sensor__dataOut', 'supply__pwrOut']) expect(Object.hasOwn(inside.positions, port), port).toBe(true)
    // The lines are drawn there: the robot's own and the sensing's copy.
    const drawn = new Set(inside.connections)
    expect(ws.model.connections.filter((c) => drawn.has(c.id)).map((c) => `${c.from} -> ${c.to}`).sort()).toEqual([
      'sensing__sensor__dataOut -> sensing__controller__sensorIn',
      'supply__pwrOut -> sensing__controller__pwrIn',
      'supply__pwrOut -> sensing__sensor__pwr',
    ])
  })

  it('makes room in a part\'s card, and in the view\'s frame, for the names of its parts\' ports outside their cards', () => {
    const inside = findViewInside(ws, 'Robot')!
    const names = portNameBoxes(ws, inside)
    type Box = { x: number; y: number; width: number; height: number }
    const holds = (outer: Box, inner: Box) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height
    const sensing = { ...inside.positions.sensing!, ...cardSize(inside, 'sensing') }
    for (const port of ['sensing__controller__pwrIn', 'sensing__controller__sensorIn', 'sensing__sensor__dataOut', 'sensing__sensor__pwr']) {
      expect(names.has(port), port).toBe(true)
      expect(holds(sensing, names.get(port)!), port).toBe(true)
    }
    const frame = frameOfView(ws, inside.id)!
    for (const [port, name] of names) expect(holds(frame, name), port).toBe(true)
  })

  it('writes the text as it came in, and hints at nothing', () => {
    expect(writeSysmlDiagram(sysmlDiagramOfView(ws, ROOT_VIEW_ID))).toBe(ROBOT)
    expect(checkWorkspace(ws)).toEqual([])
    expect(ownEnd(ws, 'sensing__controller__pwrIn')).toBe('sensing')
    expect(asWritten(ws).model.objects.some((o) => o.sysml?.inherited !== undefined)).toBe(false)
    expect(ends(asWritten(ws))).toEqual(['sensor -> controller', 'supply -> sensing', 'supply -> sensing'])
  })

  it('writes a line drawn to inherited ports with the chain down to them', () => {
    const robot = findViewInside(ws, 'Robot')!.id
    const drawn = applyEvent(ws, { type: 'connected', view: robot, from: 'supply__pwrOut', to: 'sensing__sensor__dataOut', sysml: { metaclass: 'ConnectionUsage' } })
    expect(writeSysmlDiagram(sysmlDiagramOfView(drawn, ROOT_VIEW_ID))).toContain('        connect supply.pwrOut to sensing.sensor.dataOut;\n')
    // It stays on those ports.
    expect(drawn.model.connections.at(-1)).toMatchObject({ from: 'supply__pwrOut', to: 'sensing__sensor__dataOut' })
    expect(checkWorkspace(drawn)).toEqual([])
  })

  it('follows the definition: a port added there is on the copies too, and goes with it', () => {
    const debug: ModelObject = { id: 'debug', kind: box(ws, 'pwrIn')!.kind, name: 'debug', parent: 'Controller', sysml: { metaclass: 'PortUsage', type: 'DataPort' } }
    const added = keptInheritedFeatures(ws, { ...ws, model: { ...ws.model, objects: [...ws.model.objects, debug] } })
    expect(box(added, 'sensing__controller__debug')?.parent).toBe('sensing__controller')
    expect(box(added, 'controller__debug')?.parent).toBe('controller')
    const removed = keptInheritedFeatures(added, { ...added, model: { ...added.model, objects: added.model.objects.filter((o) => o.id !== 'debug') } })
    expect(box(removed, 'sensing__controller__debug')).toBeUndefined()
    expect(Object.hasOwn(findViewInside(removed, 'Robot')!.positions, 'sensing__controller__debug')).toBe(false)
  })

  it('lets go when the type goes: the copies go, and the lines come back up to the part their chain starts from', () => {
    const untyped = { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (o.id === 'sensing' ? { ...o, sysml: { metaclass: 'PartUsage' as const } } : o)) } }
    const after = keptInheritedFeatures(ws, untyped)
    expect(after.model.objects.filter((o) => o.id.startsWith('sensing__'))).toEqual([])
    expect(after.model.connections.filter((c) => c.sysml?.sourceChain === 'supply.pwrOut').map((c) => c.to)).toEqual(['sensing', 'sensing'])
    expect(after.model.connections.some((c) => c.id.startsWith('sensing__'))).toBe(false)
    // The rest of the workspace stays: the text it was read from among it.
    expect(after.sysmlSources).toBe(ws.sysmlSources)
  })

  it('keeps the same workspace when nothing it inherits changes', () => {
    const moved = { ...ws, views: ws.views.map((v) => ({ ...v })) }
    expect(keptInheritedFeatures(ws, moved)).toBe(moved)
  })

  it('takes a copy for the one it makes whatever the order of its fields: the core writes them in an order of its own', () => {
    const turned = <T extends object>(one: T): T => Object.fromEntries(Object.entries(one).reverse().map(([key, value]) => [key, key === 'sysml' ? turned(value as object) : value])) as T
    const theCores: Workspace = { ...ws, model: { objects: ws.model.objects.map(turned), connections: ws.model.connections.map(turned) } }
    const renamed = { ...theCores, model: { ...theCores.model, objects: theCores.model.objects.map((o) => (o.id === 'supply' ? { ...o, name: 'power' } : o)) } }
    expect(keptInheritedFeatures(theCores, renamed)).toBe(renamed)
  })

  it('stops at a definition that has itself among its parts\' types', () => {
    const LOOP = 'part def Chain {\n    part next : Chain;\n}\npart c : Chain;\n'
    const looped = imported(LOOP)
    expect(looped.model.objects.filter((o) => o.sysml?.inherited !== undefined).map((o) => o.id)).toEqual(['c__next'])
    expect(writeSysmlDiagram(sysmlDiagramOfView(looped, ROOT_VIEW_ID))).toBe(LOOP)
  })

  it('titles a copy with SysML\'s mark of what is inherited', () => {
    expect(sysmlTitle('controller', box(ws, 'sensing__controller')!.sysml)).toBe('^controller : Controller')
    expect(sysmlTitle('pwr', box(ws, 'sensing__sensor__pwr')!.sysml)).toBe('^pwr : ~PowerPort')
    expect(sysmlTitle('sensing', box(ws, 'sensing')!.sysml)).toBe('sensing : Sensing')
  })

  it('refuses an edit of what a part has from its definition, saying where it is changed; moving its card or connecting it is no edit', () => {
    const said = '"controller" is what "sensing" has from its definition "Sensing": change it there.'
    expect(inheritedChangeProblem(ws, { type: 'objectRenamed', object: 'sensing__controller', name: 'ctl' })).toBe(said)
    expect(inheritedChangeProblem(ws, { type: 'objectsRemoved', objects: ['supply', 'sensing__controller'] })).toBe(said)
    expect(inheritedChangeProblem(ws, { type: 'changesApplied', label: 'Two', events: [{ type: 'objectRenamed', object: 'supply', name: 's' }, { type: 'objectFilled', object: 'sensing__controller', colour: 'blue' }] })).toBe(said)
    expect(inheritedChangeProblem(ws, { type: 'objectMovedInto', object: 'pwrIn', into: 'sensing__controller' })).toBe(said)
    // A port of a copy: what the copied part has from its own definition.
    expect(inheritedChangeProblem(ws, { type: 'objectRenamed', object: 'sensing__controller__pwrIn', name: 'p' })).toBe('"pwrIn" is what "controller" has from its definition "Controller": change it there.')
    // A box added inside a copy, on the view inside it.
    const inside = { ...ws, views: [...ws.views, { id: 'inside-copy', scope: 'sensing__controller', positions: {}, connections: [] }] }
    expect(inheritedChangeProblem(inside, { type: 'objectAdded', view: 'inside-copy', kind: 'container', name: 'x' })).toBe(said)
    const robot = findViewInside(ws, 'Robot')!.id
    expect(inheritedChangeProblem(ws, { type: 'objectsMoved', view: robot, moves: [{ object: 'sensing__controller', to: { x: 0, y: 0 } }] })).toBeUndefined()
    expect(inheritedChangeProblem(ws, { type: 'cardsRemoved', view: robot, objects: ['sensing__controller'] })).toBeUndefined()
    expect(inheritedChangeProblem(ws, { type: 'connected', view: robot, from: 'supply__pwrOut', to: 'sensing__sensor__dataOut' })).toBeUndefined()
    expect(inheritedChangeProblem(ws, { type: 'objectRenamed', object: 'controller', name: 'ctl' })).toBeUndefined()
  })

  it('says where a copy comes from: the part that has it and the definition that says it; nothing for a box of its own', () => {
    const from = inheritedFrom(ws, 'sensing__controller')!
    expect([from.copy.name, from.usage?.name, from.definition?.name]).toEqual(['controller', 'sensing', 'Sensing'])
    const port = inheritedFrom(ws, 'sensing__controller__pwrIn')!
    expect([port.usage?.id, port.definition?.name]).toEqual(['sensing__controller', 'Controller'])
    expect(inheritedFrom(ws, 'controller')).toBeUndefined()
    expect(inheritedFrom(ws, 'nothing')).toBeUndefined()
  })

  it('puts a copy\'s ports where its member\'s stand on the card of its definition, the copy as large as that card', () => {
    const defs = findViewInside(ws, 'Robots')!
    const robot = findViewInside(ws, 'Robot')!
    const offset = (view: typeof robot, port: string, owner: string) => ({ x: view.positions[port]!.x - view.positions[owner]!.x, y: view.positions[port]!.y - view.positions[owner]!.y })
    for (const port of ['pwrIn', 'sensorIn']) expect(offset(robot, `sensing__controller__${port}`, 'sensing__controller'), port).toEqual(offset(defs, port, 'Controller'))
    expect(cardSize(robot, 'sensing__controller')).toEqual(cardSize(defs, 'Controller'))
    expect(cardSize(robot, 'sensing__controller__pwrIn')).toEqual(cardSize(defs, 'pwrIn'))
  })

  it('keeps the mark as the form of the data says it: a text, only on a usage or a junction', () => {
    expect(sysmlElementProblem({ metaclass: 'PartUsage', inherited: 'controller' })).toBeUndefined()
    expect(sysmlElementProblem({ metaclass: 'PartUsage', inherited: ' ' })).toBe('it is inherited from nothing')
    expect(sysmlElementProblem({ metaclass: 'PartDefinition', inherited: 'x' })).toMatch(/is inherited$/)
    expect(sysmlConnectionProblem({ metaclass: 'ConnectionUsage', inherited: 'c1' })).toBeUndefined()
    expect(sysmlConnectionProblem({ metaclass: 'Specialization', inherited: 'c1' })).toMatch(/is inherited$/)
    expect(tidySysmlElement({ metaclass: 'PortUsage', inherited: ' p ' })).toEqual({ metaclass: 'PortUsage', inherited: 'p' })
  })
})
