import { describe, expect, it } from 'vitest'
import { element, outline, read, references } from './helpers'

// How SysML v2 connects things and what they do, as the spec's grammar writes it (SysML 2.0 8.2.2):
// connections, interfaces, flows, allocations, actions, states, calculations, requirements, cases
// and views, on our own small examples.

describe('connections, interfaces, allocations, bindings', () => {
  it('reads connections with connect, binary and n-ary, with and without a declaration', () => {
    const document = read(
      [
        'part def Car {',
        '  connection c : Link connect engine.outlet to [1] wheels.inlet;',
        '  connect a to b;',
        '  connection connect (a, b, c);',
        '  connection hub : Hub connect ( x ::> a, y references b );',
        '  connection d : Link { }',
        '}',
      ].join('\n'),
    )
    const [c, plain, nary, hub, d] = element(document, 'Car').members
    expect([c!.metaclass, c!.name, references(c!)]).toEqual(['ConnectionUsage', 'c', ['typing Link', 'end engine.outlet', 'end wheels.inlet']])
    expect(references(plain!)).toEqual(['end a', 'end b'])
    expect(references(nary!)).toEqual(['end a', 'end b', 'end c'])
    expect(references(hub!)).toEqual(['typing Hub', 'end a', 'end b'])
    expect(d!.metaclass).toBe('ConnectionUsage')
  })

  it('reads interfaces by their ends alone or with a declaration', () => {
    const document = read('part def Car {\n  interface tank.outlet to engine.inlet;\n  interface fuel : FuelLine connect tank.outlet to engine.inlet { }\n  interface (a, b);\n}')
    expect(element(document, 'Car').members.map((member) => [member.metaclass, member.name, references(member)])).toEqual([
      ['InterfaceUsage', undefined, ['end tank.outlet', 'end engine.inlet']],
      ['InterfaceUsage', 'fuel', ['typing FuelLine', 'end tank.outlet', 'end engine.inlet']],
      ['InterfaceUsage', undefined, ['end a', 'end b']],
    ])
  })

  it('reads allocations, bindings and successions', () => {
    const document = read(
      [
        'part def System {',
        '  allocation a : Alloc allocate logical to physical;',
        '  allocate f to c;',
        '  binding b bind x.y = z;',
        '  bind p = q;',
        '  succession s first one then two;',
        '  first three then four;',
        '}',
      ].join('\n'),
    )
    expect(element(document, 'System').members.map((member) => [member.metaclass, member.name, references(member)])).toEqual([
      ['AllocationUsage', 'a', ['typing Alloc', 'end logical', 'end physical']],
      ['AllocationUsage', undefined, ['end f', 'end c']],
      ['BindingConnectorAsUsage', 'b', ['end x.y', 'end z']],
      ['BindingConnectorAsUsage', undefined, ['end p', 'end q']],
      ['SuccessionAsUsage', 's', ['end one', 'end two']],
      ['SuccessionAsUsage', undefined, ['end three', 'end four']],
    ])
  })
})

describe('flows and messages', () => {
  it('reads flows by their ends, with a payload, and succession flows', () => {
    const document = read(
      [
        'part def Car {',
        '  flow tank.fuelOut to engine.fuelIn;',
        '  flow f of Fuel from tank.fuelOut to engine.fuelIn;',
        '  flow g : FuelFlow of fuel : Fuel [1] from a.x to b.y { }',
        '  flow of [2] Fuel from a to b;',
        '  succession flow s from a to b;',
        '  succession flow a.done to b.start;',
        '}',
      ].join('\n'),
    )
    expect(element(document, 'Car').members.map((member) => [member.metaclass, member.name, references(member)])).toEqual([
      ['FlowUsage', undefined, ['end tank.fuelOut', 'end engine.fuelIn']],
      ['FlowUsage', 'f', ['payload Fuel', 'end tank.fuelOut', 'end engine.fuelIn']],
      ['FlowUsage', 'g', ['typing FuelFlow', 'payload Fuel', 'end a.x', 'end b.y']],
      ['FlowUsage', undefined, ['payload Fuel', 'end a', 'end b']],
      ['SuccessionFlowUsage', 's', ['end a', 'end b']],
      ['SuccessionFlowUsage', undefined, ['end a.done', 'end b.start']],
    ])
  })

  it('reads messages and events', () => {
    const document = read(
      [
        'occurrence def Talk {',
        '  message ask of Question from alice.say to bob.hear;',
        '  message alice.say to bob.hear;',
        '  event occurrence start;',
        '  event alice.say;',
        '}',
      ].join('\n'),
    )
    expect(element(document, 'Talk').members.map((member) => [member.metaclass, member.name, references(member)])).toEqual([
      ['FlowUsage', 'ask', ['payload Question', 'end alice.say', 'end bob.hear']],
      ['FlowUsage', undefined, ['end alice.say', 'end bob.hear']],
      ['EventOccurrenceUsage', 'start', []],
      ['EventOccurrenceUsage', undefined, ['referenceSubsetting alice.say']],
    ])
  })
})

