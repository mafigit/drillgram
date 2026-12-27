// The courses in the core (#119, slice 5; src/tutorial/) against the TypeScript that is their
// reference: packages/model's `tutorial/` and the functions of apps/web's courses. For every step of
// every course, what its checks say, in words, what "Do it for me" and a fix step's faults change,
// where the step goes, and which boxes a pick wants and what is said of each.
//
// The cases: the web app's own specs of the courses run here as they are, every function of a step
// they call asked of the core too; then each step from its start, from random parts of its
// solution, done, and with changes by seed on top. Which of the texts a check may say were said is
// counted, and those no case reaches are named below.
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { GENERIC_NAMES, PREPOSITIONS, VAGUE_LABELS, applyEvent, gradeQuiz, looseName, runChecks, seedEvent, solveEvent, walkCourse } from '@drillgram/model'
import type { Nav, Quiz, QuizAnswer, Step, TutorialKeyEntry, Workspace, WorkspaceEvent } from '@drillgram/model'
import { fixtureTutorial } from '../../../../apps/web/src/tutorials/fixture/course'
import { c4Tutorial } from '../../../../apps/web/src/tutorials/c4/course'
import { tutorialKey } from '../../../../apps/web/src/export/viewKey'
import { courseFile } from '../courses'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { StepAsk, StepSaid } from '../index'
import type { Random } from './courseEdits'
import { MATCHED, edited, pick, samples, seeded, textsIn, verdictTexts } from './courseEdits'

// Whether a course is well made is the web app's to check, and takes most of its specs' time: the
// steps it walks are walked below on both sides.
vi.mock('@drillgram/model/tutorial-integrity', () => ({ describeCourse: () => {}, stepProblems: () => [] }))

type PickQuiz = Extract<Quiz, { type: 'pick' }>

const core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
const FILE = await courseFile()
const COURSES = [fixtureTutorial, c4Tutorial]

/** What was compared, and every text a check, a pick and a solution gave. */
const counted = { asked: 0, checks: 0, failing: 0, solutions: 0, seeds: 0, navs: 0, picks: 0, graded: 0, matched: 0, unported: new Map<string, number>() }
const said = new Set<string>()
const drawn = new Set<string>()

const plain = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T))
let given = false
/**
 * A step asked of the core, once for each question: the web app's specs ask the same of the same
 * workspace again and again. What it does not follow is counted, never compared.
 */
const answered = new Map<string, StepSaid | undefined>()
const digests = new WeakMap<Workspace, string>()
const digest = (value: object) => createHash('sha1').update(JSON.stringify(value)).digest('base64')
function ask(request: StepAsk): StepSaid | undefined {
  const { workspace, ...rest } = request as StepAsk & { workspace: Workspace }
  if (!digests.has(workspace)) digests.set(workspace, digest(workspace))
  const question = `${digests.get(workspace)} ${digest(rest)}`
  if (!answered.has(question)) answered.set(question, asked(request))
  return answered.get(question)
}
function asked(request: StepAsk): StepSaid | undefined {
  const answer = core.courses.step({ ...(!given && { courses: FILE }), ...request })
  given = true
  counted.asked++
  if ('wants' in answer) throw new Error('the core still wants the course file')
  if (!('unported' in answer)) return answer
  counted.unported.set(answer.unported, (counted.unported.get(answer.unported) ?? 0) + 1)
  return undefined
}
function same(what: string, core: unknown, reference: unknown) {
  const difference = firstDifference(plain(core) ?? null, plain(reference) ?? null)
  if (difference) throw new Error(`the core and the reference differ in ${what}: ${JSON.stringify(difference)}`)
}
/** Where "Do it for me" goes, as the editor's `lessonGo` reads it: a breadcrumb is not among it. */
const way = (nav: Partial<Nav>) => {
  const { trail: _, ...to } = nav
  return to
}

