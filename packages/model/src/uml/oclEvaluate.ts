import type { OclCollectionKind, OclExpression } from './ocl'
import { put } from '../own'

// The evaluator of OCL 2.4 (UML 10/15), for the expressions `ocl.ts` reads. Pure, and it never
// throws: what cannot be worked out is `invalid` (`OclInvalid`), with the reason in words.
//
// - Values are OCL's: Integer and Real as numbers, String, Boolean, `null` (no value), `invalid`,
//   the four collections (`OclCollection`), tuples, enumeration literals, types (`T` in
//   `T.allInstances()` and `oclIsKindOf(T)`), and the objects of the host (`OclObject`): an object
//   of an object diagram, a box of the model, the instance of a stereotype (oclModel.ts).
// - Logic has three values, as OCL's: `false and invalid` is false, `true or invalid` true, `false
//   implies` anything true. A comparison or a sum with no value is invalid, `= null` is not.
// - A name that is no variable is a property of the implicit object, the innermost iterator's
//   element without variables, else `self` (`inv: age >= 0`); else a type.

/** What cannot be worked out, and why. */
export class OclInvalid {
  constructor(readonly reason: string) {}
}

export class OclCollection {
  constructor(
    readonly kind: Exclude<OclCollectionKind, 'Collection'>,
    readonly items: readonly OclValue[],
  ) {}
}

export class OclTuple {
  constructor(readonly parts: Readonly<Record<string, OclValue>>) {}
}

export class OclEnumLiteral {
  constructor(
    readonly enumeration: string,
    readonly literal: string,
  ) {}
}

/** A type, by its name: `Person`, `Integer`. */
export class OclType {
  constructor(readonly name: string) {}
}

/** An object of the host: its type, its properties by name, the types it is a kind of. */
export interface OclObject {
  /** Its type's name, as `oclIsTypeOf` takes it. */
  readonly type: string
  /** What tells it apart, for `=` and the hints: a box's id. */
  readonly id: string
  /** A property's value; `undefined` when it has no property of that name. */
  property(name: string): OclValue | undefined
  /** Whether it is of that type or one that specializes it. */
  isKindOf(type: string): boolean
  /**
   * Of an object after a call (#42, `afterCall`): the object as it was before, which `@pre` reads.
   * Absent on any other: there `@pre` cannot be worked out.
   */
  readonly before?: OclObject
  /**
   * Of an object before a call whose state after it is carried (#43): the object after the call, to
   * which what `@pre` reads of it leads back. Absent: an object after the call that knows nothing.
   */
  readonly after?: OclObject
  /**
   * An operation it has besides OCL's own (a definition's, `def: fee(a : Integer) : Integer = …`, #43):
   * its value for these arguments; `undefined` when it has none of that name.
   */
  operation?(name: string, args: readonly OclValue[]): OclValue | undefined
}

export type OclValue = number | string | boolean | null | OclInvalid | OclCollection | OclTuple | OclEnumLiteral | OclType | OclObject

/** What a host knows besides its objects: the instances of a type, which names are types. */
export interface OclWorld {
  /** The instances of a type of the host; `undefined` for what is none of its types. */
  allInstances(type: string): readonly OclValue[] | undefined
  isType(name: string): boolean
}

export interface OclScope {
  self: OclValue
  world: OclWorld
  /** Variables besides self: an operation's parameters, `result`. */
  variables?: Readonly<Record<string, OclValue>>
}

const PRIMITIVES = new Set(['Integer', 'Real', 'String', 'Boolean', 'UnlimitedNatural', 'OclAny', 'OclVoid', 'OclInvalid'])
const COLLECTIONS = new Set(['Set', 'Bag', 'Sequence', 'OrderedSet', 'Collection'])

/** Whether a value is an object of the host. */
export const isOclObject = (value: OclValue): value is OclObject =>
  typeof value === 'object' && value !== null && !(value instanceof OclInvalid) && !(value instanceof OclCollection) && !(value instanceof OclTuple) && !(value instanceof OclEnumLiteral) && !(value instanceof OclType)
const isObject = isOclObject

