import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  addFragment,
  addMessage,
  addObject,
  applyEvent,
  combinedFragments,
  connect,
  describeEvent,
  diagramOfView,
  diagramTitle,
  editFragment,
  editMessage,
  emptyInteraction,
  emptyWorkspace,
  interactionMessages,
  interactionOfView,
  interactionProblem,
  keptInteraction,
  mermaidSequenceFormat,
  moveLifeline,
  moveMessage,
  parseWorkspace,
  placedMessages,
  removeFragment,
  removeMessage,
  serializeWorkspace,
  validateWorkspace,
  viewType,
  viewsOf,
} from '../../index'
import type { Interaction, MessageKind, Workspace, WorkspaceEvent } from '../../index'

/** Customer, Shop and Order as lifelines. */
const three = (): Interaction => ({ lifelines: [{ object: 'Customer' }, { object: 'Shop' }, { object: 'Order' }], fragments: [] })

/** J107's interaction: a call, a create, and two replies in an `alt`. */
function checkout(): Interaction {
  let i = three()
  i = addMessage(i, { kind: 'sync', from: 'Customer', to: 'Shop', text: 'placeOrder()' })
  i = addMessage(i, { kind: 'create', from: 'Shop', to: 'Order', text: 'new' })
  i = addMessage(i, { kind: 'reply', from: 'Shop', to: 'Customer', text: 'confirmed' })
  i = addMessage(i, { kind: 'reply', from: 'Shop', to: 'Customer', text: 'refused' })
  return addFragment(i, 'alt', [
    { guard: 'paid', messages: ['m3'] },
    { guard: 'else', messages: ['m4'] },
  ])
}

const texts = (i: Interaction) => interactionMessages(i).map((m) => m.text)

