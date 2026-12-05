import { describe, it, expect } from 'vitest'
import { applyEvent } from '../../diagram/events'
import type { WorkspaceEvent } from '../../diagram/events'
import { ROOT_VIEW_ID, emptyWorkspace } from '../../diagram/workspace'
import { actionCheck, hasObject, labelled } from '../checks'
import { firstUndone, newProgress, stepAt, stepDone } from '../progress'
import type { TutorialProgress } from '../progress'
import { ensureObject, solution } from '../solve'
import type { Tutorial } from '../types'

const apply = (events: WorkspaceEvent[], ws = emptyWorkspace()) => events.reduce(applyEvent, ws)
const nav = { view: ROOT_VIEW_ID }
const at = (ws = emptyWorkspace(), progress: TutorialProgress = newProgress()) => ({ ws, nav, key: [], progress })

const platform: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' }

/** Two modules: a read step, a box to add and a quiz, then a line to mend and a step that watches what was done. */
const course: Tutorial = {
  id: 'mini',
  name: 'Mini course',
  about: 'Two modules to try resuming on.',
  start: [],
  checkpoints: [],
  modules: [
    {
      id: 'boxes',
      title: 'Boxes',
      steps: [
        { kind: 'read', id: 'hello', title: 'Hello', text: 'A box is a thing.' },
        {
          kind: 'do',
          id: 'platform',
          title: 'Add the platform',
          text: 'Add Ride Platform.',
          checks: [hasObject('platform', 'Add Ride Platform', { kind: 'softwareSystem', name: 'Ride Platform' })],
          solve: solution((plan) => void ensureObject(plan, { view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' })),
        },
        {
          kind: 'quiz',
          id: 'kind',
          title: 'Which kind?',
          text: 'One more question.',
          quiz: {
            type: 'choose',
            question: 'What is Ride Platform?',
            options: [
              { id: 'system', text: 'A software system', right: true, why: 'One team builds and runs it.' },
              { id: 'person', text: 'A person', right: false, why: 'It is software.' },
            ],
          },
        },
      ],
    },
    {
      id: 'lines',
      title: 'Lines',
      steps: [
        {
          kind: 'fix',
          id: 'vague',
          title: 'Mend the line',
          text: 'Mend it.',
          seed: () => [],
          checks: [labelled('says', 'Say what the line is for', { from: { name: 'Rider' }, to: { name: 'Ride Platform' } })],
          solve: () => [],
        },
        {
          kind: 'do',
          id: 'watched',
          title: 'Rename it and back',
          text: 'Rename the platform, then give it its name back.',
          checks: [actionCheck('renamed', 'Rename it', (actions) => (actions.some((a) => a.type === 'objectRenamed') ? undefined : 'Not renamed yet'))],
          solve: () => [],
        },
      ],
    },
  ],
}

describe('stepAt', () => {
  it('finds a step by its id, with its module and its place in it', () => {
    expect(stepAt(course, 'kind')).toEqual({ module: 0, index: 2 })
    expect(stepAt(course, 'vague')).toEqual({ module: 1, index: 0 })
    expect(stepAt(course, 'gone')).toBeUndefined()
  })
})

describe('stepDone', () => {
  const step = (id: string) => {
    const found = stepAt(course, id)!
    return course.modules[found.module]!.steps[found.index]!
  }

  it('takes a read step as done once it was seen', () => {
    expect(stepDone(step('hello'), at())).toBe(false)
    expect(stepDone(step('hello'), at(undefined, { ...newProgress(), finished: ['hello'] }))).toBe(true)
  })

  it('takes a do step as done when its checks pass now, whether or not it was ever open', () => {
    expect(stepDone(step('platform'), at())).toBe(false)
    expect(stepDone(step('platform'), at(apply([platform])))).toBe(true)
  })

  it('takes a quiz as done when the answer kept is right', () => {
    const answered = (chosen: string) => at(undefined, { ...newProgress(), answers: { kind: { type: 'choose', chosen: [chosen] } } })
    expect(stepDone(step('kind'), at())).toBe(false)
    expect(stepDone(step('kind'), answered('person'))).toBe(false)
    expect(stepDone(step('kind'), answered('system'))).toBe(true)
  })

  it('takes a fix step as done only after its faults were put in place', () => {
    const mended = apply([
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' },
      platform,
      { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RidePlatform', label: 'Books rides with' },
    ])
    expect(stepDone(step('vague'), at(mended))).toBe(false)
    expect(stepDone(step('vague'), at(mended, { ...newProgress(), seeded: ['vague'] }))).toBe(true)
  })

  it('takes a step that watches what was done as done once its checks passed while it was open', () => {
    expect(stepDone(step('watched'), at(apply([platform])))).toBe(false)
    expect(stepDone(step('watched'), at(apply([platform]), { ...newProgress(), finished: ['watched'] }))).toBe(true)
  })
})

describe('firstUndone', () => {
  it('is the first step of the course in a new course', () => {
    expect(firstUndone(course, at())).toEqual({ module: 0, index: 0 })
  })

  it('skips what is done, in order: a box already there is a step done', () => {
    expect(firstUndone(course, at(apply([platform]), { ...newProgress(), finished: ['hello'] }))).toEqual({ module: 0, index: 2 })
  })

  it('goes back to an earlier step that is no longer done', () => {
    const progress = { ...newProgress(), finished: ['hello'], answers: { kind: { type: 'choose' as const, chosen: ['system'] } } }
    expect(firstUndone(course, at(apply([platform]), progress))).toEqual({ module: 1, index: 0 })
    expect(firstUndone(course, at(emptyWorkspace(), progress))).toEqual({ module: 0, index: 1 })
  })

  it('is nothing when every step is done', () => {
    const mended = apply([
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' },
      platform,
      { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RidePlatform', label: 'Books rides with' },
    ])
    const progress = { finished: ['hello', 'watched'], seeded: ['vague'], answers: { kind: { type: 'choose' as const, chosen: ['system'] } } }
    expect(firstUndone(course, at(mended, progress))).toBeUndefined()
  })
})

describe('firstUndone from a module on', () => {
  it('looks only at that module and the ones after it: the part of the course the workspace is for', () => {
    expect(firstUndone(course, at(), 1)).toEqual({ module: 1, index: 0 })
    expect(firstUndone(course, at(), 0)).toEqual({ module: 0, index: 0 })
  })
})
