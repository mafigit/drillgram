// What the reference's reader of XMI says (#119; imports.xmi.spec.ts): each line of its report and
// each refusal with a file, written by hand, that brings it about. The refusals of a diagram that
// cannot be (`validateDiagram`) are those a file of Drillgram's own can come to, changed by hand;
// what no file can say is not here: a constraint of what is none, a pseudostate of no kind, a flag
// that is not true, a frame's colour.

const NS = 'xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101" xmlns:C4="https://github.com/mafigit/drillgram/xmi/C4" xmlns:S="urn:s" xmlns:umldi="http://www.omg.org/spec/UML/20161101/UMLDI"'

/** Another tool's file: what is in its model, and what stands beside the model. */
export const foreign = (inside: string, beside = '', model = 'name="M" xmi:id="m"') => `<xmi:XMI ${NS}><uml:Model ${model}>${inside}</uml:Model>${beside}</xmi:XMI>`
/** The same as Enterprise Architect names itself, with its extension. */
const ofEa = (inside: string, extension: string) => foreign(inside, `<xmi:Extension extender="Enterprise Architect">${extension}</xmi:Extension>`)

const keptOf = (said: string, parts = '') => `<xmi:Extension extender="Drillgram"><drillgram ${said}>${parts}</drillgram></xmi:Extension>`
/** An element of the model in Drillgram's own file: its type, its id, what Drillgram kept of it, what is in it. */
export const one = (type: string, id: string, kept = '', inside = '', said = `name="${id}"`, parts = '') => `<packagedElement xmi:type="uml:${type}" xmi:id="${id}" ${said}>${kept === '' && parts === '' ? '' : keptOf(kept, parts)}${inside}</packagedElement>`
/** Drillgram's own file: its boxes and relationships by name, their elements, what the model keeps, what stands beside it. */
export const own = (elements: string, inside: string, { relationships = '', kept = '', parts = '', beside = '' } = {}) =>
  `<xmi:XMI ${NS}><uml:Model xmi:id="drillgram-model" name="T">${keptOf(`version="1" level="context" elements="${elements}" relationships="${relationships}" ${kept}`, parts)}${inside}</uml:Model>${beside}</xmi:XMI>`

const PLAIN = 'uml="none"'
const a = (kept = PLAIN, inside = '', parts = '') => one('Class', 'A', kept, inside, 'name="A"', parts)
const b = (kept = PLAIN) => one('Class', 'B', kept)
const line = (kept = PLAIN, id = 'A.to.B', type = 'Dependency', inside = '') => one(type, id, kept, inside, '')
const c4 = (kind: string, said = '', on = 'A') => `<C4:${kind} base_Element="${on}" ${said}/>`
const uml = (kept: string, parts = '', type = 'Class', inside = '', said = 'name="A"') => own('A', one(type, 'A', kept, inside, said, parts))
const linked = (kept: string, parts = '', type = 'Dependency') => own('A B', a() + b() + one(type, 'A.to.B', kept, '', '', parts), { relationships: 'A.to.B' })
/** A file of a box A and the interaction of its lifeline. */
const sequence = (inside: string, lifelines = lifeline('A'), extension = '') => own('A', a() + `<packagedElement xmi:type="uml:Interaction" xmi:id="drillgram-interaction" name="I">${extension}${lifelines}${inside}</packagedElement>`)
const lifeline = (box: string, kept = '') => `<lifeline xmi:type="uml:Lifeline" xmi:id="drillgram-interaction-lifeline-${box}" name="${box}">${kept}</lifeline>`
const L = 'covered="drillgram-interaction-lifeline-A"'
const message = (id: string, said = 'name="go"', kept = '') =>
  `<fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="s${id}" ${L} message="drillgram-interaction-${id}"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="r${id}" ${L} message="drillgram-interaction-${id}"/><message xmi:type="uml:Message" xmi:id="drillgram-interaction-${id}" ${said} sendEvent="s${id}" receiveEvent="r${id}">${kept === '' ? '' : keptOf(kept)}</message>`
