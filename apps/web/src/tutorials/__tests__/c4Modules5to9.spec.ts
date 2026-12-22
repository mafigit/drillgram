// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { applyEvent, deriveCheckpoints, emptyWorkspace, runChecks, walkCourse } from '@drillgram/model'
import type { Check, Module, Solution, StateCheck, Step, Tutorial, Workspace, WorkspaceEvent } from '@drillgram/model'
import { stepProblems } from '@drillgram/model/tutorial-integrity'
import { SHOW_ME_ANCHORS } from '../anchors'
import { UNLOCK_FLOW, boxId, flowOf, inside, lineId } from '../c4/bikeShare'
import type { BoxKey } from '../c4/bikeShare'
import { c4Tutorial } from '../c4/course'
import { code, components, containers, fleetContainers, nesting, systemContext, unlockFlow } from '../c4/parts'
import { START, fleetFeaturesSeed, pollingSeed } from '../c4/seeds'
import { layoutProblems } from './arranged'
import { lintCourse } from './textLint'

// Modules 5 to 9 of the C4 course (Tutorial 8/11): containers, the same-process test, components,
// code and one feature at runtime. The course's integrity test (c4Course.spec.ts) plays them after
// modules 0 to 4 as they are; this one also plays them after the model parts.ts says modules 0 to
// 4 build, and checks what each of them must leave behind for the modules after it.

const MINE = [5, 6, 7, 8, 9] as const
const files = import.meta.glob<string>('../c4/modules/*.md', { query: '?raw', import: 'default', eager: true })
const moduleOf = (m: number): Module => c4Tutorial.modules[m]!
/** The course played step by step, once: a walk of all its modules takes over a second. */
const COURSE = walkCourse(c4Tutorial)
const mdOf = (m: number) => files[`../c4/modules/m0${m}.md`]

/** The `##` sections of a module's Markdown: the id each is headed by, and its text. */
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
const partsOf = (ws: Workspace, key: BoxKey) => ws.model.objects.filter((o) => o.parent === boxId(ws, key))
const stepsOf = (m: number) => moduleOf(m).steps
const findStep = (id: string): Step | undefined => MINE.flatMap(stepsOf).find((step) => step.id === id)
const checkOf = (stepId: string, checkId: string): Check | undefined => {
  const step = findStep(stepId)
  return step && (step.kind === 'do' || step.kind === 'fix') ? step.checks.find((check) => check.id === checkId) : undefined
}
const stateTest = (check: Check | undefined) => (ws: Workspace) => (check as StateCheck).test(ws, { view: 'root' }, [])
const played = (ws: Workspace, solve: Solution) => solve(ws).reduce(applyEvent, ws)

describe('modules 5 to 9 of the C4 course', () => {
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
        const markdown = mdOf(m)
        expect(markdown, `m0${m}.md`).toBeDefined()
        const found = sections(markdown ?? '')
        expect(found.map(([id]) => id)).toEqual(stepsOf(m).map((step) => step.id))
        for (const [id, text] of found) expect(stepsOf(m).find((step) => step.id === id)?.text, id).toBe(text)
      })

      it('has steps to do or fix, and quizzes', () => {
        expect(stepsOf(m).some((step) => step.kind === 'do' || step.kind === 'fix')).toBe(true)
        expect(stepsOf(m).some((step) => step.kind === 'quiz')).toBe(true)
      })
    })
  }

  it('keeps to the text rules in steps, hints, quizzes and what to remember', () => {
    const mine: Tutorial = { ...c4Tutorial, modules: MINE.map(moduleOf) }
    expect(lintCourse('c4', mine, { anchors: new Set(SHOW_ME_ANCHORS) })).toEqual([])
  })
})

