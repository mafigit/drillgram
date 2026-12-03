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
