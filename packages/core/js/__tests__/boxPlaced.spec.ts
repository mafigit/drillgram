// Where a box of the model picked with "Add existing object" goes (J48), from the quick menu with its
// middle on the point pressed (J34): `boxPlaced` of `session_editor`, the event for `session_event`,
// against the change the web makes (`placeBoxEvent`, apps/web session/boxes.ts), as JSON text (#119, #105).
import { writeFileSync } from 'node:fs'
import { CARD, STICKY_NOTE, applyEvent, emptyWorkspace, ownSize, placeableObjects, startHistory } from '@drillgram/model'
import type { Point, Workspace, WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { placeBoxEvent } from '../../../../apps/web/src/session/boxes'
import { firstDifference } from '../canonical'
import { drawnFor } from './byName'
import { clientCounting } from './coreMeasure'
import { AT, bothOf, boxAdded, chains, core, historyOf, measured, oneChain, pick } from './sessionWorld'
import { engine } from './lookWorld'

/** Alike to the letter, the order of keys too. */
const same = (ours: unknown, theirs: unknown) => (JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, JSON.parse(JSON.stringify(theirs))) ?? 'the order of keys'))

describe('where a box of the model goes on the open view (J48, J34)', () => {
  it('lies with its own middle on the point pressed, a note too; beside a card that is there; and has no place without a point', () => {
    const { handle } = bothOf(startHistory(emptyWorkspace()), clientCounting(measured).measure)
    try {
      const put = (event: WorkspaceEvent) => expect(core.sessions.event(handle, event, AT)).toEqual({ changed: true })
      put(boxAdded('softwareSystem', 'Shop', 0))
      core.sessions.set(handle, { view: 'inside-Shop' })
      put(boxAdded('container', 'Web', 0, undefined, 'inside-Shop'))
      put(boxAdded('box', 'Ask legal', 400, { shape: 'stickyNote', description: 'Ask legal' }, 'inside-Shop'))
      core.sessions.set(handle, { view: 'landscape' })
      const boxes = (core.sessions.shown(handle).workspace as Workspace).model.objects
      const middle = { x: 809, y: 597 }
      const [web, note] = ['Web', 'Ask legal'].map((name) => boxes.find((box) => box.name === name)!.id) as [string, string]
      for (const [box, size] of [[web, CARD], [note, STICKY_NOTE]] as const) {
        const placed = core.sessions.boxPlaced(handle, { box, middle })
        const { at } = (placed as { event: { at: Point } }).event
        expect(Math.abs(at.x + size.width / 2 - middle.x)).toBeLessThanOrEqual(10)
        expect(Math.abs(at.y + size.height / 2 - middle.y)).toBeLessThanOrEqual(10)
      }
      expect(core.sessions.boxPlaced(handle, { box: note })).toEqual({ event: { type: 'objectPlaced', view: 'landscape', object: note } })
      const first = core.sessions.boxPlaced(handle, { box: web, middle }) as { event: { at: Point } }
      expect(core.sessions.event(handle, first.event, AT)).toEqual({ changed: true })
      // Where a card is now: beside it, clear of it.
      const second = (core.sessions.boxPlaced(handle, { box: note, middle }) as { event: { at: Point } }).event.at
      const apart = second.x >= first.event.at.x + CARD.width || second.x + STICKY_NOTE.width <= first.event.at.x || second.y >= first.event.at.y + CARD.height || second.y + STICKY_NOTE.height <= first.event.at.y
      expect(apart, JSON.stringify([first.event.at, second])).toBe(true)
      // It is on the view, or is no box: said, as the tool `place_box` says it.
      expect(core.sessions.boxPlaced(handle, { box: web, middle })).toEqual({ refused: 'That box is already on this view or cannot be placed here.' })
      expect(core.sessions.boxPlaced(handle, { box: 'nobody', middle })).toHaveProperty('refused')
    } finally {
      core.sessions.free(handle)
    }
  })

  it('is the change the web makes, on views of the corpus by seed, and lands where it says', () => {
    const all = oneChain(chains())
    const counts = { placed: 0, middles: 0, ownSizes: 0, landed: 0 }
    for (let start = 0; start < 900; start++) {
      const random = drawnFor(`box placed ${start}`)
      const chain = all(random)
      const { reference, handle } = bothOf(historyOf(chain.base, chain.events), clientCounting(measured).measure)
      try {
        const view = pick(random, reference.state().workspace.views).id
        reference.view = view
        core.sessions.set(handle, { view })
        const opened = { workspace: reference.editor.workspace(), view: reference.editor.view() }
        const offered = placeableObjects(opened.workspace, opened.view.id)
        if (offered.length === 0) continue
        // One with a size of its own in every other case that has one.
        const sized = offered.filter((box) => ownSize(box))
        const box = pick(random, sized.length > 0 && random() < 0.5 ? sized : offered)
        const middle = random() < 0.85 ? { x: Math.round(random() * 1400 - 200), y: Math.round(random() * 900 - 100) } : undefined
        const theirs = placeBoxEvent(opened, engine, box.id, middle)
        const ours = core.sessions.boxPlaced(handle, { box: box.id, ...(middle && { middle }) })
        const difference = same(ours, { event: theirs })
        if (difference) expect.fail(`${chain.file}, start ${start}, ${box.id}: ${difference}`)
        counts.placed++
        if (middle) counts.middles++
        if (middle && ownSize(box)) counts.ownSizes++
        const after = applyEvent(opened.workspace, theirs).views.find((one) => one.id === opened.view.id)!.positions[box.id]
        if (theirs.type === 'objectPlaced' && theirs.at && after && after.x === theirs.at.x && after.y === theirs.at.y) counts.landed++
      } finally {
        core.sessions.free(handle)
      }
    }
    if (process.env['BOX_PLACED_COUNTS']) writeFileSync(process.env['BOX_PLACED_COUNTS'], JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThan(floor)
    expect(core.sessions.kept()).toBe(0)
  })
})

/** Half of what ran on 2026-12-30 (BOX_PLACED_COUNTS=<file> writes it there). */
const FLOORS = { placed: 115, middles: 95, ownSizes: 15, landed: 94 }
