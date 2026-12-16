import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { excalidrawDiagram, excalidrawElements, excalidrawFormat, excalidrawReportText, isExcalidrawText, lzBase64Text, readExcalidraw } from '../excalidraw'
import type { ExcalidrawElement } from '../excalidraw'
import { DiagramFormatError, nearestFillColour, validateDiagram } from '../model'
import { emptyWorkspace, importDiagram, ROOT_VIEW_ID, validateWorkspace } from '../workspace'

const shape = (id: string, type: string, x: number, y: number, width = 160, height = 80, more: Partial<ExcalidrawElement> = {}): ExcalidrawElement => ({
  id,
  type,
  x,
  y,
  width,
  height,
  strokeColor: '#1e1e1e',
  backgroundColor: 'transparent',
  strokeStyle: 'solid',
  frameId: null,
  ...more,
})
const text = (id: string, said: string, x: number, y: number, containerId: string | null = null, more: Partial<ExcalidrawElement> = {}): ExcalidrawElement =>
  shape(id, 'text', x, y, said.length * 10, 25, { text: said, containerId, ...more })
const arrow = (id: string, x: number, y: number, points: [number, number][], more: Partial<ExcalidrawElement> = {}): ExcalidrawElement =>
  shape(id, 'arrow', x, y, 0, 0, { points, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: 'arrow', ...more })

const scene = (elements: ExcalidrawElement[]) => JSON.stringify({ type: 'excalidraw', version: 2, source: 'https://excalidraw.com', elements, appState: {}, files: {} })

describe('isExcalidrawText', () => {
  it('knows a drawing, a copy and a drawing of Excalidraw for Obsidian', () => {
    expect(isExcalidrawText(scene([]))).toBe(true)
    expect(isExcalidrawText('  {\n  "type": "excalidraw/clipboard",\n  "elements": []\n}')).toBe(true)
    expect(isExcalidrawText('---\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n---\n# Drawing\n```json\n{}\n```')).toBe(true)
  })

  it('takes no other text for one', () => {
    expect(isExcalidrawText('flowchart TD\n  a --> b')).toBe(false)
    expect(isExcalidrawText('{"type": "something"}')).toBe(false)
    expect(isExcalidrawText('services:\n  api: {}')).toBe(false)
  })
})

describe('excalidrawElements', () => {
  it('reads the live elements of a drawing, a copy, and the JSON in Obsidian\'s Markdown', () => {
    const elements = [shape('a', 'rectangle', 0, 0), shape('gone', 'rectangle', 0, 0, 10, 10, { isDeleted: true })]
    expect(excalidrawElements(scene(elements)).map((e) => e.id)).toEqual(['a'])
    expect(excalidrawElements(JSON.stringify({ type: 'excalidraw/clipboard', elements })).map((e) => e.id)).toEqual(['a'])
    const markdown = `---\nexcalidraw-plugin: parsed\n---\n## Text Elements\n%%\n## Drawing\n\`\`\`json\n${scene(elements)}\n\`\`\`\n%%`
    expect(excalidrawElements(markdown).map((e) => e.id)).toEqual(['a'])
  })

  it('says in words what is no drawing, and what Obsidian keeps compressed', () => {
    expect(() => excalidrawElements('not json')).toThrow(/no Excalidraw drawing/)
    expect(() => excalidrawElements('{"type": "something", "elements": []}')).toThrow(/no Excalidraw drawing/)
    expect(() => excalidrawElements('{"elements": 1}')).toThrow(DiagramFormatError)
    expect(() => excalidrawElements('---\nexcalidraw-plugin: parsed\n---\n```compressed-json\ninvalid-compression!\n```')).toThrow(/cannot be unpacked/)
  })
})

