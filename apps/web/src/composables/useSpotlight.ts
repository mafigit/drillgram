import { computed, ref, shallowRef, toValue } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { useRafFn, useWindowSize } from '@vueuse/core'
import { placeCard } from '../spotlight/place'
import type { Box, Side } from '../spotlight/place'

// A light on a part of the page, and a card that speaks beside it (never on it): the tour's (J63)
// and a lesson's "Show me" (J118). What it points at moves (the canvas is panned, a menu opens,
// the window changes): it is looked up again for every frame, which is one measurement.

/** Air between what the light is on and its frame. */
const AIR = 6

/**
 * The box around everything the selectors find shown on the page; nothing when nothing is shown.
 * Of each selector the first element it finds (the tour's); `anyShown`: the first one shown, for a
 * control that stands in two places, one of them hidden at this width ("Show me").
 */
export function boxAround(selectors: readonly string[], anyShown = false): Box | undefined {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const selector of selectors) {
    const elements = anyShown ? [...document.querySelectorAll(selector)] : [document.querySelector(selector)]
    for (const element of elements) {
      const found = element?.getBoundingClientRect()
      if (!found || (found.width === 0 && found.height === 0)) continue
      left = Math.min(left, found.left)
      top = Math.min(top, found.top)
      right = Math.max(right, found.right)
      bottom = Math.max(bottom, found.bottom)
      break
    }
  }
  return right < left ? undefined : { x: left, y: top, width: right - left, height: bottom - top }
}

const same = (a: Box | undefined, b: Box | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)

export interface SpotlightOptions {
  /** What the light is on: CSS selectors; none, and there is no light. */
  target: MaybeRefOrGetter<readonly string[] | undefined>
  /** Where the light goes while nothing of `target` is shown (the tour's step 1: a card's Open, else the bar's). */
  orElse?: MaybeRefOrGetter<readonly string[] | undefined>
  /** The side of the target the card prefers. */
  side?: MaybeRefOrGetter<Side | undefined>
  /** Measured only while this holds. */
  active?: MaybeRefOrGetter<boolean>
  /** Of each selector, the first element shown rather than the first found (`boxAround`). */
  anyShown?: boolean
}

/**
 * Where the light and its card are, as styles. `card` is the element of the card: it is measured
 * too, and hidden until it was (it would jump).
 */
export function useSpotlight(options: SpotlightOptions) {
  const card = ref<HTMLElement>()
  const spot = shallowRef<Box>()
  const cardSize = shallowRef({ width: 0, height: 0 })
  const screen = useWindowSize()

  useRafFn(() => {
    if (toValue(options.active) === false) return
    const target = toValue(options.target)
    const orElse = toValue(options.orElse)
    const found = target && (boxAround(target, options.anyShown) ?? (orElse && boxAround(orElse, options.anyShown)))
    if (!same(found, spot.value)) spot.value = found
    const { offsetWidth: width = 0, offsetHeight: height = 0 } = card.value ?? {}
    if (width !== cardSize.value.width || height !== cardSize.value.height) cardSize.value = { width, height }
  })

  /** The box the light is on, when it is on one. */
  const lit = computed(() => (toValue(options.target) ? spot.value : undefined))
  /** The frame of light, as a style; none when what it is on is not shown. */
  const light = computed(() => {
    const box = lit.value
    return box && { left: `${box.x - AIR}px`, top: `${box.y - AIR}px`, width: `${box.width + 2 * AIR}px`, height: `${box.height + 2 * AIR}px` }
  })
  /** Where the card stands, as a style. */
  const place = computed(() => {
    const box = lit.value
    const framed = box && { x: box.x - AIR, y: box.y - AIR, width: box.width + 2 * AIR, height: box.height + 2 * AIR }
    const at = placeCard(framed, cardSize.value, { width: screen.width.value, height: screen.height.value }, toValue(options.side))
    return { left: `${at.x}px`, top: `${at.y}px`, visibility: cardSize.value.width === 0 ? ('hidden' as const) : undefined }
  })
  return { card, cardSize, light, place }
}
