import { describe, expect, it } from 'vitest'
import {
  ROOT_VIEW_ID,
  addConstraint,
  applyEvent,
  checkWorkspace,
  describeEvent,
  emptyWorkspace,
  findViewInside,
  fitsOnView,
  flowAtHand,
  importedLines,
  looseName,
  parseWorkspace,
  readExcalidraw,
  readFlowchart,
  readMermaidC4,
  readMermaidClass,
  readMermaidSequence,
  readMermaidState,
  sanitiseSvg,
  serializeWorkspace,
  sysmlViewNotation,
  tagValueProblem,
  threadPlace,
} from '../../index'
import type { CommentThread, Diagram, DiagramElement, Relationship, Workspace, WorkspaceEvent } from '../../index'
import { evaluateOcl, parseOclExpression } from '../../oclEntry'
import { parseSysml } from '../../sysml/text/index'
import { readXmiDiagram } from '../../xmiReadEntry'
import { colourAsHex } from '../cssColours'
import { readD2 } from '../d2Read'
import { readDrawio } from '../drawioRead'
import { readPlantUml } from '../plantumlRead'

// A box may have any name, those every object of JavaScript has too: `constructor`, `toString`. A
// record or a table asked with it (`places[id]`) then finds a function where nothing was put, and
// `__proto__` is no key of a plain object. So what an import does with such a name is what it does
// with any other: each case is held against its twin, the same but for a name nothing has (#119).

const NAMES = Object.getOwnPropertyNames(Object.prototype)
/** A name of the same length and kind that no object has. */
const twinOf = (name: string) => (name.endsWith('__') ? `${name.slice(0, -3)}q__` : `${name.slice(0, -1)}q`)

/** A name without what a text's own marks may take: `__bold__`. */
const bare = (name: string) => name.replaceAll('__', '')

/** Holds what a case makes of each name against what it makes of its twin. */
function alike(make: (name: string) => unknown): void {
  for (const name of NAMES) {
    // No box gets the id `__proto__`: it is the next one, `__proto__2`, and the one after it is `__proto__3`.
    const said = (value: string) =>
      // JSON leaves a function out, which is what is looked for here.
      JSON.stringify(make(value), (_, one: unknown) => (typeof one === 'function' ? 'a function' : one))
        .replace(/__proto__(\d+)/g, (_, nth: string) => (nth === '2' ? '__proto__' : `__proto__${Number(nth) - 1}`))
        .replaceAll(bare(twinOf(name)), bare(name))
        .replaceAll(bare(twinOf(name)).toLowerCase(), bare(name).toLowerCase())
    expect(said(name), name).toBe(said(twinOf(name)))
  }
}

const applied = (ws: Workspace, events: readonly WorkspaceEvent[]): Workspace => events.reduce(applyEvent, ws)

