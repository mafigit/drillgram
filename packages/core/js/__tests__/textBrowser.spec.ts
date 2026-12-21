// The core's widths and lines against real browsers' (#116, slice 5; spike B of #105): Chromium's
// and WebKit's canvas `measureText`, on texts of the scene corpus and awkward ones, in every role.
// Where the core's fonts draw all of a text it must be within 0.15 px of the browser; where they
// do not, the browser measures the runs they do not draw (the client's part, as the app would).
// Broken at the card widths, the core's lines and the browser's (apps/web's `wrap` with the
// browser's measure) must be the same. A card's room (`cardRoom`) must be the height
// canvas/cardRoom.ts's probe gives the card in the page, for every card the core lays out.
//
// Two sets of fonts in the page, each a family with every subset under its `unicode-range`:
// - the web app's own files (`@fontsource-variable/geist` and `geist-mono`, variable woff2);
// - the core's instances (fonts/, made by bin/fonts from those files).
// On Linux both browsers take a glyph's advance from FreeType, which rounds a variable font's
// advance at a weight between its masters to whole units of the font (1/1000 em): Geist at 500
// and 600 is up to half a unit off a glyph there, more than 0.15 px over a long text (measured
// 2026-12-21: 1.16 px at most, 0.014 px on average, over 80 letters at 500 14 px). Core Text,
// Safari and Chrome on the Mac keep the fraction (spike B), and so do the core's instances. So the
// app's files are compared at 400 and in Geist Mono, where no advance is interpolated, and every
// role is compared on the core's instances (measured at ten times the size, as labelSize.ts does:
// FreeType fits a 12,000-unit font's advances to 1/64 px at the role's size).
// Canvas measures with `textRendering = 'geometricPrecision'`: by default Chromium on Linux fits
// each glyph to whole pixels at these sizes (hinting), which the Mac does not.
//
// The browsers are Playwright's (`playwright-core`, the version of apps/web's `@playwright/test`):
// the check's image (apps/web/e2e/Dockerfile) has both, so `pnpm test` runs this in bin/ci-check.
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, webkit } from 'playwright-core'
import type { Browser, BrowserType, Page } from 'playwright-core'
import { boxShape, BASIC_SHAPES } from '../../../../apps/web/src/components/canvas/shapes'
import { renderMarkdown } from '../../../../apps/web/src/lib/markdown'
import { cardType } from '../../../../apps/web/src/scene/kinds'
import { truncate, wrap } from '../../../../apps/web/src/scene/text'
import type { BoxShape, ElementKind } from '@drillgram/model'
import { loadCore } from '../index'
import type { CardRoomAnswer, CardText, Core, RoleFont, TextAsk, TextRole } from '../index'
import { sceneCards, sceneTexts } from './sceneTexts'

/** How far the core may be from the browser on text its fonts draw, in pixels (spike B: 0.12). */
const BOUND = 0.15
/** The widths of a card's text (220 less its padding) and of a name beside icons, as spike B broke them. */
const CARD_WIDTHS = [194, 130]

/** Which fonts a page measures with: the web app's files or the core's instances. */
type Fonts = 'app' | 'core'
const FAMILIES = {
  app: { sans: "'Geist Variable', sans-serif", mono: "'Geist Mono Variable', monospace" },
  core: { sans: "'Core Geist', sans-serif", mono: "'Core Geist Mono', monospace" },
}
/** How much larger a text is measured than its role's size, the width then divided by it. */
const SCALE: Record<Fonts, number> = { app: 1, core: 10 }

/** Whether a browser on Linux takes a role's advances as the fonts have them: no weight between masters. */
const asTheyAre = (role: RoleFont) => role.family === 'mono' || role.weight === 400

/** The fontsource CSS of a package, its files put in as `data:` URLs: the page needs no network. */
function appFaces(name: string): string {
  const root = fileURLToPath(new URL(`../../node_modules/@fontsource-variable/${name}/`, import.meta.url))
  const css = readFileSync(`${root}index.css`, 'utf8')
  return css.replace(/url\(\.\/files\/([^)]+)\)/g, (_, file: string) => `url(data:font/woff2;base64,${readFileSync(`${root}files/${file}`).toString('base64')})`)
}

