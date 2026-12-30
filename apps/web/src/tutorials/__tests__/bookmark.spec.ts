import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_LOG, ROOT_VIEW_ID, checkpointEvent, emptyWorkspace, record, resumeAt, startHistory, undo } from '@drillgram/model'
import type { History, WorkspaceEvent } from '@drillgram/model'
import { bookmarkInWorkspace, bookmarkOf, courseOfWorkspace, keepBookmark, loadedIn, newBookmark, partsOf, placeSaid, progressOf } from '../bookmark'
import type { Bookmark } from '../bookmark'
import { fixtureTutorial } from '../fixture/course'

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

describe('the progress a bookmark says (J159)', () => {
  it('is the steps done of all, not how far the place is: at the last module with one step done it is a seventh', () => {
    const at = { module: 2, modules: 3, step: 0, steps: 1, total: 7 }
    expect(progressOf({ ...newBookmark('fixture', 'w1'), finished: ['add-platform'], at })).toBeCloseTo(1 / 7)
    expect(progressOf({ ...newBookmark('fixture', 'w1'), finished: ['add-platform', 'add-platform'], at })).toBeCloseTo(1 / 7)
  })

  it('is how far the place is for a bookmark kept before the course\'s count, and none without a place', () => {
    expect(progressOf({ ...newBookmark('fixture', 'w1'), at: { module: 1, modules: 2, step: 1, steps: 2 } })).toBeCloseTo(0.75)
    expect(progressOf(newBookmark('fixture', 'w1'))).toBeUndefined()
  })
})

describe('the place a bookmark says in words (J166)', () => {
  it('says the steps done of all, as the end of the course does, each step once', () => {
    const at = { module: 2, modules: 3, step: 0, steps: 1, total: 7 }
    expect(placeSaid({ ...newBookmark('fixture', 'w1'), finished: ['add-platform', 'platform-kind', 'add-platform'], at })).toBe('2 of 7 steps done')
  })

  it('says the module for a bookmark kept before the course\'s count, and nothing without a place', () => {
    expect(placeSaid({ ...newBookmark('fixture', 'w1'), at: { module: 1, modules: 3 } })).toBe('Module 2 of 3')
    expect(placeSaid(newBookmark('fixture', 'w1'))).toBeUndefined()
  })
})

describe('the workspace of a course (J159, J161)', () => {
  const at = { module: 2, modules: 3, step: 0, steps: 1, total: 7 }
  it('says where the learner is in the one the lesson is in, and that it is a course\'s in one of another part', () => {
    keepBookmark({ ...newBookmark('fixture', 'w2'), finished: ['add-platform'], at, parts: { 0: 'w1', 2: 'w2' } })
    expect(courseOfWorkspace('w2')).toEqual({ says: 'Course · 1 of 7 steps done', goes: 'Your place in "How courses work" goes with it.' })
    expect(courseOfWorkspace('w1')).toEqual({ says: 'Course', goes: 'Your place in "How courses work" goes with it.' })
    expect(courseOfWorkspace('w3')).toBeUndefined()
  })

  it('says no place before there is one, and nothing of a course that is no more', () => {
    keepBookmark(newBookmark('fixture', 'w4'))
    expect(courseOfWorkspace('w4')?.says).toBe('Course')
    keepBookmark(newBookmark('gone', 'w5'))
    expect(courseOfWorkspace('w5')).toBeUndefined()
  })
})

describe('where the lesson resumes after a jump (#57)', () => {
  const AT = '2026-12-05T09:00:00.000Z'
  const course = fixtureTutorial
  const loaded = (module: number) => checkpointEvent(course, module)!
  /** A workspace's history: the course's start, then each change. */
  const historyOf = (...events: WorkspaceEvent[]): History => [loaded(0), ...events].reduce((history, event) => record(history, event, AT), startHistory(emptyWorkspace()))
  const resumes = (history: History, bookmark: Bookmark) =>
    resumeAt(course, { ws: history.states[history.cursor]!, nav: { view: ROOT_VIEW_ID }, key: [], progress: bookmark }, loadedIn(bookmark, history))
  /** Jumped to "Who uses it" with nothing of "A first box" done, its fix step's faults in place. */
  const jumped = (): Bookmark => ({ ...newBookmark('fixture', 'w1'), loaded: 1, step: 'mend-line', seeded: ['mend-line'] })

  it('opens the module jumped to, by its checkpoint in the log, not a step not done of the module before', () => {
    expect(resumes(historyOf(loaded(1)), { ...jumped(), loaded: undefined })).toEqual({ module: 1, index: 0 })
    expect(resumes(historyOf(loaded(1)), jumped())).toEqual({ module: 1, index: 0 })
  })

  it('opens it too when the log no longer says so: cut short after many changes', () => {
    let history = historyOf(loaded(1))
    for (let at = 0; at <= MAX_LOG; at++) history = record(history, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: `Rider ${at}` }, AT)
    expect(history.log.some((entry) => entry.event.type === 'checkpointLoaded')).toBe(false)
    expect(resumes(history, jumped())).toEqual({ module: 1, index: 0 })
  })

  it('opens it too when the jump changed nothing, so the log has none: the diagram was the module\'s start already', () => {
    // "Do it for me" on the first module leaves its answer, which is the next module's checkpoint.
    const done = historyOf(...fixtureTutorial.modules[0]!.steps.flatMap((step) => (step.kind === 'do' ? step.solve(historyOf().states[1]!) : [])))
    expect(record(done, loaded(1), AT)).toBe(done)
    expect(resumes(done, jumped())).toEqual({ module: 1, index: 0 })
  })

  it('stays at the module jumped to when the jump was undone: the lesson stayed there too', () => {
    expect(loadedIn(jumped(), undo(historyOf(loaded(1))))).toBe(1)
    expect(resumes(undo(historyOf(loaded(1))), jumped())).toEqual({ module: 1, index: 0 })
  })

  it('is what the log says for a bookmark that kept none, else the start of the course', () => {
    expect(loadedIn(newBookmark('fixture', 'w1'), historyOf(loaded(1)))).toBe(1)
    expect(loadedIn(newBookmark('fixture', 'w1'), startHistory(emptyWorkspace()))).toBe(0)
  })

  it('is kept with the bookmark', () => {
    keepBookmark(jumped())
    expect(bookmarkOf('fixture')).toMatchObject({ loaded: 1 })
  })
})

describe('the workspaces of the parts of a course (#57)', () => {
  it("knows the workspace of each part, the open one's too, as a bookmark kept before parts were known", () => {
    // Kept before: only the workspace the lesson is in, for the part its jump was in.
    expect(partsOf(newBookmark('fixture', 'w1'), 0)).toEqual({ 0: 'w1' })
    expect(partsOf({ ...newBookmark('fixture', 'w2'), parts: { 0: 'w1' } }, 2)).toEqual({ 0: 'w1', 2: 'w2' })
  })

  it('keeps the parts, a jump asked in another workspace and a course done', () => {
    keepBookmark({ ...newBookmark('fixture', 'w2'), parts: { 0: 'w1', 2: 'w2' }, jump: { module: 0, load: true }, done: true })
    expect(bookmarkOf('fixture')).toMatchObject({ parts: { 0: 'w1', 2: 'w2' }, jump: { module: 0, load: true }, done: true })
  })
})
