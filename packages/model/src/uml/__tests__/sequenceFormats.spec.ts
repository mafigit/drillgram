import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  DiagramFormatError,
  addFragment,
  addMessage,
  interactionLayout,
  isSequenceDiagram,
  mermaidSequenceFormat,
  plantumlFormat,
  sequenceDiagramAsD2,
  validateDiagram,
} from '../../index'
import type { Diagram, Interaction, InteractionFragment } from '../../index'

/** J107's interaction: a call, a create, and two replies in an `alt`. */
function checkout(): Interaction {
  let i: Interaction = { lifelines: [{ object: 'Customer' }, { object: 'Shop' }, { object: 'Order' }], fragments: [] }
  i = addMessage(i, { kind: 'sync', from: 'Customer', to: 'Shop', text: 'placeOrder()' })
  i = addMessage(i, { kind: 'create', from: 'Shop', to: 'Order', text: 'new' })
  i = addMessage(i, { kind: 'reply', from: 'Shop', to: 'Customer', text: 'confirmed' })
  i = addMessage(i, { kind: 'reply', from: 'Shop', to: 'Customer', text: 'refused' })
  return addFragment(i, 'alt', [
    { guard: 'paid', messages: ['m3'] },
    { guard: 'else', messages: ['m4'] },
  ])
}

function diagram(interaction = checkout()): Diagram {
  return {
    level: 'context',
    title: 'sd Checkout',
    elements: [
      { id: 'Customer', kind: 'person', name: 'Customer' },
      { id: 'Shop', kind: 'softwareSystem', name: 'Shop' },
      { id: 'Order', kind: 'container', name: 'Order' },
    ],
    relationships: [],
    notation: 'umlSequence',
    interaction,
  }
}

const CARD = { width: 220, height: 120 }
const measure = (text: string) => ({ width: text.length * 7, height: 20 })

describe('the layout of a sequence diagram (J107)', () => {
  const laid = interactionLayout({ lifelines: ['Customer', 'Shop', 'Order'].map((id) => ({ id, size: CARD })), interaction: checkout() }, measure)

  it('puts the heads side by side, the messages in rows top to bottom', () => {
    expect(laid.order).toEqual(['Customer', 'Shop', 'Order'])
    expect(laid.cards.Customer!.y).toBe(0)
    expect(laid.cards.Customer!.x + CARD.width).toBeLessThan(laid.cards.Shop!.x)
    const ys = laid.messages.map((m) => m.y)
    expect([...ys].sort((a, b) => a - b)).toEqual(ys)
    expect(new Set(ys).size).toBe(4)
    expect(laid.messages.map((m) => m.direction)).toEqual(['right', 'right', 'left', 'left'])
  })

  it('stands a created head at its message, and ends that arrow at the head', () => {
    const create = laid.messages[1]!
    const head = laid.cards.Order!
    expect(head.y + head.height / 2).toBe(create.y)
    expect(create.x2).toBe(head.x)
    expect(laid.lifelines.find((l) => l.id === 'Order')!.top).toBe(head.y + head.height)
  })

  it('derives an activation from a call to its reply', () => {
    expect(laid.activations).toHaveLength(1)
    const [bar] = laid.activations
    expect(bar!.lifeline).toBe('Shop')
    expect(bar!.box.y).toBe(laid.messages[0]!.y)
    expect(bar!.box.y + bar!.box.height).toBe(laid.messages[2]!.y)
    // The call ends at the bar, not at the lifeline.
    expect(laid.messages[0]!.x2).toBe(bar!.box.x)
  })

  it('draws a fragment around its rows and lifelines, an operand per guard', () => {
    const [alt] = laid.fragments
    expect(alt).toMatchObject({ id: 'f1', operator: 'alt', depth: 0 })
    expect(alt!.box.y).toBeGreaterThan(laid.messages[1]!.y)
    expect(alt!.box.y + alt!.box.height).toBeGreaterThan(laid.messages[3]!.y)
    expect(alt!.box.x).toBeLessThan(laid.lifelines[0]!.x)
    expect(alt!.box.x + alt!.box.width).toBeGreaterThan(laid.lifelines[1]!.x)
    expect(alt!.operands.map((o) => o.guard)).toEqual(['paid', 'else'])
    expect(alt!.operands[1]!.top).toBeGreaterThan(laid.messages[2]!.y)
    expect(alt!.operands[1]!.top).toBeLessThan(laid.messages[3]!.y)
  })

  it('ends a destroyed lifeline at its destroy, with a cross', () => {
    const gone = addMessage(checkout(), { kind: 'destroy', from: 'Shop', to: 'Order', text: 'done' })
    const destroyed = interactionLayout({ lifelines: ['Customer', 'Shop', 'Order'].map((id) => ({ id, size: CARD })), interaction: gone }, measure)
    expect(destroyed.lifelines.find((l) => l.id === 'Order')).toMatchObject({ bottom: destroyed.messages.at(-1)!.y, destroyed: true })
  })
})