describe('an interaction (J107)', () => {
  it('holds its messages in rows and its fragments around them, numbered top down', () => {
    const i = checkout()
    expect(texts(i)).toEqual(['placeOrder()', 'new', 'confirmed', 'refused'])
    expect(i.fragments).toEqual([
      { id: 'm1', kind: 'sync', from: 'Customer', to: 'Shop', text: 'placeOrder()' },
      { id: 'm2', kind: 'create', from: 'Shop', to: 'Order', text: 'new' },
      {
        id: 'f1',
        operator: 'alt',
        operands: [
          { guard: 'paid', fragments: [{ id: 'm3', kind: 'reply', from: 'Shop', to: 'Customer', text: 'confirmed' }] },
          { guard: 'else', fragments: [{ id: 'm4', kind: 'reply', from: 'Shop', to: 'Customer', text: 'refused' }] },
        ],
      },
    ])
    expect(placedMessages(i).map(({ number, fragment, operand }) => [number, fragment, operand])).toEqual([
      [1, undefined, undefined],
      [2, undefined, undefined],
      [3, 'f1', 0],
      [4, 'f1', 1],
    ])
    expect(interactionProblem(i, new Set(['Customer', 'Shop', 'Order']))).toBeUndefined()
  })

  it('refuses a message whose end is no lifeline, an empty text and an unknown kind', () => {
    const i = three()
    expect(addMessage(i, { kind: 'sync', from: 'Customer', to: 'Nobody', text: 'x' })).toBe(i)
    expect(addMessage(i, { kind: 'sync', from: 'Customer', to: 'Shop', text: '  ' })).toBe(i)
    expect(addMessage(i, { kind: 'shout' as MessageKind, from: 'Customer', to: 'Shop', text: 'x' })).toBe(i)
  })

  it('adds a message at a row, or into an operand', () => {
    const i = addMessage(checkout(), { kind: 'async', from: 'Customer', to: 'Shop', text: 'ping' }, { position: 1 })
    expect(texts(i)).toEqual(['placeOrder()', 'ping', 'new', 'confirmed', 'refused'])
    const into = addMessage(checkout(), { kind: 'sync', from: 'Shop', to: 'Order', text: 'pay()' }, { fragment: 'f1', operand: 0 })
    expect(placedMessages(into).find((p) => p.message.text === 'pay()')).toMatchObject({ number: 4, fragment: 'f1', operand: 0 })
  })

  it('moves a message to a row, where it joins the operand of the message it lands on', () => {
    const i = checkout()
    const down = moveMessage(i, 'm1', 1)
    expect(texts(down)).toEqual(['new', 'placeOrder()', 'confirmed', 'refused'])
    expect(down.fragments[1]).toMatchObject({ id: 'm1' })
    const intoPaid = moveMessage(i, 'm1', 2)
    expect(placedMessages(intoPaid).find((p) => p.message.id === 'm1')).toMatchObject({ number: 3, fragment: 'f1', operand: 0 })
    const up = moveMessage(i, 'm4', 0)
    expect(texts(up)).toEqual(['refused', 'placeOrder()', 'new', 'confirmed'])
    expect(placedMessages(up)[0]).not.toHaveProperty('fragment')
    expect(moveMessage(i, 'm2', 1)).toBe(i)
  })

  it('edits and deletes a message; the fragment it was in stays', () => {
    const i = checkout()
    const edited = editMessage(i, 'm2', { text: 'new(customer)', operation: 'create' })
    expect(interactionMessages(edited)[1]).toEqual({ id: 'm2', kind: 'create', from: 'Shop', to: 'Order', text: 'new(customer)', operation: 'create' })
    expect(interactionMessages(editMessage(edited, 'm2', { operation: '' }))[1]).not.toHaveProperty('operation')
    expect(editMessage(i, 'm2', { text: 'new' })).toBe(i)
    expect(editMessage(i, 'm2', { to: 'Nobody' })).toBe(i)
    const removed = removeMessage(i, 'm4')
    expect(texts(removed)).toEqual(['placeOrder()', 'new', 'confirmed'])
    expect(combinedFragments(removed)[0]!.operands[1]).toEqual({ guard: 'else', fragments: [] })
  })

  it('changes a fragment\'s operator and guards, and deletes it keeping its messages in place', () => {
    const i = checkout()
    const edited = editFragment(i, 'f1', { guards: ['paid in full', ''] })
    expect(combinedFragments(edited)[0]!.operands.map((o) => o.guard)).toEqual(['paid in full', undefined])
    expect(combinedFragments(editFragment(i, 'f1', { operator: 'par' }))[0]!.operator).toBe('par')
    // A ref has no operands, and nothing else is one.
    expect(editFragment(i, 'f1', { operator: 'ref', text: 'Pay' })).toBe(i)
    const gone = removeFragment(i, 'f1')
    expect(combinedFragments(gone)).toEqual([])
    expect(texts(gone)).toEqual(texts(i))
  })

  it('adds a ref that names another interaction, and refuses fragments that say nothing', () => {
    const i = checkout()
    const ref = addFragment(i, 'ref', [], { text: 'Pay', covers: ['Shop', 'Order'] })
    expect(ref.fragments.at(-1)).toEqual({ id: 'f2', operator: 'ref', operands: [], text: 'Pay', covers: ['Shop', 'Order'] })
    expect(addFragment(i, 'ref', [])).toBe(i)
    expect(addFragment(i, 'opt', [])).toBe(i)
    expect(addFragment(i, 'loop', [{ messages: ['m9'] }])).toBe(i)
    expect(addFragment(i, 'loop', [{ messages: ['m1'] }, { messages: ['m1'] }])).toBe(i)
    // Around messages from two places: where the first was.
    const loop = addFragment(i, 'loop', [{ guard: 'each item', messages: ['m3', 'm1'] }])
    expect(loop.fragments[0]).toMatchObject({ id: 'f2', operator: 'loop', operands: [{ guard: 'each item', fragments: [{ id: 'm1' }, { id: 'm3' }] }] })
    expect(texts(loop)).toEqual(['placeOrder()', 'confirmed', 'new', 'refused'])
  })

  it('reorders its lifelines', () => {
    const i = three()
    expect(moveLifeline(i, 'Customer', 2).lifelines.map((l) => l.object)).toEqual(['Shop', 'Order', 'Customer'])
    expect(moveLifeline(i, 'Customer', 0)).toBe(i)
  })

  it('keeps its lifelines to the cards: a new card comes last, a card gone takes its messages along', () => {
    const i = checkout()
    expect(keptInteraction(i, ['Customer', 'Shop', 'Order'], new Set())).toBe(i)
    const kept = keptInteraction(i, ['Shop', 'Customer', 'Order', 'Bank'], new Set())
    expect(kept.lifelines.map((l) => l.object)).toEqual(['Customer', 'Shop', 'Order', 'Bank'])
    const without = keptInteraction(i, ['Customer', 'Shop'], new Set())
    expect(texts(without)).toEqual(['placeOrder()', 'confirmed', 'refused'])
    const along = addMessage(i, { kind: 'sync', from: 'Customer', to: 'Shop', text: 'x', connection: 'c1' })
    expect(interactionMessages(keptInteraction(along, ['Customer', 'Shop', 'Order'], new Set())).at(-1)).not.toHaveProperty('connection')
  })

  it('says what is not well formed, and nothing of UML\'s rules', () => {
    const cards = new Set(['Customer', 'Shop', 'Order'])
    expect(interactionProblem({ lifelines: [{ object: 'Nobody' }], fragments: [] }, cards)).toMatch(/no card/)
    expect(interactionProblem({ ...three(), fragments: [{ id: 'm1', kind: 'sync', from: 'Customer', to: 'Shop', text: '' }] }, cards)).toMatch(/without text/)
    expect(interactionProblem({ ...three(), fragments: [{ id: 'f1', operator: 'alt', operands: [] }] }, cards)).toMatch(/invalid alt/)
    // A reply nobody called for is UML's business, not the workspace's.
    expect(interactionProblem({ ...three(), fragments: [{ id: 'm1', kind: 'reply', from: 'Order', to: 'Customer', text: 'hi' }] }, cards)).toBeUndefined()
  })

  it('keeps a message on a gate of a ref or of the interaction (#45), and refuses a gate of what is no ref', () => {
    const cards = new Set(['Customer', 'Shop', 'Order'])
    const ref = { id: 'f1', operator: 'ref' as const, operands: [], text: 'Pay' }
    const into = { id: 'm1', kind: 'sync' as const, from: 'Shop', to: 'Order', text: 'pay(30)', gate: { end: 'to' as const, name: 'pay', ref: 'f1' } }
    const gated: Interaction = { ...three(), fragments: [into, ref, { id: 'm2', kind: 'reply', from: 'Order', to: 'Customer', text: 'done', gate: { end: 'from', name: 'done' } }] }
    expect(interactionProblem(gated, cards)).toBeUndefined()
    expect(interactionProblem({ ...three(), fragments: [into] }, cards)).toBe('has a message on a gate of what is no ref of it: m1')
    expect(interactionProblem({ ...three(), fragments: [{ ...into, gate: { end: 'side', name: 'pay' } }, ref] }, cards)).toBe('has a message on an invalid gate: m1')
    expect(interactionProblem({ ...three(), fragments: [{ ...into, gate: { end: 'to', name: ' ' } }, ref] }, cards)).toBe('has a message on an invalid gate: m1')
    // Edited, a message keeps its gate; the ref deleted, it is on none.
    expect(interactionMessages(editMessage(gated, 'm1', { text: 'pay(40)' }))[0]).toEqual({ ...into, text: 'pay(40)' })
    const { gate: _gone, ...plain } = into
    expect(interactionMessages(removeFragment(gated, 'f1'))[0]).toEqual(plain)
    expect(interactionMessages(removeFragment(gated, 'f1'))[1]).toHaveProperty('gate', { end: 'from', name: 'done' })
  })
})

