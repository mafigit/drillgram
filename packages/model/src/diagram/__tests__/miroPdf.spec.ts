import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { miroPdfDiagram, miroPdfPagesDiagram, miroPdfRead } from '../miroPdf'
import type { Drawing, DrawnPath, DrawnText } from '../drawing'
import { nearestLineColour, validateDiagram } from '../model'
import { textReportText } from '../importReport'
import { svgDrawingProblem } from '../svgDrawing'
import { drawnRect } from '../drawnParts'
import { emptyWorkspace, importDiagram, ROOT_VIEW_ID, validateWorkspace } from '../workspace'

const rect = (x: number, y: number, w: number, h: number, paint: Partial<DrawnPath>): DrawnPath => ({
  pieces: [{ points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], closed: true, curved: false }],
  ...paint,
})
const polygon = (points: [number, number][], paint: Partial<DrawnPath> = { stroke: '#1a1a1a' }): DrawnPath => ({
  pieces: [{ points: points.map(([x, y]) => ({ x, y })), closed: true, curved: false }],
  ...paint,
})
const line = (from: [number, number], to: [number, number], stroke = '#333333'): DrawnPath => ({
  pieces: [{ points: [from, to].map(([x, y]) => ({ x, y })), closed: false, curved: false }],
  stroke,
})
const text = (words: string, x: number, y: number, height = 8): DrawnText => ({ text: words, x, y, width: words.length * height * 0.5, height })
const ground: DrawnPath = rect(0, 0, 600, 400, { fill: '#f2f2f2' })
const board = (paths: DrawnPath[], texts: DrawnText[] = []): Drawing => ({ width: 600, height: 400, paths: [ground, ...paths], texts })

describe('miroPdfDiagram', () => {
  it('takes a shape drawn filled and then outlined as one box', () => {
    const diagram = miroPdfDiagram(board([rect(100, 100, 60, 60, { fill: '#ffffff' }), rect(100, 100, 60, 60, { stroke: '#1a1a1a' })], [text('API', 115, 125)]))
    expect(diagram.elements).toEqual([{ id: 'p1', kind: 'box', name: 'API' }])
  })

  it('takes the head and body of a container as parts of it, its title its name', () => {
    const diagram = miroPdfDiagram(
      board(
        [rect(100, 100, 200, 150, { stroke: '#a0c4fb' }), rect(100, 100, 200, 30, { fill: '#a0c4fb' }), rect(100, 130, 200, 120, { fill: '#a0c4fb' }), rect(150, 160, 60, 60, { fill: '#fff79e' })],
        [text('Payments', 105, 110), text('Ledger', 160, 185)],
      ),
    )
    expect(diagram.elements).toEqual([
      { id: 'p1', kind: 'box', name: 'Payments', fill: 'blue' },
      { id: 'p2', kind: 'box', name: 'Ledger', inside: 'p1', fill: 'yellow' },
    ])
  })

  it('names the lines of a box: the first its name, the rest its description', () => {
    const diagram = miroPdfDiagram(board([rect(100, 100, 80, 80, { fill: '#fff79e' })], [text('Shop', 110, 110), text('in', 140, 110), text('sells books', 110, 125)]))
    expect(diagram.elements[0]).toMatchObject({ name: 'Shop in', description: 'sells books' })
  })

  it('gives a connection the way its arrowhead points, wherever the line begins', () => {
    const arrow = polygon([[160, 127], [166, 130], [160, 133]], { fill: '#333333' })
    const diagram = miroPdfDiagram(board([rect(100, 100, 60, 60, { fill: '#fff79e' }), rect(300, 100, 60, 60, { fill: '#fff79e' }), line([166, 130], [300, 130]), arrow], [text('A', 120, 125), text('B', 320, 125)]))
    expect(diagram.relationships).toEqual([{ from: 'p2', to: 'p1' }])
  })

  it('takes a line with a loose end, or one from a box to itself, as no connection', () => {
    const diagram = miroPdfDiagram(board([rect(100, 100, 60, 60, { fill: '#fff79e' }), line([160, 130], [260, 130]), line([100, 110], [100, 150])]))
    expect(diagram.relationships).toEqual([])
  })

  it('knows the outlines it has a shape for', () => {
    const shapes = miroPdfDiagram(
      board([
        polygon([[130, 20], [160, 80], [100, 80]]),
        polygon([[200, 20], [260, 20], [230, 80]]),
        polygon([[330, 20], [360, 50], [330, 80], [300, 50]]),
        polygon([[420, 20], [480, 20], [460, 80], [400, 80]]),
        polygon([[120, 120], [140, 120], [160, 180], [100, 180]]),
        polygon([[220, 120], [260, 120], [280, 150], [260, 180], [220, 180], [200, 150]]),
        rect(300, 120, 60, 60, { stroke: '#1a1a1a' }),
      ]),
    ).elements.map((element) => element.shape)
    expect(shapes).toEqual(['triangle', 'flippedTriangle', 'diamond', 'parallelogram', 'trapezoid', 'hexagon', undefined])
  })

  it('makes a box of a text that stands in no box', () => {
    const diagram = miroPdfDiagram(board([rect(100, 100, 60, 60, { fill: '#fff79e' })], [text('Open questions', 300, 300), text('who pays?', 300, 309)]))
    expect(diagram.elements.find((element) => element.shape === 'text')).toMatchObject({ name: 'Open questions', description: 'who pays?' })
  })

  it('gives a diagram the model takes for any drawing', () => {
    const point = fc.record({ x: fc.double({ min: 0, max: 600, noNaN: true }), y: fc.double({ min: 0, max: 400, noNaN: true }) })
    const path = fc.record(
      {
        pieces: fc.array(fc.record({ points: fc.array(point, { minLength: 1, maxLength: 8 }), closed: fc.boolean(), curved: fc.boolean() }), { minLength: 1, maxLength: 2 }),
        fill: fc.constantFrom('#ffffff', '#fff79e', '#333333'),
        stroke: fc.constantFrom('#1a1a1a', '#e6280f'),
      },
      { requiredKeys: ['pieces'] },
    )
    const words = fc.record({ text: fc.string(), x: fc.double({ min: 0, max: 600, noNaN: true }), y: fc.double({ min: 0, max: 400, noNaN: true }), width: fc.double({ min: 0, max: 80, noNaN: true }), height: fc.double({ min: 1, max: 12, noNaN: true }) })
    fc.assert(
      fc.property(fc.array(path, { maxLength: 15 }), fc.array(words, { maxLength: 10 }), (paths, texts) => {
        const diagram = miroPdfDiagram({ width: 600, height: 400, paths, texts })
        validateDiagram(diagram)
        validateWorkspace(importDiagram(emptyWorkspace(), ROOT_VIEW_ID, diagram))
      }),
    )
  })
})

