/// <reference types="node" />
import { deflateRawSync } from 'node:zlib'
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { drawioReportText, isDrawioText } from '../drawio'
import { readDrawio } from '../drawioRead'
import { validateDiagram } from '../model'
import { ROOT_VIEW_ID, emptyWorkspace, importDiagram, validateWorkspace } from '../workspace'

// A draw.io diagram (J182), read as boxes where and as it is drawn: draw.io's file format is
// mxGraph's model in XML (github.com/jgraph/drawio, "mxfile"; jgraph.github.io/mxgraph). What we
// have a shape for is ours; what we have none for is kept as drawn (J181).

const cells = (...xml: string[]) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${xml.join('')}</root></mxGraphModel>`
const file = (...pages: [string, string][]) => `<mxfile host="app.diagrams.net">${pages.map(([name, page]) => `<diagram id="${name}" name="${name}">${page}</diagram>`).join('')}</mxfile>`
const vertex = (id: string, value: string, style: string, x: number, y: number, width = 120, height = 60, parent = '1') =>
  `<mxCell id="${id}" value="${value}" style="${style}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`
const edge = (id: string, value: string, style: string, source?: string, target?: string, points = '') =>
  `<mxCell id="${id}" value="${value}" style="${style}" edge="1" parent="1"${source ? ` source="${source}"` : ''}${target ? ` target="${target}"` : ''}><mxGeometry relative="1" as="geometry">${points}</mxGeometry></mxCell>`

describe('isDrawioText', () => {
  it('knows a file of draw.io and a model of its, with or without the XML declaration', () => {
    expect(isDrawioText('<mxfile host="x"><diagram/></mxfile>')).toBe(true)
    expect(isDrawioText('<?xml version="1.0" encoding="UTF-8"?>\n<mxfile>')).toBe(true)
    expect(isDrawioText('  <mxGraphModel><root/></mxGraphModel>')).toBe(true)
  })

  it('takes no other text for one', () => {
    expect(isDrawioText('<?xml version="1.0"?><xmi:XMI/>')).toBe(false)
    expect(isDrawioText('{"type":"excalidraw"}')).toBe(false)
    expect(isDrawioText('flowchart TD')).toBe(false)
  })
})