/** A value as the hints say it: `3`, `'Ann'`, `Set{1, 2}`, `Colour::red`, an object's type and id. */
export function printOcl(value: OclValue): string {
  if (value === null) return 'null'
  if (typeof value === 'string') return `'${value}'`
  if (typeof value === 'number') return value === Infinity ? '*' : String(value)
  if (typeof value === 'boolean') return String(value)
  if (value instanceof OclInvalid) return 'invalid'
  if (value instanceof OclCollection) return `${value.kind}{${value.items.map(printOcl).join(', ')}}`
  if (value instanceof OclTuple) return `Tuple{${Object.entries(value.parts).map(([name, part]) => `${name} = ${printOcl(part)}`).join(', ')}}`
  if (value instanceof OclEnumLiteral) return `${value.enumeration}::${value.literal}`
  if (value instanceof OclType) return value.name
  return `${value.type} ${value.id}`
}

/** Whether two values are equal as OCL's `=` says, neither invalid. */
function same(a: OclValue, b: OclValue): boolean {
  if (a === b) return true
  if (a instanceof OclCollection && b instanceof OclCollection) {
    if (a.kind !== b.kind || a.items.length !== b.items.length) return false
    if (a.kind === 'Sequence' || a.kind === 'OrderedSet') return a.items.every((item, at) => same(item, b.items[at]!))
    const left = [...b.items]
    return a.items.every((item) => {
      const at = left.findIndex((other) => same(item, other))
      if (at < 0) return false
      left.splice(at, 1)
      return true
    })
  }
  if (a instanceof OclTuple && b instanceof OclTuple) {
    const keys = Object.keys(a.parts)
    return keys.length === Object.keys(b.parts).length && keys.every((key) => Object.hasOwn(b.parts, key) && same(a.parts[key]!, b.parts[key]!))
  }
  if (a instanceof OclEnumLiteral && b instanceof OclEnumLiteral) return a.enumeration === b.enumeration && a.literal === b.literal
  if (a instanceof OclType && b instanceof OclType) return a.name === b.name
  if (isObject(a) && isObject(b)) return a.id === b.id && a.type === b.type
  return false
}

/** A collection of a kind from items: a set keeps each once, an ordered set in its order. */
function collectionOf(kind: OclCollection['kind'], items: readonly OclValue[]): OclCollection {
  if (kind === 'Set' || kind === 'OrderedSet') {
    const unique: OclValue[] = []
    for (const item of items) if (!unique.some((one) => same(one, item))) unique.push(item)
    return new OclCollection(kind, unique)
  }
  return new OclCollection(kind, items)
}

const ordered = (kind: OclCollection['kind']) => kind === 'Sequence' || kind === 'OrderedSet'

/** Whether a value is of a type, by its name: a primitive, a collection, or the host's. */
function isKindOf(value: OclValue, type: string): boolean {
  if (value instanceof OclInvalid) return type === 'OclInvalid'
  if (type === 'OclAny') return !(value instanceof OclCollection)
  if (value === null) return type === 'OclVoid'
  if (typeof value === 'number') return type === 'Real' || ((type === 'Integer' || type === 'UnlimitedNatural') && Number.isInteger(value) && (type === 'Integer' || value >= 0)) || (type === 'UnlimitedNatural' && value === Infinity)
  if (typeof value === 'string') return type === 'String'
  if (typeof value === 'boolean') return type === 'Boolean'
  if (value instanceof OclCollection) return type === 'Collection' || type === value.kind
  if (value instanceof OclEnumLiteral) return type === value.enumeration
  if (isObject(value)) return value.isKindOf(type)
  return false
}

function isTypeOf(value: OclValue, type: string): boolean {
  if (typeof value === 'number') return type === (Number.isInteger(value) ? 'Integer' : 'Real')
  if (isObject(value)) return value.type === type
  if (value instanceof OclCollection) return value.kind === type
  return isKindOf(value, type)
}

type Bound = Readonly<Record<string, OclValue>>

interface Frame {
  variables: Bound
  /** The objects whose properties a bare name reads, innermost first: an implicit iterator's element, then self. */
  implicit: readonly OclValue[]
}

