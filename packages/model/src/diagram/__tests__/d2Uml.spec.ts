import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { d2Format } from '../d2'
import type { Diagram, DiagramElement, Relationship } from '../model'
import { CONNECTOR_KINDS, ELEMENT_PARTS, PSEUDOSTATE_KINDS, UML_CONNECTION_METACLASSES, UML_METACLASSES, tidyUmlConnection, tidyUmlElement, transitionLabel, type UmlConnection } from '../../uml'
import { ACCOUNTS, CHECKOUT, MACHINE, ORDERS, OVERVIEW, PLATFORM, RULES, SALES, SHIPPING } from '../../uml/testing/xmiDiagrams'

// What D2 keeps of the UML data (issue #42, "D2 loses some UML data"): it draws what it can (a
// keyword or a stereotype over a name, a port's type, an object's classifier and slots, a
// constraint's text, a line's keyword and guard, its arrowheads and dash, a node in 3D) and keeps
// the rest in comments, which D2 does not draw: `# UML <metaclass>` and `# UML {…}`, the parts the
// rest of the block does not say. So the D2 of a view reads back as the view.

/** The shapes D2 has, and a sticky note (#43, a page); any other is drawn as a plain box and comes back as one, as for any box. */
const D2_SHAPES = new Set(['cylinder', 'queue', 'document', 'hexagon', 'diamond', 'circle', 'stadium', 'parallelogram', 'cloud', 'page', 'folder', 'step', 'callout', 'storedData', 'text', 'table', 'stickyNote'])

/**
 * A diagram as D2 keeps it: the boundary and the frames of the view (#44), no box `inside` another,
 * no region, no shape D2 has not. Where a note or a port is stuck, and the constraints on a line,
 * it keeps (#43).
 */
function asKept(diagram: Diagram): Diagram {
  const { profiles: _profiles, ...rest } = diagram
  return {
    ...rest,
    elements: diagram.elements.map(({ inside: _inside, region: _region, shape, ...element }): DiagramElement => ({
      ...element,
      ...(shape !== undefined && D2_SHAPES.has(shape) && { shape }),
    })),
  }
}

const roundTrip = (diagram: Diagram) => d2Format.parse(d2Format.serialize(diagram))

describe('the diagrams of every UML slice in D2', () => {
  it.each([
    ['a use case diagram', CHECKOUT],
    ['a state machine', MACHINE],
    ['an activity', SHIPPING],
    ['a composite structure', ORDERS],
    ['a deployment diagram with objects', { ...PLATFORM, level: 'context' } as Diagram],
    ['a package diagram', SALES],
    ['constraints and an object', RULES],
    ['a constraint on an association', ACCOUNTS],
    ['an interaction overview', OVERVIEW],
  ])('reads back %s as it was written', (_what, diagram) => {
    const kept = asKept(diagram)
    expect(roundTrip(kept)).toEqual(kept)
    expect(d2Format.serialize(d2Format.parse(d2Format.serialize(kept)))).toBe(d2Format.serialize(kept))
  })
})

