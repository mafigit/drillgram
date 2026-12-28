import { describe, expect, it } from 'vitest'
import { bringTogether } from '../bringTogether'
import type { LeftOut, Together } from '../bringTogether'
import type { WorkspaceEvent } from '../events'
import { MAX_LOG } from '../history'
import { replay } from '../log'
import type { LogEntry } from '../log'
import { AT, Side } from '../testing/twoSides'
import { cutFrom } from '../together/facts'
import { CARD, ROOT_VIEW_ID as ROOT, emptyWorkspace } from '../workspace'

// Two logs of one workspace that went apart, brought together (../bringTogether.ts): the rule row by
// row. What holds for any two logs is in bringTogetherAny.spec.ts.

const add = (name: string, view = ROOT): WorkspaceEvent => ({ type: 'objectAdded', view, kind: 'box', name })
const rename = (object: string, name: string): WorkspaceEvent => ({ type: 'objectRenamed', object, name })
const edit = (object: string, name: string, details: object): WorkspaceEvent => ({ type: 'objectEdited', object, name, details })
const move = (object: string, x: number, y = 0): WorkspaceEvent => ({ type: 'objectsMoved', view: ROOT, moves: [{ object, to: { x, y } }] })
const connect = (from: string, to: string, label?: string): WorkspaceEvent => ({ type: 'connected', view: ROOT, from, to, ...(label !== undefined && { label }) })
const remove = (...objects: string[]): WorkspaceEvent => ({ type: 'objectsRemoved', objects })
const said = (thread: string, object?: string) => ({ type: 'started' as const, thread, comment: `${thread}-1`, view: ROOT, at: { x: 1, y: 2 }, author: 'Ann', text: 'Why?', ...(object !== undefined && { card: { object, offset: { x: 0, y: 0 } } }) })

/** Shop, Bank and Mail, and a line from the first to the second (`c1`): what most of these start from. */
const START = [add('Shop'), add('Bank'), add('Mail'), connect('Shop', 'Bank')]
type Work = (side: Side) => unknown
function sides(first: Work, second: Work, start: Work = (side) => side.do(...START)) {
  const shared = new Side('s')
  start(shared)
  const sides = [new Side('f', shared.entries), new Side('g', shared.entries)] as const
  first(sides[0])
  second(sides[1])
  return { first: sides[0], second: sides[1] }
}
function brought(first: Work, second: Work, start?: Work): Together & { ws: ReturnType<typeof emptyWorkspace>; names: (string | undefined)[] } {
  const two = sides(first, second, start)
  const answer = bringTogether(two.first.entries, two.second.entries)
  if (!answer.fits) throw new Error(`does not fit: ${JSON.stringify(answer.misfit)}`)
  const history = replay(answer.entries)
  const ws = history.states[history.cursor]!
  return { ...answer, ws, names: ws.model.objects.map((o) => o.name) }
}
/** The first of what was left out; `apart` has no other test than those that call `bringTogether` themselves. */
function left(first: Work, second: Work, start?: Work): LeftOut {
  const { leftOut, entries } = brought(first, second, start)
  if (leftOut.length === 0) throw new Error('nothing was left out')
  for (const { entry } of leftOut) {
    expect(entries.map((e) => e.id)).not.toContain(entry)
    expect(entries).toContainEqual({ id: `left ${entry}`, type: 'leftOut', entry })
  }
  return leftOut[0]!
}
const nothing: Work = () => undefined

describe('what the two have', () => {
  it('is the log of the one that went on, where the other did not', () => {
    const { first, second } = sides(nothing, (g) => g.do(add('Store')))
    expect(bringTogether(first.entries, second.entries)).toEqual({ fits: true, entries: second.entries, write: { first: true, second: false }, leftOut: [], overwritten: [], landed: [], redoGone: [] })
    expect(bringTogether(second.entries, first.entries)).toEqual({ fits: true, entries: second.entries, write: { first: false, second: true }, leftOut: [], overwritten: [], landed: [], redoGone: [] })
  })

  it('is nothing to write, where both are the same', () => {
    const { first } = sides(nothing, nothing)
    expect(bringTogether(first.entries, structuredClone(first.entries))).toMatchObject({ fits: true, write: { first: false, second: false }, same: true })
    expect(bringTogether([], [])).toMatchObject({ fits: true, entries: [], write: { first: false, second: false }, same: true })
  })

  it('keeps the first log as it is, and what only the second has after it, in its order', () => {
    const { first, second } = sides((f) => f.do(add('Store'), move('Shop', 2000)), (g) => g.do(rename('Mail', 'Post'), add('Queue')))
    const answer = bringTogether(first.entries, second.entries)
    expect(answer).toMatchObject({ fits: true, write: { first: true, second: true }, leftOut: [], overwritten: [], landed: [], redoGone: [] })
    expect((answer as Together).entries.map((e) => e.id)).toEqual(['s1', 's2', 's3', 's4', 'f1', 'f2', 'g1', 'g2'])
    expect((answer as Together).entries.slice(0, 6)).toEqual(first.entries)
  })

  it('takes no notice of how an entry is written down: the order of its fields, the name the server gave its writer', () => {
    const { first, second } = sides(nothing, (g) => g.do(add('Store')))
    const written = first.entries.map((entry) => Object.fromEntries(Object.entries({ ...entry, who: 'ann@example.org' }).reverse()) as unknown as LogEntry)
    expect(bringTogether(written, second.entries)).toMatchObject({ fits: true, write: { first: true, second: false } })
    // What both have stays as the first has it, the name too.
    expect((bringTogether(written, second.entries) as Together).entries).toEqual([...written, second.entries.at(-1)])
    expect((bringTogether(first.entries, written) as Together).entries).toEqual(first.entries)
  })

  it('has nothing to go by where they do not start alike', () => {
    const [one, other] = [new Side('a').do(add('Shop')), new Side('b').do(add('Bank'))]
    expect(bringTogether(one.entries, other.entries)).toMatchObject({ fits: false, misfit: { reason: 'noSharedStart' } })
  })

  it('writes nothing where only the order differs, and says whether the two come to the same', () => {
    const apartFirst = sides((f) => f.do(rename('Shop', 'Store')), (g) => g.do(rename('Bank', 'Safe')))
    const swapped = (log: LogEntry[]) => [...log.slice(0, 4), log[5]!, log[4]!]
    const log = (bringTogether(apartFirst.first.entries, apartFirst.second.entries) as Together).entries
    expect(bringTogether(log, swapped(log))).toEqual({ fits: true, entries: log, write: { first: false, second: false }, same: true, leftOut: [], overwritten: [], landed: [], redoGone: [] })
    const both = sides((f) => f.do(rename('Shop', 'Store')), (g) => g.do(rename('Shop', 'Kiosk')))
    const one = (bringTogether(both.first.entries, both.second.entries) as Together).entries
    expect(bringTogether(one, swapped(one))).toMatchObject({ fits: true, entries: one, write: { first: false, second: false }, same: false })
  })
})

