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
/**
 * How wide a name is whole, to the fraction of a pixel, whether it is cut now or not. Not its
 * `scrollWidth`: that is rounded to a whole pixel, and differently when the name is cut than when
 * it is whole (121 and 122 for a name 121.5 wide). The room asked would then change with the cut
 * it decides, and the bar would take turns between the two each frame (#118, J3 on a tablet).
 * Where a range has no box (jsdom, which lays nothing out), its `scrollWidth` is all there is.
 */
function wholeWidth(name: HTMLElement): number {
  const words = document.createRange()
  if (typeof words.getBoundingClientRect !== 'function') return name.scrollWidth
  words.selectNodeContents(name)
  const style = getComputedStyle(name)
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
  return Math.max(words.getBoundingClientRect().width + padding, 0)
}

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
      // (its name's own box, as wide as its words whether it is cut or not).
      if (entry === open) need += wholeWidth((entry.firstElementChild ?? entry) as HTMLElement)
      else if (entry.getAttribute('role') === 'presentation') need += entry.getBoundingClientRect().width
      else need += parseFloat(getComputedStyle(entry).minWidth) || 0
    }
    room.value = need
    // The bar the breadcrumb is given, in whole pixels (`clientWidth`); the room it asks is given
    // rounded up (`AppHeader`), so half a pixel spare.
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
