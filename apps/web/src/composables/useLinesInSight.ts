import { computed, shallowRef, watch } from 'vue'
import type { ComputedRef } from 'vue'
import type { Routes } from 'tidy-layout'
import type { Box } from '../components/canvas/geometry'
import { joins } from '../components/canvas/routePath'
import type { Laid, LaidLines } from '../scene/routes'
import type { RouteAsk } from '../lib/lineRouter'
import { askInSight } from '../lib/linesInSight'

/** Lines being laid: what is asked for all of them, and where each one's cards stand, in the order of the ask. */
export interface LinesInWork {
  ask: RouteAsk & { finish: (answer: Routes) => Pick<Laid, 'found'> }
  ends: ReadonlyMap<string, readonly [Box, Box]>
}

const NONE: LaidLines = new Map()

/**
 * The lines as the canvas draws them while those of a large diagram are laid anew: `laid`, and of
 * the others those in sight, laid ahead by themselves (`askInSight`). `work`: all lines while they
 * are in work, else none; then `laid` alone counts. What is laid ahead is only drawn: a fit, a
 * frame round the lines and an export go by `laid`.
 *
 * One such ask at a time, for what is in sight as it is made; moved on meanwhile, the next follows.
 * A line that is drawn stays as it is until all are laid: it does not move as others come in sight.
 */
export function useLinesInSight({ work, sight, laid, route }: {
  work: () => LinesInWork | undefined
  /** The part of the diagram on the canvas; none where that is all of it. */
  sight: () => Box | undefined
  laid: () => LaidLines
  /** Lays them, off the page's thread and beside the whole. */
  route: (ask: RouteAsk) => Routes | undefined | Promise<Routes | undefined>
}): ComputedRef<LaidLines> {
  const ahead = shallowRef(NONE)
  let busy = false
  let last: { now: LinesInWork; seen: Box } | undefined

  /** The lines laid ahead that are drawn: where all of them have none, and between their cards where they stand now. */
  const drawnAhead = ({ ends }: LinesInWork): LaidLines => {
    const known = laid()
    return new Map([...ahead.value].filter(([id, { route }]) => ends.has(id) && !known.has(id) && joins(route, ...ends.get(id)!)))
  }

  async function lay() {
    const [now, seen] = [work(), sight()]
    // The same again would say the same, or fail again.
    if (busy || !now || !seen || (last?.now === now && last.seen === seen)) return
    last = { now, seen }
    const part = askInSight(now.ask, seen)
    if (!part) return
    const ids = [...now.ends.keys()]
    const stay = drawnAhead(now)
    if (part.lines.every((line) => laid().has(ids[line]!) || stay.has(ids[line]!))) return
    busy = true
    try {
      const answer = await route(part.ask)
      if (answer && work() === now) {
        const { found } = now.ask.finish(part.answered(answer))
        const drawn = drawnAhead(now)
        ahead.value = new Map([...part.lines.flatMap((line) => (found.has(ids[line]!) ? [[ids[line]!, found.get(ids[line]!)!] as const] : [])), ...drawn])
      }
    } catch (error) {
      // They wait for all the others then.
      console.warn('The layout engine could not route the connectors in sight:', error)
    }
    busy = false
    await lay()
  }

  watch(
    [work, sight],
    ([now]) => {
      if (now) void lay()
      else ahead.value = NONE
    },
    { immediate: true },
  )

  return computed(() => {
    const now = work()
    const drawn = now && ahead.value.size > 0 ? drawnAhead(now) : NONE
    return drawn.size > 0 ? new Map([...laid(), ...drawn]) : laid()
  })
}
