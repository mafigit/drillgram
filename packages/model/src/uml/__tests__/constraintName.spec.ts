import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { constraintName } from '../constraint'
import { parseOcl } from '../ocl'

// A constraint is named off its words (constraint.ts), not by the parser, which the page loads only
// when a constraint is checked (J72). For every text the parser reads, the name is the parser's:
// the name of the first clause that has one, a definition's what it defines.

/** The name the parser gives a text it reads; `undefined` for one it does not read. */
function parsersName(text: string): string | null | undefined {
  const parsed = parseOcl(text)
  if (!parsed.ok) return undefined
  return parsed.value.contexts.flatMap((context) => context.clauses).find((clause) => clause.name !== undefined)?.name ?? null
}

const line = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 80)

describe('the name of a constraint', () => {
  it('is the first named clause, a definition what it defines, else the text on one line', () => {
    expect(constraintName('context Person inv adult: self.age >= 18')).toBe('adult')
    expect(constraintName('context Order def: total : Integer = 0')).toBe('total')
    expect(constraintName("inv: self.name <> 'inv fake: x'\ninv real: true")).toBe('real')
    expect(constraintName('-- inv commented: x\ninv: true')).toBe('-- inv commented: x inv: true')
    expect(constraintName('context C::op() : Integer post done: result = self.n@pre + 1')).toBe('done')
    expect(constraintName("inv _'odd name': true")).toBe('odd name')
    expect(constraintName('inv:\n  self.age >= 0')).toBe('inv: self.age >= 0')
  })

  it('is the parser\'s for every text it reads (property)', () => {
    const name = fc.constantFrom('adult', 'ok', "_'two words'", 'inventory', 'definitely', 'pre2')
    const expression = fc.constantFrom('true', 'self.age >= 0', "self.name <> 'inv x: y'", 'self.n@pre + 1', 'self.items->forAll(i | i.price > 0)', '1 /* inv c: d */ + 2', 'Set{1, 2}->size() = 2')
    const clause = fc.oneof(
      fc.tuple(fc.constantFrom('inv', 'pre', 'post', 'body', 'derive', 'init'), fc.option(name, { nil: undefined }), expression).map(([kind, named, body]) => `${kind}${named ? ` ${named}` : ''}: ${body}`),
      fc.tuple(fc.option(name, { nil: undefined }), name, expression).map(([named, defined, body]) => `def${named ? ` ${named}` : ''}: ${defined} : Integer = ${body}`),
    )
    const context = fc.constantFrom('', 'context Person ', 'context Order::total : Integer ', 'context Shop::pay(amount : Integer) : Boolean ', 'context p : Person ')
    const comment = fc.constantFrom('', '-- inv hidden: x\n', '/* def no: n : Integer = 1 */ ')
    fc.assert(
      fc.property(context, fc.array(clause, { minLength: 1, maxLength: 3 }), comment, (head, clauses, said) => {
        const text = `${said}${head}${clauses.join('\n')}`
        const parsed = parsersName(text)
        fc.pre(parsed !== undefined)
        expect(constraintName(text)).toBe(parsed ?? (line(text) || 'Constraint'))
      }),
      { numRuns: 400 },
    )
  })
})
