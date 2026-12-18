import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { readMermaidC4 } from '../mermaidC4Read'
import { mermaidFormat, writableAsMermaid } from '../mermaid'
import { CONTRACT_DIAGRAMS } from '../contract'
import { DiagramFormatError, validateDiagram } from '../model'
import type { Diagram, DiagramElement, ElementKind } from '../model'
import { readMermaidC4 as exported } from '../../index'

// Mermaid C4 written anywhere (mermaid.js.org/syntax/c4.html), read true to its input: what the
// file says is kept where Drillgram has a place for it, the rest is listed in `left`, counted.
// The examples follow those of Mermaid's documentation, retyped in names of our own.

const lines = (...text: string[]) => text.join('\n') + '\n'

function errorOf(read: () => unknown): DiagramFormatError {
  try {
    read()
  } catch (error) {
    expect(error).toBeInstanceOf(DiagramFormatError)
    return error as DiagramFormatError
  }
  throw new Error('expected a DiagramFormatError')
}

describe('readMermaidC4', () => {
  it('is exported from the package', () => {
    expect(exported).toBe(readMermaidC4)
  })

  it('reads a context diagram with an enterprise boundary, nested boundaries as frames and every kind of relationship', () => {
    const read = readMermaidC4(
      lines(
        'C4Context',
        '  title Context of the Harbour Library',
        '  Enterprise_Boundary(town, "Town of Brookmere") {',
        '    Person(reader, "Reader", "Borrows books.")',
        '    System(catalogue, "Catalogue", "Lists what the library holds.")',
        '    Person_Ext(visitor, "Visitor")',
        '    System_Boundary(lending, "Lending") {',
        '      System(loans, "Loans", "Tracks who has what.")',
        '      SystemDb_Ext(archive, "Archive", "Old records.")',
        '    }',
        '    Boundary(depot, "Depot", "boundary") {',
        '      SystemQueue(requests, "Requests", "Holds waiting.")',
        '    }',
        '  }',
        '  BiRel(reader, catalogue, "Searches")',
        '  Rel_Back(visitor, catalogue, "Shows the opening hours to")',
        '  Rel_D(catalogue, loans, "Asks")',
        '  Rel(loans, archive, "Moves old loans to", $link="https://example.org/loans")',
        '  Rel_R(loans, requests, "Queues holds in", $tags="slow")',
        '  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")',
      ),
    )
    expect(read.diagram).toEqual({
      level: 'context',
      title: 'Context of the Harbour Library',
      elements: [
        { id: 'reader', kind: 'person', name: 'Reader', description: 'Borrows books.' },
        { id: 'catalogue', kind: 'softwareSystem', name: 'Catalogue', description: 'Lists what the library holds.' },
        { id: 'visitor', kind: 'person', name: 'Visitor', external: true },
        { id: 'loans', kind: 'softwareSystem', name: 'Loans', description: 'Tracks who has what.' },
        { id: 'archive', kind: 'softwareSystem', name: 'Archive', description: 'Old records.', external: true, shape: 'cylinder' },
        { id: 'requests', kind: 'softwareSystem', name: 'Requests', description: 'Holds waiting.', shape: 'queue' },
      ],
      relationships: [
        { from: 'reader', to: 'catalogue', label: 'Searches' },
        { from: 'catalogue', to: 'visitor', label: 'Shows the opening hours to' },
        { from: 'catalogue', to: 'loans', label: 'Asks' },
        { from: 'loans', to: 'archive', label: 'Moves old loans to' },
        { from: 'loans', to: 'requests', label: 'Queues holds in' },
      ],
      // A boundary inside a frame stays a frame of its own there: a boundary of ours stands on the view itself.
      frames: [
        { id: 'town', name: 'Town of Brookmere', members: ['reader', 'catalogue', 'visitor'] },
        { id: 'lending', name: 'Lending', parent: 'town', members: ['loans', 'archive'] },
        { id: 'depot', name: 'Depot', parent: 'town', members: ['requests'] },
      ],
    })
    expect(read.left).toEqual([
      '2 directions of relationships',
      '1 two-way relationship drawn one way',
      '3 kinds of boundaries drawn as frames',
      '1 link',
      '1 tag with no style',
      '1 layout setting',
    ])
    validateDiagram(read.diagram)
  })

  it('reads a container diagram with databases, queues, named arguments and the boundary', () => {
    const read = readMermaidC4(
      lines(
        'C4Container',
        'title Containers of the Harbour Library',
        'Person(reader, Reader, "Borrows books", $tags="member")',
        'System_Ext(mail, "Mail Relay", "Sends reminders")',
        'Container_Boundary(app, "Lending App") {',
        '  Container(web, "Web Shelf", "TypeScript, Vue", "Lets readers find books")',
        '  Container(api, "Loan API", $descr="Lends and returns", $techn="Go")',
        '  ContainerDb(db, "Loan Store", "PostgreSQL", "Holds loans")',
        '  ContainerQueue(queue, "Reminder Queue", "NATS", "Due dates waiting to be sent")',
        '  ContainerDb_Ext(legacy, "Old Ledger", "COBOL files")',
        '}',
        'Rel(reader, web, "Uses", "HTTPS")',
        'Rel(web, api, "Calls", "JSON/HTTPS", "Every search and loan")',
        'Rel_Back(db, api, "Reads from and writes to", "SQL")',
        'Rel(api, queue, "Puts due dates on", $sprite="nats")',
        'Rel_U(mail, queue, "Takes reminders from")',
        'UpdateRelStyle(reader, web, $offsetY="60", $offsetX="90")',
      ),
    )
    expect(read.diagram).toEqual({
      level: 'container',
      title: 'Containers of the Harbour Library',
      elements: [
        { id: 'reader', kind: 'person', name: 'Reader', description: 'Borrows books' },
        { id: 'mail', kind: 'softwareSystem', name: 'Mail Relay', description: 'Sends reminders', external: true },
        { id: 'web', kind: 'container', name: 'Web Shelf', technology: 'TypeScript, Vue', description: 'Lets readers find books' },
        { id: 'api', kind: 'container', name: 'Loan API', technology: 'Go', description: 'Lends and returns' },
        { id: 'db', kind: 'container', name: 'Loan Store', technology: 'PostgreSQL', description: 'Holds loans', shape: 'cylinder' },
        { id: 'queue', kind: 'container', name: 'Reminder Queue', technology: 'NATS', description: 'Due dates waiting to be sent', shape: 'queue' },
        { id: 'legacy', kind: 'container', name: 'Old Ledger', technology: 'COBOL files', external: true, shape: 'cylinder' },
      ],
      relationships: [
        { from: 'reader', to: 'web', label: 'Uses', technology: 'HTTPS' },
        { from: 'web', to: 'api', label: 'Calls', technology: 'JSON/HTTPS' },
        { from: 'api', to: 'db', label: 'Reads from and writes to', technology: 'SQL' },
        { from: 'api', to: 'queue', label: 'Puts due dates on' },
        { from: 'mail', to: 'queue', label: 'Takes reminders from' },
      ],
      boundary: { id: 'app', kind: 'container', name: 'Lending App', members: ['web', 'api', 'db', 'queue', 'legacy'] },
    })
    expect(read.left).toEqual([
      '1 direction of a relationship',
      '1 description of a relationship',
      '1 sprite',
      '1 tag with no style',
      '1 offset of a label',
    ])
  })

  it('keeps the styles of elements and relationships, by tag and by name, as fills, colours and dashes', () => {
    const read = readMermaidC4(
      lines(
        'C4Context',
        '  AddElementTag("legacy", $bgColor="#f4a6a6", $fontColor="white", $borderColor="#990000")',
        '  AddElementTag(planned, $borderColor="lightblue", $shape="EightSidedShape()")',
        '  AddRelTag("async", $lineColor="green", $lineStyle="DashedLine()")',
        '  AddRelTag("audit", $textColor="grey", $lineStyle="DottedLine()")',
        '  Person(clerk, "Clerk")',
        '  System(ledger, "Ledger", $tags="legacy+v2")',
        '  System(forecast, "Forecast", $tags="planned")',
        '  System(inbox, "Inbox")',
        '  Rel(clerk, ledger, "Books in")',
        '  Rel(ledger, forecast, "Feeds", $tags="async")',
        '  Rel(ledger, inbox, "Copies to", $tags="audit")',
        '  UpdateElementStyle(inbox, $bgColor="lightgreen", $shadowing="true", $shape="RoundedBoxShape()")',
        '  UpdateElementStyle(clerk, $bgColor="Yellow", $shape="EightSidedShape()")',
        '  UpdateRelStyle(clerk, ledger, $lineColor="#1d4ed8", $textColor="blue")',
      ),
    )
    expect(read.diagram.elements).toEqual([
      { id: 'clerk', kind: 'person', name: 'Clerk', fill: 'yellow' },
      { id: 'ledger', kind: 'softwareSystem', name: 'Ledger', fill: 'red' },
      // The border's colour, where there is no background.
      { id: 'forecast', kind: 'softwareSystem', name: 'Forecast', fill: 'blue', shape: 'octagon' },
      { id: 'inbox', kind: 'softwareSystem', name: 'Inbox', fill: 'green' },
    ])
    expect(read.diagram.relationships).toEqual([
      { from: 'clerk', to: 'ledger', label: 'Books in', colour: 'blue' },
      { from: 'ledger', to: 'forecast', label: 'Feeds', colour: 'green', line: 'dashed' },
      { from: 'ledger', to: 'inbox', label: 'Copies to', line: 'dotted' },
    ])
    expect(read.left).toEqual([
      '1 border colour',
      '3 font colours',
      '1 shadow',
      '2 shapes it has no place for',
      '1 tag with no style',
    ])
  })

  it('reads a dynamic diagram as the diagram of its parts, each step numbered in its label, and says so', () => {
    const read = readMermaidC4(
      lines(
        'C4Dynamic',
        '  title Returning a book',
        '  Container(kiosk, "Return Kiosk", "Kotlin")',
        '  Container_Boundary(api, "Loan API") {',
        '    Component(scanner, "Scan Handler", "Go")',
        '    Component(writer, "Ledger Writer", "Go")',
        '  }',
        '  ContainerDb(store, "Loan Store", "PostgreSQL")',
        '  RelIndex(1, kiosk, scanner, "Sends the barcode to", "JSON/HTTPS")',
        '  RelIndex(2, scanner, writer, "Closes the loan with")',
        '  RelIndex(3, writer, store, "Writes the return to", "SQL")',
      ),
    )
    expect(read.diagram).toEqual({
      level: 'component',
      title: 'Returning a book',
      elements: [
        { id: 'kiosk', kind: 'container', name: 'Return Kiosk', technology: 'Kotlin' },
        { id: 'scanner', kind: 'component', name: 'Scan Handler', technology: 'Go' },
        { id: 'writer', kind: 'component', name: 'Ledger Writer', technology: 'Go' },
        { id: 'store', kind: 'container', name: 'Loan Store', technology: 'PostgreSQL', shape: 'cylinder' },
      ],
      relationships: [
        { from: 'kiosk', to: 'scanner', label: '1: Sends the barcode to', technology: 'JSON/HTTPS' },
        { from: 'scanner', to: 'writer', label: '2: Closes the loan with' },
        { from: 'writer', to: 'store', label: '3: Writes the return to', technology: 'SQL' },
      ],
      boundary: { id: 'api', kind: 'container', name: 'Loan API', members: ['scanner', 'writer'] },
    })
    expect(read.left).toEqual(['that it is a dynamic diagram (read as a component diagram)'])
    expect(readMermaidC4('C4Dynamic\n  System(a, "A")\n').left).toEqual(['that it is a dynamic diagram (read as a context diagram)'])
  })

  it('reads a deployment diagram with Node, its braces on the line and directions of relationships', () => {
    const read = readMermaidC4(
      lines(
        'C4Deployment',
        '  title Deployment of the Harbour Library',
        '  Boundary(homes, "Homes") {',
        '    Deployment_Node(phone, "Reader\'s phone", "Android or iOS"){',
        '      Container(app, "Library App", "Flutter")',
        '    }',
        '  }',
        '  Deployment_Node(dc, "Town data centre", "Racks"){',
        '    Node(vm, "lend-vm", "Debian", "Runs the API [x3]"){',
        '      Container(api, "Loan API", "Go")',
        '    }',
        '    Node_R(dbvm, "lend-db", "Debian") {',
        '      ContainerDb(db, "Loan Store", "PostgreSQL")',
        '    }',
        '  }',
        '  Rel(app, api, "Calls", "HTTPS")',
        '  Rel_U(api, db, "Reads from")',
      ),
    )
    expect(read.diagram.elements).toEqual([
      { id: 'phone', kind: 'deploymentNode', name: "Reader's phone", technology: 'Android or iOS' },
      { id: 'app', kind: 'container', name: 'Library App', technology: 'Flutter', inside: 'phone' },
      { id: 'dc', kind: 'deploymentNode', name: 'Town data centre', technology: 'Racks' },
      { id: 'vm', kind: 'deploymentNode', name: 'lend-vm', technology: 'Debian', description: 'Runs the API', instances: '3', inside: 'dc' },
      { id: 'api', kind: 'container', name: 'Loan API', technology: 'Go', inside: 'vm' },
      { id: 'dbvm', kind: 'deploymentNode', name: 'lend-db', technology: 'Debian', inside: 'dc' },
      { id: 'db', kind: 'container', name: 'Loan Store', technology: 'PostgreSQL', shape: 'cylinder', inside: 'dbvm' },
    ])
    expect(read.diagram.level).toBe('deployment')
    // The import draws no frame on a deployment diagram: its nodes are what frames it.
    expect(read.diagram.frames).toBeUndefined()
    expect(read.left).toEqual(['1 direction of a relationship', '1 boundary in a deployment diagram'])
  })

  it('keeps a system boundary around a container boundary as the boundary around (J96)', () => {
    const read = readMermaidC4(
      lines(
        'C4Component',
        'System_Boundary(library, "Library") {',
        '  Container(web, "Web Shelf")',
        '  Container_Boundary(api, "Loan API") {',
        '    Component(scanner, "Scan Handler")',
        '  }',
        '}',
        'Rel(web, scanner, "Calls")',
      ),
    )
    expect(read.diagram.boundary).toEqual({ id: 'api', kind: 'container', name: 'Loan API', members: ['scanner'] })
    expect(read.diagram.enclosing).toEqual({ id: 'library', kind: 'softwareSystem', name: 'Library', members: ['web'] })
    expect(read.diagram.frames).toBeUndefined()
    expect(read.left).toEqual([])
  })

  it('makes any further boundary a frame, and counts what has no place', () => {
    const read = readMermaidC4(
      lines(
        'C4Container',
        'System_Boundary(one, "One") {',
        '  Container(a, "A", $link="https://example.org/a")',
        '}',
        'Container_Boundary(two, "Two", $link="https://example.org/two") {',
        '  Container(b, "B", $sprite="db")',
        '  Rel(b, a, "Asks")',
        '}',
        'Boundary(three, "Three") {',
        '}',
        'Rel(a, two, "Feeds")',
        'Rel(a, one, "Belongs to")',
        'UpdateElementStyle(two, $borderColor="red")',
        'UpdateElementStyle(nothing, $bgColor="red")',
        'UpdateRelStyle(a, b, $lineColor="red")',
        'SHOW_LEGEND()',
        'Lay_R(a, b)',
        'accTitle: The library',
        'accDescr: Two boxes',
      ),
    )
    expect(read.diagram.boundary).toEqual({ id: 'one', kind: 'softwareSystem', name: 'One', members: ['a'] })
    expect(read.diagram.frames).toEqual([
      { id: 'two', name: 'Two', colour: 'red', members: ['b'] },
      { id: 'three', name: 'Three', members: [] },
    ])
    expect(read.diagram.relationships).toEqual([
      { from: 'b', to: 'a', label: 'Asks' },
      { from: 'a', to: 'one', label: 'Belongs to' },
    ])
    expect(read.left).toEqual([
      '1 relationship to or from a frame',
      '1 kind of boundary drawn as a frame',
      '1 empty boundary',
      '1 sprite',
      '2 links',
      '2 styles for what the diagram does not have',
      '1 layout hint',
      'the legend',
      'the accessible title',
      'the accessible description',
    ])
    validateDiagram(read.diagram)
  })

  it('counts directions, descriptions, colours and settings it cannot keep', () => {
    const read = readMermaidC4(
      lines(
        '---',
        'title: From the top',
        'config:',
        '  theme: forest',
        '---',
        '%%{init: {"theme": "dark"}}%%',
        'C4Context',
        'Person(a, "A")',
        'System(b, "B", $type="Store", $sprite="x")',
        'Rel_Left(a, b, "Uses", "HTTPS", "Daily")',
        'Rel_Right(b, a, "Answers")',
        'BiRel_U(a, b, "Talks")',
        'UpdateElementStyle(b, $bgColor="something", $techn="Old", $legendText="Store")',
        'UpdateRelStyle(a, b, $lineColor="nonsense")',
        'AddRelTag(bold, $lineStyle="BoldLine()")',
        'Rel(b, a, "Shouts", $tags="bold")',
        'UpdateLayoutConfig($c4ShapeInRow="2")',
        'LAYOUT_LEFT_RIGHT()',
      ),
    )
    expect(read.diagram.title).toBe('From the top')
    expect(read.diagram.elements).toEqual([
      { id: 'a', kind: 'person', name: 'A' },
      { id: 'b', kind: 'softwareSystem', name: 'B' },
    ])
    expect(read.left).toEqual([
      '3 directions of relationships',
      '1 two-way relationship drawn one way',
      '1 description of a relationship',
      '1 bold line',
      '2 colours it could not read',
      '1 technology of a style',
      '1 legend text',
      '1 sprite',
      '2 layout settings',
      "2 settings of Mermaid's",
      '1 argument it has no place for ($type)',
    ])
  })

  it('reads what Drillgram writes exactly as the strict reader does, leaving nothing out', () => {
    const written: Diagram[] = [
      ...CONTRACT_DIAGRAMS,
      {
        level: 'component',
        title: 'Inside the Loan API',
        elements: [
          { id: 'web', kind: 'container', name: 'Web Shelf', technology: 'Vue' },
          { id: 'scanner', kind: 'component', name: 'Scan Handler', technology: 'Go', description: 'Reads barcodes' },
          { id: 'mail', kind: 'softwareSystem', name: 'Mail', external: true },
        ],
        relationships: [{ from: 'web', to: 'scanner', label: 'Calls', technology: 'HTTPS' }, { from: 'scanner', to: 'mail' }],
        boundary: { id: 'api', kind: 'container', name: 'Loan API', members: ['scanner'] },
        enclosing: { id: 'library', kind: 'softwareSystem', name: 'Library', members: ['web'] },
      },
      { level: 'container', elements: [], relationships: [], boundary: { id: 'empty', kind: 'softwareSystem', name: 'Empty', members: [] } },
    ]
    for (const diagram of written) {
      const text = mermaidFormat.serialize(writableAsMermaid(diagram))
      expect(readMermaidC4(text)).toEqual({ diagram: mermaidFormat.parse(text), left: [] })
    }
  })

  it('says on which line a text does not read', () => {
    expect(errorOf(() => readMermaidC4('')).line).toBe(1)
    expect(errorOf(() => readMermaidC4('flowchart TD\n  a --> b\n')).line).toBe(1)
    expect(errorOf(() => readMermaidC4('C4Context\n  Person(a, "A")\n  Frobnicate(a)\n')).line).toBe(3)
    expect(errorOf(() => readMermaidC4('C4Context\n  Person(a, "A)\n')).line).toBe(2)
    expect(errorOf(() => readMermaidC4('C4Context\n  Person(a, "A")\n  System(a, "B")\n')).line).toBe(3)
    expect(errorOf(() => readMermaidC4('C4Context\n  Person(a, "A")\n  Rel(a, nobody, "Calls")\n')).line).toBe(3)
    expect(errorOf(() => readMermaidC4('C4Context\n  System_Boundary(b, "B") {\n  Person(a, "A")\n')).line).toBe(4)
    expect(errorOf(() => readMermaidC4('C4Context\n  }\n')).line).toBe(2)
    expect(errorOf(() => readMermaidC4('C4Context\n  Person(a)\n')).line).toBe(2)
    expect(errorOf(() => readMermaidC4('C4Context\n  Person(1a, "A")\n')).line).toBe(2)
    expect(errorOf(() => readMermaidC4('C4Context\n  Person(a, "A", "d", "s", "t", "l", "too many")\n')).line).toBe(2)
  })
})

