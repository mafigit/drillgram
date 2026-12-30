import { describe, expect, it } from 'vitest'
import { truncate, wrap } from '../text'

// A text cut to a room and broken into lines (`truncate`, `wrap`): what fits, found without trying every cut of a
// long text from its far end. A drawing is made on the page's main thread, and by the server for an agent.

const FONT = '400 10px Geist'
/** Letters of several widths, closer where two stand together that are drawn closer, a wide sign; and how many letters it measured. */
function counting() {
  const measure = (text: string) => {
    measure.letters += text.length
    const many = (what: RegExp) => text.match(what)?.length ?? 0
    return text.length * 6 + many(/W/g) * 4 - many(/i/g) * 4 - many(/AV/g) * 3 - many(/V…/g) * 5
  }
  measure.letters = 0
  return measure
}

/** Every cut tried from the far end: slow, and plainly right. */
function cutPlainly(text: string, width: number, measure: (text: string) => number): string {
  if (measure(text) <= width) return text
  const cut = (kept: number) => `${[...text].slice(0, kept).join('').trimEnd()}…`
  let kept = [...text].length
  while (kept > 0 && measure(cut(kept)) > width) kept--
  return cut(kept)
}
function wordPlainly(word: string, width: number, measure: (text: string) => number): string[] {
  const lines: string[] = []
  while (word.length > 1 && measure(word) > width) {
    let cut = word.length - 1
    while (cut > 1 && measure(word.slice(0, cut)) > width) cut--
    lines.push(word.slice(0, cut))
    word = word.slice(cut)
  }
  return [...lines, word]
}

describe('a text in its room', () => {
  it('keeps as much as every cut tried would, in any room', () => {
    const measure = counting()
    let seed = 7
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let run = 0; run < 600; run++) {
      const text = Array.from({ length: Math.floor(random() * 300) }, () => 'AAVViiW ae'[Math.floor(random() * 10)]).join('')
      const width = random() < 0.1 ? 0 : random() * 400
      expect(truncate(text, width, FONT, measure)).toBe(cutPlainly(text, width, measure))
      const word = text.replaceAll(' ', '')
      if (word) expect(wrap(word, width, Infinity, FONT, measure)).toEqual(wordPlainly(word, width, measure))
    }
  })

  it('is found by measuring a long text a few times', () => {
    const text = 'payAVshop'.repeat(2200)
    const measure = counting()
    expect(truncate(text, 200, FONT, measure)).toHaveLength(35)
    expect(measure.letters).toBeLessThan(3 * text.length)
    measure.letters = 0
    expect(wrap(text, 200, Infinity, FONT, measure).join('')).toBe(text)
    expect(measure.letters).toBeLessThan(300 * text.length)
  })
})
