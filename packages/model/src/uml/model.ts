// UML 2.5.1 as a typed layer on the box model (owner's decisions, 2026-12-01): a UML element stays
// a box or a connection, with optional `uml` data. Nothing here says where a box may stand or what
// it may be connected to: `validateWorkspace` checks only that the data is well formed, and the
// rules of UML become hints. `kind` and `uml.metaclass` are independent: a C4 container can be a
// UML component, a piece of code (J46) a UML class.

import { PSEUDOSTATE_KINDS, UML_STATE_VERTICES, UML_TRANSITIONS, isPseudostateKind, vertexShape } from './state'
import type { PseudostateKind, TransitionParts, UmlStateVertex, UmlTransition } from './state'
import { UML_ACTIVITY_EDGES, UML_ACTIVITY_NODES } from './activity'
import type { UmlActivityEdge, UmlActivityNode } from './activity'
import { UML_ARTIFACTS, UML_DEPLOYMENT_RELATIONSHIPS, UML_DEPLOYMENT_TARGETS } from './deployment'
import type { UmlArtifact, UmlDeploymentRelationship, UmlDeploymentTarget } from './deployment'
import { IMPORT_VISIBILITIES, UML_PACKAGE_RELATIONSHIPS, UML_PACKAGES } from './packageDiagram'
import type { ImportVisibility, UmlPackage, UmlPackageRelationship } from './packageDiagram'
import { UML_INSTANCES, UML_LINKS, slotProblem, tidySlot } from './instance'
import type { UmlInstance, UmlLink, UmlSlot } from './instance'
import type { BoxShape } from '../diagram/model'
import { UML_PROFILE_CLASSIFIERS, UML_PROFILE_PACKAGES, UML_PROFILE_RELATIONSHIPS } from './profile'
import type { TaggedValues, UmlProfileClassifier, UmlProfilePackage, UmlProfileRelationship } from './profile'
import { CONNECTOR_KINDS, UML_COMPONENT_CLASSIFIERS, UML_CONNECTORS, UML_STRUCTURE_ELEMENTS } from './component'
import type { ConnectorKind, UmlComponentClassifier, UmlConnector, UmlStructureElement } from './component'
import { UML_INTERACTION_NODES } from './interactionOverview'
import type { UmlInteractionNode } from './interactionOverview'
import { INTERACTION_ID } from './interaction'
import { UML_CONSTRAINTS, connectionProblem, specificationProblem, tidyConnection, tidySpecification } from './constraint'
import type { UmlConstraint } from './constraint'

/** Who may see a feature or a classifier: `+`, `-`, `#`, `~`. */
export const UML_VISIBILITIES = ['public', 'private', 'protected', 'package'] as const
export type UmlVisibility = (typeof UML_VISIBILITIES)[number]

/** The sign UML writes for each visibility. */
export const VISIBILITY_SIGN: Record<UmlVisibility, string> = { public: '+', private: '-', protected: '#', package: '~' }

/**
 * The classifiers drawn with their compartments: those of a class diagram, those of a use case
 * diagram (UML 3/15: an actor, a use case), then what each later diagram brings from a file of its
 * own: a component (J109, `component.ts`), an artifact (J110, `deployment.ts`), a profile's
 * stereotype and the metaclass it extends (J111, `profile.ts`). A node is a classifier in UML too,
 * but drawn by its 3D box; a package and an object are none. Which library offers which is the
 * library's to say (`canvas/kinds.ts`).
 */
export const UML_CLASSIFIERS = ['Class', 'Interface', 'Enumeration', 'DataType', 'Actor', 'UseCase', ...UML_COMPONENT_CLASSIFIERS, ...UML_ARTIFACTS, ...UML_PROFILE_CLASSIFIERS] as const
export type UmlClassifier = 'Class' | 'Interface' | 'Enumeration' | 'DataType' | 'Actor' | 'UseCase' | UmlComponentClassifier | UmlArtifact | UmlProfileClassifier

/**
 * Every metaclass a box can have: the classifiers, then the vertices of a state machine (J105,
 * `state.ts`), the nodes of an activity (J106, `activity.ts`), the ports and parts of a composite
 * structure (J109, `component.ts`), a deployment diagram's nodes, a package and an object (J110)
 * and a profile (J111). Each later diagram adds its list here, from a file of its own.
 */
export const UML_METACLASSES = [
  ...UML_CLASSIFIERS,
  ...UML_STATE_VERTICES,
  ...UML_ACTIVITY_NODES,
  ...UML_STRUCTURE_ELEMENTS,
  ...UML_DEPLOYMENT_TARGETS,
  ...UML_PACKAGES,
  ...UML_INSTANCES,
  ...UML_PROFILE_PACKAGES,
  ...UML_INTERACTION_NODES,
  ...UML_CONSTRAINTS,
] as const
export type UmlMetaclass = UmlClassifier | UmlStateVertex | UmlActivityNode | UmlStructureElement | UmlDeploymentTarget | UmlPackage | UmlInstance | UmlProfilePackage | UmlInteractionNode | UmlConstraint

/** Whether a metaclass is a classifier: drawn with its compartments, written in a class diagram. */
export function isClassifier(metaclass: unknown): metaclass is UmlClassifier {
  return typeof metaclass === 'string' && (UML_CLASSIFIERS as readonly string[]).includes(metaclass)
}

