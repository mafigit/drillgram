import type { Directive } from 'vue'

/**
 * `v-focus`: the field has the cursor as soon as it is in the page, so what is typed from then
 * on goes into it. Not the attribute `autofocus`: the browser honours that at a frame of its
 * own choosing, and WebKit did so after the next field had the cursor, taking what was typed
 * there (J57, J101). `v-focus.select` also selects what the field holds; `v-focus="false"`
 * leaves the cursor where it is.
 */
export const vFocus: Directive<HTMLElement, boolean | undefined, 'select'> = {
  mounted(element, { value, modifiers }) {
    if (value === false) return
    element.focus()
    if (modifiers.select && (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) element.select()
  },
}

/**
 * Gives an element the focus that has just been shown (it was `visibility: hidden`, as the
 * tour's card until it was measured). WebKit may still take it for hidden at that moment and
 * not give it the focus, without a word (J63 on CI, 18 of 152 welcome cards in a probe under
 * load): then it gets it a frame later, once the page was drawn with it shown, if `wanted` still
 * says so.
 */
export function focusShown(element: HTMLElement, wanted: () => boolean): void {
  element.focus()
  if (document.activeElement === element) return
  requestAnimationFrame(() => {
    if (wanted() && element.isConnected) element.focus()
  })
}

/**
 * Gives what is only drawn later the focus, unless the person at the page went on meanwhile, with the
 * pointer or a key: it would close the menu or the search they opened, or take what they type.
 */
export async function focusLate(coming: Promise<HTMLElement | undefined>): Promise<void> {
  let wentOn = false
  const hear = () => (wentOn = true)
  addEventListener('pointerdown', hear, true)
  addEventListener('keydown', hear, true)
  try {
    const element = await coming
    if (!wentOn) element?.focus({ preventScroll: true })
  } finally {
    removeEventListener('pointerdown', hear, true)
    removeEventListener('keydown', hear, true)
  }
}
