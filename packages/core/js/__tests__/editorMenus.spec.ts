// What a native editor asks of a session beside its canvas, and does on it that is no agent's tool
// (`session_editor`, src/session/editor.rs, #105), against what the web's editor shows and does:
// the notations "Notation" offers, the connections "Add step" offers, and what the panel of an
// interaction and the form of a SysML view offer (apps/web session/menus.ts),
// what the key asks where an entry's meaning is written (J92, session/keyMenu.ts),
// the comments of the open diagram with their pins' places (session/commentsHere.ts), a person's
// comment (useComments.ts through `applyComment`), and "Restore this version" (`restore`, J149).
// On views of the corpus drawn by each case's own name, and by hand.
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { VIEW_NOTATIONS, applyComment, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { CommentEvent, CommentThread, View, Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { keyList } from '../../../../apps/web/src/export/key'
import { viewKey } from '../../../../apps/web/src/export/viewKey'
import { cardUnder, commentsHere } from '../../../../apps/web/src/session/commentsHere'
import { keyMenu, keyPlaceholder } from '../../../../apps/web/src/session/keyMenu'
import { interactionMenu, notationMenu, stepOffers, sysmlViewMenu } from '../../../../apps/web/src/session/menus'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { among, drawnFor } from './byName'
import { corpusCases, namesAlone } from './corpus'
import { clientCounting } from './coreMeasure'
import { measured } from './sessionWorld'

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

describe('what the panel of an interaction and the form of a SysML view offer (J107, J147, #105)', () => {
  it('offers what the web offers, on views of the corpus', () => {
    const counts = { views: 0, interactions: 0, operations: 0, inherited: 0, refs: 0, timed: 0, sysml: 0, waiting: 0, homes: 0, inside: 0 }
    for (const { file, name, ws } of workspaces(0.2)) {
      // A drawing changed, an operation given and a view made a SysML one, now and then: the corpus has few.
      const random = drawnFor(`panels ${name}`)
      const drawings = ['umlSequence', 'umlCommunication', 'umlTiming', 'sysmlSequence'] as const
      const varied = {
        ...ws,
        model: {
          ...ws.model,
          objects: ws.model.objects.map((object) => (random() < 0.2 && object.uml === undefined && object.sysml === undefined ? { ...object, uml: { metaclass: 'Class' as const, operations: [{ name: `do ${object.name}` }, { name: 'run' }] } } : object)),
          connections: ws.model.connections.map((c) => (random() < 0.1 && c.uml === undefined && c.sysml === undefined ? { ...c, uml: { metaclass: 'Generalization' as const } } : c)),
        },
        views: ws.views.map((view): View => {
          if (view.interaction !== undefined) return random() < 0.4 ? { ...view, notation: drawings[Math.floor(random() * drawings.length)]! } : view
          return view.name !== undefined && view.sysml === undefined && random() < 0.3 ? { ...view, sysml: { metaclass: random() < 0.7 ? 'ViewUsage' : 'ViewDefinition' } } : view
        }),
      }
      eachView(varied, (handle, opened, view) => {
        const panel = interactionMenu(opened, view) ?? null
        const form = sysmlViewMenu(opened, view) ?? null
        const difference = same(core.sessions.interactionOffered(handle), panel) ?? same(core.sessions.sysmlViewOffered(handle), form)
        if (difference) expect.fail(`${file}, view ${view}: ${difference}`)
        counts.views++
        if (panel) {
          counts.interactions++
          const offered = Object.entries(panel.operations).filter(([, names]) => names.length > 0)
          if (offered.length > 0) counts.operations++
          if (offered.some(([id, names]) => names.length > (opened.model.objects.find((object) => object.id === id)?.uml?.operations?.length ?? 0))) counts.inherited++
          if (panel.interactions.length > 0) counts.refs++
          if (panel.timed) counts.timed++
        }
        if (form) {
          counts.sysml++
          if (form.metaclasses.some((one) => one.problem !== undefined)) counts.waiting++
          if (form.homes.length > 2) counts.homes++
          if (!form.homes[0]!.picked) counts.inside++
        }
      })
    }
    if (process.env['MENU_COUNTS']) writeFileSync(`${process.env['MENU_COUNTS']}.panels`, JSON.stringify(counts))
    for (const [what, floor] of Object.entries(PANEL_FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThanOrEqual(floor)
    expect(core.sessions.kept()).toBe(0)
  })

  it('puts the boxes a SysML view can move into in the web’s order: the letters, then accents, then case', () => {
    const names = ['zebra', 'Straße 2', 'Strasse 10', 'Äpfel', 'apfel', 'Apfel', 'äpfel', 'Öl', 'Oz', 'Ørsted', 'Łódź', 'lz', 'Æon', 'af', '– dash', '-dash', '3D', '→ next', 'a b', 'ab', 'same', 'same', '日本', 'Яблоко', 'été', 'ete', 'Eté']
    let ws = names.reduce((made, name, i) => applyEvent(made, { type: 'objectAdded', view: 'landscape', kind: 'box', name, at: { x: i * 400, y: 0 } }), emptyWorkspace())
    ws = applyEvent(ws, { type: 'viewAdded', view: 'landscape', name: 'Parts', copy: false, sysml: { metaclass: 'ViewUsage' }, expose: [] })
    const view = ws.views.at(-1)!.id
    const handle = core.sessions.open({ base: ws }) as number
    try {
      core.sessions.set(handle, { view })
      const ours = core.sessions.sysmlViewOffered(handle)
      const theirs = sysmlViewMenu(ws, view)!
      expect(ours && 'homes' in ours && ours.homes.map((home) => home.name)).toEqual(theirs.homes.map((home) => home.name))
      expect(ours).toEqual(theirs)
    } finally {
      core.sessions.free(handle)
    }
  })

  it('answers what its own tools then take: a kind, an operation, an operator, a ref, a home; and refuses what waits', () => {
    const { handle, tool } = begun()
    try {
      const shop = tool('add_box', { name: 'Shop' })['id'] as string
      const order = tool('add_box', { name: 'Order', uml: { metaclass: 'Class', operations: [{ name: 'place' }] } })['id'] as string
      expect(core.sessions.interactionOffered(handle), 'no interaction').toBeNull()
      expect(core.sessions.sysmlViewOffered(handle), 'no SysML view').toBeNull()
      const add = (name: string) => tool('create_interaction', { name, lifeline_box_ids: [shop, order] })
      add('Pay')
      tool('open_view', { view_id: 'landscape' })
      add('Checkout')
      const panel = core.sessions.interactionOffered(handle)
      if (panel === null || 'unported' in panel) throw new Error('no panel')
      expect(panel.operations).toEqual({ [shop]: [], [order]: ['place'] })
      expect(panel.interactions.map((one) => one.name)).toEqual(['Pay'])
      const messages = panel.kinds.map(({ kind }) => tool('add_message', { from: shop, to: order, kind, text: kind, ...(kind === 'sync' && { operation: panel.operations[order]![0] }) })['id'])
      expect(new Set(messages).size).toBe(panel.kinds.length)
      for (const { operator, asks } of panel.operators) {
        const args = asks === 'interaction' ? { text: 'Pay', interaction_id: panel.interactions[0]!.id } : { operands: [{ guard: 'ok', message_ids: [messages[0]] }, ...(asks === 'operands' ? [{ message_ids: [messages[1]] }] : [])] }
        const id = tool('add_fragment', { operator, ...args })['id'] as string
        tool('delete_fragment', { fragment_id: id })
      }
      tool('open_view', { view_id: 'landscape' })
      const view = tool('create_view', { name: 'Parts', sysml: { expose: [order] } })['id'] as string
      core.sessions.set(handle, { view })
      const form = core.sessions.sysmlViewOffered(handle)
      if (form === null || 'unported' in form) throw new Error('no form')
      const waits = form.metaclasses.find((one) => one.metaclass === 'ViewDefinition')!.problem
      expect(waits).toContain('take the boxes off the view "Parts" first')
      expect(core.sessions.tool(handle, 'create_view', { view_id: view, sysml: { metaclass: 'ViewDefinition' } }, { at: AT })).toEqual({ refused: `${waits}.` })
      expect(form.homes).toEqual([{ name: 'The Overview', picked: true }, { id: order, name: 'Order', picked: false }, { id: shop, name: 'Shop', picked: false }])
      tool('create_view', { view_id: view, inside_box_id: shop })
      const moved = core.sessions.sysmlViewOffered(handle)
      expect(moved && 'homes' in moved && moved.homes.find((home) => home.picked)?.name).toBe('Shop')
    } finally {
      core.sessions.free(handle)
    }
  })
})

/** Half of what ran on 2026-12-27 (MENU_COUNTS=<file> writes it to <file>.panels). */
const PANEL_FLOORS = { views: 2490, interactions: 98, operations: 47, inherited: 7, refs: 16, timed: 20, sysml: 188, waiting: 82, homes: 107, inside: 63 }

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

describe('what the key asks where a meaning is written (J92, #105)', () => {
  /** The core's words for an entry, as a native app finds them. */
  const askedFor = (menu: ReturnType<Core['sessions']['keyAsked']>, id: string) => ('about' in menu ? (menu.about[id] ?? menu.asks) : menu)

  it('is the web’s placeholder for every entry of the keys of the corpus', () => {
    const { handle } = begun()
    const menu = core.sessions.keyAsked(handle)
    core.sessions.free(handle)
    expect(JSON.stringify(menu)).toBe(JSON.stringify(keyMenu()))
    const counts = { kinds: 0, others: 0 }
    const kinds = new Set<string>()
    for (const { file, ws } of workspaces(0.2)) {
      for (const { id: view } of ws.views) {
        for (const entry of keyList(viewKey(ws, view))) {
          const theirs = keyPlaceholder(entry)
          if (askedFor(menu, entry.id) !== theirs) expect.fail(`${file}, view ${view}, ${entry.id}: ${JSON.stringify(askedFor(menu, entry.id))} ≠ ${theirs}`)
          if (entry.sign.type === 'kind') kinds.add(entry.id)
          counts[theirs === keyMenu().asks ? 'others' : 'kinds']++
        }
      }
    }
    if (process.env['MENU_COUNTS']) writeFileSync(`${process.env['MENU_COUNTS']}.key`, JSON.stringify({ ...counts, seen: kinds.size }))
    expect(kinds.size).toBe(8)
    // Half of the 4,664 entries of a kind and 2,691 others on 2026-12-29.
    expect(counts.kinds).toBeGreaterThan(2300)
    expect(counts.others).toBeGreaterThan(1300)
  })

  it('goes by the ids the key of the open view has, a shape of a kind is no kind', async () => {
    const { handle, tool } = begun()
    try {
      tool('add_box', { name: 'Ada', kind: 'person' })
      tool('add_box', { name: 'Shop', kind: 'softwareSystem' })
      tool('add_box', { name: 'Archive', kind: 'softwareSystem', shape: 'cylinder' })
      tool('add_box', { name: 'Anything' })
      const read = await core.sessions.toolLater(handle, 'read_diagram', {}, { at: AT }, clientCounting(measured).measure, {})
      if (!('answer' in read)) throw new Error(JSON.stringify(read))
      const menu = core.sessions.keyAsked(handle)
      const asked = Object.fromEntries((read.answer['key'] as { id: string }[]).map(({ id }) => [id, askedFor(menu, id)]))
      expect(asked).toEqual({
        'kind:box': 'What it means',
        'kind:person': 'A user, actor or role',
        'kind:softwareSystem': 'Something one team builds and owns; opens into its containers',
        'shape:softwareSystem:cylinder': 'What it means',
      })
    } finally {
      core.sessions.free(handle)
    }
  })
})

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
