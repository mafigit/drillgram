// A diagram of any size as a file for the viewer (J80): systems in rows, each with a line to its
// neighbour, made here and not by clicks. The viewer reads what a workspace's file holds.

const STEP = { x: 320, y: 240 }

/** The name of the card in a row and a column. */
export const cardAt = (row: number, column: number) => `System ${row}.${column}`

/** `rows` times `columns` cards; every tenth line has a label, the first row stands in a frame. */
export function largeDiagram(rows: number, columns: number): string {
  const cells = Array.from({ length: rows * columns }, (_, i) => ({ id: `s${i}`, row: Math.floor(i / columns), column: i % columns }))
  const lines = cells.filter(({ column }) => column > 0).map(({ id, row, column }, i) => ({ id: `c${i}`, from: `s${row * columns + column - 1}`, to: id, ...(i % 10 === 0 && { label: `Calls ${i}` }) }))
  const view = {
    id: 'landscape',
    positions: Object.fromEntries(cells.map(({ id, row, column }) => [id, { x: 40 + column * STEP.x, y: 40 + row * STEP.y }])),
    connections: lines.map(({ id }) => id),
    groups: [{ id: 'first', name: 'First row', members: cells.filter(({ row }) => row === 0).map(({ id }) => id) }],
  }
  const objects = cells.map(({ id, row, column }) => ({ id, kind: 'softwareSystem', name: cardAt(row, column), description: `Works in row ${row}` }))
  return JSON.stringify({ format: 'drillgram-diagram', version: 1, name: 'A large landscape', view: 'landscape', workspace: { model: { objects, connections: lines }, views: [view] } })
}
