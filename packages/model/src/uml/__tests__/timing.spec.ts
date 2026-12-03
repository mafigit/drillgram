import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  addMessage,
  addObject,
  addStateChange,
  addTimeConstraint,
  applyEvent,
  describeEvent,
  diagramOfView,
  editMessage,
  editStateChange,
  emptyWorkspace,
  interactionOfView,
  interactionProblem,
  isTimingView,
  keptInteraction,
  messageTimes,
  parseWorkspace,
  plantumlFormat,
  plantumlWrites,
  removeStateChange,
  removeTimeConstraint,
  serializeWorkspace,
  setTimelineStyle,
  timingLayout,
  validateWorkspace,
  viewsOf,
} from '../../index'
import type { Diagram, Interaction, Workspace, WorkspaceEvent } from '../../index'

// A UML timing diagram (UML 13/15, J115): one more view of an interaction of the workspace, its
// lifelines as bands along a time axis, each showing the state it is in over time; state changes
// at points in time, duration and time constraints, and messages between the lifelines.

const two = (): Interaction => ({ lifelines: [{ object: 'Customer' }, { object: 'Shop' }], fragments: [] })

/** J115's interaction: three state changes, a duration constraint and one message. */
function ordering(): Interaction {
  let i = two()
  i = addStateChange(i, { lifeline: 'Customer', at: 0, state: 'Idle' })
  i = addStateChange(i, { lifeline: 'Customer', at: 3, state: 'Waiting' })
  i = addStateChange(i, { lifeline: 'Shop', at: 0, state: 'Closed' })
  i = addTimeConstraint(i, { lifeline: 'Customer', from: 0, to: 3, text: '{t..t+3}' })
  return addMessage(i, { kind: 'async', from: 'Customer', to: 'Shop', text: 'order()', at: 3 })
}

