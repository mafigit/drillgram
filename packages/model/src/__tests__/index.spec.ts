import { describe, it, expect, expectTypeOf } from 'vitest'
import type { C4Level } from '../index'

describe('C4Level', () => {
  // The four levels, and the deployment diagram the formats write too (J91).
  it('is the union of the four C4 levels and the deployment diagram', () => {
    expectTypeOf<C4Level>().toEqualTypeOf<'context' | 'container' | 'component' | 'code' | 'deployment'>()
  })

  it('accepts a C4 level', () => {
    const level: C4Level = 'container'
    expect(level).toBe('container')
  })
})
