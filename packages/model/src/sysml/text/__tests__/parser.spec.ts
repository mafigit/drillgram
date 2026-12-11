import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { parseSysml, parseSysmlTree, printSysml, SysmlSyntaxError, sysmlProblemText, sysmlTokens } from '../index'
import { failure, outline, read } from './helpers'

// The tree keeps every character of the text: printing an untouched tree gives the text back byte
// for byte (SysML 2/10, for the writer of SysML 3/10). What does not read says where, in words.

describe('a lossless tree', () => {
  it('prints back the empty text, a text of notes only and one of whitespace only', () => {
    for (const text of ['', '// only a note', '\n\n  \t\f\n', '//* a long\nnote */']) {
      expect(read(text).elements).toEqual([])
    }
  })

  it('prints back Windows and old Mac line ends, tabs, a byte order mark and notes between any two tokens', () => {
    const text = '﻿package//*a*/P\r\n{\r\tpart//x\n def /**/\r\n//*b*/A\t:>//y\nB  ;\r}'
    // `/**/` is a comment, an element of its own: here in the middle of a definition it does not read.
    expect(() => parseSysml(text)).toThrow(SysmlSyntaxError)
    const fine = text.replace('/**/', '//*c*/')
    expect(outline(read(fine))).toEqual(['Package P', '  PartDefinition A'])
  })

  it('puts every token in the tree once, in order, and trivia outside the nodes it surrounds', () => {
    const text = '  package P { // note\n  part def A; }  \n'
    const root = parseSysmlTree(text)
    const tokens = sysmlTokens(root)
    expect(tokens.map((token) => token.text).join('')).toBe(text)
    const pkg = root.children.find((child) => !('text' in child))!
    expect(printSysml(pkg)).toBe('package P { // note\n  part def A; }')
    expect([root.children[0], root.children[root.children.length - 1]]).toEqual([
      { kind: 'whitespace', text: '  ', offset: 0 },
      { kind: 'whitespace', text: '  \n', offset: 37 },
    ])
  })
})

describe('syntax errors', () => {
  it('says what it expected and what it found, at the line and the column of what it found', () => {
    const error = failure('package P {\n  part def A\n  part def B;\n}')
    expect([error.line, error.column]).toEqual([3, 3])
    expect(error.message).toBe("Expected ';' or a body in '{ }', found 'part'.")
    expect(sysmlProblemText(error)).toBe("Line 3, column 3: Expected ';' or a body in '{ }', found 'part'.")
  })

  it('says where the body that is not closed opens', () => {
    const error = failure('package P {\n  part def A {\n    part b;\n')
    expect(error.message).toBe("Expected '}' to close the '{' at line 2, column 14, found the end of the text.")
    expect([error.line, error.column]).toEqual([4, 1])
  })

  it('names a token that cannot start a member', () => {
    expect(failure('package P { } }').message).toBe("Expected a member: a package, a definition, a usage, an import or a comment, found '}'.")
    expect(failure('part def A :> ;').message).toBe("Expected a name, found ';'.")
    expect(failure('use def X;').message).toBe("Expected 'case' after 'use'.")
    expect(failure('part p : part;').message).toBe("Expected a name, found 'part'.")
  })

  it('gives the error of the lexer the same way', () => {
    const error = failure('part def A {\n  attribute x = 1 ! 2;\n}')
    expect([error.line, error.column, error.message]).toEqual([2, 19, "Unexpected character '!'."])
  })
})

// A generator of SysML v2 texts from the grammar, with trivia of every kind between any two tokens.
const names = fc.constantFrom('a', 'b', 'Car', 'engine', 'x1', "'Front Wheel'", "'a\\'b'")
const qualified = fc.array(names, { minLength: 1, maxLength: 3 }).map((parts) => parts.flatMap((part, index) => (index === 0 ? [part] : ['::', part])))
const chain = fc.array(qualified, { minLength: 1, maxLength: 3 }).map((parts) => parts.flatMap((part, index) => (index === 0 ? part : ['.', ...part])))

const { expression } = fc.letrec<{ expression: string[] }>((tie) => ({
  expression: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.constantFrom<string[]>(['1'], ['2.5'], ['"s"'], ['true'], ['null'], ['*'], ['.5'], ['1e3']),
    chain,
    fc.tuple(tie('expression'), fc.constantFrom('+', '-', '*', '/', '**', '==', '<', 'and', 'or', 'xor', 'implies', '??', '..', '|', '&', '%', '^', '!='), tie('expression')).map(([l, op, r]) => [...l, op, ...r]),
    fc.tuple(fc.constantFrom('-', 'not', '~', '+'), tie('expression')).map(([op, e]) => [op, ...e]),
    tie('expression').map((e) => ['(', ...e, ')']),
    fc.tuple(tie('expression'), tie('expression')).map(([a, b]) => ['(', ...a, ',', ...b, ')']),
    fc.tuple(qualified, fc.array(tie('expression'), { maxLength: 2 })).map(([f, args]) => [...f, '(', ...args.flatMap((arg, i) => (i === 0 ? arg : [',', ...arg])), ')']),
    fc.tuple(tie('expression'), qualified).map(([e, unit]) => [...e, '[', ...unit, ']']),
    fc.tuple(tie('expression'), tie('expression'), tie('expression')).map(([c, a, b]) => ['(', 'if', ...c, '?', ...a, 'else', ...b, ')']),
    // A classification binds looser than a sum, and its right side is a type: in parentheses, so a sum can go on.
    fc.tuple(tie('expression'), fc.constantFrom('istype', 'hastype', 'as', '@'), qualified).map(([e, op, t]) => ['(', ...e, op, ...t, ')']),
    fc.tuple(chain, fc.constantFrom('forAll', 'collect')).map(([c, f]) => [...c, '->', f, '{', 'in', 'x', ';', 'x', '}']),
  ),
}))