describe('excalidrawDiagram', () => {
  const elements: ExcalidrawElement[] = [
    shape('frame-1', 'frame', 60, 40, 620, 220, { name: 'Checkout' }),
    shape('cart', 'rectangle', 100, 100, 180, 90, { backgroundColor: '#a5d8ff', frameId: 'frame-1' }),
    text('cart-text', 'Cart\nHolds what is chosen', 170, 132, 'cart', { frameId: 'frame-1' }),
    shape('pay', 'ellipse', 460, 100, 180, 90, { frameId: 'frame-1' }),
    text('pay-text', 'Pay', 530, 132, 'pay', { frameId: 'frame-1' }),
    arrow('goes', 282, 145, [[0, 0], [176, 0]], { strokeColor: '#e03131', strokeStyle: 'dashed', startBinding: { elementId: 'cart' }, endBinding: { elementId: 'pay' } }),
    text('goes-text', 'Goes to', 335, 132, 'goes'),
    shape('paid', 'diamond', 460, 420, 180, 120),
    // A label laid over the diamond, not bound to it.
    text('paid-text', 'Paid?', 525, 467),
    // An arrow that only ends near the diamond, drawn from the bottom of "Pay".
    arrow('then', 550, 192, [[0, 0], [0, 220]]),
    text('notes', 'Notes', 100, 450),
    shape('scribble', 'freedraw', 100, 560, 50, 20),
    shape('picture', 'image', 800, 600, 100, 100),
  ]
  const diagram = excalidrawDiagram(elements)
  const named = (name: string) => diagram.elements.find((element) => element.name === name)

  it('makes a box of every shape and text on its own, with its outline and its fill', () => {
    validateDiagram(diagram)
    expect(diagram.elements.map((element) => element.name).sort()).toEqual(['Cart', 'Notes', 'Paid?', 'Pay'])
    expect(named('Cart')).toMatchObject({ kind: 'box', description: 'Holds what is chosen', fill: 'blue' })
    expect(named('Cart')?.shape).toBeUndefined()
    expect(named('Pay')).toMatchObject({ shape: 'circle' })
    expect(named('Pay')?.fill).toBeUndefined()
    expect(named('Paid?')).toMatchObject({ shape: 'diamond' })
    expect(named('Notes')).toMatchObject({ shape: 'text' })
  })

  it('keeps where each lies and how large it is', () => {
    expect(diagram.layout?.boxes[named('Cart')!.id]).toEqual({ x: 100, y: 100, width: 180, height: 90 })
    expect(diagram.layout?.boxes[named('Paid?')!.id]).toEqual({ x: 460, y: 420, width: 180, height: 120 })
  })

  it('makes a frame of each Excalidraw frame, round the same cards', () => {
    expect(diagram.frames).toEqual([expect.objectContaining({ name: 'Checkout', members: [named('Cart')!.id, named('Pay')!.id] })])
  })

  it('makes a connection of each arrow from shape to shape, with its label, colour and dashes', () => {
    expect(diagram.relationships).toEqual([
      { from: named('Cart')!.id, to: named('Pay')!.id, label: 'Goes to', colour: 'red', line: 'dashed' },
      { from: named('Pay')!.id, to: named('Paid?')!.id },
    ])
  })

  it('turns an arrow round that points back only', () => {
    const back = excalidrawDiagram([
      shape('a', 'rectangle', 0, 0),
      shape('b', 'rectangle', 400, 0),
      arrow('r', 160, 40, [[0, 0], [240, 0]], { startArrowhead: 'arrow', endArrowhead: null, startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } }),
    ])
    expect(back.relationships).toEqual([{ from: 'x_b', to: 'x_a' }])
  })

  it('makes a frame of a shape drawn round others, named by the text in it, its colour kept', () => {
    const round = excalidrawDiagram([
      shape('outer', 'rectangle', 0, 0, 800, 400, { strokeColor: '#1971c2' }),
      text('outer-name', 'Payments', 20, 10),
      shape('inner', 'rectangle', 40, 60, 300, 300),
      text('inner-name', 'Core', 60, 70),
      shape('a', 'rectangle', 60, 120),
      text('a-name', 'Ledger', 80, 140),
      shape('b', 'rectangle', 500, 120),
      text('b-name', 'Rates', 520, 140),
      shape('c', 'rectangle', 1000, 120),
      text('c-name', 'Bank', 1020, 140),
      arrow('to-bank', 660, 160, [[0, 0], [340, 0]], { startBinding: { elementId: 'b' }, endBinding: { elementId: 'c' } }),
    ])
    validateDiagram(round)
    const id = (name: string) => round.elements.find((element) => element.name === name)!.id
    expect(round.elements.map((element) => element.name).sort()).toEqual(['Bank', 'Ledger', 'Rates'])
    expect(round.frames).toEqual([
      { id: 'x_outer', name: 'Payments', colour: 'blue', members: [id('Rates')] },
      { id: 'x_inner', name: 'Core', parent: 'x_outer', members: [id('Ledger')] },
    ])
    expect(round.relationships).toEqual([{ from: id('Rates'), to: id('Bank') }])
  })

  it('names a shape without a label by its outline, and leaves out an arrow with a loose end', () => {
    const bare = excalidrawDiagram([shape('a', 'ellipse', 0, 0), shape('b', 'diamond', 400, 0), arrow('r', 160, 40, [[0, 0], [100, 0]], { startBinding: { elementId: 'a' } })])
    expect(bare.elements.map((element) => element.name)).toEqual(['Ellipse', 'Diamond'])
    expect(bare.relationships).toEqual([])
  })

  it('comes onto a workspace as one change that keeps it valid, frames and all', () => {
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, diagram, Object.fromEntries(Object.entries(diagram.layout!.boxes)))
    validateWorkspace(ws)
    const view = ws.views.find((one) => one.id === ROOT_VIEW_ID)!
    expect(view.groups).toEqual([expect.objectContaining({ name: 'Checkout' })])
    expect(ws.model.objects.find((object) => object.name === 'Cart')).toMatchObject({ fill: 'blue' })
  })

  it('gives a valid diagram for any drawing', () => {
    const element = fc.record({
      id: fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'),
      type: fc.constantFrom('rectangle', 'ellipse', 'diamond', 'text', 'arrow', 'line', 'frame', 'freedraw', 'image'),
      x: fc.integer({ min: -500, max: 500 }),
      y: fc.integer({ min: -500, max: 500 }),
      width: fc.integer({ min: -300, max: 600 }),
      height: fc.integer({ min: -300, max: 600 }),
      text: fc.string({ maxLength: 12 }),
      containerId: fc.option(fc.constantFrom('a', 'b', 'c', 'd')),
      frameId: fc.option(fc.constantFrom('e', 'f', 'g')),
      backgroundColor: fc.constantFrom('transparent', '#a5d8ff', '#ffffff', '#e9ecef', 'nonsense'),
      points: fc.array(fc.tuple(fc.integer({ min: -400, max: 400 }), fc.integer({ min: -400, max: 400 })), { maxLength: 3 }),
      startBinding: fc.option(fc.record({ elementId: fc.constantFrom('a', 'b', 'c', 'h') })),
      endBinding: fc.option(fc.record({ elementId: fc.constantFrom('a', 'b', 'c', 'h') })),
    })
    fc.assert(
      fc.property(fc.array(element, { maxLength: 12 }), (elements) => {
        const made = excalidrawDiagram(elements as ExcalidrawElement[])
        validateDiagram(made)
        const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, made, made.layout!.boxes)
        validateWorkspace(ws)
      }),
      { numRuns: 150 },
    )
  })
})

