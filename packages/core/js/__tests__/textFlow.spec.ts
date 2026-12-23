// The lines of a card's text (apps/web's scene/textFlow.ts, the core's src/text/flow.rs, held to
// each other by picture.spec.ts) against Chromium: where a line may break between any two characters
// (scene/lineBreaks.ts), and paragraphs of runs in several fonts in seeded widths.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { chromium } from 'playwright-core'
import type { Browser, Page } from 'playwright-core'
import { MONO, SANS } from '../../../../apps/web/src/scene/text'
import type { Measure } from '../../../../apps/web/src/scene/display'
import type { mayBreak } from '../../../../apps/web/src/scene/lineBreaks'
import type { flow, Run } from '../../../../apps/web/src/scene/textFlow'
import { probePage } from './cardProbe'
import { seeded } from './logWorld'

/** The two tables as they are written in the web's file or the core's. */
function tablesOf(file: string): { from: string[]; pairs: string[] } {
  const text = readFileSync(new URL(file, import.meta.url), 'utf8')
  const from = /FROM[^=]*= ["`]([^"`]*)["`]/.exec(text)![1]!.trim().split(/\s+/)
  return { from, pairs: Array.from(text.matchAll(/["']([01]{37})["']/g), ([, row]) => row!) }
}
const WEB = tablesOf('../../../../apps/web/src/scene/lineBreaks.ts')

type InPage = typeof window & { flow: typeof flow; mayBreak: typeof mayBreak; widthIn: Measure }

let browser: Browser
let page: Page
beforeAll(async () => {
  ;({ browser, page } = await probePage(chromium))
}, 60_000)
afterAll(() => browser?.close())

it('has the same table of breaks in the web app and in the core', () => {
  expect(WEB.pairs).toHaveLength(37)
  expect(WEB.from.length).toBeGreaterThan(700)
  expect(tablesOf('../../src/text/breaks.rs')).toEqual(WEB)
})

// Not said by the table: signs nobody sees, marks that stand on a blank, other digits than ours and
// Hebrew letters after a hyphen or a slash, pictures and numbers in circles in quotes between
// ideographs, and a sign of Brahmi that joins the letter after it.
const LEFT_OUT = [/[\p{C}\u2028\u2029\u3164\ufffc]/u, /^\s\p{M}/u, /[-\u058a\/]([^\P{Nd}0-9]|\u066b)|\/\p{Script=Hebrew}/u, /\p{Pi}[\p{So}\p{No}]|[\p{So}\p{No}]\p{Pf}/u, /\u{11003}/u]

it('breaks between any two characters where Chromium does', async () => {
  // The first character of every stretch of one class, beside one of each class before and after it.
  const starts = WEB.from.map((said) => ({ code: parseInt(said.slice(0, -1), 16), of: said.at(-1)! }))
  const answer = await page.evaluate(({ starts, LEFT_OUT }) => {
    const { mayBreak } = window as InPage
    const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    const style = document.createElement('style')
    style.textContent = 'div.narrow{position:absolute;width:0;font:10px/10px sans-serif;overflow-wrap:normal;white-space:normal}'
    document.head.append(style)
    const one = new Map<string, string>()
    // One that stands alone: most of those that join what is before them are in a class with others that do not.
    for (const { code, of } of starts) if (!one.has(of) && /[^\p{M}\p{C}]/u.test(String.fromCodePoint(code))) one.set(of, String.fromCodePoint(code))
    for (const { code, of } of starts) if (!one.has(of)) one.set(of, String.fromCodePoint(code))
    let [compared, broken] = [0, 0]
    const differ: string[] = []
    const leftOut = LEFT_OUT.map(([source, flags]) => new RegExp(source!, flags))
    const texts = starts
      .flatMap(({ code }) => [...one.values()].flatMap((other) => ['x', '中', ' '].flatMap((earlier) => [earlier + String.fromCodePoint(code) + other, earlier + other + String.fromCodePoint(code)])))
      .filter((text) => !leftOut.some((out) => out.test(text)))
    for (let at = 0; at < texts.length; at += 2000) {
      const some = texts.slice(at, at + 2000)
      const boxes = some.map((text) => Object.assign(document.createElement('div'), { className: 'narrow', textContent: text }))
      document.body.replaceChildren(...boxes)
      for (const [i, text] of some.entries()) {
        const clusters = Array.from(segments.segment(text.trimStart()), ({ segment }) => segment)
        if (clusters.length + (text.startsWith(' ') ? 1 : 0) !== 3) continue
        const lines = clusters.reduce((sum, after, k) => sum + (k > 0 && mayBreak(clusters[k - 2] ?? '', clusters[k - 1]!, after, clusters[k + 1] ?? '') ? 1 : 0), 1)
        const theirs = Math.round(boxes[i]!.offsetHeight / 10)
        compared += 1
        if (theirs > 1) broken += 1
        if (theirs !== lines) differ.push(`${JSON.stringify(text)} ${[...text].map((sign) => sign.codePointAt(0)!.toString(16)).join(' ')}: ${lines} lines, the page ${theirs}`)
      }
    }
    return { classes: one.size, compared, broken, differ: differ.slice(0, 20) }
  }, { starts, LEFT_OUT: LEFT_OUT.map(({ source, flags }) => [source, flags]) })
  expect(answer.differ).toEqual([])
  expect(answer.classes).toBe(37)
  expect(answer.compared).toBeGreaterThan(80_000)
  expect(answer.broken).toBeGreaterThan(40_000)
}, 120_000)

const PLAIN = ['order', 'the', 'a', 'Gateway', 'is', 'https://example.org/a/b?c=d&e=f', 'e-mail', '(see', 'below)', '1,000.50', '$5', '50%', 'and/or', 'what?', 'yes!', '“quoted”', "don't", 'x—y', 'a–b', 'wait…', '[x]', '{y}', 'foo_bar', 'a.b.c', '-1', '--flag', 'C++', 'a=b', '#tag', '@me', 'Äpfel', 'naïve', 'supercalifragilisticexpialidocious', 'x;y', '"q"', '<b>', 'a|b', '~', '*', '\\d+', '12:30', '3–5', '€20', '20 €', '«x»', '¿que?', 'n°5', 'a\u00a0b', '„so“', '‘t’', '•', '→', '½']
const OTHER = ['数据库', 'サービス', '서비스', '😀', '👩‍👩‍👧', '🇩🇪', '❤️', 'Привет', 'Ελλάδα', 'שלום', 'مرحبا', '\u00ad', '\u2009', 'ー', 'っ', '！', '％', '￥', '1️⃣', '\u2060', 'हिन्दी', '·', '‼', '々']

// Not in them: an ideographic space, which hangs at a line's end in some places and not in others, a
// blank beside a space of no width, which goes with it, and the wide brackets and stops, which
// Chromium makes narrower beside each other and at a line's end (`text-spacing-trim`).
it('breaks paragraphs in several fonts into the lines Chromium breaks them into', async () => {
  const random = seeded(1197)
  const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)]!
  const FONTS = { span: `400 11px ${SANS}`, strong: `700 11px ${SANS}`, em: `italic 400 11px ${SANS}`, code: `400 10px ${MONO}` }
  const asked = Array.from({ length: 4000 }, (_, at) => {
    const words = at % 2 === 0 ? PLAIN : [...PLAIN, ...OTHER]
    const runs = Array.from({ length: 1 + Math.floor(random() * 5) }, (_, run) => {
      const tag = run % 2 === 0 ? 'span' : pick(['strong', 'em', 'code'] as const)
      const text = Array.from({ length: 1 + Math.floor(random() * 6) }, () => pick(words) + (random() < 0.6 ? pick([' ', ' ', '  ', '\n']) : '')).join('')
      return { tag, run: { text, font: FONTS[tag], ...(tag === 'code' && { pad: 3 }) } satisfies Run }
    })
    return { runs, width: 30 + Math.floor(random() * 200) }
  })
  const answer = await page.evaluate((asked) => {
    const { flow, widthIn } = window as InPage
    const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    const card = document.createElement('div')
    card.className = 'object-card'
    card.style.cssText = 'position:absolute;left:0;top:0;display:block;border:0;padding:0;width:max-content'
    const box = document.createElement('div')
    box.className = 'card-text text-[11px] leading-snug'
    card.append(box)
    document.body.replaceChildren(card)
    /** Every sign with its line in the page; a soft hyphen has none, and the one shown for it is no text of the page's. */
    const inPage = (runs: (typeof asked)[number]['runs'], width: number) => {
      const p = document.createElement('p')
      p.style.width = `${width}px`
      p.append(...runs.map(({ tag, run }) => Object.assign(document.createElement(tag), { textContent: run.text })))
      box.replaceChildren(p)
      const height = parseFloat(getComputedStyle(p).lineHeight)
      const top = p.getBoundingClientRect().top
      return Array.from(p.children).flatMap((element) => {
        const node = element.firstChild as Text
        return signs(node.data).map(({ segment, index }) => {
          const range = document.createRange()
          range.setStart(node, index)
          range.setEnd(node, index + segment.length)
          const rect = [...range.getClientRects()].at(-1)
          return `${segment}${rect ? Math.floor((rect.top + rect.height / 2 - top) / height) : '?'}`
        })
      })
    }
    const signs = (text: string) => Array.from(segments.segment(text)).filter(({ segment }) => !/^[ \t\n\u00ad\u200b\u2060]+$/.test(segment))
    const differ: string[] = []
    let lines = 0
    for (const { runs, width } of asked) {
      const flowed = flow(runs.map(({ run }) => run), width, widthIn)
      lines += flowed.length
      const ours = flowed.flatMap(({ parts }, line) => parts.flatMap(({ text }, at) => signs(at === parts.length - 1 && text.endsWith('\u00ad-') ? text.slice(0, -1) : text).map(({ segment }) => `${segment}${line}`)))
      const theirs = inPage(runs, width)
      if (ours.join(' ') === theirs.join(' ')) continue
      const at = theirs.findIndex((sign, i) => sign !== ours[i])
      differ.push(`${width} ${JSON.stringify(runs.map(({ tag, run }) => [tag, run.text]))}: ${ours.slice(Math.max(0, at - 3), at + 4).join(' ')}, the page ${theirs.slice(Math.max(0, at - 3), at + 4).join(' ')}`)
    }
    return { lines, count: differ.length, differ: differ.slice(0, 20) }
  }, asked)
  expect(answer.lines).toBeGreaterThan(7_500)
  // A line full to a part of a unit of the page's layout, 1/64 px, takes the next piece in some
  // places there and not in others, and other scripts are in the page's fonts.
  expect(answer.differ.length, answer.differ.join('\n')).toBeLessThan(8)
}, 120_000)
