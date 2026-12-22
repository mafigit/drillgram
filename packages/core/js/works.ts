// The client's side of the core's works (src/steps.rs): each step done, and what it found given
// back, until the last one says what came of it.
import { CoreError } from './index'
import type { Core, WorkStep } from './index'

const isOver = (step: WorkStep) => step.work === undefined

/** What the last step says; one that is no answer is thrown. */
function ended(step: WorkStep): WorkStep {
  if (step.do === 'odd') throw new CoreError(`the web app throws here: ${String(step.why)}`)
  if (step.do === 'unported') throw new CoreError(`the core does not take this yet: ${String(step.why)}`)
  return step
}

/**
 * Goes through a work whose steps take time. A step that fails ends it, and is thrown on; so does
 * one whose answer the core cannot read (half a character in what was kept).
 */
export async function through(core: Core, first: WorkStep, act: (step: WorkStep) => Promise<unknown>): Promise<WorkStep> {
  let step = first
  while (!isOver(step)) {
    try {
      step = core.works.give(step.work!, await act(step))
    } catch (failure) {
      core.works.free(step.work!)
      throw failure
    }
  }
  return ended(step)
}

/** Goes through a work whose steps are done at once. */
export function throughNow(core: Core, first: WorkStep, act: (step: WorkStep) => unknown): WorkStep {
  let step = first
  while (!isOver(step)) {
    try {
      step = core.works.give(step.work!, act(step))
    } catch (failure) {
      core.works.free(step.work!)
      throw failure
    }
  }
  return ended(step)
}