/**
 * The keyword UML writes over the name of a classifier that is no plain class: «interface». None
 * for a plain class, nor for what is said by its outline (a state, a pseudostate).
 */
export const CLASSIFIER_KEYWORD: Readonly<Partial<Record<UmlMetaclass, string>>> = {
  Interface: 'interface',
  Enumeration: 'enumeration',
  DataType: 'dataType',
  // Drawn as a classifier's rectangle, as UML allows besides the stick figure and the oval.
  Actor: 'actor',
  UseCase: 'useCase',
  // UML 8/15: with UML's icon of a component in its top right corner too.
  Component: 'component',
  // A deployment diagram's (J110): an execution environment in its 3D box, an artifact as a classifier.
  ExecutionEnvironment: 'executionEnvironment',
  Artifact: 'artifact',
  // A profile's (UML 15/15): its stereotypes, the metaclasses they extend, the profile itself.
  Stereotype: 'stereotype',
  Metaclass: 'metaclass',
  Profile: 'profile',
}

/**
 * The outline a box is drawn with by its metaclass, unless another was asked for: a node and an
 * execution environment UML's 3D box, a package and a profile (a package of stereotypes) a folder
 * (J110, J111). A pseudostate's and a final state's are their own (`vertexShape`, J105).
 */
export const METACLASS_SHAPE: Readonly<Partial<Record<UmlMetaclass, BoxShape>>> = {
  Node: 'cube',
  ExecutionEnvironment: 'cube',
  Package: 'folder',
  Profile: 'folder',
}

/** The outline a box is drawn with by what it is in UML; none for most. */
export function umlShape(uml: { metaclass: string; kind?: string } | undefined): BoxShape | undefined {
  return vertexShape(uml) ?? (uml ? METACLASS_SHAPE[uml.metaclass as UmlMetaclass] : undefined)
}

/** An attribute of a classifier: `+ name: Type [0..1] = default {readOnly}`. */
export interface UmlAttribute {
  name: string
  /** The name of its type, as written: `String`, `Money`, `List<Item>`. */
  type?: string
  visibility?: UmlVisibility
  /** As written, `0..1`, `*`; one that does not parse is kept, and is a hint's to point out. */
  multiplicity?: string
  defaultValue?: string
  /** Of the classifier, not of each instance: drawn underlined. `true` only when set. */
  isStatic?: true
  isReadOnly?: true
  /** Worked out from others: written with a `/` before its name. */
  isDerived?: true
}

export const PARAMETER_DIRECTIONS = ['in', 'out', 'inout'] as const
export type UmlParameterDirection = (typeof PARAMETER_DIRECTIONS)[number]

export interface UmlParameter {
  name: string
  type?: string
  direction?: UmlParameterDirection
  multiplicity?: string
  defaultValue?: string
}

/** An operation of a classifier: `+ place(items: Item [*]): Order {query}`. */
export interface UmlOperation {
  name: string
  parameters?: UmlParameter[]
  returnType?: string
  visibility?: UmlVisibility
  isStatic?: true
  /** Without a body here: drawn slanted. */
  isAbstract?: true
  /** Changes nothing: `{query}`. */
  isQuery?: true
}

/** What a box is in UML: its metaclass, and what a class diagram shows of it. */
export interface UmlElement {
  metaclass: UmlMetaclass
  /** The kind of a pseudostate (J105): on a pseudostate only, and there always. */
  kind?: PseudostateKind
  visibility?: UmlVisibility
  /** No instance of its own: its name is drawn slanted. `true` only when set. */
  isAbstract?: true
  /** The stereotypes applied to it, by name, without guillemets: `entity`. */
  stereotypes?: string[]
  attributes?: UmlAttribute[]
  operations?: UmlOperation[]
  /** The literals of an enumeration, in their order. */
  literals?: string[]
  /** Of an instance specification (J110): the name of the classifier it is an instance of, `Order`. */
  classifier?: string
  /** Of an instance specification (J110): its slots, each an attribute of its classifier filled in. */
  slots?: UmlSlot[]
  /**
   * The values of the tags of its stereotypes (UML 15/15), by the stereotype's name, then the
   * tag's: `{ Entity: { table: 'orders' } }`. As written; whether a value fits its tag is for the hints.
   */
  taggedValues?: TaggedValues
  /** Of a profile (UML 15/15): applied to the workspace, its stereotypes offered on every box. `true` only when set. */
  applied?: true
  /**
   * Of a port or a part (J109): the name of the classifier it is typed by, as written (UML's
   * `TypedElement::type`). Not an object's class, which is its `classifier` (`InstanceSpecification::classifier`).
   */
  type?: string
  /** Of a port or a part (J109): how many there are, as written (`2`, `0..*`). */
  multiplicity?: string
  /** The interfaces a component, a class or a port provides, by name: a lollipop each (J109). */
  provided?: string[]
  /** The interfaces a component, a class or a port requires, by name: a socket each (J109). */
  required?: string[]
  /**
   * Of an interaction use or an inline interaction (J116): the interaction of the workspace it stands
   * for, by its id (`Workspace.interactions`). It opens onto a sequence diagram of it.
   */
  interaction?: string
  /** Of a constraint (UML 10/15): its OCL as written, over lines if so (constraint.ts). */
  specification?: string
  /**
   * Of a constraint on a connection (#42): the connection it constrains, by its id. A constraint on a
   * box has that box as its parent instead.
   */
  connection?: string
}

