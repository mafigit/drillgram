import { describe, expect, it } from 'vitest'
import { readSysmlMembers, sysmlName, sysmlQualifiedName, sysmlString, writeSysml } from '../index'
import { read } from './helpers'
import type { SysmlMemberDescription } from '../index'

// Fresh SysML v2 text from a description (SysML 3/10), and the text read back to it.

const MODEL: SysmlMemberDescription[] = [
  {
    kind: 'element',
    metaclass: 'Package',
    name: 'Vehicles',
    doc: 'What moves.',
    members: [
      {
        kind: 'element',
        metaclass: 'PartDefinition',
        name: 'Vehicle',
        isAbstract: true,
        members: [
          { kind: 'element', metaclass: 'AttributeUsage', name: 'mass', type: 'ScalarValues::Real', value: '1500' },
          { kind: 'element', metaclass: 'PortUsage', name: 'fuelIn', direction: 'in', type: 'FuelPort', isConjugated: true },
        ],
      },
      { kind: 'element', metaclass: 'PartDefinition', name: 'Sports Car', shortName: 'SC', specializes: ['Vehicle'], doc: 'Fast.\nAnd red.' },
      { kind: 'element', metaclass: 'PartUsage', name: 'wheels', type: 'Wheel', multiplicity: '[4]', specializes: ['parts'], redefines: ['Vehicle::wheels'] },
      { kind: 'element', metaclass: 'PortDefinition', name: 'FuelPort' },
      { kind: 'element', metaclass: 'RequirementDefinition', name: 'Range' },
      { kind: 'relationship', relationship: 'satisfy', source: 'wheels', target: 'Range' },
      { kind: 'relationship', relationship: 'connect', source: 'a.p', target: 'b.q' },
      { kind: 'text', text: 'import ISQ::*;' },
    ],
  },
  { kind: 'element', metaclass: 'Package', name: 'Empty' },
]

const TEXT = `package Vehicles {
    doc /* What moves. */
    abstract part def Vehicle {
        attribute mass : ScalarValues::Real = 1500;
        in port fuelIn : ~FuelPort;
    }
    part def <SC> 'Sports Car' :> Vehicle {
        doc /*
         * Fast.
         * And red.
         */
    }
    part wheels : Wheel[4] :> parts :>> Vehicle::wheels;
    port def FuelPort;
    requirement def Range;
    satisfy Range by wheels;
    connect a.p to b.q;
    import ISQ::*;
}

package Empty;
`

describe('fresh text', () => {
  it('writes a description as idiomatic SysML v2: 4 spaces a level, one element a line, a blank line between packages', () => {
    expect(writeSysml(MODEL)).toBe(TEXT)
  })

  it('reads its own text back to the same description', () => {
    expect(readSysmlMembers(read(TEXT))).toEqual(MODEL)
  })

  it('writes the line ends it is told, and nothing for no members', () => {
    expect(writeSysml([MODEL[1]!, MODEL[1]!], { eol: '\r\n' })).toBe('package Empty;\r\n\r\npackage Empty;\r\n')
    expect(writeSysml([])).toBe('')
  })

  it('writes every relationship statement', () => {
    const relationships = (['connect', 'bind', 'allocate', 'flow', 'succession', 'satisfy', 'dependency'] as const).map(
      (relationship): SysmlMemberDescription => ({ kind: 'relationship', relationship, source: relationship === 'dependency' ? 'P::a' : 'a.x', target: 'b' }),
    )
    const text = writeSysml([{ kind: 'element', metaclass: 'Package', name: 'P', members: relationships }])
    expect(text).toBe(
      'package P {\n    connect a.x to b;\n    bind a.x = b;\n    allocate a.x to b;\n    flow a.x to b;\n    first a.x then b;\n    satisfy b by a.x;\n    dependency P::a to b;\n}\n',
    )
    expect(readSysmlMembers(read(text))).toEqual([{ kind: 'element', metaclass: 'Package', name: 'P', members: relationships }])
  })

  it('keeps as text what it would not write the same, indented anew', () => {
    const text = 'package P {\n    private part a;\n    part def B {\n        #Safety part c;\n        part  d;\n    }\n    part def E { }\n    connection c connect a to b;\n}\n'
    expect(readSysmlMembers(read(text))).toEqual([
      {
        kind: 'element',
        metaclass: 'Package',
        name: 'P',
        members: [
          { kind: 'text', text: 'private part a;' },
          {
            kind: 'element',
            metaclass: 'PartDefinition',
            name: 'B',
            members: [
              { kind: 'text', text: '#Safety part c;' },
              { kind: 'text', text: 'part  d;' },
            ],
          },
          { kind: 'text', text: 'part def E { }' },
          { kind: 'text', text: 'connection c connect a to b;' },
        ],
      },
    ])
    expect(writeSysml(readSysmlMembers(read(text)))).toBe(text)
  })

  it('keeps a member of several lines as text with its lines, indented anew', () => {
    const description: SysmlMemberDescription[] = [
      { kind: 'element', metaclass: 'Package', name: 'P', members: [{ kind: 'text', text: 'private action a {\n    first start;\n\n    then done;\n}' }] },
    ]
    const text = writeSysml(description)
    expect(text).toBe('package P {\n    private action a {\n        first start;\n\n        then done;\n    }\n}\n')
    expect(readSysmlMembers(read(text))).toEqual(description)
  })
})

describe('names', () => {
  it('quotes names that are not basic names or that are reserved words, and escapes', () => {
    expect([sysmlName('Car'), sysmlName('_a1'), sysmlName('Sports Car'), sysmlName('part'), sysmlName("it's"), sysmlName('a\\b'), sysmlName('1a')]).toEqual([
      'Car',
      '_a1',
      "'Sports Car'",
      "'part'",
      "'it\\'s'",
      "'a\\\\b'",
      "'1a'",
    ])
    expect(sysmlQualifiedName(['Vehicles', 'Front Wheel'])).toBe("Vehicles::'Front Wheel'")
    expect(sysmlString('say "hi"\n')).toBe('"say \\"hi\\"\\n"')
  })

  it('reads a quoted name back as it was', () => {
    for (const name of ['Sports Car', 'part', "it's", 'a\\b', 'tab\there', 'Größe']) {
      const [element] = readSysmlMembers(read(writeSysml([{ kind: 'element', metaclass: 'PartDefinition', name }])))
      expect(element).toEqual({ kind: 'element', metaclass: 'PartDefinition', name })
    }
  })
})