describe('actions', () => {
  it('reads an action with its successions, control nodes and the steps after then', () => {
    const document = read(
      [
        'action def Drive {',
        '  in action start;',
        '  first start;',
        '  then merge m;',
        '  then action accelerate : Accelerate { in speed : Real; }',
        '  then decide d;',
        '    if fast then brake;',
        '    else coast;',
        '  action brake; action coast;',
        '  join j; fork;',
        '  [1] then done;',
        '  then done;',
        '  action done;',
        '}',
      ].join('\n'),
    )
    expect(outline(document)).toEqual([
      'ActionDefinition Drive',
      '  ActionUsage start',
      '  InitialNode',
      '  MergeNode m',
      '  ActionUsage accelerate',
      '    ReferenceUsage speed',
      '  DecisionNode d',
      '  TransitionUsage',
      '  TransitionUsage',
      '  ActionUsage brake',
      '  ActionUsage coast',
      '  JoinNode j',
      '  ForkNode',
      '  SuccessionAsUsage',
      '  SuccessionAsUsage',
      '  ActionUsage done',
    ])
    expect(element(document, 'Drive::accelerate').afterThen).toBe(true)
    const [, , , , , guarded, otherwise] = element(document, 'Drive').members
    expect(references(guarded!)).toEqual(['expression fast', 'target brake'])
    expect(references(otherwise!)).toEqual(['target coast'])
  })

  it('reads send, accept, assign and terminate actions', () => {
    const document = read(
      [
        'action def Control {',
        '  send new Start() via sender to receiver;',
        '  action notify send msg to listener;',
        '  send via p to q;',
        '  accept sig : Signal via inbox;',
        '  accept Start;',
        '  accept after 5 [s];',
        '  accept at deadline;',
        '  accept when temperature > 100;',
        '  action wait accept s : S;',
        '  assign counter := counter + 1;',
        '  assign self.x.y := 0;',
        '  terminate;',
        '  terminate self;',
        '}',
      ].join('\n'),
    )
    expect(element(document, 'Control').members.map((member) => `${member.metaclass}${member.name ? ` ${member.name}` : ''}`)).toEqual([
      'SendActionUsage',
      'SendActionUsage notify',
      'SendActionUsage',
      'AcceptActionUsage',
      'AcceptActionUsage',
      'AcceptActionUsage',
      'AcceptActionUsage',
      'AcceptActionUsage',
      'AcceptActionUsage wait',
      'AssignmentActionUsage',
      'AssignmentActionUsage',
      'TerminateActionUsage',
      'TerminateActionUsage',
    ])
    expect(references(element(document, 'Control').members[3]!)).toEqual(['payload Signal', 'expression inbox'])
  })

  it('reads if, while, loop and for actions', () => {
    const document = read(
      [
        'action def Loops {',
        '  if x > 0 { action a; } else if x < 0 { action b; } else { action c; }',
        '  if ready action go { }',
        '  while i < 10 { assign i := i + 1; } until done;',
        '  loop { action tick; } until i >= 10;',
        '  loop action body { }',
        '  for w : Wheel in wheels { perform inflate; }',
        '  for i in 1..4 { }',
        '}',
      ].join('\n'),
    )
    expect(element(document, 'Loops').members.map((member) => member.metaclass)).toEqual([
      'IfActionUsage',
      'IfActionUsage',
      'WhileLoopActionUsage',
      'WhileLoopActionUsage',
      'WhileLoopActionUsage',
      'ForLoopActionUsage',
      'ForLoopActionUsage',
    ])
    const [ifElse] = element(document, 'Loops').members
    expect(outline(document).slice(1, 6)).toEqual(['  IfActionUsage', '    ActionUsage a', '    IfActionUsage', '      ActionUsage b', '      ActionUsage c'])
    expect(ifElse!.members.map((member) => member.metaclass)).toEqual(['ActionUsage', 'IfActionUsage'])
  })

  it('reads perform, and guarded successions after first', () => {
    const document = read('part def Car {\n  perform drive;\n  perform action steer : Steer;\n  perform providePower.generate redefines gen;\n  first a if ok then b;\n}')
    expect(element(document, 'Car').members.map((member) => [member.metaclass, member.name, references(member)])).toEqual([
      ['PerformActionUsage', undefined, ['referenceSubsetting drive']],
      ['PerformActionUsage', 'steer', ['typing Steer']],
      ['PerformActionUsage', undefined, ['referenceSubsetting providePower.generate', 'redefinition gen']],
      ['TransitionUsage', undefined, ['source a', 'expression ok', 'target b']],
    ])
  })
})