describe('miroPdfPagesDiagram', () => {
  it('takes every page, each box once', () => {
    const page = board([rect(100, 100, 60, 60, { fill: '#fff79e' }), rect(300, 100, 60, 60, { fill: '#fff79e' }), line([160, 130], [300, 130])], [text('A', 120, 125)])
    const diagram = miroPdfPagesDiagram([page, page])
    validateDiagram(diagram)
    expect(diagram.elements.map((element) => element.id)).toEqual(['page1_p1', 'page1_p2', 'page2_p1', 'page2_p2'])
    expect(diagram.relationships).toEqual([
      { from: 'page1_p1', to: 'page1_p2' },
      { from: 'page2_p1', to: 'page2_p2' },
    ])
    expect(miroPdfPagesDiagram([page])).toEqual(miroPdfDiagram(page))
  })
})

describe('the outlines of Miro, in its vector PDF', () => {
  /** A drawing of one shape 100 wide and 60 high at 100, 100: its outline and what is on it. */
  const at = (points: [number, number][]) => points.map(([x, y]) => ({ x: 100 + x * 100, y: 100 + y * 60 }))
  const outline = (points: [number, number][], paint: Partial<DrawnPath> = { stroke: '#1a1a1a' }): DrawnPath => ({ pieces: [{ points: at(points), closed: true, curved: false }], ...paint })
  const mark = (points: [number, number][], curved = false): DrawnPath => ({ pieces: [{ points: at(points), closed: false, curved }], stroke: '#1a1a1a' })
  const round = (inset = 0, paint: Partial<DrawnPath> = { stroke: '#1a1a1a' }): DrawnPath => ({
    pieces: [{ points: Array.from({ length: 64 }, (_, i) => ({ x: 150 + (50 - inset) * Math.cos((i / 64) * 2 * Math.PI), y: 130 + (30 - inset * 0.6) * Math.sin((i / 64) * 2 * Math.PI) })), closed: true, curved: true }],
    ...paint,
  })
  const arc = (y: number): [number, number][] => Array.from({ length: 9 }, (_, i) => [i / 8, y + 0.1 * Math.sin((i / 8) * Math.PI)])
  const rect: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]]
  const shapeOf = (...paths: DrawnPath[]) => miroPdfDiagram({ width: 600, height: 400, paths, texts: [] }).elements.map((element) => element.shape)

  it.each<[string, DrawnPath[], string | undefined]>([
    ['star', [outline([[0.5, 0], [0.62, 0.35], [1, 0.38], [0.7, 0.6], [0.8, 1], [0.5, 0.78], [0.2, 1], [0.3, 0.6], [0, 0.38], [0.38, 0.35]])], 'star'],
    ['arrow right', [outline([[0, 0.2], [0.7, 0.2], [0.7, 0], [1, 0.5], [0.7, 1], [0.7, 0.8], [0, 0.8]])], 'arrowRight'],
    ['arrow left', [outline([[0, 0.5], [0.3, 0], [0.3, 0.2], [1, 0.2], [1, 0.8], [0.3, 0.8], [0.3, 1]])], 'arrowLeft'],
    ['arrow both ways', [outline([[0, 0.5], [0.3, 0], [0.3, 0.2], [0.7, 0.2], [0.7, 0], [1, 0.5], [0.7, 1], [0.7, 0.8], [0.3, 0.8], [0.3, 1]])], 'arrowBoth'],
    ['cross', [outline([[0.3, 0], [0.7, 0], [0.7, 0.3], [1, 0.3], [1, 0.7], [0.7, 0.7], [0.7, 1], [0.3, 1], [0.3, 0.7], [0, 0.7], [0, 0.3], [0.3, 0.3]])], 'cross'],
    ['octagon', [outline([[0.3, 0], [0.7, 0], [1, 0.3], [1, 0.7], [0.7, 1], [0.3, 1], [0, 0.7], [0, 0.3]])], 'octagon'],
    ['pentagon', [outline([[0.5, 0], [1, 0.4], [0.8, 1], [0.2, 1], [0, 0.4]])], 'pentagon'],
    ['tag', [outline([[0, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0, 1]])], 'tag'],
    ['chevron', [outline([[0, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0, 1], [0.2, 0.5]])], 'step'],
    ['off-page link', [outline([[0, 0], [1, 0], [1, 0.6], [0.5, 1], [0, 0.6]])], 'offPage'],
    ['hourglass', [outline([[0, 0], [1, 0], [0.5, 0.5], [1, 1], [0, 1], [0.5, 0.5]])], 'hourglass'],
    ['lightning bolt', [outline([[0.8, 0], [0.4, 0.45], [1, 0.45], [0.2, 1], [0.6, 0.55], [0, 0.55]])], 'bolt'],
    ['circle', [round()], 'circle'],
    ['or', [round(), mark([[0.5, 0], [0.5, 1]]), mark([[0, 0.5], [1, 0.5]])], 'circlePlus'],
    ['summing junction', [round(), mark([[0.15, 0.15], [0.85, 0.85]]), mark([[0.85, 0.15], [0.15, 0.85]])], 'circleCross'],
    ['magnetic tape', [round(), mark([[0.5, 1], [1, 1]])], 'magneticTape'],
    ['double circle', [round(), round(4)], 'doubleCircle'],
    ['junction', [round(0, { fill: '#050038' })], 'filledCircle'],
    ['subroutine', [outline(rect), mark([[0.1, 0], [0.1, 1]]), mark([[0.9, 0], [0.9, 1]])], 'subroutine'],
    ['lined process', [outline(rect), mark([[0.1, 0], [0.1, 1]])], 'linedProcess'],
    ['divided', [outline(rect), mark([[0, 0.2], [1, 0.2]])], 'divided'],
    ['internal storage', [outline(rect), mark([[0.1, 0], [0.1, 1]]), mark([[0, 0.15], [1, 0.15]])], 'internalStorage'],
    ['database', [outline(rect), mark(arc(0.05), true)], 'cylinder'],
    ['plain', [outline(rect)], undefined],
  ])('reads a %s', (_, paths, shape) => {
    expect(shapeOf(...paths)).toEqual([shape])
  })

  it('reads a lone curly brace or bracket as a comment, two braces facing each other as one', () => {
    const brace = (x: number, way: 1 | -1): DrawnPath => mark([[x + way * 0.08, 0], [x + way * 0.04, 0.05], [x + way * 0.04, 0.45], [x, 0.5], [x + way * 0.04, 0.55], [x + way * 0.04, 0.95], [x + way * 0.08, 1]])
    const bracket = mark([[0.08, 0], [0, 0], [0, 1], [0.08, 1]])
    expect(shapeOf(brace(0, 1))).toEqual(['brace'])
    expect(shapeOf(brace(0.08, -1))).toEqual(['braceRight'])
    expect(shapeOf(bracket)).toEqual(['bracket'])
    expect(shapeOf(brace(0, 1), brace(1, -1))).toEqual(['braces'])
  })
})

