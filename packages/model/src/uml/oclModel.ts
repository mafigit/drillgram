import type { Model, ModelObject } from '../diagram/workspace'
import { isClassifier } from './model'
import type { UmlAttribute, UmlEnd, UmlOperation } from './model'
import { generalizationChain, instanceSpecifications } from './instanceSpecifications'
import type { InstanceSpecificationOf } from './instanceSpecifications'
import { isUmlMetaclassName, specializes } from './profile'
import type { UmlStereotype } from './profile'
import { parseMultiplicity } from './multiplicity'
import { OclCollection, OclEnumLiteral, OclInvalid, OclTuple, evaluateOcl } from './oclEvaluate'
import type { OclObject, OclValue, OclWorld } from './oclEvaluate'
import type { OclDefinition } from './oclLayers'
import { ownOf } from '../own'

// What OCL's `self` and `allInstances` are in a workspace (UML 10/15), read from the model alone,
// never from what a card says:
//
// - The objects of the object diagrams (M1, `instanceWorld`): each object of a class, as
//   `instanceSpecifications` gives it (uml/instanceSpecifications.ts). Its properties are its slots,
//   read as their attributes' types; an attribute of its class with no slot has no value (null); a
//   link is the role at its other end (`self.orders`; the link's, else its association's), many or
//   one as the association's end says; an end of its class's associations it has no link at is
//   null, or an empty set where it reaches many (#44).
// - The boxes of the model (M2, `elementWorld`): each box with UML data, as an instance of its
//   metaclass, its properties by UML 2.5.1's names (`name`, `isAbstract`, `ownedAttribute`,
//   `ownedOperation`, `general`, `provided`, `required`, …). A model rule reads them
//   ("every Component provides an Interface": `context Component inv: self.provided->notEmpty()`).
// - The instance of a stereotype on a box (`stereotypeInstance`): its tags, typed, and the box as
//   `base_<Metaclass>` (UML 2.5.1, 12.3.3); what it has not, the box's own properties.

const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1)

const INTEGER = /^[+-]?\d+$/
const REAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/