describe('what D2 draws of UML', () => {
  it('says the keyword of a line, as the canvas does: «include», «extend» with its extension point', () => {
    const text = d2Format.serialize(asKept(CHECKOUT))
    expect(text).toContain('"Shop"."Pay" -> "Shop"."Login": "«include»" {\n  # UML Include\n  target-arrowhead: {shape: arrow}\n  style.stroke-dash: 5\n}\n')
    expect(text).toContain('"Shop"."Voucher" -> "Shop"."Pay": "«extend» (Discount)\\nwith a voucher" {\n  # UML Extend, extension point Discount\n')
  })

  it('says what a box that is no class is, and keeps it: an actor, a use case, a pseudostate, the frame around', () => {
    const text = d2Format.serialize(asKept(CHECKOUT))
    expect(text).toContain('"Clerk": "Clerk\\n[Person]" {\n  shape: c4-person\n  # UML Actor\n  style:')
    expect(text).toContain('"Pay": "Pay" {\n    shape: circle\n    # UML UseCase\n    style:')
    expect(text).toContain('"Shop": "Shop\\n[Container]" {\n  style: {fill: transparent; stroke: "#666666"; stroke-dash: 4; font-color: "#444444"}\n  # UML Component\n')
    expect(d2Format.serialize(asKept(MACHINE))).toContain('"Start": "Start" {\n  # UML Pseudostate\n  # UML {"kind":"initial"}\n  style:')
  })

  it("writes an activity's guard in brackets, and a flow that interrupts with a lightning over its label (#43)", () => {
    // Without its frames, whose blocks D2 names its nodes through (#44).
    const { frames: _frames, ...plain } = SHIPPING
    const text = d2Format.serialize(plain)
    expect(text).toContain('"Paid" -> "Ship": "[paid]" {\n  # UML ControlFlow\n  # UML {"guard":"paid"}\n  target-arrowhead: {shape: arrow}\n}\n')
    expect(text).toContain('"Take" -> "End": "⚡\\ncancel" {\n  # UML ControlFlow\n  # UML {"interrupting":true}\n  target-arrowhead: {shape: arrow}\n}\n')
    expect(roundTrip(plain).relationships.find((r) => r.from === 'Take' && r.to === 'End')).toEqual({ from: 'Take', to: 'End', label: 'cancel', uml: { metaclass: 'ControlFlow', interrupting: true } })
    expect(text).toContain('"Ship" -> "Parcel": "parcel" {\n  # UML ObjectFlow\n  target-arrowhead: {shape: arrow}\n  style.stroke-dash: 5\n}\n')
  })

  it("writes a port and a part with their types, keeps a port's box, its interfaces and a connector's kind", () => {
    const text = d2Format.serialize(ORDERS)
    expect(text).toContain('"web": "web : Http" {\n    # UML Port\n    # UML {"type":"Http","provided":["IOrders"]}\n    style:')
    expect(text).toContain('"engine": "engine : Engine [2]" {\n    # UML Property\n    # UML {"type":"Engine","multiplicity":"2"}\n')
    expect(text).toContain('"bill": "bill" {\n  # UML Port\n  # UML port of Billing\n  style:')
    expect(text).toContain('"Billing": "«component»\\nBilling" {\n  shape: class\n  # UML {"required":["IOrders"]}\n  style:')
    expect(text).toContain('"Orders"."web" -> "Orders"."engine": "«delegate»" {\n  # UML Connector\n  # UML {"kind":"delegation"}\n  target-arrowhead: {shape: arrow}\n}\n')
    // An assembly's own line is kept but not drawn: it is drawn through its ball and socket (#44).
    expect(text).toContain('"Orders"."engine" -- "Orders"."store": "stores" {\n  # UML Connector\n  # UML {"kind":"assembly"}\n  style.opacity: 0\n}\n')
  })

  it("writes an object's classifier and slots, a node in 3D, and a deployment's lines dashed with their keyword", () => {
    const text = d2Format.serialize({ ...PLATFORM, level: 'context' })
    expect(text).toContain('"order1": "order1 : Order\\ntotal = 42" {\n  # UML InstanceSpecification\n  # UML {"classifier":"Order","slots":[{"feature":"total","value":"42"}]}\n')
    expect(text).toContain('"Server": "Server\\n[Deployment Node]" {\n  # UML Node\n  style: {fill: "#ffffff"; stroke: "#888888"; font-color: "#000000"; 3d: true}\n')
    expect(text).toContain('"Jvm": "«executionEnvironment»\\nJVM\\n[Deployment Node]" {\n  # UML ExecutionEnvironment\n')
    expect(text).toContain('"jar" -> "Order": "«manifest»" {\n  # UML Manifestation\n  target-arrowhead: {shape: arrow}\n  style.stroke-dash: 5\n}\n')
    expect(text).toContain('"ann" -- "order1": "places" {\n  # UML Link\n  # UML {"association":"places"}\n}\n')
  })

  it('draws an interface a box provides as a lollipop beside it, drawn only: a small circle, its name under it (#43)', () => {
    const text = d2Format.serialize(ORDERS)
    expect(text).toContain('"Orders"."web" -- "Orders"."web-provides-1": {\n  # UML drawn only\n}\n')
    expect(text).toContain('  "web-provides-1": "IOrders" {\n    shape: circle\n    width: 16\n    height: 16\n    label.near: outside-bottom-center\n    # UML drawn only\n    style: {fill: "#ffffff"; stroke: "#666666"}\n  }\n')
    // A port that provides it keeps it in its comment, which is what is read back.
    expect(text).toContain('# UML {"type":"Http","provided":["IOrders"]}')
    expect(roundTrip(ORDERS)).toEqual(ORDERS)
  })

  it('draws an interface a box requires as a socket beside it, drawn only: a half circle, its name under it (#44)', () => {
    const text = d2Format.serialize(ORDERS)
    // D2 has no half circle of its own: an image of one, in the file, opening away from the box.
    const socket = /\n"Billing-requires-1": "IOrders" \{\n {2}shape: image\n {2}icon: "data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)"\n {2}width: 16\n {2}height: 16\n {2}label\.near: outside-bottom-center\n {2}# UML drawn only\n\}\n/.exec(text)
    expect(socket).not.toBeNull()
    expect(atob(socket![1]!)).toContain('<path d="M10 2A6 6 0 0 1 10 14"')
    // The socket stands left of its box, as the canvas draws it: D2 lays a line out from left to right.
    expect(text).toContain('"Billing-requires-1" -- "Billing": {\n  # UML drawn only\n}\n')
    // The comment keeps it, which is what is read back.
    expect(text).toContain('# UML {"required":["IOrders"]}')
    expect(roundTrip(ORDERS)).toEqual(ORDERS)
  })

  it('draws an assembly as a ball in a socket in the middle of its line, its own line kept but not drawn (#44)', () => {
    const text = d2Format.serialize(ORDERS)
    const joint = /\n {2}"engine-assembly-1": "" \{\n {4}shape: image\n {4}icon: "data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)"\n {4}width: 20\n {4}height: 16\n {4}# UML drawn only\n {2}\}\n/.exec(text)
    expect(joint).not.toBeNull()
    // The socket the source's, which requires, open towards the ball, the target's, which provides.
    expect(atob(joint![1]!)).toContain('<path d="M10 2A6 6 0 0 0 10 14"')
    expect(atob(joint![1]!)).toContain('<circle cx="14" cy="8" r="4.5"')
    expect(text).toContain('"Orders"."engine" -- "Orders"."engine-assembly-1": {\n  # UML drawn only\n}\n')
    expect(text).toContain('"Orders"."engine-assembly-1" -- "Orders"."store": "stores" {\n  # UML drawn only\n}\n')
    expect(text).toContain('"Orders"."engine" -- "Orders"."store": "stores" {\n  # UML Connector\n  # UML {"kind":"assembly"}\n  style.opacity: 0\n}\n')
    expect(roundTrip(ORDERS)).toEqual(ORDERS)
  })

  // A picture cannot turn with its line (#45). D2's layouts (dagre, ELK) run every line from its
  // first box to its second, left to right, and turn a line round only where it closes a cycle:
  // the ball and socket faced the wrong way where two boxes require each other, or where a line
  // runs back. Here every assembly is written as no cycle passes through it, and its picture faces
  // its ends as they are written.
  const component = (id: string, required?: string[]): DiagramElement => ({ id, kind: 'box', name: id, uml: { metaclass: 'Component', ...(required && { required }) } })
  const assembly = (from: string, to: string, label?: string, ends: Partial<Pick<UmlConnection, 'source' | 'target'>> = {}): Relationship => ({ from, to, ...(label !== undefined && { label }), uml: { metaclass: 'Connector', kind: 'assembly', ...ends } })
  const dependency = (from: string, to: string): Relationship => ({ from, to, uml: { metaclass: 'Dependency' } })
  const cycles: [string, Diagram][] = [
    ['two boxes that require each other', { level: 'container', notation: 'umlComponent', elements: [component('Shop'), component('Stock')], relationships: [assembly('Shop', 'Stock', 'reserve'), assembly('Stock', 'Shop', 'notify')] }],
    ['an assembly and a line back', { level: 'container', notation: 'umlComponent', elements: [component('Stock'), component('Shop')], relationships: [assembly('Shop', 'Stock', 'reserve'), dependency('Stock', 'Shop')] }],
  ]

  it.each(cycles)('draws the ball and socket of %s on no cycle, facing its line (#45)', (_what, diagram) => {
    const text = d2Format.serialize(diagram)
    expect(jointsOnACycle(text)).toEqual([])
    expect(jointsFacingAway(text)).toEqual([])
    expect(roundTrip(diagram)).toEqual(diagram)
    expect(d2Format.serialize(roundTrip(diagram))).toBe(text)
  })

  it('draws a socket on no cycle, left of its box, whatever its box is joined to (#45)', () => {
    const text = d2Format.serialize({ level: 'container', notation: 'umlComponent', elements: [component('Shop', ['IStock']), component('Stock', ['IShop'])], relationships: [dependency('Shop', 'Stock'), dependency('Stock', 'Shop')] })
    const graph = layoutGraph(text)
    for (const socket of ['"Shop-requires-1"', '"Stock-requires-1"']) {
      expect(graph.get(socket)).toHaveLength(1)
      expect([...graph.values()].some((to) => to.includes(socket))).toBe(false)
    }
  })

  it('draws any assembly on no cycle and facing its line where the other lines make none, and reads it back (#45)', () => {
    const ids = ['A', 'B', 'C', 'D']
    const end = fc.constantFrom(undefined, { multiplicity: '1' }, { multiplicity: '*' })
    fc.assert(
      fc.property(
        fc.shuffledSubarray(ids, { minLength: 2 }),
        fc.array(fc.tuple(fc.nat(3), fc.nat(3), end, end, fc.boolean()), { maxLength: 5 }),
        fc.array(fc.tuple(fc.nat(3), fc.nat(3)), { maxLength: 3 }),
        (order, assemblies, lines) => {
          const at = (i: number) => order[i % order.length]!
          // The other lines run one way only, down the elements' order: they make no cycle of their own.
          const back = lines.map(([a, b]) => [a % order.length, b % order.length]).map(([a, b]) => [Math.min(a!, b!), Math.max(a!, b!)] as const).filter(([a, b]) => a !== b)
          const diagram: Diagram = {
            level: 'container',
            notation: 'umlComponent',
            elements: order.map((id) => component(id)),
            relationships: [
              ...assemblies.filter(([a, b]) => at(a) !== at(b)).map(([a, b, source, target, named]) => assembly(at(a), at(b), named ? 'uses' : undefined, { ...(source && { source }), ...(target && { target }) })),
              ...back.map(([a, b]) => dependency(order[b]!, order[a]!)),
            ],
          }
          const text = d2Format.serialize(diagram)
          expect(jointsOnACycle(text)).toEqual([])
          expect(jointsFacingAway(text)).toEqual([])
          expect(roundTrip(diagram)).toEqual(diagram)
        },
      ),
    )
  })

  it("draws an activity's partitions and interruptible regions as containers around their nodes, and reads them back (#44)", () => {
    const text = d2Format.serialize(SHIPPING)
    expect(text).toContain('\n"frame-sales": "Sales" {\n  # UML frame umlPartition\n  style: {fill: transparent; stroke: "#666666"; font-color: "#444444"}\n')
    // A region inside a partition, dashed and rounded as UML draws one.
    expect(text).toContain('\n  "frame-cancel": "Cancel" {\n    # UML frame umlInterruptibleRegion\n    style: {fill: transparent; stroke: "#666666"; stroke-dash: 4; border-radius: 12; font-color: "#444444"}\n    "Take": "Take order" {\n')
    expect(text).toContain('"Begin" -> "frame-sales"."frame-cancel"."Take": {\n')
    expect(text).toContain('"frame-sales"."frame-cancel"."Take" -> "frame-sales"."Paid": {\n')
    expect(roundTrip(SHIPPING)).toEqual(SHIPPING)
  })

  it('reads back any frames of a view, one inside another, plain or styled, in a boundary or not (#44)', () => {
    const ids = ['A', 'B', 'C', 'D', 'E']
    const frame = fc.record({ style: fc.constantFrom(undefined, 'umlPartition', 'umlInterruptibleRegion', 'awsVpc' as const), parent: fc.option(fc.nat(3), { nil: undefined }), name: fc.constantFrom('Lane', 'Zone 1', 'Ä "q"') })
    fc.assert(
      fc.property(fc.array(frame, { minLength: 1, maxLength: 4 }), fc.array(fc.option(fc.nat(3), { nil: undefined }), { minLength: 5, maxLength: 5 }), fc.boolean(), (given, homes, bounded) => {
        // Each frame stands in one before it, outer frames first; each element in one frame at most.
        const frames = given.map((f, at) => ({
          id: `g${at + 1}`,
          name: f.name,
          ...(f.style !== undefined && { style: f.style }),
          ...(f.parent !== undefined && f.parent < at && { parent: `g${f.parent + 1}` }),
          members: ids.filter((_, i) => homes[i] === at),
        }))
        const diagram: Diagram = {
          level: bounded ? 'container' : 'context',
          elements: ids.map((id) => ({ id, kind: 'box' as const, name: id, uml: { metaclass: 'Action' as const } })),
          relationships: [{ from: 'A', to: 'E', uml: { metaclass: 'ControlFlow' } }],
          frames,
          ...(bounded && { boundary: { id: 'Act', kind: 'container' as const, name: 'Act', members: ids } }),
        }
        const read = roundTrip(diagram)
        // Written where their first element stands, the frames come back in another order, outer frames first still.
        expect([...(read.frames ?? [])].sort((a, b) => a.id.localeCompare(b.id))).toEqual(frames)
        read.frames!.forEach((f, at) => expect(f.parent === undefined || read.frames!.slice(0, at).some((outer) => outer.id === f.parent)).toBe(true))
        expect([...read.elements].sort((a, b) => a.id.localeCompare(b.id))).toEqual(diagram.elements)
        expect(read.relationships).toEqual(diagram.relationships)
        expect(read.boundary?.members.slice().sort()).toEqual(diagram.boundary?.members)
        expect(d2Format.serialize(read)).toBe(d2Format.serialize(diagram))
      }),
    )
  })

  it('writes a private import as «access», and a constraint in braces', () => {
    expect(d2Format.serialize(SALES)).toContain('"Billing" -> "Util": "«access»" {\n  # UML PackageImport\n  # UML {"visibility":"private"}\n  target-arrowhead: {shape: arrow}\n  style.stroke-dash: 5\n}\n')
    expect(d2Format.serialize(RULES)).toContain('"adult": "adult\\n{inv adult: self.age >= 0}" {\n  shape: page\n  # UML Constraint\n')
  })

  it('draws a constraint as a note, a page, joined to its box by a dashed line, and keeps where it is stuck (#43)', () => {
    const text = d2Format.serialize(RULES)
    expect(text).toContain('"adult": "adult\\n{inv adult: self.age >= 0}" {\n  shape: page\n  # UML Constraint\n  # UML {"specification":"inv adult: self.age >= 0"}\n  # UML note on Person\n  style:')
    expect(text).toContain('"free": "context Person inv: self.age < 200\\n{context Person\\n  inv: self.age < 200}" {\n  shape: page\n  # UML Constraint\n  # UML {"specification":"context Person\\n  inv: self.age < 200"}\n  # UML note\n  style:')
    expect(text).toContain('"adult" -- "Person": {\n  # UML drawn only\n  style.stroke-dash: 5\n}\n')
    expect(roundTrip(RULES)).toEqual(RULES)
  })

  it('keeps the constraints on a line in its block, a line that is no UML too (#43)', () => {
    expect(d2Format.serialize(ACCOUNTS)).toContain('"Person" -- "Account": "holds" {\n  # UML Association\n  # UML constrained by many\n  target-arrowhead: "*"\n}\n')
    const plain: Diagram = {
      level: 'context',
      elements: [
        { id: 'A', kind: 'box', name: 'A' },
        { id: 'B', kind: 'box', name: 'B' },
        { id: 'rule', kind: 'box', name: 'rule', shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'inv: true' } },
      ],
      relationships: [{ from: 'A', to: 'B', label: 'uses', technology: 'HTTPS', colour: 'red', line: 'dotted', constraints: ['rule'] }],
    }
    expect(d2Format.serialize(plain)).toContain('"A" -> "B": "uses\\n[HTTPS]" {\n  # UML constrained by rule\n  style.stroke: "#dc2626"\n  style.stroke-dash: 2\n}\n')
    expect(roundTrip(plain)).toEqual(plain)
  })

  it('keeps a sticky note that is no UML, and the card it is stuck on (#43)', () => {
    const diagram: Diagram = {
      level: 'container',
      elements: [
        { id: 'Api', kind: 'container', name: 'API', technology: 'Go' },
        { id: 'todo', kind: 'box', name: 'Check the limits', shape: 'stickyNote', attachedTo: 'Api' },
        { id: 'loose', kind: 'box', name: 'Ask the team', shape: 'stickyNote' },
      ],
      relationships: [],
    }
    const text = d2Format.serialize(diagram)
    expect(text).toContain('"todo": "Check the limits" {\n  shape: page\n  # UML note on Api\n  style:')
    expect(text).toContain('"todo" -- "Api": {\n  # UML drawn only\n')
    expect(roundTrip(diagram)).toEqual(diagram)
  })

  it('writes a transition with a guard alone, whose label is in brackets, and reads it back as no technology', () => {
    const diagram: Diagram = {
      level: 'context',
      notation: 'umlState',
      elements: [
        { id: 'Idle', kind: 'box', name: 'Idle', uml: { metaclass: 'State' } },
        { id: 'Busy', kind: 'box', name: 'Busy', uml: { metaclass: 'State' } },
      ],
      relationships: [{ from: 'Idle', to: 'Busy', label: '[ready]', uml: { metaclass: 'Transition', guard: 'ready' } }],
    }
    expect(d2Format.serialize(diagram)).toContain('"Idle" -> "Busy": "[ready]" {\n  # UML Transition\n  # UML {"technology":null}\n  target-arrowhead: {shape: arrow}\n}\n')
    expect(roundTrip(diagram)).toEqual(diagram)
  })

  it("keeps a class's tagged values, its visibility, and a stereotype that is another classifier's keyword", () => {
    const diagram: Diagram = {
      level: 'context',
      elements: [
        { id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class', visibility: 'package', stereotypes: ['interface', 'Entity'], taggedValues: { Entity: { table: 'orders' } } } },
      ],
      relationships: [],
    }
    const text = d2Format.serialize(diagram)
    expect(text).toContain('"Order": "«interface» «Entity»\\nOrder" {\n  shape: class\n  # UML Class\n  # UML {"visibility":"package","taggedValues":{"Entity":{"table":"orders"}}}\n')
    expect(roundTrip(diagram)).toEqual(diagram)
  })
})

describe('any UML data in D2', () => {
  const word = fc.stringMatching(/^[A-Za-z_][A-Za-z0-9_ ]{0,6}[A-Za-z0-9_]$/)
  const identifier = fc.stringMatching(/^[A-Za-z_][A-Za-z0-9_]{0,7}$/)
  // Any name of a feature, as the model keeps it: a field says one with a space or a bracket in quotes.
  const anyName = fc
    .string({ minLength: 1, maxLength: 10, unit: fc.constantFrom('a', 'Z', '_', '1', ' ', '(', ')', '[', ']', '{', '}', ':', '=', ',', '"', '\\', '+', '-', '#', '$', 'ä') })
    .map((name) => name.trim())
    .filter((name) => name !== '')
  const maybe = <T>(arbitrary: fc.Arbitrary<T>) => fc.option(arbitrary, { nil: undefined })
  const flag = fc.constantFrom(true as const, undefined)
  const multiplicity = maybe(fc.constantFrom('1', '0..1', '*', '1..*', '2'))
  const stereotype = fc.oneof(word, fc.constantFrom('interface', 'component', 'actor', 'entity'))

  it('reads back any box of any metaclass with any of its parts', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...UML_METACLASSES),
        fc.record({
          visibility: maybe(fc.constantFrom('public', 'private', 'protected', 'package')),
          isAbstract: flag,
          stereotypes: fc.array(stereotype, { maxLength: 2 }),
          tag: maybe(fc.tuple(word, word)),
          attributes: fc.array(fc.record({ name: anyName, type: maybe(identifier), multiplicity }), { maxLength: 2 }),
          operations: fc.array(fc.record({ name: anyName, parameters: fc.array(fc.record({ name: anyName, type: maybe(identifier) }), { maxLength: 1 }), returnType: maybe(identifier) }), { maxLength: 1 }),
          kind: fc.constantFrom(...PSEUDOSTATE_KINDS),
          classifier: maybe(word),
          slots: fc.array(fc.record({ feature: word, value: maybe(word) }), { maxLength: 2 }),
          applied: flag,
          type: maybe(word),
          multiplicity,
          provided: fc.array(word, { maxLength: 2 }),
          required: fc.array(word, { maxLength: 2 }),
          interaction: maybe(fc.constantFrom('i1', 'i2')),
          specification: maybe(fc.constantFrom('inv: self.age >= 0', 'context Person\n  inv: true')),
        }),
        fc.record({ kind: fc.constantFrom('box', 'person', 'container'), shape: maybe(fc.constantFrom('circle', 'folder', 'stickyNote', 'page')), stuck: flag, description: maybe(word), technology: maybe(word) }),
        (metaclass, parts, box) => {
          const { tag, ...given } = parts
          const uml = tidyUmlElement({
            ...given,
            metaclass,
            ...(metaclass !== 'Pseudostate' && { kind: undefined }),
            ...(tag && given.stereotypes[0] !== undefined && { taggedValues: { [given.stereotypes[0]]: { [tag[0]]: tag[1] } } }),
          })!
          const owner: DiagramElement = { id: 'Owner', kind: 'box', name: 'Owner' }
          const element: DiagramElement = {
            id: 'A',
            kind: box.kind,
            name: 'A',
            ...(box.description !== undefined && { description: box.description }),
            ...(box.kind === 'container' && box.technology !== undefined && { technology: box.technology }),
            ...(box.kind !== 'person' && box.shape !== undefined && { shape: box.shape }),
            ...((metaclass === 'Port' || (box.kind !== 'person' && box.shape === 'stickyNote' && box.stuck)) && { attachedTo: 'Owner' }),
            uml,
          }
          const diagram: Diagram = { level: 'container', elements: [owner, element], relationships: [] }
          expect(roundTrip(diagram)).toEqual(diagram)
        },
      ),
    )
  })

  it('reads back any line of any metaclass with any of its parts', () => {
    const end = fc.record({ multiplicity, role: maybe(word), navigable: fc.constantFrom(true, false, undefined), aggregation: fc.constantFrom('shared', 'composite', undefined) })
    fc.assert(
      fc.property(
        fc.constantFrom(...UML_CONNECTION_METACLASSES),
        fc.record({
          source: end,
          target: end,
          extensionPoint: maybe(word),
          trigger: maybe(word),
          guard: maybe(word),
          effect: maybe(word),
          interrupting: flag,
          visibility: fc.constantFrom('private', undefined),
          association: maybe(word),
          kind: maybe(fc.constantFrom(...CONNECTOR_KINDS)),
        }),
        maybe(word),
        (metaclass, parts, label) => {
          const uml = tidyUmlConnection({ ...parts, metaclass })!
          // A transition's label is what its parts say: the model writes it so.
          const said = metaclass === 'Transition' ? transitionLabel(uml) : label
          const diagram: Diagram = {
            level: 'context',
            elements: [
              { id: 'A', kind: 'box', name: 'A' },
              { id: 'B', kind: 'box', name: 'B' },
            ],
            relationships: [{ from: 'A', to: 'B', ...(said !== undefined && { label: said }), uml }],
          }
          expect(roundTrip(diagram)).toEqual(diagram)
        },
      ),
    )
  })

  it('covers every part a box can have', () => {
    // A slice that adds a part to `ELEMENT_PARTS` adds it to the generator of the first property.
    // But `connection`: in a diagram no box has it, its line names the constraint (`Relationship.constraints`).
    const parts = new Set(Object.values(ELEMENT_PARTS).flat())
    expect([...parts].sort()).toEqual(['applied', 'classifier', 'connection', 'interaction', 'kind', 'multiplicity', 'provided', 'required', 'slots', 'specification', 'type'])
  })
})

