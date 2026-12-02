import { describe, expect, it } from 'vitest'
import { addMessage, addStateChange, addTimeConstraint, setTimelineStyle, timingLayout } from '@drillgram/model'
import type { Interaction } from '@drillgram/model'
import { diagramSvg } from '../svg'
import type { Scene } from '../svg'

// A UML timing diagram (J115) in the picture, as the canvas draws it (canvas/TimingLayer.vue): the
// bands with their state lines and value lifelines, the names of the states, the constraints and
// the time axis; its messages are the scene's connectors.

const measure = (text: string) => text.length * 7

function laid() {
  let i: Interaction = { lifelines: [{ object: 'Customer' }, { object: 'Shop' }], fragments: [] }
  i = addStateChange(i, { lifeline: 'Customer', at: 0, state: 'Idle' })
  i = addStateChange(i, { lifeline: 'Customer', at: 3, state: 'Waiting' })
  i = addStateChange(i, { lifeline: 'Shop', at: 0, state: 'Closed' })
  i = addTimeConstraint(i, { lifeline: 'Customer', from: 0, to: 3, text: '{t..t+3}' })
  i = setTimelineStyle(addMessage(i, { kind: 'async', from: 'Customer', to: 'Shop', text: 'order()', at: 3 }), 'Shop', 'value')
  const size = { width: 120, height: 60 }
  return timingLayout({ lifelines: [{ id: 'Customer', size }, { id: 'Shop', size }], interaction: i }, (text) => ({ width: measure(text), height: 16 }))
}

describe('a timing diagram in the picture (J115)', () => {
  it('draws each band, its state line or value lifeline, the names of the states, the constraint and the axis', () => {
    const layout = laid()
    const scene: Scene = {
      title: 'sd Order timing',
      cards: layout.order.map((id) => ({ ...layout.cards[id]!, name: id, kind: 'person' as const, external: false, icons: [] })),
      connectors: [],
      timing: { bands: layout.bands, constraints: layout.constraints, axis: layout.axis },
      key: { kinds: ['person'], external: false, relationships: false },
    }
    const doc = new DOMParser().parseFromString(diagramSvg(scene, { measure }), 'image/svg+xml')
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
    expect([...doc.querySelectorAll('[data-timeline]')].map((band) => band.getAttribute('data-timeline'))).toEqual(['state', 'value'])
    const texts = [...doc.getElementsByTagName('text')].map((text) => text.textContent)
    expect(texts).toEqual(expect.arrayContaining(['Idle', 'Waiting', 'Closed', '{t..t+3}', '0', '3']))
    expect(doc.querySelectorAll('[data-time-constraint]')).toHaveLength(1)
    // The picture is wide and high enough for the axis under the bands.
    const height = Number(doc.documentElement.getAttribute('height'))
    expect(height).toBeGreaterThan(layout.axis.y)
  })
})
