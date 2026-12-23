import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  DiagramFormatError,
  ELEMENT_KINDS,
  GROUP_STYLES,
  UML_CONNECTION_METACLASSES,
  UML_METACLASSES,
  diagramFormats,
  elementHas,
  getDiagramFormat,
  portsOnThemselves,
  xmiFormat,
  xmiReportText,
} from '../../index'
// Reading XMI is an entry of its own (J72): importing it puts the reader in place for `xmiFormat.parse`.
import { readXmiDiagram } from '../../xmiReadEntry'
import type { Diagram, DiagramElement, DiagramLayout, ElementKind, InteractionFragment, Relationship, UmlElement, UmlElementPart } from '../../index'
import { CONTRACT_DIAGRAMS, runDiagramFormatContract } from '../contract'
import { ACCOUNTS, CHECKOUT, MACHINE, ORDERS, OVERVIEW, OVERVIEW_CALLED, PAYING, PLATFORM, RULES, SALES, SHIPPING, TIMED } from '../../uml/testing/xmiDiagrams'
import { readXmi, xmiProblems } from '../../uml/testing/xmiSchema'
import { CAMEO_GATE_XMI, CAMEO_OVERVIEW_XMI, CAMEO_PARTS_XMI, CAMEO_REF_XMI, CAMEO_XMI, EA_XMI, PAPYRUS_TIMING_XMI, PAPYRUS_XMI } from '../../uml/testing/xmiFlavours'

// XMI read back (issue #37): Drillgram's own file without loss, then best effort what other tools
// write (Enterprise Architect's XMI 2.1, Papyrus's Eclipse UML2, MagicDraw's XMI 2.5.1 with UMLDI),
// with a report of what was not read, and the layout of the file when it has one.

const roundTrip = (diagram: Diagram) => xmiFormat.parse(xmiFormat.serialize(structuredClone(diagram)))

/** The class diagram of J89 with what C4 adds: a frame, a table, a note, a stereotype. */
const SHOP: Diagram = {
  level: 'container',
  title: 'Online Shop',
  notation: 'umlClass',
  elements: [
    { id: 'customer', kind: 'person', name: 'Customer', description: 'Buys\nthings & more' },
    { id: 'Party', kind: 'box', name: 'Party', uml: { metaclass: 'Class', isAbstract: true, attributes: [{ name: 'name', type: 'String', visibility: 'public' }] } },
    {
      id: 'Order',
      kind: 'container',
      name: 'Order',
      technology: 'Go',
      uml: {
        metaclass: 'Class',
        stereotypes: ['entity', 'my thing'],
        attributes: [{ name: 'id', type: 'UUID', visibility: 'private' }, { name: 'total', type: 'Money', multiplicity: '0..1', defaultValue: '0', isReadOnly: true }],
        operations: [{ name: 'place', parameters: [{ name: 'by', type: 'Party', direction: 'in' }], returnType: 'Boolean', isQuery: true }],
      },
    },
    { id: 'Status', kind: 'box', name: 'Order Status', uml: { metaclass: 'Enumeration', literals: ['OPEN', 'PAID'] } },
    { id: 'db', kind: 'container', name: 'Database', technology: 'PostgreSQL', shape: 'table', fill: 'blue', columns: [{ name: 'id', type: 'uuid', key: 'primary' }] },
    { id: 'note', kind: 'box', name: 'Check "first"', shape: 'stickyNote', attachedTo: 'Order' },
    { id: 'pay', kind: 'softwareSystem', name: 'Payments', external: true },
  ],
  relationships: [
    { from: 'customer', to: 'Order', label: 'Places', technology: 'HTTPS', colour: 'red', line: 'dashed' },
    { from: 'Order', to: 'Party', uml: { metaclass: 'Generalization' } },
    { from: 'Order', to: 'Status', label: 'has', uml: { metaclass: 'Association', source: { aggregation: 'composite', multiplicity: '1' }, target: { navigable: true, multiplicity: '1..1' } } },
    { from: 'Order', to: 'pay' },
    { from: 'Order', to: 'pay', label: 'Refunds' },
  ],
  boundary: { id: 'shop', kind: 'softwareSystem', name: 'Online Shop', members: ['Party', 'Order', 'Status', 'db', 'note'] },
}

