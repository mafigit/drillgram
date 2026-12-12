import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { readSysmlDiagram } from '../index'
import { sysmlFormat } from '../../format'
import { validateDiagram } from '../../../diagram/model'
import type { Diagram, DiagramElement, Relationship } from '../../../diagram/model'

// SysML 8/10 (#100): allocations read into lines and written back.

/** J147's model: a logical and a physical architecture and the allocations between them. */
const VEHICLE = `package Vehicle {
    package Logical {
        part def LogicalElement;
        part torqueGenerator : LogicalElement;
        part electricalGenerator : LogicalElement;
    }
    package Physical {
        part def PhysicalElement;
        part engine : PhysicalElement;
        part alternator : PhysicalElement;
    }
    allocation def LogicalToPhysical {
        end logical : Logical::LogicalElement;
        end physical : Physical::PhysicalElement;
    }
    allocation torqueAllocation : LogicalToPhysical allocate Logical::torqueGenerator to Physical::engine;
    allocate Logical::electricalGenerator to Physical::alternator;
}
`

/** Nested allocations, chains, and what stays text. */
const NESTED = `package Car {
    part logical {
        part control;
        part sensing;
    }
    part physical {
        part ecu;
        part camera;
    }
    allocate logical to physical {
        allocate logical.control to physical.ecu;
    }
    allocate logical.sensing.rate to physical.camera;
    allocate (l ::> logical, p ::> physical);
    allocate logical to Elsewhere::thing;
    allocation def Loose;
}
`

const named = (diagram: Diagram, name: string): DiagramElement => {
  const found = diagram.elements.find((element) => element.name === name)
  if (found === undefined) throw new Error(`no ${name}`)
  return found
}
const nameOf = (diagram: Diagram) => (id: string) => diagram.elements.find((element) => element.id === id)?.name
const lines = (diagram: Diagram, metaclass?: string): string[] =>
  diagram.relationships
    .filter((line) => metaclass === undefined || line.sysml?.metaclass === metaclass)
    .map((line) => {
      const { metaclass: kind, ...parts } = (line.sysml ?? {}) as { metaclass: string }
      return `${nameOf(diagram)(line.from)} -> ${nameOf(diagram)(line.to)} ${kind}${Object.keys(parts).length > 0 ? ` ${JSON.stringify(parts)}` : ''}${line.label === undefined ? '' : ` "${line.label}"`}`
    })
/** The lines of a text that differ from another's, as `-old` and `+new`, in order. */
function changed(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return [...a.slice(start, a.length - end).map((line) => `-${line}`), ...b.slice(start, b.length - end).map((line) => `+${line}`)]
}

describe('allocations imported', () => {
  it('draws an allocation as a line between the boxes it allocates, named and typed as written', () => {
    const { diagram } = readSysmlDiagram(VEHICLE)
    expect(() => validateDiagram(diagram)).not.toThrow()
    expect(lines(diagram, 'AllocationUsage')).toEqual([
      'torqueGenerator -> engine AllocationUsage {"type":"LogicalToPhysical"} "torqueAllocation"',
      'electricalGenerator -> alternator AllocationUsage',
    ])
    expect(named(diagram, 'Vehicle').sysml?.unmapped).toBeUndefined()
  })

  it('draws an allocation def as a line between the types of its two ends, with the names of its ends', () => {
    const { diagram } = readSysmlDiagram(VEHICLE)
    expect(lines(diagram, 'AllocationDefinition')).toEqual(['LogicalElement -> PhysicalElement AllocationDefinition {"sourceEnd":"logical","targetEnd":"physical"} "LogicalToPhysical"'])
  })

  it('reads nested allocations, runs a chain to its innermost box and keeps the chain, keeps the rest as text', () => {
    const { diagram } = readSysmlDiagram(NESTED)
    expect(lines(diagram)).toEqual([
      'logical -> physical AllocationUsage',
      'control -> ecu AllocationUsage',
      'sensing -> camera AllocationUsage {"sourceChain":"logical.sensing.rate"}',
    ])
    expect(named(diagram, 'Car').sysml?.unmapped).toEqual(['allocate (l ::> logical, p ::> physical);', 'allocate logical to Elsewhere::thing;', 'allocation def Loose;'])
  })
})

