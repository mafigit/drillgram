import { describe, it, expect } from 'vitest'
import { applyEvent } from '../../diagram/events'
import type { WorkspaceEvent } from '../../diagram/events'
import { ROOT_VIEW_ID, emptyWorkspace } from '../../diagram/workspace'
import { described, hasObject, labelled } from '../checks'
import { checkpointEvent, checkpointOf, deriveCheckpoints, seedEvent, solveEvent, walkCourse } from '../course'
import { ensureConnection, ensureObject, solution } from '../solve'
import type { Tutorial } from '../types'

const apply = (events: WorkspaceEvent[], ws = emptyWorkspace()) => events.reduce(applyEvent, ws)

const rider: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' }

/** A course of two modules: a box to add, then a line to mend. */
function course(checkpoints: readonly unknown[] = []): Tutorial {
  return {
    id: 'mini',
    name: 'Mini course',
    about: 'Two modules to try the engine on.',
    start: [rider],
    checkpoints,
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
            nav: () => ({ panel: 'hints' }),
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
            title: 'Say what the line is for',
            text: 'Mend the line.',
            seed: (ws) => [{ type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: ws.model.objects.find((o) => o.name === 'Ride Platform')?.id ?? 'RidePlatform', label: 'uses' }],
            checks: [
              labelled('says', 'Say what the Rider does with it', { from: { name: 'Rider' }, to: { name: 'Ride Platform' } }),
              described('rider', 'Describe the Rider', { name: 'Rider' }),
            ],
            solve: solution((plan) => {
              const from = ensureObject(plan, { view: ROOT_VIEW_ID, kind: 'person', name: 'Rider', details: { description: 'Rents bikes.' } })
              const to = ensureObject(plan, { view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' })
              ensureConnection(plan, { view: ROOT_VIEW_ID, from, to, label: 'Books rides with' })
            }),
          },
        ],
      },
    ],
  }
}

describe('the checkpoints of a course', () => {
  it('are its start, then each the one before with every seed and solution of its module', () => {
    const [first, second] = deriveCheckpoints(course())
    expect(first).toEqual(apply([rider]))
    expect(second!.model.objects.map((o) => o.name)).toEqual(['Rider', 'Ride Platform'])
    expect(deriveCheckpoints(course())).toHaveLength(2)
  })

  it('are read from what the course stored, checked as a saved workspace', () => {
    const stored = JSON.parse(JSON.stringify(deriveCheckpoints(course())))
    expect(checkpointOf(course(stored), 1)).toEqual(deriveCheckpoints(course())[1])
    expect(checkpointOf(course(stored), 2)).toBeUndefined()
    expect(checkpointOf(course(['not a workspace']), 0)).toBeUndefined()
  })

  it('are loaded by an event that carries the snapshot', () => {
    const stored = JSON.parse(JSON.stringify(deriveCheckpoints(course())))
    const event = checkpointEvent(course(stored), 1)
    expect(event).toEqual({ type: 'checkpointLoaded', tutorial: 'mini', module: 1, workspace: deriveCheckpoints(course())[1] })
    expect(checkpointEvent(course([]), 1)).toBeUndefined()
  })
})

describe('walking through a course', () => {
  it('gives each step with the state and the place it begins at', () => {
    const walked = walkCourse(course())
    expect(walked.map((one) => [one.module, one.index, one.step.id])).toEqual([[0, 0, 'hello'], [0, 1, 'platform'], [1, 0, 'vague']])
    expect(walked[1]!.before).toEqual(apply([rider]))
    // A fix step begins with its faults in place; every module begins on the Overview.
    expect(walked[2]!.before.model.connections.map((c) => c.label)).toEqual(['uses'])
    expect(walked.map((one) => one.nav)).toEqual([{ view: ROOT_VIEW_ID }, { view: ROOT_VIEW_ID }, { view: ROOT_VIEW_ID }])
  })
})

describe('the events of a step', () => {
  it('"Do it for me" is one change named after the step, or none when there is nothing to do', () => {
    const step = course().modules[0]!.steps[1]!
    expect(solveEvent(step, apply([rider]))).toEqual({
      type: 'changesApplied',
      label: 'Did "Add the platform" for me',
      events: [{ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' }],
    })
    expect(solveEvent(step, deriveCheckpoints(course())[1]!)).toBeUndefined()
    expect(solveEvent(course().modules[0]!.steps[0]!, emptyWorkspace())).toBeUndefined()
  })

  it('the faults of a fix step are one change too', () => {
    const step = course().modules[1]!.steps[0]!
    const event = seedEvent(step, deriveCheckpoints(course())[1]!)
    expect(event).toMatchObject({ type: 'changesApplied', label: 'Set up "Say what the line is for"' })
    expect(seedEvent(course().modules[0]!.steps[1]!, emptyWorkspace())).toBeUndefined()
  })
})