// The web app's own specs of the courses, on the core: each function of a step is wrapped before
// they are read, so that what they ask of it is asked of the core as well, and must be the same.
const asIs = new Map<Step, Step>()
for (const course of COURSES) {
  for (const step of course.modules.flatMap((module) => module.steps)) {
    asIs.set(step, { ...step, ...(step.kind === 'quiz' && { quiz: { ...step.quiz } }), ...((step.kind === 'do' || step.kind === 'fix') && { checks: step.checks.map((check) => ({ ...check })) }) } as Step)
    const here = { course: course.id, step: step.id }
    if (step.kind === 'quiz' && step.quiz.type === 'pick') {
      const quiz = step.quiz as { -readonly [key in keyof PickQuiz]: PickQuiz[key] }
      const { right, why } = quiz
      quiz.right = (ws) => {
        const boxes = right(ws)
        const answer = ask({ ...here, workspace: ws })
        if (answer) same(`the boxes ${step.id} wants`, answer.right, boxes)
        return boxes
      }
      quiz.why = (ws, id) => {
        const words = why(ws, id)
        said.add(words)
        const answer = ask({ ...here, workspace: ws })
        if (answer) same(`what ${step.id} says of a box`, answer.why?.[id] ?? answer.why?.['no-such-box'], words)
        return words
      }
    }
    if (step.kind !== 'do' && step.kind !== 'fix') continue
    const checks = step.checks as unknown as { id: string; kind: 'state' | 'action'; test: (...asked: unknown[]) => string | undefined }[]
    checks.forEach((check, at) => {
      const { test } = check
      check.test = (...its) => {
        const [ws, nav, key, actions] = (check.kind === 'state' ? [...its, []] : [its[1], undefined, undefined, its[0]]) as [Workspace, Nav | undefined, readonly TutorialKeyEntry[] | undefined, WorkspaceEvent[]]
        const words = test(...its)
        // A step's checks are asked after one by one: the core answers for all at once.
        const answer = ask({ ...here, workspace: ws, ...(nav && { view: nav.view, ...(nav.panel !== undefined && { panel: nav.panel }), ...(nav.preview !== undefined && { preview: nav.preview }) }), key: key ?? [], actions })
        if (answer) {
          counted.checks++
          same(`the check ${check.id} of ${step.id}`, answer.checks?.[at]?.why, words ?? null)
        }
        if (words !== undefined) {
          said.add(words)
          counted.failing++
        }
        return words
      }
    })
    const work = step as { -readonly [key in keyof typeof step]: (typeof step)[key] }
    const { solve } = work
    work.solve = (ws) => {
      const events = solve(ws)
      const answer = ask({ ...here, workspace: ws })
      if (answer) {
        counted.solutions++
        same(`the solution of ${step.id}`, (answer.solve as { events: unknown } | undefined)?.events ?? [], events)
      }
      textsIn(events, drawn)
      return events
    }
  }
}
describe("the web app's own specs of the courses, on the core", async () => {
  await import('../../../../apps/web/src/tutorials/__tests__/fixture.spec')
  await import('../../../../apps/web/src/tutorials/__tests__/c4EveryModule.spec')
  await import('../../../../apps/web/src/tutorials/__tests__/c4Modules0to4.spec')
  await import('../../../../apps/web/src/tutorials/__tests__/c4Modules5to9.spec')
  await import('../../../../apps/web/src/tutorials/__tests__/c4Modules10to13.spec')
  await import('../../../../apps/web/src/tutorials/__tests__/c4Modules14to16.spec')
})

/** The steps as they were written, with the workspace each begins on. */
const WALKED = COURSES.flatMap((course) => walkCourse({ ...course, modules: course.modules.map((module) => ({ ...module, steps: module.steps.map((step) => asIs.get(step)!) })) }).map((walked) => ({ ...walked, course: course.id })))

/** The regular expressions each step's functions asked something of, by its id: which of a module's are a step's own. */
const patternsOf = new Map<string, Set<string>>()
let asking: Set<string> | undefined
const { test: tested } = RegExp.prototype
RegExp.prototype.test = function (text) {
  asking?.add(this.source)
  return tested.call(this, text)
}
afterAll(() => {
  RegExp.prototype.test = tested
})

/** A step of a course on one workspace, on both sides. */
function compared(walked: (typeof WALKED)[number], ws: Workspace, nav: Nav, key: readonly TutorialKeyEntry[], actions: readonly WorkspaceEvent[]) {
  const { step, course } = walked
  const answer = ask({ course, step: step.id, workspace: ws, view: nav.view, ...(nav.panel !== undefined && { panel: nav.panel }), ...(nav.preview !== undefined && { preview: nav.preview }), key, actions })
  if (!answer) return
  const reference: StepSaid = {}
  asking = patternsOf.get(step.id) ?? new Set()
  patternsOf.set(step.id, asking)
  if (step.kind === 'do' || step.kind === 'fix') {
    const checks = runChecks(step.checks, { ws, nav, key, actions })
    counted.checks += checks.length
    for (const check of checks) {
      if (check.why === undefined) continue
      said.add(check.why)
      counted.failing++
    }
    reference.checks = checks.map((check) => ({ id: check.id, says: check.says, why: check.why ?? null }))
    const [solve, seed] = [solveEvent(step, ws), seedEvent(step, ws)]
    if (solve) reference.solve = solve
    if (seed) reference.seed = seed
    counted.solutions++
    if (step.kind === 'fix') counted.seeds++
    textsIn([solve, seed], drawn)
    if (step.nav) {
      reference.nav = way(step.nav(ws))
      counted.navs++
    }
  } else if (step.kind === 'quiz' && step.quiz.type === 'pick') {
    const { quiz } = step
    const why = [...ws.model.objects.map((o) => o.id), 'no-such-box'].map((id) => [id, (quiz as PickQuiz).why(ws, id)] as const)
    for (const [, words] of why) said.add(words)
    reference.right = [...(quiz as PickQuiz).right(ws)]
    reference.why = Object.fromEntries(why)
    counted.picks++
  }
  asking = undefined
  same(`${step.id}`, answer, reference)
}

