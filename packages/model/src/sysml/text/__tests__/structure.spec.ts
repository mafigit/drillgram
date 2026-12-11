import { describe, expect, it } from 'vitest'
import { element, outline, read, references } from './helpers'

// The structure of a SysML v2 model, as the spec's grammar writes it (SysML 2.0 8.2.2), on our own
// small examples: packages, imports, aliases, comments, definitions and usages, and how they relate.

describe('packages and namespaces', () => {
  it('reads packages inside packages, library packages and a package without a body', () => {
    const document = read('package A {\n  package B;\n}\nlibrary package L { }\nstandard library package S;\n')
    expect(outline(document)).toEqual(['Package A', '  Package B', 'LibraryPackage L', 'LibraryPackage S'])
    expect(element(document, 'S').modifiers.isStandard).toBe(true)
    expect(element(document, 'L').modifiers.isStandard).toBe(false)
  })

  it('reads a short name, a name in single quotes and visibility', () => {
    const document = read("package <'P-1'> 'Power Train' {\n  private part def <e> Engine;\n  protected part def 'Gear Box';\n}")
    const pkg = element(document, 'Power Train')
    expect(pkg.shortName).toBe('P-1')
    expect(element(document, 'Power Train::Engine')).toMatchObject({ shortName: 'e', visibility: 'private', metaclass: 'PartDefinition' })
    expect(element(document, "Power Train::Gear Box").visibility).toBe('protected')
    expect(document.text.slice(pkg.nameSpan!.start, pkg.nameSpan!.end)).toBe("'Power Train'")
  })

  it('reads imports of a member, of all members, recursively, with all, and filtered', () => {
    const document = read(
      [
        'package P {',
        '  import ScalarValues::Real;',
        '  public import ISQ::*;',
        '  private import all Base::**;',
        '  import Parts::*::**;',
        "  import Requirements::*[@Safety and Safety::isMandatory];",
        '  import Base::Anything { doc /* why */ }',
        '}',
      ].join('\n'),
    )
    const imports = element(document, 'P').members.filter((member) => member.metaclass === 'Import')
    expect(imports.map((member) => [references(member)[0], member.import!.namespace, member.import!.recursive, member.modifiers.isAll])).toEqual([
      ['import ScalarValues::Real', false, false, false],
      ['import ISQ', true, false, false],
      ['import Base', false, true, true],
      ['import Parts', true, true, false],
      ['import Requirements', true, false, false],
      ['import Base::Anything', false, false, false],
    ])
    expect(imports[1]!.visibility).toBe('public')
    expect(imports[4]!.import!.filters).toHaveLength(1)
    expect(imports[5]!.documentation).toEqual(['why'])
  })

  it('reads aliases and element filters', () => {
    const document = read('package P {\n  alias <c> Car for Vehicles::Car;\n  filter @Safety;\n  private alias Truck for Vehicles::Truck { }\n}')
    const [car, filter, truck] = element(document, 'P').members
    expect(car).toMatchObject({ metaclass: 'Alias', name: 'Car', shortName: 'c', category: 'membership' })
    expect(references(car!)).toEqual(['alias Vehicles::Car'])
    expect(filter!.metaclass).toBe('ElementFilter')
    expect(truck!.visibility).toBe('private')
  })
})