describe('states', () => {
  it('reads states with entry, do and exit, transitions of every form and parallel states', () => {
    const document = read(
      [
        'state def Engine {',
        '  entry; then off;',
        '  state off;',
        '  accept Start then on;',
        '  state on {',
        '    entry action warmUp;',
        '    do send Running() to dashboard;',
        '    exit assign running := false;',
        '  }',
        '  transition stop first on accept Stop if speed == 0 do action halt then off;',
        '  transition first on accept after 10 [min] then off;',
        '  transition on then off;',
        '  if overheated then off;',
        '}',
        'state def Both parallel {',
        '  state a; state b;',
        '}',
        'part def Car { exhibit state engine : Engine; exhibit modes parallel { } }',
      ].join('\n'),
    )
    expect(element(document, 'Engine').members.map((member) => `${member.metaclass}${member.name ? ` ${member.name}` : ''}${member.membership ? ` (${member.membership})` : ''}`)).toEqual([
      'ActionUsage (entry)',
      'SuccessionAsUsage',
      'StateUsage off',
      'TransitionUsage',
      'StateUsage on',
      'TransitionUsage stop',
      'TransitionUsage',
      'TransitionUsage',
      'TransitionUsage',
    ])
    expect(element(document, 'Engine::on').members.map((member) => [member.metaclass, member.membership])).toEqual([
      ['PerformActionUsage', 'entry'],
      ['SendActionUsage', 'do'],
      ['AssignmentActionUsage', 'exit'],
    ])
    const stop = element(document, 'Engine::stop')
    expect(references(stop)).toEqual(['source on', 'payload Stop', 'expression speed', 'target off'])
    expect(stop.members.map((member) => [member.metaclass, member.name])).toEqual([['PerformActionUsage', 'halt']])
    expect(element(document, 'Both').modifiers.isParallel).toBe(true)
    expect(element(document, 'Car').members.map((member) => member.metaclass)).toEqual(['ExhibitStateUsage', 'ExhibitStateUsage'])
    expect(element(document, 'Car').members[1]!.modifiers.isParallel).toBe(true)
  })
})

describe('calculations and constraints', () => {
  it('reads calculations with parameters, a return and a result expression', () => {
    const document = read(
      [
        'calc def Power {',
        '  in force : Real; in speed : Real;',
        '  return p : Real;',
        '  force * speed',
        '}',
        'calc total : Power { in force = 1; in speed = 2; }',
        'calc def Nothing { }',
      ].join('\n'),
    )
    expect(outline(document)).toEqual([
      'CalculationDefinition Power',
      '  ReferenceUsage force',
      '  ReferenceUsage speed',
      '  ReferenceUsage p',
      'CalculationUsage total',
      '  ReferenceUsage force',
      '  ReferenceUsage speed',
      'CalculationDefinition Nothing',
    ])
    expect(element(document, 'Power::p').membership).toBe('return')
  })

  it('reads constraints, asserted, negated and by reference', () => {
    const document = read(
      [
        'constraint def MaxMass { in mass : Real; mass <= 2000 }',
        'part def Car {',
        '  constraint c : MaxMass { in mass = m; }',
        '  assert constraint { m > 0 }',
        '  assert not c;',
        '  assert constraint ok : MaxMass;',
        '}',
      ].join('\n'),
    )
    expect(element(document, 'Car').members.map((member) => [member.metaclass, member.name, member.modifiers.isNegated])).toEqual([
      ['ConstraintUsage', 'c', false],
      ['AssertConstraintUsage', undefined, false],
      ['AssertConstraintUsage', undefined, true],
      ['AssertConstraintUsage', 'ok', false],
    ])
  })
})