describe('readDrawio', () => {
  const page = cells(
    vertex('lane', 'Backend', 'swimlane;html=1;strokeColor=#82b366;', 40, 40, 520, 220),
    vertex('web', 'Web &lt;b&gt;App&lt;/b&gt;&lt;br&gt;Serves pages', 'rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;', 20, 60, 160, 80, 'lane'),
    vertex('db', 'Orders DB', 'shape=cylinder3;whiteSpace=wrap;', 340, 50, 120, 100, 'lane'),
    edge('reads', 'Reads from', 'dashed=1;strokeColor=#b85450;', 'web', 'db'),
    vertex('ok', 'Paid?', 'rhombus;', 600, 40),
    vertex('round', 'Start', 'ellipse;', 600, 200),
    edge('backwards', '', 'endArrow=none;startArrow=classic;', 'ok', 'round'),
    vertex('notes', 'Notes', 'text;html=1;', 40, 320, 80, 30),
    vertex('who', 'Customer', 'shape=umlActor;verticalLabelPosition=bottom;', 800, 40, 30, 60),
    `<object label="Billing" id="wrapped" owner="me"><mxCell style="rounded=0;" vertex="1" parent="1"><mxGeometry x="800" y="200" width="120" height="60" as="geometry"/></mxCell></object>`,
    edge('labelled', '', '', 'web', 'wrapped'),
    vertex('lbl', 'Bills', 'edgeLabel;html=1;', 0, 0, 0, 0, 'labelled').replace('vertex="1"', 'vertex="1" connectable="0"'),
  )
  const read = readDrawio(file(['Page-1', page]))
  const named = (name: string) => read.diagram.elements.find((element) => element.name === name)!

  it('makes a box of each shape we have, with its outline, its fill and its text without HTML', () => {
    validateDiagram(read.diagram)
    expect(named('Web App')).toMatchObject({ kind: 'box', description: 'Serves pages', fill: 'blue', drawnText: true })
    expect(named('Web App').shape).toBeUndefined()
    expect(named('Orders DB')).toMatchObject({ shape: 'cylinder' })
    expect(named('Paid?')).toMatchObject({ shape: 'diamond' })
    expect(named('Start')).toMatchObject({ shape: 'circle' })
    expect(named('Notes')).toMatchObject({ shape: 'text' })
    expect(named('Customer')).toMatchObject({ kind: 'person' })
    expect(named('Billing').kind).toBe('box')
    for (const element of read.diagram.elements) expect(element.svg).toBeUndefined()
  })

  it('keeps where each lies, a shape in a container from the container\'s corner', () => {
    expect(read.diagram.layout!.boxes[named('Web App').id]).toEqual({ x: 60, y: 100, width: 160, height: 80 })
    expect(read.diagram.layout!.boxes[named('Paid?').id]).toEqual({ x: 600, y: 40, width: 120, height: 60 })
  })

  it('makes a frame of a container, round what it holds, its colour kept', () => {
    expect(read.diagram.frames).toEqual([expect.objectContaining({ name: 'Backend', colour: 'green', members: [named('Web App').id, named('Orders DB').id] })])
  })

  it('makes a connection of each edge between shapes: its label, a label of its own, colour, dashes, way round', () => {
    expect(read.diagram.relationships).toEqual(
      expect.arrayContaining([
        { from: named('Web App').id, to: named('Orders DB').id, label: 'Reads from', colour: 'red', line: 'dashed' },
        { from: named('Start').id, to: named('Paid?').id },
        { from: named('Web App').id, to: named('Billing').id, label: 'Bills' },
      ]),
    )
    expect(read.diagram.relationships).toHaveLength(3)
  })

  it('takes the fills of draw.io\'s own palette as ours, pale as they are', () => {
    const palette: [string, string][] = [
      ['#dae8fc', 'blue'],
      ['#d5e8d4', 'green'],
      ['#ffe6cc', 'orange'],
      ['#fff2cc', 'yellow'],
      ['#f8cecc', 'red'],
      ['#e1d5e7', 'purple'],
      ['#f5f5f5', 'grey'],
    ]
    const painted = readDrawio(cells(...palette.map(([fill], at) => vertex(`p${at}`, fill, `fillColor=${fill.toUpperCase()};`, at * 200, 0))))
    expect(painted.diagram.elements.map((element) => [element.name, element.fill])).toEqual(palette)
  })

  it('comes onto a workspace as one change that keeps it valid', () => {
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, read.diagram, read.diagram.layout!.boxes)
    validateWorkspace(ws)
  })
})

describe('what draw.io draws and we have no shape for (J181)', () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const read = readDrawio(
    file([
      'Page-1',
      cells(
        vertex('fn', 'Resize', 'fillColor=#ED7100;strokeColor=#ffffff;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda;', 100, 100, 78, 78),
        edge('loose', '', 'endArrow=classic;', 'fn', undefined, '<mxPoint x="300" y="260" as="targetPoint"/>'),
        vertex('pic', '', `shape=image;image=data:image/png,${PNG};`, 400, 100, 40, 40),
        vertex('far', '', 'shape=image;image=https://example.com/logo.png;', 500, 100, 40, 40),
        edge('free', 'Later', 'dashed=1;', undefined, undefined, '<mxPoint x="0" y="400" as="sourcePoint"/><mxPoint x="200" y="400" as="targetPoint"/><Array as="points"><mxPoint x="100" y="450"/></Array>'),
      ),
    ]),
  )
  const named = (name: string) => read.diagram.elements.find((element) => element.name === name)!

  it('keeps a shape of a library we have not as drawn: its outline in its colours, its label', () => {
    validateDiagram(read.diagram)
    const resize = named('Resize')
    expect(resize.svg!.parts).toEqual([
      expect.objectContaining({ type: 'path', fill: '#ED7100', stroke: '#ffffff' }),
      expect.objectContaining({ type: 'text', text: 'Resize' }),
    ])
    expect(read.diagram.layout!.boxes[resize.id]).toMatchObject({ x: 100, y: 100, width: 78, height: 78 })
  })

  it('keeps an image it holds as drawn, as a data address of its own; one it only links to is an outline, never asked for', () => {
    expect(named('Image').svg!.parts).toEqual([expect.objectContaining({ type: 'image', href: `data:image/png;base64,${PNG}` })])
    const far = read.diagram.elements.filter((element) => element.name === 'Image')[1]!
    expect(JSON.stringify(far.svg)).not.toContain('example.com')
    expect(far.svg!.parts.map((part) => part.type)).toEqual(['path'])
  })

  it('keeps an edge that joins no two shapes as drawn, through its points, with its head and label', () => {
    const loose = named('Arrow')
    expect(loose.svg!.parts.map((part) => part.type)).toEqual(['path', 'path'])
    const later = named('Later')
    expect(later.svg!.parts).toEqual([expect.objectContaining({ type: 'path', dash: 'dashed', d: expect.stringMatching(/^M\S+ \S+ L\S+ \S+ L\S+ \S+$/) }), expect.objectContaining({ type: 'path' }), expect.objectContaining({ type: 'text', text: 'Later' })])
    expect(read.diagram.relationships).toEqual([])
    expect(drawioReportText(read)).toBe('5 boxes came in, each where the diagram has it. 5 boxes are kept as drawn, marked red until they are converted to Drillgram shapes. Left out: 1 picture given by address.')
  })
})

