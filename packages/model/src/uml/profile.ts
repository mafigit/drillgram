import type { Workspace } from '../diagram/workspace'
import type { UmlAttribute } from './model'
import { ownOf } from '../own'

// UML's profiles (UML 2.5.1, chapter 12.3; issue "UML 15/15") on the box model, as every other part
// of UML is (docs/agents/uml.md): no repository of their own.
//
// - A profile is a box with the metaclass `Profile`: a package of stereotypes. It opens onto its
//   profile diagram (`umlProfile`), drawn as a folder.
// - A stereotype is a box with the metaclass `Stereotype` that stands in a profile (its parent, or a
//   box above that). It is a classifier: its attributes are its tags (their names, types and
//   defaults). One that stands in no profile belongs to the profile "Stereotypes" of the workspace.
// - A metaclass it extends is a box with the metaclass `Metaclass`, named as UML's metaclass
//   (`Class`); the extension is a connection `Extension` from the stereotype to it.
// - A profile is applied to the workspace (`uml.applied` on the profile), or to a box and what
//   stands in it by a connection `ProfileApplication` («apply») from that box to the profile. Its
//   stereotypes are then offered there.
// - A box applies a stereotype by its name in `uml.stereotypes`, as a free one is (UML 1/15), and
//   keeps the values of its tags in `uml.taggedValues`, by the stereotype's name and the tag's.
//
// Whether a stereotype fits the box it is applied to, or a value its tag, is for the hints
// (profileHints.ts): nothing is refused.

/** The classifiers of a profile: a stereotype, and the metaclass it extends. */
export const UML_PROFILE_CLASSIFIERS = ['Stereotype', 'Metaclass'] as const
/** A profile: the package of stereotypes. */
export const UML_PROFILE_PACKAGES = ['Profile'] as const
/** The connections of a profile: a stereotype's extension of a metaclass, a profile's application («apply»). */
export const UML_PROFILE_RELATIONSHIPS = ['Extension', 'ProfileApplication'] as const
export type UmlProfileClassifier = (typeof UML_PROFILE_CLASSIFIERS)[number]
export type UmlProfilePackage = (typeof UML_PROFILE_PACKAGES)[number]
export type UmlProfileRelationship = (typeof UML_PROFILE_RELATIONSHIPS)[number]

/** Whether a metaclass is a profile's own: a profile, a stereotype, a metaclass it extends. */
export function isProfileMetaclass(metaclass: unknown): metaclass is UmlProfileClassifier | UmlProfilePackage {
  return metaclass === 'Profile' || metaclass === 'Stereotype' || metaclass === 'Metaclass'
}

/** The values of a box's tags: by the stereotype's name, then the tag's name, as written. */
export type TaggedValues = Record<string, Record<string, string>>

/**
 * The metaclasses of UML 2.5.1 a stereotype may extend, each with those it specializes directly:
 * what the class diagram, the use case diagram, the state machine, the activity, the component, the
 * deployment, the package and the object diagram are built of, and what is above them. Every
 * metaclass a box or a line can have is here, but `Metaclass` (the box that stands for one) and
 * `Link` (an instance of an association, no metaclass of UML). A metaclass not listed is no
 * metaclass of UML for the hints, and is written to XMI as the import of `Element` under its name
 * (`alias`).
 */
