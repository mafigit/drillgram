import { describe, it, expect } from 'vitest'
import { CARD, FRAME, ROOT_VIEW_ID, addObject, emptyWorkspace, ensureViewInside, findViewInside, syncView, validateWorkspace } from '../workspace'
import type { Workspace } from '../workspace'

// What an opened box is connected to stands around its frame (`withNeighbours`): who points at
// its parts above it, what they point at below it. Many of them wrap at the frame's width (#66):
// one long row made the opened view so wide that, shown whole, its names could not be read.

/** The Shop with its parts, some people who use the first one and some systems it calls. */
function shop(parts: number, callers: number, callees: number): Workspace {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Shop')
  ws = ensureViewInside(ws, 'Shop')
  for (let i = 0; i < parts; i++) ws = addObject(ws, 'inside-Shop', 'container', `Part ${i}`)
  for (let i = 0; i < callers; i++) ws = addObject(ws, ROOT_VIEW_ID, 'person', `Caller ${i}`)
  for (let i = 0; i < callees; i++) ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', `Callee ${i}`)
  const connections = [
    ...Array.from({ length: callers }, (_, i) => ({ id: `in${i}`, from: `Caller${i}`, to: 'Part0', label: 'Uses' })),
    ...Array.from({ length: callees }, (_, i) => ({ id: `out${i}`, from: 'Part0', to: `Callee${i}`, label: 'Calls' })),
  ]
  return syncView({ ...ws, model: { ...ws.model, connections } }, 'inside-Shop')
}

/** The rows of cards, nearest the frame first: the ids in each, from left to right. */
function rows(ws: Workspace, ids: string[], above: boolean): string[][] {
  const positions = findViewInside(ws, 'Shop')!.positions
  const ys = [...new Set(ids.map((id) => positions[id]!.y))].sort((a, b) => (above ? b - a : a - b))
  return ys.map((y) => ids.filter((id) => positions[id]!.y === y).sort((a, b) => positions[a]!.x - positions[b]!.x))
}

const names = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i}`)

describe('the cards around an opened box', () => {
  it('wrap at the width of its frame, the nearest row full, each row a card and a gap from the next', () => {
    // Four parts in a row: a frame four cards wide. Six above it, five below it.
    const ws = shop(4, 6, 5)
    validateWorkspace(ws)
    const positions = findViewInside(ws, 'Shop')!.positions
    const parts = names('Part', 4).map((id) => positions[id]!)
    const [left, right] = [Math.min(...parts.map((p) => p.x)) - FRAME.side, Math.max(...parts.map((p) => p.x)) + CARD.width + FRAME.side]
    const [top, bottom] = [Math.min(...parts.map((p) => p.y)) - FRAME.top, Math.max(...parts.map((p) => p.y)) + CARD.height + FRAME.bottom]
    const above = rows(ws, names('Caller', 6), true)
    const below = rows(ws, names('Callee', 5), false)
    expect(above.map((row) => row.length)).toEqual([4, 2])
    expect(below.map((row) => row.length)).toEqual([4, 1])
    for (const id of [...names('Caller', 6), ...names('Callee', 5)]) {
      expect(positions[id]!.x, id).toBeGreaterThanOrEqual(left)
      expect(positions[id]!.x + CARD.width, id).toBeLessThanOrEqual(right)
    }
    // The nearest row a gap from the frame, as it stood before; the next one a card and a gap further out.
    const y = (row: string[]) => positions[row[0]!]!.y
    expect(y(above[0]!)).toBe(top - FRAME.gap - CARD.height)
    expect(y(above[1]!)).toBe(y(above[0]!) - CARD.height - FRAME.gap)
    expect(y(below[0]!)).toBe(bottom + FRAME.gap)
    expect(y(below[1]!)).toBe(y(below[0]!) + CARD.height + FRAME.gap)
    // Each row starts at the frame's left, as the one row did.
    expect(above.map((row) => positions[row[0]!]!.x)).toEqual([parts[0]!.x, parts[0]!.x])
  })

  it('stand three to a row around a frame narrower than that, not in a tower over it', () => {
    const ws = shop(1, 5, 2)
    validateWorkspace(ws)
    expect(rows(ws, names('Caller', 5), true).map((row) => row.length)).toEqual([3, 2])
    expect(rows(ws, names('Callee', 2), false).map((row) => row.length)).toEqual([2])
  })

  it('stand in one row where they fit in it, as before', () => {
    const ws = shop(4, 4, 3)
    expect(rows(ws, names('Caller', 4), true).map((row) => row.length)).toEqual([4])
    expect(rows(ws, names('Callee', 3), false).map((row) => row.length)).toEqual([3])
  })
})
