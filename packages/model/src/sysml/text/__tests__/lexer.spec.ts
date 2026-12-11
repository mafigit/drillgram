import { describe, expect, it } from 'vitest'
import { lexSysml, nameValue, SysmlSyntaxError } from '../index'
import type { SysmlToken } from '../index'

// SysML v2's lexical structure (KerML 8.2.2, based on OMG SysML 2.0): every character of a text
// is in exactly one token, whitespace and notes included, so the parser can keep them all.

const significant = (text: string) =>
  lexSysml(text)
    .filter((token) => token.kind !== 'whitespace' && token.kind !== 'note')
    .map((token) => `${token.kind}:${token.text}`)

const failure = (text: string): SysmlSyntaxError => {
  try {
    lexSysml(text)
  } catch (error) {
    if (error instanceof SysmlSyntaxError) return error
    throw error
  }
  throw new Error(`${text} was read`)
}

describe('lexSysml', () => {
  it('splits a text into keywords, names and symbols, and keeps the whitespace between them', () => {
    const tokens = lexSysml('part def Vehicle :> Thing;\n')
    expect(tokens.map((token) => [token.kind, token.text, token.offset])).toEqual([
      ['keyword', 'part', 0],
      ['whitespace', ' ', 4],
      ['keyword', 'def', 5],
      ['whitespace', ' ', 8],
      ['name', 'Vehicle', 9],
      ['whitespace', ' ', 16],
      ['symbol', ':>', 17],
      ['whitespace', ' ', 19],
      ['name', 'Thing', 20],
      ['symbol', ';', 25],
      ['whitespace', '\n', 26],
    ])
  })

  it('gives every character to exactly one token', () => {
    const text = "package 'P 1' {\r\n  // a note\r\n  attribute x = 1.5e-3 [kg]; //* long\n note */ doc /* text */\n}"
    const tokens = lexSysml(text)
    expect(tokens.map((token) => token.text).join('')).toBe(text)
    let offset = 0
    for (const token of tokens) {
      expect(token.offset).toBe(offset)
      offset += token.text.length
    }
  })

  it('reads the longest symbol first', () => {
    expect(significant(':>> ::> :> :: := : === == => = !== != ** * .? .. . -> @@ @ ?? ?')).toEqual(
      [':>>', '::>', ':>', '::', ':=', ':', '===', '==', '=>', '=', '!==', '!=', '**', '*', '.?', '..', '.', '->', '@@', '@', '??', '?'].map(
        (symbol) => `symbol:${symbol}`,
      ),
    )
    expect(significant('import A::*::**;')).toEqual(['keyword:import', 'name:A', 'symbol:::', 'symbol:*', 'symbol:::', 'symbol:**', 'symbol:;'])
  })

  it('reads the reserved words of SysML as keywords and the others as names', () => {
    expect(significant('use case def type feature')).toEqual(['keyword:use', 'keyword:case', 'keyword:def', 'name:type', 'name:feature'])
  })

  it('reads a name in single quotes, with its escapes, as one name', () => {
    const [token] = lexSysml("'Wheel \\'front\\' 1'")
    expect(token).toMatchObject({ kind: 'name', text: "'Wheel \\'front\\' 1'" })
    expect(nameValue(token!)).toBe("Wheel 'front' 1")
    expect(nameValue({ kind: 'name', text: 'Wheel', offset: 0 })).toBe('Wheel')
    expect(significant("'part'")).toEqual(["name:'part'"])
  })

  it('reads strings with escapes', () => {
    expect(significant('language "plain \\"text\\""')).toEqual(['keyword:language', 'string:"plain \\"text\\""'])
  })

  it('reads integers and reals, and a range between integers', () => {
    expect(significant('1 1.5 .5 1.5e-3 2E10 0.25E+2')).toEqual(['integer:1', 'real:1.5', 'real:.5', 'real:1.5e-3', 'real:2E10', 'real:0.25E+2'])
    expect(significant('[1..5]')).toEqual(['symbol:[', 'integer:1', 'symbol:..', 'integer:5', 'symbol:]'])
    expect(significant('a.b')).toEqual(['name:a', 'symbol:.', 'name:b'])
  })

  it('keeps notes as trivia and regular comments as tokens of their own', () => {
    const tokens = lexSysml('// a note\n//* a long\nnote */ /* a comment */')
    expect(tokens.map((token: SysmlToken) => token.kind)).toEqual(['note', 'whitespace', 'note', 'whitespace', 'comment'])
    expect(tokens[0]!.text).toBe('// a note')
    expect(tokens[2]!.text).toBe('//* a long\nnote */')
  })

  it('says where a comment is not closed, by line and column from 1', () => {
    const error = failure('package P {\n  /* open')
    expect(error).toBeInstanceOf(SysmlSyntaxError)
    expect(error.line).toBe(2)
    expect(error.column).toBe(3)
    expect(error.message).toMatch(/comment/i)
  })

  it('says where an unknown character is, after Windows line ends too', () => {
    const error = failure('package P;\r\npart def A;\r\n  part b ! c;')
    expect([error.line, error.column]).toEqual([3, 10])
    expect(error.message).toContain("'!'")
  })

  it('tells how to write a name with letters outside ASCII', () => {
    const error = failure('part def Gerät;')
    expect([error.line, error.column]).toEqual([1, 13])
    expect(error.message).toMatch(/single quotes/)
  })

  it('says where a string or a quoted name is not closed', () => {
    expect(failure('doc locale "en\n/* x */').line).toBe(1)
    expect(failure("part 'open\n;").message).toMatch(/quote/)
  })
})