export const UML_METACLASS_GENERALS: Readonly<Record<string, readonly string[]>> = {
  Element: [],
  Comment: ['Element'],
  NamedElement: ['Element'],
  PackageableElement: ['NamedElement'],
  Namespace: ['NamedElement'],
  RedefinableElement: ['NamedElement'],
  TypedElement: ['NamedElement'],
  Type: ['PackageableElement'],
  Package: ['Namespace', 'PackageableElement'],
  Model: ['Package'],
  Profile: ['Package'],
  Classifier: ['Namespace', 'RedefinableElement', 'Type'],
  StructuredClassifier: ['Classifier'],
  BehavioredClassifier: ['Classifier'],
  Class: ['BehavioredClassifier', 'StructuredClassifier'],
  Stereotype: ['Class'],
  Interface: ['Classifier'],
  DataType: ['Classifier'],
  PrimitiveType: ['DataType'],
  Enumeration: ['DataType'],
  Actor: ['BehavioredClassifier'],
  UseCase: ['BehavioredClassifier'],
  Feature: ['RedefinableElement'],
  Property: ['Feature', 'TypedElement'],
  Operation: ['Feature', 'Namespace'],
  Parameter: ['TypedElement'],
  Relationship: ['Element'],
  DirectedRelationship: ['Relationship'],
  Association: ['Relationship', 'Classifier'],
  Extension: ['Association'],
  Generalization: ['DirectedRelationship'],
  Dependency: ['DirectedRelationship', 'PackageableElement'],
  Abstraction: ['Dependency'],
  Realization: ['Abstraction'],
  Usage: ['Dependency'],
  Include: ['DirectedRelationship', 'NamedElement'],
  Extend: ['DirectedRelationship', 'NamedElement'],
  Vertex: ['NamedElement', 'RedefinableElement'],
  State: ['Namespace', 'RedefinableElement', 'Vertex'],
  FinalState: ['State'],
  Pseudostate: ['Vertex'],
  Transition: ['Namespace', 'RedefinableElement'],
  ActivityNode: ['RedefinableElement'],
  ExecutableNode: ['ActivityNode'],
  Action: ['ExecutableNode'],
  CallBehaviorAction: ['Action'],
  // What XMI writes an action and an object node as: UML's Action and ObjectNode are abstract (#37).
  OpaqueAction: ['Action'],
  ObjectNode: ['ActivityNode', 'TypedElement'],
  CentralBufferNode: ['ObjectNode'],
  ControlNode: ['ActivityNode'],
  InitialNode: ['ControlNode'],
  FinalNode: ['ControlNode'],
  ActivityFinalNode: ['FinalNode'],
  FlowFinalNode: ['FinalNode'],
  DecisionNode: ['ControlNode'],
  MergeNode: ['ControlNode'],
  ForkNode: ['ControlNode'],
  JoinNode: ['ControlNode'],
  ActivityEdge: ['RedefinableElement'],
  ControlFlow: ['ActivityEdge'],
  ObjectFlow: ['ActivityEdge'],
  // The component diagram and the composite structure (J109).
  Component: ['Class'],
  Port: ['Property'],
  Connector: ['Feature'],
  // The deployment diagram (J110).
  DeploymentTarget: ['NamedElement'],
  DeployedArtifact: ['NamedElement'],
  Node: ['Class', 'DeploymentTarget'],
  Device: ['Node'],
  ExecutionEnvironment: ['Node'],
  Artifact: ['Classifier', 'DeployedArtifact'],
  Manifestation: ['Abstraction'],
  Deployment: ['Dependency'],
  CommunicationPath: ['Association'],
  // The package and the object diagram (J110), and a profile's application (UML 15/15).
  PackageImport: ['DirectedRelationship'],
  PackageMerge: ['DirectedRelationship'],
  InstanceSpecification: ['DeploymentTarget', 'PackageableElement', 'DeployedArtifact'],
  ProfileApplication: ['DirectedRelationship'],
  // The interaction overview (J116): an interaction use is a fragment of an interaction, an
  // interaction a behaviour (a class) and a fragment too.
  InteractionFragment: ['NamedElement'],
  InteractionUse: ['InteractionFragment'],
  Behavior: ['Class'],
  Interaction: ['Behavior', 'InteractionFragment'],
  // An OCL constraint (UML 10/15).
  Constraint: ['PackageableElement'],
}

/** Whether a name is a metaclass of UML a stereotype may extend. */
export function isUmlMetaclassName(name: string): boolean {
  return Object.hasOwn(UML_METACLASS_GENERALS, name)
}

/** Whether `metaclass` is `general` or a kind of it, however far down. */
export function specializes(metaclass: string, general: string): boolean {
  if (!isUmlMetaclassName(metaclass)) return false
  if (metaclass === general) return true
  return UML_METACLASS_GENERALS[metaclass]!.some((up) => specializes(up, general))
}

/** A metaclass a stereotype extends: its name, and the box that stands for it. */
export interface UmlExtended {
  metaclass: string
  reference: string
}

/** A stereotype as its profile defines it, read from its box. */
export interface UmlStereotype {
  /** Its box. */
  id: string
  name: string
  /** The id of its profile's box, or `LOOSE_PROFILE_ID` for one that stands in no profile. */
  profile: string
  /** Its tags: its attributes, with their types and defaults. */
  tags: UmlAttribute[]
  /** The metaclasses it extends, each once, in the order of the connections. */
  extends: UmlExtended[]
  /**
   * The constraints a box with this stereotype must meet, in OCL (UML 10/15): the specifications of
   * the constraints that stand in its box, checked by the hints (profileHints.ts) on each box the
   * stereotype is applied to.
   */
  constraints: readonly string[]
}

