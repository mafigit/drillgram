import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
// The text's entry puts the reader and writer in place for `sysmlFormat`.
import '../index'
import { sysmlFormat } from '../../format'
import { SYSML_METACLASSES, tidySysmlConnection, tidySysmlElement } from '../../model'
import { INTERCONNECTION_LINES } from '../../interconnection'
import { validateDiagram } from '../../../diagram/model'
import type { Diagram, DiagramElement, Relationship } from '../../../diagram/model'
import type { SysmlElement, SysmlMetaclass } from '../../model'

// Properties of the export (SysML 3/10, #95): a text imported and written back without an edit is
// the same text, byte for byte; a model drawn, written and read again is the same model.

// --- texts of somebody's own, imported and written back

const name = fc.constantFrom('A', 'B', 'Car', 'Engine', 'mass', 'wheel', "'Front Wheel'")
const space = fc.constantFrom(' ', '  ', '\t')
const note = fc.constantFrom('', ' // a note', ' //* a block note */', ' /* a comment */')
const leaf = fc.oneof(
  fc.tuple(fc.constantFrom('part def', 'port def', 'item def', 'attribute def', 'action def'), name, note).map(([k, n, c]) => `${k} ${n};${c}`),
  fc.tuple(fc.constantFrom('part', 'port', 'item', 'attribute', 'action', 'in attribute', 'abstract part'), name, fc.option(name), fc.option(fc.constantFrom('[1]', '[0..*]'))).map(
    ([k, n, t, m]) => `${k} ${n}${t ? ` : ${t}` : ''}${m ?? ''};`,
  ),
  fc.tuple(name, name, space).map(([a, b, s]) => `part def ${a}${s}:>${s}${b};`),
  fc.tuple(name, name).map(([a, b]) => `dependency from ${a} to ${b};`),
  fc.tuple(name, name).map(([a, b]) => `part ${a} :>> ${b} = 1;`),
  fc.constant('doc /* A note. */'),
  fc.constant('comment /* Said. */'),
  fc.constant('import ScalarValues::*;'),
  // SysML 4/10: connections, interfaces, bindings and flows, between names that may be boxes or not.
  fc.tuple(name, name, fc.constantFrom('connect %a to %b;', 'interface %a.p to %b;', 'bind %a = %b.q;', 'flow of Fuel from %a to %b.x;', 'succession flow %a to %b;', 'connection c : C connect %a to %b;')).map(
    ([a, b, form]) => form.replace('%a', a).replace('%b', b),
  ),
)
const member: fc.Arbitrary<string> = fc.letrec((tie) => ({
  member: fc.oneof(
    { depthSize: 'small' },
    leaf,
    fc.tuple(fc.constantFrom('package', 'part def', 'part', 'action def'), name, fc.array(tie('member') as fc.Arbitrary<string>, { maxLength: 4 }), fc.constantFrom('\n', '\n\n')).map(
      ([keyword, n, members, gap]) => `${keyword} ${n} {${gap}${members.map((m) => `    ${m.replace(/\n/g, '\n    ')}`).join(gap)}${gap}}`,
    ),
  ),
})).member as fc.Arbitrary<string>
const text = fc.tuple(fc.array(member, { minLength: 1, maxLength: 5 }), fc.constantFrom('\n', '\r\n', '\n\n')).map(([members, end]) => `${members.join('\n').replace(/\n/g, end === '\r\n' ? '\r\n' : '\n')}${end}`)

// --- models drawn in the app