describe('what fits', () => {
  it('is what was added, on both sides', () => {
    const { names, ws, overwritten } = brought(
      (f) => f.do(add('Store'), connect('Shop', 'Mail', 'Sends')),
      (g) => g.do(add('Queue'), connect('Bank', 'Mail', 'Asks'), { type: 'viewAdded', view: ROOT, name: 'Plan', copy: false }, { type: 'decisionAdded', title: 'Use Go', date: '2026-01-01' }),
    )
    expect(names).toEqual(['Shop', 'Bank', 'Mail', 'Store', 'Queue'])
    expect(ws.model.connections.map((c) => c.label)).toEqual([undefined, 'Sends', 'Asks'])
    expect(ws.views.map((v) => v.name)).toEqual([undefined, 'Plan'])
    expect(ws.decisions).toHaveLength(1)
    expect(overwritten).toEqual([])
  })

  it('is what was changed on one side alone', () => {
    const { names, ws } = brought((f) => f.do(rename('Shop', 'Store')), (g) => g.do(move('Shop', 2000), rename('Bank', 'Safe')))
    expect(names).toEqual(['Store', 'Safe', 'Mail'])
    expect(ws.views[0]!.positions.Shop).toEqual({ x: 2000, y: 0 })
  })

  it('is what both changed: the second wins, and both are told', () => {
    const { names, overwritten, entries } = brought((f) => f.do(rename('Shop', 'Store')), (g) => g.do(rename('Shop', 'Kiosk')))
    expect(names[0]).toBe('Kiosk')
    expect(entries.map((e) => e.id)).toContain('f1')
    expect(overwritten).toEqual([{ entry: 'g1', thing: { kind: 'object', id: 'Shop', name: 'Kiosk' }, field: 'name', first: 'Store', second: 'Kiosk' }])
  })

  it('is a card both moved, said with the diagram it is on', () => {
    const { overwritten } = brought((f) => f.do(move('Shop', 1000)), (g) => g.do(move('Shop', 2000)))
    expect(overwritten).toEqual([{ entry: 'g1', thing: { kind: 'object', id: 'Shop', name: 'Shop', view: { id: ROOT } }, field: 'place', first: { x: 1000, y: 0 }, second: { x: 2000, y: 0 } }])
  })

  it('is a card both put in a frame, and a box both gave a tag of one group', () => {
    const { overwritten } = brought(
      (f) => f.do({ type: 'cardsGrouped', view: ROOT, objects: ['Shop', 'Bank'], name: 'Front' }, { type: 'objectTagged', object: 'Mail', group: 'Team', tag: 'Red' }),
      (g) => g.do({ type: 'cardsGrouped', view: ROOT, objects: ['Shop'], name: 'Back' }, { type: 'objectTagged', object: 'Mail', group: 'Team', tag: 'Blue' }),
    )
    expect(overwritten.filter((o) => o.field !== 'place')).toMatchObject([{ entry: 'g1', thing: { kind: 'object', id: 'Shop', view: { id: ROOT } }, field: 'frame', first: 'g1', second: 'g2' }, { entry: 'g2', thing: { id: 'Mail' }, field: 'tag', first: 't1', second: 't2' }])
  })

  it('is what both changed to the same: nothing is lost', () => {
    expect(brought((f) => f.do(rename('Shop', 'Store')), (g) => g.do(rename('Shop', 'Store'))).overwritten).toEqual([])
  })

  it('is told once, with what it came to, where the second went on changing it', () => {
    const { overwritten } = brought((f) => f.do(rename('Shop', 'Store')), (g) => g.do(rename('Shop', 'Kiosk'), rename('Shop', 'Stand')))
    expect(overwritten).toMatchObject([{ entry: 'g2', first: 'Store', second: 'Stand' }])
  })

  it('is told no more, where the second took it back', () => {
    const { overwritten, names } = brought((f) => f.do(rename('Shop', 'Store')), (g) => g.do(rename('Shop', 'Kiosk')).undo())
    expect(names[0]).toBe('Store')
    expect(overwritten).toEqual([])
  })

  it('is what both deleted', () => {
    const { names } = brought((f) => f.do(remove('Shop')), (g) => g.do(remove('Shop')))
    expect(names).toEqual(['Bank', 'Mail'])
  })

  it('is the first box inside another, on both sides: the diagram there is one', () => {
    const { ws } = brought((f) => f.do(add('Door', 'inside-Shop')), (g) => g.do(add('Till', 'inside-Shop')))
    expect(ws.model.objects.filter((o) => o.parent === 'Shop').map((o) => o.name)).toEqual(['Door', 'Till'])
    expect(ws.views.filter((v) => v.scope === 'Shop')).toHaveLength(1)
  })

  it('is what else the form of a box says of the same box, where nobody wrote the other field', () => {
    const { ws } = brought((f) => f.do(move('Shop', 900)), (g) => g.do(edit('Shop', 'Shop', { description: 'Sells', technology: '' })))
    expect(ws.model.objects[0]).toMatchObject({ name: 'Shop', description: 'Sells' })
  })

  it('is a step of a flow both added', () => {
    const start: Work = (s) => s.do(...START, { type: 'flowAdded', view: ROOT, name: 'Pay' }, { type: 'flowStepAdded', view: 'view-1', connection: 'c1', text: 'One' })
    const step = (text: string): WorkspaceEvent => ({ type: 'flowStepAdded', view: 'view-1', connection: 'c1', text })
    const { ws } = brought((f) => f.do(step('Two')), (g) => g.do(step('Three'), { type: 'flowStepEdited', view: 'view-1', step: 's2', text: 'Third' }), start)
    expect(ws.views.at(-1)!.flow!.steps.map((s) => s.text)).toEqual(['One', 'Two', 'Third'])
  })
})