describe('allocations exported', () => {
  it('gives an imported text back byte for byte while nothing was edited', () => {
    for (const text of [VEHICLE, NESTED]) expect(sysmlFormat.serialize(sysmlFormat.parse(text))).toBe(text)
  })

  it('writes a new allocation as a statement in the innermost box around both ends', () => {
    const diagram = sysmlFormat.parse(VEHICLE)
    diagram.relationships.push({ from: named(diagram, 'electricalGenerator').id, to: named(diagram, 'engine').id, sysml: { metaclass: 'AllocationUsage' } })
    const text = sysmlFormat.serialize(diagram)
    expect(changed(VEHICLE, text)).toEqual(['+    allocate Logical::electricalGenerator to Physical::engine;'])
    expect(text).toContain('    allocate Logical::electricalGenerator to Physical::alternator;\n    allocate Logical::electricalGenerator to Physical::engine;\n}')
  })

  it('takes out an allocation that is gone, and writes one that changed anew where it stood', () => {
    const diagram = sysmlFormat.parse(VEHICLE)
    const alternator = named(diagram, 'alternator').id
    diagram.relationships = diagram.relationships.filter((line) => line.to !== alternator)
    const torque = diagram.relationships.find((line) => line.label === 'torqueAllocation')!
    torque.sysml = { metaclass: 'AllocationUsage' }
    torque.label = 'torque'
    expect(changed(VEHICLE, sysmlFormat.serialize(diagram))).toEqual([
      '-    allocation torqueAllocation : LogicalToPhysical allocate Logical::torqueGenerator to Physical::engine;',
      '-    allocate Logical::electricalGenerator to Physical::alternator;',
      '+    allocation torque allocate Logical::torqueGenerator to Physical::engine;',
    ])
  })

  it('writes the allocations nested in one that is gone anew, so they stay', () => {
    const diagram = sysmlFormat.parse(NESTED)
    const outer = diagram.relationships.find((line) => nameOf(diagram)(line.from) === 'logical')!
    diagram.relationships = diagram.relationships.filter((line) => line !== outer)
    const text = sysmlFormat.serialize(diagram)
    expect(text).not.toContain('allocate logical to physical')
    expect(text).toContain('    allocate logical.control to physical.ecu;\n')
    expect(lines(readSysmlDiagram(text).diagram).sort()).toEqual(lines(diagram).sort())
  })

  it('writes drawn allocations fresh: a usage in the box around both ends, a definition with its ends; read back the same', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'P', kind: 'box', name: 'P', sysml: { metaclass: 'Package' } },
        { id: 'LE', kind: 'box', name: 'LE', inside: 'P', sysml: { metaclass: 'PartDefinition' } },
        { id: 'PE', kind: 'box', name: 'PE', inside: 'P', sysml: { metaclass: 'PartDefinition' } },
        { id: 'l', kind: 'box', name: 'l', inside: 'P', sysml: { metaclass: 'PartUsage', type: 'LE' } },
        { id: 'x', kind: 'box', name: 'x', inside: 'l', sysml: { metaclass: 'PartUsage' } },
        { id: 'p', kind: 'box', name: 'p', inside: 'P', sysml: { metaclass: 'PartUsage', type: 'PE' } },
      ],
      relationships: [
        { from: 'LE', to: 'PE', label: 'L2P', sysml: { metaclass: 'AllocationDefinition', sourceEnd: 'logical', targetEnd: 'physical' } },
        { from: 'l', to: 'p', label: 'a', sysml: { metaclass: 'AllocationUsage', type: 'L2P' } },
        { from: 'x', to: 'p', sysml: { metaclass: 'AllocationUsage' } },
      ],
    }
    const text = sysmlFormat.serialize(structuredClone(drawn))
    expect(text).toContain('    allocation def L2P {\n        end logical : LE;\n        end physical : PE;\n    }\n')
    expect(text).toContain('    allocation a : L2P allocate l to p;\n')
    expect(text).toContain('    allocate l.x to p;\n')
    expect(lines(sysmlFormat.parse(text))).toEqual(lines(drawn))
  })

  it('writes the ends a drawn allocation def does not name as SysML does, with no name: they redefine Allocation’s source and target by their place; read back the same', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'LE', kind: 'box', name: 'LE', sysml: { metaclass: 'PartDefinition' } },
        { id: 'PE', kind: 'box', name: 'PE', sysml: { metaclass: 'PartDefinition' } },
      ],
      relationships: [
        { from: 'LE', to: 'PE', label: 'L2P', sysml: { metaclass: 'AllocationDefinition' } },
        { from: 'PE', to: 'LE', label: 'Back', sysml: { metaclass: 'AllocationDefinition', targetEnd: 'logical' } },
      ],
    }
    const text = sysmlFormat.serialize(structuredClone(drawn))
    expect(text).toContain('allocation def L2P {\n    end : LE;\n    end : PE;\n}\n')
    expect(text).toContain('allocation def Back {\n    end : PE;\n    end logical : LE;\n}\n')
    expect(text).not.toMatch(/end (source|target)\b/)
    expect(lines(sysmlFormat.parse(text))).toEqual(lines(drawn))
  })

  it('reads an allocation def with ends of no name as a line, and gives the text back byte for byte', () => {
    const text = 'part def L;\npart def P;\nallocation def L2P {\n    end : L;\n    end : P;\n}\n'
    const { diagram } = readSysmlDiagram(text)
    expect(lines(diagram)).toEqual(['L -> P AllocationDefinition "L2P"'])
    expect(sysmlFormat.serialize(diagram)).toBe(text)
  })

  it('writes drawn allocations between generated boxes and reads them back the same (property)', () => {
    const names = ['a', 'b', 'c', 'd', 'e']
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 0, max: 4 }), fc.integer({ min: 0, max: 4 }), fc.option(fc.constantFrom('alloc', 'other'), { nil: undefined }), fc.option(fc.constantFrom('T', 'Q::R'), { nil: undefined })), { maxLength: 6 }),
        (pairs) => {
          const elements: DiagramElement[] = [
            { id: 'P', kind: 'box', name: 'P', sysml: { metaclass: 'Package' } },
            ...names.map((name, at): DiagramElement => ({ id: name, kind: 'box', name, inside: at < 3 ? 'P' : 'a', sysml: { metaclass: 'PartUsage' } })),
          ]
          const relationships: Relationship[] = pairs
            .filter(([from, to]) => from !== to)
            .map(([from, to, label, type]) => ({ from: names[from]!, to: names[to]!, ...(label !== undefined && { label }), sysml: { metaclass: 'AllocationUsage', ...(type !== undefined && { type }) } }))
          const drawn: Diagram = { level: 'context', notation: 'sysmlGeneral', elements, relationships }
          const read = sysmlFormat.parse(sysmlFormat.serialize(structuredClone(drawn)))
          expect(lines(read).sort()).toEqual(lines(drawn).sort())
        },
      ),
      { numRuns: 60 },
    )
  })
})
