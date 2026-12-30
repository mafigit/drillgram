// A Markdown table in a card's text (#119, #105): the room the card needs and whether its text shows
// at a size, as apps/web's own canvas/cardRoom.ts says them in a page of a real browser (cardProbe.ts).
// Tables made by seed, in cards of every kind: aligned, with marks and code in their cells, empty
// cells, words wider than the card, more columns than it has room for, in quotes and between blocks.
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, firefox, webkit } from 'playwright-core'
import type { Browser, BrowserType, Page } from 'playwright-core'
import { loadCore } from '../index'
import type { CardText, Core } from '../index'
import { cardOf, kindOf, markdownOf } from './cardKinds'
import { compareRooms, coreFits, probePage, probedEdges, probedFits, slantedElsewhere } from './cardProbe'
import type { CardKind } from './cardProbe'
import { drawnFor, seeded } from './byName'

const KINDS: CardKind[] = ['markdown', 'uml', 'sysml', 'code', 'table']
const WORDS = ['id', 'uuid', 'the', 'orders', 'Payments', 'not null', 'well-known', 'Ümlaut', '1,000.50', '50%', 'and/or', 'https://example.com/a/b', 'Supercalifragilisticexpialidocious', 'x'.repeat(40), 'Москва', '✔️']

function tableOf(random: () => number): string {
  const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)]!
  const words = (most: number) => Array.from({ length: 1 + Math.floor(random() * most) }, () => pick(WORDS)).join(' ')
  const cell = () => {
    const roll = random()
    if (roll < 0.1) return ''
    if (roll < 0.6) return words(random() < 0.2 ? 8 : 2)
    return pick([`**${words(2)}**`, `*${words(2)}*`, `\`${words(2)}\``, `~~${words(1)}~~`, `[${words(2)}](https://example.com)`, `${words(1)} \`${words(1)}\` ${words(1)}`])
  }
  const columns = random() < 0.08 ? 8 + Math.floor(random() * 16) : 1 + Math.floor(random() * 5)
  const row = () => `| ${Array.from({ length: columns }, cell).join(' | ')} |`
  return [row(), `|${Array.from({ length: columns }, () => pick(['---', ':-:', '--:', ':--'])).join('|')}|`, ...Array.from({ length: Math.floor(random() * 6) }, row)].join('\n')
}

/** A table as somebody writes one in a card: a few columns of short cells, none in need of breaking a word. */
function ordinaryTable(random: () => number): string {
  const words = ['id', 'uuid', 'the', 'orders', 'Payments', 'not null', 'well-known', '1,000.50', '50%', 'yes', 'no', 'per day', 'primary key']
  const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)]!
  const cell = () => (random() < 0.08 ? '' : random() < 0.15 ? `\`${pick(words)}\`` : Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(words)).join(' '))
  const columns = 2 + Math.floor(random() * 3)
  const row = () => `| ${Array.from({ length: columns }, cell).join(' | ')} |`
  return [row(), `|${Array.from({ length: columns }, () => pick(['---', '--:'])).join('|')}|`, ...Array.from({ length: 1 + Math.floor(random() * 6) }, row)].join('\n')
}

/** A text with a table: alone, between other blocks, in a quote, two of them. */
function textOf(random: () => number): string {
  const roll = random()
  const table = tableOf(random)
  if (roll < 0.4) return table
  if (roll < 0.6) return `${markdownOf(random)}\n\n${table}`
  if (roll < 0.75) return `${table}\n\n${markdownOf(random)}`
  if (roll < 0.9) return table.split('\n').map((line) => `> ${line}`).join('\n')
  return `${table}\n\n${tableOf(random)}`
}

let core: Core
let cards: CardText[]
let ordinary: CardText[]
const browsers: Browser[] = []
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  const random = seeded(1230)
  cards = KINDS.flatMap((kind) => Array.from({ length: kind === 'markdown' ? 600 : 150 }, () => ({ ...cardOf(random, kind), description: textOf(random) })))
  ordinary = Array.from({ length: 500 }, (_, i) => ({ name: 'Orders', kind: 'container', icons: 0, description: `${i % 2 ? 'What it keeps:\n\n' : ''}${ordinaryTable(random)}` }))
}, 60_000)
afterAll(async () => {
  for (const browser of browsers) await browser.close()
})

const page = async (type: BrowserType): Promise<Page> => {
  const { browser, page } = await probePage(type)
  browsers.push(browser)
  return page
}