/** Drawings packed with LZ-String's base64 (`compressToBase64`, lz-string 1.5.0), as Excalidraw for Obsidian keeps them by default. */
const PACKED_SMALL =
  'N4IgLgngDgpiBcIYA8DGBDANgSwCYCd0B3EAGhADcZ8BnbAewDsEAmcmTGAWxkbBoQBtUHgQh0ZcNDiJ8MVGHSMA5p0nIEABnIQt5InjAALBAEYAbNpBGY2ZUbAIAHJoC+pEbjGPykWN5QfEA14FitdUKsDXGNnKxs7B1YAVl9AsQBxfAA3gH2YAAJAWBVAWSVJVCZFbEZqAEkvRAlXAF1XIA=='
/** Forty green ellipses, in the lines of 256 characters with an empty line between them that the plugin writes. */
const PACKED_MANY = [
  'N4IgLgngDgpiBcIYA8DGBDANgSwCYCd0B3EAGhADcZ8BnbAewDsEAmcmTGAWxkbBoQBtUHgQgaABjLhocRBxxQaccsgQTyEdeSJ4wACwQBGAGwaQ+mNgDm+sAgAc5gEbpUAa2v56AV0a4AYXpMenwxAGJnFgAzFmdnEABfUhFcMRojaUhYMQVsJRUQNXgWCXMteCMAVnNdXANjM3JLGztHFzdPbz9A4NCIqNj4pJSQUUQaFizZXMxFZWligBYyzQ',
  'QAZlWQOobKposrW3t4J3JXDy9ffyCQsMRImLiE5NT09emc+Tn8hdUEM3KCCWNR0ekMe3MLSO7TOnUuPRu/XugyeI1eEyWHzkSG+BUW7UB8ABoPq4NMkMObROHQu3WufTuIAeQ2eo3G4iqWNm80KxSMZUJtTBjQprWOpxA5y6V16twGj2GLzGaQmJi5Xx5+MqpUJ1SFpJFzUp4pp0oRDPlLLRyvSAHZ1TjNX9KitCZt9btyUaxTDJXC6bKkUyUYq2',
  'SrxA4HXk8c7yYTgR6yfsoVSJVL4fS5ciFaz0eIAJxR3G/IrGJyE4nbYUQ73Q6mw2kyxGM5mopXsjJScjZbHRkvFHWCkme5PG33pgPNy1tsPpIyZbszDU/XmsHVrSogqsGmsHH31v2N81Z4M560doxTRefR0rrUsV0b93DpOiutp/1Ni3Zq3t8MZd5r17YtVxKSsKgTF9DT3d9TQzQMWxDXMbQmIxMSA7k72dFhyw3SsdlfWtUzgydv1PX9Z1QzkM',
  'OXGNS3gd0h23Ec32IhszUzINW1DPMMjVGjbzo4p1nXEAKj1KDdxTE12PgqcfxnXijHtAS+1A9ZHzEjYtgI6DpPHT9jy4pDz3/IxI1UkCtXWcCgS3XSpLHA8Jy/E9uOQi9C0sp16PWXCtKJHTqy9GC2MPDiEOnHiUPEUoix85YBQ3RM9Kcj8j04xCzz/dIWAXGQbzUrUllE8T7OC0d93SiL5PIxSYsmK8CuAhKgU0ipn2YwjQpk8K5LI9zTNywDms',
  'woSgVs+BIK61KqpI1zjOyyjYvQ0baP7IF/IqfCKtY3qXKMrKKN4lhqLWwSNvgGotgqFLHLm2TSLckycomFh+POornSqUrjHKncQv05zDMyqKPP/FgVM+qzvva7S7sBtL5sOsGhreizodaq7JumhzEYevqnsW46GpYLzMaw+iqi2/4goByrYMehajvqjtNniynigBJi8YZsKDtBhTorZ/KezGy6TF+zcEb5/aQcioXwbeJqxfW0CTDhhi6ZYoi5Yy',
  'hW6uF/91hG1WLvVnH/p1nqDP12rBte8QNI58aiRpwKZb222aoGl7lpodYzrNr76NtJKAs93Xvf656lt4myXcu20pYkmb7sZwnmdRx2A6h4OYdDzXOt5r3gbt3244avzE9A21Lcjm2y592OSbZ8n86x213Z2+nS+qmPibbABdRIgA',
].join('\n\n')

