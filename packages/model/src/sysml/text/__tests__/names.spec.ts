import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { element, read } from './helpers'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReferenceRole } from '../index'

// Names resolve within one file (KerML 8.2.3.5): owned and inherited members, aliases and
// imports, outward through the namespaces around a name. A name the file does not have, one of
// the standard library say, stays a reference as written.

const target = (document: SysmlTextDocument, owner: SysmlTextElement, role: SysmlTextReferenceRole, index = 0) => {
  const reference = owner.references.filter((candidate) => candidate.role === role)[index]
  if (reference === undefined) throw new Error(`no ${role} on ${owner.qualifiedName}`)
  return document.resolve(reference)?.qualifiedName ?? '(unresolved)'
}

describe('name resolution', () => {
  it('finds a sibling, a member of a namespace around it, and a qualified name', () => {
    const document = read(
      [
        'package Vehicles {',
        '  part def Engine;',
        '  package Parts { part def Wheel; }',
        '  part def Car {',
        '    part engine : Engine;',
        '    part wheels : Parts::Wheel[4];',
        '    part spare : Vehicles::Parts::Wheel;',
        '  }',
        '}',
      ].join('\n'),
    )
    expect(target(document, element(document, 'Vehicles::Car::engine'), 'typing')).toBe('Vehicles::Engine')
    expect(target(document, element(document, 'Vehicles::Car::wheels'), 'typing')).toBe('Vehicles::Parts::Wheel')
    expect(target(document, element(document, 'Vehicles::Car::spare'), 'typing')).toBe('Vehicles::Parts::Wheel')
  })

  it('leaves names it cannot find as written: the standard library is not bundled', () => {
    const document = read('package P {\n  private import ScalarValues::*;\n  attribute def Mass :> ISQ::MassValue;\n  attribute m : Real;\n}')
    const mass = element(document, 'P::Mass')
    expect(target(document, mass, 'specialization')).toBe('(unresolved)')
    expect(mass.references[0]!.text).toBe('ISQ::MassValue')
    expect(target(document, element(document, 'P::m'), 'typing')).toBe('(unresolved)')
  })

  it('finds members through imports of one member, of all members and recursively', () => {
    const document = read(
      [
        'package Lib {',
        '  part def Engine;',
        '  package Deep { package Deeper { part def Gear; } }',
        '}',
        'package Use {',
        '  private import Lib::Engine;',
        '  import Lib::Deep::**;',
        '  part e : Engine;',
        '  part g : Gear;',
        '}',
        'package All {',
        '  import Lib::*;',
        '  part e : Engine;',
        '  part d : Deep::Deeper::Gear;',
        '}',
      ].join('\n'),
    )
    expect(target(document, element(document, 'Use::e'), 'typing')).toBe('Lib::Engine')
    expect(target(document, element(document, 'Use::g'), 'typing')).toBe('Lib::Deep::Deeper::Gear')
    expect(target(document, element(document, 'All::e'), 'typing')).toBe('Lib::Engine')
    expect(target(document, element(document, 'All::d'), 'typing')).toBe('Lib::Deep::Deeper::Gear')
  })

  it('finds members through aliases, by name and by short name', () => {
    const document = read('package P {\n  part def <V> Vehicle;\n  alias Car for Vehicle;\n  part a : Car;\n  part b : V;\n}')
    expect(target(document, element(document, 'P::a'), 'typing')).toBe('P::Vehicle')
    expect(target(document, element(document, 'P::b'), 'typing')).toBe('P::Vehicle')
  })

  it('finds inherited members: a redefinition, a subsetting, and a feature chain through types', () => {
    const document = read(
      [
        'part def Engine { attribute mass : Real; }',
        'part def Vehicle { part engine : Engine; attribute mass : Real; }',
        'part def Car :> Vehicle {',
        '  :>> mass = 1200;',
        '  part v8 :> engine;',
        '  attribute engineMass = engine.mass;',
        '}',
        'part car : Car { attribute m :> engine.mass; }',
      ].join('\n'),
    )
    const [redefinition] = element(document, 'Car').members
    expect(target(document, redefinition!, 'redefinition')).toBe('Vehicle::mass')
    expect(target(document, element(document, 'Car::v8'), 'subsetting')).toBe('Vehicle::engine')
    expect(target(document, element(document, 'Car::engineMass'), 'expression')).toBe('Engine::mass')
    expect(target(document, element(document, 'car::m'), 'subsetting')).toBe('Engine::mass')
  })

  it('resolves every step of a feature chain in an expression, as far as the file knows the types', () => {
    const document = read(
      [
        'part def Engine { attribute mass : Real; }',
        'part def Car {',
        '  part engine : Engine;',
        '  attribute m = engine.mass * 2;',
        '  attribute n = engine.mass.value + f(engine).x;',
        '}',
      ].join('\n'),
    )
    const [chain] = element(document, 'Car::m').references
    expect(chain).toMatchObject({ role: 'expression', text: 'engine.mass', path: [['engine'], ['mass']] })
    expect(document.resolve(chain!)?.qualifiedName).toBe('Engine::mass')
    const [deeper, invoked, argument] = element(document, 'Car::n').references
    expect([deeper!.text, invoked!.text, argument!.text]).toEqual(['engine.mass.value', 'f', 'engine'])
    expect(document.resolveSteps(deeper!).map((step) => step?.qualifiedName)).toEqual(['Car::engine', 'Engine::mass', undefined])
    expect(document.resolve(deeper!)).toBeUndefined()
  })

  it('finds a member by the name of what it redefines', () => {
    const document = read('part def A { attribute x; }\npart def B :> A { :>> x : Real; attribute y = x; }')
    const [x] = element(document, 'B').members
    expect([x!.name, x!.effectiveName]).toEqual([undefined, 'x'])
    expect(document.resolve(element(document, 'B::y').references[0]!)).toBe(x)
  })

  it('finds a usage of no name of its own by the name of what it stands for (SysML 2.0, 8.3: namingFeature)', () => {
    /** What `called` finds in a box with the member, by its text; undefined for nothing. */
    const found = (member: string, called = 'x') => {
      const document = read(`package P { action x; }\npackage Q { part owner { ${member} attribute asks = ${called}; } }`)
      return document.resolve(element(document, 'Q::owner::asks').references[0]!)?.text
    }
    for (const member of [
      'perform P::x;', 'perform action ::> P::x;', 'exhibit P::x;', 'include P::x;', 'variant P::x;', 'require P::x;', 'assume P::x;', 'frame P::x;', 'verify P::x;', 'render P::x;',
      // By what it refers to before what it redefines, and by the last step of a chain.
      'perform P::x :>> P::y;', 'perform P.x;',
    ]) expect(found(member), member).toBe(member)
    expect(found('perform P::x :>> P::y;', 'y')).toBeUndefined()
    // Not where it has a name of its own, a short one too, and not what only refers to it.
    for (const member of ['perform action z ::> P::x;', 'perform action <z> ::> P::x;', 'event P::x;', 'assert P::x;', 'satisfy P::x by P;']) expect(found(member), member).toBeUndefined()
    expect(found('perform action z ::> P::x;', 'z')).toBe('perform action z ::> P::x;')
  })

  it('does not find a usage by a name it gets only from what is looked for', () => {
    // `require mass;` is called mass once mass is found: not itself, however the search comes back to it.
    const requires = (around: string) => {
      const document = read(`package P { requirement mass; ${around} }`)
      const [own] = document.all().filter((one) => one.membership === 'require')
      const asked = () => document.resolve(own!.references[0]!)?.qualifiedName
      const first = asked()
      // The same after another name has found it, whose answer is kept.
      const other = document.all().find((one) => one.name === 'other')
      if (other !== undefined) expect(document.resolve(other.references[0]!), around).toBe(own)
      return [first, asked()]
    }
    for (const around of [
      'part a { requirement R { require mass; } }',
      'part a { private import R::*; requirement R { require mass; } attribute other = mass; }',
      'part a { private import R::**; requirement R { require mass; } attribute other = mass; }',
      'part c :> a::R; part a :> c { requirement R { require mass; } attribute other = mass; }',
      'part a { private import b::*; part b :> R { requirement R { require mass; } } attribute other = mass; }',
    ]) expect(requires(around), around).toEqual(['P::mass', 'P::mass'])
    // Asked for by the other name first, whose answer is kept too.
    const document = read('package P { requirement mass; part a { private import R::*; attribute other = mass; requirement R { require mass; } } }')
    const own = document.all().find((one) => one.membership === 'require')!
    expect(document.resolve(element(document, 'P::a::other').references[0]!)).toBe(own)
    expect(document.resolve(own.references[0]!)?.qualifiedName).toBe('P::mass')
    expect(document.resolve(element(document, 'P::a::other').references[0]!)).toBe(own)
  })

  it('goes through the element a name is written on, but never ends at it', () => {
    /** What the one name on `asking` finds, by its place in the text. */
    const found = (text: string, asking: string) => {
      const document = read(text)
      return document.resolve(element(document, asking).references[0]!)?.qualifiedName
    }
    expect(found('part engine :> engine::spare { part spare; }', 'engine')).toBe('engine::spare')
    expect(found('part engine :> engine.spare { part spare; }', 'engine')).toBe('engine::spare')
    expect(found('package P { part engine; part car { part engine :> engine; } }', 'P::car::engine')).toBe('P::engine')
    // A chain may: the same feature of another.
    expect(found('part def Mass { attribute total = parts.total; part parts : Mass; }', 'Mass::total')).toBe('Mass::total')
    const redefining = read('part def Mass { attribute total; } part def Sum :> Mass { attribute :>> total = parts.total; part parts : Sum; }')
    const own = element(redefining, 'Sum').members[0]!
    expect(redefining.resolve(own.references.find((one) => one.role === 'expression')!)).toBe(own)
    expect(redefining.resolve(own.references.find((one) => one.role === 'redefinition')!)).toBe(element(redefining, 'Mass::total'))
    // Nor where an import or a header leads back to where it stands.
    expect(found('part engine; part car { private import inner::*; part inner { part engine :> engine; } }', 'car::inner::engine')).toBe('engine')
    expect(found('part engine; part van :> car::inner; part car :> van { part inner { part engine :> engine; } }', 'car::inner::engine')).toBe('engine')
  })

  it('never ends at the element a name is written on, in any text', () => {
    const name = fc.constantFrom('A', 'B', 'C', 'x', 'y')
    const written = fc.oneof(name, fc.tuple(name, name).map(([a, b]) => `${a}::${b}`), fc.tuple(name, name).map(([a, b]) => `${a}.${b}`))
    const { member } = fc.letrec<{ member: string }>((tie) => ({
      member: fc.oneof(
        { depthSize: 'medium' },
        fc.tuple(fc.constantFrom('perform %;', 'require %;', 'variant %;', 'perform % :>> x;', 'part :>> %;', 'private import %::*;', 'private import %::**;', 'private import %;', 'alias y for %;', 'action z :> %;'), written).map(([form, one]) => form.replace('%', /^(private|alias)/.test(form) ? one.replace('.', '::') : one)),
        fc.tuple(fc.constantFrom('part', 'action', 'requirement'), name, fc.option(written), fc.array(tie('member'), { minLength: 1, maxLength: 4 })).map(([kind, one, general, members]) => `${kind} ${one}${general === null ? '' : ` :> ${general}`} { ${members.join(' ')} }`),
      ),
    }))
    let found = 0
    fc.assert(
      fc.property(fc.array(member, { minLength: 2, maxLength: 6 }), (members) => {
        const document = read(members.join('\n'))
        for (const one of document.all()) {
          for (const reference of one.references) {
            const target = document.resolve(reference)
            if (one.name === undefined || reference.path.length === 1) expect(target, reference.text).not.toBe(one)
            if (target?.calledName !== undefined && target.name === undefined) found++
          }
        }
      }),
      { numRuns: 400 },
    )
    // Usages of no name are found by the names of others, in many of them.
    expect(found).toBeGreaterThan(50)
  })

  it('reads names from the root, and stops at what has no name', () => {
    const document = read('package A { part def X; package A { part x : $::A::X; part y : A::X; } }')
    expect(target(document, element(document, 'A::A::x'), 'typing')).toBe('A::X')
    expect(target(document, element(document, 'A::A::y'), 'typing')).toBe('(unresolved)')
  })

  it('resolves connection ends, flow ends and transitions', () => {
    const document = read(
      [
        'part def Car {',
        '  part tank { port fuelOut; }',
        '  part engine { port fuelIn; }',
        '  connect tank.fuelOut to engine.fuelIn;',
        '  flow of Fuel from tank.fuelOut to engine.fuelIn;',
        '}',
        'state def S { state on; state off; transition first on then off; }',
      ].join('\n'),
    )
    const [, , connection, flow] = element(document, 'Car').members
    expect([target(document, connection!, 'end', 0), target(document, connection!, 'end', 1)]).toEqual(['Car::tank::fuelOut', 'Car::engine::fuelIn'])
    expect(target(document, flow!, 'end', 1)).toBe('Car::engine::fuelIn')
    const transition = element(document, 'S').members[2]!
    expect([target(document, transition, 'source'), target(document, transition, 'target')]).toEqual(['S::on', 'S::off'])
  })

  it('does not loop on imports of each other or on a type that specializes itself', () => {
    const document = read('package A { import B::*; }\npackage B { import A::*; part x : Nothing; }\npart def Loop :> Loop { part y : Missing; }')
    expect(target(document, element(document, 'B::x'), 'typing')).toBe('(unresolved)')
    expect(target(document, element(document, 'Loop::y'), 'typing')).toBe('(unresolved)')
  })
})

