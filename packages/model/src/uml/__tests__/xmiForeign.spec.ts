import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { DiagramFormatError } from '../../index'
import { readXmiDiagram, xmiReportText } from '../../xmiReadEntry'

// Other tools' XMI read true to what it says (#37): what a file says is kept where Drillgram has a
// place for it, and the rest is counted in the report; nothing is dropped without a word. The files
// here are made up, written as each tool writes its own.

const ECLIPSE = 'xmi:version="20131001" xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.eclipse.org/uml2/5.0.0/UML"'

/** A model as Eclipse UML2 and Papyrus write it: the model at the root. */
const eclipse = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<uml:Model ${ECLIPSE} xmi:id="garden" name="Garden">\n${body}\n</uml:Model>\n`

/** A model in XMI 2.1, with the tool's name when given. */
const xmi21 = (body: string, exporter?: string, after = '') =>
  `<?xml version="1.0"?>\n<xmi:XMI xmi:version="2.1" xmlns:uml="http://schema.omg.org/spec/UML/2.1" xmlns:xmi="http://schema.omg.org/spec/XMI/2.1">\n${
    exporter === undefined ? '' : `<xmi:Documentation exporter="${exporter}" exporterVersion="1.0"/>\n`
  }<uml:Model xmi:type="uml:Model" xmi:id="model" name="Garden">\n${body}\n</uml:Model>\n${after}</xmi:XMI>\n`

const lines = (read: ReturnType<typeof readXmiDiagram>) => read.diagram.relationships.map((one) => [one.from, one.to, one.uml?.metaclass, one.label])

describe('XMI of other tools: children whose property says their metaclass', () => {
  // Eclipse UML2 and Papyrus leave out `xmi:type` where the property's own type is the element's
  // (UML 2.5.1's metamodel): a generalization, a transition, a connector, a region.
  const UNTYPED = eclipse(`
  <packagedElement xmi:type="uml:Class" xmi:id="tool" name="Tool"/>
  <packagedElement xmi:type="uml:Class" xmi:id="spade" name="Spade">
    <ownedAttribute xmi:id="length" name="length"/>
    <generalization xmi:id="g1" general="tool"/>
    <interfaceRealization xmi:id="r1" client="spade" supplier="digs" contract="digs"/>
  </packagedElement>
  <packagedElement xmi:type="uml:Interface" xmi:id="digs" name="Digs"/>
  <packagedElement xmi:type="uml:UseCase" xmi:id="plant" name="Plant">
    <include xmi:id="i1" addition="water"/>
    <extend xmi:id="e1" extendedCase="weed"/>
  </packagedElement>
  <packagedElement xmi:type="uml:UseCase" xmi:id="water" name="Water"/>
  <packagedElement xmi:type="uml:UseCase" xmi:id="weed" name="Weed"/>
  <packagedElement xmi:type="uml:Package" xmi:id="beds" name="Beds">
    <packageImport xmi:id="pi1" importedPackage="paths"/>
  </packagedElement>
  <packagedElement xmi:type="uml:Package" xmi:id="paths" name="Paths"/>
  <packagedElement xmi:type="uml:Node" xmi:id="shed" name="Shed">
    <deployment xmi:id="d1" client="shed" supplier="planner" deployedArtifact="planner"/>
  </packagedElement>
  <packagedElement xmi:type="uml:Artifact" xmi:id="planner" name="planner.jar"/>
  <packagedElement xmi:type="uml:Component" xmi:id="hub" name="Hub">
    <ownedAttribute xmi:type="uml:Port" xmi:id="inlet" name="inlet"/>
    <ownedAttribute xmi:type="uml:Port" xmi:id="outlet" name="outlet"/>
    <ownedConnector xmi:id="k1" name="through"><end xmi:id="k1a" role="inlet"/><end xmi:id="k1b" role="outlet"/></ownedConnector>
  </packagedElement>
  <packagedElement xmi:type="uml:StateMachine" xmi:id="sm" name="Sprinkler">
    <region xmi:id="top" name="main">
      <subvertex xmi:id="start" kind="initial"/>
      <subvertex xmi:id="idle" name="Idle"/>
      <subvertex xmi:type="uml:State" xmi:id="running" name="Running">
        <region xmi:id="inner" name="Valves">
          <subvertex xmi:type="uml:State" xmi:id="open" name="Open"/>
        </region>
      </subvertex>
      <transition xmi:id="t1" source="start" target="idle"/>
      <transition xmi:id="t2" name="go" source="idle" target="running"/>
    </region>
  </packagedElement>`)

  it('reads each relationship whose metaclass only its property says', () => {
    const read = readXmiDiagram(UNTYPED)
    expect(lines(read)).toEqual([
      ['spade', 'tool', 'Generalization', undefined],
      ['spade', 'digs', 'Realization', undefined],
      ['plant', 'water', 'Include', undefined],
      ['plant', 'weed', 'Extend', undefined],
      ['beds', 'paths', 'PackageImport', undefined],
      ['planner', 'shed', 'Deployment', undefined],
      ['inlet', 'outlet', 'Connector', 'through'],
      ['start', 'idle', 'Transition', undefined],
      ['idle', 'running', 'Transition', 'go'],
    ])
    expect(read.report.relationships).toBe(9)
    expect(read.report.notes).toEqual([])
  })

  it("reads a vertex of no metaclass by its kind, an attribute as a property, a state's region by its name", () => {
    const { diagram } = readXmiDiagram(UNTYPED)
    const byId = new Map(diagram.elements.map((one) => [one.id, one]))
    expect(byId.get('start')?.uml).toEqual({ metaclass: 'Pseudostate', kind: 'initial' })
    expect(byId.get('idle')?.uml).toEqual({ metaclass: 'State' })
    expect(byId.get('spade')?.uml?.attributes).toEqual([{ name: 'length' }])
    expect(byId.get('open')).toMatchObject({ inside: 'running', region: 'Valves' })
  })

  it('reads a file alike with and without the metaclasses its properties say (property)', () => {
    // Any classes with any generalizations, written once with every `xmi:type` and once without
    // those UML's metamodel gives by the property.
    const model = fc.integer({ min: 1, max: 8 }).chain((size) =>
      fc.record({
        size: fc.constant(size),
        general: fc.array(fc.tuple(fc.nat(size - 1), fc.nat(size - 1)), { maxLength: 12 }),
        attributes: fc.array(fc.nat(size - 1), { maxLength: 6 }),
      }),
    )
    fc.assert(
      fc.property(model, fc.boolean(), ({ size, general, attributes }, eclipseFile) => {
        const write = (typed: boolean) => {
          const type = (metaclass: string) => (typed ? ` xmi:type="uml:${metaclass}"` : '')
          const classes = Array.from({ length: size }, (_, n) => {
            const own = attributes.flatMap((at, k) => (at === n ? [`<ownedAttribute${type('Property')} xmi:id="a${k}" name="field${k}"/>`] : []))
            const generalizations = general.flatMap(([from, to], k) => (from === n ? [`<generalization${type('Generalization')} xmi:id="g${k}" general="c${to}"/>`] : []))
            return `<packagedElement xmi:type="uml:Class" xmi:id="c${n}" name="Thing${n}">${[...own, ...generalizations].join('')}</packagedElement>`
          }).join('\n')
          return eclipseFile ? eclipse(classes) : xmi21(classes)
        }
        expect(readXmiDiagram(write(false))).toEqual(readXmiDiagram(write(true)))
      }),
    )
  })
})

describe("XMI of other tools: a sequence diagram's messages, whatever their occurrences are called", () => {
  /** An interaction of two lifelines whose occurrences are of the metaclass given, without a reference back to their message. */
  const ordering = (occurrence: string, exporter = 'Enterprise Architect') =>
    xmi21(
      `<packagedElement xmi:type="uml:Collaboration" xmi:id="team" name="Team">
    <ownedBehavior xmi:type="uml:Interaction" xmi:id="sowing" name="Sowing">
      <lifeline xmi:type="uml:Lifeline" xmi:id="gardener" name="Gardener"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="seedbox" name="Seedbox"/>
      <fragment xmi:type="uml:${occurrence}" xmi:id="o1" covered="gardener"/>
      <fragment xmi:type="uml:${occurrence}" xmi:id="o2" covered="seedbox"/>
      <fragment xmi:type="uml:CombinedFragment" xmi:id="cf" interactionOperator="opt" covered="gardener seedbox">
        <operand xmi:type="uml:InteractionOperand" xmi:id="op">
          <fragment xmi:type="uml:${occurrence}" xmi:id="o3" covered="seedbox"/>
          <fragment xmi:type="uml:${occurrence}" xmi:id="o4" covered="gardener"/>
        </operand>
      </fragment>
      <message xmi:type="uml:Message" xmi:id="m1" name="takeSeeds" messageSort="synchCall" sendEvent="o1" receiveEvent="o2"/>
      <message xmi:type="uml:Message" xmi:id="m2" name="seeds" messageSort="reply" sendEvent="o3" receiveEvent="o4"/>
    </ownedBehavior>
  </packagedElement>`,
      exporter,
    )

  it("reads Enterprise Architect's messages, whose ends are occurrence specifications that do not name them", () => {
    const { diagram } = readXmiDiagram(ordering('OccurrenceSpecification'), { interaction: true })
    expect(diagram.interaction?.fragments).toEqual([
      { id: 'm1', kind: 'sync', from: 'gardener', to: 'seedbox', text: 'takeSeeds' },
      { id: 'f1', operator: 'opt', covers: ['gardener', 'seedbox'], operands: [{ fragments: [{ id: 'm2', kind: 'reply', from: 'seedbox', to: 'gardener', text: 'seeds' }] }] },
    ])
  })

  it("reads Visual Paradigm's messages, whose ends are event occurrences", () => {
    const { diagram } = readXmiDiagram(ordering('EventOccurrence', 'Visual Paradigm'), { interaction: true })
    expect(diagram.interaction?.fragments.map((one) => one.id)).toEqual(['m1', 'f1'])
  })

  it('reads the file of an interaction alone as a sequence diagram with its messages, without being asked', () => {
    const { diagram } = readXmiDiagram(ordering('OccurrenceSpecification'))
    expect(diagram.notation).toBe('umlSequence')
    expect(diagram.interaction?.fragments).toHaveLength(2)
  })

  it('says how many messages it read, those in fragments too', () => {
    const { report } = readXmiDiagram(ordering('OccurrenceSpecification'), { interaction: true })
    expect(report).toMatchObject({ elements: 2, relationships: 0, messages: 2 })
    expect(xmiReportText(report)).toBe('2 elements and 0 relationships read. 2 messages read.')
  })

  it('says so of a message whose ends stand on no lifeline', () => {
    const lost = ordering('OccurrenceSpecification').replace('<fragment xmi:type="uml:OccurrenceSpecification" xmi:id="o1" covered="gardener"/>', '')
    const { diagram, report } = readXmiDiagram(lost, { interaction: true })
    expect(diagram.interaction?.fragments.map((one) => one.id)).toEqual(['f1'])
    expect(xmiReportText(report)).toBe('2 elements and 0 relationships read. 1 message read. 1 message skipped: an end of it is on no lifeline.')
  })
})

describe('XMI of other tools: where the boxes inside a package stood', () => {
  // Enterprise Architect draws a package's classes on the package's own diagram.
  const NESTED = xmi21(
    `<packagedElement xmi:type="uml:Package" xmi:id="beds" name="Beds">
    <packagedElement xmi:type="uml:Class" xmi:id="rose" name="Rose"/>
    <packagedElement xmi:type="uml:Class" xmi:id="tulip" name="Tulip"/>
    <packagedElement xmi:type="uml:Class" xmi:id="weed" name="Weed"/>
  </packagedElement>
  <packagedElement xmi:type="uml:Package" xmi:id="sheds" name="Sheds">
    <packagedElement xmi:type="uml:Class" xmi:id="rake" name="Rake"/>
  </packagedElement>`,
    'Enterprise Architect',
    `<xmi:Extension extender="Enterprise Architect" extenderID="6.5"><diagrams>