describe('comments, documentation and textual representations', () => {
  it('reads comments with and without a name, about elements, with a locale', () => {
    const document = read(
      'package P {\n  /* bare */\n  comment c1 /* named */\n  comment about A, B::C /* about */\n  comment locale "de-DE" /* deutsch */\n  locale "en" /* only a locale */\n}',
    )
    const members = element(document, 'P').members
    expect(members.map((member) => [member.metaclass, member.name, member.annotation?.body, member.annotation?.locale])).toEqual([
      ['Comment', undefined, 'bare', undefined],
      ['Comment', 'c1', 'named', undefined],
      ['Comment', undefined, 'about', undefined],
      ['Comment', undefined, 'deutsch', 'de-DE'],
      ['Comment', undefined, 'only a locale', 'en'],
    ])
    expect(references(members[2]!)).toEqual(['about A', 'about B::C'])
  })

  it('reads documentation, its stars at the start of lines left out', () => {
    const document = read('part def Car {\n  doc Purpose\n  /*\n   * A car.\n   * With wheels.\n   */\n}')
    expect(element(document, 'Car').documentation).toEqual(['A car.\nWith wheels.'])
    expect(element(document, 'Car::Purpose').metaclass).toBe('Documentation')
  })

  it('reads textual representations with and without rep', () => {
    const document = read('action def A {\n  rep inOCL language "ocl" /* self.x > 0 */\n  language "alf" /* x = 1; */\n}')
    expect(element(document, 'A').members.map((member) => [member.metaclass, member.name, member.annotation?.language])).toEqual([
      ['TextualRepresentation', 'inOCL', 'ocl'],
      ['TextualRepresentation', undefined, 'alf'],
    ])
  })

  it('keeps notes, which are not part of the model, in the tree', () => {
    const text = 'package P { // a note\n  //* a note\n  over lines */\n  part def A; // after\n}\n// at the end'
    const document = read(text)
    expect(outline(document)).toEqual(['Package P', '  PartDefinition A'])
  })
})

describe('definitions', () => {
  const kinds: [string, string][] = [
    ['attribute def', 'AttributeDefinition'],
    ['enum def', 'EnumerationDefinition'],
    ['occurrence def', 'OccurrenceDefinition'],
    ['item def', 'ItemDefinition'],
    ['part def', 'PartDefinition'],
    ['port def', 'PortDefinition'],
    ['connection def', 'ConnectionDefinition'],
    ['flow def', 'FlowDefinition'],
    ['interface def', 'InterfaceDefinition'],
    ['allocation def', 'AllocationDefinition'],
    ['action def', 'ActionDefinition'],
    ['calc def', 'CalculationDefinition'],
    ['state def', 'StateDefinition'],
    ['constraint def', 'ConstraintDefinition'],
    ['requirement def', 'RequirementDefinition'],
    ['concern def', 'ConcernDefinition'],
    ['case def', 'CaseDefinition'],
    ['analysis def', 'AnalysisCaseDefinition'],
    ['verification def', 'VerificationCaseDefinition'],
    ['use case def', 'UseCaseDefinition'],
    ['view def', 'ViewDefinition'],
    ['viewpoint def', 'ViewpointDefinition'],
    ['rendering def', 'RenderingDefinition'],
    ['metadata def', 'MetadataDefinition'],
    ['individual def', 'OccurrenceDefinition'],
  ]

  it.each(kinds)('reads a %s as a %s', (keyword, metaclass) => {
    const document = read(`${keyword} D;\n${keyword} E :> D { }`)
    expect(document.elements.map((member) => [member.metaclass, member.category, member.name])).toEqual([
      [metaclass, 'definition', 'D'],
      [metaclass, 'definition', 'E'],
    ])
    expect(references(document.elements[1]!)).toEqual(['specialization D'])
  })

  it('reads abstract, variation and individual definitions, and specializes in words', () => {
    const document = read('abstract part def A;\nvariation part def V specializes A, B::C;\nindividual part def Mine :> A;')
    expect(element(document, 'A').modifiers.isAbstract).toBe(true)
    expect(element(document, 'V').modifiers.isVariation).toBe(true)
    expect(references(element(document, 'V'))).toEqual(['specialization A', 'specialization B::C'])
    expect(element(document, 'Mine').modifiers.isIndividual).toBe(true)
  })

  it('reads a definition with prefix metadata, and one whose keyword is metadata', () => {
    const document = read('#Safety #Security part def Brake;\n#Hazard def Fire;\nabstract #Hazard def Smoke;')
    expect(references(element(document, 'Brake'))).toEqual(['metadata Safety', 'metadata Security'])
    expect(element(document, 'Fire').metaclass).toBe('Definition')
    expect(element(document, 'Smoke')).toMatchObject({ metaclass: 'Definition' })
    expect(element(document, 'Smoke').modifiers.isAbstract).toBe(true)
  })

  it('reads an enumeration with its values, with and without enum, and values with a value', () => {
    const document = read('enum def Color { red; enum green; doc /* colours */ blue = 3; }')
    expect(outline(document)).toEqual([
      'EnumerationDefinition Color',
      '  EnumerationUsage red',
      '  EnumerationUsage green',
      '  Documentation',
      '  EnumerationUsage blue',
    ])
    expect(element(document, 'Color::blue').value?.text).toBe('3')
  })
})