describe('what does not fit', () => {
  it('is a form that writes the old value over what the first changed', () => {
    expect(left((f) => f.do(rename('Shop', 'Store')), (g) => g.do(edit('Shop', 'Shop', { description: 'Sells' })))).toEqual({
      reason: 'writesBack', entry: 'g1', change: 'objectEdited', thing: { kind: 'object', id: 'Shop', name: 'Store' }, field: 'name', first: 'Store', second: 'Shop',
    })
  })

  it('is a change of what the first deleted', () => {
    expect(left((f) => f.do(remove('Shop')), (g) => g.do(rename('Shop', 'Store')))).toMatchObject({ reason: 'deleted', entry: 'g1', change: 'objectRenamed', thing: { kind: 'object', id: 'Shop', name: 'Store' } })
    expect(left((f) => f.do(remove('Shop')), (g) => g.do(connect('Mail', 'Shop')))).toMatchObject({ reason: 'deleted', entry: 'g1' })
  })

  it('is a change of what the first deleted, where another thing has its id now', () => {
    expect(left((f) => f.do(remove('Shop'), add('Shop')), (g) => g.do(rename('Shop', 'Store')))).toMatchObject({ reason: 'deleted', entry: 'g1' })
  })

  it("is a deletion that takes the first's work along", () => {
    expect(left((f) => f.do(connect('Mail', 'Shop', 'Sends')), (g) => g.do(remove('Shop')))).toMatchObject({ reason: 'takesAlong', entry: 'g1', change: 'objectsRemoved', thing: { kind: 'connection', from: 'Mail', to: 'Shop', name: 'Sends' } })
    expect(left((f) => f.do(rename('Shop', 'Store')), (g) => g.do(remove('Shop')))).toMatchObject({ reason: 'takesAlong', entry: 'g1', thing: { kind: 'object', id: 'Shop', name: 'Store' } })
  })

  it("is a deletion of what the second wrote over the first's work before", () => {
    expect(left((f) => f.do(rename('Shop', 'Store')), (g) => g.do(rename('Shop', 'Kiosk'), remove('Shop')))).toMatchObject({ reason: 'takesAlong', entry: 'g2' })
  })

  it("is a whole workspace loaded over the first's work, on either side", () => {
    const kept = new Side('k').do(add('Kiosk')).ws
    const checkpoint: WorkspaceEvent = { type: 'checkpointLoaded', tutorial: 'c4', module: 1, workspace: kept }
    expect(left((f) => f.do(add('Store')), (g) => g.do(checkpoint))).toMatchObject({ reason: 'takesAlong', entry: 'g1', change: 'checkpointLoaded', thing: { kind: 'object', name: 'Store' } })
    expect(left((f) => f.do(checkpoint), (g) => g.do(rename('Shop', 'Store')))).toMatchObject({ reason: 'deleted' })
    // An example and a workspace of before are brought into an empty one alone: with the first's work in it, they would not come at all.
    for (const event of [{ type: 'exampleLoaded' }, { type: 'workspaceBrought', workspace: kept }] as WorkspaceEvent[]) {
      expect(left((f) => f.do(add('Store')), (g) => g.do(event), (s) => s.do(add('Shop'), remove('Shop')))).toMatchObject({ reason: 'otherEffect', entry: 'g1', change: event.type })
    }
  })

  it('is the same entry with something else in it', () => {
    const { first, second } = sides((f) => f.do(add('Store')), (g) => g.do(add('Queue')))
    const forged = [...first.entries, { ...(second.entries.at(-1) as LogEntry & { type: 'change' }), event: add('Ledger') }]
    expect(bringTogether(forged, second.entries)).toMatchObject({ fits: false, misfit: { reason: 'otherContent', entry: 'g1' } })
  })

  it('is an entry this version cannot read, on either side or in what both have', () => {
    const odd = { id: 'odd', type: 'change', at: AT, event: { type: 'fromLater', object: 'Shop' } } as unknown as LogEntry
    const { first, second } = sides((f) => f.do(add('Store')), (g) => g.do(add('Queue')))
    expect(bringTogether(first.entries, [...second.entries, odd])).toMatchObject({ fits: false, misfit: { reason: 'unreadable', entry: 'odd' } })
    expect(bringTogether([...first.entries, odd], second.entries)).toMatchObject({ fits: false, misfit: { reason: 'unreadable', entry: 'odd' } })
    expect(bringTogether([odd, ...first.entries], [odd, ...second.entries])).toMatchObject({ fits: false, misfit: { reason: 'unreadable', entry: 'odd' } })
    const nested = { ...odd, event: { type: 'changesApplied', label: 'Two', events: [add('Kiosk'), odd] } } as unknown as LogEntry
    expect(bringTogether(first.entries, [...second.entries, nested])).toMatchObject({ fits: false, misfit: { reason: 'unreadable' } })
    // Of a kind it knows, but not to be applied: a log that is played passes over it, here it is said.
    const broken = { ...odd, event: { type: 'objectsMoved', view: ROOT, moves: null } } as unknown as LogEntry
    expect(bringTogether(first.entries, [...second.entries, broken])).toMatchObject({ fits: false, misfit: { reason: 'unreadable', entry: 'odd', change: 'objectsMoved' } })
    const kind = { id: 'later', type: 'fromLater' } as unknown as LogEntry
    expect(bringTogether(first.entries, [...second.entries, kind])).toMatchObject({ fits: false, misfit: { reason: 'unreadable', entry: 'later' } })
  })
})