/** The core's instances (fonts/, faces.json) as the families 'Core Geist' and 'Core Geist Mono'. */
function coreFaces(): string {
  const fonts = fileURLToPath(new URL('../../fonts/', import.meta.url))
  const described = JSON.parse(readFileSync(`${fonts}faces.json`, 'utf8')) as {
    families: Record<'sans' | 'mono', { faces: { files: Record<string, string>; ranges: [number, number][] }[] }>
  }
  const family = { sans: 'Core Geist', mono: 'Core Geist Mono' }
  const range = ([first, last]: [number, number]) => `U+${first.toString(16)}${first === last ? '' : `-${last.toString(16)}`}`
  return (['sans', 'mono'] as const)
    .flatMap((name) =>
      described.families[name].faces.flatMap((face) =>
        Object.entries(face.files).map(([weight, file]) => {
          const source = `url(data:font/ttf;base64,${readFileSync(`${fonts}${file}`).toString('base64')}) format('truetype')`
          return `@font-face{font-family:'${family[name]}';font-weight:${weight};src:${source};unicode-range:${face.ranges.map(range).join(',')}}`
        }),
      ),
    )
    .join('\n')
}

/** Texts that trouble a layout: blanks, clusters, scripts Geist does not draw, long words, ligatures. */
const AWKWARD = [
  'Order\tservice', 'line\nbreak', 'carriage\rreturn', 'form\ffeed', 'en\u2002space', 'em\u2003space', 'thin\u2009space',
  'no\u00a0break', 'narrow\u202fno break', 'hair\u200aspace', 'zero\u200bwidth', 'soft\u00adhyphen', 'figure\u2007space',
  'Family \u{1f468}\u200d\u{1f469}\u200d\u{1f467} here', 'Flags \u{1f1e9}\u{1f1ea}\u{1f1eb}\u{1f1f7}', 'Thumbs \u{1f44d}\u{1f3fd}\u{1f44d}\u{1f3ff}',
  'Café ☕ 2.0', 'e\u0301te\u0301', 'Z\u0324\u0354\u0367\u0311a\u0334l\u0356g\u0348o',
  '数据库服务器', 'サービス管理', '서비스 관리자',
  'مرحبا بالعالم', 'שלום עולם',
  'Ελληνικά', 'नमस\u094dत\u0947', 'สว\u0e31สด\u0e35',
  'Łódź Kraków Gdańsk', 'Ærøskøbing Œuvre', 'Tiếng Việt có dấu',
  'Привет, мир', 'Їжак ґанок', 'Ӂ Ӭ Ԧ',
  'office affine fluffy', 'ffi ffl fi fl', 'AVATAR Tower Yacht', 'WAVE “quotes” ‘single’', '„Anführung“ — – …',
  '1234567890 ½ ¾ €100 £5 ¥7', '#hash @at $dollar %pct &amp', '→ ← ↑ ↓ ⇒ ✓ ✗', '─┼─│ box ┌┐└┘',
  'Supercalifragilisticexpialidocious-and-even-longer-than-that-word', 'a'.repeat(200), 'Mm'.repeat(100),
  'PerMinuteTariffCalculationServiceImplementationFactory', 'x', ' ', '  leading and trailing  ', 'mixed Latin и кириллица',
  'emoji at end \u{1f680}', '\u{1f680} emoji at start', 'ZWJ\u200djoined', 'Ⅻ ℃ ™ ©', 'hyphen‐non‑breaking', 'control\u0001char',
]

/**
 * What WebKit on Linux measures otherwise, on purpose: the spaces Geist has no glyph for, which
 * every engine makes up (the core takes canvas's in Chromium, HarfBuzz's share of the em; WebKit
 * gives U+2007, U+2009, U+200A and U+202F other widths), and a zero width joiner between letters,
 * which WebKit draws apart (2.6 px narrower at 11 px).
 */
