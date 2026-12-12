// The tour under way in this tab (J63, #92): the step it is at, the workspace it began in and the
// one of the example it is told in. The tour goes from one workspace to the other, and the editor
// is made anew for each: what it was at is kept for the tab, so that it goes on there, and after
// a reload.

export type TourRun = {
  /** The step it is at, counted from the welcome (0), which is never kept. */
  step: number
  /** The workspace it began in, where "Start your own diagram" goes back to. */
  from: string
  /** The example's workspace it is told in, once it was made. */
  workspace?: string
}

const RUN_KEY = 'drillgram.tour.run'

/** The tour under way in this tab, if one is. */
export function keptRun(storage: Storage = window.sessionStorage): TourRun | undefined {
  try {
    const kept: unknown = JSON.parse(storage.getItem(RUN_KEY) ?? 'null')
    if (typeof kept !== 'object' || kept === null) return undefined
    const { step, from, workspace } = kept as Record<string, unknown>
    if (!Number.isInteger(step) || (step as number) < 1 || typeof from !== 'string') return undefined
    return { step: step as number, from, ...(typeof workspace === 'string' && { workspace }) }
  } catch {
    // Not JSON, or the storage refused (a private window): no tour under way.
    return undefined
  }
}

export function keepRun(run: TourRun, storage: Storage = window.sessionStorage): void {
  try {
    storage.setItem(RUN_KEY, JSON.stringify(run))
  } catch {
    // Storage refused: a reload ends the tour.
  }
}

export function forgetRun(storage: Storage = window.sessionStorage): void {
  try {
    storage.removeItem(RUN_KEY)
  } catch {
    // Nothing was kept.
  }
}