/** Names unique in the whole model: nothing found by its name is hidden by another of that name. */
const BOX_NAMES = ['Vehicle', 'Engine', 'Front Wheel', 'wheel', 'Battery', 'fuel', 'Power', 'part', 'Größe', "it's", 'Car', 'axle']
const ROW_NAMES = ['mass', 'speed', 'range']
const PORT_NAMES = ['fuelIn', 'charge']
// A start and a done, a send and an accept stand in a flow and say what it does: written with it,
// they are drawn models of their own (behaviourDiagram.spec.ts, SysML 6/10).
const IN_A_FLOW: readonly SysmlMetaclass[] = ['StartNode', 'DoneNode', 'SendActionUsage', 'AcceptActionUsage']
// The junction of an n-ary connection (SysML 4/10) is its lines to its ends: written with them, it
// is a drawn model of its own (interconnection.spec.ts); alone it is a connection of no ends.
const JUNCTIONS: readonly SysmlMetaclass[] = ['ConnectionUsage', 'InterfaceUsage']
const METACLASS = fc.constantFrom<SysmlMetaclass>(...SYSML_METACLASSES.filter((metaclass) => !IN_A_FLOW.includes(metaclass) && !JUNCTIONS.includes(metaclass)))
const sysmlOf = (metaclass: SysmlMetaclass) =>
  fc
    .record(
      {
        isAbstract: fc.constant(true),
        shortName: fc.constantFrom('s1', 'S 2'),
        type: fc.constantFrom('Real', 'ISQ::MassValue', 'Engine'),
        multiplicity: fc.constantFrom('1', '0..*', '*', '2..4'),
        direction: fc.constantFrom('in' as const, 'out' as const, 'inout' as const),
        isConjugated: fc.constant(true),
        doc: fc.constantFrom('A thing.', 'Two\nlines.'),
        attributes: fc.uniqueArray(
          fc.record({ name: fc.constantFrom(...ROW_NAMES), type: fc.constantFrom('Real', 'String'), multiplicity: fc.constantFrom('1', '0..1'), direction: fc.constantFrom('in' as const, 'out' as const) }, { requiredKeys: ['name'] }),
          { selector: (row) => row.name, maxLength: 2 },
        ),
        // Ports of the compartment "ports" (#95): written as ports, read back as rows.
        ports: fc.uniqueArray(
          fc.record({ name: fc.constantFrom(...PORT_NAMES), type: fc.constantFrom('FuelPort', 'Plug'), isConjugated: fc.constant(true), direction: fc.constantFrom('in' as const, 'out' as const) }, { requiredKeys: ['name', 'type'] }),
          { selector: (row) => row.name, maxLength: 2 },
        ),
      },
      { requiredKeys: [] },
    )
    .map((parts) => tidySysmlElement({ ...parts, metaclass }) as SysmlElement)

interface Drawn {
  metaclass: SysmlMetaclass
  children: Drawn[]
}
/** Boxes in boxes, three deep at most. */
const nodeAt = (depth: number): fc.Arbitrary<Drawn> =>
  fc.record({ metaclass: METACLASS, children: depth === 0 ? fc.constant([]) : fc.array(nodeAt(depth - 1), { maxLength: 2 }) })
const tree: fc.Arbitrary<Drawn[]> = fc.array(nodeAt(2), { minLength: 1, maxLength: 3 })

