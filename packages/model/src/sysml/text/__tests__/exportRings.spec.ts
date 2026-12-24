import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { parseSysml, readSysmlDiagram } from '../index'
import { sysmlFormat } from '../../format'
import { validateDiagram } from '../../../diagram/model'
import type { Diagram, DiagramElement, Relationship } from '../../../diagram/model'
import type { SysmlMetaclass } from '../../model'

// Models whose boxes inherit from each other in a ring (#119): a box subsets one inside it, which
// goes on to a box around the one it came from. SysML allows it, and a name is looked for while such
// a ring is followed without asking again for a name whose own answer is still open (KerML 8.2.3.5):
// so a header may not name a box by what is inherited through that very header. Such a name is written
// with its owners, and every line comes back.

/** The lines of a diagram, each by the names of its boxes: `wheel Subsetting Power`. */
function linesOf(diagram: Diagram): string[] {
  const names = new Map(diagram.elements.map((element) => [element.id, element.name]))
  return diagram.relationships.map((line) => `${names.get(line.from)} ${line.sysml?.metaclass} ${names.get(line.to)}`).sort()
}
/** The names of a text that find nothing in it, by where they are written; `known`: names of no box. */
function lost(text: string, known: readonly string[] = []): string[] {
  const document = parseSysml(text)
  return [...document.all()].flatMap((element) =>
    element.references.filter((reference) => !known.includes(reference.text) && document.resolve(reference) === undefined).map((reference) => `${element.qualifiedName}: ${reference.text}`),
  )
}
const box = (id: string, metaclass: SysmlMetaclass, inside?: string): DiagramElement => ({ id: id.replace(' ', ''), kind: 'box', name: id, ...(inside !== undefined && { inside }), sysml: { metaclass } })
const line = (from: string, metaclass: 'Subsetting' | 'Specialization' | 'Redefinition', to: string): Relationship => ({ from, to, sysml: { metaclass } })
const model = (elements: DiagramElement[], relationships: Relationship[]): Diagram => ({ level: 'context', notation: 'sysmlGeneral', elements, relationships })

describe('a header in a ring of boxes that inherit from each other', () => {
  it('names a box with its owners where its name alone is inherited through that header', () => {
    const diagram = model(
      [
        box('Vehicle', 'AnalysisCaseUsage'),
        box('Engine', 'OccurrenceUsage', 'Vehicle'),
        box('Front Wheel', 'ConstraintUsage', 'Engine'),
        box('wheel', 'PerformActionUsage'),
        box('Battery', 'ItemDefinition', 'wheel'),
        box('fuel', 'ConstraintDefinition', 'Battery'),
        box('Power', 'ConcernUsage', 'Battery'),
      ],
      // wheel has Vehicle's Engine by way of Power, whose header says so.
      [line('wheel', 'Subsetting', 'Power'), line('Power', 'Subsetting', 'FrontWheel'), line('FrontWheel', 'Subsetting', 'Vehicle')],
    )
    const text = sysmlFormat.serialize(diagram)
    expect(lost(text)).toEqual([])
    expect(text).toContain("concern Power :> Vehicle::Engine::'Front Wheel';")
    const read = sysmlFormat.parse(text)
    expect(linesOf(read)).toEqual(linesOf(diagram))
    expect(sysmlFormat.serialize(read)).toBe(text)
  })

  it('keeps the short name where what is inherited goes round nothing', () => {
    const text = sysmlFormat.serialize(
      model(
        [box('Vehicle', 'PartDefinition'), box('engine', 'PartUsage', 'Vehicle'), box('Car', 'PartDefinition'), box('motor', 'PartUsage', 'Car')],
        [line('Car', 'Specialization', 'Vehicle'), line('motor', 'Redefinition', 'engine')],
      ),
    )
    expect(text).toContain('part motor :>> engine;')
    expect(lost(text)).toEqual([])
  })
})

const NAMES = ['Vehicle', 'Engine', 'Front Wheel', 'wheel', 'Battery', 'fuel', 'Power', 'part', 'Car', 'axle']
const TYPES = ['Engine', "'Front Wheel'", 'Power', 'Vehicle::Engine', 'Real', 'ISQ::MassValue']

