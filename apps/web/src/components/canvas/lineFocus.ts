// The keyboard reaches the cards first, then the lines (J37, WCAG 2.4.3). Vue Flow draws the
// lines before the cards, so a line is no stop of Tab of its own (`tabindex="-1"`): a stop after
// the cards (`LINES_STOP`) hands Tab on to them. The lines are one stop (J174): the arrow keys go
// from line to line, Tab leaves the canvas, Shift+Tab goes back to the card (or the bar over it),
// and coming back the line that was left has the focus again.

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

/** The line of each canvas the keyboard was on last, by its id. */
const lastLine = new WeakMap<Element, string>()

/** The lines the keyboard reaches, in their order: those of this diagram, a button each. */
export function keyedLines(canvas: Element): (HTMLElement | SVGElement)[] {
  return [...canvas.querySelectorAll<SVGElement>('.vue-flow__edge[role="button"]')]
}

/** The keyboard is on this line: coming back to the lines, it is the one. */
export function rememberLine(canvas: Element, line: Element): void {
  const id = line.getAttribute('data-id')
  if (id) lastLine.set(canvas, id)
}

/** The line to come back to: the one the keyboard was on, while it is there. */
function remembered<T extends Element>(canvas: Element, lines: readonly T[]): T | undefined {
  const id = lastLine.get(canvas)
  return id === undefined ? undefined : lines.find((line) => line.getAttribute('data-id') === id)
}

/** The last stop of Tab among the cards: a card, or something on it (the marker of its hints). */
export function lastOnCards(canvas: Element): HTMLElement | SVGElement | undefined {
  return [...(canvas.querySelector('.vue-flow__nodes')?.querySelectorAll(TABBABLE) ?? [])].filter(tabbable).at(-1)
}

/** The first stop of Tab after `after` in the page, if any. */
function nextAfter(after: Element): HTMLElement | SVGElement | undefined {
  return [...document.querySelectorAll(TABBABLE)].filter(tabbable).find((element) => after.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING && !after.contains(element))
}

/** Out of the cards and the lines, forward: what comes after the stop of the lines, or after the cards. */
export function leaveCanvas(canvas: Element, from: Element): void {
  const after = canvas.querySelector(`[${LINES_STOP}]`) ?? canvas.querySelector('.vue-flow__nodes')
  const next = after && nextAfter(after)
  if (next) next.focus()
  else (from as HTMLElement).blur?.()
}

/** On to the lines from before them (the cards, the bar over a card): the line left last, else the first; none, out of the canvas. */
export function intoLines(canvas: Element, from: Element): void {
  const lines = keyedLines(canvas)
  const line = remembered(canvas, lines) ?? lines[0]
  if (line) (line as HTMLElement).focus()
  else leaveCanvas(canvas, from)
}

/** The stop after the cards takes the focus: the line left last; else from the cards the first line, from after the canvas the last. */
export function enterLines(event: FocusEvent): void {
  const canvas = event.currentTarget instanceof Element ? event.currentTarget.closest('.vue-flow') : null
  if (!canvas) return
  const lines = keyedLines(canvas)
  const from = event.relatedTarget
  const forward = from instanceof Element && from.closest('.vue-flow__nodes, [role="toolbar"]') !== null
  ;(remembered(canvas, lines) ?? (forward ? lines[0] : lines.at(-1)))?.focus()
}

/**
 * The keys on a line: Tab out of the canvas, Shift+Tab back to what stands before the lines
 * (`before`, else the cards), the arrow keys to the next line or the one before. Whether it was
 * taken.
 */
export function keyOnLine(canvas: Element, event: KeyboardEvent, before?: () => HTMLElement | undefined): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof Element)) return false
  const lines = keyedLines(canvas)
  const at = lines.indexOf(event.target as SVGElement)
  if (at < 0) return false
  if (event.key === 'Tab') {
    event.preventDefault()
    if (event.shiftKey) (before?.() ?? lastOnCards(canvas))?.focus()
    else leaveCanvas(canvas, event.target)
    return true
  }
  const step = event.shiftKey ? undefined : { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
  if (step === undefined) return false
  event.preventDefault()
  lines[Math.max(0, Math.min(lines.length - 1, at + step))]!.focus()
  return true
}