const RUNS = Number(process.env.DRILLGRAM_COURSE_RUNS ?? 52)
describe('each step of each course, on the core and by the reference', () => {
  it.each(WALKED.filter(({ step }) => step.kind === 'do' || step.kind === 'fix' || (step.kind === 'quiz' && step.quiz.type === 'pick')).map((walked) => [walked.course, walked.step.id, walked] as const))('%s, %s: from its start, half done, done, and with other changes', (_course, id, walked) => {
    const { step } = walked
    const events = step.kind === 'do' || step.kind === 'fix' ? step.solve(walked.before) : []
    const about = textsIn(events)
    for (const text of [...about]) if (text.startsWith('inside-')) about.add(text.slice('inside-'.length))
    for (let run = 0; run < RUNS; run++) {
      // Of its own for each step, so that a step added elsewhere changes no other's cases.
      const random = seeded([...id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, run))
      const upto = run === 0 ? 0 : run === 1 || random() < 0.5 ? events.length : Math.floor(random() * (events.length + 1))
      const actions = events.slice(0, upto)
      let ws = actions.reduce(applyEvent, walked.before)
      if (run > 3) {
        const more = edited(random, ws, 1 + Math.floor(random() * (run % 4 === 0 ? 15 : 3)), about)
        ws = more.ws
        actions.push(...more.events)
      }
      const view = random() < 0.5 ? pick(random, ws.views).id : ((step.kind === 'do' || step.kind === 'fix') && step.nav?.(ws).view) || walked.nav.view
      const nav: Nav = { view, ...(random() < 0.4 && { panel: pick(random, ['hints', 'tags', 'decisions']) }), ...(random() < 0.4 && { preview: pick(random, ['greyscale', 'none'] as const) }) }
      compared(walked, ws, nav, tutorialKey(ws, nav), actions)
    }
  })
})