describe('module 5, containers', () => {
  it('fixes the locks that ask the Ride API every two seconds, from its seed: they talk to the Lock Gateway alone', () => {
    expect(stepsOf(5).some((step) => step.kind === 'fix' && step.id === 'containers-polling' && step.seed === pollingSeed)).toBe(true)
    const ws = after(5)
    const [lock, gateway] = [boxId(ws, 'smartLock')!, boxId(ws, 'lockGateway')!]
    const lockLines = ws.model.connections.filter((c) => c.from === lock || c.to === lock)
    expect(lockLines.length).toBeGreaterThan(0)
    for (const c of lockLines) expect([c.from, c.to], c.label).toContain(gateway)
  })

  it('finds a lock that asks the Ride API for its commands, and passes the locks behind the gateway', () => {
    const test = stateTest(checkOf('containers-polling', 'no-polling'))
    const ws = after(5)
    expect(test(ws)).toBeUndefined()
    const asking = applyEvent(ws, { type: 'connected', view: inside(boxId(ws, 'ridePlatform')!), from: boxId(ws, 'smartLock')!, to: boxId(ws, 'rideApi')!, label: 'Polls for open commands at', technology: 'HTTPS, every 2 seconds' })
    expect(test(asking)).toMatch(/Ride API/)
  })

  it('draws the charge to the Payment Provider like every other line: no private link', () => {
    const ws = after(5)
    expect(ws.model.connections.find((c) => c.id === lineId(ws, 'apiCharges'))?.line).toBeUndefined()
    expect(stepsOf(5).map((step) => step.text).join(' ')).not.toMatch(/private link|password|straight into/i)
  })

  it('leaves Ride Platform with every container and line of its part of the answer, and no machine among its containers', () => {
    const ws = after(5)
    expect(containers(ws)).toEqual([])
    expect(partsOf(ws, 'ridePlatform').map((o) => o.name).filter((name) => /balancer|kubernetes|cluster/i.test(name))).toEqual([])
  })

  it('finds a load balancer or a cluster among the containers, by name or by technology, and passes the others', () => {
    const check = checkOf('containers-machines', 'no-machines')
    expect(check).toBeDefined()
    const test = stateTest(check)
    const ws = after(5)
    expect(test(ws)).toBeUndefined()
    const platform = boxId(ws, 'ridePlatform')!
    const add = (name: string, technology: string): Workspace =>
      applyEvent(ws, { type: 'objectAdded', view: inside(platform), kind: 'container', name, details: { technology, description: 'Something.' } })
    expect(test(add('Front door', 'Managed load balancer'))).toMatch(/Front door/)
    expect(test(add('K8s Cluster', 'Kubernetes'))).toMatch(/K8s Cluster/)
    expect(test(add('Price Feed', 'Go'))).toBeUndefined()
  })
})

describe('module 6, is it one container?', () => {
  it('merges the three features of its seed into one program, and adds the store they keep their data in', () => {
    expect(stepsOf(6).some((step) => step.kind === 'fix' && step.seed === fleetFeaturesSeed)).toBe(true)
    const ws = after(6)
    expect(fleetContainers(ws)).toEqual([])
    const fleet = boxId(ws, 'fleetManagement')
    expect(ws.model.objects.filter((o) => o.parent === fleet).map((o) => o.name).sort()).toEqual(['Fleet API', 'Fleet Store'])
  })

  it('finds a second program among the parts of Fleet Management, and passes stores and topics beside the one program', () => {
    const test = stateTest(checkOf('one-container-split', 'one-program'))
    const ws = after(6)
    expect(test(ws)).toBeUndefined()
    const fleet = boxId(ws, 'fleetManagement')!
    const add = (name: string, technology: string, shape?: 'cylinder' | 'queue'): Workspace =>
      applyEvent(ws, { type: 'objectAdded', view: inside(fleet), kind: 'container', name, details: { technology, description: 'Something.', ...(shape && { shape }) } })
    for (const program of ['Go', 'Spring Boot', 'Python']) expect(test(add('Parts', program)), program).toMatch(/Parts/)
    expect(test(add('Parts Store', 'PostgreSQL schema'))).toBeUndefined()
    expect(test(add('Parts Archive', 'Files', 'cylinder'))).toBeUndefined()
    expect(test(add('repair-jobs', 'MQTT topic'))).toBeUndefined()
  })

  it('teaches what a container is by its own two questions, credits c4model.com for it, and drops the one-process test', () => {
    expect(stepsOf(6)[0]?.id).toBe('one-container-rule')
    expect(stepsOf(6)[0]?.text).toMatch(/\[c4model\.com\]\(https:\/\/c4model\.com\)/)
    const quizzes = stepsOf(6).flatMap((step) => (step.kind === 'quiz' && step.quiz.type === 'choose' ? [step.quiz.question, ...step.quiz.options.flatMap((o) => [o.text, o.why])] : []))
    const all = [...stepsOf(6).map((step) => step.text), ...stepsOf(6).flatMap((step) => (step as { hints?: readonly string[] }).hints ?? []), ...quizzes, moduleOf(6).remember ?? ''].join(' ')
    expect(all).not.toMatch(/same.process|one process|bike backend|go and postgresql/i)
  })
})

