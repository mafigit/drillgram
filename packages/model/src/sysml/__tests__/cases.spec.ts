import { describe, expect, it } from 'vitest'
import {
  ROOT_VIEW_ID,
  SYSML_CONNECTION_METACLASSES,
  SYSML_KEYWORD,
  SYSML_METACLASSES,
  VIEW_NOTATIONS,
  NOTATION_LABEL,
  addObject,
  applyEvent,
  checkWorkspace,
  connect,
  ensureViewInside,
  emptyWorkspace,
  isSysmlDefinition,
  isSysmlUsage,
  parseSysmlMessage,
  printSysmlMessage,
  SELF_MESSAGE,
  interactionLayout,
  sysmlCompartmentsOf,
  sysmlSubjectFrame,
  sysmlDiagramOfView,
  sysmlEventMarks,
  sysmlLifelineEvents,
  sysmlLifelineEventsOf,
  sysmlElementProblem,
  sysmlLineKeyword,
  sysmlRequirements,
  tidySysmlConnection,
  tidySysmlElement,
  validateWorkspace,
} from '../../index'
import type { Interaction, SysmlConnection, SysmlElement, Workspace } from '../../index'
import { readSysmlDiagram, writeSysmlDiagram } from '../text/index'

// Cases of SysML v2 (SysML 7/10), based on OMG SysML 2.0: use cases, analysis and verification
// cases and their actors in the one list and table of metaclasses; the include line; a verify from
// a verification case; and the sequence view, an interaction drawn in SysML's notation.

const L = ROOT_VIEW_ID
const box = (ws: Workspace, name: string, element: SysmlElement, view = L) => addObject(ws, view, 'box', name, { sysml: element })
const line = (ws: Workspace, from: string, to: string, metaclass: SysmlConnection['metaclass'], view = L) => connect(ws, view, from, to, undefined, undefined, { metaclass })

