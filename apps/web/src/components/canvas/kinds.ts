import type { Component } from 'vue'
import { AppWindowIcon, BoxIcon, BracesIcon, ComponentIcon, NetworkIcon, ServerIcon, SquareIcon, UserIcon } from '@lucide/vue'
import { CODE_LANGUAGES, OTHER_LANGUAGE, codeTechnology } from './codeLanguages'
import { BOX_SHAPES, UML_ACTIVITY_NODES, sysmlShape, umlShape, vertexShape } from '@drillgram/model'
import type { BoxShape, ElementKind, PseudostateKind, SysmlMetaclass, UmlActivityNode, UmlClassifier, UmlInteractionNode, UmlMetaclass, ViewNotation, Workspace } from '@drillgram/model'
import { BASIC_SHAPES, DEPLOYMENT_SHAPES, NETWORK_SHAPES, SHAPE_ABOUT, STATE_SHAPES } from './shapes'
import { CLASSIFIER_LABEL, VERTEX_LABEL } from './umlForm'
import { ACTIVITY_NODE_ABOUT, ACTIVITY_NODE_LABEL } from './activityNodes'
import { STRUCTURE_ABOUT, STRUCTURE_LABEL } from './structureShapes'
import type { UmlShapeElement } from './structureShapes'
import { INTERACTION_NODE_ABOUT, INTERACTION_NODE_LABEL } from './interactionNodes'
import { SYSML_ABOUT, SYSML_ACTION_METACLASSES, SYSML_ACTION_PINS, SYSML_LABEL, SYSML_LIBRARY_METACLASSES, SYSML_STATE_METACLASSES } from './sysmlForm'

export const KIND_LABEL: Record<ElementKind, string> = {
  box: 'Box',
  person: 'Person',
  softwareSystem: 'Software System',
  container: 'Container',
  component: 'Component',
  code: 'Code',
  infrastructureNode: 'Infrastructure Node',
  deploymentNode: 'Deployment Node',
}

export const KIND_ICON: Record<ElementKind, Component> = {
  box: SquareIcon,
  person: UserIcon,
  softwareSystem: BoxIcon,
  container: AppWindowIcon,
  component: ComponentIcon,
  code: BracesIcon,
  infrastructureNode: NetworkIcon,
  deploymentNode: ServerIcon,
}

/**
 * The last line of a card: the kind, "external" for what is not ours, and the technology where
 * there is one ("Container: Vue").
 */
export function cardType(card: { kind: ElementKind; external: boolean; technology?: string }): string {
  // A plain box says nothing of its kind: it has none.
  if (card.kind === 'box') return ''
  // Code says what it is in the words of its language: "Go struct".
  if (card.kind === 'code') return card.technology ?? 'Code'
  const TYPE: Record<Exclude<ElementKind, 'box' | 'code'>, string> = {
    person: 'person',
    softwareSystem: 'system',
    container: 'container',
    component: 'component',
    infrastructureNode: 'infrastructure node',
    deploymentNode: 'deployment node',
  }
  const kind = card.external ? `external ${TYPE[card.kind]}` : card.kind === 'softwareSystem' ? 'software system' : TYPE[card.kind]
  const said = kind.charAt(0).toUpperCase() + kind.slice(1)
  return card.technology ? `${said}: ${card.technology}` : said
}

/** One shape of a library: a kind, or a kind with something said about it already (a language). */
export interface Shape {
  kind: ElementKind
  label: string
  /** What it is for, in one line. */
  about: string
  /** The technology the new object starts with: for code, its language and its most usual construct. */
  technology?: string
  /** The name of an icon of the icon library to show for it; the kind's own icon without. */
  icon?: string
  /** The outline the new box starts with: a cylinder, a diamond. A plain rectangle without. */
  shape?: BoxShape
  /** More it can be found by in the search, each a technology of its own: a language's "trait", "struct". */
  variants?: { word: string; technology: string }[]
  /** What the new box is in UML: a class, an interface, a state. Nothing in UML without. */
  uml?: UmlMetaclass
  /** The kind of pseudostate the new box is (J105), with `uml` Pseudostate. */
  pseudostate?: PseudostateKind
  /** What the new box is in SysML v2 (SysML 1/10): a part def, a port. Nothing in SysML without. */
  sysml?: SysmlMetaclass
  /** With `sysml`: a parameter of its action, drawn as a pin, in or out (#103). */
  pin?: 'in' | 'out'
}