// Verdicts that neither the web app's specs nor the changes by seed come by: a step done, and then
// the one mistake the words are about.
const named = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const between = (ws: Workspace, from: string, to: string) => ws.model.connections.find((c) => c.from === named(ws, from) && c.to === named(ws, to))!.id
const gone = (...names: string[]) => (ws: Workspace): WorkspaceEvent[] => [{ type: 'objectsRemoved', objects: names.map((name) => named(ws, name)) }]
const childrenGone = (name: string) => (ws: Workspace): WorkspaceEvent[] => [{ type: 'objectsRemoved', objects: ws.model.objects.filter((o) => o.parent === named(ws, name)).map((o) => o.id) }]
const placed = (node: string, object: string) => (ws: Workspace): WorkspaceEvent[] => [{ type: 'objectPlaced', view: `inside-${named(ws, node)}`, object: named(ws, object) }]
const tagged = (tag: string, ...names: string[]) => (ws: Workspace): WorkspaceEvent[] => names.flatMap((name) => [...(ws.model.objects.find((o) => o.name === name)!.tags ?? []).map((old): WorkspaceEvent => ({ type: 'objectUntagged', object: named(ws, name), tag: old })), { type: 'objectTagged', object: named(ws, name), group: 'Owner', tag }])
const meaningsGone = (ws: Workspace): WorkspaceEvent[] => Object.keys(ws.key?.meanings ?? {}).map((entry) => ({ type: 'keyMeaningSet', entry, label: entry }))
const BY_HAND: readonly [string, string, (ws: Workspace) => WorkspaceEvent[]][] = [
  ['why-kinds', 'Scooter is still a plain box: Change kind… in its More actions says what it is', () => [{ type: 'objectAdded', view: 'landscape', kind: 'box', name: 'Scooter' }]],
  ['arrows-merge', 'There is no line between Ride Platform and the Payment Provider', (ws) => [{ type: 'connectionsRemoved', connections: [between(ws, 'Ride Platform', 'Payment Provider')] }]],
  ['arrows-merge', 'The line starts at the Payment Provider, but Ride Platform is the one that asks', (ws) => [{ type: 'connectionsRemoved', connections: [between(ws, 'Ride Platform', 'Payment Provider')] }, { type: 'connected', view: 'landscape', from: named(ws, 'Payment Provider'), to: named(ws, 'Ride Platform'), label: 'Charges riders through' }]],
  ['arrows-key', '" in the key does not say what it means yet: press it in the key', meaningsGone],
  ['arrows-elements', 'Ride Platform has no containers yet', childrenGone('Ride Platform')],
  ['containers-neighbours', 'Ride Platform has no lines to people or other systems yet: its System Context comes first', (ws) => [{ type: 'connectionsRemoved', connections: ws.model.connections.filter((c) => [c.from, c.to].includes(named(ws, 'Ride Platform'))).map((c) => c.id) }]],
  ['components-outward', 'The Ride API has no components yet', childrenGone('Ride API')],
  ['components-outward', 'The line between Rider App and Ride Handlers leaves the Ride API: give it its protocol', (ws) => [{ type: 'connectionLabelled', connection: between(ws, 'Rider App', 'Ride Handlers'), label: 'Asks for bikes through', technology: '' }]],
  ['code-realise', 'The line from PerMinuteTariff to Tariff is no Realization yet', (ws) => [{ type: 'connectionTyped', connection: between(ws, 'PerMinuteTariff', 'Tariff'), uml: { metaclass: 'Dependency' } }]],
  ['code-promise', 'Tariff is private: the whole Ride API calls it, so make it public', (ws) => [{ type: 'objectEdited', object: named(ws, 'Tariff'), name: 'Tariff', details: { uml: { ...ws.model.objects.find((o) => o.name === 'Tariff')!.uml!, visibility: 'private' } } }]],
  ['runtime-flow', 'Pricing is a part inside a container: this flow stays at the level of containers', (ws) => [{ type: 'flowStepAdded', view: 'view-2', connection: between(ws, 'Pricing', 'Ride Store'), text: 'Reads the tariffs' }]],
  ['runtime-reply', "The lock's answer goes along its own line", (ws) => [
    ...ws.views.find((v) => v.id === 'view-2')!.flow!.steps.filter((step) => step.reverse).map((step): WorkspaceEvent => ({ type: 'flowStepRemoved', view: 'view-2', step: step.id })),
    { type: 'flowStepAdded', view: 'view-2', connection: between(ws, 'Smart Lock', 'Lock Gateway'), text: 'Says that it is open' },
  ]],
  ['where-dev-instances', 'The Smart Lock firmware runs on bikes, and no bike is part of Development', placed('Docker', 'Smart Lock')],
  ['where-simulator', 'Lock Simulator is drawn as a box of another kind', (ws) => [{ type: 'objectKindChanged', object: named(ws, 'Lock Simulator'), kind: 'softwareSystem' }]],
  ['where-dev-instances', 'Development books every test ride as paid: the Payment Provider runs nowhere there', placed('Docker', 'Payment Provider')],
  ['where-live-nodes', 'DNS is a service you use, not a place you deploy to: make it an infrastructure node', (ws) => [{ type: 'objectKindChanged', object: named(ws, 'DNS'), kind: 'deploymentNode' }]],
  ['where-live-instances', 'Card Vault is a part of the Payment Provider: put the provider in whole, as one instance', (ws) => {
    const added = [{ type: 'objectAdded', view: `inside-${named(ws, 'Payment Provider')}`, kind: 'container', name: 'Card Vault' } as const]
    return [...added, ...placed('Payment Network', 'Card Vault')(added.reduce<Workspace>(applyEvent, ws))]
  }],
  ['where-live-instances', 'The Smart Lock firmware runs on the bikes alone, not in Ride API Pod', placed('Ride API Pod', 'Smart Lock')],
  ['where-live-instances', 'Live has no node for the bikes yet', gone('Bike')],
  ['where-live-instances', 'The key does not say yet what the Device shape means', meaningsGone],
  ['landscape-frames', "Payment Provider is not Bike Share's: put it in a frame of its own organisation", (ws) => [{ type: 'cardsGrouped', view: 'landscape', objects: [named(ws, 'Ride Platform'), named(ws, 'Payment Provider')], name: 'Bike Share' }]],
  ['landscape-frames', "Tax Adviser is not Bike Share's staff: mark them external", (ws) => [{ type: 'objectEdited', object: named(ws, 'Tax Adviser'), name: 'Tax Adviser', details: { external: false } }]],
  ['teams-topics', 'Say on the line that the Telemetry API subscribes to bike-telemetry', (ws) => [{ type: 'connectionLabelled', connection: between(ws, 'Telemetry API', 'bike-telemetry'), label: 'Uses' }]],
  ['teams-owner', "are one team's work: give them one owner", tagged('Ride team', 'Telemetry Store')],
  ['teams-owner', "The telemetry parts and the Ride API have one owner: telemetry is the IoT team's", tagged('Ride team', 'Telemetry API', 'Telemetry Store', 'bike-telemetry', 'Ride API')],
  ['teams-owner', 'There is no topic yet', gone('lock-events', 'bike-telemetry')],
  ['teams-move', 'Bike Telemetry does not hold bike-telemetry yet: the topic goes with the team that owns it', gone('bike-telemetry')],
  ['teams-move', 'Telemetry API no longer keeps its readings in Telemetry Store', (ws) => [{ type: 'connectionsRemoved', connections: [between(ws, 'Telemetry API', 'Telemetry Store')] }]],
  ['notation-colour', '"Charges riders through" is orange too: one colour, one meaning', (ws) => [{ type: 'connectionColoured', connection: between(ws, 'Ride API', 'Payment Provider'), colour: 'orange' }]],
  ['notation-key', ' more', meaningsGone],
  ['notation-key', 'The key does not say yet what "', meaningsGone],
  ['scale-adr', 'Say what was decided', (ws) => ws.decisions!.map((one) => ({ type: 'decisionEdited', number: one.number, context: 'It was slow', decision: '' }))],
  ['scale-feature-view', 'Unlock Service is not on Paying, but its note does not name it: show it again and leave it off', (ws) => ['objectPlaced', 'cardsRemoved'].map((type) => ({ type, view: ws.views.find((v) => v.name === 'Paying')!.id, ...(type === 'objectPlaced' ? { object: named(ws, 'Unlock Service') } : { objects: [named(ws, 'Unlock Service')] }) }) as WorkspaceEvent)],
  ['scale-feature-view', 'Pricing is gone from the model: undo, and leave it on', gone('Pricing')],
  ['scale-rename', 'Ops Console is still there beside Staff Console: one console, one box', (ws) => [{ type: 'objectAdded', view: `inside-${named(ws, 'Ride Platform')}`, kind: 'container', name: 'Ops Console' }]],
  ['vocab-platform', 'Ride Platform does not say what it does yet', (ws) => [{ type: 'objectEdited', object: named(ws, 'Ride Platform'), name: 'Ride Platform', details: { description: '' } }]],
  ['containers-machines', 'Edge is a node: it belongs on a deployment view', (ws) => [{ type: 'objectAdded', view: `inside-${named(ws, 'Ride Platform')}`, kind: 'deploymentNode', name: 'Edge' }]],
  ['one-container-split', 'There is no software system Fleet Management yet', gone('Fleet Management')],
  ['code-promise', 'Session is code outside Pricing: this view is about one component', (ws) => [{ type: 'objectAdded', view: `inside-${named(ws, 'Accounts')}`, kind: 'code', name: 'Session' }]],
  ['runtime-flow', 'Step 3 is the Ride API publishing the unlock request to lock-events', (ws) => [{ type: 'flowStepRemoved', view: 'view-2', step: ws.views.find((v) => v.id === 'view-2')!.flow!.steps[2]!.id }]],
  ['where-live-instances', 'The Payment Provider runs in no node of Live yet', (ws) => [{ type: 'cardsRemoved', view: `inside-${named(ws, 'Payment Network')}`, objects: [named(ws, 'Payment Provider')] }]],
  ['teams-move', 'Bike Telemetry does not hold the Telemetry API and its store yet', gone('Telemetry Store')],
  ['scale-adr', 'Say what the situation was: the context of the decision', (ws) => ws.decisions!.map((one) => ({ type: 'decisionEdited', number: one.number, context: '', decision: 'Yes' }))],
  ['own-containers', 'has one container: a system of one container is rare, look again', (ws) => [{ type: 'objectsRemoved', objects: ws.model.objects.filter((o) => o.kind === 'container').slice(1).map((o) => o.id) }]],
  ['review-boxes', 'There is no person who uses Scooter Platform', (ws) => [{ type: 'objectsRemoved', objects: ws.model.objects.filter((o) => o.kind === 'person').map((o) => o.id) }]],
  ['own-containers', 'No line from a person or an outside system reaches a container yet', (ws) => [{ type: 'connectionsRemoved', connections: ws.model.connections.map((c) => c.id) }]],
]
describe('a step done but for one thing', () => {
  it.each(BY_HAND)('%s says: %s', (id, words, change) => {
    const walked = WALKED.find((one) => one.step.id === id)!
    const { step } = walked
    if (step.kind !== 'do' && step.kind !== 'fix') throw new Error(`${id} is no step of work`)
    const done = step.solve(walked.before)
    const ws = done.reduce(applyEvent, walked.before)
    const more = change(ws)
    const after = more.reduce(applyEvent, ws)
    const nav: Nav = { ...walked.nav, ...step.nav?.(ws) }
    const key = tutorialKey(after, nav)
    const whys = runChecks(step.checks, { ws: after, nav, key, actions: [...done, ...more] }).map((check) => check.why)
    expect(whys.filter((why) => why?.includes(words)), JSON.stringify(whys)).not.toEqual([])
    compared(walked, after, nav, key, [...done, ...more])
  })
  it('arrows-key says that the key lists nothing yet, where the client has none of the open view', () => {
    const walked = WALKED.find((one) => one.step.id === 'arrows-key')!
    if (walked.step.kind !== 'do') throw new Error('no step to do')
    const ws = walked.step.solve(walked.before).reduce(applyEvent, walked.before)
    compared(walked, ws, { ...walked.nav, ...walked.step.nav?.(ws) }, [], [])
    expect([...said]).toContain('The key of the System Context lists nothing yet')
  })
})

