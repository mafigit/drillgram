import { describe, expect, it } from 'vitest'
import { flow, widestCluster } from '../textFlow'

// How much of a long text is measured to lay it out: a table's cell of an agent's longest text (20,000 characters)
// is laid out on the page's main thread, so the work grows with the text, not with its square (docs/agents/design.md).

const FONT = '400 10px Geist'
/** An em a letter, less where two stand together that are drawn closer; and how many letters it measured. */
function counting() {
  const measure = (text: string) => {
    measure.letters += text.length
    return text.length * 6 - (text.match(/AV/g)?.length ?? 0) * 2 + (text.match(/W/g)?.length ?? 0) * 4
  }
  measure.letters = 0
  return measure
}
const LONG = { words: 'pay the AV Web shop '.repeat(1000).trim(), 'one word': 'payAVshop'.repeat(2200) }

describe('a long text laid out', () => {
  it.each(Object.entries(LONG))('has its widest cluster found by measuring each letter a few dozen times, not each with all before it: %s', (_, text) => {
    const measure = counting()
    const widest = widestCluster([{ text, font: FONT }], measure)
    expect(widest).toBe(text.includes('W') ? 10 : 6)
    expect(measure.letters).toBeLessThan(100 * text.length)
  })

  it.each(Object.entries(LONG))('is one line of no end by measuring it a few times: %s', (_, text) => {
    const measure = counting()
    const lines = flow([{ text, font: FONT }], Infinity, measure)
    expect(lines.map((line) => line.parts.map((part) => part.text))).toEqual([[text]])
    expect(measure.letters).toBeLessThan(10 * text.length)
  })
})
