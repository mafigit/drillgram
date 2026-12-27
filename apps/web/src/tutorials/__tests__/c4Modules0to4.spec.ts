// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, contextViewOf, deriveCheckpoints, emptyWorkspace, isGenericName, sameName, walkCourse } from '@drillgram/model'
import type { BoxKind, Check, Module, Nav, Quiz, Solution, StateCheck, Step, Tutorial, TutorialKeyEntry, Workspace, WorkspaceEvent } from '@drillgram/model'
import { SHOW_ME_ANCHORS } from '../anchors'
import { forTouch } from '../touch'
import { BOXES, boxId, inside, lineId } from '../c4/bikeShare'
import type { BoxKey } from '../c4/bikeShare'
import { c4Tutorial } from '../c4/course'
import { nesting, systemContext } from '../c4/parts'
import { SKETCH, START, sketchSeed } from '../c4/seeds'
import { tutorialKey } from '../../export/viewKey'
import { layoutProblems } from './arranged'
import { lintCourse } from './textLint'

// Modules 0 to 4 of the C4 course (Tutorial 7/11): how the course works, why diagrams confuse,
// one vocabulary, the System Context and boxes and arrows that explain themselves. The course's
// integrity test (c4Course.spec.ts) plays every step; this one checks what each module must leave
// behind, above all that module 4 ends with the model parts.ts says modules 0 to 4 build, so that
// modules 5 to 9 begin where they were written to begin.

const MINE = [0, 1, 2, 3, 4] as const
const files = import.meta.glob<string>('../c4/modules/*.md', { query: '?raw', import: 'default', eager: true })
const moduleOf = (m: number): Module => c4Tutorial.modules[m]!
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
/** The id of the box of a name, wherever it stands. */
const named = (ws: Workspace, name: string): string => ws.model.objects.find((o) => o.name === name)!.id
const partsOf = (ws: Workspace, key: BoxKey) => ws.model.objects.filter((o) => o.parent === boxId(ws, key))
const stepsOf = (m: number) => moduleOf(m).steps
const findStep = (id: string): Step | undefined => MINE.flatMap(stepsOf).find((step) => step.id === id)
const checkOf = (stepId: string, checkId: string): Check | undefined => {
  const step = findStep(stepId)
  return step && (step.kind === 'do' || step.kind === 'fix') ? step.checks.find((check) => check.id === checkId) : undefined
}
const stateTest = (check: Check | undefined, nav: Nav = { view: ROOT_VIEW_ID }, key: readonly TutorialKeyEntry[] = []) => (ws: Workspace) =>
  (check as StateCheck).test(ws, nav, key)
const played = (ws: Workspace, solve: Solution) => solve(ws).reduce(applyEvent, ws)
/** Every text of a quiz: its question, its options or cards, and why each is right or wrong. */
const quizTexts = (quiz: Quiz): string[] => [
  quiz.question,
  ...(quiz.type === 'choose' ? quiz.options : quiz.type === 'sort' ? quiz.cards : quiz.type === 'order' ? quiz.items : []).flatMap((o) => [o.text, o.why]),
]
const contextOf = (ws: Workspace) => contextViewOf(ws, boxId(ws, 'ridePlatform') ?? '')

