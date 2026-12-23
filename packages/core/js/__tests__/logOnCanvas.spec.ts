// One core that has the log of a workspace, a session and a picture of what it shows (#119): both are
// opened on the log itself, so nothing of the workspace crosses after a change. Whatever becomes of
// the log, somebody's own change, an undo or what others wrote, a picture of it says and holds what
// one given the whole workspace does (which kept.spec.ts holds to the reference), and a session on it
// shows what one opened on that workspace shows. What is done on such a session is in the log once
// the client gave it to that, and not before.
import { readFile } from 'node:fs/promises'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { LogEntry, Workspace, WorkspaceEvent } from '@drillgram/model'
import { PICTURE_CASES, workspaceOf } from '../../../../apps/web/src/scene/__tests__/pictureCases'
import { loadCore } from '../index'
import type { ClientMeasure, Core, LogAnswer, LogInput, PictureChanged, PictureLook, SessionSettings } from '../index'
import { oneOf, seeded } from './canvasWorld'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})
beforeEach(() => expect([core.logs.kept(), core.sessions.kept(), core.pictures.kept()], 'all was let go of').toEqual([0, 0, 0]))

const at = '2026-12-23T10:00:00.000Z'
const measure: ClientMeasure = (runs) => runs.map(([, run]) => [...run].length * 13)
const text = (value: unknown) => JSON.stringify(value, (_, one: unknown) => (one instanceof Set ? [...one] : one))

/** An open log in the core and how its client talks to it, its server one that takes all at once. */
class Held {
  readonly log: number
  /** Where the editor is, and how many changes there are. */
  cursor = 0
  length = 0
  private ids = 0
  private head = 0
  constructor(base: Workspace) {
    const opened = core.logs.open({ head: 0, entries: [] })
    if (!('log' in opened)) throw new Error(opened.unported)
    this.log = opened.log
    this.give({ do: 'bring', base, log: [], cursor: 0, now: at, ids: [this.id(), this.id()] })
  }
  private id = () => `entry-${++this.ids}`

  give(input: LogInput): void {
    const answer = core.logs.give(this.log, input)
    if (answer.odd ?? answer.unported) throw new Error(answer.odd ?? answer.unported)
    this.carryOut(answer)
  }
  private carryOut({ outputs }: LogAnswer): void {
    for (const output of outputs) {
      if (output.do === 'show') {
        this.cursor = output.cursor
        this.length = output.log.keep + output.log.put.length
      }
      if (output.do === 'append') this.give({ do: 'appended', request: output.request, ok: true, head: (this.head += output.entries.length) })
      if (output.do === 'goOn') this.give({ do: 'goOn' })
      if (output.do === 'wait') this.give({ do: 'waited', wait: output.wait })
    }
  }
  change(event: unknown): void {
    this.give({ do: 'change', event, at, id: this.id() })
  }
  goTo(position: number): void {
    this.give({ do: 'move', position, id: this.id() })
  }
  /** Somebody else's change, as the server passes it on. */
  theirs(event: WorkspaceEvent): void {
    this.head += 1
    this.give({ do: 'received', head: this.head, entries: [{ seq: this.head, entry: { type: 'change', id: `theirs-${this.head}`, at, event, who: 'Somebody' } }] })
  }
  get workspace(): Workspace {
    return core.logs.state(this.log, this.cursor)
  }
  /** What was done on a session is given to the log, as a client does. */
  take(session: number): number {
    for (let taken = 0; ; taken++) {
      const { entries } = core.sessions.noted(session, ['asked'])
      if (entries.length === 0) return taken
      const [entry] = entries as [LogEntry]
      if (entry.type !== 'change') throw new Error(`a session made ${entry.type}`)
      this.change(entry.event)
    }
  }
  free(): void {
    core.logs.free(this.log)
  }
}

