// Views with many frames of groups against the reference (J79, #119): the corpus has a frame or two
// on a view for the most part, and what a frame that comes over a card moves, and where to, is found
// in the core as in the model without going over every frame and card for each frame. Drawn worlds
// (groupWorld.ts), each changed twelve times: after each change every card stands where the model
// has it, to the last digit.
import { applyEvent, validateWorkspace } from '@drillgram/model'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { canonical, firstDifference } from '../canonical'
import type { SmallCore } from '../index'
import { loadBuild } from './builds'
import { drawnFor } from './byName'
import { expectEveryViewToSaySo } from './everyView'
import { groupChange, groupWorld } from './groupWorld'

// Each change made here is made once more with every view gone over (everyView.ts).
vi.mock('../../../model/src/diagram/workspace', async (original) => (await import('./everyView')).everyViewGoneOver(await original()))
afterAll(() => expectEveryViewToSaySo({ changes: 1600, moved: 650 }))

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

it('moves out of the frames of a view, and gathers, the cards the reference does, to the same places', () => {
  const counts = { changes: 0, moved: 0, inFrames: 0 }
  const wrong: string[] = []
  for (let world = 0; world < 400 && wrong.length < 5; world++) {
    const random = drawnFor(`groups ${world}`)
    let { workspace, view } = groupWorld(random)
    for (let step = 0; step < 12; step++) {
      const event = groupChange(random, workspace, view)
      const answer = core.apply({ workspace, event })
      const reference = applyEvent(workspace, event)
      if (reference === workspace) {
        if (!('same' in answer)) wrong.push(`${world}, ${step}: ${event.type}: changed nothing, the core says ${JSON.stringify(answer).slice(0, 200)}`)
        continue
      }
      if (!('workspace' in answer)) wrong.push(`${world}, ${step}: ${event.type}: changed it, the core says ${JSON.stringify(answer)}`)
      else if (canonical(answer.workspace) !== canonical(reference)) wrong.push(`${world}, ${step}: ${event.type}: ${firstDifference(reference, answer.workspace)}`)
      if (wrong.length > 0) break
      // The cards the change does not name and that went elsewhere all the same.
      const [was, now] = [workspace, reference].map((ws) => ws.views.find((one) => one.id === view)!)
      const said = JSON.stringify(event)
      const moved = Object.keys(was!.positions).filter((id) => {
        const [from, to] = [was!.positions[id]!, now!.positions[id]]
        return to && (from.x !== to.x || from.y !== to.y) && !said.includes(`"${id}"`) && !Object.hasOwn(was!.attached ?? {}, id)
      })
      counts.changes++
      if (moved.length > 0) counts.moved++
      if (moved.some((id) => now!.groups?.some((group) => group.members.includes(id)))) counts.inFrames++
      workspace = reference
    }
    validateWorkspace(workspace)
  }
  expect(wrong).toEqual([])
  console.info(`groups: ${JSON.stringify(counts)}`)
  // Many of them have something to move, and many of those what stands in a frame of its own.
  expect(counts.changes).toBeGreaterThan(3000)
  expect(counts.moved).toBeGreaterThan(800)
  expect(counts.inFrames).toBeGreaterThan(550)
})