describe('module 7, components', () => {
  it("leaves the Ride API with its components and their lines, a protocol only on the lines that leave it", () => {
    const ws = after(7)
    expect(components(ws)).toEqual([])
    const inApi = new Set(partsOf(ws, 'rideApi').map((o) => o.id))
    for (const line of ws.model.connections.filter((c) => inApi.has(c.from) || inApi.has(c.to))) {
      const within = inApi.has(line.from) && inApi.has(line.to)
      expect((line.technology ?? '') === '', `${line.label}`).toBe(within)
    }
  })
})

describe('module 8, code', () => {
  it('draws the tariffs as a UML class diagram, and trims a dump of twenty classes down to them', () => {
    const ws = after(8)
    expect(code(ws)).toEqual([])
    expect(partsOf(ws, 'pricing').map((o) => o.name).sort()).toEqual(['DayPassTariff', 'PerMinuteTariff', 'Tariff'])
    const trim = stepsOf(8).find((step) => step.kind === 'fix')
    expect(trim).toBeDefined()
    if (trim?.kind !== 'fix') return
    const walked = COURSE.find((one) => one.step.id === trim.id)!
    expect(partsOf(walked.before, 'pricing').length).toBeGreaterThanOrEqual(20)
  })
})

describe('module 9, one feature at runtime', () => {
  it('tells "Unlock a bike" with its replies, drawn as collaboration again after the switch', () => {
    const ws = after(9)
    expect(unlockFlow(ws)).toEqual([])
    const flow = flowOf(ws, boxId(ws, 'ridePlatform')!, UNLOCK_FLOW.name)
    expect(flow?.flow?.steps.map((s) => s.text)).toEqual(UNLOCK_FLOW.steps.map((s) => s.text))
    expect(flow?.flow?.style).toBeUndefined()
  })

  it('checks the switch to sequence style and back with an action check', () => {
    expect(stepsOf(9).some((step) => (step.kind === 'do' || step.kind === 'fix') && step.checks.some((check) => check.kind === 'action'))).toBe(true)
  })
})

// The model parts.ts says modules 0 to 4 build: what these modules start from once those are written.
const startEvents = (): WorkspaceEvent[] => {
  let ws = START.reduce(applyEvent, emptyWorkspace())
  const events: WorkspaceEvent[] = [...START]
  for (const solve of [nesting, systemContext]) {
    const made = solve(ws)
    ws = made.reduce(applyEvent, ws)
    events.push(...made)
  }
  return events
}

describe('modules 5 to 9 after the model of modules 0 to 4', () => {
  const course: Tutorial = { ...c4Tutorial, start: startEvents(), modules: MINE.map(moduleOf), checkpoints: [] }
  for (const walked of walkCourse(course)) {
    it(`module ${MINE[walked.module]}, step "${walked.step.id}" holds together, and is drawn with no card on another`, () => {
      expect(stepProblems(walked)).toEqual([])
      expect(layoutProblems(walked.before)).toEqual([])
    })
  }
})

describe('modules 5 to 9 as the course plays them', () => {
  for (const walked of COURSE.filter((one) => (MINE as readonly number[]).includes(one.module))) {
    it(`module ${walked.module}, step "${walked.step.id}" begins drawn with no card on another`, () => {
      expect(layoutProblems(walked.before)).toEqual([])
    })
  }
  it('ends module 9 drawn with no card on another', () => {
    expect(layoutProblems(after(9))).toEqual([])
  })

  it('makes each seed of a fix step from scratch too, drawn with no card on another', () => {
    for (const step of MINE.flatMap(stepsOf)) {
      if (step.kind !== 'fix') continue
      const ws = played(START.reduce(applyEvent, emptyWorkspace()), step.seed)
      expect(layoutProblems(ws), step.id).toEqual([])
    }
  })
})

