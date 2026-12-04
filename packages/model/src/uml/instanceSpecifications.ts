import type { Model, ModelObject } from '../diagram/workspace'
import { isClassifier } from './model'
import type { UmlAttribute } from './model'
import { isInstance, slotValue } from './instance'
import type { SlotValue } from './instance'

// The objects of a workspace as OCL's instance invariants see them (UML 10/15: `self.age >= 0`
// is checked against each object of a class): each object with its class and the values of its
// slots, read as the types of the attributes they fill, and its links. Worked out from the model
// alone, by names, as the model keeps them: nothing here is drawn or parsed from what a card says.

/** A slot of an object, with what its class says of the attribute it fills. */
export interface InstanceSlot {
  /** The attribute's name, as the slot names it. */
  feature: string
  /** The attribute's type, when the object's class (or a class it specializes) has that attribute. */
  type?: string
  /** The attribute's multiplicity, as written, when it has one. */
  multiplicity?: string
  /** The value as written; absent when the slot has none. */
  text?: string
  /** The value read as the attribute's type (`slotValue`); absent when there is none or it is no literal of that type. */
  value?: SlotValue
}

/** A link of an object to another, typed by an association. */
export interface InstanceLink {
  /** The connection's id. */
  id: string
  /** The association's name, as the link gives it. */
  association?: string
  /** The connection that is that association, between the classes of the two objects or any two boxes, when there is one. */
  associationId?: string
  /** The object at the other end. */
  to: string
  /** The role at the other end: what this object calls the other one (`self.orders`). */
  role?: string
}

/** An object as OCL reads it. */
export interface InstanceSpecificationOf {
  /** The box's id. */
  id: string
  name: string
  /** The name of its class, as written. */
  classifier?: string
  /** The box of that class (a classifier of that name), when there is one. */
  classifierId?: string
  slots: InstanceSlot[]
  links: InstanceLink[]
}

/**
 * The attributes of a classifier, its own first, then those of each classifier it specializes
 * (its generalizations), nearest first, each class once (a cycle of generalizations is a hint,
 * not a loop). Empty for what is no box.
 */
export function classifierAttributes(model: Pick<Model, 'objects' | 'connections'>, classifierId: string): UmlAttribute[] {
  return generalizationChain(model, classifierId).flatMap((box) => box.uml?.attributes ?? [])
}

/**
 * The operations a message to a lifeline may call, by name (J107): an object's (an instance
 * specification's) are those of its class, a box of a classifier name; any other box's are its
 * own. Each with those of the classifiers it specializes, nearest first, each name once. The
 * editor's message form offers these, and an agent's message is held to them.
 */
export function callableOperations(model: Pick<Model, 'objects' | 'connections'>, boxId: string): string[] {
  const box = model.objects.find((o) => o.id === boxId)
  if (!box?.uml) return []
  const name = box.uml.classifier
  const holder = !isInstance(box.uml.metaclass) ? box : name === undefined ? undefined : model.objects.find((o) => o.name === name && isClassifier(o.uml?.metaclass))
  if (!holder) return []
  return [...new Set(generalizationChain(model, holder.id).flatMap((one) => (one.uml?.operations ?? []).map((operation) => operation.name)))]
}

/**
 * A box and the boxes it specializes by Generalization, however far up, nearest first, each once (a
 * cycle of generalizations is a hint, not a loop): where its attributes, its operations and OCL's
 * kinds of an object are looked up.
 */
export function generalizationChain(model: Pick<Model, 'objects' | 'connections'>, id: string): ModelObject[] {
  const seen = new Set<string>()
  const chain: ModelObject[] = []
  let level = [id]
  while (level.length > 0) {
    const next: string[] = []
    for (const at of level) {
      if (seen.has(at)) continue
      seen.add(at)
      const box = model.objects.find((o) => o.id === at)
      if (box) chain.push(box)
      next.push(...model.connections.filter((c) => c.from === at && c.uml?.metaclass === 'Generalization').map((c) => c.to))
    }
    level = next
  }
  return chain
}

/** The objects of a model, in its order, each with its class, its slots read as their attributes' types, and its links. */
export function instanceSpecifications(model: Pick<Model, 'objects' | 'connections'>): InstanceSpecificationOf[] {
  const boxes = new Map(model.objects.map((o) => [o.id, o]))
  return model.objects.flatMap((box): InstanceSpecificationOf[] => {
    const uml = box.uml
    if (!uml || !isInstance(uml.metaclass)) return []
    const name = uml.classifier
    const classifier = name === undefined ? undefined : model.objects.find((o) => o.name === name && isClassifier(o.uml?.metaclass))
    const attributes = classifier ? classifierAttributes(model, classifier.id) : []
    const slots = (uml.slots ?? []).map((slot): InstanceSlot => {
      const attribute = attributes.find((a) => a.name === slot.feature)
      const value = slotValue(slot.value, attribute?.type)
      return {
        feature: slot.feature,
        ...(attribute?.type !== undefined && { type: attribute.type }),
        ...(attribute?.multiplicity !== undefined && { multiplicity: attribute.multiplicity }),
        ...(slot.value !== undefined && { text: slot.value }),
        ...(value !== undefined && { value }),
      }
    })
    const links = model.connections.flatMap((c): InstanceLink[] => {
      if (c.uml?.metaclass !== 'Link' || (c.from !== box.id && c.to !== box.id)) return []
      const outward = c.from === box.id
      const to = outward ? c.to : c.from
      const role = (outward ? c.uml.target : c.uml.source)?.role
      const association = c.uml.association
      const classes = [boxes.get(c.from)?.uml?.classifier, boxes.get(c.to)?.uml?.classifier]
      const candidates = association === undefined ? [] : model.connections.filter((a) => a.uml?.metaclass === 'Association' && a.label === association)
      const typed =
        candidates.find((a) => {
          const ends = [boxes.get(a.from)?.name, boxes.get(a.to)?.name]
          return (ends[0] === classes[0] && ends[1] === classes[1]) || (ends[0] === classes[1] && ends[1] === classes[0])
        }) ?? candidates[0]
      return [{ id: c.id, ...(association !== undefined && { association }), ...(typed && { associationId: typed.id }), to, ...(role !== undefined && { role }) }]
    })
    return [{ id: box.id, name: box.name, ...(name !== undefined && { classifier: name }), ...(classifier && { classifierId: classifier.id }), slots, links }]
  })
}