const WEBKIT_OTHERWISE = /[\u2000-\u200a\u202f\u205f\u200d]/u

let core: Core
let roles: RoleFont[]
const browsers: Browser[] = []
let texts: string[]
let cards: CardText[]

/** Names and texts that break where scene/text.ts would not: hyphens, dashes, long words, no-break spaces. */
const BREAKING = [
  'Single-Page Application',
  'Order-Fulfilment-Service-Gateway',
  'Release 2024-12-21 (rc-1)',
  'Is it up? Yes\u2026 mostly',
  'Front end \u2014 back end \u2014 both',
  'Pages 10\u201320 of the guide',
  'Keep\u00a0these\u00a0words\u00a0together\u00a0on\u00a0one\u00a0line',
  'Supercalifragilisticexpialidocious-and-more',
  'Pneumonoultramicroscopicsilicovolcanoconiosis',
  'https://example.com/a/very/long/path/to/somewhere',
  'a-)b-/c?-d',
]

/**
 * Cards to lay out: every card of the corpus with a text, and each again with an outline, icons,
 * a kind and a text three times as long, so that cards grow, shapes narrow them and names break;
 * then names and texts that break where scene/text.ts would not, beside icons and alone.
 */
function cardsOf(corpus: CardText[]): CardText[] {
  const breaking = BREAKING.flatMap((text, i): CardText[] => [
    { name: text, kind: 'container', description: BREAKING[(i + 1) % BREAKING.length], icons: i % 3 },
    { name: 'Shop', kind: 'box', description: `${text} ${text}\n${text}`, icons: 0 },
  ])
  const kinds: ElementKind[] = ['box', 'container', 'component', 'person', 'softwareSystem']
  const shapes: (BoxShape | undefined)[] = [undefined, ...BASIC_SHAPES]
  return corpus.flatMap((card, i) => {
    const longer = [card.description, corpus[(i + 1) % corpus.length]!.description, corpus[(i + 2) % corpus.length]!.description].join(i % 2 ? '\n\n' : '\n')
    const shape = shapes[i % shapes.length]
    return [
      card,
      { ...card, kind: kinds[i % kinds.length]!, icons: (i % 3) as number, ...(shape && { shape }) },
      { ...card, name: `${card.name} ${corpus[(i + 3) % corpus.length]!.name}`, description: longer, icons: i % 2 },
    ]
  }).concat(breaking)
}

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  roles = core.text.roles()
  // A few hundred of the corpus: the texts of the first scenes of each file, every third.
  const corpus = [...new Set((await sceneTexts(3)).map((text) => text.text))].filter((_, i) => i % 3 === 0)
  texts = [...corpus, ...AWKWARD]
  cards = cardsOf(await sceneCards())
}, 60_000)

afterAll(async () => {
  for (const browser of browsers) await browser.close()
})

type InPage = typeof window & {
  measureIn: (role: RoleFont, fonts: Fonts) => (text: string) => number
  textTs: { wrap: (text: string, width: number, most: number, font: string, measure: (text: string) => number) => string[] }
}

/** A page with both sets of fonts loaded, a canvas measure in it, and apps/web's text.ts. */
async function pageOf(type: BrowserType): Promise<Page> {
  const browser = await type.launch()
  browsers.push(browser)
  const page = await browser.newPage()
  await page.setContent(`<!doctype html><style>${appFaces('geist')}${appFaces('geist-mono')}${coreFaces()}</style><body></body>`)
  // Every face, every subset: a browser loads one only when a text needs it.
  await page.evaluate(async () => {
    await Promise.all([...document.fonts].map((face) => face.load()))
    await document.fonts.ready
  })
  await page.addScriptTag({
    content: `${truncate.toString()}\n${wrap.toString()}\nwindow.textTs = { wrap, truncate }
      const FAMILIES = ${JSON.stringify(FAMILIES)}
      const SCALE = ${JSON.stringify(SCALE)}
      window.measureIn = (role, fonts) => {
        const context = document.createElement('canvas').getContext('2d')
        context.textRendering = 'geometricPrecision'
        context.font = role.weight + ' ' + role.size * SCALE[fonts] + 'px ' + FAMILIES[fonts][role.family]
        return (text) => context.measureText(text).width / SCALE[fonts]
      }`,
  })
  return page
}