describe('a Miro PDF true to what it draws (J181)', () => {
  /** An outline we have no shape for: an L. */
  const ell = (x: number, y: number, paint: Partial<DrawnPath> = { stroke: '#e6280f', fill: '#a0c4fb' }) =>
    polygon([[x, y], [x + 40, y], [x + 40, y + 60], [x + 100, y + 60], [x + 100, y + 100], [x, y + 100]], paint)

  it('keeps the fill of a shape of ours as the nearest paper, white as none', () => {
    const diagram = miroPdfDiagram(board([rect(100, 100, 60, 60, { fill: '#fff79e' }), rect(300, 100, 60, 60, { fill: '#ffffff', stroke: '#1a1a1a' }), polygon([[430, 100], [460, 130], [430, 160], [400, 130]], { fill: '#f8cecc' })]))
    expect(diagram.elements.map((element) => [element.shape, element.fill])).toEqual([[undefined, 'yellow'], [undefined, undefined], ['diamond', 'red']])
  })

  it('keeps an outline it has no shape for as drawn: its path in its colours and its text, where it lies and as large', () => {
    const diagram = miroPdfDiagram(board([ell(100, 100)], [text('Gateway', 105, 170)]))
    const [box] = diagram.elements
    expect(box).toMatchObject({ kind: 'box', name: 'Gateway' })
    expect(box!.shape).toBeUndefined()
    expect(box!.fill).toBeUndefined()
    const card = drawnRect({ x: 100, y: 100, width: 100, height: 100 })
    expect(diagram.layout!.boxes[box!.id]).toEqual(card)
    expect(box!.svg).toMatchObject({ width: card.width, height: card.height })
    expect(svgDrawingProblem(box!.svg)).toBeUndefined()
    const [outline, words] = box!.svg!.parts
    expect(outline).toEqual({ type: 'path', d: 'M4 4 L44 4 L44 64 L104 64 L104 104 L4 104 Z', fill: '#a0c4fb', stroke: '#e6280f' })
    expect(words).toMatchObject({ type: 'text', text: 'Gateway', x: 9, y: 74, size: 8 })
  })

  it('draws black as the theme\'s text, in a figure kept as drawn', () => {
    const [box] = miroPdfDiagram(board([ell(100, 100, { stroke: '#000000' })])).elements
    expect(box!.name).toBe('Shape')
    expect(box!.svg!.parts[0]).toMatchObject({ stroke: 'currentColor' })
  })

  it('places every box where the page has it', () => {
    const diagram = miroPdfDiagram(board([rect(100, 100, 60, 60, { fill: '#fff79e' }), polygon([[330, 20], [360, 50], [330, 80], [300, 50]])], [text('Open questions', 300, 300)]))
    const [note, decide, words] = [diagram.elements.find((e) => e.fill === 'yellow'), diagram.elements.find((e) => e.shape === 'diamond'), diagram.elements.find((e) => e.shape === 'text')]
    expect(diagram.layout!.boxes[note!.id]).toEqual({ x: 100, y: 100, width: 60, height: 60 })
    expect(diagram.layout!.boxes[decide!.id]).toEqual({ x: 300, y: 20, width: 60, height: 60 })
    expect(diagram.layout!.boxes[words!.id]).toEqual({ x: 300, y: 300, width: 56, height: 8 })
    expect(diagram.layout!.lines).toEqual([])
  })

  it('keeps a line that joins no two boxes as drawn, an arrow with its head', () => {
    const head = polygon([[254, 127], [260, 130], [254, 133]], { fill: '#333333' })
    const diagram = miroPdfDiagram(board([rect(100, 100, 60, 60, { fill: '#fff79e' }), line([160, 130], [254, 130]), head, line([300, 300], [400, 350], '#e6280f')]))
    const drawn = diagram.elements.filter((element) => element.svg !== undefined)
    expect(drawn.map((element) => element.name)).toEqual(['Arrow', 'Line'])
    expect(drawn[0]!.svg!.parts).toEqual([
      expect.objectContaining({ type: 'path', d: 'M4 7 L98 7', stroke: '#333333' }),
      expect.objectContaining({ type: 'path', d: 'M98 4 L104 7 L98 10 Z', fill: '#333333' }),
    ])
    expect(diagram.layout!.boxes[drawn[0]!.id]).toEqual(drawnRect({ x: 160, y: 127, width: 100, height: 6 }))
    expect(drawn[1]!.svg!.parts).toEqual([expect.objectContaining({ type: 'path', d: 'M4 4 L104 54', stroke: '#e6280f' })])
    expect(diagram.relationships).toEqual([])
  })

  it('keeps a scribble on a plain box as drawn beside the box, which stays ours', () => {
    const scribble: DrawnPath = { pieces: [{ points: [{ x: 110, y: 110 }, { x: 115, y: 125 }, { x: 120, y: 112 }, { x: 125, y: 128 }], closed: false, curved: true }], stroke: '#2d9bf0', lineWidth: 2 }
    const diagram = miroPdfDiagram(board([rect(100, 100, 60, 60, { fill: '#fff79e' }), scribble], [text('Idea', 105, 103)]))
    expect(diagram.elements.map((element) => [element.name, element.svg === undefined, element.fill])).toEqual([['Idea', true, 'yellow'], ['Line', false, undefined]])
    expect(diagram.elements[1]!.svg!.parts).toEqual([expect.objectContaining({ type: 'path', stroke: '#2d9bf0', strokeWidth: 2 })])
  })

  it('keeps a small figure that stands in no box as drawn', () => {
    const dot = polygon([[400, 300], [404, 300], [404, 304], [400, 304]], { fill: '#e6280f' })
    const diagram = miroPdfDiagram(board([rect(100, 100, 60, 60, { fill: '#fff79e' }), dot]))
    const drawn = diagram.elements.find((element) => element.svg !== undefined)
    expect(drawn).toMatchObject({ name: 'Drawing' })
    expect(drawn!.svg!.parts).toEqual([expect.objectContaining({ type: 'path', fill: '#e6280f' })])
  })

  it('keeps what is drawn in a frame on the view inside it', () => {
    const diagram = miroPdfDiagram(board([rect(100, 100, 300, 200, { fill: '#ffffff', stroke: '#1a1a1a' }), rect(120, 120, 60, 60, { fill: '#fff79e' }), rect(220, 120, 60, 60, { fill: '#fff79e' }), line([200, 250], [300, 270])]))
    const frame = diagram.elements.find((element) => element.name === 'Frame')!
    expect(diagram.elements.find((element) => element.name === 'Line')).toMatchObject({ inside: frame.id })
  })

  it('gives a connection the dashes of its line', () => {
    const dashed = { ...line([160, 130], [300, 130]), dash: [6, 3], lineWidth: 1 }
    const dotted = { ...line([130, 160], [130, 300]), dash: [1, 2], lineWidth: 1 }
    const solid = { ...line([160, 330], [300, 330]), dash: [] }
    const boxes = [rect(100, 100, 60, 60, { fill: '#fff79e' }), rect(300, 100, 60, 60, { fill: '#fff79e' }), rect(100, 300, 60, 60, { fill: '#fff79e' }), rect(300, 300, 60, 60, { fill: '#fff79e' })]
    const diagram = miroPdfDiagram(board([...boxes, dashed, dotted, solid]))
    expect(diagram.relationships.map((r) => r.line)).toEqual(['dashed', 'dotted', undefined])
  })

  it('says what came, kept as drawn, and what it left out', () => {
    const dot: DrawnPath = { pieces: [{ points: [{ x: 500, y: 300 }, { x: 500, y: 300 }], closed: false, curved: false }], stroke: '#333333' }
    const read = miroPdfRead([board([rect(100, 100, 60, 60, { fill: '#fff79e' }), rect(300, 100, 60, 60, { fill: '#fff79e' }), line([160, 130], [300, 130]), ell(100, 250), dot])])
    expect(textReportText(read)).toBe(
      '3 boxes and 1 connection came in, each where the file has it. 1 box is kept as drawn, marked red until it is converted to a Drillgram shape. Left out: 1 line of no length.',
    )
    expect(miroPdfRead([board([rect(100, 100, 60, 60, { fill: '#fff79e' })])]).left.filter(Boolean)).toEqual([])
  })

  it('counts the outline of a frame it has no shape for, drawn as a plain frame', () => {
    const read = miroPdfRead([board([polygon([[50, 50], [250, 50], [250, 200], [450, 200], [450, 350], [50, 350]], { fill: '#ffffff', stroke: '#1a1a1a' }), ...[[80, 80], [160, 80], [80, 250]].map(([x, y]) => rect(x!, y!, 60, 60, { fill: '#fff79e' }))])])
    expect(read.diagram.elements.map((element) => [element.name, element.svg === undefined])).toEqual([['Frame', true], ['Shape', true], ['Shape', true], ['Shape', true]])
    expect(textReportText(read)).toContain('Left out: 1 outline of a frame Drillgram has no shape for.')
  })

  it('places the pages one under the other', () => {
    const page = board([rect(100, 100, 60, 60, { fill: '#fff79e' })])
    const read = miroPdfRead([page, page])
    expect(read.diagram.layout!.boxes).toEqual({ page1_p1: { x: 100, y: 100, width: 60, height: 60 }, page2_p1: { x: 100, y: 540, width: 60, height: 60 } })
    expect(miroPdfRead([page]).diagram).toEqual(miroPdfDiagram(page))
    expect(miroPdfPagesDiagram([page, page])).toEqual(read.diagram)
  })

  it('keeps every figure as one the card may draw, and places every box, for any drawing', () => {
    const point = fc.record({ x: fc.double({ min: 0, max: 600, noNaN: true }), y: fc.double({ min: 0, max: 400, noNaN: true }) })
    const path = fc.record(
      {
        pieces: fc.array(fc.record({ points: fc.array(point, { minLength: 1, maxLength: 8 }), closed: fc.boolean(), curved: fc.boolean() }), { minLength: 1, maxLength: 2 }),
        fill: fc.constantFrom('#ffffff', '#fff79e', '#333333', '#000000'),
        stroke: fc.constantFrom('#1a1a1a', '#e6280f'),
        lineWidth: fc.double({ min: 0, max: 4, noNaN: true }),
        dash: fc.array(fc.double({ min: 0, max: 8, noNaN: true }), { maxLength: 3 }),
      },
      { requiredKeys: ['pieces'] },
    )
    const words = fc.record({ text: fc.string(), x: fc.double({ min: 0, max: 600, noNaN: true }), y: fc.double({ min: 0, max: 400, noNaN: true }), width: fc.double({ min: 0, max: 80, noNaN: true }), height: fc.double({ min: 1, max: 12, noNaN: true }) })
    fc.assert(
      fc.property(fc.array(path, { maxLength: 15 }), fc.array(words, { maxLength: 10 }), (paths, texts) => {
        const { diagram } = miroPdfRead([{ width: 600, height: 400, paths, texts }])
        validateDiagram(diagram)
        for (const element of diagram.elements) {
          expect(diagram.layout?.boxes[element.id]).toBeDefined()
          if (element.svg) expect(svgDrawingProblem(element.svg)).toBeUndefined()
        }
      }),
    )
  })
})

