import type { Hint } from '@drillgram/model'

/** How long a new hint waits after its element's form closed, in ms (J128): a card is said in steps. */
export const HINTS_HOLD = 2000

/** An element of a hint as `HoldState` names it: `object:Shop`, `connection:c1`. */
export const elementKey = (element: Hint['element']) => `${element.kind}:${element.id}`

const hintKeyOf = (hint: Hint) => `${hint.rule} ${elementKey(hint.element)} ${hint.view ?? ''} ${hint.message}`

export interface HoldState {
  /** The hints shown last time (`holdHints`' `shown`): they stay. */
  shown: ReadonlySet<string>
  /** The elements whose form is open. */
  busy: ReadonlySet<string>
  /** When each element was last made or its form closed (ms). */
  touched: ReadonlyMap<string, number>
}

/**
 * The hints to show now: a new one waits while its element's form is open and for `hold` after
 * the element was last touched; one shown stays. `wakeAt`: when the next one held is due.
 */
export function holdHints(found: readonly Hint[], state: HoldState, now: number, hold = HINTS_HOLD): { hints: Hint[]; shown: Set<string>; wakeAt?: number } {
  const hints: Hint[] = []
  let wakeAt: number | undefined
  for (const hint of found) {
    const element = elementKey(hint.element)
    const due = (state.touched.get(element) ?? -Infinity) + hold
    if (state.shown.has(hintKeyOf(hint)) || (!state.busy.has(element) && due <= now)) hints.push(hint)
    else if (!state.busy.has(element)) wakeAt = Math.min(wakeAt ?? due, due)
  }
  return { hints, shown: new Set(hints.map(hintKeyOf)), ...(wakeAt !== undefined && { wakeAt }) }
}
