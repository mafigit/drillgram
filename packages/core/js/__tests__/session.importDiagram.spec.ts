// The session in the core against the reference (#119, sessionWorld.ts): `import_diagram`, a
// diagram as text or another tool's file brought onto a view.
import { describe, expect, it } from 'vitest'
import { CARD, ROOT_VIEW_ID, diagramOfView, emptyWorkspace, xmiFormat } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { madeText, recordedTexts } from './mermaidTexts'
import type { Kind } from './mermaidTexts'
import { madeD2 } from './d2Texts'
import { madeCompose } from './composeTexts'
import { PUML_KINDS, madePlantUml, recordedPlantUml } from './plantumlTexts'
import { recordedDrawings } from './drawingTexts'
import { madeExcalidraw } from './excalidrawTexts'
import { madeDrawio } from './drawioTexts'
import { laidOut as laidOutXmi, madeXmi, recordedXmi } from './xmiTexts'
import { picker, seeded } from './byName'
import { chainOf } from './corpus'
import { core, arranged, fitted, fitsAsTheWebApp, AT, chains, oneChain, pick, someOf, placeOf, runFamilies, inBoth, shop, ids, coreUnported, answerOf } from './sessionWorld'
import type { Said, Chain, Call, FamilyOf, Prepare } from './sessionWorld'
import { around, STORY_STARTS } from './sessionFamilies'

