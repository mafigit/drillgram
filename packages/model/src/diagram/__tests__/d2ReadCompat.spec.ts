import { describe, it, expect } from 'vitest'
import { readD2 } from '../d2Read'
import { DiagramFormatError } from '../model'
import type { Diagram, DiagramElement } from '../model'
import { tidyUmlElement } from '../../uml/model'
import type { Interaction } from '../../uml/interaction'

// D2 as its own compiler reads it, in the forms d2lang.com's pages and real projects write: the
// newer keywords and spellings, suspended views, classes and globs in all their places, escapes.
// Each case was checked against D2's compiler (v0.11 and master); names are made up.

const ends = (diagram: Diagram) => diagram.relationships.map((r) => `${r.from}->${r.to}`)
const placed = (diagram: Diagram) => diagram.elements.map((e) => [e.id, e.inside])

describe('readD2: layouts and the newer keywords', () => {
  it('reads `layout: sequence` as a sequence diagram', () => {
    const read = readD2(`layout: sequence
glazer -> kiln: load
kiln -> glazer: fired {style.stroke-dash: 3}
`)
    expect(read.diagram.notation).toBe('umlSequence')
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      { id: 'glazer', kind: 'box', name: 'glazer' },
      { id: 'kiln', kind: 'box', name: 'kiln' },
    ])
    expect(read.diagram.interaction).toEqual<Interaction>({
      lifelines: [{ object: 'glazer' }, { object: 'kiln' }],
      fragments: [
        { id: 'm1', kind: 'sync', from: 'glazer', to: 'kiln', text: 'load' },
        { id: 'm2', kind: 'reply', from: 'kiln', to: 'glazer', text: 'fired' },
      ],
    })
    expect(read.left).toEqual([])
  })

  it('reads a container of `layout: sequence` or `shape: sequence-diagram` as a sequence diagram', () => {
    const whole = readD2(`studio: Firing day {
  layout: sequence
  glazer -> kiln: load
}
`)
    expect(whole.diagram.notation).toBe('umlSequence')
    expect(whole.diagram.title).toBe('Firing day')
    expect(whole.left).toEqual([])
    const among = readD2(`talk: {
  shape: sequence-diagram
  glazer -> kiln: load
}
shop
talk -> shop
`)
    expect(placed(among.diagram)).toEqual([
      ['talk', undefined],
      ['glazer', 'talk'],
      ['kiln', 'talk'],
      ['shop', undefined],
    ])
    expect(among.left).toEqual(['the order of the messages of 1 sequence diagram'])
  })

  it('counts other layouts, grids by layout or map, and ELK layer constraints, and makes no box of them', () => {
    const read = readD2(`layout: cycle
yard: {
  layout: grid {columns: 2}
  a; b; c
}
kiln: {elk-layer-constraint: first}
rack: {
  grid-map: |
    upper lower
  |
  upper; lower
}
shed: {layout: orthogonal; tool}
kiln -> yard.a
`)
    expect(placed(read.diagram)).toEqual([
      ['yard', undefined],
      ['a', 'yard'],
      ['b', 'yard'],
      ['c', 'yard'],
      ['kiln', undefined],
      ['rack', undefined],
      ['upper', 'rack'],
      ['lower', 'rack'],
      ['shed', undefined],
      ['tool', 'shed'],
    ])
    expect(ends(read.diagram)).toEqual(['kiln->a'])
    expect(read.left).toEqual(['the layout "cycle"', '1 layout of a container ("orthogonal")', '1 position', '2 grids'])
  })
})