describe('modules 0 to 4 of the C4 course', () => {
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

      it('names no module by its number: the panel counts from 1, the course from 0', () => {
        const module = moduleOf(m)
        const texts = [
          mdOf(m) ?? '',
          module.remember ?? '',
          ...module.steps.flatMap((step) => [
            step.text,
            step.touch ?? '',
            ...(step.hints ?? []),
            ...(step.kind === 'quiz' ? quizTexts(step.quiz) : []),
            ...(step.kind === 'do' || step.kind === 'fix' ? step.checks.map((check) => check.says) : []),
          ]),
        ]
        for (const text of texts) expect(text).not.toMatch(/\bmodules? \d+/i)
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

describe('module 0, how this course works', () => {
  it('asks for the hints beside the lesson, and is done when they are open', () => {
    const test = stateTest(checkOf('course-hints', 'hints-open'))
    expect(test(after(0))).toMatch(/hints/i)
    expect(stateTest(checkOf('course-hints', 'hints-open'), { view: ROOT_VIEW_ID, panel: 'hints' })(after(0))).toBeUndefined()
  })

  it('leaves the Rider saying who riders are, the thing the first hint was about', () => {
    expect(objectOf(after(0), 'rider')?.description?.trim()).toBeTruthy()
  })
})

describe('module 1, why diagrams confuse', () => {
  it('mends the first sketch: its seed, then no plain box and no name of the sketch left', () => {
    expect(stepsOf(1).some((step) => step.kind === 'fix' && step.seed === sketchSeed)).toBe(true)
    const ws = after(1)
    expect(ws.model.objects.filter((o) => o.kind === 'box').map((o) => o.name)).toEqual([])
    expect(ws.model.objects.filter((o) => sameName(o.name, SKETCH.map((box) => box.name)) || isGenericName(o.name)).map((o) => o.name)).toEqual([])
  })

  it('splits the staff into two people, labels every line and gives each container its technology', () => {
    const ws = after(1)
    expect(ws.model.objects.filter((o) => o.kind === 'person').map((o) => o.name).sort()).toEqual(['Fleet Technician', 'Rider', 'Support Agent'])
    for (const line of ws.model.connections) expect(line.label?.trim(), `${line.from} to ${line.to}`).toBeTruthy()
    for (const container of ws.model.objects.filter((o) => o.kind === 'container')) expect(container.technology?.trim(), container.name).toBeTruthy()
  })

  it('finds a name that says what a box is made of, and passes one from the domain', () => {
    const test = stateTest(checkOf('why-names', 'domain-names'))
    const ws = after(1)
    expect(test(ws)).toBeUndefined()
    const api = boxId(ws, 'rideApi') ?? ws.model.objects.find((o) => sameName(o.name, 'Ride API'))!.id
    expect(test(applyEvent(ws, { type: 'objectRenamed', object: api, name: 'Server' }))).toMatch(/Server/)
    expect(test(applyEvent(ws, { type: 'objectRenamed', object: api, name: 'Rental Engine' }))).toBeUndefined()
  })

  it("mends the sketch in the order the city's question leads: lines, kinds, technology, then names", () => {
    const doing = stepsOf(1).filter((step) => step.kind === 'do' || step.kind === 'fix').map((step) => step.id)
    expect(doing).toEqual(['why-lines', 'why-kinds', 'why-technology', 'why-names'])
    const first = findStep('why-lines')
    expect(first?.kind === 'fix' && first.seed).toBe(sketchSeed)
  })

  it('sorts six decisions by what undoing them would cost, not into sorts of decision', () => {
    const quiz = stepsOf(1).find((step) => step.kind === 'quiz' && step.quiz.type === 'sort')
    expect(quiz?.kind === 'quiz' && quiz.quiz.type === 'sort').toBe(true)
    if (quiz?.kind !== 'quiz' || quiz.quiz.type !== 'sort') return
    expect(quiz.quiz.cards).toHaveLength(6)
    expect(quiz.quiz.groups.map((group) => group.id)).toEqual(['costly', 'cheap'])
    for (const group of quiz.quiz.groups) expect(quiz.quiz.cards.filter((card) => card.group === group.id).length, group.id).toBeGreaterThanOrEqual(2)
    // Nothing the course has not taught yet: no topic, no queue.
    for (const text of quizTexts(quiz.quiz)) expect(text).not.toMatch(/topic|queue|publish|subscribe/i)
  })

  it('tests the mended sketch with the questions a newcomer asks, not by handing it over', () => {
    expect(findStep('why-stand-alone')).toBeUndefined()
    const quiz = findStep('why-answers')
    expect(quiz?.kind === 'quiz' && quiz.quiz.type).toBe('choose')
    if (quiz?.kind !== 'quiz' || quiz.quiz.type !== 'choose') return
    expect(quiz.quiz.options.filter((o) => o.right).length).toBeGreaterThanOrEqual(2)
    expect(quiz.quiz.options.some((o) => !o.right)).toBe(true)
  })

  it('treats Database, Server and App as words from the whiteboard, and says how many are left', () => {
    const test = stateTest(checkOf('why-names', 'domain-names'))
    const ws = after(1)
    const store = named(ws, 'Ride Store')
    for (const name of ['Database', 'Server', 'App', 'The database']) {
      expect(test(applyEvent(ws, { type: 'objectRenamed', object: store, name })), name).toMatch(new RegExp(name, 'i'))
    }
    expect(test(played(START.reduce(applyEvent, emptyWorkspace()), sketchSeed))).toMatch(/\d+ more/)
  })

  it("checks each box's kind, not only that it is no longer plain", () => {
    const test = stateTest(checkOf('why-kinds', 'right-kinds'))
    const ws = after(1)
    expect(test(ws)).toBeUndefined()
    const changed = (key: BoxKey, to: BoxKind) => applyEvent(ws, { type: 'objectKindChanged', object: named(ws, BOXES[key].name), ...to })
    expect(test(changed('paymentProvider', { kind: 'container' }))).toMatch(/Payment Provider/)
    expect(test(changed('riderApp', { kind: 'softwareSystem' }))).toMatch(/Rider App/)
    expect(test(changed('fleetTechnician', { kind: 'container' }))).toMatch(/Fleet Technician/)
  })

  it('asks for the Database shape of the Ride Store, set in its form', () => {
    const check = checkOf('why-kinds', 'store-shape')
    expect(check?.says).toMatch(/shape/i)
    const test = stateTest(check)
    const ws = after(1)
    expect(test(ws)).toBeUndefined()
    const flat = applyEvent(ws, { type: 'objectEdited', object: named(ws, 'Ride Store'), name: 'Ride Store', details: { shape: '' } })
    expect(test(flat)).toMatch(/Shape/)
    expect(findStep('why-kinds')?.text).toMatch(/\*\*Shape\*\*/)
  })
})

describe('module 2, one vocabulary', () => {
  it('sorts 14 cards into the five abstractions and one group for what is none of them', () => {
    const quiz = stepsOf(2).find((step) => step.kind === 'quiz' && step.quiz.type === 'sort')
    expect(quiz?.kind === 'quiz' && quiz.quiz.type === 'sort').toBe(true)
    if (quiz?.kind !== 'quiz' || quiz.quiz.type !== 'sort') return
    expect(quiz.quiz.cards).toHaveLength(14)
    expect(quiz.quiz.groups).toHaveLength(6)
    for (const group of quiz.quiz.groups) expect(quiz.quiz.cards.some((card) => card.group === group.id), group.name).toBe(true)
  })

  it('nests the sketch: its five containers inside Ride Platform, in their places, and no component in a data store', () => {
    const ws = after(2)
    expect(partsOf(ws, 'ridePlatform').map((o) => o.name).sort()).toEqual(['Ops Console', 'Ride API', 'Ride Store', 'Rider App', 'Smart Lock'])
    for (const container of ws.model.objects.filter((o) => o.kind === 'container')) {
      expect(ws.model.objects.find((o) => o.id === container.parent)?.kind, container.name).toBe('softwareSystem')
    }
    expect(partsOf(ws, 'rideStore')).toEqual([])
  })

  it("names both places of Move into…: the card's More actions, and the bar over the selected card while the cards are small", () => {
    const step = findStep('vocab-nest')!
    for (const text of [step.text, step.touch ?? forTouch(step.text)]) {
      expect(text).toMatch(/More actions/)
      expect(text).toMatch(/bar over/)
    }
  })

  it('finds a table left inside the Ride Store whatever its kind, a container too', () => {
    const test = stateTest(checkOf('vocab-store', 'no-store-parts'))
    const ws = after(2)
    const added: WorkspaceEvent = { type: 'objectAdded', view: inside(boxId(ws, 'rideStore')!), kind: 'container', name: 'Trips Table', details: { technology: 'PostgreSQL table' }, at: { x: 40, y: 40 } }
    expect(test(ws)).toBeUndefined()
    expect(test(applyEvent(ws, added))).toMatch(/Trips Table/)
  })
})

describe('module 3, system context', () => {
  it("makes Ride Platform's System Context view, with its people and the systems of others around it", () => {
    const ws = after(3)
    expect(contextOf(ws)).toBeDefined()
    expect(systemContext(ws)).toEqual([])
  })

  it('tells how to bring the Support Agent, who has no line yet, onto the view', () => {
    expect(findStep('context-people')?.text).toMatch(/#show:add-existing/)
  })

  it('says that "Uses" tells nothing on the line of a person, and finds a line that points at the person', () => {
    const test = stateTest(checkOf('context-people', 'people-lines'))
    const ws = after(3)
    expect(test(ws)).toBeUndefined()
    const looks = lineId(ws, 'agentLooksUp')!
    expect(test(applyEvent(ws, { type: 'connectionLabelled', connection: looks, label: 'Uses' }))).toMatch(/tells nothing/)
    const turned: WorkspaceEvent[] = [
      { type: 'connectionsRemoved', connections: [looks] },
      { type: 'connected', view: ROOT_VIEW_ID, from: boxId(ws, 'ridePlatform')!, to: boxId(ws, 'supportAgent')!, label: 'Looks up trips and gives refunds in' },
    ]
    expect(test(turned.reduce(applyEvent, ws))).toMatch(/wrong way/)
  })

  it('finds a line between Ride Platform and the Map Service that points the wrong way', () => {
    const test = stateTest(checkOf('context-systems', 'neighbours'))
    const ws = after(3)
    expect(test(ws)).toBeUndefined()
    const turned: WorkspaceEvent[] = [
      { type: 'connectionsRemoved', connections: [lineId(ws, 'platformMaps')!] },
      { type: 'connected', view: ROOT_VIEW_ID, from: boxId(ws, 'mapService')!, to: boxId(ws, 'ridePlatform')!, label: 'Gets street maps and routes from' },
    ]
    expect(test(turned.reduce(applyEvent, ws))).toMatch(/Map Service.*wrong way/)
  })

  it('asks who belongs on the view with a counter-example of its own, not somebody who reads logs', () => {
    const quiz = findStep('context-admin')
    expect(quiz?.kind === 'quiz' && quiz.quiz.type === 'choose').toBe(true)
    if (quiz?.kind !== 'quiz') return
    for (const text of quizTexts(quiz.quiz)) expect(text).not.toMatch(/\blogs?\b|on call/i)
  })
})

describe('module 4, boxes and arrows that explain themselves', () => {
  it('ends with the model parts.ts says modules 0 to 4 build: nothing of it left to add', () => {
    const ws = after(4)
    expect(nesting(ws)).toEqual([])
    expect(systemContext(ws)).toEqual([])
    expect(ws.model.objects.filter((o) => sameName(o.name, SKETCH.map((box) => box.name)))).toEqual([])
  })

  it('keeps the line of the locks asking the Ride API for commands: the fault module 5 mends', () => {
    const ws = after(4)
    expect(ws.model.connections.some((c) => c.from === boxId(ws, 'smartLock') && c.to === boxId(ws, 'rideApi'))).toBe(true)
    expect(ws.model.connections.some((c) => [c.from, c.to].includes(boxId(ws, 'smartLock')!) && [c.from, c.to].includes(boxId(ws, 'rideStore')!))).toBe(false)
  })

  it('leaves no line between the containers that says its protocol yet: module 5 asks for them', () => {
    const ws = after(4)
    const parts = new Set(partsOf(ws, 'ridePlatform').map((o) => o.id))
    expect(ws.model.connections.filter((c) => parts.has(c.from) && parts.has(c.to) && (c.technology ?? '') !== '')).toEqual([])
  })

  it('gives every container of Ride Platform its technology and a line about its job', () => {
    const containers = partsOf(after(4), 'ridePlatform')
    expect(containers).not.toEqual([])
    for (const container of containers) {
      expect(container.technology?.trim(), container.name).toBeTruthy()
      expect(container.description?.trim(), container.name).toBeTruthy()
    }
  })

  it('says what every entry of the key of the System Context means', () => {
    const ws = after(4)
    const key = tutorialKey(ws, { view: contextOf(ws)!.id })
    expect(key.length).toBeGreaterThan(0)
    for (const entry of key) expect(ws.key?.meanings[entry.id]?.trim(), entry.words).toBeTruthy()
  })

  it('finds an arrow that points the wrong way, and a label that is no sentence', () => {
    const ws = after(4)
    const directions = stateTest(checkOf('arrows-flip', 'directions'))
    const sentences = stateTest(checkOf('arrows-flip', 'sentences'))
    expect(directions(ws)).toBeUndefined()
    expect(sentences(ws)).toBeUndefined()
    const reads = lineId(ws, 'plannerReads')!
    const turned: WorkspaceEvent[] = [
      { type: 'connectionsRemoved', connections: [reads] },
      { type: 'connected', view: ROOT_VIEW_ID, from: boxId(ws, 'ridePlatform')!, to: boxId(ws, 'journeyPlanner')!, label: 'Reads where bikes are free from' },
    ]
    expect(directions(turned.reduce(applyEvent, ws))).toMatch(/Journey Planner/)
    expect(sentences(applyEvent(ws, { type: 'connectionLabelled', connection: reads, label: 'Bike availability' }))).toMatch(/Bike availability/)
  })

  it("finds any line of the System Context turned round, though it keeps its old label", () => {
    const ws = after(4)
    const directions = stateTest(checkOf('arrows-flip', 'directions'))
    const turned: WorkspaceEvent[] = [
      { type: 'connectionsRemoved', connections: [lineId(ws, 'riderRents')!] },
      { type: 'connected', view: ROOT_VIEW_ID, from: boxId(ws, 'ridePlatform')!, to: boxId(ws, 'rider')!, label: 'Finds, unlocks and pays for bikes with' },
    ]
    expect(directions(turned.reduce(applyEvent, ws))).toMatch(/Rider.*wrong way/)
  })

  it('says how a label ends without listing with, to and from as the words', () => {
    const sentences = stateTest(checkOf('arrows-flip', 'sentences'))
    const ws = after(4)
    const said = sentences(applyEvent(ws, { type: 'connectionLabelled', connection: lineId(ws, 'plannerReads')!, label: 'Reads where bikes are free' }))
    expect(said).toMatch(/Reads where bikes are free/)
    expect(said).not.toMatch(/with, to, from/)
  })

  it('asks for the meanings of the key only with the System Context open', () => {
    const ws = after(4)
    const view = contextOf(ws)!.id
    const check = checkOf('arrows-key', 'key-meanings')
    expect(stateTest(check, { view }, tutorialKey(ws, { view }))(ws)).toBeUndefined()
    expect(stateTest(check, { view: inside(boxId(ws, 'ridePlatform')!) }, tutorialKey(ws, { view }))(ws)).toMatch(/System Context/)
  })
})

describe('modules 0 to 4 as the course plays them', () => {
  for (const walked of walkCourse(c4Tutorial).filter((one) => (MINE as readonly number[]).includes(one.module))) {
    it(`module ${walked.module}, step "${walked.step.id}" begins drawn with no card on another`, () => {
      expect(layoutProblems(walked.before)).toEqual([])
    })
  }
  it('ends module 4 drawn with no card on another', () => {
    expect(layoutProblems(after(4))).toEqual([])
  })

  it('makes each seed of a fix step from scratch too, drawn with no card on another', () => {
    for (const step of MINE.flatMap(stepsOf)) {
      if (step.kind !== 'fix') continue
      const ws = played(START.reduce(applyEvent, emptyWorkspace()), step.seed)
      expect(layoutProblems(ws), step.id).toEqual([])
    }
  })
})
