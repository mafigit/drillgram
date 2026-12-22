// What a native editor asks the core around editing a box, against the reference (#105): which
// details a kind takes (`kindDetails`, what the web's form shows), what "Delete" on cards of a view
// takes with it (`deletionImpact`) and its words (`impactText`), and the editor's own change through
// a session (`cardsRemoved`, as DiagramEditor.vue dispatches it, a person's). On every view of every
// workspace of the corpus, cards picked by seed, one, two or many, and by hand.
import { ELEMENT_KINDS, applyEvent, deletionImpact, impactText, kindDetails } from '@drillgram/model'
import type { DeletionImpact, Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { readFile } from 'node:fs/promises'
import { corpusCases, namesAlone } from './corpus'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** mulberry32: a seeded stream of numbers in [0, 1). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The workspaces of the corpus, each once, read once for the whole file. */
let read: Workspace[] | undefined
function workspaces(): Workspace[] {
  if (read) return read
  const seen = new Set<string>()
  read = []
  for (const { file, line } of corpusCases()) {
    if (namesAlone(file)) continue
    // The workspace as the line writes it: the same text is the same workspace.
    const text = line.slice(0, line.lastIndexOf(',"event":'))
    if (seen.has(text)) continue
    seen.add(text)
    read.push((JSON.parse(line) as { workspace: Workspace }).workspace)
  }
  return read
}

const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]!

/** What the reference says of a delete, as the core answers. */
function impactByModel(ws: Workspace, view: string, objects: string[]): { impact: DeletionImpact; text?: string } {
  const impact = deletionImpact(ws, view, objects)
  const text = impactText(impact, objects.length)
  return { impact, ...(text !== undefined && { text }) }
}

describe('which details a kind takes (#105)', () => {
  it.each(ELEMENT_KINDS)('%s: as the web’s form shows them', (kind) => {
    expect(core.kindDetails(kind)).toEqual(kindDetails(kind))
  })

  it('refuses what is no kind', () => {
    expect(core.kindDetails('dragon')).toEqual({ refused: 'dragon is no kind of box' })
  })
})

