import type { Model, ModelObject } from '../diagram/workspace'
import { isClassifier } from './model'
import type { OclContext } from './ocl'
import type { OclObject } from './oclEvaluate'
import type { OclDefinition } from './oclLayers'
import { generalNames } from './oclModel'
import { metaclassName } from './hintParts'
import type { ConstraintContext } from './oclCheck'

// The definitions of a workspace's constraints (#43; OCL 2.4, 7.4.4: "def" defines an attribute or
// an operation of its context, usable in the other expressions of that context). A definition of a
// class is defined for the objects of that class and of those that specialize it, whichever
// constraint it stands in; one of a metaclass for the boxes of that metaclass or a kind of it; one
// of any other box for that box. Each world gets its own (oclLayers.ts): the objects those of the
// classes, the boxes of the model the others. One of a stereotype (#44) is a feature of the
// stereotype's instance (oclModel.ts `stereotypeInstance`), read by the stereotype's constraints on
// each box it is applied to, with that instance as self.
//
// A definition may not take the name of an attribute, an association end or an operation of its
// classifier (7.4.4; of a stereotype, a tag), nor one its context defines already: such a one is not read (the feature,
// or the first definition, is), and says so on its note (`ocl.definition`).

/** A declaration of a constraint whose context was found. */
export interface DeclaredContext {
  constraint: ModelObject
  context: ConstraintContext
  declared: OclContext
}

export interface Definitions {
  /** For the objects of the object diagrams. */
  instances: OclDefinition[]
  /** For the boxes and connections of the model. */
  elements: OclDefinition[]
  /** For the instance of each stereotype, by the stereotype's box (#44). */
  stereotypes: Map<string, OclDefinition[]>
  /** Of each constraint, by its id: what of its definitions is not read, and why. */
  conflicts: Map<string, string[]>
}

const SHADOWS = 'a definition may not take the name of an attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)'

const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1)

/** A context as the hints name it: `Class 'Account'`, `Metaclass 'Component'`; a metaclass of UML by its name. */
function contextName(model: Model, context: ConstraintContext): string {
  const box = context.id === undefined ? undefined : model.objects.find((o) => o.id === context.id)
  const connection = box ? undefined : model.connections.find((c) => c.id === context.id)
  if (connection) return `${connection.uml ? metaclassName(connection.uml.metaclass) : 'Relationship'} '${connection.label ?? connection.id}'`
  if (!box) return context.name
  return `${box.uml?.metaclass === undefined ? 'Box' : metaclassName(box.uml.metaclass)} '${box.name}'`
}

/** The names of a classifier's features: its attributes and operations and those of the classes it specializes, and the ends its associations reach. */
function featureNames(model: Model, id: string): Set<string> {
  const generals = generalNames(model, id)
  const classes = model.objects.filter((o) => generals.has(o.name) && isClassifier(o.uml?.metaclass))
  const ids = new Set(classes.map((o) => o.id))
  const names = new Set<string>()
  for (const box of classes) {
    for (const attribute of box.uml?.attributes ?? []) names.add(attribute.name)
    for (const operation of box.uml?.operations ?? []) names.add(operation.name)
  }
  for (const association of model.connections.filter((c) => c.uml?.metaclass === 'Association')) {
    const nameOf = (at: string) => lowerFirst(model.objects.find((o) => o.id === at)?.name ?? '')
    if (ids.has(association.from)) names.add(association.uml?.target?.role ?? nameOf(association.to))
    if (ids.has(association.to)) names.add(association.uml?.source?.role ?? nameOf(association.from))
  }
  return names
}

/**
 * Every definition of the workspace's constraints, for the world it is read in, and what of them is
 * not read. `elements`: the boxes of the model, which tell whether a metaclass or a box has a
 * property of that name.
 */
export function definitionsOf(model: Model, declarations: readonly DeclaredContext[], elements: () => ReadonlyMap<string, OclObject>): Definitions {
  const found: Definitions = { instances: [], elements: [], stereotypes: new Map(), conflicts: new Map() }
  const first = new Map<string, ModelObject>()
  for (const { constraint, context, declared } of declarations) {
    for (const clause of declared.clauses) {
      if (clause.kind !== 'def' || clause.name === undefined) continue
      const name = clause.name
      const conflict = (reason: string) => found.conflicts.set(constraint.id, [...(found.conflicts.get(constraint.id) ?? []), `defines ${name}, ${reason}`])
      const where = `${context.level} ${context.id ?? context.name}`
      const of: OclDefinition['of'] =
        context.level === 'instances' || context.level === 'model' ? (object) => object.isKindOf(context.name) : context.level === 'stereotype' ? () => true : (object) => object.id === context.id
      // A feature of that name: of a stereotype, a tag.
      const shadows =
        context.level === 'instances'
          ? context.id !== undefined && featureNames(model, context.id).has(name)
          : context.level === 'stereotype'
            ? (model.objects.find((o) => o.id === context.id)?.uml?.attributes ?? []).some((tag) => tag.name === name)
            : [...elements().values()].some((element) => of(element) && element.property(name) !== undefined)
      if (shadows) {
        conflict(`which ${contextName(model, context)} has: ${SHADOWS}`)
        continue
      }
      const key = `${where} ${name}`
      const earlier = first.get(key)
      if (earlier) {
        conflict(`which Constraint '${earlier.name}' defines already: the first definition is what is read`)
        continue
      }
      first.set(key, constraint)
      const definition: OclDefinition = { name, ...(clause.parameters !== undefined && { parameters: clause.parameters }), expression: clause.expression, of }
      if (context.level === 'stereotype') found.stereotypes.set(context.id!, [...(found.stereotypes.get(context.id!) ?? []), definition])
      else (context.level === 'instances' ? found.instances : found.elements).push(definition)
    }
  }
  return found
}