describe('the state changes and constraints of an interaction (J115)', () => {
  it('keeps each state change by an id, in the order of time; one at the time of another on its lifeline changes its state', () => {
    const i = ordering()
    expect(i.stateChanges).toEqual([
      { id: 's1', lifeline: 'Customer', at: 0, state: 'Idle' },
      { id: 's3', lifeline: 'Shop', at: 0, state: 'Closed' },
      { id: 's2', lifeline: 'Customer', at: 3, state: 'Waiting' },
    ])
    const again = addStateChange(i, { lifeline: 'Customer', at: 3, state: ' Paying ' })
    expect(again.stateChanges!.find((s) => s.id === 's2')).toEqual({ id: 's2', lifeline: 'Customer', at: 3, state: 'Paying' })
    expect(again.stateChanges).toHaveLength(3)
  })

  it('refuses a state change of what is no lifeline, without a state, or at a time that is none', () => {
    const i = two()
    expect(addStateChange(i, { lifeline: 'Bank', at: 0, state: 'Open' })).toBe(i)
    expect(addStateChange(i, { lifeline: 'Shop', at: 0, state: '  ' })).toBe(i)
    expect(addStateChange(i, { lifeline: 'Shop', at: -1, state: 'Open' })).toBe(i)
    expect(addStateChange(i, { lifeline: 'Shop', at: Number.NaN, state: 'Open' })).toBe(i)
  })

  it('moves a state change to another time and gives it another state; refused onto the time of another of its lifeline', () => {
    const i = ordering()
    const moved = editStateChange(i, 's2', { at: 5 })
    expect(moved.stateChanges!.at(-1)).toEqual({ id: 's2', lifeline: 'Customer', at: 5, state: 'Waiting' })
    expect(editStateChange(i, 's2', { state: 'Paying' }).stateChanges!.at(-1)!.state).toBe('Paying')
    expect(editStateChange(i, 's2', { at: 0 })).toBe(i)
    expect(editStateChange(i, 's2', { at: 3, state: 'Waiting' })).toBe(i)
    expect(editStateChange(i, 'nothing', { at: 1 })).toBe(i)
  })

  it('deletes a state change and a constraint by their ids', () => {
    const i = ordering()
    expect(removeStateChange(i, 's1').stateChanges!.map((s) => s.id)).toEqual(['s3', 's2'])
    expect(removeTimeConstraint(i, 'c1').timeConstraints).toBeUndefined()
    expect(removeStateChange(i, 'nothing')).toBe(i)
  })

  it('keeps a duration constraint from one time to a later one, and a time constraint at one time, written in braces', () => {
    let i = ordering()
    expect(i.timeConstraints).toEqual([{ id: 'c1', lifeline: 'Customer', from: 0, to: 3, text: '{t..t+3}' }])
    i = addTimeConstraint(i, { lifeline: 'Shop', from: 3, text: 't' })
    expect(i.timeConstraints!.at(-1)).toEqual({ id: 'c2', lifeline: 'Shop', from: 3, text: '{t}' })
    expect(addTimeConstraint(i, { lifeline: 'Shop', from: 3, to: 1, text: '{d}' })).toBe(i)
    expect(addTimeConstraint(i, { lifeline: 'Bank', from: 0, text: '{d}' })).toBe(i)
    expect(addTimeConstraint(i, { lifeline: 'Shop', from: 0, text: ' ' })).toBe(i)
  })

  it('draws a lifeline as a state line, or as a value lifeline', () => {
    const i = setTimelineStyle(ordering(), 'Shop', 'value')
    expect(i.lifelines).toEqual([{ object: 'Customer' }, { object: 'Shop', timeline: 'value' }])
    expect(setTimelineStyle(i, 'Shop', 'state').lifelines).toEqual(two().lifelines)
    expect(setTimelineStyle(i, 'Shop', 'value')).toBe(i)
  })

  it('sends a message at its time; one without stands at its row', () => {
    let i = ordering()
    i = addMessage(i, { kind: 'reply', from: 'Shop', to: 'Customer', text: 'ok' })
    expect(messageTimes(i)).toEqual(new Map([['m1', 3], ['m2', 2]]))
    expect(editMessage(i, 'm2', { at: 4 }).fragments.at(-1)).toMatchObject({ id: 'm2', at: 4 })
    expect(editMessage(i, 'm2', { at: -2 })).toBe(i)
  })

  it('lets the state changes and constraints of a lifeline that goes go with it, and gives the same interaction when nothing goes', () => {
    const i = setTimelineStyle(ordering(), 'Shop', 'value')
    expect(keptInteraction(i, ['Customer', 'Shop'], new Set())).toBe(i)
    const kept = keptInteraction(i, ['Shop'], new Set())
    expect(kept).toEqual({ lifelines: [{ object: 'Shop', timeline: 'value' }], fragments: [], stateChanges: [{ id: 's3', lifeline: 'Shop', at: 0, state: 'Closed' }] })
  })

  it('finds what is not well formed', () => {
    const lifelines = new Set(['Customer', 'Shop'])
    expect(interactionProblem(ordering(), lifelines)).toBeUndefined()
    const bad = (change: Partial<Interaction> & Record<string, unknown>) => interactionProblem({ ...ordering(), ...change }, lifelines)
    expect(bad({ stateChanges: [{ id: 's1', lifeline: 'Bank', at: 0, state: 'Open' }] })).toMatch(/state change/)
    expect(bad({ stateChanges: [{ id: 's1', lifeline: 'Shop', at: -1, state: 'Open' }] })).toMatch(/state change/)
    expect(bad({ stateChanges: [{ id: 's1', lifeline: 'Shop', at: 0, state: '' }] })).toMatch(/state change/)
    expect(bad({ stateChanges: [{ id: 's1', lifeline: 'Shop', at: 0, state: 'a' }, { id: 's1', lifeline: 'Shop', at: 1, state: 'b' }] })).toMatch(/two/)
    expect(bad({ timeConstraints: [{ id: 'c1', lifeline: 'Shop', from: 3, to: 1, text: '{d}' }] })).toMatch(/constraint/)
    expect(bad({ timeConstraints: [{ id: 'c1', lifeline: 'Shop', from: 0, text: '' }] })).toMatch(/constraint/)
    expect(bad({ lifelines: [{ object: 'Customer', timeline: 'wave' }, { object: 'Shop' }] as Interaction['lifelines'] })).toMatch(/lifeline/)
    expect(bad({ fragments: [{ id: 'm1', kind: 'async', from: 'Customer', to: 'Shop', text: 'a', at: 'soon' }] as unknown as Interaction['fragments'] })).toMatch(/time/)
  })
})

