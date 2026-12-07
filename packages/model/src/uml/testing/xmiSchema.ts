import { XMLParser, XMLValidator } from 'fast-xml-parser'

// What an XMI 2.5.1 file of a UML 2.5.1 model must be, checked by its structure: the tests' stand-in
// for a schema (issue #36). OMG publishes no XML schema of UML 2.5.1's instances that may be passed
// on with this repository: its machine-readable files (UML.xmi, XMI.xsd) are under OMG's own terms,
// which are on no licence list of ours (docs/agents/licences.md). So the rules are written here, from
// the specifications: XMI 2.5.1 (formal/15-06-07), chapter 9, how a model is written as XML, and
// UML 2.5.1 (formal/17-12-05), the metaclasses, their properties and types, of what the export writes.
//
// - The root is `xmi:XMI` in XMI 2.5.1's namespace; UML's elements are in UML 2.5.1's.
// - Every element of the model has an `xmi:id`, an XML name, once in the file; one nested in a
//   property says its metaclass in `xmi:type`, which must be concrete and fit the property's type.
// - A property is a known property of the metaclass or one it inherits: a primitive one as an
//   attribute, with a value of its type; a reference as an attribute of ids, or a child with an `href`
//   into OMG's UML or primitive types; a part as a child; at most once when it is single-valued.
// - Every id referred to is in the file, of a fitting metaclass. An association has two ends or
//   more, each of which says it is its end; the ends it owns are among them, those navigable among those.
// - A stereotype is applied by an element named as it is, in its profile's namespace (`URI`), with
//   `base_` the element it is applied to, and its tags of their types; the profile is applied.
// - `xmi:Extension` holds what a tool keeps for itself and says which tool (`extender`); not checked.
// - The layout (#42) is UML's diagram interchange (UMLDI, UML 2.5.1 Annex B, on DI and DC of OMG's
//   Diagram Definition 1.1, formal/15-06-02): each diagram at the root, a concrete diagram of UMLDI's
//   namespace, its `modelElement` what its kind asks (none for a class diagram, the interaction of an
//   interaction diagram); its shapes and edges its `ownedElement`s, nested, each a `umldi:UMLShape`
//   with at most one `dc:Bounds` of real numbers, no size below zero, or a `umldi:UMLEdge` with one
//   `source` and one `target` among the diagram's elements and `dc:Point`s as its `waypoint`s. Each
//   `modelElement` is an element of the model. Prefixes are resolved: what counts is the namespace.
//
// The namespaces of UMLDI, DI and DC are the `URI`s of their packages in OMG's files
// (https://www.omg.org/spec/UML/20161101/UMLDI.xmi, https://www.omg.org/spec/DD/20131001/DI.xmi,
// .../DC.xmi; read 2026-12-03), and so are the names of the metaclasses and properties below.
//
// Only the metaclasses the export writes are known; anything else is a problem, so a new mapping
// (UML 3/15 and on) adds its metaclasses here with its tests.

export const XMI_NS = 'http://www.omg.org/spec/XMI/20131001'
export const UML_NS = 'http://www.omg.org/spec/UML/20161101'
export const UML_HREF = `${UML_NS}/UML.xmi#`
export const PRIMITIVES_HREF = `${UML_NS}/PrimitiveTypes.xmi#`
const PRIMITIVE_TYPES = ['Boolean', 'Integer', 'Real', 'String', 'UnlimitedNatural']
export const UMLDI_NS = `${UML_NS}/UMLDI`
export const DI_NS = 'http://www.omg.org/spec/DD/20131001/DI'
export const DC_NS = 'http://www.omg.org/spec/DD/20131001/DC'

/**
 * The concrete diagrams of UMLDI and what each takes as its `modelElement`: nothing (a class
 * diagram, `no_modelElement`), one element of a metaclass (`required`: exactly one), or any
 * number of any elements. Besides each diagram's own attributes, every one has those of
 * `UMLDiagram`, `DI::Diagram` and `UMLDiagramElement`.
 */
const UMLDI_DIAGRAMS: Record<string, { modelElement: 'none' | 'any' | { type: string; required: boolean }; attributes?: Record<string, Property> }> = {
  UMLClassDiagram: { modelElement: 'none' },
  UMLPackageDiagram: { modelElement: 'any' },
  UMLComponentDiagram: { modelElement: 'any' },
  UMLDeploymentDiagram: { modelElement: 'any' },
  UMLObjectDiagram: { modelElement: 'any' },
  UMLProfileDiagram: { modelElement: 'any' },
  UMLCompositeStructureDiagram: { modelElement: 'any' },
  UMLUseCaseDiagram: { modelElement: { type: 'Behavior', required: false } },
  UMLActivityDiagram: { modelElement: { type: 'Activity', required: true }, attributes: { isActivityFrame: { kind: 'boolean' } } },
  UMLStateMachineDiagram: {
    modelElement: { type: 'StateMachine', required: true },
    attributes: { isCollapseStateIcon: { kind: 'boolean' }, isInheritedDashed: { kind: 'boolean' }, isTransitionOriented: { kind: 'boolean' } },
  },
  UMLInteractionDiagram: {
    modelElement: { type: 'Interaction', required: true },
    attributes: { kind: { kind: 'enum', values: ['sequence', 'communication', 'overview', 'timing', 'table'] }, isLifelineDashed: { kind: 'boolean' } },
  },
}
const DIAGRAM_ATTRIBUTES: Record<string, Property> = {
  name: { kind: 'string' },
  documentation: { kind: 'string' },
  resolution: { kind: 'real' },
  isFrame: { kind: 'boolean' },
  isIso: { kind: 'boolean' },
  isInheritedLighter: { kind: 'boolean' },
  isIcon: { kind: 'boolean' },
}
const REAL = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/

/** An element of the file, its names and those of its attributes resolved to their namespaces. */
export interface XmlElement {
  /** The namespace of its name; '' for none. */
  ns: string
  local: string
  /** Its attributes by their name as written (`xmi:id`, `name`). */
  attributes: Record<string, string>
  /** The namespace of each attribute that has one, by the name as written. */
  attributeNs: Record<string, string>
  children: XmlElement[]
  text: string
  parent?: XmlElement
}

/** The file read: its root, and its elements of the model by their `xmi:id`. */
export interface XmiFile {
  root: XmlElement
  byId: Map<string, XmlElement>
}

type Raw = Record<string, unknown>