describe('the typed API for the slices after the parser', () => {
  it('gives elements their spans, so a writer can replace one and keep the rest', () => {
    const text = 'package P {\n  // keep this note\n  part def A { attribute x : Real; }\n  part def B;\n}\n'
    const document = read(text)
    const a = element(document, 'P::A')
    expect(a.text).toBe('part def A { attribute x : Real; }')
    const x = element(document, 'P::A::x')
    const renamed = text.slice(0, x.nameSpan!.start) + 'mass' + text.slice(x.nameSpan!.end)
    expect(renamed).toBe('package P {\n  // keep this note\n  part def A { attribute mass : Real; }\n  part def B;\n}\n')
    const replaced = text.slice(0, a.span.start) + 'part def A;' + text.slice(a.span.end)
    expect(read(replaced).all().map((member) => member.qualifiedName)).toEqual(['P', 'P::A', 'P::B'])
  })

  it('counts the span of a member from its visibility and keeps trivia outside it', () => {
    const document = read('package P {\n  /* c */ private part def A; // note\n}')
    const a = element(document, 'P::A')
    expect(a.text).toBe('private part def A;')
    expect(document.lineColumn(a.span.start)).toEqual({ line: 2, column: 11 })
  })

  it('gives a reference its span and the element written with it', () => {
    const document = read('part def Car { part engine : Engine; }')
    const [typing] = element(document, 'Car::engine').references
    expect(document.text.slice(typing!.span.start, typing!.span.end)).toBe('Engine')
    expect(typing!.owner).toBe(element(document, 'Car::engine'))
  })

  it('lists every element with its owner and members, and finds them by qualified name', () => {
    const document = read("package 'My Pkg' { part def A { part b; } }")
    expect(document.all().map((member) => [member.qualifiedName, member.owner?.name])).toEqual([
      ['My Pkg', undefined],
      ['My Pkg::A', 'My Pkg'],
      ['My Pkg::A::b', 'A'],
    ])
    expect(document.find(['My Pkg', 'A'])?.members.map((member) => member.name)).toEqual(['b'])
    expect(document.find('My Pkg::Nothing')).toBeUndefined()
  })

  it('gives the value of a feature and the body of an element as nodes of the tree', () => {
    const document = read('part def P { attribute a = 2 * b; }')
    const a = element(document, 'P::a')
    expect(a.value).toMatchObject({ operator: '=', text: '2 * b' })
    expect(a.value!.expression.kind).toBe('OperatorExpression')
    expect(element(document, 'P').body?.kind).toBe('Body')
  })
})
