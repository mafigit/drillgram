import { describe, expect, it } from 'vitest'
import { addConstraintEvent, addPortEvent } from '../boxes'

// What "Add port" and "Add constraint" make of their form (J109, J113, #42). DiagramEditor.vue dispatches it; the
// core's answer is compared with it (packages/core/js/__tests__/boxFields.spec.ts).

describe('what "Add port" and "Add constraint" make of their form', () => {
  it('puts a port on the box it was asked for on, with what the form says of it in UML (J109)', () => {
    expect(addPortEvent('v', 'api', 'orders', { uml: { metaclass: 'Port', provided: ['IOrders'] } })).toEqual({ type: 'portAdded', view: 'v', object: 'api', name: 'orders', uml: { metaclass: 'Port', provided: ['IOrders'] } })
    expect(addPortEvent('v', 'api', 'orders', {})).toEqual({ type: 'portAdded', view: 'v', object: 'api', name: 'orders' })
  })

  it('writes a constraint on a box or a line, with a title where one is typed (J113, #42)', () => {
    expect(addConstraintEvent('v', { object: 'person' }, ' Of age ', ' inv: self.age >= 18 ')).toEqual({ type: 'constraintAdded', view: 'v', object: 'person', specification: 'inv: self.age >= 18', name: 'Of age' })
    expect(addConstraintEvent('v', { connection: 'c1' }, ' ', 'inv: true')).toEqual({ type: 'constraintAdded', view: 'v', connection: 'c1', specification: 'inv: true' })
  })

  it('makes no constraint without its OCL: the form stays open', () => {
    expect(addConstraintEvent('v', { object: 'person' }, 'Of age', ' ')).toBeUndefined()
    expect(addConstraintEvent('v', { object: 'person' }, 'Of age')).toBeUndefined()
  })
})