describe('a file of draw.io', () => {
  const page = cells(vertex('a', 'Alone', 'rounded=0;', 0, 0))

  it('reads its pages packed as draw.io packs them, and the first page alone, the others named as left out', () => {
    const packed = deflateRawSync(Buffer.from(encodeURIComponent(page))).toString('base64')
    const read = readDrawio(`<mxfile compressed="true"><diagram name="First">${packed}</diagram><diagram name="Second">${packed}</diagram><diagram name="Third">${packed}</diagram></mxfile>`)
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['Alone'])
    expect(read.left).toEqual({ pages: ['Second', 'Third'] })
    expect(drawioReportText(read)).toBe('1 box came in, each where the diagram has it. Left out: 2 other pages ("Second" and "Third").')
  })

  it('reads a model given alone, as draw.io copies it', () => {
    expect(readDrawio(page).diagram.elements.map((element) => element.name)).toEqual(['Alone'])
  })

  it('says in words what is no draw.io diagram, or has nothing to take', () => {
    expect(() => readDrawio('not xml at all')).toThrow(/no draw.io diagram/)
    expect(() => readDrawio('<mxfile><nothing/></mxfile>')).toThrow(/no draw.io diagram/)
    expect(() => readDrawio('<mxfile><diagram name="x">@@not packed@@</diagram></mxfile>')).toThrow(/cannot be unpacked/)
    expect(() => readDrawio(file(['Empty', cells()]))).toThrow(/nothing Drillgram takes/)
  })

  it('gives a valid diagram for any cells', () => {
    const styles = ['', 'rounded=1;', 'ellipse;', 'rhombus;', 'text;', 'swimlane;', 'group;', 'shape=cylinder3;', 'shape=mxgraph.aws4.lambda;', 'shape=image;image=data:image/png,AAAA;', 'fillColor=nonsense;', 'strokeColor=url(x);', 'container=1;', 'swimlane;childLayout=stackLayout;', 'shape=table;childLayout=tableLayout;', 'shape=tableRow;', 'line;', 'shape=image;image=img/lib/x.png;', 'dashed=1;dashPattern=1 4;endArrow=none;', 'html=1;rotation=30;fontColor=#ff0000;']
    const cell = fc.record({
      id: fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'),
      kind: fc.constantFrom('vertex', 'edge'),
      value: fc.string({ maxLength: 8 }).map((value) => value.replace(/[<>&"]/g, '')),
      style: fc.constantFrom(...styles),
      parent: fc.constantFrom('1', 'a', 'b', 'f'),
      source: fc.option(fc.constantFrom('a', 'b', 'c', 'z')),
      target: fc.option(fc.constantFrom('a', 'b', 'c', 'z')),
      x: fc.integer({ min: -500, max: 500 }),
      y: fc.integer({ min: -500, max: 500 }),
      width: fc.integer({ min: 0, max: 400 }),
      height: fc.integer({ min: 0, max: 400 }),
    })
    fc.assert(
      fc.property(fc.array(cell, { maxLength: 10 }), (list) => {
        const xml = cells(
          ...list.map((c) =>
            c.kind === 'vertex'
              ? vertex(c.id, c.value, c.style, c.x, c.y, c.width, c.height, c.parent)
              : edge(c.id, c.value, c.style, c.source ?? undefined, c.target ?? undefined, `<mxPoint x="${c.x}" y="${c.y}" as="sourcePoint"/><mxPoint x="${c.y}" y="${c.x}" as="targetPoint"/>`),
          ),
        )
        let read
        try {
          read = readDrawio(xml)
        } catch (error) {
          expect(String(error)).toMatch(/nothing Drillgram takes/)
          return
        }
        validateDiagram(read.diagram)
        validateWorkspace(importDiagram(emptyWorkspace(), ROOT_VIEW_ID, read.diagram, read.diagram.layout!.boxes))
      }),
      { numRuns: 200 },
    )
  })
})

describe('containers of draw.io', () => {
  it('reads a container that holds nothing as a box of its shape, and its edges as connections', () => {
    const read = readDrawio(
      cells(
        vertex('hq', 'Main office', 'rounded=1;whiteSpace=wrap;html=1;container=1;fillColor=#d5e8d4;', 0, 0),
        vertex('shop', 'Corner shop', 'ellipse;container=1;', 0, 140),
        vertex('life', 'Teller', 'shape=umlLifeline;perimeter=lifelinePerimeter;container=1;', 300, 0, 100, 300),
        edge('reports', 'Reports to', 'endArrow=classic;', 'shop', 'hq'),
        edge('asks', '', 'endArrow=classic;', 'shop', 'life'),
      ),
    )
    validateDiagram(read.diagram)
    const named = (name: string) => read.diagram.elements.find((element) => element.name === name)!
    expect(named('Main office')).toMatchObject({ kind: 'box', fill: 'green' })
    expect(named('Corner shop')).toMatchObject({ shape: 'circle' })
    expect(named('Teller').svg).toBeDefined()
    expect(read.diagram.layout!.boxes[named('Teller').id]).toMatchObject({ x: 300, y: 0, width: 100, height: 300 })
    expect(read.diagram.relationships).toEqual([
      { from: named('Corner shop').id, to: named('Main office').id, label: 'Reports to' },
      { from: named('Corner shop').id, to: named('Teller').id },
    ])
    expect(read.diagram.frames).toBeUndefined()
    expect(read.left).toEqual({})
  })

  it('reads a lane that holds nothing as a box, so that a page of lanes alone comes in', () => {
    const read = readDrawio(cells(vertex('plan', 'Planned', 'swimlane;', 0, 0, 200, 400), vertex('done', 'Finished', 'swimlane;', 200, 0, 200, 400)))
    expect(read.diagram.elements.map((element) => [element.name, element.kind])).toEqual([
      ['Planned', 'box'],
      ['Finished', 'box'],
    ])
    expect(read.diagram.layout!.boxes[read.diagram.elements[1]!.id]).toEqual({ x: 200, y: 0, width: 200, height: 400 })
  })

  it('makes a frame of a container that holds shapes only where they lie, the smallest round each', () => {
    const read = readDrawio(
      cells(
        vertex('region', 'West region', 'container=1;rounded=0;fillColor=none;', 0, 0, 600, 400),
        vertex('zone', 'Zone a', 'swimlane;', 20, 40, 300, 300),
        vertex('queue', 'Jobs', 'rounded=0;', 40, 100),
        vertex('cache', 'Cache', 'rounded=0;', 400, 100),
        vertex('away', 'Elsewhere', 'rounded=0;', 800, 100),
        edge('feeds', '', '', 'queue', 'cache'),
      ),
    )
    validateDiagram(read.diagram)
    const id = (name: string) => read.diagram.elements.find((element) => element.name === name)!.id
    const frame = (name: string) => read.diagram.frames!.find((one) => one.name === name)!
    expect(frame('West region').members).toEqual([id('Cache')])
    expect(frame('Zone a')).toMatchObject({ parent: frame('West region').id, members: [id('Jobs')] })
    expect(read.diagram.frames).toHaveLength(2)
    expect(read.diagram.relationships).toEqual([{ from: id('Jobs'), to: id('Cache') }])
    expect(read.left).toEqual({})
  })

  it('counts an edge to a container that holds shapes, kept as drawn: a frame takes no connection', () => {
    const read = readDrawio(
      cells(
        vertex('lane', 'Backend', 'swimlane;', 0, 0, 400, 300),
        vertex('api', 'Api', 'rounded=0;', 20, 60, 120, 60, 'lane'),
        vertex('user', 'Visitor', 'rounded=0;', 600, 100),
        edge('uses', '', '', 'user', 'lane'),
      ),
    )
    expect(read.diagram.relationships).toEqual([])
    expect(read.diagram.elements.find((element) => element.name === 'Arrow')?.svg).toBeDefined()
    expect(read.left).toEqual({ toFrame: 1 })
    expect(drawioReportText(read)).toContain('Left out: 1 edge to a container (kept as drawn: a frame takes no connection).')
  })
})

describe('classes and tables of draw.io, drawn as a stack of rows', () => {
  const row = (id: string, value: string, parent: string, y: number) => vertex(id, value, 'text;strokeColor=none;fillColor=none;align=left;html=1;', 0, y, 160, 26, parent)
  const STACK = 'swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize=26;html=1;'
  const read = readDrawio(
    cells(
      vertex('wallet', 'Wallet', `${STACK}fillColor=#dae8fc;`, 0, 0, 160, 104),
      row('w1', '+ owner: String', 'wallet', 26),
      row('w2', '- coins: int&lt;br&gt;# open: boolean', 'wallet', 52),
      vertex('w3', '', 'line;strokeWidth=1;fillColor=none;', 0, 78, 160, 8, 'wallet'),
      row('w4', '+ pay(amount: int): boolean', 'wallet', 86),
      vertex('payer', '«interface»&lt;br&gt;Payer', STACK, 300, 0, 160, 52),
      row('p1', '+ pay(amount: int): boolean', 'payer', 26),
      vertex('chores', 'Chores', `${STACK}fontStyle=0;`, 600, 0, 160, 78),
      row('c1', 'Water the plants', 'chores', 26),
      row('c2', 'Feed the cat', 'chores', 52),
      vertex('buyer', 'Buyer', 'shape=table;startSize=30;container=1;collapsible=1;childLayout=tableLayout;fontStyle=1;', 0, 300, 180, 120),
      vertex('r1', '', 'shape=tableRow;horizontal=0;startSize=0;fillColor=none;collapsible=0;', 0, 30, 180, 30, 'buyer'),
      vertex('r1k', 'PK', 'shape=partialRectangle;connectable=0;fillColor=none;', 0, 0, 30, 30, 'r1'),
      vertex('r1n', 'buyer_id', 'shape=partialRectangle;connectable=0;fillColor=none;', 30, 0, 90, 30, 'r1'),
      vertex('r1t', 'uuid', 'shape=partialRectangle;connectable=0;fillColor=none;', 120, 0, 60, 30, 'r1'),
      vertex('r2', '', 'shape=tableRow;horizontal=0;startSize=0;fillColor=none;collapsible=0;', 0, 60, 180, 30, 'buyer'),
      vertex('r2k', '', 'shape=partialRectangle;connectable=0;fillColor=none;', 0, 0, 30, 30, 'r2'),
      vertex('r2n', 'email', 'shape=partialRectangle;connectable=0;fillColor=none;', 30, 0, 90, 30, 'r2'),
      vertex('r2t', 'varchar(80)', 'shape=partialRectangle;connectable=0;fillColor=none;', 120, 0, 60, 30, 'r2'),
      vertex('r3', '', 'shape=tableRow;horizontal=0;startSize=0;fillColor=none;collapsible=0;', 0, 90, 180, 30, 'buyer'),
      vertex('r3k', 'FK', 'shape=partialRectangle;connectable=0;fillColor=none;', 0, 0, 30, 30, 'r3'),
      vertex('r3n', 'wallet_id', 'shape=partialRectangle;connectable=0;fillColor=none;', 30, 0, 90, 30, 'r3'),
      edge('realises', '', 'endArrow=block;dashed=1;endFill=0;', 'wallet', 'payer'),
      edge('keyed', '', 'endArrow=ERmandOne;', 'r3', 'w1'),
    ),
  )
  const named = (name: string) => read.diagram.elements.find((element) => element.name === name)!

  it('reads a UML class as one box, its rows its attributes and operations', () => {
    validateDiagram(read.diagram)
    expect(named('Wallet')).toMatchObject({
      kind: 'box',
      fill: 'blue',
      uml: {
        metaclass: 'Class',
        attributes: [
          { name: 'owner', type: 'String', visibility: 'public' },
          { name: 'coins', type: 'int', visibility: 'private' },
          { name: 'open', type: 'boolean', visibility: 'protected' },
        ],
        operations: [{ name: 'pay', parameters: [{ name: 'amount', type: 'int' }], returnType: 'boolean', visibility: 'public' }],
      },
    })
    expect(named('Payer').uml).toMatchObject({ metaclass: 'Interface', operations: [{ name: 'pay' }] })
    expect(read.diagram.layout!.boxes[named('Wallet').id]).toEqual({ x: 0, y: 0, width: 160, height: 104 })
  })

  it('reads a table of an ER diagram as a table with its columns and keys', () => {
    expect(named('Buyer')).toMatchObject({
      kind: 'box',
      shape: 'table',
      columns: [
        { name: 'buyer_id', type: 'uuid', key: 'primary' },
        { name: 'email', type: 'varchar(80)' },
        { name: 'wallet_id', key: 'foreign' },
      ],
    })
  })

  it('reads a stack of rows that are no members as a box, the rows its description', () => {
    expect(named('Chores')).toMatchObject({ kind: 'box', description: 'Water the plants\nFeed the cat' })
    expect(named('Chores').uml).toBeUndefined()
  })

  it('reads its edges as connections, one that ends on a row ending on its box; no rows and no frames come in', () => {
    expect(read.diagram.relationships).toEqual([
      { from: named('Wallet').id, to: named('Payer').id, line: 'dashed' },
      { from: named('Buyer').id, to: named('Wallet').id },
    ])
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['Wallet', 'Payer', 'Chores', 'Buyer'])
    expect(read.diagram.frames).toBeUndefined()
    expect(read.left).toEqual({})
  })

  it('makes a page of classes alone a class diagram', () => {
    expect(read.diagram.notation).toBeUndefined()
    const classes = readDrawio(cells(vertex('k', 'Pen', STACK, 0, 0, 160, 52), row('k1', '+ ink: int', 'k', 26)))
    expect(classes.diagram.notation).toBe('umlClass')
  })
})

describe('pictures of draw.io given by address', () => {
  it('fetches none and counts each, keeping its shape and label', () => {
    const read = readDrawio(
      cells(
        vertex('tower', 'Mail host', 'shape=image;verticalLabelPosition=bottom;image=img/lib/clip_art/computers/Tower_128x128.png;', 0, 0, 80, 80),
        vertex('site', 'Web', 'shape=image;image=https://example.org/web.png;', 200, 0, 80, 80),
        vertex('badge', 'Team', 'label;image=img/clipart/Gear_128x128.png;', 400, 0, 140, 60),
        vertex('plain', 'Plain', 'rounded=0;', 600, 0),
      ),
    )
    expect(JSON.stringify(read.diagram)).not.toMatch(/img\/lib|example\.org|Gear_/)
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['Mail host', 'Web', 'Team', 'Plain'])
    expect(read.left).toEqual({ linked: 3 })
    expect(drawioReportText(read)).toContain('Left out: 3 pictures given by address.')
  })
})