describe('readD2: grid maps', () => {
  it('makes a box of each name in a grid map, where the map is written', () => {
    const read = readD2(`studio: {
  grid-map: |
    wheel  wheel  kiln
    glaze  _      "drying rack"
  |
  kiln: Kiln {shape: oval}
  glaze -> kiln
}
shop: {
  layout: grid {
    map: |
      till shelf
    |
  }
}
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name, e.shape, e.inside])).toEqual([
      ['studio', 'studio', undefined, undefined],
      ['wheel', 'wheel', undefined, 'studio'],
      ['kiln', 'Kiln', 'stadium', 'studio'],
      ['glaze', 'glaze', undefined, 'studio'],
      ['drying_rack', 'drying rack', undefined, 'studio'],
      ['shop', 'shop', undefined, undefined],
      ['till', 'till', undefined, 'shop'],
      ['shelf', 'shelf', undefined, 'shop'],
    ])
    expect(ends(read.diagram)).toEqual(['glaze->kiln'])
    expect(read.left).toEqual(['2 grids'])
  })
})

describe('readD2: a box named layout', () => {
  // D2 v0.11 reads layout as a name; its master refuses that. A layout keyword names a layout.
  it('reads layout as a box where it names none of D2\'s layouts, as D2 v0.11 does', () => {
    const read = readD2(`studio: {
  layout: {
    label: "Layout engine"
  }
  wheel
}
studio.wheel -> studio.layout: shapes
studio.layout -> kiln
yard: {layout: Plan of the yard}
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name, e.inside])).toEqual([
      ['studio', 'studio', undefined],
      ['layout', 'Layout engine', 'studio'],
      ['wheel', 'wheel', 'studio'],
      ['kiln', 'kiln', undefined],
      ['yard', 'yard', undefined],
      ['layout_2', 'Plan of the yard', 'yard'],
    ])
    expect(ends(read.diagram)).toEqual(['wheel->layout', 'layout->kiln'])
    expect(read.left).toEqual([])
  })
})

describe('readD2: annotations', () => {
  it('counts annotations on boxes and on connections, and makes no box of them', () => {
    const read = readD2(`kiln.annotation: runs hot
shelf: {annotation: full {shape: circle}}
kiln -> shelf: carry {annotation: slow}
(kiln -> shelf)[0].annotation: slower
kiln -> shelf: {annotation: second {near: center-left; shape: cross}}
`)
    expect(placed(read.diagram)).toEqual([
      ['kiln', undefined],
      ['shelf', undefined],
    ])
    expect(read.diagram.relationships).toEqual([
      { from: 'kiln', to: 'shelf', label: 'carry' },
      { from: 'kiln', to: 'shelf' },
    ])
    expect(read.left).toEqual(['4 annotations'])
  })
})