/** A literal as written read as its type; one of no type by its form: `42`, `4.5`, `true`, `'Ann'`, `"Ann"`. */
export function literalValue(text: string, type: string | undefined, enumerations: ReadonlyMap<string, readonly string[]> = new Map()): OclValue {
  const said = text.trim()
  if (said === 'null') return null
  const literals = type === undefined ? undefined : enumerations.get(type)
  if (literals) {
    const literal = said.startsWith(`${type}::`) ? said.slice(type!.length + 2) : said
    return literals.includes(literal) ? new OclEnumLiteral(type!, literal) : new OclInvalid(`${said} is no literal of ${type}`)
  }
  const quoted = /^(['"])(.*)\1$/s.exec(said)
  switch (type) {
    case 'Integer':
      return INTEGER.test(said) ? Number(said) : new OclInvalid(`${said} is no Integer`)
    case 'Real':
      return REAL.test(said) ? Number(said) : new OclInvalid(`${said} is no Real`)
    case 'UnlimitedNatural':
      return said === '*' ? Infinity : /^\d+$/.test(said) ? Number(said) : new OclInvalid(`${said} is no UnlimitedNatural`)
    case 'Boolean':
      return said === 'true' ? true : said === 'false' ? false : new OclInvalid(`${said} is no Boolean`)
    case 'String':
      return quoted ? quoted[2]! : said
    case undefined:
      if (INTEGER.test(said) || REAL.test(said)) return Number(said)
      if (said === 'true' || said === 'false') return said === 'true'
      return quoted ? quoted[2]! : said
    default:
      return quoted ? quoted[2]! : said
  }
}

/** The enumerations of a model by name, with their literals. */
function enumerationsOf(model: Pick<Model, 'objects'>): Map<string, readonly string[]> {
  return new Map(model.objects.filter((o) => o.uml?.metaclass === 'Enumeration').map((o) => [o.name, o.uml?.literals ?? []]))
}

/** The names of a classifier and of those it specializes, by Generalization, however far up. */
export function generalNames(model: Pick<Model, 'objects' | 'connections'>, id: string | undefined): Set<string> {
  return new Set(id === undefined ? [] : generalizationChain(model, id).map((box) => box.name))
}

/**
 * The objects of the object diagrams, and the world they are in: the classes, their instances, the
 * enumerations' literals; and each object's attributes by name, its class's and those it
 * specializes, and its slots (what a call's postconditions can determine of it, #43).
 */
export function instanceWorld(model: Pick<Model, 'objects' | 'connections'>): {
  objects: Map<string, OclObject>
  world: OclWorld
  attributes: Map<string, ReadonlySet<string>>
  ends: Map<string, ReadonlyMap<string, InstanceEnd>>
} {
  const specifications = instanceSpecifications(model)
  const enumerations = enumerationsOf(model)
  const byId = new Map<string, OclObject>()
  const attributeNames = new Map<string, ReadonlySet<string>>()
  const kinds = new Map(specifications.map((spec) => [spec.id, generalNames(model, spec.classifierId)]))
  const classifierNames = new Set(model.objects.filter((o) => isClassifier(o.uml?.metaclass)).map((o) => o.name))
  const boxName = (id: string) => model.objects.find((o) => o.id === id)?.name

  // The ends of the associations of each object's class and those it specializes (#44): what it
  // calls the objects it is linked to, many or one, and what they call it.
  const endsOf = new Map<string, ReadonlyMap<string, InstanceEnd>>()
  const associations = model.connections.filter((c) => c.uml?.metaclass === 'Association')
  for (const spec of specifications) {
    const names = kinds.get(spec.id) ?? new Set<string>()
    const ends = new Map<string, InstanceEnd>()
    for (const association of associations) {
      const [from, to] = [boxName(association.from), boxName(association.to)]
      if (from === undefined || to === undefined) continue
      const end = (far: UmlEnd | undefined, farClass: string, near: UmlEnd | undefined, nearClass: string) => {
        const role = far?.role ?? lowerFirst(farClass)
        const bounds = parseMultiplicity(far?.multiplicity ?? '1')
        if (!ends.has(role)) ends.set(role, { association: association.id, many: bounds === undefined || bounds.upper === '*' || bounds.upper > 1, opposite: near?.role ?? lowerFirst(nearClass) })
      }
      if (names.has(from)) end(association.uml?.target, to, association.uml?.source, from)
      if (names.has(to)) end(association.uml?.source, from, association.uml?.target, to)
    }
    endsOf.set(spec.id, ends)
  }

  /** The association of a link and whether the other object's class is at its target end. */
  const typedBy = (link: InstanceSpecificationOf['links'][number]) => {
    const association = model.connections.find((c) => c.id === link.associationId)
    const other = specifications.find((one) => one.id === link.to)
    return { association, atTarget: association !== undefined && boxName(association.to) === other?.classifier }
  }
  /** What an object calls the one a link takes it to: the link's role, else its association's end there, else the other's class, its first letter small. */
  const linkName = (link: InstanceSpecificationOf['links'][number]) => {
    if (link.role !== undefined) return link.role
    const { association, atTarget } = typedBy(link)
    return (atTarget ? association?.uml?.target : association?.uml?.source)?.role ?? lowerFirst(specifications.find((one) => one.id === link.to)?.classifier ?? '')
  }

  /**
   * Whether a role is many: the multiplicity of the association's end at the other object's class
   * (its target end when that class is the association's target, else its source end); without an
   * association, whether there is more than one link.
   */
  const many = (links: readonly InstanceSpecificationOf['links'][number][]): boolean => {
    const { association, atTarget } = typedBy(links[0]!)
    if (!association) return links.length > 1
    const bounds = parseMultiplicity((atTarget ? association.uml?.target : association.uml?.source)?.multiplicity ?? '1')
    return bounds === undefined || bounds.upper === '*' || bounds.upper > 1
  }

  const objectOf = (spec: InstanceSpecificationOf): OclObject => {
    const attributes = new Map<string, UmlAttribute>()
    if (spec.classifierId !== undefined) {
      for (const name of kinds.get(spec.id) ?? []) {
        for (const box of model.objects.filter((o) => o.name === name && isClassifier(o.uml?.metaclass))) {
          for (const attribute of box.uml?.attributes ?? []) if (!attributes.has(attribute.name)) attributes.set(attribute.name, attribute)
        }
      }
    }
    attributeNames.set(spec.id, new Set([...attributes.keys(), ...spec.slots.map((slot) => slot.feature)]))
    return {
      type: spec.classifier ?? 'OclAny',
      id: spec.id,
      property(name) {
        const slot = spec.slots.find((one) => one.feature === name)
        if (slot) return slot.text === undefined ? null : literalValue(slot.text, slot.type ?? attributes.get(name)?.type, enumerations)
        if (attributes.has(name)) return null
        // A link: by the role at its other end, else by the other object's class, its first letter small.
        const links = spec.links.filter((link) => linkName(link) === name)
        if (links.length === 0) {
          // An end of its class's associations with no link (#44): no object, or none of many.
          const end = endsOf.get(spec.id)?.get(name)
          return end === undefined ? undefined : end.many ? new OclCollection('Set', []) : null
        }
        const others = links.flatMap((link) => (byId.has(link.to) ? [byId.get(link.to)!] : []))
        return many(links) ? new OclCollection('Set', others) : (others[0] ?? null)
      },
      isKindOf: (type) => type === 'OclAny' || (kinds.get(spec.id)?.has(type) ?? false),
    }
  }
  for (const spec of specifications) byId.set(spec.id, objectOf(spec))
  const world: OclWorld = {
    allInstances: (type) => {
      if (enumerations.has(type)) return enumerations.get(type)!.map((literal) => new OclEnumLiteral(type, literal))
      if (!classifierNames.has(type)) return undefined
      return [...byId.values()].filter((object) => object.isKindOf(type))
    },
    isType: (name) => classifierNames.has(name) || enumerations.has(name),
  }
  return { objects: byId, world, attributes: attributeNames, ends: endsOf }
}

/** An end of an association an object's class has (#44): what the object calls the other ones. */
export interface InstanceEnd {
  /** The association's connection. */
  association: string
  /** Whether it reaches many (a set) or one. */
  many: boolean
  /** What the objects at that end call this one: the role at the near end, else the class's name, its first letter small. */
  opposite: string
}

/** The metaclass a box is an instance of in the model: its own; a metaclass box stands for the metaclass it names. */
const metaclassOf = (box: ModelObject) => box.uml?.metaclass

/** The boxes of the model as instances of their metaclasses, and the world they are in. */
export function elementWorld(model: Pick<Model, 'objects' | 'connections'>): { elements: Map<string, OclObject>; world: OclWorld } {
  const boxes = model.objects.filter((o) => o.uml !== undefined)
  const elements = new Map<string, OclObject>()
  const named = (names: readonly string[] | undefined, metaclass?: string) =>
    (names ?? []).map((name) => {
      const box = boxes.find((o) => o.name === name && (metaclass === undefined || o.uml?.metaclass === metaclass))
      return box ? elements.get(box.id)! : name
    })
  const kindOf = (box: ModelObject, type: string) => {
    const metaclass = metaclassOf(box)
    return type === 'OclAny' || type === 'Element' || (metaclass !== undefined && (metaclass === type || specializes(metaclass, type)))
  }
  const feature = (type: string, parts: Record<string, OclValue>): OclObject => ({
    type,
    id: `${type}:${String(parts.name)}`,
    property: (name) => (Object.hasOwn(parts, name) ? parts[name]! : undefined),
    isKindOf: (other) => other === type || other === 'OclAny' || other === 'Element' || specializes(type, other),
  })
  const bounds = (multiplicity: string | undefined) => {
    const read = multiplicity === undefined ? undefined : parseMultiplicity(multiplicity)
    return { lower: read?.lower ?? 1, upper: read === undefined ? 1 : read.upper === '*' ? Infinity : read.upper }
  }
  const attribute = (a: UmlAttribute) =>
    feature('Property', {
      name: a.name,
      type: a.type ?? null,
      visibility: a.visibility ?? null,
      multiplicity: a.multiplicity ?? null,
      ...bounds(a.multiplicity),
      defaultValue: a.defaultValue ?? null,
      isStatic: a.isStatic === true,
      isReadOnly: a.isReadOnly === true,
      isDerived: a.isDerived === true,
    })
  const operation = (o: UmlOperation) =>
    feature('Operation', {
      name: o.name,
      type: o.returnType ?? null,
      visibility: o.visibility ?? null,
      isStatic: o.isStatic === true,
      isAbstract: o.isAbstract === true,
      isQuery: o.isQuery === true,
      ownedParameter: new OclCollection('Sequence', (o.parameters ?? []).map((p) => feature('Parameter', { name: p.name, type: p.type ?? null, direction: p.direction ?? 'in', multiplicity: p.multiplicity ?? null }))),
    })
  /** The boxes at the other end of this box's connections of these metaclasses. */
  const targets = (box: ModelObject, metaclasses: readonly string[], kind?: string) =>
    model.connections
      .filter((c) => c.from === box.id && metaclasses.includes(c.uml?.metaclass ?? ''))
      .flatMap((c) => {
        const target = boxes.find((o) => o.id === c.to)
        return target && (kind === undefined || target.uml?.metaclass === kind) ? [elements.get(target.id)!] : []
      })
  const unique = (values: OclValue[]) => values.filter((value, at) => values.indexOf(value) === at)

  for (const box of boxes) {
    const uml = box.uml!
    const children = () => model.objects.filter((o) => o.parent === box.id)
    const properties: Record<string, () => OclValue> = {
      name: () => box.name,
      visibility: () => uml.visibility ?? null,
      isAbstract: () => uml.isAbstract === true,
      ownedAttribute: () => new OclCollection('Sequence', (uml.attributes ?? []).map(attribute)),
      attribute: () => new OclCollection('Sequence', (uml.attributes ?? []).map(attribute)),
      ownedOperation: () => new OclCollection('Sequence', (uml.operations ?? []).map(operation)),
      ownedLiteral: () => new OclCollection('OrderedSet', (uml.literals ?? []).map((literal) => feature('EnumerationLiteral', { name: literal }))),
      general: () => new OclCollection('Set', targets(box, ['Generalization'])),
      provided: () => new OclCollection('Set', unique([...named(uml.provided), ...targets(box, ['Realization'], 'Interface')])),
      required: () => new OclCollection('Set', unique([...named(uml.required), ...targets(box, ['Dependency'], 'Interface')])),
      interfaceRealization: () => new OclCollection('Set', targets(box, ['Realization'], 'Interface').map((contract) => new OclTuple({ contract }))),
      clientDependency: () => new OclCollection('Set', targets(box, ['Dependency', 'Realization', 'Manifestation', 'Deployment', 'Include', 'Extend'])),
      ownedRule: () => new OclCollection('Set', children().filter((o) => o.uml?.metaclass === 'Constraint').map((o) => elements.get(o.id)!)),
      ownedPort: () => new OclCollection('Set', children().filter((o) => o.uml?.metaclass === 'Port').map((o) => elements.get(o.id)!)),
      ownedElement: () => new OclCollection('Set', children().flatMap((o) => (elements.has(o.id) ? [elements.get(o.id)!] : []))),
      owner: () => (box.parent !== undefined && elements.has(box.parent) ? elements.get(box.parent)! : null),
      stereotype: () => new OclCollection('Set', uml.stereotypes ?? []),
      // A port's or a part's type, an object's class, a pseudostate's kind, a constraint's OCL.
      type: () => (uml.type === undefined ? null : (named([uml.type])[0] ?? null)),
      multiplicity: () => uml.multiplicity ?? null,
      classifier: () => (uml.classifier === undefined ? null : (named([uml.classifier])[0] ?? null)),
      slot: () => new OclCollection('Sequence', (uml.slots ?? []).map((s) => feature('Slot', { name: s.feature, definingFeature: s.feature, value: s.value ?? null }))),
      kind: () => uml.kind ?? null,
      specification: () => uml.specification ?? null,
    }
    elements.set(box.id, {
      type: uml.metaclass,
      id: box.id,
      property: (name) => (Object.hasOwn(properties, name) ? properties[name]!() : undefined),
      isKindOf: (type) => kindOf(box, type),
    })
  }
  // The connections with UML data (#42): a constraint on one reads it as an instance of its
  // metaclass, by UML's names: an association's `memberEnd` and `endType`, a relationship's
  // `source` and `target`, a generalization's `general` and `specific`, any other's `client` and
  // `supplier`.
  const endOf = (box: string): OclValue => elements.get(box) ?? model.objects.find((o) => o.id === box)?.name ?? null
  const end = (at: string, said: UmlEnd | undefined) =>
    feature('Property', {
      name: said?.role ?? null,
      type: endOf(at),
      multiplicity: said?.multiplicity ?? null,
      ...bounds(said?.multiplicity),
      aggregation: said?.aggregation ?? 'none',
      isNavigable: said?.navigable === true,
    })
  for (const connection of model.connections) {
    const uml = connection.uml
    if (!uml) continue
    const [from, to] = [endOf(connection.from), endOf(connection.to)]
    const generalization = uml.metaclass === 'Generalization'
    const properties: Record<string, () => OclValue> = {
      name: () => connection.label ?? null,
      memberEnd: () => new OclCollection('OrderedSet', [end(connection.from, uml.source), end(connection.to, uml.target)]),
      endType: () => new OclCollection('Sequence', [from, to]),
      relatedElement: () => new OclCollection('Set', unique([from, to])),
      source: () => new OclCollection('Set', [from]),
      target: () => new OclCollection('Set', [to]),
      ...(generalization
        ? { general: () => to, specific: () => from }
        : { client: () => new OclCollection('Set', [from]), supplier: () => new OclCollection('Set', [to]) }),
    }
    elements.set(connection.id, {
      type: uml.metaclass,
      id: connection.id,
      property: (name) => (Object.hasOwn(properties, name) ? properties[name]!() : undefined),
      isKindOf: (type) => type === 'OclAny' || type === 'Element' || type === 'Relationship' || type === uml.metaclass,
    })
  }
  const world: OclWorld = {
    allInstances: (type) => (isMetaclass(type) ? boxes.filter((box) => kindOf(box, type)).map((box) => elements.get(box.id)!) : undefined),
    isType: isMetaclass,
  }
  return { elements, world }
}

/** Whether a name is a metaclass of UML 2.5.1 (or one of ours a box can have). */
export function isMetaclass(name: string): boolean {
  return isUmlMetaclassName(name)
}

/** A stereotype's definitions (#44) and the world they are worked out in: features of its instance. */
export interface StereotypeDefinitions {
  definitions: readonly OclDefinition[]
  world: OclWorld
}

/** How deep a stereotype's operation may call itself: beyond that it cannot be worked out. */
const DEPTH = 64
let depth = 0

/**
 * The instance of a stereotype on a box: its tags as their types say, `base_<Metaclass>` the box,
 * what its definitions define (#44: worked out on this instance, once each), then the box's own
 * properties.
 */
export function stereotypeInstance(element: OclObject, box: ModelObject, stereotype: UmlStereotype, defined?: StereotypeDefinitions): OclObject {
  const values = ownOf(box.uml?.taggedValues, stereotype.name) ?? {}
  const worked = new Map<string, OclValue>()
  const working = new Set<string>()
  const definition = (name: string, operation: boolean) => defined?.definitions.find((one) => one.name === name && (one.parameters !== undefined) === operation)
  const instance: OclObject = {
    type: stereotype.name,
    id: `${box.id}.${stereotype.name}`,
    property(name) {
      const tag = stereotype.tags.find((one) => one.name === name)
      if (tag) {
        const said = ownOf(values, name) ?? tag.defaultValue
        return said === undefined ? null : literalValue(said, tag.type)
      }
      if (name.startsWith('base_') && (stereotype.extends.some((one) => `base_${one.metaclass}` === name) || name === `base_${box.uml?.metaclass}`)) return element
      const own = definition(name, false)
      if (!own) return element.property(name)
      if (worked.has(name)) return worked.get(name)!
      if (working.has(name)) return new OclInvalid(`the definition of ${name} reads itself`)
      working.add(name)
      const value = evaluateOcl(own.expression, { self: instance, world: defined!.world })
      working.delete(name)
      worked.set(name, value)
      return value
    },
    isKindOf: (type) => type === stereotype.name || element.isKindOf(type),
    operation(name, args) {
      const own = definition(name, true)
      if (!own) return element.operation?.(name, args)
      const parameters = own.parameters!
      if (args.length !== parameters.length) return new OclInvalid(`${name} takes ${parameters.length} argument${parameters.length === 1 ? '' : 's'}, not ${args.length}`)
      if (depth >= DEPTH) return new OclInvalid(`the definition of ${name} calls itself more than ${DEPTH} deep`)
      depth++
      try {
        return evaluateOcl(own.expression, { self: instance, world: defined!.world, variables: Object.fromEntries(parameters.map((parameter, at) => [parameter.name, args[at]!])) })
      } finally {
        depth--
      }
    },
  }
  return instance
}
