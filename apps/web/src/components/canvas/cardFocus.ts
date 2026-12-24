// The cards are one stop of Tab (J174, the critique of 2026-12-14, F8): only the card the keyboard
// was last on takes Tab (`tabindex="0"`), the others -1, and the arrow keys go from card to card,
// to the nearest one that way, as in a grid (WAI-ARIA's roving tabindex). What stands on a card
// that is not that one (the magnifier, the marker of its hints, its tools) is no stop either.

import type { Box } from './geometry'
import { CARD_SELECTOR, cardOf } from './things'

export type Direction = 'left' | 'right' | 'up' | 'down'

/** The direction of an arrow key, if it is one. */
export const ARROWS: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }

const middle = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/**
 * The card an arrow key goes to from `from`: of those whose middle lies that way (further along
 * that axis than `from`'s middle), the nearest, a step aside counting twice a step along; between
 * two as near, the one first in reading order. None when nothing lies that way.
 */
export function nearestThatWay<T extends { box: Box }>(from: Box, cards: readonly T[], direction: Direction): T | undefined {
  const start = middle(from)
  const [along, aside] = direction === 'left' || direction === 'right' ? (['x', 'y'] as const) : (['y', 'x'] as const)
  const sign = direction === 'right' || direction === 'down' ? 1 : -1
  let best: { card: T; cost: number } | undefined
  for (const card of cards) {
    const at = middle(card.box)
    const ahead = (at[along] - start[along]) * sign
    if (ahead <= 0.5) continue
    const cost = ahead + 2 * Math.abs(at[aside] - start[aside])
    if (!best || cost < best.cost - 1e-9 || (Math.abs(cost - best.cost) <= 1e-9 && readingOrder(card.box, best.card.box) < 0)) best = { card, cost }
  }
  return best?.card
}

/** Reading order of two cards: the higher first, then the one more to the left. */
export function readingOrder(a: Box, b: Box): number {
  return a.y - b.y || a.x - b.x
}

const TABBABLE = 'a[href], button, input, select, textarea, [tabindex]'
/** What the roving took out of Tab on a card that is not the current one, with its tabindex before (or "" for none). */
const TAKEN = 'data-roving-tabindex'

/**
 * Only the card `current` is a stop of Tab, with what stands on it; every other card and what
 * stands on it are -1. Where `current` is not on the canvas, the card first in reading order is.
 * Which card that is. `touched`: something came or went on these cards alone since it was asked last, or they
 * are new; no other is looked into but those that give Tab away and take it. Unsaid, all are.
 */
export function rovingCards(canvas: Element, current: string | undefined, touched?: ReadonlySet<Element>): string | undefined {
  const isCard = `${CARD_SELECTOR}[data-id]`
  // While the one that takes Tab stays, the others are as they were: of thousands that come some with each frame all were looked through in each.
  const stays = touched && current !== undefined && cardOf(current, canvas)?.getAttribute('tabindex') === '0'
  const cards = stays ? [...touched].filter((card): card is HTMLElement => card.matches(isCard) && canvas.contains(card)) : [...canvas.querySelectorAll<HTMLElement>(isCard)]
  if (!stays && cards.length === 0) return undefined
  let chosen = stays || cards.some((card) => card.dataset.id === current) ? current : undefined
  if (chosen === undefined) {
    const box = (card: HTMLElement) => {
      const rect = card.getBoundingClientRect()
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    }
    chosen = cards.reduce((first, card) => (readingOrder(box(card), box(first)) < 0 ? card : first)).dataset.id!
  }
  for (const card of cards) {
    const on = card.dataset.id === chosen
    const other = card.getAttribute('tabindex') !== (on ? '0' : '-1')
    if (other) card.setAttribute('tabindex', on ? '0' : '-1')
    // Asked of a thousand cards it is much for each card that is dropped.
    if (!other && touched && !touched.has(card)) continue
    for (const inner of card.querySelectorAll<HTMLElement | SVGElement>(TABBABLE)) {
      if (on) {
        const before = inner.getAttribute(TAKEN)
        if (before === null) continue
        if (before === '') inner.removeAttribute('tabindex')
        else inner.setAttribute('tabindex', before)
        inner.removeAttribute(TAKEN)
      } else if (inner.getAttribute(TAKEN) === null && inner.tabIndex >= 0) {
        inner.setAttribute(TAKEN, inner.getAttribute('tabindex') ?? '')
        inner.setAttribute('tabindex', '-1')
      }
    }
  }
  return chosen
}

/** The box of each card on the canvas, on the screen, by its id. */
export function cardsOnScreen(canvas: Element): { id: string; element: HTMLElement; box: Box }[] {
  return [...canvas.querySelectorAll<HTMLElement>(`${CARD_SELECTOR}[data-id]`)].map((element) => {
    const rect = element.getBoundingClientRect()
    return { id: element.dataset.id!, element, box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } }
  })
}

/**
 * The buttons of a toolbar that can be pressed, in the order they are drawn: row by row, left to
 * right. The bar over a selected card puts the count of its line labels last (CSS `order`), first
 * in the page.
 */
export function toolbarButtons(bar: Element): HTMLElement[] {
  const shown = [...bar.querySelectorAll<HTMLElement>('button:not(:disabled)')].filter((button) => button.getClientRects().length > 0)
  const at = new Map(shown.map((button) => [button, button.getBoundingClientRect()]))
  // Within half a button's height, one row.
  return shown.sort((a, b) => {
    const [ra, rb] = [at.get(a)!, at.get(b)!]
    return Math.abs(ra.top - rb.top) > Math.min(ra.height, rb.height) / 2 ? ra.top - rb.top : ra.left - rb.left
  })
}

/**
 * A toolbar is one stop of Tab (WAI-ARIA's toolbar): its buttons are -1, the arrow keys go along
 * them, Home and End to its ends. The button to go to from `from` for the key, if the key is one of
 * those; `from` outside the bar: its first.
 */
export function alongToolbar(bar: Element, from: Element | null, key: string): HTMLElement | undefined {
  const buttons = toolbarButtons(bar)
  if (buttons.length === 0) return undefined
  const at = from ? buttons.findIndex((button) => button === from || button.contains(from)) : -1
  if (key === 'Home') return buttons[0]
  if (key === 'End') return buttons.at(-1)
  if (key === 'ArrowRight' || key === 'ArrowDown') return buttons[at < 0 ? 0 : Math.min(at + 1, buttons.length - 1)]
  if (key === 'ArrowLeft' || key === 'ArrowUp') return buttons[at < 0 ? 0 : Math.max(at - 1, 0)]
  return undefined
}