function build(raw: Raw, scope: Record<string, string>, parent?: XmlElement): XmlElement | undefined {
  const tag = Object.keys(raw).find((key) => key !== ':@')
  if (tag === undefined || tag === '#text') return undefined
  const attributes = Object.fromEntries(Object.entries((raw[':@'] as Record<string, string> | undefined) ?? {}).map(([k, v]) => [k, String(v)]))
  const names = { ...scope }
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'xmlns') names[''] = value
    else if (name.startsWith('xmlns:')) names[name.slice(6)] = value
  }
  const [prefix, local] = tag.includes(':') ? (tag.split(':', 2) as [string, string]) : ['', tag]
  const attributeNs: Record<string, string> = {}
  for (const name of Object.keys(attributes)) {
    if (name.includes(':') && !name.startsWith('xmlns:')) attributeNs[name] = names[name.split(':', 1)[0]!] ?? `unbound prefix ${name.split(':', 1)[0]}`
  }
  const element: XmlElement = { ns: names[prefix] ?? (prefix === '' ? '' : `unbound prefix ${prefix}`), local, attributes, attributeNs, children: [], text: '', parent }
  for (const child of (raw[tag] as Raw[]) ?? []) {
    if ('#text' in child) element.text += String(child['#text'])
    else {
      const built = build(child, names, element)
      if (built) element.children.push(built)
    }
  }
  return element
}

/** Reads an XMI file; throws when it is no well-formed XML. */
export function readXmi(text: string): XmiFile {
  const wellFormed = XMLValidator.validate(text)
  if (wellFormed !== true) throw new Error(`not well-formed XML: ${wellFormed.err.msg} (line ${wellFormed.err.line})`)
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '',
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    htmlEntities: false,
    processEntities: true,
  })
  const parsed = parser.parse(text) as Raw[]
  const roots = parsed.map((raw) => build(raw, {})).filter((element): element is XmlElement => element !== undefined)
  if (roots.length !== 1) throw new Error(`not one root element but ${roots.length}`)
  const byId = new Map<string, XmlElement>()
  const walk = (element: XmlElement) => {
    const id = element.attributes['xmi:id']
    if (id !== undefined && element.attributeNs['xmi:id'] === XMI_NS && !byId.has(id)) byId.set(id, element)
    element.children.forEach(walk)
  }
  walk(roots[0]!)
  return { root: roots[0]!, byId }
}

// The metamodel, as far as the export writes it (UML 2.5.1, its abstract syntax).

type Property =
  | { kind: 'string' | 'boolean' | 'integer' | 'unlimited' | 'real' }
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'ref'; type: string; many?: true; required?: true }
  | { kind: 'part'; type: string; many?: true }
  | { kind: 'text'; many?: true }

interface Metaclass {
  general: string[]
  abstract?: true
  properties?: Record<string, Property>
}

const VISIBILITIES = ['public', 'private', 'protected', 'package'] as const