/** The relationships of UML: of a class diagram, then a use case diagram's include and extend (UML 3/15). */
export const UML_RELATIONSHIPS = ['Association', 'Generalization', 'Realization', 'Dependency', 'Include', 'Extend'] as const
export type UmlRelationship = (typeof UML_RELATIONSHIPS)[number]

/**
 * Every metaclass a connection can have: the relationships, then the transition of a state
 * machine (J105, `state.ts`), the edges of an activity (J106, `activity.ts`) and the connector of a
 * composite structure (J109, `component.ts`). Each later diagram adds its list here, from a file
 * of its own.
 */
export const UML_CONNECTION_METACLASSES = [
  ...UML_RELATIONSHIPS,
  ...UML_TRANSITIONS,
  ...UML_ACTIVITY_EDGES,
  ...UML_CONNECTORS,
  ...UML_DEPLOYMENT_RELATIONSHIPS,
  ...UML_PACKAGE_RELATIONSHIPS,
  ...UML_LINKS,
  ...UML_PROFILE_RELATIONSHIPS,
] as const
export type UmlConnectionMetaclass =
  | UmlRelationship
  | UmlTransition
  | UmlActivityEdge
  | UmlConnector
  | UmlDeploymentRelationship
  | UmlPackageRelationship
  | UmlLink
  | UmlProfileRelationship

/** A diamond at an end of an association: hollow (shared) or filled (composite). */
export const UML_AGGREGATIONS = ['shared', 'composite'] as const
export type UmlAggregation = (typeof UML_AGGREGATIONS)[number]

/** One end of a connection as UML draws it: what stands at the box of that end. */
export interface UmlEnd {
  /** How many of that end's box take part: `1`, `0..1`, `1..*`. As written. */
  multiplicity?: string
  /** The name of that end: what the other box calls it. */
  role?: string
  /** `true`: an open arrow at this end, `false`: a cross. Unsaid without. */
  navigable?: boolean
  /**
   * A diamond at this end: the box here is the whole, the other its part. (The metamodel keeps it
   * on the other member end; the XMI export puts it there.)
   */
  aggregation?: UmlAggregation
}

/**
 * What a connection is in UML. Besides its metaclass it has the parts its metaclass has
 * (`CONNECTION_PARTS`): a relationship its ends, its source's (`source`) and its target's
 * (`target`); a transition (J105) no ends but its trigger, guard and effect, which its line says.
 */
export interface UmlConnection extends TransitionParts {
  /**
   * Association: a line; Generalization: a hollow triangle at the target, the general one;
   * Realization: the same, dashed; Dependency: dashed, an open arrow at the target. Include (from
   * the base use case to the one it includes) and Extend (from the extension to the use case it
   * extends): dashed, an open arrow at the target, «include» or «extend» as the label (UML 3/15).
   * Transition: an open arrow at the target, the state it leads to. An activity's ControlFlow: an
   * open arrow at the target; ObjectFlow: the same, dashed (activity.ts).
   */
  metaclass: UmlConnectionMetaclass
  source?: UmlEnd
  target?: UmlEnd
  /** Of an extend: where in the extended use case it extends it, by the extension point's name. */
  extensionPoint?: string
  /** A flow that leaves an interruptible region and stops what runs in it: drawn with a lightning. `true` only when set. */
  interrupting?: true
  /** Of a package import (J110): `private` is an «access»; public, the default, is kept as nothing. */
  visibility?: ImportVisibility
  /** Of a link (J110): the name of the association it is an instance of, its label. */
  association?: string
  /** Of a connector (J109): an assembly or a delegation; a plain connector without. */
  kind?: ConnectorKind
}

/** A part of a connection's `uml` data besides its metaclass. */
export type UmlConnectionPart = Exclude<keyof UmlConnection, 'metaclass'>

/**
 * The parts a connection of each metaclass has. Tidying keeps these and drops any other; the check
 * of the form looks at every part there is, whatever the metaclass (one where UML has none is for
 * the hints).
 */
export const CONNECTION_PARTS: Readonly<Record<UmlConnectionMetaclass, readonly UmlConnectionPart[]>> = {
  Association: ['source', 'target'],
  Generalization: ['source', 'target'],
  Realization: ['source', 'target'],
  Dependency: ['source', 'target'],
  Include: ['source', 'target'],
  Extend: ['source', 'target', 'extensionPoint'],
  Transition: ['trigger', 'guard', 'effect'],
  // A flow's guard is drawn where it leaves; it has no ends of its own (J106).
  ControlFlow: ['guard', 'interrupting'],
  ObjectFlow: ['guard', 'interrupting'],
  // Between parts and ports (J109): its ends' multiplicities and roles, and its kind.
  Connector: ['source', 'target', 'kind'],
  // A deployment diagram's (J110): a communication path has ends, as an association; a manifestation
  // and a deployment are dependencies with their keyword, and none.
  Manifestation: [],
  Deployment: [],
  CommunicationPath: ['source', 'target'],
  // A package diagram's (J110): an import is public or private (an access); a merge has nothing.
  PackageImport: ['visibility'],
  PackageMerge: [],
  // An object diagram's (J110): a link has ends, and the association it is an instance of.
  Link: ['source', 'target', 'association'],
  // A stereotype's extension of a metaclass, a profile's application («apply»): a line, nothing more (UML 15/15).
  Extension: [],
  ProfileApplication: [],
}