describe('a diagram brought onto a view with a name every object has', () => {
  /** A view with a card, and a note stuck on it. */
  const HERE: WorkspaceEvent[] = [
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Here', at: { x: 0, y: 0 } },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Note', at: { x: 0, y: 300 }, details: { shape: 'stickyNote' } },
    { type: 'noteAttached', view: ROOT_VIEW_ID, note: 'Note', object: 'Here' },
  ]
  const box = (id: string, name: string, more: Partial<DiagramElement> = {}): DiagramElement => ({ id, kind: 'box', name, ...more })
  const imported = (elements: DiagramElement[], relationships: Relationship[] = [], more: Partial<Diagram> = {}, said: object = {}): WorkspaceEvent =>
    ({ type: 'diagramImported', view: ROOT_VIEW_ID, diagram: { level: 'context', elements, relationships, ...more }, ...said }) as WorkspaceEvent
  const at = { x: 700, y: 40, width: 300, height: 200 }
  const cases: Record<string, (name: string) => WorkspaceEvent> = {
    'a box the file places nowhere': (name) => imported([box('a', 'A'), box(name, name), box('b', 'B')], [{ from: name, to: 'a' }, { from: name, to: name }], {}, { places: { a: { x: 700, y: 400 } } }),
    'a box placed by the file': (name) => imported([box('a', 'A'), box(name, name)], [], {}, { places: Object.fromEntries([['a', { x: 1200, y: 400 }], [name, at]]) }),
    'as a drawing has it': (name) => imported([box('a', 'A'), box(name, name, { shape: 'text', drawnText: true })], [], {}, { places: { a: at }, asDrawn: true }),
    'a box in a box, placed there or not': (name) => imported([box('a', 'A'), box(name, name, { inside: 'a' }), box('b', 'B', { inside: name }), box('c', 'C', { inside: 'a' })], [{ from: 'b', to: 'c' }], {}, { inside: { c: at } }),
    'notes on it, and it a note': (name) => imported([box(name, name), box('n', 'N', { shape: 'stickyNote', attachedTo: name }), box('m', name, { shape: 'stickyNote', attachedTo: name }), box('a', 'A')]),
    'a port, and a box with ports': (name) => imported([box('a', 'A'), box(name, name, { attachedTo: 'a', uml: { metaclass: 'Port' } }), box('b', name), box('p', 'P', { attachedTo: 'b', uml: { metaclass: 'Port' } })], [{ from: name, to: 'p' }]),
    'frames and regions': (name) =>
      imported([box('a', name, { uml: { metaclass: 'State' } }), box('b', 'B', { inside: 'a', region: name, uml: { metaclass: 'State' } }), box('c', 'C')], [], {
        frames: [{ id: 'g1', name, members: ['a', 'c'] }, { id: name, name: 'F', members: ['c'], parent: 'g1' }],
      }),
    'a boundary': (name) => imported([box('a', 'A', { kind: 'container' }), box('b', 'B')], [{ from: name, to: 'b' }], { boundary: { id: name, kind: 'softwareSystem', name, members: ['a'] } }),
    'a constraint on a line': (name) => imported([box('a', 'A'), box(name, name, { shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'x' } })], [{ from: 'a', to: 'a', constraints: [name] }]),
    'the values of its stereotype': (name) => imported([box('a', 'A', { uml: { metaclass: 'Class', stereotypes: [name], taggedValues: Object.fromEntries([[name, Object.fromEntries([[name, 'x'], ['b', 'y']])]]) } })]),
    'a deployment': (name) => imported([box(name, name, { kind: 'deploymentNode' }), box('w', name, { kind: 'container', inside: name })], [], { level: 'deployment' }),
    'an interaction': (name) =>
      imported([box(name, name), box('b', 'B')], [], {
        interaction: { lifelines: [{ object: name }, { object: 'b' }], fragments: [{ id: 'm1', kind: 'sync', from: name, to: 'b', text: 'x' }, { id: 'f1', operator: 'ref', operands: [], text: 'x', interaction: name, covers: [name] }] },
        referred: Object.fromEntries([[name, { name, boxes: [box('x', name)], interaction: { lifelines: [{ object: 'x' }], fragments: [] } }]]),
      }),
  }

  it.each(Object.entries(cases))('%s: as with any other name, and the workspace opens', (_, event) => {
    for (const before of [[], HERE]) {
      alike((name) => {
        const here = applied(emptyWorkspace(), before)
        const ws = applied(here, [event(name)])
        expect(ws.model.objects.length).toBeGreaterThan(here.model.objects.length)
        expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
        // A second time, beside the first.
        const twice = applied(ws, [event(name)])
        return { ws, twice }
      })
      alike((name) => {
        const { diagram } = event(name) as { diagram: Diagram }
        return diagram.interaction ? [] : importedLines(applied(emptyWorkspace(), before), ROOT_VIEW_ID, diagram)
      })
    }
  })
})