describe('what is left out', () => {
  const ids = (entries: readonly LogEntry[]) => entries.map((e) => e.id)
  /** The second renames what the first deleted, says more of it, and does something of its own. */
  const both = () => sides((f) => f.do(remove('Shop')), (g) => g.do(rename('Shop', 'Store'), add('Queue'), connect('Shop', 'Queue'), rename('Bank', 'Safe')))

  it('is what does not fit, and what needs it; all else comes in', () => {
    const { first, second } = both()
    const answer = bringTogether(first.entries, second.entries) as Together
    expect(ids(answer.entries)).toEqual(['s1', 's2', 's3', 's4', 'f1', 'left g1', 'g2', 'left g3', 'g4'])
    expect(answer.leftOut).toMatchObject([{ entry: 'g1', reason: 'deleted', change: 'objectRenamed' }, { entry: 'g3', reason: 'deleted', change: 'connected' }])
    expect(answer.write).toEqual({ first: true, second: true })
    expect(replay(answer.entries).states.at(-1)!.model.objects.map((o) => o.name)).toEqual(['Safe', 'Mail', 'Queue'])
  })

  it('says which entry it needs, where that was left out too', () => {
    // The first deleted the box the second puts another in, and that one is renamed.
    const { leftOut } = brought((f) => f.do(remove('Shop')), (g) => g.do(add('Till', 'inside-Shop'), rename('Till', 'Desk')))
    expect(leftOut).toMatchObject([{ entry: 'g1' }, { entry: 'g2', reason: 'deleted', needs: 'g1' }])
    expect(leftOut[0]).not.toHaveProperty('needs')
  })

  it('is nobody\'s loss, where the second had undone it itself', () => {
    const { leftOut } = brought((f) => f.do(remove('Shop')), (g) => g.do(rename('Shop', 'Store')).undo().do(add('Queue')))
    expect(leftOut).toMatchObject([{ entry: 'g1', noEffect: true }])
    expect(left((f) => f.do(remove('Shop')), (g) => g.do(rename('Shop', 'Store')))).not.toHaveProperty('noEffect')
  })

  it('does not come back: not from the side that made it, nor after the first took back what was in its way', () => {
    const { first, second } = both()
    const file = (bringTogether(first.entries, second.entries) as Together).entries
    // The second has not taken the file yet, and works on.
    second.do(rename('Mail', 'Post'))
    const again = bringTogether(file, second.entries) as Together
    expect(ids(again.entries)).toEqual([...ids(file), 'g5'])
    expect(again.leftOut).toEqual([])
    // The deletion is undone: the box is there again, and the change would fit now.
    const undone = [...file, { id: 'u', type: 'wentTo', position: 4 } as LogEntry]
    const late = bringTogether(undone, second.entries) as Together
    expect(ids(late.entries)).toEqual([...ids(undone), 'g5'])
    expect(late.write).toEqual({ first: true, second: true })
  })

  it('does not come back from a third that had it in its log, whose own work stays', () => {
    const { first, second } = both()
    const third = new Side('h', second.entries).do(rename('Mail', 'Post'), rename('Shop', 'Kiosk'))
    const file = (bringTogether(first.entries, second.entries) as Together).entries
    const answer = bringTogether(file, third.entries) as Together
    expect(ids(answer.entries)).toEqual([...ids(file), 'h1', 'left h2'])
    // What was told before is not told again.
    expect(answer.leftOut).toMatchObject([{ entry: 'h2', reason: 'deleted' }])
  })

  it('does not come back where the other log alone went on, and is written away there', () => {
    const { first, second } = both()
    const file = (bringTogether(first.entries, second.entries) as Together).entries
    const old = [...file, { ...second.entries.find((e) => e.id === 'g1')! }]
    expect(bringTogether(file, old)).toMatchObject({ fits: true, entries: file, write: { first: false, second: true }, leftOut: [] })
  })

  it('is written the same by whoever writes it, and once', () => {
    const { first, second } = both()
    const one = (bringTogether(first.entries, second.entries) as Together).entries
    const [a, b] = [[...one, { id: 'a', type: 'wentTo', position: 0 }], [...one, { id: 'b', type: 'wentTo', position: 0 }]] as LogEntry[][]
    expect(ids((bringTogether(a!, b!) as Together).entries).filter((id) => id?.startsWith('left'))).toEqual(['left g1', 'left g3'])
    expect(bringTogether(one, structuredClone(one))).toMatchObject({ same: true, leftOut: [] })
    // One that says two things is no mark of the same.
    const forged = [...one, { id: 'c', type: 'wentTo', position: 0 }].map((e) => (e.id === 'left g1' ? { ...e, entry: 'g2' } : e)) as LogEntry[]
    expect(bringTogether([...one.slice(0, -1), { id: 'd', type: 'wentTo', position: 0 }], forged)).toMatchObject({ fits: false, misfit: { reason: 'otherContent' } })
    // Nor is one that names nothing.
    expect(bringTogether(first.entries, [...second.entries, { id: 'x', type: 'leftOut' } as unknown as LogEntry])).toMatchObject({ fits: false, misfit: { reason: 'unreadable', entry: 'x' } })
  })

  it('is no reason for two workspaces, but an entry without an id cannot be named', () => {
    const { first, second } = both()
    const nameless = second.entries.map((entry) => (entry.id === 'g1' ? (({ id: _, ...rest }) => rest)(entry as { id: string }) : entry)) as LogEntry[]
    expect(bringTogether(first.entries, nameless)).toMatchObject({ fits: false, misfit: { reason: 'deleted' } })
  })
})

