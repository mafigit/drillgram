import { describe, expect, it } from 'vitest'
import { newBookmark } from '../../tutorials/bookmark'
import type { Bookmark } from '../../tutorials/bookmark'
import { COURSES, courseNamed } from '../../tutorials/catalogue'
import { coursePressed, courseShown } from '../courseCards'

const course = courseNamed('fixture')!
const kept = (more: Partial<Bookmark> = {}): Bookmark => ({ ...newBookmark('fixture', 'w1'), finished: ['a', 'b'], at: { module: 1, modules: 3, total: 7 }, open: false, ...more })
const there = [{ id: 'w1', name: 'Renamed since' }]
const buttons = (mark: Bookmark | undefined, workspaces = there) => courseShown(course, mark, workspaces).buttons.map(({ key, says, look }) => [key, says, look])

describe('the card of a course (J159, J166)', () => {
  it('says how long it takes and starts it, until it was started here or its workspace is there', () => {
    expect(courseShown(course, undefined, [])).toMatchObject({ says: 'About 3 minutes', buttons: [{ says: 'Start', about: 'Start How courses work' }] })
    // Its workspace is gone: from the start.
    expect(courseShown(course, kept(), [])).toEqual(courseShown(course, undefined, []))
    expect(buttons(undefined, [{ id: 'w9', name: course.name }])).toEqual([['open', 'Resume', 'strong']])
    // Somebody else's of the name is none of the course's.
    expect(courseShown(course, undefined, [{ id: 'w9', name: course.name, role: 'viewer' } as never]).buttons[0]!.says).toBe('Start')
    expect(courseShown(COURSES[1]!, undefined, []).says).toBe('About 3 hours, over several sittings')
  })

  it('says how far the learner is, that it is done, and that it was finished with steps left since', () => {
    expect(courseShown(course, kept(), there)).toMatchObject({ says: '2 of 7 steps done', progress: { at: 29, about: 'Progress in How courses work' } })
    const done = courseShown(course, kept({ done: true, complete: true }), there)
    expect([done.mark, done.says, done.progress]).toEqual(['Course done', undefined, undefined])
    expect(buttons(kept({ done: true }))).toEqual([['open', 'Review', 'outline']])
    const again = kept({ done: true, complete: false })
    expect(courseShown(course, again, there)).toMatchObject({ mark: 'Finished', says: '2 of 7 steps done' })
    expect(buttons(again)).toEqual([['review', 'Review', 'plain'], ['open', 'Resume', 'strong']])
  })

  it('offers no press while it is being written', () => {
    const written = { ...course, load: undefined }
    expect(courseShown(written, undefined, [])).toMatchObject({ buttons: [], none: 'Being written' })
    expect(coursePressed(written, undefined, [])).toBeUndefined()
  })
})

describe('a course pressed (#57, J166)', () => {
  it('makes a workspace of its name, then opens that one at its start', () => {
    expect(coursePressed(course, undefined, [])).toEqual({ makes: { name: 'How courses work' } })
    expect(coursePressed(course, undefined, [], { made: 'w5', paired: true })).toEqual({ opens: 'w5', bookmark: { ...newBookmark('fixture', 'w5'), parts: { 0: 'w5' }, pairAgain: true } })
  })

  it('opens the one it was left in, all kept; the outline too where it is reviewed', () => {
    expect(coursePressed(course, kept(), there)).toEqual({ opens: 'w1', bookmark: kept({ open: true }) })
    expect(coursePressed(course, kept(), there, { review: true })).toEqual({ opens: 'w1', bookmark: kept({ open: true, outline: true }) })
    expect(coursePressed(course, kept({ done: true }), there)).toEqual({ opens: 'w1', bookmark: kept({ done: true, open: true, outline: true }) })
  })

  it('takes one of its name up again, made in another browser, and no second one', () => {
    expect(coursePressed(course, kept(), [{ id: 'w9', name: course.name }])).toEqual({ opens: 'w9', bookmark: { ...newBookmark('fixture', 'w9'), parts: { 0: 'w9' } } })
  })
})
