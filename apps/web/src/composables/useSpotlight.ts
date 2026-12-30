import { computed, ref, shallowRef, toValue, watch } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { useRafFn, useWindowSize } from '@vueuse/core'
import { placeCard } from '../spotlight/place'
import type { Box, Side } from '../spotlight/place'

// A light on a part of the page, and a card that speaks beside it (never on it): the tour's (J63)
// and a lesson's "Show me" (J118). What it points at moves (the canvas is panned, a menu opens,
// the window changes): it is looked up again for every frame, which is one measurement, for as long as
// there is a light.

/** Air between what the light is on and its frame. */
const AIR = 6

/** What a selector finds: the first element (the tour's), or with `anyShown` all of them. */
const found = (selector: string, anyShown: boolean) => (anyShown ? [...document.querySelectorAll(selector)] : [document.querySelector(selector)])
/** Laid out on the page: drawn with a size, shown or not. */
const laidOut = (element: Element | null): element is Element => {
  const box = element?.getBoundingClientRect()
  return box !== undefined && (box.width > 0 || box.height > 0)
}
/** Laid out, but hidden while it is being placed: the bar over a selected card, its first frames. */
const hidden = (element: Element) => getComputedStyle(element).visibility === 'hidden'

/**
 * The box around everything the selectors find shown on the page; nothing when nothing is shown.
 * Of each selector the first element it finds (the tour's); `anyShown`: the first one shown, for a
 * control that stands in two places, one of them hidden at this width ("Show me").
 */
export function boxAround(selectors: readonly string[], anyShown = false): Box | undefined {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const selector of selectors) {
    for (const element of found(selector, anyShown)) {
      if (!laidOut(element) || hidden(element)) continue
      const box = element.getBoundingClientRect()
      left = Math.min(left, box.left)
      top = Math.min(top, box.top)
      right = Math.max(right, box.right)
      bottom = Math.max(bottom, box.bottom)
      break
    }
  }
  return right < left ? undefined : { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * Whether a part of what the selectors find is still on its way: laid out but hidden, and nothing
 * of its selector shown. The card waits for it, or it would stand beside where the part was before
 * it was placed, and move a frame later (#92: a quick "Next" was missed).
 */
export function onItsWay(selectors: readonly string[], anyShown = false): boolean {
  return selectors.some((selector) => {
    const elements = found(selector, anyShown).filter(laidOut)
    return elements.length > 0 && elements.every(hidden)
  })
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
 * too, and hidden until it was, and while a part of what the light is on is still being placed
 * (it would jump).
 */
export function useSpotlight(options: SpotlightOptions) {
  const card = ref<HTMLElement>()
  const spot = shallowRef<Box>()
  const cardSize = shallowRef({ width: 0, height: 0 })
  /** A part of what the light is on is still being placed: the card waits, hidden. */
  const waiting = ref(false)
  const screen = useWindowSize()

  const { resume, pause } = useRafFn(() => {
    const target = toValue(options.target)
    const orElse = toValue(options.orElse)
    const lit = target && (boxAround(target, options.anyShown) ?? (orElse && boxAround(orElse, options.anyShown)))
    if (!same(lit, spot.value)) spot.value = lit
    const pending = target !== undefined && onItsWay(target, options.anyShown)
    if (pending !== waiting.value) waiting.value = pending
    const { offsetWidth: width = 0, offsetHeight: height = 0 } = card.value ?? {}
    if (width !== cardSize.value.width || height !== cardSize.value.height) cardSize.value = { width, height }
  }, { immediate: false })
  watch(() => toValue(options.active) !== false, (on) => (on ? resume() : pause()), { immediate: true })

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
    return { left: `${at.x}px`, top: `${at.y}px`, visibility: cardSize.value.width === 0 || waiting.value ? ('hidden' as const) : undefined }
  })
  return { card, cardSize, light, place }
}
