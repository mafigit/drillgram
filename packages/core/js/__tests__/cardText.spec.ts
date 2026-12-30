// The live picture's Markdown (apps/web's scene/cardText.ts, which the core has the same as:
// picture.spec.ts) against the page: `.card-text` of apps/web's main.css with lib/markdown.ts's HTML in
// Chromium (cardProbe.ts, textProbe.ts). Every piece of text says the same in the same face at the
// same place, every ground, bar, rule and cell is there, and the text is as tall.
import { afterAll, beforeAll, expect, it } from 'vitest'
import { chromium } from 'playwright-core'
import type { Browser, Page } from 'playwright-core'
import { probePage } from './cardProbe'
import { probedTexts } from './textProbe'
import type { AskedText, Ground, LookName, Seen, Word } from './textProbe'
import { seeded } from './logWorld'

const LOOKS: LookName[] = ['CARD_TEXT', 'PART_TEXT', 'NOTE_TEXT', 'CODE_TEXT']

const HAND = [
  'Hello **bold** and *slanted* `code` ~~gone~~ [link](https://example.org) text that runs over the line',
  'one\ntwo\n\nthree',
  '# Big\n## Middle\n### Small\n#### Text\nplain',
  '# Head with `code` and **bold** and long enough to wrap',
  '- one\n- two\n  - nested item that is rather long and wraps\n- [ ] open\n- [x] done',
  '1. one\n2. two\n10. ten',
  '1) a\n\n   b\n2) c',
  '1. > q\n2. - a\n     - b',
  '- - - deep',
  '-\n- x',
  '- ```\n  code\n  ```',
  '- > quote',
  '- # Head',
  '- #### small head',
  '- ###### x\n- y',
  '- a\n\n  ---\n- ***',
  '- | a | b |\n  |---|---|\n  | 1 | 2 |',
  '- [x] **done** `code`\n\n  more\n- [ ] x',
  '> quote *a* and more words in it so that it wraps',
  '>quote\n>> deeper\n>\n> - list',
  '```\ncode a\n\tb\n```',
  '```\nid\tname\tuuid\nlonger\tname\n```',
  '```\n' + 'wide '.repeat(12) + '\n```',
  'a\n\n---\n\nb',
  '| a | b |\n|---|:-:|\n| 1 | a longer one here to see |\n| x | `y` |',
  '| `a` | **b** |\n|--:|---|\n| [l](http://x.org) | ~~z~~ |',
  `|${' a |'.repeat(22)}\n|${'---|'.repeat(22)}\n|1|`,
  '| a | b |\n|---|:-:|\n|  |  |\n| 1 | under a row with nothing in it |',
  '|  |  |\n|---|---|\n| no | head |',
  '- | a |\n  |---|\n  |  |\n  | x |',
  'a `code that wraps over the line because it is long` b',
  '**[bold link](http://a.b)** and [*slanted `code`*](http://a.b)',
]

const WORDS = ['order', 'the', 'a', 'Gateway', 'is', 'e-mail', '(see', 'below)', '1,000.50', '50%', 'and/or', 'what?', 'yes!', '“quoted”', "don't", 'x—y', 'wait…', 'Äpfel', 'supercalifragilisticexpialidocious', '12:30', 'https://example.org/a/b?c=d']

/** Markdown as somebody writes it, every kind of block in every other. */
function written(random: () => number): string {
  const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)]!
  const times = (most: number, make: (at: number) => string, least = 1) => Array.from({ length: least + Math.floor(random() * most) }, (_, at) => make(at))
  const run = (most: number) =>
    times(most, () => {
      const words = times(3, () => pick(WORDS)).join(' ')
      return random() < 0.5 ? words : pick([`**${words}**`, `*${words}*`, `\`${words}\``, `~~${words}~~`, `[${words}](https://example.org)`, `***${words}***`])
    }).join(random() < 0.8 ? ' ' : '\n')
  const oneLine = (most: number) => run(most).replaceAll('\n', ' ')
  const under = (text: string, first: string, rest: string) => text.split('\n').map((line, at) => (at === 0 ? first : rest) + line).join('\n')
  const block = (depth: number): string => {
    if (depth > 3 || random() < 0.3) return run(5)
    switch (pick(['heading', 'rule', 'code', 'quote', 'table', 'list', 'list', 'list'])) {
      case 'heading':
        return `${'#'.repeat(1 + Math.floor(random() * 6))} ${oneLine(2)}`
      case 'rule':
        return '---'
      case 'code':
        return ['```', ...times(4, () => (random() < 0.3 ? '\t' : '') + oneLine(1) + (random() < 0.3 ? `\t${pick(WORDS)}` : ''), 0), '```'].join('\n')
      case 'quote':
        return under(blocks(depth + 1), '> ', '> ')
      case 'table': {
        const columns = 1 + Math.floor(random() * 4)
        const row = () => `| ${Array.from({ length: columns }, () => oneLine(2)).join(' | ')} |`
        return [row(), `|${Array.from({ length: columns }, () => pick(['---', ':-:', '--:', ':--'])).join('|')}|`, ...times(4, row, 0)].join('\n')
      }
      default: {
        const numbered = random() < 0.4
        return times(4, (at) => {
          const mark = numbered ? `${at + 1}. ` : '- '
          const task = random() < 0.15 ? pick(['[ ] ', '[x] ']) : ''
          return under(task + (random() < 0.7 ? run(3) : random() < 0.1 ? '' : blocks(depth + 1)), mark, ' '.repeat(mark.length))
        }).join(random() < 0.3 ? '\n\n' : '\n')
      }
    }
  }
  const blocks = (depth: number): string => times(depth > 0 ? 2 : 4, () => block(depth)).join('\n\n')
  return blocks(0)
}

