import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ROOT_VIEW_ID, VIEW_NOTATIONS, addObject, applyEvent, connect, diagramOfView, emptyWorkspace, xmiFormat } from '../../index'
import type { Diagram, DiagramLayout, UmlMetaclass, ViewNotation } from '../../index'
// Reading XMI is an entry of its own (J72): importing it puts the reader in place for `xmiFormat.parse`.
import { readXmiDiagram } from '../../xmiReadEntry'
import { CHECKOUT, MACHINE, ORDERS, OVERVIEW, PAYING, PLATFORM, RULES, SALES, SHIPPING, TIMED } from '../../uml/testing/xmiDiagrams'
import { DC_NS, UMLDI_NS, readXmi, xmiFileProblems, xmiProblems } from '../../uml/testing/xmiSchema'
import type { XmiFile, XmlElement } from '../../uml/testing/xmiSchema'

// The layout in XMI (#42): UML's diagram interchange (UMLDI, UML 2.5.1 Annex B; DI and DC of OMG's
// Diagram Definition 1.1), positions and sizes only. Each view a diagram of its kind, each box a
// shape with its bounds, each line an edge between two shapes through the points it is drawn
// along; and read back by the import, which then places the boxes where they stood.

/** Every box of a diagram, its frames too, on a grid: 200 by 100, 60 apart. */
function laidOut(diagram: Diagram): Diagram {
  const ids = [...diagram.elements.map((one) => one.id), ...[diagram.boundary, diagram.enclosing].flatMap((one) => (one ? [one.id] : []))]
  const boxes = Object.fromEntries(ids.map((id, at) => [id, { x: 40 + (at % 3) * 260, y: 40 + Math.floor(at / 3) * 160, width: 200, height: 100 }]))
  return { ...diagram, layout: { boxes, lines: [] } }
}

const diagramsOf = (text: string | XmiFile) => (typeof text === 'string' ? readXmi(text) : text).root.children.filter((one) => one.ns === UMLDI_NS)
const owned = (element: XmlElement): XmlElement[] => element.children.filter((one) => one.local === 'ownedElement').flatMap((one) => [one, ...owned(one)])
const shapes = (diagram: XmlElement) => owned(diagram).filter((one) => one.attributes['xmi:type'] === 'umldi:UMLShape')
const edges = (diagram: XmlElement) => owned(diagram).filter((one) => one.attributes['xmi:type'] === 'umldi:UMLEdge')
const shapeOf = (diagram: XmlElement, element: string) => shapes(diagram).find((one) => one.attributes.modelElement === element)
const boundsOf = (shape: XmlElement | undefined) => {
  const bounds = shape?.children.find((one) => one.local === 'bounds')?.attributes
  return bounds && { x: Number(bounds.x), y: Number(bounds.y), width: Number(bounds.width), height: Number(bounds.height) }
}
const waypoints = (edge: XmlElement | undefined) => (edge?.children ?? []).filter((one) => one.local === 'waypoint').map((one) => ({ x: Number(one.attributes.x), y: Number(one.attributes.y) }))