describe('readD2: suspend and unsuspend', () => {
  it('shows a view as D2 does: what is suspended is not shown unless unsuspended', () => {
    const read = readD2(`potter: Potter {shape: person}
studio: {
  wheel
  kiln
  wheel -> kiln: carry
}
shop: {
  till
  shelf
}
potter -> studio.wheel: throws
studio.kiln -> shop.shelf: stock
potter -> shop: sells
**: suspend
(** -> **)[*]: suspend
*: unsuspend
(* -> *)[*]: unsuspend
(studio.kiln -> shop.shelf)[0]: unsuspend
late
`)
    expect(placed(read.diagram)).toEqual([
      ['potter', undefined],
      ['studio', undefined],
      ['kiln', 'studio'],
      ['shop', undefined],
      ['shelf', 'shop'],
      ['late', undefined],
    ])
    expect(read.diagram.relationships).toEqual([
      { from: 'kiln', to: 'shelf', label: 'stock' },
      { from: 'potter', to: 'shop', label: 'sells' },
    ])
    expect(read.left).toEqual([])
  })

  it('takes the last word on a box, suspends only what a glob finds then, and drops the connections of a suspended box', () => {
    const read = readD2(`a -> b
b: suspend
c: suspend
c: unsuspend
d: unsuspend
d: SUSPEND
e
*: suspend
f
`)
    expect(placed(read.diagram)).toEqual([['f', undefined]])
    expect(read.diagram.relationships).toEqual([])
  })

  it('unsuspends by a filter on a class among the classes a box has', () => {
    const read = readD2(`kiln: {class: [hot; shared]}
shelf: {class: cold}
shop: {class: [shared]}
kiln -> shop: stock
kiln -> shelf
**: suspend
**: unsuspend {
  &class: shared
}
yard: {class: [hot; tidy]}
*: {&class: tidy; style.fill: red}
`)
    expect(read.diagram.elements.map((e) => [e.id, e.fill])).toEqual([
      ['kiln', undefined],
      ['shop', undefined],
      ['yard', 'red'],
    ])
    expect(ends(read.diagram)).toEqual(['kiln->shop'])
  })

  it('unsuspends the connections a filter on their ends or label names, and their ends', () => {
    const read = readD2(`shops: {
  mill
  forge
  kiln
  mill -> kiln: rivals
}
crafters: {
  ada
  bo
}
crafters -> shops: visit
crafters.ada -> shops.mill: buys
crafters.ada -> shops.forge: avoids
crafters.bo -> shops.kiln: buys
crafters.bo -> shops.mill: buys
**: suspend
(** -> **)[*]: suspend
(** -> **)[*]: unsuspend {
  &dst: shops.kiln
}
(** -> **)[*]: unsuspend {
  &label: avoids
}
`)
    expect(placed(read.diagram)).toEqual([
      ['shops', undefined],
      ['mill', 'shops'],
      ['forge', 'shops'],
      ['kiln', 'shops'],
      ['crafters', undefined],
      ['ada', 'crafters'],
      ['bo', 'crafters'],
    ])
    expect(read.diagram.relationships).toEqual([
      { from: 'mill', to: 'kiln', label: 'rivals' },
      { from: 'ada', to: 'forge', label: 'avoids' },
      { from: 'bo', to: 'kiln', label: 'buys' },
    ])
  })

  it('filters by level, by being connected, and by the key of a box without a label', () => {
    const read = readD2(`potter -> studio: works in
studio: {
  wheel -> kiln: feeds
  shelf
}
market
**: suspend
(** -> **)[*]: suspend
**: unsuspend {
  &level: 0
}
(** -> **)[*]: unsuspend {
  &src.level: 0
  &dst.level: 0
}
*: {&connected: true; style.fill: red}
*: {&label: market; shape: circle}
`)
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      { id: 'potter', kind: 'box', name: 'potter', fill: 'red' },
      { id: 'studio', kind: 'box', name: 'studio', fill: 'red' },
      { id: 'market', kind: 'box', name: 'market', shape: 'circle' },
    ])
    expect(read.diagram.relationships).toEqual([{ from: 'potter', to: 'studio', label: 'works in' }])
    expect(read.left).toEqual([])
  })

  it('refuses suspend as a setting or on a connection made in the same statement, as D2 does', () => {
    expect(() => readD2('a.label: suspend\n')).toThrow(/suspend/)
    expect(() => readD2('a -> b: unsuspend\n')).toThrow(/suspend/)
  })
})

describe('readD2: classes in all their places', () => {
  it('reads a class named by the first key of a dotted path, and one built up by several statements', () => {
    const read = readD2(`classes.hot.style: {fill: red}
classes.hot.shape: circle
classes: { cold.style.fill: blue }
oven.class: hot
freezer.class: cold
`)
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      { id: 'oven', kind: 'box', name: 'oven', shape: 'circle', fill: 'red' },
      { id: 'freezer', kind: 'box', name: 'freezer', fill: 'blue' },
    ])
    expect(read.left).toEqual([])
  })

  it('applies a class a glob gives, over what other globs give and under what a box says itself', () => {
    const read = readD2(`classes: {
  hot: {style.fill: red; shape: circle}
  faint: {style.stroke-dash: 3}
}
*.style.fill: green
oven*.class: hot
(* -> *)[*].class: faint
oven1
oven2: {style.fill: blue}
shed
oven1 -> shed
`)
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      { id: 'oven1', kind: 'box', name: 'oven1', shape: 'circle', fill: 'red' },
      { id: 'oven2', kind: 'box', name: 'oven2', shape: 'circle', fill: 'blue' },
      { id: 'shed', kind: 'box', name: 'shed', fill: 'green' },
    ])
    expect(read.diagram.relationships).toEqual([{ from: 'oven1', to: 'shed', line: 'dashed' }])
    expect(read.left).toEqual([])
  })
})