/**
 * The keyword UML writes on a relationship's line, the one table of them: «include», «extend» (UML
 * 3/15), «manifest», «deploy», «import» (a private one «access»), «merge» (J110), «apply» (J111).
 * None for the others. `umlLineKeyword` (useCase.ts) writes it for the canvas and every export, and
 * the keyword a part gives a line besides (a delegation connector's «delegate», J109); a line with
 * a keyword of this table is drawn as a dependency, dashed with an open arrow (`canvas/umlEnds.ts`).
 */
export const CONNECTION_KEYWORD: Readonly<Partial<Record<UmlConnectionMetaclass, string>>> = {
  Include: 'include',
  Extend: 'extend',
  Manifestation: 'manifest',
  Deployment: 'deploy',
  PackageImport: 'import',
  PackageMerge: 'merge',
  ProfileApplication: 'apply',
}

/** A part of a box's `uml` data that only some metaclasses have. */
export type UmlElementPart = 'kind' | 'classifier' | 'slots' | 'applied' | 'type' | 'multiplicity' | 'provided' | 'required' | 'interaction' | 'specification' | 'connection'

/**
 * The parts of a box's `uml` data each metaclass has besides its metaclass, stereotypes and
 * features, as `CONNECTION_PARTS` says a connection's: a pseudostate's kind (J105), a port's and a
 * part's type and multiplicity (UML's `TypedElement::type`, `MultiplicityElement`) and the
 * interfaces a component, a class or a port provides and requires (J109), an object's classifier
 * and slots (`InstanceSpecification::classifier`, J110), whether a profile is applied to the
 * workspace (J111). `tidyUmlElement` keeps these and drops the rest, the form offers them
 * (`elementHas`), `umlElementProblem` says when one stands on a metaclass that has none. Tagged
 * values are no part of a metaclass: they follow the box's stereotypes. A slice adds its
 * metaclasses and their parts here.
 */
export const ELEMENT_PARTS: Readonly<Partial<Record<UmlMetaclass, readonly UmlElementPart[]>>> = {
  Pseudostate: ['kind'],
  Class: ['provided', 'required'],
  Component: ['provided', 'required'],
  Port: ['type', 'multiplicity', 'provided', 'required'],
  Property: ['type', 'multiplicity'],
  InstanceSpecification: ['classifier', 'slots'],
  Profile: ['applied'],
  // An interaction overview's nodes (J116): the interaction each stands for, by its id.
  InteractionUse: ['interaction'],
  Interaction: ['interaction'],
  // An OCL constraint's text (UML 10/15).
  Constraint: ['specification', 'connection'],
}

/** Whether a box of this metaclass has that part of `uml` data (`ELEMENT_PARTS`). */
export function elementHas(metaclass: unknown, part: UmlElementPart): boolean {
  return typeof metaclass === 'string' && (ELEMENT_PARTS[metaclass as UmlMetaclass] ?? []).includes(part)
}

/** What a box says it has when it has a part its metaclass does not, after "only a …". */
const PART_SAID: Record<UmlElementPart, string> = {
  kind: 'has a kind',
  classifier: 'has a classifier or slots',
  slots: 'has a classifier or slots',
  applied: 'is applied',
  type: 'has a type',
  multiplicity: 'has a multiplicity',
  provided: 'provides interfaces',
  required: 'requires interfaces',
  interaction: 'names an interaction',
  specification: 'has a specification',
  connection: 'constrains a connection',
}

/** A metaclass in words, with its article: "an instance specification". */
const metaclassInWords = (metaclass: string) => {
  const words = metaclass.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return `${/^[aeiou]/.test(words) ? 'an' : 'a'} ${words}`
}

/** The first part a box has that its metaclass has not (`ELEMENT_PARTS`), in words; nothing when there is none. */
function strayPartProblem(uml: Record<string, unknown>): string | undefined {
  const stray = (Object.keys(PART_SAID) as UmlElementPart[]).find((part) => uml[part] !== undefined && !elementHas(uml.metaclass, part))
  if (stray === undefined) return undefined
  const owners = (Object.keys(ELEMENT_PARTS) as UmlMetaclass[]).filter((metaclass) => elementHas(metaclass, stray))
  return `only ${owners.map(metaclassInWords).join(' or ')} ${PART_SAID[stray]}`
}

/**
 * The view notations: a hint that picks the palette, the rules and the export dialect, and never
 * limits what a view holds. `c4` titles a view with its C4 type (J93) and is taken on by the views
 * inside its boxes; `sysmlGeneral` is SysML v2's general view (sysml/model.ts); the others are UML's.
 */
