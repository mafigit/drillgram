import { onMounted, onScopeDispose, ref, watch } from 'vue'
import type { WatchSource } from 'vue'

/**
 * How much room the breadcrumb needs before the open box's name is cut (#70): that name whole, the
 * levels above it at their least ("Ov…"), the separators and the gaps. The header gives it that
 * room by shortening the workspace's name (`AppHeader`'s `room`). `tight` says that even then the
 * bar has too little: the open box's name is cut, and the title over the canvas says it instead.
 *
 * `list` is the breadcrumb's list, its last entry the open level; `names` changes when what it
 * says does (another level, a renamed box).
 */
export function useBreadcrumbRoom(list: () => HTMLElement | null | undefined, names: WatchSource<unknown>) {
  const room = ref(0)
  const tight = ref(false)

  function measure() {
    const shown = list()
    if (!shown) return
    const entries = [...shown.children] as HTMLElement[]
    const open = entries.at(-1)
    const gap = parseFloat(getComputedStyle(shown).columnGap) || 0
    let need = gap * Math.max(0, entries.length - 1)
    for (const entry of entries) {
      // The open one at its whole width, whatever it is given now; a separator as it is; a level
      // above at its least.
      // (its name's own box: it is cut there, and says its whole width when it is).
      if (entry === open) need += (entry.firstElementChild ?? entry).scrollWidth
      else if (entry.getAttribute('role') === 'presentation') need += entry.getBoundingClientRect().width
      else need += parseFloat(getComputedStyle(entry).minWidth) || 0
    }
    room.value = need
    // The bar the breadcrumb is given, in whole pixels like `scrollWidth`.
    tight.value = shown.clientWidth + 0.5 < need
  }

  // Measured again when the bar changes width (the window, the workspace's name) and when the words
  // change; once more when the font has come, which is wider than the one before it.
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => measure())
  watch(list, (now, before) => {
    if (before) observer?.unobserve(before)
    if (now) observer?.observe(now)
    measure()
  })
  watch(names, () => measure(), { flush: 'post' })
  onMounted(() => {
    const shown = list()
    if (shown) observer?.observe(shown)
    measure()
    document.fonts?.ready.then(() => measure())
  })
  onScopeDispose(() => observer?.disconnect())

  return { room, tight }
}
