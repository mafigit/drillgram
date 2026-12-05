// The keyboard reaches the cards first, then the lines (J37, WCAG 2.4.3). Vue Flow draws the
// lines before the cards, so a line is no stop of Tab of its own (`tabindex="-1"`): a stop after
// the cards (`LINES_STOP`) hands Tab on to them, and Tab and Shift+Tab go from line to line here.

/** The attribute of the stop after the cards that leads to the lines. */
export const LINES_STOP = 'data-lines-stop'

const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]'

// Not what is hidden, as Tab passes it: a card's tools are `visibility: hidden` until it is
// selected or under the pointer, and focus() on them does nothing.
const tabbable = (element: Element): element is HTMLElement | SVGElement =>
  (element instanceof HTMLElement || element instanceof SVGElement) &&
  element.tabIndex >= 0 &&
  element.getClientRects().length > 0 &&
  getComputedStyle(element).visibility !== 'hidden'

/** The lines the keyboard reaches, in their order: those of this diagram, a button each. */
export function keyedLines(canvas: Element): (HTMLElement | SVGElement)[] {
  return [...canvas.querySelectorAll<SVGElement>('.vue-flow__edge[role="button"]')]
}

/** The last stop of Tab among the cards: a card, or something on it (the marker of its hints). */
function lastOnCards(canvas: Element): HTMLElement | SVGElement | undefined {
  return [...(canvas.querySelector('.vue-flow__nodes')?.querySelectorAll(TABBABLE) ?? [])].filter(tabbable).at(-1)
}

/** The first stop of Tab after `after` in the page, if any. */
function nextAfter(after: Element): HTMLElement | SVGElement | undefined {
  return [...document.querySelectorAll(TABBABLE)].filter(tabbable).find((element) => after.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING && !after.contains(element))
}

/** The stop after the cards takes the focus: from the cards, the first line; from after the canvas, the last. */
export function enterLines(event: FocusEvent): void {
  const canvas = event.currentTarget instanceof Element ? event.currentTarget.closest('.vue-flow') : null
  if (!canvas) return
  const lines = keyedLines(canvas)
  const from = event.relatedTarget
  const forward = from instanceof Element && from.closest('.vue-flow__nodes') !== null
  ;(forward ? lines[0] : lines.at(-1))?.focus()
}

/** Tab or Shift+Tab on a line: to the next or the one before, from the first back to the cards, from the last out of the canvas. Whether it was taken. */
export function tabFromLine(canvas: Element, event: KeyboardEvent): boolean {
  if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof Element)) return false
  const lines = keyedLines(canvas)
  const at = lines.indexOf(event.target as SVGElement)
  if (at < 0) return false
  event.preventDefault()
  if (event.shiftKey) (at > 0 ? lines[at - 1] : lastOnCards(canvas))?.focus()
  else if (at < lines.length - 1) lines[at + 1]!.focus()
  else {
    const stop = canvas.querySelector(`[${LINES_STOP}]`)
    const next = stop && nextAfter(stop)
    if (next) next.focus()
    else (event.target as HTMLElement).blur()
  }
  return true
}