/** A library of shapes: what "Add shape" offers, on tabs. */
export interface ShapeLibrary {
  name: string
  /** What the library is, in a few words. */
  about: string
  shapes: Shape[]
}

/** What each shape is for, in one line, for the shape picker. */
export const KIND_ABOUT: Record<ElementKind, string> = {
  box: 'Anything, with a name and a description',
  person: 'A user, actor or role',
  softwareSystem: 'Something one team builds and owns; opens into its containers',
  container: 'An application or data store of a system; opens into its components',
  component: 'A part of a container behind an interface',
  code: 'A piece of code: a class, an interface, a function, a table',
  infrastructureNode: 'A DNS service, load balancer or firewall: on deployment views only',
  deploymentNode: 'A server, virtual machine or Docker container; opens into what is deployed on it',
}

/** What each UML classifier is for, in one line, for the shape picker. */
const UML_ABOUT: Record<UmlClassifier, string> = {
  Class: 'Things with attributes and operations',
  Interface: 'What others promise to do: «interface»',
  Enumeration: 'A type with a list of literals: «enumeration»',
  DataType: 'A value without identity, as money or a date: «dataType»',
  Actor: 'Who or what uses the system from outside: a person',
  UseCase: 'A goal the system meets for its users: an oval in its subject',
  Component: 'A replaceable part of a system behind its interfaces: «component»; opens into its parts and ports',
  Artifact: 'A file that is deployed, «artifact»: a jar, an image, a script',
  Stereotype: 'A kind of element a profile adds: its attributes are its tags',
  Metaclass: 'An element of UML a stereotype extends, named as UML names it: Class',
}

/**
 * A metaclass a UML library offers by its own name (the state machine's and the activity's have
 * lists of their own): an interaction overview (J116) offers the activity's control nodes beside
 * its own nodes.
 */
export type UmlLibraryMetaclass = UmlClassifier | UmlShapeElement | UmlActivityNode | UmlInteractionNode

/** The name the libraries and the form give each such metaclass. */
export const UML_SHAPE_LABEL: Record<UmlLibraryMetaclass, string> = { ...CLASSIFIER_LABEL, ...STRUCTURE_LABEL, ...ACTIVITY_NODE_LABEL, ...INTERACTION_NODE_LABEL }
const UML_SHAPE_ABOUT: Record<UmlLibraryMetaclass, string> = { ...UML_ABOUT, ...STRUCTURE_ABOUT, ...ACTIVITY_NODE_ABOUT, ...INTERACTION_NODE_ABOUT }

/**
 * What each UML library offers, in its order: which tab shows which shape is said here and only
 * here, a list per library, never a slice of `UML_CLASSIFIERS` (the model's lists say what a box
 * can be, not where it is offered). A metaclass may be in more than one (an interface is a class
 * diagram's and a component diagram's). A view's notation opens its library (`NOTATION_LIBRARY`).
 */
