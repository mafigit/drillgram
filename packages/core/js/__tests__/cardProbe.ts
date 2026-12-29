// The room of a card as apps/web works it out (#119, slice 3c): canvas/cardRoom.ts itself, whole,
// in a page of a real browser with the app's own stylesheet (assets/main.css with the page's fonts,
// through Tailwind), built by apps/web's own Vite and Tailwind. Nothing of the probe or its classes
// is written out again here: what main.css or cardRoom.ts change, this follows.
//
// Two things differ from the app, on purpose: text is laid out with `text-rendering:
// geometricPrecision` (by default Chromium on Linux fits a glyph's advance to whole pixels, which
// no Mac does; textBrowser.spec.ts measures so too), and the page has no network (the fonts come
// inlined as `data:` URLs).
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Browser, BrowserType, Page } from 'playwright-core'
import { MONO, SANS } from '../../../../apps/web/src/scene/text'
import type { CardFitsAnswer, CardRoomAnswer, CardText, Core, RoleFont, TextRole } from '../index'

type Size = { width: number; height: number }

const WEB = fileURLToPath(new URL('../../../../apps/web/', import.meta.url))
const ENTRY = 'virtual:card-probe'

/** The probe's script and stylesheet, built once per run. */
let built: Promise<{ script: string; style: string }> | undefined

/** apps/web's cardRoom.ts and main.css, built by apps/web's own Vite with its Tailwind plugin. */
function build(): Promise<{ script: string; style: string }> {
  built ??= (async () => {
    const require = createRequire(`${WEB}package.json`)
    const vite = (await import(pathToFileURL(require.resolve('vite')).href)) as { build: (config: unknown) => Promise<unknown> }
    const tailwind = ((await import(pathToFileURL(require.resolve('@tailwindcss/vite')).href)) as { default: () => unknown }).default
    const out = await vite.build({
      configFile: false,
      root: WEB,
      logLevel: 'warn',
      resolve: { alias: { '@': `${WEB}src` } },
      plugins: [
        tailwind(),
        {
          name: 'card-probe',
          enforce: 'pre',
          resolveId: (id: string) => (id === ENTRY ? `\0${ENTRY}` : undefined),
          load: (id: string) =>
            id === `\0${ENTRY}`
              ? [
                  `import '@/assets/main.css'`,
                  `import { cardFits, cardRoom } from '@/components/canvas/cardRoom'`,
                  `import { renderMarkdown } from '@/lib/markdown'`,
                  `import * as looks from '@/scene/cardText'`,
                  `import { flow } from '@/scene/textFlow'`,
                  `import { mayBreak } from '@/scene/lineBreaks'`,
                  `Object.assign(window, { cardFits, cardRoom, renderMarkdown, looks, flow, mayBreak })`,
                ].join('\n')
              : undefined,
        },
      ],
      build: { write: false, assetsInlineLimit: () => true, cssCodeSplit: false, minify: false, rollupOptions: { input: ENTRY, output: { format: 'iife' } } },
    })
    type Output = { fileName: string; code?: string; source?: string | Uint8Array }
    const outputs = (Array.isArray(out) ? out : [out]).flatMap((one: { output: Output[] }) => one.output)
    const script = outputs.find((one) => one.fileName.endsWith('.js'))?.code
    const style = outputs.find((one) => one.fileName.endsWith('.css'))?.source
    if (typeof script !== 'string' || typeof style !== 'string') throw new Error('the probe was not built')
    return { script, style }
  })()
  return built
}

type InPage = typeof window & {
  cardRoom: (card: CardText) => Size
  cardFits: (card: CardText, size: Size) => boolean
  measureIn: (role: RoleFont) => (text: string) => number
  renderMarkdown: (text: string) => string
}