export const VIEW_NOTATIONS = [
  'c4',
  'umlClass',
  'umlUseCase',
  'umlSequence',
  'umlState',
  'umlActivity',
  'umlCommunication',
  'umlComponent',
  'umlCompositeStructure',
  'umlDeployment',
  'umlPackage',
  'umlObject',
  'umlProfile',
  'umlInteractionOverview',
  'umlTiming',
  // SysML v2's (SysML 1/10): the general view, its definitions and usages; docs/agents/sysml.md.
  'sysmlGeneral',
  // SysML 4/10: parts with their ports, and the connections and flows between them.
  'sysmlInterconnection',
  // SysML 6/10: behaviour, an action's flow and a state's transitions.
  'sysmlActionFlow',
  'sysmlStateTransition',
  // SysML 7/10: the sequence view, an interaction drawn in SysML's notation (sysml/sequence.ts).
  'sysmlSequence',
] as const
export type ViewNotation = (typeof VIEW_NOTATIONS)[number]

export const NOTATION_LABEL: Record<ViewNotation, string> = {
  c4: 'C4 diagram',
  umlClass: 'UML class diagram',
  umlUseCase: 'UML use case diagram',
  umlSequence: 'UML sequence diagram',
  umlState: 'UML state machine diagram',
  umlActivity: 'UML activity diagram',
  umlCommunication: 'UML communication diagram',
  umlComponent: 'UML component diagram',
  umlCompositeStructure: 'UML composite structure diagram',
  umlDeployment: 'UML deployment diagram',
  umlPackage: 'UML package diagram',
  umlObject: 'UML object diagram',
  umlProfile: 'UML profile diagram',
  umlInteractionOverview: 'UML interaction overview diagram',
  umlTiming: 'UML timing diagram',
  sysmlGeneral: 'SysML general view',
  sysmlInterconnection: 'SysML interconnection view',
  sysmlActionFlow: 'SysML action flow view',
  sysmlStateTransition: 'SysML state transition view',
  sysmlSequence: 'SysML sequence view',
}

/**
 * The notation the view inside a box starts with, by the box's metaclass: a state opens onto its
 * states and regions (J105), a call behavior action into the activity it calls (J106), a component
 * onto its internal structure, its parts and ports (J109). A box is
 * opened as any other (drill-down); a node that stands for a behaviour drawn elsewhere (an
 * interaction use and its sequence diagram, UML 14/15) adds its metaclass here.
 */
export const OPENS_AS: Readonly<Partial<Record<UmlMetaclass, ViewNotation>>> = {
  State: 'umlState',
  CallBehaviorAction: 'umlActivity',
  // A component opens onto its internal structure, its parts and ports (J109).
  Component: 'umlCompositeStructure',
  // A package opens with drill-down onto what it holds (J110).
  Package: 'umlPackage',
  // A profile opens onto its profile diagram: its stereotypes and the metaclasses they extend (UML 15/15).
  Profile: 'umlProfile',
  // An interaction overview's nodes (J116) open onto a sequence diagram of the interaction they name.
  InteractionUse: 'umlSequence',
  Interaction: 'umlSequence',
}

/** The notation the view inside a box starts with, by what the box is in UML; none for most. */
export function notationInside(uml: { metaclass: string } | undefined): ViewNotation | undefined {
  return uml ? OPENS_AS[uml.metaclass as UmlMetaclass] : undefined
}

/**
 * Whether a box opens onto a view of the interaction it names, not onto the view inside it: a node
 * of an interaction overview (J116), whose metaclass has the part `interaction` (`ELEMENT_PARTS`).
 * Where it opens is `OPENS_AS`'s notation, a sequence diagram.
 */
export function opensOntoInteraction(uml: { metaclass: string } | undefined): boolean {
  return uml !== undefined && elementHas(uml.metaclass, 'interaction')
}

export function isViewNotation(value: unknown): value is ViewNotation {
  return typeof value === 'string' && (VIEW_NOTATIONS as readonly string[]).includes(value)
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const among = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value)

/** A text that is said: a string with more than spaces, on one line. */
const said = (value: unknown) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value)
/** An optional text: absent, or said. */
const optional = (value: unknown) => value === undefined || said(value)
/** A flag: absent, or `true`. */
const flag = (value: unknown) => value === undefined || value === true

function featureProblem(feature: unknown, what: string, typeKey: 'type' | 'returnType' = 'type'): string | undefined {
  const one = `${/^[aeiou]/.test(what) ? 'an' : 'a'} ${what}`
  if (!isObject(feature)) return `${one} is no ${what}`
  const { name, visibility, multiplicity, defaultValue } = feature
  if (!said(name)) return `${one} has no name`
  const called = `the ${what} ${String(name)}`
  if (!optional(feature[typeKey])) return `${called} has an empty type`
  if (visibility !== undefined && !among(UML_VISIBILITIES, visibility)) return `${called} has an unknown visibility: ${String(visibility)}`
  if (!optional(multiplicity)) return `${called} has an empty multiplicity`
  if (!optional(defaultValue)) return `${called} has an empty default`
  return undefined
}

function listProblem(list: unknown, what: string, each: (item: unknown) => string | undefined): string | undefined {
  if (list === undefined) return undefined
  if (!Array.isArray(list)) return `its ${what} are no list`
  for (const item of list) {
    const problem = each(item)
    if (problem) return problem
  }
  return undefined
}

