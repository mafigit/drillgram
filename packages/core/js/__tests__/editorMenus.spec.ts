// What a native editor asks of a session beside its canvas, and does on it that is no agent's tool
// (`session_editor`, src/session/editor.rs, #105), against what the web's editor shows and does:
// the notations "Notation" offers and the connections "Add step" offers (apps/web session/menus.ts),
// the comments of the open diagram with their pins' places (session/commentsHere.ts), a person's
// comment (useComments.ts through `applyComment`), and "Restore this version" (`restore`, J149).
// On views of the corpus drawn by each case's own name, and by hand.
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { VIEW_NOTATIONS, applyComment, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { CommentEvent, CommentThread, View, Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { cardUnder, commentsHere } from '../../../../apps/web/src/session/commentsHere'
import { notationMenu, stepOffers } from '../../../../apps/web/src/session/menus'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { among, drawnFor } from './byName'
import { corpusCases, namesAlone } from './corpus'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const AT = '2026-12-26T10:00:00.000Z'
const same = (ours: unknown, theirs: unknown) => (canonical(ours) === canonical(theirs) && JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, theirs) ?? 'the order of keys'))

/** The workspaces of the corpus, each once, this share of them, picked by its own text. */
function* workspaces(share: number): Generator<{ file: string; name: string; ws: Workspace }> {
  const seen = new Set<string>()
  for (const { file, line } of corpusCases()) {
    if (namesAlone(file)) continue
    const name = line.slice(0, line.lastIndexOf(',"event":'))
    if (seen.has(name)) continue
    seen.add(name)
    if (among(name, share)) yield { file, name, ws: (JSON.parse(line) as { workspace: Workspace }).workspace }
  }
}

/** Every view of a workspace, opened in a session of its own. */
function eachView(ws: Workspace, of: (handle: number, opened: Workspace, view: string) => void) {
  const handle = core.sessions.open({ base: ws })
  if (typeof handle !== 'number') return
  try {
    for (const { id } of ws.views) {
      core.sessions.set(handle, { view: id })
      const shown = core.sessions.shown(handle)
      of(handle, shown.workspace as Workspace, shown.view)
    }
  } finally {
    core.sessions.free(handle)
  }
}