describe('import_diagram: a diagram as text or another tool\'s file brought onto a view (#119)', () => {
  // What each text reads as is held to the reference in the imports*.spec.ts; here, what becomes of
  // it: where its cards go, what the engine is asked, the view that opens, the change and its words.
  const imported = (format: string, text: string) => ({ name: 'import_diagram', args: { format, text } })
  const BOXES_PER_IMPORT = 14
  /** One of the texts the tests of the model and the web app read and the journeys open, those short enough. */
  const short = (texts: readonly string[]) => picker(texts.filter((text) => text.length < 6000))
  let readBefore: ReturnType<typeof readThere> | undefined
  const readThere = () => ({
    texts: picker(recordedTexts().filter(([, text]) => text.length < 6000)),
    plantuml: short(recordedPlantUml()),
    excalidraw: short(recordedDrawings('excalidraw')),
    drawio: short(recordedDrawings('drawio')),
    xmi: short(recordedXmi()),
  })
  const known = () => (readBefore ??= readThere())
  /** What our own export writes of a view, every other one with where its boxes stand; none of one it refuses in words. */
  const written = (random: () => number, ws: Workspace): string | undefined => {
    try {
      const diagram = diagramOfView(ws, pick(random, ws.views).id)
      return xmiFormat.serialize(random() < 0.5 ? laidOutXmi(diagram) : diagram)
    } catch {
      return undefined
    }
  }
  type Texts = (random: () => number, ws: Workspace) => [format: string, text: string]
  /** Boxes in boxes with ports on them, some with a place in the file and some without, near each other and far. */
  const packed: Texts = (random) => {
    const shapes: string[] = []
    const ends: string[] = []
    let made = 0
    const placed = (id: string, large: number) => {
      const size = random() < 0.7 ? `width="${Math.floor(random() * large) + 10}" height="${Math.floor(random() * large) + 10}"` : ''
      if (random() < 0.8) shapes.push(at(id, Math.floor(random() * 900) - 100, Math.floor(random() * 700) - 100, size))
    }
    const boxesIn = (depth: number): string =>
      Array.from({ length: 1 + Math.floor(random() * 4) }, () => {
        const id = `${pick(random, ['Shop', 'Bank', 'Order'])}${made++}`
        ends.push(id)
        placed(id, depth === 0 ? 500 : 200)
        if (depth < 2 && random() < 0.5) return uml('Package', id, boxesIn(depth + 1))
        if (random() < 0.4) return uml('Class', id, random() < 0.3 ? wide : '')
        const ports = Array.from({ length: Math.floor(random() * 4) }, () => `port${made++}`)
        for (const port of ports) placed(port, 12)
        ends.push(...ports)
        return uml('Component', id, ports.map((port) => `<ownedAttribute xmi:type="uml:Port" xmi:id="${port}" name="${port}"/>`).join(''))
      }).join('')
    const model = boxesIn(0)
    const lines = Array.from({ length: Math.floor(random() * 5) }, (_, line) => `<packagedElement xmi:type="uml:Dependency" xmi:id="line${line}" client="${pick(random, ends)}" supplier="${pick(random, ends)}"/>`)
    return ['xmi', (xmi(model + lines.join(''), random() < 0.8 ? umldi(shapes.join('')) : '').args as { text: string }).text]
  }
  const mermaid = (kinds: readonly Kind[]): Texts => (random) => ['mermaid', madeText(random, pick(random, kinds), random() < 0.2)]
  const TEXTS: Record<string, Texts> = {
    mermaid: mermaid(['c4', 'flowchart', 'class', 'state']),
    interactions: (random) => {
      const roll = random()
      if (roll < 0.5) return mermaid(['sequence', 'communication'])(random, emptyWorkspace())
      if (roll < 0.7) return ['plantuml', madePlantUml(random, pick(random, ['sequence', 'timing']), random() < 0.2)]
      return ['d2', madeD2(random, 'sequence')]
    },
    d2: (random) => ['d2', madeD2(random, pick(random, ['people', 'own', 'wild']))],
    compose: (random) => ['compose', madeCompose(random, random() < 0.9 ? 'people' : 'formed')],
    plantuml: (random) => ['plantuml', random() < 0.3 ? known().plantuml(random) : madePlantUml(random, pick(random, PUML_KINDS), random() < 0.2)],
    excalidraw: (random) => ['excalidraw', random() < 0.3 ? known().excalidraw(random) : madeExcalidraw(random, random() < 0.2)],
    drawio: (random) => ['drawio', random() < 0.3 ? known().drawio(random) : madeDrawio(random, random() < 0.2)],
    xmi: (random, ws) => {
      if (random() < 0.3) return packed(random, ws)
      const own = random() < 0.4 ? written(random, ws) : undefined
      return ['xmi', own ?? (random() < 0.5 ? known().xmi(random) : madeXmi(random, random() < 0.2))]
    },
    recorded: (random) => known().texts(random),
  }
  const FORMATS = ['mermaid', 'd2', 'compose', 'xmi', 'excalidraw', 'drawio', 'plantuml']
  /** Texts too large for the engine to lay out while many are compared: it takes seconds for some thirty cards. */
  const fits = ([format, text]: readonly [string, string], seldom: boolean) => {
    const read = format === 'xmi' ? core.imports.xmi(text, false) : core.imports.read(format, text)
    if ('unported' in read) return seldom
    if (!('read' in read)) return true
    const { elements, layout, interaction } = read.read.diagram as { elements: { inside?: string }[]; layout?: unknown; interaction?: unknown }
    const placed = layout !== undefined || interaction !== undefined || ('places' in read.read && Object.keys(read.read.places).length > 0)
    return placed ? elements.length < 60 : elements.filter((one) => one.inside === undefined).length <= BOXES_PER_IMPORT
  }
  const bring = (random: () => number, texts: Texts, ws: Workspace): Call => {
    let made = texts(random, ws)
    while (!fits(made, random() < 0.05)) made = texts(random, ws)
    const [format, text] = made
    // Now and then named as another format than it is.
    return imported(random() < 0.06 ? pick(random, FORMATS) : format, text)
  }
  const imports = (texts: Texts): FamilyOf => (random, ws, open) => {
    const { box, boxes, all, cards } = around(random, ws, open)
    const roll = random()
    if (roll < 0.52) return bring(random, texts, ws)
    if (roll < 0.66) return { name: 'open_view', args: random() < 0.6 && all.length > 0 ? { inside_box_id: box() } : { view_id: pick(random, ws.views).id } }
    if (roll < 0.74) return { name: 'add_box', args: { name: 'Beside', kind: pick(random, ['box', 'softwareSystem', 'container', 'person']), at: placeOf(random) } }
    if (roll < 0.78) return { name: 'delete_boxes', args: { box_ids: boxes() } }
    if (roll < 0.82) return { name: 'move_boxes', args: { moves: (cards.length > 0 ? someOf(random, cards) : ['nobody']).map((id) => ({ box_id: id, ...placeOf(random) })) } }
    if (roll < 0.91) return { name: 'read_diagram', args: {} }
    return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
  }

  /** Arguments the schema refuses, mixed with ones it takes. */
  const importArguments: FamilyOf = (random) => {
    const texts = [undefined, null, '', ' ', 5, [], {}, 'flowchart LR\n A --> B', 'graph', '```mermaid\n```', '```', 'a -> b', '@startuml\n@enduml', '<xml/>', '{}', 'part a;', '😀', 'x'.repeat(2_000_001), 'services:\n  web:\n']
    const args: Record<string, unknown> = {}
    if (random() < 0.9) args['format'] = random() < 0.8 ? pick(random, FORMATS) : pick(random, [undefined, null, '', 'Mermaid', 'sysml', 5, ['d2']])
    if (random() < 0.9) args['text'] = pick(random, texts)
    if (random() < 0.1) args['extra'] = true
    return { name: 'import_diagram', args: random() < 0.03 ? undefined : args }
  }

  const FAMILY = {
    mermaid: imports(TEXTS['mermaid']!), interactions: imports(TEXTS['interactions']!), d2: imports(TEXTS['d2']!), compose: imports(TEXTS['compose']!), plantuml: imports(TEXTS['plantuml']!),
    excalidraw: imports(TEXTS['excalidraw']!), drawio: imports(TEXTS['drawio']!), xmi: imports(TEXTS['xmi']!), recorded: imports(TEXTS['recorded']!), importArguments,
  } satisfies Record<string, FamilyOf>
  type Brought = keyof typeof FAMILY
  /**
   * Below what was measured on 2026-12-23: 1450 to 1700 calls a family of 1700, a sequence ending where
   * the core leaves a text. Of what the 4385 imports did, about half. Never lowered.
   */
  const IMPORT_FLOORS: Record<Brought, number> = { mermaid: 1600, interactions: 1600, d2: 1600, compose: 1600, plantuml: 1600, excalidraw: 1300, drawio: 1300, xmi: 1350, recorded: 1600, importArguments: 1350 }
  /** The fewest cards asked of at a file's size, held to Chromium, and of those whose text shows whole there (2026-12-22). */
  const FITTED_FLOORS = { asked: 3_000, whole: 1_400 }
  const DID_FLOORS: Record<string, number> = {
    imports: 2200, arranged: 1000, 'an interaction into the open view': 100, 'an interaction on a view of its own': 280, 'without a report': 110, 'as drawn': 530,
    'sizes kept': 650, 'places on views inside boxes': 70, 'notes on cards': 100, 'loose notes': 110, ports: 120,
  }
  /** Why the core leaves a call: the text's reader, or the room of a card whose text it does not lay out. */
  const LEFT: RegExp[] = [
    /^the room of /, /half (?:a|of a) character/, /^YAML with /, /^YAML too deep in one another$/, /^a key of YAML /, /JavaScript (?:refuses|throws) in its own words$/,
  ]

  it('runs seeded sequences that import diagrams of every format, among other changes, as the reference does', async () => {
    const from = fitted.length
    const did: Record<string, number> = { arranged: -arranged.asked, refused: -arranged.refused }
    const count = (what: string) => (did[what] = (did[what] ?? 0) + 1)
    const corpus = chains()
    // Half onto an empty workspace, half onto the corpus's; interactions onto the drawings of others too.
    const told = corpus.filter(({ base }) => base.views.some((view) => view.interaction !== undefined))
    const onto = (from: readonly Chain[], empty: number) => {
      const [nothing, chain] = [chainOf('nothing', emptyWorkspace()), oneChain(from)]
      return (random: () => number) => (random() < empty ? nothing : chain(random))
    }
    const ontoAny = onto(corpus, 1 / 2)
    const bases = { ...Object.fromEntries(Object.keys(FAMILY).map((family) => [family, ontoAny])), interactions: onto(told, 1 / 4) }
    const stories: Prepare = (random, ws) => pick(random, [STORY_STARTS.interactions!, STORY_STARTS.timing!])(random, ws)
    const { compared, answered, unported, report } = await runFamilies(FAMILY, 1141, 1700, { interactions: stories }, {
      bases,
      saw: (name, answer, before, reference) => {
        if (name !== 'import_diagram') return
        count('imports')
        if (answer['report'] === undefined) count('without a report')
        const { log, view } = reference.state()
        const event = (log[log.length - 1] as { event: unknown }).event as { type: string; diagram: { elements: { inside?: string; attachedTo?: string; shape?: string }[]; interaction?: unknown }; places?: Record<string, { width?: number }>; inside?: object; asDrawn?: boolean }
        if (event.diagram.interaction !== undefined) return void count(view === before ? 'an interaction into the open view' : 'an interaction on a view of its own')
        if (event.asDrawn) count('as drawn')
        if (event.inside) count('places on views inside boxes')
        if (Object.values(event.places ?? {}).some((place) => place.width !== undefined)) count('sizes kept')
        const notes = event.diagram.elements.filter((one) => one.shape === 'stickyNote')
        if (notes.some((one) => one.attachedTo !== undefined)) count('notes on cards')
        if (notes.some((one) => one.attachedTo === undefined)) count('loose notes')
        if (event.diagram.elements.some((one) => one.attachedTo !== undefined && one.shape !== 'stickyNote')) count('ports')
      },
    })
    did['arranged']! += arranged.asked
    did['refused']! += arranged.refused
    console.log(`session imports: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session imports answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}; ${JSON.stringify(did)}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    expect([...unported.keys()].filter((why) => !LEFT.some((one) => one.test(why))), 'left for reasons that are not known').toEqual([])
    for (const [family, floor] of Object.entries(IMPORT_FLOORS)) expect(compared.get(family as Brought), family).toBeGreaterThan(floor)
    for (const [what, floor] of Object.entries(DID_FLOORS)) expect(did[what], what).toBeGreaterThan(floor)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
    const { asked, whole, differ } = await fitsAsTheWebApp(from)
    console.log(`session imports: ${asked} cards at the size a file gives, ${whole} whose text shows whole there`)
    expect(differ, 'sizes the core keeps, or does not, otherwise than cardFits of cardRoom.ts in Chromium').toEqual([])
    expect(asked).toBeGreaterThan(FITTED_FLOORS.asked)
    expect(whole).toBeGreaterThan(FITTED_FLOORS.whole)
  }, 900_000)

  it('keeps a small box of a drawing as small as it is drawn where its text shows whole, and makes it larger only where it does not', async () => {
    const from = fitted.length
    const text = (id: string, of: string, said: string) => shape(id, 'text', 0, 0, 40, 20, { text: said, originalText: said, containerId: of, fontSize: 16 })
    const box = (id: string, x: number, width: number, height: number, said: string, type = 'rectangle') => [shape(id, type, x, 0, width, height, { boundElements: [{ type: 'text', id: `${id}t` }] }), text(`${id}t`, id, said)]
    const said = await inBoth(emptyWorkspace(), [], [
      excalidraw(...box('a', 0, 80, 52, 'DB'), ...box('b', 200, 60, 50, 'Warehouse'), ...box('c', 500, 90, 30, 'Queue'), ...box('d', 800, 90, 60, 'Cache', 'ellipse')),
      read,
    ])
    expect(said.every((one) => 'answer' in one)).toBe(true)
    // A name with its room takes 51 px. "Warehouse" is wider than 60 px and "Queue" taller than 30: they get the room of a card.
    expect(answerOf(said[1])['sizes']).toEqual({ DB: { width: 80, height: 52 }, Cache: { width: 90, height: 60 } })
    expect((await fitsAsTheWebApp(from)).differ).toEqual([])
  })

  const sequence = (title: string, ...lines: string[]) => imported('mermaid', `sequenceDiagram\n  title ${title}\n${lines.map((line) => `  ${line}\n`).join('')}`)
  const excalidraw = (...elements: Record<string, unknown>[]) => imported('excalidraw', JSON.stringify({ type: 'excalidraw', version: 2, source: 'https://excalidraw.com', elements, appState: {}, files: {} }))
  const shape = (id: string, type: string, x: number, y: number, width: number, height: number, rest: Record<string, unknown> = {}) => ({ id, type, x, y, width, height, ...rest })
  const read = { name: 'read_diagram', args: {} }
  type Places = Record<string, { x: number; y: number }>
  const placesIn = (said: Said | undefined) => answerOf(said)['positions'] as Places

  it('lays a flowchart out with the engine, right of the cards that are there, its notes on their cards and under the block', async () => {
    const states = 'stateDiagram-v2\n  Open --> Paid: pays\n  Paid --> Sent\n  note right of Paid: By card\n  note left of Paid: Or by bank\n  note right of Sent: Track it\n'
    const said = await inBoth(emptyWorkspace(), shop, [
      imported('mermaid', 'flowchart LR\n  A[Order] -->|asks a long question first| B[Pay]\n  A --> C[Ship]\n  B --> D[Done]\n  C --> D\n  C --> D\n  D --> D\n'),
      read,
      imported('mermaid', states),
      // Notes on nothing stand in a row under the cards.
      imported('mermaid', 'classDiagram\n  class Order\n  class Line\n  Order *-- Line : has\n  note "One"\n  note "Two"\n  note for Order "Three"\n'),
      // Boxes in boxes: a line between them is one between the cards.
      imported('mermaid', 'flowchart TB\n  subgraph one\n    a --> b\n  end\n  subgraph two\n    c\n  end\n  b -->|over| c\n  a --> c\n'),
      imported('mermaid', 'flowchart LR\n  Alone\n'),
      read,
      { name: 'read_workspace', args: {} },
    ])
    expect(said.every((one) => 'answer' in one)).toBe(true)
    expect(Object.keys(answerOf(said[0]))).toEqual(['view_id', 'report'])
    const right = Math.max(...Object.entries(placesIn(said[1])).slice(0, 2).map(([, at]) => at.x)) + CARD.width
    expect(Object.values(placesIn(said[1])).slice(2).every((at) => at.x > right)).toBe(true)
  })

  it('brings notes alone, a note where the file has it, and nothing over what is there', async () => {
    await inBoth(emptyWorkspace(), [], [
      excalidraw(shape('n', 'rectangle', 0, 0, 160, 160, { customData: { x: 1 } }), shape('t', 'text', 300, 10, 100, 20, { text: 'Words alone', originalText: 'Words alone', fontSize: 16 })),
      imported('mermaid', 'classDiagram\n  note "Alone"\n'),
      imported('mermaid', 'classDiagram\n  note "One"\n  note "Two"\n'),
      read,
    ])
  })

  it('brings a drawing as it is drawn: each card where it stands and as large, one in another on the view inside it, larger only for its text', async () => {
    const label = (id: string, of: string, text: string) => shape(id, 'text', 0, 0, 80, 20, { text, originalText: text, containerId: of, fontSize: 16 })
    const drawing = excalidraw(
      shape('a', 'rectangle', 100, 100, 300, 200, { boundElements: [{ type: 'text', id: 'at' }] }), label('at', 'a', 'Shop'),
      shape('b', 'ellipse', 390, 100, 40, 30, { boundElements: [{ type: 'text', id: 'bt' }] }), label('bt', 'b', `Bank\n${'that takes the money of the orders '.repeat(12)}`),
      shape('w', 'text', 100, 400, 50, 20, { text: `Words\n${'on their own, long enough to need more room '.repeat(6)}`, originalText: 'Words', fontSize: 16 }),
      shape('l', 'arrow', 400, 200, 100, 0, { points: [[0, 0], [100, 0]], startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } }),
      shape('f', 'freedraw', 600, 600, 50, 50, { points: [[0, 0], [25, 50], [50, 0]] }),
    )
    const cell = (id: string, value: string, x: number, y: number, width: number, height: number, style = 'rounded=1;', parent = '1') => `<mxCell id="${id}" value="${value}" style="${style}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`
    const page = (cells: string) => `<mxfile host="app.diagrams.net"><diagram id="p" name="Page"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`
    const drawio = page(cell('a', 'Shop', 40, 40, 200, 100) + cell('b', 'Bank', 200, 60, 200, 100) + cell('s', 'Lane', 600, 0, 400, 300, 'swimlane;') + cell('c', 'In it', 20, 40, 100, 60, 'rounded=0;', 's'))
    const said = await inBoth(emptyWorkspace(), shop, [
      drawing,
      read,
      imported('drawio', drawio),
      // Named as another format, a file is read as what it is.
      imported('mermaid', drawio),
      { name: 'import_diagram', args: { format: 'd2', text: (drawing.args as { text: string }).text } },
      read,
      { name: 'read_workspace', args: {} },
    ])
    expect(said.every((one) => 'answer' in one)).toBe(true)
    expect(Object.values(placesIn(said[1]))).toHaveLength(6)
  })

  const umldi = (shapes: string) => `<umldi:UMLClassDiagram xmi:type="umldi:UMLClassDiagram" xmi:id="d">${shapes}</umldi:UMLClassDiagram>`
  const at = (element: string, x: number, y: number, size = '') => `<ownedElement xmi:type="umldi:UMLShape" modelElement="${element}"><bounds x="${x}" y="${y}" ${size}/></ownedElement>`
  const xmi = (model: string, layout = '') => imported('xmi', `<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001" xmlns:umldi="http://www.omg.org/spec/UML/20131001/UMLDI"><uml:Model xmi:id="m" name="M">${model}</uml:Model>${layout}</xmi:XMI>`)
  const uml = (type: string, id: string, inside = '') => `<packagedElement xmi:type="uml:${type}" xmi:id="${id}" name="${id}">${inside}</packagedElement>`
  const wide = '<ownedAttribute name="aVeryLongNameOfAnAttribute" visibility="private"/>'.repeat(14)

  it('brings XMI at the places the file has, spread as far as the cards need, those it has none for under them, and what is in a package on the view inside it', async () => {
    const many = uml('Class', 'a', wide) + uml('Class', 'b') + uml('Class', 'c') + uml('Class', 'd') + uml('Component', 'e', '<ownedAttribute xmi:type="uml:Port" xmi:id="p" name="p"/><ownedAttribute xmi:type="uml:Port" xmi:id="q" name="q"/>')
    const packed = uml('Package', 'one', uml('Class', 'x', wide) + uml('Class', 'y') + uml('Class', 'z')) + uml('Package', 'two', uml('Class', 'u') + uml('UseCase', 'v'))
    const sizes = 'width="120" height="40"'
    const said = await inBoth(emptyWorkspace(), shop, [
      xmi(many, umldi(at('a', 0, 0, sizes) + at('b', 100, 10, sizes) + at('c', 110, 90) + at('p', 118, 20, 'width="10" height="10"'))),
      read,
      xmi(packed, umldi(at('one', 0, 0, 'width="500" height="300"') + at('two', 600, 0, 'width="300" height="300"') + at('x', 40, 40, sizes) + at('y', 460, 90, 'width="400" height="200"') + at('u', 620, 60))),
      { name: 'open_view', args: { inside_box_id: 'one' } },
      read,
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      // None has a place: laid out by the engine, a port on its box.
      xmi(`${many}<packagedElement xmi:type="uml:Dependency" xmi:id="l" client="p" supplier="b"/><packagedElement xmi:type="uml:Dependency" xmi:id="k" client="a" supplier="q"/>`),
      read,
    ])
    expect(said.every((one) => 'answer' in one)).toBe(true)
    // As far from each other in the package as in the file, from the start of its view.
    const inside = placesIn(said[4])
    expect([inside['x'], inside['y']]).toEqual([{ x: 40, y: 40 }, { x: 460, y: 90 }])
  })

  it('spreads the boxes of a file by a quarter at a time, four times as far apart at most, and what is stuck on another not at all', async () => {
    const pair = (x: number, y: number) => [uml('Class', 'a') + uml('Class', 'b'), umldi(at('a', 0, 0) + at('b', x, y))] as const
    for (const [x, y] of [[200, 0], [204, 0], [220, 0], [240, 0], [150, 0], [60, 0], [55, 0], [1, 1], [0, 100], [0, 125], [0, 35], [0, 0], [-90, 40]] as const) await inBoth(emptyWorkspace(), [], [xmi(...pair(x, y)), read])
  })

  it('brings boxes, ports, notes and lifelines named as what every object of JavaScript has as any others', async () => {
    const drawioBox = (id: string, x: number) => `<mxCell id="${id}" value="${id}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="40" width="320" height="200" as="geometry"/></mxCell>`
    for (const name of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
      const texts = [
        ['mermaid', `flowchart LR\n  a[A] --> ${name}\n  ${name} --> b[${name}]\n`],
        ['mermaid', `flowchart LR\n  subgraph ${name}\n  a --> b\n  end\n  ${name} --> c\n`],
        ['mermaid', `sequenceDiagram\n  ${name}->>B: x\n  Note over ${name}: y\n`],
        ['d2', `a -> ${name}: {class: ${name}}\n${name}.${name} -> ${name}.b\n`],
        ['compose', `services:\n  ${name}:\n    image: x\n  web:\n    depends_on: [${name}]\n`],
        ['plantuml', `@startuml\ncomponent ${name} {\n  port p\n}\ncomponent a <<${name}>> {\n  port constructor\n}\na --> ${name}\nnote right of ${name} : x\n@enduml\n`],
        ['drawio', `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${drawioBox('a', 0)}${drawioBox(name, 400)}</root></mxGraphModel>`],
        ['excalidraw', JSON.stringify({ type: 'excalidraw', version: 2, elements: [{ id: name, type: 'rectangle', x: 0, y: 0, width: 300, height: 200 }, { id: 't', type: 'text', text: name, containerId: name, x: 9, y: 9, width: 40, height: 25 }], files: {} })],
      ] as const
      const calls = texts.flatMap(([format, text]) => [{ name: 'open_view', args: { view_id: ROOT_VIEW_ID } }, imported(format, text), read])
      const placed = xmi(uml('Class', name) + uml('Class', 'b') + uml('Class', 'c'), umldi(at(name, 1, 2) + at('b', 700, 2)))
      const said = await inBoth(emptyWorkspace(), [], [...calls, { name: 'open_view', args: { view_id: ROOT_VIEW_ID } }, placed, read])
      // `__proto__:` is no service to the package that reads YAML.
      expect(said.filter((one) => !('answer' in one)).length, name).toBeLessThanOrEqual(name === '__proto__' ? 1 : 0)
    }
  })

  it('puts a sequence diagram into the one that is open, else on a view of its own, which opens, as the timing and communication diagrams', async () => {
    const timing = '@startuml\nrobust "Web" as W\nconcise "User" as U\n@0\nW is Idle\nU is Waiting\n@100\nW is Busy\n@enduml\n'
    const interaction = xmi('<packagedElement xmi:type="uml:Interaction" xmi:id="i" name="Paying"><lifeline xmi:id="l" name="Buyer"/><lifeline xmi:id="k" name="Shop"/><message xmi:id="n" name="pay" sendEvent="s" receiveEvent="r"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="s" covered="l" message="n"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="r" covered="k" message="n"/></packagedElement>')
    const said = await inBoth(emptyWorkspace(), shop, [
      sequence('Buying', 'Buyer->>Shop: order', 'Shop-->>Buyer: thanks'),
      read,
      sequence('sd Again', 'Buyer->>Bank: pay', 'loop often', 'Bank->>Shop: paid', 'end'),
      interaction,
      // A participant that is there already, and nothing more: it changes nothing but is taken.
      sequence('Nothing', 'participant Buyer'),
      imported('plantuml', timing),
      read,
      imported('plantuml', timing),
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      interaction,
      imported('plantuml', '@startuml\nAlice -> Bob : hi\nref over Alice, Bob : Buying\n@enduml\n'),
      read,
      { name: 'read_workspace', args: {} },
    ])
    const views = said.map((one) => ('answer' in one ? answerOf(one)['view_id'] : undefined))
    expect(views[0]).not.toBe(ROOT_VIEW_ID)
    expect([views[2], views[3], views[4]]).toEqual([views[0], views[0], views[0]])
    expect(views[5]).not.toBe(views[0])
    expect(views[7]).toBe(views[5])
    expect(new Set([ROOT_VIEW_ID, views[0], views[5], views[9]]).size).toBe(4)
  })

  it('brings a communication diagram as our export writes it into one that is open, else onto a view of its own', async () => {
    const random = seeded(44)
    const texts = Array.from({ length: 40 }, () => madeText(random, 'communication', false)).filter((text) => {
      const answer = core.imports.read('mermaid', text)
      return 'read' in answer && (answer.read.diagram as { notation?: string }).notation === 'umlCommunication'
    })
    expect(texts.length).toBeGreaterThan(5)
    const said = await inBoth(emptyWorkspace(), [], [...texts.slice(0, 4).map((text) => imported('mermaid', text)), sequence('Told', 'A->>B: x'), imported('mermaid', texts[4]!), read])
    const views = said.slice(0, 6).map((one) => answerOf(one)['view_id'])
    expect(new Set(views.slice(0, 4)).size).toBe(1)
    expect(new Set(views.slice(3)).size).toBe(3)
  })

  it('brings an overview with the interactions its nodes name beside it, laid out by the lines between its own boxes', async () => {
    const node = (id: string, refers: string) => `<node xmi:type="uml:CallBehaviorAction" xmi:id="${id}" name="${id}" behavior="${refers}"/>`
    const told = (id: string, ...names: string[]) => `<packagedElement xmi:type="uml:Interaction" xmi:id="${id}" name="${id}">${names.map((name) => `<lifeline xmi:id="${id}${name}" name="${name}"/>`).join('')}</packagedElement>`
    const flow = (id: string, from: string, to: string) => `<edge xmi:type="uml:ControlFlow" xmi:id="${id}" source="${from}" target="${to}"/>`
    const said = await inBoth(emptyWorkspace(), shop, [
      xmi(`<packagedElement xmi:type="uml:Activity" xmi:id="o" name="Overview">${node('first', 'i1')}${node('second', 'i2')}${node('third', 'i1')}${flow('e1', 'first', 'second')}${flow('e2', 'second', 'third')}</packagedElement>${told('i1', 'Buyer', 'New', 'Newer')}${told('i2', 'Bank')}`),
      read,
      { name: 'read_workspace', args: {} },
    ])
    expect(answerOf(said[0])['view_id']).toBe(ROOT_VIEW_ID)
  })

  it('brings a Compose file\'s services, on the Overview in a system of its own, and says no report', async () => {
    const compose = imported('compose', 'name: books\nservices:\n  web:\n    image: nginx:1\n    depends_on: [api, db]\n  api:\n    build: ./api\n    links: [db]\n  db:\n    image: postgres:16\n')
    const said = await inBoth(emptyWorkspace(), shop, [
      compose,
      read,
      { name: 'open_view', args: { inside_box_id: ids()[0] } },
      // A view no change made yet.
      compose,
      { name: 'add_box', args: { name: 'Mail', kind: 'container', at: { x: 0, y: 0 } } },
      compose,
      read,
    ])
    expect(said[0]).toEqual({ answer: { view_id: ROOT_VIEW_ID } })
    for (const n of [3, 5]) expect(answerOf(said[n])).toEqual({ view_id: `inside-${ids()[0]}` })
    // A drawing named so has one.
    const [named] = await inBoth(emptyWorkspace(), [], [imported('compose', '@startuml\ncomponent A\n@enduml\n')])
    expect(answerOf(named)).toHaveProperty('report')
  })

  it('refuses in the reference\'s words and order, and brings nothing', async () => {
    const wrong = 'Input validation error: Invalid arguments for tool import_diagram: '
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'import_diagram', args: {} },
      imported('mermaid', ''),
      imported('sysml', 'part a;'),
      imported('mermaid', 'x'.repeat(2_000_001)),
      imported('mermaid', ' \n'),
      imported('d2', '```mermaid\n```'),
      imported('xmi', ' '),
      imported('mermaid', 'part def Engine;\n'),
      imported('mermaid', 'services:\n  web:\n    image: a\n'),
      imported('mermaid', 'flowchart LR\n  A -->\n'),
      imported('mermaid', 'sequenceDiagram\n  Alice->>\n'),
      imported('compose', 'services:\n  web:\n    depends_on: [db]\n'),
      imported('d2', 'a -> {\n'),
      imported('plantuml', '@startuml\n!include <C4/C4_Context>\nPerson(a, "A")\n@enduml\n'),
      imported('plantuml', '@startuml\ncomponent Shop\nShop --> \n@enduml\n'),
      imported('drawio', '<mxfile><diagram>'),
      imported('excalidraw', '{"type":"excalidraw","elements":[]}'),
      imported('excalidraw', 'nothing'),
      imported('xmi', '<xmi:XMI'),
      imported('xmi', '<a/>'),
      { name: 'read_history', args: {} },
      // Of a deployment nothing goes onto a flow.
      { name: 'create_flow', args: { name: 'Buying' } },
      imported('mermaid', 'C4Deployment\n  Deployment_Node(a, "A") {\n    Container(b, "B")\n  }\n'),
    ])
    expect(said.flatMap((one, n) => ('answer' in one ? [n] : []))).toEqual([20, 21])
    expect(said[0]).toEqual({ refused: expect.stringMatching(`^${wrong}format: `) })
    expect(said[4]).toEqual({ refused: 'The text is empty: there is nothing to import.' })
    expect(said[7]).toEqual({ refused: 'This is SysML v2 text: import it as SysML v2.' })
    expect(said[9]).toEqual({ refused: expect.stringMatching(/^Line 2: /) })
    expect(said[22]).toEqual({ refused: 'Nothing of this diagram fits here: its containers or components need a system or container to live in. Open the diagram inside one, or frame them in the file.' })
    expect(answerOf(said[20])['total']).toBe(2)
  })

  it('brings a diagram onto a view that opening completes, and a sequence diagram beside it', async () => {
    const [shopId, buyerId] = ids() as [string, string]
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'add_relationship', args: { from: buyerId, to: shopId, label: 'Buys' } },
      // The buyer comes onto the view inside the shop as it is opened.
      { name: 'open_view', args: { inside_box_id: shopId } },
      imported('mermaid', 'flowchart LR\n  A --> B\n'),
      imported('mermaid', 'flowchart LR\n  A -->\n'),
      sequence('Inside', 'Web->>Bank: pay'),
      { name: 'open_view', args: { inside_box_id: shopId } },
      imported('mermaid', 'flowchart LR\n  A --> B\n'),
      read,
    ])
    expect(said[3]).toEqual({ refused: expect.stringMatching(/^Line 2: /) })
    for (const n of [2, 4, 6]) expect(said[n]).toHaveProperty('answer')
  })

  it('asks for the widths of texts no font of the core draws before it brings anything, and brings it once', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      imported('mermaid', 'flowchart LR\n  A["Ωμέγα"] -->|"Чай и кофе"| B["Иконки"]\n'),
      imported('mermaid', 'classDiagram\n  class Order {\n    +Ωμέγα: int\n  }\n'),
      xmi(uml('Class', 'a', '<ownedAttribute name="Ωμέγα"/>'), umldi(at('a', 0, 0, 'width="120" height="40"'))),
      { name: 'read_history', args: {} },
    ])
    expect(answerOf(said[3])['total']).toBe(3)
  })

  it('says what it leaves, and leaves the session as it was: a file the reader leaves, more cards than the engine is asked', () => {
    const left = (format: string, text: string) => coreUnported(emptyWorkspace(), 'import_diagram', { format, text })
    expect(left('compose', 'services:\n  web:\n    image: !!binary a\n')).toMatch(/YAML/)
    expect(left('mermaid', `flowchart LR\n${Array.from({ length: 101 }, (_, n) => `  a${n} --> a${n + 1}\n`).join('')}`)).toMatch(/^102 cards for the layout engine at once/)
  })

  it('brings a drawing of thousands of boxes at once, clear of the cards that are there', async () => {
    const cells = Array.from({ length: 3000 }, (_, n) => `<mxCell id="c${n}" value="Box ${n}" vertex="1" parent="1"><mxGeometry x="${(n % 60) * 130}" y="${Math.floor(n / 60) * 70}" width="120" height="60" as="geometry"/></mxCell>`).join('')
    const text = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`
    const handle = core.sessions.open() as number
    try {
      core.sessions.tool(handle, 'add_box', { name: 'There', at: { x: 0, y: 0 } }, { at: AT })
      const from = performance.now()
      const said = core.sessions.tool(handle, 'import_diagram', { format: 'drawio', text }, { at: AT })
      const took = performance.now() - from
      console.log(`session imports: 3,000 boxes of a drawing in ${took.toFixed(0)} ms`)
      expect(said).toHaveProperty('answer')
      expect(took).toBeLessThan(5000)
      expect(core.sessions.state(handle).workspace.model.objects).toHaveLength(3001)
    } finally {
      core.sessions.free(handle)
    }
  })
})