export const METACLASSES: Record<string, Metaclass> = {
  Element: { general: [], abstract: true, properties: { ownedComment: { kind: 'part', type: 'Comment', many: true } } },
  NamedElement: { general: ['Element'], abstract: true, properties: { name: { kind: 'string' }, visibility: { kind: 'enum', values: VISIBILITIES } } },
  PackageableElement: { general: ['NamedElement'], abstract: true },
  Namespace: {
    general: ['NamedElement'],
    abstract: true,
    properties: {
      // A namespace's rules: its constraints, OCL among them (UML 10/15), a guard.
      ownedRule: { kind: 'part', type: 'Constraint', many: true },
      packageImport: { kind: 'part', type: 'PackageImport', many: true },
    },
  },
  RedefinableElement: { general: ['NamedElement'], abstract: true, properties: { isLeaf: { kind: 'boolean' } } },
  Type: { general: ['PackageableElement'], abstract: true },
  TypedElement: { general: ['NamedElement'], abstract: true, properties: { type: { kind: 'ref', type: 'Type' } } },
  MultiplicityElement: {
    general: ['Element'],
    abstract: true,
    properties: {
      isOrdered: { kind: 'boolean' },
      isUnique: { kind: 'boolean' },
      lowerValue: { kind: 'part', type: 'ValueSpecification' },
      upperValue: { kind: 'part', type: 'ValueSpecification' },
    },
  },
  Package: {
    general: ['Namespace', 'PackageableElement'],
    properties: {
      packageMerge: { kind: 'part', type: 'PackageMerge', many: true },
      URI: { kind: 'string' },
      packagedElement: { kind: 'part', type: 'PackageableElement', many: true },
      profileApplication: { kind: 'part', type: 'ProfileApplication', many: true },
    },
  },
  Model: { general: ['Package'], properties: { viewpoint: { kind: 'string' } } },
  Profile: { general: ['Package'], properties: { metaclassReference: { kind: 'part', type: 'ElementImport', many: true } } },
  ElementImport: { general: ['Element'], properties: { importedElement: { kind: 'ref', type: 'PackageableElement' }, alias: { kind: 'string' }, visibility: { kind: 'enum', values: VISIBILITIES } } },
  ProfileApplication: { general: ['DirectedRelationship'], properties: { appliedProfile: { kind: 'ref', type: 'Profile' }, isStrict: { kind: 'boolean' } } },
  Classifier: {
    general: ['Namespace', 'RedefinableElement', 'Type'],
    abstract: true,
    properties: { isAbstract: { kind: 'boolean' }, isFinalSpecialization: { kind: 'boolean' }, generalization: { kind: 'part', type: 'Generalization', many: true } },
  },
  BehavioredClassifier: {
    general: ['Classifier'],
    abstract: true,
    properties: { interfaceRealization: { kind: 'part', type: 'InterfaceRealization', many: true } },
  },
  StructuredClassifier: {
    general: ['Classifier'],
    abstract: true,
    properties: { ownedAttribute: { kind: 'part', type: 'Property', many: true }, ownedConnector: { kind: 'part', type: 'Connector', many: true } },
  },
  Class: {
    general: ['BehavioredClassifier', 'StructuredClassifier'],
    properties: {
      isActive: { kind: 'boolean' },
      ownedOperation: { kind: 'part', type: 'Operation', many: true },
      nestedClassifier: { kind: 'part', type: 'Classifier', many: true },
    },
  },
  Stereotype: { general: ['Class'] },
  Interface: {
    general: ['Classifier'],
    properties: {
      ownedAttribute: { kind: 'part', type: 'Property', many: true },
      ownedOperation: { kind: 'part', type: 'Operation', many: true },
      nestedClassifier: { kind: 'part', type: 'Classifier', many: true },
    },
  },
  DataType: {
    general: ['Classifier'],
    properties: { ownedAttribute: { kind: 'part', type: 'Property', many: true }, ownedOperation: { kind: 'part', type: 'Operation', many: true } },
  },
  PrimitiveType: { general: ['DataType'] },
  Enumeration: { general: ['DataType'], properties: { ownedLiteral: { kind: 'part', type: 'EnumerationLiteral', many: true } } },
  EnumerationLiteral: { general: ['PackageableElement'] },
  Feature: { general: ['RedefinableElement'], abstract: true, properties: { isStatic: { kind: 'boolean' } } },
  StructuralFeature: { general: ['Feature', 'TypedElement', 'MultiplicityElement'], abstract: true, properties: { isReadOnly: { kind: 'boolean' } } },
  Property: {
    general: ['StructuralFeature', 'ConnectableElement', 'DeploymentTarget'],
    properties: {
      aggregation: { kind: 'enum', values: ['none', 'shared', 'composite'] },
      association: { kind: 'ref', type: 'Association' },
      isDerived: { kind: 'boolean' },
      isDerivedUnion: { kind: 'boolean' },
      isID: { kind: 'boolean' },
      defaultValue: { kind: 'part', type: 'ValueSpecification' },
    },
  },
  ExtensionEnd: { general: ['Property'] },
  BehavioralFeature: {
    general: ['Feature', 'Namespace'],
    abstract: true,
    properties: { isAbstract: { kind: 'boolean' }, ownedParameter: { kind: 'part', type: 'Parameter', many: true } },
  },
  // An operation's pre- and postconditions and body are its rules (UML 10/15, #42): constraints it owns.
  Operation: {
    general: ['BehavioralFeature'],
    properties: {
      isQuery: { kind: 'boolean' },
      precondition: { kind: 'ref', type: 'Constraint', many: true },
      postcondition: { kind: 'ref', type: 'Constraint', many: true },
      bodyCondition: { kind: 'ref', type: 'Constraint' },
    },
  },
  Parameter: {
    general: ['TypedElement', 'MultiplicityElement'],
    properties: {
      direction: { kind: 'enum', values: ['in', 'inout', 'out', 'return'] },
      defaultValue: { kind: 'part', type: 'ValueSpecification' },
      isException: { kind: 'boolean' },
      isStream: { kind: 'boolean' },
    },
  },
  Relationship: { general: ['Element'], abstract: true },
  DirectedRelationship: { general: ['Relationship'], abstract: true },
  Association: {
    general: ['Relationship', 'Classifier'],
    properties: {
      isDerived: { kind: 'boolean' },
      memberEnd: { kind: 'ref', type: 'Property', many: true },
      ownedEnd: { kind: 'part', type: 'Property', many: true },
      navigableOwnedEnd: { kind: 'ref', type: 'Property', many: true },
    },
  },
  Extension: { general: ['Association'] },
  Generalization: { general: ['DirectedRelationship'], properties: { general: { kind: 'ref', type: 'Classifier' }, isSubstitutable: { kind: 'boolean' } } },
  Dependency: {
    general: ['DirectedRelationship', 'PackageableElement'],
    properties: { client: { kind: 'ref', type: 'NamedElement', many: true }, supplier: { kind: 'ref', type: 'NamedElement', many: true } },
  },
  Usage: { general: ['Dependency'] },
  Abstraction: { general: ['Dependency'] },
  Realization: { general: ['Abstraction'] },
  InterfaceRealization: {
    general: ['Realization'],
    properties: { contract: { kind: 'ref', type: 'Interface' }, implementingClassifier: { kind: 'ref', type: 'BehavioredClassifier' } },
  },
  Comment: { general: ['Element'], properties: { body: { kind: 'text' }, annotatedElement: { kind: 'ref', type: 'Element', many: true } } },
  ValueSpecification: { general: ['TypedElement', 'PackageableElement'], abstract: true },
  LiteralSpecification: { general: ['ValueSpecification'], abstract: true },
  LiteralInteger: { general: ['LiteralSpecification'], properties: { value: { kind: 'integer' } } },
  LiteralUnlimitedNatural: { general: ['LiteralSpecification'], properties: { value: { kind: 'unlimited' } } },
  LiteralReal: { general: ['LiteralSpecification'], properties: { value: { kind: 'real' } } },
  LiteralString: { general: ['LiteralSpecification'], properties: { value: { kind: 'string' } } },
  LiteralBoolean: { general: ['LiteralSpecification'], properties: { value: { kind: 'boolean' } } },
  OpaqueExpression: { general: ['ValueSpecification'], properties: { body: { kind: 'text', many: true }, language: { kind: 'text', many: true } } },
  // The metaclasses of the diagrams after the class diagram (UML 3/15 to 9/15), as their mappings
  // write them (#37, part A), and as a stereotype of a profile may extend them (UML 15/15).
  // The use case diagram.
  Actor: { general: ['BehavioredClassifier'] },
  UseCase: {
    general: ['BehavioredClassifier'],
    properties: {
      subject: { kind: 'ref', type: 'Classifier', many: true },
      include: { kind: 'part', type: 'Include', many: true },
      extend: { kind: 'part', type: 'Extend', many: true },
      extensionPoint: { kind: 'part', type: 'ExtensionPoint', many: true },
    },
  },
  ExtensionPoint: { general: ['RedefinableElement'] },
  Include: { general: ['DirectedRelationship', 'NamedElement'], properties: { addition: { kind: 'ref', type: 'UseCase' } } },
  Extend: {
    general: ['DirectedRelationship', 'NamedElement'],
    properties: { extendedCase: { kind: 'ref', type: 'UseCase' }, extensionLocation: { kind: 'ref', type: 'ExtensionPoint', many: true }, condition: { kind: 'part', type: 'Constraint' } },
  },
  // What a guard, an effect and a trigger are made of. A constraint (UML 10/15): the elements it
  // constrains, its specification in a language (OCL).
  Constraint: { general: ['PackageableElement'], properties: { specification: { kind: 'part', type: 'ValueSpecification' }, constrainedElement: { kind: 'ref', type: 'Element', many: true } } },
  Behavior: { general: ['Class'], abstract: true, properties: { isReentrant: { kind: 'boolean' } } },
  OpaqueBehavior: { general: ['Behavior'], properties: { body: { kind: 'text', many: true }, language: { kind: 'text', many: true } } },
  Event: { general: ['PackageableElement'], abstract: true },
  MessageEvent: { general: ['Event'], abstract: true },
  AnyReceiveEvent: { general: ['MessageEvent'] },
  Trigger: { general: ['NamedElement'], properties: { event: { kind: 'ref', type: 'Event' } } },
  // The state machine diagram.
  StateMachine: { general: ['Behavior'], properties: { region: { kind: 'part', type: 'Region', many: true }, connectionPoint: { kind: 'part', type: 'Pseudostate', many: true } } },
  Region: { general: ['Namespace', 'RedefinableElement'], properties: { subvertex: { kind: 'part', type: 'Vertex', many: true }, transition: { kind: 'part', type: 'Transition', many: true } } },
  Vertex: { general: ['NamedElement', 'RedefinableElement'], abstract: true },
  State: { general: ['Namespace', 'RedefinableElement', 'Vertex'], properties: { region: { kind: 'part', type: 'Region', many: true }, connectionPoint: { kind: 'part', type: 'Pseudostate', many: true } } },
  FinalState: { general: ['State'] },
  Pseudostate: {
    general: ['Vertex'],
    properties: { kind: { kind: 'enum', values: ['initial', 'deepHistory', 'shallowHistory', 'join', 'fork', 'junction', 'choice', 'entryPoint', 'exitPoint', 'terminate'] } },
  },
  Transition: {
    general: ['Namespace', 'RedefinableElement'],
    properties: {
      kind: { kind: 'enum', values: ['internal', 'local', 'external'] },
      source: { kind: 'ref', type: 'Vertex' },
      target: { kind: 'ref', type: 'Vertex' },
      guard: { kind: 'ref', type: 'Constraint' },
      effect: { kind: 'part', type: 'Behavior' },
      trigger: { kind: 'part', type: 'Trigger', many: true },
    },
  },
  // The activity diagram.
  Activity: {
    general: ['Behavior'],
    properties: { node: { kind: 'part', type: 'ActivityNode', many: true }, edge: { kind: 'part', type: 'ActivityEdge', many: true }, group: { kind: 'part', type: 'ActivityGroup', many: true } },
  },
  ActivityNode: { general: ['RedefinableElement'], abstract: true },
  ExecutableNode: { general: ['ActivityNode'], abstract: true },
  Action: { general: ['ExecutableNode'], abstract: true },
  OpaqueAction: { general: ['Action'], properties: { body: { kind: 'text', many: true }, language: { kind: 'text', many: true } } },
  CallBehaviorAction: { general: ['Action'], properties: { behavior: { kind: 'ref', type: 'Behavior', required: true } } },
  ObjectNode: { general: ['ActivityNode', 'TypedElement'], abstract: true },
  CentralBufferNode: { general: ['ObjectNode'] },
  ControlNode: { general: ['ActivityNode'], abstract: true },
  InitialNode: { general: ['ControlNode'] },
  FinalNode: { general: ['ControlNode'], abstract: true },
  ActivityFinalNode: { general: ['FinalNode'] },
  FlowFinalNode: { general: ['FinalNode'] },
  DecisionNode: { general: ['ControlNode'] },
  MergeNode: { general: ['ControlNode'] },
  ForkNode: { general: ['ControlNode'] },
  JoinNode: { general: ['ControlNode'] },
  ActivityEdge: {
    general: ['RedefinableElement'],
    abstract: true,
    properties: { source: { kind: 'ref', type: 'ActivityNode' }, target: { kind: 'ref', type: 'ActivityNode' }, guard: { kind: 'part', type: 'ValueSpecification' }, weight: { kind: 'part', type: 'ValueSpecification' } },
  },
  ControlFlow: { general: ['ActivityEdge'] },
  ObjectFlow: { general: ['ActivityEdge'] },
  ActivityGroup: { general: ['NamedElement'], abstract: true },
  ActivityPartition: {
    general: ['ActivityGroup'],
    properties: { node: { kind: 'ref', type: 'ActivityNode', many: true }, subpartition: { kind: 'part', type: 'ActivityPartition', many: true }, represents: { kind: 'ref', type: 'Element' } },
  },
  InterruptibleActivityRegion: { general: ['ActivityGroup'], properties: { node: { kind: 'ref', type: 'ActivityNode', many: true }, interruptingEdge: { kind: 'ref', type: 'ActivityEdge', many: true } } },
  // The sequence diagram: an interaction, its lifelines, messages and fragments.
  ConnectableElement: { general: ['TypedElement'], abstract: true },
  Interaction: {
    general: ['Behavior', 'InteractionFragment'],
    properties: {
      lifeline: { kind: 'part', type: 'Lifeline', many: true },
      message: { kind: 'part', type: 'Message', many: true },
      fragment: { kind: 'part', type: 'InteractionFragment', many: true },
      formalGate: { kind: 'part', type: 'Gate', many: true },
    },
  },
  InteractionFragment: { general: ['NamedElement'], abstract: true, properties: { covered: { kind: 'ref', type: 'Lifeline', many: true } } },
  Lifeline: { general: ['NamedElement'], properties: { represents: { kind: 'ref', type: 'ConnectableElement' } } },
  Message: {
    general: ['NamedElement'],
    properties: {
      messageSort: { kind: 'enum', values: ['synchCall', 'asynchCall', 'asynchSignal', 'createMessage', 'deleteMessage', 'reply'] },
      sendEvent: { kind: 'ref', type: 'MessageEnd' },
      receiveEvent: { kind: 'ref', type: 'MessageEnd' },
      signature: { kind: 'ref', type: 'NamedElement' },
    },
  },
  MessageEnd: { general: ['NamedElement'], abstract: true, properties: { message: { kind: 'ref', type: 'Message' } } },
  // A message's end on the border of an interaction or an interaction use (17.4.3.3, #45).
  Gate: { general: ['MessageEnd'] },
  // Concrete in UML 2.5.1 (17.12.23): a point in time on a lifeline that is no message's end, as a timing diagram has them (#42).
  OccurrenceSpecification: { general: ['InteractionFragment'] },
  MessageOccurrenceSpecification: { general: ['OccurrenceSpecification', 'MessageEnd'] },
  DestructionOccurrenceSpecification: { general: ['MessageOccurrenceSpecification'] },
  CombinedFragment: {
    general: ['InteractionFragment'],
    properties: {
      interactionOperator: { kind: 'enum', values: ['seq', 'alt', 'opt', 'break', 'par', 'strict', 'loop', 'critical', 'neg', 'assert', 'ignore', 'consider'] },
      operand: { kind: 'part', type: 'InteractionOperand', many: true },
    },
  },
  InteractionOperand: { general: ['InteractionFragment', 'Namespace'], properties: { guard: { kind: 'part', type: 'InteractionConstraint' }, fragment: { kind: 'part', type: 'InteractionFragment', many: true } } },
  InteractionConstraint: { general: ['Constraint'] },
  InteractionUse: { general: ['InteractionFragment'], properties: { refersTo: { kind: 'ref', type: 'Interaction', required: true }, actualGate: { kind: 'part', type: 'Gate', many: true } } },
  // The timing diagram (UML 2.5.1, 17.12, #42): a state invariant on a lifeline; and what fixes when
  // things happen (8.4): time and duration constraints, their intervals, time expressions and durations,
  // the observations of a time or a duration.
  StateInvariant: { general: ['InteractionFragment'], properties: { invariant: { kind: 'part', type: 'Constraint' } } },
  IntervalConstraint: { general: ['Constraint'] },
  TimeConstraint: { general: ['IntervalConstraint'], properties: { specification: { kind: 'part', type: 'TimeInterval' }, firstEvent: { kind: 'boolean' } } },
  DurationConstraint: { general: ['IntervalConstraint'], properties: { specification: { kind: 'part', type: 'DurationInterval' } } },
  Interval: { general: ['ValueSpecification'], properties: { min: { kind: 'ref', type: 'ValueSpecification' }, max: { kind: 'ref', type: 'ValueSpecification' } } },
  TimeInterval: { general: ['Interval'], properties: { min: { kind: 'ref', type: 'TimeExpression' }, max: { kind: 'ref', type: 'TimeExpression' } } },
  DurationInterval: { general: ['Interval'], properties: { min: { kind: 'ref', type: 'Duration' }, max: { kind: 'ref', type: 'Duration' } } },
  TimeExpression: { general: ['ValueSpecification'], properties: { expr: { kind: 'part', type: 'ValueSpecification' }, observation: { kind: 'ref', type: 'Observation', many: true } } },
  Duration: { general: ['ValueSpecification'], properties: { expr: { kind: 'part', type: 'ValueSpecification' }, observation: { kind: 'ref', type: 'Observation', many: true } } },
  Observation: { general: ['PackageableElement'], abstract: true },
  TimeObservation: { general: ['Observation'], properties: { event: { kind: 'ref', type: 'NamedElement' }, firstEvent: { kind: 'boolean' } } },
  DurationObservation: { general: ['Observation'], properties: { event: { kind: 'ref', type: 'NamedElement', many: true } } },
  // The component diagram and the composite structure (J109): a component, its ports, parts and connectors.
  Component: { general: ['Class'] },
  Port: { general: ['Property'] },
  Connector: { general: ['Feature'], properties: { end: { kind: 'part', type: 'ConnectorEnd', many: true }, type: { kind: 'ref', type: 'Association' } } },
  ConnectorEnd: { general: ['MultiplicityElement'], properties: { role: { kind: 'ref', type: 'ConnectableElement', required: true }, partWithPort: { kind: 'ref', type: 'Property' } } },
  // The deployment, package and object diagrams (J110).
  DeploymentTarget: { general: ['NamedElement'], abstract: true, properties: { deployment: { kind: 'part', type: 'Deployment', many: true } } },
  DeployedArtifact: { general: ['NamedElement'], abstract: true },
  Node: { general: ['Class', 'DeploymentTarget'], properties: { nestedNode: { kind: 'part', type: 'Node', many: true } } },
  Device: { general: ['Node'] },
  ExecutionEnvironment: { general: ['Node'] },
  Artifact: {
    general: ['Classifier', 'DeployedArtifact'],
    properties: {
      fileName: { kind: 'string' },
      ownedAttribute: { kind: 'part', type: 'Property', many: true },
      ownedOperation: { kind: 'part', type: 'Operation', many: true },
      nestedArtifact: { kind: 'part', type: 'Artifact', many: true },
      manifestation: { kind: 'part', type: 'Manifestation', many: true },
    },
  },
  Manifestation: { general: ['Abstraction'], properties: { utilizedElement: { kind: 'ref', type: 'PackageableElement' } } },
  Deployment: { general: ['Dependency'], properties: { deployedArtifact: { kind: 'ref', type: 'DeployedArtifact', many: true } } },
  CommunicationPath: { general: ['Association'] },
  PackageImport: { general: ['DirectedRelationship'], properties: { importedPackage: { kind: 'ref', type: 'Package' }, visibility: { kind: 'enum', values: ['public', 'private'] } } },
  PackageMerge: { general: ['DirectedRelationship'], properties: { mergedPackage: { kind: 'ref', type: 'Package' } } },
  InstanceSpecification: {
    general: ['DeploymentTarget', 'PackageableElement', 'DeployedArtifact'],
    properties: { classifier: { kind: 'ref', type: 'Classifier', many: true }, slot: { kind: 'part', type: 'Slot', many: true }, specification: { kind: 'part', type: 'ValueSpecification' } },
  },
  Slot: { general: ['Element'], properties: { definingFeature: { kind: 'ref', type: 'StructuralFeature' }, value: { kind: 'part', type: 'ValueSpecification', many: true } } },
  InstanceValue: { general: ['ValueSpecification'], properties: { instance: { kind: 'ref', type: 'InstanceSpecification' } } },
}

