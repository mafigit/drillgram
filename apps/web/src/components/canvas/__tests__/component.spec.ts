import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES } from '../kinds'
import { STRUCTURE_KEY_SIGNS, assemblySign, interfaceSigns, structureKeyParts } from '../componentNodes'
import { RELATIONSHIP_LABEL, emptyUmlForm, endsFormOf, relationshipKindOf, umlFormOf, umlOfForm, umlOfKind } from '../umlForm'
import { endMark } from '../umlEnds'
import { keyList } from '../../../export/key'
import { diagramSvg } from '../../../export/svg'
import type { Scene } from '../../../export/svg'

// UML 8/15 (J109): a component diagram and a composite structure on the canvas, in the key and in
// the picture.

/** Every character is 7 px wide, whatever the font. */
const measure = (text: string) => text.length * 7

describe('the shapes and the form of a component diagram (J109)', () => {
  it('offers a component, an interface and a part in a library of their own, opened for either notation', () => {
    expect(NOTATION_LIBRARY.umlComponent).toBe('UML component')
    expect(NOTATION_LIBRARY.umlCompositeStructure).toBe('UML component')
    expect(SHAPE_LIBRARIES.find((library) => library.name === 'UML component')?.shapes.map((shape) => [shape.label, shape.kind, shape.uml])).toEqual([
      ['Component', 'box', 'Component'],
      ['Interface', 'box', 'Interface'],
      ['Part', 'box', 'Property'],
    ])
    // The UML library stays the class diagram's and the use case diagram's.
    expect(SHAPE_LIBRARIES.find((library) => library.name === 'UML')?.shapes.map((shape) => shape.uml)).not.toContain('Component')
  })

  it('reads a port\'s type, multiplicity and interfaces from its form, and gives them back', () => {
    const form = { ...emptyUmlForm('Port'), type: ' OrdersApi ', multiplicity: '1', provided: 'IOrders, IHealth', required: ' IPay ,' }
    const uml = umlOfForm(form)
    expect(uml).toEqual({ metaclass: 'Port', stereotypes: [], type: 'OrdersApi', multiplicity: '1', provided: ['IOrders', 'IHealth'], required: ['IPay'] })
    expect(umlFormOf({ metaclass: 'Port', type: 'OrdersApi', provided: ['IOrders', 'IHealth'] })).toMatchObject({ type: 'OrdersApi', provided: 'IOrders, IHealth' })
    // A component keeps its compartments, and its interfaces beside them.
    expect(umlOfForm({ ...emptyUmlForm('Component'), required: 'IPay' })).toMatchObject({ metaclass: 'Component', attributes: [], operations: [], required: ['IPay'] })
    // Taken out of the form, the interfaces are gone.
    expect(umlOfForm({ ...umlFormOf({ metaclass: 'Component', provided: ['IOrders'] }), provided: '' })).not.toHaveProperty('provided')
  })

  it('makes a connector, an assembly and a delegation of the kinds the form of a line offers, and reads them back', () => {
    const ends = { ...endsFormOf(undefined), sourceMultiplicity: '1', targetRole: 'api' }
    expect(umlOfKind('AssemblyConnector', ends)).toEqual({ metaclass: 'Connector', source: { multiplicity: '1' }, target: { role: 'api' }, kind: 'assembly' })
    expect(umlOfKind('DelegationConnector', endsFormOf(undefined))).toEqual({ metaclass: 'Connector', source: {}, target: {}, kind: 'delegation' })
    expect(umlOfKind('Connector', endsFormOf(undefined))).toEqual({ metaclass: 'Connector', source: {}, target: {} })
    expect(relationshipKindOf({ metaclass: 'Connector', kind: 'assembly' })).toBe('AssemblyConnector')
    expect(relationshipKindOf({ metaclass: 'Connector', kind: 'delegation' })).toBe('DelegationConnector')
    expect(relationshipKindOf({ metaclass: 'Connector' })).toBe('Connector')
    expect(RELATIONSHIP_LABEL.AssemblyConnector).toBe('Assembly connector')
    // A delegation runs into an open arrow at the part or port that does the work; the others have no mark at their ends.
    expect(endMark({ metaclass: 'Connector', kind: 'delegation' }, 'target')).toBe('arrow')
    expect(endMark({ metaclass: 'Connector', kind: 'delegation' }, 'source')).toBe('none')
    expect(endMark({ metaclass: 'Connector', kind: 'assembly' }, 'target')).toBe('none')
  })
})