describe('a Miro PDF as Miro exports it, drawn by Chrome (Skia/PDF)', () => {
  // What real exports of Miro boards draw (HeadlessChrome, Skia/PDF; looked at 2026-12-18): a
  // dashed connector as a fill of its dashes, each a small closed piece; an arrowhead as an open
  // V, stroked; a mind map's branches as curves from text to text; a round rectangle and a pill
  // as a curved outline; the branches of a mind map drawn over a large ellipse. Made up here.
  const note = (x: number, y: number) => rect(x, y, 60, 60, { fill: '#fff79e' })
  /** A line from `from` to `to` dashed as Skia fills it: each dash a closed piece `width` wide, `on` long, `off` apart. */
  function skiaDashes(from: [number, number], to: [number, number], on: number, off: number, width: number, fill = '#595959'): DrawnPath {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
    const length = Math.hypot(dx, dy)
    const [ux, uy] = [dx / length, dy / length]
    const [nx, ny] = [(-uy * width) / 2, (ux * width) / 2]
    const pieces: DrawnPath['pieces'] = []
    for (let at = 0; at + on <= length + 1e-9; at += on + off) {
      const [ax, ay, bx, by] = [from[0] + ux * at, from[1] + uy * at, from[0] + ux * (at + on), from[1] + uy * (at + on)]
      const corners = [{ x: ax + nx, y: ay + ny }, { x: bx + nx, y: by + ny }, { x: bx - nx, y: by - ny }, { x: ax - nx, y: ay - ny }]
      pieces.push({ points: [...corners, corners[0]!], closed: true, curved: false })
    }
    return { pieces, fill }
  }
  /** An open arrowhead, a V stroked, its tip at `tip`, pointing along `[dx, dy]` (a unit step). */
  const vHead = ([x, y]: [number, number], [dx, dy]: [number, number], stroke = '#595959'): DrawnPath => ({
    pieces: [{ points: [[x - 5 * dx + 3 * dy, y - 5 * dy - 3 * dx], [x, y], [x - 5 * dx - 3 * dy, y - 5 * dy + 3 * dx]].map(([px, py]) => ({ x: px!, y: py! })), closed: false, curved: false }],
    stroke,
    lineWidth: 0.5,
  })

  it('reads a dashed connector filled as its dashes as one connection, dashed, in its colour, towards its open arrowhead', () => {
    const diagram = miroPdfDiagram(board([note(100, 100), note(300, 100), skiaDashes([160, 130], [299, 130], 4, 2, 0.5), vHead([300, 130], [1, 0])], [text('A', 120, 125), text('B', 320, 125)]))
    expect(diagram.elements.map((element) => element.name)).toEqual(['A', 'B'])
    expect(diagram.relationships).toEqual([{ from: 'p1', to: 'p2', colour: nearestLineColour('#595959'), line: 'dashed' }])
  })

  it('reads the dashes of a thin line by its own width: a board exported small draws lines far thinner than a point', () => {
    const diagram = miroPdfDiagram(board([note(100, 100), note(300, 100), skiaDashes([160, 130], [300, 130], 0.32, 0.38, 0.07)]))
    expect(diagram.relationships).toEqual([{ from: 'p1', to: 'p2', colour: nearestLineColour('#595959'), line: 'dashed' }])
    const dotted = { ...line([130, 160], [130, 300]), dash: [0.1, 0.3], lineWidth: 0.07 }
    expect(miroPdfDiagram(board([note(100, 100), note(100, 300), dotted])).relationships).toEqual([{ from: 'p1', to: 'p2', colour: nearestLineColour('#333333'), line: 'dotted' }])
  })

  it('reads dots filled as their pieces as a dotted connection', () => {
    const diagram = miroPdfDiagram(board([note(100, 100), note(100, 300), skiaDashes([130, 160], [130, 300], 0.5, 1.5, 0.5, '#e6280f')]))
    expect(diagram.relationships).toEqual([{ from: 'p1', to: 'p2', colour: nearestLineColour('#e6280f'), line: 'dotted' }])
  })

  it('takes an open V at the end of a line for its arrowhead', () => {
    const diagram = miroPdfDiagram(board([note(100, 100), note(300, 100), line([300, 130], [161, 130]), vHead([160, 130], [-1, 0], '#333333')]))
    expect(diagram.relationships).toEqual([{ from: 'p2', to: 'p1' }])
    expect(diagram.elements.filter((element) => element.svg !== undefined)).toEqual([])
  })

  it('takes no branch of a mind map for a brace or a bracket: a tall curve from one side to the other is a line', () => {
    const branch: DrawnPath = {
      pieces: [{ points: Array.from({ length: 17 }, (_, i) => ({ x: 200 + 40 * (0.5 - 0.5 * Math.cos((i / 16) * Math.PI)), y: 100 + (200 * i) / 16 })), closed: false, curved: true }],
      stroke: '#7a28ff',
    }
    const diagram = miroPdfDiagram(board([note(400, 300), branch], [text('Root', 150, 96), text('Leaf', 245, 296)]))
    expect(diagram.elements.filter((element) => element.shape !== undefined && element.shape !== 'text')).toEqual([])
    expect(diagram.elements.find((element) => element.name === 'Line')?.svg).toBeDefined()
  })

  it('joins texts of their own as a connection: a branch of a mind map, a connector from a text', () => {
    const branch: DrawnPath = {
      pieces: [{ points: Array.from({ length: 9 }, (_, i) => ({ x: 158 + 140 * (i / 8), y: 104 + 96 * (0.5 - 0.5 * Math.cos((i / 8) * Math.PI)) })), closed: false, curved: true }],
      stroke: '#7a28ff',
    }
    const diagram = miroPdfDiagram(
      board(
        [note(400, 300), branch, skiaDashes([309, 210], [398, 316], 3, 2, 0.5), vHead([305, 206], [-Math.SQRT1_2, -Math.SQRT1_2])],
        [text('Root', 140, 96), text('Leaf', 300, 196), text('Note', 410, 320)],
      ),
    )
    const id = (name: string) => diagram.elements.find((element) => element.name === name)!.id
    expect(diagram.elements.filter((element) => element.svg !== undefined)).toEqual([])
    expect(diagram.relationships).toEqual([
      { from: id('Root'), to: id('Leaf'), colour: nearestLineColour('#7a28ff') },
      { from: id('Note'), to: id('Leaf'), colour: nearestLineColour('#595959'), line: 'dashed' },
    ])
  })

  it('joins a text as Miro does, at its frame: up to a line and a half from its words, and before a box farther off', () => {
    const diagram = miroPdfDiagram(board([note(100, 100), line([160, 130], [167, 130]), line([186, 130], [300, 140])], [text('Yes', 168, 126), text('Later', 300, 151.5)]))
    const id = (name: string) => diagram.elements.find((element) => element.name === name)!.id
    expect(diagram.relationships).toEqual([
      { from: 'p1', to: id('Yes') },
      { from: id('Yes'), to: id('Later') },
    ])
  })

  it('joins no text that stands far from the end of a line', () => {
    const diagram = miroPdfDiagram(board([note(100, 100), line([160, 130], [260, 130])], [text('Far', 300, 126)]))
    expect(diagram.relationships).toEqual([])
    expect(diagram.elements.map((element) => element.name)).toEqual(['Shape', 'Far', 'Line'])
  })

  it('gives a diagram the model takes for any dashes, lines and texts', () => {
    const at = fc.tuple(fc.integer({ min: 0, max: 600 }), fc.integer({ min: 0, max: 400 }))
    const dashes = fc.record({ from: at, to: at, on: fc.double({ min: 0.3, max: 6, noNaN: true }), off: fc.double({ min: 0.3, max: 6, noNaN: true }), width: fc.double({ min: 0.01, max: 2, noNaN: true }) })
    const words = fc.record({ words: fc.string({ minLength: 1, maxLength: 12 }), at, height: fc.double({ min: 1, max: 12, noNaN: true }) })
    fc.assert(
      fc.property(fc.array(dashes, { maxLength: 4 }), fc.array(fc.tuple(at, at), { maxLength: 4 }), fc.array(at, { maxLength: 3 }), fc.array(words, { maxLength: 6 }), (dashed, lines, notes, texts) => {
        const paths = [
          ...dashed.filter((d) => d.from[0] !== d.to[0] || d.from[1] !== d.to[1]).map((d) => skiaDashes(d.from, d.to, d.on, d.off, d.width)),
          ...lines.map(([from, to]) => line(from, to)),
          ...notes.map(([x, y]) => note(x, y)),
        ]
        const { diagram } = miroPdfRead([board(paths, texts.map((t) => text(t.words, t.at[0], t.at[1], t.height)))])
        validateDiagram(diagram)
        for (const element of diagram.elements) {
          expect(diagram.layout?.boxes[element.id]).toBeDefined()
          if (element.svg) expect(svgDrawingProblem(element.svg)).toBeUndefined()
        }
      }),
      { numRuns: 100 },
    )
  })

  /** A rectangle with corners round by `r`, as points along it. */
  const roundRect = (x: number, y: number, w: number, h: number, r: number, paint: Partial<DrawnPath> = { stroke: '#aba3ff' }): DrawnPath => {
    const arc = (cx: number, cy: number, from: number) => Array.from({ length: 9 }, (_, i) => ({ x: cx + r * Math.cos(from + (i / 8) * (Math.PI / 2)), y: cy + r * Math.sin(from + (i / 8) * (Math.PI / 2)) }))
    const points = [...arc(x + w - r, y + r, -Math.PI / 2), ...arc(x + w - r, y + h - r, 0), ...arc(x + r, y + h - r, Math.PI / 2), ...arc(x + r, y + r, Math.PI)]
    return { pieces: [{ points, closed: true, curved: true }], ...paint }
  }

  it('reads a pill as a stadium, and a rectangle round at its corners, however round, as a box', () => {
    const shapes = (path: DrawnPath) => miroPdfDiagram(board([path], [text('Root', 260, 230, 3)])).elements.filter((element) => element.shape !== 'text').map((element) => [element.name, element.shape, element.svg === undefined])
    expect(shapes(roundRect(200, 200, 172, 68, 34))).toEqual([['Root', 'stadium', true]])
    expect(shapes(roundRect(200, 200, 176, 75, 28))).toEqual([['Root', undefined, true]])
    expect(shapes(roundRect(200, 200, 176, 75, 6))).toEqual([['Root', undefined, true]])
  })

  it('keeps an ellipse a circle when lines are drawn in it that do not reach its outline, and keeps them as drawn', () => {
    const ellipse: DrawnPath = { pieces: [{ points: Array.from({ length: 64 }, (_, i) => ({ x: 300 + 200 * Math.cos((i / 64) * 2 * Math.PI), y: 200 + 80 * Math.sin((i / 64) * 2 * Math.PI) })), closed: true, curved: true }], fill: '#fff6b6' }
    const diagram = miroPdfDiagram(board([ellipse, line([250, 190], [300, 190], '#08c6ff'), line([300, 190], [340, 170], '#08c6ff'), line([300, 190], [340, 230], '#08c6ff'), note(20, 20)], [text('Methods', 270, 140)]))
    expect(diagram.elements.find((element) => element.name.startsWith('Methods'))).toMatchObject({ shape: 'circle', fill: 'yellow' })
    expect(diagram.elements.filter((element) => element.name === 'Line')).toHaveLength(3)
  })
})