/** A workspace with the sequence diagram "Order" and its timing diagram "Order timing", as J115 makes them. */
function timed(): { ws: Workspace; sequence: string; timing: string; interaction: string } {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'person', 'Customer')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Shop')
  ws = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Order', lifelines: ['Customer', 'Shop'] })
  const sequence = ws.views.at(-1)!.id
  const interaction = ws.views.at(-1)!.interaction!
  ws = applyEvent(ws, { type: 'viewAdded', view: sequence, name: 'Order timing', copy: false, interaction, notation: 'umlTiming' })
  const timing = ws.views.at(-1)!.id
  const events: WorkspaceEvent[] = [
    { type: 'stateChangeAdded', view: timing, lifeline: 'Customer', at: 0, state: 'Idle' },
    { type: 'stateChangeAdded', view: timing, lifeline: 'Customer', at: 3, state: 'Waiting' },
    { type: 'stateChangeAdded', view: timing, lifeline: 'Shop', at: 0, state: 'Closed' },
    { type: 'timelineStyled', view: timing, lifeline: 'Shop', style: 'value' },
    { type: 'timeConstraintAdded', view: timing, lifeline: 'Customer', from: 0, to: 3, text: '{t..t+3}' },
    { type: 'messageAdded', view: timing, kind: 'async', from: 'Customer', to: 'Shop', text: 'order()', at: 3 },
  ]
  for (const event of events) ws = applyEvent(ws, event)
  return { ws, sequence, timing, interaction }
}

