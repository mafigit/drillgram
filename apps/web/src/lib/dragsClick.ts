/** What a press begins with: the pointer's, and a key's, as Enter in a form is a click on its button. */
const PRESSES = ['pointerdown', 'keydown'] as const

/** Runs once, as the next press begins, before anything takes it. What it gives back has it not run. */
export function atNextPress(then: () => void): () => void {
  const over = () => {
    for (const press of PRESSES) window.removeEventListener(press, begun, { capture: true })
  }
  const begun = () => (over(), then())
  for (const press of PRESSES) window.addEventListener(press, begun, { capture: true })
  return over
}

/**
 * The click a drag ends with presses nothing, a link neither: kept from it alone, the browser would follow it
 * and load the page. The next press is one of its own, also where a busy page is late with its timers.
 */
export function noClickOfDrag(): void {
  const over = () => {
    window.removeEventListener('click', nothing, { capture: true })
    pressed()
  }
  const nothing = (click: MouseEvent) => {
    click.stopPropagation()
    click.preventDefault()
    over()
  }
  window.addEventListener('click', nothing, { capture: true })
  const pressed = atNextPress(over)
  setTimeout(over)
}
