import { FOUR_TIMES, growth } from '../../testing/work'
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

  it('counts an extension that stands in no profile', () => {
    const read = readXmiDiagram(
      xmi21(`<packagedElement xmi:type="uml:Class" xmi:id="hose" name="Hose"/>
  <packagedElement xmi:type="uml:Extension" xmi:id="stray" name="E_stray" memberEnd="stray.end hose.base"/>`),
    )
    expect(read.diagram.elements.map((one) => one.name)).toEqual(['Hose'])
    expect(notes(read)).toEqual([[1, 'Extension', 'skipped: not supported']])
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

  it('reads a constraint whose language is OCL with its version (OMG writes "OCL2.0") as OCL', () => {
    for (const language of ['OCL2.0', 'OCL 2.4', 'ocl']) {
      const read = readXmiDiagram(ruled(` language="${language}"`))
      expect(read.diagram.elements[1]).toMatchObject({ uml: { metaclass: 'Constraint', specification: 'inv bright: watts > 0' } })
      expect(read.report.notes).toEqual([])
    }
    expect(xmiReportText(readXmiDiagram(ruled(' language="OCLX"')).report)).toContain('not OCL but OCLX')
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

  it('says so too of XMI 1.x inside a file of its own, as an ArgoUML project holds it', () => {
    const project = `<?xml version="1.0" encoding="UTF-8"?>
<uml version="6">
  <argo version="6"><documentation><version>0.30</version></documentation></argo>
  <XMI xmi.version="1.2" xmlns:UML="org.omg.xmi.namespace.UML"><XMI.content><UML:Model xmi.id="m" name="Yard"/></XMI.content></XMI>
  <pgml description="a diagram"/>
</uml>
`
    expect(() => readXmiDiagram(project)).toThrow('This is XMI 1.2, of UML 1.x, which Drillgram does not read: export the model as XMI 2.1 or later.')
  })
})

describe('XMI of other tools: a file that is a profile', () => {
  const notes = (read: ReturnType<typeof readXmiDiagram>) => read.report.notes.map((note) => [note.count, note.what, note.how])
  const boxes = (read: ReturnType<typeof readXmiDiagram>) => read.diagram.elements.map((one) => [one.id, one.name, one.inside, one.uml])

  // A profile at the root of its file, as OMG writes its own (a profile and nothing else, the
  // metaclasses UML's by `href`, the association of a stereotype's `base_` nested): the profile is
  // the model. It is a box, its packages and stereotypes stand in it, each metaclass a stereotype
  // extends is a box once, and each extension a line to it; what else it holds is counted, as of a
  // profile in a model.
  const OMG_PROFILE = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101">
  <uml:Profile xmi:id="Kitchen" URI="http://example.org/Kitchen" name="Kitchen">
    <metamodelReference xmi:id="Kitchen.importUml" xmi:type="uml:PackageImport">
      <importedPackage href="http://www.omg.org/spec/UML/20161101/UML.xmi#_0"/>
    </metamodelReference>
    <packagedElement xmi:id="Kitchen.Appliances" xmi:type="uml:Package" name="Appliances">
      <packagedElement xmi:id="Kitchen.Oven" xmi:type="uml:Stereotype" name="Oven">
        <ownedAttribute xmi:id="Kitchen.Oven.base_Class" xmi:type="uml:Property" name="base_Class">
          <association xmi:idref="Kitchen.E_Oven_Class"/>
          <type href="http://www.omg.org/spec/UML/20161101/UML.xmi#Class"/>
        </ownedAttribute>
        <ownedAttribute xmi:id="Kitchen.Oven.base_Component" xmi:type="uml:Property" name="base_Component">
          <association xmi:idref="Kitchen.E_Oven_Component"/>
          <type href="http://www.omg.org/spec/UML/20161101/UML.xmi#Component"/>
        </ownedAttribute>
        <ownedAttribute xmi:id="Kitchen.Oven.maxHeat" xmi:type="uml:Property" name="maxHeat">
          <type href="http://www.omg.org/spec/UML/20161101/PrimitiveTypes.xmi#Integer"/>
        </ownedAttribute>
        <ownedComment xmi:id="Kitchen.Oven.note" xmi:type="uml:Comment" body="Something that bakes."/>
      </packagedElement>
      <packagedElement xmi:id="Kitchen.E_Oven_Class" xmi:type="uml:Extension" name="E_Oven_Class">
        <memberEnd xmi:idref="Kitchen.E_Oven_Class.extension_Oven"/>
        <memberEnd xmi:idref="Kitchen.Oven.base_Class"/>
        <ownedEnd xmi:id="Kitchen.E_Oven_Class.extension_Oven" xmi:type="uml:ExtensionEnd" name="extension_Oven" aggregation="composite">
          <type xmi:idref="Kitchen.Oven"/>
        </ownedEnd>
      </packagedElement>
      <packagedElement xmi:id="Kitchen.E_Oven_Component" xmi:type="uml:Extension" name="E_Oven_Component">
        <memberEnd xmi:idref="Kitchen.E_Oven_Component.extension_Oven"/>
        <memberEnd xmi:idref="Kitchen.Oven.base_Component"/>
        <ownedEnd xmi:id="Kitchen.E_Oven_Component.extension_Oven" xmi:type="uml:ExtensionEnd" name="extension_Oven" aggregation="composite">
          <type xmi:idref="Kitchen.Oven"/>
        </ownedEnd>
      </packagedElement>
      <packagedElement xmi:id="Kitchen.Grill" xmi:type="uml:Stereotype" name="Grill">
        <generalization xmi:id="Kitchen.Grill.general" xmi:type="uml:Generalization">
          <general xmi:idref="Kitchen.Oven"/>
        </generalization>
      </packagedElement>
    </packagedElement>
    <packagedElement xmi:id="Kitchen.Kettle" xmi:type="uml:Stereotype" name="Kettle">
      <ownedAttribute xmi:id="Kitchen.Kettle.base_Class" xmi:type="uml:Property" name="base_Class">
        <association xmi:idref="Kitchen.E_Kettle_Class"/>
        <type href="http://www.omg.org/spec/UML/20161101/UML.xmi#Class"/>
      </ownedAttribute>
    </packagedElement>
    <packagedElement xmi:id="Kitchen.E_Kettle_Class" xmi:type="uml:Extension" name="E_Kettle_Class">
      <memberEnd xmi:idref="Kitchen.E_Kettle_Class.extension_Kettle"/>
      <memberEnd xmi:idref="Kitchen.Kettle.base_Class"/>
      <ownedEnd xmi:id="Kitchen.E_Kettle_Class.extension_Kettle" xmi:type="uml:ExtensionEnd" name="extension_Kettle" aggregation="composite">
        <type xmi:idref="Kitchen.Kettle"/>
      </ownedEnd>
    </packagedElement>
    <packagedElement xmi:id="Kitchen.HeatKind" xmi:type="uml:Enumeration" name="HeatKind">
      <ownedLiteral xmi:id="Kitchen.HeatKind.gas" xmi:type="uml:EnumerationLiteral" name="gas"/>
    </packagedElement>
    <packagedElement xmi:id="Kitchen.Recipe" xmi:type="uml:Class" name="Recipe"/>
  </uml:Profile>
</xmi:XMI>
`

  it('reads the profile, its packages and stereotypes, the metaclasses they extend and the extensions', () => {
    const read = readXmiDiagram(OMG_PROFILE)
    expect(read.diagram.title).toBe('Kitchen')
    expect(boxes(read)).toEqual([
      ['Kitchen', 'Kitchen', undefined, { metaclass: 'Profile' }],
      ['Kitchen_Appliances', 'Appliances', 'Kitchen', { metaclass: 'Package' }],
      ['Kitchen_Oven', 'Oven', 'Kitchen_Appliances', { metaclass: 'Stereotype', attributes: [{ name: 'maxHeat', type: 'Integer' }] }],
      ['Kitchen_Grill', 'Grill', 'Kitchen_Appliances', { metaclass: 'Stereotype' }],
      ['Kitchen_Kettle', 'Kettle', 'Kitchen', { metaclass: 'Stereotype' }],
      ['metaclass_Class', 'Class', 'Kitchen', { metaclass: 'Metaclass' }],
      ['metaclass_Component', 'Component', 'Kitchen', { metaclass: 'Metaclass' }],
    ])
    expect(read.diagram.elements.find((one) => one.id === 'Kitchen_Oven')?.description).toBe('Something that bakes.')
    expect(lines(read)).toEqual([
      ['Kitchen_Oven', 'metaclass_Class', 'Extension', undefined],
      ['Kitchen_Oven', 'metaclass_Component', 'Extension', undefined],
      ['Kitchen_Grill', 'Kitchen_Oven', 'Generalization', undefined],
      ['Kitchen_Kettle', 'metaclass_Class', 'Extension', undefined],
    ])
    expect(notes(read)).toEqual([
      [1, 'Enumeration', 'skipped: in a profile'],
      [1, 'Class', 'skipped: in a profile'],
    ])
  })

  // As Eclipse UML2 writes a profile (its Standard profile): the profile at the root, the
  // metaclasses imported, an extension's ends named in attributes, Ecore's annotations beside.
  it('reads a profile as Eclipse UML2 writes it', () => {
    const read = readXmiDiagram(`<?xml version="1.0" encoding="UTF-8"?>
<uml:Profile ${ECLIPSE} xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" xmi:id="_0" name="Garden" URI="http://example.org/Garden" metamodelReference="_import">
  <eAnnotations xmi:id="_note" source="http://www.eclipse.org/uml2/2.0.0/UML">
    <contents xmi:type="ecore:EPackage" xmi:id="_ecore" name="Garden"><eClassifiers xmi:type="ecore:EClass" xmi:id="_seedClass" name="Seed"/></contents>
  </eAnnotations>
  <elementImport xmi:id="_importClass" alias="Class"><importedElement xmi:type="uml:Class" href="pathmap://UML_METAMODELS/UML.metamodel.uml#Class"/></elementImport>
  <packageImport xmi:id="_import"><importedPackage xmi:type="uml:Model" href="pathmap://UML_METAMODELS/UML.metamodel.uml#_0"/></packageImport>
  <packagedElement xmi:type="uml:Extension" xmi:id="Class_Seed" name="Class_Seed" memberEnd="Class_Seed-extension_Seed Seed-base_Class">
    <ownedEnd xmi:type="uml:ExtensionEnd" xmi:id="Class_Seed-extension_Seed" name="extension_Seed" type="Seed" aggregation="composite" association="Class_Seed"/>
  </packagedElement>
  <packagedElement xmi:type="uml:Stereotype" xmi:id="Seed" name="Seed">
    <ownedAttribute xmi:id="Seed-base_Class" name="base_Class" association="Class_Seed">
      <type xmi:type="uml:Class" href="pathmap://UML_METAMODELS/UML.metamodel.uml#Class"/>
    </ownedAttribute>
    <ownedAttribute xmi:id="Seed-depth" name="depth"><type xmi:type="uml:PrimitiveType" href="pathmap://UML_LIBRARIES/UMLPrimitiveTypes.library.uml#Real"/></ownedAttribute>
  </packagedElement>
</uml:Profile>
`)
    expect(read.report.flavour).toBe('Eclipse UML2 (Papyrus)')
    expect(boxes(read)).toEqual([
      ['_0', 'Garden', undefined, { metaclass: 'Profile' }],
      ['Seed', 'Seed', '_0', { metaclass: 'Stereotype', attributes: [{ name: 'depth', type: 'Real' }] }],
      ['metaclass_Class', 'Class', '_0', { metaclass: 'Metaclass' }],
    ])
    expect(lines(read)).toEqual([['Seed', 'metaclass_Class', 'Extension', undefined]])
    expect(notes(read)).toEqual([])
  })

  it('reads a profile in a model as before: its stereotypes where they are applied, what else it holds counted', () => {
    const inModel = OMG_PROFILE.replace('<uml:Profile xmi:id="Kitchen" URI="http://example.org/Kitchen" name="Kitchen">', '<uml:Model xmi:id="Home" name="Home"><packagedElement xmi:type="uml:Profile" xmi:id="Kitchen" URI="http://example.org/Kitchen" name="Kitchen">').replace('</uml:Profile>', '</packagedElement><packagedElement xmi:type="uml:Class" xmi:id="Stove" name="Stove"/></uml:Model>')
    const read = readXmiDiagram(inModel)
    expect(read.diagram.elements.map((one) => one.name)).toEqual(['Stove'])
    expect(read.diagram.relationships).toEqual([])
    expect(notes(read)).toEqual([
      [1, 'Package', 'skipped: in a profile'],
      [1, 'Enumeration', 'skipped: in a profile'],
      [1, 'Class', 'skipped: in a profile'],
      [1, 'Generalization', 'skipped: an end is no element read'],
    ])
  })
})

describe('XMI of other tools: an attribute that is the end of an association', () => {
  it('is no attribute or part of its class, whether it names its association in an attribute or in an element', () => {
    const read = readXmiDiagram(`<?xml version="1.0"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101">
  <uml:Package xmi:id="Shop" name="Shop">
    <packagedElement xmi:id="Basket" xmi:type="uml:Class" name="Basket">
      <ownedAttribute xmi:id="Basket.items" xmi:type="uml:Property" name="items" aggregation="composite"><association xmi:idref="A_items"/><type xmi:idref="Item"/></ownedAttribute>
      <ownedAttribute xmi:id="Basket.owner" xmi:type="uml:Property" name="owner" association="A_owner" type="Buyer"/>
      <ownedAttribute xmi:id="Basket.total" xmi:type="uml:Property" name="total"/>
    </packagedElement>
    <packagedElement xmi:id="Item" xmi:type="uml:Class" name="Item"/>
    <packagedElement xmi:id="Buyer" xmi:type="uml:Class" name="Buyer"/>
    <packagedElement xmi:id="A_items" xmi:type="uml:Association" name="A_items" memberEnd="Basket.items A_items.basket">
      <ownedEnd xmi:id="A_items.basket" xmi:type="uml:Property" name="basket" type="Basket" association="A_items"/>
    </packagedElement>
    <packagedElement xmi:id="A_owner" xmi:type="uml:Association" name="A_owner" memberEnd="Basket.owner A_owner.basket">
      <ownedEnd xmi:id="A_owner.basket" xmi:type="uml:Property" name="basket" type="Basket" association="A_owner"/>
    </packagedElement>
  </uml:Package>
</xmi:XMI>
`)
    // Nor a part of it, composite as it is.
    expect(read.diagram.elements.map((one) => one.name)).toEqual(['Basket', 'Item', 'Buyer'])
    expect(read.diagram.elements.find((one) => one.name === 'Basket')?.uml?.attributes).toEqual([{ name: 'total' }])
    // Each a line, from the type of its first member end.
    expect(lines(read).map(([from, to, metaclass]) => [from, to, metaclass])).toEqual([
      ['Item', 'Basket', 'Association'],
      ['Buyer', 'Basket', 'Association'],
    ])
  })
})

describe('XMI of other tools: a large model', () => {
  it('reads classes and twice as many relationships with work that grows with the file, not its square', () => {
    // Each class a generalization of the one before and a dependency on the first: nothing walks the
    // whole model for each relationship.
    const file = (size: number) => {
      const classes = Array.from({ length: size }, (_, n) => {
        const general = n === 0 ? '' : `<generalization xmi:type="uml:Generalization" xmi:id="g${n}" general="c${n - 1}"/>`
        return `<packagedElement xmi:type="uml:Class" xmi:id="c${n}" name="Plant${n}"><ownedAttribute xmi:type="uml:Property" xmi:id="a${n}" name="height"/>${general}</packagedElement>`
      })
      const uses = Array.from({ length: size - 1 }, (_, n) => `<packagedElement xmi:type="uml:Dependency" xmi:id="d${n}" client="c${n + 1}" supplier="c0"/>`)
      return xmi21([...classes, ...uses].join('\n'))
    }
    expect(growth(100, file, readXmiDiagram)).toBeLessThan(FOUR_TIMES)
    expect(readXmiDiagram(file(400)).report).toMatchObject({ elements: 400, relationships: 2 * 399 })
  })

  it('reads classes, each with a stereotype applied, with work that grows with the file', () => {
    // Nothing looks through every application for each box.
    const file = (size: number) => {
      const classes = Array.from({ length: size }, (_, n) => `<packagedElement xmi:type="uml:Class" xmi:id="c${n}" name="Plant${n}"/>`).join('\n')
      const applied = Array.from({ length: size }, (_, n) => `<thecustomprofile:perennial xmlns:thecustomprofile="http://example.org/garden" xmi:id="s${n}" base_Class="c${n}"/>`).join('\n')
      return xmi21(classes, undefined, applied)
    }
    expect(growth(100, file, readXmiDiagram)).toBeLessThan(FOUR_TIMES)
    expect(readXmiDiagram(file(400)).diagram.elements.at(-1)?.uml?.stereotypes).toEqual(['perennial'])
  })
})

describe('XMI of other tools: many messages through the gates of a use', () => {
  // Each message on a gate goes on to the gate of its name on the other side, the message there and
  // its lifeline (#45). Nothing looks through all of them for each.
  const parts = (size: number, part: (n: number) => string) => Array.from({ length: size }, (_, n) => part(n)).join('\n')
  const occurrence = (id: string, lifeline: string, message: string) => `<fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="${id}" covered="${lifeline}" message="${message}"/>`
  const interaction = (id: string, body: string) => `<packagedElement xmi:type="uml:Interaction" xmi:id="${id}" name="${id}">${body}</packagedElement>`
  const lifeline = (id: string, name: string) => `<lifeline xmi:type="uml:Lifeline" xmi:id="${id}" name="${name}"/>`
  /** The messages from the formal gates of `within` to its lifelines: one, or one each. */
  const within = (size: number, far: (n: number) => number) =>
    interaction('within', `${parts(far(size - 1) + 1, (n) => lifeline(`in${n}`, `Bed ${n}`))}${parts(size, (n) => `<formalGate xmi:type="uml:Gate" xmi:id="f${n}" name="g${n}"/><message xmi:id="n${n}" name="water" sendEvent="f${n}" receiveEvent="o${n}"/>${occurrence(`o${n}`, `in${far(n)}`, `n${n}`)}`)}`)
  /** The messages from the lifeline of `without` to the actual gates of its use of `within`, which says that after them. */
  const without = (size: number) =>
    interaction('without', `${lifeline('out', 'Gardener')}${parts(size, (n) => `<message xmi:id="m${n}" name="order" sendEvent="s${n}" receiveEvent="a${n}"/>${occurrence(`s${n}`, 'out', `m${n}`)}`)}<fragment xmi:type="uml:InteractionUse" xmi:id="use" covered="out">${parts(size, (n) => `<actualGate xmi:type="uml:Gate" xmi:id="a${n}" name="g${n}"/>`)}<refersTo xmi:idref="within"/></fragment>`)
  const read = (text: string) => readXmiDiagram(text, { interaction: true })

  it.each([
    ['one lifeline', () => 0],
    ['a lifeline each', (n: number) => n],
  ] as const)('reads them, on to %s, with work that grows with the file', (_, far) => {
    // Both ways are read: the messages of `without` go on to a formal gate each, those of `within`,
    // read beside it for its use, to an actual gate each.
    const file = (size: number) => xmi21(within(size, far) + without(size))
    // Of so many that looking through a use's gates or the lifelines for each outweighs the reading.
    expect(growth(300, file, read)).toBeLessThan(FOUR_TIMES)
    const { diagram } = read(file(400))
    const ref = diagram.interaction!.fragments.at(-1)!.id
    expect(diagram.interaction!.fragments[399]).toMatchObject({ from: 'out', to: `in${far(399)}`, gate: { end: 'to', name: 'g399', ref } })
    expect(Object.values(diagram.referred!)[0]!.interaction.fragments[399]).toMatchObject({ from: 'out', to: `in${far(399)}`, gate: { end: 'from', name: 'g399' } })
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

describe('XMI that names what it does not have (#119)', () => {
  const invariant = (id: string, said: string, inside = '') => `<fragment xmi:type="uml:StateInvariant" xmi:id="${id}" covered="tap" ${said}><invariant xmi:type="uml:Constraint" xmi:id="${id}c" constrainedElement="gone off">${inside}</invariant></fragment>`
  const interaction = (fragments: string, more = '') => xmi21(`<packagedElement xmi:type="uml:Interaction" xmi:id="watering" name="Watering"><lifeline xmi:type="uml:Lifeline" xmi:id="tap" name="Tap"/>${fragments}</packagedElement>${more}`)

  it('reads a state invariant whose state the file does not have by what else says it, and counts one that says nothing else', () => {
    const states = (read: ReturnType<typeof readXmiDiagram>) => read.diagram.interaction?.stateChanges?.map((change) => change.state)
    const named = readXmiDiagram(interaction(invariant('a', 'name="Open"')), { interaction: true })
    expect(states(named)).toEqual(['Open'])
    expect(named.report.notes).toEqual([])
    // The second state it constrains is there.
    expect(states(readXmiDiagram(interaction(invariant('a', ''), '<packagedElement xmi:type="uml:State" xmi:id="off" name="Off"/>'), { interaction: true }))).toEqual(['Off'])
    const nameless = readXmiDiagram(interaction(invariant('a', '') + invariant('b', '')), { interaction: true })
    expect(states(nameless)).toBeUndefined()
    expect(xmiReportText(nameless.report)).toContain('2 state invariants skipped: it says no state the file has.')
  })

  it('counts an extension of a profile that is only a reference to another file', () => {
    const read = readXmiDiagram(
      '<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001"><uml:Profile name="P" href="other.xmi#p"><packagedElement xmi:type="uml:Extension" xmi:id="x" memberEnd="e"/><ownedAttribute xmi:type="uml:Property" xmi:id="e" name="base_Class"/></uml:Profile></xmi:XMI>',
    )
    expect(read.diagram.elements).toEqual([])
    expect(xmiReportText(read.report)).toBe('0 elements and 0 relationships read. 1 Extension skipped: an end is no element read.')
  })
})

describe('XMI of Drillgram’s own, changed by hand (#119)', () => {
  it.each(['', 'xmi:id=""'])('refuses a boundary without an id (%s) in words, by its name', (id) => {
    const kept = (said: string) => `<xmi:Extension extender="Drillgram"><drillgram ${said}/></xmi:Extension>`
    for (const role of ['boundary', 'enclosing']) {
      const text = xmi21(`${kept('version="1" level="context" elements="A" relationships=""')}<packagedElement xmi:type="uml:Class" xmi:id="A" name="A">${kept('uml="none"')}</packagedElement><packagedElement xmi:type="uml:Component" ${id} name="Shed">${kept(`uml="none" role="${role}" members="A"`)}</packagedElement>`)
      expect(() => readXmiDiagram(text)).toThrow(new DiagramFormatError('This file has a boundary without an id: Shed'))
    }
  })
})

describe('XMI whose elements have an empty id (#119)', () => {
  const LINES = `<packagedElement xmi:type="uml:Class" xmi:id="spade" name="Spade"><generalization xmi:id="g" general="tool"/></packagedElement><packagedElement xmi:type="uml:Dependency" xmi:id="d" supplier="spade"/>`

  it('reads an empty id as none: each a box of its own, that nothing refers to', () => {
    const boxes = (id: string) => xmi21(`<packagedElement xmi:type="uml:Class" ${id} name="Bed"/><packagedElement xmi:type="uml:Class" ${id} name="Pot"/><packagedElement xmi:type="uml:Class" xmi:id="tool" name="Tool"/>${LINES}`)
    const read = readXmiDiagram(boxes('xmi:id=""'))
    expect(read).toEqual(readXmiDiagram(boxes('')))
    expect(read.diagram.elements.map((one) => one.name)).toEqual(['Bed', 'Pot', 'Tool', 'Spade'])
    expect(lines(read)).toEqual([['spade', 'tool', 'Generalization', undefined]])
    // The dependency says no client, and none is made up for it.
    expect(xmiReportText(read.report)).toBe('4 elements and 1 relationship read. 1 Dependency skipped: an end is no element read.')
  })

  it('takes its uuid where the id is empty', () => {
    const read = readXmiDiagram(xmi21(`<packagedElement xmi:type="uml:Class" xmi:id="" xmi:uuid="tool" name="Tool"/><packagedElement xmi:type="uml:Class" xmi:uuid="pot" xmi:id="" name="Pot"/>${LINES}`))
    expect(read.diagram.elements.map((one) => one.id)).toEqual(['tool', 'pot', 'spade'])
    expect(lines(read)).toEqual([['spade', 'tool', 'Generalization', undefined]])
  })

  it('reads a line that such a box owns from that box', () => {
    const read = readXmiDiagram(xmi21('<packagedElement xmi:type="uml:Class" xmi:id="" name="Bed"/><packagedElement xmi:type="uml:Class" xmi:id="" name="Spade"><generalization xmi:id="g" general="tool"/></packagedElement><packagedElement xmi:type="uml:Class" xmi:id="tool" name="Tool"/>'))
    expect(lines(read)).toEqual([[read.diagram.elements.find((one) => one.name === 'Spade')!.id, 'tool', 'Generalization', undefined]])
  })
})