describe('a timing diagram: one more view of an interaction (J115)', () => {
  it('is a view of the interaction in the notation umlTiming, its lifelines its cards', () => {
    const { ws, timing, interaction } = timed()
    const view = ws.views.find((v) => v.id === timing)!
    expect(view).toMatchObject({ name: 'Order timing', notation: 'umlTiming', interaction })
    expect(isTimingView(view)).toBe(true)
    expect(isTimingView(ws.views.find((v) => v.interaction !== undefined && v.notation === 'umlSequence'))).toBe(false)
    expect(Object.keys(view.positions).sort()).toEqual(['Customer', 'Shop'])
    expect(viewsOf(ws, timing).at(-1)).toEqual({ id: timing, name: 'Order timing', timing: true })
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('changes the one interaction: what is added on the timing diagram is there on the sequence diagram', () => {
    const { ws, sequence, timing } = timed()
    expect(interactionOfView(ws, sequence)).toBe(interactionOfView(ws, timing))
    expect(interactionOfView(ws, sequence)).toMatchObject({
      lifelines: [{ object: 'Customer' }, { object: 'Shop', timeline: 'value' }],
      stateChanges: [{ state: 'Idle' }, { state: 'Closed' }, { state: 'Waiting' }],
      timeConstraints: [{ text: '{t..t+3}' }],
      fragments: [{ text: 'order()', at: 3 }],
    })
    const moved = applyEvent(ws, { type: 'stateChangeEdited', view: sequence, change: 's2', at: 4 })
    expect(interactionOfView(moved, timing)!.stateChanges!.at(-1)).toMatchObject({ id: 's2', at: 4 })
    const gone = applyEvent(applyEvent(moved, { type: 'stateChangeRemoved', view: timing, change: 's1' }), { type: 'timeConstraintRemoved', view: timing, constraint: 'c1' })
    expect(interactionOfView(gone, sequence)!.stateChanges!.map((s) => s.id)).toEqual(['s3', 's2'])
    expect(interactionOfView(gone, sequence)!.timeConstraints).toBeUndefined()
  })

  it('says each change in words', () => {
    const { ws, timing } = timed()
    const said = (event: WorkspaceEvent) => describeEvent(ws, event)
    expect(said({ type: 'viewAdded', view: timing, name: 'Later', copy: false, interaction: 'interaction-1', notation: 'umlTiming' })).toBe('Added the timing diagram "Later"')
    expect(said({ type: 'stateChangeAdded', view: timing, lifeline: 'Shop', at: 5, state: 'Open' })).toBe('Added the state "Open" of "Shop" at 5 to the timing diagram "Order timing"')
    expect(said({ type: 'stateChangeEdited', view: timing, change: 's2', at: 4 })).toBe('Changed the state "Waiting" of "Customer" at 3 on the timing diagram "Order timing"')
    expect(said({ type: 'stateChangeRemoved', view: timing, change: 's2' })).toBe('Deleted the state "Waiting" of "Customer" at 3 from the timing diagram "Order timing"')
    expect(said({ type: 'timeConstraintAdded', view: timing, lifeline: 'Customer', from: 0, to: 3, text: '{t..t+3}' })).toBe('Added the constraint {t..t+3} of "Customer" to the timing diagram "Order timing"')
    expect(said({ type: 'timeConstraintRemoved', view: timing, constraint: 'c1' })).toBe('Deleted the constraint {t..t+3} of "Customer" from the timing diagram "Order timing"')
    expect(said({ type: 'timelineStyled', view: timing, lifeline: 'Shop', style: 'state' })).toBe('Drew "Shop" as a state line on the timing diagram "Order timing"')
    expect(said({ type: 'messageAdded', view: timing, kind: 'async', from: 'Customer', to: 'Shop', text: 'paid()' })).toBe('Added message 2 "paid()" to the timing diagram "Order timing"')
  })

  it('still makes a communication diagram of a view added with an interaction and no notation, as a log written before says it', () => {
    const { ws, sequence, interaction } = timed()
    const links = applyEvent(ws, { type: 'viewAdded', view: sequence, name: 'Links', copy: false, interaction })
    expect(links.views.at(-1)).toMatchObject({ name: 'Links', notation: 'umlCommunication' })
    expect(describeEvent(ws, { type: 'viewAdded', view: sequence, name: 'Links', copy: false, interaction })).toBe('Added the communication diagram "Links"')
  })

  it('takes a lifeline\'s state changes and constraints along when its card leaves any view of the interaction', () => {
    const { ws, sequence, timing } = timed()
    const without = applyEvent(ws, { type: 'cardsRemoved', view: sequence, objects: ['Customer'] })
    expect(interactionOfView(without, timing)).toEqual({ lifelines: [{ object: 'Shop', timeline: 'value' }], fragments: [], stateChanges: [{ id: 's3', lifeline: 'Shop', at: 0, state: 'Closed' }] })
    expect(() => validateWorkspace(without)).not.toThrow()
  })

  it('stays loadable after any changes made on the sequence diagram and the timing diagram', () => {
    const { ws, sequence, timing } = timed()
    const view = fc.constantFrom(sequence, timing)
    const boxes = ['Customer', 'Shop', 'Bank']
    const time = fc.oneof(fc.integer({ min: -1, max: 8 }), fc.constant(2.5))
    const event = fc.oneof(
      fc.record({ type: fc.constant('stateChangeAdded' as const), view, lifeline: fc.constantFrom(...boxes), at: time, state: fc.constantFrom('Idle', 'Busy', '') }),
      fc.record({ type: fc.constant('stateChangeEdited' as const), view, change: fc.constantFrom('s1', 's2', 's3', 's4'), at: time }),
      fc.record({ type: fc.constant('stateChangeRemoved' as const), view, change: fc.constantFrom('s1', 's2', 's4') }),
      fc.record({ type: fc.constant('timeConstraintAdded' as const), view, lifeline: fc.constantFrom(...boxes), from: time, to: time, text: fc.constantFrom('{d}', '') }),
      fc.record({ type: fc.constant('timeConstraintRemoved' as const), view, constraint: fc.constantFrom('c1', 'c2') }),
      fc.record({ type: fc.constant('timelineStyled' as const), view, lifeline: fc.constantFrom(...boxes), style: fc.constantFrom('state', 'value' as const) }),
      fc.record({ type: fc.constant('messageAdded' as const), view, kind: fc.constant('async' as const), from: fc.constantFrom(...boxes), to: fc.constantFrom(...boxes), text: fc.constant('a'), at: time }),
      fc.record({ type: fc.constant('messageEdited' as const), view, message: fc.constantFrom('m1', 'm2'), at: time }),
      fc.record({ type: fc.constant('cardsRemoved' as const), view, objects: fc.constantFrom(['Customer'], ['Shop']) }),
      fc.record({ type: fc.constant('objectAdded' as const), view, kind: fc.constant('container' as const), name: fc.constant('Bank') }),
      fc.record({ type: fc.constant('viewRemoved' as const), view }),
    )
    fc.assert(
      fc.property(fc.array(event, { maxLength: 12 }), (events) => {
        let now = ws
        for (const each of events) now = applyEvent(now, each as WorkspaceEvent)
        validateWorkspace(now)
        expect(parseWorkspace(serializeWorkspace(now))).toEqual(now)
      }),
    )
  })

  it('loads a workspace saved before there were timing diagrams, its interactions as they were', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'person', 'Customer')
    ws = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Order', lifelines: ['Customer'] })
    ws = applyEvent(ws, { type: 'messageAdded', view: ws.views.at(-1)!.id, kind: 'async', from: 'Customer', to: 'Customer', text: 'think()' })
    const loaded = parseWorkspace(serializeWorkspace(ws))
    expect(loaded).toEqual(ws)
    expect(Object.values(loaded.interactions!)[0]).toEqual({ lifelines: [{ object: 'Customer' }], fragments: [{ id: 'm1', kind: 'async', from: 'Customer', to: 'Customer', text: 'think()' }] })
  })
})