export const UML_LIBRARY_METACLASSES = {
  // The class diagram's classifiers, the use case diagram's (UML 3/15), the package and the object (J110).
  UML: ['Class', 'Interface', 'Enumeration', 'DataType', 'Actor', 'UseCase', 'Package', 'InstanceSpecification'],
  // A component diagram and a composite structure (J109): the component, the interface it provides
  // or requires, a part. A port is added on its box's card ("Add port"), not from a library.
  'UML component': ['Component', 'Interface', 'Property'],
  // A deployment diagram (J110): the nodes, then the artifact deployed on them.
  'UML deployment': ['Node', 'ExecutionEnvironment', 'Artifact'],
  // A profile diagram (UML 15/15): the profile, its stereotypes, the metaclasses they extend.
  'UML profile': ['Profile', 'Stereotype', 'Metaclass'],
  // An interaction overview (J116): the nodes that stand for an interaction, then the activity's control nodes.
  'UML interaction overview': ['InteractionUse', 'Interaction', 'InitialNode', 'ActivityFinalNode', 'FlowFinalNode', 'DecisionNode', 'MergeNode', 'ForkNode', 'JoinNode'],
} as const satisfies Record<string, readonly UmlLibraryMetaclass[]>

/**
 * How a box of a UML library looks when it is made, beyond the outline its metaclass gives it
 * (`umlShape`: a node's 3D box, a package's folder): an actor is a person (UML 3/15: the stick
 * figure, or the person look), a use case an oval (`circle`, as wide as its card), a UML node C4's
 * deployment node (J83, J110). The rest are plain boxes, drawn as classifiers.
 */
const UML_LOOK: Partial<Record<UmlLibraryMetaclass, { kind?: ElementKind; shape?: BoxShape }>> = {
  Actor: { kind: 'person' },
  UseCase: { shape: 'circle' },
  Node: { kind: 'deploymentNode' },
  ExecutionEnvironment: { kind: 'deploymentNode' },
}

/** The shape a UML library offers for a metaclass: its name, what it is for, its look. */
function umlLibraryShape(metaclass: UmlLibraryMetaclass): Shape {
  const shape = UML_LOOK[metaclass]?.shape ?? umlShape({ metaclass })
  return { kind: UML_LOOK[metaclass]?.kind ?? 'box', label: UML_SHAPE_LABEL[metaclass], about: UML_SHAPE_ABOUT[metaclass], uml: metaclass, ...(shape && { shape }) }
}

/** A UML library of `UML_LIBRARY_METACLASSES`. */
const umlLibrary = (name: keyof typeof UML_LIBRARY_METACLASSES, about: string): ShapeLibrary => ({
  name,
  about,
  shapes: UML_LIBRARY_METACLASSES[name].map(umlLibraryShape),
})

/** The library "Add shape" opens on for a view drawn in a notation (J89). */
export const NOTATION_LIBRARY: Record<ViewNotation, string> = {
  c4: 'C4',
  umlClass: 'UML',
  umlUseCase: 'UML',
  // A lifeline of a sequence diagram (J107) is any box: the UML library's classes are the usual ones.
  umlSequence: 'UML',
  umlState: 'UML state',
  umlActivity: 'UML activity',
  // A lifeline of a communication diagram (J112) is any box, as on the sequence diagram it shares.
  umlCommunication: 'UML',
  // UML 8/15 (J109): a composite structure is drawn with the same shapes as a component diagram.
  umlComponent: 'UML component',
  umlCompositeStructure: 'UML component',
  umlDeployment: 'UML deployment',
  // A package diagram's packages and an object diagram's objects stand beside the classes they hold or are of (J110).
  umlPackage: 'UML',
  umlObject: 'UML',
  umlProfile: 'UML profile',
  umlInteractionOverview: 'UML interaction overview',
  // A lifeline of a timing diagram (J115) is any box, as on the sequence diagram it shares.
  umlTiming: 'UML',
  // SysML v2's general view (SysML 1/10): its definitions and usages.
  sysmlGeneral: 'SysML',
  // SysML 4/10: the interconnection view's parts, ports and connection definitions.
  sysmlInterconnection: 'SysML',
  // SysML 6/10: behaviour, an action's flow and a state machine.
  sysmlActionFlow: 'SysML action',
  sysmlStateTransition: 'SysML state',
  // SysML's sequence view (SysML 7/10): its lifelines are parts and occurrences.
  sysmlSequence: 'SysML',
}

