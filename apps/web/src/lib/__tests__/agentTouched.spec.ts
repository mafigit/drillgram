import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { touchedBy } from '../agentTouched'

const apply = (ws: Workspace, ...events: WorkspaceEvent[]) => events.reduce(applyEvent, ws)
const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
const id = (ws: Workspace, name: string) => ws.model.objects.find((object) => object.name === name)!.id

describe('touchedBy', () => {
  const two = apply(emptyWorkspace(), add('Shop'), add('Bank'))

  it('is the box an agent added, not the ones that were there', () => {
    const after = apply(two, add('Ledger'))
    expect([...touchedBy(two, after, ROOT_VIEW_ID)]).toEqual([id(after, 'Ledger')])
  })

  it('is the box that was changed, and the card that was moved', () => {
    const [shop, bank] = [id(two, 'Shop'), id(two, 'Bank')]
    const renamed = apply(two, { type: 'objectRenamed', object: shop, name: 'Web Shop' })
    expect([...touchedBy(two, renamed, ROOT_VIEW_ID)]).toEqual([shop])
    const moved = apply(two, { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: bank, to: { x: 960, y: 480 } }] })
    expect([...touchedBy(two, moved, ROOT_VIEW_ID)]).toEqual([bank])
  })

  it('is the line that was drawn', () => {
    const after = apply(two, { type: 'connected', view: ROOT_VIEW_ID, from: id(two, 'Shop'), to: id(two, 'Bank'), label: 'Pays' })
    expect([...touchedBy(two, after, ROOT_VIEW_ID)]).toEqual([after.model.connections[0]!.id])
  })
})