/** Widths of texts in roles, measured in the page's canvas. */
async function measured(page: Page, fonts: Fonts, asked: readonly (readonly [RoleFont, string])[]): Promise<number[]> {
  return page.evaluate(
    ({ asked, fonts }) => {
      const measures = new Map<string, (text: string) => number>()
      return asked.map(([role, text]) => {
        if (!measures.has(role.role)) measures.set(role.role, (window as InPage).measureIn(role, fonts))
        return measures.get(role.role)!(text)
      })
    },
    { asked, fonts },
  )
}

/** The core's answers to asks, the runs its fonts do not draw measured in the page. */
async function coreAnswers(page: Page, fonts: Fonts, asks: TextAsk[]): Promise<unknown[]> {
  const fontOf = new Map(roles.map((role) => [role.role, role]))
  // The client's widths differ with the fonts it measured in: the core keeps each, so forget them.
  core.text.forget()
  return core.text.layoutLater(asks, (runs) => measured(page, fonts, runs.map(([role, run]) => [fontOf.get(role)!, run] as const)))
}

/** Whether the core's fonts draw all of a text: no run of it is the client's. */
const drawnByTheCore = (role: TextRole, text: string) => core.text.runs(role, text).every((run) => !run.client)

interface Report {
  role: TextRole
  max: number
  mean: number
  worst: string
  compared: number
  /** The most a whole text differs where the browser measured the runs the core's fonts do not draw. */
  mixed: number
}

async function compareWidths(page: Page, fonts: Fonts, among: readonly string[]): Promise<Report[]> {
  const reports: Report[] = []
  for (const role of roles) {
    const answers = (await coreAnswers(page, fonts, among.map((text) => ({ op: 'width', role: role.role, text })))) as number[]
    const browser = await measured(page, fonts, among.map((text) => [role, text] as const))
    const report: Report = { role: role.role, max: 0, mean: 0, worst: '', compared: 0, mixed: 0 }
    among.forEach((text, i) => {
      const delta = Math.abs(answers[i]! - browser[i]!)
      if (!drawnByTheCore(role.role, text)) {
        report.mixed = Math.max(report.mixed, delta)
        return
      }
      report.compared++
      report.mean += delta
      if (delta >= report.max) [report.max, report.worst] = [delta, text]
    })
    report.mean /= report.compared
    reports.push(report)
  }
  return reports
}

/** The lines of each text the core's fonts draw at the card widths, by the core and by text.ts with the browser's measure, where they differ. */
async function compareLines(page: Page, fonts: Fonts, among: readonly string[], inRoles: readonly RoleFont[]): Promise<{ compared: number; differ: string[] }> {
  let compared = 0
  const differ: string[] = []
  for (const role of inRoles) {
    const drawn = among.filter((text) => drawnByTheCore(role.role, text))
    for (const width of CARD_WIDTHS) {
      const core = (await coreAnswers(page, fonts, drawn.map((text) => ({ op: 'wrap', role: role.role, text, width })))) as string[][]
      const browser = await page.evaluate(
        ({ drawn, width, role, fonts }) => {
          const measure = (window as InPage).measureIn(role, fonts)
          return drawn.map((text) => (window as InPage).textTs.wrap(text, width, Infinity, role.role, measure))
        },
        { drawn, width, role, fonts },
      )
      drawn.forEach((text, i) => {
        compared++
        if (JSON.stringify(core[i]) !== JSON.stringify(browser[i])) differ.push(`${role.role} at ${width}: ${JSON.stringify(text.slice(0, 60))}: the core ${JSON.stringify(core[i])}, the browser ${JSON.stringify(browser[i])}`)
      })
    }
  }
  return { compared, differ }
}

