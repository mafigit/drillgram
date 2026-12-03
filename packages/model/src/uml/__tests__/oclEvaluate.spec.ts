import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { parseOclExpression } from '../ocl'
import { OclCollection, OclInvalid, evaluateOcl, oclTruth } from '../oclEvaluate'
import type { OclObject, OclValue, OclWorld } from '../oclEvaluate'

// The evaluator of OCL (UML 10/15): values as OCL has them (Integer, Real, String, Boolean, null,
// invalid, the four collections, tuples), its three-valued logic, and objects given by the host
// (the objects of an object diagram, the boxes of the model) through `OclObject`.

/** A host object of a type, with its properties. */
function object(type: string, properties: Record<string, OclValue>, kinds: string[] = []): OclObject {
  return {
    type,
    id: String(properties.name ?? type),
    property: (name) => (Object.hasOwn(properties, name) ? properties[name]! : undefined),
    isKindOf: (other) => other === type || kinds.includes(other),
  }
}

const ann = object('Person', { name: 'Ann', age: 30, email: null })
const bob = object('Person', { name: 'Bob', age: -1, email: 'bob@example.org' })
const world: OclWorld = {
  allInstances: (type) => (type === 'Person' ? [ann, bob] : undefined),
  isType: (name) => ['Person', 'Integer', 'Real', 'String', 'Boolean', 'OclAny'].includes(name),
}

function value(text: string, self: OclValue = ann): OclValue {
  const parsed = parseOclExpression(text)
  if (!parsed.ok) throw new Error(parsed.error.message)
  return evaluateOcl(parsed.value, { self, world })
}
const items = (text: string) => {
  const found = value(text)
  if (!(found instanceof OclCollection)) throw new Error(`${text} is no collection`)
  return found.items
}