// What the editor's changes leave no trace of, or no change by seed made: only the two sides are compared.
const own = (ws: Workspace) => ws.model.objects.map((o) => o.id)
const ODD: readonly [string, string, (ws: Workspace) => Workspace][] = [
  ['teams-topics', 'a topic named after a bus is no hub', (ws) => applyEvent(ws, { type: 'objectAdded', view: `inside-${named(ws, 'Ride Platform')}`, kind: 'container', name: 'Lock Bus', details: { technology: 'Kafka topic' } })],
  ['teams-topics', 'a line to the topic in words of the learner’s own', (ws) => {
    const added = applyEvent(ws, { type: 'objectAdded', view: `inside-${named(ws, 'Ride Platform')}`, kind: 'container', name: 'bike-telemetry', details: { technology: 'Kafka topic' } })
    const topic = added.model.objects.find((o) => !own(ws).includes(o.id))?.id ?? named(added, 'bike-telemetry')
    return applyEvent(added, { type: 'connected', view: `inside-${named(ws, 'Ride Platform')}`, from: named(ws, 'Telemetry API'), to: topic, label: 'Listens for low batteries on' })
  }],
  ['own-containers', 'lines that say nothing', (ws) => ws.model.connections.reduce((now, line) => applyEvent(now, { type: 'connectionLabelled', connection: line.id, label: '' }), ws)],
  ['own-outside', 'a system said not to be external', (ws) => ({ ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (o.kind === 'softwareSystem' ? { ...o, external: false } : o)) } })],
  ['where-live-nodes', 'a System Context view of the name of the environment', (ws) => ({ ...ws, views: [...ws.views.filter((view) => view.name !== 'Live'), { id: 'context-of-live', name: 'Live', positions: {}, connections: [], context: named(ws, 'Ride Platform') }] })],
]
describe('a step on a diagram the lesson does not lead to', () => {
  it.each(ODD)('%s: %s', (id, _what, change) => {
    const walked = WALKED.find((one) => one.step.id === id)!
    const { step } = walked
    if (step.kind !== 'do' && step.kind !== 'fix') throw new Error(`${id} is no step of work`)
    for (const ws of [walked.before, step.solve(walked.before).reduce(applyEvent, walked.before)]) {
      const after = change(ws)
      expect(after).not.toEqual(ws)
      const nav: Nav = { ...walked.nav, ...step.nav?.(after) }
      compared(walked, after, nav, tutorialKey(after, nav), [])
    }
  })
})

