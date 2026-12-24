import { test, expect } from './fixtures.ts'
import type { Page } from '@playwright/test'
import type { DiagramEditor } from './pages/editor.ts'
import { PAINTED } from './support/asked.ts'
import { TODAYS_CANVAS } from './support/canvas.ts'
import { cardAt, largeDiagram } from './support/largeDiagram.ts'

// J32 Arrange lays the diagram out: docs/journeys.md#j32-arrange-lays-the-diagram-out
// What a step of the history has the browser do on a large diagram, counted and not timed: the undo
// of Arrange held the page for two seconds at 1,000 cards (#105). Counted is what stands in the page for
// each card and line: what is painted of them, and the elements a press and a reader find over it.

/** So many at most in one go: cards and lines `painted` (canvas/painter.ts), and elements of cards given their places (DisplayCanvas.vue `SOME`, or canvas/inPieces.ts). */
const IN_ONE_GO = PAINTED ? { painted: 60, elements: 250 } : { painted: 0, elements: 30 }

/** The canvas that paints has up to 300 cards glide, all from the start. */
const [ROWS, COLUMNS] = PAINTED ? [18, 18] : [10, 12]
const { name, view, workspace } = JSON.parse(largeDiagram(ROWS, COLUMNS)) as { name: string; view: string; workspace: { views: { positions: Record<string, { x: number; y: number }> }[] } }
const CARDS = ROWS * COLUMNS
/** What is counted at least where every card changes: the canvas that paints has in the page only what is about in sight. */
const ALL = PAINTED ? 150 : CARDS
/** The first of so many cards that are moved: from the middle of the diagram on, which is in sight. */
const firstOf = (cards: number) => (cards === CARDS ? 0 : COLUMNS * (ROWS / 2) + COLUMNS / 2)
const places = Object.entries(workspace.views[0]!.positions)
/** The diagram as it was brought, and `cards` of it moved a little, all in one change. */
const moved = (cards: number) => [
  { id: 'brought', type: 'change', at: '2026-11-27T09:00:00.000Z', event: { type: 'workspaceBrought', workspace } },
  {
    id: 'arranged',
    type: 'change',
    at: '2026-11-27T09:01:00.000Z',
    event: { type: 'viewArranged', view, cards: places.slice(firstOf(cards), firstOf(cards) + cards).map(([object, { x, y }]) => ({ object, to: { x: x + 30, y: y + 20 }, size: { width: 220, height: 120 } })) },
  },
]

type Counted = { labels: number; tabs: number; cards: number; lines: number; painted: string[][]; elements: string[][] }
type Counting = Window & { counted: Counted }

