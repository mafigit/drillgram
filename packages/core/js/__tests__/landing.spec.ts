// Where a card a person drags lands on a view full of frames (J23, J79, J96, #119). What is in its way
// is worked out once and asked of a whole column or row of the grid at a time (`KeptClear`); here
// it is held to the plain rule, asked of one place after the other, and the core to the web. Drawn
// worlds: frames in frames and over each other, the opened box's frame, a boundary around that,
// notes, parts in parts, boxes the view does not show, cards of many sizes (groupWorld.ts,
// arrangeWorlds.ts).
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { allClear, applyEvent, enclosingKeptClear, enclosingStaysClear, groupFramesStayClear, groupsKeptClear, openView, stickyNotes } from '@drillgram/model'
import type { Point, Workspace, WorkspaceEvent } from '@drillgram/model'
import { nearestClear, nearestPlace } from '../../../../apps/web/src/components/canvas/blockPlace'
import { labelBox } from '../../../../apps/web/src/components/canvas/labelSize'
import { loadLayoutEngine } from '../../../layout/js/index'
import type { LayoutEngine } from '../../../layout/js/index'
import { loadCore } from '../index'
import type { Core } from '../index'
import { framedWorld, nestedWorld } from './arrangeWorlds'
import { drawnFor } from './byName'
import type { Random } from './byName'
import { oneOf, vueFlow } from './canvasWorld'
import type { Flowing } from './canvasWorld'
import { clientCounting, coreMeasured, nameWidthOf } from './coreMeasure'
import { groupWorld } from './groupWorld'
import { LookModel } from './lookModel'
import { below, counted } from './sideBySide'
import type { Counts } from './sideBySide'

let core: Core
let engine: LayoutEngine
let flow: Flowing
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  engine = await loadLayoutEngine(await readFile(new URL('../../../layout/pkg/tidy_layout.wasm', import.meta.url)))
  flow = await vueFlow()
})

/** Drawn worlds, and a view of each with cards. */
function* worlds(name: string, count: number): Generator<{ name: string; random: Random; workspace: Workspace; view: string }> {
  for (let at = 0; at < count; at++) {
    const random = drawnFor(`${name} ${at}`)
    const made = at % 4 < 2 ? groupWorld(random) : { workspace: (at % 4 === 2 ? framedWorld : nestedWorld)(random), view: '' }
    const views = made.workspace.views.filter((view) => Object.keys(view.positions).length > 1)
    const view = made.view || (views.length > 0 && oneOf(random, views).id)
    if (view) yield { name: `${name} ${at}`, random, workspace: openView(made.workspace, view), view }
  }
}

/** On or beside a card, or anywhere around. */
function wantedOn(random: Random, places: readonly Point[]): Point {
  const { x, y } = oneOf(random, places)
  const by = oneOf(random, [30, 400, 1500])
  return { x: x + (random() - 0.5) * by, y: y + (random() - 0.5) * by }
}

