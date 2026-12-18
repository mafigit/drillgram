import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { readD2 } from '../d2Read'
import { d2Format } from '../d2'
import { DiagramFormatError, validateDiagram } from '../model'
import type { Diagram, DiagramElement } from '../model'
import { tidyUmlElement } from '../../uml/model'
import { sequenceDiagramAsD2 } from '../../uml/d2Sequence'
import type { Interaction } from '../../uml/interaction'

// D2 from anywhere (d2lang.com), read true to its input: hand-written files in the style of D2's
// own examples, with made-up names. What has a place in Drillgram is kept, the rest is named in
// `left`, counted.

function errorOf(fn: () => unknown): DiagramFormatError {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(DiagramFormatError)
    return error as DiagramFormatError
  }
  throw new Error('expected a throw')
}

const byId = (diagram: Diagram) => new Map(diagram.elements.map((element) => [element.id, element]))
const ends = (diagram: Diagram) => diagram.relationships.map((r) => `${r.from}->${r.to}`)

describe('readD2: boxes, nesting and connections', () => {
  it('reads a system drawn in D2: containers, shapes, fills from vars, line colours and dashes', () => {
    const read = readD2(`# Our shop, drawn by hand
direction: right

vars: {
  db-colour: "#c8e6c9"
}

customer: Customer {
  shape: person
}
web: Web Shop {
  icon: https://icons.example.org/browser.svg
}
cloud: AWS {
  api: Order API
  db: Orders {
    shape: cylinder
    style.fill: \${db-colour}
  }
  queue: Order events {shape: queue}
  api -> db: reads and writes
  api -> queue: publishes {
    style.stroke-dash: 3
    style.stroke: "#e53935"
  }
}
customer -> web: browses
web -> cloud.api: calls {style.stroke: orange}
web -> cloud: talks to
`)
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      { id: 'customer', kind: 'person', name: 'Customer' },
      { id: 'web', kind: 'box', name: 'Web Shop' },
      { id: 'cloud', kind: 'box', name: 'AWS' },
      { id: 'api', kind: 'box', name: 'Order API', inside: 'cloud' },
      { id: 'db', kind: 'box', name: 'Orders', shape: 'cylinder', fill: 'green', inside: 'cloud' },
      { id: 'queue', kind: 'box', name: 'Order events', shape: 'queue', inside: 'cloud' },
    ])
    expect(read.diagram.relationships).toEqual([
      { from: 'api', to: 'db', label: 'reads and writes' },
      { from: 'api', to: 'queue', label: 'publishes', colour: 'red', line: 'dashed' },
      { from: 'customer', to: 'web', label: 'browses' },
      { from: 'web', to: 'api', label: 'calls', colour: 'orange' },
      { from: 'web', to: 'cloud', label: 'talks to' },
    ])
    expect(read.left).toEqual(['the direction "right"', '1 icon'])
    expect(read.diagram.level).toBe('context')
  })

  it('reads keys with spaces and quotes, dotted paths, chains, every arrow, and a duplicated connection twice', () => {
    const read = readD2(`"Load Balancer" -> Web Server 1 -> Database
Load Balancer -> Web Server 2
Web Server 2 -> Database; Database <- Backup Job: copies nightly
Cache <-> Web Server 1
Monitoring -- Database
a.b.c -> d
a.b.c -> d
`)
    const elements = byId(read.diagram)
    expect([...elements.keys()]).toEqual(['Load_Balancer', 'Web_Server_1', 'Database', 'Web_Server_2', 'Backup_Job', 'Cache', 'Monitoring', 'a', 'b', 'c', 'd'])
    expect(elements.get('Load_Balancer')).toEqual({ id: 'Load_Balancer', kind: 'box', name: 'Load Balancer' })
    expect(elements.get('b')).toEqual({ id: 'b', kind: 'box', name: 'b', inside: 'a' })
    expect(elements.get('c')).toEqual({ id: 'c', kind: 'box', name: 'c', inside: 'b' })
    expect(ends(read.diagram)).toEqual([
      'Load_Balancer->Web_Server_1',
      'Web_Server_1->Database',
      'Load_Balancer->Web_Server_2',
      'Web_Server_2->Database',
      'Backup_Job->Database',
      'Cache->Web_Server_1',
      'Monitoring->Database',
      'c->d',
      'c->d',
    ])
    expect(read.diagram.relationships[4]!.label).toBe('copies nightly')
    expect(read.left).toEqual(['the back arrow of 1 two-way connection', '1 connection without arrows'])
  })

  it('keys are the same in upper and lower case; ids are made unique', () => {
    const read = readD2(`API -> api.Store
x: {store}
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name, e.inside])).toEqual([
      ['API', 'API', undefined],
      ['Store', 'Store', 'API'],
      ['x', 'x', undefined],
      ['store_2', 'store', 'x'],
    ])
    expect(ends(read.diagram)).toEqual(['API->Store'])
  })

  it('maps the shapes of D2 to ours', () => {
    const read = readD2(`r: {shape: rectangle}
sq: {shape: square}
pg: {shape: page}
pl: {shape: parallelogram}
doc: {shape: document}
cy: {shape: cylinder}
q: {shape: queue}
pk: {shape: package}
st: {shape: step}
ca: {shape: callout}
sd: {shape: stored_data}
pe: {shape: person}
di: {shape: diamond}
ov: {shape: oval}
ci: {shape: circle}
hx: {shape: hexagon}
cl: {shape: cloud}
tx: {shape: text}
co: {shape: code}
c4.shape: c4-person
`)
    expect(read.diagram.elements.map((e) => [e.id, e.kind, e.shape])).toEqual([
      ['r', 'box', undefined],
      ['sq', 'box', undefined],
      ['pg', 'box', 'page'],
      ['pl', 'box', 'parallelogram'],
      ['doc', 'box', 'document'],
      ['cy', 'box', 'cylinder'],
      ['q', 'box', 'queue'],
      ['pk', 'box', 'folder'],
      ['st', 'box', 'step'],
      ['ca', 'box', 'callout'],
      ['sd', 'box', 'storedData'],
      ['pe', 'person', undefined],
      ['di', 'box', 'diamond'],
      ['ov', 'box', 'stadium'],
      ['ci', 'box', 'circle'],
      ['hx', 'box', 'hexagon'],
      ['cl', 'box', 'cloud'],
      ['tx', 'box', 'text'],
      ['co', 'box', 'text'],
      ['c4', 'person', undefined],
    ])
    expect(read.left).toEqual([])
  })

  it('follows connection references, deletes with null, and reads `_` as the container around', () => {
    const read = readD2(`net: {
  a -> b
  a -> b: second
  (a -> b)[0].style.stroke: red
  (a -> b)[1]: renamed
  c -> _.outside
  c -> b
  (c -> b)[0]: null
}
net.(a -> b)[0]: first
old -> outside
old: null
outside.style.fill: "#e0e0e0"
outside.style.fill: null
`)
    expect(read.diagram.elements.map((e) => [e.id, e.inside])).toEqual([
      ['net', undefined],
      ['a', 'net'],
      ['b', 'net'],
      ['c', 'net'],
      ['outside', undefined],
    ])
    expect(read.diagram.relationships).toEqual([
      { from: 'a', to: 'b', label: 'first', colour: 'red' },
      { from: 'a', to: 'b', label: 'renamed' },
      { from: 'c', to: 'outside' },
    ])
    expect(read.left).toEqual([])
  })
})

describe('readD2: tables and classes', () => {
  it('reads sql_table as a table with its columns, and a connection between columns as one between tables', () => {
    const read = readD2(`users: {
  shape: sql_table
  id: int {constraint: primary_key}
  email: varchar(255) {constraint: unique}
  name: text
}
orders: Orders {
  shape: sql_table
  id: int {constraint: primary_key}
  user_id: int {constraint: [foreign_key; not_null]}
  total: "decimal(10,2)"
  note
}
orders.user_id -> users.id
`)
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      {
        id: 'users',
        kind: 'box',
        name: 'users',
        shape: 'table',
        columns: [
          { name: 'id', type: 'int', key: 'primary' },
          { name: 'email', type: 'varchar(255)', key: 'unique' },
          { name: 'name', type: 'text' },
        ],
      },
      {
        id: 'orders',
        kind: 'box',
        name: 'Orders',
        shape: 'table',
        columns: [
          { name: 'id', type: 'int', key: 'primary' },
          { name: 'user_id', type: 'int', key: 'foreign' },
          { name: 'total', type: 'decimal(10,2)' },
          { name: 'note' },
        ],
      },
    ])
    expect(read.diagram.relationships).toEqual([{ from: 'orders', to: 'users' }])
    expect(read.left).toEqual(['the columns at the ends of 1 connection', '1 column constraint ("not_null")'])
  })

  it('reads a class with its fields and methods as a UML class', () => {
    const read = readD2(`Figure: {
  shape: class
  -num: int
  "#origin": Point
  +area(): float
  +scale(factor float, origin Point)
}
Circle: {
  shape: class
  radius: float
}
Circle -> Figure: is a {
  target-arrowhead: {shape: triangle; style.filled: false}
}
`)
    expect(read.diagram.notation).toBe('umlClass')
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      {
        id: 'Figure',
        kind: 'box',
        name: 'Figure',
        uml: tidyUmlElement({
          metaclass: 'Class',
          attributes: [
            { name: 'num', type: 'int', visibility: 'private' },
            { name: 'origin', type: 'Point', visibility: 'protected' },
          ],
          operations: [
            { name: 'area', returnType: 'float', visibility: 'public' },
            { name: 'scale', visibility: 'public', parameters: [{ name: 'factor', type: 'float' }, { name: 'origin', type: 'Point' }] },
          ],
        })!,
      },
      { id: 'Circle', kind: 'box', name: 'Circle', uml: tidyUmlElement({ metaclass: 'Class', attributes: [{ name: 'radius', type: 'float' }] })! },
    ])
    expect(read.diagram.relationships).toEqual([{ from: 'Circle', to: 'Figure', label: 'is a' }])
    expect(read.left).toEqual(['1 arrowhead'])
  })
})

describe('readD2: styles, classes of D2, globs, vars, block strings', () => {
  it('applies classes and globs under what a box says itself', () => {
    const read = readD2(`classes: {
  service: {
    shape: hexagon
    style.fill: "#ffe0b2"
  }
  async: {
    style.stroke-dash: 5
    style.stroke: purple
  }
}
billing.class: service
shipping: Shipping {class: service; style.fill: lightblue}
*.style.bold: true
billing -> shipping: invoice {class: async}
(billing -> shipping)[0].style.stroke: teal
`)
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      { id: 'billing', kind: 'box', name: 'billing', shape: 'hexagon', fill: 'orange' },
      { id: 'shipping', kind: 'box', name: 'Shipping', shape: 'hexagon', fill: 'blue' },
    ])
    expect(read.diagram.relationships).toEqual([{ from: 'billing', to: 'shipping', label: 'invoice', colour: 'teal', line: 'dashed' }])
    expect(read.left).toEqual(['2 other styles ("bold")'])
  })

  it('applies a glob of all depths, and one of connections', () => {
    const read = readD2(`a: {b: {c}}
a -> d
**.style.fill: pink
(* -> *)[*].style.stroke: green
d.style.fill: "#ffffff"
`)
    expect(read.diagram.elements.map((e) => [e.id, e.fill])).toEqual([
      ['a', 'pink'],
      ['b', 'pink'],
      ['c', 'pink'],
      ['d', undefined],
    ])
    expect(read.diagram.relationships).toEqual([{ from: 'a', to: 'd', colour: 'green' }])
    expect(read.left).toEqual([])
  })

  it('substitutes vars, reads block strings as text boxes, takes a title, skips comments', () => {
    const read = readD2(`vars: {
  team: Payments
  colours: { warm: "#fdd" }
}
title: \${team} overview {
  shape: text
  near: top-center
  style.font-size: 28
}
"""
A block comment
that spans lines
"""
notes: |md
  # How payments flow
  Every payment is **checked** twice.
|
snippet: |||go
  fmt.Println("a | b")
|||
gateway: \${team} gateway {style.fill: \${colours.warm}}
legacy: Old gateway
legacy -> gateway
legacy: null # retired
fraud: 'Fraud \${not a var}'
gateway -> fraud: checks
`)
    expect(read.diagram.title).toBe('Payments overview')
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      { id: 'notes', kind: 'box', name: 'How payments flow', description: 'Every payment is **checked** twice.', shape: 'text' },
      { id: 'snippet', kind: 'box', name: 'fmt.Println("a | b")', shape: 'text' },
      { id: 'gateway', kind: 'box', name: 'Payments gateway', fill: 'red' },
      { id: 'fraud', kind: 'box', name: 'Fraud ${not a var}' },
    ])
    expect(read.diagram.relationships).toEqual([{ from: 'gateway', to: 'fraud', label: 'checks' }])
    expect(read.left).toEqual(['1 other style ("font-size")'])
  })

  it('names in words, counted, everything it leaves out', () => {
    const read = readD2(`vars: {
  d2-config: {
    layout-engine: elk
    theme-id: 300
  }
}
...@shared/styles
people: @people.d2
direction: down
api: API {
  shape: image
  icon: https://example.org/api.svg
  tooltip: Our public API
  link: https://example.org/docs
  width: 120
  height: 80
}
logo: {
  shape: circle
  near: top-left
  label.near: outside-bottom-center
  style.stroke: navy
  style.opacity: 0.6
}
farm: Server farm {
  grid-rows: 2
  direction: right
  s1: {style.3d: true}
  s2: {style.multiple: true; style.fill: N7}
}
api -> farm: {style.animated: true}
layers: {
  deploy: {x -> y}
  costs: {z}
}
scenarios: {
  outage: {api.style.fill: red}
}
steps: {
  one: {a}
}
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name, e.shape, e.inside])).toEqual([
      ['people', 'people', undefined, undefined],
      ['api', 'API', undefined, undefined],
      ['logo', 'logo', 'circle', undefined],
      ['farm', 'Server farm', undefined, undefined],
      ['s1', 's1', undefined, 'farm'],
      ['s2', 's2', undefined, 'farm'],
    ])
    expect(read.diagram.relationships).toEqual([{ from: 'api', to: 'farm' }])
    expect(read.left).toEqual([
      '2 layers ("deploy", "costs")',
      '1 scenario ("outage")',
      '1 step ("one")',
      '2 imports ("shared/styles", "people.d2")',
      'the direction "down"',
      '1 direction of a container',
      'the D2 settings ("d2-config")',
      '1 icon',
      '1 tooltip',
      '1 link',
      '1 position',
      '1 position of a label',
      '1 size',
      '1 shape Drillgram does not have ("image")',
      '1 grid',
      '1 border colour',
      '1 colour Drillgram does not read ("N7")',
      '1 animation',
      '1 box drawn in 3D',
      '1 box drawn as several',
      '1 opacity',
    ])
  })
})

