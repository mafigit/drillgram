import type { WorkspaceEvent } from '@drillgram/model'

// Where a message or a state change dragged by hand lands (#119): on a sequence diagram a message on
// another row (J107), on a timing diagram either at another time (J115). Plain functions, which the
// two layers of the canvas call as the hand lets go; the core says the same
// (packages/core/src/session/item_drag.rs).

export interface DraggedItem {
  type: 'message' | 'stateChange'
  id: string
}

/** What letting go comes to: a press, which selects; the row or the time it lands on; neither where that is its own. */
export interface ItemDrop {
  press?: true
  lands?: number
}

/** A move of less than this, px of the diagram, is a press. */
const STILL = 4

/** A message let go so far below (`by`) its own row: the row whose arrow is nearest to there. */
export function messageDropped(rows: readonly { id: string; y: number }[], id: string, by: number): ItemDrop {
  if (Math.abs(by) < STILL) return { press: true }
  const from = rows.findIndex((m) => m.id === id)
  if (from === -1) return {}
  const at = rows[from]!.y + by
  let to = 0
  rows.forEach((m, i) => {
    if (Math.abs(m.y - at) < Math.abs(rows[to]!.y - at)) to = i
  })
  return to === from ? {} : { lands: to }
}

/** What stands at the time `at` let go so far right of it: the nearest tick, a `step` of the axis, `unit` px a unit of time. */
export function timeDropped({ unit, step }: { unit: number; step: number }, at: number, by: number): ItemDrop {
  if (Math.abs(by) < STILL) return { press: true }
  const lands = Math.max(0, Math.round((at + by / unit) / step) * step)
  return lands === at ? {} : { lands }
}

/** The change that moves it there. */
export function itemMoved(view: string, drawing: 'umlSequence' | 'umlTiming', { type, id }: DraggedItem, lands: number): WorkspaceEvent {
  if (type === 'stateChange') return { type: 'stateChangeEdited', view, change: id, at: lands }
  return drawing === 'umlTiming' ? { type: 'messageEdited', view, message: id, at: lands } : { type: 'messageMoved', view, message: id, position: lands }
}
