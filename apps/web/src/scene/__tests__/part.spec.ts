import { describe, expect, it } from 'vitest'
import { displayListOf } from '../drawing'
import { partOf, wholeOf } from '../part'
import type { Area } from '../part'
import type { Scene } from '../scene'
import type { DisplayItem } from '../display'

// A part of a diagram drawn by itself (J201).

const measure = (text: string) => text.length * 7

/** Twenty by twenty cards, 300 pixels apart, each with a line to the next. */
function grid(): Scene {
  const at = (i: number) => ({ x: (i % 20) * 300 - 900, y: Math.floor(i / 20) * 200 - 700 })
  const cards = Array.from({ length: 400 }, (_, i) => ({ id: `c${i}`, ...at(i), width: 220, height: 120, kind: 'softwareSystem', name: `Card ${i}`, icons: [] }))
  const connectors = cards.slice(1).map((to, i) => {
    const from = cards[i]!
    const points = [{ x: from.x + 220, y: from.y + 60 }, { x: to.x, y: to.y + 60 }]
    return { path: `M ${points.map((p) => `${p.x} ${p.y}`).join(' L ')}`, points, label: 'to', labelAt: { x: (points[0]!.x + points[1]!.x) / 2, y: (points[0]!.y + points[1]!.y) / 2 } }
  })
  return { title: 'All', file: 'All', cards, connectors, groups: [{ name: 'Team', x: -920, y: -740, width: 600, height: 400 }], key: {}, meanings: {} } as unknown as Scene
}

const textsOf = (items: readonly DisplayItem[]): string[] => items.flatMap((item) => (item.type === 'text' ? [item.text] : item.type === 'group' ? textsOf(item.items) : []))

describe('a part of a diagram (J201)', () => {
  const scene = grid()
  const drawnOf = (area: Area) => {
    const part = partOf(scene, measure, { area })
    return { ...part, list: displayListOf(part.scene, { measure, area: part.area }) }
  }

  it('is the area asked for to the pixel, moved to the corner of the picture', () => {
    const area = { x: -600, y: -500, width: 220, height: 120 }
    const { list, area: shown } = drawnOf(area)
    expect(shown).toEqual(area)
    expect(list).toMatchObject({ width: 220, height: 120, items: [{ type: 'rect', width: 220, height: 120 }, { type: 'group', at: { x: 600, y: 500 } }] })
    // Neither the title nor the key of the whole.
    expect(textsOf(list.items)).not.toContain('All')
    expect(textsOf(list.items)).toContain('Card 21')
  })

  it('takes whole pixels around an area of parts of them, and no more than the diagram has', () => {
    expect(drawnOf({ x: 0.5, y: 0.5, width: 100, height: 100 }).area).toEqual({ x: 0, y: 0, width: 101, height: 101 })
    const whole = wholeOf(scene, measure)
    expect(drawnOf({ x: -1_000_000, y: -1_000_000, width: 2_000_000, height: 2_000_000 })).toMatchObject({ area: whole, whole })
    expect(drawnOf({ x: -5000, y: -5000, width: 4200, height: 4400 }).area).toEqual({ x: whole.x, y: whole.y, width: -800 - whole.x, height: -600 - whole.y })
  })

  it('has every card and line that reaches into it, and draws few of the others', () => {
    for (const area of [{ x: 0, y: 0, width: 700, height: 500 }, { x: 121, y: 21, width: 78, height: 60 }, { x: 5000, y: 3000, width: 400, height: 400 }]) {
      const { scene: kept } = drawnOf(area)
      const into = scene.cards.filter((c) => c.x < area.x + area.width && c.x + c.width > area.x && c.y < area.y + area.height && c.y + c.height > area.y)
      expect(kept.cards.map((c) => c.id)).toEqual(expect.arrayContaining(into.map((c) => c.id)))
      expect(kept.cards.length).toBeLessThan(20)
      expect(kept.connectors.length).toBeLessThan(40)
    }
    // Between two cards there is only the line, and a frame that lies around all of it is there too.
    expect(textsOf(drawnOf({ x: -670, y: -650, width: 60, height: 30 }).list.items)).toEqual(expect.arrayContaining(['to', 'Team']))
  })

  it('is around cards and frames with a little room', () => {
    const { area } = partOf(scene, measure, { around: ['c63', { x: 300, y: 0, width: 220, height: 120 }] })
    expect(area).toEqual({ x: -48, y: -148, width: 616, height: 316 })
  })

  it('is refused where nothing of the diagram is', () => {
    expect(() => drawnOf({ x: 90_000, y: 0, width: 100, height: 100 })).toThrow(/^This area is outside of the diagram, which takes x -\d+, y -\d+, width \d+, height \d+\. Ask for one in it, or for boxes by name\.$/)
  })
})
