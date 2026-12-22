import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { isOperationText, parseAttribute, parseOperation, printAttribute, printOperation, tidyAttribute, tidyOperation } from '../index'
import type { UmlAttribute, UmlOperation } from '../index'

describe('attributes as UML writes them', () => {
  it.each<[string, UmlAttribute]>([
    ['id', { name: 'id' }],
    ['-id: UUID', { name: 'id', type: 'UUID', visibility: 'private' }],
    ['+ total : Money [0..1] = 0', { name: 'total', type: 'Money', visibility: 'public', multiplicity: '0..1', defaultValue: '0' }],
    ['#/age: Integer {readOnly}', { name: 'age', type: 'Integer', visibility: 'protected', isDerived: true, isReadOnly: true }],
    ['{static} ~count: int', { name: 'count', type: 'int', visibility: 'package', isStatic: true }],
    ['lines: Map<String, Line> [*]', { name: 'lines', type: 'Map<String, Line>', multiplicity: '*' }],
    ['tags: String[]', { name: 'tags', type: 'String[]' }],
  ])('reads %j', (text, attribute) => {
    expect(parseAttribute(text)).toEqual(attribute)
  })

  it.each(['', '  ', 'place()', 'two words', ': String'])('reads no attribute in %j', (text) => {
    expect(parseAttribute(text)).toBeUndefined()
  })

  it('reads Mermaid\'s way: the type first, $ for static, ~T~ for parameters', () => {
    expect(parseAttribute('+String owner', { mermaid: true })).toEqual({ name: 'owner', type: 'String', visibility: 'public' })
    expect(parseAttribute('-List~Item~ items$', { mermaid: true })).toEqual({ name: 'items', type: 'List<Item>', visibility: 'private', isStatic: true })
    expect(parseAttribute('+lines : Line[1..*]', { mermaid: true })).toEqual({ name: 'lines', type: 'Line', visibility: 'public', multiplicity: '1..*' })
  })

  it('writes them as UML does, with or without the marks a card draws instead', () => {
    const count: UmlAttribute = { name: 'count', type: 'int', visibility: 'private', isStatic: true, multiplicity: '0..1', defaultValue: '0', isReadOnly: true }
    expect(printAttribute(count)).toBe('{static} -count: int [0..1] = 0 {readOnly}')
    expect(printAttribute(count, { marks: false })).toBe('-count: int [0..1] = 0 {readOnly}')
    expect(printAttribute({ name: 'age', isDerived: true, visibility: 'public' })).toBe('+/age')
  })
})

describe('operations as UML writes them', () => {
  it.each<[string, UmlOperation]>([
    ['place()', { name: 'place' }],
    ['+place(items: Item [1..*], inout note: String = none): Boolean {query}', {
      name: 'place',
      visibility: 'public',
      parameters: [{ name: 'items', type: 'Item', multiplicity: '1..*' }, { name: 'note', type: 'String', direction: 'inout', defaultValue: 'none' }],
      returnType: 'Boolean',
      isQuery: true,
    }],
    // A direction stands before a name: a parameter may be called `in` itself.
    ['f(in, out : A, inout = 3, in [2], out in: B)', {
      name: 'f',
      parameters: [{ name: 'in' }, { name: 'out', type: 'A' }, { name: 'inout', defaultValue: '3' }, { name: 'in', multiplicity: '2' }, { name: 'in', type: 'B', direction: 'out' }],
    }],
    ['{abstract} #total(): Money', { name: 'total', visibility: 'protected', returnType: 'Money', isAbstract: true }],
    ['{static} {abstract} make(m: Map<K, V>)', { name: 'make', parameters: [{ name: 'm', type: 'Map<K, V>' }], isStatic: true, isAbstract: true }],
  ])('reads %j', (text, operation) => {
    expect(parseOperation(text)).toEqual(operation)
  })

  it.each(['', 'total: Money', '(x)', 'place(', 'two words()', 'place() Boolean'])('reads no operation in %j', (text) => {
    expect(parseOperation(text)).toBeUndefined()
  })

  it('reads Mermaid\'s way: the return type after the bracket, $ static, * abstract', () => {
    expect(parseOperation('+isEmpty() bool', { mermaid: true })).toEqual({ name: 'isEmpty', visibility: 'public', returnType: 'bool' })
    expect(parseOperation('+deposit(int amount)$ List~Line~', { mermaid: true })).toEqual({
      name: 'deposit', visibility: 'public', parameters: [{ name: 'amount', type: 'int' }], returnType: 'List<Line>', isStatic: true,
    })
    expect(parseOperation('someAbstractMethod() int*', { mermaid: true })).toEqual({ name: 'someAbstractMethod', returnType: 'int', isAbstract: true })
  })

  it('tells an operation from an attribute', () => {
    expect(isOperationText('+place(): Boolean')).toBe(true)
    expect(isOperationText('size: int = max(1, 2)')).toBe(false)
    expect(isOperationText('-id: UUID')).toBe(false)
  })

  it('writes them as UML does', () => {
    expect(printOperation({ name: 'total', visibility: 'protected', returnType: 'Money', isAbstract: true })).toBe('{abstract} #total(): Money')
    expect(printOperation({ name: 'total', visibility: 'protected', returnType: 'Money', isAbstract: true }, { marks: false })).toBe('#total(): Money')
    expect(printOperation({ name: 'place', parameters: [{ name: 'x', direction: 'out', type: 'T', multiplicity: '*' }], isQuery: true })).toBe('place(out x: T [*]) {query}')
  })
})

