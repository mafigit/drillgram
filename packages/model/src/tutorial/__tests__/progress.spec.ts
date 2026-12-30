import { describe, it, expect } from 'vitest'
import { applyEvent } from '../../diagram/events'
import type { WorkspaceEvent } from '../../diagram/events'
import { ROOT_VIEW_ID, emptyWorkspace } from '../../diagram/workspace'
import { actionCheck, hasObject, labelled } from '../checks'
import { newProgress } from '../course'
import { firstUndone, forgetFrom, keptPart, resumeAt, stepAt, stepDone, stepDoneIn } from '../progress'
import type { TutorialProgress } from '../progress'
import { ensureObject, solution } from '../solve'
import type { Step, Tutorial } from '../types'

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

describe('resumeAt: where a course opens again', () => {
  const mended = () =>
    apply([
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' },
      platform,
      { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RidePlatform', label: 'Books rides with' },
    ])
  /** The course with a third module done in a workspace of its own. */
  const withOwn: Tutorial = {
    ...course,
    modules: [
      ...course.modules,
      {
        id: 'own',
        title: 'Your own',
        fresh: { name: 'Mine', start: [] },
        steps: [{ kind: 'read', id: 'yours', title: 'Yours', text: 'A diagram of your own.' }],
      },
    ],
  }

  it('is the first step not done of the course when no module was jumped to', () => {
    expect(resumeAt(course, at())).toEqual({ module: 0, index: 0 })
    // Gone on with a step left open: the course opens at that step.
    expect(resumeAt(course, at(apply([platform]), { ...newProgress(), finished: ['hello'], step: 'vague' }))).toEqual({ module: 0, index: 2 })
  })

  it('keeps a jump: it opens in the module jumped to, not at a step not done in a module before it', () => {
    // Jumped to "Lines": nothing of "Boxes" was done, but its checkpoint is there.
    expect(resumeAt(course, at(apply([platform]), { ...newProgress(), step: 'vague' }), 1)).toEqual({ module: 1, index: 0 })
    // Gone on from there: the first step not done at or after it.
    expect(resumeAt(course, at(mended(), { ...newProgress(), step: 'watched', seeded: ['vague'] }), 1)).toEqual({ module: 1, index: 1 })
  })

  it('goes back as far as Back took the learner, before the module jumped to', () => {
    // Back from "Lines" to the quiz of "Boxes": the first step not done of "Boxes" opens.
    expect(resumeAt(course, at(apply([platform]), { ...newProgress(), step: 'kind' }), 1)).toEqual({ module: 0, index: 0 })
    expect(resumeAt(course, at(apply([platform]), { ...newProgress(), step: 'kind', finished: ['hello'] }), 1)).toEqual({ module: 0, index: 2 })
  })

  it('looks no further on than the module jumped to for a step that is gone, or one of a module after it', () => {
    expect(resumeAt(course, at(emptyWorkspace(), { ...newProgress(), step: 'gone' }), 1)).toEqual({ module: 1, index: 0 })
    expect(resumeAt(course, at(emptyWorkspace(), { ...newProgress(), step: 'watched' }))).toEqual({ module: 0, index: 0 })
  })

  it('is the last step of the part of the course the module jumped to is in, when every step from there is done', () => {
    const progress = { finished: ['watched'], seeded: ['vague'], answers: {}, step: 'watched' }
    expect(resumeAt(course, at(mended(), progress), 1)).toEqual({ module: 1, index: 1 })
    // The module of one's own has a workspace of its own: the course's workspace does not open it.
    expect(resumeAt(withOwn, at(mended(), progress), 1)).toEqual({ module: 1, index: 1 })
  })

  it("stays in a module done in a workspace of its own, wherever the learner was in the course's workspace", () => {
    expect(resumeAt(withOwn, at(emptyWorkspace(), { ...newProgress(), step: 'kind' }), 2)).toEqual({ module: 2, index: 0 })
    expect(resumeAt(withOwn, at(emptyWorkspace(), { ...newProgress(), step: 'yours', finished: ['yours'] }), 2)).toEqual({ module: 2, index: 0 })
  })
})

describe('a step done stays done (#57)', () => {
  const step = (id: string) => {
    const found = stepAt(course, id)!
    return course.modules[found.module]!.steps[found.index]!
  }

  it('takes a do or fix step finished as done, though its checks no longer pass: undoing a one-time action does not un-tick it', () => {
    expect(stepDone(step('platform'), at(emptyWorkspace(), { ...newProgress(), finished: ['platform'] }))).toBe(true)
    expect(stepDone(step('vague'), at(emptyWorkspace(), { ...newProgress(), finished: ['vague'], seeded: ['vague'] }))).toBe(true)
  })
})

describe('progress that does not depend on the workspace open (#57)', () => {
  /** The course with a third module done in a workspace of its own, which asks for a box of the learner's. */
  const withOwn: Tutorial = {
    ...course,
    modules: [
      ...course.modules,
      {
        id: 'own',
        title: 'Your own',
        fresh: { name: 'Mine', start: [] },
        steps: [
          {
            kind: 'do',
            id: 'own-system',
            title: 'A system of yours',
            text: 'Add one.',
            checks: [hasObject('own', 'Add a software system', { kind: 'softwareSystem' })],
            solve: () => [],
          },
        ],
      },
    ],
  }
  const own = withOwn.modules[2]!.steps[0]!
  const platformStep = withOwn.modules[0]!.steps[1]!

  it("counts a step of another part of the course by what was kept, never by the open workspace's diagram", () => {
    // "Mine" is open (part 2): Ride Platform there says nothing of the course's workspace.
    const mine = { ...at(apply([platform])), part: 2 }
    expect(stepDoneIn(withOwn, 0, platformStep, mine)).toBe(false)
    expect(stepDoneIn(withOwn, 0, platformStep, { ...mine, progress: { ...newProgress(), finished: ['platform'] } })).toBe(true)
    expect(stepDoneIn(withOwn, 2, own, mine)).toBe(true)
    // The course's workspace is open (part 0): Bike Share's software system is no system of the learner's own.
    const course0 = { ...at(apply([platform])), part: 0 }
    expect(stepDoneIn(withOwn, 2, own, course0)).toBe(false)
    expect(stepDoneIn(withOwn, 0, platformStep, course0)).toBe(true)
    // So the first step not done is the same from either workspace.
    const progress = { ...newProgress(), finished: ['hello', 'platform'] }
    expect(firstUndone(withOwn, { ...mine, progress })).toEqual(firstUndone(withOwn, { ...course0, ws: emptyWorkspace(), progress }))
  })

  it('keeps what is done in a part as finished when its workspace is left', () => {
    const kept = keptPart(withOwn, { ...at(apply([platform]), { ...newProgress(), finished: ['hello'] }), part: 0 }, 0)
    expect([...kept.finished].sort()).toEqual(['hello', 'platform'])
    // Only the part left: the system of one's own is another part's.
    expect(kept.finished).not.toContain('own-system')
  })

  it('counts a box picked right in its part as done from the workspace of another part, where that box is not (#64)', () => {
    const pickStep: Step = {
      kind: 'quiz',
      id: 'pick-platform',
      title: 'Pick it',
      text: 'Pick the platform.',
      quiz: { type: 'pick', question: 'Pick the software system.', right: (ws) => ws.model.objects.filter((o) => o.kind === 'softwareSystem').map((o) => o.id), why: () => 'It is one, or not.' },
    }
    const withPick: Tutorial = { ...withOwn, modules: [{ ...withOwn.modules[0]!, steps: [...withOwn.modules[0]!.steps, pickStep] }, ...withOwn.modules.slice(1)] }
    const course0 = apply([platform])
    const progress = { ...newProgress(), answers: { 'pick-platform': { type: 'pick' as const, picked: [course0.model.objects[0]!.id] } } }
    expect(stepDoneIn(withPick, 0, pickStep, { ...at(course0, progress), part: 0 })).toBe(true)
    // The course's workspace is left: the pick is kept as done, and "Mine" counts it so.
    const kept = keptPart(withPick, { ...at(course0, progress), part: 0 }, 0)
    expect(kept.finished).toContain('pick-platform')
    const mine = apply([{ ...platform, name: 'Book Club' }])
    expect(stepDoneIn(withPick, 0, pickStep, { ...at(mine, kept), part: 2 })).toBe(true)
  })

  it('forgets what was done from a module on, to the end of its part: steps finished, faults put in place and quiz answers', () => {
    const progress: TutorialProgress = {
      finished: ['hello', 'platform', 'watched', 'own-system'],
      seeded: ['vague'],
      answers: { kind: { type: 'choose', chosen: ['system'] } },
      step: 'watched',
    }
    expect(forgetFrom(withOwn, progress, 0)).toEqual({ finished: ['own-system'], seeded: [], answers: {}, step: 'watched' })
    expect(forgetFrom(withOwn, progress, 1)).toEqual({ ...progress, finished: ['hello', 'platform', 'own-system'], seeded: [] })
    expect(forgetFrom(withOwn, progress, 2)).toEqual({ ...progress, finished: ['hello', 'platform', 'watched'] })
  })
})
