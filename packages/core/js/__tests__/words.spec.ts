// What a change did, in words (`describeEvent`, and `deletedText` for the chip with its Undo), in the
// core against the reference: every change of the corpus on its workspace, and the entries of logs
// the core keeps, any stretch of them asked for at once.
import { applyEvent, deletedText, describeEvent } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ChangeWords, SmallCore } from '../index'
import { loadBuild } from './builds'
import { chains, corpusCases } from './corpus'
import { CRAFTED } from './crafted'
import { among, drawnFor } from './byName'

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

/** What the reference says; nothing where it throws. */
function reference(before: Workspace, event: WorkspaceEvent): ChangeWords | undefined {
  try {
    const deleted = deletedText(before, event)
    return { says: describeEvent(before, event), ...(deleted !== undefined && { deleted }) }
  } catch {
    return undefined
  }
}

describe('what a change did, in words', () => {
  it('is said of every change of the corpus as the reference says it', () => {
    const cases = [
      ...corpusCases().map(({ file, line }) => ({ file, line })),
      ...CRAFTED.map(({ why, workspace, event }) => ({ file: `crafted: ${why}`, line: JSON.stringify({ workspace, event }) })),
    ]
    const counts = { said: 0, deleted: 0, along: 0, unported: 0 }
    const kinds = new Set<string>()
    const wrong: string[] = []
    for (const { file, line } of cases) {
      const { workspace, event } = JSON.parse(line) as { workspace: Workspace; event: WorkspaceEvent }
      const [ours, model] = [core.words(line), reference(workspace, event)]
      if ('unported' in ours) {
        counts.unported++
        continue
      }
      if (!model || ours.says !== model.says || ours.deleted !== model.deleted) {
        if (wrong.length < 5) wrong.push(`${file}: ${event.type}: ${JSON.stringify(ours)}, the reference ${JSON.stringify(model)}`)
        continue
      }
      counts.said++
      kinds.add(event.type)
      if (model.deleted !== undefined) counts.deleted++
      if (model.deleted?.includes(', and ')) counts.along++
    }
    console.info(`words: ${JSON.stringify({ ...counts, kinds: kinds.size })}`)
    expect(wrong).toEqual([])
    // A little under what it came to on 2026-12-22 (23,929 of 85 kinds, 1,639 deletes, 11 that took steps along).
    expect(counts.said).toBeGreaterThan(23_500)
    expect(kinds.size).toBeGreaterThanOrEqual(85)
    expect(counts.deleted).toBeGreaterThan(1_600)
    expect(counts.along).toBeGreaterThanOrEqual(11)
    // What no version of the app writes: copies that are no list, and two crafted events whose type is no text.
    expect(counts.unported).toBeLessThanOrEqual(3)
  })

  it('names an imported interaction as the drawing it becomes, and what an ignored hint was about', () => {
    const empty: Workspace = { model: { objects: [], connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] }
    const base = ['Shop', 'Bank'].reduce((made, name) => applyEvent(made, { type: 'objectAdded', view: 'landscape', kind: 'box', name }), empty)
    const [shop, bank] = base.model.objects.map((object) => object.id)
    const lined = applyEvent(base, { type: 'connected', view: 'landscape', from: shop!, to: bank!, label: 'Uses' })
    const line = lined.model.connections[0]!.id
    const elements = [{ id: 'p0', kind: 'box', name: 'A' }, { id: 'p1', kind: 'box', name: 'B' }]
    const interaction = { lifelines: [{ object: 'p0' }, { object: 'p1' }], fragments: [] }
    const brought = (view: string, more: object) => ({ type: 'diagramImported', view, diagram: { level: 'context', elements, relationships: [], interaction, ...more } }) as unknown as WorkspaceEvent
    const titles = [undefined, '', '  ', 'Order', ' Order ', 'sd Order', 'sd   Order ', 'sd\u00a0Order', 'sd', 'sd ', 'sdOrder', 'SD Order', 'sd sd Order', 'Ünïcode "quoted"']
    const cases: [Workspace, WorkspaceEvent][] = []
    // Onto a view that draws none, and one drawing an interaction in each notation: into the same one it counts its objects.
    for (const drawn of [undefined, 'umlSequence', 'umlCommunication', 'umlTiming']) {
      const onto = drawn === undefined ? base : applyEvent(base, brought('landscape', { title: 'Drawn', notation: drawn }))
      const view = drawn === undefined ? 'landscape' : onto.views.at(-1)!.id
      for (const notation of [undefined, 'umlSequence', 'umlCommunication', 'umlTiming', 'umlClass'])
        for (const title of titles) cases.push([onto, brought(view, { ...(title !== undefined && { title }), ...(notation && { notation }) })])
      cases.push([onto, brought(view, { referred: { Pay: { boxes: [], interaction } } })], [onto, brought('gone', {})])
      cases.push([onto, brought(view, { elements: [elements[0]], interaction: { lifelines: [{ object: 'p0' }], fragments: [] } })])
    }
    for (const about of [`object:${shop}`, `connection:${line}`, `object:${shop}@landscape`, `connection:${line}@landscape`, 'object:gone', 'connection:gone', 'view:landscape', 'object:', ''])
      for (const hint of [`c4.label:${about}`, about]) cases.push([lined, { type: 'hintIgnored', hint }])
    const said = new Set<string>()
    for (const [workspace, event] of cases) {
      const model = reference(workspace, event)
      expect(core.words(JSON.stringify({ workspace, event })), JSON.stringify(event)).toEqual(model)
      said.add(model!.says)
    }
    expect([...said]).toEqual(expect.arrayContaining(['Imported the timing diagram "Order"', 'Imported the communication diagram "Communication diagram"', 'Imported 2 objects', 'Imported 1 object', 'Ignored a hint on "Shop"', 'Ignored a hint on the connection "Shop" to "Bank"', 'Ignored a hint on gone']))
  })

  it('is said of any stretch of a log the core keeps', () => {
    const counts = { logs: 0, said: 0, unported: 0 }
    for (const { file, name, base, events } of chains().filter((chain) => among(chain.name, 2 / 3))) {
      const random = drawnFor(`words ${name}`)
      const entries = [{ type: 'workspaceBrought', workspace: base } as WorkspaceEvent, ...events].map((event, at) => ({ seq: at + 1, entry: { id: `e${at}`, type: 'change', at: '2026-01-01T00:00:00.000Z', event } }))
      const opened = core.logs.open({ head: entries.length, entries })
      if ('unported' in opened) continue
      // What the log made of them: a change that changed nothing is none of its entries, and labels join.
      const log = opened.shown.log.put as { event: WorkspaceEvent }[]
      const [a, b] = [Math.floor(random() * (log.length + 1)), Math.floor(random() * (log.length + 1))]
      const [from, to] = random() < 0.3 ? [0, log.length] : [Math.min(a, b), Math.max(a, b)]
      const said = core.logs.words(opened.log, from, to)
      expect(said.length, file).toBe(to - from)
      said.forEach((words, at) => {
        if ('unported' in words) return void counts.unported++
        counts.said++
        expect(words, `${file}, entry ${from + at}`).toEqual(reference(core.logs.state(opened.log, from + at), log[from + at]!.event))
      })
      expect(core.logs.words(opened.log, log.length, log.length + 5)).toEqual([])
      core.logs.free(opened.log)
      counts.logs++
    }
    console.info(`words of logs: ${JSON.stringify(counts)}`)
    // A little under what it came to on 2026-12-22 (693 logs, 2,747 entries).
    expect(counts.logs).toBeGreaterThan(650)
    expect(counts.said).toBeGreaterThan(2_600)
    expect(counts.unported).toBe(0)
  })
})