describe('ids both made', () => {
  it('are told apart: what the second did to its own goes to its own', () => {
    const { ws, entries } = brought(
      (f) => f.do(add('Store'), connect('Shop', 'Mail', 'Sends')),
      (g) => g.do(add('Store'), connect('Store', 'Bank'), { type: 'connectionLabelled', connection: 'c2', label: 'Asks' }, rename('Store', 'Kiosk')),
    )
    expect(ws.model.objects.map((o) => [o.id, o.name])).toEqual([['Shop', 'Shop'], ['Bank', 'Bank'], ['Mail', 'Mail'], ['Store', 'Store'], ['Store2', 'Kiosk']])
    expect(ws.model.connections.map((c) => [c.from, c.to, c.label])).toEqual([['Shop', 'Bank', undefined], ['Shop', 'Mail', 'Sends'], ['Store2', 'Bank', 'Asks']])
    expect((entries.at(-1) as LogEntry & { type: 'change' }).event).toEqual(rename('Store2', 'Kiosk'))
  })

  it('are told apart where the diagrams inside them are named by them', () => {
    const { ws } = brought((f) => f.do(add('Store')), (g) => g.do(add('Store'), add('Shelf', 'inside-Store')))
    expect(ws.model.objects.at(-1)).toMatchObject({ name: 'Shelf', parent: 'Store2' })
  })

  it('are told apart for decisions, tags, frames and messages', () => {
    const tag = (object: string, group: string, name: string): WorkspaceEvent => ({ type: 'objectTagged', object, group, tag: name })
    const { ws } = brought(
      (f) => f.do({ type: 'decisionAdded', title: 'Use Go', date: '2026-01-01' }, tag('Shop', 'Team', 'Red'), { type: 'cardsGrouped', view: ROOT, objects: ['Shop'], name: 'Front' }),
      (g) =>
        g.do(
          { type: 'decisionAdded', title: 'Use Rust', date: '2026-01-01' }, { type: 'decisionEdited', number: 1, title: 'Use Rust now' }, { type: 'hintIgnored', hint: 'c4.x:object:Mail' },
          tag('Bank', 'State', 'Old'), { type: 'tagRenamed', tag: 't1', name: 'Older' },
          { type: 'cardsGrouped', view: ROOT, objects: ['Bank'], name: 'Back' }, { type: 'groupRemoved', view: ROOT, group: 'g1' },
        ),
    )
    expect(ws.decisions!.map((d) => [d.number, d.title])).toEqual([[1, 'Use Go'], [2, 'Use Rust now']])
    expect(ws.tags!.map((g) => [g.name, g.tags.map((t) => t.name)])).toEqual([['Team', ['Red']], ['State', ['Older']]])
    expect(ws.views[0]!.groups!.map((g) => g.name)).toEqual(['Front'])
  })

  it('are told apart within a change that makes several, each naming what the one before made', () => {
    const both: WorkspaceEvent = { type: 'changesApplied', label: 'Added a store', events: [add('Store'), { type: 'changesApplied', label: 'Said more', events: [connect('Store', 'Bank'), { type: 'connectionLabelled', connection: 'c2', label: 'Asks' }] }, add('Shelf', 'inside-Store')] }
    const { ws, entries } = brought((f) => f.do(add('Store'), connect('Shop', 'Mail', 'Sends')), (g) => g.do(both, rename('Store', 'Kiosk')))
    expect(ws.model.connections.map((c) => [c.from, c.to, c.label])).toEqual([['Shop', 'Bank', undefined], ['Shop', 'Mail', 'Sends'], ['Store2', 'Bank', 'Asks']])
    expect(ws.model.objects.map((o) => [o.name, o.parent])).toEqual([['Shop', undefined], ['Bank', undefined], ['Mail', undefined], ['Store', undefined], ['Kiosk', undefined], ['Shelf', 'Store2']])
    expect(entries.at(-2)).toMatchObject({ event: { events: [add('Store'), { events: [connect('Store2', 'Bank'), { connection: 'c3' }] }, add('Shelf', 'inside-Store2')] } })
  })

  it('are carried on from an entry the first has already, renamed, while the second went on', () => {
    const { first, second } = sides((f) => f.do(add('Store')), (g) => g.do(add('Store')))
    // The second's sync ran: the file holds its box as Store2, its own log says Store still.
    const file = (bringTogether(first.entries, second.entries) as Together).entries
    second.do(connect('Store', 'Bank'))
    const once = bringTogether(file, second.entries) as Together
    expect(once.entries.at(-1)).toMatchObject({ event: { from: 'Store2' } })
    second.do(rename('Store', 'Kiosk'))
    const twice = bringTogether(once.entries, second.entries) as Together
    expect(twice.entries.at(-1)).toMatchObject({ event: { object: 'Store2', name: 'Kiosk' } })
    expect(twice).toMatchObject({ fits: true, write: { first: true, second: true } })
  })
})