const gated = (id: string, kept: string, gate = '<formalGate xmi:type="uml:Gate" xmi:id="g" name="in"/>') =>
  `${gate}<fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="r${id}" ${L} message="drillgram-interaction-${id}"/><message xmi:type="uml:Message" xmi:id="drillgram-interaction-${id}" name="go" sendEvent="g" receiveEvent="r${id}">${keptOf(kept)}</message>`
const combined = (id: string, inside: string, said = 'interactionOperator="alt"', kept = '') => `<fragment xmi:type="uml:CombinedFragment" xmi:id="drillgram-interaction-${id}" ${said}>${kept === '' ? '' : keptOf(kept)}${inside}</fragment>`
const operand = (inside = '', guard = '') => `<operand xmi:type="uml:InteractionOperand">${guard}${inside}</operand>`
const timing = (parts: string) => sequence('', lifeline('A'), keptOf('', parts))
const framed = (role: string, said: string, inside = '') => `role="${role}" ${said}${inside}`
const boundary = (said = 'members=""', type = 'C4:SoftwareSystem', id = 'F', more = '') => ({ element: one('Package', id, `${PLAIN} role="boundary" ${said}`), beside: `${type === '' ? '' : `<${type} base_Element="${id}"/>`}${more}` })
const around = (elements: string, given: string, made: { element: string; beside: string }, second = '', more = {}) => own(elements, given + made.element + second, { beside: made.beside, ...more })
const F = boundary()

