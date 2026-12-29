// Whether all of a card's text shows at a size (`cardFits`, #119), against apps/web's own
// canvas/cardRoom.ts in a page of a real browser with the app's stylesheet (cardProbe.ts): the
// corpus's cards and seeded ones of every kind and every outline, at seeded widths. In the page
// the least height at each width and the least width are looked for by halves (`probedEdges`), so
// the sizes asked of the core are the ones where the answer changes, and those a step beside.
//
// The core is held to Chromium. A text it measures up to 0.15 px otherwise than the browser
// (textBrowser.spec.ts) can put a word's edge on the other side of a pixel: such an answer is let
// pass where the page itself answers as the core does at a width a quarter of a pixel beside, and
// they are counted.
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, firefox, webkit } from 'playwright-core'
import type { Browser, BrowserType, Page } from 'playwright-core'
import { BASIC_SHAPES, DEPLOYMENT_SHAPES, NETWORK_SHAPES, STATE_SHAPES } from '../../../../apps/web/src/components/canvas/shapes'
import { loadCore } from '../index'
import type { CardText, Core } from '../index'
import { cardOf, kindOf } from './cardKinds'
import { coreFits, probePage, probedEdges, probedFits, slantedElsewhere } from './cardProbe'
import type { CardKind } from './cardProbe'
import { sceneCards } from './sceneTexts'
import { among, drawnFor, seeded } from './byName'

const KINDS: CardKind[] = ['plain', 'markdown', 'uml', 'sysml', 'code', 'table']
const SHAPES = [...BASIC_SHAPES, ...STATE_SHAPES, ...DEPLOYMENT_SHAPES, ...NETWORK_SHAPES]

let core: Core
let cards: CardText[]
const browsers: Browser[] = []

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  const random = seeded(1194)
  const made = KINDS.flatMap((kind) => Array.from({ length: 250 }, () => cardOf(random, kind)))
  // Every outline, with a text and without one, with icons and without.
  const shaped = SHAPES.flatMap((shape) => Array.from({ length: 6 }, (_, i): CardText => ({ ...cardOf(random, 'plain'), shape, icons: i % 3, ...(i > 3 && { description: undefined }) })))
  cards = [...(await sceneCards(Infinity, true)), ...made, ...shaped]
}, 60_000)

afterAll(async () => {
  for (const browser of browsers) await browser.close()
})

interface Compared {
  /** The sizes compared, by the kind of card. */
  sizes: Map<CardKind, number>
  /** How many of them the text shows whole at. */
  fits: number
  edge: number
  unported: Map<string, number>
  differ: string[]
  /** Of cards with a text slanted in a font the core does not draw. */
  slanted: string[]
}

async function compared(page: Page, cards: readonly CardText[]): Promise<Compared> {
  const asked = cards.map((card) => {
    const random = drawnFor(`fits ${JSON.stringify(card)}`)
    const between = (from: number, to: number) => from + random() * (to - from)
    // As a hand or a file gives a size: whole pixels mostly, and what a zoomed pointer leaves.
    const step = random() < 0.2 ? 0.25 : 1
    const width = () => Math.round((random() < 0.2 ? between(8, 100) : random() < 0.8 ? between(100, 320) : between(320, 900)) / step) * step
    return { card, widths: [width()], height: random() < 0.8 ? 480 : Math.round(between(60, 480)), step }
  })
  const edges = await probedEdges(page, asked)
  const points = edges.flatMap((tried, i) => tried.map(({ size, fits }) => ({ card: asked[i]!.card, size, fits })))
  const ours = await coreFits(core, page, points)
  const out: Compared = { sizes: new Map(), fits: 0, edge: 0, unported: new Map(), differ: [], slanted: [] }
  const apart: typeof points = []
  points.forEach((point, i) => {
    const answer = ours[i]!
    if (typeof answer !== 'boolean') return void out.unported.set(answer.unported, (out.unported.get(answer.unported) ?? 0) + 1)
    const kind = kindOf(point.card)
    out.sizes.set(kind, (out.sizes.get(kind) ?? 0) + 1)
    if (point.fits) out.fits++
    if (answer !== point.fits) apart.push(point)
  })
  const beside = await probedFits(page, apart.map(({ card, size }) => ({ card, sizes: [-0.25, 0.25].map((by) => ({ width: size.width + by, height: size.height })) })))
  const slanted = await slantedElsewhere(core, page, cards)
  apart.forEach(({ card, size, fits }, i) => {
    if (beside[i]!.some((there) => there !== fits)) out.edge++
    else (slanted(card) ? out.slanted : out.differ).push(`${kindOf(card)} ${JSON.stringify(card).slice(0, 300)} at ${size.width} × ${size.height}: the page ${fits}`)
  })
  return out
}

/** The fewest sizes of each kind compared in Chromium (2026-12-22), some below what was measured. */
const FLOORS: Record<CardKind, number> = { plain: 9_000, markdown: 1_500, uml: 5_000, sysml: 3_000, code: 2_000, table: 2_500 }
/**
 * The most a browser may answer otherwise than the core, which is held to Chromium. WebKit cuts a
 * word's width down to 1/64 px where Chromium makes it up (1 in 5,000 answers, 2026-12-22); Firefox
 * breaks lines at other signs (after a slash, before a percent sign: 1 in 100).
 */
const APART = { WebKit: 1 / 500, Firefox: 1 / 40 }

/** The most answers of cards with a text slanted in a font the core does not draw that Chromium may give otherwise. */
const SLANTED = 12

describe("whether a card's text shows whole at a size, against apps/web's cardRoom.ts (#119)", () => {
  const compare = async (type: BrowserType, name: string, cards: readonly CardText[]) => {
    const { browser, page } = await probePage(type)
    browsers.push(browser)
    const said = await compared(page, cards)
    const total = [...said.sizes.values()].reduce((a, b) => a + b, 0)
    console.log(`${name}: ${total} sizes of ${cards.length} cards ${JSON.stringify(Object.fromEntries(said.sizes))}, ${said.fits} show all, ${said.edge} on the edge of a pixel, ${said.differ.length} otherwise; not laid out: ${JSON.stringify(Object.fromEntries(said.unported))}\n${said.differ.slice(0, 10).join('\n')}`)
    return { ...said, total }
  }

  it('is what cardRoom.ts says in Chromium, at the sizes where it changes and beside them', async () => {
    const said = await compare(chromium, 'Chromium', cards)
    expect(said.differ).toEqual([])
    // 9 of 51,793 (2026-12-29): the page's slanted Greek is a little narrower than the upright.
    expect(said.slanted.length, said.slanted.join('\n')).toBeLessThanOrEqual(SLANTED)
    expect(said.edge, 'answers on the edge of a pixel').toBeLessThan(said.total / 1_000)
    for (const kind of KINDS) expect(said.sizes.get(kind) ?? 0, kind).toBeGreaterThan(FLOORS[kind])
    // About as many show all as do not: the sizes are those where it changes.
    expect(said.fits).toBeGreaterThan(said.total / 3)
    expect(said.fits).toBeLessThan((said.total * 2) / 3)
  }, 300_000)

  it.each([['WebKit', webkit], ['Firefox', firefox]] as const)('is what it says in %s but for the few that browser lays out otherwise', async (name, type) => {
    const said = await compare(type, name, cards.filter((card) => among(JSON.stringify(card), 0.2)))
    expect(said.total).toBeGreaterThan(4_000)
    expect(said.differ.length + said.slanted.length).toBeLessThan(said.total * APART[name])
  }, 300_000)
})