/** What each vertex of a state machine is for, in one line, for the shape picker (J105). */
const STATE_SHAPES_OF_LIBRARY: { label: string; about: string; uml: UmlMetaclass; pseudostate?: PseudostateKind }[] = [
  { label: 'State', about: 'A situation the machine is in: opens into its states and regions', uml: 'State' },
  { label: 'Initial', about: 'A filled circle: where the machine, or a region, starts', uml: 'Pseudostate', pseudostate: 'initial' },
  { label: 'Final state', about: "A bull's eye: where a region ends", uml: 'FinalState' },
  { label: 'Choice', about: 'A diamond: the guards on its way out pick one', uml: 'Pseudostate', pseudostate: 'choice' },
  { label: 'Fork', about: 'A bar: one transition splits into the regions', uml: 'Pseudostate', pseudostate: 'fork' },
  { label: 'Join', about: 'A bar: the regions come together again', uml: 'Pseudostate', pseudostate: 'join' },
  { label: 'Shallow history', about: 'H in a circle: back to the state last left', uml: 'Pseudostate', pseudostate: 'shallowHistory' },
  { label: 'Deep history', about: 'H* in a circle: back to the states last left, all the way down', uml: 'Pseudostate', pseudostate: 'deepHistory' },
  { label: 'Entry point', about: 'A small circle on a state: a way in', uml: 'Pseudostate', pseudostate: 'entryPoint' },
  { label: 'Exit point', about: 'A small circle with a cross: a way out', uml: 'Pseudostate', pseudostate: 'exitPoint' },
  { label: 'Terminate', about: 'A cross: the machine stops at once', uml: 'Pseudostate', pseudostate: 'terminate' },
]

const sysmlShapeOf = (metaclass: SysmlMetaclass): Shape => {
  const shape = sysmlShape({ metaclass })
  return { kind: 'box', label: SYSML_LABEL[metaclass], about: SYSML_ABOUT[metaclass], sysml: metaclass, ...(shape && { shape }) }
}
const shapeOf = (kind: ElementKind): Shape => ({ kind, label: KIND_LABEL[kind], about: KIND_ABOUT[kind] })
const shaped = (shape: BoxShape): Shape => ({ kind: 'box', label: SHAPE_ABOUT[shape].label, about: SHAPE_ABOUT[shape].about, shape })

/**
 * The shape libraries. Basic has the plain box and the shapes most drawings use; Flowchart the
 * rest of a flowchart's; C4 has C4's elements (c4model.com); Code has a shape per language, for
 * C4's code level; the UML libraries what `UML_LIBRARY_METACLASSES` lists for each (UML the
 * classifiers of a class diagram and a use case diagram, packages and objects; UML component the
 * shapes of a component diagram and a composite structure; UML deployment the nodes and
 * artifacts; UML profile a profile, its stereotypes and the metaclasses they extend; UML interaction
 * overview its interaction uses and inline interactions with the activity's control nodes), UML state
 * the vertices of a state machine, UML activity the nodes of an activity; Network the devices of
 * a network drawing. They are all boxes: any of them stands anywhere, holds any other and can be
 * opened.
 */
