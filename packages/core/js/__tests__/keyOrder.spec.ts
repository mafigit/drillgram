// The model goes on from a workspace the core wrote (#119), whose fields stand in an order of the
// core's own: on every case of the corpus a change is the same change, or none, as on the workspace
// the model wrote. What a usage has from its definition is made anew at every change and compared
// with what is there: packages/model src/sysml/__tests__/inherited.spec.ts, as few cases here have it.
import { applyEvent } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, expect, it } from 'vitest'
import { canonical, firstDifference } from '../canonical'
import type { SmallCore } from '../index'
import { loadBuild } from './builds'
import { corpusCases } from './corpus'

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

it('makes the same change of a workspace the core wrote', { timeout: 600_000 }, () => {
  /** The first of each kind of change that differs, and how many do. */
  const wrong = new Map<string, { first: string; cases: number }>()
  let cases = 0
  const answered = (before: Workspace, event: WorkspaceEvent): Workspace | string => {
    try {
      const after = applyEvent(before, event)
      return after === before ? 'nothing' : after
    } catch (error) {
      return String(error)
    }
  }
  const compare = (file: string, asWritten: Workspace, asTheCoreHasIt: Workspace, event: WorkspaceEvent) => {
    const [was, now] = [answered(asWritten, event), answered(asTheCoreHasIt, event)]
    const what = typeof was === 'string' || typeof now === 'string' ? (was === now ? undefined : `${typeof was === 'string' ? was : 'a change'} became ${typeof now === 'string' ? now : 'a change'}`) : canonical(was) === canonical(now) ? undefined : firstDifference(was, now)
    if (what === undefined) return
    const found = wrong.get(event.type)
    wrong.set(event.type, { first: found?.first ?? `${file}: ${JSON.stringify(event).slice(0, 200)}: ${what}`, cases: (found?.cases ?? 0) + 1 })
  }
  for (const { file, line } of corpusCases()) {
    const { workspace, event } = JSON.parse(line) as { workspace: Workspace; event: WorkspaceEvent }
    compare(file, workspace, JSON.parse(core.roundtrip(JSON.stringify(workspace))) as Workspace, event)
    cases++
  }
  expect([...wrong].map(([kind, { first, cases }]) => `${kind}, ${cases} times: ${first}`)).toEqual([])
  expect(cases).toBeGreaterThan(10_000)
})