/** Counts from now on what the canvas has the browser do. */
const count = (editor: DiagramEditor) =>
  editor.canvas.evaluate((canvas, { card, line }) => {
    const counted: Counted = { labels: 0, tabs: 0, cards: 0, lines: 0, painted: [], elements: [] }
    ;(window as unknown as Counting).counted = counted
    const { getBBox } = SVGGraphicsElement.prototype
    SVGGraphicsElement.prototype.getBBox = function (...how) {
      counted.labels++
      return getBBox.apply(this, how)
    }
    const { getBoundingClientRect } = Element.prototype
    Element.prototype.getBoundingClientRect = function () {
      if (this.querySelector(':scope > [role="tab"]')) counted.tabs++
      return getBoundingClientRect.call(this)
    }
    const { observe } = ResizeObserver.prototype
    ResizeObserver.prototype.observe = function (target, how) {
      if (target.matches(card)) counted.cards++
      observe.call(this, target, how)
    }
    // Told once after each time the page was drawn anew.
    new MutationObserver((changes) => {
      const cards = new Set(changes.filter(({ type, target }) => type === 'attributes' && (target as Element).matches(card)).map(({ target }) => target))
      // Painted anew where it was there before: what comes into sight as the view moves is no step's.
      const pieces = (which: 'addedNodes' | 'removedNodes') => new Set(changes.flatMap((change) => [...change[which]]).flatMap((one) => (one instanceof Element ? (one.getAttribute('data-piece') ?? []) : [])))
      const painted = pieces('addedNodes').intersection(pieces('removedNodes'))
      if (painted.size > 0) counted.painted.push([...painted])
      if (cards.size > 0) counted.elements.push([...cards].map((one) => (one as HTMLElement).dataset.id!))
      const all = (which: 'addedNodes' | 'removedNodes', part: string) => changes.flatMap((change) => [...change[which]]).filter((one) => one instanceof Element && (one.matches(part) || one.querySelector(part))).length
      counted.cards += all('addedNodes', card)
      counted.lines += all('removedNodes', line)
    }).observe(canvas, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
  }, TODAYS_CANVAS)

/** Who makes the picture, on the canvas that paints: the core for a canvas, or the page itself, until that core is there. */
type By = 'core' | 'page'

/** Opens the diagram with `cards` of it moved, and counts from then on. */
async function openMoved(page: Page, editor: DiagramEditor, cards: number, by: By = 'core'): Promise<void> {
  // On its way for as long as the test lasts, as on a slow line.
  if (by === 'page') await page.route('**/drillgram_canvas*.wasm', () => {})
  await editor.open()
  const from = page.url()
  await editor.importWorkspace(name, moved(cards))
  await page.waitForURL((now) => now.href !== from && /\/w\/[\w-]+$/.test(now.pathname))
  // How long opening takes is not asked here: on a slow machine Vue Flow holds WebKit for more than five seconds, in one piece, while it draws and measures the cards.
  await expect(editor.element('System 0.0')).toBeAttached({ timeout: 20_000 })
  await expect(editor.relationships).toHaveCount(ROWS * (COLUMNS - 1))
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
  await editor.fitToScreen()
  // Who makes the picture is not another one halfway through a step.
  if (by === 'core') await editor.takesHands()
  await count(editor)
}

/** What was counted once so many were drawn anew, of a step that changes as many at least; the count starts again. */
async function countedOf(page: Page, step: () => Promise<void>, many: number): Promise<Counted> {
  await page.evaluate(() => Object.assign((window as unknown as Counting).counted, { labels: 0, tabs: 0, cards: 0, lines: 0, painted: [], elements: [] }))
  await step()
  const counted = () => page.evaluate(() => (window as unknown as Counting).counted)
  await expect.poll(async () => {
    const { painted, elements } = await counted()
    return Math.min(elements.flat().length, PAINTED ? painted.flat().length : Infinity)
  }).toBeGreaterThanOrEqual(many)
  const now = await counted()
  expect(Math.max(0, ...now.painted.map(({ length }) => length)), 'Painted in one go').toBeLessThanOrEqual(IN_ONE_GO.painted)
  expect(Math.max(...now.elements.map(({ length }) => length)), 'Elements in one go').toBeLessThanOrEqual(IN_ONE_GO.elements)
  // No label and no tab of a view is measured on the page, no card taken for a new one, no line taken away and put back.
  expect(now).toMatchObject({ labels: 0, tabs: 0, cards: 0, lines: 0 })
  return now
}

for (const { cards, counts, what, by } of [
  { cards: 1, counts: 1, what: 'of one card is work for that card alone' },
  { cards: CARDS, counts: ALL, what: 'of every card is drawn in pieces' },
  ...(PAINTED ? [{ cards: CARDS, counts: ALL, what: 'of every card is drawn in pieces while the core is on its way', by: 'page' as const }] : []),
]) {
  test(`J32 On a large diagram a step back ${what}`, async ({ page, editor, consoleErrors }) => {
    await openMoved(page, editor, cards, by)
    const card = firstOf(cards)
    const place = () => editor.element(cardAt(Math.floor(card / COLUMNS), card % COLUMNS)).evaluate((card) => (card as HTMLElement).style.cssText)
    const before = await place()
    for (const step of [() => editor.undo(), () => editor.redo()]) {
      const was = await place()
      const counted = await countedOf(page, step, counts)
      await expect.poll(place).not.toBe(was)
      if (cards > 1) continue
      // Its lines go with it, one from the card on either side.
      const line = Math.floor(card / COLUMNS) * (COLUMNS - 1) + (card % COLUMNS)
      expect(counted.painted.flat().sort()).toEqual(PAINTED ? [`card:s${card}`, `line:c${line - 1}`, `line:c${line}`] : [])
      expect(counted.elements.flat()).toEqual([`s${card}`])
    }
    await expect.poll(place).toBe(before)
    expect(consoleErrors).toEqual([])
  })
}

test('J32 On a large diagram the past is shown, and left, in pieces', async ({ page, editor, consoleErrors }) => {
  await openMoved(page, editor, CARDS)
  await editor.openHistory()
  // Each card stands elsewhere then, and none can be changed.
  await countedOf(page, () => editor.pickChange(1), ALL)
  await page.keyboard.press('Escape')
  await expect(editor.pastBar).toContainText('Viewing change 1 of 2')
  await countedOf(page, () => editor.pastBar.getByRole('button', { name: 'Back to now' }).click(), ALL)
  expect(consoleErrors).toEqual([])
})