// No verdict shows a word that is only matched with, so that one mistyped in the core would go
// unseen: each is written where a step has a word it stands for.
describe('the other names and the technologies the steps take', () => {
  /** A step of work done, and the same after each of these changes. */
  const each = (walked: (typeof WALKED)[number], changes: (done: Workspace) => WorkspaceEvent[]) => {
    const { step } = walked
    if (step.kind !== 'do' && step.kind !== 'fix') return
    const ws = step.solve(walked.before).reduce(applyEvent, walked.before)
    for (const change of changes(ws)) {
      const after = applyEvent(ws, change)
      compared(walked, after, { ...walked.nav, ...step.nav?.(after) }, [], [])
      counted.matched++
    }
  }
  const MODULES = MATCHED.filter(({ file }) => file.startsWith('c4/modules/'))
  const stepsOf = (file: string) => {
    const steps = new Set(c4Tutorial.modules[Number(/m(\d+)\.ts$/.exec(file)![1])]!.steps.map(({ id }) => id))
    return WALKED.filter(({ course, step }) => course === 'c4' && steps.has(step.id))
  }
  it.each(MODULES.filter(({ names }) => names.length > 0).map((matched) => [matched.file, matched] as const))('the names of %s', (file, { names: lists }) => {
    const met = new Set<string[]>()
    for (const walked of MODULES.filter((one) => one.file === file || one.of.includes(file)).flatMap((one) => stepsOf(one.file))) {
      each(walked, (ws) => lists.flatMap((names) => {
        const loose = new Set(names.map(looseName))
        const known = (one: { name?: string }) => one.name !== undefined && loose.has(looseName(one.name))
        const [boxes, views] = [ws.model.objects.filter(known), ws.views.filter(known)]
        if (boxes.length + views.length > 0) met.add(names)
        return [...names, `${names.at(-1)} Two`].flatMap((name): WorkspaceEvent[] => [
          ...boxes.map(({ id }): WorkspaceEvent => ({ type: 'objectRenamed', object: id, name })), ...views.map(({ id }): WorkspaceEvent => ({ type: 'viewRenamed', view: id, name })),
        ])
      }))
    }
    expect(lists.filter((names) => !met.has(names)), 'no box and no view of a step has such a name').toEqual([])
  })
  const PATTERNS = new Map(MODULES.flatMap(({ patterns }) => patterns.map((is) => [is.source, is])))
  it.each([...PATTERNS])('what %s takes', (source, is) => {
    // The steps that ask it are known from what was compared before: here at least the start of each.
    for (const walked of WALKED) if (!patternsOf.has(walked.step.id)) compared(walked, walked.before, walked.nav, [], [])
    const steps = WALKED.filter(({ step }) => patternsOf.get(step.id)?.has(source))
    expect(steps, 'no step asks this').not.toEqual([])
    for (const walked of steps) {
      each(walked, (ws) => {
        const all = ws.model.objects.filter((o) => is.test(o.technology ?? '') || is.test(o.name))
        // The first and the last that it takes, and a container it may not take yet.
        const taken = new Set([all[0], all.at(-1)].filter((o) => o !== undefined))
        const boxes = new Set([...taken, ...ws.model.objects.filter((o) => o.kind === 'container').slice(-1)])
        const line = ws.model.connections.find((c) => is.test(c.label ?? '')) ?? ws.model.connections.at(-1)
        return samples(source).flatMap((said): WorkspaceEvent[] => [
          ...[...boxes].map((o): WorkspaceEvent => ({ type: 'objectEdited', object: o.id, name: o.name, details: { technology: said } })),
          // Its technology alone: a queue's or a database's shape says what it is as well.
          ...[...taken].filter((o) => o.shape).map((o): WorkspaceEvent => ({ type: 'changesApplied', label: 'Plain', events: [{ type: 'objectKindChanged', object: o.id, kind: o.kind }, { type: 'objectEdited', object: o.id, name: o.name, details: { technology: said } }] })),
          ...[...taken].map((o): WorkspaceEvent => ({ type: 'objectEdited', object: o.id, name: said, details: { technology: '' } })),
          ...(line ? [{ type: 'connectionLabelled', connection: line.id, label: said } as const] : []),
        ])
      })
    }
  })
})