const multiplicity = fc.constantFrom<string[]>(['[', '1', ']'], ['[', '0', '..', '*', ']'], ['[', 'n', ']'])
const typing = fc.tuple(fc.constantFrom(':', ':>', ':>>', '::>'), chain).map(([op, target]) => [op, ...target])
const usageKeyword = fc.constantFrom<string[]>(['part'], ['attribute'], ['item'], ['port'], ['ref'], ['action'], ['state'], ['occurrence'], ['in', 'item'], ['abstract', 'part'])
const definitionKeyword = fc.constantFrom('part', 'attribute', 'item', 'port', 'action', 'state', 'connection', 'requirement', 'calc', 'enum')

const { member } = fc.letrec<{ member: string[]; body: string[] }>((tie) => ({
  body: fc.oneof(
    { depthSize: 'small' },
    fc.constant<string[]>([';']),
    fc.array(tie('member'), { maxLength: 3 }).map((members) => ['{', ...members.flat(), '}']),
  ),
  member: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.tuple(usageKeyword, names, fc.option(typing, { nil: [] }), fc.option(multiplicity, { nil: [] }), fc.option(expression, { nil: undefined }), tie('body')).map(
      ([keyword, name, type, mult, value, body]) => [...keyword, name, ...type, ...mult, ...(value ? ['=', ...value, ';'] : body)],
    ),
    fc.tuple(definitionKeyword, names, fc.option(qualified, { nil: undefined }), tie('body')).map(([keyword, name, general, body]) => [
      keyword,
      'def',
      name,
      ...(general ? [':>', ...general] : []),
      ...body,
    ]),
    fc.tuple(names, tie('body')).map(([name, body]) => ['package', name, ...body]),
    fc.tuple(qualified, fc.constantFrom<string[]>([], ['::', '*'], ['::', '**'], ['::', '*', '::', '**'])).map(([target, star]) => ['private', 'import', ...target, ...star, ';']),
    fc.tuple(names, qualified).map(([name, target]) => ['alias', name, 'for', ...target, ';']),
    fc.constantFrom<string[]>(['/* a comment */'], ['doc', '/* doc */'], ['comment', 'c', 'about', 'a', '/* about */'], ['@', 'Safety', ';'], ['#', 'Safety', 'part', 'p', ';']),
    fc.tuple(chain, chain).map(([a, b]) => ['connect', ...a, 'to', ...b, ';']),
    fc.tuple(chain, chain).map(([a, b]) => ['flow', 'of', 'Fuel', 'from', ...a, 'to', ...b, ';']),
    fc.tuple(names, names).map(([a, b]) => ['first', a, 'then', b, ';']),
    fc.tuple(names, expression, names).map(([a, guard, b]) => ['transition', 'first', a, 'accept', 'Sig', 'if', ...guard, 'then', b, ';']),
    fc.tuple(names, fc.array(tie('member'), { maxLength: 2 }), expression).map(([name, members, result]) => ['calc', 'def', name, '{', ...members.flat(), ...result, '}']),
    fc.tuple(expression, names).map(([value, target]) => ['assign', target, ':=', ...value, ';']),
  ),
}))

const trivia = fc.constantFrom(' ', '\n', '\r\n', '\t', '  ', ' // a note\n', '//* a\nnote */', '\n\n', ' \f')
const text = fc.tuple(fc.array(member, { maxLength: 4 }), fc.array(trivia, { minLength: 1, maxLength: 64 })).map(([members, separators]) => {
  const tokens = members.flat()
  // `/` and a note right after it would be read as `///`, one note: a space between them, as a person would write.
  const separator = (token: string, i: number) => {
    const chosen = separators[i % separators.length]!
    return token === '/' && chosen.startsWith('/') ? ` ${chosen}` : chosen
  }
  return { tokens, text: tokens.map((token, i) => token + separator(token, i)).join('') }
})

describe('properties', () => {
  it('prints back every generated text byte for byte', () => {
    fc.assert(
      fc.property(text, ({ text }) => {
        expect(parseSysml(text).print()).toBe(text)
      }),
      { numRuns: 300 },
    )
  })

  it('reads the same elements whatever the whitespace and the notes between the tokens', () => {
    fc.assert(
      fc.property(text, ({ tokens, text }) => {
        expect(outline(parseSysml(text))).toEqual(outline(parseSysml(tokens.join(' '))))
      }),
      { numRuns: 150 },
    )
  })

  it('throws nothing but a syntax error, on any text and on generated texts cut or changed anywhere', () => {
    const cut = fc.tuple(text, fc.nat(), fc.nat(), fc.constantFrom('', ';', '}', '{', 'part', '.', '::', '"', "'", '/*', '[')).map(
      ([{ text }, at, length, insert]) => {
        const start = at % (text.length + 1)
        return text.slice(0, start) + insert + text.slice(start + (length % 8))
      },
    )
    fc.assert(
      fc.property(fc.oneof(fc.string({ maxLength: 60 }), cut), (input) => {
        try {
          expect(parseSysml(input).print()).toBe(input)
        } catch (error) {
          if (!(error instanceof SysmlSyntaxError)) throw error
          expect(error.line).toBeGreaterThanOrEqual(1)
          expect(error.column).toBeGreaterThanOrEqual(1)
          expect(error.offset).toBeLessThanOrEqual(input.length)
        }
      }),
      { numRuns: 400 },
    )
  })
})