describe('module 5 as the course plays it', () => {
  const walked = (id: string) => COURSE.find((one) => one.step.id === id)!

  it('does not ask to add the apps and the API, which the sketch made and module 2 moved in: it asks for what they lack', () => {
    const { before, step } = walked('containers-apps')
    const names = before.model.objects.filter((o) => o.kind === 'container').map((o) => o.name)
    expect(names).toEqual(expect.arrayContaining(['Rider App', 'Ops Console', 'Ride API']))
    expect(step.text).not.toMatch(/add the three/i)
    expect(step.showMe ?? []).not.toContain('add-shape')
  })

  it('asks to add the Trip Archive alone, the Ride Store being there', () => {
    const { before, step } = walked('containers-data')
    expect(before.model.objects.some((o) => o.name === 'Ride Store')).toBe(true)
    expect(before.model.objects.some((o) => o.name === 'Trip Archive')).toBe(false)
    expect(step.text).not.toMatch(/add both/i)
    expect((step as Extract<Step, { kind: 'do' }>).checks.map((check) => check.says).join(' ')).not.toMatch(/add the ride store/i)
  })
})

// Phase B of the course's review (#57): the learner's findings in these modules' checks, and
// examples and an order of their own.

/** Every text a learner reads in a module: steps, hints, quizzes, what to remember. */
function textsOf(m: number): string[] {
  return [
    ...stepsOf(m).flatMap((step) => {
      const quiz = step.kind === 'quiz' ? step.quiz : undefined
      return [
        step.text,
        ...((step as { hints?: readonly string[] }).hints ?? []),
        ...(quiz ? [quiz.question] : []),
        ...(quiz?.type === 'choose' ? quiz.options.flatMap((o) => [o.text, o.why]) : []),
        ...(quiz?.type === 'sort' ? quiz.cards.flatMap((o) => [o.text, o.why]) : []),
      ]
    }),
    moduleOf(m).remember ?? '',
  ]
}

const lineAt = (ws: Workspace, key: Parameters<typeof lineId>[1]) => ws.model.connections.find((c) => c.id === lineId(ws, key))!

describe('modules 5 to 9 name other modules by their title', () => {
  for (const m of MINE) {
    it(`module ${m} names no module by its number`, () => {
      for (const text of textsOf(m)) expect(text).not.toMatch(/\bmodules? \d/i)
    })
  }
})

