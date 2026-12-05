// Made-up texts only: nothing here comes from a book or a site.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { MIN_RUN, UsageError, denylistHits, denylistPhrases, parseArgs, referenceIndex, sharedRuns, words } from '../overlap.ts'

const reference = [
  'The old ferry to the island leaves twice a day, once at dawn and once',
  'when the tide turns in the afternoon. Passengers bring their own bicycles,',
  'and the captain keeps a tin of biscuits for anybody who looks seasick.',
].join('\n')

describe('words', () => {
  it('lowers the case, drops punctuation and keeps the line of each word', () => {
    expect(words('The Ferry,\n"leaves"  at—DAWN!')).toEqual([
      { text: 'the', line: 1 },
      { text: 'ferry', line: 1 },
      { text: 'leaves', line: 2 },
      { text: 'at', line: 2 },
      { text: 'dawn', line: 2 },
    ])
  })

  it('reads a word with an apostrophe, straight or curly, as one word', () => {
    expect(words("captain's tin, captain’s tin, don't").map((word) => word.text)).toEqual(['captains', 'tin', 'captains', 'tin', 'dont'])
  })

  it('splits words joined by a hyphen or a slash and keeps numbers and letters of any script', () => {
    expect(words('two-way café 24/7 Überfahrt').map((word) => word.text)).toEqual(['two', 'way', 'café', '24', '7', 'überfahrt'])
  })
})

describe('sharedRuns', () => {
  const index = referenceIndex(reference)

  it('finds nothing in a text written anew', () => {
    expect(sharedRuns(index, 'A small boat crosses to the island when the weather allows, and riders may bring a bike.')).toEqual([])
  })

  it(`finds a run of ${MIN_RUN} words shared with the reference, whatever the case and punctuation`, () => {
    const runs = sharedRuns(index, 'Intro line.\nNote: passengers BRING their own bicycles; and the Captain keeps a jar.')
    expect(runs).toEqual([{ line: 2, length: 10, text: 'passengers bring their own bicycles and the captain keeps a' }])
  })

  it(`ignores a run of ${MIN_RUN - 1} shared words`, () => {
    expect(sharedRuns(index, 'so passengers bring their own bicycles and the boat waits')).toEqual([])
  })

  it('reports a run across lines once, at its first line, with its whole length', () => {
    const runs = sharedRuns(index, 'Timetable:\nleaves twice a day, once at dawn\nand once when the tide turns.')
    expect(runs).toEqual([{ line: 2, length: 13, text: 'leaves twice a day once at dawn and once when the tide turns' }])
  })

  it('reports two runs apart as two', () => {
    const text = 'the old ferry to the island leaves twice a day. Then something else entirely happens here. Keeps a tin of biscuits for anybody who looks seasick'
    expect(sharedRuns(index, text).map((run) => run.length)).toEqual([10, 10])
  })

  it('takes any minimum', () => {
    expect(sharedRuns(referenceIndex(reference, 3), 'we bring their own lunch', 3)).toEqual([{ line: 1, length: 3, text: 'bring their own' }])
  })

  it('finds any slice of the reference put into new text, and never more words than the text has', () => {
    const all = words(reference).map((word) => word.text)
    fc.assert(
      fc.property(fc.integer({ min: 0, max: all.length - MIN_RUN }), fc.integer({ min: MIN_RUN, max: 20 }), (start, size) => {
        const slice = all.slice(start, start + size)
        const text = `zebra quokka ${slice.join(' ')} quokka zebra`
        const runs = sharedRuns(index, text)
        expect(runs).toHaveLength(1)
        expect(runs[0]!.length).toBe(slice.length)
        expect(runs[0]!.text).toBe(slice.join(' '))
      }),
    )
  })

  it('finds nothing between texts that share no word', () => {
    const word = fc.stringMatching(/^[a-m]{1,6}$/)
    const other = fc.stringMatching(/^[n-z]{1,6}$/)
    fc.assert(
      fc.property(fc.array(word, { minLength: 0, maxLength: 60 }), fc.array(other, { minLength: 0, maxLength: 60 }), (a, b) => {
        expect(sharedRuns(referenceIndex(a.join(' ')), b.join(' '))).toEqual([])
      }),
    )
  })
})

describe('the denylist', () => {
  it('reads one phrase a line and skips blank lines and comments', () => {
    expect(denylistPhrases('# names to avoid\nTin of Biscuits\n\n  ferry captain  \n#another\n')).toEqual(['Tin of Biscuits', 'ferry captain'])
  })

  it('finds a phrase as whole words, whatever the case and punctuation, on every line it is on', () => {
    const text = 'The ferry-captain waved.\nNo ferry here.\nA tin, of biscuits! And the Ferry Captain again.'
    expect(denylistHits(['ferry captain', 'tin of biscuits'], text)).toEqual([
      { line: 1, phrase: 'ferry captain' },
      { line: 3, phrase: 'tin of biscuits' },
      { line: 3, phrase: 'ferry captain' },
    ])
  })

  it('does not find a phrase inside a longer word', () => {
    expect(denylistHits(['tin'], 'Martin was a tinsmith on the island.')).toEqual([])
  })

  it('skips a phrase with no word in it', () => {
    expect(denylistHits(['---'], 'anything at all')).toEqual([])
  })
})

describe('parseArgs', () => {
  it('takes references before --, files after it, and a denylist anywhere before --', () => {
    expect(parseArgs(['a.txt', '--denylist', 'deny.txt', 'b.txt', '--', 'one.md', 'two.ts'])).toEqual({
      references: ['a.txt', 'b.txt'],
      denylist: ['deny.txt'],
      files: ['one.md', 'two.ts'],
    })
  })

  it('takes --denylist=<file> and more than one denylist', () => {
    expect(parseArgs(['--denylist=x.txt', '--denylist', 'y.txt', 'a.txt', '--', 'one.md']).denylist).toEqual(['x.txt', 'y.txt'])
  })

  it('needs a reference or a denylist, a --, and a file', () => {
    expect(() => parseArgs(['a.txt', 'one.md'])).toThrow(UsageError)
    expect(() => parseArgs(['a.txt', '--'])).toThrow(UsageError)
    expect(() => parseArgs(['--', 'one.md'])).toThrow(UsageError)
    expect(() => parseArgs(['a.txt', '--denylist', '--', 'one.md'])).toThrow(UsageError)
    expect(() => parseArgs(['a.txt', '--frobnicate', '--', 'one.md'])).toThrow(UsageError)
  })

  it('takes a denylist alone, without a reference', () => {
    expect(parseArgs(['--denylist', 'deny.txt', '--', 'one.md'])).toEqual({ references: [], denylist: ['deny.txt'], files: ['one.md'] })
  })
})
