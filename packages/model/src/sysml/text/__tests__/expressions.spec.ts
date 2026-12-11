import { describe, expect, it } from 'vitest'
import { failure, nodes, read, term, valueTerm } from './helpers'

// KerML's expressions as SysML v2 writes them (KerML 8.2.5.8): read, kept and written back, not
// evaluated. A term shows how an expression groups: `(+ 1 (* 2 3))`.

describe('operators and their precedence', () => {
  it('groups by precedence, loosest first: ?? implies or xor and equality relation range sum product power', () => {
    expect(valueTerm('a ?? b implies c or d xor e and f == g < h .. i + j * k ** l')).toBe(
      '(?? a (implies b (or c (xor d (and e (== f (< g (.. h (+ i (* j (** k l)))))))))))',
    )
  })

  it('groups operators of one precedence to the left, but powers to the right', () => {
    expect(valueTerm('a - b - c')).toBe('(- (- a b) c)')
    expect(valueTerm('a / b * c % d')).toBe('(% (* (/ a b) c) d)')
    expect(valueTerm('a ** b ^ c')).toBe('(** a (^ b c))')
  })

  it('reads the symbols of the logical operators beside their words', () => {
    expect(valueTerm('a | b & c')).toBe('(| a (& b c))')
    expect(valueTerm('a or b and not c')).toBe('(or a (and b (not c)))')
    expect(valueTerm('a === b !== c != d')).toBe('(!= (!== (=== a b) c) d)')
  })

  it('reads unary operators tighter than a power, and nested', () => {
    expect(valueTerm('-x ** 2')).toBe('(** (- x) 2)')
    expect(valueTerm('not not ~+a')).toBe('(not (not (~ (+ a))))')
  })

  it('reads parentheses, sequences and the empty sequence', () => {
    expect(valueTerm('(a + b) * c')).toBe('(* (Sequence ( (+ a b) )) c)')
    expect(valueTerm('(1, 2, 3,)')).toBe('(Sequence ( 1 , 2 , 3 , ))')
    expect(valueTerm('()')).toBe('(Null ( ))')
    expect(valueTerm('null')).toBe('(Null null)')
  })

  it('reads the conditional expression', () => {
    expect(valueTerm('if a > b ? a else if c ? c else 0')).toBe('(Conditional if (> a b) ? a else (Conditional if c ? c else 0))')
  })

  it('reads classification, casts, metaclassification and extents', () => {
    expect(valueTerm('x istype Car and y hastype Engine')).toBe('(and (istype x Car) (hastype y Engine))')
    expect(valueTerm('x @ Car')).toBe('(@ x Car)')
    expect(valueTerm('x as Car::Sport')).toBe('(as x Car::Sport)')
    expect(valueTerm('x.metadata @@ Safety')).toBe('(@@ (MetadataAccess x . metadata) Safety)')
    expect(valueTerm('x meta SysML::PartUsage')).toBe('(meta x SysML::PartUsage)')
    expect(valueTerm('istype Car')).toBe('(istype Car)')
    expect(valueTerm('all Car')).toBe('(Extent all Car)')
  })
})

