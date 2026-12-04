import { computed, readonly, shallowRef } from 'vue'
import type { Ref } from 'vue'
import { useEventListener } from '@vueuse/core'

/** Whether a media query matches, from the first render on (vueuse's waits for the mount). */
export function useMedia(query: string): Readonly<Ref<boolean>> {
  const list = typeof window.matchMedia === 'function' ? window.matchMedia(query) : undefined
  const matches = shallowRef(list?.matches ?? false)
  if (list) useEventListener(list, 'change', (event: MediaQueryListEvent) => (matches.value = event.matches))
  return readonly(matches)
}

/** The screen is worked with a finger (a phone, a tablet): there is no mouse to hover or right-click with, and no keyboard at hand. */
export const useTouch = () => useMedia('(pointer: coarse)')

/** A phone: narrower than Tailwind's `sm`. */
export const useNarrow = () => useMedia('(max-width: 639px)')

/** A key pressed outside a field: a keyboard of its own, as one that comes to a tablet. */
const keyPressed = shallowRef(false)
let listening = false

/**
 * Whether a keyboard is at hand. A screen with something that hovers (a mouse, a trackpad) has
 * one; a touch screen has one once a key is pressed outside a field, where the keyboard on the
 * screen never comes. No media query says so before.
 */
export function useKeyboard(): Readonly<Ref<boolean>> {
  const noHover = useMedia('(hover: none)')
  if (!listening && typeof window !== 'undefined') {
    listening = true
    window.addEventListener('keydown', (event) => {
      const target = event.target as HTMLElement | null
      if (!target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) keyPressed.value = true
    }, { capture: true })
  }
  return computed(() => !noHover.value || keyPressed.value)
}