const CARD = { width: 120, height: 60 }
/** Seven pixels a letter, sixteen high. */
const measure = (text: string) => ({ width: text.length * 7, height: 16 })

describe('the bands of a timing diagram (J115)', () => {
  const laid = () => timingLayout({ lifelines: [{ id: 'Customer', size: CARD }, { id: 'Shop', size: CARD }], interaction: setTimelineStyle(ordering(), 'Shop', 'value') }, measure)

  it('stacks a band for each lifeline in the order of the columns, its card at its left, the time axis under them', () => {
    const layout = laid()
    expect(layout.order).toEqual(['Customer', 'Shop'])
    const [customer, shop] = layout.bands
    expect(customer!.id).toBe('Customer')
    expect(shop!.box.y).toBeGreaterThanOrEqual(customer!.box.y + customer!.box.height)
    for (const band of layout.bands) {
      const card = layout.cards[band.id]!
      expect(card.x).toBe(0)
      expect(card.y).toBeGreaterThanOrEqual(band.box.y)
      expect(card.y + card.height).toBeLessThanOrEqual(band.box.y + band.box.height)
      expect(band.box.x).toBeGreaterThanOrEqual(card.x + card.width)
    }
    expect(layout.axis.y).toBeGreaterThanOrEqual(shop!.box.y + shop!.box.height)
    expect(layout.axis.ticks.map((tick) => tick.label)).toEqual(['0', '1', '2', '3', '4'])
  })

  it('puts a time at its place on the axis, later further right', () => {
    const layout = laid()
    const x = (t: number) => layout.axis.ticks.find((tick) => tick.label === String(t))!.x
    expect(x(1) - x(0)).toBeCloseTo(x(3) - x(2))
    expect(x(1)).toBeGreaterThan(x(0))
    expect(layout.scale.x0 + 3 * layout.scale.unit).toBeCloseTo(x(3))
  })

  it('draws a state line: a level for each state, the line on the level of the state it is in, changing at each time', () => {
    const layout = laid()
    const customer = layout.bands[0]!
    const x = (t: number) => layout.scale.x0 + t * layout.scale.unit
    expect(customer.style).toBe('state')
    expect(customer.levels.map((level) => level.state)).toEqual(['Idle', 'Waiting'])
    const [idle, waiting] = customer.levels
    expect(idle!.y).not.toBe(waiting!.y)
    expect(customer.changes.map((c) => [c.id, c.x, c.y])).toEqual([
      ['s1', x(0), idle!.y],
      ['s2', x(3), waiting!.y],
    ])
    expect(customer.points).toEqual([
      { x: x(0), y: idle!.y },
      { x: x(3), y: idle!.y },
      { x: x(3), y: waiting!.y },
      { x: layout.axis.x2, y: waiting!.y },
    ])
    // Each state's name stands at its level, left of the axis.
    for (const level of customer.levels) expect(level.labelBox.x + level.labelBox.width).toBeLessThanOrEqual(layout.scale.x0)
  })

  it('draws a value lifeline: its value between the times it changes, the text inside', () => {
    const shop = laid().bands[1]!
    expect(shop.style).toBe('value')
    expect(shop.values).toHaveLength(1)
    const [closed] = shop.values
    expect(closed!.state).toBe('Closed')
    expect(closed!.labelBox.x).toBeGreaterThanOrEqual(closed!.x1)
    expect(closed!.labelBox.x + closed!.labelBox.width).toBeLessThanOrEqual(closed!.x2)
  })

  it('draws a message at its time from the line of its sender to the line of its receiver', () => {
    const layout = laid()
    const [message] = layout.messages
    const x = layout.scale.x0 + 3 * layout.scale.unit
    expect(message).toMatchObject({ id: 'm1', at: 3, text: 'order()', from: 'Customer', to: 'Shop' })
    expect(message!.points[0]).toEqual({ x, y: layout.bands[0]!.levels[1]!.y })
    const shop = layout.bands[1]!.box
    expect(message!.points.at(-1)!.x).toBe(x)
    expect(message!.points.at(-1)!.y).toBeGreaterThan(shop.y)
    expect(message!.points.at(-1)!.y).toBeLessThan(shop.y + shop.height)
  })

  it('draws a duration constraint from its first time to its last, over the band, its text over it', () => {
    const layout = laid()
    const [constraint] = layout.constraints
    const band = layout.bands[0]!.box
    expect(constraint).toMatchObject({ id: 'c1', lifeline: 'Customer', text: '{t..t+3}', x1: layout.scale.x0, x2: layout.scale.x0 + 3 * layout.scale.unit })
    expect(constraint!.y).toBeGreaterThan(band.y)
    expect(constraint!.y).toBeLessThan(Math.min(...layout.bands[0]!.levels.map((level) => level.y)))
    expect(constraint!.labelBox.y + constraint!.labelBox.height).toBeLessThanOrEqual(constraint!.y)
  })

  it('never lets two bands overlap and keeps every time in order, whatever happens', () => {
    const lifeline = fc.constantFrom('A', 'B', 'C')
    const time = fc.integer({ min: 0, max: 40 })
    const change = fc.record({ lifeline, at: time, state: fc.constantFrom('Idle', 'Busy', 'A rather long state') })
    fc.assert(
      fc.property(fc.array(change, { maxLength: 12 }), fc.array(fc.record({ from: lifeline, to: lifeline, at: time }), { maxLength: 4 }), fc.constantFrom('state', 'value' as const), (changes, messages, style) => {
        let i: Interaction = { lifelines: [{ object: 'A' }, { object: 'B' }, { object: 'C' }], fragments: [] }
        for (const each of changes) i = addStateChange(i, each)
        for (const each of messages) i = addMessage(i, { kind: 'async', ...each, text: 'm' })
        i = setTimelineStyle(i, 'B', style)
        const layout = timingLayout({ lifelines: ['A', 'B', 'C'].map((id) => ({ id, size: CARD })), interaction: i }, measure)
        layout.bands.slice(1).forEach((band, at) => expect(band.box.y).toBeGreaterThanOrEqual(layout.bands[at]!.box.y + layout.bands[at]!.box.height))
        for (const band of layout.bands) {
          const xs = band.changes.map((c) => c.x)
          expect(xs).toEqual([...xs].sort((a, b) => a - b))
          for (const value of band.values) expect(value.labelBox.width).toBeLessThanOrEqual(value.x2 - value.x1)
        }
        for (const message of layout.messages) expect(message.points[0]!.x).toBeCloseTo(layout.scale.x0 + message.at * layout.scale.unit)
      }),
    )
  })
})

