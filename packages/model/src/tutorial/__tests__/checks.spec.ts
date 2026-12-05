import { describe, it, expect } from 'vitest'
import { C4_RULES } from '../../diagram/c4Hints'
import { applyEvent } from '../../diagram/events'
import type { WorkspaceEvent } from '../../diagram/events'
import { MAX_LOG, goTo, record, startHistory, undo } from '../../diagram/history'
import { replay } from '../../diagram/log'
import type { LogEntry } from '../../diagram/log'
import { ROOT_VIEW_ID, emptyWorkspace } from '../../diagram/workspace'
import {
  actionCheck,
  actionsSince,
  described,
  everyOf,
  flatEvents,
  hasObject,
  labelled,
  markStep,
  stillDone,
  noHint,
  ruleHints,
  runChecks,
  stateCheck,
} from '../checks'
import type { Nav } from '../types'

const AT = '2026-01-01T09:00:00.000Z'
const apply = (events: WorkspaceEvent[], ws = emptyWorkspace()) => events.reduce(applyEvent, ws)
const nav: Nav = { view: ROOT_VIEW_ID }

const rider: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' }
const platform: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' }
const usesLine: WorkspaceEvent = { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RidePlatform', label: 'uses' }
const describeRider: WorkspaceEvent = { type: 'objectEdited', object: 'Rider', name: 'Rider', details: { description: 'Rents a bike for a ride.' } }
const sequence: WorkspaceEvent = { type: 'flowStyleSet', view: 'flow', style: 'sequence' }
const box = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name })

describe('state checks', () => {
  it('pass on what the step asks for, and say in words why they do not', () => {
    const check = hasObject('platform', 'Add the software system Ride Platform', { kind: 'softwareSystem', name: 'Ride Platform', parent: 'top' })
    expect(check.kind).toBe('state')
    expect(check.test(emptyWorkspace(), nav, [])).toMatch(/no software system .*Ride Platform/i)
    expect(check.test(apply([platform]), nav, [])).toBeUndefined()
    // A box of another kind with that name is no software system.
    expect(check.test(apply([{ ...platform, kind: 'container' }]), nav, [])).toMatch(/Ride Platform/)
  })

  it('see where the learner is and the key, which the app gives them', () => {
    const inside = stateCheck('inside', 'Open Ride Platform', (_ws, at) => (at.view === 'inside-RidePlatform' ? undefined : 'Ride Platform is not open yet'))
    expect(inside.test(apply([platform]), nav, [])).toBe('Ride Platform is not open yet')
    expect(inside.test(apply([platform]), { view: 'inside-RidePlatform' }, [])).toBeUndefined()
    const meant = stateCheck('meant', 'Say what blue means in the key', (ws, _at, key) => {
      const blue = key.find((entry) => entry.id === 'fill:blue')
      if (!blue) return 'Nothing on this view is blue'
      return ws.key?.meanings[blue.id] ? undefined : `The key does not say what "${blue.words}" means`
    })
    const blueKey = [{ id: 'fill:blue', words: 'Blue' }]
    expect(meant.test(apply([platform]), nav, [])).toBe('Nothing on this view is blue')
    expect(meant.test(apply([platform]), nav, blueKey)).toBe('The key does not say what "Blue" means')
    const said = applyEvent(apply([platform]), { type: 'keyMeaningSet', entry: 'fill:blue', label: 'Blue', meaning: 'New this year' })
    expect(meant.test(said, nav, blueKey)).toBeUndefined()
  })

  it('check plain boxes too, which the C4 rules do not see', () => {
    const plain = apply([box('Rider'), box('Ride Platform'), { ...usesLine }])
    expect(ruleHints(plain, C4_RULES)).toEqual([])
    const why = described('rider-described', 'Describe the Rider', { name: 'Rider' })
    expect(why.test(plain, nav, [])).toMatch(/Rider has no description/)
    expect(why.test(apply([describeRider], plain), nav, [])).toBeUndefined()
    const says = labelled('line-says', 'Say what the Rider does with it', { from: { name: 'Rider' }, to: { name: 'Ride Platform' } })
    expect(says.test(plain, nav, [])).toMatch(/"uses" tells nothing/)
    expect(says.test(apply([box('Rider'), box('Ride Platform')]), nav, [])).toMatch(/no line from Rider to Ride Platform/i)
    const blank = apply([box('Rider'), box('Ride Platform'), { ...usesLine, label: undefined }])
    expect(says.test(blank, nav, [])).toMatch(/says nothing/)
    const good = apply([{ type: 'connectionLabelled', connection: 'c1', label: 'Books rides with' }], plain)
    expect(says.test(good, nav, [])).toBeUndefined()
  })
})