function keep(request: Parameters<Core['pictures']['keep']>[0]): PictureChanged {
  const answer = core.pictures.keep(request, measure)
  if (!('handle' in answer)) throw new Error(`not kept: ${JSON.stringify(answer).slice(0, 300)}`)
  return answer
}
/** What became of a picture, whichever it is; `{unported}` where the view went with its card. */
const said = (answer: ReturnType<Core['pictures']['keep']>) => text({ ...answer, handle: 0 })
const paintedIn = (handle: number) => [1, 0.6, 0.2].map((zoom) => text(core.pictures.pieces(handle, {}, zoom)))
const open = (on: { log: number } | { base: Workspace }): number => {
  const session = core.sessions.open(on)
  if (typeof session !== 'number') throw new Error(JSON.stringify(session))
  return session
}

type Step = [what: 'rename' | 'move' | 'add' | 'connect' | 'delete' | 'theirs' | 'undo' | 'redo' | 'quiet', act: (held: Held, view: string, random: () => number) => boolean | void]
const cardOf = (held: Held, random: () => number) => oneOf(random, held.workspace.model.objects)
/** What may become of a log. `false`: not now. */
const STEPS: Step[] = [
  ['rename', (held, _, random) => held.change({ type: 'objectRenamed', object: cardOf(held, random).id, name: `Named ${Math.floor(random() * 1000)}` })],
  [
    'move',
    (held, view, random) => {
      const placed = Object.keys(held.workspace.views.find((one) => one.id === view)?.positions ?? {})
      if (placed.length === 0) return false
      held.change({ type: 'objectsMoved', view, moves: [{ object: oneOf(random, placed), to: { x: Math.floor(random() * 40) * 20, y: Math.floor(random() * 40) * 20 } }] })
    },
  ],
  ['add', (held, view, random) => held.change({ type: 'objectAdded', view, kind: 'softwareSystem', name: `New ${Math.floor(random() * 1000)}` })],
  ['connect', (held, view, random) => held.change({ type: 'connected', view, from: cardOf(held, random).id, to: cardOf(held, random).id, label: 'Asks' })],
  ['delete', (held, _, random) => (held.workspace.model.objects.length > 1 ? held.change({ type: 'objectsRemoved', objects: [cardOf(held, random).id] }) : false)],
  ['theirs', (held, _, random) => held.theirs({ type: 'objectRenamed', object: cardOf(held, random).id, name: `Theirs ${Math.floor(random() * 1000)}` })],
  // The first change is the workspace itself, brought: not before that.
  ['undo', (held) => (held.cursor > 1 ? held.goTo(held.cursor - 1) : false)],
  ['redo', (held) => (held.cursor < held.length ? held.goTo(held.cursor + 1) : false)],
  ['quiet', () => {}],
]

// Something is to be done again only right after an undo: as often as both are drawn.
STEPS.push(...STEPS.filter(([what]) => what === 'undo' || what === 'redo'), ...STEPS.filter(([what]) => what === 'redo'))
const ON_CARDS = new Set<Step[0]>(['rename', 'connect', 'delete', 'theirs'])

describe('a picture of a log', () => {
  it('says and holds after every change what one given the whole workspace does', () => {
    const done: Record<string, number> = {}
    let changedSome = 0
    for (const [index, { why, workspace, view, icons, locked }] of PICTURE_CASES.entries()) {
      const random = seeded(7000 + index)
      const held = new Held(workspace)
      const look: PictureLook = { view, measure: 'core', icons, input: { locked } }
      const ours = keep({ log: held.log, ...look })
      const theirs = keep({ workspace: held.workspace, ...look })
      expect(said(ours), why).toBe(said(theirs))
      for (let step = 0; step < 60; step++) {
        const [what, act] = oneOf(random, STEPS)
        // All may be deleted: then only what needs no card.
        if ((held.workspace.model.objects.length === 0 && ON_CARDS.has(what)) || act(held, view, random) === false) continue
        done[what] = (done[what] ?? 0) + 1
        const now = core.pictures.keep({ handle: ours.handle }, measure)
        expect(said(now), `${why}, step ${step}, ${what}`).toBe(said(core.pictures.keep({ handle: theirs.handle, workspace: held.workspace }, measure)))
        if ('put' in now && now.put.length > 0) changedSome++
        if (step % 10 === 0) expect(paintedIn(ours.handle), `${why}, step ${step}, ${what}`).toEqual(paintedIn(theirs.handle))
      }
      expect(paintedIn(ours.handle), why).toEqual(paintedIn(theirs.handle))
      for (const { handle } of [ours, theirs]) core.pictures.free(handle)
      held.free()
    }
    for (const [what] of STEPS) expect(done[what] ?? 0, `${what}: ${JSON.stringify(done)}`).toBeGreaterThanOrEqual(10)
    expect(changedSome).toBeGreaterThanOrEqual(PICTURE_CASES.length * 5)
  })
})

