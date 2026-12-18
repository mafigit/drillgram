import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { leftOutCounted, listed, textReportText } from '../importReport'
import type { Diagram } from '../model'

const diagram = (boxes: number, connections: number, frames = 0): Diagram => ({
  level: 'context',
  elements: Array.from({ length: boxes }, (_, at) => ({ id: `b${at}`, kind: 'box' as const, name: `B${at}` })),
  relationships: Array.from({ length: connections }, () => ({ from: 'b0', to: 'b1' })),
  ...(frames > 0 && { frames: Array.from({ length: frames }, (_, at) => ({ id: `f${at}`, name: `F${at}`, members: [] })) }),
})

describe('what a text import brought and left out, in words', () => {
  it('says what came in, laid out by Drillgram, and that nothing was left out', () => {
    expect(textReportText({ diagram: diagram(3, 2), left: [] })).toBe('3 boxes and 2 connections came in, laid out by Drillgram. Nothing was left out.')
    expect(textReportText({ diagram: diagram(1, 0), left: [] })).toBe('1 box came in, laid out by Drillgram. Nothing was left out.')
    expect(textReportText({ diagram: diagram(2, 1, 1), left: [] })).toBe('2 boxes, 1 connection and 1 frame came in, laid out by Drillgram. Nothing was left out.')
  })

  it('lists what was left out, each counted, in the order the reader found them', () => {
    const left = [leftOutCounted(2, 'click action', 'click actions'), leftOutCounted(1, 'note', 'notes'), 'the direction "LR"']
    expect(textReportText({ diagram: diagram(2, 1), left })).toBe(
      '2 boxes and 1 connection came in, laid out by Drillgram. Left out: 2 click actions, 1 note and the direction "LR".',
    )
  })

  it('separates the things it lists with semicolons when one of them holds a comma', () => {
    expect(listed(['1 thick arrow, drawn plain', '2 click actions', '1 icon'])).toBe('1 thick arrow, drawn plain; 2 click actions; and 1 icon')
    expect(listed(['1 icon', '1 thick arrow, drawn plain'])).toBe('1 icon; and 1 thick arrow, drawn plain')
    expect(listed(['1 thick arrow, drawn plain'])).toBe('1 thick arrow, drawn plain')
    expect(listed(['1 icon', '2 notes', 'the direction "LR"'])).toBe('1 icon, 2 notes and the direction "LR"')
  })

  it('lists any things so that each can be told back from the list', () => {
    const thing = fc.stringMatching(/^[a-z]+(?:,? [a-z]+){0,3}$/).filter((said) => !/\band\b/.test(said))
    fc.assert(
      fc.property(fc.array(thing, { minLength: 2, maxLength: 6 }), (things) => {
        const said = listed(things)
        const separator = things.some((one) => one.includes(',')) ? '; ' : ', '
        const [init, last] = [said.slice(0, said.lastIndexOf(`${separator === '; ' ? '; ' : ' '}and `)), said.slice(said.lastIndexOf(' and ') + 5)]
        expect([...init.split(separator), last]).toEqual(things)
      }),
    )
  })

  it('says where the file placed its boxes, when it did', () => {
    const placed: Diagram = { ...diagram(2, 0), layout: { boxes: { b0: { x: 0, y: 0, width: 10, height: 10 } }, lines: [] } }
    expect(textReportText({ diagram: placed, left: [] })).toBe('2 boxes came in, each where the file has it. Nothing was left out.')
  })

  it('says how many boxes are kept as drawn', () => {
    const drawn: Diagram = { ...diagram(2, 0), elements: [{ id: 'a', kind: 'box', name: 'A', svg: { width: 10, height: 10, parts: [] } }, { id: 'b', kind: 'box', name: 'B' }] }
    expect(textReportText({ diagram: drawn, left: [] })).toBe(
      '2 boxes came in, laid out by Drillgram. 1 box is kept as drawn, marked red until it is converted to a Drillgram shape. Nothing was left out.',
    )
  })

  it('counts the messages of a sequence diagram, those in its fragments too', () => {
    const sequence: Diagram = {
      ...diagram(2, 0),
      notation: 'umlSequence',
      interaction: {
        lifelines: [{ object: 'b0' }, { object: 'b1' }],
        fragments: [
          { id: 'm1', kind: 'sync', from: 'b0', to: 'b1', text: 'hello' },
          { id: 'f1', operator: 'opt', operands: [{ fragments: [{ id: 'm2', kind: 'reply', from: 'b1', to: 'b0', text: 'hi' }] }] },
        ],
      },
    }
    expect(textReportText({ diagram: sequence, left: [] })).toBe('2 boxes and 2 messages came in, laid out by Drillgram. Nothing was left out.')
  })

  it('counts nothing that is not there', () => {
    expect(leftOutCounted(0, 'note', 'notes')).toBeUndefined()
    expect(textReportText({ diagram: diagram(1, 0), left: [leftOutCounted(0, 'note', 'notes')] })).toBe('1 box came in, laid out by Drillgram. Nothing was left out.')
  })
})