export const SHAPE_LIBRARIES: ShapeLibrary[] = [
  {
    name: 'Basic',
    about: 'A box, plain or with a shape that says what it is',
    shapes: [
      shapeOf('box'),
      ...BASIC_SHAPES.map(shaped),
    ],
  },
  {
    name: 'Flowchart',
    about: 'The shapes of a flowchart: steps, stores, documents, comments',
    // A sticky note has a button of its own in the toolbar (J69).
    shapes: BOX_SHAPES.filter((shape) => !BASIC_SHAPES.includes(shape) && !NETWORK_SHAPES.includes(shape) && !STATE_SHAPES.includes(shape) && !DEPLOYMENT_SHAPES.includes(shape) && shape !== 'stickyNote').map(shaped),
  },
  {
    name: 'C4',
    about: 'Software architecture, as c4model.com draws it',
    shapes: [
      ...(['person', 'softwareSystem', 'container', 'component', 'infrastructureNode', 'deploymentNode'] as const).map(shapeOf),
      // Hardware with software of its own (#51: a smart lock): a container drawn as a device, which
      // the key then explains. Its form can make it any other kind's outline too.
      { kind: 'container', label: SHAPE_ABOUT.device.label, about: SHAPE_ABOUT.device.about, shape: 'device' },
    ],
  },
  {
    name: 'Code',
    about: 'Classes, interfaces, functions, tables: in the words of their language',
    shapes: [
      ...CODE_LANGUAGES.map((language) => ({
        kind: 'code' as const,
        label: language.name,
        about: language.constructs.slice(0, 4).join(', '),
        technology: codeTechnology(language.name, language.constructs[0]!),
        icon: language.icon,
        variants: language.constructs.map((construct) => ({ word: construct, technology: codeTechnology(language.name, construct) })),
      })),
      { kind: 'code', label: OTHER_LANGUAGE, about: 'Any other language: say what it is in your own words' },
    ],
  },
  umlLibrary('UML', 'UML: classes with their attributes and operations, actors and use cases, packages and objects'),
  {
    name: 'UML state',
    about: 'A state machine: states, the pseudostates, and transitions between them',
    shapes: STATE_SHAPES_OF_LIBRARY.map((shape) => ({
      kind: 'box' as const,
      ...shape,
      ...(vertexShape({ metaclass: shape.uml, kind: shape.pseudostate }) && { shape: vertexShape({ metaclass: shape.uml, kind: shape.pseudostate }) }),
    })),
  },
  {
    name: 'UML activity',
    about: 'An activity diagram: actions, objects, and the nodes that steer the flow',
    shapes: UML_ACTIVITY_NODES.map((metaclass) => ({ kind: 'box' as const, label: ACTIVITY_NODE_LABEL[metaclass], about: ACTIVITY_NODE_ABOUT[metaclass], uml: metaclass })),
  },
  umlLibrary('UML component', "A component diagram or composite structure: components, interfaces and parts; a box's ports are added on its card"),
  umlLibrary('UML deployment', 'A deployment diagram: nodes, execution environments and the artifacts deployed on them'),
  umlLibrary('UML profile', 'A profile diagram: a profile, its stereotypes and the metaclasses they extend'),
  umlLibrary('UML interaction overview', 'An interaction overview: interaction uses and inline interactions, joined by the nodes that steer the flow'),
  // SysML v2's general view (SysML 1/10): a typed layer of its own, not UML's (sysmlForm.ts).
  {
    name: 'SysML',
    about: 'SysML v2, based on OMG SysML 2.0: definitions with square corners, usages with rounded ones, ports and packages',
    shapes: SYSML_LIBRARY_METACLASSES.map(sysmlShapeOf),
  },
  // SysML 6/10: an action flow's actions and control nodes, a state machine's states.
  {
    name: 'SysML action',
    about: 'SysML v2 actions: actions with their parameters as pins, send and accept, and the nodes that steer the flow',
    shapes: [
      ...SYSML_ACTION_METACLASSES.map(sysmlShapeOf),
      ...SYSML_ACTION_PINS.map((pin): Shape => ({ kind: 'box', label: pin.label, about: pin.about, sysml: 'ItemUsage', pin: pin.direction })),
    ],
  },
  {
    name: 'SysML state',
    about: 'SysML v2 states: state defs, states with their entry, do and exit, and where the machine starts',
    shapes: SYSML_STATE_METACLASSES.map(sysmlShapeOf),
  },
  {
    name: 'Network',
    about: 'The devices of a network: routers, switches, firewalls, servers',
    shapes: [
      ...NETWORK_SHAPES.map(shaped),
      // The internet is the Basic library's cloud, under the name a network drawing gives it.
      { kind: 'box', label: 'Internet', about: 'A cloud: the internet, a network outside ours', shape: 'cloud' },
    ],
  },
]