describe('reading back what is written (property)', () => {
  const word = fc.stringMatching(/^[A-Za-z_][A-Za-z0-9_]{0,8}$/)
  const type = fc.oneof(word, fc.tuple(word, word).map(([a, b]) => `${a}<${b}>`), word.map((a) => `${a}[]`))
  const multiplicity = fc.constantFrom('1', '*', '0..1', '1..*', '2..5')
  const visibility = fc.constantFrom('public', 'private', 'protected', 'package' as const)
  const flag = fc.option(fc.constant(true as const), { nil: undefined })
  const attribute = fc
    .record(
      { name: word, type, visibility, multiplicity, defaultValue: fc.oneof(word, fc.constantFrom('0', '"none"', '1.5')), isStatic: flag, isReadOnly: flag, isDerived: flag },
      { requiredKeys: ['name'] },
    )
    .map((value) => tidyAttribute(value)!)
  const parameter = fc.record(
    { name: fc.oneof(word, fc.constantFrom('in', 'out', 'inout')), type, direction: fc.constantFrom('in', 'out', 'inout' as const), multiplicity, defaultValue: word },
    { requiredKeys: ['name'] },
  )
  const operation = fc
    .record(
      { name: word, parameters: fc.array(parameter, { maxLength: 3 }), returnType: type, visibility, isStatic: flag, isAbstract: flag, isQuery: flag },
      { requiredKeys: ['name'] },
    )
    .map((value) => tidyOperation(value)!)

  it('attributes', () => {
    fc.assert(fc.property(attribute, (a) => {
      expect(parseAttribute(printAttribute(a))).toEqual(a)
    }))
  })

  it('operations', () => {
    fc.assert(fc.property(operation, (o) => {
      expect(parseOperation(printOperation(o))).toEqual(o)
    }))
  })

  // Any name a feature can have (one line, trimmed, as the model keeps it): spaces, brackets,
  // quotes, a sign at its start. Written `quoted`, it stands in double quotes where it would not
  // read back plain, and is read back whole.
  const anyName = fc
    .string({ minLength: 1, maxLength: 12, unit: fc.constantFrom('a', 'Z', '_', '1', ' ', '(', ')', '[', ']', '{', '}', '<', '>', ':', '=', ',', '"', '\\', '+', '-', '#', '~', '/', '$', '*', 'ä', "'") })
    .map((name) => name.trim())
    .filter((name) => name !== '')

  it('attributes of any name, in quotes where they need them', () => {
    fc.assert(fc.property(attribute, anyName, (a, name) => {
      const named = { ...a, name }
      expect(parseAttribute(printAttribute(named, { quoted: true }))).toEqual(named)
    }))
  })

  it('operations and parameters of any name, in quotes where they need them', () => {
    fc.assert(fc.property(operation, anyName, anyName, (o, name, parameter) => {
      const named = { ...o, name, ...(o.parameters && { parameters: o.parameters.map((p, at) => (at === 0 ? { ...p, name: parameter } : p)) }) }
      expect(parseOperation(printOperation(named, { quoted: true }))).toEqual(named)
    }))
  })
})

describe('a name that does not read back plain', () => {
  it('is written in double quotes, a quote and a backslash in it escaped', () => {
    expect(printAttribute({ name: 'first name', type: 'String', visibility: 'public' }, { quoted: true })).toBe('+"first name": String')
    expect(printAttribute({ name: 'say "hi" \\o/' }, { quoted: true })).toBe('"say \\"hi\\" \\\\o/"')
    expect(printOperation({ name: 'place order', parameters: [{ name: 'the items', type: 'Item' }] }, { quoted: true })).toBe('"place order"("the items": Item)')
  })

  it('stays plain when it reads back plain, and on a card', () => {
    expect(printAttribute({ name: 'total', type: 'Money' }, { quoted: true })).toBe('total: Money')
    expect(printAttribute({ name: 'größe', type: 'Money' }, { quoted: true })).toBe('größe: Money')
    expect(printAttribute({ name: 'first name', type: 'String' })).toBe('first name: String')
  })

  it('is read in quotes', () => {
    expect(parseAttribute('-"first name": String [0..1]')).toEqual({ name: 'first name', type: 'String', visibility: 'private', multiplicity: '0..1' })
    expect(parseOperation('+"a(b)"("x: y": T): R')).toEqual({ name: 'a(b)', visibility: 'public', parameters: [{ name: 'x: y', type: 'T' }], returnType: 'R' })
    expect(isOperationText('"a(b)": T')).toBe(false)
    expect(isOperationText('"a(b)"(): T')).toBe(true)
  })
})

describe("Mermaid's type parameters", () => {
  it('reads them nested and with more than one', () => {
    expect(parseAttribute('+List~List~int~~ rows', { mermaid: true })).toEqual({ name: 'rows', type: 'List<List<int>>', visibility: 'public' })
    expect(parseAttribute('+Map~string, int~ counts', { mermaid: true })).toEqual({ name: 'counts', type: 'Map<string, int>', visibility: 'public' })
    expect(parseOperation('+lookup(Map~string, List~int~~ table) List~int~', { mermaid: true })).toEqual({
      name: 'lookup',
      parameters: [{ name: 'table', type: 'Map<string, List<int>>' }],
      returnType: 'List<int>',
      visibility: 'public',
    })
  })
})
