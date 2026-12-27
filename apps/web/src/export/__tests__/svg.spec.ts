import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { diagramSvg, escapeXml, truncate, wrap } from '../svg'
import type { Scene, SceneGroup } from '../svg'
import { COLOURS, DARK_COLOURS } from '../palette'
import { LIFTED_DASHES, LINE_DASHES } from '../../components/canvas/lineStyles'

/** Every character is 7 px wide, whatever the font. */
const measure = (text: string) => text.length * 7

function parse(svg: string): Document {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
  return doc
}

const texts = (doc: Document) => [...doc.getElementsByTagName('text')].map((t) => t.textContent)

const SCENE: Scene = {
  title: 'System Landscape',
  cards: [
    { x: 40, y: 40, width: 220, height: 120, name: 'Customer', kind: 'person', external: false, icons: [] },
    {
      x: 400,
      y: 40,
      width: 220,
      height: 120,
      name: 'Online Shop',
      kind: 'softwareSystem',
      description: 'Sells books',
      technology: 'Vue',
      external: false,
      icons: ['postgresql', 'unknown'],
    },
  ],
  connectors: [
    {
      path: 'M 260 100 L 400 100',
      points: [
        { x: 260, y: 100 },
        { x: 400, y: 100 },
      ],
      label: 'Places orders in',
      labelAt: { x: 330, y: 100 },
    },
  ],
  key: { kinds: ['person', 'softwareSystem'], external: false, relationships: true },
}

describe('wrap', () => {
  it('breaks at spaces and keeps what fits on a line', () => {
    expect(wrap('Sells books online', 84, 2, '', measure)).toEqual(['Sells books', 'online'])
  })

  it('ends the last line with "…" when the text goes on', () => {
    expect(wrap('one two three four', 35, 2, '', measure)).toEqual(['one', 'two…'])
  })

  it('breaks a word too long for a line', () => {
    expect(wrap('abcdefghij', 35, 3, '', measure)).toEqual(['abcde', 'fghij'])
  })

  it('never gives more lines than asked, nor a line wider than asked', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), fc.integer({ min: 2, max: 30 }), fc.integer({ min: 1, max: 3 }), (text, letters, most) => {
        const lines = wrap(text, letters * 7, most, '', measure)
        expect(lines.length).toBeLessThanOrEqual(most)
        for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(letters * 7)
      }),
    )
  })
})

describe('truncate', () => {
  it('keeps a text that fits', () => expect(truncate('Container', 100, '', measure)).toBe('Container'))
  it('cuts with "…"', () => expect(truncate('Container: Vue', 42, '', measure)).toBe('Conta…'))
})

// Lines and cuts fall between grapheme clusters, as the core's do (#116, slice 6b): a family of
// emoji joined by ZWJ, a flag, an emoji with its skin tone or a letter with its marks is kept whole,
// and no line starts with a mark. Each UTF-16 unit is 7 px wide here, so a part of a cluster is
// narrower than all of it and a cut by units would fit more.
describe('wrap and truncate at grapheme clusters', () => {
  const clusters = (text: string) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((part) => part.segment)
  const family = '\u{1f468}\u{200d}\u{1f469}\u{200d}\u{1f467}'
  const flags = '\u{1f1e9}\u{1f1ea}\u{1f1eb}\u{1f1f7}'

  it('cuts before a family of emoji, not inside it', () => {
    expect(truncate(`ab${family}`, 7 * 9, '', measure)).toBe('ab…')
  })

  it('cuts between two flags, not inside one', () => {
    expect(truncate(`x${flags}`, 7 * 5, '', measure)).toBe('x…')
    expect(truncate(`x${flags}`, 7 * 6, '', measure)).toBe('x\u{1f1e9}\u{1f1ea}…')
  })

  it('breaks a long word between clusters, never starting a line with a mark', () => {
    expect(wrap('e\u{301}'.repeat(4), 7 * 3, 4, '', measure)).toEqual(['e\u{301}', 'e\u{301}', 'e\u{301}', 'e\u{301}'])
  })

  it('keeps a family whole on a line of its own even where it is wider than the line', () => {
    expect(wrap(`${family}${family}`, 7 * 4, 3, '', measure)).toEqual([family, family])
  })

  it('takes a blank a mark sits on as part of its cluster, no blank between words', () => {
    expect(wrap('a \u{301}b', 7 * 2, 3, '', measure)).toEqual(['a', ' \u{301}', 'b'])
  })

  it('gives every cluster of the text but its blanks, in order, whole', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', maxLength: 30 }), fc.integer({ min: 1, max: 30 }), (text, letters) => {
        const lines = wrap(text, letters * 7, Infinity, '', measure)
        const blank = (cluster: string) => /^\s+$/u.test(cluster)
        expect(lines.flatMap(clusters).filter((cluster) => !blank(cluster))).toEqual(clusters(text).filter((cluster) => !blank(cluster)))
        for (const line of lines) expect(/^\p{M}/u.test(line), `${JSON.stringify(line)} starts with a mark`).toBe(false)
        // A cut is the text, or its first clusters without the blanks they end in, and "…".
        const cut = truncate(text, letters * 7, '', measure)
        const parts = clusters(text)
        const cuts = parts.map((_, kept) => `${parts.slice(0, kept).join('').trimEnd()}…`)
        expect(cut === text || cuts.includes(cut), JSON.stringify(cut)).toBe(true)
      }),
    )
  })
})

describe('escapeXml', () => {
  it('escapes what XML reserves', () => expect(escapeXml(`<a & "b" 'c'>`)).toBe('&lt;a &amp; &quot;b&quot; &apos;c&apos;&gt;'))
})

describe('diagramSvg', () => {
  const icons = new Map([['postgresql', 'data:image/svg+xml;base64,PHN2Zy8+']])

  it('is a standalone SVG with the title, the cards, the label and the key as text', () => {
    const doc = parse(diagramSvg(SCENE, { measure, icons }))
    expect(doc.documentElement.localName).toBe('svg')
    expect(doc.documentElement.getAttribute('xmlns')).toBe('http://www.w3.org/2000/svg')
    expect(texts(doc)).toEqual(
      expect.arrayContaining([
        'System Landscape',
        'Customer',
        'Person',
        'Online Shop',
        'Sells books',
        'Software system: Vue',
        'Places orders in',
        'KEY',
        'Software System',
        'Relationship',
      ]),
    )
    expect(doc.getElementsByTagName('title')[0]?.textContent).toBe('System Landscape')
  })

  it('has whole-pixel sizes that hold the diagram with room around it', () => {
    const doc = parse(diagramSvg(SCENE, { measure }))
    const width = Number(doc.documentElement.getAttribute('width'))
    const height = Number(doc.documentElement.getAttribute('height'))
    expect(Number.isInteger(width) && Number.isInteger(height)).toBe(true)
    // From the left of the first card to the right of the second, and a margin on both sides.
    expect(width).toBe(580 + 2 * 32)
    expect(height).toBeGreaterThan(120 + 2 * 32)
  })

  it('puts the icons it has a picture of inside the file, and leaves the others out', () => {
    const doc = parse(diagramSvg(SCENE, { measure, icons }))
    expect([...doc.getElementsByTagName('image')].map((i) => i.getAttribute('href'))).toEqual([icons.get('postgresql')])
  })

  it('carries the faces it is given, each at its weight and under its range', () => {
    const fonts = [
      { name: 'Geist Static', weight: 600, range: 'U+0000-00FF,U+2026', url: 'data:font/woff2;base64,AAAA' },
      { name: 'Geist Mono Static', weight: 400, range: 'U+0000-00FF', url: 'data:font/woff2;base64,BBBB' },
    ]
    const svg = diagramSvg(SCENE, { measure, fonts })
    expect(svg).toContain("@font-face{font-family:'Geist Static';font-style:normal;font-weight:600;src:url(data:font/woff2;base64,AAAA) format('woff2');unicode-range:U+0000-00FF,U+2026}")
    expect(svg).toContain("@font-face{font-family:'Geist Mono Static';font-style:normal;font-weight:400;src:url(data:font/woff2;base64,BBBB) format('woff2');unicode-range:U+0000-00FF}")
    expect(diagramSvg(SCENE, { measure })).not.toContain('@font-face')
    // Its texts name the families the faces are declared under.
    const doc = parse(svg)
    const family = (text: string) => [...doc.getElementsByTagName('text')].find((t) => t.textContent === text)?.getAttribute('font-family')
    expect(family('Online Shop')).toMatch(/^'Geist Static',/)
  })

  it('escapes names, so any name gives a valid file', () => {
    fc.assert(
      fc.property(fc.string(), (name) => {
        const cleaned = name.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]|[\ud800-\udfff]/g, '')
        const scene: Scene = { ...SCENE, title: cleaned, cards: [{ ...SCENE.cards[0]!, name: cleaned }] }
        parse(diagramSvg(scene, { measure }))
      }),
    )
  })

  it('draws the frame of the opened object with its name and kind', () => {
    const doc = parse(
      diagramSvg(
        {
          ...SCENE,
          title: 'Containers of Online Shop',
          boundary: { name: 'Online Shop', kind: 'softwareSystem', x: 0, y: 0, width: 700, height: 300 },
        },
        { measure },
      ),
    )
    expect(texts(doc)).toEqual(expect.arrayContaining(['Online Shop', '[Software System]']))
    expect(doc.querySelector('rect[stroke-dasharray]')).not.toBeNull()
  })

  it('draws the frame of an opened SysML box with its keyword, as the canvas does (J153)', () => {
    const doc = parse(diagramSvg({ ...SCENE, title: 'Robot', boundary: { name: 'Robot', kind: 'box', tag: '«part def»', x: 0, y: 0, width: 700, height: 300 } }, { measure }))
    expect(texts(doc)).toEqual(expect.arrayContaining(['Robot', '«part def»']))
    expect(texts(doc)).not.toContain('[Box]')
  })

  it('draws an empty diagram as its title alone', () => {
    const doc = parse(diagramSvg({ title: 'Empty', cards: [], connectors: [], key: { kinds: [], external: false, relationships: false } }, { measure }))
    expect(texts(doc)).toEqual(['Empty'])
  })
})

