import { describe, expect, it } from 'vitest'
import { emptyWorkspace } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { isSysmlNotation, usesSysml } from '../sysmlInUse'
import { isUmlNotation, usesUml } from '../umlInUse'

const box = { id: 'a', kind: 'box', name: 'A' } as const

describe('SysML only where it is in use (J139)', () => {
  it('takes the SysML general view for SysML, and for no UML', () => {
    expect(isSysmlNotation('sysmlGeneral')).toBe(true)
    expect(isSysmlNotation(undefined)).toBe(false)
    expect(isSysmlNotation('c4')).toBe(false)
    expect(isSysmlNotation('umlClass')).toBe(false)
    expect(isUmlNotation('sysmlGeneral')).toBe(false)
  })

  it('finds no SysML in an empty workspace, a C4 one or a UML one', () => {
    expect(usesSysml(emptyWorkspace())).toBe(false)
    const uml: Workspace = { ...emptyWorkspace(), model: { objects: [{ ...box, uml: { metaclass: 'Class' } }], connections: [] }, views: [{ ...emptyWorkspace().views[0]!, notation: 'umlClass' }] }
    expect(usesSysml(uml)).toBe(false)
  })

  it('finds it in a view in its notation, a box or a connection with SysML data; which is no UML', () => {
    const ws = emptyWorkspace()
    const view: Workspace = { ...ws, views: [...ws.views, { id: 'v', positions: {}, connections: [], notation: 'sysmlGeneral' }] }
    expect(usesSysml(view)).toBe(true)
    expect(usesUml(view)).toBe(false)
    expect(usesSysml({ ...ws, model: { objects: [{ ...box, sysml: { metaclass: 'PartDefinition' } }], connections: [] } })).toBe(true)
    const line = { id: 'c', from: 'a', to: 'a', sysml: { metaclass: 'Specialization' } }
    expect(usesSysml({ ...ws, model: { objects: [box], connections: [line] } } as Workspace)).toBe(true)
  })
})