describe('the words that tell nothing, and those a label may end in', () => {
  const done = (id: string) => {
    const walked = WALKED.find((one) => one.step.id === id)!
    if (walked.step.kind !== 'do' && walked.step.kind !== 'fix') throw new Error(`${id} is no step of work`)
    return { walked, ws: walked.step.solve(walked.before).reduce(applyEvent, walked.before) }
  }
  /** What a step says of the diagram with one thing changed: the same on both sides. */
  const says = (id: string, change: (ws: Workspace) => WorkspaceEvent) => {
    const { walked, ws } = done(id)
    const after = applyEvent(ws, change(ws))
    const { step } = walked
    if (step.kind !== 'do' && step.kind !== 'fix') throw new Error('no step of work')
    const nav: Nav = { ...walked.nav, ...step.nav?.(ws) }
    compared(walked, after, nav, [], [])
    return runChecks(step.checks, { ws: after, nav, key: [], actions: [] }).map((check) => check.why).filter((why) => why !== undefined)
  }
  const label = (text: string) => (ws: Workspace): WorkspaceEvent => ({ type: 'connectionLabelled', connection: between(ws, 'Ride Platform', 'Payment Provider'), label: text })
  it('are the same labels', () => {
    for (const vague of VAGUE_LABELS) expect(says('arrows-flip', label(vague)).join(), vague).toContain('tells nothing')
    for (const last of PREPOSITIONS) expect(says('arrows-flip', label(`Moves ${last}`)), last).toEqual([])
    for (const last of ['between', 'as', 'withs', 'ont']) expect(says('arrows-flip', label(`Moves ${last}`)).join(), last).toContain('does not run on into')
  })
  it('are the same names', () => {
    for (const generic of GENERIC_NAMES) {
      for (const name of [generic, `The ${generic.toUpperCase()}`]) expect(says('why-names', () => ({ type: 'objectAdded', view: 'landscape', kind: 'box', name })), name).not.toEqual([])
    }
  })
})

describe('the answers of a quiz', () => {
  const quizzes = WALKED.flatMap((walked) => (walked.step.kind === 'quiz' ? [[walked.step.id, walked, walked.step.quiz] as const] : []))
  /** The right answer, of what the learner sees of the quiz. */
  const right = (quiz: Quiz, ws: Workspace): QuizAnswer => {
    if (quiz.type === 'choose') return { type: 'choose', chosen: quiz.options.filter((option) => option.right).map((option) => option.id) }
    if (quiz.type === 'sort') return { type: 'sort', groups: Object.fromEntries(quiz.cards.map((card) => [card.id, card.group])) }
    if (quiz.type === 'order') return { type: 'order', order: quiz.items.map((item) => item.id) }
    return { type: 'pick', picked: [...quiz.right(ws)] }
  }
  const any = (random: Random, quiz: Quiz, ws: Workspace): QuizAnswer => {
    const of = (ids: readonly string[]) => [...ids, 'no-such-id', ids[0]!].filter(() => random() < 0.4)
    if (quiz.type === 'choose') return { type: 'choose', chosen: of(quiz.options.map((option) => option.id)) }
    if (quiz.type === 'sort') return { type: 'sort', groups: Object.fromEntries(of(quiz.cards.map((card) => card.id)).map((id) => [id, random() < 0.2 ? 'no-such-group' : pick(random, quiz.groups).id])) }
    if (quiz.type === 'order') return { type: 'order', order: [...quiz.items.map((item) => item.id), 'no-such-id'].filter(() => random() < 0.9).sort(() => random() - 0.5) }
    return { type: 'pick', picked: of([...quiz.right(ws), ...ws.model.objects.map((o) => o.id)]).slice(0, 5) }
  }
  it.each(quizzes)('%s: graded alike, right, wrong and of another kind', (id, walked, quiz) => {
    const random = seeded(id.length)
    const answers: QuizAnswer[] = [right(quiz, walked.before), ...Array.from({ length: 12 }, () => any(random, quiz, walked.before)), { type: 'choose', chosen: [] }, { type: 'sort', groups: {} }, { type: 'order', order: [] }, { type: 'pick', picked: [] }]
    expect(gradeQuiz(quiz, answers[0]!, walked.before).right).toBe(true)
    for (const answer of answers) {
      same(`an answer to ${id}`, ask({ course: walked.course, step: id, workspace: walked.before, answer })?.graded, gradeQuiz(quiz, answer, walked.before))
      counted.graded++
    }
  })
})

