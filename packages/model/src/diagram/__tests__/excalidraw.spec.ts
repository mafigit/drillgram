import { FOUR_TIMES, growth } from '../../testing/work'
import { describe, expect, it, vi } from 'vitest'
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

  it('names a shape without a label by its outline, and keeps an arrow with a loose end as drawn (J181)', () => {
    const bare = excalidrawDiagram([shape('a', 'ellipse', 0, 0), shape('b', 'diamond', 400, 0), arrow('r', 160, 40, [[0, 0], [100, 0]], { startBinding: { elementId: 'a' } })])
    expect(bare.elements.map((element) => element.name)).toEqual(['Ellipse', 'Diamond', 'Arrow'])
    expect(bare.elements[2]!.svg).toBeDefined()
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
      strokeColor: fc.constantFrom('#1e1e1e', '#e03131', 'transparent', 'url(x)', '"/><script>'),
      groupIds: fc.array(fc.constantFrom('g1', 'g2', 'g3'), { maxLength: 2 }),
      fileId: fc.option(fc.constantFrom('f1', 'f2')),
      points: fc.array(fc.tuple(fc.integer({ min: -400, max: 400 }), fc.integer({ min: -400, max: 400 })), { maxLength: 3 }),
      startBinding: fc.option(fc.record({ elementId: fc.constantFrom('a', 'b', 'c', 'h') })),
      endBinding: fc.option(fc.record({ elementId: fc.constantFrom('a', 'b', 'c', 'h') })),
    })
    fc.assert(
      fc.property(fc.array(element, { maxLength: 12 }), (elements) => {
        const made = excalidrawDiagram(elements as ExcalidrawElement[], FILES)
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

/** The files of a drawing: an image of its own, and one that is no image. */
const FILES = { f1: { mimeType: 'image/png', dataURL: 'data:image/png;base64,iVBORw0KGgo=' }, f2: { mimeType: 'text/html', dataURL: 'javascript:alert(1)' } }

describe('figures kept as drawn (J181)', () => {
  // A database drawn of its own figures, grouped as Excalidraw groups them: two ellipses, two
  // lines and its name; an arrow from a box to the lower ellipse.
  const database: ExcalidrawElement[] = [
    shape('api', 'rectangle', 0, 0, 200, 80),
    text('api-text', 'API', 80, 28, 'api'),
    shape('top', 'ellipse', 400, 0, 140, 36, { groupIds: ['inner', 'db'] }),
    shape('bottom', 'ellipse', 400, 104, 140, 36, { groupIds: ['inner', 'db'], backgroundColor: '#a5d8ff' }),
    shape('left', 'line', 400, 18, 0, 104, { points: [[0, 0], [0, 104]], groupIds: ['db'] }),
    shape('right', 'line', 540, 18, 0, 104, { points: [[0, 0], [0, 104]], groupIds: ['db'], strokeColor: '#e03131', strokeStyle: 'dashed' }),
    text('name', 'Orders DB', 425, 58, null, { groupIds: ['db'], fontSize: 20 }),
    arrow('reads', 202, 40, [[0, 0], [196, 80]], { startBinding: { elementId: 'api' }, endBinding: { elementId: 'bottom' } }),
  ]
  const read = readExcalidraw(scene(database))
  const db = read.diagram.elements.find((element) => element.name === 'Orders DB')!

  it('makes one box of the figures a group holds, named by its text, kept as drawn', () => {
    validateDiagram(read.diagram)
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['API', 'Orders DB'])
    expect(db.kind).toBe('box')
    expect(db.shape).toBeUndefined()
    expect(read.diagram.elements[0]!.svg).toBeUndefined()
    // Where the figures lie, with room for their lines.
    const at = read.diagram.layout!.boxes[db.id]!
    expect(at.x).toBeLessThanOrEqual(399)
    expect(at.y).toBeLessThanOrEqual(-1)
    expect(at.x + at.width).toBeGreaterThanOrEqual(541)
    expect(at.y + at.height).toBeGreaterThanOrEqual(141)
    expect(db.svg).toMatchObject({ width: at.width, height: at.height })
  })

  it('draws each figure in the box, in its own colours, black as the theme\'s text', () => {
    const at = read.diagram.layout!.boxes[db.id]!
    const parts = db.svg!.parts
    expect(parts.map((part) => part.type)).toEqual(['ellipse', 'ellipse', 'path', 'path', 'text'])
    expect(parts[0]).toMatchObject({ type: 'ellipse', cx: 470 - at.x, cy: 18 - at.y, rx: 70, ry: 18, stroke: 'currentColor' })
    expect(parts[0]).not.toHaveProperty('fill')
    expect(parts[1]).toMatchObject({ fill: '#a5d8ff' })
    expect(parts[3]).toMatchObject({ type: 'path', d: `M${540 - at.x} ${18 - at.y} L${540 - at.x} ${122 - at.y}`, stroke: '#e03131', dash: 'dashed' })
    expect(parts[4]).toMatchObject({ type: 'text', text: 'Orders DB', x: 425 - at.x, y: 58 - at.y, size: 20, colour: 'currentColor' })
  })

  it('joins an arrow bound to any of its figures to the box, and makes no line of the lines it holds', () => {
    expect(read.diagram.relationships).toEqual([{ from: 'x_api', to: db.id }])
    expect(read.left).toEqual({})
    expect(excalidrawReportText(read)).toBe(
      '2 boxes and 1 connection came in, each where the drawing has it. 1 box is kept as drawn, marked red until it is converted to a Drillgram shape. Nothing was left out.',
    )
  })

  it('takes a text that lies on the figures, unbound, into the drawing and names the box by it', () => {
    const kafka = excalidrawDiagram([
      shape('a', 'ellipse', 0, 0, 100, 20, { groupIds: ['log'] }),
      shape('b', 'rectangle', 5, 5, 90, 10, { groupIds: ['log'] }),
      text('t', 'Kafka', 10, 2),
    ])
    expect(kafka.elements.map((element) => element.name)).toEqual(['Kafka'])
    // A caption over two lines names it whole.
    const writer = excalidrawDiagram([shape('a', 'ellipse', 0, 0, 40, 40, { groupIds: ['w'] }), shape('b', 'line', 20, 40, 0, 40, { points: [[0, 0], [0, 40]], groupIds: ['w'] }), text('t', 'File\nWriter', 0, -60, null, { groupIds: ['w'] })])
    expect(writer.elements.map((element) => [element.name, element.description])).toEqual([['File Writer', undefined]])
    expect(kafka.elements[0]!.svg!.parts.map((part) => part.type)).toEqual(['ellipse', 'path', 'text'])
  })

  it('reads a group of one shape and its text as that shape, as any shape', () => {
    const plain = excalidrawDiagram([shape('a', 'rectangle', 0, 0, 160, 80, { groupIds: ['g'] }), text('t', 'Cart', 20, 20, null, { groupIds: ['g'] })])
    expect(plain.elements).toEqual([expect.objectContaining({ name: 'Cart' })])
    expect(plain.elements[0]!.svg).toBeUndefined()
  })

  it('reads a group of named shapes, a part of a drawing grouped, as its shapes, and their arrows as connections', () => {
    const part = excalidrawDiagram([
      shape('a', 'rectangle', 0, 0, 160, 80, { groupIds: ['section'] }),
      text('a-t', 'Orders', 20, 20, 'a', { groupIds: ['section'] }),
      shape('b', 'rectangle', 400, 0, 160, 80, { groupIds: ['section'] }),
      text('b-t', 'Payments', 420, 20, 'b', { groupIds: ['section'] }),
      arrow('ab', 160, 40, [[0, 0], [240, 0]], { startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, groupIds: ['section'] }),
    ])
    expect(part.elements.map((element) => [element.name, element.svg === undefined])).toEqual([['Orders', true], ['Payments', true]])
    expect(part.relationships).toEqual([{ from: 'x_a', to: 'x_b' }])
  })

  it('keeps a free drawing, an image and a loose line or arrow as drawn, each a box', () => {
    const kept = readExcalidraw(
      JSON.stringify({
        type: 'excalidraw',
        elements: [
          shape('scribble', 'freedraw', 0, 0, 40, 20, { points: [[0, 0], [20, 20], [40, 0]] }),
          shape('picture', 'image', 200, 0, 40, 40, { fileId: 'f1' }),
          shape('evil', 'image', 300, 0, 40, 40, { fileId: 'f2' }),
          text('notes', 'Notes', 400, 0),
          shape('underline', 'line', 400, 30, 60, 0, { points: [[0, 0], [60, 0]] }),
          arrow('says', 600, 0, [[0, 0], [80, 0]]),
          text('says-text', 'Flows', 620, -20, 'says'),
          arrow('dot', 800, 0, [[0, 0], [0, 0]]),
        ],
        files: FILES,
      }),
    )
    validateDiagram(kept.diagram)
    const named = (name: string) => kept.diagram.elements.find((element) => element.name === name)
    expect(kept.diagram.elements.map((element) => element.name)).toEqual(['Notes', 'Drawing', 'Image', 'Line', 'Flows'])
    expect(named('Drawing')!.svg!.parts).toEqual([expect.objectContaining({ type: 'path', d: expect.stringMatching(/^M\S+ \S+ L\S+ \S+ L\S+ \S+$/) })])
    expect(named('Image')!.svg!.parts).toEqual([expect.objectContaining({ type: 'image', href: FILES.f1.dataURL, width: 40, height: 40 })])
    expect(named('Notes')!.svg).toBeUndefined()
    // An arrow keeps its head, and its label as a text in it.
    expect(named('Flows')!.svg!.parts.map((part) => part.type)).toEqual(['path', 'path', 'text'])
    // A file that is no image, and an arrow of no length, draw nothing.
    expect(kept.left).toEqual({ image: 1, arrow: 1 })
    // A drawn line takes the room it needs to be seen and pressed, and lies where it was drawn.
    const line = kept.diagram.layout!.boxes[named('Line')!.id]!
    expect(line.height).toBeGreaterThanOrEqual(8)
    expect(line.y).toBeLessThan(30)
    expect(line.y + line.height).toBeGreaterThan(30)
  })

  it('names a box by its first text with a letter or a digit, as the texts read from top to bottom, a sign before it in its description', () => {
    const notes = excalidrawDiagram([
      shape('card', 'rectangle', 0, 0, 400, 300),
      text('body', '1. Upload files\n2. Share them', 20, 80),
      text('sparkle', '✨', 20, 10),
      text('title', 'Functional Requirements', 60, 10),
    ])
    expect(notes.elements).toEqual([expect.objectContaining({ name: 'Functional Requirements', description: '✨\n1\\. Upload files\n2\\. Share them' })])
  })

  it('draws the same wherever it lies on the plane', () => {
    const moved = readExcalidraw(scene(database.map((e) => ({ ...e, x: e.x + 1234, y: e.y - 567 }))))
    expect(moved.diagram.elements.find((element) => element.name === 'Orders DB')!.svg).toEqual(db.svg)
  })
})

describe('figures turned', () => {
  // Drawing 759 of the core's seeded ones: on arm64 V8's own sine made the group 150.36750565984795 wide.
  const drawing = scene([
    shape('e1', 'line', 200, 220, 100, 100, { angle: 5.491792926052585, points: [[0, 0], [62, 78], [8, 121], [72, 129]], groupIds: ['g3'], backgroundColor: '#f08c00' }),
    shape('n-2', 'line', 200, 240, 100, 20, { groupIds: ['g3'] }),
    shape('n-3', 'rectangle', 640, 360, 60, 100, { angle: 1.5707963267948966 }),
    shape('n-4', 'ellipse', 900, 100, 120, 60, { angle: 0.514 }),
    // A drawn arrow, its head two strokes turned from it.
    arrow('a1', 200, 600, [[0, 0], [90, 40]], { angle: 0.624, groupIds: ['g5'] }),
    shape('n-5', 'line', 400, 600, 50, 20, { groupIds: ['g5'] }),
  ])

  it('lie where they lie on every machine: the sines are our own, not the engine\'s', () => {
    const asked = [vi.spyOn(Math, 'sin'), vi.spyOn(Math, 'cos')]
    const { diagram } = readExcalidraw(drawing)
    expect(asked.map((spy) => spy.mock.calls.length)).toEqual([0, 0])
    for (const spy of asked) spy.mockRestore()
    expect(diagram.layout?.boxes['x_group_g3']?.width).toBe(150.3675056598479)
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
    // The loose arrow is kept as drawn (J181); the scribbles without a point and the image
    // without its file draw nothing.
    expect(read.diagram.elements).toHaveLength(3)
    expect(read.left).toEqual({ freedraw: 2, image: 1, frame: 1, other: 1 })
    expect(excalidrawReportText(read)).toBe(
      '3 boxes and 1 connection came in, each where the drawing has it. 1 box is kept as drawn, marked red until it is converted to a Drillgram shape. Left out: 2 free drawings, 1 image, 1 empty frame and 1 element of a kind Drillgram does not read.',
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
    // Rectangles of one size a little apart are a stack, one box (tested above): not what this looks at.
    const step = (d: number, size: number) => Math.abs(d) > 0 && Math.abs(d) <= Math.min(30, size / 4)
    const stacked = (rects: { x: number; y: number; width: number; height: number }[]) =>
      rects.some((a, i) =>
        rects.some(
          (b, j) =>
            i !== j &&
            Math.abs(a.width - b.width) <= 4 &&
            Math.abs(a.height - b.height) <= 4 &&
            step(b.x - a.x, a.width) &&
            step(b.y - a.y, a.height) &&
            Math.sign(b.x - a.x) === Math.sign(b.y - a.y),
        ),
      )
    fc.assert(
      fc.property(rectangles(12), (rects) => {
        fc.pre(!stacked(rects))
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

  it('reads a large drawing, figures kept as drawn among it, looking at what is near each element and not at all', () => {
    const drawing = (boxes: number): ExcalidrawElement[] => {
      const elements: ExcalidrawElement[] = []
      for (let i = 0; i < boxes; i++) {
        const [x, y] = [(i % 20) * 260, Math.floor(i / 20) * 180]
        elements.push(shape(`b${i}`, 'rectangle', x, y, 180, 90), text(`t${i}`, `Service ${i}`, x + 40, y + 30, `b${i}`))
        if (i % 20) elements.push(arrow(`a${i}`, x - 80, y + 45, [[0, 0], [80, 0]], { startBinding: { elementId: `b${i - 1}` }, endBinding: { elementId: `b${i}` } }))
      }
      for (let i = 0; i < boxes / 10; i++) elements.push(shape(`g${i}`, 'rectangle', (i % 6) * 780 - 20, Math.floor(i / 6) * 540 - 20, 780, 540))
      // Figures kept as drawn (J181): a database of two ellipses and a line, grouped, with its name; a scribble.
      for (let i = 0; i < boxes / 4; i++) {
        const [x, y] = [(i % 20) * 260, boxes * 20 + Math.floor(i / 20) * 180]
        elements.push(
          shape(`d${i}a`, 'ellipse', x, y, 100, 20, { groupIds: [`db${i}`] }),
          shape(`d${i}b`, 'ellipse', x, y + 60, 100, 20, { groupIds: [`db${i}`] }),
          shape(`d${i}c`, 'line', x, y + 10, 0, 60, { points: [[0, 0], [0, 60]], groupIds: [`db${i}`] }),
          text(`d${i}t`, `Store ${i}`, x + 10, y + 30, null, { groupIds: [`db${i}`] }),
          shape(`s${i}`, 'freedraw', x + 150, y, 40, 40, { points: [[0, 0], [40, 40]] }),
        )
      }
      return elements
    }
    expect(growth(200, drawing, excalidrawDiagram)).toBeLessThan(FOUR_TIMES)
    const made = excalidrawDiagram(drawing(800))
    expect(made.elements.filter((element) => element.name.startsWith('Service '))).toHaveLength(800)
    expect(made.relationships).toHaveLength(800 - 40)
    expect(made.elements.filter((element) => element.svg !== undefined)).toHaveLength(400)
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

describe('a drawing as Excalidraw draws it (J180, J181)', () => {
  it('draws a figure turned as it is turned: each element round its own middle', () => {
    // A queue: a database's figures, each turned a quarter round its own middle.
    const turn = { angle: Math.PI / 2, groupIds: ['queue'] }
    const read = readExcalidraw(
      scene([
        shape('end', 'ellipse', 400, 0, 140, 36, turn),
        shape('side', 'line', 400, 18, 0, 104, { ...turn, points: [[0, 0], [0, 104]] }),
        text('name', 'Kafka', 440, 60, null, { groupIds: ['queue'] }),
      ]),
    )
    const queue = read.diagram.elements.find((element) => element.name === 'Kafka')!
    const at = read.diagram.layout!.boxes[queue.id]!
    // The ellipse stands upright, 36 wide and 140 tall round its middle (470, 18); the line lies across, from x 452 to 348 at y 70.
    expect(at.x).toBeLessThanOrEqual(348)
    expect(at.x + at.width).toBeGreaterThanOrEqual(488)
    expect(at.y).toBeLessThanOrEqual(-52)
    expect(at.y + at.height).toBeGreaterThanOrEqual(88)
    expect(at.y + at.height).toBeLessThan(100)
    const [end, side] = queue.svg!.parts
    expect(end).toMatchObject({ type: 'path', d: expect.stringContaining(' A') })
    // Turned clockwise, its top end goes right.
    expect(side).toMatchObject({ type: 'path', d: `M${452 - at.x} ${70 - at.y} L${348 - at.x} ${70 - at.y}` })
    validateDiagram(read.diagram)
  })

  it('makes one box of a stack of rectangles, as a shadow is drawn, in our shape of stacked boxes', () => {
    const read = readExcalidraw(
      scene([
        shape('back', 'rectangle', 2897, 582, 118, 120),
        shape('middle', 'rectangle', 2889, 573, 118, 120),
        shape('front', 'rectangle', 2880, 563, 118, 120, { backgroundColor: '#ffec99' }),
        text('label', 'Permissions Service', 2890, 610, 'front'),
        shape('lb', 'rectangle', 2500, 600, 120, 60),
        arrow('to', 2622, 630, [[0, 0], [270, 10]], { startBinding: { elementId: 'lb' }, endBinding: { elementId: 'back' } }),
      ]),
    )
    validateDiagram(read.diagram)
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['Permissions Service', 'Rectangle'])
    const service = read.diagram.elements[0]!
    expect(service).toMatchObject({ shape: 'processes', fill: 'yellow' })
    expect(read.diagram.layout!.boxes[service.id]).toEqual({ x: 2880, y: 563, width: 135, height: 139 })
    expect(read.diagram.relationships).toEqual([{ from: read.diagram.elements[1]!.id, to: service.id }])
  })

  it('writes what a text says as Markdown that shows it as it is', () => {
    const read = readExcalidraw(scene([shape('box', 'rectangle', 0, 0, 400, 200), text('notes', 'Functional Requirements\n1. Users upload files\n# of Reads = # of Writes', 10, 10, 'box')]))
    expect(read.diagram.elements[0]).toMatchObject({ name: 'Functional Requirements', description: '1\\. Users upload files\n\\# of Reads = # of Writes', drawnText: true })
  })

  it('takes a text that runs a little over the edge of a box for the box\'s, as it looks', () => {
    // A notes panel: its title and its text, which runs 15 pixels past its bottom, as drawn texts do.
    const read = readExcalidraw(
      scene([
        shape('panel', 'rectangle', 342, 523, 908, 1056),
        text('title', 'High Level Design', 360, 540),
        shape('body', 'text', 355, 606, 757, 988, { text: 'Document Permissions\nSchema', containerId: null }),
      ]),
    )
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['High Level Design'])
    expect(read.diagram.elements[0]!.description).toBe('Document Permissions\nSchema')
  })

  it('measures a text by the lines it writes: blank lines at its end run past a box unseen', () => {
    // Five lines of 26 pixels, the last two blank: what shows ends 78 pixels down, well in the
    // panel, though the text's own box runs 33 pixels past the panel's bottom.
    const read = readExcalidraw(
      scene([
        shape('panel', 'rectangle', 0, 0, 400, 157),
        text('title', 'High Level Design (continued)', 20, 20),
        shape('body', 'text', 20, 60, 300, 130, { text: 'Chunks DB Considerations\n\nWithin a single leader\n\n', containerId: null }),
      ]),
    )
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['High Level Design (continued)'])
    expect(read.diagram.elements[0]!.description).toBe('Chunks DB Considerations\n\nWithin a single leader')
  })

  it('keeps rectangles apart that only lie near each other or differ in size', () => {
    const read = readExcalidraw(
      scene([
        shape('a', 'rectangle', 0, 0, 118, 120),
        shape('b', 'rectangle', 60, 60, 118, 120),
        shape('c', 'rectangle', 400, 0, 118, 120),
        shape('d', 'rectangle', 408, 8, 80, 60),
      ]),
    )
    expect(read.diagram.elements.filter((element) => element.shape === 'processes')).toEqual([])
  })
})

describe('what a label says beside its name', () => {
  it('keeps the lines before its name that hold no letter or digit, in its description', () => {
    const read = readExcalidraw(
      scene([
        shape('r', 'rectangle', 0, 0, 200, 100),
        text('t', '{\n  speed: high\n}', 10, 10, 'r'),
        text('t2', '→\nnext step', 300, 0),
      ]),
    )
    expect(read.diagram.elements.map((element) => [element.name, element.description])).toEqual([
      ['speed: high', '{\n}'],
      ['next step', '→'],
    ])
  })
})

describe('frames of Excalidraw by where things lie', () => {
  it('holds what lies in a frame that nothing says it holds', () => {
    const read = readExcalidraw(
      scene([
        shape('f', 'frame', 0, 0, 400, 300, { name: 'Services' }),
        shape('r', 'rectangle', 40, 40, 120, 60),
        shape('g', 'frame', 600, 0, 400, 300, { name: 'Said' }),
        shape('in', 'rectangle', 640, 40, 120, 60, { frameId: 'g' }),
        shape('over', 'rectangle', 800, 200, 120, 60),
      ]),
    )
    validateDiagram(read.diagram)
    const id = (at: number) => read.diagram.elements[at]!.id
    expect(read.diagram.frames).toEqual([expect.objectContaining({ name: 'Services', members: [id(0)] }), expect.objectContaining({ name: 'Said', members: [id(1)] })])
    expect(read.left).toEqual({})
  })
})

describe('looks of Excalidraw that Drillgram has no place for', () => {
  it('counts outline colours, dashed outlines, rotations and text colours; Excalidraw\'s own black is none', () => {
    const read = readExcalidraw(
      scene([
        shape('loud', 'rectangle', 0, 0, 160, 80, { strokeColor: '#e03131', strokeStyle: 'dashed', angle: 0.4 } as Partial<ExcalidrawElement>),
        text('loud-text', 'Alarm', 20, 20, 'loud', { strokeColor: '#1971c2' }),
        shape('calm', 'ellipse', 300, 0, 160, 80, { angle: 0 } as Partial<ExcalidrawElement>),
        text('calm-text', 'Quiet', 320, 20, 'calm'),
        text('aside', 'Aside', 600, 0, null, { strokeColor: '#2f9e44' }),
      ]),
    )
    expect(read.left).toEqual({ outline: 1, dashedOutline: 1, rotated: 1, textColour: 2 })
    expect(excalidrawReportText(read)).toContain('Left out: 1 outline colour, 1 dashed outline, 2 text colours and 1 rotated shape.')
  })

  it('counts an arrow bound to a shape that became a frame, kept as drawn', () => {
    const read = readExcalidraw(
      scene([
        shape('net', 'rectangle', 0, 0, 400, 300),
        text('net-text', 'Private net', 10, 10),
        shape('svc', 'rectangle', 20, 120, 120, 60),
        text('svc-text', 'Billing', 40, 140, 'svc'),
        shape('user', 'rectangle', 600, 100, 120, 60),
        text('user-text', 'Visitor', 620, 120, 'user'),
        arrow('a', 598, 130, [[0, 0], [-198, 0]], { startBinding: { elementId: 'user' }, endBinding: { elementId: 'net' } }),
      ]),
    )
    expect(read.diagram.frames).toEqual([expect.objectContaining({ name: 'Private net' })])
    expect(read.diagram.relationships).toEqual([])
    expect(read.left).toEqual({ toFrame: 1 })
    expect(excalidrawReportText(read)).toContain('Left out: 1 arrow to a frame (kept as drawn: a frame takes no connection).')
  })
})
