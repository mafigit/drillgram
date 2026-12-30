import { describe, expect, it } from 'vitest'
import { emptyWorkspace } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { newBookmark } from '../../tutorials/bookmark'
import { fixtureTutorial as course } from '../../tutorials/fixture/course'
import { beforeHints, jumpPlace, partPressed } from '../lessonParts'
import type { LessonHere } from '../lessonParts'

/** The module the learner does in a workspace of their own, and what that is called. */
const own = course.modules.findIndex((one) => one.fresh)
const name = course.modules[own]!.fresh!.name
const first = (module: number) => course.modules[module]!.steps[0]!.id
const drawn: Workspace = { ...emptyWorkspace(), model: { objects: [{ id: 'a', name: 'A', kind: 'person' }], connections: [] } } as never
const here = (more: Partial<LessonHere> = {}): LessonHere => ({
  course,
  bookmark: { ...newBookmark(course.id, 'w'), finished: [first(0)] },
  part: 0,
  workspace: 'w',
  ws: emptyWorkspace(),
  nav: { view: 'landscape', trail: [] },
  key: [],
  workspaces: [{ id: 'w', name: 'Trains' }],
  ...more,
})
/** From the learner's own part, the course's workspace beside it. */
const fromOwn = (more: Partial<LessonHere> = {}) => here({ part: own, workspace: 'mine', bookmark: { ...newBookmark(course.id, 'mine'), done: true, finished: [first(0)], parts: { 0: 'w', [own]: 'mine' } }, workspaces: [{ id: 'w', name: 'Trains' }, { id: 'mine', name }], ...more })

describe('the parts of a course in workspaces of their own (J162)', () => {
  it('says where a jump leads: here, to one that is there, or to a new one', () => {
    expect(jumpPlace(here(), 0)).toEqual({ kind: 'here', own: false })
    expect(jumpPlace(here(), own)).toEqual({ kind: 'new', name })
    expect(jumpPlace(here({ workspaces: [{ id: 'm', name, role: 'editor' }] }), own)).toEqual({ kind: 'new', name })
    expect(jumpPlace(here({ workspaces: [{ id: 'w', name: 'Trains' }, { id: 'm', name, role: 'owner' }] }), own)).toEqual({ kind: 'there', name, own: true, here: 'Trains' })
    expect(jumpPlace(fromOwn(), 0)).toEqual({ kind: 'there', name: 'Trains', own: false, here: name })
    // The learner's own diagram in the way is said.
    expect(jumpPlace(fromOwn({ ws: drawn }), own)).toEqual({ kind: 'here', own: true })
  })

  it('makes a workspace of the module’s start, and goes on in it once it is made', () => {
    const makes = partPressed(here(), own)
    expect(makes).toMatchObject({ makes: { name, event: { type: 'checkpointLoaded', module: own }, failed: `"${name}" could not be made.` } })
    // It is among the workspaces by then, under its name: nothing is loaded over it.
    const made = partPressed(here({ workspaces: [{ id: 'w', name: 'Trains' }, { id: 'm', name }] }), own, { made: 'm', paired: true })
    expect(made).toMatchObject({ opens: 'm', bookmark: { workspace: 'm', parts: { 0: 'w', [own]: 'm' }, loaded: own, step: first(own), finished: [first(0)], pairAgain: true } })
    expect(made).not.toHaveProperty('bookmark.jump')
  })

  it('loads a module of the course’s own workspace anew, and forgets its steps', () => {
    expect(partPressed(fromOwn(), 0)).toMatchObject({ opens: 'w', bookmark: { workspace: 'w', loaded: 0, step: first(0), jump: { module: 0, load: true }, finished: [], complete: false } })
  })

  it('opens a workspace as it was left for Back, for a step, and for the learner’s own diagram', () => {
    const last = course.modules[own - 1]!.steps.length - 1
    expect(partPressed(fromOwn(), own - 1, { last: true })).toMatchObject({ opens: 'w', bookmark: { jump: { module: own - 1, load: false, index: last }, step: course.modules[own - 1]!.steps[last]!.id, finished: [first(0)] } })
    expect(partPressed(fromOwn(), 0, { index: 0 })).toMatchObject({ bookmark: { jump: { module: 0, load: false, index: 0 }, finished: [first(0)] } })
    expect(partPressed(here({ workspaces: [{ id: 'm', name }] }), own)).toMatchObject({ opens: 'm', bookmark: { jump: { module: own, load: false }, loaded: own } })
  })

  it('keeps the hints quiet up to the step that teaches them', () => {
    const quiet = course.modules.flatMap((one, module) => one.steps.map((step, index) => ({ id: step.id, quiet: beforeHints(course, { module, index }) })))
    const from = quiet.findIndex((one) => one.id === course.hintsFrom)
    expect(from).toBeGreaterThan(0)
    expect(quiet.map((one) => one.quiet)).toEqual(quiet.map((_, at) => at < from))
    expect(beforeHints({ ...course, hintsFrom: undefined }, { module: 0, index: 0 })).toBe(false)
  })
})
