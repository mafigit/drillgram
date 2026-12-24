import { onBeforeUnmount, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { useEventListener } from '@vueuse/core'
import { alongToolbar, cardsOnScreen, nearestThatWay, rovingCards, toolbarButtons } from './cardFocus'
import { keyInBar, keyOnCard, pressOf } from './keys'
import { intoLines, keyOnLine, rememberLine } from './lineFocus'
import { CANVAS_SELECTOR, CARD_SELECTOR, LINE_SELECTOR, PAINTING_SELECTOR, cardOf } from './things'

export interface CanvasKeyOptions {
  /** The canvas: what holds Vue Flow (`role="application"`). */
  canvas: Ref<HTMLElement | undefined>
  /** The bar over the selected card, while it is drawn. */
  bar: Ref<HTMLElement | undefined>
  /** The card the bar is about, while it is drawn. */
  barFor: () => string | undefined
  /** Whether the arrow keys are the canvas's now: not while a flow plays (J13), which has them. */
  enabled: () => boolean
  /** Move a card (and those selected with it) by this much, as a drag does. */
  move: (id: string, by: { x: number; y: number }) => void
  /** Shift is let go, or the page is left: the card has come to where the keys took it. */
  rest: () => void
}

/**
 * The keyboard on the canvas (J174, F8 of the critique of 2026-12-14): the cards are one stop of
 * Tab and the arrow keys go between them (cardFocus.ts); Shift and an arrow key move the card; Tab
 * from a card goes into the bar over it, which is one stop with the arrow keys along it; the lines
 * are the next stop (lineFocus.ts).
 */
export function useCanvasKeys(options: CanvasKeyOptions) {
  /** The card that takes Tab: the one the keyboard was on last. */
  const current = ref<string>()
  /** The button of the bar the keyboard was on last. */
  let barButton: HTMLElement | undefined

  const flow = () => options.canvas.value?.querySelector<HTMLElement>(CANVAS_SELECTOR) ?? undefined
  let pending = false
  /** The cards something came or went on since they were looked into; not said: all of them. */
  let touched: Set<Element> | undefined
  const apply = () => {
    pending = false
    const canvas = flow()
    if (!canvas) return
    current.value = rovingCards(canvas, current.value, touched)
    touched = new Set()
  }
  /** What came or went on the canvas: on a card, or cards with it. */
  const touch = ({ target, addedNodes }: MutationRecord) => {
    const card = (target as Element).closest(CARD_SELECTOR)
    if (card) return void touched?.add(card)
    for (const node of addedNodes) if (node instanceof Element) for (const came of node.matches(CARD_SELECTOR) ? [node] : node.querySelectorAll(CARD_SELECTOR)) touched?.add(came)
  }
  /** After what changed is drawn: once per frame, however much changed. */
  const later = () => {
    if (pending) return
    pending = true
    queueMicrotask(apply)
  }
  watch(current, later)

  // The bar's buttons are no stop of Tab of their own: the bar is one, entered from its card.
  const quietBar = () => {
    for (const button of options.bar.value?.querySelectorAll('button') ?? []) if (button.getAttribute('tabindex') !== '-1') button.setAttribute('tabindex', '-1')
  }

  let cards: MutationObserver | undefined
  let bar: MutationObserver | undefined
  watch(
    options.canvas,
    (canvas) => {
      cards?.disconnect()
      if (!canvas) return
      // What is painted holds no card for the keyboard, and comes and goes as the view moves.
      cards = new MutationObserver((changes) => {
        const told = changes.filter(({ target }) => !(target as Element).closest(PAINTING_SELECTOR))
        told.forEach(touch)
        if (told.length > 0) later()
      })
      cards.observe(canvas, { childList: true, subtree: true })
      touched = undefined
      later()
    },
    { immediate: true, flush: 'post' },
  )
  watch(
    options.bar,
    (element) => {
      bar?.disconnect()
      if (!element) return
      bar = new MutationObserver(quietBar)
      bar.observe(element, { childList: true, subtree: true })
      quietBar()
    },
    { immediate: true, flush: 'post' },
  )
  onBeforeUnmount(() => {
    cards?.disconnect()
    bar?.disconnect()
  })

  const cardElement = (id: string | undefined) => (id === undefined ? undefined : cardOf(id, flow()))
  /** The bar's button to go to: the one left last, else its first. */
  const barEntry = () => {
    const element = options.bar.value
    if (!element) return undefined
    const buttons = toolbarButtons(element)
    return buttons.find((button) => button === barButton) ?? buttons[0]
  }
  /** The bar is drawn over the card with the focus. */
  const barOver = (id: string | undefined) => id !== undefined && options.barFor() === id && options.bar.value !== undefined

  /** Where the keyboard comes to on the canvas: the card or the line it is on is the one to come back to. */
  function onFocusIn(event: FocusEvent) {
    if (!(event.target instanceof Element)) return
    const card = event.target.closest<HTMLElement>(`${CARD_SELECTOR}[data-id]`)
    if (card) current.value = card.dataset.id
    const line = event.target.closest(`${LINE_SELECTOR}[role="button"]`)
    const canvas = flow()
    if (line && canvas) rememberLine(canvas, line)
  }

  /** A card was moved since Shift went down. */
  let moving = false
  useEventListener(window, ['keyup', 'blur'], (event: Event) => {
    if (!moving || (event instanceof KeyboardEvent && event.key !== 'Shift')) return
    moving = false
    options.rest()
  })

  /** The keys on the canvas, before Vue Flow's own (which moved a selected card with the arrow keys, and kept it nowhere). */
  function onKeyDown(event: KeyboardEvent) {
    const canvas = flow()
    if (!canvas || !(event.target instanceof Element) || event.ctrlKey || event.metaKey || event.altKey) return
    // A line: the arrow keys along the lines, Tab out, Shift+Tab back to the bar or the card.
    if (keyOnLine(canvas, event, () => (barOver(current.value) ? barEntry() : cardElement(current.value)))) {
      event.stopPropagation()
      return
    }
    const card = event.target.closest<HTMLElement>(`${CARD_SELECTOR}[data-id]`)
    if (!card) return
    const id = card.dataset.id!
    const into = event.key === 'Tab' && barOver(id) ? barEntry() : undefined
    const stops = into ? [card, ...card.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')].filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden') : []
    const deed = keyOnCard(pressOf(event), { on: event.target === card, last: stops.at(-1) === event.target, bar: into !== undefined, playing: !options.enabled() })
    if (!deed) return
    event.preventDefault()
    event.stopPropagation()
    if (deed.do === 'bar') {
      into!.focus()
      return
    }
    if (deed.do === 'move') {
      moving = true
      options.move(id, deed.by)
      return
    }
    const all = cardsOnScreen(canvas)
    const from = all.find((other) => other.id === id)
    const to = from && nearestThatWay(from.box, all.filter((other) => other.id !== id), deed.direction)
    if (to) {
      current.value = to.id
      rovingCards(canvas, to.id, new Set())
      to.element.focus()
    }
  }

  /** The keys in the bar: the arrow keys, Home and End along it; Tab on to the lines; Shift+Tab back to its card. */
  function onBarKeyDown(event: KeyboardEvent) {
    const element = options.bar.value
    const canvas = flow()
    if (!element || !canvas) return
    // A menu opened from the bar keeps its own keys.
    if (event.target instanceof Element && event.target.closest('[role="menu"]')) return
    const deed = keyInBar(pressOf(event))
    if (!deed) return
    if (deed !== 'along') {
      event.preventDefault()
      if (deed === 'card') cardElement(options.barFor())?.focus()
      else intoLines(canvas, element)
      return
    }
    const to = alongToolbar(element, event.target instanceof Element ? event.target : null, event.key)
    if (to) {
      event.preventDefault()
      to.focus()
    }
  }

  function onBarFocusIn(event: FocusEvent) {
    const button = event.target instanceof Element ? event.target.closest('button') : null
    if (button) barButton = button as HTMLElement
  }

  return { current, onFocusIn, onKeyDown, onBarKeyDown, onBarFocusIn }
}