/** Whether a library is one of UML's ("UML", "UML state", …): offered after the others (J117). */
export function isUmlLibrary(name: string): boolean {
  return name === 'UML' || name.startsWith('UML ')
}

/**
 * Whether a library is one of a modelling language's, UML's or SysML's: offered after the others,
 * and as a tab of its own only on a view in a notation of theirs (J117, J140).
 */
export function isModellingLibrary(name: string): boolean {
  return isUmlLibrary(name) || name === 'SysML' || name.startsWith('SysML ')
}

/** The name the form gives any metaclass a library offers. */
const METACLASS_LABEL: Partial<Record<UmlMetaclass, string>> = { ...UML_SHAPE_LABEL, ...VERTEX_LABEL, ...ACTIVITY_NODE_LABEL }

/**
 * What a box can be that no library offers, but the form does, in the group of a library: a port,
 * which is added on its box's card ("Add port", J109) so that it is stuck on its border.
 */
const FORM_ONLY: Partial<Record<string, readonly UmlMetaclass[]>> = { 'UML component': ['Port'] }

/**
 * What the form of a box offers to make it in UML, grouped as the libraries offer it, in their
 * order: each metaclass once, under the first library that has it, then what only the form offers
 * (`FORM_ONLY`). The same lists as "Add shape" (`UML_LIBRARY_METACLASSES`, the state machine's and
 * the activity's), so a new metaclass is offered in both by being put in its library.
 */
export const UML_METACLASS_GROUPS: readonly { library: string; metaclasses: readonly { metaclass: UmlMetaclass; label: string }[] }[] = (() => {
  const seen = new Set<UmlMetaclass>()
  return SHAPE_LIBRARIES.flatMap((library) => {
    const offered = [...library.shapes.flatMap((shape) => (shape.uml ? [shape.uml] : [])), ...(FORM_ONLY[library.name] ?? [])]
    const metaclasses = [...new Set(offered)].filter((metaclass) => !seen.has(metaclass))
    for (const metaclass of metaclasses) seen.add(metaclass)
    return metaclasses.length === 0 ? [] : [{ library: library.name, metaclasses: metaclasses.map((metaclass) => ({ metaclass, label: METACLASS_LABEL[metaclass] ?? metaclass })) }]
  })
})()

/** The sets of the icon library (J36) that are a cloud's: each a shape library, in this order. */
const CLOUDS: [set: string, name: string][] = [
  ['aws', 'AWS'],
  ['azure', 'Azure'],
  ['gcp', 'Google Cloud'],
  ['k8s', 'Kubernetes'],
  ['cloudflare', 'Cloudflare'],
]

/**
 * A library per cloud, of the icons the app has for it (J76): each icon a box with the shape
 * `icon`, which shows it large with the name under it, by the icon's name. Made from the icon
 * library when it has loaded (useTechIcons), not kept here: it is large. AWS's group icons (VPC,
 * region, subnet) stand for frames, not for boxes, and are left out.
 */
export function iconLibraries(icons: Iterable<{ name: string; title: string; set: string; licence: string }>): ShapeLibrary[] {
  const all = [...icons]
  return CLOUDS.map(([set, name]) => ({
    name,
    about: `The icons of ${name}, each large with its name under it`,
    shapes: all
      .filter((icon) => icon.set === set && !icon.name.startsWith('aws-group-'))
      .sort((a, b) => a.title.localeCompare(b.title, 'en'))
      .map((icon) => ({ kind: 'box' as const, label: icon.title, about: `${name} · ${icon.licence}`, icon: icon.name, shape: 'icon' as const })),
  }))
}

/** A shape the search found, with the library it is from. */
export interface FoundShape extends Shape {
  library: string
}