/** A workspace with the sequence diagram "Checkout" on the Overview, as J107 makes it. */
function shopping(): { ws: Workspace; view: string } {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'person', 'Customer')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Shop', { uml: { metaclass: 'Class', operations: [{ name: 'placeOrder' }] } })
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'Shop', 'Uses')
  ws = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Checkout', lifelines: ['Customer'] })
  const view = ws.views.at(-1)!.id
  const events: WorkspaceEvent[] = [
    { type: 'objectAdded', view, kind: 'container', name: 'Order' },
    { type: 'messageAdded', view, kind: 'sync', from: 'Customer', to: 'Shop', text: 'placeOrder()', operation: 'placeOrder', connection: 'c1' },
    { type: 'messageAdded', view, kind: 'create', from: 'Shop', to: 'Order', text: 'new' },
    { type: 'messageAdded', view, kind: 'reply', from: 'Shop', to: 'Customer', text: 'confirmed' },
    { type: 'messageAdded', view, kind: 'reply', from: 'Shop', to: 'Customer', text: 'refused' },
    { type: 'fragmentAdded', view, operator: 'alt', operands: [{ guard: 'paid', messages: ['m3'] }, { guard: 'else', messages: ['m4'] }] },
  ]
  for (const event of events) ws = applyEvent(ws, event)
  return { ws, view }
}