/** What a file is refused with, and the file. */
export const REFUSED: [words: string, file: string, interaction?: true][] = [
  ['This file is empty: XMI of a UML model was expected.', ' \n\t'],
  ['This is XMI 1.2, of UML 1.x, which Drillgram does not read: export the model as XMI 2.1 or later.', '<XMI xmi.version="1.2"><XMI.header/></XMI>'],
  ['This is XMI 1.1, of UML 1.x, which Drillgram does not read: export the model as XMI 2.1 or later.', '<uml version="1"><argo/><XMI xmi.version="1.1"/></uml>'],
  ['This file has no UML model: XMI with a uml:Model in it was expected.', '<nothing/>'],
  ['This file has no interaction to bring into the sequence diagram.', foreign('<packagedElement xmi:type="uml:Class" xmi:id="a"/>'), true],
  ['This file names a box it does not have: Gone', own('Gone', '')],
  ['This file names a box it does not have: A.to.B', own('A B', a() + b(), { relationships: 'A.to.B' })],
  ['This file has a boundary without an id: S', own('A', a() + `<packagedElement xmi:type="uml:Component" name="S">${keptOf('role="boundary" members="A"')}</packagedElement>`)],
  ['This file has a boundary without an id: S', own('A', a() + `<packagedElement xmi:type="uml:Component" xmi:id="" name="S">${keptOf('role="enclosing" members="A"')}</packagedElement>`)],
  ['This file has a relationship of no known ends: AtoB', own('A B', a() + b() + line(PLAIN, 'AtoB'), { relationships: 'AtoB' })],
  ...(
    [
      ['Invalid element id: "a-b"', own('a-b', one('Class', 'a-b', PLAIN))],
      ['Duplicate element id: A', own('A A', a())],
      ['A person has no technology: A', own('A', a(), { beside: c4('Person', 'technology="Go"') })],
      ['A softwareSystem has no technology: A', own('A', a(), { beside: c4('SoftwareSystem', 'technology=""') })],
      ['Element A has an unknown shape: blob', own('A', a(`${PLAIN} shape="blob"`))],
      ['A person has no shape of its own to choose: A', own('A', a(`${PLAIN} shape="queue"`), { beside: c4('Person') })],
      ['Element A has columns but is no table', own('A', a(PLAIN, '', '<column name="x"/>'))],
      ['Element A: a column has no name', own('A', a(`${PLAIN} shape="table"`, '', '<column name=" "/>'))],
      ['Element A: the column x has an empty type', own('A', a(`${PLAIN} shape="table"`, '', '<column name="x" type=""/>'))],
      ['Element A: the column x has an unknown key: first', own('A', a(`${PLAIN} shape="table"`, '', '<column name="x" key="first"/>'))],
      ['Element A stands inside an unknown element: Z', own('A', a(`${PLAIN} inside="Z"`))],
      ['Element A stands inside itself', own('A B', a(`${PLAIN} inside="B"`) + b(`${PLAIN} inside="A"`))],
      ['Element A stands in a region but inside no element', own('A', a(`${PLAIN} region="r"`))],
      ['Element A stands in a region without a name', own('A B', a(`${PLAIN} region=" " inside="B"`) + b())],
      ['Only a deployment node has instances: A', own('A', a(), { beside: c4('Container', 'instances="3"') })],
      ['Element A has instances that are not a short count: " 3"', own('A', a(), { beside: c4('DeploymentNode', 'instances=" 3"') })],
      ['Element A has an unknown fill: mauve', own('A', a(`${PLAIN} fill="mauve"`))],
      ['Element A is stuck on another but is no sticky note or port', own('A B', a(`${PLAIN} attachedTo="B"`) + b())],
      ['Sticky note A is stuck on an unknown element: Z', own('A', a(`${PLAIN} shape="stickyNote" attachedTo="Z"`))],
      ['Sticky note A is stuck on an unknown element: A', own('A', a(`${PLAIN} shape="stickyNote" attachedTo="A"`))],
      ['Sticky note A is stuck on another sticky note', own('A B', a(`${PLAIN} shape="stickyNote" attachedTo="B"`) + b(`${PLAIN} shape="stickyNote"`))],
      ['Element A: it has an unknown UML metaclass: Signal', uml('', '', 'Signal')],
      ['Element A: it is a pseudostate of an unknown kind: odd', uml('kind="odd"', '', 'Pseudostate')],
      ['Element A: only a pseudostate has a kind', uml('kind="choice"')],
      ['Element A: only an instance specification has a classifier or slots', uml('classifier="B"')],
      ['Element A: only an instance specification has a classifier or slots', uml('', '<slot feature="x"/>')],
      ['Element A: only a profile is applied', uml('applied="true"')],
      ['Element A: only a port or a property has a type', uml('type="B"')],
      ['Element A: only a port or a property has a multiplicity', uml('multiplicity="1"')],
      ['Element A: only a class or a component or a port provides interfaces', uml('', '<interface way="provided" name="I"/>', 'Actor')],
      ['Element A: only a class or a component or a port requires interfaces', uml('', '<interface way="required" name="I"/>', 'Actor')],
      ['Element A: only an interaction use or an interaction names an interaction', uml('interaction="i"')],
      ['Element A: only a constraint has a specification', uml('specification="x"')],
      ['Element A: it has an unknown visibility: secret', uml('', '', 'Class', '', 'name="A" visibility="secret"')],
      ['Element A: it is an instance of an empty classifier', uml('classifier=" "', '', 'InstanceSpecification')],
      ['Element A: its tagged value size of table is empty', own('A', a(''), { beside: '<S:table base_Class="A" size=""/>' })],
      ['Element A: a tagged value of table has no tag', own('A', a(''), { beside: `<S:table base_Class="A">${keptOf('', '<tag value="x"/>')}</S:table>` })],
      ['Element A: its tagged values of   are no object of a stereotype', own('A', a(''), { beside: `<uml:Profile URI="urn:s"><packagedElement xmi:type="uml:Stereotype" name="table">${keptOf('name=" "')}</packagedElement></uml:Profile><S:table base_Class="A" size="3"/>` })],
      ['Element A: a stereotype has no name', own('A', a(''), { beside: `<uml:Profile URI="urn:s"><packagedElement xmi:type="uml:Stereotype" name="table">${keptOf('name=" "')}</packagedElement></uml:Profile><S:table base_Class="A"/>` })],
      ['Element A: a slot has no feature', uml('', '<slot value="1"/>', 'InstanceSpecification')],
      ['Element A: the slot x has an empty value', uml('', '<slot feature="x" value=" "/>', 'InstanceSpecification')],
      ['Element A: an attribute has no name', uml('', '', 'Class', '<ownedAttribute/>')],
      ['Element A: the attribute x has an empty type', uml('', '', 'Class', '<ownedAttribute name="x"><type href="t.uml#"/></ownedAttribute>')],
      ['Element A: the attribute x has an unknown visibility: odd', uml('', '', 'Class', '<ownedAttribute name="x" visibility="odd"/>')],
      ['Element A: the attribute x has an empty multiplicity', uml('', '', 'Class', `<ownedAttribute name="x">${keptOf('multiplicity=""')}</ownedAttribute>`)],
      ['Element A: the attribute x has an empty default', uml('', '', 'Class', '<ownedAttribute name="x"><defaultValue xmi:type="uml:LiteralString"/></ownedAttribute>')],
      ['Element A: an operation has no name', uml('', '', 'Class', '<ownedOperation name=""/>')],
      ['Element A: the operation x has an empty type', uml('', '', 'Class', '<ownedOperation name="x"><ownedParameter direction="return"><type href="#"/></ownedParameter></ownedOperation>')],
      ['Element A: the operation x has an unknown visibility: odd', uml('', '', 'Class', '<ownedOperation name="x" visibility="odd"/>')],
      ['Element A: a parameter has no name', uml('', '', 'Class', '<ownedOperation name="x"><ownedParameter/></ownedOperation>')],
      ['Element A: the parameter p has an empty type', uml('', '', 'Class', '<ownedOperation name="x"><ownedParameter name="p"><type href="#"/></ownedParameter></ownedOperation>')],
      ['Element A: the parameter p has an empty multiplicity', uml('', '', 'Class', `<ownedOperation name="x"><ownedParameter name="p">${keptOf('multiplicity=" "')}</ownedParameter></ownedOperation>`)],
      ['Element A: the parameter p has an empty default', uml('', '', 'Class', '<ownedOperation name="x"><ownedParameter name="p"><defaultValue xmi:type="uml:LiteralString"/></ownedParameter></ownedOperation>')],
      ['Element A: a parameter has an unknown direction: up', uml('', '', 'Class', '<ownedOperation name="x"><ownedParameter name="p" direction="up"/></ownedOperation>')],
      ['Element A: a literal has no name', uml('', '', 'Enumeration', '<ownedLiteral/>')],
      ['Element A: it has an empty type', uml('type=""', '', 'Port')],
      ['Element A: it has an empty multiplicity', uml('multiplicity=""', '', 'Port')],
      ['Element A: its specification is empty', uml('specification=" "', '', 'Constraint')],
      ['Element A: a provided interface has no name', uml('', '<interface way="provided"/>')],
      ['Element A: a required interface has no name', uml('', '<interface way="required" name=" "/>')],
      ['Element A: it names an interaction by an invalid id: a b', uml('interaction="a b"', '', 'Interaction')],
      ['The constraint A is on two relationships', own('A B', one('Constraint', 'A', '', '', 'name="A" constrainedElement="B.to.A B.to.B"') + b() + line(PLAIN, 'B.to.A') + line(PLAIN, 'B.to.B'), { relationships: 'B.to.A B.to.B' })],
      ['Unknown notation: odd', own('A', a(), { kept: 'notation="odd"' })],
      ['The interaction has a lifeline that is no card of it: Z', sequence('', lifeline('Z'))],
      ['The interaction has two lifelines of A', sequence('', lifeline('A') + lifeline('A'))],
      ['The interaction has a fragment without an id', sequence(message('m1', 'name="go"', 'id=""'))],
      ['The interaction has two fragments with the id m1', sequence(message('m1') + combined('f1', operand(), undefined, 'id="m1"'))],
      ['The interaction has a message between what are no lifelines of it: m1', sequence(gated('m1', 'gateLifeline="Z"'))],
      ['The interaction has a message without text: m1', sequence(message('m1', 'name=" "'))],
      ['The interaction has a message with an invalid operation: m1', sequence(message('m1', 'name="go"', 'operation=""'))],
      ['The interaction has a message with an invalid connection: m1', sequence(message('m1', 'name="go"', 'connection=" "'))],
      ['The interaction has a message at an invalid time: m1', sequence(message('m1', 'name="go"', 'at="-1"'))],
      ['The interaction has a message on an invalid gate: m1', sequence(gated('m1', 'gateLifeline="A"', '<formalGate xmi:type="uml:Gate" xmi:id="g"/>'))],
      ['The interaction has an invalid ref fragment: f1', sequence('<fragment xmi:type="uml:InteractionUse" xmi:id="drillgram-interaction-f1" name=" "/>')],
      ['The interaction has an invalid alt fragment: f1', sequence(combined('f1', ''))],
      ['The interaction has a fragment with an invalid text: f1', sequence(combined('f1', operand(), undefined, 'text=""'))],
      ['The interaction has a fragment that names an interaction by an invalid id: f1', sequence('<fragment xmi:type="uml:InteractionUse" xmi:id="drillgram-interaction-f1" name="x" refersTo="drillgram-referred-a.b"/>')],
      ['The interaction has an operand with an invalid guard in f1', sequence(combined('f1', operand('', '<guard><specification xmi:type="uml:LiteralString"/></guard>')))],
      ['The interaction has a message without text: m2', sequence(combined('f1', operand(message('m2', 'name=""').replace(/<message.*/, ''))) + message('m2', 'name=""').replace(/^.*(?=<message)/, ''))],
      ['The interaction has a state change without an id', timing('<stateChange lifeline="A" state="On"/>')],
      ['The interaction has two state changes with the id s1', timing('<stateChange id="s1" lifeline="A" state="On"/><stateChange id="s1" lifeline="A" state="Off"/>')],
      ['The interaction has a state change of what is no lifeline of it: s1', timing('<stateChange id="s1" lifeline="Z" state="On"/>')],
      ['The interaction has an invalid state change: s1', timing('<stateChange id="s1" lifeline="A" at="-1" state="On"/>')],
      ['The interaction has an invalid state change: s2', timing('<stateChange id="s2" lifeline="A"/>')],
      ['The interaction has a constraint without an id', timing('<timeConstraint lifeline="A" text="x"/>')],
      ['The interaction has two constraints with the id c1', timing('<timeConstraint id="c1" lifeline="A" text="x"/><timeConstraint id="c1" lifeline="A" text="x"/>')],
      ['The interaction has a constraint of what is no lifeline of it: c1', timing('<timeConstraint id="c1" text="x"/>')],
      ['The interaction has an invalid constraint: c1', timing('<timeConstraint id="c1" lifeline="A" from="2" to="1" text="x"/>')],
      ['The interaction has an invalid constraint: c2', timing('<timeConstraint id="c2" lifeline="A"/>')],
      ['The interaction pay has an invalid box: "a-b"', own('A', a() + '<packagedElement xmi:type="uml:Interaction" xmi:id="drillgram-referred-pay" name="Pay"><lifeline xmi:type="uml:Lifeline" xmi:id="drillgram-referred-pay-lifeline-a-b"/></packagedElement>')],
      ['The interaction pay has an invalid alt fragment: f1', own('A', a() + '<packagedElement xmi:type="uml:Interaction" xmi:id="drillgram-referred-pay" name="Pay"><fragment xmi:type="uml:CombinedFragment" xmi:id="drillgram-referred-pay-f1" interactionOperator="alt"/></packagedElement>')],
      ['Invalid boundary id: "a-b"', around('A', a(), boundary('members=""', 'C4:Container', 'a-b'))],
      ["The boundary has an element's id: A", own('A', one('Class', 'A', `${PLAIN} role="boundary"`))],
      ['A boundary is a software system or a container, not a box', around('A', a(), boundary('members=""', ''))],
      ['A boundary is a software system or a container, not a person', around('A', a(), boundary('members=""', 'C4:Person'))],
      ['The members of the boundary are known elements, each once, in the order of the elements', around('A B', a() + b(), boundary('members="B A"'))],
      ['The boundary F: only a pseudostate has a kind', around('A', a(), { ...F, element: one('Package', 'F', framed('boundary', 'kind="choice"')) })],
      ['A boundary around (enclosing) needs a boundary inside it', own('A', a() + one('Package', 'E', `${PLAIN} role="enclosing"`))],
      ['Invalid id of the boundary around (enclosing): "A"', around('A', one('Class', 'A', `${PLAIN} role="enclosing"`), F)],
      ['A boundary around (enclosing) is a software system or a container, not a box', around('A', a(), F, one('Package', 'E', `${PLAIN} role="enclosing"`))],
      ['The members of the boundary around (enclosing) are known elements outside the boundary, each once, in the order of the elements', around('A', a(), boundary('members="A"', undefined, undefined, c4('Container', '', 'E')), one('Package', 'E', `${PLAIN} role="enclosing" members="A"`))],
      ['The boundary around E: it has an unknown UML metaclass: Signal', around('A', a(), boundary(undefined, undefined, undefined, c4('Container', '', 'E')), one('Signal', 'E', 'role="enclosing"'))],
      ['Frame f has an unknown style: odd', own('A', a(), { parts: '<frame id="f" name="F" style="odd"/>' })],
      ['Frame f stands in an unknown frame', own('A', a(), { parts: '<frame id="f" name="F" parent="g"/>' })],
      ['Frame f holds an unknown element', own('A', a(), { parts: '<frame id="f" name="F" members="A Z"/>' })],
      ['No relationship runs to or from the boundary around (enclosing)', around('A', a(), boundary(undefined, undefined, undefined, c4('Container', '', 'E')), one('Package', 'E', `${PLAIN} role="enclosing"`) + line(PLAIN, 'A.to.E'), { relationships: 'A.to.E' })],
      ['Relationship A -> B has an unknown colour: mauve', linked(`${PLAIN} colour="mauve"`)],
      ['Relationship A -> B has an unknown line: wavy', linked(`${PLAIN} line="wavy"`)],
      ['Relationship A -> B: it has an unknown UML metaclass: Class', linked('', '', 'Class')],
      ['Relationship A -> B: it has an empty extension point', linked('extensionPoint=""', '', 'Extend')],
      ['Relationship A -> B: its trigger is empty', linked('trigger=" "', '', 'Transition')],
      ['Relationship A -> B: its guard is empty', linked('guard=""', '', 'Transition')],
      ['Relationship A -> B: its effect is empty', linked('effect=""', '', 'Transition')],
      ['Relationship A -> B: it has an unknown visibility: odd', linked('visibility="odd"', '', 'PackageImport')],
      ['Relationship A -> B: its association is empty', linked('association=""', '', 'InstanceSpecification')],
      ['Relationship A -> B: it is a connector of an unknown kind: odd', linked('kind="odd"', '', 'Connector')],
      ['Relationship A -> B: its source end has an empty multiplicity', linked('', '<end at="source" multiplicity=""/>')],
      ['Relationship A -> B: its target end has an empty role', linked('', '<end at="target" role=" "/>')],
      ['Relationship A -> B: its target end has an unknown aggregation: odd', linked('', '<end aggregation="odd"/>')],
      ['Relationship A -> B refers to an unknown element: B', own('A', a() + line(), { relationships: 'A.to.B' })],
    ] as [string, string][]
  ).map(([words, file]): [string, string] => [`This file does not give a diagram Drillgram can show: ${words}`, file]),
]