describe('a sequence diagram written (J107)', () => {
  it('is Mermaid\'s sequenceDiagram, both ways', () => {
    const text = mermaidSequenceFormat.serialize(diagram())
    expect(text).toBe(
      [
        '---',
        'title: "sd Checkout"',
        '---',
        'sequenceDiagram',
        '  actor Customer as Customer',
        '  participant Shop as Shop',
        '  Customer->>Shop: placeOrder()',
        '  create participant Order as Order',
        '  Shop->>Order: new',
        '  alt paid',
        '    Shop-->>Customer: confirmed',
        '  else else',
        '    Shop-->>Customer: refused',
        '  end',
        '',
      ].join('\n'),
    )
    expect(isSequenceDiagram(text)).toBe(true)
    const read = mermaidSequenceFormat.parse(text)
    expect(read.interaction).toEqual(checkout())
    expect(read.elements.map((e) => [e.id, e.kind])).toEqual([
      ['Customer', 'person'],
      ['Shop', 'box'],
      ['Order', 'box'],
    ])
    expect(mermaidSequenceFormat.serialize(read)).toBe(text)
  })

  it('reads what Mermaid writes besides: activations, other arrows, boxes, a ref as a note', () => {
    const read = mermaidSequenceFormat.parse(
      [
        'sequenceDiagram',
        '  autonumber',
        '  box Shop side',
        '  participant A as Alice #35;1',
        '  end',
        '  A->>+B: hello',
        '  B--)A: later',
        '  activate A',
        '  A-)B: fire',
        '  Note over A,B: ref Pay',
        '  Note right of A: only a note',
        '  par first',
        '    A->B: one',
        '  and second',
        '    loop each',
        '      B-->A: two',
        '    end',
        '  end',
        '  destroy B',
        '  A-xB: bye',
      ].join('\n'),
    )
    expect(read.elements.map((e) => e.name)).toEqual(['Alice #1', 'B'])
    const shape = (items: readonly InteractionFragment[]): unknown[] =>
      items.map((f) => ('kind' in f ? `${f.kind} ${f.text}` : { [f.operator]: f.operator === 'ref' ? f.text : f.operands.map((o) => [o.guard, ...shape(o.fragments)]) }))
    expect(shape(read.interaction!.fragments)).toEqual([
      'sync hello',
      'reply later',
      'async fire',
      { ref: 'Pay' },
      { par: [['first', 'sync one'], ['second', { loop: [['each', 'reply two']] }]] },
      'destroy bye',
    ])
  })

  it('refuses what it cannot read, with its line', () => {
    expect(() => mermaidSequenceFormat.parse('flowchart TD')).toThrow(DiagramFormatError)
    expect(() => mermaidSequenceFormat.parse('sequenceDiagram\n  alt x\n  A->>B: hi')).toThrow(/without its end/)
    try {
      mermaidSequenceFormat.parse('sequenceDiagram\n  A =) B')
    } catch (error) {
      expect((error as DiagramFormatError).line).toBe(2)
    }
  })

  it('round-trips any interaction Mermaid can say', () => {
    const lifelines = ['A', 'B', 'C']
    const message = fc.record({
      kind: fc.constantFrom('sync', 'async', 'reply' as const),
      from: fc.constantFrom(...lifelines),
      to: fc.constantFrom(...lifelines),
      text: fc.stringMatching(/^[A-Za-z][A-Za-z ()#;]{0,10}[A-Za-z)]$/),
    })
    fc.assert(
      fc.property(fc.array(message, { minLength: 1, maxLength: 6 }), fc.constantFrom('alt', 'opt', 'loop', 'par', 'critical', 'break' as const), (messages, operator) => {
        let i: Interaction = { lifelines: lifelines.map((object) => ({ object })), fragments: [] }
        for (const m of messages) i = addMessage(i, m)
        i = addFragment(i, operator, [{ guard: 'when', messages: ['m1'] }])
        const written = mermaidSequenceFormat.serialize({ level: 'context', title: 'T', elements: lifelines.map((id) => ({ id, kind: 'box' as const, name: id })), relationships: [], notation: 'umlSequence', interaction: i })
        const read = mermaidSequenceFormat.parse(written)
        expect(read.interaction).toEqual(i)
        expect(mermaidSequenceFormat.serialize(read)).toBe(written)
      }),
    )
  })

  it('is PlantUML\'s sequence diagram, with the activations the messages make', () => {
    expect(plantumlFormat.serialize(diagram())).toBe(
      [
        '@startuml',
        'title sd Checkout',
        'actor Customer',
        'participant Shop',
        'Customer -> Shop : placeOrder()',
        'activate Shop',
        'create Order',
        'Shop --> Order : new',
        'alt paid',
        '  Shop --> Customer : confirmed',
        '  deactivate Shop',
        'else else',
        '  Shop --> Customer : refused',
        'end',
        '@enduml',
        '',
      ].join('\n'),
    )
  })

  it('is D2\'s sequence_diagram, its fragments as groups', () => {
    const d2 = sequenceDiagramAsD2(diagram(addFragment(checkout(), 'ref', [], { text: 'Pay', covers: ['Shop'] })))
    expect(d2).toContain('  shape: sequence_diagram\n  "Customer": "Customer" {shape: person}\n  "Shop": "Shop"\n  "Order": "Order"\n')
    expect(d2).toContain('  "Customer" -> "Shop": "placeOrder()"\n')
    expect(d2).toContain('  "Shop" -> "Order": "«create» new" {style.stroke-dash: 3}\n')
    expect(d2).toContain('  "f1": {\n    label: "alt"\n    "f1_1": {\n      label: "[paid]"\n      "Shop" -> "Customer": "confirmed" {style.stroke-dash: 3}\n    }\n')
    expect(d2).toContain('  "Shop"."f2": "ref Pay"\n')
  })

  it('is checked as a diagram: its lifelines are its elements', () => {
    expect(() => validateDiagram({ ...diagram(), elements: diagram().elements.slice(0, 2) })).toThrow(/interaction/)
  })
})