const invalid = (reason: string) => new OclInvalid(reason)
const noValue = (expression: OclExpression) => invalid(`${expression.text} has no value`)
/** The reason a value gives for what it is not, for an operand that is not what an operator needs. */
const notA = (expression: OclExpression, value: OclValue, what: string): OclInvalid =>
  value instanceof OclInvalid ? value : value === null ? noValue(expression) : invalid(`${expression.text} is no ${what} but ${printOcl(value)}`)

const isNumber = (value: OclValue | undefined): value is number => typeof value === 'number'

/** Evaluate an expression of OCL with a `self`, in a world of objects. Never throws. */
export function evaluateOcl(expression: OclExpression, scope: OclScope): OclValue {
  const frame: Frame = { variables: { self: scope.self, ...scope.variables }, implicit: [scope.self] }
  try {
    return evaluate(expression, frame, scope.world)
  } catch (error) {
    // A recursion too deep (a closure over a cycle the host made) is a reason too.
    return invalid(error instanceof Error ? error.message : String(error))
  }
}

function evaluate(expression: OclExpression, frame: Frame, world: OclWorld): OclValue {
  const recur = (inner: OclExpression, at: Frame = frame) => evaluate(inner, at, world)
  switch (expression.node) {
    case 'literal':
      return expression.type === 'OclInvalid' ? invalid('it says invalid') : expression.value
    case 'variable':
      return expression.pre ? lookUpBefore(expression, frame) : lookUp(expression.name, frame, world)
    case 'enum':
      return new OclEnumLiteral(expression.path.slice(0, -1).join('::'), expression.path.at(-1)!)
    case 'property': {
      const source = recur(expression.source)
      if (!expression.pre) return property(source, expression.name, expression.source)
      return isObject(source) && source.before ? afterCallValue(property(source.before, expression.name, expression.source)) : invalid(`${expression.text}: @pre needs the operation to run`)
    }
    case 'call': {
      if (expression.pre) return invalid(`${expression.text}: @pre needs the operation to run`)
      const args = expression.args.map((arg) => recur(arg))
      return expression.implicit ? implicitCall(expression, args, frame, world) : call(recur(expression.source), expression, args, world)
    }
    case 'arrow':
      return collectionOperation(asCollection(recur(expression.source), expression.source), expression, expression.args.map((arg) => recur(arg)))
    case 'iterator':
      return iterate(asCollection(recur(expression.source), expression.source), expression, frame, world)
    case 'unary': {
      const operand = recur(expression.operand)
      if (expression.op === 'not') return typeof operand === 'boolean' ? !operand : notA(expression.operand, operand, 'Boolean')
      return isNumber(operand) ? -operand : notA(expression.operand, operand, 'number')
    }
    case 'binary':
      return binary(expression, recur(expression.left), recur(expression.right))
    case 'if': {
      const condition = recur(expression.condition)
      if (typeof condition !== 'boolean') return notA(expression.condition, condition, 'Boolean')
      return recur(condition ? expression.then : expression.else)
    }
    case 'let': {
      let at = frame
      for (const variable of expression.variables) at = { ...at, variables: { ...at.variables, [variable.name]: recur(variable.init, at) } }
      return recur(expression.body, at)
    }
    case 'collection': {
      const items: OclValue[] = []
      for (const item of expression.items) {
        if ('item' in item) {
          const value = recur(item.item)
          if (value instanceof OclInvalid) return value
          items.push(value)
          continue
        }
        const [from, to] = [recur(item.from), recur(item.to)]
        if (!Number.isInteger(from) || !Number.isInteger(to)) return invalid(`${item.from.text}..${item.to.text} is no range of integers`)
        if ((to as number) - (from as number) > 100_000) return invalid(`${item.from.text}..${item.to.text} is too long a range`)
        for (let n = from as number; n <= (to as number); n++) items.push(n)
      }
      return collectionOf(expression.kind === 'Collection' ? 'Bag' : expression.kind, items)
    }
    case 'tuple': {
      const parts: Record<string, OclValue> = {}
      for (const part of expression.parts) put(parts, part.name, recur(part.value))
      return new OclTuple(parts)
    }
  }
}