/**
 * The height cardRoom.ts's probe gives each card in the page, in the web app's fonts: the probe
 * built as it builds it, its classes written out as the app's CSS has them (Tailwind's `block`
 * after `line-clamp-2`, so a name is not cut at two lines but runs on, as in the app). With
 * `text-rendering: geometricPrecision`, as canvas measures here: by default Chromium on Linux fits
 * a glyph's advance to whole pixels in the page too, and 16 of 536 cards then differ by a step
 * (measured 2026-12-21; WebKit none), which no Mac does.
 */
async function probed(page: Page, asked: readonly CardText[]): Promise<number[]> {
  const built = asked.map((card) => {
    const inset = card.shape ? boxShape(card.shape as BoxShape, 220, 120).inset : undefined
    return {
      name: card.name,
      html: renderMarkdown(card.description ?? ''),
      type: cardType({ kind: card.kind as ElementKind, technology: card.technology, external: card.external === true }),
      iconsRoom: card.icons > 0 && card.shape !== 'icon' ? card.icons * 18 + 14 : 0,
      padding: inset
        ? `${Math.max(16, inset.top + 6)}px ${Math.max(12, inset.right + 8)}px ${Math.max(8, inset.bottom + 4)}px ${Math.max(12, inset.left + 8)}px`
        : '16px 12px 8px',
    }
  })
  return page.evaluate((built) => {
    const style = document.createElement('style')
    style.textContent = `.probe{font-family:'Geist Variable',sans-serif;line-height:1.5;text-rendering:geometricPrecision}
      .probe, .probe *{box-sizing:border-box;margin:0;padding:0;border:0 solid}
      .probe .card-text{overflow-wrap:anywhere}
      .probe .card-text > * + *{margin-top:.45em}
      .probe strong{font-weight:600}`
    document.head.append(style)
    return built.map((card) => {
      const probe = document.createElement('div')
      probe.className = 'probe'
      probe.style.cssText = `position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;box-sizing:border-box;width:220px;padding:${card.padding};border:1px solid transparent;display:flex;flex-direction:column;align-items:center;text-align:center`
      const body = document.createElement('div')
      body.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:4px;width:100%'
      const nameRow = document.createElement('div')
      nameRow.style.cssText = `width:100%;padding-inline:${card.iconsRoom}px`
      const name = document.createElement('strong')
      name.style.cssText = '-webkit-line-clamp:2;-webkit-box-orient:vertical;display:-webkit-box;overflow:hidden;display:block;font-size:15px;line-height:1.25;font-weight:600'
      name.textContent = card.name
      nameRow.append(name)
      body.append(nameRow)
      const text = document.createElement('div')
      text.className = 'card-text'
      text.style.cssText = 'width:100%;font-size:11px;line-height:1.375'
      text.innerHTML = card.html
      body.append(text)
      probe.append(body)
      if (card.type) {
        const line = document.createElement('span')
        line.style.cssText = "width:100%;text-overflow:ellipsis;white-space:nowrap;overflow:hidden;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,'Liberation Mono','Courier New',monospace;font-size:10px;line-height:1.25"
        line.textContent = card.type
        probe.append(line)
      }
      document.body.append(probe)
      const needed = probe.offsetHeight + 6
      probe.remove()
      return Math.min(480, Math.max(120, Math.ceil(needed / 20) * 20))
    })
  }, built)
}

const table = (reports: Report[]) =>
  reports
    .map((r) => `${r.role.padEnd(13)} max ${r.max.toFixed(4)}  mean ${r.mean.toFixed(5)}  over ${r.compared}  (with the client's runs: max ${r.mixed.toFixed(3)})  worst ${JSON.stringify(r.worst.slice(0, 30))}`)
    .join('\n')