describe('cases in the layer of SysML', () => {
  it('are in the one list of metaclasses, definitions and usages, with their keywords; an actor is a usage', () => {
    const cases = ['UseCaseDefinition', 'UseCaseUsage', 'AnalysisCaseDefinition', 'AnalysisCaseUsage', 'VerificationCaseDefinition', 'VerificationCaseUsage', 'ActorUsage']
    for (const metaclass of cases) expect(SYSML_METACLASSES).toContain(metaclass)
    expect(cases.filter(isSysmlDefinition)).toEqual(['UseCaseDefinition', 'AnalysisCaseDefinition', 'VerificationCaseDefinition'])
    expect(cases.filter(isSysmlUsage)).toEqual(['UseCaseUsage', 'AnalysisCaseUsage', 'VerificationCaseUsage', 'ActorUsage'])
    expect(SYSML_KEYWORD).toMatchObject({
      UseCaseDefinition: 'use case def',
      UseCaseUsage: 'use case',
      AnalysisCaseDefinition: 'analysis def',
      AnalysisCaseUsage: 'analysis',
      VerificationCaseDefinition: 'verification def',
      VerificationCaseUsage: 'verification',
      ActorUsage: 'actor',
    })
  })

  it('bring occurrences, the owners and lifelines of a sequence view, a definition and a usage', () => {
    expect(isSysmlDefinition('OccurrenceDefinition')).toBe(true)
    expect(isSysmlUsage('OccurrenceUsage')).toBe(true)
    expect(SYSML_KEYWORD).toMatchObject({ OccurrenceDefinition: 'occurrence def', OccurrenceUsage: 'occurrence' })
    expect(tidySysmlElement({ metaclass: 'OccurrenceUsage', type: 'Ping', objective: 'x' })).toEqual({ metaclass: 'OccurrenceUsage', type: 'Ping' })
  })

  it('keep a subject and an objective; a usage its type; an actor its type and multiplicity, no subject', () => {
    expect(tidySysmlElement({ metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' }, objective: '  Get there.\n  Safely. ', type: 'X' })).toEqual({
      metaclass: 'UseCaseDefinition',
      subject: { name: 'vehicle', type: 'Vehicle' },
      objective: 'Get there.\n  Safely.',
    })
    expect(tidySysmlElement({ metaclass: 'VerificationCaseUsage', type: 'MassTest', objective: ' ' })).toEqual({ metaclass: 'VerificationCaseUsage', type: 'MassTest' })
    expect(tidySysmlElement({ metaclass: 'AnalysisCaseUsage', subject: { name: 'v' }, objective: 'Fast.' })).toEqual({ metaclass: 'AnalysisCaseUsage', subject: { name: 'v' }, objective: 'Fast.' })
    expect(tidySysmlElement({ metaclass: 'ActorUsage', type: 'Driver', multiplicity: '[1]', subject: { name: 'v' }, objective: 'x' })).toEqual({ metaclass: 'ActorUsage', type: 'Driver', multiplicity: '1' })
    // A part has no objective.
    expect(tidySysmlElement({ metaclass: 'PartDefinition', objective: 'x' })).toEqual({ metaclass: 'PartDefinition' })
  })

  it('check only the form of an objective, saying which metaclasses have one', () => {
    expect(sysmlElementProblem({ metaclass: 'UseCaseUsage', objective: 'Get there.' })).toBeUndefined()
    expect(sysmlElementProblem({ metaclass: 'UseCaseUsage', objective: '  ' })).toBe('its objective is empty')
    expect(sysmlElementProblem({ metaclass: 'PartUsage', objective: 'x' })).toBe(
      'only a use case definition or an analysis case definition or a verification case definition or a use case usage or an analysis case usage or a verification case usage has an objective',
    )
    expect(sysmlElementProblem({ metaclass: 'ActorUsage', subject: { name: 'v' } })).toMatch(/^only .* has a subject$/)
  })

  it('show the objective in a compartment and the subject as the frame around the case; an actor its type in its title', () => {
    expect(sysmlCompartmentsOf({ metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' }, objective: 'Get there.', attributes: [{ name: 'distance', type: 'Real' }] })).toEqual([
      { name: 'attributes', rows: ['distance : Real'] },
      { name: 'objective', rows: ['Get there.'] },
    ])
    expect(sysmlCompartmentsOf({ metaclass: 'ActorUsage', type: 'Driver' })).toEqual([])
    // The frame says the subject as SysML writes it, of a case only: a requirement's stays a compartment.
    expect(sysmlSubjectFrame({ metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' } })).toBe('vehicle : Vehicle')
    expect(sysmlSubjectFrame({ metaclass: 'AnalysisCaseUsage', subject: { name: 'front wheel', type: 'Wheel', multiplicity: '2' } })).toBe('front wheel : Wheel[2]')
    expect(sysmlSubjectFrame({ metaclass: 'UseCaseDefinition' })).toBeUndefined()
    expect(sysmlSubjectFrame({ metaclass: 'RequirementDefinition', subject: { name: 'v', type: 'Vehicle' } })).toBeUndefined()
    expect(sysmlCompartmentsOf({ metaclass: 'RequirementDefinition', subject: { name: 'v', type: 'Vehicle' } })).toEqual([{ name: 'subject', rows: ['v : Vehicle'] }])
  })

  it('include a use case with a dashed line that says «include»', () => {
    expect(SYSML_CONNECTION_METACLASSES).toContain('Include')
    expect(tidySysmlConnection({ metaclass: 'Include' })).toEqual({ metaclass: 'Include' })
    expect(sysmlLineKeyword({ metaclass: 'Include' })).toBe('«include»')
  })

  it('verify a requirement from a verification case: the grid says the case verifies it', () => {
    let ws = emptyWorkspace()
    ws = box(ws, 'massLimit', { metaclass: 'RequirementUsage', shortName: 'R1' })
    ws = box(ws, 'Mass Test', { metaclass: 'VerificationCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' } })
    const [requirement, test] = ws.model.objects.map((object) => object.id)
    ws = line(ws, test!, requirement!, 'Verify')
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(sysmlRequirements(ws)[0]!.verifiedBy).toEqual([{ id: test, name: 'Mass Test' }])
  })
})

describe('the hints about cases (SysML 7/10)', () => {
  const said = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.ruleSet === 'sysml').map((hint) => `${hint.rule}: ${hint.message}`)

  it('say when an include does not join two use cases, and when an actor stands in no case', () => {
    let ws = emptyWorkspace()
    ws = box(ws, 'Drive', { metaclass: 'UseCaseDefinition' })
    ws = box(ws, 'Start', { metaclass: 'UseCaseDefinition' })
    ws = box(ws, 'engine', { metaclass: 'PartUsage' })
    const [drive, start, engine] = ws.model.objects.map((object) => object.id)
    ws = line(ws, drive!, start!, 'Include')
    expect(said(ws)).toEqual([])
    ws = line(ws, drive!, engine!, 'Include')
    expect(said(ws)).toEqual(["sysml.include-end: Include 'Drive' to 'engine' ends at Part 'engine', which is no use case: SysML's include joins two use cases"])
    // An actor at the top stands in no case; inside one it does.
    let actors = box(emptyWorkspace(), 'driver', { metaclass: 'ActorUsage' })
    expect(said(actors)).toEqual(["sysml.actor-owner: Actor 'driver' stands in no case or requirement: SysML's actor is one of a case or a requirement"])
    actors = box(actors, 'Drive', { metaclass: 'UseCaseDefinition' })
    actors = ensureViewInside(actors, 'Drive')
    actors = box(actors, 'passenger', { metaclass: 'ActorUsage' }, 'inside-Drive')
    expect(actors.model.objects.find((object) => object.name === 'passenger')?.parent).toBe('Drive')
    expect(said(actors)).toEqual(["sysml.actor-owner: Actor 'driver' stands in no case or requirement: SysML's actor is one of a case or a requirement"])
  })

  it('say when an actor or a subject is typed by no part or item def, a case by no case def of its kind; a perform by no action or case is the behaviour\'s', () => {
    let ws = emptyWorkspace()
    ws = box(ws, 'Vehicle', { metaclass: 'PartDefinition' })
    ws = box(ws, 'Driver', { metaclass: 'PartDefinition' })
    ws = box(ws, 'Fuel', { metaclass: 'ItemDefinition' })
    ws = box(ws, 'FuelPort', { metaclass: 'PortDefinition' })
    ws = box(ws, 'Start', { metaclass: 'UseCaseDefinition' })
    ws = box(ws, 'Run', { metaclass: 'ActionDefinition' })
    ws = box(ws, 'driver', { metaclass: 'PartUsage', type: 'Driver' })
    // A case's subject and actors typed well: no hint.
    ws = box(ws, 'Drive', { metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' } })
    ws = ensureViewInside(ws, 'Drive')
    ws = box(ws, 'person', { metaclass: 'ActorUsage', type: 'Driver' }, 'inside-Drive')
    ws = box(ws, 'load', { metaclass: 'ActorUsage', type: 'Fuel' }, 'inside-Drive')
    ws = box(ws, 'start', { metaclass: 'UseCaseUsage', type: 'Start' })
    ws = box(ws, 'run', { metaclass: 'PerformActionUsage', type: 'Run' })
    ws = box(ws, 'drive', { metaclass: 'PerformActionUsage', type: 'Drive' })
    // A case is an action: a perform may perform one.
    ws = box(ws, 'go', { metaclass: 'PerformActionUsage', performs: 'start' })
    // A name not in the workspace, or of the standard library, is no business of this rule.
    ws = box(ws, 'Test', { metaclass: 'VerificationCaseDefinition', subject: { name: 'v', type: 'Elsewhere' } })
    expect(said(ws).filter((hint) => hint.startsWith('sysml.case-typing') || hint.startsWith('sysml.perform-action'))).toEqual([])

    // Typed by what does not fit: a warning each, nothing refused.
    ws = box(ws, 'pump', { metaclass: 'ActorUsage', type: 'FuelPort' }, 'inside-Drive')
    ws = box(ws, 'Refuel', { metaclass: 'UseCaseDefinition', subject: { name: 'port', type: 'FuelPort' } })
    ws = box(ws, 'Check', { metaclass: 'AnalysisCaseDefinition', subject: { name: 'who', type: 'driver' } })
    ws = box(ws, 'park', { metaclass: 'UseCaseUsage', type: 'Vehicle' })
    ws = box(ws, 'test', { metaclass: 'VerificationCaseUsage', type: 'Start' })
    ws = box(ws, 'carry', { metaclass: 'PerformActionUsage', type: 'Fuel' })
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(said(ws).filter((hint) => hint.startsWith('sysml.case-typing'))).toEqual([
      "sysml.case-typing: Actor 'pump' is typed by Port def 'FuelPort': SysML types an actor by a part or item definition",
      "sysml.case-typing: Subject 'port' of Use case def 'Refuel' is typed by Port def 'FuelPort': SysML types a subject by a part or item definition",
      "sysml.case-typing: Subject 'who' of Analysis def 'Check' is typed by Part 'driver', a usage: SysML types a subject by a part or item definition",
      "sysml.case-typing: Use case 'park' is typed by Part def 'Vehicle': SysML types a use case by a use case definition",
      "sysml.case-typing: Verification 'test' is typed by Use case def 'Start': SysML types a verification case by a verification case definition",
    ])
    // A perform's type is the behaviour's rule, one rule for a perform, not two.
    expect(said(ws).filter((hint) => hint.startsWith('sysml.perform-action'))).toEqual([
      "sysml.perform-action: Perform action 'carry' is typed by Item def 'Fuel': SysML performs an action or a case, typed by its definition",
    ])
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'sysml.case-typing').every((hint) => hint.severity === 'warning')).toBe(true)
  })
})

describe('the sequence view (SysML 7/10)', () => {
  it('draws the event occurrences a message starts or ends at on their lifelines, at its row', () => {
    const interaction: Interaction = {
      lifelines: [{ object: 'a' }, { object: 'b' }],
      fragments: [
        { id: 'm1', kind: 'async', from: 'a', to: 'b', text: 'ping', sysml: { fromEvent: 'sent' } },
        { id: 'm2', kind: 'async', from: 'b', to: 'a', text: 'pong' },
        { id: 'm3', kind: 'sync', from: 'b', to: 'b', text: 'think', sysml: { fromEvent: 'start', toEvent: 'done' } },
      ],
    }
    const laid = interactionLayout({ lifelines: [{ id: 'a', size: { width: 120, height: 60 } }, { id: 'b', size: { width: 120, height: 60 } }], interaction }, (text) => ({ width: text.length * 7, height: 18 }))
    const [a, b] = laid.lifelines
    const [m1, , m3] = laid.messages
    expect(sysmlEventMarks(interaction, laid)).toEqual([
      { message: 'm1', end: 'from', lifeline: 'a', name: 'sent', x: a!.x, y: m1!.y },
      // A message to itself ends below where it starts.
      { message: 'm3', end: 'from', lifeline: 'b', name: 'start', x: b!.x, y: m3!.y },
      { message: 'm3', end: 'to', lifeline: 'b', name: 'done', x: b!.x, y: m3!.y + SELF_MESSAGE.height },
    ])
    // On a workspace, kept on the message through the check.
    let ws = emptyWorkspace()
    ws = applyEvent(ws, { type: 'interactionAdded', view: L, name: 'Ping', notation: 'sysmlSequence' })
    const view = ws.views.at(-1)!
    ws = applyEvent(ws, { type: 'objectAdded', view: view.id, kind: 'box', name: 'a', details: { sysml: { metaclass: 'PartUsage' } } })
    ws = applyEvent(ws, { type: 'objectAdded', view: view.id, kind: 'box', name: 'b', details: { sysml: { metaclass: 'PartUsage' } } })
    const [first, second] = ws.model.objects.map((object) => object.id)
    const id = view.interaction!
    const withEvents: Workspace = { ...ws, interactions: { [id]: { ...ws.interactions![id]!, fragments: [{ id: 'm1', kind: 'async', from: first!, to: second!, text: 'ping', sysml: { fromEvent: 'sent' } }] } } }
    expect(() => validateWorkspace(withEvents)).not.toThrow()
    const broken: Workspace = { ...withEvents, interactions: { [id]: { ...withEvents.interactions![id]!, fragments: [{ id: 'm1', kind: 'async', from: first!, to: second!, text: 'ping', sysml: { fromEvent: ' ' } }] } } }
    expect(() => validateWorkspace(broken)).toThrow(/event occurrence/)
  })

  it('draws the event occurrences no message starts or ends at on their lifelines too, in their order between the others', () => {
    const interaction: Interaction = {
      lifelines: [{ object: 'a' }, { object: 'b' }],
      fragments: [
        { id: 'm1', kind: 'async', from: 'a', to: 'b', text: 'ping', sysml: { fromEvent: 'sent' } },
        { id: 'm2', kind: 'async', from: 'b', to: 'a', text: 'pong', sysml: { toEvent: 'heard' } },
      ],
    }
    const laid = interactionLayout({ lifelines: [{ id: 'a', size: { width: 120, height: 60 } }, { id: 'b', size: { width: 120, height: 60 } }], interaction }, (text) => ({ width: text.length * 7, height: 18 }))
    const [a, b] = laid.lifelines
    const [m1, m2] = laid.messages
    // The event occurrences of each lifeline's box, as its kept text declares them, in order.
    expect(sysmlLifelineEvents(['event occurrence ready;', 'attribute x;', "then event occurrence 'after all' : Done;", 'event occurrence sent;', 'then event occurrence heard { doc /* Heard. */ }', 'event occurrence wait;'])).toEqual(['ready', 'after all', 'sent', 'heard', 'wait'])
    expect(sysmlLifelineEvents(undefined)).toEqual([])
    const events: Record<string, string[]> = { a: ['ready', 'sent', 'between', 'heard', 'after'], b: ['idle'] }
    const marks = sysmlEventMarks(interaction, laid, (lifeline) => events[lifeline] ?? [])
    const at = (lifeline: string, name: string) => marks.find((mark) => mark.lifeline === lifeline && mark.name === name)
    expect(marks.filter((mark) => mark.message !== undefined)).toHaveLength(2)
    // Before the first that a message meets, between two, after the last; on a lifeline no message meets, along it.
    expect(at('a', 'ready')).toMatchObject({ x: a!.x })
    expect(at('a', 'ready')!.y).toBeGreaterThan(a!.top)
    expect(at('a', 'ready')!.y).toBeLessThan(m1!.y)
    expect(at('a', 'between')!.y).toBe((m1!.y + m2!.y) / 2)
    expect(at('a', 'after')!.y).toBe((m2!.y + a!.bottom) / 2)
    expect(at('b', 'idle')).toEqual({ lifeline: 'b', name: 'idle', x: b!.x, y: (b!.top + b!.bottom) / 2 })
    // One a message meets is drawn once, at that message.
    expect(marks.filter((mark) => mark.name === 'sent')).toHaveLength(1)
  })

  it('draws on a lifeline the event occurrences of the parts nested in it that are no lifelines of their own (#103)', () => {
    const objects = [
      { id: 'v', name: 'vehicle', sysml: { metaclass: 'PartUsage' as const, unmapped: ['event occurrence started;'] } },
      { id: 'c', name: 'controller', parent: 'v', sysml: { metaclass: 'PartUsage' as const, unmapped: ['event occurrence sensed;'] } },
      { id: 's', name: 'sensor', parent: 'c', sysml: { metaclass: 'PartUsage' as const, unmapped: ['event occurrence read;'] } },
      { id: 'e', name: 'engine', parent: 'v', sysml: { metaclass: 'PartUsage' as const, unmapped: ['event occurrence fuelled;'] } },
    ]
    expect(sysmlLifelineEventsOf(objects, 'v', new Set(['v', 'e']))).toEqual(['started', 'controller.sensed', 'controller.sensor.read'])
    expect(sysmlLifelineEventsOf(objects, 'e', new Set(['v', 'e']))).toEqual(['fuelled'])
    expect(sysmlLifelineEventsOf(objects, 'x', new Set(['x']))).toEqual([])
  })

  it('comes in with an import with a lifeline of a nested part, and one message of no ends (#103)', () => {
    const text = `part def Other {
    part controller;
}
occurrence def Cruise {
    part driver {
        event setSpeed.sourceEvent;
    }
    part vehicle {
        part controller {
            event setSpeed.targetEvent;
        }
    }
    message setSpeed of SetSpeed;
    message ack from vehicle.controller to driver;
}
`
    const { diagram } = readSysmlDiagram(text)
    const ws = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: L, diagram })
    expect(() => validateWorkspace(ws)).not.toThrow()
    const sequence = ws.views.find((view) => view.notation === 'sysmlSequence')!
    const interaction = ws.interactions![sequence.interaction!]!
    const name = (id: string) => ws.model.objects.find((object) => object.id === id)!.name
    expect(interaction.lifelines.map((lifeline) => name(lifeline.object))).toEqual(['driver', 'controller'])
    // The nested part of the sequence's own, not the box of that name elsewhere.
    const vehicle = ws.model.objects.find((object) => object.name === 'vehicle')!
    expect(interaction.lifelines.map((lifeline) => ws.model.objects.find((object) => object.id === lifeline.object)!.parent)).toEqual([ws.model.objects.find((object) => object.name === 'Cruise')!.id, vehicle.id])
    expect(ws.model.objects.filter((object) => object.name === 'controller')).toHaveLength(2)
    expect(interaction.fragments.map((message) => 'from' in message && [name(message.from), name(message.to), message.text, message.sysml])).toEqual([
      ['driver', 'controller', 'setSpeed of SetSpeed', { byEvents: true }],
      ['controller', 'driver', 'ack', undefined],
    ])
    expect(writeSysmlDiagram(sysmlDiagramOfView(ws, L))).toBe(text)
  })

  it('is a notation of its own, "SysML sequence view"', () => {
    expect(VIEW_NOTATIONS).toContain('sysmlSequence')
    expect(NOTATION_LABEL.sysmlSequence).toBe('SysML sequence view')
  })

  it('is an interaction drawn in SysML\'s notation, its boxes the lifelines, its messages written with their payload', () => {
    let ws = emptyWorkspace()
    ws = applyEvent(ws, { type: 'interactionAdded', view: L, name: 'Start up', notation: 'sysmlSequence' })
    const view = ws.views.at(-1)!
    expect(view).toMatchObject({ name: 'Start up', notation: 'sysmlSequence' })
    expect(view.interaction).toBeDefined()
    ws = applyEvent(ws, { type: 'objectAdded', view: view.id, kind: 'box', name: 'driver', details: { sysml: { metaclass: 'PartUsage', type: 'Driver' } } })
    ws = applyEvent(ws, { type: 'objectAdded', view: view.id, kind: 'box', name: 'car', details: { sysml: { metaclass: 'PartUsage', type: 'Car' } } })
    const [driver, car] = ws.model.objects.map((object) => object.id)
    ws = applyEvent(ws, { type: 'messageAdded', view: view.id, kind: 'async', from: driver!, to: car!, text: 'start of StartCmd' })
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(ws.interactions![view.interaction!]!.lifelines.map((one) => one.object)).toEqual([driver, car])
    // The view as SysML v2 writes it: its lifelines, and the interaction they stand in.
    const diagram = sysmlDiagramOfView(ws, view.id)
    expect(diagram.notation).toBe('sysmlSequence')
    expect(diagram.elements.map((element) => element.name)).toEqual(['driver', 'car'])
    expect(Object.values(diagram.referred ?? {})).toEqual([
      expect.objectContaining({ name: 'Start up', notation: 'sysmlSequence', interaction: expect.objectContaining({ fragments: [expect.objectContaining({ from: driver, to: car, text: 'start of StartCmd' })] }) }),
    ])
  })

  it('comes in with an import: the messages of an owner a sequence view of that owner, its lifelines the owner\'s parts', () => {
    const text = `part def Driver;
part def StartUp {
    part driver : Driver;
    part car;
    message start of StartCmd from driver to car;
    then message ready from car to driver;
}
`
    const { diagram } = readSysmlDiagram(text)
    let ws = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: L, diagram })
    expect(() => validateWorkspace(ws)).not.toThrow()
    const startUp = ws.model.objects.find((object) => object.name === 'StartUp')!
    const sequence = ws.views.find((view) => view.notation === 'sysmlSequence')!
    expect(sequence).toMatchObject({ name: 'StartUp', scope: startUp.id })
    const interaction = ws.interactions![sequence.interaction!]!
    const name = (id: string) => ws.model.objects.find((object) => object.id === id)!
    expect(interaction.lifelines.map((lifeline) => name(lifeline.object).name)).toEqual(['driver', 'car'])
    expect(interaction.lifelines.every((lifeline) => name(lifeline.object).parent === startUp.id)).toBe(true)
    expect(ws.model.objects.filter((object) => object.name === 'driver')).toHaveLength(1)
    expect(interaction.fragments.map((message) => 'text' in message && message.text)).toEqual(['start of StartCmd', 'ready'])
    // Written back from the view the text came onto, unedited: the same text.
    expect(writeSysmlDiagram(sysmlDiagramOfView(ws, L))).toBe(text)
    ws = applyEvent(ws, { type: 'messageMoved', view: sequence.id, message: interaction.fragments[1]!.id, position: 0 })
    expect(writeSysmlDiagram(sysmlDiagramOfView(ws, L))).toContain('    message ready from car to driver;\n    then message start of StartCmd from driver to car;\n')
  })

  it('reads and prints a message as SysML writes it: a name, a payload, both or neither', () => {
    expect(parseSysmlMessage('start of StartCmd')).toEqual({ name: 'start', payload: 'StartCmd' })
    expect(parseSysmlMessage('of StartCmd')).toEqual({ payload: 'StartCmd' })
    expect(parseSysmlMessage("'turn on'")).toEqual({ name: 'turn on' })
    expect(parseSysmlMessage('')).toEqual({})
    // Text that is no SysML message is its name.
    expect(parseSysmlMessage('placeOrder()')).toEqual({ name: 'placeOrder()' })
    expect(printSysmlMessage({ name: 'start', payload: 'StartCmd' })).toBe('start of StartCmd')
    expect(printSysmlMessage({ name: 'turn on' })).toBe("'turn on'")
    expect(printSysmlMessage({ payload: 'Ping' })).toBe('of Ping')
    expect(printSysmlMessage({ name: 'placeOrder()' })).toBe("'placeOrder()'")
    // A payload with how many of it (#103).
    expect(parseSysmlMessage('publish of Publish[1]')).toEqual({ name: 'publish', payload: 'Publish[1]' })
    expect(parseSysmlMessage('of Ping [0..*]')).toEqual({ payload: 'Ping [0..*]' })
  })
})