describe('lzBase64Text', () => {
  it('unpacks what LZ-String packed, letters beyond ASCII too', () => {
    expect(JSON.parse(lzBase64Text(PACKED_SMALL)!).elements[1].text).toBe('Größe 名前')
    expect(JSON.parse(lzBase64Text(PACKED_MANY.replace(/\s/g, ''))!).elements).toHaveLength(40)
  })

  it('gives nothing for what is not packed so', () => {
    expect(lzBase64Text('invalid-compression!')).toBeUndefined()
    expect(lzBase64Text('')).toBeUndefined()
  })
})

describe('a drawing of Excalidraw for Obsidian, packed', () => {
  it('reads as the drawing it packs', () => {
    const markdown = `---\n\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n\n---\n# Excalidraw Data\n## Text Elements\n%%\n## Drawing\n\`\`\`compressed-json\n${PACKED_MANY}\n\`\`\`\n%%`
    expect(isExcalidrawText(markdown)).toBe(true)
    const diagram = excalidrawFormat.parse(markdown)
    expect(diagram.elements).toHaveLength(40)
    expect(diagram.elements.every((element) => element.shape === 'circle' && element.fill === 'green')).toBe(true)
    expect(excalidrawFormat.parse(`\`\`\`compressed-json\n${PACKED_SMALL}\n\`\`\``).elements.map((element) => element.name)).toEqual(['Größe 名前'])
  })
})

