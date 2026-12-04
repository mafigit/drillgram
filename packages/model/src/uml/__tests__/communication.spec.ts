import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  addFragment,
  addMessage,
  addObject,
  applyEvent,
  communicationLabel,
  communicationLines,
  connect,
  d2Format,
  describeEvent,
  diagramOfView,
  emptyWorkspace,
  flowLines,
  interactionMessages,
  interactionOfView,
  mermaidCommunicationFormat,
  messageNumbers,
  parseWorkspace,
  plantumlFormat,
  plantumlWrites,
  serializeWorkspace,
  validateWorkspace,
  viewsOf,
} from '../../index'
import type { Interaction, Workspace, WorkspaceEvent } from '../../index'

// A UML communication diagram (UML 7/15, J112): the interaction of a sequence diagram (J107)
// drawn as boxes and links. The interaction is the workspace's, by its id; a sequence diagram and
// a communication diagram are two views that show it.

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

describe('the numbers of a communication diagram (J112)', () => {
  it('numbers a message inside the call its sender handles: 1, 1.1, 1.2; each operand of an alt starts from the same calls', () => {
    expect([...messageNumbers(checkout())]).toEqual([
      ['m1', '1'],
      ['m2', '1.1'],
      ['m3', '1.2'],
      ['m4', '1.3'],
    ])
  })

  it('goes as deep as the calls go, and back to the top after the last reply', () => {
    let i = three()
    i = addMessage(i, { kind: 'sync', from: 'Customer', to: 'Shop', text: 'placeOrder()' })
    i = addMessage(i, { kind: 'sync', from: 'Shop', to: 'Order', text: 'reserve()' })
    i = addMessage(i, { kind: 'reply', from: 'Order', to: 'Shop', text: 'reserved' })
    i = addMessage(i, { kind: 'async', from: 'Shop', to: 'Order', text: 'ship()' })
    i = addMessage(i, { kind: 'reply', from: 'Shop', to: 'Customer', text: 'confirmed' })
    i = addMessage(i, { kind: 'async', from: 'Customer', to: 'Shop', text: 'track()' })
    i = addMessage(i, { kind: 'async', from: 'Order', to: 'Order', text: 'tidy()' })
    expect([...messageNumbers(i).values()]).toEqual(['1', '1.1', '1.1.1', '1.2', '1.3', '2', '3'])
  })

  it('closes every call of a lifeline that is destroyed', () => {
    let i = three()
    i = addMessage(i, { kind: 'sync', from: 'Customer', to: 'Shop', text: 'a()' })
    i = addMessage(i, { kind: 'destroy', from: 'Customer', to: 'Shop', text: 'end' })
    i = addMessage(i, { kind: 'async', from: 'Shop', to: 'Order', text: 'late' })
    expect([...messageNumbers(i).values()]).toEqual(['1', '2', '3'])
  })
})

/** A workspace with the sequence diagram "Checkout" on the Overview, as J107 makes it. */
function shopping(): { ws: Workspace; sequence: string } {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'person', 'Customer')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Shop')
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'Shop', 'Uses')
  ws = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Checkout', lifelines: ['Customer'] })
  const sequence = ws.views.at(-1)!.id
  const events: WorkspaceEvent[] = [
    { type: 'objectAdded', view: sequence, kind: 'container', name: 'Order' },
    { type: 'messageAdded', view: sequence, kind: 'sync', from: 'Customer', to: 'Shop', text: 'placeOrder()' },
    { type: 'messageAdded', view: sequence, kind: 'create', from: 'Shop', to: 'Order', text: 'new' },
    { type: 'messageAdded', view: sequence, kind: 'reply', from: 'Shop', to: 'Customer', text: 'confirmed' },
    { type: 'messageAdded', view: sequence, kind: 'reply', from: 'Shop', to: 'Customer', text: 'refused' },
    { type: 'fragmentAdded', view: sequence, operator: 'alt', operands: [{ guard: 'paid', messages: ['m3'] }, { guard: 'else', messages: ['m4'] }] },
  ]
  for (const event of events) ws = applyEvent(ws, event)
  return { ws, sequence }
}