/**
 * The shapes of the libraries that a search finds: by a part of their name, of what they are
 * for, or of their library's name; every word of the search has to be found. Those found by
 * their name come first, then the others, each in the libraries' order. A shape found by one of its variants only ("trait") comes as that variant: "Rust trait",
 * which is then what the new object starts as.
 */
export function searchShapes(libraries: readonly ShapeLibrary[], query: string): FoundShape[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const has = (text: string) => words.every((word) => text.toLowerCase().includes(word))
  const all = libraries.flatMap((library) =>
    library.shapes.flatMap((shape): FoundShape[] => {
      const { variants, ...plain } = shape
      if (has(`${shape.label} ${library.name}`)) return [{ ...plain, library: library.name }]
      // What it has, before what is said about it: "trait" is a Rust trait, not Rust as it starts.
      const as = (variants ?? [])
        .filter((variant) => has(`${shape.label} ${variant.word} ${library.name}`))
        .map((variant) => ({ ...plain, label: variant.technology, technology: variant.technology, library: library.name }))
      if (as.length > 0) return as
      return has(`${shape.label} ${shape.about} ${library.name}`) ? [{ ...plain, library: library.name }] : []
    }),
  )
  return [...all.filter((shape) => has(shape.label)), ...all.filter((shape) => !has(shape.label))]
}

/**
 * Whether a box is what a shape of a library makes (#58): its kind, outline, UML metaclass and
 * pseudostate, a cloud's icon; code by its language ("Rust trait" is Rust), the other language by
 * a technology no language of the library has.
 */
export function isKindOf(
  box: { kind: ElementKind; shape?: BoxShape; uml?: { metaclass: UmlMetaclass; kind?: PseudostateKind }; sysml?: { metaclass: SysmlMetaclass; isParameter?: boolean; direction?: string }; icons?: string[]; technology?: string },
  shape: Shape,
): boolean {
  if (box.kind !== shape.kind || box.shape !== shape.shape || box.uml?.metaclass !== shape.uml || box.uml?.kind !== shape.pseudostate || box.sysml?.metaclass !== shape.sysml) return false
  // A pin (#103) is the pin of its direction; another item usage is none.
  if (shape.pin !== undefined) return box.sysml?.isParameter === true && box.sysml.direction === shape.pin
  if (shape.shape === 'icon') return box.icons?.[0] === shape.icon
  if (box.kind !== 'code') return true
  const technology = box.technology ?? ''
  if (shape.variants === undefined) return !CODE_LANGUAGES.some((language) => technology.startsWith(`${language.name} `))
  return technology === shape.technology || shape.variants.some((variant) => variant.technology === technology)
}

/**
 * The libraries "Change kind…" offers (#58), in the order "Add shape" shows them: Basic and C4
 * always, the open view's notation's, and every library a box of the workspace is from; so UML's
 * and SysML's only where they are in use (J117, J140), after the others, and a cloud's only where
 * its icons are. `libraries` is every library there is, the clouds' too when their icons have loaded.
 */
export function kindLibraries(ws: Workspace, notation: ViewNotation | undefined, libraries: readonly ShapeLibrary[]): ShapeLibrary[] {
  const used = new Set(['Basic', 'C4', ...(notation ? [NOTATION_LIBRARY[notation]] : [])])
  for (const box of ws.model.objects) {
    const from = libraries.find((library) => library.shapes.some((shape) => isKindOf(box, shape)))
    if (from) used.add(from.name)
  }
  // A pin is made in "Add shape" or its form, not by a change of kind: a kind carries no parameter (#103).
  const offered = libraries.filter((library) => used.has(library.name)).map((library) => (library.shapes.some((shape) => shape.pin !== undefined) ? { ...library, shapes: library.shapes.filter((shape) => shape.pin === undefined) } : library))
  return [...offered.filter((library) => !isModellingLibrary(library.name)), ...offered.filter((library) => isModellingLibrary(library.name))]
}
