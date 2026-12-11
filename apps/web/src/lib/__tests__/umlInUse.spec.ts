import { describe, expect, it } from 'vitest'
import { emptyWorkspace } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { isUmlNotation, usesUml } from '../umlInUse'

const box = { id: 'a', kind: 'container', name: 'A' } as const

describe('UML only where it is in use (J117)', () => {
  it('takes every notation but C4, SysML\'s and none for UML', () => {
    expect(isUmlNotation(undefined)).toBe(false)
    expect(isUmlNotation('c4')).toBe(false)
    expect(isUmlNotation('umlClass')).toBe(true)
    expect(isUmlNotation('umlSequence')).toBe(true)
  })

  it('finds no UML in an empty workspace nor in a C4 one', () => {
    expect(usesUml(emptyWorkspace())).toBe(false)
    const c4: Workspace = { ...emptyWorkspace(), model: { objects: [box], connections: [] }, views: [{ ...emptyWorkspace().views[0]!, notation: 'c4' }] }
    expect(usesUml(c4)).toBe(false)
  })

  it('finds it in a view in a UML notation, an interaction, a box or a connection with UML data', () => {
    const ws = emptyWorkspace()
    expect(usesUml({ ...ws, views: [...ws.views, { id: 'v', positions: {}, connections: [], notation: 'umlState' }] })).toBe(true)
    expect(usesUml({ ...ws, views: [...ws.views, { id: 'v', positions: {}, connections: [], interaction: 'i' }] })).toBe(true)
    expect(usesUml({ ...ws, model: { objects: [{ ...box, uml: { metaclass: 'Class' } }], connections: [] } })).toBe(true)
    const line = { id: 'c', from: 'a', to: 'a', uml: { metaclass: 'Association' } }
    expect(usesUml({ ...ws, model: { objects: [box], connections: [line] } } as Workspace)).toBe(true)
  })
})