describe('readD2: sequence diagrams', () => {
  it('reads a sequence diagram at the root as an interaction', () => {
    const read = readD2(`shape: sequence_diagram
shopper: Shopper {shape: person}
shop: Web shop
bank: Bank
shopper -> shop: place order
shop -> bank: charge card
bank -> shop: approved {style.stroke-dash: 3}
shop.note: Sends a receipt by mail
retry: {
  label: loop [until approved]
  shop -> bank: charge again
}
shop -> shopper: confirmation
`)
    expect(read.diagram.notation).toBe('umlSequence')
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      { id: 'shopper', kind: 'person', name: 'Shopper' },
      { id: 'shop', kind: 'box', name: 'Web shop' },
      { id: 'bank', kind: 'box', name: 'Bank' },
    ])
    expect(read.diagram.relationships).toEqual([])
    expect(read.diagram.interaction).toEqual<Interaction>({
      lifelines: [{ object: 'shopper' }, { object: 'shop' }, { object: 'bank' }],
      fragments: [
        { id: 'm1', kind: 'sync', from: 'shopper', to: 'shop', text: 'place order' },
        { id: 'm2', kind: 'sync', from: 'shop', to: 'bank', text: 'charge card' },
        { id: 'm3', kind: 'reply', from: 'bank', to: 'shop', text: 'approved' },
        { id: 'retry', operator: 'loop', operands: [{ guard: 'until approved', fragments: [{ id: 'm4', kind: 'sync', from: 'shop', to: 'bank', text: 'charge again' }] }] },
        { id: 'm5', kind: 'sync', from: 'shop', to: 'shopper', text: 'confirmation' },
      ],
    })
    expect(read.left).toEqual(['1 note'])
  })

  it('reads back the sequence diagrams Drillgram writes as D2', () => {
    const diagram: Diagram = {
      level: 'context',
      title: 'Checkout',
      notation: 'umlSequence',
      elements: [
        { id: 'customer', kind: 'person', name: 'Customer' },
        { id: 'shop', kind: 'box', name: 'Shop' },
        { id: 'order', kind: 'box', name: 'Order' },
      ],
      relationships: [],
      interaction: {
        lifelines: [{ object: 'customer' }, { object: 'shop' }, { object: 'order' }],
        fragments: [
          { id: 'm1', kind: 'sync', from: 'customer', to: 'shop', text: 'checkout()' },
          { id: 'm2', kind: 'create', from: 'shop', to: 'order', text: 'new' },
          {
            id: 'f1',
            operator: 'alt',
            operands: [
              { guard: 'paid', fragments: [{ id: 'm3', kind: 'reply', from: 'shop', to: 'customer', text: 'receipt' }] },
              { fragments: [{ id: 'm4', kind: 'destroy', from: 'shop', to: 'order', text: 'cancel' }] },
            ],
          },
          { id: 'f2', operator: 'ref', operands: [], text: 'Ship order', covers: ['shop'] },
        ],
      },
    }
    const read = readD2(sequenceDiagramAsD2(diagram))
    expect(read.diagram).toEqual(diagram)
    expect(read.left).toEqual([])
  })

  it('reads a sequence diagram among other boxes as boxes and connections, and says so', () => {
    const read = readD2(`checkout: Checkout {
  shape: sequence_diagram
  alice -> bob: hello
  bob -> alice: hi
}
mailer: Mail service
checkout -> mailer
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name, e.inside])).toEqual([
      ['checkout', 'Checkout', undefined],
      ['alice', 'alice', 'checkout'],
      ['bob', 'bob', 'checkout'],
      ['mailer', 'Mail service', undefined],
    ])
    expect(read.diagram.relationships).toEqual([
      { from: 'alice', to: 'bob', label: 'hello' },
      { from: 'bob', to: 'alice', label: 'hi' },
      { from: 'checkout', to: 'mailer' },
    ])
    expect(read.diagram.interaction).toBeUndefined()
    expect(read.left).toEqual(['the order of the messages of 1 sequence diagram'])
  })
})

describe('readD2: what does not read', () => {
  it('says the line of what does not read', () => {
    expect(errorOf(() => readD2('a: {\n  b -> c\n')).line).toBe(1)
    expect(errorOf(() => readD2('a -> b\n}\n')).line).toBe(2)
    expect(errorOf(() => readD2('x\na: "unterminated\nb\n')).line).toBe(2)
    expect(errorOf(() => readD2('x -> \n')).line).toBe(1)
    expect(errorOf(() => readD2('vars: {a: 1}\nb\nc: ${missing}\n')).line).toBe(3)
    expect(errorOf(() => readD2('a\n(a -> b)[0].style.stroke: red\n')).line).toBe(2)
    expect(errorOf(() => readD2('a\nb: |md\n  never closed\n')).line).toBe(2)
    expect(errorOf(() => readD2('a\n"""\nnever closed\n')).line).toBe(2)
  })

  it('reads an empty file as an empty diagram', () => {
    expect(readD2('# nothing here\n')).toEqual({ diagram: { level: 'context', elements: [], relationships: [] }, left: [] })
  })
})

describe('readD2: our own export', () => {
  const J2_D2 = `# C4 context diagram
vars: {
  c4-level: context
}
direction: right
"customer": "Customer\\n[Person]" {
  shape: c4-person
  style: {fill: "#08427b"; stroke: "#073b6f"; font-color: "#ffffff"}
}
"shop": "Online Shop\\n[Software System]" {
  style: {fill: "#1168bd"; stroke: "#0b4884"; font-color: "#ffffff"}
}
"customer" -> "shop": "Places orders in"
`

  it('reads what Drillgram wrote exactly, leaving nothing out', () => {
    expect(readD2(J2_D2)).toEqual({ diagram: d2Format.parse(J2_D2), left: [] })
  })

  it('reads a file of ours that was edited by hand as D2 in general', () => {
    const read = readD2(J2_D2.replace('[Person]', '[Robot]'))
    expect(read.diagram.elements.map((e) => [e.id, e.kind, e.name])).toEqual([
      ['customer', 'person', 'Customer'],
      ['shop', 'box', 'Online Shop'],
    ])
    expect(ends(read.diagram)).toEqual(['customer->shop'])
  })
})

/** Pieces of D2, to make texts that reach deep into the reader. */
const PIECES = [
  'a', 'b', 'C d', '"q k"', "'s'", '.', ':', ';', '\n', '{', '}', ' -> ', ' <- ', ' <-> ', ' -- ', '(a -> b)[0]', '[*]', '[1]', '*', '**', '_',
  'shape: ', 'sql_table', 'class', 'sequence_diagram', 'person', 'circle', 'style.fill: ', 'style.stroke: ', 'red', '"#abc"', 'null', 'label: ',
  'vars: {x: 1}', '${x}', '${y}', '|md ', '|', '"""', '#', 'classes: {k: {shape: oval}}', 'class: k', 'layers: {l: {a}}', '...@f', '@g',
  'near: top-center', 'text', 'constraint: primary_key', '+f(): int', 'icon: i', '&shape: circle', '[a; b]', 'direction: up',
  'layout: ', 'sequence', 'grid', 'sql-table', 'sequence-diagram', 'suspend', 'unsuspend', 'annotation: ', '***', '\\', '\\n', '\\#', 'Style.Fill: ',
  'classes.k.style.fill: red', 'vars: {m: {shape: circle}}', '${m}', 'NULL',
]

/** Statements of D2, nested: files that read, most of them, and reach every part of the reader. */
const KEYS = ['a', 'b', 'c', 'Box One', '"q.k"', 'a.b', '_.x', '*', '**', '***', 'users.id', 's.alice', 'T', 'k\\.e\\#y']
const VALUES = ['', ': Label', ': null', ': "two\\nlines"', ': |md\n  # Text\n|', ': ${v}', ': [a; b]', ': @f', ': 1', ': loop [again]', ': ref Pay', ': «create» new', ': one\\ntwo', ': ${m}', ': |md\n  ## *Head* ${v}\n|']
const SETTINGS = [
  'shape: sql_table', 'shape: class', 'shape: sequence_diagram', 'shape: person', 'shape: image', 'shape: text', 'shape: rectangle', 'style.fill: pink', 'style.fill: B4',
  'style.stroke: "#e53935"', 'style.stroke-dash: 3', 'near: top-center', 'icon: x', 'class: k', 'constraint: [primary_key; x]', 'label: alt',
  'direction: right', 'style.3d: true', 'width: 3', '+m(a int): T', '-f: int', '(a -> b)[0].style.stroke: red', '(* -> *)[*].style.stroke: blue',
  'vars: {v: 1}', 'classes: {k: {shape: oval; style.fill: blue}}', 'layers: {l: {a}}', '*: {&shape: person; style.fill: red}', 'a.style: null',
  'layout: sequence', 'shape: sequence-diagram', 'shape: sql-table', 'constraint: primary-key', 'layout: grid {columns: 2}', 'elk-layer-constraint: first',
  'annotation: hot', 'vars: {m: {shape: circle; lid}}', 'classes.k.style.fill: green', '*.class: k', '* -> a', '** -> b', 'a.SHAPE: Circle',
]
/** Settings that suspend: kept out of `statements`, whose files must show all they make. */
const SUSPENDING = ['**: suspend', '*: unsuspend', '(** -> **)[*]: suspend', '(* -> *)[*]: unsuspend', 'a: suspend', '(a -> b)[0]: unsuspend']
const statements = fc.letrec<{ block: string; statement: string }>((tie) => ({
  statement: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.tuple(fc.constantFrom(...KEYS), fc.constantFrom(...VALUES)).map(([key, value]) => `${key}${value}`),
    fc.tuple(fc.constantFrom(...KEYS), fc.constantFrom(' -> ', ' <- ', ' <-> ', ' -- '), fc.constantFrom(...KEYS), fc.constantFrom(...VALUES)).map((parts) => parts.join('')),
    fc.constantFrom(...SETTINGS),
    fc.tuple(fc.constantFrom(...KEYS), tie('block')).map(([key, block]) => `${key}: {\n${block}\n}`),
  ),
  block: fc.array(tie('statement'), { maxLength: 6 }).map((lines) => lines.join('\n')),
})).block

describe('readD2: properties', () => {
  it('throws nothing but DiagramFormatError on a line of the text, and every diagram it reads is valid', () => {
    const suspending = fc.tuple(statements, fc.array(fc.constantFrom(...SUSPENDING), { maxLength: 4 }), statements).map(([before, said, after]) => [before, ...said, after].join('\n'))
    const texts = fc.oneof(fc.string({ maxLength: 120 }), fc.array(fc.constantFrom(...PIECES), { maxLength: 40 }).map((pieces) => pieces.join('')), statements, suspending)
    fc.assert(
      fc.property(texts, (text) => {
        let read
        try {
          read = readD2(text)
        } catch (error) {
          if (!(error instanceof DiagramFormatError)) throw error
          // Where the text does not read: a line of it. A diagram the reader made wrong fails its check without one.
          expect(error.line, error.message).toBeGreaterThanOrEqual(1)
          expect(error.line).toBeLessThanOrEqual(text.split('\n').length)
          return
        }
        validateDiagram(read.diagram)
        expect(read.left.every((said) => typeof said === 'string' && said !== '')).toBe(true)
      }),
      { numRuns: 600 },
    )
  })

  it('reads a file as before when everything in it is suspended and then unsuspended', () => {
    const ARROWS = ['->', '<->', '--']
    const tail = ['**: suspend', ...ARROWS.map((arrow) => `(** ${arrow} **)[*]: suspend`), '**: unsuspend', ...ARROWS.map((arrow) => `(** ${arrow} **)[*]: unsuspend`)].join('\n')
    fc.assert(
      fc.property(statements, (text) => {
        let read
        try {
          read = readD2(text)
        } catch {
          return
        }
        expect(readD2(`${text}\n${tail}\n`)).toEqual(read)
      }),
      { numRuns: 300 },
    )
  })
})
