import type { Component } from 'vue'
import { AppWindowIcon, BoxIcon, BracesIcon, ComponentIcon, NetworkIcon, ServerIcon, SquareIcon, UserIcon } from '@lucide/vue'
import { CODE_LANGUAGES, OTHER_LANGUAGE, codeTechnology } from './codeLanguages'
import { BOX_SHAPES, UML_ACTIVITY_NODES, UML_CLASSIFIERS, UML_DEPLOYMENT_ELEMENTS, umlShape, vertexShape } from '@drillgram/model'
import type { BoxShape, ElementKind, PseudostateKind, UmlClassifier, UmlMetaclass, ViewNotation } from '@drillgram/model'
import { BASIC_SHAPES, DEPLOYMENT_SHAPES, NETWORK_SHAPES, SHAPE_ABOUT, STATE_SHAPES } from './shapes'
import { CLASSIFIER_LABEL } from './umlForm'
import { ACTIVITY_NODE_ABOUT, ACTIVITY_NODE_LABEL } from './activityNodes'
import { DEPLOYMENT_KIND, STRUCTURE_ABOUT, STRUCTURE_LABEL, UML_LIBRARY_EXTRAS } from './structureShapes'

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
}

/**
 * How a classifier of the UML library looks when it is made: an actor is a person (UML 3/15: the
 * stick figure, or the person look), a use case an oval (`circle`, as wide as its card). The rest
 * are plain boxes, drawn as classifiers.
 */
const UML_LOOK: Partial<Record<UmlClassifier, { kind?: ElementKind; shape?: BoxShape }>> = {
  Actor: { kind: 'person' },
  UseCase: { shape: 'circle' },
}

/** The library "Add shape" opens on for a view drawn in a notation (J89). */
export const NOTATION_LIBRARY: Record<ViewNotation, string> = {
  umlClass: 'UML',
  umlUseCase: 'UML',
  // A lifeline of a sequence diagram (J107) is any box: the UML library's classes are the usual ones.
  umlSequence: 'UML',
  umlState: 'UML state',
  umlActivity: 'UML activity',
  // A lifeline of a communication diagram (J112) is any box, as on the sequence diagram it shares.
  umlCommunication: 'UML',
  umlDeployment: 'UML deployment',
  // A package diagram's packages and an object diagram's objects stand beside the classes they hold or are of (J110).
  umlPackage: 'UML',
  umlObject: 'UML',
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

const shapeOf = (kind: ElementKind): Shape => ({ kind, label: KIND_LABEL[kind], about: KIND_ABOUT[kind] })
/**
 * A shape of a deployment, package or object diagram (J110): a UML node is C4's deployment node
 * (`DEPLOYMENT_KIND`), the rest boxes; each in the outline its metaclass gives it (`umlShape`).
 */
const structureShape = (metaclass: keyof typeof STRUCTURE_LABEL): Shape => {
  const shape = umlShape({ metaclass })
  return { kind: DEPLOYMENT_KIND[metaclass] ?? 'box', label: STRUCTURE_LABEL[metaclass], about: STRUCTURE_ABOUT[metaclass], uml: metaclass, ...(shape && { shape }) }
}
const shaped = (shape: BoxShape): Shape => ({ kind: 'box', label: SHAPE_ABOUT[shape].label, about: SHAPE_ABOUT[shape].about, shape })

/**
 * The shape libraries. Basic has the plain box and the shapes most drawings use; Flowchart the
 * rest of a flowchart's; C4 has C4's elements (c4model.com); Code has a
 * shape per language, for C4's code level; UML the classifiers of a class diagram and a use case diagram, UML state the
 * vertices of a state machine, UML activity the nodes of an activity; Network the devices of a network drawing. They are all boxes: any of them stands anywhere, holds
 * any other and can be opened.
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
    shapes: (['person', 'softwareSystem', 'container', 'component', 'infrastructureNode', 'deploymentNode'] as const).map(shapeOf),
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
  {
    name: 'UML',
    about: 'UML: classes with their attributes and operations, actors and use cases, packages and objects',
    shapes: [
      ...UML_CLASSIFIERS.map((metaclass) => ({ kind: 'box' as const, label: CLASSIFIER_LABEL[metaclass], about: UML_ABOUT[metaclass], uml: metaclass, ...UML_LOOK[metaclass] })),
      // The package and the object (J110), each in the look its metaclass gives it (a folder).
      ...UML_LIBRARY_EXTRAS.map((metaclass) => structureShape(metaclass)),
    ],
  },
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
  {
    name: 'UML deployment',
    about: 'A deployment diagram: nodes, execution environments and the artifacts deployed on them',
    shapes: UML_DEPLOYMENT_ELEMENTS.map((metaclass) => structureShape(metaclass)),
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