const cls = (id: string, inside = '', said = '') => `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="${id}" ${said}>${inside}</packagedElement>`
const comment = (id: string, body = id) => `<ownedComment xmi:type="uml:Comment" xmi:id="${id}"><body>${body}</body></ownedComment>`
const interaction = (id: string, inside = '', said = '') => `<packagedElement xmi:type="uml:Interaction" xmi:id="${id}" name="${id}" ${said}><lifeline xmi:type="uml:Lifeline" xmi:id="${id}_l" name="L"/>${inside}</packagedElement>`

/** A line of the report, and a file that has it. */
export const NOTED: [line: string, file: string, interaction?: true][] = [
  ['1 junction read as a choice.', foreign('<packagedElement xmi:type="uml:Pseudostate" xmi:id="j" kind="junction"/><packagedElement xmi:type="uml:State" xmi:id="s"/>')],
  ['2 duplicate ids made unique: the file gives one id to more than one element.', foreign(cls('a') + cls('a') + cls('a'))],
  ['1 found or lost message end skipped: no element of the model, but where Enterprise Architect draws a message from or to.', ofEa(cls('a') + cls('e'), '<elements><element xmi:idref="e" xmi:type="uml:MessageEndpoint"/></elements>')],
  ['1 comment skipped: a box keeps one comment, as its description.', foreign(cls('a', comment('c1') + comment('c2')))],
  ['2 comments skipped: on no diagram and of no box.', foreign(cls('a') + comment('c1') + '<packagedElement xmi:type="uml:Comment"/>')],
  ['1 constraint read as a note: not OCL but Java 17.', foreign(cls('a', '<ownedRule xmi:type="uml:Constraint" xmi:id="r"><specification xmi:type="uml:OpaqueExpression"><language> Java 17 </language><body>x</body></specification></ownedRule>'))],
  ['2 interactions skipped: open a sequence diagram to import it.', foreign(cls('a') + interaction('i') + interaction('k'))],
  ['2 interactions skipped: one is read at a time.', foreign(interaction('i') + interaction('j') + interaction('k')), true],
  ['1 LoopNode read through: Drillgram has no structured node, the nodes in it are read.', foreign('<node xmi:type="uml:LoopNode"><node xmi:type="uml:InitialNode" xmi:id="n"/></node>')],
  ['1 Policy skipped: not supported.', foreign(cls('a') + '<packagedElement xmi:type="uml:Policy"/>')],
  ['2 Policies skipped: not supported.', foreign(cls('a') + '<packagedElement xmi:type="uml:Policy"/>'.repeat(2))],
  ['2 Gateways skipped: not supported.', foreign(cls('a') + '<packagedElement xmi:type="uml:Gateway"/>'.repeat(2))],
  ['2 Indexes skipped: not supported.', foreign(cls('a') + '<packagedElement xmi:type="uml:Index"/>'.repeat(2))],
  ['2 AssociationClasses skipped: not supported.', foreign(cls('a') + '<packagedElement xmi:type="uml:AssociationClass"/>'.repeat(2))],
  ['2 Branches skipped: not supported.', foreign(cls('a') + '<packagedElement xmi:type="uml:Branch"/>'.repeat(2))],
  ['2 Flushes skipped: not supported.', foreign(cls('a') + '<packagedElement xmi:type="uml:Flush"/>'.repeat(2))],
  ['2 Waltzes skipped: not supported.', foreign(cls('a') + '<packagedElement xmi:type="uml:Waltz"/>'.repeat(2))],
  ['2 ys skipped: not supported.', foreign(cls('a') + '<packagedElement xmi:type="uml:y"/>'.repeat(2))],
  ['1 Extension skipped: not supported.', foreign(cls('a') + '<packagedElement xmi:type="uml:Extension"/>')],
  ['2 Classes skipped: in a profile.', foreign(cls('a') + `<packagedElement xmi:type="uml:Profile">${cls('b')}${cls('c')}</packagedElement>`)],
  ['1 Generalization skipped: an end is no element read.', foreign(cls('a', '<generalization general="b"/>'))],
  ['1 association skipped: of more than two ends.', foreign(cls('a') + `<packagedElement xmi:type="uml:Association" memberEnd="x y z">${['x', 'y', 'z'].map((id) => `<ownedEnd xmi:id="${id}" type="a"/>`).join('')}</packagedElement>`)],
  ['1 border colour left out: a box has no colour of its own for its border in Drillgram.', ofEa(cls('a'), '<elements><element xmi:idref="a"><style appearance="BorderColor=255;"/></element></elements>')],
  ['1 text colour left out: a box has no colour of its own for its text in Drillgram.', ofEa(cls('a'), '<elements><element xmi:idref="a"><style appearance="FontColor=255;"/></element></elements>')],
  ['1 line width left out: Drillgram draws every line as wide.', ofEa(cls('a'), '<elements><element xmi:idref="a"><style appearance="BorderWidth=3;"/></element></elements>')],
  ['1 line width left out: Drillgram draws every line as wide.', ofEa(cls('a') + '<packagedElement xmi:type="uml:Dependency" xmi:id="d" client="a" supplier="a"/>', '<connectors><connector xmi:idref="d"><appearance linewidth="2" linecolor="255"/></connector></connectors>')],
  ['2 fonts of a UML style left out: Drillgram draws every text in its own font.', foreign(cls('a'), '<umldi:UMLStyle xmi:type="umldi:UMLStyle" fontName="Arial"/><umldi:UMLStyle xmi:type="umldi:UMLStyle" fontSize="9"/><umldi:UMLStyle xmi:type="umldi:UMLStyle"/>')],
  ['1 message skipped: on a gate that binds to no message.', foreign(interaction('i', '<formalGate xmi:type="uml:Gate" xmi:id="g" name="in"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="r" covered="i_l" message="m"/><message xmi:id="m" name="go" sendEvent="g" receiveEvent="r"/>')), true],
  ['1 message skipped: an end of it is on no lifeline.', foreign(interaction('i', '<message xmi:id="m" name="go"/>')), true],
  ['1 state invariant skipped: it says no state the file has.', foreign(interaction('i', '<fragment xmi:type="uml:StateInvariant" xmi:id="s" covered="i_l"><invariant xmi:type="uml:Constraint" xmi:id="c" constrainedElement="gone"/></fragment>')), true],
  ['1 Extension skipped: an end is no element read.', `<xmi:XMI ${NS}><uml:Profile name="P" href="other.uml#p"><packagedElement xmi:type="uml:Stereotype" xmi:id="s" name="S"><ownedAttribute xmi:id="e" name="base_Class"/></packagedElement><packagedElement xmi:type="uml:Extension" xmi:id="x" memberEnd="e"/></uml:Profile></xmi:XMI>`],
  ['1 message read.', foreign(interaction('i', '<fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="s" covered="i_l" message="m"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="r" covered="i_l" message="m"/><message xmi:id="m" sendEvent="s" receiveEvent="r"/>'))],
  ['1 element and 0 relationships read.', foreign(cls('a'))],
  ['1 element and 0 relationships read, laid out as in the file.', foreign(cls('a'), '<umldi:UMLClassDiagram><ownedElement xmi:type="umldi:UMLShape" modelElement="a"><bounds x="1" y="2"/></ownedElement></umldi:UMLClassDiagram>')],
  ['2 elements and 1 relationship read.', own('A B', a() + b() + line(), { relationships: 'A.to.B' })],
]
