import { describe, expect, it } from 'vitest'
import {
  SYSML_CONNECTION_METACLASSES,
  allocationLabel,
  SYSML_CONNECTION_PARTS,
  isAllocationLine,
  sysmlConnectionProblem,
  sysmlLineKeyword,
  tidySysmlConnection,
} from '../../index'
import { ROOT_VIEW_ID, addObject, connect, emptyWorkspace, setViewNotation, validateWorkspace } from '../../index'

// SysML 8/10 (#100): allocations, lines between any boxes.

describe('allocations as lines', () => {
  it('adds the allocation usage and the allocation definition to the one list of lines, each with the parts it keeps', () => {
    expect(SYSML_CONNECTION_METACLASSES).toContain('AllocationUsage')
    expect(SYSML_CONNECTION_METACLASSES).toContain('AllocationDefinition')
    expect(SYSML_CONNECTION_PARTS.AllocationUsage).toEqual(['sourceChain', 'targetChain', 'type'])
    expect(SYSML_CONNECTION_PARTS.AllocationDefinition).toEqual(['sourceEnd', 'targetEnd'])
    expect(isAllocationLine('AllocationUsage')).toBe(true)
    expect(isAllocationLine('Dependency')).toBe(false)
  })

  it('says «allocate» on an allocation, «allocation def» on a definition', () => {
    expect(sysmlLineKeyword({ metaclass: 'AllocationUsage' })).toBe('«allocate»')
    expect(sysmlLineKeyword({ metaclass: 'AllocationDefinition' })).toBe('«allocation def»')
  })

  it('keeps what an allocation says, trimmed, and only what its metaclass has', () => {
    expect(tidySysmlConnection({ metaclass: 'AllocationUsage', type: ' LogicalToPhysical ', sourceChain: 'logical.torque', targetChain: '', sourceEnd: 'x' })).toEqual({
      metaclass: 'AllocationUsage',
      sourceChain: 'logical.torque',
      type: 'LogicalToPhysical',
    })
    expect(tidySysmlConnection({ metaclass: 'AllocationDefinition', sourceEnd: 'logical', targetEnd: 'physical', type: 'T' })).toEqual({
      metaclass: 'AllocationDefinition',
      sourceEnd: 'logical',
      targetEnd: 'physical',
    })
  })

  it('checks only the form of an allocation: a part its metaclass has not, or an empty one', () => {
    expect(sysmlConnectionProblem({ metaclass: 'AllocationUsage', type: 'T', sourceChain: 'a.b' })).toBeUndefined()
    expect(sysmlConnectionProblem({ metaclass: 'AllocationDefinition', type: 'T' })).toBe('only an allocation has a type')
    expect(sysmlConnectionProblem({ metaclass: 'AllocationUsage', sourceEnd: 'logical' })).toBe('only an allocation definition has a source end')
    expect(sysmlConnectionProblem({ metaclass: 'AllocationUsage', type: ' ' })).toBe('its type is empty')
    expect(sysmlConnectionProblem({ metaclass: 'Succession', sourceEnd: 'a' })).toBe('only an allocation definition has a source end')
  })

  it('runs between any boxes, of SysML or not, and the workspace stays valid', () => {
    let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'sysmlGeneral')
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Logic', { sysml: { metaclass: 'ActionUsage' } })
    ws = addObject(ws, ROOT_VIEW_ID, 'container', 'Server')
    ws = connect(ws, ROOT_VIEW_ID, 'Logic', 'Server', 'runs on', undefined, { metaclass: 'AllocationUsage', type: 'Deployment' })
    expect(ws.model.connections[0]!.sysml).toEqual({ metaclass: 'AllocationUsage', type: 'Deployment' })
    expect(() => validateWorkspace(ws)).not.toThrow()
  })
})

describe('what an allocation says on its line', () => {
  it('says its name and the allocation def it is typed by, as an interconnection line says its type', () => {
    expect(allocationLabel('torque', { metaclass: 'AllocationUsage', type: 'LogicalToPhysical' })).toBe('torque : LogicalToPhysical')
    expect(allocationLabel(undefined, { metaclass: 'AllocationUsage', type: 'LogicalToPhysical' })).toBe(': LogicalToPhysical')
    expect(allocationLabel('torque', { metaclass: 'AllocationUsage' })).toBe('torque')
    expect(allocationLabel(undefined, { metaclass: 'AllocationUsage' })).toBeUndefined()
    // Not of an allocation usage: nothing of its own.
    expect(allocationLabel('L2P', { metaclass: 'AllocationDefinition' })).toBeUndefined()
    expect(allocationLabel('x', undefined)).toBeUndefined()
  })
})