/** A name: a variable, a property of the implicit object, a type. */
function lookUp(name: string, frame: Frame, world: OclWorld): OclValue {
  if (Object.hasOwn(frame.variables, name)) return frame.variables[name]!
  for (const implicit of frame.implicit) {
    if (isObject(implicit)) {
      const value = implicit.property(name)
      if (value !== undefined) return value
    } else if (implicit instanceof OclTuple && Object.hasOwn(implicit.parts, name)) return implicit.parts[name]!
  }
  if (PRIMITIVES.has(name) || COLLECTIONS.has(name) || world.isType(name)) return new OclType(name)
  return invalid(`there is no variable, property or type ${name}`)
}

/** `source.name`: a property of an object or a tuple; over a collection, of each item (an implicit collect). */
function property(source: OclValue, name: string, of: OclExpression): OclValue {
  if (source instanceof OclInvalid) return source
  if (source === null) return noValue(of)
  if (source instanceof OclCollection) {
    const items: OclValue[] = []
    for (const item of source.items) {
      const value = property(item, name, of)
      if (value instanceof OclInvalid) return value
      if (value instanceof OclCollection) items.push(...value.items)
      else if (value !== null) items.push(value)
    }
    return new OclCollection(ordered(source.kind) ? 'Sequence' : 'Bag', items)
  }
  if (source instanceof OclTuple) return Object.hasOwn(source.parts, name) ? source.parts[name]! : invalid(`the tuple ${of.text} has no part ${name}`)
  if (isObject(source)) {
    // null is a value here: the property is there, and has none.
    const value = source.property(name)
    return value === undefined ? invalid(`${source.type} has no property '${name}'`) : value
  }
  return invalid(`${printOcl(source)} has no property '${name}'`)
}

/**
 * An operation called without a source (`fee(30)`, #43): of the innermost implicit object that has
 * one of that name (an iterator's element without variables, then self), else of self.
 */
function implicitCall(expression: Extract<OclExpression, { node: 'call' }>, args: OclValue[], frame: Frame, world: OclWorld): OclValue {
  const badArg = args.find((arg): arg is OclInvalid => arg instanceof OclInvalid)
  if (badArg) return badArg
  for (const implicit of frame.implicit) {
    if (!isObject(implicit) || !implicit.operation) continue
    const value = implicit.operation(expression.name, args)
    if (value !== undefined) return value
  }
  return call(frame.variables.self ?? null, expression, args, world)
}

/** A type an operation is given: `oclIsKindOf(Person)`. */
const typeName = (value: OclValue) => (value instanceof OclType ? value.name : undefined)

