import { describe, expect, it } from 'vitest'
import { displayListOf } from '../drawing'
import type { DisplayItem, DisplayList, Paint } from '../display'
import type { Scene } from '../scene'
import { diagramSvg, svgOf } from '../../export/svg'
import { COLOURS } from '../../export/palette'

// The display list (#113): how a scene is drawn, as data. Every client draws it: the export and
// the web as SVG (`svgOf`), the iPad with Core Graphics. Text is laid out in it with the measure a
// platform passes in, colours are the theme's tokens or a line's or card's own, pictures are named.

/** Every character is 7 px wide, whatever the font. */
const measure = (text: string) => text.length * 7

const SCENE: Scene = {
  title: 'System Landscape',
  cards: [
    { x: 40, y: 40, width: 220, height: 120, name: 'Customer', kind: 'person', external: false, icons: [] },
    { x: 400, y: 40, width: 220, height: 120, name: 'Online Shop of the bookshop downtown', kind: 'softwareSystem', external: false, icons: ['postgresql', 'unknown'], fill: 'yellow' },
  ],
  connectors: [
    { path: 'M 260 100 L 400 100', points: [{ x: 260, y: 100 }, { x: 400, y: 100 }], label: 'Places orders in', labelAt: { x: 330, y: 100 }, colour: 'blue' },
    { path: 'M 260 140 L 400 140', points: [{ x: 260, y: 140 }, { x: 400, y: 140 }] },
  ],
  key: { kinds: ['person', 'softwareSystem'], external: false, relationships: true },
}

const list = (scene: Scene = SCENE, icons: ReadonlySet<string> = new Set(['postgresql'])) => displayListOf(scene, { measure, icons })

/** Every item, groups opened. */
function itemsOf(items: readonly DisplayItem[]): DisplayItem[] {
  return items.flatMap((item) => [item, ...(item.type === 'group' ? itemsOf(item.items) : [])])
}

const texts = (drawn: DisplayList) => itemsOf(drawn.items).flatMap((item) => (item.type === 'text' ? [item] : []))
const paints = (item: DisplayItem): Paint[] => [item.fill, item.stroke].filter((paint): paint is Paint => paint !== undefined)

