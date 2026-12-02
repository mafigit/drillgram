import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { oclProblemText, parseOcl, parseOclExpression } from '../ocl'
import type { OclDocument, OclExpression } from '../ocl'

// OCL 2.4's concrete syntax, as far as constraints need it (UML 10/15): our own parser on
// Chevrotain. What does not parse says where, by line and column, as a person counts them.

const document = (text: string): OclDocument => {
  const parsed = parseOcl(text)
  if (!parsed.ok) throw new Error(oclProblemText(parsed.error))
  return parsed.value
}
const expression = (text: string): OclExpression => {
  const parsed = parseOclExpression(text)
  if (!parsed.ok) throw new Error(oclProblemText(parsed.error))
  return parsed.value
}
const problem = (text: string) => {
  const parsed = parseOcl(text)
  if (parsed.ok) throw new Error(`${text} parsed`)
  return parsed.error
}

describe('parseOcl', () => {
  it('reads an invariant without a context: the context is the element the constraint is on', () => {
    const parsed = document('inv: self.age >= 0')
    expect(parsed.contexts).toHaveLength(1)
    const [context] = parsed.contexts
    expect(context!.classifier).toBeUndefined()
    expect(context!.clauses.map(({ kind, name, source }) => ({ kind, name, source }))).toEqual([{ kind: 'inv', name: undefined, source: 'self.age >= 0' }])
    expect(context!.clauses[0]!.expression).toMatchObject({ node: 'binary', op: '>=', left: { node: 'property', name: 'age', source: { node: 'variable', name: 'self' } }, right: { node: 'literal', value: 0 } })
  })

  it('reads a classifier context with named invariants, an operation with its pre- and postconditions, and a derived property', () => {
    const parsed = document(`
      context Person
        inv adult: self.age >= 18
        inv: self.name <> ''
      context Person::grow(years : Integer) : Integer
        pre positive: years > 0
        post: result = self.age@pre + years
      context Person::isAdult : Boolean
        derive: self.age >= 18`)
    expect(parsed.contexts.map((c) => ({ classifier: c.classifier, operation: c.operation, property: c.property, clauses: c.clauses.map((k) => `${k.kind} ${k.name ?? '-'}: ${k.source}`) }))).toEqual([
      { classifier: 'Person', operation: undefined, property: undefined, clauses: ['inv adult: self.age >= 18', "inv -: self.name <> ''"] },
      {
        classifier: 'Person',
        operation: { name: 'grow', parameters: [{ name: 'years', type: 'Integer' }], returnType: 'Integer' },
        property: undefined,
        clauses: ['pre positive: years > 0', 'post -: result = self.age@pre + years'],
      },
      { classifier: 'Person', operation: undefined, property: { name: 'isAdult', type: 'Boolean' }, clauses: ['derive -: self.age >= 18'] },
    ])
  })

  it('reads a context in a package path: Shop::Order', () => {
    expect(document('context Shop::Order inv: self.total >= 0').contexts[0]!.classifier).toBe('Order')
  })

  it('binds as OCL does: implies loosest, then or and xor, and, comparison, sums, products, unary', () => {
    expect(expression('a implies b or c and not d = 1 + 2 * -3')).toMatchObject({
      node: 'binary',
      op: 'implies',
      right: {
        node: 'binary',
        op: 'or',
        // not binds tighter than =: (not d) = …, as OCL 2.4 (9.3.2) has it.
        right: { node: 'binary', op: 'and', right: { node: 'binary', op: '=', left: { node: 'unary', op: 'not' }, right: { node: 'binary', op: '+', right: { node: 'binary', op: '*', right: { node: 'unary', op: '-' } } } } },
      },
    })
  })

  it('reads collections, iterators, iterate, let, if, tuples, enumeration literals and allInstances', () => {
    expect(expression('Set{1, 2..4}')).toMatchObject({ node: 'collection', kind: 'Set', items: [{ item: { value: 1 } }, { from: { value: 2 }, to: { value: 4 } }] })
    expect(expression('self.orders->forAll(o1, o2 | o1 <> o2)')).toMatchObject({ node: 'iterator', name: 'forAll', variables: [{ name: 'o1' }, { name: 'o2' }] })
    expect(expression('self.orders->select(total > 0)')).toMatchObject({ node: 'iterator', name: 'select', variables: [] })
    expect(expression('self.orders->size()')).toMatchObject({ node: 'arrow', name: 'size', args: [] })
    expect(expression('Sequence{1, 2}->iterate(i; sum : Integer = 0 | sum + i)')).toMatchObject({ node: 'iterator', name: 'iterate', variables: [{ name: 'i' }], accumulator: { name: 'sum', type: 'Integer', init: { value: 0 } } })
    expect(expression('let x : Integer = 3, y = 4 in x + y')).toMatchObject({ node: 'let', variables: [{ name: 'x', type: 'Integer' }, { name: 'y' }] })
    expect(expression('if a then 1 else 2 endif')).toMatchObject({ node: 'if' })
    expect(expression('Tuple{name = \'Ann\', age : Integer = 3}.age')).toMatchObject({ node: 'property', name: 'age', source: { node: 'tuple' } })
    expect(expression('self.colour = Colour::red')).toMatchObject({ right: { node: 'enum', path: ['Colour', 'red'] } })
    expect(expression('Person.allInstances()->size()')).toMatchObject({ node: 'arrow', source: { node: 'call', name: 'allInstances', source: { node: 'variable', name: 'Person' } } })
    expect(expression('7 div 2 + 7 mod 2')).toMatchObject({ node: 'binary', op: '+', left: { op: 'div' }, right: { op: 'mod' } })
    expect(expression('1.5e2 > 3.25 and \'it\'\'s\' <> null and x.oclIsUndefined()')).toMatchObject({ left: { left: { left: { value: 150 }, right: { value: 3.25 } }, right: { left: { value: "it's" } } } })
    expect(expression('-- a comment\nself.age /* and another */ > 1')).toMatchObject({ node: 'binary', op: '>' })
  })

  it('says where a text does not parse, by line and column from 1, and what it expected there', () => {
    expect(problem('inv: self.age >=')).toMatchObject({ line: 1, column: 17 })
    expect(problem('inv: self.age >=').message).toMatch(/the end/)
    expect(problem('inv: self.age >== 0')).toMatchObject({ line: 1, column: 17 })
    expect(problem('inv: self.age # 3')).toMatchObject({ line: 1, column: 15 })
    expect(problem('context Person\ninv x self.age')).toMatchObject({ line: 2, column: 7 })
    expect(problem('inv: (self.age > 3')).toMatchObject({ line: 1, column: 19 })
    expect(problem('')).toMatchObject({ line: 1, column: 1 })
    expect(oclProblemText(problem('inv: self.age >='))).toMatch(/^line 1, column 17: /)
  })

  it('never throws, whatever it is given', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (text) => {
        const parsed = parseOcl(text)
        if (!parsed.ok) {
          expect(parsed.error.line).toBeGreaterThanOrEqual(1)
          expect(parsed.error.column).toBeGreaterThanOrEqual(1)
        }
      }),
    )
  })
})
