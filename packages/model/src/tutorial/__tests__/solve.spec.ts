import { describe, it, expect } from 'vitest'
import { applyEvent } from '../../diagram/events'
import type { WorkspaceEvent } from '../../diagram/events'
import { ROOT_VIEW_ID, emptyWorkspace } from '../../diagram/workspace'
import { Plan, ensureConnection, ensureKind, ensureObject, solution } from '../solve'

const apply = (events: WorkspaceEvent[], ws = emptyWorkspace()) => events.reduce(applyEvent, ws)

/** "Do it for me" of a step that asks for the Rider and the line to Ride Platform. */
const riderBooks = solution((plan) => {
  const rider = ensureObject(plan, { view: ROOT_VIEW_ID, kind: 'person', name: 'Rider', details: { description: 'Rents a bike for a ride.' } })
  const platform = ensureObject(plan, { view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform', details: { description: 'Finds, unlocks and bills bikes.' } })
  ensureConnection(plan, { view: ROOT_VIEW_ID, from: rider, to: platform, label: 'Books rides with', accept: (label) => /book/i.test(label) })
})

describe('a plan of a solution', () => {
  it('applies each event as it goes, so the next one finds what the one before made', () => {
    const plan = new Plan(emptyWorkspace())
    plan.do({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' })
    expect(plan.state.model.objects.map((o) => o.id)).toEqual(['Rider'])
    // An event that changes nothing is not part of it.
    plan.do({ type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'Nobody' })
    expect(plan.events).toHaveLength(1)
  })
})

describe('a solution', () => {
  it('builds the whole step from where it began', () => {
    const events = riderBooks(emptyWorkspace())
    const done = apply(events)
    expect(done.model.objects.map((o) => [o.kind, o.name, o.description])).toEqual([
      ['person', 'Rider', 'Rents a bike for a ride.'],
      ['softwareSystem', 'Ride Platform', 'Finds, unlocks and bills bikes.'],
    ])
    expect(done.model.connections.map((c) => [c.from, c.to, c.label])).toEqual([['Rider', 'RidePlatform', 'Books rides with']])
  })

  it('finishes what the learner half did, keeping their boxes and their words', () => {
    // The learner added "ride platform" in their own spelling, with their own description, and a vague line.
    const half = apply([
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'ride-platform', details: { description: 'Our bikes.' } },
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' },
      { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'rideplatform', label: 'uses' },
    ])
    const done = apply(riderBooks(half), half)
    expect(done.model.objects.map((o) => [o.id, o.name, o.description])).toEqual([
      ['rideplatform', 'ride-platform', 'Our bikes.'],
      ['Rider', 'Rider', 'Rents a bike for a ride.'],
    ])
    expect(done.model.connections.map((c) => [c.id, c.label])).toEqual([['c1', 'Books rides with']])
  })

  it('keeps a label the learner wrote that is right', () => {
    const half = apply([
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider', details: { description: 'Me.' } },
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform', details: { description: 'It.' } },
      { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RidePlatform', label: 'Books a bike on' },
    ])
    expect(riderBooks(half)).toEqual([])
  })

  it('puts a box that is in the model but not on the view onto it', () => {
    const elsewhere = apply([
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' },
      { type: 'objectAdded', view: 'inside-RidePlatform', kind: 'container', name: 'Mobile App' },
      { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Apps', copy: false },
    ])
    const apps = elsewhere.views.find((view) => view.name === 'Apps')!.id
    const plan = new Plan(elsewhere)
    const id = ensureObject(plan, { view: apps, kind: 'softwareSystem', name: 'Ride Platform' })
    expect(id).toBe('RidePlatform')
    expect(plan.events).toEqual([{ type: 'objectPlaced', view: apps, object: 'RidePlatform' }])
  })

  it('gives no id for a box it cannot make, and draws no line to it', () => {
    const plan = new Plan(emptyWorkspace())
    expect(ensureObject(plan, { view: 'no-such-view', kind: 'person', name: 'Rider' })).toBeUndefined()
    ensureConnection(plan, { view: ROOT_VIEW_ID, from: undefined, to: 'X', label: 'Uses' })
    expect(plan.events).toEqual([])
  })
})

describe("a box's kind in a solution (#58)", () => {
  /** The first sketch of the C4 course, cut short: the plain boxes "Staff" and "Backend" and a line. */
  const sketch = () => apply([
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Staff' },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Backend' },
    { type: 'connected', view: ROOT_VIEW_ID, from: 'Staff', to: 'Backend', label: 'uses' },
  ])

  it('changes the kind of a box that is not that kind yet, keeping its id and its line', () => {
    const plan = new Plan(sketch())
    ensureKind(plan, 'Staff', { kind: 'person' })
    ensureKind(plan, 'Backend', { kind: 'container', shape: 'cylinder' })
    expect(plan.events).toEqual([
      { type: 'objectKindChanged', object: 'Staff', kind: 'person' },
      { type: 'objectKindChanged', object: 'Backend', kind: 'container', shape: 'cylinder' },
    ])
    expect(plan.state.model.objects.map((o) => [o.id, o.kind])).toEqual([['Staff', 'person'], ['Backend', 'container']])
    expect(plan.state.model.connections).toEqual(sketch().model.connections)
  })

  it('leaves a box the learner made that kind already, with the outline it was given, and one it cannot change', () => {
    const ws = applyEvent(sketch(), { type: 'objectKindChanged', object: 'Backend', kind: 'container', shape: 'cylinder' })
    const plan = new Plan(ws)
    // Asked for a container: a container drawn as a cylinder is one.
    ensureKind(plan, 'Backend', { kind: 'container' })
    ensureKind(plan, 'Nobody', { kind: 'person' })
    ensureKind(plan, undefined, { kind: 'person' })
    expect(plan.events).toEqual([])
  })
})