describe('what a delete of cards takes with it (#105)', () => {
  it('is what the reference counts and says, on a fifth of the views of the corpus by seed', () => {
    const random = seeded(105)
    const counts = { views: 0, asks: 0, said: 0, deleted: 0, parts: 0, diagrams: 0, flows: 0, connections: 0, steps: 0, others: 0 }
    for (const ws of workspaces()) {
      for (const view of ws.views) {
        const cards = Object.keys(view.positions)
        // A fifth of the views, by seed: the corpus has some 20,000, and CI is slower than this Mac.
        if (cards.length === 0 || random() >= 0.2) continue
        counts.views++
        const picks: string[][] = [[pick(random, cards)], cards.filter(() => random() < 0.4)]
        if (random() < 0.3) picks.push(cards)
        // A card twice, and one that is not on the view, now and then.
        if (random() < 0.1) picks.push([cards[0]!, cards[0]!], [...cards.slice(0, 1), 'no-such-card'])
        for (const objects of picks) {
          if (objects.length === 0) continue
          counts.asks++
          const theirs = impactByModel(ws, view.id, objects)
          const ours = core.deletionImpact({ workspace: ws, view: view.id, objects })
          if ('unported' in ours) continue
          const difference = firstDifference(ours, theirs)
          if (difference) expect.fail(`${view.id} of a workspace of ${ws.model.objects.length} boxes, ${JSON.stringify(objects)}: ${difference}`)
          if (theirs.text) counts.said++
          const impact = theirs.impact
          if (impact.deleted.length > 0) counts.deleted++
          if (Object.keys(impact.parts).length > 0) counts.parts++
          if (impact.diagrams > 0) counts.diagrams++
          if (impact.flows.length > 0) counts.flows++
          if (impact.connections > 0) counts.connections++
          if (impact.steps > 0) counts.steps++
          if (impact.views > 0) counts.others++
        }
      }
    }
    if (process.env['DELETE_COUNTS']) console.warn(JSON.stringify(counts))
    // Floors: each part of the answer must have been met, and often.
    expect(counts.views).toBeGreaterThan(3000)
    // Half of what was measured on 2026-12-22 (DELETE_COUNTS=1 prints it): 3426 said, 6453 deleted, 1176 with parts, 1672 with diagrams, 104 with flows, 2158 with connections, 167 with steps, 1269 taking cards off other views.
    for (const [what, floor] of Object.entries({ said: 1700, deleted: 3200, parts: 580, diagrams: 830, flows: 50, connections: 1000, steps: 80, others: 630 })) {
      expect(counts[what as keyof typeof counts], what).toBeGreaterThanOrEqual(floor)
    }
  })

  it('says it in the reference’s words, by hand', () => {
    const none: DeletionImpact = { deleted: ['API'], parts: {}, diagrams: 0, flows: [], connections: 0, steps: 0, views: 0 }
    const cases: [DeletionImpact, number][] = [
      [none, 1],
      [{ ...none, connections: 1 }, 1],
      [{ ...none, steps: 2 }, 1],
      [{ ...none, views: 1 }, 1],
      [{ ...none, connections: 4, steps: 2, views: 3 }, 2],
      [{ deleted: ['A', 'B'], parts: { person: 1, container: 2 }, diagrams: 0, flows: [{ name: 'Pay', steps: 1 }, { name: 'Ship', steps: 0 }], connections: 0, steps: 0, views: 0 }, 2],
      [{ deleted: ['Web Shop'], parts: { container: 6, component: 4, code: 1, box: 1 }, diagrams: 2, flows: [{ name: 'Checkout', steps: 5 }], connections: 14, steps: 1, views: 3 }, 1],
      [{ deleted: ['A', 'B', 'C'], parts: { deploymentNode: 1, infrastructureNode: 2, softwareSystem: 1 }, diagrams: 1, flows: [], connections: 0, steps: 0, views: 1 }, 3],
    ]
    for (const [impact, cards] of cases) {
      expect(core.impactText(impact, cards), JSON.stringify(impact)).toBe(impactText(impact, cards) ?? null)
    }
  })
})

describe('the editor’s change through a session (#105)', () => {
  it('takes cards off a view as the reference does, a person’s change', () => {
    const random = seeded(1105)
    let compared = 0
    for (const ws of workspaces().filter(() => random() < 0.2)) {
      const view = ws.views.find((one) => Object.keys(one.positions).length > 0)
      if (!view) continue
      const handle = core.sessions.open({ base: ws })
      if (typeof handle !== 'number') continue
      core.sessions.set(handle, { view: view.id, person: true })
      const objects = Object.keys(view.positions).filter(() => random() < 0.5)
      const event = { type: 'cardsRemoved', view: view.id, objects }
      const before = core.sessions.state(handle)
      const answer = core.sessions.event(handle, event, '2026-12-22T10:00:00.000Z')
      const after = core.sessions.state(handle)
      core.sessions.free(handle)
      if ('unported' in answer) continue
      let theirs: Workspace
      try {
        theirs = applyEvent(before.workspace as Workspace, event as never)
      } catch {
        expect(answer).toHaveProperty('refused')
        continue
      }
      const changed = theirs !== before.workspace
      expect(answer, view.id).toEqual({ changed })
      expect(firstDifference(after.workspace, theirs), view.id).toBeUndefined()
      expect(after.length).toBe(before.length + (changed ? 1 : 0))
      if (changed) expect(after.log.at(-1)).toEqual({ at: '2026-12-22T10:00:00.000Z', event })
      compared++
    }
    expect(compared).toBeGreaterThan(100)
  })

  it('changes nothing for what is no event the reference knows, as its switch passes over it', () => {
    const handle = core.sessions.open() as number
    expect(core.sessions.event(handle, { type: 'dragons' }, 'now')).toEqual({ changed: false })
    expect(core.sessions.event(handle, 'nothing', 'now')).toEqual({ changed: false })
    expect(core.sessions.state(handle).length).toBe(0)
    core.sessions.free(handle)
  })
})
