import type { OclExpression, OclVariable } from './ocl'
import { OclCollection, OclInvalid, OclTuple, evaluateOcl, isOclObject } from './oclEvaluate'
import type { OclObject, OclValue, OclWorld } from './oclEvaluate'

// What OCL reads of a world of objects besides what the model gives it (#43): a world (the objects
// of the object diagrams, or the boxes of the model, oclModel.ts) with two layers over it.
//
// - The definitions (`def:`, OCL 2.4, 7.4.4): an attribute or an operation a constraint defines for
//   its context, read by every other expression of that context. An object has what its context
//   defines for it besides its own properties; its own wins over a definition of the same name
//   (which is a hint, oclDefinitions.ts). A definition is worked out on the object as it is in this
//   world, once for each object.
// - A state the calls of a sequence diagram left (oclCalls.ts): of an object, what the calls so far
//   determined of its properties, and why any other of them is not known. An object no call
//   reached is as the object diagram has it.
//
// Every object reached from another, by a link, `allInstances` or a definition, is the one of this
// world, so what a navigation reads is the same state and the same definitions.

/** An attribute (no parameters) or an operation a `def:` defines, and the objects it is defined for. */
export interface OclDefinition {
  name: string
  /** An operation's; absent for an attribute. */
  parameters?: readonly OclVariable[]
  expression: OclExpression
  /** Whether it is defined for an object: one of its class or a class that specializes it, a box of its metaclass, the box itself. */
  of(object: OclObject): boolean
}

/** What the calls so far say of an object (#43): what they determined, and why any other property is not known. */
export interface ObjectState {
  known: ReadonlyMap<string, OclValue>
  unknown(name: string): string
}

/** The state of the objects the calls reached, by id. */
export type OclState = ReadonlyMap<string, ObjectState>

export interface OclLayered {
  objects: ReadonlyMap<string, OclObject>
  world: OclWorld
  /** Of a world before a call: its objects' objects after it, which the world after the call puts here. */
  readonly afterOf?: Map<string, OclObject>
}

/** How deep a definition's operation may call itself: beyond that it cannot be worked out. */
const DEPTH = 64
let depth = 0

/**
 * A world with its definitions and a state. `before`: the world before a call, whose objects become
 * this world's objects' `before` (what `@pre` reads), and whose objects then lead to these (`after`).
 */
export function layered(base: OclLayered, definitions: readonly OclDefinition[], state: OclState = new Map(), before?: OclLayered): OclLayered {
  const objects = new Map<string, OclObject>()
  const wrap = (value: OclValue): OclValue => {
    if (isOclObject(value)) return base.objects.get(value.id) === value ? objects.get(value.id)! : value
    if (value instanceof OclCollection) return new OclCollection(value.kind, value.items.map(wrap))
    if (value instanceof OclTuple) return new OclTuple(Object.fromEntries(Object.entries(value.parts).map(([name, part]) => [name, wrap(part)])))
    return value
  }
  const world: OclWorld = {
    allInstances: (type) => base.world.allInstances(type)?.map(wrap),
    isType: (name) => base.world.isType(name),
  }
  const afterOf = new Map<string, OclObject>()
  for (const [id, object] of base.objects) {
    const said = state.get(id)
    const worked = new Map<string, OclValue>()
    const working = new Set<string>()
    const definition = (name: string, operation: boolean) => definitions.find((one) => one.name === name && (one.parameters !== undefined) === operation && one.of(object))
    const layer: OclObject = {
      type: object.type,
      id,
      isKindOf: (type) => object.isKindOf(type),
      ...(before?.objects.has(id) && { before: before.objects.get(id)! }),
      get after() {
        return afterOf.get(id)
      },
      property(name) {
        const own = object.property(name)
        if (said?.known.has(name)) return said.known.get(name)!
        if (own !== undefined) return said ? new OclInvalid(said.unknown(name)) : wrap(own)
        const defined = definition(name, false)
        if (!defined) return undefined
        if (worked.has(name)) return worked.get(name)!
        if (working.has(name)) return new OclInvalid(`the definition of ${name} reads itself`)
        working.add(name)
        const value = evaluateOcl(defined.expression, { self: layer, world })
        working.delete(name)
        worked.set(name, value)
        return value
      },
      operation(name, args) {
        const defined = definition(name, true)
        if (!defined) return undefined
        const parameters = defined.parameters!
        if (args.length !== parameters.length) return new OclInvalid(`${name} takes ${parameters.length} argument${parameters.length === 1 ? '' : 's'}, not ${args.length}`)
        if (depth >= DEPTH) return new OclInvalid(`the definition of ${name} calls itself more than ${DEPTH} deep`)
        depth++
        try {
          return evaluateOcl(defined.expression, { self: layer, world, variables: Object.fromEntries(parameters.map((parameter, at) => [parameter.name, args[at]!])) })
        } finally {
          depth--
        }
      },
    }
    objects.set(id, layer)
  }
  // The objects before the call lead to these: what `@pre` reads of an object is this world's again.
  if (before?.afterOf) for (const [id, object] of objects) before.afterOf.set(id, object)
  return { objects, world, afterOf }
}