/** A page of a browser with the app's stylesheet, every face of its fonts loaded, cardRoom.ts and a canvas to measure in. */
export async function probePage(type: BrowserType): Promise<{ browser: Browser; page: Page }> {
  const { script, style } = await build()
  const browser = await type.launch()
  const page = await browser.newPage()
  await page.setContent(`<!doctype html><html><head><style>${style}\nhtml{text-rendering:geometricPrecision}</style></head><body></body></html>`)
  // Every face, every subset: a browser loads one only when a text needs it.
  await page.evaluate(async () => {
    await Promise.all([...document.fonts].map((face) => face.load()))
    await document.fonts.ready
  })
  await page.addScriptTag({ content: script })
  await page.addScriptTag({
    content: `const FAMILY = ${JSON.stringify({ sans: SANS, mono: MONO })}
      window.measureIn = (role) => {
        const context = document.createElement('canvas').getContext('2d')
        context.textRendering = 'geometricPrecision'
        context.font = role.weight + ' ' + role.size + 'px ' + FAMILY[role.family]
        return (text) => context.measureText(text).width
      }
      const inFont = document.createElement('canvas').getContext('2d')
      inFont.textRendering = 'geometricPrecision'
      const widths = new Map()
      window.widthIn = (text, font) => {
        const key = font + '|' + text
        if (!widths.has(key)) {
          inFont.font = font
          widths.set(key, inFont.measureText(text).width)
        }
        return widths.get(key)
      }`,
  })
  return { browser, page }
}

// Cards go to the page as text: what Playwright passes is put together key by key there, which
// drops a stereotype or a tag named `__proto__`.

/** The room cardRoom.ts gives each card in the page. */
export function probedRooms(page: Page, cards: readonly CardText[]): Promise<Size[]> {
  return page.evaluate((cards) => (JSON.parse(cards) as CardText[]).map((card) => (window as InPage).cardRoom(card)), JSON.stringify(cards))
}

/** Whether each card's text shows whole at each of its sizes, as cardRoom.ts's `cardFits` says in the page. */
export function probedFits(page: Page, asked: readonly { card: CardText; sizes: readonly Size[] }[]): Promise<boolean[][]> {
  type Asked = { card: CardText; sizes: Size[] }
  return page.evaluate((asked) => (JSON.parse(asked) as Asked[]).map(({ card, sizes }) => sizes.map((size) => (window as InPage).cardFits(card, size))), JSON.stringify(asked))
}

/** A card, and what `cardFits` says of it at a size. */
export interface FitAt {
  size: Size
  fits: boolean
}

/**
 * Where a card's text starts to show whole in the page, looked for by halves: the least height at
 * each width given, and the least width at a height, `step` px fine. Every size tried on the way is
 * answered with what `cardFits` said there, so the last two of a search are the size where it
 * changes and the one a step below.
 */
export function probedEdges(page: Page, asked: readonly { card: CardText; widths: readonly number[]; height: number; step: number }[]): Promise<FitAt[][]> {
  type Asked = { card: CardText; widths: number[]; height: number; step: number }
  return page.evaluate((asked) => {
    const { cardFits } = window as InPage
    return (JSON.parse(asked) as Asked[]).map(({ card, widths, height, step }) => {
      const tried: FitAt[] = []
      const fits = (size: Size) => {
        const fits = cardFits(card, size)
        tried.push({ size, fits })
        return fits
      }
      const edge = (from: number, to: number, at: (length: number) => boolean) => {
        if (!at(to)) return
        let [low, high] = [Math.floor(from / step), Math.ceil(to / step)]
        while (high - low > 1) {
          const middle = Math.floor((low + high) / 2)
          if (at(middle * step)) high = middle
          else low = middle
        }
      }
      for (const width of widths) edge(0, 480, (length) => fits({ width, height: length }))
      edge(0, 900, (length) => fits({ width: length, height }))
      return tried
    })
  }, JSON.stringify(asked))
}

/** Widths of runs in roles, measured in the page's canvas, as a client measures them. */
function measuredRuns(page: Page, roles: readonly RoleFont[], runs: readonly (readonly [TextRole, string])[]): Promise<number[]> {
  const asked = runs.map(([role, run]) => [roles.find((font) => font.role === role)!, run] as const)
  return page.evaluate((asked) => {
    const measures = new Map<string, (text: string) => number>()
    return asked.map(([role, text]) => {
      if (!measures.has(role.role)) measures.set(role.role, (window as InPage).measureIn(role))
      return measures.get(role.role)!(text)
    })
  }, asked)
}