describe('a workspace that holds a name every object has', () => {
  /** A card `Qbox`, another with a note stuck on it, so that the view has a record of what is stuck, and a loose note. */
  const base = applied(emptyWorkspace(), [
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Qbox', at: { x: 0, y: 0 } },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Other', at: { x: 600, y: 0 } },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Qnote', at: { x: 0, y: 600 }, details: { shape: 'stickyNote' } },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Stuck', at: { x: 600, y: 600 }, details: { shape: 'stickyNote' } },
    { type: 'noteAttached', view: ROOT_VIEW_ID, note: 'Stuck', object: 'Other' },
    { type: 'connected', view: ROOT_VIEW_ID, from: 'Qbox', to: 'Other' },
    { type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Flow' },
  ])
  const flow = base.views.find((view) => view.flow !== undefined)!.id
  /** The same with a name in the place of one, as its file has it. */
  const named = <T>(value: T, from: string, name: string): T => JSON.parse(JSON.stringify(value).replaceAll(from, name)) as T
  const view = ROOT_VIEW_ID
  const large = { width: 260, height: 200 }

  it.each<[string, WorkspaceEvent[]]>([
    ['moved to a free place', [{ type: 'objectsMoved', view, moves: [{ object: 'Qbox', to: { x: 0, y: 200 } }] }]],
    ['moved onto another card, which is refused', [{ type: 'objectsMoved', view, moves: [{ object: 'Qbox', to: { x: 610, y: 10 } }] }]],
    ['taken off a card it is not stuck on', [{ type: 'noteDetached', view, note: 'Qbox' }]],
    ['made larger', [{ type: 'cardResized', view, object: 'Qbox', size: large }]],
    ['arranged', [{ type: 'viewArranged', view, cards: [{ object: 'Qbox', to: { x: 0, y: 200 }, size: large }] }]],
    ['arranged onto another card, which is refused', [{ type: 'viewArranged', view, cards: [{ object: 'Qbox', to: { x: 610, y: 10 }, size: large }] }]],
    ['with a note stuck on it, both moved', [{ type: 'noteAttached', view, note: 'Stuck', object: 'Qbox' }, { type: 'objectsMoved', view, moves: [{ object: 'Qbox', to: { x: 0, y: 200 } }] }]],
    ['left off, and placed again', [{ type: 'cardsLeftOff', view, objects: ['Qbox'] }, { type: 'objectPlaced', view, object: 'Qbox' }]],
    ['given a port, moved, and opened', [{ type: 'portAdded', view, object: 'Qbox', name: 'P' }, { type: 'objectsMoved', view, moves: [{ object: 'Qbox', to: { x: 0, y: 200 } }] }, { type: 'objectAdded', view: 'inside-Qbox', kind: 'container', name: 'In' }]],
    ['in a frame', [{ type: 'cardsGrouped', view, objects: ['Qbox'], name: 'Qbox' }, { type: 'objectsMoved', view, moves: [{ object: 'Qbox', to: { x: 0, y: 300 } }] }]],
  ])('a card %s: as with any other name', (_, events) => {
    alike((name) => applied(named(base, 'Qbox', name), named(events, 'Qbox', name)))
  })

  it.each<[string, WorkspaceEvent[]]>([
    ['moved', [{ type: 'objectsMoved', view, moves: [{ object: 'Qnote', to: { x: 0, y: 400 } }] }]],
    ['taken off nothing', [{ type: 'noteDetached', view, note: 'Qnote' }]],
    ['stuck on a card, twice, moved and taken off', [{ type: 'noteAttached', view, note: 'Qnote', object: 'Qbox' }, { type: 'noteAttached', view, note: 'Qnote', object: 'Qbox' }, { type: 'objectsMoved', view, moves: [{ object: 'Qbox', to: { x: 0, y: 200 } }] }, { type: 'noteDetached', view, note: 'Qnote' }]],
  ])('a note %s: as with any other name', (_, events) => {
    alike((name) => {
      const before = named(base, 'Qnote', name)
      const after = applied(before, named(events, 'Qnote', name))
      return { after, changed: after !== before, said: describeEvent(before, named(events.at(-1)!, 'Qnote', name)) }
    })
  })

  it('a card dragged onto another does not fit there', () => {
    alike((name) => [{ x: 610, y: 10 }, { x: 0, y: 200 }].map((at) => fitsOnView(named(base, 'Qbox', name), view, name, at)))
    expect(fitsOnView(named(base, 'Qbox', 'constructor'), view, 'constructor', { x: 610, y: 10 })).toBe(false)
  })

  it('an entry of the key means what is said of it, and nothing before', () => {
    alike((name) => applied(emptyWorkspace(), [{ type: 'keyMeaningSet', entry: name, label: 'x', meaning: 'Odd' }]))
    alike((name) => applyEvent(base, { type: 'keyMeaningSet', entry: name, label: 'x' }) === base)
    expect(applied(emptyWorkspace(), [{ type: 'keyMeaningSet', entry: '__proto__', label: 'x', meaning: 'Odd' }]).key?.meanings).toEqual(Object.fromEntries([['__proto__', 'Odd']]))
  })

  it('a flow offers no line of a card that is not on it, and a comment on a card left off stays where it was made', () => {
    alike((name) => flowAtHand(applied(named(base, 'Qbox', name), [{ type: 'objectPlaced', view: flow, object: 'Other' }]), flow))
    const thread = { id: 't', view, at: { x: 7, y: 8 }, card: { object: 'Qbox', offset: { x: 1, y: 2 } }, comments: [] }
    alike((name) => threadPlace(named(thread, 'Qbox', name) as unknown as CommentThread, applied(named(base, 'Qbox', name), [{ type: 'cardsLeftOff', view, objects: [name] }])))
  })

  it('a stereotype, its tag and a type of UML: the hints and OCL read them as any others', () => {
    alike((name) => [tagValueProblem({ name: 'x', type: name }, 'y')])
    let profiled = applied(emptyWorkspace(), [{ type: 'stereotypeDefined', profile: 'Persistence', stereotype: 'Qst', extends: ['Class'], tags: [{ name: 'Qtag', type: 'String' }, { name: 'rows', type: 'Integer' }] }])
    const stereotype = profiled.model.objects.find((object) => object.uml?.metaclass === 'Stereotype')!
    profiled = addConstraint(profiled, findViewInside(profiled, stereotype.parent!)!.id, stereotype.id, 'inv: self.Qtag <> null and self.rows > 2')
    for (const [name, taggedValues] of [['Order', { Qst: { rows: '1', other: 'x' } }], ['Bill', { Other: { rows: '9' } }], ['Plain', undefined]] as const) {
      profiled = applyEvent(profiled, { type: 'objectAdded', view, kind: 'box', name, details: { uml: { metaclass: 'Class', stereotypes: ['Qst'], ...(taggedValues && { taggedValues }) } } })
    }
    alike((name) => {
      const hints = checkWorkspace(named(named(profiled, 'Qst', name), 'Qtag', name))
      expect(hints.length).toBeGreaterThan(3)
      return hints
    })
    const world = { allInstances: () => undefined, isType: () => false }
    const value = (text: string) => {
      const read = parseOclExpression(text)
      if (!read.ok) throw new Error(read.error.message)
      return evaluateOcl(read.value, { self: null, world })
    }
    alike((name) => value(`Tuple{${name} = 1, a = 2}.${name}`))
    alike((name) => value(`Sequence{1, 2}->collect(${name} | ${name} + 1)->sum()`))
    expect(value('Tuple{__proto__ = 1}.__proto__')).toBe(1)
  })

  it('words the app looks up in lists of its own: a colour, a rendering, a word of an answer, a character of XML', () => {
    alike((name) => colourAsHex(name))
    alike((name) => [sysmlViewNotation({ render: name }), sysmlViewNotation({ type: name }), sysmlViewNotation({ render: `Views::${name}` })])
    alike((name) => looseName(`the ${name} box`))
    alike((name) => sanitiseSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0" fill="&${name};"/></svg>`))
    const statements: ((name: string) => string)[] = [(name) => `${name};`, (name) => `${name} : ${name};`, (name) => `part def ${name} :> A;`, (name) => `part ${name} { ref ${name}; }`, (name) => `action def A { ${name}; then ${name}; }`, (name) => `part ${name} x;`]
    for (const statement of statements) {
      alike((name) => {
        try {
          return parseSysml(`package P { ${statement(name)} }`).root
        } catch (failure) {
          return String(failure)
        }
      })
    }
  })
})