describe('a place that is taken by now', () => {
  const put = (name: string, x: number, y = 0): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT, kind: 'box', name, at: { x, y } })
  const shown = { id: ROOT }
  const FAR: Work = (s) => s.do(put('Shop', 0), put('Bank', 0, 1000))
  /** The cards of the Overview, none of which may be closer to another than the gap between two. */
  const placesOf = (ws: ReturnType<typeof emptyWorkspace>) => {
    const view = ws.views[0]!
    const cards = Object.entries(view.positions).map(([id, at]) => ({ id, ...at, ...(view.sizes?.[id] ?? CARD) }))
    for (const a of cards) for (const b of cards) if (a.id < b.id) expect(a.x >= b.x + b.width + 20 || b.x >= a.x + a.width + 20 || a.y >= b.y + b.height + 20 || b.y >= a.y + a.height + 20, `${a.id} and ${b.id}`).toBe(true)
    return view.positions
  }

  it('is one nearby for the card that comes second, and that is told', () => {
    const { ws, landed, overwritten, entries } = brought((f) => f.do(put('Store', 2000)), (g) => g.do(move('Shop', 2000)), FAR)
    const { Shop, Store } = placesOf(ws)
    expect(Store).toEqual({ x: 2000, y: 0 })
    expect(Math.hypot(Shop!.x - 2000, Shop!.y)).toBeLessThanOrEqual(160)
    expect(landed).toEqual([{ entry: 'g1', thing: { kind: 'object', id: 'Shop', name: 'Shop', view: shown }, wanted: { x: 2000, y: 0 }, place: Shop }])
    expect(overwritten).toEqual([])
    // The log says where it went: whoever plays it needs no rule for it.
    expect(entries.at(-1)).toMatchObject({ id: 'g1', event: { moves: [{ object: 'Shop', to: Shop }] } })
  })

  it('is told where both moved one card too, with the place it came to', () => {
    const { ws, landed, overwritten } = brought((f) => f.do(move('Shop', 900), move('Bank', 2000)), (g) => g.do(move('Shop', 2000)), FAR)
    const { Shop } = placesOf(ws)
    expect(landed).toMatchObject([{ entry: 'g1', wanted: { x: 2000, y: 0 }, place: Shop }])
    expect(overwritten).toMatchObject([{ entry: 'g1', field: 'place', first: { x: 900, y: 0 }, second: Shop }])
  })

  it('is one nearby for each card of an arrangement that needs one, the others where they were put', () => {
    const cards = ['Shop', 'Bank'].map((object, i) => ({ object, to: { x: 2000 + i * 400, y: 0 }, size: { width: 220, height: 120 } }))
    const { ws, landed } = brought((f) => f.do(put('Store', 2000)), (g) => g.do({ type: 'viewArranged', view: ROOT, cards }), FAR)
    expect(placesOf(ws)).toMatchObject({ Store: { x: 2000, y: 0 }, Bank: { x: 2400, y: 0 } })
    expect(landed).toMatchObject([{ entry: 'g1', thing: { id: 'Shop' }, wanted: { x: 2000, y: 0 } }])
  })

  it('is one with room for a card made larger, in its form too', () => {
    const size = { width: 600, height: 120 }
    for (const event of [{ type: 'cardResized', view: ROOT, object: 'Shop', size }, { ...edit('Shop', 'Shop', { description: 'Sells' }), card: { view: ROOT, size } }] as WorkspaceEvent[]) {
      const { ws, landed } = brought((f) => f.do(put('Store', 300)), (g) => g.do(event), FAR)
      expect(ws.views[0]!.sizes!.Shop).toEqual(size)
      expect(landed).toMatchObject([{ entry: 'g1', thing: { id: 'Shop' }, wanted: { x: 0, y: 0 }, place: placesOf(ws).Shop }])
    }
  })

  it('is found within a change that makes several', () => {
    const both: WorkspaceEvent = { type: 'changesApplied', label: 'Two', events: [put('Queue', 3000), move('Shop', 2000)] }
    const { ws, landed } = brought((f) => f.do(put('Store', 2000)), (g) => g.do(both), FAR)
    expect(landed).toMatchObject([{ entry: 'g1', thing: { id: 'Shop' }, wanted: { x: 2000, y: 0 }, place: placesOf(ws).Shop }])
  })

  it('is told no more, where the card went on, was taken off or the move was undone', () => {
    for (const after of [(g: Side) => g.do(move('Shop', 4000)), (g: Side) => g.do(remove('Shop')), (g: Side) => g.undo()]) {
      expect(brought((f) => f.do(put('Store', 2000)), (g) => after(g.do(move('Shop', 2000))), FAR).landed).toEqual([])
    }
  })

  it('stays the one it is, as each goes on with its own log', () => {
    const { first, second } = sides((f) => f.do(put('Store', 2000)), (g) => g.do(move('Shop', 2000)), FAR)
    const file = (bringTogether(first.entries, second.entries) as Together).entries
    second.do(rename('Shop', 'Kiosk'))
    const again = bringTogether(file, second.entries) as Together
    expect(again).toMatchObject({ fits: true, write: { first: true } })
    expect(again.entries.slice(0, -1)).toEqual(file)
    // And where the one that had the card first goes first.
    const server = bringTogether(second.entries, again.entries) as Together
    expect(server).toMatchObject({ fits: true, write: { first: true, second: false } })
    expect(bringTogether(server.entries, again.entries)).toMatchObject({ fits: true, write: { first: false, second: false } })
  })

  it('is none for a card the first took off the diagram: moving it does not fit', () => {
    const off: Work = (f) => f.do({ type: 'cardsRemoved', view: 'view-1', objects: ['Shop'] })
    const moved: Work = (g) => g.do({ type: 'objectsMoved', view: 'view-1', moves: [{ object: 'Shop', to: { x: 2000, y: 0 } }] })
    const twice: Work = (s) => FAR(s) && s.do({ type: 'viewAdded', view: ROOT, name: 'Plan', copy: true })
    expect(left(off, moved, twice)).toMatchObject({ reason: 'otherEffect', entry: 'g1', thing: { id: 'Shop' } })
  })

  it('does not fit where there is no room anywhere near', () => {
    const wide: Work = (f) => f.do(put('Store', 20000), { type: 'cardResized', view: ROOT, object: 'Store', size: { width: 9000, height: 9000 } })
    expect(left(wide, (g) => g.do(move('Shop', 24000, 4000)), FAR)).toMatchObject({ reason: 'otherEffect', entry: 'g1', field: 'place', second: { x: 24000, y: 4000 } })
  })
})