/** `source.name(args)`: what OclAny, numbers, strings and types can do. */
function call(source: OclValue, expression: Extract<OclExpression, { node: 'call' }>, args: OclValue[], world: OclWorld): OclValue {
  const { name } = expression
  // These two look at what they are given, invalid and null too.
  if (name === 'oclIsUndefined') return source === null || source instanceof OclInvalid
  if (name === 'oclIsInvalid') return source instanceof OclInvalid
  if (source instanceof OclInvalid) return source
  const badArg = args.find((arg): arg is OclInvalid => arg instanceof OclInvalid)
  if (badArg) return badArg
  // An operation the object has besides OCL's: a definition's (#43).
  if (isObject(source) && source.operation) {
    const value = source.operation(name, args)
    if (value !== undefined) return value
  }
  if (name === 'allInstances' && source instanceof OclType) {
    const all = world.allInstances(source.name)
    return all === undefined ? invalid(`${source.name} has no instances: it is no type of the model`) : collectionOf('Set', all)
  }
  if (name === 'oclIsKindOf' || name === 'oclIsTypeOf' || name === 'oclAsType') {
    const type = typeName(args[0] ?? null)
    if (type === undefined) return invalid(`${name} wants a type, not ${expression.args[0]?.text ?? 'nothing'}`)
    if (name === 'oclIsKindOf') return isKindOf(source, type)
    if (name === 'oclIsTypeOf') return isTypeOf(source, type)
    return isKindOf(source, type) ? source : invalid(`${expression.source.text} is no ${type}`)
  }
  if (source === null) return noValue(expression.source)
  if (name === 'toString') return typeof source === 'string' ? source : printOcl(source)
  const [first, second] = args
  if (isNumber(source)) {
    switch (name) {
      case 'abs':
        return Math.abs(source)
      case 'floor':
        return Math.floor(source)
      case 'round':
        return Math.floor(source + 0.5)
      case 'max':
        return isNumber(first) ? Math.max(source, first) : notA((expression.args[0] ?? expression), first ?? null, 'number')
      case 'min':
        return isNumber(first) ? Math.min(source, first) : notA((expression.args[0] ?? expression), first ?? null, 'number')
      case 'div':
      case 'mod':
        return isNumber(first) ? arithmetic(name, source, first) : notA((expression.args[0] ?? expression), first ?? null, 'number')
    }
  }
  if (typeof source === 'string') {
    switch (name) {
      case 'size':
        return [...source].length
      case 'concat':
        return typeof first === 'string' ? source + first : notA((expression.args[0] ?? expression), first ?? null, 'String')
      case 'substring': {
        if (!Number.isInteger(first) || !Number.isInteger(second)) return invalid(`substring wants two integers`)
        const [from, to] = [first as number, second as number]
        const chars = [...source]
        return from < 1 || to > chars.length || from > to + 1 ? invalid(`'${source}' has no characters ${from} to ${to}`) : chars.slice(from - 1, to).join('')
      }
      case 'toUpper':
      case 'toUpperCase':
        return source.toUpperCase()
      case 'toLower':
      case 'toLowerCase':
        return source.toLowerCase()
      case 'toInteger':
        return /^\s*[+-]?\d+\s*$/.test(source) ? Number.parseInt(source, 10) : invalid(`'${source}' is no Integer`)
      case 'toReal':
        return source.trim() !== '' && Number.isFinite(Number(source)) ? Number(source) : invalid(`'${source}' is no Real`)
      case 'toBoolean':
        return source === 'true' ? true : source === 'false' ? false : invalid(`'${source}' is no Boolean`)
      case 'indexOf':
        return typeof first === 'string' ? source.indexOf(first) + 1 : notA((expression.args[0] ?? expression), first ?? null, 'String')
      case 'equalsIgnoreCase':
        return typeof first === 'string' ? source.toLowerCase() === first.toLowerCase() : notA((expression.args[0] ?? expression), first ?? null, 'String')
      case 'at':
        return Number.isInteger(first) && (first as number) >= 1 && (first as number) <= [...source].length ? [...source][(first as number) - 1]! : invalid(`'${source}' has no character ${String(first)}`)
      case 'characters':
        return new OclCollection('Sequence', [...source])
    }
  }
  if (source instanceof OclCollection) return invalid(`${expression.source.text} is a collection: write ->${name}(), not .${name}()`)
  return invalid(`${printOcl(source)} has no operation ${name}()`)
}

/** What `->` works on: a collection; a single value is a set of it, no value an empty set. */
function asCollection(value: OclValue, of: OclExpression): OclCollection | OclInvalid {
  if (value instanceof OclInvalid || value instanceof OclCollection) return value
  if (value instanceof OclType) return invalid(`${of.text} is a type: write ${of.text}.allInstances()`)
  return new OclCollection('Set', value === null ? [] : [value])
}

function sum(items: readonly OclValue[], of: OclExpression): OclValue {
  let total = 0
  for (const item of items) {
    if (!isNumber(item)) return notA(of, item, 'number')
    total += item
  }
  return total
}