describe('checks by the C4 rules', () => {
  const seeded = apply([rider, platform, usesLine])

  it('call the rules themselves, so a hint switched off or ignored passes no check', () => {
    const check = noHint('rider-described', 'Describe the Rider', C4_RULES, 'c4.description', { name: 'Rider' })
    expect(check.test(seeded, nav, [])).toMatch(/Person 'Rider' has no description/)
    const off = applyEvent(seeded, { type: 'hintsSwitched', ruleSet: 'c4', on: false })
    expect(check.test(off, nav, [])).toMatch(/has no description/)
    const ignored = applyEvent(seeded, { type: 'hintIgnored', hint: 'c4.description:object:Rider' })
    expect(check.test(ignored, nav, [])).toMatch(/has no description/)
    expect(check.test(apply([describeRider], seeded), nav, [])).toBeUndefined()
  })

  it('look at the boxes they are about only, and at any rule of a list', () => {
    // Ride Platform has no description either, which this check is not about.
    const check = noHint('rider-described', 'Describe the Rider', C4_RULES, ['c4.description'], { name: 'Rider' })
    expect(check.test(apply([describeRider], seeded), nav, [])).toBeUndefined()
    const all = noHint('all-described', 'Describe every box', C4_RULES, ['c4.description', 'c4.relationship-label'])
    expect(all.test(apply([describeRider], seeded), nav, [])).toMatch(/Ride Platform/)
    expect(ruleHints(seeded, C4_RULES, 'c4.description').map((hint) => hint.element.id)).toEqual(['Rider', 'RidePlatform'])
    expect(ruleHints(seeded, C4_RULES).every((hint) => hint.rule.startsWith('c4.'))).toBe(true)
  })
})

describe('action checks', () => {
  const triedSequence = actionCheck('tried', 'Show the flow as a sequence, then as before', (actions) => {
    const styles = actions.flatMap((event) => (event.type === 'flowStyleSet' ? [event.style] : []))
    const there = styles.indexOf('sequence')
    return there >= 0 && styles.slice(there + 1).includes('collaboration') ? undefined : 'The flow was not shown as a sequence and back yet'
  })
  const flow = apply([box('Rider'), box('Ride Platform'), { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RidePlatform', label: 'Books' }, { type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Book a ride' }])
  const flowView = flow.views.find((view) => view.flow)!.id
  const style = (to: 'sequence' | 'collaboration'): WorkspaceEvent => ({ ...sequence, view: flowView, style: to })

  it('look at what was done since the step began, which the state does not show', () => {
    let history = record(startHistory(emptyWorkspace()), { type: 'workspaceBrought', workspace: flow }, AT)
    history = record(history, style('sequence'), AT)
    history = record(history, style('collaboration'), AT)
    // Done before the step began: it does not count.
    const mark = markStep(history)
    expect(triedSequence.test(actionsSince(history, mark), history.states[history.cursor]!)).toMatch(/not shown as a sequence/)
    history = record(history, style('sequence'), AT)
    history = record(history, style('collaboration'), AT)
    const now = history.states[history.cursor]!
    // The state is the one of before, but it was done.
    expect(now.views.find((view) => view.id === flowView)?.flow?.style).toBeUndefined()
    expect(actionsSince(history, mark).map((event) => event.type)).toEqual(['flowStyleSet', 'flowStyleSet'])
    expect(triedSequence.test(actionsSince(history, mark), now)).toBeUndefined()
  })

  it('count what was undone as not done, and what was done after going back', () => {
    const start = record(startHistory(emptyWorkspace()), box('Rider'), AT)
    const mark = markStep(start)
    let history = record(start, box('Ride Platform'), AT)
    expect(actionsSince(undo(history), mark)).toEqual([])
    // Back before the step began, and something else done: that is done since.
    history = record(goTo(history, 0), box('Fleet'), AT)
    expect(actionsSince(history, mark)).toEqual([box('Fleet')])
  })

  it('see the events of "Do it for me" one by one', () => {
    const mark = markStep(startHistory(emptyWorkspace()))
    const history = record(startHistory(emptyWorkspace()), { type: 'changesApplied', label: 'Did it for me', events: [box('A'), box('B')] }, AT)
    expect(actionsSince(history, mark)).toEqual([box('A'), box('B')])
    expect(flatEvents([{ type: 'changesApplied', label: 'x', events: [box('A'), { type: 'changesApplied', label: 'y', events: [box('B')] }] }, box('C')])).toEqual([box('A'), box('B'), box('C')])
  })

  it('are still right after the log is cut at MAX_LOG', () => {
    let history = startHistory(emptyWorkspace())
    for (let i = 0; i < MAX_LOG - 1; i++) history = record(history, box(`Box ${i}`), AT)
    const mark = markStep(history)
    history = record(history, box('After 1'), AT)
    history = record(history, box('After 2'), AT)
    history = record(history, box('After 3'), AT)
    // Two of the oldest went into the base.
    expect(history.log).toHaveLength(MAX_LOG)
    expect(actionsSince(history, mark)).toEqual([box('After 1'), box('After 2'), box('After 3')])
  })

  it('are still right when the log was read anew from the server', () => {
    const entries: LogEntry[] = [box('A'), box('B')].map((event, i) => ({ id: String(i), type: 'change', at: AT, event }))
    const before = replay(entries)
    const mark = markStep(before)
    const after = replay([...entries, { id: '2', type: 'change', at: AT, event: box('C') }])
    expect(actionsSince(after, mark)).toEqual([box('C')])
  })
})