describe('labels of draw.io', () => {
  const nameAndText = (read: ReturnType<typeof readDrawio>) => read.diagram.elements.map((element) => [element.name, element.description])

  it('reads an HTML label as plain text: each break and block a new line, every named character of HTML decoded', () => {
    const read = readDrawio(
      cells(
        vertex('t', 'Order 9&lt;br style=&quot;font-size: 14px;&quot;&gt;&lt;i&gt;pending&lt;/i&gt;', 'rounded=0;html=1;', 0, 0),
        vertex('u', '&amp;laquo;interface&amp;raquo;&lt;br/&gt;Gr&amp;ouml;&amp;szlig;e &amp;ndash; Ma&amp;szlig;', 'rounded=0;html=1;', 200, 0),
        vertex('v', '&lt;div&gt;Wait&amp;hellip;&lt;/div&gt;&lt;p&gt;then &amp;mdash; go&lt;/p&gt;&lt;ul&gt;&lt;li&gt;&amp;euro; 5 &amp;times; 2&lt;/li&gt;&lt;li&gt;&amp;Omega; &amp;rarr; &amp;bogus;&lt;/li&gt;&lt;/ul&gt;', 'rounded=0;html=1;', 400, 0),
        vertex('w', 'Plain &amp;ndash; as written', 'rounded=0;', 600, 0),
      ),
    )
    expect(nameAndText(read)).toEqual([
      ['Order 9', 'pending'],
      ['«interface»', 'Größe – Maß'],
      // A description is Markdown that shows the text as written: an unknown name stays, escaped.
      ['Wait…', 'then — go\n€ 5 × 2\nΩ → \\&bogus;'],
      ['Plain &ndash; as written', undefined],
    ])
  })

  it('keeps the label of a group, as a text where draw.io writes it', () => {
    const read = readDrawio(
      cells(
        vertex('cool', 'Cooling unit', 'group;verticalLabelPosition=bottom;', 100, 50, 100, 60).replace('vertex="1"', 'vertex="1" connectable="0"'),
        vertex('fan', '', 'ellipse;', 0, 0, 40, 40, 'cool'),
        vertex('coil', '', 'rounded=0;', 50, 0, 40, 40, 'cool'),
      ),
    )
    validateDiagram(read.diagram)
    const label = read.diagram.elements.find((element) => element.name === 'Cooling unit')!
    expect(label).toMatchObject({ kind: 'box', shape: 'text' })
    expect(read.diagram.layout!.boxes[label.id]).toMatchObject({ x: 100, y: 110, width: 100 })
    expect(read.diagram.elements).toHaveLength(3)
  })

  it('fills in placeholders from the shape\'s own data, then its parents\', then the file\'s, as draw.io does', () => {
    const read = readDrawio(
      cells(
        '<object id="g" label="" floor="3" room="unused"><mxCell style="group;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="300" height="100" as="geometry"/></mxCell></object>',
        '<object id="o" label="Desk %room% on %floor% of %site% %nowhere%" placeholders="1" room="B12"><mxCell style="rounded=0;" vertex="1" parent="g"><mxGeometry x="0" y="0" width="120" height="60" as="geometry"/></mxCell></object>',
        '<object id="q" label="Desk %room%" room="C1"><mxCell style="rounded=0;" vertex="1" parent="1"><mxGeometry x="400" y="0" width="120" height="60" as="geometry"/></mxCell></object>',
      ).replace('<mxCell id="0"/>', '<object id="0" label="" site="North yard"><mxCell/></object>'),
    )
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['Desk B12 on 3 of North yard %nowhere%', 'Desk %room%'])
  })
})

