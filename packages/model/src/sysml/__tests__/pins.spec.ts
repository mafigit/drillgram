import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, applyEvent, emptyWorkspace, ensureViewInside, findViewInside, frameOfView, setViewNotation, validateWorkspace } from '../../index'
import type { Workspace } from '../../index'

// #103: a pin added to an action (an agent's `add_box` with `isParameter`, "Add shape"'s pins)
// stands by its direction, as an imported one does: `in` on the left of the action's frame, `out`
// on the right, wherever its card was asked for; one of no direction where it was put.

/** An action on the Overview, and the view inside it, where its pins stand on the frame. */
function action(): { ws: Workspace; inside: string } {
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'sysmlActionFlow')
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'ProvidePower', { sysml: { metaclass: 'ActionUsage' } })
  ws = ensureViewInside(ws, 'ProvidePower')
  const inside = findViewInside(ws, 'ProvidePower')
  if (inside === undefined) throw new Error('no view inside the action')
  ws = addObject(ws, inside.id, 'box', 'generate', { sysml: { metaclass: 'ActionUsage' } })
  return { ws, inside: inside.id }
}

/** A pin added as an agent adds one: the event, with where its card was asked for. */
function pin(ws: Workspace, view: string, name: string, direction: 'in' | 'out' | 'inout', at: { x: number; y: number }): Workspace {
  return applyEvent(ws, { type: 'objectAdded', view, kind: 'box', name, details: { sysml: { metaclass: 'ItemUsage', direction, isParameter: true } }, at })
}

const side = (ws: Workspace, view: string, id: string) => {
  const frame = frameOfView(ws, view)!
  const shown = ws.views.find((one) => one.id === view)!
  const at = shown.positions[id]!
  const middle = at.x + (shown.sizes?.[id]?.width ?? 0) / 2
  return Math.abs(middle - frame.x) < 2 ? 'left' : Math.abs(middle - (frame.x + frame.width)) < 2 ? 'right' : 'elsewhere'
}

describe('a pin added to an action', () => {
  it('stands on the left of the frame for in, on the right for out, wherever its card was asked for', () => {
    const { ws, inside } = action()
    const frame = frameOfView(ws, inside)!
    // Asked for on the far side of each: the side of its direction wins.
    let next = pin(ws, inside, 'fuel', 'in', { x: frame.x + frame.width + 40, y: frame.y + 10 })
    next = pin(next, inside, 'torque', 'out', { x: frame.x - 80, y: frame.y + 10 })
    next = pin(next, inside, 'air', 'in', { x: frame.x + frame.width + 40, y: frame.y + frame.height })
    expect(() => validateWorkspace(next)).not.toThrow()
    expect(['fuel', 'torque', 'air'].map((id) => side(next, inside, id))).toEqual(['left', 'right', 'left'])
    // Two on one side stand apart.
    const view = next.views.find((one) => one.id === inside)!
    expect(view.positions.fuel!.y).not.toBe(view.positions.air!.y)
  })
})