/** Whether `metaclass` is `type` or one of its kinds. */
export function conforms(metaclass: string, type: string): boolean {
  if (metaclass === type) return true
  return (METACLASSES[metaclass]?.general ?? []).some((general) => conforms(general, type))
}

/** The properties of a metaclass, its own and those it inherits. */
function propertiesOf(metaclass: string): Record<string, Property> {
  const own = METACLASSES[metaclass]
  if (!own) return {}
  return Object.assign({}, ...own.general.map(propertiesOf), own.properties ?? {})
}

const NCNAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/

/** The metaclass of an element of the model: its `xmi:type`, or its tag when it stands at the root. */
function metaclassOf(element: XmlElement): string | undefined {
  const type = element.attributes['xmi:type']
  if (type !== undefined) return type.startsWith('uml:') ? type.slice(4) : undefined
  return element.ns === UML_NS ? element.local : undefined
}

/**
 * What is wrong with an XMI file of a UML 2.5.1 model, in words; nothing when it is valid. See the
 * top of this file for what is checked.
 */
export function xmiProblems(text: string): string[] {
  let file: XmiFile
  try {
    file = readXmi(text)
  } catch (error) {
    return [(error as Error).message]
  }
  return xmiFileProblems(file)
}

/** The same, of a file `readXmi` has read: a test that looks further into the file reads it once. */
export function xmiFileProblems(file: XmiFile): string[] {
  const problems: string[] = []
  const { root } = file
  if (root.ns !== XMI_NS || root.local !== 'XMI') return [`the root is not xmi:XMI of XMI 2.5.1 (${XMI_NS}) but ${root.local} of ${root.ns}`]
  for (const name of Object.keys(root.attributes)) {
    if (name !== 'xmlns' && !name.startsWith('xmlns:')) problems.push(`xmi:XMI has an attribute it may not have: ${name}`)
  }

  const ids = new Map<string, XmlElement>()
  const said = (element: XmlElement) => `${element.local}${element.attributes['xmi:id'] ? ` ${element.attributes['xmi:id']}` : ''}`

  // The metaclass of each element of the model, the ids it refers to and the stereotypes applied.
  const typed = new Map<XmlElement, string>()
  const references: { from: XmlElement; property: string; id: string; type: string }[] = []
  const applications: XmlElement[] = []
  const diagrams: XmlElement[] = []

  const identify = (element: XmlElement) => {
    const id = element.attributes['xmi:id']
    if (id === undefined) return problems.push(`${said(element)} has no xmi:id`)
    if (!NCNAME.test(id)) problems.push(`the xmi:id ${JSON.stringify(id)} is no XML name`)
    if (ids.has(id)) problems.push(`the xmi:id ${id} is given twice`)
    ids.set(id, element)
  }

  const value = (element: XmlElement, name: string, property: Property, written: string) => {
    const where = `${said(element)}: ${name}`
    switch (property.kind) {
      case 'string':
        return
      case 'boolean':
        if (written !== 'true' && written !== 'false') problems.push(`${where} is no Boolean: ${written}`)
        return
      case 'integer':
        if (!/^-?\d+$/.test(written)) problems.push(`${where} is no Integer: ${written}`)
        return
      case 'real':
        // XML Schema's double, as XMI writes UML's Real.
        if (!/^(-?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?|-?INF|NaN)$/.test(written)) problems.push(`${where} is no Real: ${written}`)
        return
      case 'unlimited':
        if (!/^(\d+|\*)$/.test(written)) problems.push(`${where} is no UnlimitedNatural: ${written}`)
        return
      case 'real':
        if (!REAL.test(written)) problems.push(`${where} is no Real: ${written}`)
        return
      case 'enum':
        if (!property.values.includes(written)) problems.push(`${where} is none of ${property.values.join(', ')}: ${written}`)
        return
      case 'ref': {
        const list = written.split(/\s+/).filter(Boolean)
        if (!property.many && list.length !== 1) problems.push(`${where} refers to ${list.length} elements, not one`)
        for (const id of list) references.push({ from: element, property: name, id, type: property.type })
        return
      }
      default:
        problems.push(`${where} is written as an attribute but is a ${property.kind}`)
    }
  }

  const href = (element: XmlElement, owner: XmlElement, name: string, type: string) => {
    const target = element.attributes.href!
    const at = `${said(owner)}: ${name}`
    if (target.startsWith(PRIMITIVES_HREF)) {
      const primitive = target.slice(PRIMITIVES_HREF.length)
      if (!PRIMITIVE_TYPES.includes(primitive)) problems.push(`${at} refers to no primitive type of UML: ${primitive}`)
      else if (!conforms('PrimitiveType', type)) problems.push(`${at} must be a ${type}, not a PrimitiveType`)
    } else if (target.startsWith(UML_HREF)) {
      const metaclass = target.slice(UML_HREF.length)
      if (!METACLASSES[metaclass]) problems.push(`${at} refers to no metaclass of UML: ${metaclass}`)
      else if (!conforms('Class', type)) problems.push(`${at} must be a ${type}, not a metaclass`)
      // A reader makes the element it is told before it reads UML.xmi: the property's type (Element,
      // Type, PackageableElement) is abstract, so it must be told a class (Eclipse UML2 refuses it so, #43).
      if (element.attributes['xmi:type'] !== 'uml:Class') problems.push(`${at} refers to the metaclass ${metaclass} by href without xmi:type="uml:Class"`)
    } else problems.push(`${at} refers to a file outside UML 2.5.1: ${target}`)
  }

  const check = (element: XmlElement, metaclass: string) => {
    typed.set(element, metaclass)
    identify(element)
    const meta = METACLASSES[metaclass]
    if (!meta) return problems.push(`${said(element)} is of no metaclass UML 2.5.1 has here: ${metaclass}`)
    if (meta.abstract) problems.push(`${said(element)} is of an abstract metaclass: ${metaclass}`)
    const properties = propertiesOf(metaclass)
    const count = new Map<string, number>()
    const once = (name: string) => count.set(name, (count.get(name) ?? 0) + 1)
    for (const [name, written] of Object.entries(element.attributes)) {
      if (name.startsWith('xmlns')) continue
      if (name.includes(':')) {
        if (element.attributeNs[name] !== XMI_NS || !['xmi:id', 'xmi:type', 'xmi:uuid'].includes(name)) problems.push(`${said(element)} has an attribute it may not have: ${name}`)
        continue
      }
      const property = properties[name]
      if (!property) {
        problems.push(`a ${metaclass} has no property ${name} (${said(element)})`)
        continue
      }
      once(name)
      value(element, name, property, written)
    }
    for (const child of element.children) {
      if (child.ns === XMI_NS && child.local === 'Extension') {
        extension(child)
        continue
      }
      const name = child.local
      const property = child.ns === '' ? properties[name] : undefined
      if (!property) {
        problems.push(`a ${metaclass} has no property ${name} (${said(element)})`)
        continue
      }
      once(name)
      if (property.kind === 'text') {
        if (child.children.length > 0 || Object.keys(child.attributes).length > 0) problems.push(`${said(element)}: ${name} holds more than text`)
        continue
      }
      if (property.kind === 'ref') {
        if (child.attributes.href !== undefined) href(child, element, name, property.type)
        else if (child.attributes['xmi:idref'] !== undefined) value(element, name, property, child.attributes['xmi:idref'])
        else problems.push(`${said(element)}: ${name} refers to nothing (no href, no xmi:idref)`)
        continue
      }
      if (property.kind !== 'part') {
        problems.push(`${said(element)}: ${name} is a ${property.kind}, written as an attribute`)
        continue
      }
      const type = child.attributes['xmi:type']
      if (type === undefined) {
        problems.push(`${said(element)}: ${name} says no xmi:type`)
        continue
      }
      const nested = type.startsWith('uml:') ? type.slice(4) : type
      if (!type.startsWith('uml:')) problems.push(`${said(element)}: ${name} is of a type outside UML: ${type}`)
      else if (METACLASSES[nested] && !conforms(nested, property.type)) problems.push(`${said(element)}: ${name} must be a ${property.type}, not a ${nested}`)
      check(child, nested)
    }
    for (const [name, times] of count) {
      const property = properties[name]!
      if (times > 1 && !('many' in property && property.many)) problems.push(`${said(element)}: ${name} is given ${times} times but holds one`)
    }
    // What UML asks for at least once (#43): a call behavior action's behavior, an interaction use's
    // interaction, a connector end's role.
    for (const [name, property] of Object.entries(properties)) if (property.kind === 'ref' && property.required && !count.has(name)) problems.push(`${said(element)}: ${name} is required`)
    // A port is composite (UML 2.5.1, 11.8.14, port_aggregation).
    if (metaclass === 'Port' && element.attributes.aggregation !== 'composite') problems.push(`${said(element)}: a Port is composite (port_aggregation), not ${element.attributes.aggregation ?? 'none'}`)
  }

  const extension = (element: XmlElement) => {
    if (!element.attributes.extender) problems.push('an xmi:Extension says no extender')
  }

  // The root: the model and the profiles in UML's namespace, stereotypes applied, extensions.
  for (const child of root.children) {
    if (child.ns === XMI_NS) {
      if (child.local === 'Extension') extension(child)
      else if (child.local !== 'Documentation') problems.push(`xmi:XMI holds an unknown element of XMI: ${child.local}`)
      continue
    }
    if (child.ns === UML_NS) {
      if (child.attributes['xmi:type'] !== undefined && child.attributes['xmi:type'] !== `uml:${child.local}`) {
        problems.push(`${said(child)} says another type than its tag: ${child.attributes['xmi:type']}`)
      }
      check(child, child.local)
      continue
    }
    if (child.ns === UMLDI_NS) {
      diagrams.push(child)
      continue
    }
    if (child.ns === DI_NS || child.ns === DC_NS) {
      problems.push(`xmi:XMI holds ${child.local} of ${child.ns}, which is no diagram`)
      continue
    }
    applications.push(child)
  }

  // References: to an element of the file, of a fitting metaclass.
  for (const { from, property, id, type } of references) {
    const target = ids.get(id)
    if (!target) problems.push(`${said(from)}: ${property} refers to an unknown id: ${id}`)
    else if (!conforms(typed.get(target) ?? '', type)) problems.push(`${said(from)}: ${property} must be a ${type}, not a ${typed.get(target)} (${id})`)
  }

  // A connector's roles (UML 2.5.1, 11.8.10, `roles`): owned by the classifier that owns the
  // connector, or ports of the part its end reaches them through, a part that classifier owns (#43).
  for (const [element, metaclass] of typed) {
    if (metaclass !== 'Connector') continue
    const owner = element.parent?.attributes['xmi:id']
    for (const end of element.children.filter((child) => child.local === 'end')) {
      const role = end.attributes.role
      const through = end.attributes.partWithPort
      const part = through === undefined ? undefined : ids.get(through)
      const owned = through === undefined ? ids.get(role ?? '')?.parent?.attributes['xmi:id'] === owner : part?.parent?.attributes['xmi:id'] === owner && ids.get(role ?? '')?.parent?.attributes['xmi:id'] === part?.attributes.type
      if (role !== undefined && !owned) problems.push(`${said(element)}: its owner ${owner} owns no role ${role}, nor a part it is a port of (roles)`)
    }
  }

  // The diagrams (UMLDI): their attributes, shapes and edges, and what they show.
  const drawn = new Set<string>()
  const ends: { edge: XmlElement; property: string; id: string }[] = []
  const shown: { from: XmlElement; id: string; type?: string }[] = []
  const realOf = (element: XmlElement, owner: XmlElement, name: string, required: boolean) => {
    const written = element.attributes[name]
    if (written === undefined) {
      if (required) problems.push(`${said(owner)}: ${element.local} has no ${name}`)
      return undefined
    }
    if (!REAL.test(written)) problems.push(`${said(owner)}: ${name} is no Real: ${written}`)
    return Number(written)
  }
  /** The namespace and the name an `xmi:type` value says, its prefix resolved where it is written. */
  const typeOf = (element: XmlElement) => {
    const written = element.attributes['xmi:type']
    if (written === undefined) return undefined
    const [prefix, local] = written.includes(':') ? (written.split(':', 2) as [string, string]) : ['', written]
    for (let at: XmlElement | undefined = element; at; at = at.parent) {
      const ns = at.attributes[prefix === '' ? 'xmlns' : `xmlns:${prefix}`]
      if (ns !== undefined) return { ns, local }
    }
    return { ns: `unbound prefix ${prefix}`, local }
  }
  const dataValue = (element: XmlElement, owner: XmlElement, type: 'Bounds' | 'Point') => {
    const said_ = typeOf(element)
    if (said_ && (said_.ns !== DC_NS || said_.local !== type)) problems.push(`${said(owner)}: ${element.local} must be a dc:${type} of ${DC_NS}, not ${said_.local} of ${said_.ns}`)
    const names = type === 'Bounds' ? ['x', 'y', 'width', 'height'] : ['x', 'y']
    for (const name of Object.keys(element.attributes)) if (!names.includes(name) && name !== 'xmi:type' && !name.startsWith('xmlns')) problems.push(`${said(owner)}: a dc:${type} has no ${name}`)
    if (element.children.length > 0) problems.push(`${said(owner)}: a dc:${type} holds no elements`)
    realOf(element, owner, 'x', false)
    realOf(element, owner, 'y', false)
    if (type === 'Bounds') {
      for (const name of ['width', 'height']) {
        const size = realOf(element, owner, name, true)
        if (size !== undefined && size < 0) problems.push(`${said(owner)}: the ${name} of its bounds is below zero (non_negative_size)`)
      }
    }
  }
  const attributesOf = (element: XmlElement, allowed: Record<string, Property>) => {
    for (const [name, written] of Object.entries(element.attributes)) {
      if (name.startsWith('xmlns')) continue
      if (name.includes(':')) {
        if (element.attributeNs[name] !== XMI_NS || !['xmi:id', 'xmi:type', 'xmi:uuid'].includes(name)) problems.push(`${said(element)} has an attribute it may not have: ${name}`)
        continue
      }
      if (name === 'modelElement') {
        for (const id of written.split(/\s+/).filter(Boolean)) shown.push({ from: element, id })
        continue
      }
      const property = allowed[name]
      if (!property) problems.push(`a ${element.attributes['xmi:type'] ?? element.local} has no property ${name} (${said(element)})`)
      else if (property.kind === 'ref') for (const id of written.split(/\s+/).filter(Boolean)) ends.push({ edge: element, property: name, id })
      else value(element, name, property, written)
    }
  }
  const diagramElement = (element: XmlElement) => {
    identify(element)
    const id = element.attributes['xmi:id']
    if (id !== undefined) drawn.add(id)
    const type = typeOf(element)
    if (!type) return problems.push(`${said(element)}: ownedElement says no xmi:type`)
    if (type.ns !== UMLDI_NS || (type.local !== 'UMLShape' && type.local !== 'UMLEdge')) {
      return problems.push(`${said(element)}: ownedElement must be a umldi:UMLShape or umldi:UMLEdge of ${UMLDI_NS}, not ${type.local} of ${type.ns}`)
    }
    const edge = type.local === 'UMLEdge'
    attributesOf(element, edge ? { isIcon: { kind: 'boolean' }, source: { kind: 'ref', type: 'UMLDiagramElement' }, target: { kind: 'ref', type: 'UMLDiagramElement' } } : { isIcon: { kind: 'boolean' } })
    if (edge) {
      for (const end of ['source', 'target']) {
        const list = (element.attributes[end] ?? '').split(/\s+/).filter(Boolean)
        if (list.length !== 1) problems.push(`${said(element)}: ${end} refers to ${list.length} diagram elements, not one`)
      }
    }
    let bounds = 0
    for (const child of element.children) {
      if (child.ns === XMI_NS && child.local === 'Extension') extension(child)
      else if (child.ns !== '') problems.push(`${said(element)} holds ${child.local} of ${child.ns}`)
      else if (child.local === 'ownedElement') diagramElement(child)
      else if (!edge && child.local === 'bounds') {
        bounds++
        dataValue(child, element, 'Bounds')
      } else if (edge && child.local === 'waypoint') dataValue(child, element, 'Point')
      else problems.push(`a ${type.local} has no property ${child.local} (${said(element)})`)
    }
    if (bounds > 1) problems.push(`${said(element)}: bounds is given ${bounds} times but holds one`)
  }
  for (const diagram of diagrams) {
    const kind = UMLDI_DIAGRAMS[diagram.local]
    if (!kind) {
      problems.push(`${said(diagram)} is no concrete diagram of UMLDI: ${diagram.local}`)
      continue
    }
    identify(diagram)
    const id = diagram.attributes['xmi:id']
    if (id !== undefined) drawn.add(id)
    const type = typeOf(diagram)
    if (type && (type.ns !== UMLDI_NS || type.local !== diagram.local)) problems.push(`${said(diagram)} says another type than its tag: ${diagram.attributes['xmi:type']}`)
    attributesOf(diagram, { ...DIAGRAM_ATTRIBUTES, ...kind.attributes })
    const elements = (diagram.attributes.modelElement ?? '').split(/\s+/).filter(Boolean)
    if (kind.modelElement === 'none' && elements.length > 0) problems.push(`${said(diagram)}: a ${diagram.local} shows no modelElement (no_modelElement)`)
    if (typeof kind.modelElement === 'object') {
      if (elements.length > 1 || (kind.modelElement.required && elements.length === 0)) problems.push(`${said(diagram)}: a ${diagram.local} shows ${kind.modelElement.required ? 'exactly' : 'at most'} one ${kind.modelElement.type} as its modelElement, not ${elements.length}`)
      for (const entry of shown) if (entry.from === diagram) entry.type = kind.modelElement.type
    }
    for (const child of diagram.children) {
      if (child.ns === XMI_NS && child.local === 'Extension') extension(child)
      else if (child.ns === '' && child.local === 'ownedElement') diagramElement(child)
      else problems.push(`a ${diagram.local} has no property ${child.local} (${said(diagram)})`)
    }
  }
  for (const { edge, property, id } of ends) if (!drawn.has(id)) problems.push(`${said(edge)}: ${property} refers to no element of a diagram: ${id}`)
  for (const { from, id, type } of shown) {
    const target = ids.get(id)
    if (!target || !typed.has(target)) problems.push(`${said(from)}: modelElement refers to no element of the model: ${id}`)
    else if (type !== undefined && !conforms(typed.get(target)!, type)) problems.push(`${said(from)}: modelElement must be a ${type}, not a ${typed.get(target)} (${id})`)
  }

  const refs = (element: XmlElement, name: string) => (element.attributes[name] ?? '').split(/\s+/).filter(Boolean)

  // Associations: two ends or more, each its own end; the owned ones among them, the navigable among those.
  for (const [element, metaclass] of typed) {
    if (!conforms(metaclass, 'Association')) continue
    const ends = refs(element, 'memberEnd')
    const id = element.attributes['xmi:id']
    if (ends.length < 2) problems.push(`the association ${id} has ${ends.length} member ends, not two or more`)
    for (const end of ends) {
      const property = ids.get(end)
      if (property && property.attributes.association !== id) problems.push(`the end ${end} of the association ${id} does not say it is its end`)
    }
    const owned = element.children.filter((child) => child.local === 'ownedEnd').map((child) => child.attributes['xmi:id'])
    for (const end of owned) if (end !== undefined && !ends.includes(end)) problems.push(`the association ${id} owns an end that is no member end: ${end}`)
    for (const end of refs(element, 'navigableOwnedEnd')) if (!owned.includes(end)) problems.push(`the association ${id} has a navigable owned end it does not own: ${end}`)
  }

  // Stereotypes applied: in the namespace of an applied profile, named as a stereotype of it.
  const profiles = [...typed].filter(([, metaclass]) => metaclass === 'Profile').map(([element]) => element)
  const applied = new Set([...typed].filter(([, metaclass]) => metaclass === 'ProfileApplication').map(([element]) => element.attributes.appliedProfile ?? element.children.find((c) => c.local === 'appliedProfile')?.attributes['xmi:idref']))
  for (const application of applications) {
    const profile = profiles.find((candidate) => candidate.attributes.URI === application.ns)
    if (!profile) {
      problems.push(`${application.local} is in the namespace of no profile in the file: ${application.ns}`)
      continue
    }
    if (!applied.has(profile.attributes['xmi:id'])) problems.push(`the profile ${profile.attributes.name} is not applied to a package`)
    const stereotype = profile.children.find((child) => child.local === 'packagedElement' && child.attributes['xmi:type'] === 'uml:Stereotype' && child.attributes.name === application.local)
    if (!stereotype) {
      problems.push(`the profile ${profile.attributes.name} has no stereotype ${application.local}`)
      continue
    }
    identify(application)
    const tags = new Map(stereotype.children.filter((child) => child.local === 'ownedAttribute').map((tag) => [tag.attributes.name ?? '', tag]))
    const bases = [...tags.keys()].filter((name) => name.startsWith('base_'))
    if (bases.length === 0) problems.push(`the stereotype ${application.local} extends no metaclass`)
    let based = false
    for (const [name, written] of Object.entries(application.attributes)) {
      if (name.includes(':')) {
        if (name !== 'xmi:id' && !name.startsWith('xmlns')) problems.push(`${application.local}: an attribute it may not have: ${name}`)
        continue
      }
      const tag = tags.get(name)
      if (!tag) {
        problems.push(`the stereotype ${application.local} has no tag ${name}`)
        continue
      }
      const type = tag.children.find((child) => child.local === 'type')?.attributes.href ?? ''
      if (name.startsWith('base_')) {
        based = true
        const target = ids.get(written)
        const metaclass = type.slice(UML_HREF.length)
        if (!target) problems.push(`${application.local}: ${name} refers to an unknown id: ${written}`)
        else if (!conforms(typed.get(target) ?? '', metaclass)) problems.push(`${application.local}: ${name} must be a ${metaclass}, not a ${typed.get(target)}`)
      } else if (type === `${PRIMITIVES_HREF}Boolean` && written !== 'true' && written !== 'false') problems.push(`${application.local}: ${name} is no Boolean: ${written}`)
      else if (type === `${PRIMITIVES_HREF}Integer` && !/^-?\d+$/.test(written)) problems.push(`${application.local}: ${name} is no Integer: ${written}`)
    }
    if (!based) problems.push(`${application.local} ${application.attributes['xmi:id'] ?? ''} is applied to nothing (no base_)`)
  }
  return problems
}
