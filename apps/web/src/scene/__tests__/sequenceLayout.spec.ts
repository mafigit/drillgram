import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { sequenceLayout } from '../sequenceLayout'
import type { SequenceInput } from '../sequenceLayout'

// A flow drawn as a sequence diagram (J97; c4model.com and the book, ch. 7): the participants left
// to right at the top, a lifeline under each, the steps top to bottom as horizontal arrows.

const card = { width: 220, height: 120 }
/** Every character is 7 px wide; a label one line high. */
const label = (text: string) => ({ width: text.length * 7 + 12, height: 22 })

const CHECKOUT: SequenceInput = {
  participants: [
    { id: 'Customer', size: card, inside: false },
    { id: 'WebApp', size: card, inside: true },
    { id: 'API', size: card, inside: true },
  ],
  messages: [
    { id: 's1', from: 'Customer', to: 'WebApp', label: '1. Submits the cart [HTTPS]', reply: false },
    { id: 's2', from: 'WebApp', to: 'API', label: '2. Places the order', reply: false },
    { id: 's3', from: 'API', to: 'WebApp', label: '3. Returns the order id', reply: true },
  ],
}

describe('sequenceLayout', () => {
  it('puts the participants in a row at the top, in their order, each with a lifeline from its card down past the last step', () => {
    const at = sequenceLayout(CHECKOUT, label)
    const [customer, webApp, api] = ['Customer', 'WebApp', 'API'].map((id) => at.cards[id]!)
    expect(customer!.y).toBe(webApp!.y)
    expect(webApp!.y).toBe(api!.y)
    expect(customer!.x + customer!.width).toBeLessThan(webApp!.x)
    expect(webApp!.x + webApp!.width).toBeLessThan(api!.x)
    expect(at.lifelines.map((line) => line.id)).toEqual(['Customer', 'WebApp', 'API'])
    for (const line of at.lifelines) {
      const of = at.cards[line.id]!
      expect(line.x).toBe(of.x + of.width / 2)
      expect(line.top).toBe(of.y + of.height)
      expect(line.bottom).toBeGreaterThan(Math.max(...at.messages.map((m) => m.y)))
    }
  })

  it('draws the steps top to bottom, from lifeline to lifeline, their labels over them and between their ends', () => {
    const at = sequenceLayout(CHECKOUT, label)
    const x = (id: string) => at.lifelines.find((line) => line.id === id)!.x
    expect(at.messages.map((m) => m.id)).toEqual(['s1', 's2', 's3'])
    for (let i = 1; i < at.messages.length; i++) expect(at.messages[i]!.y).toBeGreaterThan(at.messages[i - 1]!.y)
    expect(at.messages[0]).toMatchObject({ x1: x('Customer'), x2: x('WebApp'), direction: 'right', reply: false })
    expect(at.messages[2]).toMatchObject({ x1: x('API'), x2: x('WebApp'), direction: 'left', reply: true })
    for (const m of at.messages) {
      const size = label(m.label)
      expect(m.labelBox.y + m.labelBox.height).toBeLessThanOrEqual(m.y)
      expect(m.labelBox.x).toBeGreaterThanOrEqual(Math.min(m.x1, m.x2))
      expect(m.labelBox.x + m.labelBox.width).toBeLessThanOrEqual(Math.max(m.x1, m.x2))
      expect(m.labelBox.width).toBe(size.width)
    }
    expect(at.messages[0]!.y).toBeGreaterThan(at.cards.Customer!.y + card.height)
  })

  it('makes room between lifelines for the longest label between them', () => {
    const long = '1. Submits the cart with every item in it, and the address to send it to [HTTPS]'
    const at = sequenceLayout({ ...CHECKOUT, messages: [{ ...CHECKOUT.messages[0]!, label: long }] }, label)
    const [from, to] = [at.lifelines[0]!.x, at.lifelines[1]!.x]
    expect(to - from).toBeGreaterThanOrEqual(label(long).width)
  })

  it('draws a boundary around the participants inside the box, side by side, and leaves the others out', () => {
    const mixed: SequenceInput = {
      participants: [
        { id: 'WebApp', size: card, inside: true },
        { id: 'Customer', size: card, inside: false },
        { id: 'API', size: card, inside: true },
      ],
      messages: [],
    }
    const at = sequenceLayout(mixed, label)
    expect(at.order).toEqual(['WebApp', 'API', 'Customer'])
    const frame = at.boundary!
    for (const id of ['WebApp', 'API']) {
      const of = at.cards[id]!
      expect(of.x).toBeGreaterThan(frame.x)
      expect(of.x + of.width).toBeLessThan(frame.x + frame.width)
      expect(of.y).toBeGreaterThan(frame.y)
    }
    const customer = at.cards.Customer!
    expect(customer.x).toBeGreaterThan(frame.x + frame.width)
    expect(frame.y + frame.height).toBeGreaterThanOrEqual(at.lifelines[0]!.bottom)
    expect(sequenceLayout({ ...mixed, participants: mixed.participants.map((p) => ({ ...p, inside: false })) }, label).boundary).toBeUndefined()
  })

  it('never puts two cards over each other nor a step out of order, whatever the steps', () => {
    const ids = ['a', 'b', 'c', 'd']
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.nat(3), fc.nat(3), fc.string({ maxLength: 60 }), fc.boolean()), { maxLength: 12 }),
        fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
        (steps, inside) => {
          const input: SequenceInput = {
            participants: ids.map((id, i) => ({ id, size: card, inside: inside[i]! })),
            messages: steps.filter(([a, b]) => a !== b).map(([a, b, text, reply], i) => ({ id: `s${i}`, from: ids[a]!, to: ids[b]!, label: text, reply })),
          }
          const at = sequenceLayout(input, label)
          const xs = at.order.map((id) => at.cards[id]!)
          for (let i = 1; i < xs.length; i++) expect(xs[i]!.x).toBeGreaterThanOrEqual(xs[i - 1]!.x + xs[i - 1]!.width)
          for (let i = 1; i < at.messages.length; i++) expect(at.messages[i]!.y).toBeGreaterThan(at.messages[i - 1]!.y)
          for (const m of at.messages) expect(Math.abs(m.x2 - m.x1)).toBeGreaterThanOrEqual(m.labelBox.width)
        },
      ),
    )
  })
})
