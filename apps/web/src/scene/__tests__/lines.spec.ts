import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { linesOfView } from '../lines'
import { hiddenOf } from '../reader'

// What lines a view shows (#112): the connections drawn on it, those lifted from inside its cards,
// a flow's steps; each with what it says. Out go the lines of a box the reader's tags leave out.

const play = (events: WorkspaceEvent[], ws: Workspace = emptyWorkspace()) => events.reduce(applyEvent, ws)
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const add = (name: string, view = ROOT_VIEW_ID): WorkspaceEvent => ({ type: 'objectAdded', view, kind: 'softwareSystem', name })

function shop() {
  const ws = play([add('Shop'), add('Bank'), add('Mail')])
  return play(
    [
      { type: 'connected', view: ROOT_VIEW_ID, from: idOf(ws, 'Shop'), to: idOf(ws, 'Bank'), label: 'Pays with', technology: 'HTTPS' },
      { type: 'connected', view: ROOT_VIEW_ID, from: idOf(ws, 'Shop'), to: idOf(ws, 'Mail') },
    ],
    ws,
  )
}

describe('linesOfView', () => {
  it('gives the connections drawn on the view, each saying what it is for and how', () => {
    const ws = shop()
    const lines = linesOfView(openView(ws, ROOT_VIEW_ID), ROOT_VIEW_ID, new Set())
    expect(lines.map(({ from, to, label, lifted }) => ({ from, to, label, lifted }))).toEqual([
      { from: idOf(ws, 'Shop'), to: idOf(ws, 'Bank'), label: 'Pays with [HTTPS]', lifted: false },
      { from: idOf(ws, 'Shop'), to: idOf(ws, 'Mail'), label: undefined, lifted: false },
    ])
    expect(lines.map((line) => line.id)).toEqual(ws.model.connections.map((c) => c.id))
  })

  it('leaves out the lines of a box the reader does not see', () => {
    const ws = shop()
    const lines = linesOfView(openView(ws, ROOT_VIEW_ID), ROOT_VIEW_ID, new Set([idOf(ws, 'Bank')]))
    expect(lines.map((line) => line.to)).toEqual([idOf(ws, 'Mail')])
  })

  it('lifts a connection made inside a card to that card, once per pair and way round', () => {
    // Ledger is around the frame inside Shop as it is connected to Shop, the other way round.
    const ledger = play([add('Ledger')], shop())
    const ws0 = play([{ type: 'connected', view: ROOT_VIEW_ID, from: idOf(ledger, 'Ledger'), to: idOf(ledger, 'Shop') }], ledger)
    const inside = `inside-${idOf(ws0, 'Shop')}`
    const opened = play([{ type: 'objectAdded', view: inside, kind: 'container', name: 'Web' }], openView(ws0, inside))
    const ws = play([{ type: 'connected', view: inside, from: idOf(opened, 'Web'), to: idOf(opened, 'Ledger'), label: 'Books' }], opened)
    const lifted = linesOfView(openView(ws, ROOT_VIEW_ID), ROOT_VIEW_ID, new Set()).filter((line) => line.lifted)
    expect(lifted.map(({ id, from, to, label }) => ({ id, from, to, label }))).toEqual([{ id: `lifted ${idOf(ws, 'Shop')} ${idOf(ws, 'Ledger')}`, from: idOf(ws, 'Shop'), to: idOf(ws, 'Ledger'), label: 'Books' }])
  })

  it("draws a flow's steps as numbered lines, and none where the flow is a sequence", () => {
    const ws = shop()
    const flowed = play([{ type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Order' }], ws)
    const flow = flowed.views.find((v) => v.flow)!.id
    const [pays] = ws.model.connections
    const stepped = play([{ type: 'flowStepAdded', view: flow, connection: pays!.id, text: 'Pays' }], openView(flowed, flow))
    const steps = linesOfView(openView(stepped, flow), flow, new Set())
    expect(steps.map(({ id, label }) => ({ id, label }))).toEqual([{ id: `flow ${idOf(ws, 'Shop')} ${idOf(ws, 'Bank')}`, label: '1. Pays' }])
    const told = play([{ type: 'flowStyleSet', view: flow, style: 'sequence' }], stepped)
    expect(linesOfView(openView(told, flow), flow, new Set())).toEqual([])
  })
})

describe('hiddenOf', () => {
  it('leaves out the boxes without a tag focused on, and those with a tag hidden', () => {
    let ws = shop()
    ws = play([{ type: 'objectTagged', object: idOf(ws, 'Bank'), group: 'Team', tag: 'Payments' }], ws)
    const tag = ws.tags![0]!.tags[0]!.id
    expect(hiddenOf(ws, { focus: [], hidden: [] })).toEqual(new Set())
    expect(hiddenOf(ws, { focus: [], hidden: [tag] })).toEqual(new Set([idOf(ws, 'Bank')]))
    expect(hiddenOf(ws, { focus: [tag], hidden: [] })).toEqual(new Set([idOf(ws, 'Shop'), idOf(ws, 'Mail')]))
    expect(hiddenOf(ws, { focus: ['gone'], hidden: ['gone'] })).toEqual(new Set())
  })
})