describe('a description written as Markdown', () => {
  const card = (description: string, height: number): Scene => ({
    ...SCENE,
    cards: [{ x: 40, y: 40, width: 220, height, name: 'Notes', kind: 'box', external: false, icons: [], description }],
    connectors: [],
  })
  const TEXT = '# Plan\n\nShip **fast**.\n\n- [x] Model\n- [ ] Editor\n\n`pnpm test`'

  it('is drawn as plain lines, without its marks, as many as the card has room for', () => {
    const drawn = texts(parse(diagramSvg(card(TEXT, 200), { measure })))
    expect(drawn).toEqual(expect.arrayContaining(['Plan', 'Ship fast.', '☑ Model', '☐ Editor', 'pnpm test']))
    expect(drawn.join(' ')).not.toMatch(/[#*`]|\[x\]/)
  })

  it('ends with an ellipsis where the card is too small for all of it', () => {
    const drawn = texts(parse(diagramSvg(card(`${TEXT}\n\nAnd a good deal more that has no room here.`, 120), { measure })))
    expect(drawn).toContain('Plan')
    expect(drawn).not.toContain('pnpm test')
    expect(drawn.some((line) => line?.endsWith('…'))).toBe(true)
  })
})

describe('a connector to the frame', () => {
  const scene: Scene = {
    ...SCENE,
    connectors: [...SCENE.connectors, { path: 'M 150 40 L 150 0', points: [], label: 'Buys from', labelAt: { x: 150, y: 20 }, toFrame: true }],
    key: { ...SCENE.key, toFrame: true },
  }

  // Red is for what is wrong: this line is only not done yet. Dashed ink, an open arrowhead.
  it('is dashed ink with an open arrowhead, its label ink, and the key says what it means', () => {
    const doc = parse(diagramSvg(scene, { measure }))
    const line = doc.querySelector('path[d="M 150 40 L 150 0"]')!
    expect(line.getAttribute('stroke')).toBe(COLOURS.foreground)
    expect(line.getAttribute('stroke-dasharray')).toBe(LINE_DASHES.dashed)
    expect(line.getAttribute('marker-end')).toBe('url(#arrow-to-frame)')
    const head = doc.querySelector('#arrow-to-frame polyline')!
    expect(head.getAttribute('fill')).toBe('none')
    expect(head.getAttribute('stroke')).toBe(COLOURS.foreground)
    const label = [...doc.querySelectorAll('text')].find((el) => el.textContent === 'Buys from')!
    expect(label.getAttribute('fill')).toBe(COLOURS.foreground)
    expect(texts(doc)).toContain('Relationship of the box, not yet of a part')
    expect(doc.documentElement.outerHTML).not.toContain(COLOURS.destructive)
  })

  it('leaves the other connectors and a diagram without one as they were', () => {
    const doc = parse(diagramSvg(SCENE, { measure }))
    expect(doc.querySelector('#arrow-to-frame')).toBeNull()
    expect(texts(doc)).not.toContain('Relationship of the box, not yet of a part')
    expect(doc.querySelector('path[d="M 260 100 L 400 100"]')?.getAttribute('stroke')).toBe(COLOURS['muted-foreground'])
  })
})

describe('a connector with a colour', () => {
  const scene: Scene = {
    ...SCENE,
    connectors: [...SCENE.connectors, { path: 'M 150 40 L 150 0', points: [], label: 'Publishes to', labelAt: { x: 150, y: 20 }, colour: 'orange' }],
  }

  it('is drawn in that colour, line and arrowhead, with its label as any other', () => {
    const doc = parse(diagramSvg(scene, { measure }))
    const line = doc.querySelector('path[d="M 150 40 L 150 0"]')!
    expect(line.getAttribute('stroke')).toBe('#ea580c')
    expect(line.getAttribute('marker-end')).toBe('url(#arrow-orange)')
    expect(doc.querySelector('#arrow-orange polyline')?.getAttribute('fill')).toBe('#ea580c')
    const label = [...doc.querySelectorAll('text')].find((el) => el.textContent === 'Publishes to')!
    expect(label.getAttribute('fill')).toBe(COLOURS.foreground)
    // An arrowhead only for the colours the diagram uses.
    expect(doc.querySelector('#arrow-blue')).toBeNull()
    expect(parse(diagramSvg(SCENE, { measure })).querySelector('#arrow-orange')).toBeNull()
  })
})

describe('a table', () => {
  const table: Scene = {
    ...SCENE,
    cards: [
      {
        x: 40,
        y: 40,
        width: 220,
        height: 120,
        name: 'orders',
        kind: 'box',
        external: false,
        icons: [],
        shape: 'table',
        columns: [{ name: 'id', type: 'uuid', key: 'primary' }, { name: 'customer_id', type: 'uuid', key: 'foreign' }, { name: 'total' }],
      },
    ],
    connectors: [],
  }

  it('is drawn with its name over a line and a row per column: key, name, and the type at the right', () => {
    const doc = parse(diagramSvg(table, { measure }))
    expect(texts(doc)).toEqual(expect.arrayContaining(['orders', 'PK', 'id', 'uuid', 'FK', 'customer_id', 'total']))
    const at = (words: string) => [...doc.querySelectorAll('text')].find((el) => el.textContent === words)!
    // Under each other, 20 apart, as on the canvas; names from the left, types to the right.
    expect(Number(at('customer_id').getAttribute('y')) - Number(at('id').getAttribute('y'))).toBe(20)
    expect(Number(at('total').getAttribute('y')) - Number(at('customer_id').getAttribute('y'))).toBe(20)
    expect(at('id').getAttribute('text-anchor')).toBe('start')
    expect(at('uuid').getAttribute('text-anchor')).toBe('end')
    expect(Number(at('orders').getAttribute('y'))).toBeLessThan(Number(at('id').getAttribute('y')))
    // The line under the name, from border to border.
    expect([...doc.querySelectorAll('line')].some((line) => line.getAttribute('x1') === '40' && line.getAttribute('x2') === '260')).toBe(true)
  })

  it('leaves out the rows the card has no room for', () => {
    const many = { ...table, cards: [{ ...table.cards[0]!, columns: Array.from({ length: 12 }, (_, at) => ({ name: `column_${at}` })) }] }
    const drawn = texts(parse(diagramSvg(many, { measure })))
    expect(drawn).toContain('column_0')
    expect(drawn).not.toContain('column_11')
  })
})

describe('a code element', () => {
  const code = (over: Partial<Scene['cards'][number]> = {}): Scene => ({
    ...SCENE,
    cards: [
      { x: 40, y: 40, width: 220, height: 160, name: 'Order', kind: 'code', technology: 'Go struct', external: false, icons: [], description: 'ID string\nTotal **Money**\n---\nPlace() error', ...over },
    ],
    connectors: [],
  })
  const attrs = (el: Element | undefined, ...names: string[]) => names.map((name) => el?.getAttribute(name))

  it('is drawn as a class box: square corners, what it is in guillemets, a badge with its letter, its name', () => {
    const doc = parse(diagramSvg(code(), { measure }))
    expect(doc.querySelector('rect[width="219"]')?.getAttribute('rx')).toBe('4')
    expect(texts(doc)).toEqual(expect.arrayContaining(['«Go struct»', 'S', 'Order']))
    expect(doc.querySelectorAll('circle[fill-opacity]')).toHaveLength(1)
    const name = [...doc.querySelectorAll('text')].find((el) => el.textContent === 'Order')
    expect(name?.getAttribute('font-style')).toBeNull()
  })

  it('lists its members from the left in a fixed-width font, with a line under the name and one for every rule', () => {
    const doc = parse(diagramSvg(code(), { measure }))
    const members = [...doc.querySelectorAll('text')].filter((el) => ['ID string', 'Total Money', 'Place() error'].includes(el.textContent ?? ''))
    expect(members).toHaveLength(3)
    for (const member of members) {
      expect(attrs(member, 'text-anchor')).toEqual(['start'])
      expect(member.getAttribute('font-family')).toContain('monospace')
      expect(member.getAttribute('x')).toBe('52')
    }
    const lines = [...doc.querySelectorAll('line')]
    expect(lines.map((line) => attrs(line, 'x1', 'x2'))).toEqual([
      ['40', '260'],
      ['40', '260'],
    ])
    // Top to bottom: the line under the name, the fields, the rule, the method.
    const y = (el: Element, name: string) => Number(el.getAttribute(name))
    const order = [y(lines[0]!, 'y1'), y(members[0]!, 'y'), y(members[1]!, 'y'), y(lines[1]!, 'y1'), y(members[2]!, 'y')]
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order.at(-1)).toBeLessThan(200)
  })

  it('writes the name of an interface slanted, and leaves out members the box has no room for', () => {
    const doc = parse(diagramSvg(code({ technology: 'Java interface', height: 120, description: Array.from({ length: 12 }, (_, i) => `m${i}()`).join('\n') }), { measure }))
    expect(texts(doc)).toEqual(expect.arrayContaining(['«Java interface»', 'I']))
    const name = [...doc.querySelectorAll('text')].find((el) => el.textContent === 'Order')
    expect(name?.getAttribute('font-style')).toBe('italic')
    const drawn = texts(doc).filter((line) => /^m\d+\(\)$|…$/.test(line ?? ''))
    expect(drawn.length).toBeLessThan(12)
    expect(drawn.at(-1)).toMatch(/…$/)
    for (const el of doc.querySelectorAll('text[font-size="10.5"]')) expect(Number(el.getAttribute('y'))).toBeLessThan(160)
  })
})

describe('a box with a shape', () => {
  const shaped = (shape: Scene['cards'][number]['shape'], over: Partial<Scene['cards'][number]> = {}): Scene => ({
    ...SCENE,
    cards: [{ x: 40, y: 40, width: 220, height: 120, name: 'Orders DB', kind: 'container', technology: 'PostgreSQL', external: false, icons: [], description: 'Holds the orders.', shape, ...over }],
    connectors: [],
  })

  it('is drawn as its outline where the card would be, with its lines, and no rectangle', () => {
    const doc = parse(diagramSvg(shaped('cylinder'), { measure }))
    expect(doc.querySelector('rect[width="219"]')).toBeNull()
    const group = doc.querySelector('g[transform="translate(40.5 40.5)"]')!
    const [outline, rim] = [...group.querySelectorAll('path')]
    // The cylinder of a 219 by 119 box: its cap is 12 high.
    expect(outline!.getAttribute('d')).toBe('M0 12A109.5 12 0 0 1 219 12V107A109.5 12 0 0 1 0 107Z')
    expect(outline!.getAttribute('fill')).toBe(COLOURS.card)
    expect(outline!.getAttribute('stroke')).toBe(COLOURS.border)
    expect(rim!.getAttribute('fill')).toBe('none')
    expect(texts(doc)).toEqual(expect.arrayContaining(['Orders DB', 'Holds the orders.', 'Container: PostgreSQL']))
  })

  it('keeps its text clear of the outline: lower under the cap of a cylinder, narrower in a diamond', () => {
    const y = (scene: Scene) => Number([...parse(diagramSvg(scene, { measure })).querySelectorAll('text')].find((el) => el.textContent === 'Orders DB')!.getAttribute('y'))
    expect(y(shaped('cylinder'))).toBeGreaterThan(y(shaped(undefined)))
    const long = 'A sentence that is too long for a narrow box and has to go on a second line'
    // The lines of the description: the only text of its size.
    const lines = (scene: Scene) => parse(diagramSvg(scene, { measure })).querySelectorAll('text[font-size="11"]').length
    expect(lines(shaped('diamond', { description: long, height: 200 }))).toBeGreaterThan(lines(shaped(undefined, { description: long, height: 200 })))
  })

  it('is grey when it is not ours, as a plain card is', () => {
    const doc = parse(diagramSvg(shaped('hexagon', { kind: 'softwareSystem', technology: undefined, external: true }), { measure }))
    expect(doc.querySelector('g[transform="translate(40.5 40.5)"] path')?.getAttribute('fill')).toBe(COLOURS.muted)
  })
})

describe('sticky notes', () => {
  const scene: Scene = {
    title: 'Overview',
    cards: [
      { x: 40, y: 40, width: 220, height: 120, name: 'Checkout', kind: 'box', external: false, icons: [] },
      { x: 280, y: 40, width: 160, height: 160, name: 'Ask legal', kind: 'box', external: false, icons: [], shape: 'stickyNote', stuckOn: 'Checkout' },
    ],
    connectors: [],
    tethers: [{ from: { x: 280, y: 100 }, to: { x: 260, y: 100 } }],
    key: { kinds: ['box'], external: false, relationships: false },
  }

  it('draws a note as paper, with a pin where it is stuck, and a dashed line to its card', () => {
    const svg = diagramSvg(scene, { measure })
    const doc = parse(svg)
    expect([...doc.getElementsByTagName('path')].some((path) => path.getAttribute('fill') === COLOURS.note)).toBe(true)
    expect(doc.querySelector('[data-pin]')).not.toBeNull()
    const line = doc.querySelector('[data-tether]')
    expect(line?.getAttribute('stroke-dasharray')).toBeTruthy()
    // Under the cards, as on the canvas.
    expect(svg.indexOf('data-tether')).toBeLessThan(svg.indexOf('Ask legal'))
  })

  it('draws a card in its fill', () => {
    const filled: Scene = { ...scene, cards: scene.cards.map((c) => (c.shape === undefined ? { ...c, fill: 'blue' as const } : c)) }
    const doc = parse(diagramSvg(filled, { measure }))
    expect([...doc.getElementsByTagName('rect')].some((rect) => rect.getAttribute('fill') === '#bfdbfe')).toBe(true)
  })

  it('draws an OCL constraint as UML does, its OCL in braces, not its name (#42)', () => {
    const constraint: Scene = {
      ...scene,
      cards: [
        scene.cards[0]!,
        { ...scene.cards[1]!, name: 'adult', uml: { metaclass: 'Constraint', specification: 'inv adult:\n  self.age >= 18' } },
      ],
    }
    const doc = parse(diagramSvg(constraint, { measure }))
    const said = [...doc.querySelectorAll('[data-constraint] text')].map((t) => t.textContent)
    // Its lines as written, in the monospaced font the canvas has.
    expect(said).toEqual(['{inv adult:', '  self.age >= 18}'])
    expect(doc.querySelector('[data-constraint] text')?.getAttribute('font-family')).toMatch(/mono/i)
    expect(texts(doc)).not.toContain('adult')
  })

  it('draws a note in its colour', () => {
    const green: Scene = { ...scene, cards: scene.cards.map((c) => (c.shape === 'stickyNote' ? { ...c, fill: 'green' as const } : c)) }
    const doc = parse(diagramSvg(green, { measure }))
    expect([...doc.getElementsByTagName('path')].some((path) => path.getAttribute('fill') === '#bbf7d0')).toBe(true)
  })
})

describe('a frame around cards (a group)', () => {
  const FRAMED: Scene = {
    ...SCENE,
    groups: [{ name: 'prod-web', type: 'Deployment Node', x: 386, y: 0, width: 248, height: 174 }],
    key: { ...SCENE.key, groups: true },
  }

  it('is drawn dashed under the cards, with its name and, in brackets, what it is', () => {
    const doc = parse(diagramSvg(FRAMED, { measure }))
    const frames = doc.querySelectorAll('[data-group]')
    expect(frames).toHaveLength(1)
    const rect = frames[0]!.querySelector('rect')!
    expect(rect.getAttribute('stroke-dasharray')).not.toBeNull()
    expect([...frames[0]!.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['prod-web', '[Deployment Node]'])
    // Under the cards: drawn before the first card's name.
    const shop = [...doc.getElementsByTagName('text')].find((t) => t.textContent === 'Online Shop')!
    expect(frames[0]!.compareDocumentPosition(shop) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('has only its name when nobody said what it is', () => {
    const doc = parse(diagramSvg({ ...FRAMED, groups: [{ ...FRAMED.groups![0]!, type: undefined }] }, { measure }))
    expect([...doc.querySelector('[data-group]')!.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['prod-web'])
  })

  it('makes the drawing large enough to hold it', () => {
    const size = (scene: Scene) => {
      const root = parse(diagramSvg(scene, { measure })).documentElement
      return { width: Number(root.getAttribute('width')), height: Number(root.getAttribute('height')) }
    }
    const without = size(SCENE)
    const framed = size({ ...SCENE, groups: [{ name: 'g', x: -100, y: -60, width: 800, height: 300 }] })
    expect(framed.width).toBeGreaterThan(without.width)
    expect(framed.height).toBeGreaterThan(without.height)
  })

  it('cuts a name too long for the frame', () => {
    const name = 'a-very-long-name-of-a-deployment-node-in-the-cloud'
    const doc = parse(diagramSvg({ ...FRAMED, groups: [{ ...FRAMED.groups![0]!, name, width: 160 }] }, { measure }))
    const drawn = doc.querySelector('[data-group] text')!.textContent!
    expect(drawn.endsWith('…')).toBe(true)
    expect(measure(drawn)).toBeLessThanOrEqual(160)
  })

  it('is in the key as "Group"', () => {
    expect(texts(parse(diagramSvg(FRAMED, { measure })))).toContain('Group')
    expect(texts(parse(diagramSvg(SCENE, { measure })))).not.toContain('Group')
  })
})

describe('a box with the shape Icon', () => {
  const card = { x: 40, y: 40, width: 220, height: 120, name: 'Resize images', kind: 'box' as const, external: false, shape: 'icon' as const, icons: ['postgresql'] }
  const pictures = new Map([['postgresql', 'data:image/svg+xml;base64,PHN2Zy8+']])

  it('is drawn as its icon, large and in the middle, over its name', () => {
    const doc = parse(diagramSvg({ title: 'Overview', cards: [card], connectors: [], key: { kinds: ['box'], external: false, relationships: false } }, { measure, icons: pictures }))
    const image = doc.getElementsByTagName('image')[0]!
    const [x, y, size] = ['x', 'y', 'width'].map((a) => Number(image.getAttribute(a)))
    const name = [...doc.getElementsByTagName('text')].find((t) => t.textContent === 'Resize images')!
    expect(size).toBeGreaterThanOrEqual(40)
    expect(x! + size! / 2).toBeCloseTo(40 + 110, 0)
    expect(y! + size!).toBeLessThan(Number(name.getAttribute('y')))
    expect(Number(name.getAttribute('x'))).toBeCloseTo(40 + 110, 0)
  })

  it('without an icon shows a dashed square where it goes', () => {
    const doc = parse(diagramSvg({ title: 'Overview', cards: [{ ...card, icons: [] }], connectors: [], key: { kinds: ['box'], external: false, relationships: false } }, { measure, icons: pictures }))
    expect(doc.getElementsByTagName('image')).toHaveLength(0)
    expect([...doc.getElementsByTagName('rect')].some((rect) => rect.getAttribute('stroke-dasharray'))).toBe(true)
  })
})


describe('a frame drawn as a cloud draws it', () => {
  const subnet = { id: 'awsPublicSubnet', label: 'Public subnet', cloud: 'AWS' as const, colour: '#7aa116', dashed: false, tinted: true as const, icon: 'aws-group-public-subnet' }
  const STYLED: Scene = {
    ...SCENE,
    groups: [{ name: 'Public subnet', x: 386, y: 0, width: 248, height: 174, style: subnet }],
    key: { ...SCENE.key, groupStyles: [subnet] },
  }
  const pictures = new Map([['aws-group-public-subnet', 'data:image/svg+xml;base64,PHN2Zy8+']])

  it('has its colour, its line, its tint and its icon before the name', () => {
    const doc = parse(diagramSvg(STYLED, { measure, icons: pictures }))
    const frame = doc.querySelector('[data-group]')!
    const rect = frame.querySelector('rect')!
    expect(rect.getAttribute('stroke')).toBe('#7aa116')
    expect(rect.getAttribute('stroke-dasharray')).toBeNull()
    expect(rect.getAttribute('fill')).toBe('#7aa116')
    const icon = frame.querySelector('image')!
    expect(icon.getAttribute('href')).toBe(pictures.get('aws-group-public-subnet'))
    const name = frame.querySelector('text')!
    expect(name.getAttribute('fill')).toBe('#7aa116')
    expect(Number(name.getAttribute('x'))).toBeGreaterThan(Number(icon.getAttribute('x')) + Number(icon.getAttribute('width')))
  })

  it('is dashed where the cloud draws it so, and without a picture of its icon has none', () => {
    const doc = parse(diagramSvg({ ...STYLED, groups: [{ ...STYLED.groups![0]!, style: { ...subnet, dashed: true } }] }, { measure }))
    expect(doc.querySelector('[data-group] rect')!.getAttribute('stroke-dasharray')).not.toBeNull()
    expect(doc.querySelector('[data-group] image')).toBeNull()
  })

  it('is in the key by its name and its cloud', () => {
    expect(texts(parse(diagramSvg(STYLED, { measure })))).toContain('Public subnet (AWS)')
  })
})

describe('a frame with a colour and an opacity (J86)', () => {
  const frame = (look: Partial<SceneGroup>) => {
    const doc = parse(diagramSvg({ ...SCENE, groups: [{ name: 'prod', x: 386, y: 0, width: 248, height: 174, ...look }] }, { measure }))
    const g = doc.querySelector('[data-group]')!
    const rect = g.querySelector('rect')!
    return { stroke: rect.getAttribute('stroke'), fill: rect.getAttribute('fill'), opacity: rect.getAttribute('fill-opacity'), name: g.querySelector('text')!.getAttribute('fill') }
  }

  it('draws its line, name and fill in its colour, as strong as its opacity', () => {
    expect(frame({ colour: 'blue', opacity: 40 })).toEqual({ stroke: '#2563eb', fill: '#2563eb', opacity: '0.4', name: '#2563eb' })
  })

  it('is as pale as the canvas has it without a colour of its own: a hundredth more is seen, as two frames in one add up', () => {
    expect(frame({}).opacity).toBe('0.025')
    expect(frame({ opacity: 100 / 3 }).opacity).toBe('0.333')
  })

  it('takes its colour over a cloud style, and from half on writes the name in ink', () => {
    const vpc = { id: 'awsVpc', label: 'VPC', cloud: 'AWS' as const, colour: '#8c4fff', dashed: false }
    expect(frame({ style: vpc, colour: 'orange', opacity: 100 })).toEqual({ stroke: '#ea580c', fill: '#ea580c', opacity: '1', name: COLOURS.foreground })
  })

  it('is in the key in its colour, by name and colour, instead of its plain or cloud look', () => {
    const vpc = { id: 'awsVpc', label: 'VPC', cloud: 'AWS' as const, colour: '#8c4fff', dashed: false }
    const doc = parse(diagramSvg({ ...SCENE, key: { ...SCENE.key, groupColours: [{ colour: 'blue' }, { style: vpc, colour: 'orange' }] } }, { measure }))
    expect(texts(doc)).toEqual(expect.arrayContaining(['Group, blue', 'VPC (AWS), orange']))
    expect(texts(doc)).not.toContain('Group')
    expect([...doc.querySelectorAll('rect')].map((r) => r.getAttribute('stroke'))).toEqual(expect.arrayContaining(['#2563eb', '#ea580c']))
  })

  it('fills a frame without a colour in grey', () => {
    expect(frame({ opacity: 20 })).toMatchObject({ fill: COLOURS['muted-foreground'], opacity: '0.2' })
  })
})

describe('an infrastructure node (J82)', () => {
  it('is drawn with its kind on the card and in the key, and has a colour of its own', () => {
    const scene: Scene = {
      title: 'Overview: Deployment',
      cards: [{ x: 40, y: 40, width: 220, height: 120, name: 'Load Balancer', kind: 'infrastructureNode', technology: 'nginx', external: false, icons: [] }],
      connectors: [],
      key: { kinds: ['infrastructureNode'], external: false, relationships: false },
    }
    const svg = diagramSvg(scene, { measure })
    expect(texts(parse(svg))).toEqual(expect.arrayContaining(['Load Balancer', 'Infrastructure node: nginx', 'Infrastructure Node']))
    expect(COLOURS['kind-infrastructureNode']).toMatch(/^#[0-9a-f]{6}$/)
  })
})

describe('a flow (J13)', () => {
  const scene: Scene = {
    ...SCENE,
    title: 'Overview: Place an order',
    connectors: [{ ...SCENE.connectors[0]!, label: '1. Submits the cart [HTTPS]' }],
    key: { ...SCENE.key, relationships: false, steps: true },
  }

  it('draws its numbered lines, and the key says what a number means instead of a relationship', () => {
    const doc = parse(diagramSvg(scene, { measure }))
    expect(texts(doc)).toEqual(expect.arrayContaining(['Overview: Place an order', '1. Submits the cart [HTTPS]', 'Step, numbered in order']))
    expect(texts(doc)).not.toContain('Relationship')
  })
})

describe('a deployment node with its instance count and a dashed line (J84, J85)', () => {
  const scene: Scene = {
    ...SCENE,
    cards: [
      { x: 40, y: 40, width: 220, height: 120, name: 'Backend', kind: 'deploymentNode', technology: 'Docker container on Fargate', instances: '1..10', external: false, icons: [] },
      { x: 400, y: 40, width: 220, height: 120, name: 'Queue', kind: 'container', external: false, icons: [] },
    ],
    connectors: [{ ...SCENE.connectors[0]!, label: 'Publishes to', line: 'dashed' }],
    key: { kinds: ['deploymentNode', 'container'], external: false, relationships: true, lineStyles: ['dashed'] },
  }

  it('says the count at the bottom right, the type cut short to keep clear of it', () => {
    const doc = parse(diagramSvg(scene, { measure }))
    const all = texts(doc)
    expect(all).toContain('x1..10')
    const type = all.find((t) => t?.startsWith('Deployment'))!
    expect(type.endsWith('…')).toBe(true)
    // The type stands in the middle; it ends before the count begins.
    expect(measure(type) / 2 + 150).toBeLessThan(40 + 220 - 8 - measure('x1..10'))
  })

  it('draws a line one level down with its own stroke, not one of the dashes a person picks (F6)', () => {
    const svg = diagramSvg({ ...scene, connectors: [{ ...SCENE.connectors[0]!, lifted: true }] }, { measure })
    expect(svg).toMatch(new RegExp(`<path d="M 260 100 L 400 100"[^>]*stroke-dasharray="${LIFTED_DASHES}"`))
  })

  it('draws the dashes and says them on the key', () => {
    const svg = diagramSvg(scene, { measure })
    expect(svg).toMatch(/<path d="M 260 100 L 400 100"[^>]*stroke-dasharray="6 4"/)
    expect(texts(parse(svg))).toContain('Relationship, dashed')
  })
})

describe("a deployment node's Inside list (J83, #63)", () => {
  const node = { x: 40, y: 40, width: 260, height: 160, name: 'Live Cluster', kind: 'deploymentNode' as const, technology: 'Kubernetes', external: false, icons: [] }
  const inside = ['Ride API', 'Lock Gateway', 'Ride Store', 'Broker', 'Ops Console']
  const scene = (shown: readonly string[]): Scene => ({ ...SCENE, cards: [{ ...node, inside: shown }], connectors: [], key: { kinds: ['deploymentNode'], external: false, relationships: false } })
  /** The texts of the card, top to bottom, as the canvas has them. */
  const said = (doc: Document) => [...doc.getElementsByTagName('text')].filter((t) => Number(t.getAttribute('y')) < node.y + node.height).map((t) => t.textContent)

  it('names the first four of what runs in it, in its order, each in a box of its own, and counts the rest', () => {
    const doc = parse(diagramSvg(scene(inside), { measure }))
    const all = said(doc)
    expect(all.filter((t) => inside.includes(t!) || t === '+1 more')).toEqual(['Ride API', 'Lock Gateway', 'Ride Store', 'Broker', '+1 more'])
    const boxes = [...doc.querySelectorAll('[data-inside] rect')]
    expect(boxes).toHaveLength(4)
    // Under the name, over the type, and inside the card.
    const names = all.indexOf('Live Cluster')
    expect(names).toBeLessThan(all.indexOf('Ride API'))
    expect(all.indexOf('+1 more')).toBeLessThan(all.findIndex((t) => t?.startsWith('Deployment node')))
    for (const box of boxes) {
      const at = (name: string) => Number(box.getAttribute(name))
      expect(at('x')).toBeGreaterThanOrEqual(node.x)
      expect(at('x') + at('width')).toBeLessThanOrEqual(node.x + node.width)
      expect(at('y')).toBeGreaterThan(node.y)
      expect(at('y') + at('height')).toBeLessThan(node.y + node.height)
    }
  })

  it('keeps the description clear of the type line where the list leaves it little room, as the canvas cuts it', () => {
    const small = { ...node, height: 110, description: 'Each bike of the fleet, with its lock on a mobile network, out in the street all day' }
    const doc = parse(diagramSvg({ ...scene(inside), cards: [{ ...small, inside }] }, { measure }))
    const all = [...doc.getElementsByTagName('text')]
    const type = all.find((t) => t.textContent?.startsWith('Deployment node'))!
    const lowest = Math.max(...[...doc.querySelectorAll('[data-inside] rect')].map((box) => Number(box.getAttribute('y')) + Number(box.getAttribute('height'))))
    const words = all.filter((t) => Number(t.getAttribute('y')) > lowest && t !== type && Number(t.getAttribute('y')) < small.y + small.height)
    for (const line of words) expect(Number(line.getAttribute('y')) + 7).toBeLessThanOrEqual(Number(type.getAttribute('y')) - 5)
  })

  it('draws no count while everything is named, and nothing for a node that holds nothing', () => {
    expect(said(parse(diagramSvg(scene(inside.slice(0, 2)), { measure })))).not.toContain('+0 more')
    expect(parse(diagramSvg(scene(inside.slice(0, 2)), { measure })).querySelectorAll('[data-inside] rect')).toHaveLength(2)
    expect(parse(diagramSvg({ ...scene([]), cards: [node] }, { measure })).querySelectorAll('[data-inside]')).toHaveLength(0)
  })
})

describe('a perspective (J12) and what is left off the view (J94)', () => {
  const scene: Scene = {
    ...SCENE,
    cards: [
      { ...SCENE.cards[0]!, faded: true },
      { ...SCENE.cards[1]!, perspective: { group: 'Ownership', tag: 'Team A', colour: 'teal' } },
    ],
    key: { ...SCENE.key, perspective: { group: 'Ownership', tags: [{ name: 'Team A', colour: 'teal' }], untagged: true } },
    leftOff: ['Logging', 'Auditing'],
  }

  it('draws the badge of a card under the perspective, fades the cards without, and explains both in the key', () => {
    const doc = parse(diagramSvg(scene, { measure }))
    const badge = doc.querySelector('[data-perspective]')!
    expect(badge.querySelector('text')?.textContent).toBe('Team A')
    expect(badge.querySelector('title')?.textContent).toBe('Perspective: Ownership - Team A')
    expect(doc.querySelectorAll('[data-faded]')).toHaveLength(1)
    expect(texts(doc)).toEqual(expect.arrayContaining(['Perspective: Ownership', 'Team A', 'No tag of Ownership']))
  })

  it('says what is left off the diagram in a note under it', () => {
    const doc = parse(diagramSvg(scene, { measure }))
    expect(texts(doc)).toContain('Left off this view: Logging, Auditing')
    expect(texts(parse(diagramSvg(SCENE, { measure })))).not.toContain('Left off this view: Logging, Auditing')
  })
})

describe('a flow drawn as a sequence diagram (J97)', () => {
  const scene: Scene = {
    ...SCENE,
    title: 'Overview: Place an order',
    connectors: [
      { path: 'M 150 200 H 510', points: [{ x: 150, y: 200 }, { x: 510, y: 200 }], label: '1. Submits the cart', labelAt: { x: 330, y: 188 } },
      { path: 'M 510 240 H 150', points: [{ x: 510, y: 240 }, { x: 150, y: 240 }], label: '2. Confirms the order', labelAt: { x: 330, y: 228 }, line: 'dashed' },
    ],
    lifelines: [
      { x: 150, top: 160, bottom: 270 },
      { x: 510, top: 160, bottom: 270 },
    ],
    key: { kinds: ['person', 'softwareSystem'], external: false, relationships: false, steps: true, replies: true, lifelines: true },
  }

  it('draws a dashed lifeline under each participant, a reply dashed, and says both in the key', () => {
    const doc = parse(diagramSvg(scene, { measure }))
    const lifelines = [...doc.querySelectorAll('[data-lifeline]')]
    expect(lifelines).toHaveLength(2)
    expect(lifelines[0]!.getAttribute('stroke-dasharray')).not.toBeNull()
    expect(texts(doc)).toEqual(expect.arrayContaining(['1. Submits the cart', '2. Confirms the order', 'Step, numbered in order', 'Reply', 'Lifeline']))
    const height = Number(doc.documentElement.getAttribute('height'))
    expect(height).toBeGreaterThan(270 - 40 + 2 * 32)
  })
})

describe('a UML class diagram (issue #41)', () => {
  const scene: Scene = {
    title: 'Classes',
    cards: [
      {
        x: 0,
        y: 0,
        width: 240,
        height: 150,
        name: 'Party',
        kind: 'box',
        external: false,
        icons: [],
        uml: {
          metaclass: 'Class',
          isAbstract: true,
          stereotypes: ['entity'],
          attributes: [{ name: 'name', type: 'String', visibility: 'public' }],
          operations: [{ name: 'count', returnType: 'int', isStatic: true }, { name: 'describe', returnType: 'String', isAbstract: true }],
        },
      },
      { x: 400, y: 0, width: 200, height: 100, name: 'Customer', kind: 'box', external: false, icons: [], description: 'Buys things', uml: { metaclass: 'Class' } },
      { x: 400, y: 300, width: 200, height: 120, name: 'Status', kind: 'box', external: false, icons: [], uml: { metaclass: 'Enumeration', literals: ['OPEN', 'PAID'] } },
    ],
    connectors: [
      { path: 'M 400 50 L 240 50', points: [{ x: 400, y: 50 }, { x: 240, y: 50 }], uml: { metaclass: 'Generalization' } },
      {
        path: 'M 500 100 L 500 300',
        points: [{ x: 500, y: 100 }, { x: 500, y: 300 }],
        label: 'has',
        labelAt: { x: 500, y: 200 },
        uml: { metaclass: 'Association', source: { multiplicity: '1', aggregation: 'composite' }, target: { multiplicity: '1..*', role: 'states', navigable: true } },
      },
      { path: 'M 400 360 L 120 150', points: [{ x: 400, y: 360 }, { x: 120, y: 150 }], uml: { metaclass: 'Realization' } },
      { path: 'M 40 300 L 40 150', points: [{ x: 40, y: 300 }, { x: 40, y: 150 }], uml: { metaclass: 'Association', source: { navigable: false } } },
    ],
    key: { kinds: [], external: false, relationships: false, uml: { classifiers: true, abstract: true, relationships: ['Generalization', 'Composition', 'Realization'], multiplicities: true } },
  }
  const doc = () => parse(diagramSvg(scene, { measure }))
  const card = (name: string) => doc().querySelector(`[data-uml-card="${name}"]`)!

  it('draws a classifier with its keywords, its name and a compartment each, as the canvas does', () => {
    const party = card('Party')
    const said = [...party.querySelectorAll('text')].map((t) => t.textContent)
    expect(said).toEqual(['«entity»', 'Party', '+name: String', 'count(): int', 'describe(): String'])
    expect(party.querySelector('rect')!.getAttribute('rx')).toBe('4')
    expect([...party.querySelectorAll('[data-compartment]')].map((c) => c.getAttribute('data-compartment'))).toEqual(['attributes', 'operations'])
    // A line over each compartment, from border to border.
    expect(party.querySelectorAll('line')).toHaveLength(2)
  })

  it('slants the name of an abstract classifier and an abstract operation, and underlines a static feature', () => {
    const party = card('Party')
    const text = (said: string) => [...party.querySelectorAll('text')].find((t) => t.textContent === said)!
    expect(text('Party').getAttribute('font-style')).toBe('italic')
    expect(text('describe(): String').getAttribute('font-style')).toBe('italic')
    expect(text('count(): int').getAttribute('text-decoration')).toBe('underline')
    expect(text('+name: String').getAttribute('font-style')).toBeNull()
  })

  it('gives an enumeration its literals, and a classifier its text under its compartments', () => {
    expect([...card('Status').querySelectorAll('[data-compartment]')].map((c) => c.getAttribute('data-compartment'))).toEqual(['literals', 'attributes', 'operations'])
    expect([...card('Status').querySelectorAll('text')].map((t) => t.textContent)).toEqual(['«enumeration»', 'Status', 'OPEN', 'PAID'])
    expect([...card('Customer').querySelectorAll('text')].map((t) => t.textContent)).toEqual(['Customer', 'Buys things'])
  })

  it('draws the ends UML draws, with the multiplicity and the role beside each end', () => {
    const svg = doc()
    const marks = [...svg.querySelectorAll('[data-uml-end]')].map((end) => end.getAttribute('data-uml-end'))
    expect(marks).toEqual(['triangle', 'filled-diamond', 'arrow', 'triangle', 'cross'])
    expect(svg.querySelector('[data-uml-end="triangle"]')!.getAttribute('fill')).toBe(COLOURS.canvas)
    expect(svg.querySelector('[data-uml-end="filled-diamond"]')!.getAttribute('fill')).toBe(COLOURS['muted-foreground'])
    expect([...svg.querySelectorAll('[data-uml-end-text]')].map((t) => t.textContent)).toEqual(['1', '1..*', 'states'])
  })

  it('draws a realization dashed, and no arrowhead of its own on a UML relationship', () => {
    expect(doc().querySelector('path[d="M 400 360 L 120 150"]')!.getAttribute('stroke-dasharray')).toBeTruthy()
    expect(doc().querySelector('path[d="M 400 50 L 240 50"]')!.getAttribute('stroke-dasharray')).toBeNull()
    for (const path of ['M 400 50 L 240 50', 'M 500 100 L 500 300', 'M 400 360 L 120 150']) {
      expect(doc().querySelector(`path[d="${path}"]`)!.getAttribute('marker-end')).toBeNull()
    }
  })

  it('lists UML in the key', () => {
    expect(texts(doc())).toEqual(expect.arrayContaining(['Class: attributes, then operations', 'Abstract: its name slanted', 'Generalization', 'Composition', 'Realization']))
  })
})

describe('a SysML general view (J140)', () => {
  const sysmlCard = (name: string, x: number, y: number, sysml: NonNullable<Scene['cards'][number]['sysml']>, more: Partial<Scene['cards'][number]> = {}): Scene['cards'][number] => ({
    x,
    y,
    width: 220,
    height: 140,
    name,
    kind: 'box',
    external: false,
    icons: [],
    sysml,
    ...more,
  })
  const line = (from: { x: number; y: number }, to: { x: number; y: number }, metaclass: NonNullable<Scene['connectors'][number]['sysml']>['metaclass']): Scene['connectors'][number] => ({
    path: `M ${from.x} ${from.y} L ${to.x} ${to.y}`,
    points: [from, to],
    sysml: { metaclass },
  })
  const scene: Scene = {
    title: 'Vehicles',
    cards: [
      sysmlCard('Vehicle', 0, 0, { metaclass: 'PartDefinition', isAbstract: true, attributes: [{ name: 'mass', type: 'Real' }], ports: [{ name: 'fuel', type: 'FuelPort', direction: 'in' }] }),
      sysmlCard('engine', 400, 0, { metaclass: 'PartUsage', type: 'Engine', multiplicity: '1' }),
      sysmlCard('Vehicles', 0, 400, { metaclass: 'Package' }, { shape: 'folder' }),
      // A port usage on the border of Vehicle: a small square, its name and type beside it.
      sysmlCard('fuelIn', 212, 60, { metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true }, { width: 16, height: 16, portSide: 'right' }),
    ],
    connectors: [
      line({ x: 400, y: 600 }, { x: 220, y: 600 }, 'Specialization'),
      line({ x: 400, y: 650 }, { x: 220, y: 650 }, 'FeatureTyping'),
      line({ x: 400, y: 700 }, { x: 220, y: 700 }, 'Subsetting'),
      line({ x: 400, y: 750 }, { x: 220, y: 750 }, 'Redefinition'),
      line({ x: 400, y: 800 }, { x: 220, y: 800 }, 'Dependency'),
      line({ x: 220, y: 850 }, { x: 400, y: 850 }, 'FeatureMembership'),
    ],
    key: { kinds: [], external: false, relationships: false, sysml: { definitions: true, usages: true, abstract: true, packages: true, ports: true, relationships: ['Specialization', 'FeatureTyping', 'Subsetting', 'Redefinition', 'Dependency', 'FeatureMembership'] } },
  }
  const doc = () => parse(diagramSvg(scene, { measure }))
  const card = (name: string) => doc().querySelector(`[data-sysml-card="${name}"]`)!

  it('draws a definition with square corners, its keyword over its name and a named compartment each, as the canvas does', () => {
    const vehicle = card('Vehicle')
    expect(vehicle.getAttribute('data-sysml')).toBe('definition')
    expect(vehicle.querySelector('rect')!.getAttribute('rx')).toBe('0')
    expect([...vehicle.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['«abstract part def»', 'Vehicle', 'attributes', 'mass : Real', 'ports', 'in fuel : FuelPort'])
    expect([...vehicle.querySelectorAll('text')].find((t) => t.textContent === 'Vehicle')!.getAttribute('font-style')).toBe('italic')
    const compartments = [...vehicle.querySelectorAll('[data-compartment]')]
    expect(compartments.map((c) => [c.getAttribute('data-compartment'), [...c.querySelectorAll('[data-feature]')].map((t) => t.textContent)])).toEqual([
      ['attributes', ['mass : Real']],
      ['ports', ['in fuel : FuelPort']],
    ])
    // A line over each compartment, from border to border.
    expect(vehicle.querySelectorAll('line')).toHaveLength(2)
    // Its rows start clear of the ports on its sides, as on the canvas (`.card-compartment.is-sysml`).
    for (const feature of vehicle.querySelectorAll('[data-feature]')) expect(feature.getAttribute('x')).toBe('16')
  })

  it('draws a usage with rounded corners, titled with its type and multiplicity', () => {
    const engine = card('engine')
    expect(engine.getAttribute('data-sysml')).toBe('usage')
    expect(engine.querySelector('rect')!.getAttribute('rx')).toBe('14')
    expect([...engine.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['«part»', 'engine : Engine[1]'])
    expect(engine.querySelectorAll('[data-compartment]')).toHaveLength(0)
  })

  it('draws a package as its folder, and a port usage as a small square on its owner\'s border, titled with its type', () => {
    expect(doc().querySelector('[data-sysml-card="Vehicles"]')).toBeNull()
    expect(texts(doc())).toContain('Vehicles')
    const port = doc().querySelector('[data-sysml-port="fuelIn"]')!
    expect(port.querySelector('rect')!.getAttribute('width')).toBe('15')
    expect(port.querySelector('text')!.textContent).toBe('fuelIn : ~FuelPort')
    // On its owner's right side, its name outside, to the right of it, as the canvas has it.
    const name = port.querySelector('text')!
    expect(name.getAttribute('text-anchor')).toBe('start')
    expect(Number(name.getAttribute('x'))).toBeGreaterThan(212 + 16)
  })

  it("draws every SysML line's ends as the canvas does, and no arrowhead of its own", () => {
    const svg = doc()
    const marks = [...svg.querySelectorAll('[data-sysml-end]')].map((end) => end.getAttribute('data-sysml-end'))
    expect(marks).toEqual(['triangle', 'typing', 'triangle', 'redefinition', 'arrow', 'filled-diamond'])
    expect(svg.querySelector('[data-sysml-end="triangle"] path')!.getAttribute('fill')).toBe(COLOURS.canvas)
    expect(svg.querySelector('[data-sysml-end="filled-diamond"] path')!.getAttribute('fill')).toBe(COLOURS['muted-foreground'])
    expect(svg.querySelector('[data-sysml-end="arrow"] path')!.getAttribute('fill')).toBe('none')
    // A feature typing's two dots and a redefinition's bar go with their triangle.
    expect(svg.querySelectorAll('[data-sysml-end="typing"] path')).toHaveLength(2)
    expect(svg.querySelectorAll('[data-sysml-end="redefinition"] path')).toHaveLength(2)
    for (const connector of scene.connectors) expect(svg.querySelector(`path[d="${connector.path}"]`)!.getAttribute('marker-end')).toBeNull()
    // A dependency is dashed; the others are not.
    expect(svg.querySelector('path[d="M 400 800 L 220 800"]')!.getAttribute('stroke-dasharray')).toBeTruthy()
    expect(svg.querySelector('path[d="M 400 600 L 220 600"]')!.getAttribute('stroke-dasharray')).toBeNull()
  })

  it('draws a line that is UML too with UML\'s ends, as the canvas does', () => {
    const both: Scene = { ...scene, connectors: [{ ...scene.connectors[0]!, uml: { metaclass: 'Dependency' } }] }
    const svg = parse(diagramSvg(both, { measure }))
    expect(svg.querySelectorAll('[data-sysml-end]')).toHaveLength(0)
    expect([...svg.querySelectorAll('[data-uml-end]')].map((end) => end.getAttribute('data-uml-end'))).toEqual(['arrow'])
  })

  it('lists SysML in the key', () => {
    expect(texts(doc())).toEqual(expect.arrayContaining(['Definition: square corners, a keyword such as «part def»', 'Usage: rounded corners, name : Type', 'Specialization :>', 'Composite membership: the diamond at the owner']))
  })
})

describe('SysML behaviour (SysML 6/10, J145)', () => {
  const box = (name: string, x: number, sysml: NonNullable<Scene['cards'][number]['sysml']>, size = { width: 220, height: 140 }): Scene['cards'][number] => ({ x, y: 0, ...size, name, kind: 'box', external: false, icons: [], sysml })
  const scene: Scene = {
    title: 'ProvidePower',
    cards: [
      box('ProvidePower', 0, { metaclass: 'ActionDefinition', parameters: [{ name: 'fuel', type: 'Fuel', direction: 'in' }, { name: 'torque', type: 'Torque', direction: 'out' }] }),
      box('Starting', 300, { metaclass: 'StateUsage', entry: 'action ignite' }),
      box('split', 600, { metaclass: 'ForkNode' }, { width: 160, height: 20 }),
      box('start', 800, { metaclass: 'StartNode' }, { width: 40, height: 40 }),
    ],
    connectors: [{ path: 'M 0 300 L 200 300', points: [{ x: 0, y: 300 }, { x: 200, y: 300 }], label: 'Go [ok]', sysml: { metaclass: 'Transition', trigger: 'Go', guard: 'ok' } }],
    key: { kinds: [], external: false, relationships: false, sysml: { definitions: true, usages: true, abstract: false, packages: false, ports: false, relationships: ['Transition'], nodes: ['StartNode', 'ForkNode'], pins: true } },
  }
  const doc = () => parse(diagramSvg(scene, { measure }))

  it('draws an action\'s parameters as pins on its border, in left and out right, and a state\'s actions', () => {
    const power = doc().querySelector('[data-sysml-card="ProvidePower"]')!
    expect([...power.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['«action def»', 'ProvidePower', 'parameters', 'in fuel : Fuel', 'out torque : Torque'])
    const pins = [...power.querySelectorAll('[data-pin]')].map((pin) => [pin.getAttribute('data-pin'), Number(pin.getAttribute('x')) + 5.5])
    expect(pins).toEqual([['in', 0], ['out', 220]])
    expect([...doc().querySelector('[data-sysml-card="Starting"]')!.querySelectorAll('[data-feature]')].map((t) => t.textContent)).toEqual(['entry action ignite'])
  })

  it('draws the junction of an n-ary connection (SysML 4/10) as a diamond, its name and type below it', () => {
    const junction = parse(diagramSvg({ ...scene, cards: [box('hub', 0, { metaclass: 'ConnectionUsage', type: 'Hub' }, { width: 32, height: 32 })], connectors: [] }, { measure }))
    expect(junction.querySelector('[data-sysml-node="ConnectionUsage"] [data-activity-node="DecisionNode"]')).not.toBeNull()
    expect(junction.querySelector('[data-sysml-node="ConnectionUsage"] text')?.textContent).toBe('hub : Hub')
    expect(junction.querySelector('[data-sysml-card="hub"]')).toBeNull()
  })

  it('draws a control node as its sign alone, and a transition with an arrow', () => {
    expect(doc().querySelector('[data-sysml-node="ForkNode"] [data-activity-node="ForkNode"]')).not.toBeNull()
    expect(doc().querySelector('[data-sysml-node="StartNode"] [data-activity-node="InitialNode"]')).not.toBeNull()
    expect(doc().querySelector('[data-sysml-card="split"]')).toBeNull()
    expect([...doc().querySelectorAll('[data-sysml-end]')].map((end) => end.getAttribute('data-sysml-end'))).toEqual(['arrow'])
    expect(texts(doc())).toEqual(expect.arrayContaining(['Transition: trigger [guard] / effect', 'Start: where it starts', 'Fork or join', "Parameter: a pin on its action's border, in left, out right"]))
  })
})

describe('SysML cases (SysML 7/10, J146)', () => {
  const scene: Scene = {
    title: 'Driving',
    cards: [{ x: 0, y: 0, width: 240, height: 160, name: 'Drive', kind: 'box', external: false, icons: [], sysml: { metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' }, objective: 'Get there.' } }],
    connectors: [],
    key: { kinds: [], external: false, relationships: false, sysml: { definitions: true, usages: false, abstract: false, packages: false, ports: false, relationships: [], subjects: true } },
  }
  const doc = () => parse(diagramSvg(scene, { measure }))

  it('draws a case\'s subject as a frame around the case, named as SysML writes it, not as a compartment', () => {
    const frame = doc().querySelector('[data-sysml-subject="vehicle : Vehicle"]')!
    expect(frame).not.toBeNull()
    const [outer, inner] = [...doc().querySelectorAll('[data-sysml-subject] > rect, [data-sysml-card="Drive"] rect')].map((rect) => ['x', 'y', 'width', 'height'].map((at) => Number(rect.getAttribute(at))))
    // The case stands inside its frame, under the frame's name.
    expect(inner![0]).toBeGreaterThan(outer![0]!)
    expect(inner![1]).toBeGreaterThan(outer![1]! + 12)
    expect(inner![0]! + inner![2]!).toBeLessThan(outer![0]! + outer![2]!)
    expect(inner![1]! + inner![3]!).toBeLessThan(outer![1]! + outer![3]!)
    expect(frame.querySelector('text')!.textContent).toBe('vehicle : Vehicle')
    const card = doc().querySelector('[data-sysml-card="Drive"]')!
    expect([...card.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['«use case def»', 'Drive', 'objective', 'Get there.'])
    expect(texts(doc())).toEqual(expect.arrayContaining(['Subject: the frame around its case']))
  })
})

describe('an interaction overview (J116)', () => {
  const node = (more: Partial<Scene['cards'][number]>): Scene => ({
    title: 'Order process',
    cards: [{ x: 40, y: 40, width: 260, height: 120, name: 'Refund inline', kind: 'box', external: false, icons: [], uml: { metaclass: 'Interaction', interaction: 'interaction-1' }, ...more }],
    connectors: [],
    key: { kinds: [], external: false, relationships: false },
  })

  it('draws an inline interaction\'s messages in its frame, a line each under its name, as the canvas does (#42)', () => {
    const doc = parse(diagramSvg(node({ inlineMessages: ['Shop → Customer: refund()', 'Customer → Shop: thanks'] }), { measure }))
    const frame = doc.querySelector('[data-interaction-node="Interaction"]')!
    const said = [...frame.getElementsByTagName('text')].map((t) => t.textContent)
    expect(said).toEqual(['sd', 'Refund inline', 'Shop → Customer: refund()', 'Customer → Shop: thanks'])
    const lines = [...frame.querySelectorAll('[data-inline-message]')]
    expect(lines.map((t) => t.textContent)).toEqual(['Shop → Customer: refund()', 'Customer → Shop: thanks'])
    // Inside the frame, top to bottom, under the name.
    const ys = lines.map((t) => Number(t.getAttribute('y')))
    expect(ys[0]).toBeGreaterThan(40 + 20)
    expect(ys[1]).toBeGreaterThan(ys[0]!)
    for (const t of lines) {
      expect(Number(t.getAttribute('x'))).toBeGreaterThanOrEqual(40)
      expect(Number(t.getAttribute('y'))).toBeLessThan(40 + 120)
    }
  })

  it('cuts what the frame has no room for, as the canvas does: a line too long ends in "…", lines past the bottom are left out', () => {
    const many = Array.from({ length: 20 }, (_, i) => `Shop → Customer: message${i}()`)
    const doc = parse(diagramSvg(node({ inlineMessages: [`Shop → Customer: ${'x'.repeat(80)}`, ...many] }), { measure }))
    const lines = [...doc.querySelectorAll('[data-inline-message]')]
    expect(lines.length).toBeGreaterThan(2)
    expect(lines.length).toBeLessThan(21)
    expect(lines[0]!.textContent!.endsWith('…')).toBe(true)
    expect(measure(lines[0]!.textContent!)).toBeLessThanOrEqual(260)
    for (const t of lines) expect(Number(t.getAttribute('y'))).toBeLessThan(40 + 120)
  })

  it('draws an interaction use without lines, its name in its middle', () => {
    const doc = parse(diagramSvg(node({ uml: { metaclass: 'InteractionUse' }, name: 'Checkout' }), { measure }))
    expect(doc.querySelectorAll('[data-inline-message]')).toHaveLength(0)
    expect(texts(doc)).toContain('Checkout')
  })
})

describe('a picture in the dark theme', () => {
  const scene: Scene = { ...SCENE, connectors: [{ ...SCENE.connectors[0]!, colour: 'blue' }, SCENE.connectors[0]!] }
  const [light, dark] = [undefined, 'dark' as const].map((theme) => diagramSvg(scene, { measure, theme })) as [string, string]

  it('is the same drawing in the colours of that theme', () => {
    const uncoloured = (svg: string) => svg.replace(/#[0-9a-f]{6}\b/g, '#')
    expect(uncoloured(dark)).toBe(uncoloured(light))
    expect(parse(dark).querySelector('svg > rect')?.getAttribute('fill')).toBe(DARK_COLOURS.canvas)
    for (const colour of [COLOURS.canvas, COLOURS.card, COLOURS.foreground, COLOURS['muted-foreground']]) expect(light).toContain(colour)
    for (const colour of [DARK_COLOURS.canvas, DARK_COLOURS.card, DARK_COLOURS.foreground, DARK_COLOURS['muted-foreground']]) expect(dark).toContain(colour)
    expect(dark).not.toContain(COLOURS['muted-foreground'])
  })

  it('has a coloured line and its arrowhead in the colour of that theme', () => {
    const doc = parse(dark)
    expect(doc.querySelector('path[marker-end="url(#arrow-blue)"]')?.getAttribute('stroke')).toBe('#60a5fa')
    expect(doc.querySelector('#arrow-blue polyline')?.getAttribute('stroke')).toBe('#60a5fa')
  })

  it('is light unless asked for', () => {
    expect(diagramSvg(scene, { measure })).toBe(light)
    expect(parse(light).querySelector('svg > rect')?.getAttribute('fill')).toBe(COLOURS.canvas)
  })
})