describe('requirements, concerns, cases and views', () => {
  it('reads requirements with subjects, assumptions, requirements, frames and satisfactions', () => {
    const document = read(
      [
        "requirement def <'R1'> MassLimit {",
        '  doc /* The mass stays below the limit. */',
        '  subject car : Car;',
        '  attribute limit : Real;',
        '  assume constraint { limit > 0 }',
        '  require constraint { car.mass <= limit }',
        '  require c;',
        '  frame concern safety : Safety;',
        '  frame comfort;',
        '}',
        'concern def Safety { stakeholder driver : Person; }',
        'part def Context {',
        '  satisfy MassLimit by car;',
        '  satisfy requirement r : MassLimit by vehicle.car;',
        '  assert not satisfy requirement q : MassLimit;',
        '  requirement top : MassLimit { verify requirement checked : MassLimit; verify r; }',
        '}',
      ].join('\n'),
    )
    expect(element(document, 'MassLimit').members.map((member) => [member.metaclass, member.membership])).toEqual([
      ['Documentation', undefined],
      ['ReferenceUsage', 'subject'],
      ['AttributeUsage', undefined],
      ['ConstraintUsage', 'assume'],
      ['ConstraintUsage', 'require'],
      ['ConstraintUsage', 'require'],
      ['ConcernUsage', 'frame'],
      ['ConcernUsage', 'frame'],
    ])
    expect(element(document, 'MassLimit').shortName).toBe('R1')
    expect(element(document, 'Context').members.map((member) => [member.metaclass, member.name, references(member)])).toEqual([
      ['SatisfyRequirementUsage', undefined, ['referenceSubsetting MassLimit', 'satisfactionSubject car']],
      ['SatisfyRequirementUsage', 'r', ['typing MassLimit', 'satisfactionSubject vehicle.car']],
      ['SatisfyRequirementUsage', 'q', ['typing MassLimit']],
      ['RequirementUsage', 'top', ['typing MassLimit']],
    ])
    expect(element(document, 'Context').members[2]!.modifiers.isNegated).toBe(true)
    expect(element(document, 'Context::top').members.map((member) => [member.metaclass, member.membership])).toEqual([
      ['RequirementUsage', 'verify'],
      ['RequirementUsage', 'verify'],
    ])
  })

  it('reads cases, analyses, verifications and use cases with their objectives and results', () => {
    const document = read(
      [
        'analysis def FuelUse {',
        '  subject car : Car;',
        '  objective { doc /* find it */ }',
        '  return fuel : Real;',
        '  car.consumption * 100',
        '}',
        'verification def MassTest { subject car : Car; objective { verify requirement MassLimit; } }',
        'use case def Drive { subject car : Car; actor driver : Person; include use case start : Start; include park; }',
        'case def Generic;',
        'part def P { analysis a : FuelUse; verification v : MassTest; use case u : Drive; case c : Generic; }',
      ].join('\n'),
    )
    expect(element(document, 'Drive').members.map((member) => member.metaclass)).toEqual([
      'ReferenceUsage',
      'PartUsage',
      'IncludeUseCaseUsage',
      'IncludeUseCaseUsage',
    ])
    expect(element(document, 'P').members.map((member) => member.metaclass)).toEqual([
      'AnalysisCaseUsage',
      'VerificationCaseUsage',
      'UseCaseUsage',
      'CaseUsage',
    ])
  })

  it('reads views, viewpoints and renderings, with expose, render and filter', () => {
    const document = read(
      [
        'viewpoint def Structure { frame concern c; }',
        'rendering def Tree;',
        'view def PartsTree {',
        '  satisfy Structure;',
        '  filter @SysML::PartUsage;',
        '  render rendering tree : Tree;',
        '}',
        'view parts : PartsTree {',
        '  expose Vehicles::**;',
        '  expose Vehicles::Car;',
        '  render asTree;',
        '}',
      ].join('\n'),
    )
    expect(element(document, 'PartsTree').members.map((member) => [member.metaclass, member.membership])).toEqual([
      ['SatisfyRequirementUsage', undefined],
      ['ElementFilter', undefined],
      ['RenderingUsage', 'render'],
    ])
    const exposes = element(document, 'parts').members
    expect(exposes.map((member) => [member.metaclass, references(member)[0]])).toEqual([
      ['Expose', 'import Vehicles'],
      ['Expose', 'import Vehicles::Car'],
      ['RenderingUsage', 'referenceSubsetting asTree'],
    ])
    expect(exposes[0]!.import).toMatchObject({ namespace: false, recursive: true })
  })
})

describe('occurrences', () => {
  it('reads individuals, snapshots and timeslices', () => {
    const document = read(
      [
        'individual part def MyCar :> Car;',
        'individual part myCar : MyCar {',
        '  snapshot parked { :>> position = home; }',
        '  timeslice trip;',
        '  individual snapshot part atStart;',
        '}',
      ].join('\n'),
    )
    expect(outline(document)).toEqual([
      'PartDefinition MyCar',
      'PartUsage myCar',
      '  OccurrenceUsage parked',
      '    ReferenceUsage',
      '  OccurrenceUsage trip',
      '  PartUsage atStart',
    ])
    expect(element(document, 'myCar::parked').modifiers.portion).toBe('snapshot')
    expect(element(document, 'myCar::atStart').modifiers).toMatchObject({ isIndividual: true, portion: 'snapshot' })
  })
})
