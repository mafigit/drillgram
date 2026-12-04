import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { d2Format } from '../d2'
import type { Diagram, DiagramElement } from '../model'
import { CONNECTOR_KINDS, ELEMENT_PARTS, PSEUDOSTATE_KINDS, UML_CONNECTION_METACLASSES, UML_METACLASSES, tidyUmlConnection, tidyUmlElement, transitionLabel } from '../../uml'
import { ACCOUNTS, CHECKOUT, MACHINE, ORDERS, OVERVIEW, PLATFORM, RULES, SALES, SHIPPING } from '../../uml/testing/xmiDiagrams'

// What D2 keeps of the UML data (issue #42, "D2 loses some UML data"): it draws what it can (a
// keyword or a stereotype over a name, a port's type, an object's classifier and slots, a
// constraint's text, a line's keyword and guard, its arrowheads and dash, a node in 3D) and keeps
// the rest in comments, which D2 does not draw: `# UML <metaclass>` and `# UML {…}`, the parts the
// rest of the block does not say. So the D2 of a view reads back as the view.

/** The shapes D2 has, and a sticky note (#43, a page); any other is drawn as a plain box and comes back as one, as for any box. */
const D2_SHAPES = new Set(['cylinder', 'queue', 'document', 'hexagon', 'diamond', 'circle', 'stadium', 'parallelogram', 'cloud', 'page', 'folder', 'step', 'callout', 'storedData', 'text', 'table', 'stickyNote'])

/**
 * A diagram as D2 keeps it: one frame only, the boundary (no box `inside` another, no region, no
 * frames of the view), no shape D2 has not. Where a note or a port is stuck, and the constraints
 * on a line, it keeps (#43).
 */
function asKept(diagram: Diagram): Diagram {
  const { frames: _frames, profiles: _profiles, ...rest } = diagram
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
    const text = d2Format.serialize(SHIPPING)
    expect(text).toContain('"Paid" -> "Ship": "[paid]" {\n  # UML ControlFlow\n  # UML {"guard":"paid"}\n  target-arrowhead: {shape: arrow}\n}\n')
    expect(text).toContain('"Take" -> "End": "⚡\\ncancel" {\n  # UML ControlFlow\n  # UML {"interrupting":true}\n  target-arrowhead: {shape: arrow}\n}\n')
    expect(roundTrip(SHIPPING).relationships.find((r) => r.from === 'Take' && r.to === 'End')).toEqual({ from: 'Take', to: 'End', label: 'cancel', uml: { metaclass: 'ControlFlow', interrupting: true } })
    expect(text).toContain('"Ship" -> "Parcel": "parcel" {\n  # UML ObjectFlow\n  target-arrowhead: {shape: arrow}\n  style.stroke-dash: 5\n}\n')
  })

  it("writes a port and a part with their types, keeps a port's box, its interfaces and a connector's kind", () => {
    const text = d2Format.serialize(ORDERS)
    expect(text).toContain('"web": "web : Http" {\n    # UML Port\n    # UML {"type":"Http","provided":["IOrders"]}\n    style:')
    expect(text).toContain('"engine": "engine : Engine [2]" {\n    # UML Property\n    # UML {"type":"Engine","multiplicity":"2"}\n')
    expect(text).toContain('"bill": "bill" {\n  # UML Port\n  # UML port of Billing\n  style:')
    expect(text).toContain('"Billing": "«component»\\nBilling" {\n  shape: class\n  # UML {"required":["IOrders"]}\n  style:')
    expect(text).toContain('"Orders"."web" -> "Orders"."engine": "«delegate»" {\n  # UML Connector\n  # UML {"kind":"delegation"}\n  target-arrowhead: {shape: arrow}\n}\n')
    expect(text).toContain('"Orders"."engine" -- "Orders"."store": "stores" {\n  # UML Connector\n  # UML {"kind":"assembly"}\n}\n')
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
    // Required, there is no half circle in D2: it is kept in the comment, not drawn.
    expect(text).not.toContain('Billing-requires')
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
