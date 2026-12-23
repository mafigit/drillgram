import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadLayoutEngine } from 'tidy-layout'
import type { Routes } from 'tidy-layout'
import { framesOff, routeWithClearLabels } from '../../components/canvas/routeLabels'
import type { RouteAsk } from '../lineRouter'
import { askInSight } from '../linesInSight'

const SIZE = { width: 220, height: 120 }
/** Cards in `columns` columns, no two rows quite in line, each joined to the next one and to the one below, and every seventh to one further off. */
function grid(columns: number, rows: number): RouteAsk {
  const id = (x: number, y: number) => `${x}/${y}`
  const cards = Array.from({ length: columns * rows }, (_, i) => ({ id: id(i % columns, Math.floor(i / columns)), x: (i % columns) * 360 + ((i * 37) % 3) * 40, y: Math.floor(i / columns) * 260 + ((i * 23) % 5 === 0 ? 40 : 0), ...SIZE }))
  const connections = cards.flatMap((card, i) => {
    const [x, y] = [i % columns, Math.floor(i / columns)]
    return [[x + 1, y], [x, y + 1], ...(i % 7 === 0 ? [[x + 2, y + 1]] : [])].flatMap(([tx, ty]) => (tx! < columns && ty! < rows ? [{ from: card.id, to: id(tx!, ty!), label: { width: 60, height: 16 } }] : []))
  })
  return { request: { cards, connections } }
}
/** What a screen shows far out: some 11 by 9 cards. */
const SCREEN = { x: 3500, y: 2500, width: 4000, height: 2300 }

describe('askInSight', () => {
  it('asks for the cards in sight and just beyond, and the lines between them, and puts the answer where those lines are', () => {
    const whole = grid(30, 30)
    const { ask, lines, answered } = askInSight(whole, SCREEN)!
    const seen = whole.request.cards.filter(({ x, y }) => x + 220 > 3100 && x < 7900 && y + 120 > 2100 && y < 5200)
    expect(ask.request.cards).toEqual(seen)
    const ids = new Set(seen.map(({ id }) => id))
    expect(lines).toEqual(whole.request.connections.flatMap(({ from, to }, i) => (ids.has(from) && ids.has(to) ? [i] : [])))
    expect(ask.request.connections).toEqual(lines.map((i) => whole.request.connections[i]))
    expect(ask.keepOff).toBeUndefined()

    const answer: Routes = { routes: lines.map((i) => [{ x: i, y: 0 }]), labels: lines.map((i) => ({ x: i, y: 1 })) }
    const { routes, labels } = answered(answer)
    whole.request.connections.forEach((_, i) => {
      expect(routes[i]).toEqual(lines.includes(i) ? [{ x: i, y: 0 }] : [])
      expect(labels[i]).toEqual(lines.includes(i) ? { x: i, y: 1 } : null)
    })
  })

  it('has the labels keep off the frames in sight, as the whole does', () => {
    const whole = grid(30, 30)
    const [far, near, around] = [{ x: 0, y: 0, width: 300, height: 300 }, { x: 4200, y: 2700, width: 900, height: 700 }, { x: -50, y: -50, width: 12_000, height: 9000 }]
    whole.keepOff = { frames: [far, near, around], holding: whole.request.connections.map((_, i) => (i % 3 === 0 ? [0, 1, 2] : i % 3 === 1 ? [2] : [])) }
    const { ask, lines } = askInSight(whole, SCREEN)!
    expect(ask.keepOff!.frames).toEqual([near, around])
    lines.forEach((line, i) => {
      const off = framesOff(whole.keepOff!, line)
      expect(framesOff(ask.keepOff!, i)).toEqual(off.filter((edge) => !framesOff({ frames: [far], holding: [] }, 0).some((one) => JSON.stringify(one) === JSON.stringify(edge))))
    })
  })

  it('asks for the whole alone where that is as soon there: a small diagram, or most of it in sight, or nothing to lay', () => {
    // 144 cards with some 280 lines are laid in a tenth of a second or two.
    expect(askInSight(grid(12, 12), { x: 0, y: 0, width: 900, height: 900 })).toBeUndefined()
    expect(askInSight(grid(30, 30), { x: 0, y: 0, width: 10_000, height: 7000 })).toBeUndefined()
    expect(askInSight(grid(30, 30), { x: -5000, y: 0, width: 4000, height: 2300 })).toBeUndefined()
  })

  // Why it may be shown at all: where lines join neighbours, what is laid ahead is nearly always what
  // stands in the end. A line laid otherwise moves once all are laid.
  it('lays the lines in sight as they run once all are laid, 95 of 100 and more, their labels too', async () => {
    const engine = await loadLayoutEngine(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../packages/layout/pkg/tidy_layout.wasm')))
    const whole = grid(17, 17)
    const all = routeWithClearLabels(engine, whole.request, () => [])
    const { ask, lines, answered } = askInSight(whole, { x: 1500, y: 1000, width: 3600, height: 2300 })!
    const ahead = answered(routeWithClearLabels(engine, ask.request, () => []))
    const same = lines.filter((i) => JSON.stringify([ahead.routes[i], ahead.labels[i]]) === JSON.stringify([all.routes[i], all.labels[i]]))
    expect(lines.length).toBeGreaterThan(100)
    expect(same.length / lines.length).toBeGreaterThanOrEqual(0.95)
  }, 30_000)
})