describe.each([
  ['Chromium', chromium, (_: string) => true],
  ['WebKit', webkit, (text: string) => !WEBKIT_OTHERWISE.test(text)],
])('the core measures and breaks text as %s does (#116, slice 5)', (name, type, compares) => {
  let page: Page
  let among: string[]
  beforeAll(async () => {
    page = await pageOf(type)
    among = texts.filter(compares)
  }, 60_000)

  it('measures within 0.15 px of the web app\'s font files where the browser takes their advances as they are: Geist at 400, Geist Mono', async () => {
    const reports = await compareWidths(page, 'app', among)
    console.log(`${name}, the web app's font files, ${texts.length - among.length} texts measured otherwise on purpose:\n${table(reports)}`)
    expect(roles).toHaveLength(19)
    const exact = reports.filter((report) => asTheyAre(roles.find((role) => role.role === report.role)!))
    expect(exact.map((report) => report.role)).toEqual(['small', 'description', 'keywords', 'inside', 'operator', 'constraint', 'member', 'badge', 'type', 'key'])
    for (const report of exact) {
      expect(report.compared, `${report.role}: texts compared`).toBeGreaterThan(300)
      expect(report.max, `${report.role}: worst ${JSON.stringify(report.worst)}`).toBeLessThanOrEqual(BOUND)
    }
  }, 120_000)

  it('measures within 0.15 px of the core\'s own instances in every role', async () => {
    const reports = await compareWidths(page, 'core', among)
    console.log(`${name}, the core's instances:\n${table(reports)}`)
    for (const report of reports) {
      expect(report.compared, `${report.role}: texts compared`).toBeGreaterThan(300)
      expect(report.max, `${report.role}: worst ${JSON.stringify(report.worst)}`).toBeLessThanOrEqual(BOUND)
    }
  }, 120_000)

  it('breaks every text its fonts draw into the same lines at the card widths', async () => {
    const app = await compareLines(page, 'app', among, roles.filter(asTheyAre))
    const own = await compareLines(page, 'core', among, roles)
    const rest = await compareLines(page, 'app', among, roles.filter((role) => !asTheyAre(role)))
    console.log(
      `${name}: ${app.compared} texts broken with the web app's files at 400 and in Geist Mono, ${app.differ.length} otherwise; ` +
        `${own.compared} with the core's instances, ${own.differ.length} otherwise; ` +
        `for the record, ${rest.compared} with the web app's files at 500 and 600, ${rest.differ.length} otherwise:\n${rest.differ.join('\n')}`,
    )
    expect(app.compared).toBeGreaterThan(5_000)
    expect(own.compared).toBeGreaterThan(10_000)
    expect(app.differ).toEqual([])
    expect(own.differ).toEqual([])
  }, 120_000)

  it("gives a card the room cardRoom.ts's probe gives it in the page", async () => {
    core.text.forget()
    const answers = (await core.text.layoutLater(
      cards.map((card) => ({ op: 'cardRoom', card })),
      (runs) => measured(page, 'app', runs.map(([role, run]) => [roles.find((font) => font.role === role)!, run] as const)),
    )) as CardRoomAnswer[]
    const ported = cards.filter((_, i) => !('unported' in answers[i]!))
    const heights = answers.filter((answer) => !('unported' in answer)).map((answer) => (answer as { height: number }).height)
    const probes = await probed(page, ported)
    const differ = ported.flatMap((card, i) => (heights[i] === probes[i] ? [] : [`${JSON.stringify(card).slice(0, 160)}: the core ${heights[i]}, the probe ${probes[i]}`]))
    const grown = probes.filter((height) => height > 120).length
    console.log(`${name}: ${ported.length} of ${cards.length} cards laid out by the core, ${grown} grown past 120, ${differ.length} otherwise:\n${differ.join('\n')}`)
    expect(ported.length).toBeGreaterThan(200)
    expect(grown).toBeGreaterThan(50)
    expect(differ).toEqual([])
  }, 120_000)
})