describe('the course file', () => {
  it('goes with the functions in the core: every step of every course, and no other', () => {
    // A course whose file and code are apart answers nothing at all, so one step of each is enough.
    for (const course of COURSES) expect(ask({ course: course.id, step: course.modules[0]!.steps[0]!.id, workspace: WALKED[0]!.before }), course.id).toBeDefined()
    expect(counted.unported).toEqual(new Map())
  })
  it('that lacks a step the core has, or has one it does not know, leaves the course out by name', async () => {
    const other = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
    const step = { course: 'c4', step: 'why-lines', workspace: WALKED[0]!.before }
    const changed = (change: (steps: { id: string; kind: string }[]) => void) => {
      const file = plain(FILE)
      change((file.courses.find((one) => one.id === 'c4')!.tutorial as { modules: { steps: { id: string; kind: string }[] }[] }).modules[1]!.steps)
      return file
    }
    expect(other.courses.step(step)).toEqual({ wants: [{ want: 'courses' }] })
    expect(other.courses.step({ ...step, courses: changed((steps) => { steps[1]!.id = 'why-other' }) })).toHaveProperty('unported')
    expect(other.courses.step({ ...step, courses: changed((steps) => { steps.splice(1, 1) }) })).toHaveProperty('unported')
    expect(other.courses.step({ ...step, courses: FILE })).toHaveProperty('checks')
  })
})

/** Texts of the course's sources that no case has a check say, a pick or a solution. */
const NEVER = [
  // Names a box or a view may go by besides the one the lessons use: words to match, not to say.
  'c4/modules/m01.ts: Push and SMS Service', 'c4/modules/m01.ts: Push and SMS', 'c4/modules/m07.ts: Payment Gateway Adapter',
  'c4/modules/m08.ts: Per Minute Tariff', 'c4/modules/m08.ts: Day Pass Tariff', 'c4/modules/m09.ts: Unlocking a bike', 'c4/modules/m09.ts: Unlock the bike',
  'c4/modules/m11.ts: Push and SMS Service', 'c4/parts.ts: Paying for a ride',
  // Meanings for entries that only a drawn diagram's key lists: the editor's, not `tutorialKey`'s.
  'c4/modules/m04.ts: Stands for the lines of the parts inside, one level down',
  'c4/modules/m13.ts: Decisions recorded about the box', 'c4/modules/m13.ts: Cards that belong together',
  // Words of the lessons, in the course file.
  'c4/modules/m11.ts: The Support Agent, the Support Desk and Ride Platform', 'c4/modules/m11.ts: The Fleet Technician, Fleet Management and Bike Telemetry', 'c4/modules/m11.ts: Ride Platform, Finance and the Tax Adviser',
  'fixture/course.ts: Seven short steps on Bike Share:', 'fixture/course.ts: Bike Share runs one piece of software for its riders.',
  // A mistake of an author's, which no course has.
  'c4/lesson.ts: The Markdown has no section "## …"',
  // More than five faults in one check: no check of a course finds as many; src/tutorial/checks.rs tests it alone.
  'checks.ts: …; and … more',
  // A check that throws: none did, and the core would say `{unported}`.
  'checks.ts: This check could not run: …',
]
describe('what the cases reached', () => {
  it('is every text a check may say but those named, with nothing the core does not follow', () => {
    const texts = verdictTexts()
    const never = texts.filter(({ is }) => ![...said].some((one) => is.test(one)) && ![...drawn].some((one) => is.test(one))).map(({ file, text }) => `${file}: ${text}`)
    if (process.env.DRILLGRAM_COURSE_REPORT) writeFileSync(process.env.DRILLGRAM_COURSE_REPORT, JSON.stringify({ ...counted, unported: [...counted.unported], said: said.size, texts: texts.length, never }, null, 2))
    expect(never.filter((one) => !NEVER.some((known) => one.startsWith(known)))).toEqual([])
    expect(NEVER.filter((known) => !never.some((one) => one.startsWith(known))), 'reached now: take it off the list').toEqual([])
    expect(counted.unported).toEqual(new Map())
  })
  it('is as much as before', () => {
    // A little under what the cases come to: a change that has them ask less shows here.
    const floor = { asked: 8_400, checks: 14_900, failing: 3_400, solutions: 9_100, seeds: 2_300, navs: 5_700, picks: 150, graded: 500, matched: 4_300 }
    for (const [what, least] of Object.entries(floor)) expect(counted[what as keyof typeof floor], what).toBeGreaterThanOrEqual(least)
  })
})