/** The core's room of each card, the runs its fonts do not draw measured in the page. */
export async function coreRooms(core: Core, page: Page, cards: readonly CardText[]): Promise<CardRoomAnswer[]> {
  const roles = core.text.roles()
  core.text.forget()
  return (await core.text.layoutLater(
    cards.map((card) => ({ op: 'cardRoom', card })),
    (runs) => measuredRuns(page, roles, runs),
  )) as CardRoomAnswer[]
}

/** Whether the core says each card's text shows whole at each size, the runs its fonts do not draw measured in the page. */
export async function coreFits(core: Core, page: Page, asked: readonly { card: CardText; size: Size }[]): Promise<CardFitsAnswer[]> {
  const roles = core.text.roles()
  core.text.forget()
  return (await core.text.layoutLater(
    asked.map(({ card, size }) => ({ op: 'cardFits', card, size })),
    (runs) => measuredRuns(page, roles, runs),
  )) as CardFitsAnswer[]
}

/** Which probe of cardRoom.ts lays a card out, by what it is: as the probe picks it. */
export type CardKind = 'plain' | 'markdown' | 'uml' | 'sysml' | 'code' | 'table'

/** The cards the core and the page give another room, those of `slantedElsewhere` by themselves, and how many of each kind were compared. */
export async function compareRooms(core: Core, page: Page, cards: readonly CardText[], kindOf: (card: CardText) => CardKind): Promise<{ compared: Map<CardKind, number>; unported: Map<string, number>; differ: string[]; slanted: string[] }> {
  const answers = await coreRooms(core, page, cards)
  const ported = cards.filter((_, i) => !('unported' in answers[i]!))
  const ours = answers.filter((answer): answer is Size => !('unported' in answer))
  const theirs = await probedRooms(page, ported)
  const compared = new Map<CardKind, number>()
  const unported = new Map<string, number>()
  for (const answer of answers) if ('unported' in answer) unported.set(answer.unported, (unported.get(answer.unported) ?? 0) + 1)
  const differ: string[] = []
  const slanted: string[] = []
  const isSlanted = await slantedElsewhere(core, page, ported)
  ported.forEach((card, i) => {
    const kind = kindOf(card)
    compared.set(kind, (compared.get(kind) ?? 0) + 1)
    if (ours[i]!.width !== theirs[i]!.width || ours[i]!.height !== theirs[i]!.height) (isSlanted(card) ? slanted : differ).push(`${kind} ${JSON.stringify(card).slice(0, 300)}: the core ${ours[i]!.height}, the probe ${theirs[i]!.height}`)
  })
  return { compared, unported, differ, slanted }
}

/**
 * Cards with a text slanted in a font the core does not draw: Greek in `*…*` or in a quote, which
 * main.css slants. The client measures it upright, and a browser that has a slanted face of the font it falls back to draws it in that, a little
 * narrower or wider: the core's room and answer may be another then, on some cards.
 */
export async function slantedElsewhere(core: Core, page: Page, cards: readonly CardText[]): Promise<(card: CardText) => boolean> {
  const said = [...new Set(cards.flatMap(({ description }) => (description?.trim() ? [description] : [])))]
  const slanted = await page.evaluate((said) => {
    const { renderMarkdown } = window as InPage
    return said.map((text) => {
      const box = document.createElement('div')
      box.innerHTML = renderMarkdown(text)
      return Array.from(box.querySelectorAll('em, blockquote'), (em) => em.textContent ?? '')
    })
  }, said)
  const elsewhere = new Set(said.filter((_, i) => slanted[i]!.some((text) => core.text.runs('description', text).some((run) => run.client))))
  return ({ description }) => description !== undefined && elsewhere.has(description)
}
