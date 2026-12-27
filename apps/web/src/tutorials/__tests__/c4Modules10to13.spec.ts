// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, checkpointEvent, deriveCheckpoints, deploymentsOf, emptyWorkspace, frameOfView, holdsCard, openView, walkCourse } from '@drillgram/model'
import type { Check, Module, Nav, StateCheck, Step, Tutorial, Workspace, WorkspaceEvent } from '@drillgram/model'
import { stepProblems } from '@drillgram/model/tutorial-integrity'
import { tutorialKey } from '../../export/viewKey'
import { SHOW_ME_ANCHORS } from '../anchors'
import { BOXES, DEVELOPMENT, LIVE, boxId, inside, lineId, namedView } from '../c4/bikeShare'
import type { BoxKey } from '../c4/bikeShare'
import { c4Tutorial } from '../c4/course'
import { MODEL_BY_MODULE, landscape, played } from '../c4/parts'
import { START, TELEMETRY_SEED, messageBusSeed } from '../c4/seeds'
import { layoutProblems } from './arranged'
import { lintCourse } from './textLint'

// Modules 10 to 13 of the C4 course (Tutorial 9/11): where it runs, the landscape, teams and
// queues, notation in depth. The course's integrity test (c4Course.spec.ts) plays them after the
// modules before them as they are; this one also plays them after the model parts.ts says modules
// 0 to 9 build, and checks what each must leave behind for the modules after it.

const MINE = [10, 11, 12, 13] as const
const files = import.meta.glob<string>('../c4/modules/*.md', { query: '?raw', import: 'default', eager: true })
const moduleOf = (m: number): Module => c4Tutorial.modules[m]!
/** The course played step by step, once: a walk of all its modules takes over a second. */
const COURSE = walkCourse(c4Tutorial)
const stepsOf = (m: number) => moduleOf(m).steps
/** Every text of a step a learner reads: its text, for touch, hints and its quiz. */
function stepWords(step: Step): string[] {
  const options = step.kind !== 'quiz' ? [] : step.quiz.type === 'choose' ? step.quiz.options : step.quiz.type === 'sort' ? step.quiz.cards : step.quiz.type === 'order' ? step.quiz.items : []
  return [step.text, step.touch ?? '', ...(step.hints ?? []), ...(step.kind === 'quiz' ? [step.quiz.question] : []), ...options.flatMap((o) => [o.text, o.why])]
}
/** Every text of a module a learner reads, what to remember too. */
const textsOf = (m: number) => [...stepsOf(m).flatMap(stepWords), moduleOf(m).remember ?? '']
const idsOf = (m: number) => stepsOf(m).map((step) => step.id)

