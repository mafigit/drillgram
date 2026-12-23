// After a change the model goes over the frames of those views alone whose frames the change can have
// moved (`keptClearOfFrames`, `framedAsBefore`), and the core does the same. Here the rule is held
// against none: every change made through `applyEvent` in a spec that has this in the place of the
// model's workspace.ts goes over every view as well, and both have to come to the same.
//
//   vi.mock('../../../model/src/diagram/workspace', async (original) => (await import('./everyView')).everyViewGoneOver(await original()))
//
// The core is held against the model on the same changes, so what is so of the one is of the other.
import { expect } from 'vitest'

type Model = typeof import('../../../model/src/diagram/workspace')

const seen = { changes: 0, moved: 0 }
const wrong: string[] = []

export function everyViewGoneOver(model: Model): Model {
  return {
    ...model,
    keptClearOfFrames(before, after) {
      const kept = model.keptClearOfFrames(before, after)
      // A view of no box that is the same one is left as it is, whatever is another now: always was so.
      const all = model.keptClearOfFrames(before, after, (was, view) => view.scope === undefined && was === view)
      seen.changes++
      if (all !== after) seen.moved++
      const at = kept.views.findIndex((view, i) => view !== all.views[i] && JSON.stringify(view) !== JSON.stringify(all.views[i]))
      if (at >= 0 && wrong.length < 5) wrong.push(`${JSON.stringify(all.views[at])}, and not ${JSON.stringify(kept.views[at])}`)
      return kept
    },
  }
}

/** Says of the changes made so far that every one came to the same: at least so many, and in so many of them a card went out of a frame. */
export function expectEveryViewToSaySo(least: { changes: number; moved: number }): void {
  console.info(`every view gone over: ${JSON.stringify(seen)}`)
  expect(wrong).toEqual([])
  expect(seen.changes).toBeGreaterThan(least.changes)
  expect(seen.moved).toBeGreaterThan(least.moved)
}