/** `source->name(args)`: what a collection can do. */
function collectionOperation(source: OclCollection | OclInvalid, expression: Extract<OclExpression, { node: 'arrow' }>, args: OclValue[]): OclValue {
  if (source instanceof OclInvalid) return source
  const badArg = args.find((arg): arg is OclInvalid => arg instanceof OclInvalid)
  if (badArg) return badArg
  const { items, kind } = source
  const [first] = args
  const other = first instanceof OclCollection ? first : undefined
  const at = (n: OclValue) => (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= items.length ? items[(n as number) - 1]! : invalid(`${expression.source.text} has no item ${printOcl(n)}`))
  switch (expression.name) {
    case 'size':
      return items.length
    case 'isEmpty':
      return items.length === 0
    case 'notEmpty':
      return items.length > 0
    case 'includes':
      return items.some((item) => same(item, first ?? null))
    case 'excludes':
      return !items.some((item) => same(item, first ?? null))
    case 'includesAll':
      return other ? other.items.every((one) => items.some((item) => same(item, one))) : invalid('includesAll wants a collection')
    case 'excludesAll':
      return other ? other.items.every((one) => !items.some((item) => same(item, one))) : invalid('excludesAll wants a collection')
    case 'count':
      return items.filter((item) => same(item, first ?? null)).length
    case 'sum':
      return sum(items, expression.source)
    case 'max':
    case 'min': {
      if (items.length === 0) return invalid(`${expression.source.text} is empty: it has no ${expression.name}`)
      const total = sum(items, expression.source)
      if (total instanceof OclInvalid) return total
      return expression.name === 'max' ? Math.max(...(items as number[])) : Math.min(...(items as number[]))
    }
    case 'including':
    case 'append':
      return collectionOf(kind, [...items, first ?? null])
    case 'prepend':
      return collectionOf(kind, [first ?? null, ...items])
    case 'excluding':
      return new OclCollection(kind, items.filter((item) => !same(item, first ?? null)))
    case 'union':
      return other ? collectionOf(kind === 'Set' && other.kind === 'Set' ? 'Set' : kind, [...items, ...other.items]) : invalid('union wants a collection')
    case 'intersection':
      return other ? collectionOf(kind, items.filter((item) => other.items.some((one) => same(one, item)))) : invalid('intersection wants a collection')
    case 'symmetricDifference':
      return other ? collectionOf('Set', [...items.filter((item) => !other.items.some((one) => same(one, item))), ...other.items.filter((one) => !items.some((item) => same(item, one)))]) : invalid('symmetricDifference wants a collection')
    case 'asSet':
      return collectionOf('Set', items)
    case 'asBag':
      return collectionOf('Bag', items)
    case 'asSequence':
      return collectionOf('Sequence', items)
    case 'asOrderedSet':
      return collectionOf('OrderedSet', items)
    case 'first':
      return items.length > 0 ? items[0]! : invalid(`${expression.source.text} is empty: it has no first`)
    case 'last':
      return items.length > 0 ? items.at(-1)! : invalid(`${expression.source.text} is empty: it has no last`)
    case 'at':
      return at(first ?? null)
    case 'indexOf':
      return items.findIndex((item) => same(item, first ?? null)) + 1 || invalid(`${expression.source.text} does not hold ${printOcl(first ?? null)}`)
    case 'reverse':
      return new OclCollection(kind, [...items].reverse())
    case 'flatten':
      return collectionOf(kind, items.flatMap((item) => (item instanceof OclCollection ? item.items : [item])))
  }
  return invalid(`a collection has no operation ->${expression.name}()`)
}