describe('XMI read back', () => {
  it('is a format that reads and writes', () => {
    expect(getDiagramFormat('xmi')).toBe(xmiFormat)
    expect(diagramFormats).toContain(xmiFormat)
  })

  it('gives back each diagram it wrote, of every slice, as it was', () => {
    for (const diagram of [SHOP, CHECKOUT, MACHINE, SHIPPING, PAYING, ORDERS, PLATFORM, SALES, RULES, ACCOUNTS, OVERVIEW, TIMED, ...CONTRACT_DIAGRAMS]) {
      expect(roundTrip(diagram), diagram.title ?? diagram.level).toEqual(diagram)
    }
  })

  it('gives back an extension of a stereotype that holds what an extension has no place for', () => {
    // Found by the property below (fast-check, 2026-12-02): the profile wrote it and dropped its association.
    const odd: Diagram = {
      level: 'context',
      elements: [{ id: 'e0', kind: 'box', name: 'Entity', uml: { metaclass: 'Stereotype' } }],
      relationships: [{ from: 'e0', to: 'frame', uml: { metaclass: 'Extension', association: 'assoc' } }],
      boundary: { id: 'frame', kind: 'softwareSystem', name: 'Class', members: [], uml: { metaclass: 'Metaclass' } },
    }
    expect(roundTrip(odd)).toEqual(odd)
  })

  it('gives back an OCL constraint as a constraint, stuck on its box, its text with its lines (J113)', () => {
    const read = roundTrip(RULES)
    expect(read.elements.find((one) => one.id === 'adult')).toEqual(RULES.elements[1])
    expect(read.elements.find((one) => one.id === 'free')?.uml).toEqual({ metaclass: 'Constraint', specification: 'context Person\n  inv: self.age < 200' })
  })

  it('writes a ref as an interaction use that refers to the interaction it names, and gives back that id (J116)', () => {
    const text = xmiFormat.serialize(TIMED)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const use = [...file.byId.values()].find((one) => one.attributes['xmi:type'] === 'uml:InteractionUse')!
    const referred = file.byId.get(use.attributes.refersTo ?? '')
    expect(referred?.attributes).toMatchObject({ 'xmi:type': 'uml:Interaction', name: 'Refund' })
    expect(roundTrip(TIMED).interaction?.fragments.at(-1)).toEqual({ id: 'f1', operator: 'ref', operands: [], text: 'Refund', interaction: 'i2', covers: ['customer', 'shop'] })
  })

  it("keeps a timing diagram's state changes, constraints, value lifelines and times of messages (J115)", () => {
    const read = roundTrip(TIMED).interaction!
    expect(read.lifelines).toEqual(TIMED.interaction!.lifelines)
    expect(read.stateChanges).toEqual(TIMED.interaction!.stateChanges)
    expect(read.timeConstraints).toEqual(TIMED.interaction!.timeConstraints)
    expect(read.fragments[0]).toMatchObject({ id: 'm1', at: 3 })
  })

  it('reads a timing diagram back from UML, its state invariants, times and constraints (#42)', () => {
    // Nothing of it in Drillgram's extension: TIMED read back equal is read from UML alone.
    expect(xmiFormat.serialize(TIMED)).not.toMatch(/<stateChange|<timeConstraint| at="/)
    expect(roundTrip(TIMED)).toEqual(TIMED)
  })

  it("still reads a timing diagram's parts from Drillgram's extension, as files written before #42 have them", () => {
    const plain: Diagram = { ...TIMED, interaction: { ...TIMED.interaction!, fragments: TIMED.interaction!.fragments.map((one) => ('at' in one ? { ...one, at: undefined } : one)), stateChanges: undefined, timeConstraints: undefined } }
    const extension = (inside: string) => `<xmi:Extension extender="Drillgram" extenderID="https://github.com/mafigit/drillgram">${inside}</xmi:Extension>`
    const old = xmiFormat
      .serialize(structuredClone(plain))
      .replace(/(<packagedElement xmi:type="uml:Interaction" xmi:id="drillgram-interaction"[^>]*>)/, `$1${extension('<drillgram><stateChange id="s1" lifeline="customer" at="0" state="Idle"/><timeConstraint id="c1" lifeline="customer" from="0" to="3" text="{t..t+3}"/></drillgram>')}`)
      .replace(/(<message [^>]*name="order\(\)"[^>]*)\/>/, `$1>${extension('<drillgram at="3"/>')}</message>`)
    const read = xmiFormat.parse(old).interaction!
    expect(read.stateChanges).toEqual([{ id: 's1', lifeline: 'customer', at: 0, state: 'Idle' }])
    expect(read.timeConstraints).toEqual([{ id: 'c1', lifeline: 'customer', from: 0, to: 3, text: '{t..t+3}' }])
    expect(read.fragments[0]).toMatchObject({ text: 'order()', at: 3 })
  })

  it('gives back the interactions an overview names, each whole, and those a ref names (#42)', () => {
    expect(roundTrip(OVERVIEW_CALLED)).toEqual(OVERVIEW_CALLED)
    // A ref of a sequence diagram names one the same way.
    const named: Diagram = { ...TIMED, referred: { i2: OVERVIEW_CALLED.referred!.i2! } }
    expect(roundTrip(named)).toEqual(named)
    // A node naming one the diagram does not carry still names it.
    expect(roundTrip(OVERVIEW)).toEqual(OVERVIEW)
  })

  it("writes a message on a gate as UML has it, a ref's actual gate or its interaction's formal gate, and gives it back (#45)", () => {
    const GATED: Diagram = {
      level: 'context',
      title: 'Checkout',
      notation: 'umlSequence',
      elements: [
        { id: 'shop', kind: 'box', name: 'Shop' },
        { id: 'bank', kind: 'box', name: 'Bank' },
      ],
      relationships: [],
      interaction: {
        lifelines: [{ object: 'shop' }, { object: 'bank' }],
        fragments: [
          { id: 'm1', kind: 'sync', from: 'shop', to: 'bank', text: 'pay(30)', gate: { end: 'to', name: 'pay', ref: 'f1' } },
          { id: 'f1', operator: 'ref', operands: [], text: 'Pay', interaction: 'i2', covers: ['shop'] },
          { id: 'm2', kind: 'reply', from: 'bank', to: 'shop', text: 'paid', gate: { end: 'from', name: 'paid', ref: 'f1' } },
        ],
      },
      referred: {
        i2: {
          name: 'Pay',
          boxes: [
            { id: 'bank', kind: 'box', name: 'Bank' },
            { id: 'shop', kind: 'box', name: 'Shop' },
          ],
          interaction: {
            lifelines: [{ object: 'bank' }, { object: 'shop' }],
            fragments: [
              { id: 'm1', kind: 'sync', from: 'shop', to: 'bank', text: 'pay(amount)', gate: { end: 'from', name: 'pay' } },
              { id: 'm2', kind: 'reply', from: 'bank', to: 'shop', text: 'paid', gate: { end: 'to', name: 'paid' } },
            ],
          },
        },
      },
    }
    const text = xmiFormat.serialize(GATED)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const all = [...file.byId.values()]
    const use = all.find((one) => one.attributes['xmi:type'] === 'uml:InteractionUse')!
    // The ref's actual gates, each the end of its message; the interaction's formal gates the same.
    const actual = use.children.filter((one) => one.local === 'actualGate')
    expect(actual.map((one) => one.attributes.name)).toEqual(['pay', 'paid'])
    const message = (name: string, inside: string) => all.find((one) => one.attributes['xmi:type'] === 'uml:Message' && one.attributes.name === name && one.parent?.attributes['xmi:id'] === inside)!
    expect(message('pay(30)', 'drillgram-interaction').attributes.receiveEvent).toBe(actual[0]!.attributes['xmi:id'])
    expect(message('paid', 'drillgram-interaction').attributes.sendEvent).toBe(actual[1]!.attributes['xmi:id'])
    const pay = file.byId.get('drillgram-referred-i2')!
    const formal = pay.children.filter((one) => one.local === 'formalGate')
    expect(formal.map((one) => one.attributes.name)).toEqual(['pay', 'paid'])
    expect(message('pay(amount)', 'drillgram-referred-i2').attributes.sendEvent).toBe(formal[0]!.attributes['xmi:id'])
    // No occurrence on a lifeline where an end is a gate.
    expect(all.filter((one) => one.attributes['xmi:type'] === 'uml:MessageOccurrenceSpecification' && one.attributes.message === message('pay(30)', 'drillgram-interaction').attributes['xmi:id'])).toHaveLength(1)
    expect(roundTrip(GATED)).toEqual(GATED)
    // Without what Drillgram's extension says of a gate's lifeline, UML's gates alone give it back.
    expect(xmiFormat.parse(text.replace(/ gateLifeline="[^"]*"/g, ''))).toEqual(GATED)
  })

  it('reads its own file without a report of anything left out, and with no layout', () => {
    const read = readXmiDiagram(xmiFormat.serialize(SHOP))
    expect(read.report).toMatchObject({ flavour: 'Drillgram', elements: 7, relationships: 5, notes: [], layout: 'none' })
    expect(read.places).toEqual({})
  })

  it('says what is wrong with a file that is no XMI of a UML model', () => {
    expect(() => xmiFormat.parse('not xml at all <')).toThrow(DiagramFormatError)
    expect(() => xmiFormat.parse('<a><b/></a>')).toThrow(/no UML model/)
  })
})

runDiagramFormatContract(xmiFormat)

describe('XMI of any diagram read back', () => {
  const word = fc.stringMatching(/^[A-Za-z_][A-Za-z0-9_]{0,6}$/)
  const text = fc.string({ maxLength: 12 }).filter((s) => s.trim() !== '' && !/[\r\n]/.test(s))
  const multiplicity = fc.constantFrom('1', '*', '0..1', '1..*', '2..5', '1..1', 'many', '5..2')
  const visibility = fc.constantFrom('public', 'private', 'protected', 'package' as const)
  const flag = fc.option(fc.constant(true as const), { nil: undefined })
  const optional = <T>(arbitrary: fc.Arbitrary<T>) => fc.option(arbitrary, { nil: undefined })
  const defined = <T extends object>(object: T) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as T

  // Lists are never empty, as the model keeps them (an empty list is none): the import gives none back.
  const diagram: fc.Arbitrary<Diagram> = fc.integer({ min: 1, max: 6 }).chain((size) => {
    const ids = Array.from({ length: size }, (_, i) => `e${i}`)
    const type = fc.oneof(text, fc.constantFrom(...ids.map((id) => `name ${id}`)), fc.constantFrom('String', 'Integer', 'Boolean'))
    const attribute = fc.record({ name: text, type: optional(type), visibility: optional(visibility), multiplicity: optional(multiplicity), defaultValue: optional(text), isStatic: flag, isReadOnly: flag, isDerived: flag }, { requiredKeys: ['name'] })
    const parameter = fc.record({ name: text, type: optional(type), direction: optional(fc.constantFrom('in', 'out', 'inout' as const)), multiplicity: optional(multiplicity), defaultValue: optional(text) }, { requiredKeys: ['name'] })
    const operation = fc.record({ name: text, parameters: optional(fc.array(parameter, { minLength: 1, maxLength: 2 })), returnType: optional(type), visibility: optional(visibility), isStatic: flag, isAbstract: flag, isQuery: flag }, { requiredKeys: ['name'] })
    const parts: Partial<Record<UmlElementPart, fc.Arbitrary<unknown>>> = {
      classifier: fc.oneof(text, fc.constantFrom(...ids.map((id) => `name ${id}`))),
      slots: fc.array(fc.record({ feature: fc.oneof(text, fc.constant('a')), value: optional(text) }, { requiredKeys: ['feature'] }), { minLength: 1, maxLength: 2 }),
      type: type,
      multiplicity,
      provided: fc.uniqueArray(text, { minLength: 1, maxLength: 2 }),
      required: fc.uniqueArray(text, { minLength: 1, maxLength: 2 }),
      applied: fc.constant(true),
      // An interaction overview's node names an interaction by its id (J116); a constraint has its OCL, over lines (J113).
      interaction: fc.stringMatching(/^[A-Za-z0-9_-]{1,8}$/),
      specification: fc.oneof(fc.constant('inv: self.age >= 0'), fc.constant('context Person\n  inv: self.age < 200'), text),
    }
    // Every metaclass, with the parts each has and, now and then, what UML has no place for on it.
    const uml: fc.Arbitrary<UmlElement> = fc
      .record(
        {
          metaclass: fc.constantFrom(...UML_METACLASSES),
          visibility: optional(visibility),
          isAbstract: flag,
          stereotypes: optional(fc.uniqueArray(text, { minLength: 1, maxLength: 2 })),
          attributes: optional(fc.array(attribute, { minLength: 1, maxLength: 2 })),
          operations: optional(fc.array(operation, { minLength: 1, maxLength: 2 })),
          literals: optional(fc.array(text, { minLength: 1, maxLength: 2 })),
          ...Object.fromEntries(Object.entries(parts).map(([part, arbitrary]) => [part, optional(arbitrary!)])),
        },
        { requiredKeys: ['metaclass'] },
      )
      .map((one) => {
        const kept = Object.fromEntries(Object.entries(one).filter(([part, value]) => value !== undefined && (!(part in parts) || elementHas(one.metaclass, part as UmlElementPart)))) as unknown as UmlElement
        const first = kept.stereotypes?.[0]
        const tagged = first === undefined ? kept : { ...kept, taggedValues: { [first]: { tag: 'value' } } }
        return tagged.metaclass === 'Pseudostate' ? { ...tagged, kind: 'entryPoint' as const } : tagged
      })
    const element = (id: string, at: number): fc.Arbitrary<DiagramElement> =>
      fc
        .record({
          kind: fc.constantFrom(...ELEMENT_KINDS),
          name: fc.oneof(fc.string({ maxLength: 8 }), fc.constant(`name ${id}`)),
          description: optional(fc.string({ minLength: 1, maxLength: 20 })),
          uml: optional(uml),
          technology: optional(word),
          external: optional(fc.constant(true)),
          fill: optional(fc.constantFrom('blue', 'yellow' as const)),
          inside: at === 0 ? fc.constant(undefined) : optional(fc.constantFrom(...ids.slice(0, at))),
          region: optional(word),
          attachedTo: ids.length > 1 ? optional(fc.constantFrom(...ids.filter((other) => other !== id))) : fc.constant(undefined),
        })
        .map(({ kind, technology, inside, region, attachedTo, ...rest }) =>
          defined({
            id,
            kind,
            ...rest,
            technology: (['person', 'softwareSystem', 'box'] as ElementKind[]).includes(kind) ? undefined : technology,
            inside,
            region: inside === undefined ? undefined : region,
            attachedTo: rest.uml?.metaclass === 'Port' ? attachedTo : undefined,
          }) as DiagramElement,
        )
    const end = fc.record({ multiplicity: optional(multiplicity), role: optional(text), navigable: optional(fc.boolean()), aggregation: optional(fc.constantFrom('shared', 'composite' as const)) })
    const ends = [...ids, 'frame']
    const relationship: fc.Arbitrary<Relationship> = fc
      .record({
        from: fc.constantFrom(...ends),
        to: fc.constantFrom(...ends),
        label: optional(fc.oneof(text, fc.constant('assoc'))),
        technology: optional(text),
        colour: optional(fc.constantFrom('red', 'teal' as const)),
        line: optional(fc.constantFrom('dashed', 'dotted' as const)),
        uml: optional(
          fc.record(
            {
              metaclass: fc.constantFrom(...UML_CONNECTION_METACLASSES),
              source: optional(end),
              target: optional(end),
              extensionPoint: optional(text),
              trigger: optional(text),
              guard: optional(text),
              effect: optional(text),
              interrupting: flag,
              visibility: optional(fc.constantFrom('public', 'private' as const)),
              association: optional(fc.constant('assoc')),
              kind: optional(fc.constantFrom('assembly', 'delegation' as const)),
            },
            { requiredKeys: ['metaclass'] },
          ),
        ),
      })
      .map((r) => defined(r) as Relationship)
    const message = (n: number, lifelines: string[]) =>
      fc
        .record({ kind: fc.constantFrom('sync', 'async', 'reply', 'create', 'destroy' as const), from: fc.constantFrom(...lifelines), to: fc.constantFrom(...lifelines), text, operation: optional(fc.oneof(text, fc.constant('op'))), connection: optional(word), at: optional(fc.nat(20)) })
        .map((one) => defined({ id: `m ${n}`, ...one }) as InteractionFragment)
    // What a timing diagram (J115) adds to an interaction: a lifeline's timeline, state changes, constraints.
    const timing = (lifelines: string[]) =>
      fc.record({
        values: fc.subarray(lifelines),
        stateChanges: fc.array(fc.record({ lifeline: fc.constantFrom(...lifelines), at: fc.nat(20), state: text }), { maxLength: 3 }),
        timeConstraints: fc.array(fc.record({ lifeline: fc.constantFrom(...lifelines), from: fc.nat(10), length: optional(fc.nat(10)), text }), { maxLength: 2 }),
      })
    const interactionOf = (pool: readonly string[]) => fc.uniqueArray(fc.constantFrom(...pool), { minLength: 1, maxLength: 3 }).chain((lifelines) =>
      fc
        .tuple(
          fc.array(message(0, lifelines), { maxLength: 2 }),
          fc.option(fc.record({ operator: fc.constantFrom('alt', 'loop', 'par' as const), guard: optional(text), covers: optional(fc.constant(lifelines)) })),
          fc.option(fc.record({ text, covers: optional(fc.constant(lifelines)), interaction: optional(fc.stringMatching(/^[A-Za-z0-9_-]{1,8}$/)) })),
          timing(lifelines),
          fc.array(fc.option(fc.record({ end: fc.constantFrom('from', 'to' as const), name: text, ref: fc.boolean() }), { nil: undefined }), { minLength: 2, maxLength: 2 }),
        )
        .map(([messages, combined, reference, timed, gates]) => {
          let n = 0
          // Now and then a message on a gate (#45): of the ref, when there is one, else of the interaction.
          const fragments: InteractionFragment[] = messages.map((one, at) => {
            const gate = gates[at]
            return defined({ ...one, id: `m${++n}`, gate: gate && defined({ end: gate.end, name: gate.name, ref: gate.ref && reference ? 'f 2' : undefined }) }) as InteractionFragment
          })
          if (combined) fragments.push(defined({ id: 'f1', operator: combined.operator, covers: combined.covers, operands: [defined({ guard: combined.guard, fragments: messages.slice(0, 1).map((one) => ({ ...one, id: `m${++n}` })) })] }) as InteractionFragment)
          if (reference) fragments.push(defined({ id: 'f 2', operator: 'ref' as const, operands: [], text: reference.text, interaction: reference.interaction, covers: reference.covers }) as InteractionFragment)
          // One state change of a lifeline at a time, in the order of time, as the model keeps them.
          const changes = timed.stateChanges
            .filter((one, at, all) => all.findIndex((other) => other.lifeline === one.lifeline && other.at === one.at) === at)
            .sort((a, b) => a.at - b.at)
            .map((one, at) => ({ id: `s${at + 1}`, ...one }))
          const constraints = timed.timeConstraints.map(({ length, ...one }, at) => defined({ id: `c${at + 1}`, ...one, to: length === undefined ? undefined : one.from + length }))
          return defined({
            lifelines: lifelines.map((object) => (timed.values.includes(object) ? { object, timeline: 'value' as const } : { object })),
            fragments,
            stateChanges: changes.length > 0 ? changes : undefined,
            timeConstraints: constraints.length > 0 ? constraints : undefined,
          })
        }),
    )
    const interaction = interactionOf(ids)
    // An interaction a node or a ref names (#42), whole: the boxes of its lifelines are its own.
    const referredIds = ['r0', 'r1', 'r2']
    const referred = fc.dictionary(
      fc.stringMatching(/^[A-Za-z0-9_-]{1,8}$/),
      fc.record({ name: text, kinds: fc.tuple(...referredIds.map(() => fc.constantFrom(...ELEMENT_KINDS))), names: fc.tuple(...referredIds.map(() => text)), interaction: interactionOf(referredIds) }).map(({ name, kinds, names, interaction }) => ({
        name,
        boxes: interaction.lifelines.map(({ object }) => ({ id: object, kind: kinds[referredIds.indexOf(object)]!, name: names[referredIds.indexOf(object)]! })),
        interaction,
      })),
      { maxKeys: 2 },
    )
    return fc
      .record({
        elements: fc.tuple(...ids.map(element)),
        relationships: fc.array(relationship, { maxLength: 6 }),
        title: optional(text),
        level: fc.constantFrom('context', 'container', 'component', 'deployment' as const),
        notation: optional(fc.constantFrom('umlClass', 'umlState', 'umlActivity', 'umlSequence', 'umlTiming', 'umlInteractionOverview' as const)),
        frame: optional(fc.record({ kind: fc.constantFrom('softwareSystem', 'container' as const), name: text, uml: optional(uml), members: fc.subarray(ids) })),
        frames: fc.array(fc.record({ name: text, style: optional(fc.constantFrom(...GROUP_STYLES)), members: fc.subarray(ids) }), { maxLength: 2 }),
        interaction: optional(interaction),
        referred,
      })
      .map(({ elements, relationships, title, level, notation, frame, frames, interaction, referred }) => {
        // What validateDiagram asks: a port stuck on another box, not one standing in or on it.
        const freed = (one: DiagramElement, _: number, all: DiagramElement[]): DiagramElement => {
          const { attachedTo, ...free } = one
          return attachedTo !== undefined && portsOnThemselves(all).has(one.id) ? free : one
        }
        const boxes = elements.map((one) => (one.attachedTo !== undefined && elements.find((other) => other.id === one.attachedTo)?.shape === 'stickyNote' ? { ...one, attachedTo: undefined } : one)).map((one) => defined(one)).map(freed)
        const ends = new Set([...boxes.map((one) => one.id), ...(frame ? ['frame'] : [])])
        return defined({
          level,
          title,
          notation,
          elements: boxes,
          relationships: relationships.filter((one) => ends.has(one.from) && ends.has(one.to)),
          boundary: frame && defined({ id: 'frame', kind: frame.kind, name: frame.name, members: frame.members, uml: frame.uml }),
          frames: frames.length > 0 ? frames.map((one, at) => defined({ id: `g-${at}`, name: one.name, style: one.style, parent: at === 1 ? 'g-0' : undefined, members: one.members })) : undefined,
          interaction,
          referred: Object.keys(referred).length > 0 ? referred : undefined,
        }) as Diagram
      })
      .chain((d) => fc.option(layoutOf(d), { nil: undefined }).map((layout) => (layout ? { ...d, layout } : d)))
  })

  // What the canvas draws (#42), as the editor gives it: every box and frame, some lines along
  // their points, a sequence diagram's lifelines, messages and fragments.
  const coordinate = fc.oneof(fc.integer({ min: -2000, max: 4000 }), fc.integer({ min: -200000, max: 400000 }).map((n) => n / 100))
  const drawnBox = fc.record({ x: coordinate, y: coordinate, width: fc.integer({ min: 1, max: 60000 }).map((n) => n / 100), height: fc.integer({ min: 1, max: 60000 }).map((n) => n / 100) })
  const drawnLine = fc.array(fc.record({ x: coordinate, y: coordinate }), { minLength: 2, maxLength: 3 })
  const boxesFor = (ids: readonly string[]) => fc.tuple(...ids.map(() => drawnBox)).map((boxes) => Object.fromEntries(ids.map((id, at) => [id, boxes[at]!])))
  const layoutOf = (d: Diagram): fc.Arbitrary<DiagramLayout> => {
    const messages: string[] = []
    const fragments: string[] = []
    const walk = (all: readonly InteractionFragment[]) => {
      for (const one of all) {
        if (!('operator' in one)) messages.push(one.id)
        else {
          fragments.push(one.id)
          for (const operand of one.operands) walk(operand.fragments)
        }
      }
    }
    walk(d.interaction?.fragments ?? [])
    const lifelines = d.interaction?.lifelines.map((one) => one.object) ?? []
    return fc
      .record({
        boxes: boxesFor([...d.elements.map((one) => one.id), ...(d.boundary ? [d.boundary.id] : []), ...(d.frames ?? []).map((one) => one.id)]),
        lines: fc.subarray(d.relationships).chain((drawn) => fc.tuple(...drawn.map(() => drawnLine)).map((points) => drawn.map((one, at) => ({ from: one.from, to: one.to, points: points[at]! })))),
        lifelines: boxesFor(lifelines),
        messages: fc.tuple(...messages.map(() => drawnLine)).map((points) => Object.fromEntries(messages.map((id, at) => [id, points[at]!]))),
        fragments: boxesFor(fragments),
      })
      .map(({ boxes, lines, ...interaction }) => ({ boxes, lines, ...(d.interaction && interaction) }))
  }

  it('gives back any diagram it wrote, whatever it holds, and its boxes where they were drawn', () => {
    fc.assert(
      fc.property(diagram, (d) => {
        // No copy (#44): the writer changes nothing it is given (each diagram of a run frozen, 2026-12-04).
        const text = xmiFormat.serialize(d)
        // The layout is no part of the diagram read back (#42): the places beside it say it.
        const { layout, ...bare } = d
        // Read once: `xmiFormat.parse` is this reading's diagram, and a second reading of every
        // file made the test outrun its 5 s on CI's runner (#42).
        const { diagram: read, places } = readXmiDiagram(text)
        expect(read).toEqual(bare)
        for (const [id, place] of Object.entries(places)) expect(place, id).toEqual(layout?.boxes[id])
        if (!layout || d.notation === 'umlTiming') expect(places).toEqual({})
      }),
      // As the other round trips of XMI (xmi.spec, xmiLayout.spec): each run a whole file written,
      // checked for well-formed XML and read.
      { numRuns: 200 },
    )
    // Some 1.5 s of work with nothing in it to leave out, and 5 to 11 s on a machine with twice as
    // many processes as it has cores (#119): a limit of its own, not fewer files.
  }, 30_000)
})

describe('XMI of other tools', () => {
  it('reads Enterprise Architect: its package around all unwrapped, its types and bounds, its stereotype, its layout, and says what it skipped', () => {
    const { diagram, places, report } = readXmiDiagram(EA_XMI)
    expect(diagram.elements.map((one) => [one.id, one.name, one.uml?.metaclass, one.inside])).toEqual([
      ['EAID_CUSTOMER', 'Customer', 'Class', undefined],
      ['EAID_ORDER', 'Order', 'Class', undefined],
      ['EAID_PARTY', 'Party', 'Class', undefined],
      ['EAID_CLERK', 'Clerk', 'Actor', undefined],
      ['EAID_PAY', 'Pay', 'UseCase', undefined],
      ['EAID_LOGIN', 'Log in', 'UseCase', undefined],
    ])
    const [customer, order, party] = diagram.elements as [DiagramElement, DiagramElement, DiagramElement]
    expect(customer).toMatchObject({
      kind: 'box',
      description: 'Buys things',
      uml: { metaclass: 'Class', visibility: 'public', stereotypes: ['entity'], attributes: [{ name: 'email', type: 'String', visibility: 'private', multiplicity: '1' }] },
    })
    expect(order.uml?.operations).toEqual([{ name: 'place', visibility: 'public', parameters: [{ name: 'total', type: 'int', direction: 'in' }], returnType: 'boolean' }])
    expect(party.uml?.isAbstract).toBe(true)
    expect(diagram.relationships).toEqual([
      { from: 'EAID_CUSTOMER', to: 'EAID_PARTY', uml: { metaclass: 'Generalization' } },
      { from: 'EAID_CUSTOMER', to: 'EAID_ORDER', label: 'places', uml: { metaclass: 'Association', source: { multiplicity: '1' }, target: { multiplicity: '*', role: 'orders' } } },
      { from: 'EAID_PAY', to: 'EAID_LOGIN', uml: { metaclass: 'Include' } },
    ])
    // With their sizes (#43): EA's geometry says each side.
    expect(places).toEqual({ EAID_CUSTOMER: { x: 100, y: 80, width: 110, height: 70 }, EAID_ORDER: { x: 360, y: 80, width: 110, height: 70 }, EAID_PARTY: { x: 100, y: 260, width: 110, height: 70 } })
    expect(report).toMatchObject({ flavour: 'Enterprise Architect', elements: 6, relationships: 3, layout: 'tool' })
    // Its timing diagram is no longer skipped (#42): a timing diagram is read as the interaction it shows, and this one shows none.
    expect(xmiReportText(report)).toBe('6 elements and 3 relationships read, laid out as in the file. 1 InformationFlow skipped: not supported.')
  })

  it('reads Papyrus: the model at the root, a state machine with its parts, a composite state, a junction as a choice, an OCL constraint as one', () => {
    const { diagram, report } = readXmiDiagram(PAPYRUS_XMI)
    expect(diagram.elements).toEqual([
      { id: '_lamp', kind: 'box', name: 'Lamp', uml: { metaclass: 'Class', attributes: [{ name: 'watts', type: 'Integer' }] } },
      // An OCL invariant of the class (J113): a constraint stuck on it, its body an invariant of its name.
      { id: '_positive', kind: 'box', name: 'positive', shape: 'stickyNote', attachedTo: '_lamp', uml: { metaclass: 'Constraint', specification: 'inv positive: watts > 0' } },
      { id: '_initial', kind: 'box', name: 'Initial', uml: { metaclass: 'Pseudostate', kind: 'initial' } },
      { id: '_off', kind: 'box', name: 'Off', uml: { metaclass: 'State' } },
      { id: '_on_1', kind: 'box', name: 'On', uml: { metaclass: 'State' } },
      { id: '_bright', kind: 'box', name: 'Bright', inside: '_on_1', region: 'Inner', uml: { metaclass: 'State' } },
      { id: '_junction', kind: 'box', name: 'J', uml: { metaclass: 'Pseudostate', kind: 'choice' } },
    ])
    expect(diagram.relationships).toEqual([
      { from: '_initial', to: '_off', uml: { metaclass: 'Transition' } },
      { from: '_off', to: '_on_1', uml: { metaclass: 'Transition', trigger: 'switchOn', guard: 'powered', effect: 'light()' } },
    ])
    expect(report.flavour).toBe('Eclipse UML2 (Papyrus)')
    expect(report.notes.map((note) => [note.count, note.what, note.how])).toEqual([[1, 'junction', 'read as a choice']])
  })

  it('reads MagicDraw: a component with its port, part and connector, an activity with its lanes, the layout of UMLDI', () => {
    const { diagram, places, report } = readXmiDiagram(CAMEO_XMI)
    expect(diagram.elements).toEqual([
      { id: '_orders', kind: 'box', name: 'Orders', uml: { metaclass: 'Component' } },
      { id: '_web', kind: 'box', name: 'web', attachedTo: '_orders', uml: { metaclass: 'Port', type: 'OrdersApi' } },
      { id: '_engine', kind: 'box', name: 'engine', inside: '_orders', uml: { metaclass: 'Property', type: 'Engine', multiplicity: '2' } },
      { id: '_api', kind: 'box', name: 'OrdersApi', uml: { metaclass: 'Interface' } },
      { id: '_engineType', kind: 'box', name: 'Engine', uml: { metaclass: 'Class' } },
      { id: '_begin', kind: 'box', name: '', uml: { metaclass: 'InitialNode' } },
      { id: '_pack', kind: 'box', name: 'Pack', uml: { metaclass: 'Action' } },
      { id: '_end', kind: 'box', name: '', uml: { metaclass: 'ActivityFinalNode' } },
    ])
    expect(diagram.relationships).toEqual([
      { from: '_web', to: '_engine', label: 'delegates', uml: { metaclass: 'Connector', kind: 'delegation' } },
      { from: '_begin', to: '_pack', uml: { metaclass: 'ControlFlow' } },
      { from: '_pack', to: '_end', uml: { metaclass: 'ControlFlow', guard: 'done' } },
    ])
    expect(diagram.frames).toEqual([{ id: '_store', name: 'Store', style: 'umlPartition', members: ['_pack'] }])
    expect(diagram.interaction).toBeUndefined()
    // With their sizes, as UMLDI's bounds say them (#43).
    expect(places).toEqual({ _orders: { x: 40, y: 60, width: 300, height: 200 }, _api: { x: 420, y: 60, width: 160, height: 80 } })
    expect(report).toMatchObject({ flavour: 'MagicDraw', layout: 'umldi', elements: 8, relationships: 3 })
    expect(xmiReportText(report)).not.toContain('diagram skipped')
    expect(xmiReportText(report)).toContain('1 interaction skipped: open a sequence diagram to import it')
  })

  it('reads an interaction into a sequence diagram: its lifelines as boxes, its messages and fragments', () => {
    const { diagram, report } = readXmiDiagram(CAMEO_XMI, { interaction: true })
    expect(diagram.elements).toEqual([
      { id: '_shop', kind: 'box', name: 'shop' },
      { id: '_bank', kind: 'box', name: 'bank' },
    ])
    expect(diagram.interaction).toEqual({
      lifelines: [{ object: '_shop' }, { object: '_bank' }],
      fragments: [
        { id: 'm1', kind: 'sync', from: '_bank', to: '_shop', text: 'pay' },
        { id: 'f1', operator: 'opt', covers: ['_shop', '_bank'], operands: [{ guard: 'paid', fragments: [{ id: 'm2', kind: 'reply', from: '_shop', to: '_bank', text: 'ok' }] }] },
      ],
    })
    expect(diagram.notation).toBe('umlSequence')
    expect(report).toMatchObject({ elements: 2, relationships: 0 })
  })

  it('reads the interaction of a file that holds nothing else without being asked: it becomes a sequence diagram of its own (#42)', () => {
    // MagicDraw's file with its interaction alone: no component, class or activity, no diagrams.
    const start = CAMEO_XMI.indexOf('    <packagedElement xmi:type="uml:Component"')
    const interaction = CAMEO_XMI.indexOf('    <packagedElement xmi:type="uml:Interaction"')
    const alone = CAMEO_XMI.slice(0, start) + CAMEO_XMI.slice(interaction, CAMEO_XMI.indexOf('  <umldi:')) + '</xmi:XMI>\n'
    const { diagram, report } = readXmiDiagram(alone)
    expect(diagram).toMatchObject({ title: 'Paying', notation: 'umlSequence' })
    expect(diagram.elements.map((e) => e.name)).toEqual(['shop', 'bank'])
    expect(diagram.interaction?.fragments).toHaveLength(2)
    expect(xmiReportText(report)).not.toContain('interaction skipped')
    // A file with more keeps its interaction for an open sequence diagram, and says so.
    expect(readXmiDiagram(CAMEO_XMI).diagram.interaction).toBeUndefined()
  })

  it("reads another tool's timing diagram as one (#42): state invariants as state changes, times from time constraints or the order, duration and time constraints", () => {
    const { diagram, report } = readXmiDiagram(PAPYRUS_TIMING_XMI)
    expect(diagram).toMatchObject({ title: 'Ordering', notation: 'umlTiming' })
    expect(diagram.elements).toEqual([
      { id: '_customer', kind: 'box', name: 'Customer' },
      { id: '_shop', kind: 'box', name: 'Shop' },
    ])
    expect(diagram.interaction).toEqual({
      lifelines: [{ object: '_customer' }, { object: '_shop' }],
      // order() is sent at the time its constraint fixes; ok, of no time, one after it.
      fragments: [
        { id: 'm1', kind: 'async', from: '_customer', to: '_shop', text: 'order()', at: 3 },
        { id: 'm2', kind: 'reply', from: '_shop', to: '_customer', text: 'ok', at: 4 },
      ],
      // Idle at the time its constraint fixes (a literal of no value is 0), Closed with it; Waiting
      // and Open once order() is sent: a state invariant of no time is at the time of what is before it.
      stateChanges: [
        { id: 's1', lifeline: '_customer', at: 0, state: 'Idle' },
        { id: 's2', lifeline: '_shop', at: 0, state: 'Closed' },
        { id: 's3', lifeline: '_customer', at: 3, state: 'Waiting' },
        { id: 's4', lifeline: '_shop', at: 3, state: 'Open' },
      ],
      timeConstraints: [
        { id: 'c1', lifeline: '_customer', from: 0, to: 3, text: '{t..t+3}' },
        { id: 'c2', lifeline: '_customer', from: 4, text: '{t <= 5}' },
      ],
    })
    expect(report.notes).toEqual([])
  })

  it('reads an interaction a timing diagram of the file shows as a timing diagram; asked for a sequence diagram, as one with its timing kept (#42)', () => {
    // MagicDraw's interaction alone, with its diagram of the kind timing (UMLDI).
    const start = CAMEO_XMI.indexOf('    <packagedElement xmi:type="uml:Component"')
    const interaction = CAMEO_XMI.indexOf('    <packagedElement xmi:type="uml:Interaction"')
    const alone = CAMEO_XMI.slice(0, start) + CAMEO_XMI.slice(interaction, CAMEO_XMI.indexOf('  <umldi:UMLClassDiagram')) + CAMEO_XMI.slice(CAMEO_XMI.indexOf('  <umldi:UMLInteractionDiagram'))
    expect(readXmiDiagram(alone).diagram.notation).toBe('umlTiming')
    const asked = readXmiDiagram(PAPYRUS_TIMING_XMI, { interaction: true }).diagram
    expect(asked.notation).toBe('umlSequence')
    expect(asked.interaction?.stateChanges).toHaveLength(4)
  })

  it("reads another tool's interaction overview (#42): its calls of interactions as interaction uses and inline interactions, each interaction whole", () => {
    const { diagram, places, report } = readXmiDiagram(CAMEO_OVERVIEW_XMI)
    expect(diagram.notation).toBe('umlInteractionOverview')
    expect(diagram.elements).toEqual([
      { id: '_start', kind: 'box', name: 'Start', uml: { metaclass: 'InitialNode' } },
      // One calls an interaction beside the activity: an interaction use; one the activity owns: an inline interaction.
      { id: '_checkout', kind: 'box', name: 'Checkout', uml: { metaclass: 'InteractionUse', interaction: '_checkingOut' } },
      { id: '_refund', kind: 'box', name: 'Refund', uml: { metaclass: 'Interaction', interaction: '_refunding' } },
      { id: '_done', kind: 'box', name: 'Done', uml: { metaclass: 'ActivityFinalNode' } },
    ])
    expect(diagram.relationships).toEqual([
      { from: '_start', to: '_checkout', uml: { metaclass: 'ControlFlow' } },
      { from: '_checkout', to: '_refund', uml: { metaclass: 'ControlFlow', guard: 'returned' } },
      { from: '_refund', to: '_done', uml: { metaclass: 'ControlFlow' } },
    ])
    expect(diagram.referred).toEqual({
      _refunding: {
        name: 'Refund',
        boxes: [
          { id: '_refundShop', kind: 'box', name: 'Shop' },
          { id: '_refundCustomer', kind: 'box', name: 'Customer' },
        ],
        interaction: { lifelines: [{ object: '_refundShop' }, { object: '_refundCustomer' }], fragments: [{ id: 'm1', kind: 'async', from: '_refundShop', to: '_refundCustomer', text: 'refund()' }] },
      },
      _checkingOut: {
        name: 'Checkout',
        boxes: [
          { id: '_cart', kind: 'box', name: 'Cart' },
          { id: '_payments', kind: 'box', name: 'Payments' },
        ],
        interaction: {
          lifelines: [{ object: '_cart' }, { object: '_payments' }],
          fragments: [
            { id: 'm1', kind: 'sync', from: '_cart', to: '_payments', text: 'pay()' },
            { id: 'm2', kind: 'reply', from: '_payments', to: '_cart', text: 'paid' },
          ],
        },
      },
    })
    // Laid out as its diagram of the kind overview has it.
    expect(places).toEqual({
      _start: { x: 40, y: 40, width: 30, height: 30 },
      _checkout: { x: 40, y: 160, width: 200, height: 100 },
      _refund: { x: 40, y: 360, width: 200, height: 120 },
      _done: { x: 40, y: 560, width: 30, height: 30 },
    })
    expect(report).toMatchObject({ elements: 4, relationships: 3, layout: 'umldi', notes: [] })
  })

  it("reads another tool's connectors between ports of parts (#43): each end's port on the part its partWithPort names, the part's port once", () => {
    const { diagram, places, report } = readXmiDiagram(CAMEO_PARTS_XMI)
    expect(diagram.elements).toEqual([
      { id: '_car', kind: 'box', name: 'Car', uml: { metaclass: 'Class' } },
      { id: '_pedal', kind: 'box', name: 'pedal', attachedTo: '_car', uml: { metaclass: 'Port' } },
      { id: '_engine', kind: 'box', name: 'engine', inside: '_car', uml: { metaclass: 'Property', type: 'Engine' } },
      { id: '_front', kind: 'box', name: 'front', inside: '_car', uml: { metaclass: 'Property', type: 'Wheel' } },
      { id: '_rear', kind: 'box', name: 'rear', inside: '_car', uml: { metaclass: 'Property', type: 'Wheel' } },
      { id: '_engineType', kind: 'box', name: 'Engine', uml: { metaclass: 'Class' } },
      { id: '_intake', kind: 'box', name: 'intake', attachedTo: '_engineType', uml: { metaclass: 'Port' } },
      { id: '_axle', kind: 'box', name: 'axle', attachedTo: '_engineType', uml: { metaclass: 'Port', type: 'Torque' } },
      { id: '_wheel', kind: 'box', name: 'Wheel', uml: { metaclass: 'Class' } },
      { id: '_hub', kind: 'box', name: 'hub', attachedTo: '_wheel', uml: { metaclass: 'Port', type: 'Torque' } },
      { id: '_torque', kind: 'box', name: 'Torque', uml: { metaclass: 'Interface' } },
      // A port reached through a part is that part's, on its border: the port of its type, once for each part.
      { id: '_engine__intake', kind: 'box', name: 'intake', attachedTo: '_engine', uml: { metaclass: 'Port' } },
      { id: '_engine__axle', kind: 'box', name: 'axle', attachedTo: '_engine', uml: { metaclass: 'Port', type: 'Torque' } },
      { id: '_front__hub', kind: 'box', name: 'hub', attachedTo: '_front', uml: { metaclass: 'Port', type: 'Torque' } },
      { id: '_rear__hub', kind: 'box', name: 'hub', attachedTo: '_rear', uml: { metaclass: 'Port', type: 'Torque' } },
    ])
    expect(diagram.relationships).toEqual([
      { from: '_pedal', to: '_engine__intake', label: 'throttle', uml: { metaclass: 'Connector' } },
      { from: '_engine__axle', to: '_front__hub', label: 'drives', uml: { metaclass: 'Connector' } },
      { from: '_engine__axle', to: '_rear__hub', label: 'drives', uml: { metaclass: 'Connector' } },
    ])
    // A port's shape in a part's places none of the type's ports; the car where its shape is, with its size.
    expect(places).toEqual({ _car: { x: 20, y: 20, width: 760, height: 420 }, _pedal: { x: 10, y: 200, width: 20, height: 20 } })
    expect(report).toMatchObject({ elements: 15, relationships: 3, layout: 'umldi', notes: [] })
  })

  it("reads another tool's sequence diagram whose ref refers to an interaction of the file (#43): the ref names it, read whole beside", () => {
    const read = (interaction: boolean) => readXmiDiagram(CAMEO_REF_XMI, { interaction })
    const { diagram, report } = read(false)
    // The interaction no other refers to is the diagram's, though written second.
    expect(diagram).toMatchObject({ title: 'Checkout', notation: 'umlSequence' })
    expect(diagram.elements).toEqual([
      { id: '_customer', kind: 'box', name: 'Customer' },
      { id: '_cart', kind: 'box', name: 'Cart' },
    ])
    expect(diagram.interaction).toEqual({
      lifelines: [{ object: '_customer' }, { object: '_cart' }],
      fragments: [
        { id: 'm1', kind: 'sync', from: '_customer', to: '_cart', text: 'buy()' },
        { id: 'f1', operator: 'ref', operands: [], text: 'Pay', interaction: '_paying', covers: ['_cart'] },
        { id: 'm2', kind: 'reply', from: '_cart', to: '_customer', text: 'done' },
      ],
    })
    expect(diagram.referred).toEqual({
      _paying: {
        name: 'Pay',
        boxes: [
          { id: '_payCart', kind: 'box', name: 'Cart' },
          { id: '_payBank', kind: 'box', name: 'Bank' },
        ],
        interaction: {
          lifelines: [{ object: '_payCart' }, { object: '_payBank' }],
          fragments: [
            { id: 'm1', kind: 'sync', from: '_payCart', to: '_payBank', text: 'charge()' },
            { id: 'm2', kind: 'reply', from: '_payBank', to: '_payCart', text: 'charged' },
          ],
        },
      },
    })
    // Nothing of it is skipped; asked for a sequence diagram, the same.
    expect(report.notes).toEqual([])
    expect(read(true).diagram).toEqual(diagram)
  })

  it("reads another tool's gates of a ref (#45): each message on one keeps it, its end the lifeline it reaches through the gate", () => {
    const { diagram, report } = readXmiDiagram(CAMEO_GATE_XMI, { interaction: true })
    // Bank, whom Checkout's shop pays through the gate, is a lifeline of Checkout too, and Shop of Pay.
    expect(diagram.elements).toEqual([
      { id: '_customer', kind: 'box', name: 'Customer' },
      { id: '_shop', kind: 'box', name: 'Shop' },
      { id: '_bank', kind: 'box', name: 'Bank' },
    ])
    expect(diagram.interaction).toEqual({
      lifelines: [{ object: '_customer' }, { object: '_shop' }, { object: '_bank' }],
      fragments: [
        { id: 'm1', kind: 'sync', from: '_customer', to: '_shop', text: 'buy()' },
        { id: 'm2', kind: 'sync', from: '_shop', to: '_bank', text: 'pay(30)', gate: { end: 'to', name: 'pay', ref: 'f1' } },
        { id: 'f1', operator: 'ref', operands: [], text: 'Pay', interaction: '_paying', covers: ['_shop'] },
        { id: 'm3', kind: 'reply', from: '_bank', to: '_shop', text: 'paid', gate: { end: 'from', name: 'paid', ref: 'f1' } },
        { id: 'm4', kind: 'reply', from: '_shop', to: '_customer', text: 'done' },
      ],
    })
    expect(diagram.referred).toEqual({
      _paying: {
        name: 'Pay',
        boxes: [
          { id: '_bank', kind: 'box', name: 'Bank' },
          { id: '_shop', kind: 'box', name: 'Shop' },
        ],
        interaction: {
          lifelines: [{ object: '_bank' }, { object: '_shop' }],
          fragments: [
            { id: 'm1', kind: 'sync', from: '_shop', to: '_bank', text: 'pay(amount)', gate: { end: 'from', name: 'pay' } },
            { id: 'm2', kind: 'reply', from: '_bank', to: '_shop', text: 'paid', gate: { end: 'to', name: 'paid' } },
          ],
        },
      },
    })
    // Pay's log() goes out through a gate no use has: no lifeline to reach, so it is left out, and said.
    expect(report.notes).toEqual([{ count: 1, what: 'message', how: 'skipped: on a gate that binds to no message' }])
  })

  it('gives back a port of a part of no type and its connector, written as UML has them (#43)', () => {
    const untyped: Diagram = { ...ORDERS, elements: ORDERS.elements.map((one) => (one.id === 'engine' ? { ...one, uml: { metaclass: 'Property' as const } } : one)) }
    expect(roundTrip(untyped)).toEqual(untyped)
  })
})