/** The sizes where the page's answer changes and those a step beside, asked of the core. */
async function fitsApart(page: Page, cards: readonly CardText[]) {
  const asked = cards.map((card) => {
    const random = drawnFor(`table fits ${JSON.stringify(card)}`)
    return { card, widths: [Math.round(100 + random() * (random() < 0.8 ? 220 : 700))], height: 480, step: 1 }
  })
  const points = (await probedEdges(page, asked)).flatMap((tried, i) => tried.map(({ size, fits }) => ({ card: asked[i]!.card, size, fits })))
  const ours = await coreFits(core, page, points)
  const said = points.filter((_, i) => typeof ours[i] === 'boolean')
  const apart = points.filter((point, i) => typeof ours[i] === 'boolean' && ours[i] !== point.fits)
  const beside = await probedFits(page, apart.map(({ card, size }) => ({ card, sizes: [-0.25, 0.25].map((by) => ({ width: size.width + by, height: size.height })) })))
  const slanted = await slantedElsewhere(core, page, cards)
  const edge = apart.filter((point, i) => beside[i]!.some((there) => there !== point.fits))
  const differ = apart.filter((point) => !edge.includes(point) && !slanted(point.card))
  return { sizes: said.length, whole: said.filter(({ fits }) => fits).length, edge: edge.length, differ: differ.map(({ card, size, fits }) => `${kindOf(card)} ${JSON.stringify(card).slice(0, 400)} at ${size.width} × ${size.height}: the page ${fits}`) }
}

/**
 * The most cards and sizes that may be otherwise, of 500 with ordinary tables, 1,200 with the harsh
 * ones and the sizes asked (2026-12-30). The core is held to Chromium: there a line full to a part of
 * the page's unit, 1/64 px, takes a word more or less, and a table of a dozen columns is a unit wider.
 * WebKit and Firefox share a table's width among its columns a little otherwise.
 */
const APART = {
  Chromium: { ordinary: 4, harsh: 4, sizes: 15 },
  WebKit: { ordinary: 85, harsh: 225, sizes: 240 },
  Firefox: { ordinary: 8, harsh: 95, sizes: 160 },
}
/** How many steps of 20 px each card's room is off, from how it is said. */
const steps = (differ: readonly string[]) => differ.map((said) => /the core (\d+), the probe (\d+)$/.exec(said)!).map(([, ours, theirs]) => Math.abs(Number(ours) - Number(theirs)) / 20)

describe('a card with a Markdown table (#119)', () => {
  it.each([['Chromium', chromium], ['WebKit', webkit], ['Firefox', firefox]] as const)('has the room and shows its text as in %s', async (name, type) => {
    const at = await page(type)
    const usual = await compareRooms(core, at, ordinary, kindOf)
    const rooms = await compareRooms(core, at, cards, kindOf)
    const compared = [...rooms.compared.values()].reduce((a, b) => a + b, 0)
    const fits = await fitsApart(at, cards.filter((_, i) => name === 'Chromium' || i % 4 === 0))
    const byOne = steps(usual.differ).filter((by) => by === 1).length
    console.log(
      `${name}: ${usual.differ.length} of ${ordinary.length} ordinary tables otherwise (${byOne} by one step, at most ${Math.max(0, ...steps(usual.differ))}); ${rooms.differ.length} of ${compared} harsh ones, ${rooms.slanted.length} slanted, not laid out ${JSON.stringify([...rooms.unported])}; ` +
        `${fits.differ.length} of ${fits.sizes} sizes otherwise, ${fits.edge} on the edge of a pixel, ${fits.whole} show all\n${[...usual.differ.slice(0, 3), ...rooms.differ.slice(0, 5), ...fits.differ.slice(0, 5)].join('\n')}`,
    )
    // Every one is laid out: until 2026-12-30 a card with a table had no room at all, and was not saved.
    expect([...usual.unported, ...rooms.unported]).toEqual([])
    expect(compared).toBe(cards.length)
    expect(usual.differ.length, usual.differ.join('\n')).toBeLessThanOrEqual(APART[name].ordinary)
    expect(rooms.differ.length, rooms.differ.slice(0, 9).join('\n')).toBeLessThanOrEqual(APART[name].harsh)
    expect(fits.differ.length, fits.differ.slice(0, 9).join('\n')).toBeLessThanOrEqual(APART[name].sizes)
    expect(fits.sizes).toBeGreaterThan(name === 'Chromium' ? 20_000 : 5_000)
    expect(fits.whole).toBeGreaterThan(fits.sizes / 3)
    expect(fits.whole).toBeLessThan((fits.sizes * 2) / 3)
  }, 300_000)
})