describe('running the checks of a step', () => {
  it('gives each check with whether it passes and why not', () => {
    const checks = [
      hasObject('rider', 'Add the Rider', { kind: 'person', name: 'Rider' }),
      described('rider-described', 'Describe the Rider', { name: 'Rider' }),
      actionCheck('added', 'Add a box yourself', (actions) => (actions.some((event) => event.type === 'objectAdded') ? undefined : 'Nothing was added yet')),
    ]
    const ws = apply([rider])
    expect(runChecks(checks, { ws, nav, key: [], actions: [rider] })).toEqual([
      { id: 'rider', says: 'Add the Rider', pass: true },
      { id: 'rider-described', says: 'Describe the Rider', pass: false, why: expect.stringMatching(/no description/) },
      { id: 'added', says: 'Add a box yourself', pass: true },
    ])
    expect(runChecks(checks, { ws, nav, key: [], actions: [] }).at(-1)).toEqual({ id: 'added', says: 'Add a box yourself', pass: false, why: 'Nothing was added yet' })
  })

  it('says a check that throws fails, with why, and never throws itself', () => {
    const broken = stateCheck('broken', 'Never works', () => {
      throw new Error('boom')
    })
    expect(runChecks([broken], { ws: emptyWorkspace(), nav, key: [], actions: [] })).toEqual([
      { id: 'broken', says: 'Never works', pass: false, why: 'This check could not run: boom' },
    ])
  })
})

describe('no vacuous tick, every fault named (#57)', () => {
  const seeded = apply([rider, platform, usesLine])

  it('names every box a rule finds a fault with, not only the first', () => {
    const all = noHint('all-described', 'Describe every box', C4_RULES, 'c4.description')
    const why = all.test(seeded, nav, [])!
    expect(why).toMatch(/Rider/)
    expect(why).toMatch(/Ride Platform/)
  })

  it('does not pass a check about boxes that are not there', () => {
    const check = noHint('fleet-described', 'Describe the Fleet Technician', C4_RULES, 'c4.description', { name: 'Fleet Technician' })
    expect(check.test(seeded, nav, [])).toMatch(/There is no box "Fleet Technician" yet/)
  })

  it('fails a check of every one of a collection that is empty, and names every one that fails', () => {
    const people = everyOf('people-described', 'Describe every person', {
      of: (ws) => ws.model.objects.filter((o) => o.kind === 'person'),
      none: 'There is no person yet',
      test: (person) => ((person.description ?? '') === '' ? `${person.name} has no description yet` : undefined),
    })
    expect(people.test(emptyWorkspace(), nav, [])).toBe('There is no person yet')
    const two = apply([rider, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Support Agent' }])
    expect(people.test(two, nav, [])).toBe('Rider has no description yet; Support Agent has no description yet')
    expect(people.test(apply([describeRider], apply([rider])), nav, [])).toBeUndefined()
  })
})

describe('where all the checks of a step passed (#57)', () => {
  it('is still done until an undo goes back before it', () => {
    let history = record(startHistory(emptyWorkspace()), box('Rider'), AT)
    history = record(history, box('Ride Platform'), AT)
    const passed = markStep(history)
    expect(stillDone(history, passed)).toBe(true)
    expect(stillDone(record(history, box('Fleet'), AT), passed)).toBe(true)
    expect(stillDone(undo(history), passed)).toBe(false)
    // Gone back and something else done: what passed is gone.
    expect(stillDone(record(undo(history), box('Fleet'), AT), passed)).toBe(false)
  })

  it('is still done after the oldest entries went into the base, and when the log was read anew', () => {
    let history = record(startHistory(emptyWorkspace()), box('Box'), AT)
    const passed = markStep(history)
    // So many changes after it that it went into the base.
    for (let i = 0; i < MAX_LOG; i++) history = record(history, box(`After ${i}`), '2026-01-01T09:00:01.000Z')
    expect(history.log.some((entry) => entry.event.type === 'objectAdded' && entry.event.name === 'Box')).toBe(false)
    expect(stillDone(history, passed)).toBe(true)
    const entries: LogEntry[] = [box('A'), box('B')].map((event, i) => ({ id: String(i), type: 'change', at: AT, event }))
    expect(stillDone(replay(entries), markStep(replay(entries)))).toBe(true)
    // Passed before anything was done: nothing can undo it.
    expect(stillDone(undo(history), markStep(startHistory(emptyWorkspace())))).toBe(true)
  })
})