/**
 * The lines of a D2 text as its layouts take them (#45): from the box written first to the one
 * written second, a line with an arrowhead at its first box both ways (dagre runs `a <- b` from b,
 * ELK from a). Only the lines at the top of the text, where this writer puts every one.
 */
function layoutGraph(text: string): Map<string, string[]> {
  const graph = new Map<string, string[]>()
  const add = (from: string, to: string) => graph.set(from, [...(graph.get(from) ?? []), to])
  for (const line of text.split('\n')) {
    const edge = /^(\S.*?) (--|->|<-|<->) (\S.*?)(?::.*)?$/.exec(line)
    if (!edge || line.startsWith('#') || line.startsWith(' ')) continue
    const [, a, way, b] = edge as unknown as [string, string, string, string]
    add(a, b)
    if (way === '<-') add(b, a)
  }
  return graph
}

/** Whether a line of the layout leads from `from` to `to`, through any others. */
function leads(graph: Map<string, string[]>, from: string, to: string): boolean {
  const seen = new Set<string>()
  const next = [from]
  while (next.length > 0) {
    const at = next.pop()!
    if (at === to) return true
    if (seen.has(at)) continue
    seen.add(at)
    next.push(...(graph.get(at) ?? []))
  }
  return false
}

/** The keys of the balls and sockets of assemblies, by the lines drawn to them: written `<first> -- <joint>` and `<joint> -- <second>`. */
function joints(text: string): { key: string; first: string; second: string }[] {
  const graph = layoutGraph(text)
  return [...new Set([...graph.values()].flat().filter((key) => /-assembly-\d+"$/.test(key)))].map((key) => ({
    key,
    first: [...graph].find(([, to]) => to.includes(key))![0],
    second: graph.get(key)![0]!,
  }))
}