describe('lines, pages and looks of draw.io', () => {
  const two = (...more: string[]) => cells(vertex('a', 'Left', 'rounded=0;', 0, 0), vertex('b', 'Right', 'rounded=0;', 300, 0), ...more)

  // draw.io draws a dash pattern in line widths, unless the style fixes it (`fixDash=1`) in pixels.
  it('reads a dash no longer than about one and a half line widths as dotted, as for Miro', () => {
    const read = readDrawio(
      two(
        edge('dots', '', 'dashed=1;dashPattern=1 4;', 'a', 'b'),
        edge('wide', '', 'dashed=1;dashPattern=4 4;strokeWidth=3;fixDash=1;', 'b', 'a'),
        edge('dashes', '', 'dashed=1;dashPattern=8 8;', 'a', 'b'),
        edge('plain', '', 'dashed=1;strokeWidth=3;', 'b', 'a'),
        edge('fixed', '', 'dashed=1;dashPattern=4 4;fixDash=1;', 'a', 'b'),
        edge('loose', '', 'dashed=1;dashPattern=1 3;', undefined, undefined, '<mxPoint x="0" y="200" as="sourcePoint"/><mxPoint x="200" y="200" as="targetPoint"/>'),
      ),
    )
    expect(read.diagram.relationships.map((relationship) => relationship.line)).toEqual(['dotted', 'dotted', 'dashed', 'dashed', 'dashed'])
    expect(read.diagram.elements.find((element) => element.name === 'Arrow')!.svg!.parts[0]).toMatchObject({ dash: 'dotted' })
  })

  it('counts an edge with no arrowhead, drawn with one', () => {
    const read = readDrawio(two(edge('bare', '', 'endArrow=none;', 'a', 'b'), edge('both', '', 'endArrow=none;startArrow=none;', 'b', 'a'), edge('back', '', 'endArrow=none;startArrow=block;', 'a', 'b')))
    expect(read.diagram.relationships).toHaveLength(3)
    expect(read.left).toEqual({ open: 2 })
    expect(drawioReportText(read)).toContain('Left out: 2 lines without an arrowhead, drawn with one.')
  })

  it('reads the first page that has something, naming the others', () => {
    const read = readDrawio(file(['Cover', cells()], ['Network', two()], ['Notes', two()]))
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['Left', 'Right'])
    expect(read.left).toEqual({ pages: ['Cover', 'Notes'] })
    expect(() => readDrawio(file(['Cover', cells()], ['Back', cells()]))).toThrow(/nothing Drillgram takes/)
  })

  it('counts the looks of a box it has no place for: outline colour, dashed outline, text colour, rotation, gradient', () => {
    const read = readDrawio(
      cells(
        vertex('alarm', 'Alarm', 'rounded=0;strokeColor=#FF0000;dashed=1;fontColor=#0000FF;rotation=45;gradientColor=#ffffff;', 0, 0),
        vertex('calm', 'Calm', 'rounded=0;strokeColor=#000000;fontColor=default;rotation=0;gradientColor=none;', 200, 0),
        vertex('tag', 'Tag', 'text;strokeColor=none;fontColor=#6c8ebf;', 400, 0),
        vertex('zone', 'Zone', 'swimlane;dashed=1;', 0, 200, 300, 200),
        vertex('inner', 'Inner', 'rounded=0;', 20, 40, 120, 60, 'zone'),
      ),
    )
    expect(read.left).toEqual({ outline: 1, dashedOutline: 2, textColour: 2, rotated: 1, gradient: 1 })
    expect(drawioReportText(read)).toContain('Left out: 1 outline colour, 2 dashed outlines, 2 text colours, 1 rotated shape and 1 gradient.')
  })
})

describe('a picture of draw.io that holds its diagram (.drawio.svg)', () => {
  const escaped = (xml: string) => xml.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const inner = file(['Sketch', cells(vertex('a', 'Kiosk', 'rounded=0;', 0, 0))], ['Later', cells(vertex('b', 'Till', 'rounded=0;', 0, 0))])
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg xmlns="http://www.w3.org/2000/svg" width="121px" height="61px" content="${escaped(inner)}"><defs/><g><rect x="0" y="0" width="120" height="60"/></g></svg>`

  it('is known for one by the diagram it holds; a picture without one is not', () => {
    expect(isDrawioText(svg)).toBe(true)
    expect(isDrawioText('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect/></svg>')).toBe(false)
  })

  it('reads the diagram it holds as a file of draw.io', () => {
    const read = readDrawio(svg)
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['Kiosk'])
    expect(read.left).toEqual({ pages: ['Later'] })
    expect(() => readDrawio('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>')).toThrow(/no draw.io diagram/)
  })
})
