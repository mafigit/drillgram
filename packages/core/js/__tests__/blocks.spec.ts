// What Arrange works out around the layout engine (#119): where a card stands beside a frame, a
// label beside its line, a part in its owner's card. In session.arrange.spec.ts little of it shows: a label
// is only clear of a card or not, two rows seldom meet at a corner, and a container is seldom sized
// by its title. So apps/web's own functions
// answer seeded cases here, kept in src/session/testdata/arrange.json, and the Rust tests
// (session/arrange.rs, session/blocks.rs) expect the same answers. This spec expects the file to
// say what apps/web says; `BLOCKS_RECORD=1` writes it anew.
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { ROOT_VIEW_ID, emptyWorkspace, importDiagram, importedLines } from '@drillgram/model'
import type { Diagram } from '@drillgram/model'
import { besideTheirCards } from '../../../../apps/web/src/components/canvas/besideFrame'
import type { Side } from '../../../../apps/web/src/components/canvas/besideFrame'
import { clearPlaces, routeWithClearLabels } from '../../../../apps/web/src/components/canvas/routeLabels'
import { arrangeNested } from '../../../../apps/web/src/lib/arrangeNested'
import type { ArrangeCard, ArrangeLink, Reach } from '../../../../apps/web/src/lib/arrangeNested'
import { loadLayoutEngine } from '../../../layout/js/index'
import { seeded } from './logWorld'

const FILE = new URL('../../src/session/testdata/arrange.json', import.meta.url)
type Random = () => number
type Four = [number, number, number, number]
const pick = <T>(random: Random, from: readonly T[]): T => from[Math.floor(random() * from.length)]!
const times = <T>(count: number, make: (at: number) => T): T[] => Array.from({ length: count }, (_, at) => make(at))
const between = (random: Random, least: number, most: number) => least + Math.floor(random() * (most - least + 1))
const boxOf = ([x, y, width, height]: Four) => ({ x, y, width, height })
const four = (box: { x: number; y: number; width: number; height: number }): Four => [box.x, box.y, box.width, box.height]

/** Cards around a frame of 400 × 300, on a coarse grid, so that sides tie and rows meet at a corner. */
function beside(random: Random) {
  const frame: Four = [0, 0, 400, 300]
  const inside = times(between(random, 1, 3), (at): [string, Four] => [`in${at}`, [50 * between(random, 0, 6), 50 * between(random, 0, 4), 100, 50]])
  const outside = times(between(random, 1, 5), (at): [string, Four] => [pick(random, ['b', 'B', 'ä', '😀', '￿', 'z']) + at, [100 * between(random, -4, 6), 50 * between(random, -8, 12), pick(random, [100, 200, 320]), pick(random, [50, 100, 210])]])
  const ids = [...inside, ...outside].map(([id]) => id)
  const lines = times(between(random, 0, 5), (): [string, string] => [pick(random, ids), pick(random, ids)])
  const off = pick(random, [60, 60, 95])
  const cards = (from: [string, Four][]) => from.map(([id, box]) => ({ id, ...boxOf(box) }))
  const asked = { top: off, right: off + 7, bottom: off + 20, left: off - 13 } satisfies Record<Side, number>
  const said = besideTheirCards(boxOf(frame), cards(inside), cards(outside), lines.map(([from, to]) => ({ from, to })), 60, 20, (_card, side) => asked[side])
  return { frame, inside, outside, lines, off, said: said?.map((card): [string, Four] => [card.id, four(card)]) ?? null }
}

/** A line of a few pieces, with cards and other lines in the way of its label. */
function label(random: Random) {
  let [x, y] = [0, 0]
  let upright = random() < 0.5
  const route: [number, number][] = [[x, y]]
  for (let n = between(random, 1, 3); n > 0; n--) {
    const by = pick(random, [-1, 1]) * between(random, 2, 30) * 10
    if (upright) y += by
    else x += by
    upright = !upright
    route.push([x, y])
  }
  const size: [number, number] = [pick(random, [20, 60, 110]), 22]
  const others = times(between(random, 0, 7), (): Four => [10 * between(random, -35, 30), 10 * between(random, -35, 30), pick(random, [0, 60, 120, 260]), pick(random, [0, 40, 120])])
  const corner = clearPlaces(route.map(([a, b]) => ({ x: a, y: b })), { width: size[0], height: size[1] }, others.map(boxOf))[0]?.corner
  return { route, size, others, said: corner ? [corner.x + 0, corner.y + 0] : null }
}

/**
 * An arranger that stands in for the engine, the same in Rust: the cards in a row, each lower by what
 * the lines say, so that another card, another line or another label is another answer.
 */
const inARow = async (cards: ArrangeCard[], links: ArrangeLink[]): Promise<ArrangeCard[]> => {
  const at = (id: string) => cards.findIndex((card) => card.id === id) + 1
  const low = links.reduce((sum, link, n) => sum + (n + 1) * (3 * at(link.from) + 5 * at(link.to) + (link.label?.width ?? 7)), 0)
  let x = 11
  return cards.map((card, n) => {
    const placed = { ...card, x, y: (n * low) % 97 }
    x += card.width + 60
    return placed
  })
}