describe('sticky notes', () => {
  const drawing = excalidrawDiagram([
    shape('api', 'rectangle', 0, 0, 200, 100),
    text('api-t', 'API', 80, 40, 'api'),
    // Over the API's top right corner, pink.
    shape('note', 'stickynote', 150, -40, 134, 134, { backgroundColor: '#ffc9c9' }),
    text('note-t', 'Ship v2\nby Friday!', 170, 0, 'note'),
    // Alone, the yellow of a note.
    shape('alone', 'stickynote', 600, 0, 134, 134, { backgroundColor: '#ffec99' }),
    text('alone-t', 'Load test!', 620, 40, 'alone'),
  ])
  const named = (name: string) => drawing.elements.find((element) => element.name === name)!

  it('are our sticky notes, all their text shown, their paper kept', () => {
    validateDiagram(drawing)
    expect(named('Ship v2')).toMatchObject({ shape: 'stickyNote', description: 'Ship v2\nby Friday!', fill: 'red' })
    expect(named('Load test!')).toMatchObject({ shape: 'stickyNote', fill: 'yellow' })
    expect(drawing.layout?.boxes[named('Load test!').id]).toEqual({ x: 600, y: 0, width: 134, height: 134 })
  })

  it('are stuck on the shape they lie on, and hold nothing', () => {
    expect(named('Ship v2').attachedTo).toBe(named('API').id)
    expect(named('Load test!').attachedTo).toBeUndefined()
    expect(drawing.frames).toBeUndefined()
  })
})

describe('readExcalidraw', () => {
  it('says what it left out', () => {
    const read = readExcalidraw(
      scene([
        shape('a', 'rectangle', 0, 0),
        shape('b', 'rectangle', 400, 0),
        arrow('ab', 160, 40, [[0, 0], [240, 0]], { startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } }),
        arrow('loose', 160, 300, [[0, 0], [100, 0]]),
        shape('s1', 'freedraw', 0, 500, 10, 10),
        shape('s2', 'freedraw', 50, 500, 10, 10),
        shape('pic', 'image', 900, 0, 100, 100),
        shape('frame', 'frame', 2000, 2000, 100, 100, { name: 'Empty' }),
        shape('future', 'hexagram', 0, 900, 10, 10),
      ]),
    )
    expect(read.diagram.elements).toHaveLength(2)
    expect(read.left).toEqual({ freedraw: 2, image: 1, arrow: 1, frame: 1, other: 1 })
    expect(excalidrawReportText(read)).toBe(
      '2 boxes and 1 connection came in, each where the drawing has it. Left out: 2 free drawings, 1 image, 1 arrow or line that joins no two shapes, 1 empty frame and 1 element of a kind Drillgram does not read.',
    )
  })

  it('says when nothing was left out', () => {
    const read = readExcalidraw(scene([shape('a', 'rectangle', 0, 0, 160, 80, { frameId: 'f' }), shape('f', 'frame', -10, -10, 300, 300, { name: 'Around' }), shape('b', 'ellipse', 400, 0, 100, 100)]))
    expect(excalidrawReportText(read)).toBe('2 boxes and 1 frame came in, each where the drawing has it. Nothing was left out.')
  })
})

