// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { applyEvent, deriveCheckpoints } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { c4Tutorial } from '../c4/course'
import { layoutProblems } from './arranged'

// The C4 course played by hand (#57): a learner adds each box where the editor puts it and moves
// none to tidy up, as the course's own solutions do. Its lessons say that what a box is connected
// to stands around its frame: so it must, wherever the learner's boxes went, on every view of
// every module, as the editor keeps it by itself (`keptClearOfFrames`). The course's own places,
// held to more, are checked step by step in the specs of its modules.

/** An event as a learner makes it: a new or placed card where the editor puts it, and no card moved to tidy up. */
function byHand(event: WorkspaceEvent): WorkspaceEvent[] {
  switch (event.type) {
    case 'objectsMoved':
      return []
    case 'objectAdded':
    case 'objectPlaced': {
      const { at: _at, ...rest } = event
      return [rest as WorkspaceEvent]
    }
    case 'changesApplied':
      return [{ ...event, events: event.events.flatMap(byHand) }]
    default:
      return [event]
  }
}

const checkpoints = deriveCheckpoints(c4Tutorial)

describe('the C4 course played by hand', () => {
  for (const [number, module] of c4Tutorial.modules.entries()) {
    it(`module ${number}, "${module.title}": no card stands in a frame it does not belong to`, () => {
      let ws: Workspace = checkpoints[number]!
      for (const step of module.steps) {
        if (step.kind !== 'do' && step.kind !== 'fix') continue
        if (step.kind === 'fix') ws = step.seed(ws).reduce(applyEvent, ws)
        ws = step.solve(ws).flatMap(byHand).reduce(applyEvent, ws)
        expect(layoutProblems(ws, { byHand: true }), `after "${step.id}"`).toEqual([])
      }
    })
  }
})