/** Parts in parts, some asked for without all they hold, with what reaches out of them and the lines at every depth. */
async function nested(random: Random) {
  const cards = times(between(random, 2, 9), (at): [string, Four] => [`c${at}`, [10 * at, 7 * at, pick(random, [10, 24, 220]), pick(random, [10, 24, 120])]])
  const ids = cards.map(([id]) => id)
  const holds = ids.flatMap((id, at): [string, string][] => (at > 0 && random() < 0.7 ? [[id, ids[Math.floor(random() * at)]!]] : []))
  if (random() < 0.3) holds.push(['nobody', pick(random, ids)])
  const links = times(between(random, 0, 6), (): [string, string, number] => [pick(random, ids), pick(random, ids), pick(random, [0, 30, 41])])
  const reach = ids.map((): Four => [pick(random, [0, 12]), pick(random, [0, 0, 9]), pick(random, [0, 5]), pick(random, [0, 0, 14])])
  const titles = ids.map(() => pick(random, [0, 0, 230, 300]))
  const reached = (id: string): Reach => {
    const [left, top, right, bottom] = reach[ids.indexOf(id)]!
    return { left, top, right, bottom }
  }
  const asked = links.map(([from, to, width]): ArrangeLink => ({ from, to, ...(width > 0 && { label: { width, height: 22 } }) }))
  const said = await arrangeNested(cards.map(([id, box]) => ({ id, ...boxOf(box) })), asked, new Map(holds), inARow, reached, (id) => titles[ids.indexOf(id)]!)
  return { cards, holds, links, reach, titles, said: said.map((card): [string, Four] => [card.id, four(card)]) }
}

const LABELS = 0.9
/** Cards close together with wide labels between them: the engine puts some on a card, from where they are taken. */
async function routes(random: Random, engine: Awaited<ReturnType<typeof loadLayoutEngine>>) {
  const wide = between(random, 2, 3)
  const cards = times(between(random, 3, 7), (at): [string, Four] => [`c${at}`, [(at % wide) * 180, Math.floor(at / wide) * 120, 160, 100]])
  const links = times(between(random, 3, 8), (): [string, string, number] => {
    const from = Math.floor(random() * cards.length)
    return [`c${from}`, `c${(from + between(random, 1, cards.length - 1)) % cards.length}`, random() < LABELS ? between(random, 40, 220) : 0]
  })
  const request = {
    cards: cards.map(([id, box]) => ({ id, ...boxOf(box) })),
    connections: links.map(([from, to, width]) => ({ from, to, ...(width > 0 && { label: { width, height: 22 } }) })),
  }
  const [own, clear] = [engine.route(request), routeWithClearLabels(engine, request)]
  const at = (labels: readonly ({ x: number; y: number } | null)[]) => labels.map((one) => (one ? [one.x + 0, one.y + 0] : null))
  const moved = at(clear.labels).filter((one, n) => JSON.stringify(one) !== JSON.stringify(at(own.labels)[n])).length
  return { moved, kept: { cards, links, said: at(clear.labels) } }
}

/** The lines of an imported diagram, those between what is in the cards one level up, on an empty workspace and one that has it already. */
function lines(random: Random) {
  const names = times(between(random, 2, 7), (at) => `e${at}`)
  const elements = names.map((id, at) => {
    const parent = at > 1 && random() < 0.5 ? names[Math.floor(random() * 2)] : undefined
    return { id, name: `Box ${id}`, kind: parent === undefined ? 'softwareSystem' : 'container', ...(parent !== undefined && { inside: parent }) }
  })
  const relationships = times(between(random, 1, 7), () => {
    const label = pick(random, [undefined, 'uses', 'reads'])
    const technology = pick(random, [undefined, 'SQL'])
    return { from: pick(random, names), to: pick(random, names), ...(label !== undefined && { label }), ...(technology !== undefined && { technology }) }
  })
  const diagram = { elements, relationships } as unknown as Diagram
  const ws = random() < 0.3 ? importDiagram(emptyWorkspace(), ROOT_VIEW_ID, diagram) : emptyWorkspace()
  return { ws, diagram, said: importedLines(ws, ROOT_VIEW_ID, diagram).map((line) => [line.from, line.to, line.label ?? null]) }
}

it('keeps what apps/web answers around the layout engine, for the Rust tests to expect', async () => {
  const random = seeded(1191)
  const engine = await loadLayoutEngine(readFileSync(new URL('../../../layout/pkg/tidy_layout.wasm', import.meta.url)))
  const said = { beside: times(120, () => beside(random)), labels: times(160, () => label(random)), lines: times(30, () => lines(random)), nested: [] as unknown[], routes: [] as unknown[] }
  for (let n = 0; n < 80; n++) said.nested.push(await nested(random))
  // Those where two labels or more are taken off a card: the later ones keep off the earlier.
  for (let n = 0; n < 3000 && said.routes.length < 40; n++) {
    const { moved, kept } = await routes(random, engine)
    if (moved > 1) said.routes.push(kept)
  }
  expect(said.routes.length).toBe(40)
  expect(said.beside.filter((one) => one.said === null).length, 'rows that meet at a corner').toBeGreaterThan(5)
  expect(said.lines.filter(({ diagram, said }) => said.some(([from, to]) => !diagram.relationships.some((one) => one.from === from && one.to === to))).length, 'lines one level up').toBeGreaterThan(5)
  const text = `{\n${Object.entries(said).map(([name, cases]) => `"${name}": [\n${cases.map((one) => JSON.stringify(one)).join(',\n')}\n]`).join(',\n')}\n}\n`
  if (process.env['BLOCKS_RECORD']) writeFileSync(FILE, text)
  expect(JSON.parse(readFileSync(FILE, 'utf8')), 'src/session/testdata/arrange.json is not what apps/web answers: BLOCKS_RECORD=1').toEqual(JSON.parse(text))
})
