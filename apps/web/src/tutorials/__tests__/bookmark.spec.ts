import { afterEach, describe, expect, it, vi } from 'vitest'
import { bookmarkInWorkspace, bookmarkOf, keepBookmark, newBookmark } from '../bookmark'

// Where a learner is in a course, kept in this browser (Tutorial 2/11; owner, Q1 A).

afterEach(() => {
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('the bookmark of a course', () => {
  it('is kept in this browser, by course, and found by the workspace the course opened in', () => {
    keepBookmark({ ...newBookmark('fixture', 'w1'), step: 'platform-kind', finished: ['add-platform'] })
    keepBookmark(newBookmark('c4', 'w2'))
    expect(bookmarkOf('fixture')).toMatchObject({ course: 'fixture', workspace: 'w1', step: 'platform-kind', finished: ['add-platform'], open: true })
    expect(bookmarkInWorkspace('w2')?.course).toBe('c4')
    expect(bookmarkInWorkspace('w3')).toBeUndefined()
  })

  it('takes the place of the one before when a course starts again', () => {
    keepBookmark({ ...newBookmark('fixture', 'w1'), step: 'mend-line' })
    keepBookmark(newBookmark('fixture', 'w4'))
    expect(bookmarkOf('fixture')).toMatchObject({ workspace: 'w4', finished: [] })
    expect(bookmarkInWorkspace('w1')).toBeUndefined()
  })

  it('is none when what is kept is no bookmark', () => {
    window.localStorage.setItem('drillgram.tutorials', '{"fixture": 3, "c4": {"course": "c4"}}')
    expect(bookmarkOf('fixture')).toBeUndefined()
    expect(bookmarkOf('c4')).toBeUndefined()
    window.localStorage.setItem('drillgram.tutorials', 'not json')
    expect(bookmarkOf('fixture')).toBeUndefined()
  })

  it('does without the storage when the browser refuses it (a private window)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('refused')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refused')
    })
    expect(() => keepBookmark(newBookmark('fixture', 'w1'))).not.toThrow()
    expect(bookmarkOf('fixture')).toBeUndefined()
  })
})