describe('a timing diagram written (J115)', () => {
  it('gives the formats its interaction, the state changes and constraints by the elements\' ids', () => {
    const { ws, timing } = timed()
    const diagram = diagramOfView(ws, timing)
    expect(diagram).toMatchObject({ title: 'sd Order timing', notation: 'umlTiming' })
    expect(diagram.interaction).toMatchObject({ stateChanges: [{ lifeline: 'Customer' }, { lifeline: 'Shop' }, { lifeline: 'Customer' }], timeConstraints: [{ lifeline: 'Customer' }] })
  })

  it('writes PlantUML\'s timing diagram: a state line robust, a value lifeline concise, what happens at each time, the constraints', () => {
    const { ws, timing } = timed()
    expect(plantumlWrites('umlTiming')).toBe(true)
    let more = applyEvent(ws, { type: 'stateChangeAdded', view: timing, lifeline: 'Shop', at: 5, state: 'Open now' })
    more = applyEvent(more, { type: 'timeConstraintAdded', view: timing, lifeline: 'Shop', from: 5, text: '{t}' })
    expect(plantumlFormat.serialize(diagramOfView(more, timing))).toBe(
      [
        '@startuml',
        'title sd Order timing',
        'robust "Customer" as Customer',
        'concise "Shop" as Shop',
        '@0',
        'Customer is Idle',
        'Shop is Closed',
        '@3',
        'Customer is Waiting',
        'Customer -> Shop : order()',
        '@5',
        'Shop is "Open now"',
        '@Customer',
        '@0 <-> @3 : {t..t+3}',
        '@Shop',
        '@5 <-> @5 : {t}',
        '@enduml',
        '',
      ].join('\n'),
    )
  })
})