describe('a text that says a name every object has, where a word of the language may stand', () => {
  const uml = (...lines: string[]) => `@startuml\n${lines.join('\n')}\n@enduml\n`
  const drawio = (cells: string) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`
  const vertex = (id: string, value: string, more = '') => `<mxCell id="${id}" value="${value}" ${more} vertex="1" parent="1"><mxGeometry x="40" y="40" width="200" height="120" as="geometry"/></mxCell>`
  const excalidraw = (...elements: object[]) => JSON.stringify({ type: 'excalidraw', version: 2, elements: elements.map((one) => ({ x: 0, y: 0, width: 160, height: 80, ...one })), files: {} })
  const xmi = (inside: string, more = '', beside = '') =>
    `<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101" ${more}><uml:Model xmi:type="uml:Model" xmi:id="m" name="M">${inside}</uml:Model>${beside}</xmi:XMI>`
  const cls = (id: string, name: string) => `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="${name}"/>`
  const readers: Record<string, [read: (text: string) => unknown, texts: Record<string, (name: string) => string>]> = {
    'Mermaid, C4': [
      readMermaidC4,
      {
        'as its header': (name) => `${name}\nPerson(a, "A")`,
        'as a statement': (name) => `C4Context\nPerson(a, "A")\n${name}(b, "B")`,
        'as a boundary': (name) => `C4Context\n${name}(b, "B") {\nPerson(a, "A")\n}`,
        'as a code of a character': (name) => `C4Context\nPerson(a, "x #${name}; y")`,
      },
    ],
    'Mermaid, a flowchart': [readFlowchart, { 'as a code of a character': (name) => `flowchart LR\na["x &${name}; y"] --> ${name}`, 'as a shape': (name) => `flowchart LR\na@{ shape: ${name} }` }],
    'Mermaid, a class diagram': [readMermaidClass, { 'as an annotation': (name) => `classDiagram\nclass A\n<<${name}>> A`, 'as a class': (name) => `classDiagram\nA <|-- ${name}\n${name} : ${name}` }],
    'Mermaid, a state diagram': [readMermaidState, { 'as a state': (name) => `stateDiagram-v2\n[*] --> ${name}\nstate ${name} {\nA --> B\n}` }],
    'Mermaid, a sequence diagram': [
      readMermaidSequence,
      {
        'as a block': (name) => `sequenceDiagram\n${name} x\nA->>B: hi\nend`,
        'as a type of a participant': (name) => `sequenceDiagram\nparticipant A@{ "type": "${name}" }\nA->>A: hi`,
        'as a participant': (name) => `sequenceDiagram\n${name}->>B: hi`,
      },
    ],
    PlantUML: [
      readPlantUml,
      {
        'as a stereotype of a class': (name) => uml(`class A <<${name}>>`),
        'as a stereotype of a package': (name) => uml(`package P <<${name}>> {`, 'class A', '}'),
        'as a stereotype of a line': (name) => uml('class A', 'class B', `A ..> B : <<${name}>>`),
        'as a stereotype of a state': (name) => uml(`state A <<${name}>>`, 'A --> B'),
        'as what a component is': (name) => uml('component A', `${name} {`, 'component B', '}'),
        'as what a line of components is': (name) => uml('component A', 'component B', `A ..> B : <<${name}>>`),
      },
    ],
    D2: [
      readD2,
      {
        'as a shape': (name) => `a.shape: ${name}`,
        'as a box': (name) => `${name}: {${name}: {${name}: x}}\n${name} -> a`,
        'as a class, a variable, a column': (name) => `classes: {${name}: {shape: circle}}\nvars: {${name}: x}\na: \${${name}} {class: ${name}}\nt: {shape: sql_table; ${name}: int {constraint: ${name}}}`,
      },
    ],
    'draw.io': [
      readDrawio,
      {
        'as an id': (name) => drawio(vertex(name, 'A') + vertex('b', 'B')),
        'as a keyword over a name': (name) => drawio(vertex('a', `«${name}»&#10;A`, 'style="swimlane;childLayout=stackLayout;"') + `<mxCell id="b" value="+ x: int" style="text;" vertex="1" parent="a"><mxGeometry y="26" width="200" height="26" as="geometry"/></mxCell>`),
        'as a placeholder': (name) => drawio(`<object id="o" label="%${name}% x" placeholders="1"><mxCell vertex="1" parent="1"><mxGeometry x="40" y="40" width="200" height="120" as="geometry"/></mxCell></object>`),
      },
    ],
    Excalidraw: [
      readExcalidraw,
      {
        'as an id': (name) => excalidraw({ id: name, type: 'rectangle' }, { id: 't', type: 'text', text: 'A', containerId: name }),
        'as a type': (name) => excalidraw({ id: 'a', type: name }, { id: 'b', type: 'ellipse' }),
        'as a file of a picture': (name) => excalidraw({ id: 'a', type: 'image', fileId: name }),
      },
    ],
    XMI: [
      readXmiDiagram,
      {
        'as an id with a place': (name) =>
          xmi(cls(name, 'A') + cls('b', 'B'), 'xmlns:umldi="http://www.omg.org/spec/UML/20161101/UMLDI"', `<umldi:UMLClassDiagram><ownedElement xmi:type="umldi:UMLShape" modelElement="${name}"><bounds x="1" y="2" width="200" height="120"/></ownedElement></umldi:UMLClassDiagram>`),
        'as an id': (name) => xmi(cls(name, 'A') + cls('b', 'B') + `<packagedElement xmi:type="uml:Dependency" xmi:id="d" client="${name}" supplier="b"/>`),
        'as a type': (name) => xmi(cls('a', 'A') + `<packagedElement xmi:type="uml:${name}" xmi:id="b" name="B"/>`),
        'as an entity': (name) => xmi(cls('a', `x &${name}; y`)),
        'as a prefix': (name) => xmi(`<packagedElement ${name}:type="uml:Class" xmi:id="a" name="A"/>`),
        'as a stereotype': (name) => xmi(cls('a', 'A'), 'xmlns:p="http://example.org/p"', `<p:x${name} xmi:id="s" base_Class="a" x${name}="1"/>`),
        'as the sort of a message': (name) =>
          xmi(
            `<packagedElement xmi:type="uml:Interaction" xmi:id="i" name="I"><lifeline xmi:type="uml:Lifeline" xmi:id="l" name="A" coveredBy="s r"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="s" covered="l" message="g"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="r" covered="l" message="g"/><message xmi:type="uml:Message" xmi:id="g" name="hi" messageSort="${name}" sendEvent="s" receiveEvent="r"/></packagedElement>`,
          ),
      },
    ],
  }

  describe.each(Object.entries(readers))('%s', (_, [read, texts]) => {
    it.each(Object.entries(texts))('%s: read, or refused, as any other word', (_place, text) => {
      alike((name) => {
        try {
          return read(text(name))
        } catch (error) {
          return (error as Error).message
        }
      })
    })
  })
})