describe('usages', () => {
  const kinds: [string, string][] = [
    ['attribute', 'AttributeUsage'],
    ['enum', 'EnumerationUsage'],
    ['occurrence', 'OccurrenceUsage'],
    ['item', 'ItemUsage'],
    ['part', 'PartUsage'],
    ['port', 'PortUsage'],
    ['ref', 'ReferenceUsage'],
    ['action', 'ActionUsage'],
    ['calc', 'CalculationUsage'],
    ['state', 'StateUsage'],
    ['constraint', 'ConstraintUsage'],
    ['requirement', 'RequirementUsage'],
    ['concern', 'ConcernUsage'],
    ['case', 'CaseUsage'],
    ['analysis', 'AnalysisCaseUsage'],
    ['verification', 'VerificationCaseUsage'],
    ['use case', 'UseCaseUsage'],
    ['view', 'ViewUsage'],
    ['viewpoint', 'ViewpointUsage'],
    ['rendering', 'RenderingUsage'],
    ['connection', 'ConnectionUsage'],
    ['interface', 'InterfaceUsage'],
    ['allocation', 'AllocationUsage'],
    ['flow', 'FlowUsage'],
    ['individual', 'OccurrenceUsage'],
    ['snapshot', 'OccurrenceUsage'],
    ['timeslice', 'OccurrenceUsage'],
  ]

  it.each(kinds)('reads a %s as a %s', (keyword, metaclass) => {
    const document = read(`part def P {\n  ${keyword} u : T;\n  ${keyword} v :> u { }\n}`)
    expect(element(document, 'P').members.map((member) => [member.metaclass, member.category, member.name])).toEqual([
      [metaclass, 'usage', 'u'],
      [metaclass, 'usage', 'v'],
    ])
    expect(references(element(document, 'P::u'))).toEqual(['typing T'])
  })

  it('reads typing, subsetting, redefinition, reference and cross subsetting, by symbol and in words', () => {
    const document = read(
      [
        'part def Car {',
        '  part a : A, B :> x, y :>> z;',
        '  part b defined by A subsets x redefines z;',
        '  ref c ::> d => e;',
        '  ref f references d crosses e;',
        '}',
      ].join('\n'),
    )
    expect(references(element(document, 'Car::a'))).toEqual(['typing A', 'typing B', 'subsetting x', 'subsetting y', 'redefinition z'])
    expect(references(element(document, 'Car::b'))).toEqual(['typing A', 'subsetting x', 'redefinition z'])
    expect(references(element(document, 'Car::c'))).toEqual(['referenceSubsetting d', 'crossSubsetting e'])
    expect(references(element(document, 'Car::f'))).toEqual(['referenceSubsetting d', 'crossSubsetting e'])
  })

  it('reads a usage without a name that redefines, the shorthand of a reference usage', () => {
    const document = read('part car : Car {\n  :>> mass = 1200 [kg];\n  attribute redefines wheels = 4;\n  :>> engine : V8;\n}')
    const [mass, wheels, engine] = element(document, 'car').members
    expect([mass!.metaclass, mass!.name, references(mass!)]).toEqual(['ReferenceUsage', undefined, ['redefinition mass', 'expression kg']])
    expect(mass!.value).toMatchObject({ operator: '=', text: '1200 [kg]' })
    expect(wheels!.metaclass).toBe('AttributeUsage')
    expect(references(engine!)).toEqual(['redefinition engine', 'typing V8'])
  })

  it('reads multiplicities, ordered and nonunique, before and after the typing', () => {
    const document = read('part def P {\n  part a[2] : A;\n  part b : B[0..*] ordered nonunique;\n  part c : C[n..m];\n  attribute d[*] nonunique ordered;\n}')
    expect(element(document, 'P::a').multiplicity).toMatchObject({ text: '[2]', upper: '2' })
    expect(element(document, 'P::a').multiplicity?.lower).toBeUndefined()
    expect(element(document, 'P::b').multiplicity).toMatchObject({ text: '[0..*]', lower: '0', upper: '*' })
    expect(element(document, 'P::b').modifiers).toMatchObject({ isOrdered: true, isNonunique: true })
    expect(element(document, 'P::c').multiplicity).toMatchObject({ lower: 'n', upper: 'm' })
    expect(element(document, 'P::d').modifiers).toMatchObject({ isOrdered: true, isNonunique: true })
  })

  it('reads directions and the other modifiers of a usage', () => {
    const document = read(
      [
        'port def FuelPort {',
        '  in item fuelIn : Fuel;',
        '  out attribute temp : Real;',
        '  inout ref x;',
        '  abstract derived constant attribute k = 1;',
        '  variation part v;',
        '  in y : Real;',
        '}',
      ].join('\n'),
    )
    expect(element(document, 'FuelPort::fuelIn').modifiers.direction).toBe('in')
    expect(element(document, 'FuelPort::temp').modifiers.direction).toBe('out')
    expect(element(document, 'FuelPort::x').modifiers).toMatchObject({ direction: 'inout', isReference: true })
    expect(element(document, 'FuelPort::k').modifiers).toMatchObject({ isAbstract: true, isDerived: true, isConstant: true })
    expect(element(document, 'FuelPort::v').modifiers.isVariation).toBe(true)
    expect(element(document, 'FuelPort::y')).toMatchObject({ metaclass: 'ReferenceUsage' })
    expect(element(document, 'FuelPort::y').modifiers.direction).toBe('in')
  })

  it('reads a conjugated port typing', () => {
    const document = read('part def Tank {\n  port fuelOut : ~FuelPort;\n  port p : FuelPort;\n}')
    const [conjugated] = element(document, 'Tank::fuelOut').references
    expect(conjugated).toMatchObject({ role: 'typing', text: 'FuelPort', conjugated: true })
    expect(element(document, 'Tank::p').references[0]!.conjugated).toBe(false)
  })

  it('reads feature values: bound, initial and default', () => {
    const document = read('part def P {\n  attribute a = 1;\n  attribute b := 2;\n  attribute c default = 3;\n  attribute d default := 4;\n  attribute e default 5;\n}')
    expect(['a', 'b', 'c', 'd', 'e'].map((name) => element(document, `P::${name}`).value?.operator)).toEqual(['=', ':=', 'default =', 'default :=', 'default'])
  })

  it('reads feature chains in relationships', () => {
    const document = read('part p :> vehicle.engine.cylinders :>> Base::things.x;')
    const [chain, redefined] = document.elements[0]!.references
    expect(chain).toMatchObject({ role: 'subsetting', text: 'vehicle.engine.cylinders', path: [['vehicle'], ['engine'], ['cylinders']] })
    expect(redefined!.path).toEqual([['Base', 'things'], ['x']])
  })

  it('reads variants and the members of a variation', () => {
    const document = read('variation part def Engine {\n  variant part v4 : V4;\n  variant v6;\n  variant ref r;\n}')
    const [v4, v6, r] = element(document, 'Engine').members
    expect([v4!.metaclass, v4!.membership, v4!.name]).toEqual(['PartUsage', 'variant', 'v4'])
    expect([v6!.metaclass, v6!.membership, v6!.name, references(v6!)]).toEqual(['ReferenceUsage', 'variant', undefined, ['referenceSubsetting v6']])
    expect(r!.metaclass).toBe('ReferenceUsage')
  })

  it('reads ends of connections, their cross features and default ends of interfaces', () => {
    const document = read('connection def Link {\n  end part a : A;\n  end [1] part b : B;\n  end c : C;\n}\ninterface def I {\n  end p : P;\n  end port q : ~P;\n}')
    expect(element(document, 'Link::a').modifiers.isEnd).toBe(true)
    expect(references(element(document, 'Link::b'))).toEqual(['typing B'])
    expect(element(document, 'Link::c').metaclass).toBe('ReferenceUsage')
    expect(element(document, 'I::p').metaclass).toBe('PortUsage')
    expect(element(document, 'I::q').references[0]!.conjugated).toBe(true)
  })

  it('reads the memberships a usage may stand in: subject, actor, stakeholder, objective, return', () => {
    const document = read(
      'use case def Drive {\n  subject car : Car;\n  actor driver : Person;\n  stakeholder owner : Person;\n  objective { doc /* arrive */ }\n  return attribute arrived : Boolean;\n}',
    )
    expect(element(document, 'Drive').members.map((member) => [member.metaclass, member.membership, member.name])).toEqual([
      ['ReferenceUsage', 'subject', 'car'],
      ['PartUsage', 'actor', 'driver'],
      ['PartUsage', 'stakeholder', 'owner'],
      ['RequirementUsage', 'objective', undefined],
      ['AttributeUsage', 'return', 'arrived'],
    ])
  })
})