/** A profile of the workspace, read from its boxes. */
export interface UmlProfile {
  /** Its box; `LOOSE_PROFILE_ID` for the stereotypes that stand in none. */
  id: string
  name: string
  /** Applied to the workspace: its stereotypes are offered on every box. */
  applied: boolean
  /** The boxes it is applied to by an «apply»: its stereotypes are offered on them and on what stands in them. */
  appliedTo: string[]
  stereotypes: UmlStereotype[]
  /** The boxes of the metaclasses it extends, or that stand in it. */
  metaclasses: { id: string; name: string }[]
}

/** The profile of the stereotypes that stand in no profile: the workspace's own, applied everywhere. */
export const LOOSE_PROFILE_ID = 'drillgram-stereotypes'
export const LOOSE_PROFILE_NAME = 'Stereotypes'

/** The profiles of a workspace, in the order of the model; the workspace's own last, when it has a stereotype. */
export function profilesOf(ws: Workspace): UmlProfile[] {
  const objects = ws.model.objects
  const byId = new Map(objects.map((o) => [o.id, o]))
  /** The profile a box stands in, however far up. */
  const profileAround = (id: string): string | undefined => {
    const seen = new Set<string>()
    for (let at = byId.get(id)?.parent; at !== undefined && !seen.has(at); at = byId.get(at)?.parent) {
      seen.add(at)
      if (byId.get(at)?.uml?.metaclass === 'Profile') return at
    }
    return undefined
  }
  const profiles = new Map<string, UmlProfile>()
  for (const o of objects) {
    if (o.uml?.metaclass !== 'Profile') continue
    const appliedTo = ws.model.connections.filter((c) => c.to === o.id && c.uml?.metaclass === 'ProfileApplication').map((c) => c.from)
    profiles.set(o.id, { id: o.id, name: o.name, applied: o.uml.applied === true, appliedTo: [...new Set(appliedTo)], stereotypes: [], metaclasses: [] })
  }
  const loose = (): UmlProfile => {
    if (!profiles.has(LOOSE_PROFILE_ID)) profiles.set(LOOSE_PROFILE_ID, { id: LOOSE_PROFILE_ID, name: LOOSE_PROFILE_NAME, applied: true, appliedTo: [], stereotypes: [], metaclasses: [] })
    return profiles.get(LOOSE_PROFILE_ID)!
  }
  const reference = (profile: UmlProfile, id: string) => {
    const box = byId.get(id)
    if (box && !profile.metaclasses.some((one) => one.id === id)) profile.metaclasses.push({ id, name: box.name })
  }
  for (const o of objects) {
    if (o.uml?.metaclass === 'Metaclass') {
      const around = profileAround(o.id)
      if (around !== undefined) reference(profiles.get(around)!, o.id)
      continue
    }
    if (o.uml?.metaclass !== 'Stereotype') continue
    const profile = profiles.get(profileAround(o.id) ?? '') ?? loose()
    const extended: UmlExtended[] = []
    for (const c of ws.model.connections) {
      const target = byId.get(c.to)
      if (c.from !== o.id || c.uml?.metaclass !== 'Extension' || target?.uml?.metaclass !== 'Metaclass') continue
      const metaclass = target.name.trim()
      if (extended.some((one) => one.metaclass === metaclass)) continue
      extended.push({ metaclass, reference: target.id })
      reference(profile, target.id)
    }
    const constraints = objects.flatMap((c) => (c.parent === o.id && c.uml?.metaclass === 'Constraint' && c.uml.specification !== undefined ? [c.uml.specification] : []))
    profile.stereotypes.push({ id: o.id, name: o.name.trim(), profile: profile.id, tags: o.uml.attributes ?? [], extends: extended, constraints })
  }
  // The workspace's own profile comes last, as it is written last.
  const own = profiles.get(LOOSE_PROFILE_ID)
  profiles.delete(LOOSE_PROFILE_ID)
  return [...profiles.values(), ...(own ? [own] : [])]
}

/** Whether a stereotype extends a metaclass, or one the metaclass is a kind of. */
export function extendsMetaclass(stereotype: UmlStereotype, metaclass: string): boolean {
  return stereotype.extends.some((one) => specializes(metaclass, one.metaclass))
}