/** The iterators: forAll, exists, select, reject, collect, any, one, isUnique, sortedBy, closure, iterate. */
function iterate(source: OclCollection | OclInvalid, expression: Extract<OclExpression, { node: 'iterator' }>, frame: Frame, world: OclWorld): OclValue {
  if (source instanceof OclInvalid) return source
  const { items, kind } = source
  const names = expression.variables.map((variable) => variable.name)
  /** The body for one element, or for several variables at once. */
  const body = (values: readonly OclValue[], extra: Bound = {}) => {
    const bound: Record<string, OclValue> = { ...frame.variables, ...extra }
    names.forEach((name, at) => put(bound, name, values[at]!))
    const implicit = names.length === 0 ? [values[0]!, ...frame.implicit] : frame.implicit
    return evaluate(expression.body, { variables: bound, implicit }, world)
  }
  const truth = (value: OclValue) => (typeof value === 'boolean' ? value : value instanceof OclInvalid ? value : notA(expression.body, value, 'Boolean'))

  switch (expression.name) {
    case 'forAll':
    case 'exists': {
      // Every combination of the variables' values (`forAll(a, b | …)`).
      const count = Math.max(1, names.length)
      const combinations: OclValue[][] = [[]]
      for (let n = 0; n < count; n++) combinations.splice(0, combinations.length, ...combinations.flatMap((done) => items.map((item) => [...done, item])))
      const wanted = expression.name === 'exists'
      let unknown: OclInvalid | undefined
      for (const values of items.length === 0 ? [] : combinations) {
        const said = truth(body(values))
        if (said === wanted) return wanted
        if (said instanceof OclInvalid) unknown ??= said
      }
      return unknown ?? !wanted
    }
    case 'select':
    case 'reject': {
      const kept: OclValue[] = []
      for (const item of items) {
        const said = truth(body([item]))
        if (said instanceof OclInvalid) return said
        if (said === (expression.name === 'select')) kept.push(item)
      }
      return new OclCollection(kind, kept)
    }
    case 'collect':
    case 'collectNested': {
      const collected: OclValue[] = []
      for (const item of items) {
        const value = body([item])
        if (value instanceof OclInvalid) return value
        if (expression.name === 'collect' && value instanceof OclCollection) collected.push(...value.items)
        else collected.push(value)
      }
      return new OclCollection(ordered(kind) ? 'Sequence' : 'Bag', collected)
    }
    case 'any':
    case 'one': {
      let hits = 0
      let hit: OclValue = null
      for (const item of items) {
        const said = truth(body([item]))
        if (said instanceof OclInvalid) return said
        if (said) {
          if (expression.name === 'any') return item
          hits++
          hit = item
        }
      }
      return expression.name === 'any' ? hit : hits === 1
    }
    case 'isUnique': {
      const seen: OclValue[] = []
      for (const item of items) {
        const value = body([item])
        if (value instanceof OclInvalid) return value
        if (seen.some((one) => same(one, value))) return false
        seen.push(value)
      }
      return true
    }
    case 'sortedBy': {
      const keyed: { item: OclValue; key: number | string }[] = []
      for (const item of items) {
        const key = body([item])
        if (typeof key !== 'number' && typeof key !== 'string') return notA(expression.body, key, 'number or String')
        keyed.push({ item, key })
      }
      keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      return new OclCollection(kind === 'Set' || kind === 'OrderedSet' ? 'OrderedSet' : 'Sequence', keyed.map((one) => one.item))
    }
    case 'closure': {
      const reached: OclValue[] = []
      let level = [...items]
      while (level.length > 0) {
        const next: OclValue[] = []
        for (const item of level) {
          const value = body([item])
          if (value instanceof OclInvalid) return value
          for (const one of value instanceof OclCollection ? value.items : value === null ? [] : [value]) {
            if (!reached.some((done) => same(done, one))) {
              reached.push(one)
              next.push(one)
            }
          }
        }
        level = next
      }
      return collectionOf(ordered(kind) ? 'OrderedSet' : 'Set', reached)
    }
    case 'iterate': {
      const accumulator = expression.accumulator
      if (!accumulator) return invalid('iterate wants an accumulator: iterate(i; acc : T = init | …)')
      let value = evaluate(accumulator.init, frame, world)
      for (const item of items) value = body([item], { [accumulator.name]: value })
      return value
    }
  }
  return invalid(`a collection has no iterator ->${expression.name}()`)
}

function arithmetic(op: '+' | '-' | '*' | '/' | 'div' | 'mod', a: number, b: number): OclValue {
  switch (op) {
    case '+':
      return a + b
    case '-':
      return a - b
    case '*':
      return a * b
    case '/':
      return b === 0 ? invalid('it divides by zero') : a / b
    case 'div':
    case 'mod': {
      if (!Number.isInteger(a) || !Number.isInteger(b)) return invalid(`${op} wants two integers`)
      if (b === 0) return invalid('it divides by zero')
      return op === 'div' ? Math.trunc(a / b) : a - Math.trunc(a / b) * b
    }
  }
}