/** The `##` sections of a module's Markdown, in order: the id each is headed by, and its text. */
function sections(markdown: string): [string, string][] {
  const parts = markdown.split(/^## +(.*)$/m)
  const found: [string, string][] = []
  for (let i = 1; i < parts.length; i += 2) found.push([parts[i]!.trim(), (parts[i + 1] ?? '').trim()])
  return found
}

const checkpoints = deriveCheckpoints(c4Tutorial)
/** The workspace after module `m`, as the course makes it. */
const after = (m: number): Workspace => checkpoints[m + 1]!
const objectOf = (ws: Workspace, key: BoxKey) => ws.model.objects.find((o) => o.id === boxId(ws, key))
const findStep = (id: string): Step => MINE.flatMap(stepsOf).find((step) => step.id === id)!
const checkOf = (stepId: string, checkId: string): StateCheck => {
  const step = findStep(stepId)
  return (step.kind === 'do' || step.kind === 'fix' ? step.checks.find((check: Check) => check.id === checkId) : undefined) as StateCheck
}
const viewNamed = (ws: Workspace, id: string | undefined) => ws.views.find((v) => v.id === id)
const environmentNames = (ws: Workspace, key: BoxKey) =>
  deploymentsOf(ws, boxId(ws, key)!).map((node) => {
    let top = ws.model.objects.find((o) => o.id === node)
    while (top?.parent !== undefined) top = ws.model.objects.find((o) => o.id === top!.parent)
    return ws.views.find((v) => v.scope === undefined && v.name !== undefined && Object.hasOwn(v.positions, top!.id))?.name
  })

describe('modules 10 to 13 of the C4 course', () => {
  for (const m of MINE) {
    describe(`module ${m} "${moduleOf(m).title}"`, () => {
      it('has 5 to 10 steps and a card of 3 to 5 lines to remember', () => {
        expect(stepsOf(m).length).toBeGreaterThanOrEqual(5)
        expect(stepsOf(m).length).toBeLessThanOrEqual(10)
        const lines = (moduleOf(m).remember ?? '').split('\n').filter((line) => line.trim() !== '')
        expect(lines.length).toBeGreaterThanOrEqual(3)
        expect(lines.length).toBeLessThanOrEqual(5)
      })

      it('takes the text of each step from its section of the Markdown, in order', () => {
        const markdown = files[`../c4/modules/m${m}.md`]
        expect(markdown, `m${m}.md`).toBeDefined()
        const found = sections(markdown ?? '')
        expect(found.map(([id]) => id)).toEqual(stepsOf(m).map((step) => step.id))
        for (const [id, said] of found) expect(stepsOf(m).find((step) => step.id === id)?.text, id).toBe(said)
      })

      it('has steps to do or fix, and quizzes', () => {
        expect(stepsOf(m).some((step) => step.kind === 'do' || step.kind === 'fix')).toBe(true)
        expect(stepsOf(m).some((step) => step.kind === 'quiz')).toBe(true)
      })
    })
  }

  it('never opens a step with its own title again, nor names a module by its number', () => {
    for (const m of MINE) {
      for (const step of stepsOf(m)) expect(step.text.replace(/[*_]/g, '').trim().toLowerCase().startsWith(step.title.toLowerCase()), step.id).toBe(false)
      expect(textsOf(m).join(' '), `module ${m}`).not.toMatch(/\bmodules? \d/i)
    }
  })

  it('ends every module with when to skip it: a card to read, after its last quiz', () => {
    for (const m of MINE) {
      const steps = stepsOf(m)
      const last = steps[steps.length - 1]!
      expect([last.kind, last.title], `module ${m}`).toEqual(['read', 'When to skip it'])
      expect(last.text, `module ${m}`).toMatch(/\bskip\b/i)
      expect(steps.slice(0, -1).some((step) => step.kind === 'quiz'), `module ${m}`).toBe(true)
    }
  })

  it('opens a box with Open, never with a double-click, which names or describes it', () => {
    for (const m of MINE) {
      const said = textsOf(m).filter((text) => /double-click/i.test(text) && !/double-click (its|the line's) label/i.test(text))
      expect(said, `module ${m}`).toEqual([])
    }
  })

  it("reaches a card's More actions at the fit, in the bar over the selected card, without zooming in", () => {
    for (const m of MINE) expect(textsOf(m).join(' '), `module ${m}`).not.toMatch(/zoom(ed)? in\b[^.]*buttons|buttons[^.]*zoom(ed)? in\b/i)
  })

  it('says in words of its own what is drawn whole, without its insides', () => {
    for (const m of MINE) expect(textsOf(m).join(' '), `module ${m}`).not.toMatch(/opaque|circuit board/i)
  })

  it('keeps to the text rules in steps, hints, quizzes and what to remember', () => {
    const mine: Tutorial = { ...c4Tutorial, modules: MINE.map(moduleOf) }
    expect(lintCourse('c4', mine, { anchors: new Set(SHOW_ME_ANCHORS) })).toEqual([])
  })
})

describe('module 10, where it runs', () => {
  it('runs Ride Platform in Development and in Live, each container where it runs', () => {
    const ws = after(10)
    expect(namedView(ws, DEVELOPMENT)).toBeDefined()
    expect(namedView(ws, LIVE)).toBeDefined()
    for (const key of ['rideApi', 'lockGateway', 'rideStore', 'lockEvents', 'riderApp', 'opsConsole'] as const) expect(environmentNames(ws, key), key).toEqual(expect.arrayContaining([DEVELOPMENT, LIVE]))
    expect(environmentNames(ws, 'tripArchive')).toEqual([LIVE])
    // The lock firmware runs only on bikes; the simulator only in development.
    expect(deploymentsOf(ws, boxId(ws, 'smartLock')!).map((node) => ws.model.objects.find((o) => o.id === node)?.name)).toEqual([BOXES.bike.name])
    expect(objectOf(ws, 'lockSimulator')?.parent).toBe(boxId(ws, 'docker'))
  })

  it('draws DNS and the load balancer as infrastructure nodes holding nothing, three deep, with a count', () => {
    const ws = after(10)
    for (const key of ['dns', 'loadBalancer'] as const) {
      expect(objectOf(ws, key)?.kind).toBe('infrastructureNode')
      expect(ws.model.objects.filter((o) => o.parent === boxId(ws, key))).toEqual([])
    }
    expect(objectOf(ws, 'rideApiPod')?.parent).toBe(boxId(ws, 'kubernetes'))
    expect(objectOf(ws, 'kubernetes')?.parent).toBe(boxId(ws, 'cloudRegion'))
    expect(objectOf(ws, 'rideApiPod')?.instances).toBe('2..6')
  })

  it('runs the Payment Provider in Live alone, whole, and draws the Bike as a device the key explains', () => {
    const ws = after(10)
    const provider = boxId(ws, 'paymentProvider')!
    expect(environmentNames(ws, 'paymentProvider')).toEqual([LIVE])
    expect(ws.model.objects.filter((o) => o.parent === provider)).toEqual([])
    expect(ws.model.connections.find((c) => c.id === lineId(ws, 'apiCharges'))?.line).toBeUndefined()
    expect(objectOf(ws, 'bike')?.shape).toBe('device')
    expect(ws.key?.meanings?.['shape:deploymentNode:device']).toBeTruthy()
    expect(tutorialKey(ws, { view: namedView(ws, LIVE)!.id }).map((entry) => entry.id)).toContain('shape:deploymentNode:device')
  })

  it('develops on a workstation of its own per developer, with a real phone and tablet beside it, not a laptop', () => {
    const ws = after(10)
    const development = namedView(ws, DEVELOPMENT)!
    const top = ws.model.objects.filter((o) => o.parent === undefined && Object.hasOwn(development.positions, o.id))
    expect(top.map((o) => o.name)).toEqual(['Dev Workstation', 'Test Phone', 'Workshop Tablet'])
    expect(objectOf(ws, 'docker')?.parent).toBe(top[0]!.id)
    expect(textsOf(10).join(' ')).not.toMatch(/laptop|sandbox|emulator|private link|registry|availability zone|subnet/i)
  })

  it('records the decision for the lock simulator, linked to it, on faults made to order and the same start each run', () => {
    const ws = after(10)
    const decision = ws.decisions?.find((d) => d.boxes?.includes(boxId(ws, 'lockSimulator')!))
    expect(decision?.title).toMatch(/simulator/i)
    expect(decision?.context).toMatch(/fail/i)
    expect(decision?.context).toMatch(/shut and charged/i)
    expect(decision?.context).not.toMatch(/cost|coverage|leak|live records/i)
  })

  it("names the bar's Open beside the card's magnifier where it says how to open a node", () => {
    expect((findStep('where-dev-nodes').hints ?? []).join(' ')).toMatch(/bar/i)
  })

  it('asks for each environment a view that starts empty, and says why', () => {
    for (const id of ['where-dev-nodes', 'where-live-nodes']) {
      expect(findStep(id).text, id).toMatch(/untick \*?Start with the cards of this view/i)
    }
  })

  it('opens and closes with reasons of its own, not an incident at night', () => {
    for (const id of ['where-question', 'where-skip']) expect(findStep(id).text, id).not.toMatch(/on-call|in the morning|incident|Live first/i)
  })

  describe('the lock simulator', () => {
    const walked = COURSE.find((one) => one.step.id === 'where-simulator')!
    const check = checkOf('where-simulator', 'simulator')
    const before = walked.before
    const docker = boxId(before, 'docker')!
    const broker = boxId(before, 'devBroker')!
    const nav: Nav = { view: ROOT_VIEW_ID }
    const add = (kind: 'infrastructureNode' | 'deploymentNode' | 'container', into = docker) =>
      applyEvent(before, { type: 'objectAdded', view: inside(into), kind, name: 'Lock Simulator', details: { technology: 'Go' } })
    const wired = (ws: Workspace) => {
      const sim = ws.model.objects.find((o) => o.name === 'Lock Simulator')!
      return applyEvent(ws, { type: 'connected', view: inside(docker), from: sim.id, to: broker, label: 'Answers unlock requests through', technology: 'MQTT' })
    }

    it('says which kind of box it is, and why', () => {
      expect(walked.step.text).toMatch(/infrastructure node/i)
      expect(walked.step.text).toMatch(/release|ships/i)
    })

    it('says where in the decision the reasons go, as its check asks for them', () => {
      expect(walked.step.text).toMatch(/\*Context\*/)
      expect(walked.step.text).toMatch(/\*Decision\*/)
    })

    it('takes an infrastructure or deployment node in Docker that talks to the broker', () => {
      expect(check.test(add('infrastructureNode'), nav, [])).toMatch(/broker/i)
      expect(check.test(wired(add('infrastructureNode')), nav, [])).toBeUndefined()
      expect(check.test(wired(add('deploymentNode')), nav, [])).toBeUndefined()
    })

    it('says what is wrong with a container in Docker, rather than never passing', () => {
      expect(check.test(wired(add('container')), nav, [])).toMatch(/infrastructure node/i)
    })
  })

  it("leaves the parts' answer of development and live nothing to do", () => {
    const ws = after(10)
    for (const solve of MODEL_BY_MODULE[10]!) expect(solve(ws)).toEqual([])
  })
})

describe('module 11, the landscape', () => {
  it("leaves the parts' answer of the landscape nothing to do", () => {
    expect(landscape(after(11))).toEqual([])
  })

  it('draws no line between two people, and says nothing of one', () => {
    const ws = after(11)
    const person = (id: string) => ws.model.objects.find((o) => o.id === id)?.kind === 'person'
    expect(ws.model.connections.filter((c) => person(c.from) && person(c.to)).map((c) => c.label)).toEqual([])
    const quizzes = stepsOf(11).flatMap((step) => (step.kind === 'quiz' && step.quiz.type === 'choose' ? step.quiz.options.flatMap((o) => [o.text, o.why]) : []))
    expect([...stepsOf(11).map((step) => step.text), ...quizzes, moduleOf(11).remember ?? ''].join(' ')).not.toMatch(/phone|two people/i)
  })

  it('opens a system first, then draws the landscape, asks what a lost contract breaks, and frames the organisations last', () => {
    expect(idsOf(11)).toEqual(['landscape-question', 'landscape-open', 'landscape-systems', 'landscape-lines', 'landscape-impact', 'landscape-frames', 'landscape-traps', 'landscape-skip'])
  })

  it('opens Ride Platform by selecting it and pressing Open, not with a double-click', () => {
    const step = findStep('landscape-open')
    expect(step.text).toMatch(/select/i)
    expect(step.text).toMatch(/\*?Open\*?/)
    expect(textsOf(11).join(' ')).not.toMatch(/double-click/i)
  })

  it('lights Open with Show me, the magnifier of the card or the bar over it, and no bar above the canvas', () => {
    const step = findStep('landscape-open')
    expect(step.showMe).toEqual(['open'])
    expect(SHOW_ME_ANCHORS).toContain('open')
    expect(step.text).toMatch(/magnifier/i)
    expect(textsOf(11).join(' ')).not.toMatch(/bar above the canvas/i)
  })

  it('adds a Tax Adviser of an outside firm in the frame of the vendors, and no Finance Clerk', () => {
    const ws = after(11)
    expect(ws.model.objects.some((o) => /clerk/i.test(o.name))).toBe(false)
    const adviser = objectOf(ws, 'taxAdviser')!
    expect([adviser.kind, adviser.external]).toEqual(['person', true])
    const overview = openView(ws, ROOT_VIEW_ID).views.find((v) => v.id === ROOT_VIEW_ID)!
    expect(overview.groups?.find((g) => g.members.includes(adviser.id))?.name).toBe('Vendors')
    expect(ws.model.connections.some((c) => c.from === adviser.id && c.to === boxId(ws, 'finance'))).toBe(true)
  })

  it('finds Fleet Management that does not say what it does', () => {
    const check = checkOf('landscape-systems', 'landscape-systems')
    const ws = after(11)
    const fleet = objectOf(ws, 'fleetManagement')!
    expect(check.test(ws, { view: ROOT_VIEW_ID }, [])).toBeUndefined()
    const bare = applyEvent(ws, { type: 'objectEdited', object: fleet.id, name: fleet.name, details: { description: '' } })
    expect(check.test(bare, { view: ROOT_VIEW_ID }, [])).toMatch(/Fleet Management/)
    // A second Fleet Management that says what it does leaves the first as bare as it was.
    const twice = applyEvent(bare, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Fleet Management', details: { description: 'Plans repairs.' }, at: { x: 2400, y: 40 } })
    expect(check.test(twice, { view: ROOT_VIEW_ID }, [])).toMatch(/Fleet Management/)
  })

  it('works out from the model which boxes lose a line when the contract for Finance ends', () => {
    const walked = COURSE.find((one) => one.step.id === 'landscape-impact')!
    const step = walked.step
    if (step.kind !== 'quiz' || step.quiz.type !== 'pick') throw new Error('not a pick')
    expect(step.quiz.question).toMatch(/Finance/)
    const right = [...step.quiz.right(walked.before)].sort()
    expect(right).toEqual([boxId(walked.before, 'ridePlatform'), boxId(walked.before, 'taxAdviser')].sort())
    // Another landscape, another answer: worked out, not written down.
    const ws = applyEvent(walked.before, { type: 'connected', view: ROOT_VIEW_ID, from: boxId(walked.before, 'supportDesk')!, to: boxId(walked.before, 'finance')!, label: 'Sends refunds to' })
    expect(step.quiz.right(ws)).toContain(boxId(ws, 'supportDesk'))
  })

  it("does not tick the frames with Bike Share's frame alone: the City and the vendors need theirs", () => {
    const walked = COURSE.find((one) => one.step.id === 'landscape-frames')!
    const check = checkOf('landscape-frames', 'landscape-framed')
    const ws = walked.before
    const own = ['fleetTechnician', 'supportAgent', 'fleetManagement', 'ridePlatform', 'finance', 'bikeTelemetry', 'supportDesk'] as const
    const alone = applyEvent(ws, { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: own.map((key) => boxId(ws, key)!), name: 'Bike Share' })
    expect(check.test(alone, { view: ROOT_VIEW_ID }, [])).toMatch(/Journey Planner|Payment Provider|Map Service|Push/)
    expect(check.test(after(11), { view: ROOT_VIEW_ID }, [])).toBeUndefined()
  })

  it('checks that Ride Platform was opened from where the learner is, not from the workspace', () => {
    const check = checkOf('landscape-open', 'landscape-opened')
    const ws = after(11)
    expect(check.test(ws, { view: ROOT_VIEW_ID }, [])).toBeDefined()
    expect(check.test(ws, { view: inside(boxId(ws, 'ridePlatform')!) }, [])).toBeUndefined()
  })
})

describe('module 12, teams, services, queues and devices', () => {
  const seeded = (ws: Workspace) => messageBusSeed(ws).reduce(applyEvent, ws)
  const named = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)

  it('starts from the Message Bus seed and ends with no hub, a topic its readers subscribe to, and its owner', () => {
    expect(stepsOf(12).some((step) => step.kind === 'fix' && step.seed === messageBusSeed)).toBe(true)
    const ws = after(12)
    expect(named(ws, TELEMETRY_SEED.bus.name)).toBeUndefined()
    const topic = objectOf(ws, 'bikeTelemetryTopic')!
    expect(topic.parent).toBe(boxId(ws, 'bikeTelemetry'))
    for (const reader of ['telemetryApi', 'rideApi'] as const) {
      expect(ws.model.connections.find((c) => c.from === boxId(ws, reader) && c.to === topic.id)?.label, reader).toMatch(/subscribes/i)
    }
    const owner = ws.tags?.find((g) => g.name === 'Owner')
    expect(owner?.tags.find((t) => topic.tags?.includes(t.id))?.name).toBe('IoT team')
  })

  it('moves the Telemetry API and its store, ids and lines kept, into the landscape\'s Bike Telemetry', () => {
    const walked = COURSE.find((one) => one.step.id === 'teams-frame')!
    const before = walked.before
    const api = named(before, TELEMETRY_SEED.api.name)!
    const store = named(before, TELEMETRY_SEED.store.name)!
    expect(api.parent).toBe(boxId(before, 'ridePlatform'))
    const telemetry = boxId(before, 'bikeTelemetry')
    expect(telemetry, 'made by module 11').toBeDefined()
    const ws = after(12)
    expect(ws.model.objects.find((o) => o.id === api.id)?.parent).toBe(telemetry)
    expect(ws.model.objects.find((o) => o.id === store.id)?.parent).toBe(telemetry)
    const kept = before.model.connections.find((c) => c.from === api.id && c.to === store.id)!
    expect(ws.model.connections.find((c) => c.id === kept.id)).toEqual(kept)
  })

  describe('into a software system made for them when the landscape has none', () => {
    // Module 12 played after the model of modules 0 to 10 alone: no Bike Telemetry yet.
    const course: Tutorial = { ...c4Tutorial, start: modelEvents(11), modules: [moduleOf(12)], checkpoints: [] }
    const walks = walkCourse(course)
    for (const walked of walks) {
      it(`step "${walked.step.id}" holds together`, () => expect(stepProblems(walked, { keyOf: tutorialKey })).toEqual([]))
    }

    it('moves the seeded containers, ids kept, into a new Bike Telemetry', () => {
      expect(boxId(walks[0]!.before, 'bikeTelemetry')).toBeUndefined()
      const end = deriveCheckpoints({ ...course, modules: [moduleOf(12), { id: 'end', title: 'End', steps: [] }] })[1]!
      const seededApi = named(seeded(walks[0]!.before), TELEMETRY_SEED.api.name)!
      expect(end.model.objects.find((o) => o.id === seededApi.id)?.parent).toBe(boxId(end, 'bikeTelemetry'))
      expect(objectOf(end, 'bikeTelemetry')?.kind).toBe('softwareSystem')
    })
  })

  it('follows one reading from the lock: the device, the topic, its owners, then the team that takes it away', () => {
    expect(idsOf(12)).toEqual(['teams-question', 'teams-device', 'teams-topics', 'teams-owner', 'teams-frame', 'teams-move', 'teams-peek', 'teams-grouping', 'teams-skip'])
    const topics = findStep('teams-topics')
    expect(topics.kind === 'fix' && topics.seed).toBe(messageBusSeed)
  })

  it('names both topics where it asks for owners, and checks the containers of Fleet Management too', () => {
    expect(findStep('teams-owner').text).toMatch(/bike-telemetry/)
    expect(findStep('teams-owner').text).toMatch(/lock-events/)
    const check = checkOf('teams-owner', 'teams-all-owned')
    const ws = after(12)
    expect(check.test(ws, { view: ROOT_VIEW_ID }, [])).toBeUndefined()
    const fleetApi = objectOf(ws, 'fleetApi')!
    const loose = applyEvent(ws, { type: 'objectUntagged', object: fleetApi.id, tag: fleetApi.tags![0]! })
    expect(check.test(loose, { view: ROOT_VIEW_ID }, [])).toMatch(new RegExp(fleetApi.name))
  })

  it("frames the IoT team's three containers, the topic too, and moves all three", () => {
    const walked = COURSE.find((one) => one.step.id === 'teams-frame')!
    const check = checkOf('teams-frame', 'teams-framed')
    const platform = boxId(walked.before, 'ridePlatform')!
    const part = (name: string) => walked.before.model.objects.find((o) => o.name === name && o.parent === platform)!.id
    const group = (names: string[]) => applyEvent(walked.before, { type: 'cardsGrouped', view: inside(platform), objects: names.map(part), name: 'Telemetry' })
    expect(check.test(group([TELEMETRY_SEED.api.name, TELEMETRY_SEED.store.name]), { view: ROOT_VIEW_ID }, [])).toMatch(/bike-telemetry/)
    expect(check.test(group([TELEMETRY_SEED.api.name, TELEMETRY_SEED.store.name, BOXES.bikeTelemetryTopic.name]), { view: ROOT_VIEW_ID }, [])).toBeUndefined()
    const moved = checkOf('teams-move', 'teams-moved')
    const ws = after(12)
    expect(moved.test(ws, { view: ROOT_VIEW_ID }, [])).toBeUndefined()
    const topic = objectOf(ws, 'bikeTelemetryTopic')!
    const back = applyEvent(ws, { type: 'objectMovedInto', object: topic.id, into: boxId(ws, 'ridePlatform')! })
    expect(moved.test(back, { view: ROOT_VIEW_ID }, [])).toMatch(/bike-telemetry/)
  })

  it('reasons in its own way about the hub, the device and grouping', () => {
    expect(textsOf(12).join(' ')).not.toMatch(/layer/i)
    expect(findStep('teams-topics').text).not.toMatch(/who reads|who depends|every arrow|every message|pass(es)? through|goes through/i)
    // It leads with a reason of its own: whom the hub belongs to.
    expect(findStep('teams-topics').text.split(/\n\n/)[0]).toMatch(/\bowns?\b|owner/i)
    expect(TELEMETRY_SEED.bus.description).not.toMatch(/every message|goes through/i)
    expect(findStep('teams-device').text).not.toMatch(/board|draw nothing inside/i)
  })

  it('asks how to group, with four ways to choose from, each card explained', () => {
    const step = findStep('teams-grouping')
    if (step.kind !== 'quiz' || step.quiz.type !== 'sort') throw new Error('not a sort')
    expect(step.quiz.groups.map((g) => g.name)).toEqual(['A frame', 'A software system', 'A container', 'A tag'])
    for (const group of step.quiz.groups) expect(step.quiz.cards.some((card) => card.group === group.id), group.name).toBe(true)
    for (const card of step.quiz.cards) expect(card.why.length, card.id).toBeGreaterThan(20)
  })

  it("draws the Smart Lock as a device, and none of another team's containers on Ride Platform's view", () => {
    const ws = after(12)
    expect(objectOf(ws, 'smartLock')?.shape).toBe('device')
    const view = openView(ws, inside(boxId(ws, 'ridePlatform')!)).views.find((v) => v.id === inside(boxId(ws, 'ridePlatform')!))!
    const shown = Object.keys(view.positions).filter((id) => !(view.leftOff ?? []).includes(id))
    const foreign = shown.map((id) => ws.model.objects.find((o) => o.id === id)!).filter((o) => o.kind === 'container' && o.parent !== boxId(ws, 'ridePlatform'))
    expect(foreign.map((o) => o.name)).toEqual([])
  })

  it('tags every container of Ride Platform, Bike Telemetry and Fleet Management with its owner', () => {
    const ws = after(12)
    const owner = ws.tags?.find((g) => g.name === 'Owner')
    const team = { ridePlatform: 'Ride team', bikeTelemetry: 'IoT team', fleetManagement: 'Fleet team' } as const
    for (const system of ['ridePlatform', 'bikeTelemetry', 'fleetManagement'] as const) {
      const containers = ws.model.objects.filter((one) => one.kind === 'container' && one.parent === boxId(ws, system))
      expect(containers, system).not.toEqual([])
      for (const o of containers) {
        expect(owner?.tags.find((t) => o.tags?.includes(t.id))?.name, o.name).toBe(team[system])
      }
    }
  })
})

describe('module 13, notation in depth', () => {
  it('asks for a look in a colour-vision preview: a check of where the learner is, no change', () => {
    const step = findStep('notation-preview')
    if (step.kind !== 'do') throw new Error('not a do step')
    const ws = after(12)
    expect(step.solve(ws)).toEqual([])
    const check = checkOf('notation-preview', 'notation-previewed')
    const nav = (preview?: string): Nav => ({ view: ROOT_VIEW_ID, ...(preview && { preview }) })
    expect(check.test(ws, nav(), [])).toBeDefined()
    expect(check.test(ws, nav('none'), [])).toBeDefined()
    for (const preview of ['greyscale', 'protanopia', 'deuteranopia', 'tritanopia']) expect(check.test(ws, nav(preview), []), preview).toBeUndefined()
    expect(step.nav?.(ws)).toEqual({ preview: 'greyscale' })
  })

  it('leaves one colour with one meaning, even cards, major versions, one arrow, and Spoke explained', () => {
    const ws = after(13)
    const commands = ws.model.connections.find((c) => c.id === lineId(ws, 'gatewayCommands'))!
    const reports = ws.model.connections.find((c) => c.id === lineId(ws, 'lockReports'))!
    expect(commands.colour).toBe('orange')
    expect(reports.colour).toBe('orange')
    expect(ws.model.connections.filter((c) => c.colour === 'orange')).toHaveLength(2)
    expect(ws.key?.meanings?.['line-colour:orange']).toBeTruthy()
    const platform = boxId(ws, 'ridePlatform')!
    const view = viewNamed(openView(ws, inside(platform)), inside(platform))!
    for (const [id, size] of Object.entries(view.sizes ?? {})) expect([id, size.width, size.height]).toEqual([id, 220, 120])
    for (const o of ws.model.objects.filter((one) => one.parent === platform)) expect(o.technology ?? '', o.name).not.toMatch(/\d+\.\d+/)
    expect(objectOf(ws, 'opsConsole')?.technology).toBe('Vue 3')
    expect(ws.model.connections.filter((c) => c.from === boxId(ws, 'rideApi') && c.to === boxId(ws, 'opsConsole'))).toEqual([])
    const spoke = ws.model.objects.find((o) => o.name === 'Spoke')!
    expect(spoke.parent).toBe(boxId(ws, 'fleetManagement'))
    expect(spoke.description).toMatch(/bikes to move/)
  })

  it("gives every entry of the key of Ride Platform's view a meaning", () => {
    const ws = after(13)
    const key = tutorialKey(ws, { view: inside(boxId(ws, 'ridePlatform')!) })
    expect(key.length).toBeGreaterThan(3)
    expect(key.filter((entry) => !ws.key?.meanings?.[entry.id]).map((entry) => entry.words)).toEqual([])
  })

  it('keeps the major version: a technology with no version at all does not pass', () => {
    const walked = COURSE.find((one) => one.step.id === 'notation-versions')!
    const step = walked.step
    if (step.kind !== 'fix') throw new Error('not a fix')
    const seeded = step.seed(walked.before).reduce(applyEvent, walked.before)
    const check = checkOf('notation-versions', 'notation-majors')
    const consoleBox = objectOf(seeded, 'opsConsole')!
    const app = objectOf(seeded, 'riderApp')!
    const set = (ws: Workspace, box: typeof app, technology: string) => applyEvent(ws, { type: 'objectEdited', object: box.id, name: box.name, details: { technology } })
    const majors = set(set(seeded, consoleBox, 'Vue 3'), app, 'Kotlin Multiplatform 2')
    expect(check.test(majors, { view: ROOT_VIEW_ID }, [])).toBeUndefined()
    expect(check.test(set(majors, consoleBox, 'Vue'), { view: ROOT_VIEW_ID }, [])).toMatch(/Vue 3|major version/i)
  })

  it("asks no meaning for the editor's own marks of the key", () => {
    const check = checkOf('notation-key', 'notation-key-meant')
    const ws = after(13)
    const nav: Nav = { view: inside(boxId(ws, 'ridePlatform')!) }
    const key = [...tutorialKey(ws, nav), { id: 'to-frame', words: 'Relationship of the box, not yet of a part' }, { id: 'lifted', words: 'Relationship of their parts, one level down' }]
    const meanings = Object.fromEntries(Object.entries(ws.key?.meanings ?? {}).filter(([id]) => id !== 'to-frame' && id !== 'lifted'))
    expect(check.test({ ...ws, key: { ...ws.key, meanings } }, nav, key)).toBeUndefined()
    expect(findStep('notation-key').text).not.toMatch(/Relationship of the box, not yet of a part/)
  })

  it('evens sizes by hand, with no promise that Arrange does it', () => {
    expect(findStep('notation-sizes').text).not.toMatch(/Arrange/)
  })

  it('reasons in its own way about keys, arrows, sizes, versions and code names', () => {
    const quiz = findStep('notation-quiz')
    if (quiz.kind !== 'quiz' || quiz.quiz.type !== 'choose') throw new Error('not a choose')
    expect(quiz.quiz.options.map((o) => o.text).join(' ')).not.toMatch(/official|arrowhead/i)
    expect([findStep('notation-arrows').text, moduleOf(13).remember].join(' ')).not.toMatch(/intent|timing/i)
    expect(findStep('notation-versions').text).not.toMatch(/company|patch release/i)
    expect(findStep('notation-arrows').text).not.toMatch(/first message|side that starts/i)
    expect(findStep('notation-codename').text).toMatch(/wheel/i)
    expect([findStep('notation-sizes').text, ...quiz.quiz.options.map((o) => o.why)].join(' ')).not.toMatch(/more important|complex/i)
  })

  it('finds a code name that says nothing of itself, and passes one that is explained or plain words', () => {
    const check = checkOf('notation-codename', 'notation-code-name')
    const ws = after(13)
    expect(check.test(ws, { view: ROOT_VIEW_ID }, [])).toBeUndefined()
    const fleet = boxId(ws, 'fleetManagement')!
    const add = (name: string, description?: string) =>
      applyEvent(ws, { type: 'objectAdded', view: inside(fleet), kind: 'container', name, details: { technology: 'Go', ...(description && { description }) } })
    expect(check.test(add('Hub'), { view: ROOT_VIEW_ID }, [])).toMatch(/Hub/)
    expect(check.test(add('Hub', 'Collects bikes for repair.'), { view: ROOT_VIEW_ID }, [])).toBeUndefined()
    expect(check.test(add('Repair Planner'), { view: ROOT_VIEW_ID }, [])).toBeUndefined()
  })
})

describe('the Cloud Region of a checkpoint that is jumped to', () => {
  it('keeps its neighbours outside its frame, as the course made it', () => {
    const made = after(10)
    const region = inside(boxId(made, 'cloudRegion')!)
    const event = checkpointEvent(c4Tutorial, 11)!
    const loaded = openView(applyEvent(emptyWorkspace(), event), region)
    const built = openView(made, region)
    const view = viewNamed(loaded, region)!
    for (const id of Object.keys(view.positions)) expect(holdsCard(loaded, region, id), id).toBe(holdsCard(built, region, id))
    expect(frameOfView(loaded, region)).toEqual(frameOfView(built, region))
  })
})

/** The course's start with the model parts.ts says the modules before `module` build: as events, what these modules start from once those are written. */
function modelEvents(module: number): WorkspaceEvent[] {
  let ws = START.reduce(applyEvent, emptyWorkspace())
  const events: WorkspaceEvent[] = [...START]
  for (const [m, solutions] of Object.entries(MODEL_BY_MODULE).sort(([a], [b]) => Number(a) - Number(b))) {
    if (Number(m) >= module) continue
    for (const solve of solutions) {
      const made = solve(ws)
      ws = made.reduce(applyEvent, ws)
      events.push(...made)
    }
  }
  return events
}

describe('modules 10 to 13 after the model of modules 0 to 9', () => {
  const course: Tutorial = { ...c4Tutorial, start: modelEvents(10), modules: MINE.map(moduleOf), checkpoints: [] }
  for (const walked of walkCourse(course)) {
    it(`module ${MINE[walked.module]}, step "${walked.step.id}" holds together, and is drawn with no card on another`, () => {
      expect(stepProblems(walked, { keyOf: tutorialKey })).toEqual([])
      expect(layoutProblems(walked.before)).toEqual([])
    })
  }

  it('ends module 13 drawn with no card on another', () => {
    const end = deriveCheckpoints({ ...course, modules: [...course.modules, { id: 'end', title: 'End', steps: [] }] }).at(-1)!
    expect(layoutProblems(end)).toEqual([])
    expect(played(end, MODEL_BY_MODULE[10]!)).toBe(end)
  })
})

describe('modules 10 to 13 as the course plays them', () => {
  for (const walked of COURSE.filter((one) => (MINE as readonly number[]).includes(one.module))) {
    it(`module ${walked.module}, step "${walked.step.id}" begins drawn with no card on another`, () => {
      expect(layoutProblems(walked.before)).toEqual([])
    })
  }

  it('ends module 13 drawn with no card on another', () => {
    expect(layoutProblems(after(13))).toEqual([])
  })

  it('makes each seed of a fix step from scratch too, drawn with no card on another', () => {
    for (const step of MINE.flatMap(stepsOf)) {
      if (step.kind !== 'fix') continue
      const ws = step.seed(START.reduce(applyEvent, emptyWorkspace())).reduce(applyEvent, START.reduce(applyEvent, emptyWorkspace()))
      expect(layoutProblems(ws), step.id).toEqual([])
    }
  })
})

describe("module 13's key after module 4's", () => {
  /** The entries module 4 gave a meaning, on the System Context. */
  const FROM_MODULE_4 = ['kind:person', 'kind:softwareSystem', 'external', 'relationship']
  const walked = COURSE.find((one) => one.step.id === 'notation-key')!
  const platformView = (ws: Workspace) => inside(boxId(ws, 'ridePlatform')!)

  it('begins with a meaning for Person, Software System, External and Relationship, so its check asks only for the entries new since', () => {
    for (const entry of FROM_MODULE_4) expect((walked.before.key?.meanings?.[entry] ?? '').trim(), entry).not.toBe('')
    const nav: Nav = { view: platformView(walked.before) }
    const key = tutorialKey(walked.before, nav)
    const fresh = key.filter((entry) => !FROM_MODULE_4.includes(entry.id))
    expect(fresh.length).toBeGreaterThan(0)
    // With a meaning for each new entry, and nothing more, the check passes.
    const meant: Workspace = { ...walked.before, key: { ...walked.before.key, meanings: { ...walked.before.key?.meanings, ...Object.fromEntries(fresh.map((e) => [e.id, 'Said'])) } } }
    const check = (findStep('notation-key') as Extract<Step, { kind: 'do' }>).checks[0] as StateCheck
    expect(check.test(meant, nav, key)).toBeUndefined()
  })

  it('says in its text that those four have their meanings already, and asks only for the rest', () => {
    const text = (findStep('notation-key') as Extract<Step, { kind: 'do' }>).text
    expect(text).toMatch(/boxes and arrows/i)
    expect(text).not.toMatch(/what a person is|what external means/i)
  })
})
