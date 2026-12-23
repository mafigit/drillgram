import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, emptyWorkspace } from '@drillgram/model'
import { itemMoved, messageDropped, timeDropped } from '../itemDrag'
import type { Opened } from '../places'

// Where a message or a state change that is let go lands (#119, J107, J115).

describe('a message dragged up or down a sequence diagram', () => {
  const rows = [{ id: 'a', y: 100 }, { id: 'b', y: 140 }, { id: 'c', y: 200 }]

  it('takes the row nearest to where it is let go, the upper of two as near', () => {
    expect(messageDropped(rows, 'a', 21)).toEqual({ lands: 1 })
    expect(messageDropped(rows, 'a', 70)).toEqual({ lands: 1 })
    expect(messageDropped(rows, 'a', 70.5)).toEqual({ lands: 2 })
    expect(messageDropped(rows, 'c', -900)).toEqual({ lands: 0 })
    expect(messageDropped(rows, 'b', 900)).toEqual({ lands: 2 })
  })

  it('stays where its own row is the nearest, and where it is there no more', () => {
    expect(messageDropped(rows, 'a', 20)).toEqual({})
    expect(messageDropped(rows, 'c', -30)).toEqual({ lands: 1 })
    expect(messageDropped(rows, 'c', -29)).toEqual({})
    expect(messageDropped(rows, 'gone', 40)).toEqual({})
  })

  it('is pressed where it moved less than 4 px', () => {
    for (const by of [0, 3.9, -3.9]) expect(messageDropped(rows, 'a', by)).toEqual({ press: true })
    expect(messageDropped(rows, 'a', 4)).toEqual({})
  })
})

describe('a state change or a message dragged along the time', () => {
  const scale = { unit: 28, step: 2 }

  it('takes the tick nearest to where it is let go, none before the time 0', () => {
    expect(timeDropped(scale, 4, 56)).toEqual({ lands: 6 })
    expect(timeDropped(scale, 4, -84)).toEqual({ lands: 2 })
    expect(timeDropped(scale, 4, -900)).toEqual({ lands: 0 })
    expect(timeDropped(scale, 3, 5)).toEqual({ lands: 4 })
  })

  it('stays where that is its own time, and is pressed where it moved less than 4 px', () => {
    expect(timeDropped(scale, 4, 27)).toEqual({})
    expect(timeDropped(scale, 0, -200)).toEqual({})
    expect(timeDropped(scale, 3, -3.9)).toEqual({ press: true })
  })
})

describe('the change that moves it', () => {
  /** An interaction of "Customer" and "Shop", drawn as a sequence and as a timing diagram. */
  function drawn(notation: 'umlSequence' | 'umlTiming'): Opened {
    let ws = emptyWorkspace()
    for (const name of ['Customer', 'Shop']) ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', name)
    const [customer, shop] = ws.model.objects.map((object) => object.id) as [string, string]
    const change = (id: string, lifeline: string, at: number) => ({ id, lifeline, at, state: 'Busy' })
    const view = { ...ws.views[0]!, id: 'v', notation, interaction: 'i1' }
    const interactions = { i1: { lifelines: [{ object: customer }, { object: shop }], fragments: [], stateChanges: [change('s1', customer, 0), change('s2', customer, 3), change('s3', shop, 2.5)] } }
    return { workspace: { ...ws, views: [...ws.views, view], interactions }, view }
  }

  it('puts it on another row, at another time', () => {
    expect(itemMoved(drawn('umlSequence'), { type: 'message', id: 'm1' }, 2)).toEqual({ event: { type: 'messageMoved', view: 'v', message: 'm1', position: 2 } })
    expect(itemMoved(drawn('umlTiming'), { type: 'message', id: 'm1' }, 2)).toEqual({ event: { type: 'messageEdited', view: 'v', message: 'm1', at: 2 } })
    expect(itemMoved(drawn('umlTiming'), { type: 'stateChange', id: 's1' }, 2)).toEqual({ event: { type: 'stateChangeEdited', view: 'v', change: 's1', at: 2 } })
  })

  it('is refused in words at a time at which its own lifeline changes its state already', () => {
    expect(itemMoved(drawn('umlTiming'), { type: 'stateChange', id: 's1' }, 3)).toEqual({ refused: 'Customer already changes its state at 3.' })
    expect(itemMoved(drawn('umlTiming'), { type: 'stateChange', id: 's2' }, 0)).toEqual({ refused: 'Customer already changes its state at 0.' })
    expect(itemMoved(drawn('umlTiming'), { type: 'stateChange', id: 's1' }, 2.5)).toHaveProperty('event')
  })
})
