import { describe, it, expect } from 'vitest'
import type { WorkspaceEvent } from '../../diagram/events'
import { ROOT_VIEW_ID } from '../../diagram/workspace'
import { actionCheck, described, hasObject, stateCheck } from '../checks'
import { deriveCheckpoints, walkCourse } from '../course'
import { checkpointProblems, courseProblems, stepProblems } from '../integrity'
import { ensureObject, solution } from '../solve'
import type { DoStep, Step, Tutorial } from '../types'

// The course-integrity harness itself, on made-up courses that are broken on purpose: each
// fault is found, and a sound course has none.

const platform = (description = 'Finds, unlocks and bills bikes.') =>
  solution((plan) => void ensureObject(plan, { view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform', details: { description } }))

const addPlatform: DoStep = {
  kind: 'do',
  id: 'platform',
  title: 'Add the platform',
  text: 'Add Ride Platform and say what it does.',
  checks: [
    hasObject('platform', 'Add Ride Platform', { kind: 'softwareSystem', name: 'Ride Platform' }),
    described('described', 'Say what it does', { name: 'Ride Platform' }),
  ],
  solve: platform(),
}

function courseOf(steps: Step[], checkpoints?: readonly unknown[]): Tutorial {
  const made: Tutorial = { id: 'mini', name: 'Mini', about: 'A test.', start: [], checkpoints: [], modules: [{ id: 'one', title: 'One', steps }, { id: 'two', title: 'Two', steps: [] }] }
  return { ...made, checkpoints: checkpoints ?? JSON.parse(JSON.stringify(deriveCheckpoints(made))) }
}

const problemsOf = (tutorial: Tutorial) => walkCourse(tutorial).flatMap((walked) => stepProblems(walked, { runs: 40, seed: 1 }))

describe('the course-integrity harness', () => {
  it('finds nothing wrong with a sound course', () => {
    expect(problemsOf(courseOf([addPlatform]))).toEqual([])
    expect(courseProblems(courseOf([addPlatform]), { runs: 40, seed: 1 })).toEqual([])
  })

  it('finds a check that passes before the step: it asks for nothing', () => {
    const always = stateCheck('always', 'Nothing to do', () => undefined)
    expect(problemsOf(courseOf([{ ...addPlatform, checks: [...addPlatform.checks, always] }]))).toEqual([
      'Step "platform": the check "always" passes before the step: it asks for nothing',
    ])
  })

  it('finds a check that the solution does not pass', () => {
    const never = stateCheck('never', 'Never done', () => 'Not done')
    expect(problemsOf(courseOf([{ ...addPlatform, checks: [...addPlatform.checks, never] }]))).toContainEqual(
      'Step "platform": after its solution, the check "never" fails: Not done',
    )
  })

  it('finds a solution that does not finish a step the learner half did', () => {
    // Done only from an empty diagram: from one with the box but no description it does nothing.
    const fixed: WorkspaceEvent[] = [
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' },
      { type: 'objectEdited', object: 'RidePlatform', name: 'Ride Platform', details: { description: 'Bikes.' } },
    ]
    const brittle = { ...addPlatform, solve: (ws: Parameters<DoStep['solve']>[0]) => (ws.model.objects.length === 0 ? fixed : []) }
    const problems = problemsOf(courseOf([brittle]))
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/^Step "platform": from a half-done state \(after 1 of its 2 events\), its solution leaves the check "described" failing/)
  })

  it('finds a solution that still changes a finished step', () => {
    let n = 0
    const restless = { ...addPlatform, solve: (ws: Parameters<DoStep['solve']>[0]) => [...platform()(ws), { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: `Extra ${n++}` } as WorkspaceEvent] }
    expect(problemsOf(courseOf([restless]))).toContainEqual('Step "platform": its solution still changes the diagram once the step is done')
  })

  it('finds action checks the solution does not satisfy, and takes those it does', () => {
    const added = actionCheck('added', 'Add a box', (actions) => (actions.some((event) => event.type === 'objectAdded') ? undefined : 'Nothing added yet'))
    expect(problemsOf(courseOf([{ ...addPlatform, checks: [...addPlatform.checks, added] }]))).toEqual([])
    const removed = actionCheck('removed', 'Remove a box', (actions) => (actions.some((event) => event.type === 'objectsRemoved') ? undefined : 'Nothing removed yet'))
    expect(problemsOf(courseOf([{ ...addPlatform, checks: [...addPlatform.checks, removed] }]))).toContainEqual(
      'Step "platform": after its solution, the check "removed" fails: Nothing removed yet',
    )
  })

  it('takes where the solution leaves the learner into account', () => {
    const opened = stateCheck('opened', 'Open Ride Platform', (_ws, nav) => (nav.view === 'inside-RidePlatform' ? undefined : 'Ride Platform is not open'))
    const step = { ...addPlatform, checks: [...addPlatform.checks, opened] }
    expect(problemsOf(courseOf([step]))).toContainEqual('Step "platform": after its solution, the check "opened" fails: Ride Platform is not open')
    expect(problemsOf(courseOf([{ ...step, nav: () => ({ view: 'inside-RidePlatform' }) }]))).toEqual([])
  })

  it('finds a do step without checks, and a quiz option without an explanation', () => {
    expect(problemsOf(courseOf([{ ...addPlatform, checks: [] }]))).toContainEqual('Step "platform" has no checks')
    const quiz: Step = {
      kind: 'quiz',
      id: 'kind',
      title: 'Which kind?',
      text: 'Choose.',
      quiz: { type: 'choose', question: 'What is it?', options: [{ id: 'system', text: 'A software system', right: true, why: '' }] },
    }
    expect(problemsOf(courseOf([quiz]))).toEqual(['Step "kind": Option "system" has no explanation'])
  })

  it('finds a stored checkpoint that is stale, and one that is missing', () => {
    const sound = courseOf([addPlatform])
    expect(checkpointProblems(sound, 0)).toEqual([])
    expect(checkpointProblems(sound, 1)).toEqual([])
    // The course changed after its checkpoints were written.
    const changed = courseOf([{ ...addPlatform, solve: platform('Rents out bikes.') }], sound.checkpoints)
    expect(checkpointProblems(changed, 0)).toEqual([])
    expect(checkpointProblems(changed, 1)).toEqual(['The checkpoint of module 1 ("Two") is stale: write the checkpoints anew'])
    expect(checkpointProblems(courseOf([addPlatform], sound.checkpoints.slice(0, 1)), 1)).toEqual(['The checkpoint of module 1 ("Two") is missing: write the checkpoints anew'])
  })
})
