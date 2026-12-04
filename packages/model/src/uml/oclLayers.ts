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
//   determined of its properties (an attribute's value, or the objects at an end of its links, #44),
//   and why any other of them is not known. An object no call reached is as the object diagram has
//   it; so is a property a state leaves as it was (the other end of a link a call changed is not
//   known, the rest of that object is as before, #44).
//
// Every object reached from another, by a link, `allInstances` or a definition, is the one of this
// world, so what a navigation reads is the same state and the same definitions.
//
// Which properties of which objects an evaluation read (`OclReads`, #44): an invariant is checked
// again after a call only where it reads one the call changed. A definition worked out once says what it read
// each time it is read again.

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
  /** Why a property is not known; `undefined` where it is as it was before (#44: a state that forgets one end of a link). */
  unknown(name: string): string | undefined
}

/** The state of the objects the calls reached, by id. */
export type OclState = ReadonlyMap<string, ObjectState>

export interface OclLayered {
  objects: ReadonlyMap<string, OclObject>
  world: OclWorld
  /** Of a world before a call: its objects' objects after it, which the world after the call puts here. */
  readonly afterOf?: Map<string, OclObject>
}

/** Where an evaluation notes which properties of which objects it read (`<id>\n<property>`); nothing is noted while `reads` is unset. */
export interface OclReads {
  reads?: Set<string>
}

/** How deep a definition's operation may call itself: beyond that it cannot be worked out. */
const DEPTH = 64
let depth = 0

/**
 * A world with its definitions and a state. `before`: the world before a call, whose objects become
 * this world's objects' `before` (what `@pre` reads), and whose objects then lead to these (`after`).
 * `noted`: where the ids of the objects read are noted (#44).
 */
export function layered(base: OclLayered, definitions: readonly OclDefinition[], state: OclState = new Map(), before?: OclLayered, noted?: OclReads): OclLayered {
  const objects = new Map<string, OclObject>()
  const wrap = (value: OclValue): OclValue => {
    if (isOclObject(value)) return base.objects.get(value.id) === value ? objects.get(value.id)! : value
    if (value instanceof OclCollection) return new OclCollection(value.kind, value.items.map(wrap))
    if (value instanceof OclTuple) return new OclTuple(Object.fromEntries(Object.entries(value.parts).map(([name, part]) => [name, wrap(part)])))
    return value
  }
  // What a state determined may hold objects of another world (the one before the call): this world's, by id.
  const relink = (value: OclValue): OclValue => {
    if (isOclObject(value)) return objects.get(value.id) ?? value
    if (value instanceof OclCollection) return new OclCollection(value.kind, value.items.map(relink))
    if (value instanceof OclTuple) return new OclTuple(Object.fromEntries(Object.entries(value.parts).map(([name, part]) => [name, relink(part)])))
    return value
  }
  const world: OclWorld = {
    allInstances: (type) => base.world.allInstances(type)?.map(wrap),
    isType: (name) => base.world.isType(name),
  }
  const afterOf = new Map<string, OclObject>()
  for (const [id, object] of base.objects) {
    const said = state.get(id)
    const worked = new Map<string, { value: OclValue; reads: ReadonlySet<string> }>()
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
        noted?.reads?.add(`${id}\n${name}`)
        if (said?.known.has(name)) return relink(said.known.get(name)!)
        const own = object.property(name)
        const why = said?.unknown(name)
        if (own !== undefined) return why !== undefined ? new OclInvalid(why) : wrap(own)
        const defined = definition(name, false)
        if (!defined) return undefined
        const done = worked.get(name)
        if (done) {
          for (const read of done.reads) noted?.reads?.add(read)
          return done.value
        }
        if (working.has(name)) return new OclInvalid(`the definition of ${name} reads itself`)
        working.add(name)
        const outer = noted?.reads
        const reads = new Set<string>()
        if (noted) noted.reads = reads
        const value = evaluateOcl(defined.expression, { self: layer, world })
        if (noted) noted.reads = outer
        for (const read of reads) outer?.add(read)
        working.delete(name)
        worked.set(name, { value, reads })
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
