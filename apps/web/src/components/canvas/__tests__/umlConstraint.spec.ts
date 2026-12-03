import { describe, expect, it } from 'vitest'
import type { UmlElement } from '@drillgram/model'
import { constraintProblem, umlFormOf, umlOfForm } from '../umlForm'
import { keyList } from '../../../export/key'
// The parser the form is given once it has loaded it (J72).
import * as ocl from '@drillgram/model/ocl'

// An OCL constraint (UML 10/15) in the editor: its form keeps its OCL as typed, over lines, and
// says where it does not parse; the key names a constraint's note.

const RULE: UmlElement = { metaclass: 'Constraint', specification: 'context Person\n  inv: self.age >= 0' }

describe('the form of a constraint', () => {
  it('holds its OCL as typed and saves it, over lines', () => {
    const form = umlFormOf(RULE)
    expect(form.specification).toBe('context Person\n  inv: self.age >= 0')
    expect(umlOfForm(form, RULE)).toEqual({ metaclass: 'Constraint', stereotypes: [], specification: 'context Person\n  inv: self.age >= 0' })
    form.specification = '  inv: true  '
    expect(umlOfForm(form, RULE)).toEqual({ metaclass: 'Constraint', stereotypes: [], specification: 'inv: true' })
  })

  it('says where what is typed does not parse, and nothing while it parses or is empty', () => {
    expect(constraintProblem('inv: self.age >=', ocl)).toMatch(/^Does not parse at line 1, column 17: /)
    expect(constraintProblem('inv: self.age >= 0', ocl)).toBeUndefined()
    expect(constraintProblem('   ', ocl)).toBeUndefined()
  })
})

describe('the key of a diagram with a constraint', () => {
  it('names the note of a constraint', () => {
    const entries = keyList({ kinds: [], external: false, relationships: false, uml: { classifiers: true, abstract: false, relationships: [], multiplicities: false, constraints: true } })
    expect(entries.map((entry) => [entry.id, entry.words])).toContainEqual(['uml:constraint', 'Constraint: {OCL} in a note'])
  })
})