describe('module 5, the learner\'s findings', () => {
  it('flags a second Rider App drawn beside the one the sketch made', () => {
    const test = stateTest(checkOf('containers-open', 'people-use-apps'))
    const ws = after(5)
    expect(test(ws)).toBeUndefined()
    const copy = applyEvent(ws, { type: 'objectAdded', view: inside(boxId(ws, 'ridePlatform')!), kind: 'container', name: 'rider app', details: { technology: 'Kotlin', description: 'Again.' } })
    expect(test(copy)).toMatch(/Rider App/i)
    expect(test(copy)).toMatch(/two|twice|copy/i)
  })

  it('asks for the protocol of every line to another system, not of one of them', () => {
    const test = stateTest(checkOf('containers-neighbours', 'continues'))
    const ws = after(5)
    expect(test(ws)).toBeUndefined()
    const second = applyEvent(ws, { type: 'connected', view: inside(boxId(ws, 'ridePlatform')!), from: boxId(ws, 'lockGateway')!, to: boxId(ws, 'pushSms')!, label: 'Sends battery alerts through', technology: 'HTTPS' })
    const notify = lineAt(second, 'apiNotifies')
    const bare = applyEvent(second, { type: 'connectionLabelled', connection: notify.id, label: notify.label ?? '', technology: '' })
    expect(test(bare)).toMatch(/Push & SMS/)
  })

  it('has no step done on arrival when the module before left Ride Platform open, as Next does', () => {
    for (const walked of COURSE.filter((one) => one.module === 5 && (one.step.kind === 'do' || one.step.kind === 'fix'))) {
      const step = walked.step as Extract<Step, { kind: 'do' | 'fix' }>
      const nav = { view: inside(boxId(walked.before, 'ridePlatform')!) }
      const status = runChecks(step.checks, { ws: walked.before, nav, key: [], actions: [] })
      expect(status.some((check) => !check.pass), step.id).toBe(true)
    }
  })

  it('asks for every protocol its checks look for, in the fix of the polling locks', () => {
    expect(findStep('containers-polling')?.text).toMatch(/protocol/i)
  })

  it('sorts inside from outside on a pair of its own, by who is paged and whose release ships the fix, never by where it runs', () => {
    const ids = stepsOf(5).map((step) => step.id)
    expect(ids.indexOf('containers-yours')).toBeGreaterThan(ids.indexOf('containers-neighbours'))
    const quiz = findStep('containers-yours')
    expect(quiz?.kind).toBe('quiz')
    const all = [quiz?.text ?? '', ...(quiz?.kind === 'quiz' && quiz.quiz.type === 'choose' ? [quiz.quiz.question, ...quiz.quiz.options.flatMap((o) => [o.text, o.why])] : [])].join(' ')
    expect(all).toMatch(/Ops Console/)
    expect(all).toMatch(/Map Service/)
    expect(all).toMatch(/fork/i)
    expect(all).toMatch(/paged/i)
    expect(all).not.toMatch(/lock-events|Push & SMS|Trip Archive|Payment Provider/)
    expect(all).not.toMatch(/machine|host|broker|cloud/i)
    const remember = moduleOf(5).remember ?? ''
    expect(remember).not.toMatch(/who can change it/i)
    expect(remember).toMatch(/paged/i)
  })
})

describe('module 6, the learner\'s findings', () => {
  it('says that a line from the store to the program points the wrong way', () => {
    const test = stateTest(checkOf('one-container-split', 'fleet-split'))
    const ws = after(6)
    expect(test(ws)).toBeUndefined()
    const stores = lineAt(ws, 'fleetStores')
    const gone = applyEvent(ws, { type: 'connectionsRemoved', connections: [stores.id] })
    const back = applyEvent(gone, { type: 'connected', view: inside(boxId(ws, 'fleetManagement')!), from: stores.to, to: stores.from, label: stores.label, technology: 'SQL' })
    expect(test(back)).toMatch(/wrong way|turn it round|reverse/i)
  })

  it('asks about data of its own, not a server, a schema and a table, and sorts one container from two', () => {
    const ids = stepsOf(6).map((step) => step.id)
    expect(ids).not.toContain('one-container-server')
    expect(ids).not.toContain('one-container-shared')
    const all = textsOf(6).join(' ')
    expect(all).toMatch(/memory/i)
    expect(all).not.toMatch(/save money|one PostgreSQL server|database server/i)
    const which = findStep('one-container-which')
    expect(which?.kind === 'quiz' && which.quiz.type).toBe('sort')
  })
})

describe('module 7, the learner\'s findings', () => {
  it('flags a technology on a call between two parts while they are drawn', () => {
    const test = stateTest(checkOf('components-adapters', 'in-process'))
    const ws = after(7)
    expect(test(ws)).toBeUndefined()
    const line = lineAt(ws, 'handlersUnlock')
    const called = applyEvent(ws, { type: 'connectionLabelled', connection: line.id, label: line.label ?? '', technology: 'Go function call' })
    expect(test(called)).toMatch(/Go function call/)
  })

  it('names the lines into the Audit Log, and asks about one container when one answer is right', () => {
    expect(findStep('components-adapters')?.text).toMatch(/Unlock Service, Accounts and the Payment Adapter/)
    const skip = findStep('components-skip')
    expect(skip?.kind === 'quiz' && skip.quiz.type === 'choose' && skip.quiz.options.filter((o) => o.right).length).toBe(1)
    expect(skip?.kind === 'quiz' && skip.quiz.question).toMatch(/^Which container of/)
  })

  it('keeps to a reason of its own for its layout: no ports and adapters', () => {
    expect(textsOf(7).join(' ')).not.toMatch(/ports and adapters/i)
  })

  it('weighs a component view by the questions people ask and the groups the code has, not by its upkeep or the size of a container', () => {
    const skip = textsOf(7).join(' ')
    expect(skip).toMatch(/card-payment audit/i)
    expect(skip).not.toMatch(/generate it|no code runs|few hundred lines|costs more to keep/i)
  })
})

