import { describe, expect, it } from 'vitest'
import type { CardData } from '../../../scene/cards'
import { pressedTwice } from '../pressedTwice'

const card = (more: object = {}) => ({ name: 'Shop', kind: 'softwareSystem', external: false, opens: true, context: false, parts: 0, icons: [], leavable: false, ...more }) as unknown as CardData
const free = { name: false, locked: false }

describe('a second press on a card', () => {
  it('opens a box with parts, on its name too and locked too, but no sign of a state machine', () => {
    for (const on of [free, { name: true, locked: false }, { name: true, locked: true }]) expect(pressedTwice(card({ parts: 2 }), on)).toBe('open')
    expect(pressedTwice(card({ parts: 2, opens: false }), free)).toBe('write')
    expect(pressedTwice(card({ parts: 2, uml: { metaclass: 'Pseudostate' } }), free)).not.toBe('open')
  })

  it('writes its name on the name, else its text, a note\'s too, and nothing where it is locked', () => {
    expect(pressedTwice(card(), { name: true, locked: false })).toBe('rename')
    expect(pressedTwice(card(), free)).toBe('write')
    expect(pressedTwice(card({ shape: 'stickyNote', opens: false }), free)).toBe('write')
    for (const name of [true, false]) expect(pressedTwice(card(), { name, locked: true })).toBeUndefined()
  })

  it('opens the form where what it says is written there: another workspace\'s box, on its name too, a table, what UML and SysML draw', () => {
    for (const name of [true, false]) expect(pressedTwice(card({ linkedFrom: 'Bank' }), { name, locked: false })).toBe('form')
    const inForm = [{ shape: 'table' }, { uml: { metaclass: 'Class' } }, { uml: { metaclass: 'InstanceSpecification' } }, { uml: { metaclass: 'DecisionNode' } }, { uml: { metaclass: 'Constraint', specification: 'a > b' } }, { sysml: { metaclass: 'PartUsage' } }, { sysml: { metaclass: 'ForkNode' } }]
    for (const data of inForm) {
      expect(pressedTwice(card(data), free), JSON.stringify(data)).toBe('form')
      expect(pressedTwice(card(data), { name: true, locked: false }), JSON.stringify(data)).toBe('rename')
    }
    // A shape of its own is what is drawn, and its text is written on it.
    for (const data of [{ uml: { metaclass: 'Class' } }, { uml: { metaclass: 'DecisionNode' } }, { sysml: { metaclass: 'PartUsage' } }]) expect(pressedTwice(card({ ...data, shape: 'cylinder' }), free), JSON.stringify(data)).toBe('write')
    // An action is a card as any other.
    expect(pressedTwice(card({ uml: { metaclass: 'CallBehaviorAction' } }), free)).toBe('write')
  })
})