describe('readD2: globs on connections', () => {
  it('filters by a key that is no setting, as the label of the box of that key, and by a block string', () => {
    const read = readD2(`c: {tier: gold}
d: {tier: {label: silver}}
*: {&tier: gold; style.fill: red}
*: {&style.fill: |md red|; shape: hexagon}
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name, e.shape, e.fill])).toEqual([
      ['c', 'c', 'hexagon', 'red'],
      ['tier', 'gold', undefined, undefined],
      ['d', 'd', undefined, undefined],
      ['tier_2', 'silver', undefined, undefined],
    ])
    expect(read.left).toEqual([])
  })

  it('filters connections by their ends: by the box, or by what the box says', () => {
    const read = readD2(`a: {shape: circle; style.fill: blue}
b: {style.fill: red}
c: {shape: diamond; style.fill: green}
(* -> *)[*]: {
  &src.style.fill: blue
  style.stroke-dash: 3
}
(* -> *)[*]: {
  &dst.shape: diamond
  style.stroke: red
}
(* -> *)[*]: {
  &src: b
  label: from b
}
a -> b
b -> c
a -> c
`)
    expect(read.diagram.relationships).toEqual([
      { from: 'a', to: 'b', line: 'dashed' },
      { from: 'b', to: 'c', label: 'from b', colour: 'red' },
      { from: 'a', to: 'c', colour: 'red', line: 'dashed' },
    ])
    expect(read.left).toEqual([])
  })

  // In the order they are made: D2's compiler lists q -> r last, an order that means nothing.
  it('connects the boxes made after a glob of connections, as they are made', () => {
    const read = readD2(`hub
(* -> hub)[*]: feeds
* -> hub
spoke1
q -> r
spoke2
`)
    expect(read.diagram.relationships).toEqual([
      { from: 'spoke1', to: 'hub', label: 'feeds' },
      { from: 'q', to: 'hub', label: 'feeds' },
      { from: 'r', to: 'hub', label: 'feeds' },
      { from: 'q', to: 'r' },
      { from: 'spoke2', to: 'hub', label: 'feeds' },
    ])
  })

  it('applies a glob to the boxes made later only while the block it is written in is read', () => {
    const read = readD2(`yard: {kiln; * -> out; *.style.fill: red}
yard: {late}
`)
    expect(read.diagram.elements.map((e) => [e.id, e.fill])).toEqual([
      ['yard', undefined],
      ['kiln', 'red'],
      ['out', 'red'],
      ['late', undefined],
    ])
    expect(ends(read.diagram)).toEqual(['kiln->out'])
  })

  it('reaches with ** in a connection only boxes with no boxes inside, and reads *** as **', () => {
    const read = readD2(`yard: {kiln: {pot}; shelf}
hub
** -> hub
**.kiln -> hub
`)
    expect(ends(read.diagram)).toEqual(['pot->hub', 'shelf->hub'])
    const global = readD2(`yard: {kiln: {pot}}
hub
*** -> hub
***.style.fill: red
`)
    expect(ends(global.diagram)).toEqual(['pot->hub'])
    expect(global.diagram.elements.map((e) => e.fill)).toEqual(['red', 'red', 'red', 'red'])
    expect(global.left).toEqual([])
  })
})

// D2 master's connections with a connection at an end, `(a -> b)[0] -> c`, as its compiler reads
// them (master 272597b): the connection named is found once the whole board is read, a glob never
// names one, and the end after it is a box. Drillgram has no connection to a connection: it counts
// each, and keeps the box at its other end, which D2 makes.
describe('readD2: connections to connections', () => {
  const refusal = (text: string) => {
    try {
      readD2(text)
    } catch (error) {
      expect(error).toBeInstanceOf(DiagramFormatError)
      return { line: (error as DiagramFormatError).line, message: (error as Error).message }
    }
    throw new Error('expected a refusal')
  }

  it('counts each connection to a connection, from one, both ways and in a container, and keeps the boxes at their other ends', () => {
    const read = readD2(`oven -> shelf: cools
timer -> (oven -> shelf)[0]: rings
(oven -> shelf)[0] -> crate: packs
(oven -> shelf)[0] <- clerk
basket.(dough -> tin)[0] -- (oven -> shelf)[0]: {label: then; style.stroke-dash: 3}
basket: {dough -> tin}
`)
    expect(placed(read.diagram)).toEqual([
      ['oven', undefined],
      ['shelf', undefined],
      ['timer', undefined],
      ['crate', undefined],
      ['clerk', undefined],
      ['basket', undefined],
      ['dough', 'basket'],
      ['tin', 'basket'],
    ])
    expect(read.diagram.relationships).toEqual([{ from: 'oven', to: 'shelf', label: 'cools' }, { from: 'dough', to: 'tin' }])
    expect(read.left).toEqual(['4 connections to connections'])
  })

  it('reads a chain through a connection, and one named, restyled, taken away or suspended as D2 does', () => {
    const read = readD2(`flour -> bowl
scale -> (flour -> bowl)[0] -> jar: weighs
((flour -> bowl)[0] -> jar)[0].style.stroke: red
(scale -> (flour -> bowl)[0])[0]: null
spoon -> (flour -> bowl)[0]
spoon: null
(flour -> bowl)[0] -> sieve: {style.opacity: 0.5}
((flour -> bowl)[0] -> sieve)[0]: suspend
`)
    expect(placed(read.diagram).map(([id]) => id)).toEqual(['flour', 'bowl', 'scale', 'jar', 'sieve'])
    expect(read.diagram.relationships).toEqual([{ from: 'flour', to: 'bowl' }])
    expect(read.left).toEqual(['1 connection to a connection'])
  })

  it('refuses what D2 refuses: a connection named that is not there once all is read, the same at both ends, a glob, a label or arrowhead as an end', () => {
    expect(refusal('kettle -> cup\nspoon -> (kettle -> cup)[1]\n')).toEqual({ line: 2, message: 'No connection (kettle -> cup)[1] to refer to' })
    expect(refusal('kettle -> cup\nspoon -> (kettle -> cup)[0]\n(kettle -> cup)[0]: null\n')).toEqual({ line: 2, message: 'No connection (kettle -> cup)[0] to refer to' })
    expect(refusal('kettle -> cup\n((kettle -> cup)[0] -> spoon)[0].style.stroke: red\n').line).toBe(2)
    expect(refusal('kettle -> cup\n(kettle -> cup)[0] -> (cup <- kettle)[0]\n').line).toBe(2)
    expect(refusal('kettle -> cup\n* -> (kettle -> cup)[0]\n').line).toBe(2)
    expect(refusal('kettle -> cup\nspoon -> (kettle -> cup)[*]\n').line).toBe(2)
    expect(refusal('kettle -> cup\n(kettle -> cup)[0].label -> spoon\n').line).toBe(2)
    expect(refusal('kettle -> cup\n(kettle -> cup)[0].target-arrowhead -> spoon\n').line).toBe(2)
  })

  it('reads a connection named before it is made, as D2 finds it once the whole board is read', () => {
    const read = readD2('spoon -> (kettle -> cup)[0]\nkettle -> cup\n')
    expect(placed(read.diagram).map(([id]) => id)).toEqual(['spoon', 'kettle', 'cup'])
    expect(read.left).toEqual(['1 connection to a connection'])
  })
})

describe('readD2: the hyphenated names of shapes and constraints', () => {
  it('reads sql-table, stored-data, primary-key and foreign-key, in any case, and lands a connection between columns on the tables', () => {
    const read = readD2(`potters: {
  shape: sql-table
  id: int {constraint: primary-key}
  studio: int {constraint: [foreign-key; unique]}
}
studios: {shape: SQL_Table; id: int {constraint: primary_key}}
archive: {shape: stored-data}
ledger: {shape: Stored_Data}
potters.studio -> studios.id
`)
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      {
        id: 'potters',
        kind: 'box',
        name: 'potters',
        shape: 'table',
        columns: [
          { name: 'id', type: 'int', key: 'primary' },
          { name: 'studio', type: 'int', key: 'foreign' },
        ],
      },
      { id: 'studios', kind: 'box', name: 'studios', shape: 'table', columns: [{ name: 'id', type: 'int', key: 'primary' }] },
      { id: 'archive', kind: 'box', name: 'archive', shape: 'storedData' },
      { id: 'ledger', kind: 'box', name: 'ledger', shape: 'storedData' },
    ])
    expect(read.diagram.relationships).toEqual([{ from: 'potters', to: 'studios' }])
    expect(read.left).toEqual(['the columns at the ends of 1 connection', '1 column constraint ("unique")'])
  })
})

describe('readD2: escapes in text without quotes', () => {
  it('decodes escapes in values and keys without quotes as D2 does', () => {
    const read = readD2(`kiln: Kiln\\nHot side
quote: Say \\"hi\\"
slash: back\\\\slash
hash: Room \\#4
tab: a\\tb
other: a\\qb
semi: one\\; two
brace: x\\{y\\}
dot\\.ted: k
key\\#1: v
spaced key\\nline: w
cls: {
  shape: class
  \\#secret: int
  +open: int
}
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name, e.description])).toEqual([
      ['kiln', 'Kiln', 'Hot side'],
      ['quote', 'Say "hi"', undefined],
      ['slash', 'back\\slash', undefined],
      ['hash', 'Room #4', undefined],
      ['tab', 'a\tb', undefined],
      ['other', 'aqb', undefined],
      ['semi', 'one; two', undefined],
      ['brace', 'x{y}', undefined],
      ['dot_ted', 'k', undefined],
      ['key_1', 'v', undefined],
      ['spaced_key_line', 'w', undefined],
      ['cls', 'cls', undefined],
    ])
    expect(read.diagram.elements.at(-1)!.uml).toEqual(
      tidyUmlElement({
        metaclass: 'Class',
        attributes: [
          { name: 'secret', type: 'int', visibility: 'protected' },
          { name: 'open', type: 'int', visibility: 'public' },
        ],
      }),
    )
    expect(read.left).toEqual([])
  })
})