describe('primary expressions', () => {
  it('reads literals of every kind', () => {
    expect(['true', 'false', '"text"', '42', '3.14', '.5', '1E3', '6.02e+23', '*'].map(valueTerm)).toEqual([
      'true', 'false', '"text"', '42', '3.14', '.5', '1E3', '6.02e+23', '*',
    ])
  })

  it('reads names, qualified names and names from the root', () => {
    expect(valueTerm("ISQ::mass + 'my value' + $::Top::x")).toBe("(+ (+ ISQ::mass 'my value') $::Top::x)")
  })

  it('reads feature chains, quantities in brackets and indexes', () => {
    expect(valueTerm('car.engine.mass')).toBe('(FeatureChain (FeatureChain car . engine) . mass)')
    expect(valueTerm('1500 [kg]')).toBe('(Bracket 1500 [ kg ])')
    expect(valueTerm('9.81 [m/s^2]')).toBe('(Bracket 9.81 [ (/ m (^ s 2)) ])')
    expect(valueTerm('wheels#(1)')).toBe('(Index wheels # ( 1 ))')
  })

  it('reads invocations with positional and named arguments, constructors and invocations on a chain', () => {
    expect(valueTerm('max(a, b)')).toBe('(Invocation max (ArgumentList ( a , b )))')
    expect(valueTerm('Vector(x = 1, y = 2)')).toBe('(Invocation Vector (ArgumentList ( (NamedArgument x = 1) , (NamedArgument y = 2) )))')
    expect(valueTerm('new Car()')).toBe('(Constructor new Car (ArgumentList ( )))')
    expect(valueTerm('a.b(1)')).toBe('(Invocation (FeatureChain a . b) (ArgumentList ( 1 )))')
  })

  it('reads collect, select and the arrow with a body, a function or arguments', () => {
    expect(valueTerm('wheels.{in w; w.pressure}')).toMatch(/^\(Collect wheels \. \(Body \{/)
    expect(valueTerm('wheels.?{in w; w.flat}')).toMatch(/^\(Select wheels \.\? \(Body \{/)
    expect(valueTerm('xs->forAll{in x; x > 0}')).toMatch(/^\(FunctionOperation xs -> forAll \(Body \{/)
    expect(valueTerm("xs->reduce '+'")).toBe("(FunctionOperation xs -> reduce '+')")
    expect(valueTerm('xs->size()')).toBe('(FunctionOperation xs -> size (ArgumentList ( )))')
  })

  it('reads a body expression with parameters and a result', () => {
    const document = read('calc def C { in xs : Real[*]; xs->collect { in x : Real; x * 2 } }')
    const [body] = nodes(document.root, 'BodyExpression')
    expect(term(nodes(body!, 'ResultExpression')[0]!)).toBe('(Result (* x 2))')
  })
})

describe('expressions in their places', () => {
  it('reads a result expression at the end of a calculation, a constraint, a requirement', () => {
    const document = read(
      'calc def Area { in w : Real; in h : Real; w * h }\nconstraint def Positive { in x : Real; x > 0 }\nrequirement def R { subject s; s.ok }',
    )
    expect(nodes(document.root, 'ResultExpression').map(term)).toEqual(['(Result (* w h))', '(Result (> x 0))', '(Result (FeatureChain s . ok))'])
  })

  it('tells a usage from a result expression that starts with a name', () => {
    const document = read('calc def C { x : Real; y = 1; x }')
    expect(document.elements[0]!.members.map((member) => member.name)).toEqual(['x', 'y'])
    expect(nodes(document.root, 'ResultExpression').map(term)).toEqual(['(Result x)'])
  })

  it('reads expressions in multiplicities, filters, guards, triggers and loops', () => {
    const document = read(
      'part p[n + 1];\npackage P { filter @Safety or istype Part; }\nstate def S { state a; accept when temp > 100 [degC] if armed then a; }\naction def A { for i in 1..n { } }',
    )
    expect(document.print()).toContain('[n + 1]')
    expect(nodes(document.root, 'FilterCondition').map(term)).toEqual(['(FilterCondition (or (@ Safety) (istype Part)))'])
    expect(nodes(document.root, 'TriggerValue').map(term)).toEqual(['(TriggerValue when (> temp (Bracket 100 [ degC ])))'])
    expect(nodes(document.root, 'Guard').map(term)).toEqual(['(Guard if armed)'])
  })

  it('says where an expression is broken', () => {
    expect([failure('attribute x = 1 + ;').line, failure('attribute x = 1 + ;').column]).toEqual([1, 19])
    expect(failure('attribute x = (1, 2;').message).toBe("Expected ')', found ';'.")
    expect(failure('attribute x = a.;').message).toBe("Expected a name after '.', found ';'.")
    expect(failure('attribute x = if a ? b;').message).toBe("Expected 'else', found ';'.")
  })
})