describe('a card with a name every object has beside a note that is stuck on another', () => {
  // The view then keeps which note is on which card (`attached`), and is asked by a card's id.
  const HERE: WorkspaceEvent[] = [
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Here', at: { x: 0, y: 0 } },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Note', at: { x: 0, y: 400 }, details: { shape: 'stickyNote' } },
    { type: 'noteAttached', view: ROOT_VIEW_ID, note: 'Note', object: 'Here' },
  ]
  const card = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name, at: { x: 600, y: 0 } })

  it('is a card of its own: in the way of others, moved to free places alone, stuck on nothing', () => {
    const cases: Record<string, (name: string) => WorkspaceEvent[]> = {
      'moved over another card': (name) => [{ type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: name, to: { x: 20, y: 20 } }] }],
      'taken off what it is not on': (name) => [{ type: 'noteDetached', view: ROOT_VIEW_ID, note: name }],
      'taken off the view': (name) => [{ type: 'cardsRemoved', view: ROOT_VIEW_ID, objects: [name] }],
    }
    for (const [what, events] of Object.entries(cases))
      alike((name) => {
        const ws = applied(emptyWorkspace(), [...HERE, card(name)])
        const id = ws.model.objects.at(-1)!.id
        return [what, fitsOnView(ws, ROOT_VIEW_ID, id, { x: 20, y: 20 }), applied(ws, events(id))]
      })
  })
})