describe('the menus of the open view (#105)', () => {
  it('offers the notations and the steps the web offers, on views of the corpus', () => {
    const counts = { views: 0, none: 0, own: 0, taken: 0, uml: 0, sysml: 0, flows: 0, along: 0, elsewhere: 0 }
    for (const { file, name, ws } of workspaces(0.2)) {
      // A notation set, taken away or in place of another, now and then: the corpus has few.
      const random = drawnFor(`menus ${name}`)
      const notated = { ...ws, views: ws.views.map((view): View => (random() < 0.3 ? { ...view, notation: VIEW_NOTATIONS[Math.floor(random() * VIEW_NOTATIONS.length)]! } : view)) }
      eachView(notated, (handle, opened, view) => {
        const menu = notationMenu(opened, view) ?? null
        const steps = stepOffers(opened, view)
        const difference = same(core.sessions.notations(handle), menu) ?? same(core.sessions.stepsOffered(handle), steps)
        if (difference) expect.fail(`${file}, view ${view}: ${difference}`)
        counts.views++
        if (menu === null) counts.none++
        else {
          if (menu.own) counts.own++
          else if (menu.drawnIn) counts.taken++
          if (menu.groups[0]!.used) counts.uml++
          if (menu.groups[1]!.used) counts.sysml++
        }
        if (opened.views.find((one) => one.id === view)?.flow) counts.flows++
        if (steps.along.length > 0) counts.along++
        if (steps.elsewhere.length > 0) counts.elsewhere++
      })
    }
    if (process.env['MENU_COUNTS']) writeFileSync(process.env['MENU_COUNTS'], JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThanOrEqual(floor)
    expect(core.sessions.kept()).toBe(0)
  })

  it('offers a line that only another flow of the box draws elsewhere, as a flow is no diagram of it', () => {
    const at = { x: 0, y: 0 }
    const events: WorkspaceEvent[] = [
      { type: 'objectAdded', view: 'landscape', kind: 'softwareSystem', name: 'Shop', at },
      { type: 'objectAdded', view: 'landscape', kind: 'softwareSystem', name: 'Bank', at: { x: 400, y: 0 } },
    ]
    let ws = events.reduce(applyEvent, emptyWorkspace())
    const [from, to] = ws.model.objects.map((object) => object.id) as [string, string]
    ws = applyEvent(ws, { type: 'connected', view: 'landscape', from, to })
    const line = ws.model.connections[0]!.id
    ws = applyEvent(ws, { type: 'flowAdded', view: 'landscape', name: 'Told' })
    ws = applyEvent(ws, { type: 'flowStepAdded', view: ws.views.at(-1)!.id, connection: line, text: 'Pays' })
    ws = applyEvent(ws, { type: 'flowAdded', view: 'landscape', name: 'New' })
    const told = ws.views.at(-2)!
    const flow = ws.views.at(-1)!.id
    ws = { ...ws, views: ws.views.map((view) => (view.id === 'landscape' ? { ...view, connections: [] } : view.id === told.id ? { ...view, connections: [line] } : view)) }
    const handle = core.sessions.open({ base: ws }) as number
    try {
      core.sessions.set(handle, { view: flow })
      const shown = core.sessions.shown(handle).workspace as Workspace
      expect(shown.views.filter((view) => view.connections.includes(line)).map((view) => view.id)).toEqual([told.id])
      expect(core.sessions.stepsOffered(handle)).toEqual({ along: [], elsewhere: [{ id: line, says: 'Shop to Bank' }] })
      expect(stepOffers(shown, flow)).toEqual(core.sessions.stepsOffered(handle))
    } finally {
      core.sessions.free(handle)
    }
  })
})

/** Half of what ran on 2026-12-26 (MENU_COUNTS=<file> writes it there). */
const FLOORS = { views: 2490, none: 280, own: 820, taken: 320, uml: 1360, sysml: 660, flows: 199, along: 95, elsewhere: 36 }

/** A session on the empty workspace with an agent's tools at hand, a person's. */
function begun() {
  const handle = core.sessions.open({ notes: true }) as number
  core.sessions.set(handle, { person: true })
  const tool = (name: string, args: unknown) => {
    const said = core.sessions.tool(handle, name, args, { at: AT })
    if (!('answer' in said)) throw new Error(`${name}: ${JSON.stringify(said)}`)
    return said.answer as Record<string, unknown>
  }
  return { handle, tool }
}

describe('comments of a person (J17, #105)', () => {
  it('starts, answers, resolves and opens threads as the web does, on a card, beside it and while locked', () => {
    const { handle, tool } = begun()
    let threads: readonly CommentThread[] = []
    /** The web's event of what the core is asked, `card` with the place on it (useComments.ts), and both compared. */
    const said = (event: Record<string, unknown>) => {
      const shown = core.sessions.shown(handle)
      const view = (shown.workspace as Workspace).views.find((one) => one.id === shown.view)!
      const { card, ...rest } = event
      const on = event['type'] === 'started' ? cardUnder(view, event['at'] as { x: number; y: number }, card as string | undefined) : undefined
      const theirs = applyComment(threads, { ...rest, ...(event['type'] === 'started' && { view: view.id }), ...(on && { card: on }) } as CommentEvent, AT)
      expect(core.sessions.comment(handle, event, AT), JSON.stringify(event)).toEqual({ changed: theirs !== threads })
      threads = theirs
      expect(same(core.sessions.state(handle).comments, threads)).toBeUndefined()
      expect(same(core.sessions.comments(handle), commentsHere(threads, shown.workspace as Workspace, shown.view))).toBeUndefined()
    }
    try {
      const shop = tool('add_box', { name: 'Web Shop' })['id'] as string
      const place = (core.sessions.shown(handle).workspace as Workspace).views[0]!.positions[shop]!
      said({ type: 'started', thread: 't1', comment: 'c1', at: { x: place.x + 12.5, y: place.y + 30 }, card: shop, author: '  Ada ', text: ' Why two? ' })
      said({ type: 'started', thread: 't2', comment: 'c2', at: { x: -40, y: 900.25 }, author: 'Ada', text: 'Something is missing here' })
      said({ type: 'started', thread: 't3', comment: 'c3', at: { x: 1, y: 2 }, card: 'no-such-card', author: '', text: 'By a guest' })
      said({ type: 'started', thread: 't4', comment: 'c4', at: { x: 1, y: 2 }, author: 'Ada', text: '  ' })
      said({ type: 'replied', thread: 't1', comment: 'c5', author: 'Bo', text: 'One for each shop' })
      said({ type: 'replied', thread: 'nowhere', comment: 'c6', author: 'Bo', text: 'Lost' })
      // The card moves: its pin goes along, the other stays.
      tool('move_boxes', { moves: [{ box_id: shop, x: place.x + 200, y: place.y + 100 }] })
      const pins = core.sessions.comments(handle)
      expect('pins' in pins && pins.pins.map((pin) => pin.place)).toEqual([{ x: place.x + 212.5, y: place.y + 130 }, { x: -40, y: 900.25 }, { x: 1, y: 2 }])
      said({ type: 'resolved', thread: 't1', author: 'Ada' })
      said({ type: 'resolved', thread: 't1', author: 'Ada' })
      said({ type: 'deleted', thread: 't3' })
      core.sessions.set(handle, { locked: true })
      said({ type: 'reopened', thread: 't1' })
      // Another view has its own.
      core.sessions.set(handle, { locked: false })
      tool('open_view', { inside_box_id: shop })
      said({ type: 'started', thread: 't5', comment: 'c7', at: { x: 5, y: 5 }, author: 'Ada', text: 'Inside' })
      const inside = core.sessions.comments(handle)
      expect('pins' in inside && inside.pins.map((pin) => pin.id)).toEqual(['t5'])
      // Undo leaves them alone, and each is an entry of the file's log.
      const { entries } = core.sessions.noted(handle, Array.from({ length: 40 }, (_, i) => `e${i}`))
      expect(entries.filter((entry) => entry.type === 'comment')).toHaveLength(8)
    } finally {
      core.sessions.free(handle)
    }
  })

  it('has the pins where the web has them, on views of the corpus', () => {
    let pins = 0
    let onCards = 0
    for (const { file, name, ws } of workspaces(0.05)) {
      const random = drawnFor(`pins ${name}`)
      eachView(ws, (handle, opened, viewId) => {
        const view = opened.views.find((one) => one.id === viewId)!
        const cards = Object.keys(view.positions)
        let threads: readonly CommentThread[] = core.sessions.state(handle).comments as CommentThread[]
        for (let i = 0; i < 3; i++) {
          const card = random() < 0.7 ? cards[Math.floor(random() * cards.length)] : undefined
          const at = { x: Math.round(random() * 4000 - 2000) / 4, y: Math.round(random() * 4000 - 2000) / 4 }
          const event = { type: 'started', thread: `${viewId} ${i}`, comment: `c${i}`, at, ...(card !== undefined && { card }), author: 'Ada', text: 'Here' }
          const on = cardUnder(view, at, card)
          threads = applyComment(threads, { ...event, view: viewId, ...(on ? { card: on } : { card: undefined }) } as CommentEvent, AT)
          core.sessions.comment(handle, event, AT)
          pins++
          if (on) onCards++
        }
        const difference = same(core.sessions.comments(handle), commentsHere(threads, opened, viewId))
        if (difference) expect.fail(`${file}, view ${viewId}: ${difference}`)
      })
    }
    if (process.env['MENU_COUNTS']) writeFileSync(`${process.env['MENU_COUNTS']}.pins`, JSON.stringify({ pins, onCards }))
    // Half of what ran on 2026-12-26 (MENU_COUNTS says it).
    expect(pins).toBeGreaterThan(1800)
    expect(onCards).toBeGreaterThan(1030)
  })
})

describe('"Restore this version" on a session (J149, #105)', () => {
  it('drops the changes after the one viewed, notes it for the file, and does nothing at the last or while locked', () => {
    const { handle, tool } = begun()
    try {
      for (const name of ['One', 'Two', 'Three']) tool('add_box', { name })
      const names = () => (core.sessions.shown(handle).workspace as Workspace).model.objects.map((object) => object.name)
      expect(core.sessions.restore(handle), 'nothing comes after').toEqual({ changed: false })
      tool('move_history', { action: 'go_to', position: 1 })
      core.sessions.set(handle, { locked: true })
      expect(core.sessions.restore(handle), 'locked').toEqual({ changed: false })
      expect(core.sessions.state(handle).length).toBe(3)
      core.sessions.set(handle, { locked: false })
      expect(core.sessions.restore(handle)).toEqual({ changed: true })
      expect(names()).toEqual(['One'])
      const { cursor, length } = core.sessions.state(handle)
      expect({ cursor, length }).toEqual({ cursor: 1, length: 1 })
      const { entries } = core.sessions.noted(handle, ['a', 'b', 'c', 'd', 'e'])
      expect(entries.at(-1)).toEqual({ id: 'e', type: 'restored', position: 1 })
      // The file's entries played again are what the session shows.
      const again = core.sessions.open({ entries }) as number
      expect((core.sessions.shown(again).workspace as Workspace).model.objects.map((object) => object.name)).toEqual(['One'])
      core.sessions.free(again)
    } finally {
      core.sessions.free(handle)
    }
  })

  it('takes a selected card that is gone out of the selection, and says a view that is none is the Overview', () => {
    const { handle, tool } = begun()
    try {
      const shop = tool('add_box', { name: 'Shop' })['id'] as string
      tool('open_view', { inside_box_id: shop })
      tool('add_box', { name: 'API' })
      tool('move_history', { action: 'go_to', position: 0 })
      expect(core.sessions.restore(handle)).toEqual({ changed: true })
      const shown = core.sessions.shown(handle)
      expect(shown.view).toBe('landscape')
      expect(openView(shown.workspace as Workspace, 'landscape').views).toHaveLength(1)
      expect(core.sessions.notations(handle)).toMatchObject({ choices: [{ label: 'Any shapes', picked: true }, { notation: 'c4', label: 'C4 diagram', picked: false }] })
      expect(core.sessions.stepsOffered(handle)).toEqual({ along: [], elsewhere: [] })
    } finally {
      core.sessions.free(handle)
    }
  })
})