/** What is wrong with the form of a box's tagged values (UML 15/15): a value each, said, by stereotype and tag. */
function taggedValuesProblem(tagged: unknown): string | undefined {
  if (tagged === undefined) return undefined
  if (!isObject(tagged)) return 'its tagged values are no object'
  for (const [stereotype, values] of Object.entries(tagged)) {
    if (!said(stereotype) || !isObject(values)) return `its tagged values of ${stereotype} are no object of a stereotype`
    for (const [tag, value] of Object.entries(values)) {
      if (!said(tag)) return `a tagged value of ${stereotype} has no tag`
      if (!said(value)) return `its tagged value ${tag} of ${stereotype} is empty`
    }
  }
  return undefined
}

/**
 * What is wrong with the `uml` data of a box, in words; nothing when it is well formed. Only its
 * form: whether it follows UML's rules (a cycle of generalizations, an abstract operation in a
 * concrete class) is for the hints.
 */
export function umlElementProblem(uml: unknown): string | undefined {
  if (!isObject(uml)) return 'its UML data is no object'
  if (!among(UML_METACLASSES, uml.metaclass)) return `it has an unknown UML metaclass: ${String(uml.metaclass)}`
  if (uml.metaclass === 'Pseudostate' && uml.kind === undefined) return 'it is a pseudostate of no kind'
  if (uml.metaclass === 'Pseudostate' && !among(PSEUDOSTATE_KINDS, uml.kind)) return `it is a pseudostate of an unknown kind: ${String(uml.kind)}`
  // A part only some metaclasses have (`ELEMENT_PARTS`) on another: "only a pseudostate has a kind".
  const stray = strayPartProblem(uml)
  if (stray) return stray
  if (uml.visibility !== undefined && !among(UML_VISIBILITIES, uml.visibility)) return `it has an unknown visibility: ${String(uml.visibility)}`
  if (!flag(uml.isAbstract)) return 'its isAbstract is not true'
  if (!optional(uml.classifier)) return 'it is an instance of an empty classifier'
  if (!flag(uml.applied)) return 'its applied is not true'
  const tagged = taggedValuesProblem(uml.taggedValues)
  if (tagged) return tagged
  return (
    listProblem(uml.slots, 'slots', slotProblem) ??
    listProblem(uml.stereotypes, 'stereotypes', (stereotype) => (said(stereotype) ? undefined : 'a stereotype has no name')) ??
    listProblem(uml.attributes, 'attributes', (attribute) => {
      const problem = featureProblem(attribute, 'attribute')
      if (problem) return problem
      const { isStatic, isReadOnly, isDerived } = attribute as Record<string, unknown>
      return flag(isStatic) && flag(isReadOnly) && flag(isDerived) ? undefined : 'an attribute has a flag that is not true'
    }) ??
    listProblem(uml.operations, 'operations', (operation) => {
      const problem = featureProblem(operation, 'operation', 'returnType')
      if (problem || !isObject(operation)) return problem
      if (!(flag(operation.isStatic) && flag(operation.isAbstract) && flag(operation.isQuery))) return 'an operation has a flag that is not true'
      return listProblem(operation.parameters, 'parameters', (parameter) => {
        const wrong = featureProblem(parameter, 'parameter')
        if (wrong) return wrong
        const { direction } = parameter as Record<string, unknown>
        return direction === undefined || among(PARAMETER_DIRECTIONS, direction) ? undefined : `a parameter has an unknown direction: ${String(direction)}`
      })
    }) ??
    listProblem(uml.literals, 'literals', (literal) => (said(literal) ? undefined : 'a literal has no name')) ??
    (optional(uml.type) ? undefined : 'it has an empty type') ??
    (optional(uml.multiplicity) ? undefined : 'it has an empty multiplicity') ??
    specificationProblem(uml.specification) ??
    connectionProblem(uml.connection) ??
    listProblem(uml.provided, 'provided interfaces', (name) => (said(name) ? undefined : 'a provided interface has no name')) ??
    listProblem(uml.required, 'required interfaces', (name) => (said(name) ? undefined : 'a required interface has no name')) ??
    (uml.interaction === undefined || (typeof uml.interaction === 'string' && INTERACTION_ID.test(uml.interaction)) ? undefined : `it names an interaction by an invalid id: ${String(uml.interaction)}`)
  )
}

function endProblem(end: unknown, which: string): string | undefined {
  if (end === undefined) return undefined
  if (!isObject(end)) return `its ${which} end is no end`
  if (!optional(end.multiplicity)) return `its ${which} end has an empty multiplicity`
  if (!optional(end.role)) return `its ${which} end has an empty role`
  if (end.navigable !== undefined && typeof end.navigable !== 'boolean') return `its ${which} end is navigable neither yes nor no`
  if (end.aggregation !== undefined && !among(UML_AGGREGATIONS, end.aggregation)) return `its ${which} end has an unknown aggregation: ${String(end.aggregation)}`
  return undefined
}