describe('undo, redo and restore', () => {
  it('stay within what the second did, their places counted anew', () => {
    const { names, entries } = brought((f) => f.do(add('Store'), add('Cart')), (g) => g.do(add('Queue'), add('Ledger')).undo(2).redo())
    expect(names).toEqual(['Shop', 'Bank', 'Mail', 'Store', 'Cart', 'Queue'])
    expect(entries.slice(-2)).toEqual([{ id: 'g3', type: 'wentTo', position: 6 }, { id: 'g4', type: 'wentTo', position: 7 }])
  })

  it('do not reach back into what both had', () => {
    expect(left((f) => f.do(add('Store')), (g) => g.undo())).toEqual({ reason: 'undoesShared', entry: 'g1' })
    expect(left((f) => f.do(add('Store')), (g) => g.do(add('Queue')).undo(2).do(add('Cart')))).toMatchObject({ reason: 'undoesShared', entry: 'g2' })
    expect(left((f) => f.do(add('Store')), (g) => g.undo().restore())).toMatchObject({ reason: 'undoesShared' })
  })

  it('may go there and back, with nothing changed between', () => {
    const { names } = brought((f) => f.do(add('Store')), (g) => g.do(add('Queue')).undo(3).redo(3).do(add('Cart')))
    expect(names).toEqual(['Shop', 'Bank', 'Mail', 'Store', 'Queue', 'Cart'])
  })

  it("leave what the first undid undone, and say that it cannot be done again after the second's change", () => {
    const { names, redoGone } = brought((f) => f.do(add('Store'), add('Cart')).undo(), (g) => g.do(add('Queue')))
    expect(names).toEqual(['Shop', 'Bank', 'Mail', 'Store', 'Queue'])
    expect(redoGone).toEqual(['f2'])
  })

  it('restore a version of its own', () => {
    const { names, entries } = brought((f) => f.do(add('Store')), (g) => g.do(add('Queue'), add('Ledger')).undo().restore().do(add('Cart')))
    expect(names).toEqual(['Shop', 'Bank', 'Mail', 'Store', 'Queue', 'Cart'])
    expect(entries.at(-2)).toEqual({ id: 'g4', type: 'restored', position: 6 })
  })
})

describe('comments', () => {
  it('fit, a thread and an answer to one', () => {
    const { first, second } = sides((f) => f.do(rename('Shop', 'Store')).say({ type: 'replied', thread: 't', comment: 'x', author: 'Ann', text: 'So.' }), (g) => g.say({ type: 'replied', thread: 't', comment: 'y', author: 'Bob', text: 'No.' }).say(said('u', 'Bank')), (s) => s.do(...START).say(said('t', 'Shop')))
    const answer = bringTogether(first.entries, second.entries) as Together
    expect(replay(answer.entries).comments.map((t) => t.comments.map((c) => c.text))).toEqual([['Why?', 'So.', 'No.'], ['Why?']])
  })

  it('go to the card that has another id now', () => {
    const { first, second } = sides((f) => f.do(add('Store')), (g) => g.do(add('Store')).say(said('u', 'Store')))
    expect(replay((bringTogether(first.entries, second.entries) as Together).entries).comments[0]!.card!.object).toBe('Store2')
  })

  it('fit where both resolved or deleted the same', () => {
    const start: Work = (s) => s.do(...START).say(said('t')).say(said('u'))
    const done: Work = (side) => side.say({ type: 'resolved', thread: 't', author: 'Ann' }).say({ type: 'deleted', thread: 'u' })
    expect(brought(done, done, start).entries).toHaveLength(10)
  })

  it('do not fit where the card or the thread is gone', () => {
    const start: Work = (s) => s.do(...START).say(said('t', 'Shop'))
    expect(left((f) => f.do(remove('Shop')), (g) => g.say(said('u', 'Shop')))).toMatchObject({ reason: 'deleted', entry: 'g1' })
    expect(left((f) => f.do(remove('Shop'), add('Shop')), (g) => g.say(said('u', 'Shop')))).toMatchObject({ reason: 'deleted', entry: 'g1' })
    expect(left((f) => f.say({ type: 'deleted', thread: 't' }), (g) => g.say({ type: 'replied', thread: 't', comment: 'y', author: 'Bob', text: 'No.' }), start)).toMatchObject({ reason: 'deleted', thing: { kind: 'thread', id: 't' } })
    expect(left((f) => f.say({ type: 'replied', thread: 't', comment: 'y', author: 'Ann', text: 'No.' }), (g) => g.say({ type: 'deleted', thread: 't' }), start)).toMatchObject({ reason: 'takesAlong', entry: 'g1', thing: { kind: 'thread', id: 't' } })
  })
})