describe('readD2: vars', () => {
  it('reads a map variable given as the value of a box as a spread into it', () => {
    const read = readD2(`vars: {
  pot: {shape: circle; lid}
  vase: {label: Tall vase; shape: hexagon}
}
jar: \${pot}
urn: \${pot} {style.fill: red}
amphora: \${vase}
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name, e.shape, e.fill, e.inside])).toEqual([
      ['jar', 'jar', 'circle', undefined, undefined],
      ['lid', 'lid', undefined, undefined, 'jar'],
      ['urn', 'urn', 'circle', 'red', undefined],
      ['lid_2', 'lid', undefined, undefined, 'urn'],
      ['amphora', 'Tall vase', 'hexagon', undefined, undefined],
    ])
    expect(read.left).toEqual([])
  })

  it('puts the vars declared into block strings and leaves any other ${…} as written', () => {
    const read = readD2(`vars: {who: Potter}
note: |md
  # By \${who}
|
code: |js
  \`\${count} pots\` by \${who}
|
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name])).toEqual([
      ['note', 'By Potter'],
      ['code', '`${count} pots` by Potter'],
    ])
  })

  it('says that a map variable stands alone, not inside a text', () => {
    expect(() => readD2('vars: {pot: {shape: circle}}\njar: Jar ${pot}\n')).toThrow(/pot/)
  })
})

describe('readD2: smaller losses', () => {
  it('reads keywords and null in any case, as D2 does', () => {
    const read = readD2(`a.Style.Fill: red
b.SHAPE: circle
c
c: NULL
d.Label: Dee
e: {Shape: Hexagon}
`)
    expect(read.diagram.elements).toEqual<DiagramElement[]>([
      { id: 'a', kind: 'box', name: 'a', fill: 'red' },
      { id: 'b', kind: 'box', name: 'b', shape: 'circle' },
      { id: 'd', kind: 'box', name: 'Dee' },
      { id: 'e', kind: 'box', name: 'e', shape: 'hexagon' },
    ])
    expect(read.left).toEqual([])
  })

  it('names a box of markdown by its first heading, or its first line, without the markup', () => {
    const read = readD2(`intro: |md
  ## Fraud **Detection**
  Every payment is checked twice.
|
plain: |md
  A [linked](https://example.org) _word_ in \`code\`
  second line
|
lead: |md
  Some words first
  # The heading
|
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name, e.description])).toEqual([
      ['intro', 'Fraud Detection', 'Every payment is checked twice.'],
      ['plain', 'A linked word in code', 'second line'],
      ['lead', 'The heading', 'Some words first'],
    ])
  })

  it('keeps an empty label empty, and counts a class member without a name', () => {
    const read = readD2(`x: ""
y: {label: ""}
Figure: {
  shape: class
  -num: int
  "": int
}
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name])).toEqual([
      ['x', ''],
      ['y', ''],
      ['Figure', 'Figure'],
    ])
    expect(read.diagram.elements[2]!.uml).toEqual(tidyUmlElement({ metaclass: 'Class', attributes: [{ name: 'num', type: 'int', visibility: 'private' }] }))
    expect(read.left).toEqual(['1 class member without a name'])
  })

  it('lands a message to a group of a sequence diagram on a box of that group', () => {
    const read = readD2(`shape: sequence_diagram
a -> b: hi
odd: {
  a -> b: again
}
a -> odd: poke
`)
    expect(read.diagram.elements.map((e) => [e.id, e.name])).toEqual([
      ['a', 'a'],
      ['b', 'b'],
      ['odd', 'odd'],
    ])
    expect(read.diagram.relationships).toEqual([
      { from: 'a', to: 'b', label: 'hi' },
      { from: 'a', to: 'b', label: 'again' },
      { from: 'a', to: 'odd', label: 'poke' },
    ])
    expect(read.left).toEqual(['1 group of messages', 'the order of the messages of 1 sequence diagram'])
  })
})

describe('readD2: the words of the report', () => {
  it('counts a note with a shape once, as a note', () => {
    const whole = readD2(`shape: sequence_diagram
shop -> bank: pay
shop.note: {shape: page; label: Sends a receipt}
`)
    expect(whole.left).toEqual(['1 note'])
    const among = readD2(`x: {shape: sequence_diagram; shop -> bank: pay; shop.note: {shape: page; label: Sends a receipt}}
y
`)
    expect(among.left).toEqual(['1 note', 'the order of the messages of 1 sequence diagram'])
  })

  it('says the back arrows of two-way connections plainly', () => {
    expect(readD2('a <-> b\n').left).toEqual(['the back arrow of 1 two-way connection'])
    expect(readD2('a <-> b\nc <-> d\n').left).toEqual(['the back arrows of 2 two-way connections'])
  })

  it('says what a glob it does not apply would set', () => {
    const read = readD2(`a -> b
*: {&style.fill: null; shape: circle}
(* -> *)[*]: {&label: null; style.stroke: red}
`)
    expect(read.left).toEqual(['2 globs with filters Drillgram does not read (setting "shape", "style.stroke")'])
  })
})