/** A model drawn: boxes in boxes, the lines SysML writes in a header or as a dependency, places on some. */
const drawn: fc.Arbitrary<Diagram> = tree
  .chain((roots) => {
    const flat: { metaclass: SysmlMetaclass; inside?: number }[] = []
    const walk = (nodes: Drawn[], inside?: number) => {
      for (const node of nodes) {
        if (flat.length >= BOX_NAMES.length) return
        // An attribute usage in an owner that lists attributes is a row of it: drawn as a box only outside one.
        const owner = inside === undefined ? undefined : flat[inside]!.metaclass
        // So is a directed item of an action or a state: one of its parameters (SysML 6/10).
        const isParameter = node.metaclass === 'ItemUsage' && owner !== undefined && /^(Action|State|PerformAction)/.test(owner)
        // So is a concern in a requirement, a concern or a viewpoint (#103): a row of its concerns.
        const isConcernRow = node.metaclass === 'ConcernUsage' && owner !== undefined && /^(Requirement|Concern|Viewpoint)/.test(owner)
        const metaclass = (node.metaclass === 'AttributeUsage' && owner !== undefined && owner !== 'Package') || isParameter || isConcernRow ? 'PartUsage' : node.metaclass
        flat.push({ metaclass, ...(inside !== undefined && { inside }) })
        walk(node.children, flat.length - 1)
      }
    }
    walk(roots)
    return fc.tuple(
      fc.constant(flat),
      fc.tuple(...flat.map((box) => sysmlOf(box.metaclass))),
      fc.array(
        fc.tuple(
          fc.nat(flat.length - 1),
          fc.nat(flat.length - 1),
          fc.constantFrom('header', 'dependency'),
          fc.option(fc.constantFrom('Needs', 'Feeds it')),
          // How it is drawn (#95): kept in the package at the end. After its SysML data, in the order the reading gives the keys.
          fc.record({ colour: fc.constantFrom('red' as const, 'teal' as const), line: fc.constantFrom('dashed' as const, 'dotted' as const) }, { requiredKeys: [] }),
        ),
        { maxLength: 4 },
      ),
      fc.array(fc.option(fc.record({ x: fc.integer({ min: -200, max: 2000 }), y: fc.integer({ min: 0, max: 2000 }), width: fc.constantFrom(220, 240.5), height: fc.constantFrom(120, 160) })), { minLength: flat.length, maxLength: flat.length }),
      fc.option(fc.constantFrom('Overview', 'Vehicles')),
      fc.array(fc.tuple(fc.nat(flat.length - 1), fc.constantFrom('container', 'component'), fc.option(fc.constantFrom('Takes orders'))), { maxLength: 2 }),
      // A box's colour, outline and icons (#95), kept in the package at the end.
      fc.array(
        fc.record({ fill: fc.constantFrom('blue' as const, 'grey' as const), shape: fc.constantFrom('cylinder' as const, 'hexagon' as const), icons: fc.constantFrom(['postgresql'], ['aws-lambda']) }, { requiredKeys: [] }),
        { minLength: flat.length, maxLength: flat.length },
      ),
      // SysML 4/10: connections, interfaces, bindings and flows between any two boxes, with a name, a type, an item.
      fc.array(
        fc.tuple(fc.nat(flat.length - 1), fc.nat(flat.length - 1), fc.constantFrom(...INTERCONNECTION_LINES), fc.option(fc.constantFrom('hose', 'Fuel Line')), fc.option(fc.constantFrom('Link', 'Pkg::Link')), fc.option(fc.constantFrom('Fuel', 'fuel : Fuel'))),
        { maxLength: 3 },
      ),
    )
  })
  .map(([flat, sysmls, lines, places, title, c4, paints, connections]) => {
    const elements: DiagramElement[] = flat.map((box, at) => ({
      id: `e${at + 1}`,
      kind: 'box',
      name: BOX_NAMES[at]!,
      ...(box.metaclass === 'Package' && { shape: 'folder' as const }),
      ...(box.inside !== undefined && { inside: `e${box.inside + 1}` }),
      sysml: sysmls[at]!,
    }))
    paints.forEach((paint, at) => Object.assign(elements[at]!, paint))
    for (const [at, kind, description] of c4) {
      const element = elements[at]!
      element.kind = kind
      if (description !== null) element.description = description
    }
    const isDefinition = (at: number) => flat[at]!.metaclass.endsWith('Definition')
    const relationships: Relationship[] = []
    for (const [from, to, how, label, drawn] of lines) {
      if (from === to) continue
      if (how === 'dependency') relationships.push({ from: `e${from + 1}`, to: `e${to + 1}`, ...(label !== null && { label }), sysml: { metaclass: 'Dependency' }, ...drawn })
      // A definition specializes a definition; a usage subsets or redefines a usage.
      else if (isDefinition(from) && isDefinition(to)) relationships.push({ from: `e${from + 1}`, to: `e${to + 1}`, sysml: { metaclass: 'Specialization' }, ...drawn })
      else if (!isDefinition(from) && !isDefinition(to) && flat[from]!.metaclass !== 'Package' && flat[to]!.metaclass !== 'Package') {
        relationships.push({ from: `e${from + 1}`, to: `e${to + 1}`, sysml: { metaclass: label === null ? 'Subsetting' : 'Redefinition' }, ...drawn })
      }
    }
    for (const [from, to, metaclass, label, type, item] of connections) {
      relationships.push({ from: `e${from + 1}`, to: `e${to + 1}`, ...(label !== null && { label }), sysml: tidySysmlConnection({ metaclass, type, item })! })
    }
    const boxes = Object.fromEntries(places.flatMap((place, at) => (place === null ? [] : [[`e${at + 1}`, place]])))
    return {
      level: 'context' as const,
      notation: 'sysmlGeneral' as const,
      ...(title !== null && { title }),
      elements,
      relationships,
      ...(Object.keys(boxes).length > 0 && { layout: { boxes, lines: [] } }),
    }
  })

/** A diagram with every id put as the qualified name of its box: ids are the app's, made anew by an import. */
function byNames(diagram: Diagram): unknown {
  const byId = new Map(diagram.elements.map((element) => [element.id, element]))
  const qualified = (id: string): string => {
    const element = byId.get(id)!
    return element.inside === undefined ? element.name : `${qualified(element.inside)}::${element.name}`
  }
  const line = (relationship: Relationship) => JSON.stringify({ ...relationship, from: qualified(relationship.from), to: qualified(relationship.to) })
  return {
    ...diagram,
    elements: diagram.elements.map((element) => ({ ...element, id: qualified(element.id), ...(element.inside !== undefined && { inside: qualified(element.inside) }) })),
    relationships: diagram.relationships.map(line).sort(),
    ...(diagram.layout && { layout: Object.fromEntries(Object.entries(diagram.layout.boxes).map(([id, box]) => [qualified(id), box])) }),
  }
}

describe('the export, as properties', () => {
  it('writes an imported text back byte for byte when nothing was edited', () => {
    fc.assert(
      fc.property(text, (source) => {
        expect(sysmlFormat.serialize(sysmlFormat.parse(source))).toBe(source)
      }),
      { numRuns: 200 },
    )
  })

  it('reads a drawn model back as it was drawn: the same boxes, data, nesting, lines and places', () => {
    fc.assert(
      fc.property(drawn, (diagram) => {
        validateDiagram(diagram)
        const text = sysmlFormat.serialize(structuredClone(diagram))
        const read = sysmlFormat.parse(text)
        expect(byNames(read)).toEqual(byNames(diagram))
        // And written again from what was read: the same text.
        expect(sysmlFormat.serialize(read)).toBe(text)
      }),
      { numRuns: 150 },
    )
  })
})