describe('module 8, in an order of its own', () => {
  it('starts from what a tool drew, then the lines Go never writes down, then the promise, then when and how to keep it', () => {
    expect(stepsOf(8).map((step) => `${step.kind}:${step.id}`)).toEqual([
      'read:code-question', 'fix:code-dump', 'do:code-realise', 'do:code-promise', 'quiz:code-when', 'quiz:code-upkeep',
    ])
  })

  it("seeds the tool's dump as a class diagram with one Tariff and one of each tariff, no line saying which keeps its promise", () => {
    const walked = COURSE.find((one) => one.step.id === 'code-dump')!
    const ws = walked.before
    const pricing = boxId(ws, 'pricing')!
    expect(ws.views.find((v) => v.id === inside(pricing))?.notation).toBe('umlClass')
    for (const name of ['Tariff', 'PerMinuteTariff', 'DayPassTariff']) expect(partsOf(ws, 'pricing').filter((o) => o.name === name), name).toHaveLength(1)
    expect(ws.model.connections.filter((c) => c.uml?.metaclass === 'Realization')).toEqual([])
    expect(objectOf(ws, 'tariff')?.uml?.operations ?? []).toEqual([])
  })

  it('begins the trim in Pricing, where its seed opens the step, and does not send the learner to open it again', () => {
    const step = findStep('code-dump')!
    const ws = COURSE.find((one) => one.step.id === 'code-dump')!.before
    expect(step.kind === 'fix' && step.nav?.(ws)).toEqual({ view: inside(boxId(ws, 'pricing')!) })
    expect([step.text, step.hints?.[0] ?? ''].join(' ')).not.toMatch(/^Open Pricing|press \*\*Open\*\*/m)
    expect(step.text.split(/\n\n/)[0]).toMatch(/Pricing is open/)
  })

  it('keeps Tariff and both tariffs through the trim, by name', () => {
    const test = stateTest(checkOf('code-dump', 'trimmed'))
    const ws = after(8)
    expect(test(ws)).toBeUndefined()
    for (const key of ['tariff', 'perMinuteTariff', 'dayPassTariff'] as const) {
      const gone = applyEvent(ws, { type: 'objectsRemoved', objects: [boxId(ws, key)!] })
      expect(test(gone), key).toMatch(new RegExp(objectOf(ws, key)!.name))
    }
  })

  it('offers no option that lists every field and method', () => {
    expect(textsOf(8).join(' ')).not.toMatch(/every field and method/i)
  })
})

describe('module 9, the learner\'s findings', () => {
  const flowIn = (ws: Workspace) => flowOf(ws, boxId(ws, 'ridePlatform')!, UNLOCK_FLOW.name)!

  it('wants the steps of the unlock in the order its text gives', () => {
    const test = stateTest(checkOf('runtime-flow', 'story'))
    const ws = after(9)
    expect(test(ws)).toBeUndefined()
    const flow = flowIn(ws)
    const swapped = applyEvent(ws, { type: 'flowStepMoved', view: flow.id, step: flow.flow!.steps[1]!.id, position: 2 })
    expect(test(swapped)).toMatch(/Step 2/)
  })

  it('does not pass a flow with no steps as one where only what takes part stands', () => {
    const test = stateTest(checkOf('runtime-flow', 'one-scope'))
    const ws = after(8)
    const flowed = applyEvent(ws, { type: 'flowAdded', view: inside(boxId(ws, 'ridePlatform')!), name: UNLOCK_FLOW.name })
    expect(test(flowed)).toMatch(/no steps/i)
  })

  it('names the line each reply goes back along', () => {
    expect(findStep('runtime-reply')?.text).toMatch(/Sends open commands to/)
  })

  it('asks for a flow by criteria of its own', () => {
    expect(textsOf(9).join(' ')).not.toMatch(/tricky|copied/i)
  })
})