describe('a session on a log', () => {
  it('shows after every change what one opened on that workspace does, and has the picture of it', () => {
    for (const [index, { why, workspace, view, locked }] of PICTURE_CASES.entries()) {
      const random = seeded(9000 + index)
      const held = new Held(workspace)
      const settings: SessionSettings = { view, locked, person: true }
      const ours = open({ log: held.log })
      core.sessions.set(ours, settings)
      const picture = keep({ session: ours }).handle
      for (let step = 0; step < 40; step++) {
        const [what, act] = oneOf(random, STEPS)
        // All may be deleted: then only what needs no card.
        if ((held.workspace.model.objects.length === 0 && ON_CARDS.has(what)) || act(held, view, random) === false) continue
        const base = held.workspace
        const theirs = open({ base })
        core.sessions.set(theirs, settings)
        const place = `${why}, step ${step}, ${what}`
        const { log, cursor, length, workspace: shows } = core.sessions.state(ours)
        expect(text(shows), place).toBe(text(base))
        expect([log.length, cursor, length], place).toEqual([held.length, held.cursor, held.length])
        // What may be undone is of the log, and a workspace alone has none.
        const [seen, plain] = [ours, theirs].map((session) => {
          const { canUndo: _, canRedo: __, ...rest } = core.sessions.shown(session) as unknown as Record<string, unknown>
          return text(rest)
        })
        expect(seen, place).toBe(plain)
        keep({ handle: picture })
        const anew = keep({ session: theirs }).handle
        expect(paintedIn(picture), place).toEqual(paintedIn(anew))
        core.pictures.free(anew)
        core.sessions.free(theirs)
      }
      core.pictures.free(picture)
      core.sessions.free(ours)
      held.free()
    }
  })

  const two = () => workspaceOf([{ id: 'a', kind: 'softwareSystem', name: 'a' }, { id: 'b', kind: 'softwareSystem', name: 'b' }])

  it('has what is done on it in the log once it was given to that: a card dropped, resized, renamed, and an undo there', () => {
    const base = two()
    const held = new Held(base)
    const session = open({ log: held.log })
    // The same by one on the workspace alone.
    const plain = open({ base })
    for (const one of [session, plain]) core.sessions.set(one, { view: ROOT_VIEW_ID, person: true })
    const picture = keep({ session }).handle
    const [from, to] = [{ x: 0, y: 0 }, { x: 40, y: 240 }]
    const acts: ((on: number) => unknown)[] = [
      (on) => core.sessions.drop(on, { card: 'a', from, to }, at, measure),
      (on) => core.sessions.resize(on, 'b', core.sessions.pull(on, { card: 'b', grip: 'bottom-right', from, to: { x: 80, y: 60 } }, measure) as never, at, measure),
      (on) => core.sessions.event(on, { type: 'objectRenamed', object: 'a', name: 'Said anew' }, at),
      (on) => core.sessions.event(on, { type: 'cardsRemoved', view: ROOT_VIEW_ID, objects: ['b'] }, at),
    ]
    const were = [text(held.workspace)]
    for (const [index, act] of acts.entries()) {
      expect(text(act(session)), `act ${index}`).toBe(text(act(plain)))
      expect(held.take(session), `act ${index}`).toBe(1)
      const now = text(held.workspace)
      expect(now, `act ${index}`).toBe(text(core.sessions.state(plain).workspace))
      expect(now).not.toBe(were.at(-1))
      expect(text(core.sessions.state(session).workspace)).toBe(now)
      were.push(now)
      const { put, gone } = keep({ handle: picture })
      expect(put.length + gone.length, `act ${index}`).toBeGreaterThan(0)
    }
    expect(held.take(session)).toBe(0)
    for (const was of were.slice(0, -1).reverse()) {
      held.goTo(held.cursor - 1)
      expect(text(core.sessions.state(session).workspace)).toBe(was)
      const anew = keep({ workspace: held.workspace, view: ROOT_VIEW_ID, measure: 'core' }).handle
      keep({ handle: picture })
      expect(paintedIn(picture)).toEqual(paintedIn(anew))
      core.pictures.free(anew)
    }
    core.pictures.free(picture)
    for (const one of [session, plain]) core.sessions.free(one)
    held.free()
  })

  it('keeps nothing of what the log was not given, once that went on without it', () => {
    const held = new Held(two())
    const session = open({ log: held.log })
    core.sessions.event(session, { type: 'objectRenamed', object: 'a', name: 'Not given' }, at)
    expect(core.sessions.state(session).workspace.model.objects.map(({ name }) => name)).toEqual(['Not given', 'b'])
    held.theirs({ type: 'objectRenamed', object: 'b', name: 'Theirs' })
    expect(core.sessions.state(session).workspace.model.objects.map(({ name }) => name)).toEqual(['a', 'Theirs'])
    // It is still there to be given: a client that is slow loses nothing.
    expect(held.take(session)).toBe(1)
    expect(core.sessions.state(session).workspace.model.objects.map(({ name }) => name)).toEqual(['Not given', 'Theirs'])
    // Nor of one the log then did not make: a client that took it for that asks the log.
    core.sessions.event(session, { type: 'objectRenamed', object: 'a', name: 'Refused' }, at)
    expect(core.sessions.noted(session, ['asked']).entries).toHaveLength(1)
    expect(core.sessions.state(session).workspace.model.objects.map(({ name }) => name)).toEqual(['Not given', 'Theirs'])
    core.sessions.free(session)
    held.free()
  })

  it('keeps where it looks and what is selected through a change of the log, but for what is gone', () => {
    const held = new Held(two())
    const session = open({ log: held.log })
    core.sessions.set(session, { view: ROOT_VIEW_ID, person: true })
    core.sessions.look(session, { do: 'press', card: 'b' })
    const seen = (look: ReturnType<Core['sessions']['look']>) => ('unported' in look ? look : { camera: look.camera, selection: look.selection })
    const looked = seen(core.sessions.look(session, { do: 'fit', canvas: { width: 1280, height: 800 } }, measure))
    expect(looked).toMatchObject({ selection: { cards: ['b'] } })
    held.change({ type: 'objectRenamed', object: 'a', name: 'Another' })
    expect(seen(core.sessions.look(session, { do: 'pan', by: { x: 0, y: 0 } }))).toEqual(looked)
    held.change({ type: 'objectsRemoved', objects: ['b'] })
    expect(text(core.sessions.look(session, { do: 'pan', by: { x: 0, y: 0 } }))).not.toContain('"b"')
    core.sessions.free(session)
    held.free()
  })

  it('is over with its log, and so is a picture of it: said in words', () => {
    const held = new Held(two())
    const session = open({ log: held.log })
    const ofLog = keep({ log: held.log, view: ROOT_VIEW_ID, measure: 'core' }).handle
    const ofSession = keep({ session }).handle
    const { log } = held
    held.free()
    expect(() => core.sessions.state(session)).toThrow(/no session/)
    expect(() => keep({ handle: ofLog })).toThrow(new RegExp(`no log ${log}`))
    expect(() => keep({ handle: ofSession })).toThrow(/no session/)
    expect(() => core.sessions.open({ log })).toThrow(/no log/)
    core.sessions.free(session)
    for (const handle of [ofLog, ofSession]) core.pictures.free(handle)
  })
})
