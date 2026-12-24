// apps/web's own specs of the canvas's rules, every case as it is, on the core (#119): the fit, the
// arrow keys between the cards, the labels far out, the bar over a card, what a selection fades,
// what is in sight; the forms, a new card, what floats in the window, the camera marks, the keys and the double tap. Where those files take a function from its module, they are given the core's.
// `labelBoxes.spec.ts` tests a part the core gives out only as the fit of a session
// (canvasSession.fits.spec.ts); what `rovingCards` marks on the page stays the web's.
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { describe, vi } from 'vitest'
import type { CanvasBox, ClientMeasure } from '../index'
import { Stored } from './sideBySide'

const loaded = vi.hoisted(() => {
  let core: Promise<import('../index').Core> | undefined
  return () => (core ??= (async () => (await import('../index')).loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url))))())
})
const { client } = vi.hoisted(() => ({ client: ((runs) => runs.map(([, run]) => run.length * 11)) as ClientMeasure }))

vi.mock('../../../../apps/web/src/components/canvas/labelSize', async (original) => {
  const { text } = await loaded()
  const exactLabelSize = (label: string) => ({ width: text.width('label', label, client) + 12, height: 22 })
  return { ...(await original<object>()), exactLabelSize, labelSize: (label: string) => ({ ...exactLabelSize(label), width: Math.ceil(exactLabelSize(label).width) }) }
})
vi.mock('../../../../apps/web/src/components/canvas/fit', async (original) => ({ ...(await original<object>()), placeFit: (await loaded()).canvas.placeFit }))
vi.mock('../../../../apps/web/src/components/canvas/cardFocus', async (original) => {
  const web = await original<{ rovingCards: (page: Element, current?: string, touched?: ReadonlySet<Element>) => string | undefined }>()
  const { canvas } = await loaded()
  const boxOf = (element: Element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return { x, y, width, height }
  }
  // Which cards the web asks the page for is its own (a spec counts it): what the core is given is asked past that.
  const cardsOf = (page: Element) => [...Object.getPrototypeOf(page).querySelectorAll.call(page, '.canvas-card[data-id]')] as HTMLElement[]
  return {
    ...web,
    nearestThatWay: canvas.nearestThatWay,
    rovingCards: (page: Element, current?: string, touched?: ReadonlySet<Element>) => web.rovingCards(page, canvas.rovingCard(cardsOf(page).map((card) => ({ id: card.dataset.id!, box: boxOf(card) })), current), touched),
    alongToolbar: (bar: Element, from: Element | null, key: string) => {
      const buttons = [...bar.querySelectorAll('button:not(:disabled)')].filter((button) => button.getClientRects().length > 0)
      const { to } = canvas.alongToolbar(buttons.map(boxOf), buttons.findIndex((button) => button === from), key)
      return to === undefined ? undefined : buttons[to]
    },
  }
})
vi.mock('../../../../apps/web/src/components/canvas/selectionFocus', async (original) => {
  const { focusOf, leavingWith, movingWith } = (await loaded()).canvas
  return { ...(await original<object>()), focusOf, leavingWith, movingWith }
})
vi.mock('../../../../apps/web/src/components/canvas/barPlace', async (original) => {
  const { placeBeside, placeDocked, placeBar, barTakesRow, placeInRow, toolbarLeft } = (await loaded()).canvas
  return { ...(await original<object>()), placeBeside, placeDocked, placeBar, barTakesRow, placeInRow, toolbarLeft }
})
vi.mock('../../../../apps/web/src/components/canvas/formPlace', async (original) => {
  const { canvas } = await loaded()
  const toolsBelow = (card: CanvasBox, panels: () => readonly CanvasBox[]) => canvas.toolsBelow(card, panels())
  return { ...(await original<object>()), placeForm: canvas.placeForm, placeLineForm: canvas.placeLineForm, cardFormRoom: canvas.cardFormRoom, toolsBelow }
})
vi.mock('../../../../apps/web/src/components/canvas/clearOfForm', async () => ({ liftClearOf: (await loaded()).canvas.liftClearOf }))
vi.mock('../../../../apps/web/src/components/canvas/cardPlace', async (original) => {
  const web = await original<{ placeInSight: (o: object) => unknown }>()
  const { placeInSight } = (await loaded()).canvas
  // A place turned down for reasons of the caller's own is not the core's to know.
  return { placeInSight: (o: Parameters<typeof placeInSight>[0] & { allowed?: unknown }) => (o.allowed ? web.placeInSight(o) : placeInSight(o)) }
})
vi.mock('../../../../apps/web/src/components/canvas/floating', async (original) => {
  const { placeFloating, placeRing } = (await loaded()).canvas
  return { ...(await original<object>()), placeFloating, placeRing }
})
vi.mock('../../../../apps/web/src/components/canvas/cameraMarks', async (original) => {
  const { markAt, markKey, marksOf, markWords } = (await loaded()).canvas
  return { ...(await original<object>()), markAt, markKey, marksOf, MARK_WORDS: markWords }
})
vi.mock('../../../../apps/web/src/components/canvas/doubleTap', async (original) => ({ ...(await original<object>()), isDoubleTap: (await loaded()).canvas.isDoubleTap }))
vi.mock('../../../../apps/web/src/components/canvas/keys', async (original) => {
  const { keyPressed, keyOnCard, keyOnLine, lineToEnter, keyInBar } = (await loaded()).canvas
  return { ...(await original<object>()), keyPressed, keyOnCard, keyOnLine, lineToEnter, keyInBar }
})
vi.mock('../../../../apps/web/src/components/canvas/farLabels', async (original) => {
  const { canvas } = await loaded()
  type Rules = typeof canvas
  return {
    ...(await original<object>()),
    farLabelFont: (zoom: number) => canvas.sizes(zoom).label,
    shortLabel: canvas.shortLabel,
    farLabels: (o: Parameters<Rules['farLabels']>[0]) => canvas.farLabels(o, client),
    litLabels: (o: Parameters<Rules['litLabels']>[0]) => canvas.litLabels(o, client),
    outOfTheWay: (far: Parameters<Rules['outOfTheWay']>[0], lit: Parameters<Rules['outOfTheWay']>[1]) => canvas.outOfTheWay(far, lit, client),
    pointedLabel: (o: Parameters<Rules['pointedLabel']>[0]) => canvas.pointedLabel(o, client),
    boxOfPlace: (place: Parameters<Rules['boxOfPlace']>[0], font: number) => canvas.boxOfPlace(place, font, client),
  }
})
vi.mock('../../../../apps/web/src/components/canvas/camera', async (original) => {
  const { canvas } = await loaded()
  type Rules = typeof canvas
  type Showing = Omit<Parameters<Rules['viewShowing']>[0], 'drawn'> & { drawnAt?: (font: number) => boolean }
  const { sizes } = canvas
  return {
    ...(await original<object>()),
    onCanvas: (box: CanvasBox, view: Parameters<Rules['onCanvas']>[1]) => canvas.onCanvas([box], view)[0],
    inSight: (box: CanvasBox, ...rest: Tail<Parameters<Rules['inSight']>>) => canvas.inSight([box], ...rest)[0],
    underKey: (box: CanvasBox, ...rest: Tail<Parameters<Rules['underKey']>>) => canvas.underKey([box], ...rest)[0],
    partShown: canvas.partShown,
    panelsOver: canvas.panelsOver,
    near: canvas.near,
    farNameSize: (zoom: number) => sizes(zoom).cardName,
    litFontAt: (zoom: number) => sizes(zoom).lit,
    sameView: canvas.sameView,
    viewShowing: ({ drawnAt, ...o }: Showing) => canvas.viewShowing({ ...o, ...(drawnAt && { drawn: drawnAt(24) }) }),
    minimapOf: canvas.minimapOf,
  }
})
type Tail<T extends readonly unknown[]> = T extends readonly [unknown, ...infer Rest] ? Rest : never

// A page without a browser, as apps/web's own tests have it.
const { JSDOM } = createRequire(new URL('../../../../apps/web/package.json', import.meta.url))('jsdom') as { JSDOM: new (html: string) => { window: { document: Document; CSS: typeof CSS } } }
const page = new JSDOM('<body></body>').window
vi.stubGlobal('document', page.document)
vi.stubGlobal('CSS', page.CSS)
vi.stubGlobal('window', { localStorage: new Stored() })

describe('fit.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/fit.spec')))
describe('cardFocus.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/cardFocus.spec')))
describe('farLabels.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/farLabels.spec')))
describe('barPlace.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/barPlace.spec')))
describe('selectionFocus.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/selectionFocus.spec')))
describe('camera.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/camera.spec')))
describe('formPlace.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/formPlace.spec')))
describe('cardPlace.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/cardPlace.spec')))
describe('clearOfForm.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/clearOfForm.spec')))
describe('floating.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/floating.spec')))
describe('cameraMarks.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/cameraMarks.spec')))
describe('keys.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/keys.spec')))
describe('doubleTap.spec.ts', async () => void (await import('../../../../apps/web/src/components/canvas/__tests__/doubleTap.spec')))
