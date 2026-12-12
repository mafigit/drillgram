import { describe, expect, it } from 'vitest'
import { SYSML_RELATIONSHIP_LABEL } from '../sysmlForm'
import { sysmlDashed, sysmlEndMark } from '../sysmlEnds'
import { keyList, sysmlKeyParts } from '../../../export/key'

// SysML 8/10 (#100): allocations on the canvas and in the key.

describe('a line of allocation', () => {
  it('is dashed with an open arrow at what it is allocated to', () => {
    for (const metaclass of ['AllocationUsage', 'AllocationDefinition'] as const) {
      expect(sysmlEndMark({ metaclass }, 'target')).toBe('arrow')
      expect(sysmlEndMark({ metaclass }, 'source')).toBe('none')
      expect(sysmlDashed({ metaclass })).toBe(true)
    }
  })

  it('is offered in the form of a line, by its name', () => {
    expect(SYSML_RELATIONSHIP_LABEL.AllocationUsage).toBe('Allocation')
    expect(SYSML_RELATIONSHIP_LABEL.AllocationDefinition).toBe('Allocation def')
  })

  it('has an entry in the key, with its keyword and its sign: dashed with an arrow', () => {
    const entries = keyList({
      kinds: [],
      shapes: [],
      sysml: { definitions: false, usages: false, abstract: false, packages: false, ports: false, relationships: ['AllocationUsage', 'AllocationDefinition'] },
    } as never)
    expect(entries.filter((entry) => entry.id.startsWith('sysml:')).map((entry) => [entry.id, entry.words])).toEqual([
      ['sysml:allocation-usage', 'Allocation «allocate»: to what it is allocated to'],
      ['sysml:allocation-definition', 'Allocation def «allocation def»: between the definitions of its ends'],
    ])
    expect(sysmlKeyParts('AllocationUsage')).toEqual(sysmlKeyParts('Dependency'))
  })
})