<diagram xmi:id="top"><model package="model"/><elements>
<element geometry="Left=20;Top=30;Right=220;Bottom=230;" subject="sheds" seqno="1"/>
</elements></diagram>
<diagram xmi:id="inBeds"><model package="beds"/><elements>
<element geometry="Left=100;Top=100;Right=210;Bottom=170;" subject="rose" seqno="1"/>
<element geometry="Left=400;Top=100;Right=510;Bottom=170;" subject="tulip" seqno="2"/>
</elements></diagram></diagrams></xmi:Extension>
`,
  )

  it('gives the places of boxes inside another as the file has them, apart from those on the diagram', () => {
    const read = readXmiDiagram(NESTED)
    expect(read.diagram.elements.map((one) => [one.id, one.inside])).toEqual([
      ['beds', undefined],
      ['rose', 'beds'],
      ['tulip', 'beds'],
      ['weed', 'beds'],
      ['sheds', undefined],
      ['rake', 'sheds'],
    ])
    expect(read.places).toEqual({ sheds: { x: 20, y: 30, width: 200, height: 200 } })
    expect(read.inside).toEqual({ rose: { x: 100, y: 100, width: 110, height: 70 }, tulip: { x: 400, y: 100, width: 110, height: 70 } })
    expect(read.report.layout).toBe('tool')
  })

  it('says it is laid out as in the file when only boxes inside another have places', () => {
    const read = readXmiDiagram(NESTED.replace(/<diagram xmi:id="top">.*?<\/diagram>/s, ''))
    expect(read.places).toEqual({})
    expect(Object.keys(read.inside ?? {})).toEqual(['rose', 'tulip'])
    expect(xmiReportText(read.report)).toBe('6 elements and 0 relationships read, laid out as in the file.')
  })
})

describe('XMI of other tools: an id given twice', () => {
  it('reads both elements, the second with an id of its own, and counts it', () => {
    const twice = xmi21(`<packagedElement xmi:type="uml:Class" xmi:id="lamp" name="Lamp">
    <ownedRule xmi:type="uml:Constraint" xmi:id="rule" name="lit"><specification xmi:type="uml:OpaqueExpression" xmi:id="s1"><language>OCL</language><body>true</body></specification></ownedRule>
  </packagedElement>
  <packagedElement xmi:type="uml:Class" xmi:id="switch" name="Switch">
    <ownedRule xmi:type="uml:Constraint" xmi:id="rule" name="on"><specification xmi:type="uml:OpaqueExpression" xmi:id="s2"><language>OCL</language><body>true</body></specification></ownedRule>
  </packagedElement>`)
    const read = readXmiDiagram(twice)
    expect(read.diagram.elements.map((one) => [one.id, one.name, one.attachedTo])).toEqual([
      ['lamp', 'Lamp', undefined],
      ['rule', 'lit', 'lamp'],
      ['switch', 'Switch', undefined],
      ['rule_2', 'on', 'switch'],
    ])
    expect(xmiReportText(read.report)).toBe('4 elements and 0 relationships read. 1 duplicate id made unique: the file gives one id to more than one element.')
  })

  it('reads any file whose elements share ids, each a box of its own, a line to the first of an id (property)', () => {
    const ids = fc.array(fc.constantFrom('a', 'b', 'c', 'rule'), { minLength: 1, maxLength: 10 })
    fc.assert(
      fc.property(ids, fc.nat(9), (given, target) => {
        const to = given[target % given.length]!
        const classes = given.map((id, n) => `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="Thing${n}"/>`).join('\n')
        const read = readXmiDiagram(xmi21(`${classes}\n<packagedElement xmi:type="uml:Dependency" xmi:id="uses" client="${given[0]}" supplier="${to}"/>`))
        expect(read.diagram.elements.map((one) => one.name)).toEqual(given.map((_, n) => `Thing${n}`))
        expect(new Set(read.diagram.elements.map((one) => one.id)).size).toBe(given.length)
        const first = read.diagram.elements[given.indexOf(to)]!.id
        expect(read.diagram.relationships.map((one) => [one.from, one.to])).toEqual([[read.diagram.elements[0]!.id, first]])
        const twice = given.length - new Set(given).size
        expect(read.report.notes.find((note) => note.what === 'duplicate id')?.count ?? 0).toBe(twice)
      }),
    )
  })
})

describe("XMI of other tools: Enterprise Architect's provided and required interfaces", () => {
  it("reads a component's provided and required interfaces, and the realization that draws one, without a word of it", () => {
    const lollipops = xmi21(
      `<packagedElement xmi:type="uml:Component" xmi:id="pump" name="Pump">
    <provided xmi:id="flowApi" name="Flow API"/>
    <required xmi:id="powerIn" name="Power"/>
    <required xmi:idref="sensor"/>
  </packagedElement>
  <packagedElement xmi:type="uml:Interface" xmi:id="sensor" name="Sensor"/>
  <packagedElement xmi:type="uml:Realization" xmi:id="lolly" client="pump" supplier="flowApi"/>
  <packagedElement xmi:type="uml:Usage" xmi:id="cup" client="pump" supplier="powerIn"/>`,
      'Enterprise Architect',
    )
    const read = readXmiDiagram(lollipops)
    expect(read.diagram.elements.map((one) => [one.id, one.uml])).toEqual([
      ['pump', { metaclass: 'Component', provided: ['Flow API'], required: ['Power', 'Sensor'] }],
      ['sensor', { metaclass: 'Interface' }],
    ])
    expect(read.diagram.relationships).toEqual([])
    expect(read.report.notes).toEqual([])
  })
})

describe('XMI of other tools: what stands where Drillgram reads no box', () => {
  const notes = (read: ReturnType<typeof readXmiDiagram>) => read.report.notes.map((note) => [note.count, note.what, note.how])

  it("counts what a profile holds besides its stereotypes, which are read where they are applied", () => {
    const read = readXmiDiagram(
      xmi21(`<packagedElement xmi:type="uml:Profile" xmi:id="sensing" name="Sensing">
    <packagedElement xmi:type="uml:Class" xmi:id="reading" name="Reading"/>
    <packagedElement xmi:type="uml:Enumeration" xmi:id="unit" name="Unit"/>
    <packagedElement xmi:type="uml:Class" xmi:id="sample" name="Sample"/>
    <packagedElement xmi:type="uml:Stereotype" xmi:id="probe" name="probe"/>
  </packagedElement>
  <packagedElement xmi:type="uml:Class" xmi:id="gauge" name="Gauge"/>`),
    )
    expect(read.diagram.elements.map((one) => one.name)).toEqual(['Gauge'])
    expect(notes(read)).toEqual([
      [2, 'Class', 'skipped: in a profile'],
      [1, 'Enumeration', 'skipped: in a profile'],
    ])
  })

  it("reads UML 2.0's owned members as packaged elements, and counts those of no metaclass Drillgram has", () => {
    const read = readXmiDiagram(
      xmi21(
        `<ownedMember xmi:type="uml:Class" xmi:id="pot" name="Pot">
    <ownedReception xmi:type="uml:Reception" xmi:id="fill" name="fill"/>
  </ownedMember>
  <ownedMember xmi:type="uml:AssociationClass" xmi:id="planting" name="Planting"/>
  <ownedMember xmi:type="uml:Package" xmi:id="greenhouse" name="Greenhouse">
    <ownedMember xmi:type="uml:Class" xmi:id="tray" name="Tray"/>
  </ownedMember>`,
        'Visual Paradigm',
      ),
    )
    expect(read.diagram.elements.map((one) => [one.name, one.inside])).toEqual([
      ['Pot', undefined],
      ['Greenhouse', undefined],
      ['Tray', 'greenhouse'],
    ])
    expect(notes(read)).toEqual([
      [1, 'Reception', 'skipped: not supported'],
      [1, 'AssociationClass', 'skipped: not supported'],
    ])
  })

  it("reads the nodes and edges of an activity's structured node, and counts the structured node", () => {
    const read = readXmiDiagram(
      eclipse(`<packagedElement xmi:type="uml:Activity" xmi:id="watering" name="Watering">
    <structuredNode xmi:type="uml:StructuredActivityNode" xmi:id="round" name="Round">
      <node xmi:type="uml:OpaqueAction" xmi:id="fillCan" name="Fill can"/>
      <node xmi:type="uml:OpaqueAction" xmi:id="pour" name="Pour"/>
      <edge xmi:type="uml:ControlFlow" xmi:id="next" source="fillCan" target="pour"/>
    </structuredNode>
  </packagedElement>`),
    )
    expect(read.diagram.elements.map((one) => [one.name, one.uml?.metaclass])).toEqual([
      ['Fill can', 'Action'],
      ['Pour', 'Action'],
    ])
    expect(lines(read)).toEqual([['fillCan', 'pour', 'ControlFlow', undefined]])
    expect(notes(read)).toEqual([[1, 'StructuredActivityNode', 'read through: Drillgram has no structured node, the nodes in it are read']])
  })
})

describe('XMI of other tools: what a file says, said plainly', () => {
  const ruled = (language: string) =>
    xmi21(`<packagedElement xmi:type="uml:Class" xmi:id="lamp" name="Lamp">
    <ownedAttribute xmi:type="uml:Property" xmi:id="watts" name="watts"/>
    <ownedRule xmi:type="uml:Constraint" xmi:id="bright" name="bright"><specification xmi:type="uml:OpaqueExpression" xmi:id="s1"${language}><body>watts &gt; 0</body></specification></ownedRule>
  </packagedElement>`)

  it('reads a constraint whose language is empty as one in no language said: OCL', () => {
    const read = readXmiDiagram(ruled(' language=""'))
    expect(read.diagram.elements[1]).toMatchObject({ name: 'bright', attachedTo: 'lamp', uml: { metaclass: 'Constraint', specification: 'inv bright: watts > 0' } })
    expect(read.report.notes).toEqual([])
  })

  it('names the language of a constraint read as a note', () => {
    const read = readXmiDiagram(ruled(' language="Java"'))
    expect(xmiReportText(read.report)).toBe('2 elements and 0 relationships read. 1 constraint read as a note: not OCL but Java.')
  })

  it('refuses a reference to no character as no XML, as any other mistake of XML', () => {
    const text = eclipse('<packagedElement xmi:type="uml:Class" xmi:id="pump" name="Pump &#99999999;"/>')
    expect(() => readXmiDiagram(text)).toThrow(DiagramFormatError)
    expect(() => readXmiDiagram(text)).toThrow('This is no XML: &#99999999; refers to no character.')
  })

  it('says plainly that XMI 1.x, of UML 1.x, is not read', () => {
    const old = '<?xml version="1.0"?><XMI xmi.version="1.2" xmlns:UML="org.omg.xmi.namespace.UML"><XMI.content><UML:Model xmi.id="m" name="Yard"><UML:Namespace.ownedElement><UML:Class xmi.id="c" name="Hose"/></UML:Namespace.ownedElement></UML:Model></XMI.content></XMI>'
    expect(() => readXmiDiagram(old)).toThrow('This is XMI 1.2, of UML 1.x, which Drillgram does not read: export the model as XMI 2.1 or later.')
  })
})

describe('XMI of other tools: a large model', () => {
  it('reads 4,000 classes and 8,000 relationships in time that grows with the file, not its square', () => {
    // Each class a generalization of the one before and a dependency on the first: within vitest's
    // 5 s on CI only when nothing walks the whole model for each relationship.
    const size = 6000
    const classes = Array.from({ length: size }, (_, n) => {
      const general = n === 0 ? '' : `<generalization xmi:type="uml:Generalization" xmi:id="g${n}" general="c${n - 1}"/>`
      return `<packagedElement xmi:type="uml:Class" xmi:id="c${n}" name="Plant${n}"><ownedAttribute xmi:type="uml:Property" xmi:id="a${n}" name="height"/>${general}</packagedElement>`
    })
    const uses = Array.from({ length: size - 1 }, (_, n) => `<packagedElement xmi:type="uml:Dependency" xmi:id="d${n}" client="c${n + 1}" supplier="c0"/>`)
    const read = readXmiDiagram(xmi21([...classes, ...uses].join('\n')))
    expect(read.report).toMatchObject({ elements: size, relationships: 2 * (size - 1) })
  })

  it('reads 6,000 classes, each with a stereotype applied, in time that grows with the file', () => {
    // Within vitest's 5 s on CI only when nothing looks through every application for each box.
    const size = 6000
    const classes = Array.from({ length: size }, (_, n) => `<packagedElement xmi:type="uml:Class" xmi:id="c${n}" name="Plant${n}"/>`).join('\n')
    const applied = Array.from({ length: size }, (_, n) => `<thecustomprofile:perennial xmlns:thecustomprofile="http://example.org/garden" xmi:id="s${n}" base_Class="c${n}"/>`).join('\n')
    const read = readXmiDiagram(xmi21(classes, undefined, applied))
    expect(read.diagram.elements.at(-1)?.uml?.stereotypes).toEqual(['perennial'])
  })
})

describe("XMI of other tools: Enterprise Architect's ends of found and lost messages", () => {
  it('makes no box of the class Enterprise Architect writes for the end of a found or lost message, and counts it', () => {
    const read = readXmiDiagram(
      xmi21(
        `<packagedElement xmi:type="uml:Class" xmi:id="EAID_gardener" name="Gardener"/>
  <packagedElement xmi:type="uml:Class" xmi:id="EAID_from" visibility="public"/>
  <packagedElement xmi:type="uml:Class" xmi:id="EAID_to" name="Gate1" visibility="public"/>
  <packagedElement xmi:type="uml:Class" xmi:id="EAID_blank" visibility="public"/>`,
        'Enterprise Architect',
        `<xmi:Extension extender="Enterprise Architect" extenderID="6.5"><elements>