describe('the signs of a component diagram (J109)', () => {
  it('draws a port\'s interfaces out of the side away from its box, side by side', () => {
    const signs = interfaceSigns({ width: 24, height: 24 }, { provided: ['IOrders'], required: ['IPay'] }, 'right')
    expect(signs.map((sign) => [sign.name, sign.way])).toEqual([['IOrders', 'provided'], ['IPay', 'required']])
    for (const sign of signs) expect(sign.label.x).toBeGreaterThan(24)
    expect(signs[0]!.ball).toBeDefined()
    expect(signs[1]!.socket).toBeDefined()
    expect(signs[0]!.label.y).not.toBe(signs[1]!.label.y)
    const above = interfaceSigns({ width: 24, height: 24 }, { provided: ['IOrders'] }, 'top')
    expect(above[0]!.ball!.cy).toBeLessThan(0)
  })

  it('draws a box\'s provided interfaces out of its right side, its required ones out of its left', () => {
    const signs = interfaceSigns({ width: 220, height: 120 }, { provided: ['IOrders'], required: ['IPay', 'ILog'] })
    expect(signs.find((sign) => sign.name === 'IOrders')!.ball!.cx).toBeGreaterThan(220)
    for (const name of ['IPay', 'ILog']) expect(signs.find((sign) => sign.name === name)!.label.anchor).toBe('end')
  })

  it('puts an assembly\'s ball in the middle of its line, its socket open towards the target that provides', () => {
    fc.assert(
      fc.property(fc.integer({ min: -500, max: 500 }), fc.integer({ min: -500, max: 500 }), fc.integer({ min: 40, max: 600 }), (x, y, length) => {
        const sign = assemblySign([{ x, y }, { x: x + length, y }])!
        expect(sign.ball.cx).toBeCloseTo(x + length / 2, 0)
        expect(sign.ball.cy).toBeCloseTo(y, 0)
        // The socket's back is on the source's side of the ball.
        const xs = [...sign.socket.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]))
        expect(Math.min(...xs)).toBeLessThan(sign.ball.cx - sign.ball.r)
        expect(Math.max(...xs)).toBeLessThanOrEqual(sign.ball.cx + 0.1)
      }),
    )
    // Along a route with bends: at half its length.
    expect(assemblySign([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }])!.ball).toMatchObject({ cx: 100, cy: 0 })
    // Not under the line's label: the first place along it clear of the label's box.
    const clear = { x: 80, y: -10, width: 40, height: 20 }
    const beside = assemblySign([{ x: 0, y: 0 }, { x: 200, y: 0 }], clear)!.ball
    expect(beside.cx + 10 < clear.x || beside.cx - 10 > clear.x + clear.width).toBe(true)
  })

  it('says each sign in the key, in its order, and draws it there', () => {
    const entries = keyList({ kinds: [], external: false, relationships: false, structure: ['component', 'port', 'provided', 'required', 'assembly', 'delegation'] })
    expect(entries.map((entry) => [entry.id, entry.words])).toEqual([
      ['uml:component', 'Component: «component» and its icon'],
      ['uml:port', "Port: a square on its box's border"],
      ['uml:provided', 'Provided interface'],
      ['uml:required', 'Required interface'],
      ['uml:assembly', 'Assembly connector: ball and socket'],
      ['uml:delegation', 'Delegation connector: «delegate»'],
    ])
    for (const sign of STRUCTURE_KEY_SIGNS) expect(structureKeyParts(sign).length).toBeGreaterThan(0)
  })
})

describe('a component diagram in the picture (J109)', () => {
  const scene: Scene = {
    title: 'Shop',
    cards: [
      { x: 0, y: 0, width: 220, height: 120, name: 'Checkout', kind: 'box', external: false, icons: [], uml: { metaclass: 'Component' } },
      { x: 208, y: 40, width: 24, height: 24, name: 'orders', kind: 'box', external: false, icons: [], uml: { metaclass: 'Port', required: ['IOrders'] }, portSide: 'right' },
      { x: 400, y: 0, width: 220, height: 120, name: 'engine', kind: 'box', external: false, icons: [], uml: { metaclass: 'Property', type: 'Engine', multiplicity: '2' } },
    ],
    connectors: [{ path: 'M 232 52 L 400 52', points: [{ x: 232, y: 52 }, { x: 400, y: 52 }], uml: { metaclass: 'Connector', kind: 'assembly' } }],
    key: { kinds: [], external: false, relationships: false, structure: ['component', 'port', 'assembly'] },
  }
  const doc = () => new DOMParser().parseFromString(diagramSvg(scene, { measure }), 'image/svg+xml')

  it('draws a component with its icon, a port as its square with its name, a part with its type, an assembly\'s ball and socket', () => {
    const svg = doc()
    expect(svg.getElementsByTagName('parsererror')).toHaveLength(0)
    expect(svg.querySelector('[data-uml-card="Checkout"]')).not.toBeNull()
    expect(svg.querySelector('[data-component-icon]')).not.toBeNull()
    expect(svg.querySelector('[data-uml-port="orders"]')?.textContent).toBe('orders')
    expect(svg.querySelector('[data-uml-required="IOrders"]')).not.toBeNull()
    expect([...svg.getElementsByTagName('text')].map((t) => t.textContent)).toContain('engine : Engine [2]')
    expect(svg.querySelector('[data-uml-assembly] circle')).not.toBeNull()
  })
})