/** The binary operators: logic with three values, comparisons, arithmetic. */
function binary(expression: Extract<OclExpression, { node: 'binary' }>, left: OclValue, right: OclValue): OclValue {
  const { op } = expression
  if (op === 'and' || op === 'or' || op === 'xor' || op === 'implies') {
    const [a, b] = [typeof left === 'boolean' ? left : notA(expression.left, left, 'Boolean'), typeof right === 'boolean' ? right : notA(expression.right, right, 'Boolean')]
    const unknown = (a instanceof OclInvalid ? a : undefined) ?? (b instanceof OclInvalid ? b : undefined)
    switch (op) {
      case 'and':
        if (a === false || b === false) return false
        return unknown ?? true
      case 'or':
        if (a === true || b === true) return true
        return unknown ?? false
      case 'implies':
        if (a === false || b === true) return true
        return unknown ?? false
      case 'xor':
        return unknown ?? a !== b
    }
  }
  if (left instanceof OclInvalid) return left
  if (right instanceof OclInvalid) return right
  if (op === '=') return same(left, right)
  if (op === '<>') return !same(left, right)
  if (op === '-' && left instanceof OclCollection && right instanceof OclCollection) return collectionOf(left.kind, left.items.filter((item) => !right.items.some((one) => same(one, item))))
  if (op === '+' && typeof left === 'string' && typeof right === 'string') return left + right
  if (op === '<' || op === '>' || op === '<=' || op === '>=') {
    const comparable = (isNumber(left) && isNumber(right)) || (typeof left === 'string' && typeof right === 'string')
    if (!comparable) return left === null ? noValue(expression.left) : right === null ? noValue(expression.right) : invalid(`${expression.text} compares ${printOcl(left)} with ${printOcl(right)}`)
    const [a, b] = [left as number | string, right as number | string]
    return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b
  }
  if (!isNumber(left)) return notA(expression.left, left, 'number')
  if (!isNumber(right)) return notA(expression.right, right, 'number')
  return arithmetic(op, left, right)
}

/** Whether a value says true, false, or cannot decide, and why not. */
export function oclTruth(value: OclValue): { truth: boolean } | { truth: 'undecided'; reason: string } {
  if (typeof value === 'boolean') return { truth: value }
  if (value === null) return { truth: 'undecided', reason: 'it has no value' }
  if (value instanceof OclInvalid) return { truth: 'undecided', reason: value.reason }
  return { truth: 'undecided', reason: `it is no Boolean but ${printOcl(value)}` }
}

/**
 * An object as a postcondition sees it after a call (#42): the model has no state after the call,
 * so what it reads of its properties cannot be worked out; `@pre` reads the object as it was.
 */
export function afterCall(object: OclObject): OclObject {
  if (object.before) return object
  return {
    type: object.type,
    id: object.id,
    before: object,
    property: (name) => (object.property(name) === undefined ? undefined : invalid(`${name} after the call is not in the model`)),
    isKindOf: (type) => object.isKindOf(type),
  }
}

/** A value read with `@pre`: what it holds are the objects after the call again, which later steps read. */
function afterCallValue(value: OclValue): OclValue {
  if (isObject(value)) return value.after ?? afterCall(value)
  if (value instanceof OclCollection) return new OclCollection(value.kind, value.items.map(afterCallValue))
  return value
}

/** `name@pre`: a variable as it is (a parameter does not change), else a property of the implicit object before the call. */
function lookUpBefore(expression: Extract<OclExpression, { node: 'variable' }>, frame: Frame): OclValue {
  const { name } = expression
  if (Object.hasOwn(frame.variables, name)) return frame.variables[name]!
  for (const implicit of frame.implicit) {
    if (!isObject(implicit)) continue
    if (implicit.before) {
      const value = implicit.before.property(name)
      if (value !== undefined) return afterCallValue(value)
    } else if (implicit.property(name) !== undefined) return invalid(`${expression.text}: @pre needs the operation to run`)
  }
  return invalid(`there is no variable, property or type ${name}`)
}