/** `shopping` with a communication diagram "Links" of its interaction. */
function linked(): { ws: Workspace; sequence: string; links: string; interaction: string } {
  const { ws: made, sequence } = shopping()
  const interaction = made.views.find((v) => v.id === sequence)!.interaction!
  const ws = applyEvent(made, { type: 'viewAdded', view: sequence, name: 'Links', copy: false, interaction })
  return { ws, sequence, links: ws.views.at(-1)!.id, interaction }
}

const lines = (ws: Workspace, viewId: string) => flowLines(ws, viewId).map((line) => [line.from, line.to, line.label])
const texts = (ws: Workspace, viewId: string) => interactionMessages(interactionOfView(ws, viewId)!).map((m) => m.text)

describe('one interaction, two views (J112)', () => {
  it('keeps the interaction in the workspace, by an id the sequence diagram names', () => {
    const { ws, sequence } = shopping()
    const id = ws.views.find((v) => v.id === sequence)!.interaction!
    expect(typeof id).toBe('string')
    expect(Object.keys(ws.interactions!)).toEqual([id])
    expect(interactionOfView(ws, sequence)).toBe(ws.interactions![id])
  })

  it('draws the interaction as a communication diagram: its lifelines its cards, one link per pair, each message numbered by nesting and arrowed towards its receiver', () => {
    const { ws, links, interaction } = linked()
    const view = ws.views.find((v) => v.id === links)!
    expect(view).toMatchObject({ name: 'Links', notation: 'umlCommunication', interaction })
    expect(view.connections).toEqual([])
    expect(Object.keys(view.positions).sort()).toEqual(['Customer', 'Order', 'Shop'])
    // A call and its replies travel along the one link between Customer and Shop (UML 2.5.1, 17.9).
    expect(lines(ws, links)).toEqual([
      ['Customer', 'Shop', '1: placeOrder() → / 1.2: confirmed ← / 1.3: refused ←'],
      ['Shop', 'Order', '1.1: new →'],
    ])
    expect(viewsOf(ws, links).at(-1)).toEqual({ id: links, name: 'Links', communication: true })
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('refuses a communication diagram of an interaction that is not there', () => {
    const { ws, sequence } = shopping()
    expect(applyEvent(ws, { type: 'viewAdded', view: sequence, name: 'Links', copy: false, interaction: 'nothing' })).toBe(ws)
  })

  it('shows an edit made in either view in the other', () => {
    const { ws, sequence, links } = linked()
    const added = applyEvent(ws, { type: 'messageAdded', view: links, kind: 'async', from: 'Customer', to: 'Shop', text: 'track()' })
    expect(texts(added, sequence)).toEqual(['placeOrder()', 'new', 'confirmed', 'refused', 'track()'])
    expect(lines(added, links)[0]).toEqual(['Customer', 'Shop', '1: placeOrder() → / 1.2: confirmed ← / 1.3: refused ← / 2: track() →'])
    const removed = applyEvent(added, { type: 'messageRemoved', view: sequence, message: 'm2' })
    expect(lines(removed, links)).toEqual([['Customer', 'Shop', '1: placeOrder() → / 1.1: confirmed ← / 1.2: refused ← / 2: track() →']])
    expect(describeEvent(ws, { type: 'messageAdded', view: links, kind: 'async', from: 'Customer', to: 'Shop', text: 'track()' })).toBe(
      'Added message 5 "track()" to the communication diagram "Links"',
    )
  })

  it('keeps the cards of both views to the lifelines: a box added to one is a lifeline on both, a card taken off one leaves both', () => {
    const { ws, sequence, links } = linked()
    const banked = applyEvent(ws, { type: 'objectAdded', view: links, kind: 'softwareSystem', name: 'Bank' })
    expect(interactionOfView(banked, sequence)!.lifelines.map((l) => l.object)).toEqual(['Customer', 'Order', 'Shop', 'Bank'])
    expect(Object.keys(banked.views.find((v) => v.id === sequence)!.positions)).toContain('Bank')
    const without = applyEvent(banked, { type: 'cardsRemoved', view: sequence, objects: ['Order'] })
    expect(Object.keys(without.views.find((v) => v.id === links)!.positions).sort()).toEqual(['Bank', 'Customer', 'Shop'])
    expect(lines(without, links)).toEqual([['Customer', 'Shop', '1: placeOrder() → / 1.1: confirmed ← / 1.2: refused ←']])
    expect(() => validateWorkspace(without)).not.toThrow()
  })

  it('keeps the interaction when the sequence diagram goes: it is the model\'s, the communication diagram still shows it', () => {
    const { ws, sequence, links, interaction } = linked()
    const gone = applyEvent(ws, { type: 'viewRemoved', view: sequence })
    expect(gone.views.some((v) => v.id === sequence)).toBe(false)
    expect(Object.keys(gone.interactions!)).toEqual([interaction])
    expect(lines(gone, links)).toHaveLength(2)
    expect(() => validateWorkspace(gone)).not.toThrow()
  })

  it('stays loadable, with the same cards on both views, after any changes made in either', () => {
    const { ws, sequence, links } = linked()
    const view = fc.constantFrom(sequence, links)
    const boxes = ['Customer', 'Shop', 'Order']
    const id = fc.constantFrom('m1', 'm2', 'm3', 'm4', 'm5', 'f1', 'f2')
    const event = fc.oneof(
      fc.record({ type: fc.constant('messageAdded' as const), view, kind: fc.constantFrom('sync', 'async', 'reply' as const), from: fc.constantFrom(...boxes), to: fc.constantFrom(...boxes), text: fc.constantFrom('a', '') }),
      fc.record({ type: fc.constant('messageRemoved' as const), view, message: id }),
      fc.record({ type: fc.constant('messageMoved' as const), view, message: id, position: fc.integer({ min: 0, max: 5 }) }),
      fc.record({ type: fc.constant('fragmentRemoved' as const), view, fragment: id }),
      fc.record({ type: fc.constant('cardsRemoved' as const), view, objects: fc.constantFrom(['Order'], ['Customer']) }),
      fc.record({ type: fc.constant('objectAdded' as const), view, kind: fc.constant('container' as const), name: fc.constantFrom('Bank', 'Stock') }),
      fc.record({ type: fc.constant('viewRemoved' as const), view }),
    )
    fc.assert(
      fc.property(fc.array(event, { maxLength: 10 }), (events) => {
        let now = ws
        for (const each of events) now = applyEvent(now, each as WorkspaceEvent)
        validateWorkspace(now)
        const lifelines = (viewId: string) => {
          const shown = now.views.find((v) => v.id === viewId)
          return shown && Object.keys(shown.positions).sort()
        }
        const [a, b] = [lifelines(sequence), lifelines(links)]
        if (a && b) expect(a).toEqual(b)
      }),
    )
  })
})

describe('the links of a communication diagram (J112)', () => {
  const link = () => {
    const { ws, links } = linked()
    return flowLines(ws, links)[0]!
  }

  it('lists the messages of both ways on the one link, in the order of the interaction', () => {
    const line = link()
    expect([line.from, line.to]).toEqual(['Customer', 'Shop'])
    expect(line.messages!.map((m) => [m.number, m.message.from, m.message.to])).toEqual([
      ['1', 'Customer', 'Shop'],
      ['1.2', 'Shop', 'Customer'],
      ['1.3', 'Shop', 'Customer'],
    ])
  })

  it('points each arrow at the receiver where the link is drawn: right or left, down or up', () => {
    const line = link()
    // Customer left of Shop: as the label says it by itself.
    expect(communicationLabel(line, { x: 0, y: 0 }, { x: 400, y: 40 })).toBe('1: placeOrder() → / 1.2: confirmed ← / 1.3: refused ←')
    // Customer right of Shop: the arrows turn round.
    expect(communicationLabel(line, { x: 400, y: 0 }, { x: 0, y: 40 })).toBe('1: placeOrder() ← / 1.2: confirmed → / 1.3: refused →')
    // One under the other: down and up.
    expect(communicationLabel(line, { x: 0, y: 0 }, { x: 40, y: 300 })).toBe('1: placeOrder() ↓ / 1.2: confirmed ↑ / 1.3: refused ↑')
    expect(communicationLabel(line, { x: 0, y: 300 }, { x: 40, y: 0 })).toBe('1: placeOrder() ↑ / 1.2: confirmed ↓ / 1.3: refused ↓')
  })

  it('has one link per pair of lifelines, whichever way the messages go, and every message on one', () => {
    const boxes = fc.constantFrom('Customer', 'Shop', 'Order')
    fc.assert(
      fc.property(fc.array(fc.record({ from: boxes, to: boxes, kind: fc.constantFrom('sync' as const, 'async' as const, 'reply' as const) }), { maxLength: 12 }), (sent) => {
        let i = three()
        for (const m of sent) i = addMessage(i, { ...m, text: 'm' })
        const drawn = communicationLines(i, () => true)
        const pairs = drawn.map((line) => [line.from, line.to].sort().join(' '))
        expect(new Set(pairs).size).toBe(pairs.length)
        expect(drawn.flatMap((line) => line.messages!.map((m) => m.message.id)).sort()).toEqual(interactionMessages(i).map((m) => m.id).sort())
      }),
    )
  })
})

describe('a communication diagram written (J112)', () => {
  it('gives the formats its boxes and numbered links, as a flow drawn in collaboration does', () => {
    const { ws, links } = linked()
    const diagram = diagramOfView(ws, links)
    expect(diagram).toMatchObject({ title: 'sd Links', notation: 'umlCommunication' })
    expect(diagram.interaction).toBeUndefined()
    expect(diagram.relationships.map((r) => [r.from, r.to, r.label])).toEqual([
      ['Customer', 'Shop', '1: placeOrder() → / 1.2: confirmed ← / 1.3: refused ←'],
      ['Shop', 'Order', '1.1: new →'],
    ])
  })

  it('writes PlantUML: a person as an actor, any other box as a rectangle, each link a plain line with its messages and their arrows', () => {
    const { ws, links } = linked()
    expect(plantumlWrites('umlCommunication')).toBe(true)
    expect(plantumlFormat.serialize(diagramOfView(ws, links))).toBe(
      [
        '@startuml',
        'title sd Links',
        'left to right direction',
        'actor Customer',
        'rectangle Shop',
        'rectangle Order',
        'Customer -- Shop : 1: placeOrder() → / 1.2: confirmed ← / 1.3: refused ←',
        'Shop -- Order : 1.1: new →',
        '@enduml',
        '',
      ].join('\n'),
    )
  })
})

describe('a communication diagram as a graph in D2 and Mermaid (#43)', () => {
  it('writes D2: a line each way a link carries messages, its arrow at the receiver, a message a row', () => {
    const { ws, links } = linked()
    const text = d2Format.serialize(diagramOfView(ws, links))
    expect(text).toContain('# UML communication diagram\n')
    expect(text).toContain('"Customer" -> "Shop": "1: placeOrder()"\n"Shop" -> "Customer": "1.2: confirmed\\n1.3: refused"\n"Shop" -> "Order": "1.1: new"\n')
    expect(text).not.toContain('→')
  })

  it('reads the D2 back as boxes and those lines', () => {
    const { ws, links } = linked()
    const read = d2Format.parse(d2Format.serialize(diagramOfView(ws, links)))
    expect(read.notation).toBe('umlCommunication')
    expect(read.relationships.map((r) => [r.from, r.to, r.label])).toEqual([
      ['Customer', 'Shop', '1: placeOrder()'],
      ['Shop', 'Customer', '1.2: confirmed\n1.3: refused'],
      ['Shop', 'Order', '1.1: new'],
    ])
  })

  it('writes Mermaid a flowchart: the lifelines as boxes, a line each way with its messages', () => {
    const { ws, links } = linked()
    // What a box does not draw (its kind) and what the lines cannot say are in comments (#44).
    expect(mermaidCommunicationFormat.serialize(diagramOfView(ws, links)).split('\n')).toEqual([
      'flowchart LR',
      '  accTitle: sd Links',
      expect.stringMatching(/^ {2}%% UML interaction \{.*\}$/),
      '  Customer["Customer"]',
      '  %% UML Customer {"kind":"person"}',
      '  Shop["Shop"]',
      '  %% UML Shop {"kind":"softwareSystem"}',
      '  Order["Order"]',
      '  %% UML Order {"kind":"container"}',
      '  Customer -->|"1: placeOrder()"| Shop',
      '  Shop -->|"1.2: confirmed<br>1.3: refused"| Customer',
      '  Shop -->|"1.1: new"| Order',
      '',
    ])
  })
})

describe('a workspace saved while the interaction was its view\'s (J107)', () => {
  it('loads with the interaction moved into the workspace, the view naming it', () => {
    const { ws, sequence } = shopping()
    const old = JSON.parse(serializeWorkspace(ws)) as Record<string, unknown> & { views: Record<string, unknown>[]; interactions?: Record<string, unknown> }
    const id = ws.views.find((v) => v.id === sequence)!.interaction!
    const saved = { ...old, views: old.views.map((v) => (v.id === sequence ? { ...v, interaction: old.interactions![id] } : v)) }
    delete (saved as { interactions?: unknown }).interactions
    const loaded = parseWorkspace(JSON.stringify(saved))
    const named = loaded.views.find((v) => v.id === sequence)!.interaction!
    expect(typeof named).toBe('string')
    expect(loaded.interactions![named]).toEqual(ws.interactions![id])
    expect(texts(loaded, sequence)).toEqual(['placeOrder()', 'new', 'confirmed', 'refused'])
  })
})

// A communication diagram's D2 and Mermaid read back as an interaction (#44): the lines say each
// message's number, sender, receiver and text; a comment, which neither tool draws, says what they
// cannot (the lifelines in order, each message's kind and operation, the fragments around them).
describe('a communication diagram read back from D2 and Mermaid (#44)', () => {
  /** `linked` with the call naming its operation, and a loop around a message of its own. */
  function ordering(): { ws: Workspace; links: string } {
    const { ws: made, sequence, links } = linked()
    let ws = applyEvent(made, { type: 'messageEdited', view: sequence, message: 'm1', operation: 'placeOrder' })
    ws = applyEvent(ws, { type: 'messageAdded', view: sequence, kind: 'async', from: 'Customer', to: 'Shop', text: 'track()' })
    ws = applyEvent(ws, { type: 'fragmentAdded', view: sequence, operator: 'loop', operands: [{ guard: 'every day', messages: ['m5'] }] })
    return { ws, links }
  }
  const OUTLINE = {
    lifelines: ['Customer', 'Order', 'Shop'],
    fragments: [
      { message: '1', kind: 'sync', operation: 'placeOrder' },
      { message: '1.1', kind: 'create' },
      { operator: 'alt', operands: [{ guard: 'paid', fragments: [{ message: '1.2', kind: 'reply' }] }, { guard: 'else', fragments: [{ message: '1.3', kind: 'reply' }] }] },
      { operator: 'loop', operands: [{ guard: 'every day', fragments: [{ message: '2', kind: 'async' }] }] },
    ],
  }
  /** The interaction as the file gives it: by the ids of its elements, its messages and fragments numbered anew. */
  const READ: Interaction = {
    lifelines: [{ object: 'Customer' }, { object: 'Order' }, { object: 'Shop' }],
    fragments: [
      { id: 'm1', kind: 'sync', from: 'Customer', to: 'Shop', text: 'placeOrder()', operation: 'placeOrder' },
      { id: 'm2', kind: 'create', from: 'Shop', to: 'Order', text: 'new' },
      { id: 'f1', operator: 'alt', operands: [{ guard: 'paid', fragments: [{ id: 'm3', kind: 'reply', from: 'Shop', to: 'Customer', text: 'confirmed' }] }, { guard: 'else', fragments: [{ id: 'm4', kind: 'reply', from: 'Shop', to: 'Customer', text: 'refused' }] }] },
      { id: 'f2', operator: 'loop', operands: [{ guard: 'every day', fragments: [{ id: 'm5', kind: 'async', from: 'Customer', to: 'Shop', text: 'track()' }] }] },
    ],
  }

  it('writes in D2 a comment with what the lines cannot say: the lifelines in order, each message by its number with its kind and operation, the fragments', () => {
    const { ws, links } = ordering()
    const text = d2Format.serialize(diagramOfView(ws, links))
    expect(text).toContain(`\n# UML interaction ${JSON.stringify(OUTLINE)}\n`)
    // The lines draw what they drew.
    expect(text).toContain('"Customer" -> "Shop": "1: placeOrder()\\n2: track()"\n')
  })

  it('reads the D2 back as the interaction, by the ids of its elements, and as those boxes and lines', () => {
    const { ws, links } = ordering()
    const read = d2Format.parse(d2Format.serialize(diagramOfView(ws, links)))
    expect(read.notation).toBe('umlCommunication')
    expect(read.title).toBe('sd Links')
    expect(read.interaction).toEqual(READ)
    expect(read.relationships.map((r) => [r.from, r.to])).toEqual([['Customer', 'Shop'], ['Shop', 'Customer'], ['Shop', 'Order']])
  })

  it('writes in Mermaid the same comment and its title as an accessible title, neither of them drawn, and reads them back', () => {
    const { ws, links } = ordering()
    const text = mermaidCommunicationFormat.serialize(diagramOfView(ws, links))
    expect(text.startsWith(`flowchart LR\n  accTitle: sd Links\n  %% UML interaction ${JSON.stringify(OUTLINE)}\n`)).toBe(true)
    const read = mermaidCommunicationFormat.parse!(text)
    expect(read.notation).toBe('umlCommunication')
    expect(read.title).toBe('sd Links')
    expect(read.interaction).toEqual(READ)
  })

  it('keeps in Mermaid the kind and the UML of a lifeline, which its box does not draw', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'person', 'Ann')
    ws = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Objects', lifelines: ['Ann'] })
    const sequence = ws.views.at(-1)!.id
    ws = applyEvent(ws, { type: 'objectAdded', view: sequence, kind: 'box', name: 'order', details: { uml: { metaclass: 'InstanceSpecification', classifier: 'Order' } } })
    ws = applyEvent(ws, { type: 'messageAdded', view: sequence, kind: 'sync', from: 'Ann', to: 'order', text: 'pay()' })
    ws = applyEvent(ws, { type: 'viewAdded', view: sequence, name: 'Objects links', copy: false, interaction: ws.views.find((v) => v.id === sequence)!.interaction! })
    const text = mermaidCommunicationFormat.serialize(diagramOfView(ws, ws.views.at(-1)!.id))
    expect(text).toContain('  %% UML Ann {"kind":"person"}\n')
    expect(text).toContain('  %% UML order {"uml":{"metaclass":"InstanceSpecification","classifier":"Order"}}\n')
    const read = mermaidCommunicationFormat.parse!(text)
    expect(read.elements).toEqual([
      { id: 'Ann', kind: 'person', name: 'Ann' },
      { id: 'order', kind: 'box', name: 'order', uml: { metaclass: 'InstanceSpecification', classifier: 'Order' } },
    ])
  })

  it('reads a file without the comment as before: boxes and lines, no interaction', () => {
    const text = 'flowchart LR\n  A["A"]\n  B["B"]\n  A -->|"1: go()"| B\n'
    expect(mermaidCommunicationFormat.parse!(text).interaction).toBeUndefined()
    const { ws, links } = linked()
    const d2 = d2Format.serialize(diagramOfView(ws, links)).replace(/^# UML interaction .*\n/m, '')
    expect(d2Format.parse(d2).interaction).toBeUndefined()
  })

  it('refuses a comment that names a message no line carries, or a lifeline that is no box', () => {
    const { ws, links } = ordering()
    const text = d2Format.serialize(diagramOfView(ws, links))
    expect(() => d2Format.parse(text.replace('"message":"1.1"', '"message":"7"'))).toThrow(/7/)
    expect(() => d2Format.parse(text.replace('"lifelines":["Customer"', '"lifelines":["Nobody"'))).toThrow(/Nobody/)
  })

  it('imported on a view that is no drawing of an interaction, is a communication diagram of its own named after the file, which draws the same', () => {
    const { ws, links } = ordering()
    const diagram = d2Format.parse(d2Format.serialize(diagramOfView(ws, links)))
    const fresh = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Elsewhere')
    expect(describeEvent(fresh, { type: 'diagramImported', view: ROOT_VIEW_ID, diagram })).toBe('Imported the communication diagram "Links"')
    const imported = applyEvent(fresh, { type: 'diagramImported', view: ROOT_VIEW_ID, diagram })
    const made = imported.views.at(-1)!
    expect(made).toMatchObject({ name: 'Links', notation: 'umlCommunication' })
    expect(lines(imported, made.id)).toEqual(lines(ws, links))
    expect(interactionMessages(interactionOfView(imported, made.id)!).map((m) => [m.kind, m.text, m.operation])).toEqual([
      ['sync', 'placeOrder()', 'placeOrder'],
      ['create', 'new', undefined],
      ['reply', 'confirmed', undefined],
      ['reply', 'refused', undefined],
      ['async', 'track()', undefined],
    ])
    expect(() => validateWorkspace(imported)).not.toThrow()
  })

  it('imported on a communication diagram, goes into its interaction, after what it has', () => {
    const { ws, links } = linked()
    const diagram = mermaidCommunicationFormat.parse!(mermaidCommunicationFormat.serialize(diagramOfView(ws, links)))
    const imported = applyEvent(ws, { type: 'diagramImported', view: links, diagram })
    expect(imported.views).toHaveLength(ws.views.length)
    expect(texts(imported, links)).toEqual(['placeOrder()', 'new', 'confirmed', 'refused', 'placeOrder()', 'new', 'confirmed', 'refused'])
  })

  it('exports, imports and exports again the same text, in D2 and in Mermaid, for any interaction', () => {
    const boxes = ['Customer', 'Shop', 'Order'] as const
    const message = fc.record({
      kind: fc.constantFrom('sync', 'async', 'reply', 'create', 'destroy' as const),
      from: fc.constantFrom(...boxes),
      to: fc.constantFrom(...boxes),
      text: fc.constantFrom('a()', 'b', 'c d'),
      operation: fc.option(fc.constantFrom('a', 'pay'), { nil: undefined }),
    })
    const around = fc.option(fc.record({ operator: fc.constantFrom('alt', 'opt', 'loop', 'par' as const), first: fc.nat(5), count: fc.integer({ min: 1, max: 2 }) }), { nil: undefined })
    const roundTrip = (ws: Workspace, view: string, write: (w: Workspace, v: string) => string, read: (text: string) => ReturnType<typeof d2Format.parse>) => {
      const text = write(ws, view)
      const imported = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read(text) })
      return [text, write(imported, imported.views.at(-1)!.id)]
    }
    fc.assert(
      fc.property(fc.array(message, { minLength: 1, maxLength: 7 }), around, (sent, fragment) => {
        let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'person', 'Customer')
        ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Shop')
        ws = addObject(ws, ROOT_VIEW_ID, 'container', 'Order')
        ws = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Any', lifelines: [...boxes] })
        const sequence = ws.views.at(-1)!.id
        for (const m of sent) ws = applyEvent(ws, { type: 'messageAdded', view: sequence, ...m })
        const ids = interactionMessages(interactionOfView(ws, sequence)!).map((m) => m.id)
        if (fragment) {
          const messages = ids.slice(fragment.first, fragment.first + fragment.count)
          if (messages.length > 0) ws = applyEvent(ws, { type: 'fragmentAdded', view: sequence, operator: fragment.operator, operands: [{ guard: 'g', messages }] })
        }
        ws = applyEvent(ws, { type: 'viewAdded', view: sequence, name: 'Any links', copy: false, interaction: ws.views.find((v) => v.id === sequence)!.interaction! })
        const links = ws.views.at(-1)!.id
        const [d2, d2Again] = roundTrip(ws, links, (w, v) => d2Format.serialize(diagramOfView(w, v)), (text) => d2Format.parse(text))
        expect(d2Again).toBe(d2)
        const [mermaid, mermaidAgain] = roundTrip(ws, links, (w, v) => mermaidCommunicationFormat.serialize(diagramOfView(w, v)), (text) => mermaidCommunicationFormat.parse!(text))
        expect(mermaidAgain).toBe(mermaid)
      }),
      { numRuns: 60 },
    )
  })
})