describe('the display list of a scene', () => {
  it('is as big as the picture, and says its title', () => {
    const drawn = list()
    expect(drawn.title).toBe('System Landscape')
    expect(drawn.width).toBeGreaterThan(620)
    expect(Number.isInteger(drawn.width) && Number.isInteger(drawn.height)).toBe(true)
    expect(texts(drawn).map((run) => run.text)).toContain('System Landscape')
  })

  it('draws a card as its outline in the theme and its name, in the card font, in the middle', () => {
    const drawn = itemsOf(list().items)
    const outline = drawn.find((item) => item.type === 'rect' && item.x === 40.5 && item.y === 40.5)
    expect(outline).toMatchObject({ type: 'rect', width: 219, height: 119, r: 14, fill: { token: 'card' }, stroke: { token: 'border' } })
    const name = drawn.find((item) => item.type === 'text' && item.text === 'Customer')
    expect(name).toMatchObject({ x: 150, font: { family: 'sans', size: 15, weight: 600 }, anchor: 'middle', fill: { token: 'card-foreground' } })
  })

  it('fills a card with its own colour, by name', () => {
    const outline = itemsOf(list().items).find((item) => item.type === 'rect' && item.x === 400.5 && item.y === 40.5)
    expect(outline).toMatchObject({ fill: { fill: 'yellow' } })
  })

  it('lays the text out with the measure passed in: a name too long for one line on two', () => {
    const lines = texts(list()).filter((run) => run.font.size === 15).map((run) => run.text)
    expect(lines).toContain('Online Shop of the')
    expect(lines).toContain('bookshop downtown')
  })

  it('names its colours: the theme by token, a line by its colour, never a value', () => {
    const painted = itemsOf(list().items).flatMap((item) => paints(item).map((paint) => ({ item, paint })))
    expect(painted).not.toEqual([])
    for (const { item, paint } of painted) {
      expect(paint === 'none' || 'token' in paint || 'line' in paint || 'fill' in paint, JSON.stringify(item)).toBe(true)
      if (paint !== 'none' && 'token' in paint) expect(COLOURS[paint.token]).toBeDefined()
    }
  })

  it('ends a line in an arrowhead of its colour, and lists the arrowheads it uses', () => {
    const drawn = list()
    const lines = itemsOf(drawn.items).filter((item) => item.type === 'path' && item.end !== undefined)
    expect(lines.map((line) => line.type === 'path' && line.end)).toEqual([
      { head: 'closed', paint: { line: 'blue' } },
      { head: 'closed', paint: { token: 'muted-foreground' } },
    ])
    expect(drawn.arrowheads).toContainEqual({ head: 'closed', paint: { line: 'blue' } })
  })

  it('names a picture, and draws only those it is given', () => {
    const pictures = itemsOf(list().items).flatMap((item) => (item.type === 'image' ? [item.icon] : []))
    expect(pictures).toEqual(['postgresql'])
    expect(itemsOf(list(SCENE, new Set()).items).some((item) => item.type === 'image')).toBe(false)
  })

  it('draws a kind’s sign by its name in the library of pictures', () => {
    const signs = itemsOf(list().items).flatMap((item) => (item.type === 'shape' ? [item.name] : []))
    expect(signs).toContain('kind:person')
  })

  it('says what each part is, for a reader to find it: the key’s signs', () => {
    const signs = itemsOf(list().items).flatMap((item) => (item.data?.['key-sign'] !== undefined ? [item.data['key-sign']] : []))
    expect(signs.length).toBeGreaterThan(0)
  })

  it('fades a card under a perspective without its tag, and gives one with it its badge and tooltip', () => {
    const scene: Scene = {
      ...SCENE,
      cards: [
        { ...SCENE.cards[0]!, faded: true },
        { ...SCENE.cards[1]!, perspective: { group: 'Team', tag: 'Payments', colour: 'green' } },
      ],
    }
    const drawn = itemsOf(list(scene).items)
    expect(drawn.find((item) => item.data?.faded !== undefined)).toMatchObject({ type: 'group', opacity: 0.25 })
    const badge = drawn.find((item) => item.data?.perspective !== undefined)
    expect(badge).toMatchObject({ type: 'group', title: 'Perspective: Team - Payments' })
  })

  it('draws a timing diagram’s bands, constraints and axis', () => {
    const scene: Scene = {
      ...SCENE,
      cards: [],
      connectors: [],
      timing: {
        bands: [{ box: { x: 0, y: 0, width: 300, height: 80 }, style: 'state', levels: [{ y: 20, state: 'Idle', labelBox: { x: 0, y: 12, width: 40, height: 16 } }], points: [{ x: 50, y: 20 }, { x: 200, y: 20 }], values: [] }],
        constraints: [{ x1: 50, x2: 200, y: 90, text: '{< 5 s}', labelBox: { x: 100, y: 92, width: 50, height: 16 } }],
        axis: { x1: 50, x2: 250, y: 100, ticks: [{ x: 50, label: '0' }] },
      } as unknown as Scene['timing'],
    }
    const drawn = itemsOf(list(scene).items)
    expect(drawn.some((item) => item.data?.timeline === 'state')).toBe(true)
    expect(drawn.some((item) => item.data?.['time-constraint'] !== undefined)).toBe(true)
    expect(texts(list(scene)).map((run) => run.text)).toEqual(expect.arrayContaining(['Idle', '{< 5 s}', '0']))
  })
})

describe('the SVG of a display list', () => {
  it('is the export: diagramSvg is svgOf the display list', () => {
    const icons = new Map([['postgresql', 'data:image/svg+xml;base64,AAAA']])
    expect(diagramSvg(SCENE, { measure, icons })).toBe(svgOf(displayListOf(SCENE, { measure, icons: new Set(icons.keys()) }), { icons }))
  })

  it('writes the theme’s tokens and the colours by name as the light palette has them', () => {
    const svg = svgOf(list(), {})
    expect(svg).toContain(`fill="${COLOURS.canvas}"`)
    expect(svg).toContain('stroke="#2563eb"')
    expect(svg).not.toContain('token')
  })

  it('puts the pictures in by name, and an arrowhead each line ends in', () => {
    const svg = svgOf(list(), { icons: new Map([['postgresql', 'data:image/png;base64,QUJD']]) })
    expect(svg).toContain('href="data:image/png;base64,QUJD"')
    expect(svg).toContain('marker-end="url(#arrow-blue)"')
    expect(svg).toContain('<marker id="arrow-blue"')
  })
})