// Mermaid C4 text made mostly of statements the reader knows, well formed, nested in boundaries
// and nodes, with ids from a few names, so that some refer to each other and some to nothing; and
// now and then one that does not read.
const ID = fc.constantFrom('a', 'b', 'c', 'd')
const NAME_VALUE = fc.constantFrom('"Shelf"', '"a, b"', 'Shelf', '"Runs [x3]"', '"Ünïcødé 店"')
const TEXT_VALUE = fc.oneof(fc.constantFrom('"Shelf"', '"a, b"', '""', 'Shelf', '"Runs [x3]"'), fc.string({ maxLength: 6 }).map((said) => `"${said.replace(/["\n]/g, '')}"`))
const COLOUR = fc.constantFrom('"#ff0000"', 'red', '"lightblue"', '"rgb(0, 128, 0)"', '"white"', '"#888"', '"nonsense"')
const NAMED = fc.oneof(
  fc.tuple(fc.constantFrom('$tags', '$link', '$sprite', '$descr', '$techn', '$type', '$foo', '$legendText', '$shadowing', '$offsetX'), TEXT_VALUE),
  fc.tuple(fc.constantFrom('$tags'), fc.constantFrom('"v1"', '"v1+v2"', 'v2')),
  fc.tuple(fc.constantFrom('$bgColor', '$borderColor', '$fontColor', '$lineColor', '$textColor'), COLOUR),
  fc.tuple(fc.constantFrom('$shape', '$lineStyle'), fc.constantFrom('"EightSidedShape()"', 'RoundedBoxShape()', '"DashedLine()"', 'DottedLine()', '"BoldLine()"', '"Wavy"')),
).map(([name, value]) => `${name}=${value}`)
const EXTRA = fc.array(fc.oneof(TEXT_VALUE, NAMED), { maxLength: 4 })
const call = (macro: string, head: string[], extra: string[]) => `${macro}(${[...head, ...extra].join(', ')})`
const ELEMENT = fc.tuple(
  fc.constantFrom('Person', 'Person_Ext', 'System', 'SystemDb', 'SystemQueue_Ext', 'Container', 'ContainerDb', 'ContainerQueue', 'Component', 'ComponentDb_Ext'),
  ID,
  NAME_VALUE,
  EXTRA,
).map(([macro, id, name, extra]) => call(macro, [id, name], extra))
const RELATIONSHIP = fc.oneof(
  fc.tuple(fc.constantFrom('Rel', 'BiRel', 'Rel_Back', 'Rel_U', 'Rel_Down', 'BiRel_L', 'Rel_Back_Neighbor'), ID, ID, EXTRA).map(([macro, from, to, extra]) => call(macro, [from, to], extra)),
  fc.tuple(fc.nat(9), ID, ID, EXTRA).map(([step, from, to, extra]) => call('RelIndex', [String(step), from, to], extra)),
)
const STYLE = fc.oneof(
  fc.tuple(fc.constantFrom('UpdateElementStyle', 'AddElementTag'), fc.constantFrom('a', 'b', 'g', 'h', 'v1', 'v2', 'nobody'), fc.array(NAMED, { maxLength: 4 })).map(([macro, target, extra]) => call(macro, [target], extra)),
  fc.tuple(ID, ID, fc.array(NAMED, { maxLength: 3 })).map(([from, to, extra]) => call('UpdateRelStyle', [from, to], extra)),
  fc.tuple(fc.constantFrom('v1', 'v2', '"v1"'), fc.array(NAMED, { maxLength: 3 })).map(([tag, extra]) => call('AddRelTag', [tag], extra)),
  fc.constantFrom('UpdateLayoutConfig($c4ShapeInRow="2")', 'Lay_D(a, b)', 'SHOW_LEGEND()', 'LAYOUT_LEFT_RIGHT', 'title Shelf', 'title', '%% note', '%%{init: {}}%%', 'accTitle: x', 'accDescr: y'),
)
const NOISE = fc.constantFrom('}', '{', 'Rel(a, b', 'Person(a, "open)', 'Frobnicate(a)', 'Person(1x, "A")', 'Person(a)', 'Container(a, "A") {', 'graph TD')
const BOX = fc.tuple(fc.constantFrom('System_Boundary', 'Container_Boundary', 'Enterprise_Boundary', 'Boundary', 'Deployment_Node', 'Node_R'), fc.constantFrom('g', 'h', 'k', 'a'), NAME_VALUE, fc.array(NAMED, { maxLength: 2 }), fc.boolean())
type Lines = string[]
const { body: BODY } = fc.letrec<{ body: Lines; item: Lines }>((tie) => ({
  body: fc.array(tie('item'), { maxLength: 6 }).map((items) => items.flat()),
  item: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    { weight: 8, arbitrary: ELEMENT.map((line) => [line]) },
    { weight: 6, arbitrary: RELATIONSHIP.map((line) => [line]) },
    { weight: 3, arbitrary: STYLE.map((line) => [line]) },
    { weight: 3, arbitrary: fc.tuple(BOX, tie('body')).map(([[macro, id, name, extra, ownLine], inside]) => [`${call(macro, [id, name], extra)}${ownLine ? '\n{' : ' {'}`, ...inside, '}']) },
    { weight: 1, arbitrary: NOISE.map((line) => [line]) },
  ),
}))
/** Each id declared once at most: a second declaration of `a` declares `a2` (the examples cover a duplicate). */
function declaredOnce(lines: Lines): Lines {
  const seen = new Map<string, number>()
  return lines.map((line) => {
    const declared = /^((?:Person|System|Container|Component|Deployment_Node|Node|Boundary|\w+_Boundary)\w*\()([a-z])\b/.exec(line)
    if (!declared || declared[1]!.startsWith('Update')) return line
    const id = declared[2]!
    const times = (seen.get(id) ?? 0) + 1
    seen.set(id, times)
    return times === 1 ? line : `${declared[1]}${id}${times}${line.slice(declared[0].length)}`
  })
}
const TEXT = fc.tuple(fc.constantFrom('C4Context', 'C4Container', 'C4Component', 'C4Dynamic', 'C4Deployment'), BODY).map(([header, body]) => [header, ...declaredOnce(body)].join('\n'))

const KINDS: ElementKind[] = ['box', 'person', 'softwareSystem', 'container', 'component', 'code', 'infrastructureNode']
const NAME = fc.string({ minLength: 1, maxLength: 8 })
const WRITTEN = fc
  .tuple(
    fc.constantFrom('context', 'container', 'component') as fc.Arbitrary<Diagram['level']>,
    fc.option(NAME, { nil: undefined }),
    fc.uniqueArray(fc.constantFrom('a', 'b', 'c', 'd', 'e'), { maxLength: 5 }),
    fc.array(fc.tuple(fc.constantFrom(...KINDS), NAME, fc.option(NAME, { nil: undefined }), fc.option(NAME, { nil: undefined }), fc.boolean(), fc.boolean()), { minLength: 5, maxLength: 5 }),
    fc.array(fc.tuple(fc.nat(4), fc.nat(4), fc.option(NAME, { nil: undefined }), fc.option(NAME, { nil: undefined })), { maxLength: 5 }),
    fc.option(fc.tuple(fc.constantFrom('softwareSystem', 'container') as fc.Arbitrary<'softwareSystem' | 'container'>, NAME, fc.boolean()), { nil: undefined }),
  )
  .map(([level, title, ids, specs, links, framed]): Diagram => {
    const elements: DiagramElement[] = ids.map((id, at) => {
      const [kind, name, description, technology, external] = specs[at]!
      return {
        id,
        kind,
        name,
        ...(description !== undefined && { description }),
        ...(technology !== undefined && ['container', 'component', 'code', 'infrastructureNode'].includes(kind) && { technology }),
        ...(external && { external }),
      }
    })
    const relationships = ids.length === 0 ? [] : links.map(([from, to, label, technology]) => ({
      from: ids[from % ids.length]!,
      to: ids[to % ids.length]!,
      ...(label !== undefined && { label }),
      ...(technology !== undefined && { technology }),
    }))
    const inside = specs.map((spec) => spec[5])
    const boundary = framed && { id: 'frame', kind: framed[0], name: framed[1], members: ids.filter((_, at) => inside[at]) }
    const around = boundary && framed[2] ? ids.filter((id, at) => !inside[at] && at % 2 === 0) : undefined
    return {
      level,
      ...(title !== undefined && { title }),
      elements,
      relationships,
      ...(boundary && { boundary }),
      ...(around && { enclosing: { id: 'around', kind: 'softwareSystem' as const, name: 'Around', members: around } }),
    }
  })

describe('readMermaidC4 properties', () => {
  it('throws nothing but a DiagramFormatError with a line, and every diagram it reads is valid', () => {
    fc.assert(
      fc.property(TEXT, (text) => {
        let read
        try {
          read = readMermaidC4(text)
        } catch (error) {
          expect(error).toBeInstanceOf(DiagramFormatError)
          expect((error as DiagramFormatError).line).toBeGreaterThanOrEqual(1)
          return
        }
        validateDiagram(read.diagram)
        for (const said of read.left) expect(typeof said === 'string' && said !== '').toBe(true)
      }),
      { numRuns: 400 },
    )
  })

  it('reads any diagram Drillgram writes as the strict reader does, leaving nothing out', () => {
    fc.assert(
      fc.property(WRITTEN, (diagram) => {
        let text: string
        try {
          text = mermaidFormat.serialize(writableAsMermaid(diagram))
        } catch (error) {
          expect(error).toBeInstanceOf(DiagramFormatError)
          return
        }
        expect(readMermaidC4(text)).toEqual({ diagram: mermaidFormat.parse(text), left: [] })
      }),
      { numRuns: 200 },
    )
  })
})

describe('Mermaid C4 read as Mermaid reads it', () => {
  it('reads a comment after a statement as none of it, %% in quotes as text', () => {
    const read = readMermaidC4('C4Context\n  Person(cook, "Cook") %% the one who cooks\n  System(shop, "50%% off") %% a shop')
    expect(read.diagram.elements.map((e) => e.name)).toEqual(['Cook', '50%% off'])
    expect(read.left).toEqual([])
  })

  it('reads a double quote escaped in a text, as on Mermaid\'s develop branch, %% after it as text', () => {
    const read = readMermaidC4(String.raw`C4Context
  Person(miller, "The \"old\" miller", "Grinds \"rye\" %% at dawn") %% the first
  System(mill, "Mill")
  Rel(miller, mill, "Turns \"it\"")`)
    expect(read.diagram.elements.map((e) => [e.name, e.description])).toEqual([['The "old" miller', 'Grinds "rye" %% at dawn'], ['Mill', undefined]])
    expect(read.diagram.relationships[0]!.label).toBe('Turns "it"')
    expect(read.left).toEqual([])
  })

  it('reads back what the export writes of a text that ends in a backslash, as it was', () => {
    const diagram: Diagram = { level: 'context', title: 'Path C:\\', elements: [{ id: 'a', kind: 'softwareSystem', name: 'Share \\', description: 'D:\\' }], relationships: [{ from: 'a', to: 'a', label: 'to \\', technology: '\\' }] }
    const text = mermaidFormat.serialize(diagram)
    expect(mermaidFormat.parse(text)).toEqual(diagram)
    expect(readMermaidC4(text)).toEqual({ diagram, left: [] })
  })

  it("counts a directive over several lines as a setting of Mermaid's", () => {
    const read = readMermaidC4('%%{\n  init: { "theme": "dark" }\n}%%\nC4Context\n  Person(cook, "Cook")')
    expect(read.diagram.elements).toHaveLength(1)
    expect(read.left).toEqual(["1 setting of Mermaid's"])
  })

  it('reads names, descriptions, technologies and labels as Mermaid draws them: a <br> a new line, entity codes as their characters', () => {
    const read = readMermaidC4('C4Container\n  title The #quot;kitchen#quot;\n  Container(oven, "Hot<br/>oven", "Gas #amp; coal", "Bakes **bread**")\n  Person(cook, "Cook")\n  Rel(cook, oven, "Lights <i>it</i>")')
    expect(read.diagram.title).toBe('The "kitchen"')
    expect(read.diagram.elements.map((e) => [e.name, e.technology, e.description])).toEqual([['Hot\noven', 'Gas & coal', 'Bakes **bread**'], ['Cook', undefined, undefined]])
    expect(read.diagram.relationships[0]!.label).toBe('Lights <i>it</i>')
  })

  it('reads back what the export writes of a text that looks like markup, as it was', () => {
    const diagram: Diagram = {
      level: 'context',
      title: 'C#35; %% <br> and &amp;',
      elements: [{ id: 'a', kind: 'softwareSystem', name: 'R&amp;D <br/> #quot;x#quot;', description: '**bold** <b>b</b> #1;' }],
      relationships: [{ from: 'a', to: 'a', label: '*!* &#35;' }],
    }
    const text = mermaidFormat.serialize(diagram)
    expect(mermaidFormat.parse(text)).toEqual(diagram)
    expect(readMermaidC4(text)).toEqual({ diagram, left: [] })
  })
})
