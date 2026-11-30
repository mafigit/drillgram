import { describe, expect, it } from 'vitest'
import type { LayoutEngine, RouteRequest, Routes } from 'tidy-layout'
import { routeWithClearLabels } from '../routeLabels'
import type { Box } from '../geometry'

const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** An engine that answers with these routes and label places, whatever it is asked. */
const engine = (answer: Routes) => ({ route: (_: RouteRequest) => structuredClone(answer) }) as unknown as LayoutEngine

// Two cards side by side, 300 apart, and a level line between them.
const A = { id: 'a', x: 0, y: 0, width: 220, height: 120 }
const B = { id: 'b', x: 520, y: 0, width: 220, height: 120 }
const LINE = [{ x: 220, y: 60 }, { x: 520, y: 60 }]
const LABEL = { width: 200, height: 22 }
const request: RouteRequest = { cards: [A, B], connections: [{ from: 'a', to: 'b', label: LABEL }] }

describe('routeWithClearLabels', () => {
  it('leaves a label where the engine put it when it lies on nothing', () => {
    const answer = routeWithClearLabels(engine({ routes: [LINE], labels: [{ x: 270, y: 30 }] }), request)
    expect(answer.labels[0]).toEqual({ x: 270, y: 30 })
  })

  it('moves a label off a card to beside its line', () => {
    const answer = routeWithClearLabels(engine({ routes: [LINE], labels: [{ x: 160, y: 30 }] }), request)
    const box = { ...answer.labels[0]!, ...LABEL }
    expect(overlap(box, A) || overlap(box, B)).toBe(false)
    // Beside the line: right above or under it.
    expect(Math.min(Math.abs(box.y + box.height - 60), Math.abs(box.y - 60))).toBeLessThanOrEqual(8)
  })

  it('moves a label off the line of a frame it was asked to keep off, to beside its line on one side of it', () => {
    // A frame's line crosses the line at x 450: the label lay across it.
    const frameLine = { x: 450, y: -100, width: 0, height: 400 }
    const answer = routeWithClearLabels(engine({ routes: [LINE], labels: [{ x: 300, y: 34 }] }), request, () => [frameLine])
    const box = { ...answer.labels[0]!, ...LABEL }
    expect(overlap(box, frameLine) || overlap(box, A) || overlap(box, B)).toBe(false)
    expect(Math.min(Math.abs(box.y + box.height - 60), Math.abs(box.y - 60))).toBeLessThanOrEqual(8)
  })

  it('keeps a label off only what it was asked to keep off', () => {
    const frameLine = { x: 450, y: -100, width: 0, height: 400 }
    const two: RouteRequest = { ...request, connections: [request.connections[0]!, { from: 'b', to: 'a', label: LABEL }] }
    const other = [{ x: 520, y: 100 }, { x: 220, y: 100 }]
    const answer = routeWithClearLabels(engine({ routes: [LINE, other], labels: [{ x: 230, y: 30 }, { x: 300, y: 130 }] }), two, (i) => (i === 0 ? [frameLine] : []))
    expect(answer.labels[1]).toEqual({ x: 300, y: 130 })
  })
})