describe('a large drawing', () => {
  // Shapes found by cells of the plane (`Grid`) must be those found by looking at every pair.
  // Often on or beside the border of a cell (256 pixels), where a lookup by cells goes wrong first.
  const onBorder = fc.tuple(fc.integer({ min: -5, max: 5 }), fc.integer({ min: -3, max: 3 })).map(([cell, by]) => cell * 256 + by)
  const at = fc.oneof(fc.integer({ min: -1200, max: 1200 }), onBorder)
  const size = fc.oneof(fc.integer({ min: 1, max: 1400 }), fc.integer({ min: 1, max: 5 }).chain((cells) => fc.integer({ min: -3, max: 3 }).map((by) => cells * 256 + by)))
  const loose = fc.record({ x: at, y: at, width: size, height: size })
  // A shape round another, as tight as a pixel over it to well inside it: what holds what at its edge.
  const nested = fc
    .tuple(loose, fc.integer({ min: -1, max: 40 }), fc.integer({ min: -1, max: 40 }), fc.integer({ min: 1, max: 300 }), fc.integer({ min: 1, max: 300 }))
    .map(([outer, dx, dy, width, height]) => [outer, { x: outer.x + dx, y: outer.y + dy, width: Math.min(width, outer.width), height: Math.min(height, outer.height) }])
  const rectangles = (most: number) => fc.array(fc.oneof(loose.map((one) => [one]), nested), { maxLength: most }).map((groups) => groups.flat())
  const drawingOf = (rects: { x: number; y: number; width: number; height: number }[]) => rects.map((r, i) => shape(`s${i}`, 'rectangle', r.x, r.y, r.width, r.height))

  it('finds the shapes drawn round others and what each holds as looking at every pair does', () => {
    const holdsAll = (o: { x: number; y: number; width: number; height: number }, i: { x: number; y: number; width: number; height: number }) =>
      o.x - 1 <= i.x && o.y - 1 <= i.y && o.x + o.width + 1 >= i.x + i.width && o.y + o.height + 1 >= i.y + i.height && o.width * o.height > i.width * i.height
    fc.assert(
      fc.property(rectangles(12), (rects) => {
        const made = excalidrawDiagram(drawingOf(rects))
        const holder = rects.map((r) => rects.some((other) => holdsAll(r, other)))
        const smallest = (r: (typeof rects)[number], self: number) =>
          rects.map((o, at) => ({ o, at })).filter(({ o, at }) => at !== self && holder[at] && holdsAll(o, r)).sort((a, b) => a.o.width * a.o.height - b.o.width * b.o.height)[0]?.at
        const boxes = rects.flatMap((r, at) => (holder[at] ? [] : [{ id: `x_s${at}`, frame: smallest(r, at) }]))
        expect(made.elements.map((element) => element.id)).toEqual(boxes.map((box) => box.id))
        for (const frame of made.frames ?? []) {
          expect(frame.members).toEqual(boxes.filter((box) => box.frame !== undefined && `x_s${box.frame}` === frame.id).map((box) => box.id))
        }
      }),
      { numRuns: 200 },
    )
  })

  it('reads the same wherever it lies on the plane, but for its places', () => {
    fc.assert(
      fc.property(rectangles(10), fc.integer({ min: -5000, max: 5000 }), fc.integer({ min: -5000, max: 5000 }), (rects, dx, dy) => {
        const { layout: _here, ...here } = excalidrawDiagram(drawingOf(rects))
        const { layout: _there, ...there } = excalidrawDiagram(drawingOf(rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy }))))
        expect(there).toEqual(here)
      }),
      { numRuns: 200 },
    )
  })

  it('reads 20,000 elements in well under a second', () => {
    const elements: ExcalidrawElement[] = []
    for (let i = 0; i < 6000; i++) {
      const [x, y] = [(i % 80) * 260, Math.floor(i / 80) * 180]
      elements.push(shape(`b${i}`, 'rectangle', x, y, 180, 90), text(`t${i}`, `Service ${i}`, x + 40, y + 30, `b${i}`))
      if (i % 80) elements.push(arrow(`a${i}`, x - 80, y + 45, [[0, 0], [80, 0]], { startBinding: { elementId: `b${i - 1}` }, endBinding: { elementId: `b${i}` } }))
    }
    for (let i = 0; i < 700; i++) elements.push(shape(`g${i}`, 'rectangle', (i % 27) * 780 - 20, Math.floor(i / 27) * 540 - 20, 780, 540))
    const started = performance.now()
    const made = excalidrawDiagram(elements)
    expect(performance.now() - started).toBeLessThan(1500)
    expect(made.elements.filter((element) => element.name.startsWith('Service '))).toHaveLength(6000)
    expect(made.relationships).toHaveLength(6000 - 75)
  })
})

describe('excalidrawFormat', () => {
  it('says so when a drawing has nothing to take', () => {
    expect(() => excalidrawFormat.parse(scene([shape('s', 'freedraw', 0, 0)]))).toThrow(/nothing Drillgram takes/)
  })
})

describe('nearestFillColour', () => {
  it('takes Excalidraw\'s fills as our paper, white and transparent as none', () => {
    expect(['#ffc9c9', '#b2f2bb', '#a5d8ff', '#ffec99', '#ffd8a8', '#eebefa', '#99e9f2', '#e9ecef'].map(nearestFillColour)).toEqual([
      'red',
      'green',
      'blue',
      'yellow',
      'orange',
      'purple',
      'teal',
      'grey',
    ])
    expect(nearestFillColour('transparent')).toBeUndefined()
    expect(nearestFillColour('#ffffff')).toBeUndefined()
    expect(nearestFillColour('#a5d8ff00')).toBeUndefined()
    expect(nearestFillColour('#000')).toBe('grey')
    expect(nearestFillColour('teal')).toBe('teal')
  })
})
