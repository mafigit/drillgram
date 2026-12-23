import { test, expect } from './fixtures.ts'
import type { Page } from '@playwright/test'
import type { DiagramEditor } from './pages/editor.ts'
import { PAINTED } from './support/asked.ts'
import { VUE_FLOW } from './support/canvas.ts'
import { largeDiagram } from './support/largeDiagram.ts'

// J32 Arrange lays the diagram out: docs/journeys.md#j32-arrange-lays-the-diagram-out
// What a step of the history has the browser do on a large diagram, counted and not timed: the undo
// of Arrange held the page for two seconds at 1,000 cards (#105). About the canvas of Vue Flow alone:
// it is what stands in the page for each card and line that is counted.

/** So many cards at most are given their places in one go (canvas/inPieces.ts). */
const IN_ONE_GO = 30

const { name, view, workspace } = JSON.parse(largeDiagram(10, 12)) as { name: string; view: string; workspace: { views: { positions: Record<string, { x: number; y: number }> }[] } }
const CARDS = 120
const places = Object.entries(workspace.views[0]!.positions)
/** The diagram as it was brought, and `cards` of it moved a little, all in one change. */
const moved = (cards: number) => [
  { id: 'brought', type: 'change', at: '2026-11-27T09:00:00.000Z', event: { type: 'workspaceBrought', workspace } },
  {
    id: 'arranged',
    type: 'change',
    at: '2026-11-27T09:01:00.000Z',
    event: { type: 'viewArranged', view, cards: places.slice(0, cards).map(([object, { x, y }]) => ({ object, to: { x: x + 30, y: y + 20 }, size: { width: 220, height: 120 } })) },
  },
]

type Counted = { labels: number; tabs: number; cards: number; lines: number; together: number[] }
type Counting = Window & { counted: Counted }

/** Counts from now on what the canvas has the browser do. */
const count = (page: Page) =>
  page.evaluate(({ surface, card, path }) => {
    const counted: Counted = { labels: 0, tabs: 0, cards: 0, lines: 0, together: [] }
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
      if (cards.size > 0) counted.together.push(cards.size)
      counted.lines += changes.flatMap(({ removedNodes }) => [...removedNodes]).filter((gone) => gone instanceof Element && (gone.matches(path) || gone.querySelector(path))).length
    }).observe(document.querySelector(surface)!, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
  }, VUE_FLOW)

/** Opens the diagram with `cards` of it moved, and counts from then on. */
async function openMoved(page: Page, editor: DiagramEditor, cards: number): Promise<void> {
  await editor.open()
  const from = page.url()
  await editor.importWorkspace(name, moved(cards))
  await page.waitForURL((now) => now.href !== from && /\/w\/[\w-]+$/.test(now.pathname))
  await expect(editor.element('System 0.0')).toBeAttached()
  await expect(editor.relationships).toHaveCount(110)
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
  await count(page)
}

/** What was counted once so many cards were drawn anew, of a step that is to change them all; the count starts again. */
async function countedOf(page: Page, step: () => Promise<void>, cards: number): Promise<Counted> {
  await page.evaluate(() => Object.assign((window as unknown as Counting).counted, { labels: 0, tabs: 0, cards: 0, lines: 0, together: [] }))
  await step()
  const counted = () => page.evaluate(() => (window as unknown as Counting).counted)
  await expect.poll(async () => (await counted()).together.reduce((sum, some) => sum + some, 0)).toBeGreaterThanOrEqual(cards)
  return counted()
}

test.skip(PAINTED, 'What is counted here is what Vue Flow has the page hold for each card and line.')

for (const { cards, what } of [
  { cards: 1, what: 'of one card is work for that card alone' },
  { cards: CARDS, what: 'of every card is drawn in pieces' },
]) {
  test(`J32 On a large diagram a step back ${what}`, async ({ page, editor, consoleErrors }) => {
    await openMoved(page, editor, cards)
    const place = () => editor.element('System 0.0').evaluate((card) => (card as HTMLElement).style.transform)
    const before = await place()
    for (const step of [() => editor.undo(), () => editor.redo()]) {
      const was = await place()
      const counted = await countedOf(page, step, cards)
      expect(await place()).not.toBe(was)
      expect(Math.max(...counted.together)).toBeLessThanOrEqual(IN_ONE_GO)
      // No label and no tab of a view is measured on the page, no card taken for a new one, no line taken away and put back.
      expect(counted).toMatchObject({ labels: 0, tabs: 0, cards: 0, lines: 0 })
    }
    expect(await place()).toBe(before)
    expect(consoleErrors).toEqual([])
  })
}

test('J32 On a large diagram the past is shown, and left, in pieces', async ({ page, editor, consoleErrors }) => {
  await openMoved(page, editor, CARDS)
  await editor.openHistory()
  // Each card stands elsewhere then, and none can be changed.
  const back = await countedOf(page, () => editor.pickChange(1), CARDS)
  expect(Math.max(...back.together)).toBeLessThanOrEqual(IN_ONE_GO)
  await page.keyboard.press('Escape')
  await expect(editor.pastBar).toContainText('Viewing change 1 of 2')
  const now = await countedOf(page, () => editor.pastBar.getByRole('button', { name: 'Back to now' }).click(), CARDS)
  expect(Math.max(...now.together)).toBeLessThanOrEqual(IN_ONE_GO)
  expect(consoleErrors).toEqual([])
})