/** The boxes a box stands in, nearest first, and the box itself first of all. */
function selfAndAround(ws: Workspace, id: string | undefined): string[] {
  const byId = new Map(ws.model.objects.map((o) => [o.id, o]))
  const found: string[] = []
  for (let at = id; at !== undefined && !found.includes(at); at = byId.get(at)?.parent) found.push(at)
  return found
}

/** Whether a profile is applied where a box is: to the workspace, or to the box or one it stands in. */
export function profileAppliedAt(ws: Workspace, profile: UmlProfile, where: string | { inside?: string }): boolean {
  if (profile.applied) return true
  const around = selfAndAround(ws, typeof where === 'string' ? where : where.inside)
  return profile.appliedTo.some((id) => around.includes(id))
}

/**
 * The stereotypes offered on a box (by its id), or on a new box inside another (`{ inside }`, the
 * box the view is in; `{}` on the Overview): those of the profiles applied there, whatever
 * metaclass they extend. The form offers those that extend the box's metaclass.
 */
export function stereotypesAvailable(ws: Workspace, where: string | { inside?: string }): UmlStereotype[] {
  return profilesOf(ws).flatMap((profile) => (profileAppliedAt(ws, profile, where) ? profile.stereotypes : []))
}

/**
 * The stereotype a stereotype's name on a box means: of those of that name, one that extends the
 * box's metaclass and is applied there first, then one that extends it, then one applied there,
 * then any. None for a name no profile defines (a free stereotype, UML 1/15).
 */
export function stereotypeFor(ws: Workspace, objectId: string, name: string, profiles: readonly UmlProfile[] = profilesOf(ws)): UmlStereotype | undefined {
  const wanted = name.trim()
  const metaclass = ws.model.objects.find((o) => o.id === objectId)?.uml?.metaclass ?? 'Class'
  const named = profiles.flatMap((profile) => profile.stereotypes.filter((s) => s.name === wanted).map((stereotype) => ({ stereotype, applied: profileAppliedAt(ws, profile, objectId) })))
  const score = ({ stereotype, applied }: (typeof named)[number]) => (extendsMetaclass(stereotype, metaclass) ? 2 : 0) + (applied ? 1 : 0)
  return [...named].sort((a, b) => score(b) - score(a))[0]?.stereotype
}

/** What is wrong with a tagged value for the type of its tag, in words; nothing when it fits or its type is none of UML's primitive ones. */
export function tagValueProblem(tag: UmlAttribute, value: string): string | undefined {
  const fits: Record<string, RegExp> = {
    Integer: /^[+-]?\d+$/,
    Boolean: /^(true|false)$/,
    Real: /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/,
    UnlimitedNatural: /^(\d+|\*)$/,
  }
  const pattern = tag.type === undefined ? undefined : ownOf(fits, tag.type)
  return pattern && !pattern.test(value.trim()) ? `${value} is no ${tag.type}` : undefined
}

/**
 * The profiles a diagram writes (XMI): those whose profile, stereotypes or metaclasses are among
 * `shown` (the boxes on the view, and the box it is inside), and those of the stereotypes these
 * boxes have. Their ids as the diagram has them (`idOf`).
 */
export function profilesShown(ws: Workspace, shown: readonly string[], idOf: (id: string) => string = (id) => id): UmlProfile[] {
  const profiles = profilesOf(ws)
  const on = new Set(shown)
  const used = new Set(profiles.filter((p) => on.has(p.id) || p.stereotypes.some((s) => on.has(s.id)) || p.metaclasses.some((m) => on.has(m.id))).map((p) => p.id))
  for (const id of shown) {
    for (const name of ws.model.objects.find((o) => o.id === id)?.uml?.stereotypes ?? []) {
      const stereotype = stereotypeFor(ws, id, name, profiles)
      if (stereotype) used.add(stereotype.profile)
    }
  }
  const mapped = (id: string) => (id === LOOSE_PROFILE_ID ? id : idOf(id))
  return profiles
    .filter((p) => used.has(p.id))
    .map((p) => ({
      ...p,
      id: mapped(p.id),
      appliedTo: p.appliedTo.map(idOf),
      stereotypes: p.stereotypes.map((s) => ({ ...s, id: idOf(s.id), profile: mapped(s.profile), extends: s.extends.map((e) => ({ ...e, reference: idOf(e.reference) })) })),
      metaclasses: p.metaclasses.map((m) => ({ ...m, id: idOf(m.id) })),
    }))
}