/** The balls and sockets that stand on a cycle of the layout, which a layout may turn round. */
function jointsOnACycle(text: string): string[] {
  const graph = layoutGraph(text)
  return joints(text)
    .filter(({ first, second }) => leads(graph, second, first))
    .map(({ key }) => key)
}

/**
 * The balls and sockets whose picture faces away from its line: its socket's back must be on the
 * side of the box that requires, the assembly's source, named in its key (`<source>-assembly-<n>`);
 * the box written first stands left of it.
 */
function jointsFacingAway(text: string): string[] {
  return joints(text)
    .filter(({ key, first }) => {
      // Its block stands in its source's container, named by its own key alone.
      const name = /"([\w-]+)"$/.exec(key)![1]!
      const block = new RegExp(`"${name}": "" \\{\\n\\s*shape: image\\n\\s*icon: "data:image/svg\\+xml;base64,([A-Za-z0-9+/=]+)"`).exec(text)
      if (!block) return true
      const picture = atob(block[1]!)
      const source = name.replace(/-assembly-\d+$/, '')
      const socketLeft = picture.includes('A6 6 0 0 0 10 14') && picture.includes('cx="14"')
      const socketRight = picture.includes('A6 6 0 0 1 10 14') && picture.includes('cx="6"')
      return first.endsWith(`"${source}"`) ? !socketLeft : !socketRight
    })
    .map(({ key }) => key)
}
