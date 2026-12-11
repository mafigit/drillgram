import { describe, expect, it } from 'vitest'
import { parseSysml, SysmlSyntaxError } from '../index'
import type { SysmlTextDocument } from '../index'
import { outline, references } from './helpers'

// KerML's own textual notation (KerML 8.2, based on OMG KerML 1.0), read when the file is KerML
// (`.kerml`): types, classifiers, features and the relationships written on their own. On our
// own small examples; the tree prints back byte for byte as SysML's does.

const kerml = (text: string): SysmlTextDocument => {
  const document = parseSysml(text, { language: 'kerml' })
  expect(document.print()).toBe(text)
  return document
}

const kinds = (document: SysmlTextDocument) => document.all().map((element) => `${element.metaclass} ${element.category}${element.name ? ` ${element.name}` : ''}`)

describe('KerML', () => {
  it('reads the words of KerML as keywords only in a KerML file, and SysML keeps them as names', () => {
    expect(outline(kerml('class Vehicle;'))).toEqual(['Class Vehicle'])
    expect(() => parseSysml('part def Car;', { language: 'kerml' })).toThrow(SysmlSyntaxError)
    expect(() => parseSysml('class Vehicle;')).toThrow(SysmlSyntaxError)
    expect(outline(parseSysml('part def P { attribute type; }'))).toEqual(['PartDefinition P', '  AttributeUsage type'])
  })

  it('reads every kind of type and classifier', () => {
    const document = kerml(
      [
        'type T;',
        'classifier C;',
        'datatype D;',
        'class K;',
        'struct S;',
        'assoc A;',
        'assoc struct AS;',
        'behavior B;',
        'function F;',
        'predicate P;',
        'interaction I;',
        'metaclass M;',
      ].join('\n'),
    )
    expect(kinds(document)).toEqual([
      'Type definition T',
      'Classifier definition C',
      'DataType definition D',
      'Class definition K',
      'Structure definition S',
      'Association definition A',
      'AssociationStructure definition AS',
      'Behavior definition B',
      'Function definition F',
      'Predicate definition P',
      'Interaction definition I',
      'Metaclass definition M',
    ])
  })

  it('reads a type declaration with all its parts', () => {
    const document = kerml(
      [
        'abstract type all T [0..1] specializes A, B disjoint from C unions D, E intersects F differences G;',
        'type U ~ T;',
        'type V conjugates T;',
        'class Car :> Vehicle { }',
      ].join('\n'),
    )
    const [t, u, v, car] = document.elements
    expect(t!.modifiers.isAbstract).toBe(true)
    expect(t!.multiplicity?.text).toBe('[0..1]')
    expect(references(t!)).toEqual([
      'specialization A',
      'specialization B',
      'disjoining C',
      'unioning D',
      'unioning E',
      'intersecting F',
      'differencing G',
    ])
    expect(references(u!)).toEqual(['conjugation T'])
    expect(references(v!)).toEqual(['conjugation T'])
    expect(references(car!)).toEqual(['specialization Vehicle'])
  })

  it('reads features with and without the keyword, and their prefixes', () => {
    const document = kerml(
      [
        'class Car {',
        '  feature mass : Real;',
        '  feature typed by Real;',
        '  in x : Real;',
        '  out derived abstract composite var y : Real [1] ordered nonunique = 1;',
        '  portion const z;',
        '  const end e : Engine;',
        '  member feature m;',
        '  :>> wheels : Wheel;',
        '  feature f chains a.b;',
        '  feature g inverse of h featured by Car, Truck;',
        '  #Safety feature s;',
        '  feature w subsets x redefines y references z crosses q;',
        '}',
      ].join('\n'),
    )
    expect(outline(document).slice(1)).toEqual([
      '  Feature mass',
      '  Feature',
      '  Feature x',
      '  Feature y',
      '  Feature z',
      '  Feature e',
      '  Feature m',
      '  Feature',
      '  Feature f',
      '  Feature g',
      '  Feature s',
      '  Feature w',
    ])
    const [, typed, x, y, z, e, , wheels, f, g, s, w] = document.elements[0]!.members
    expect(references(typed!)).toEqual(['typing Real'])
    expect(x!.modifiers.direction).toBe('in')
    expect(y!.modifiers).toMatchObject({ direction: 'out', isDerived: true, isAbstract: true, isComposite: true, isVariable: true, isOrdered: true, isNonunique: true })
    expect(z!.modifiers).toMatchObject({ isPortion: true, isConstant: true })
    expect(e!.modifiers).toMatchObject({ isEnd: true, isConstant: true })
    expect(references(wheels!)).toEqual(['redefinition wheels', 'typing Wheel'])
    expect(references(f!)).toEqual(['chaining a.b'])
    expect(references(g!)).toEqual(['inverting h', 'featuring Car', 'featuring Truck'])
    expect(references(s!)).toEqual(['metadata Safety'])
    expect(references(w!)).toEqual(['subsetting x', 'redefinition y', 'referenceSubsetting z', 'crossSubsetting q'])
  })

  it('reads steps, expressions, boolean expressions, invariants, functions and predicates with results', () => {
    const document = kerml(
      [
        'behavior Drive { step start; step go : Go[1]; }',
        'function Area { in w : Real; in h : Real; return a : Real; w * h }',
        'predicate Positive { in x : Real; x > 0 }',
        'class Box {',
        '  expr volume : Real { w * h * d }',
        '  bool full { load >= capacity }',
        '  inv { mass > 0 }',
        '  inv false notEmpty { size == 0 }',
        '  inv true;',
        '}',
      ].join('\n'),
    )
    expect(kinds(document)).toEqual([
      'Behavior definition Drive',
      'Step usage start',
      'Step usage go',
      'Function definition Area',
      'Feature usage w',
      'Feature usage h',
      'Feature usage a',
      'Predicate definition Positive',
      'Feature usage x',
      'Class definition Box',
      'Expression usage volume',
      'BooleanExpression usage full',
      'Invariant usage',
      'Invariant usage notEmpty',
      'Invariant usage',
    ])
    expect(document.all().find((element) => element.name === 'notEmpty')!.modifiers.isNegated).toBe(true)
  })

  it('reads connectors, bindings, successions and flows of every form', () => {
    const document = kerml(
      [
        'class Car {',
        '  connector c : Link from a.x to b.y;',
        '  connector a.x to b.y;',
        '  connector all from a to b;',
        '  connector n (a, b, c);',
        '  connector d : Link;',
        '  binding b1 of x = y;',
        '  binding x = y;',
        '  binding of x = y;',
        '  succession s1 first a then b;',
        '  succession first a then b;',
        '  succession a then b;',
        '  flow f of fuel : Fuel from tank.outlet to engine.inlet;',
        '  flow tank.outlet to engine.inlet;',
        '  succession flow sf from a.done to b.start;',
        '}',
      ].join('\n'),
    )
    expect(document.elements[0]!.members.map((member) => `${member.metaclass} ${references(member).join(', ')}`)).toEqual([
      'Connector typing Link, end a.x, end b.y',
      'Connector end a.x, end b.y',
      'Connector end a, end b',
      'Connector end a, end b, end c',
      'Connector typing Link',
      'BindingConnector end x, end y',
      'BindingConnector end x, end y',
      'BindingConnector end x, end y',
      'Succession end a, end b',
      'Succession end a, end b',
      'Succession end a, end b',
      'Flow payload Fuel, end tank.outlet, end engine.inlet',
      'Flow end tank.outlet, end engine.inlet',
      'SuccessionFlow end a.done, end b.start',
    ])
  })

  it('reads ends with multiplicities, and metadata without a name', () => {
    const document = kerml(
      [
        'behavior B {',
        '  binding [1] start = [1] stop;',
        '  private binding [0..1] link.earlier = [1] source;',
        '  succession [1] ifTest then [0..1] thenClause;',
        '  connector [1] a to [*] b;',
        '  metadata : Security;',
        '  metadata typed by Security;',
        '}',
      ].join('\n'),
    )
    expect(document.elements[0]!.members.map((member) => `${member.metaclass} ${references(member).join(', ')}`)).toEqual([
      'BindingConnector end start, end stop',
      'BindingConnector end link.earlier, end source',
      'Succession end ifTest, end thenClause',
      'Connector end a, end b',
      'MetadataFeature typing Security',
      'MetadataFeature typing Security',
    ])
  })

  it('reads the relationships written on their own', () => {
    const document = kerml(
      [
        'specialization Gen subtype Car specializes Vehicle;',
        'subtype Truck :> Vehicle;',
        'specialization subclassifier Bus :> Vehicle;',
        'typing engine : Engine;',
        'specialization t typing wheel typed by Wheel;',
        'subset frontWheels :> wheels;',
        'redefinition x :>> y { doc /* why */ }',
        'conjugation c conjugate P ~ Q;',
        'conjugate R conjugates Q;',
        'disjoining d disjoint Cats from Dogs;',
        'disjoint a.b from c;',
        'inverting i inverse parent of child;',
        'inverse x of y;',
        'featuring f of speed by Car;',
        'featuring mass by Car;',
      ].join('\n'),
    )
    expect(document.elements.map((element) => `${element.metaclass} ${element.category}${element.name ? ` ${element.name}` : ''}: ${references(element).join(', ')}`)).toEqual([
      'Specialization relationship Gen: specific Car, general Vehicle',
      'Specialization relationship: specific Truck, general Vehicle',
      'Subclassification relationship: specific Bus, general Vehicle',
      'FeatureTyping relationship: specific engine, general Engine',
      'FeatureTyping relationship t: specific wheel, general Wheel',
      'Subsetting relationship: specific frontWheels, general wheels',
      'Redefinition relationship: specific x, general y',
      'Conjugation relationship c: specific P, general Q',
      'Conjugation relationship: specific R, general Q',
      'Disjoining relationship d: specific Cats, general Dogs',
      'Disjoining relationship: specific a.b, general c',
      'FeatureInverting relationship i: specific parent, general child',
      'FeatureInverting relationship: specific x, general y',
      'TypeFeaturing relationship f: specific speed, general Car',
      'TypeFeaturing relationship: specific mass, general Car',
    ])
  })

  it('reads namespaces, packages, library packages, multiplicities, metadata and imports', () => {
    const document = kerml(
      [
        'namespace N { class A; }',
        'standard library package Base {',
        '  private import ScalarValues::*;',
        '  multiplicity exactlyOne [1..1];',
        '  multiplicity some :> exactlyOne { }',
        '  metadata m : Meta about A { feature level = 1; :>> x = 2; y = 3; }',
        '  @Meta;',
        '  alias Anything for Base::Anything;',
        '  filter @Safety;',
        '  /* a comment */',
        '  doc /* docs */',
        '}',
      ].join('\n'),
    )
    expect(outline(document)).toEqual([
      'Namespace N',
      '  Class A',
      'LibraryPackage Base',
      '  Import',
      '  Multiplicity exactlyOne',
      '  Multiplicity some',
      '  MetadataFeature m',
      '    Feature',
      '    Feature',
      '    Feature',
      '  MetadataFeature',
      '  Alias Anything',
      '  ElementFilter',
      '  Comment',
      '  Documentation',
    ])
    expect(references(document.find('Base::some')!)).toEqual(['subsetting exactlyOne'])
    expect(document.find('Base::exactlyOne')!.multiplicity?.text).toBe('[1..1]')
    expect(document.find('N')!.category).toBe('package')
  })

  it('resolves names in KerML as in SysML', () => {
    const document = kerml('class Engine { feature mass : Real; }\nclass Car { feature engine : Engine; feature m :> engine.mass; }')
    const m = document.find('Car::m')!
    expect(document.resolve(m.references[0]!)?.qualifiedName).toBe('Engine::mass')
  })

  it('says where KerML does not read', () => {
    try {
      parseSysml('class A {\n  feature x :\n}', { language: 'kerml' })
      throw new Error('read')
    } catch (error) {
      expect(error).toBeInstanceOf(SysmlSyntaxError)
      expect([(error as SysmlSyntaxError).line, (error as SysmlSyntaxError).column]).toEqual([3, 1])
    }
  })
})
