// The differential check of the core against the reference (packages/model): on every case of
// the corpus, the core in WebAssembly and `applyEvent` in TypeScript must give the same workspace
// (`canonical`), and both must say alike whether the event changed anything. A case of a kind the
// core does not apply yet is counted, not failed: the ratchet keeps that list.
import { applyEvent } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { canonical, firstDifference } from '../canonical'
import type { SmallCore } from '../index'
import { loadBuild } from './builds'
import { corpusCases } from './corpus'
import { CRAFTED } from './crafted'
import { expectEveryViewToSaySo } from './everyView'
import NOT_PORTED from './notPorted.json'

// Each change made here is made once more with every view gone over (everyView.ts).
vi.mock('../../../model/src/diagram/workspace', async (original) => (await import('./everyView')).everyViewGoneOver(await original()))
afterAll(() => expectEveryViewToSaySo({ changes: 13_000, moved: 90 }))

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

const cases = [
  ...corpusCases().map(({ file, line }) => ({
    file,
    line,
    ...(JSON.parse(line) as { workspace: Workspace; event: WorkspaceEvent }),
  })),
  ...CRAFTED.map(({ why, workspace, event }) => ({
    file: `crafted: ${why}`,
    line: JSON.stringify({ workspace, event }),
    workspace,
    event,
  })),
]

describe('the core against the reference, on the corpus', () => {
  it('has a corpus to check against', () => {
    // Recorded by `pnpm corpus:record`, which `pnpm test` runs first.
    expect(cases.length).toBeGreaterThan(10_000)
  })

  it('reads and writes every workspace of the corpus as it is', () => {
    const seen = new Set<string>()
    const wrong: string[] = []
    for (const { file, workspace } of cases) {
      const text = JSON.stringify(workspace)
      if (seen.has(text)) continue
      seen.add(text)
      const back = JSON.parse(core.roundtrip(text)) as unknown
      const differs = firstDifference(workspace, back)
      if (differs && wrong.length < 5) wrong.push(`${file}: ${differs}`)
    }
    expect(wrong).toEqual([])
  })

  // Every case of the corpus, half a minute of it on a quiet machine and more with each case that
  // is added: the usual two minutes were half gone on a busy one (#119).
  it('applies every event it knows as the reference does', { timeout: 600_000 }, () => {
    // A kind the ratchet lists is not ported yet; any other, one the model does not know too, is compared.
    const notPorted = new Set<string>(NOT_PORTED)
    const counts = { compared: 0, unported: 0, odd: 0 }
    const wrong: string[] = []
    for (const { file, line, workspace, event } of cases) {
      if (notPorted.has(event.type)) {
        counts.unported++
        continue
      }
      const answer = core.apply(line)
      if ('unported' in answer) {
        counts.unported++
        continue
      }
      if ('odd' in answer) {
        // Only what the reference refuses too: a case it applies is one to compare.
        counts.odd++
        let refused = false
        try {
          applyEvent(workspace, event)
        } catch {
          refused = true
        }
        if (!refused && wrong.length < 5) wrong.push(`${file}: ${event.type}: the core said ${answer.odd}, the reference applied it`)
        continue
      }
      counts.compared++
      const reference = applyEvent(workspace, event)
      const same = reference === workspace
      if (same !== 'same' in answer) {
        if (wrong.length < 5) wrong.push(`${file}: ${event.type}: the reference ${same ? 'changed nothing' : 'changed it'}, the core ${same ? 'changed it' : 'changed nothing'}`)
        continue
      }
      if ('workspace' in answer && canonical(answer.workspace) !== canonical(reference)) {
        if (wrong.length < 5) wrong.push(`${file}: ${event.type}: ${firstDifference(reference, answer.workspace)}`)
      }
    }
    console.info(`differential: ${counts.compared} compared, ${counts.unported} not ported yet, ${counts.odd} odd`)
    expect(wrong).toEqual([])
    expect(counts.compared).toBeGreaterThan(0)
  })

  it('applies them alike where a box has a name every object of JavaScript has', () => {
    // A box may be called `toString`: each case with one box of it named so, everywhere the case
    // says its id, the one its event speaks of where it speaks of one (#119).
    const names = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']
    const wrong: string[] = []
    const compared = new Map<string, number>()
    let unported = 0
    for (const [at, { file, line, workspace, event }] of cases.entries()) {
      if (line.length > 40_000 || names.some((name) => line.includes(name))) continue
      const ids = [...new Set(workspace.model.objects.map((object) => object.id))].filter((id) => /^[A-Z]\w*$/.test(id))
      if (ids.length === 0) continue
      const said = JSON.stringify(event)
      const spoken = ids.filter((id) => said.includes(JSON.stringify(id)))
      const id = (spoken.length > 0 ? spoken : ids)[at % (spoken.length || ids.length)]!
      const name = names[at % names.length]!
      const renamed = line.replace(new RegExp(`(?<!\\w)${id}(?!\\w)`, 'g'), name)
      const answer = core.apply(renamed)
      if ('unported' in answer) {
        unported++
        continue
      }
      const twin = JSON.parse(renamed) as { workspace: Workspace; event: WorkspaceEvent }
      let reference: Workspace | undefined
      try {
        reference = applyEvent(twin.workspace, twin.event)
      } catch {
        reference = undefined
      }
      const same =
        reference === undefined || 'odd' in answer
          ? (reference === undefined) === 'odd' in answer
          : 'same' in answer
            ? reference === twin.workspace
            : reference !== twin.workspace && canonical(answer.workspace) === canonical(reference)
      if (!same && wrong.length < 5) wrong.push(`${file}: ${id} named ${name}: ${said.slice(0, 200)}: ${'workspace' in answer && reference ? firstDifference(reference, answer.workspace) : JSON.stringify(answer).slice(0, 200)}`)
      compared.set(event.type, (compared.get(event.type) ?? 0) + 1)
    }
    const all = [...compared.values()].reduce((sum, one) => sum + one, 0)
    console.info(`named as what every object has: ${all} compared, ${unported} not ported`)
    expect(wrong).toEqual([])
    expect(all).toBeGreaterThan(5_000)
    expect(compared.size).toBeGreaterThan(80)
  })
})