/** What is wrong with the `uml` data of a connection, in words; nothing when it is well formed. */
export function umlConnectionProblem(uml: unknown): string | undefined {
  if (!isObject(uml)) return 'its UML data is no object'
  if (!among(UML_CONNECTION_METACLASSES, uml.metaclass)) return `it has an unknown UML metaclass: ${String(uml.metaclass)}`
  if (!optional(uml.extensionPoint)) return 'it has an empty extension point'
  const empty = (['trigger', 'guard', 'effect'] as const).find((part) => !optional(uml[part]))
  if (empty) return `its ${empty} is empty`
  if (!flag(uml.interrupting)) return 'its interrupting is not true'
  if (uml.visibility !== undefined && !among(IMPORT_VISIBILITIES, uml.visibility)) return `it has an unknown visibility: ${String(uml.visibility)}`
  if (!optional(uml.association)) return 'its association is empty'
  if (uml.kind !== undefined && !among(CONNECTOR_KINDS, uml.kind)) return `it is a connector of an unknown kind: ${String(uml.kind)}`
  return endProblem(uml.source, 'source') ?? endProblem(uml.target, 'target')
}

// Tidying: what a form or an agent gives, made into what the model keeps. Texts are trimmed, an
// empty one is nothing, a flag is `true` or absent, an empty list is absent, a row without a name
// is none. What is no UML data at all gives `undefined`.

const text = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\s*[\r\n]+\s*/g, ' ').trim()
  return trimmed === '' ? undefined : trimmed
}
const yes = (value: unknown): true | undefined => (value === true ? true : undefined)
const list = <T>(value: unknown, each: (item: unknown) => T | undefined): T[] =>
  Array.isArray(value) ? value.flatMap((item) => {
    const kept = each(item)
    return kept === undefined ? [] : [kept]
  }) : []

/** Leaves out the keys whose value is `undefined`, and the empty lists. */
function compact<T extends object>(object: T): T {
  return Object.fromEntries(
    Object.entries(object).filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0)),
  ) as T
}

/** A multiplicity as kept: trimmed, without brackets around it or spaces around the `..`. */
export function tidyMultiplicity(value: unknown): string | undefined {
  const trimmed = text(value)
  if (trimmed === undefined) return undefined
  const bare = /^\[(.*)\]$/.exec(trimmed)?.[1]?.trim() ?? trimmed
  return bare === '' ? undefined : bare.replace(/\s*\.\.\s*/g, '..')
}

export function tidyAttribute(value: unknown): UmlAttribute | undefined {
  if (!isObject(value)) return undefined
  const name = text(value.name)
  if (name === undefined) return undefined
  return compact({
    name,
    type: text(value.type),
    visibility: among(UML_VISIBILITIES, value.visibility) ? value.visibility : undefined,
    multiplicity: tidyMultiplicity(value.multiplicity),
    defaultValue: text(value.defaultValue),
    isStatic: yes(value.isStatic),
    isReadOnly: yes(value.isReadOnly),
    isDerived: yes(value.isDerived),
  })
}

export function tidyParameter(value: unknown): UmlParameter | undefined {
  if (!isObject(value)) return undefined
  const name = text(value.name)
  if (name === undefined) return undefined
  return compact({
    name,
    type: text(value.type),
    direction: among(PARAMETER_DIRECTIONS, value.direction) ? value.direction : undefined,
    multiplicity: tidyMultiplicity(value.multiplicity),
    defaultValue: text(value.defaultValue),
  })
}

export function tidyOperation(value: unknown): UmlOperation | undefined {
  if (!isObject(value)) return undefined
  const name = text(value.name)
  if (name === undefined) return undefined
  return compact({
    name,
    parameters: list(value.parameters, tidyParameter),
    returnType: text(value.returnType),
    visibility: among(UML_VISIBILITIES, value.visibility) ? value.visibility : undefined,
    isStatic: yes(value.isStatic),
    isAbstract: yes(value.isAbstract),
    isQuery: yes(value.isQuery),
  })
}

/** A stereotype's name as kept: trimmed, without the guillemets (or `<<`, `>>`) around it. */
function stereotypeName(value: unknown): string | undefined {
  return text(typeof value === 'string' ? value.trim().replace(/^(«|<<)\s*(.*?)\s*(»|>>)$/, '$2') : value)
}

/**
 * Tagged values as kept (UML 15/15): of the stereotypes a box has only, in their order, each value
 * trimmed, an empty one none; `undefined` when none is left.
 */
export function tidyTaggedValues(value: unknown, stereotypes: readonly string[]): TaggedValues | undefined {
  if (!isObject(value)) return undefined
  const given = new Map<string, Record<string, unknown>>()
  for (const [stereotype, values] of Object.entries(value)) {
    const name = stereotypeName(stereotype)
    if (name !== undefined && isObject(values)) given.set(name, { ...given.get(name), ...values })
  }
  const kept = new Map<string, Record<string, string>>()
  for (const stereotype of stereotypes) {
    const values = Object.entries(given.get(stereotype) ?? {}).flatMap(([tag, said]) => {
      const [name, written] = [text(tag), text(said)]
      return name !== undefined && written !== undefined ? [[name, written] as const] : []
    })
    if (values.length > 0) kept.set(stereotype, Object.fromEntries(values))
  }
  return kept.size > 0 ? Object.fromEntries(kept) : undefined
}