describe('a timing diagram brought in from a file (#42)', () => {
  /** A timing diagram as XMI reads it: two lifelines, state changes, a value lifeline, constraints, a message at its time. */
  const FILE: Diagram = {
    level: 'context',
    title: 'sd Ordering',
    notation: 'umlTiming',
    elements: [
      { id: 'c', kind: 'person', name: 'Customer' },
      { id: 's', kind: 'box', name: 'Shop' },
    ],
    relationships: [],
    interaction: {
      lifelines: [{ object: 'c' }, { object: 's', timeline: 'value' }],
      fragments: [{ id: 'm1', kind: 'async', from: 'c', to: 's', text: 'order()', at: 3 }],
      stateChanges: [
        { id: 's1', lifeline: 'c', at: 0, state: 'Idle' },
        { id: 's2', lifeline: 's', at: 0, state: 'Closed' },
        { id: 's3', lifeline: 'c', at: 3, state: 'Waiting' },
      ],
      timeConstraints: [{ id: 'c1', lifeline: 'c', from: 0, to: 3, text: '{t..t+3}' }],
    },
  }

  it('is a timing diagram of its own beside the view it is brought onto, named after the file, with all it says', () => {
    const event: WorkspaceEvent = { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: FILE }
    const ws = applyEvent(emptyWorkspace(), event)
    const view = ws.views.at(-1)!
    expect(view).toMatchObject({ name: 'Ordering', notation: 'umlTiming' })
    expect(isTimingView(view)).toBe(true)
    const named = (name: string) => ws.model.objects.find((o) => o.name === name)!.id
    const [customer, shop] = [named('Customer'), named('Shop')]
    expect(interactionOfView(ws, view.id)).toEqual({
      lifelines: [{ object: customer }, { object: shop, timeline: 'value' }],
      fragments: [{ id: 'm1', kind: 'async', from: customer, to: shop, text: 'order()', at: 3 }],
      stateChanges: [
        { id: 's1', lifeline: customer, at: 0, state: 'Idle' },
        { id: 's2', lifeline: shop, at: 0, state: 'Closed' },
        { id: 's3', lifeline: customer, at: 3, state: 'Waiting' },
      ],
      timeConstraints: [{ id: 'c1', lifeline: customer, from: 0, to: 3, text: '{t..t+3}' }],
    })
    expect(describeEvent(emptyWorkspace(), event)).toBe('Imported the timing diagram "Ordering"')
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('goes into the timing diagram that is open, after what it has; into a sequence diagram that is open with its timing kept', () => {
    const { ws, timing, sequence } = timed()
    const into = applyEvent(ws, { type: 'diagramImported', view: timing, diagram: FILE })
    expect(into.views).toHaveLength(ws.views.length)
    const interaction = interactionOfView(into, timing)!
    // A state change at the time of one there gives it its state (here the same); a constraint the same as one there is not added twice.
    expect(interaction.stateChanges!.map((one) => [one.id, one.state])).toEqual([
      ['s1', 'Idle'],
      ['s3', 'Closed'],
      ['s2', 'Waiting'],
    ])
    expect(interaction.timeConstraints!.map((one) => one.id)).toEqual(['c1'])
    expect(interaction.lifelines).toEqual([{ object: 'Customer' }, { object: 'Shop', timeline: 'value' }])
    const onSequence = applyEvent(ws, { type: 'diagramImported', view: sequence, diagram: { ...FILE, notation: 'umlSequence' } })
    expect(onSequence.views).toHaveLength(ws.views.length)
    expect(interactionOfView(onSequence, sequence)!.stateChanges).toHaveLength(3)
  })
})