/** A class diagram: two classes, a line drawn with a bend, a line not drawn, a note stuck on one. */
const SHOP: Diagram = {
  level: 'context',
  title: 'Shop',
  notation: 'umlClass',
  elements: [
    { id: 'Customer', kind: 'box', name: 'Customer', uml: { metaclass: 'Class' } },
    { id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class' } },
    { id: 'hint', kind: 'box', name: 'Check first', shape: 'stickyNote', attachedTo: 'Order' },
  ],
  relationships: [
    { from: 'Customer', to: 'Order', label: 'places', uml: { metaclass: 'Association' } },
    { from: 'Order', to: 'Customer', uml: { metaclass: 'Dependency' } },
  ],
  layout: {
    boxes: {
      Customer: { x: 40, y: 40, width: 200, height: 120 },
      Order: { x: 400, y: 40, width: 200, height: 120 },
      hint: { x: 560, y: 0, width: 120, height: 80.5 },
    },
    lines: [{ from: 'Customer', to: 'Order', points: [{ x: 240, y: 90 }, { x: 320, y: 90 }, { x: 320, y: 110.25 }, { x: 400, y: 110.25 }] }],
  },
}

describe('XMI with its layout (UMLDI)', () => {
  it('writes no diagram when the diagram comes without its layout, as before', () => {
    const { layout: _layout, ...bare } = SHOP
    const text = xmiFormat.serialize(bare)
    expect(text).not.toContain('UMLDI')
    expect(diagramsOf(text)).toEqual([])
  })

  it("declares UMLDI's and DC's namespaces as OMG's files name them, and is valid", () => {
    const text = xmiFormat.serialize(SHOP)
    expect(xmiProblems(text)).toEqual([])
    const root = readXmi(text).root
    expect(root.attributes['xmlns:umldi']).toBe('http://www.omg.org/spec/UML/20161101/UMLDI')
    expect(root.attributes['xmlns:dc']).toBe('http://www.omg.org/spec/DD/20131001/DC')
    expect([UMLDI_NS, DC_NS]).toEqual(['http://www.omg.org/spec/UML/20161101/UMLDI', 'http://www.omg.org/spec/DD/20131001/DC'])
  })

  it('writes the view as a class diagram, each box a shape with its bounds, each line an edge through the points it is drawn along', () => {
    const [diagram, ...more] = diagramsOf(xmiFormat.serialize(SHOP))
    expect(more).toEqual([])
    expect(diagram).toMatchObject({ local: 'UMLClassDiagram', attributes: { name: 'Shop' } })
    // A class diagram shows no element (UMLDI's no_modelElement).
    expect(diagram!.attributes.modelElement).toBeUndefined()
    expect(shapes(diagram!).map((one) => one.attributes.modelElement)).toEqual(['Customer', 'Order', 'hint'])
    expect(boundsOf(shapeOf(diagram!, 'Customer'))).toEqual({ x: 40, y: 40, width: 200, height: 120 })
    expect(boundsOf(shapeOf(diagram!, 'hint'))).toEqual({ x: 560, y: 0, width: 120, height: 80.5 })
    expect(shapeOf(diagram!, 'Customer')!.children.find((one) => one.local === 'bounds')!.attributes['xmi:type']).toBe('dc:Bounds')

    const [places, uses] = edges(diagram!)
    expect(places!.attributes).toMatchObject({ modelElement: 'Customer.to.Order', source: shapeOf(diagram!, 'Customer')!.attributes['xmi:id'], target: shapeOf(diagram!, 'Order')!.attributes['xmi:id'] })
    expect(waypoints(places)).toEqual(SHOP.layout!.lines[0]!.points)
    expect(places!.children.find((one) => one.local === 'waypoint')!.attributes['xmi:type']).toBe('dc:Point')
    // A line not drawn runs from the middle of one box towards the other's, from outline to outline.
    expect(uses!.attributes).toMatchObject({ modelElement: 'Order.to.Customer', source: shapeOf(diagram!, 'Order')!.attributes['xmi:id'], target: shapeOf(diagram!, 'Customer')!.attributes['xmi:id'] })
    expect(waypoints(uses)).toEqual([{ x: 400, y: 100 }, { x: 240, y: 100 }])
    // Positions and sizes only: no styles, no labels.
    expect(owned(diagram!).some((one) => /Label|Style/.test(one.attributes['xmi:type'] ?? ''))).toBe(false)
  })

  it('writes each notation as the diagram UMLDI has for it, showing its behaviour where its kind asks for one', () => {
    const model = (text: string) => readXmi(text).byId
    const kindOf = (diagram: Diagram) => {
      const text = xmiFormat.serialize(laidOut(diagram))
      expect(xmiProblems(text), diagram.title).toEqual([])
      const [written] = diagramsOf(text)
      const shown = written?.attributes.modelElement
      return { type: written?.local, kind: written?.attributes.kind, shows: shown === undefined ? undefined : model(text).get(shown)?.attributes['xmi:type'] ?? shown }
    }
    expect(kindOf(CHECKOUT)).toEqual({ type: 'UMLUseCaseDiagram', kind: undefined, shows: undefined })
    expect(kindOf(MACHINE)).toEqual({ type: 'UMLStateMachineDiagram', kind: undefined, shows: 'uml:StateMachine' })
    expect(kindOf(SHIPPING)).toEqual({ type: 'UMLActivityDiagram', kind: undefined, shows: 'uml:Activity' })
    expect(kindOf(PAYING)).toEqual({ type: 'UMLInteractionDiagram', kind: 'sequence', shows: 'uml:Interaction' })
    expect(kindOf(ORDERS)).toEqual({ type: 'UMLCompositeStructureDiagram', kind: undefined, shows: 'uml:Component' })
    expect(kindOf(PLATFORM)).toEqual({ type: 'UMLDeploymentDiagram', kind: undefined, shows: undefined })
    expect(kindOf(SALES)).toEqual({ type: 'UMLPackageDiagram', kind: undefined, shows: undefined })
    expect(kindOf(RULES)).toEqual({ type: 'UMLClassDiagram', kind: undefined, shows: undefined })
    // An interaction overview is an interaction diagram when the file has its interaction, else the activity it is drawn as.
    expect([
      { type: 'UMLInteractionDiagram', kind: 'overview', shows: 'uml:Interaction' },
      { type: 'UMLActivityDiagram', kind: undefined, shows: 'uml:Activity' },
    ]).toContainEqual(kindOf(OVERVIEW))
    const one = (notation: ViewNotation | undefined, metaclass?: UmlMetaclass): Diagram => ({
      level: 'context',
      title: 'One',
      notation,
      elements: [{ id: 'a', kind: 'box', name: 'a', ...(metaclass && { uml: { metaclass } }) }],
      relationships: [],
    })
    expect(kindOf(one('umlComponent', 'Component'))).toEqual({ type: 'UMLComponentDiagram', kind: undefined, shows: undefined })
    expect(kindOf(one('umlObject', 'InstanceSpecification'))).toEqual({ type: 'UMLObjectDiagram', kind: undefined, shows: undefined })
    expect(kindOf(one('umlProfile', 'Stereotype'))).toEqual({ type: 'UMLProfileDiagram', kind: undefined, shows: undefined })
    // C4 is written as classes with stereotypes: a class diagram.
    expect(kindOf(one(undefined))).toEqual({ type: 'UMLClassDiagram', kind: undefined, shows: undefined })
    expect(kindOf(one('c4'))).toEqual({ type: 'UMLClassDiagram', kind: undefined, shows: undefined })
    // A communication diagram has its interaction in no file yet: its lifelines and links are instances, an object diagram.
    expect(kindOf(one('umlCommunication'))).toEqual({ type: 'UMLObjectDiagram', kind: undefined, shows: undefined })
    // A state machine diagram with no state has no state machine to show: what is drawn is classes.
    expect(kindOf(one('umlState'))).toEqual({ type: 'UMLClassDiagram', kind: undefined, shows: undefined })
  })

  it('keeps the prefixes of UMLDI and DC from the profiles of the workspace', () => {
    let ws = emptyWorkspace()
    for (const profile of ['umldi', 'dc']) ws = applyEvent(ws, { type: 'stereotypeDefined', profile, stereotype: `S_${profile}`, extends: ['Class'], tags: [] })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Order', { uml: { metaclass: 'Class', stereotypes: ['S_umldi', 'S_dc'] } })
    const written = diagramOfView(ws, ROOT_VIEW_ID)
    const text = xmiFormat.serialize(laidOut(written))
    expect(xmiProblems(text)).toEqual([])
    const root = readXmi(text).root
    expect([root.attributes['xmlns:umldi'], root.attributes['xmlns:dc']]).toEqual([UMLDI_NS, DC_NS])
    expect(diagramsOf(text)).toHaveLength(1)
  })

  it('writes no layout of a timing diagram', () => {
    const text = xmiFormat.serialize(laidOut(TIMED))
    expect(xmiProblems(text)).toEqual([])
    expect(diagramsOf(text)).toEqual([])
  })

  it("puts a port on its box's border as a shape inside its box's shape, and the parts of a frame inside the frame's shape", () => {
    const diagram = diagramsOf(xmiFormat.serialize(laidOut(ORDERS)))[0]!
    const parentOf = (element: string) => shapeOf(diagram, element)!.parent
    const frame = shapeOf(diagram, 'Orders')!
    expect(frame.parent).toBe(diagram)
    for (const member of ['web', 'engine', 'store']) expect(parentOf(member), member).toBe(frame)
    expect(parentOf('shaft')).toBe(shapeOf(diagram, 'engine'))
    expect(parentOf('bill')).toBe(shapeOf(diagram, 'Billing'))
    expect(parentOf('Billing')).toBe(diagram)
    // The line to the frame's port runs to the port's shape.
    const delegation = edges(diagram).find((one) => one.attributes.modelElement === 'web.to.engine')!
    expect(delegation.attributes).toMatchObject({ source: shapeOf(diagram, 'web')!.attributes['xmi:id'], target: shapeOf(diagram, 'engine')!.attributes['xmi:id'] })
  })

  it('writes the frame of the box the view is inside, and the box around it, as shapes of those boxes', () => {
    const inside: Diagram = laidOut({
      level: 'component',
      title: 'Api',
      elements: [
        { id: 'web', kind: 'container', name: 'Web' },
        { id: 'auth', kind: 'component', name: 'Auth' },
      ],
      relationships: [{ from: 'web', to: 'Api', label: 'Calls' }],
      boundary: { id: 'Api', kind: 'container', name: 'API', members: ['auth'] },
      enclosing: { id: 'Shop', kind: 'softwareSystem', name: 'Shop', members: ['web'] },
    })
    const text = xmiFormat.serialize(inside)
    expect(xmiProblems(text)).toEqual([])
    const diagram = diagramsOf(text)[0]!
    expect(shapeOf(diagram, 'Shop')!.parent).toBe(diagram)
    expect(shapeOf(diagram, 'Api')!.parent).toBe(shapeOf(diagram, 'Shop'))
    expect(shapeOf(diagram, 'web')!.parent).toBe(shapeOf(diagram, 'Shop'))
    expect(shapeOf(diagram, 'auth')!.parent).toBe(shapeOf(diagram, 'Api'))
    expect(boundsOf(shapeOf(diagram, 'Api'))).toEqual(inside.layout!.boxes.Api)
    expect(edges(diagram)[0]!.attributes.target).toBe(shapeOf(diagram, 'Api')!.attributes['xmi:id'])
  })

  it("writes a sequence diagram's lifelines as shapes, its messages as edges between them, its fragments as shapes", () => {
    const layout: DiagramLayout = {
      boxes: { bank: { x: 40, y: 40, width: 120, height: 60 }, shop: { x: 220, y: 40, width: 120, height: 60 }, audit: { x: 400, y: 200, width: 120, height: 60 } },
      lines: [],
      lifelines: { bank: { x: 40, y: 40, width: 120, height: 500 }, shop: { x: 220, y: 40, width: 120, height: 500 }, audit: { x: 400, y: 200, width: 120, height: 200 } },
      messages: {
        m1: [{ x: 100, y: 140 }, { x: 280, y: 140 }],
        m2: [{ x: 280, y: 200 }, { x: 100, y: 200 }],
        m4: [{ x: 280, y: 230 }, { x: 400, y: 230 }],
      },
      fragments: { f1: { x: 20, y: 170, width: 520, height: 80 } },
    }
    const text = xmiFormat.serialize({ ...PAYING, layout })
    expect(xmiProblems(text)).toEqual([])
    const model = readXmi(text).byId
    const diagram = diagramsOf(text)[0]!
    const lifeline = (box: string) => shapes(diagram).find((one) => model.get(one.attributes.modelElement ?? '')?.attributes['xmi:type'] === 'uml:Lifeline' && model.get(one.attributes.modelElement!)?.attributes.name === PAYING.elements.find((e) => e.id === box)!.name)
    expect(boundsOf(lifeline('shop'))).toEqual(layout.lifelines!.shop)
    // The lifelines' heads are the lifelines: no shape of their boxes besides.
    expect(shapes(diagram).filter((one) => ['bank', 'shop', 'audit'].includes(one.attributes.modelElement ?? ''))).toEqual([])
    const messages = edges(diagram).filter((one) => model.get(one.attributes.modelElement ?? '')?.attributes['xmi:type'] === 'uml:Message')
    expect(messages.map((one) => model.get(one.attributes.modelElement!)!.attributes.name)).toEqual(['pay(5)', 'ok', 'new'])
    expect(messages[0]!.attributes).toMatchObject({ source: lifeline('bank')!.attributes['xmi:id'], target: lifeline('shop')!.attributes['xmi:id'] })
    expect(waypoints(messages[1])).toEqual(layout.messages!.m2)
    const fragment = shapes(diagram).find((one) => model.get(one.attributes.modelElement ?? '')?.attributes['xmi:type'] === 'uml:CombinedFragment')
    expect(boundsOf(fragment)).toEqual(layout.fragments!.f1)
  })

  it('writes the frames of an activity that are partitions as shapes of them', () => {
    const lanes: Diagram = {
      ...SHIPPING,
      frames: [{ id: 'lane', name: 'Warehouse', style: 'umlPartition', members: ['Ship', 'Parcel'] }],
    }
    const text = xmiFormat.serialize({ ...laidOut(lanes), layout: { ...laidOut(lanes).layout!, boxes: { ...laidOut(lanes).layout!.boxes, lane: { x: 0, y: 0, width: 900, height: 400 } } } })
    expect(xmiProblems(text)).toEqual([])
    const model = readXmi(text).byId
    const partition = shapes(diagramsOf(text)[0]!).find((one) => model.get(one.attributes.modelElement ?? '')?.attributes['xmi:type'] === 'uml:ActivityPartition')
    expect(boundsOf(partition)).toEqual({ x: 0, y: 0, width: 900, height: 400 })
  })
})

describe('XMI with its layout read back', () => {
  it('places each box where its own file says it stood, with its size, and says the layout is UMLDI', () => {
    const read = readXmiDiagram(xmiFormat.serialize(SHOP))
    expect(read.places).toEqual(SHOP.layout!.boxes)
    expect(read.report).toMatchObject({ flavour: 'Drillgram', layout: 'umldi', notes: [] })
    // The diagram itself is the one written, without its layout.
    const { layout: _layout, ...bare } = SHOP
    expect(read.diagram).toEqual(bare)
  })

  it('keeps the boxes of its own file without layout unplaced, as before', () => {
    const { layout: _layout, ...bare } = SHOP
    const read = readXmiDiagram(xmiFormat.serialize(bare))
    expect(read.places).toEqual({})
    expect(read.report.layout).toBe('none')
  })

  it('puts back the positions of any diagram it wrote, of any notation but timing (property)', () => {
    const notations = VIEW_NOTATIONS.filter((one) => one !== 'umlTiming')
    const metaclasses: UmlMetaclass[] = ['Class', 'Interface', 'Component', 'Actor', 'UseCase', 'Node', 'Artifact', 'State', 'Action', 'InstanceSpecification']
    const coordinate = fc.oneof(fc.integer({ min: -2000, max: 4000 }), fc.integer({ min: -200000, max: 400000 }).map((n) => n / 100))
    const size = fc.integer({ min: 1, max: 60000 }).map((n) => n / 100)
    const diagram = fc.integer({ min: 1, max: 6 }).chain((count) => {
      const ids = Array.from({ length: count }, (_, at) => `b${at}`)
      return fc.record({
        notation: fc.option(fc.constantFrom(...notations), { nil: undefined }),
        metaclass: fc.array(fc.option(fc.constantFrom(...metaclasses), { nil: undefined }), { minLength: count, maxLength: count }),
        boxes: fc.array(fc.record({ x: coordinate, y: coordinate, width: size, height: size }), { minLength: count, maxLength: count }),
        lines: fc.array(fc.tuple(fc.constantFrom(...ids), fc.constantFrom(...ids), fc.boolean(), fc.array(fc.record({ x: coordinate, y: coordinate }), { minLength: 2, maxLength: 4 })), { maxLength: 4 }),
      }).map(({ notation, metaclass, boxes, lines }): Diagram => ({
        level: 'context',
        title: 'Any',
        ...(notation && { notation }),
        elements: ids.map((id, at) => ({ id, kind: 'box' as const, name: id, ...(metaclass[at] && { uml: { metaclass: metaclass[at]! } }) })),
        relationships: lines.map(([from, to]) => ({ from, to })),
        layout: {
          boxes: Object.fromEntries(ids.map((id, at) => [id, boxes[at]!])),
          lines: lines.flatMap(([from, to, drawn, points]) => (drawn ? [{ from, to, points }] : [])),
        },
      }))
    })
    fc.assert(
      fc.property(diagram, (d) => {
        const text = xmiFormat.serialize(d)
        // Read once for the check and the diagrams in it: a third reading of every file is a
        // third of the test's time, and CI's runner is some 2.5 times slower than a laptop (#43).
        const file = readXmi(text)
        expect(xmiFileProblems(file)).toEqual([])
        expect(readXmiDiagram(text).places).toEqual(d.layout!.boxes)
        const written = diagramsOf(file)[0]!
        expect(edges(written)).toHaveLength(d.relationships.length)
      }),
      { numRuns: 200 },
    )
    // A second of work alone, over the usual 5 s on a machine with twice as many processes as it
    // has cores (#119).
  }, 30_000)
})

describe('diagramOfView with what the canvas draws', () => {
  it('gives the layout by the ids of the diagram, those made unique too', () => {
    let w = emptyWorkspace()
    w = addObject(w, ROOT_VIEW_ID, 'softwareSystem', 'Shop')
    w = addObject(w, ROOT_VIEW_ID, 'softwareSystem', 'shop')
    w = connect(w, ROOT_VIEW_ID, 'Shop', 'shop', 'Copies')
    const drawn: DiagramLayout = {
      boxes: { Shop: { x: 40, y: 40, width: 200, height: 100 }, shop: { x: 400, y: 40, width: 200, height: 100 } },
      lines: [{ from: 'Shop', to: 'shop', points: [{ x: 240, y: 90 }, { x: 400, y: 90 }] }],
    }
    const diagram = diagramOfView(w, ROOT_VIEW_ID, drawn)
    expect(diagram.layout).toEqual({
      boxes: { Shop: drawn.boxes.Shop, shop2: drawn.boxes.shop },
      lines: [{ from: 'Shop', to: 'shop2', points: drawn.lines[0]!.points }],
    })
    // Without what is drawn, as before: no layout.
    expect(diagramOfView(w, ROOT_VIEW_ID)).not.toHaveProperty('layout')
  })
})