/** The `uml` data of a box as the model keeps it; `undefined` for what has no metaclass of ours. */
export function tidyUmlElement(value: unknown): UmlElement | undefined {
  if (!isObject(value) || !among(UML_METACLASSES, value.metaclass)) return undefined
  // A pseudostate is nothing without its kind; nothing else has one.
  if (value.metaclass === 'Pseudostate' && !isPseudostateKind(value.kind)) return undefined
  const stereotypes = [...new Set(list(value.stereotypes, stereotypeName))]
  // Each metaclass keeps its own parts (`ELEMENT_PARTS`): a pseudostate its kind, a port's and a
  // part's type and multiplicity, the interfaces provided and required (each once), an object's
  // classifier and slots, a profile whether it is applied.
  const has = (part: UmlElementPart) => elementHas(value.metaclass, part)
  const names = (given: unknown) => [...new Set(list(given, text))]
  return compact({
    metaclass: value.metaclass,
    kind: has('kind') && isPseudostateKind(value.kind) ? value.kind : undefined,
    visibility: among(UML_VISIBILITIES, value.visibility) ? value.visibility : undefined,
    isAbstract: yes(value.isAbstract),
    stereotypes,
    attributes: list(value.attributes, tidyAttribute),
    operations: list(value.operations, tidyOperation),
    literals: list(value.literals, text),
    classifier: has('classifier') ? text(value.classifier) : undefined,
    slots: has('slots') ? list(value.slots, tidySlot) : undefined,
    // The values of the tags of the stereotypes it has (UML 15/15); those of one it no longer has go.
    taggedValues: tidyTaggedValues(value.taggedValues, stereotypes),
    applied: has('applied') ? yes(value.applied) : undefined,
    type: has('type') ? text(value.type) : undefined,
    multiplicity: has('multiplicity') ? tidyMultiplicity(value.multiplicity) : undefined,
    provided: has('provided') ? names(value.provided) : undefined,
    required: has('required') ? names(value.required) : undefined,
    // An interaction overview's node names its interaction by its id (J116); what is no id is none.
    interaction: has('interaction') && typeof value.interaction === 'string' && INTERACTION_ID.test(value.interaction.trim()) ? value.interaction.trim() : undefined,
    specification: has('specification') ? tidySpecification(value.specification) : undefined,
    connection: has('connection') ? tidyConnection(value.connection) : undefined,
  })
}

function tidyEnd(value: unknown): UmlEnd | undefined {
  if (!isObject(value)) return undefined
  const end = compact({
    multiplicity: tidyMultiplicity(value.multiplicity),
    role: text(value.role),
    navigable: typeof value.navigable === 'boolean' ? value.navigable : undefined,
    aggregation: among(UML_AGGREGATIONS, value.aggregation) ? value.aggregation : undefined,
  })
  return Object.keys(end).length > 0 ? end : undefined
}

/** The `uml` data of a connection as the model keeps it; `undefined` for what has no metaclass of ours. */
export function tidyUmlConnection(value: unknown): UmlConnection | undefined {
  if (!isObject(value) || !among(UML_CONNECTION_METACLASSES, value.metaclass)) return undefined
  // Each metaclass keeps its own parts: an extension point only on an extend, a transition its
  // trigger, guard and effect and no ends (J105), a flow its guard and interrupting (J106), a
  // connector its ends and its kind (J109).
  const has = (part: UmlConnectionPart) => CONNECTION_PARTS[value.metaclass as UmlConnectionMetaclass].includes(part)
  return compact({
    metaclass: value.metaclass,
    source: has('source') ? tidyEnd(value.source) : undefined,
    target: has('target') ? tidyEnd(value.target) : undefined,
    extensionPoint: has('extensionPoint') ? text(value.extensionPoint) : undefined,
    trigger: has('trigger') ? text(value.trigger) : undefined,
    guard: has('guard') ? tidyGuard(value.guard) : undefined,
    effect: has('effect') ? tidyEffect(value.effect) : undefined,
    interrupting: has('interrupting') ? yes(value.interrupting) : undefined,
    // Public is what an import is without saying (J110).
    visibility: has('visibility') && value.visibility === 'private' ? ('private' as const) : undefined,
    association: has('association') ? text(value.association) : undefined,
    kind: has('kind') && among(CONNECTOR_KINDS, value.kind) ? value.kind : undefined,
  })
}

/** A guard as kept: trimmed, without the brackets UML draws around it (`[paid]` is `paid`). */
export function tidyGuard(value: unknown): string | undefined {
  const trimmed = text(value)
  if (trimmed === undefined) return undefined
  return text(/^\[(.*)\]$/.exec(trimmed)?.[1] ?? trimmed)
}

/** An effect as kept: trimmed, without the slash UML writes before it (`/ count()` is `count()`). */
export function tidyEffect(value: unknown): string | undefined {
  const trimmed = text(value)
  if (trimmed === undefined) return undefined
  return text(/^\/(.*)$/.exec(trimmed)?.[1] ?? trimmed)
}

/** Whether two pieces of UML data say the same. Both are tidy (or absent). */
export function sameUml(a: object | undefined, b: object | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/** A copy that shares nothing with the original. */
export function copyUml<T extends UmlElement | UmlConnection>(uml: T): T {
  return structuredClone(uml)
}