describe('a card dragged on a view full of frames (#119)', () => {
  it('is kept from the places the plain rule keeps it from, and has the one nearest that this leaves', () => {
    const counts: Counts = {}
    const wrong: string[] = []
    for (const { name, random, workspace, view: id } of worlds('kept', 500)) {
      const view = workspace.views.find((one) => one.id === id)!
      const [cards, places, notes] = [Object.keys(view.positions), Object.values(view.positions), stickyNotes(workspace)]
      for (let i = 0; i < 6 && wrong.length < 5; i++) {
        const card = random() < 0.98 ? oneOf(random, cards) : 'gone'
        const [groups, enclosing] = [groupsKeptClear(view, card, notes), enclosingKeptClear(workspace, id, card)]
        for (let j = 0; j < 12; j++) {
          const at = j === 0 && view.positions[card] ? view.positions[card] : wantedOn(random, places)
          for (const [what, kept, plain] of [['groups', groups, groupFramesStayClear(view, { [card]: at }, notes)], ['enclosing', enclosing, enclosingStaysClear(workspace, id, { [card]: at })]] as const) {
            if (allClear(kept, at) !== plain) wrong.push(`${name}: ${card} at ${JSON.stringify(at)}: ${what} ${plain ? 'let it' : 'do not'}, by the plain rule`)
            counted(counts, `${what} ${kept.length === 0 ? 'ask nothing' : plain ? 'let it' : 'do not'}`)
          }
        }
        const [wanted, kept] = [wantedOn(random, places), [...groups, ...enclosing]]
        const [near, plain] = [nearestClear(wanted, 20, kept, 14), nearestPlace(wanted, 20, (at) => allClear(kept, at), 14)]
        if (!Object.is(near?.x, plain?.x) || !Object.is(near?.y, plain?.y)) wrong.push(`${name}: ${card} nearest to ${JSON.stringify(wanted)}: ${JSON.stringify(near)}, by the plain rule ${JSON.stringify(plain)}`)
        const there = plain && Math.hypot(plain.x - wanted.x, plain.y - wanted.y) < 15
        counted(counts, !plain ? 'none near' : there ? 'right there' : 'near')
      }
    }
    console.info(`kept clear: ${JSON.stringify(counts)}`)
    expect(wrong).toEqual([])
    // About half of what there was on 2026-12-23, never lowered.
    expect(below(counts, { 'groups let it': 5_200, 'groups do not': 4_600, 'enclosing let it': 2_700, 'enclosing do not': 280, 'right there': 1_000, near: 270, 'none near': 150 })).toEqual([])
  })

  it('shows and lands in the core as on the web, alone and with others', () => {
    const counts: Counts = {}
    const wrong: string[] = []
    const { measure } = clientCounting(coreMeasured(core))
    const labelSize = (text: string) => labelBox(core.text.width('label', text, measure))
    for (const { name, random, workspace, view } of worlds('dragged', 500)) {
      const handle = core.sessions.open({ base: workspace })
      if (typeof handle !== 'number') throw new Error(`${name}: ${JSON.stringify(handle)}`)
      core.sessions.set(handle, { view })
      const model = new LookModel(core.sessions.shown(handle), labelSize, nameWidthOf(core, measure), flow, engine)
      model.settle(core.sessions.shown(handle))
      const { cards, boxes } = model.parts()
      for (let i = 0; i < 5 && wrong.length < 5; i++) {
        const select = { do: 'select' as const, cards: cards.filter(() => random() < 0.15).map((one) => one.id) }
        core.sessions.look(handle, select, measure)
        model.step(select)
        const card = oneOf(random, cards).id
        const from = boxes[cards.findIndex((one) => one.id === card)]!
        const to = wantedOn(random, boxes)
        const held = model.grab(card, from)
        const now = held?.to(to)
        const [shown, theirs] = [core.sessions.drag(handle, { card, from, to }, measure), now ? model.drag(card, now) : null]
        if (JSON.stringify(shown) !== JSON.stringify(theirs)) wrong.push(`${name}: ${card} to ${JSON.stringify(to)}: ${JSON.stringify(shown)}, on the web ${JSON.stringify(theirs)}`)
        const kept = (event: WorkspaceEvent) => [applyEvent(workspace, event)].find((after) => after !== workspace)
        const [dropped, said] = [core.sessions.drop(handle, { card, from, to }, undefined, measure), now ? model.drop(now, card, kept).said : null]
        if (JSON.stringify(dropped) !== JSON.stringify(said)) wrong.push(`${name}: ${card} let go at ${JSON.stringify(to)}: ${JSON.stringify(dropped)}, on the web ${JSON.stringify(said)}`)
        held?.letGo(to)
        const lands = theirs?.lands
        counted(counts, !now ? 'not dragged' : now.length > 1 ? (said?.refused ? 'several refused' : 'several') : !lands ? 'a lifeline' : lands.x === from.x && lands.y === from.y ? 'stays' : Math.hypot(lands.x - now[0]!.at.x, lands.y - now[0]!.at.y) < 15 ? 'right there' : 'elsewhere')
      }
      core.sessions.free(handle)
    }
    console.info(`dragged: ${JSON.stringify(counts)}`)
    expect(wrong).toEqual([])
    expect(below(counts, { stays: 160, elsewhere: 530, 'right there': 400, several: 80, 'several refused': 40 })).toEqual([])
  })
})
