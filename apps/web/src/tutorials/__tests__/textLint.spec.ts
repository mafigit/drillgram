// The text lint of course content, on made-up texts.
import { describe, expect, it } from 'vitest'
import { MAX_QUOTED_WORDS, MAX_STEP_WORDS, lintCourseText } from './textLint'

const anchors = new Set(['add-shape', 'hints'])
const lint = (markdown: string, hosts?: readonly string[]) => lintCourseText('m1.md', markdown, { anchors, hosts })
const wordsOf = (count: number) => Array.from({ length: count }, (_, i) => `word${i}`).join(' ')

describe('lintCourseText', () => {
  it('passes short steps in plain words', () => {
    expect(lint('# Module one\n\n## pick-a-dock\n\nA rider picks a **dock** on the map.\n\n## what-to-remember\n\nDocks hold bikes.\n')).toEqual([])
  })

  it(`fails a step of more than ${MAX_STEP_WORDS} words and names it`, () => {
    expect(lint(`## short\n\n${wordsOf(MAX_STEP_WORDS)}\n\n## long\n\n${wordsOf(MAX_STEP_WORDS + 1)}\n`)).toEqual([
      `m1.md, step "long": ${MAX_STEP_WORDS + 1} words, at most ${MAX_STEP_WORDS}`,
    ])
  })

  it('counts a file with no steps as one card', () => {
    expect(lint(`# About\n\n${wordsOf(MAX_STEP_WORDS + 1)}\n`)).toEqual([`m1.md: ${MAX_STEP_WORDS + 1} words, at most ${MAX_STEP_WORDS}`])
  })

  it("counts a link's words, not its address", () => {
    const link = `[${wordsOf(MAX_STEP_WORDS - 1)}](https://c4model.com/a/very/long/path/with/many/parts)`
    expect(lint(`## linked\n\nsee ${link}\n`)).toEqual([])
  })

  it('fails a Show me anchor that is not in the registry', () => {
    expect(lint('## s\n\nPress [Add shape](#show:add-shape), then [the bell](#show:bell).\n')).toEqual([
      'm1.md, step "s": Show me anchor "bell" is not in SHOW_ME_ANCHORS',
    ])
  })

  it('fails any address but c4model.com', () => {
    expect(
      lint('## s\n\nSee [the site](https://c4model.com/diagrams), [docs](https://www.c4model.com), [x](http://example.org/page) and www.example.net.\n'),
    ).toEqual(['m1.md, step "s": address "http://example.org/page" is not on c4model.com', 'm1.md, step "s": address "www.example.net" is not on c4model.com'])
  })

  it('takes other hosts when told to', () => {
    expect(lint('Shared under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).\n', ['c4model.com', 'creativecommons.org'])).toEqual([])
  })

  it(`fails a quotation of more than ${MAX_QUOTED_WORDS} words, in any kind of quotation marks or a block quote`, () => {
    const six = 'one two three four five six'
    const seven = 'one two three four five six seven'
    expect(lint(`## s\n\nLabel it "${six}" or “${six}”.\n`)).toEqual([])
    expect(lint(`## s\n\nNever "${seven}".\n`)).toEqual([`m1.md, step "s": a quotation of 7 words, at most ${MAX_QUOTED_WORDS}: "${seven}"`])
    expect(lint(`## s\n\nNor “${seven}” or „${seven}“ or «${seven}».\n`)).toHaveLength(3)
    expect(lint(`## s\n\n> ${seven}\n`)).toEqual([`m1.md, step "s": a quotation of 7 words, at most ${MAX_QUOTED_WORDS}: "${seven}"`])
  })

  it('leaves quotation marks in code alone', () => {
    expect(lint('## s\n\nType `{"name": "one two three four five six seven"}` here.\n\n```json\n{"a": "one two three four five six seven"}\n```\n')).toEqual([])
  })
})