/** Boxes in boxes and many headers between them, to a box around and to one inside: rings of many kinds, where one drawing in forty lost a line before (#119). */
const rings: fc.Arbitrary<Diagram> = fc
  .tuple(
    fc.array(
      fc.record({
        definition: fc.constantFrom(...Array<boolean>(9).fill(false), true),
        inside: fc.option(fc.nat(NAMES.length), { freq: 4 }),
        type: fc.option(fc.constantFrom(...TYPES), { freq: 1, nil: undefined }),
        // Text no view draws, kept on its box.
        kept: fc.option(fc.constantFrom('comment /* Said. */', 'calc drive;'), { freq: 1, nil: undefined }),
      }),
      { minLength: 5, maxLength: NAMES.length, size: 'max' },
    ),
    fc.array(fc.tuple(fc.nat(NAMES.length), fc.nat(NAMES.length), fc.boolean()), { minLength: 8, maxLength: 24, size: 'max' }),
  )
  .map(([boxes, headers]) => {
    const elements = boxes.map(({ definition, inside, type, kept }, at): DiagramElement => ({
      id: `e${at}`,
      kind: 'box',
      name: NAMES[at]!,
      ...(inside !== null && at > 0 && { inside: `e${inside % at}` }),
      sysml: { metaclass: definition ? 'OccurrenceDefinition' : 'OccurrenceUsage', ...(!definition && type !== undefined && { type }), ...(kept !== undefined && { unmapped: [kept] }) },
    }))
    const relationships = headers.flatMap(([a, b, redefines]): Relationship[] => {
      const [from, to] = [a % boxes.length, b % boxes.length]
      if (from === to || boxes[from]!.definition !== boxes[to]!.definition) return []
      return [line(`e${from}`, boxes[from]!.definition ? 'Specialization' : redefines ? 'Redefinition' : 'Subsetting', `e${to}`)]
    })
    return model(elements, relationships)
  })

describe('the names of headers in rings, as properties', () => {
  it('every line of a drawn model comes back', () => {
    fc.assert(
      fc.property(rings, (diagram) => {
        validateDiagram(diagram)
        const text = sysmlFormat.serialize(structuredClone(diagram))
        expect(lost(text, TYPES)).toEqual([])
        expect(readSysmlDiagram(text).leftOut).toEqual([])
        const read = sysmlFormat.parse(text)
        expect(linesOf(read)).toEqual(linesOf(diagram))
        expect(sysmlFormat.serialize(read)).toBe(text)
      }),
      { numRuns: 100 },
    )
  })

  it('a text with the owners left off its names is told of wherever it loses a line', () => {
    let told = 0
    fc.assert(
      fc.property(rings, (diagram) => {
        const untyped = { ...diagram, elements: diagram.elements.map((element) => ({ ...element, sysml: { metaclass: element.sysml!.metaclass, ...(element.sysml!.unmapped !== undefined && { unmapped: element.sysml!.unmapped }) } })) }
        const text = sysmlFormat.serialize(untyped).replace(/(\$::|\b\w+::|'[^'\n]*'::)+/g, '')
        const { diagram: read, leftOut } = readSysmlDiagram(text)
        expect(leftOut.length > 0, text).toBe(read.relationships.length < diagram.relationships.length)
        if (leftOut.length > 0) told++
      }),
      { numRuns: 100 },
    )
    expect(told).toBeGreaterThan(25)
  })

  it('every line comes back from an imported text that lines were drawn into and taken out of', () => {
    fc.assert(
      fc.property(rings, fc.array(fc.constantFrom('stays', 'stays', 'drawn', 'gone'), { minLength: 24, maxLength: 24 }), (diagram, fates) => {
        const only = (...kept: string[]) => diagram.relationships.filter((_, at) => kept.includes(fates[at]!))
        // A text of somebody's own: its comment keeps it, and it is written from itself.
        const edited = sysmlFormat.parse(`// Mine.\n${sysmlFormat.serialize({ ...diagram, relationships: only('stays', 'gone') })}`)
        const ids = new Map(edited.elements.map((element) => [element.name, element.id]))
        const now = (id: string) => ids.get(diagram.elements.find((element) => element.id === id)!.name)!
        edited.relationships = only('stays', 'drawn').map((one) => ({ ...one, from: now(one.from), to: now(one.to) }))
        const text = sysmlFormat.serialize(structuredClone(edited))
        expect(text.startsWith('// Mine.')).toBe(true)
        expect(lost(text, TYPES)).toEqual([])
        expect(linesOf(sysmlFormat.parse(text))).toEqual(linesOf(edited))
      }),
      { numRuns: 100 },
    )
  })
})