describe('starting over', () => {
  const shared = new Side('s').do(...START)
  const over = (more: Work = nothing) => {
    const side = new Side('o', shared.entries).startOver()
    more(side)
    return side.entries
  }
  const went = new Side('g', shared.entries).do(add('Queue')).entries

  it('is taken, where the other is as it was synced last', () => {
    const fresh = over((o) => o.do(add('Kiosk')))
    expect(bringTogether(fresh, shared.entries, shared.entries)).toEqual({ fits: true, entries: fresh, write: { first: false, second: true }, startedOver: 'first', leftOut: [], overwritten: [], landed: [], redoGone: [] })
    expect(bringTogether(shared.entries, fresh, shared.entries)).toMatchObject({ fits: true, entries: fresh, write: { first: true, second: false }, startedOver: 'second' })
  })

  it('is two workspaces, where the other changed since, or nobody says what was synced', () => {
    expect(bringTogether(over(), went, shared.entries)).toMatchObject({ fits: false, misfit: { reason: 'startedOver' } })
    expect(bringTogether(went, over(), shared.entries)).toMatchObject({ fits: false, misfit: { reason: 'startedOver' } })
    expect(bringTogether(shared.entries, over())).toMatchObject({ fits: false, misfit: { reason: 'startedOver' } })
  })

  it('does not take away what somebody changed in an entry since, under the same id', () => {
    const rewritten = structuredClone([...shared.entries])
    const last = rewritten.filter((entry) => entry.type === 'change').at(-1)!
    last.event = add('Rewritten')
    expect(bringTogether(over(), rewritten, shared.entries)).toMatchObject({ fits: false, misfit: { reason: 'startedOver' } })
    expect(bringTogether(rewritten, over(), shared.entries)).toMatchObject({ fits: false, misfit: { reason: 'startedOver' } })
  })

  it('is seen where the workspace had been started over before', () => {
    const synced = over((o) => o.do(add('Kiosk')))
    expect(bringTogether([{ type: 'cleared' }], synced, synced)).toMatchObject({ fits: true, entries: [{ type: 'cleared' }], startedOver: 'first' })
    // Without what was synced last the old log looks like one that went on.
    expect(bringTogether([{ type: 'cleared' }], synced)).toMatchObject({ fits: true, entries: synced })
  })

  it('is nothing special for two that went on from there', () => {
    const synced = over((o) => o.do(add('Kiosk')))
    const [one, other] = [new Side('a', synced).do(add('Cart')), new Side('b', synced).do(add('Mail'))]
    expect(bringTogether(one.entries, other.entries, synced)).toMatchObject({ fits: true, write: { first: true, second: true } })
  })
})

describe('more changes than a log keeps', () => {
  const long = (side: Side, times: number) => side.do(...Array.from({ length: times }, (_, i) => rename('Mail', `Mail ${side.name} ${i}`)))
  const start: Work = (s) => long(s.do(...START), MAX_LOG - 6)

  it('counts the places of undo in what is left', () => {
    const { names, entries } = brought((f) => f.do(add('Store'), add('Cart'), add('Till')), (g) => g.do(add('Queue'), add('Ledger')).undo(), start)
    expect(names.slice(3)).toEqual(['Store', 'Cart', 'Till', 'Queue'])
    expect(entries.at(-1)).toMatchObject({ type: 'wentTo', position: MAX_LOG - 1 })
  })

  it('does not fit where an undo leads out of what is left', () => {
    const misfit = left((f) => long(f.do(add('Store')), 10), (g) => long(g.do(add('Queue')), MAX_LOG - 4).undo(MAX_LOG), (s) => s.do(...START))
    expect(misfit).toMatchObject({ reason: 'undoesShared' })
  })
})

describe('Steps taken back out of the log of both', () => {
  const step = (id: string): LogEntry => ({ id, type: 'wentTo', position: 0 })

  it('are the one named and all after it', () => {
    const log = ['a', 'b', 'c'].map(step)
    expect(cutFrom(log, 'b').map((entry) => entry.id)).toEqual(['b', 'c'])
    expect(log.map((entry) => entry.id)).toEqual(['a'])
  })

  // No two logs are known that come to this: it is here so that the model does as the core.
  it('are none where the one named is not there', () => {
    const log = ['a', 'b'].map(step)
    expect(cutFrom(log, 'z')).toEqual([])
    expect(log).toHaveLength(2)
  })
})