describe('a sequence diagram on a view (J107)', () => {
  it('is an added view in UML\'s notation whose cards are its lifelines; a message brings its ends', () => {
    const { ws, view } = shopping()
    const shown = ws.views.find((v) => v.id === view)!
    expect(shown).toMatchObject({ name: 'Checkout', notation: 'umlSequence' })
    expect(interactionOfView(ws, view)!.lifelines.map((l) => l.object)).toEqual(['Customer', 'Order', 'Shop'])
    expect(Object.keys(shown.positions).sort()).toEqual(['Customer', 'Order', 'Shop'])
    expect(texts(interactionOfView(ws, view)!)).toEqual(['placeOrder()', 'new', 'confirmed', 'refused'])
    expect(interactionMessages(interactionOfView(ws, view)!)[0]).toMatchObject({ operation: 'placeOrder', connection: 'c1' })
    expect(viewsOf(ws, view).at(-1)).toEqual({ id: view, name: 'Checkout', interaction: true })
    expect(viewType(ws, view)).toBeUndefined()
    expect(diagramTitle(ws, view)).toBe('sd Checkout')
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('says its changes in words', () => {
    const { ws, view } = shopping()
    expect(describeEvent(ws, { type: 'fragmentAdded', view, operator: 'loop', operands: [{ messages: ['m1'] }] })).toBe('Added the loop fragment to the sequence diagram "Checkout"')
    expect(describeEvent(ws, { type: 'messageMoved', view, message: 'm1', position: 1 })).toBe('Moved message 1 of the sequence diagram "Checkout" to 2')
    expect(describeEvent(ws, { type: 'messageRemoved', view, message: 'm4' })).toBe('Deleted message 4 "refused" of the sequence diagram "Checkout"')
    expect(describeEvent(ws, { type: 'lifelineMoved', view, object: 'Customer', position: 2 })).toBe('Moved the lifeline "Customer" of the sequence diagram "Checkout" to 3')
    expect(describeEvent(ws, { type: 'fragmentRemoved', view, fragment: 'f1' })).toBe('Deleted the alt fragment of the sequence diagram "Checkout"; its messages stay')
  })

  it('loses a card\'s lifeline and its messages with the card, and a message\'s connection with the connection', () => {
    const { ws, view } = shopping()
    const without = applyEvent(ws, { type: 'cardsRemoved', view, objects: ['Order'] })
    const interaction = interactionOfView(without, view)!
    expect(interaction.lifelines.map((l) => l.object)).toEqual(['Customer', 'Shop'])
    expect(texts(interaction)).toEqual(['placeOrder()', 'confirmed', 'refused'])
    expect(() => validateWorkspace(without)).not.toThrow()
    const unconnected = applyEvent(ws, { type: 'connectionsRemoved', connections: ['c1'] })
    expect(interactionMessages(interactionOfView(unconnected, view)!)[0]).not.toHaveProperty('connection')
  })

  it('is no place to draw a connection', () => {
    const { ws, view } = shopping()
    expect(applyEvent(ws, { type: 'connected', view, from: 'Customer', to: 'Shop' })).toBe(ws)
  })

  it('gives its interaction to the diagram the formats write, by the elements\' ids', () => {
    const { ws, view } = shopping()
    const diagram = diagramOfView(ws, view)
    expect(diagram).toMatchObject({ title: 'sd Checkout', notation: 'umlSequence', relationships: [] })
    expect(diagram.interaction!.lifelines.map((l) => l.object)).toEqual(['Customer', 'Order', 'Shop'])
    expect(diagram.elements.map((e) => e.id).sort()).toEqual(['Customer', 'Order', 'Shop'])
  })

  it('stays a workspace the editor can load after any changes of its interaction', () => {
    const { ws, view } = shopping()
    const kinds = ['sync', 'async', 'reply', 'create', 'destroy'] as const
    const boxes = ['Customer', 'Shop', 'Order', 'Bank']
    const id = fc.constantFrom('m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'f1', 'f2', 'f3')
    const event = fc.oneof(
      fc.record({ type: fc.constant('messageAdded' as const), view: fc.constant(view), kind: fc.constantFrom(...kinds), from: fc.constantFrom(...boxes), to: fc.constantFrom(...boxes), text: fc.constantFrom('a', ' b ', ''), position: fc.option(fc.integer({ min: -1, max: 6 }), { nil: undefined }) }),
      fc.record({ type: fc.constant('messageMoved' as const), view: fc.constant(view), message: id, position: fc.integer({ min: -1, max: 6 }) }),
      fc.record({ type: fc.constant('messageRemoved' as const), view: fc.constant(view), message: id }),
      fc.record({ type: fc.constant('messageEdited' as const), view: fc.constant(view), message: id, to: fc.constantFrom(...boxes), text: fc.constantFrom('c', '') }),
      fc.record({
        type: fc.constant('fragmentAdded' as const),
        view: fc.constant(view),
        operator: fc.constantFrom('alt', 'opt', 'loop', 'par', 'ref' as const),
        operands: fc.array(fc.record({ guard: fc.constantFrom('x', ''), messages: fc.uniqueArray(id, { maxLength: 2 }) }), { maxLength: 2 }),
        text: fc.constantFrom('Pay', undefined),
      }),
      fc.record({ type: fc.constant('fragmentEdited' as const), view: fc.constant(view), fragment: id, guards: fc.array(fc.constantFrom('y', ''), { maxLength: 3 }) }),
      fc.record({ type: fc.constant('fragmentRemoved' as const), view: fc.constant(view), fragment: id }),
      fc.record({ type: fc.constant('lifelineMoved' as const), view: fc.constant(view), object: fc.constantFrom(...boxes), position: fc.integer({ min: -1, max: 4 }) }),
      fc.record({ type: fc.constant('cardsRemoved' as const), view: fc.constant(view), objects: fc.constant(['Order']) }),
    )
    fc.assert(
      fc.property(fc.array(event, { maxLength: 12 }), (events) => {
        let now = ws
        for (const each of events) now = applyEvent(now, each as WorkspaceEvent)
        validateWorkspace(now)
        // The same change twice is the same as once, for a deletion.
        for (const each of events.filter((e) => e.type === 'messageRemoved' || e.type === 'fragmentRemoved')) {
          const once = applyEvent(now, each as WorkspaceEvent)
          expect(applyEvent(once, each as WorkspaceEvent)).toBe(once)
        }
      }),
    )
  })

  it('starts empty', () => {
    expect(emptyInteraction()).toEqual({ lifelines: [], fragments: [] })
  })
})

describe('another tool\'s sequence diagram imported (J107, #42)', () => {
  const SIGN_IN = ['sequenceDiagram', '  title Sign in', '  Customer->>Auth: login()', '  Auth-->>Customer: token'].join('\n')
  const imported = (ws: Workspace, view: string, text = SIGN_IN) => applyEvent(ws, { type: 'diagramImported', view, diagram: mermaidSequenceFormat.parse(text) })

  it('on a view that is no sequence diagram makes a sequence diagram of its own, named after the file, the boxes of the same names its lifelines', () => {
    const ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'person', 'Customer')
    const after = imported(ws, ROOT_VIEW_ID)
    expect(after.views).toHaveLength(2)
    const made = after.views.at(-1)!
    expect(made).toMatchObject({ name: 'Sign in', notation: 'umlSequence' })
    expect(made.scope).toBeUndefined()
    const interaction = interactionOfView(after, made.id)!
    const customer = after.model.objects.find((o) => o.name === 'Customer')!
    const auth = after.model.objects.find((o) => o.name === 'Auth')!
    expect(after.model.objects).toHaveLength(2)
    expect(interaction.lifelines.map((l) => l.object)).toEqual([customer.id, auth.id])
    expect(interactionMessages(interaction).map((m) => [m.kind, m.from, m.to, m.text])).toEqual([
      ['sync', customer.id, auth.id, 'login()'],
      ['reply', auth.id, customer.id, 'token'],
    ])
    // The view it was imported on stays as it was.
    expect(Object.keys(after.views[0]!.positions)).toEqual([customer.id])
    expect(() => validateWorkspace(after)).not.toThrow()
    expect(describeEvent(ws, { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: mermaidSequenceFormat.parse(SIGN_IN) })).toBe('Imported the sequence diagram "Sign in"')
  })

  it("keeps a message's gate, on the ref it names by the ref's new id (#45)", () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Shop')
    ws = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Checkout', lifelines: [ws.model.objects[0]!.id] })
    const view = ws.views.at(-1)!.id
    ws = applyEvent(ws, { type: 'fragmentAdded', view, operator: 'ref', operands: [], text: 'Audit' })
    const diagram = {
      level: 'context' as const,
      elements: [{ id: 'shop', kind: 'box' as const, name: 'Shop' }, { id: 'bank', kind: 'box' as const, name: 'Bank' }],
      relationships: [],
      interaction: {
        lifelines: [{ object: 'shop' }, { object: 'bank' }],
        fragments: [
          { id: 'm1', kind: 'sync' as const, from: 'shop', to: 'bank', text: 'pay(30)', gate: { end: 'to' as const, name: 'pay', ref: 'f1' } },
          { id: 'f1', operator: 'ref' as const, operands: [], text: 'Pay' },
        ],
      },
    }
    const after = applyEvent(ws, { type: 'diagramImported', view, diagram })
    const interaction = interactionOfView(after, view)!
    expect(combinedFragments(interaction).map((f) => [f.id, f.text])).toEqual([['f1', 'Audit'], ['f2', 'Pay']])
    expect(interactionMessages(interaction)[0]!.gate).toEqual({ end: 'to', name: 'pay', ref: 'f2' })
    expect(() => validateWorkspace(after)).not.toThrow()
  })

  it('names one without a title "Sequence diagram", and one written as a frame by its name', () => {
    const untitled = imported(emptyWorkspace(), ROOT_VIEW_ID, 'sequenceDiagram\n  A->>B: go')
    expect(untitled.views.at(-1)).toMatchObject({ name: 'Sequence diagram', notation: 'umlSequence' })
    const framed = imported(emptyWorkspace(), ROOT_VIEW_ID, 'sequenceDiagram\n  title sd Checkout\n  A->>B: go')
    expect(framed.views.at(-1)!.name).toBe('Checkout')
  })

  it('makes one beside a communication diagram, a timing diagram, a flow and the view inside a box too; into a sequence diagram it goes', () => {
    const { ws, view } = shopping()
    const interaction = ws.views.find((v) => v.id === view)!.interaction!
    const links = applyEvent(ws, { type: 'viewAdded', view, name: 'Links', copy: false, interaction })
    const linksView = links.views.at(-1)!.id
    const fromLinks = imported(links, linksView)
    expect(fromLinks.views).toHaveLength(links.views.length + 1)
    expect(fromLinks.views.at(-1)).toMatchObject({ name: 'Sign in', notation: 'umlSequence' })
    expect(texts(interactionOfView(fromLinks, linksView)!)).toEqual(['placeOrder()', 'new', 'confirmed', 'refused'])
    // Into the sequence diagram that is open, as before.
    const into = imported(ws, view)
    expect(into.views).toHaveLength(ws.views.length)
    expect(texts(interactionOfView(into, view)!)).toEqual(['placeOrder()', 'new', 'confirmed', 'refused', 'login()', 'token'])
    // Inside a box, opened by the import as by any edit: a view of that box.
    const inside = imported(ws, 'inside-Shop')
    expect(inside.views.some((v) => v.id === 'inside-Shop')).toBe(true)
    expect(inside.views.at(-1)).toMatchObject({ name: 'Sign in', scope: 'Shop', notation: 'umlSequence' })
  })

  it('refuses a file of no interaction there and anything it cannot read, leaving the workspace as it was', () => {
    const ws = emptyWorkspace()
    const broken = { ...mermaidSequenceFormat.parse(SIGN_IN), elements: [] }
    expect(applyEvent(ws, { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: broken })).toBe(ws)
    expect(applyEvent(ws, { type: 'diagramImported', view: 'nothing', diagram: mermaidSequenceFormat.parse(SIGN_IN) })).toBe(ws)
  })

  it('stays a workspace the editor can load, whatever view it is imported on', () => {
    const { ws } = shopping()
    fc.assert(
      fc.property(fc.constantFrom(...ws.views.map((v) => v.id)), fc.integer({ min: 1, max: 3 }), (view, times) => {
        let now = ws
        for (let at = 0; at < times; at++) now = imported(now, view)
        validateWorkspace(now)
        expect(parseWorkspace(serializeWorkspace(now))).toEqual(now)
      }),
    )
  })
})
