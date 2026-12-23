import type { Page } from '@playwright/test'

// A diagram of any size as a file for the viewer (J80): systems in rows, each with a line to its
// neighbour, made here and not by clicks. The viewer reads what a workspace's file holds.

const STEP = { x: 320, y: 240 }

/** The name of the card in a row and a column. */
export const cardAt = (row: number, column: number) => `System ${row}.${column}`

/** `rows` times `columns` cards; every tenth line has a label, the first row stands in a frame. `around`: every third card has a line to the next but one too, which goes round the card between, over it, as that stands lower. */
export function largeDiagram(rows: number, columns: number, { around = false } = {}): string {
  const cells = Array.from({ length: rows * columns }, (_, i) => ({ id: `s${i}`, row: Math.floor(i / columns), column: i % columns }))
  const lines = cells.filter(({ column }) => column > 0).map(({ id, row, column }, i) => ({ id: `c${i}`, from: `s${row * columns + column - 1}`, to: id, ...(i % 10 === 0 && { label: `Calls ${i}` }) }))
  if (around) for (const { id, row, column } of cells) if (column % 3 === 0 && column + 2 < columns) lines.push({ id: `a${id}`, from: id, to: `s${row * columns + column + 2}` })
  const view = {
    id: 'landscape',
    positions: Object.fromEntries(cells.map(({ id, row, column }) => [id, { x: 40 + column * STEP.x, y: 40 + row * STEP.y + (around && column % 3 === 1 ? 40 : 0) }])),
    connections: lines.map(({ id }) => id),
    groups: [{ id: 'first', name: 'First row', members: cells.filter(({ row }) => row === 0).map(({ id }) => id) }],
  }
  const objects = cells.map(({ id, row, column }) => ({ id, kind: 'softwareSystem', name: cardAt(row, column), description: `Works in row ${row}` }))
  return JSON.stringify({ format: 'drillgram-diagram', version: 1, name: 'A large landscape', view: 'landscape', workspace: { model: { objects, connections: lines }, views: [view] } })
}

/**
 * On the page to be opened, the worker that lays the lines is asked for those of 200 cards or more
 * only at `lay`: what is there before all lines are is seen then. `held`: how many such asks wait.
 */
export async function holdLines(page: Page): Promise<{ held: () => Promise<number>; lay: () => Promise<void> }> {
  type Holds = { heldAsks: (() => void)[]; laysAll: boolean }
  await page.addInitScript(() => {
    const holds = Object.assign(window as unknown as Holds, { heldAsks: [], laysAll: false })
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      const send = () => (post as (...args: unknown[]) => void).call(this, message, ...rest)
      const { ask } = (message ?? {}) as { ask?: { request: { cards: unknown[] } } }
      if (!holds.laysAll && ask && ask.request.cards.length >= 200) holds.heldAsks.push(send)
      else send()
    }
  })
  return {
    held: () => page.evaluate(() => (window as unknown as Holds).heldAsks.length),
    lay: () =>
      page.evaluate(() => {
        const holds = window as unknown as Holds
        holds.laysAll = true
        holds.heldAsks.splice(0).forEach((send) => send())
      }),
  }
}