<element xmi:idref="EAID_gardener" xmi:type="uml:Class" name="Gardener" scope="public"/>
<element xmi:idref="EAID_from" xmi:type="uml:MessageEndpoint" scope="public"><properties sType="MessageEndpoint"/></element>
<element xmi:idref="EAID_to" xmi:type="uml:MessageEndpoint" name="Gate1" scope="public"/>
</elements></xmi:Extension>
`,
      ),
    )
    expect(read.diagram.elements.map((one) => [one.id, one.name])).toEqual([
      ['EAID_gardener', 'Gardener'],
      ['EAID_blank', ''],
    ])
    expect(xmiReportText(read.report)).toBe('2 elements and 0 relationships read. 2 found or lost message ends skipped: no element of the model, but where Enterprise Architect draws a message from or to.')
  })
})

describe('XMI of other tools: the report in words', () => {
  it('says the plural of what it counts as English does', () => {
    const report = { flavour: 'XMI 2.1', elements: 1, relationships: 0, layout: 'none' as const }
    const said = (what: string) => xmiReportText({ ...report, notes: [{ count: 2, what, how: 'skipped: not supported' }] }).split('. ')[1]
    expect(said('Class')).toBe('2 Classes skipped: not supported.')
    expect(said('Dependency')).toBe('2 Dependencies skipped: not supported.')
    expect(said('Activity')).toBe('2 Activities skipped: not supported.')
    expect(said('InformationFlow')).toBe('2 InformationFlows skipped: not supported.')
    expect(said('Gateway')).toBe('2 Gateways skipped: not supported.')
    expect(said('found or lost message end')).toBe('2 found or lost message ends skipped: not supported.')
  })

  it('says how many associations of more than two ends it skipped, in the plural too', () => {
    const ends = (n: number) => `<ownedEnd xmi:type="uml:Property" xmi:id="e${n}" type="c${n}"/>`
    const classes = [0, 1, 2].map((n) => `<packagedElement xmi:type="uml:Class" xmi:id="c${n}" name="Bed${n}"/>`).join('')
    const three = (id: string) => `<packagedElement xmi:type="uml:Association" xmi:id="${id}" memberEnd="${id}e0 ${id}e1 ${id}e2">${[0, 1, 2].map((n) => ends(n).replace(`xmi:id="e${n}"`, `xmi:id="${id}e${n}"`)).join('')}</packagedElement>`
    const read = readXmiDiagram(xmi21(classes + three('x') + three('y')))
    expect(xmiReportText(read.report)).toBe('3 elements and 0 relationships read. 2 associations skipped: of more than two ends.')
  })
})