describe('metadata', () => {
  it('reads metadata usages by @ and by metadata, about elements, with a body that sets features', () => {
    const document = read(
      [
        'metadata def Safety { attribute level : Integer; }',
        'part def Brake {',
        '  @Safety { level = 2; }',
        '  metadata s : Safety about Brake, Wheel { :>> level = 3; }',
        '  metadata Safety;',
        '  @t typed by Safety;',
        '}',
      ].join('\n'),
    )
    const [anonymous, named, bare, typed] = element(document, 'Brake').members
    expect([anonymous!.metaclass, anonymous!.category, references(anonymous!)]).toEqual(['MetadataUsage', 'annotation', ['typing Safety']])
    expect(references(anonymous!.members[0]!)).toEqual(['redefinition level'])
    expect([named!.name, references(named!)]).toEqual(['s', ['typing Safety', 'about Brake', 'about Wheel']])
    expect(references(bare!)).toEqual(['typing Safety'])
    expect([typed!.name, references(typed!)]).toEqual(['t', ['typing Safety']])
  })

  it('reads prefix metadata on usages, packages and dependencies, and a usage whose keyword is metadata', () => {
    const document = read('#Safety part brake;\n#Public package P;\n#Trace dependency a to b;\n#Hazard fire : Fire;')
    expect(document.elements.map((member) => [member.metaclass, references(member)[0]])).toEqual([
      ['PartUsage', 'metadata Safety'],
      ['Package', 'metadata Public'],
      ['Dependency', 'metadata Trace'],
      ['Usage', 'metadata Hazard'],
    ])
  })
})

describe('dependencies', () => {
  it('reads dependencies with and without a name, between several elements', () => {
    const document = read('dependency a to b;\ndependency d from a, b to c, e::f { doc /* why */ }\ndependency <x> from a to b;')
    expect(document.elements.map((member) => [member.metaclass, member.category, member.name, references(member)])).toEqual([
      ['Dependency', 'relationship', undefined, ['client a', 'supplier b']],
      ['Dependency', 'relationship', 'd', ['client a', 'client b', 'supplier c', 'supplier e::f']],
      ['Dependency', 'relationship', undefined, ['client a', 'supplier b']],
    ])
    expect(document.elements[2]!.shortName).toBe('x')
  })
})