/** How far a piece may be from where the page has it: the page lays out in 1/64 px, and each line and column rounds once more. */
const NEAR = 0.12
/** A text is as wide as its letters, and the page says a part of a line to 1/64 px at either end. */
const AS_WIDE = 0.2
const near = (one: number, other: number, by = NEAR) => Math.abs(one - other) <= by

/** From top to bottom, from left to right: the page has a table's cells and a list's numbers in another order than they are drawn in. */
const inOrder = (words: readonly Word[]) => [...words].sort((a, b) => Math.round(a.y / 2) - Math.round(b.y / 2) || a.x - b.x)

/** What is not as the page has it, in words. */
function differences(page: Seen, ours: Seen): string[] {
  const said: string[] = []
  if (!near(page.height, ours.height)) said.push(`as tall as ${ours.height}, the page ${page.height}`)
  // A list's numbers are no text of the page's: its browser draws them.
  const theirs = inOrder(page.words)
  const words = inOrder(ours.words).filter((word) => !/^\d+\.$/.test(word.text) || theirs.some((one) => one.text === word.text && near(one.x, word.x) && near(one.y, word.y)))
  for (let at = 0; at < Math.max(theirs.length, words.length); at++) {
    const [one, other] = [theirs[at], words[at]]
    if (!one || !other || one.text !== other.text || one.look !== other.look || !near(one.x, other.x) || !near(one.y, other.y) || !near(one.width, other.width, AS_WIDE)) said.push(`${JSON.stringify(other)}, the page ${JSON.stringify(one)}`)
  }
  const has = (x: number, y: number, width: number, height: number) => ours.grounds.some((ground) => near(ground.x, x) && near(ground.y, y) && near(ground.width, width, AS_WIDE) && near(ground.height, height))
  // Lines of a table lie on the edges its cells share, half on either side.
  const edge = (long: 'x' | 'y', at: number) => ours.grounds.some((ground) => (long === 'x' ? ground.width : ground.height) === 1 && near(ground[long] + 0.5, at))
  const there = ({ what, x, y, width, height }: Ground) => {
    if (what === 'hr') return has(x, y, width, 1)
    if (what === 'blockquote') return height === 0 || has(x, y, 2, height)
    if (what === 'input') return has(x + 0.5, y + 0.5, 9, 9)
    if (what === 'cell') return edge('x', x) && edge('x', x + width) && edge('y', y)
    return has(x, y, width, height)
  }
  for (const ground of page.grounds) if (!there(ground)) said.push(`no ${JSON.stringify(ground)}`)
  return said
}

/** The pieces of a text, and its letters wherever its lines break. */
const pieces = ({ words }: Seen) => words.map((word) => word.text).filter((text) => !/^\d+\.$/.test(text)).sort()
const letters = (seen: Seen) => [...pieces(seen).join('').replace(/\s/g, '')].sort().join('')
/**
 * Whether a line breaks elsewhere than in the page and nothing else is wrong: one that is full to a
 * part of a unit of the page's layout, 1/64 px, takes the next letter of a word in some places
 * there and not in others.
 */
const brokenElsewhere = (page: Seen, ours: Seen) => letters(page) === letters(ours) && pieces(page).join('\n') !== pieces(ours).join('\n')

let browser: Browser
let page: Page
beforeAll(async () => {
  ;({ browser, page } = await probePage(chromium))
}, 60_000)
afterAll(() => browser?.close())

it('draws the Markdown of a card where the page has it', async () => {
  const random = seeded(1196)
  const asked: AskedText[] = [
    ...LOOKS.flatMap((look) => HAND.map((text) => ({ text, look, width: 170 }))),
    ...Array.from({ length: 1200 }, (_, at) => ({ text: written(random), look: LOOKS[at % LOOKS.length]!, width: 60 + Math.floor(random() * 300) })),
  ]
  const met = { words: 0, code: 0, pre: 0, hr: 0, blockquote: 0, input: 0, cell: 0, lower: 0, elsewhere: 0 }
  const differ: string[] = []
  for (let at = 0; at < asked.length; at += 200) {
    const some = asked.slice(at, at + 200)
    for (const [i, { page: theirs, ours, lower }] of (await probedTexts(page, some)).entries()) {
      if (lower) {
        met.lower += 1
        continue
      }
      met.words += theirs.words.length
      for (const { what } of theirs.grounds) met[what as 'code'] += 1
      const said = differences(theirs, ours)
      if (said.length > 0 && brokenElsewhere(theirs, ours)) {
        met.elsewhere += 1
        continue
      }
      if (said.length > 0) differ.push(`${some[i]!.look} ${some[i]!.width} ${JSON.stringify(some[i]!.text)}:\n  ${said.slice(0, 4).join('\n  ')}`)
    }
  }
  expect(differ.slice(0, 12)).toEqual([])
  expect(met.elsewhere, 'texts with a word broken elsewhere').toBeLessThan(12)
  expect(met.lower, 'texts Linux alone sets lower').toBeLessThan(12)
  const { elsewhere: _, lower: __, ...seen } = met
  for (const [what, least] of Object.entries({ words: 11_000, code: 1000, pre: 200, hr: 200, blockquote: 200, input: 200, cell: 1300 })) expect(seen[what as 'code'], what).toBeGreaterThan(least)
}, 120_000)
