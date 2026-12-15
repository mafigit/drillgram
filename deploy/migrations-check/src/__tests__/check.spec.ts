import { describe, expect, it } from 'vitest'
import { problems } from '../check.ts'

const released = ['0001_users.sql', '0002_marks.sql']

describe('the rule of the migrations', () => {
  it('takes a new migration after the released ones', () => {
    expect(problems(released, [{ status: 'A', name: '0003_spaces.sql' }])).toEqual([])
  })

  it('takes anything when none is released yet', () => {
    expect(problems([], [{ status: 'A', name: '0001_users.sql' }])).toEqual([])
  })

  it('refuses a released migration that was changed, and says to put the change in a new one', () => {
    const found = problems(released, [{ status: 'M', name: '0001_users.sql' }])
    expect(found).toHaveLength(1)
    expect(found[0]).toContain('0001_users.sql')
    expect(found[0]).toContain('new migration')
  })

  it('refuses a released migration that was deleted, or became something else', () => {
    expect(problems(released, [{ status: 'D', name: '0002_marks.sql' }])[0]).toContain('0002_marks.sql')
    expect(problems(released, [{ status: 'T', name: '0002_marks.sql' }])[0]).toContain('0002_marks.sql')
  })

  it('refuses a new migration that sorts before a released one, and names both', () => {
    const found = problems(released, [{ status: 'A', name: '0001_b.sql' }])
    expect(found).toHaveLength(1)
    expect(found[0]).toContain('0001_b.sql')
    expect(found[0]).toContain('0002_marks.sql')
  })

  it('names every problem, once each', () => {
    const found = problems(released, [
      { status: 'M', name: '0001_users.sql' },
      { status: 'D', name: '0002_marks.sql' },
      { status: 'A', name: '0003_spaces.sql' },
    ])
    expect(found).toHaveLength(2)
  })
})