describe('evaluateOcl', () => {
  it('reckons with Integer and Real as OCL does', () => {
    expect(value('1 + 2 * 3')).toBe(7)
    expect(value('7 div 2')).toBe(3)
    expect(value('-7 div 2')).toBe(-3)
    expect(value('7 mod 3')).toBe(1)
    expect(value('7 / 2')).toBe(3.5)
    expect(value('-(2 - 5).abs()')).toBe(-3)
    expect(value('3.7.floor() + 2.5.round() + 4.max(9) + 4.min(9)')).toBe(3 + 3 + 9 + 4)
    expect(value('1 / 0')).toBeInstanceOf(OclInvalid)
  })

  it('compares, and says strings as OCL does', () => {
    expect(value("'ab'.concat('c').size() = 3 and 'Ann'.toUpper() = 'ANN' and 'abc'.substring(2, 3) = 'bc'")).toBe(true)
    expect(value("'12'.toInteger() + 1")).toBe(13)
    expect(value("'b' > 'a' and 2 >= 2 and 1 <> 2")).toBe(true)
    expect(value("'x'.indexOf('y')")).toBe(0)
  })

  it('has three-valued logic: false and invalid is false, true or invalid is true, false implies anything is true', () => {
    expect(value('false and (1 / 0 > 1)')).toBe(false)
    expect(value('true or (1 / 0 > 1)')).toBe(true)
    expect(value('false implies (1 / 0 > 1)')).toBe(true)
    expect(value('true and (1 / 0 > 1)')).toBeInstanceOf(OclInvalid)
    expect(value('true xor false')).toBe(true)
    expect(value('not null')).toBeInstanceOf(OclInvalid)
  })

  it('treats null as no value: comparing it is invalid, oclIsUndefined says true, = null is fine', () => {
    expect(value('self.email >= 0')).toBeInstanceOf(OclInvalid)
    expect(value('self.email.oclIsUndefined()')).toBe(true)
    expect(value('self.email = null')).toBe(true)
    expect(value('self.age.oclIsUndefined()')).toBe(false)
    expect(value('(1 / 0).oclIsInvalid()')).toBe(true)
  })

  it('says why a property is invalid when the object has none of that name', () => {
    const found = value('self.agee > 1')
    expect(found).toBeInstanceOf(OclInvalid)
    expect((found as OclInvalid).reason).toBe("Person has no property 'agee'")
  })

  it('builds the four collections and works with them', () => {
    expect(items('Set{3, 1, 3}')).toEqual([3, 1])
    expect(items('Bag{3, 1, 3}')).toEqual([3, 1, 3])
    expect(items('Sequence{1..4}')).toEqual([1, 2, 3, 4])
    expect(value('Set{1, 2} = Set{2, 1} and Sequence{1, 2} <> Sequence{2, 1}')).toBe(true)
    expect(value('Sequence{1, 2, 3}->sum() + Sequence{4, 5}->size() + Set{}->size()')).toBe(8)
    expect(value('Sequence{3, 1, 2}->sortedBy(i | i)->first() + Sequence{3, 1}->last() + Sequence{7, 8}->at(2)')).toBe(10)
    expect(value('Set{1, 2}->includes(2) and Set{1, 2}->excludes(3) and Set{1, 2, 3}->includesAll(Set{1, 3})')).toBe(true)
    expect(items('Set{1, 2}->union(Set{2, 3})')).toEqual([1, 2, 3])
    expect(items('Set{1, 2}->intersection(Set{2, 3})')).toEqual([2])
    expect(items('Sequence{1, 2}->including(3)->excluding(1)')).toEqual([2, 3])
    expect(items('Sequence{Sequence{1}, Sequence{2, 3}}->flatten()')).toEqual([1, 2, 3])
    expect(value('Bag{1, 1, 2}->count(1)')).toBe(2)
    expect(value('Sequence{4, 9, 2}->max() - Sequence{4, 9, 2}->min()')).toBe(7)
    expect(value('Sequence{1, 2}->isEmpty() or Sequence{}->notEmpty()')).toBe(false)
  })

  it('iterates: forAll, exists, select, reject, collect, any, one, isUnique, closure, iterate, implicit variables', () => {
    expect(value('Sequence{1, 2, 3}->forAll(i | i > 0) and Sequence{1, 2, 3}->exists(i | i > 2)')).toBe(true)
    expect(value('Sequence{1, 2}->forAll(a, b | a + b > 1)')).toBe(true)
    expect(items('Sequence{1, 2, 3, 4}->select(i | i mod 2 = 0)')).toEqual([2, 4])
    expect(items('Sequence{1, 2, 3, 4}->reject(i | i mod 2 = 0)')).toEqual([1, 3])
    expect(items('Sequence{1, 2}->collect(i | i * 10)')).toEqual([10, 20])
    expect(value('Sequence{1, 5, 9}->any(i | i > 4)')).toBe(5)
    expect(value('Sequence{1, 5, 9}->one(i | i > 4)')).toBe(false)
    expect(value('Sequence{1, 2, 1}->isUnique(i | i)')).toBe(false)
    expect(value('Sequence{1, 2, 3}->iterate(i; sum : Integer = 0 | sum + i)')).toBe(6)
    expect(value('Person.allInstances()->select(age < 0)->size()')).toBe(1)
    expect(value('Person.allInstances()->exists(p | p.age < 0)')).toBe(true)
    expect(items('Person.allInstances().name')).toEqual(['Ann', 'Bob'])
    expect(value('Sequence{1, 2}->exists(i | 1 / 0 > i)')).toBeInstanceOf(OclInvalid)
  })

  it('knows types: oclIsKindOf, oclIsTypeOf, oclAsType, and allInstances of a type it does not have is invalid', () => {
    expect(value('self.oclIsKindOf(Person) and self.oclIsTypeOf(Person) and 3.oclIsKindOf(Integer) and 3.5.oclIsKindOf(Real)')).toBe(true)
    expect(value('3.oclIsKindOf(Real) and not 3.5.oclIsKindOf(Integer)')).toBe(true)
    expect(value('self.oclAsType(Integer)')).toBeInstanceOf(OclInvalid)
    expect(value('Order.allInstances()')).toBeInstanceOf(OclInvalid)
  })

  it('evaluates let, if, tuples, enumeration literals and implicit self', () => {
    expect(value('let x : Integer = 3, y = x + 1 in x * y')).toBe(12)
    expect(value('if age > 18 then \'adult\' else \'child\' endif')).toBe('adult')
    expect(value('Tuple{a = 1, b = 2}.b')).toBe(2)
    expect(value('Colour::red = Colour::red and Colour::red <> Colour::blue')).toBe(true)
  })

  it('reads a truth: true and false, or undecided with the reason', () => {
    expect(oclTruth(true)).toEqual({ truth: true })
    expect(oclTruth(false)).toEqual({ truth: false })
    expect(oclTruth(null)).toEqual({ truth: 'undecided', reason: 'it has no value' })
    expect(oclTruth(new OclInvalid('Person has no property \'x\''))).toEqual({ truth: 'undecided', reason: "Person has no property 'x'" })
    expect(oclTruth(3)).toEqual({ truth: 'undecided', reason: 'it is no Boolean but 3' })
  })

  it('adds and compares integers as numbers do, whatever they are (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1000, max: 1000 }), fc.integer({ min: -1000, max: 1000 }), (a, b) => {
        expect(value(`${a} + ${b}`)).toBe(a + b)
        expect(value(`${a} < ${b}`)).toBe(a < b)
        if (b !== 0) expect(value(`(${a}) div (${b})`)).toBe(Math.trunc(a / b))
      }),
    )
  })
})
