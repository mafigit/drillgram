// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, composeDrift, emptyWorkspace, gradeQuiz, openView, readCompose, runChecks, walkCourse } from '@drillgram/model'
import type { CheckStatus, DoStep, FixStep, Tutorial, Workspace, WorkspaceEvent } from '@drillgram/model'
import { stepProblems } from '@drillgram/model/tutorial-integrity'
import { tutorialKey } from '../../export/viewKey'
import { SHOW_ME_ANCHORS } from '../anchors'
import { OWNER, boxId, inside } from '../c4/bikeShare'
import { DEVELOPMENT_COMPOSE } from '../c4/compose'
import { MODEL_BY_MODULE, modelBefore } from '../c4/parts'
import { c4Tutorial } from '../c4/course'
import { SCOOTER_CONTENT_FAULTS, SCOOTER_FAULTS, START } from '../c4/seeds'
import { layoutProblems } from './arranged'
import { lintCourse } from './textLint'

// The C4 course's modules 14 to 16 (Tutorial 10/11): working at scale, the review of Scooter
// Share and the learner's own system. The integrity test (c4Course.spec.ts) proves that each
// step's checks fail before it and pass after its solution; this says what the steps ask for.

const walked = walkCourse(c4Tutorial)
const stepOf = (id: string) => {
  const found = walked.find((one) => one.step.id === id)
  if (!found) throw new Error(`No step "${id}"`)
  return found
}
const doing = (id: string) => stepOf(id).step as DoStep | FixStep
/** The workspace once a step is done by its solution. */
const after = (id: string): Workspace => {
  const { before } = stepOf(id)
  return doing(id).solve(before).reduce(applyEvent, before)
}
/** The checks of a step on a workspace, with what was done since it began. */
const checksOf = (id: string, ws: Workspace, actions: readonly WorkspaceEvent[] = []): CheckStatus[] =>
  runChecks(doing(id).checks, { ws, nav: stepOf(id).nav, key: [], actions })
const named = (ws: Workspace, name: string, kind?: string) => ws.model.objects.find((o) => o.name === name && (kind === undefined || o.kind === kind))
const shape = (m: number) => c4Tutorial.modules[m]!.steps.map((step) => [step.id, step.kind === 'quiz' ? step.quiz.type : step.kind])

describe('module 14, working at scale', () => {
  it('answers the questions of newcomers in the order they come: the most used box, a view for one question, the why, the drift, a perspective, what a coach reads, a rename, which answer fits', () => {
    expect(shape(14)).toEqual([
      ['scale-hub', 'pick'],
      ['scale-feature-view', 'do'],
      ['scale-adr', 'do'],
      ['scale-compose', 'choose'],
      ['scale-perspective', 'do'],
      ['scale-coach', 'choose'],
      ['scale-rename', 'do'],
      ['scale-asks', 'sort'],
    ])
  })

  it('says what the coach does in Drillgram, reading the tags whatever is on screen, and no more', () => {
    const { step } = stepOf('scale-coach')
    if (step.kind !== 'quiz' || step.quiz.type !== 'choose') throw new Error('No choice')
    const said = [step.text, step.quiz.question, ...step.quiz.options.flatMap((o) => [o.text, o.why])].join(' ')
    expect(said).not.toMatch(/screenshot|picture|pixel/i)
    expect(step.quiz.options.find((o) => o.right)?.text).toMatch(/tags/)
  })

  it('takes the console renamed once, and not one drawn anew in its place', () => {
    // The whole model as the modules before build it, with the Ops Console on several views.
    const before = modelBefore(14)
    const staff = boxId(before, 'opsConsole')!
    const rename: WorkspaceEvent = { type: 'objectRenamed', object: staff, name: 'Staff Console' }
    const renamed = applyEvent(before, rename)
    expect(checksOf('scale-rename', renamed, [rename]).filter((check) => !check.pass)).toEqual([])
    // The same box on every view it stood on: inside Ride Platform, beside the Ride API's components, where it runs.
    for (const key of ['ridePlatform', 'rideApi', 'cdn'] as const) {
      const view = inside(boxId(renamed, key)!)
      expect(Object.hasOwn(openView(renamed, view).views.find((v) => v.id === view)!.positions, staff), key).toBe(true)
    }
    expect(renamed.model.objects.find((o) => o.id === staff)?.name).toBe('Staff Console')

    const platform = boxId(before, 'ridePlatform')!
    const drawn: WorkspaceEvent[] = [
      { type: 'objectAdded', view: inside(platform), kind: 'container', name: 'Staff Console', details: { technology: 'Vue', description: 'For staff.' } },
      { type: 'objectsRemoved', objects: [staff] },
    ]
    const redrawn = drawn.reduce(applyEvent, before)
    expect(checksOf('scale-rename', redrawn, drawn).find((check) => check.id === 'renamed-once')?.pass).toBe(false)
  })

  it('tags where riders’ personal data is kept: a fact of its own for the perspective, not the owners again', () => {
    const ws = after('scale-perspective')
    const group = ws.tags?.find((g) => g.name === 'Personal data')
    expect(group).toBeDefined()
    for (const key of ['rideStore', 'tripArchive'] as const) {
      const box = ws.model.objects.find((o) => o.id === boxId(ws, key))!
      expect(group!.tags.some((tag) => box.tags?.includes(tag.id)), box.name).toBe(true)
    }
    const before = stepOf('scale-perspective').before
    expect(ws.tags!.find((g) => g.name === OWNER)).toEqual(before.tags!.find((g) => g.name === OWNER))
  })

  it('gives the payments squad a view of their own: Unlock Service left off with its note, and nothing left hanging', () => {
    const ws = openViews(after('scale-feature-view'))
    const api = boxId(ws, 'rideApi')!
    const views = ws.views.filter((v) => v.scope === api && v.name !== undefined && !v.flow)
    expect(views.map((v) => v.name)).toEqual(['Paying'])
    const paying = views[0]!
    // Unlock Service, and lock-events, which only it reached on this view.
    const left = ['unlockService', 'lockEvents'] as const
    expect([...(paying.leftOff ?? [])].sort()).toEqual(left.map((key) => boxId(ws, key)!).sort())
    for (const key of ['rideHandlers', 'pricing', 'paymentAdapter', 'auditLog', 'notifier'] as const) expect(Object.hasOwn(paying.positions, boxId(ws, key)!), key).toBe(true)
    // The first view of the Ride API keeps every part.
    const first = ws.views.find((v) => v.id === inside(api))!
    for (const part of ws.model.objects.filter((o) => o.parent === api)) expect(Object.hasOwn(first.positions, part.id), part.name).toBe(true)
  })

  it('takes the cards left off one at a time, and names a neighbour that only the part left off reached', () => {
    const { before } = stepOf('scale-feature-view')
    const api = boxId(before, 'rideApi')!
    const added = applyEvent(before, { type: 'viewAdded', view: inside(api), name: 'Paying', copy: true })
    const paying = added.views.find((v) => v.name === 'Paying')!.id
    const leave = (ws: Workspace, key: 'unlockService' | 'lockEvents') => applyEvent(ws, { type: 'cardsLeftOff', view: paying, objects: [boxId(ws, key)!] })
    const unlockOff = openViews(leave(added, 'unlockService'))
    expect(checksOf('scale-feature-view', unlockOff).find((check) => !check.pass)?.why).toMatch(/^lock-events reaches only the frame/)
    const all = openViews(leave(unlockOff, 'lockEvents'))
    expect(checksOf('scale-feature-view', all).filter((check) => !check.pass)).toEqual([])
    // Deleted instead of left off: the model has lost it.
    const deleted = openViews(applyEvent(added, { type: 'objectsRemoved', objects: [boxId(added, 'unlockService')!] }))
    expect(checksOf('scale-feature-view', deleted).some((check) => !check.pass && /gone from the model/.test(check.why ?? ''))).toBe(true)
  })

  it('works out the most used container from the model: the Ride Store', () => {
    const { step, before } = stepOf('scale-hub')
    if (step.kind !== 'quiz' || step.quiz.type !== 'pick') throw new Error('No pick')
    expect(step.quiz.right(before)).toEqual([boxId(before, 'rideStore')])
    expect(gradeQuiz(step.quiz, { type: 'pick', picked: [boxId(before, 'rideApi')!] }, before).right).toBe(false)
  })

  it('answers a pick outside Ride Platform without sending the learner to a view that may be open already', () => {
    const { step, before } = stepOf('scale-hub')
    if (step.kind !== 'quiz' || step.quiz.type !== 'pick') throw new Error('No pick')
    const rider = named(before, 'Rider', 'person')!
    const said = step.quiz.why(before, rider.id)
    expect(said).toMatch(/^Rider /)
    expect(said).not.toMatch(/\bopen Ride Platform\b/i)
    expect(step.quiz.question).not.toMatch(/^Open Ride Platform\b/)
  })

  it('records why the locks get their commands pushed through the Lock Gateway, linked to it', () => {
    const ws = after('scale-adr')
    const gateway = boxId(ws, 'lockGateway')!
    const decision = ws.decisions?.find((d) => d.boxes?.includes(gateway))
    expect(decision?.title).toBe('Push open commands to the locks')
    expect(decision?.context).toMatch(/every two seconds/i)
    expect(decision?.decision).toBeTruthy()
    expect(`${decision?.context} ${decision?.consequences}`).not.toMatch(/password|straight into/i)
  })

  it('asks about the drift that Compare with Docker Compose shows for Ride Platform, as the model gives it', () => {
    const { step, before } = stepOf('scale-compose')
    // The file the step shows to paste reads as the course's Compose file does, and gives that drift.
    const pasted = /```yaml\n([\s\S]*?)\n```/.exec(step.text)?.[1] ?? ''
    expect(readCompose(pasted)).toEqual({ ...readCompose(DEVELOPMENT_COMPOSE), services: readCompose(DEVELOPMENT_COMPOSE).services.map((service) => ({ ...service, description: undefined, line: expect.any(Number) })) })
    const drift = composeDrift(before, boxId(before, 'ridePlatform')!, pasted)
    expect(drift).toEqual([
      expect.objectContaining({ kind: 'missing', service: 'ride-db' }),
      expect.objectContaining({ kind: 'missing', service: 'broker' }),
      expect.objectContaining({ kind: 'missing', service: 'lock-simulator' }),
    ])
    if (step.kind !== 'quiz' || step.quiz.type !== 'choose') throw new Error('No choice')
    expect(step.quiz.options.filter((o) => o.right).map((o) => o.id)).toEqual(['none'])
    // Every line of it fits the lesson's column.
    for (const line of pasted.split('\n')) expect(line.length, line).toBeLessThanOrEqual(44)
  })

  it('sorts asks to the answer that fits each, with a group for asks not worth an answer yet', () => {
    const { step } = stepOf('scale-asks')
    if (step.kind !== 'quiz' || step.quiz.type !== 'sort') throw new Error('No sort')
    const groups = step.quiz.groups.map((group) => group.id)
    expect(groups).toContain('not-yet')
    for (const group of groups) expect(step.quiz.cards.some((card) => card.group === group), group).toBe(true)
  })

  it('ends with what parts.ts says module 14 adds: played again, it adds nothing', () => {
    const end = stepOf('review-checklist').before
    for (const solve of MODEL_BY_MODULE[14]!) expect(solve(end)).toEqual([])
  })
})

describe('module 15, review like a reader', () => {
  it('reads the checklist, mends the boxes, the lines and the notation, then finds what no checklist sees', () => {
    expect(shape(15)).toEqual([
      ['review-checklist', 'read'],
      ['review-boxes', 'fix'],
      ['review-lines', 'do'],
      ['review-notation', 'do'],
      ['review-blind-spots', 'choose'],
      ['review-content', 'do'],
    ])
  })

  const steps = ['review-boxes', 'review-lines', 'review-notation', 'review-content']
  const faults = [...SCOOTER_FAULTS, ...SCOOTER_CONTENT_FAULTS]

  it('has a check for every fault of Scooter Share, the two no checklist sees too', () => {
    const ids = steps.flatMap((id) => doing(id).checks.map((check) => check.id))
    expect([...ids].sort()).toEqual(faults.map((fault) => fault.id).sort())
  })

  /** The mended Scooter Share, and for each fault what puts it back. */
  function mendedScooter() {
    const mended = after('review-content')
    const platform = named(mended, 'Scooter Platform')!
    const part = (name: string) => mended.model.objects.find((o) => o.parent === platform.id && o.name === name)!
    const line = (from: string, to: string) => mended.model.connections.find((c) => c.from === from && c.to === to)!
    const user = named(mended, 'User', 'person')!
    const app = part('Scooter App')
    const backend = part('Rental API')
    const store = part('Rental Store')
    const fleet = part('Fleet Service')
    const moves = part('Scooter Moves')
    const view = inside(platform.id)
    const BREAKS: Record<string, WorkspaceEvent[]> = {
      'user-undescribed': [{ type: 'objectEdited', object: user.id, name: user.name, details: { description: '' } }],
      'card-gateway-not-external': [{ type: 'objectEdited', object: named(mended, 'Card Gateway')!.id, name: 'Card Gateway', details: { external: false } }],
      'platform-undescribed': [{ type: 'objectEdited', object: platform.id, name: platform.name, details: { description: '' } }],
      'backend-generic': [{ type: 'objectRenamed', object: backend.id, name: 'Backend' }],
      'backend-no-technology': [{ type: 'objectEdited', object: backend.id, name: backend.name, details: { technology: '' } }],
      'database-generic': [{ type: 'objectRenamed', object: store.id, name: 'Database' }],
      'queue-plain-box': [{ type: 'objectAdded', view, kind: 'box', name: 'Queue', at: { x: 1060, y: 940 } }],
      'app-line-unlabelled': [{ type: 'connectionLabelled', connection: line(user.id, app.id).id, label: '' }],
      'uses-label': [{ type: 'connectionLabelled', connection: line(app.id, backend.id).id, label: 'uses' }],
      'store-line-no-technology': [{ type: 'connectionLabelled', connection: line(backend.id, store.id).id, label: line(backend.id, store.id).label!, technology: '' }],
      'minor-versions': [{ type: 'objectEdited', object: fleet.id, name: fleet.name, details: { technology: 'Java 17.0.9, Spring Boot 3' } }],
      'red-line': [{ type: 'connectionColoured', connection: line(fleet.id, moves.id).id, colour: 'red' }],
      'uneven-size': [{ type: 'cardResized', view, object: fleet.id, size: { width: 300, height: 170 } }],
      'wrong-level': [{ type: 'objectAdded', view, kind: 'container', name: 'Ride Repository', details: { technology: 'Java class' }, at: { x: 1400, y: 940 } }],
      'wrong-scope': [{ type: 'objectAdded', view, kind: 'container', name: 'Weather Feed', details: { technology: 'HTTPS/JSON' }, at: { x: 1400, y: 1240 } }],
    }
    return { mended, BREAKS }
  }

  it('passes only once every fault is gone: each fault put back fails its check', () => {
    const { mended, BREAKS } = mendedScooter()
    const all = steps.flatMap((id) => checksOf(id, mended).map((status) => ({ step: id, ...status })))
    expect(all.filter((status) => !status.pass)).toEqual([])
    for (const fault of faults) {
      const put = BREAKS[fault.id]!.reduce(applyEvent, mended)
      expect(put, `putting back ${fault.id} changes the diagram`).not.toBe(mended)
      const broken = openViews(put)
      const step = steps.find((id) => doing(id).checks.some((check) => check.id === fault.id))!
      expect(checksOf(step, broken).find((check) => check.id === fault.id)?.pass, fault.what).toBe(false)
    }
  })

  it('finds Scooter Platform from wherever the step begins: the breadcrumb leads up to the Overview, Search finds it anywhere', () => {
    const text = stepOf('review-boxes').step.text
    expect(text).toMatch(/breadcrumb/)
    expect(text).toMatch(/Search/)
    expect(text).not.toMatch(/if it is off the screen/)
  })

  it("shows on Scooter's view a key whose meanings name no system of Bike Share's: they hold on every view of the workspace", () => {
    const { mended } = mendedScooter()
    const view = inside(named(mended, 'Scooter Platform')!.id)
    const key = tutorialKey(openViews(mended), { view })
    expect(key.map((entry) => entry.id)).toEqual(expect.arrayContaining(['kind:person', 'kind:container', 'external']))
    const naming = key.map((entry) => [entry.words, mended.key?.meanings?.[entry.id] ?? '']).filter(([, meaning]) => /Ride Platform|Bike Share/.test(meaning!))
    expect(naming).toEqual([])
  })

  it("takes Scooter's red line as explained only when it is drawn plain: the key's meanings are the workspace's, which Bike Share wrote", () => {
    const { mended, BREAKS } = mendedScooter()
    const meant: WorkspaceEvent = { type: 'keyMeaningSet', entry: 'line-colour:red', label: 'Relationship, red', meaning: 'Bike Share: what a lock sends over the mobile network' }
    const red = [...BREAKS['red-line']!, meant].reduce(applyEvent, mended)
    expect(checksOf('review-notation', openViews(red)).find((check) => check.id === 'red-line')?.pass).toBe(false)
  })
})

describe('module 16, your turn', () => {
  it('is done in a new workspace of its own, which begins as an empty Overview in C4', () => {
    const own = c4Tutorial.modules[16]!
    expect(own.fresh?.name).toBe('The C4 model: your system')
    const start = own.fresh!.start.reduce(applyEvent, emptyWorkspace())
    expect(start.model.objects).toEqual([])
    expect(start.views.find((v) => v.id === ROOT_VIEW_ID)?.notation).toBe('c4')
    expect(shape(16)).toEqual([
      ['own-start', 'read'],
      ['own-focus', 'do'],
      ['own-people', 'do'],
      ['own-outside', 'do'],
      ['own-containers', 'do'],
      ['own-end', 'read'],
    ])
  })

  it('leaves the links to c4model.com to the About card at its end', () => {
    expect(stepOf('own-end').step.text).not.toMatch(/c4model\.com/)
  })

  it('looks at the structure only: any system drawn in that shape passes, whatever it is about', () => {
    const c4: WorkspaceEvent = { type: 'viewNotationSet', view: ROOT_VIEW_ID, notation: 'c4' }
    const L = ROOT_VIEW_ID
    const events: WorkspaceEvent[] = [
      c4,
      { type: 'objectAdded', view: L, kind: 'softwareSystem', name: 'Allotment Planner', details: { description: 'Shares out garden plots and watering turns.' }, at: { x: 380, y: 340 } },
      { type: 'objectAdded', view: L, kind: 'person', name: 'Gardener', details: { description: 'Rents a plot for the season.' }, at: { x: 380, y: 40 } },
      { type: 'objectAdded', view: L, kind: 'softwareSystem', name: 'Weather Office', details: { description: 'Says when it will rain.', external: true }, at: { x: 720, y: 340 } },
      { type: 'connected', view: L, from: 'Gardener', to: 'AllotmentPlanner', label: 'Books watering turns in' },
      { type: 'connected', view: L, from: 'AllotmentPlanner', to: 'WeatherOffice', label: 'Asks for the rain forecast at' },
      { type: 'objectAdded', view: 'inside-AllotmentPlanner', kind: 'container', name: 'Plot Board', details: { technology: 'Svelte', description: 'Shows free plots and turns.' } },
      { type: 'objectAdded', view: 'inside-AllotmentPlanner', kind: 'container', name: 'Turns Store', details: { technology: 'SQLite', description: 'Plots, gardeners and turns.' } },
      { type: 'connected', view: 'inside-AllotmentPlanner', from: 'Gardener', to: 'PlotBoard', label: 'Books turns with', technology: 'HTTPS' },
      { type: 'connected', view: 'inside-AllotmentPlanner', from: 'PlotBoard', to: 'TurnsStore', label: 'Keeps turns in', technology: 'SQL' },
      { type: 'connected', view: 'inside-AllotmentPlanner', from: 'PlotBoard', to: 'WeatherOffice', label: 'Asks for the rain forecast at', technology: 'HTTPS' },
    ]
    const ws = events.reduce(applyEvent, emptyWorkspace())
    expect(ws.model.objects).toHaveLength(5)
    expect(ws.model.connections).toHaveLength(5)
    for (const id of ['own-focus', 'own-people', 'own-outside', 'own-containers']) expect(checksOf(id, ws).filter((check) => !check.pass), id).toEqual([])

    // Each line of the context goes on to a container: one that still ends at the frame is drawn red there, and named.
    const stops = events.slice(0, -1).reduce(applyEvent, emptyWorkspace())
    const goOn = checksOf('own-containers', stops).find((check) => check.id === 'containers-lines')
    expect(goOn?.pass).toBe(false)
    expect(goOn?.why).toMatch(/Weather Office/)
  })
})

describe('the text of modules 14 to 16', () => {
  it('keeps to the text rules, and each module says what to remember in 3 to 5 lines', () => {
    const mine = { ...c4Tutorial, modules: c4Tutorial.modules.slice(14) }
    expect(lintCourse('c4', mine, { anchors: new Set(SHOW_ME_ANCHORS) })).toEqual([])
    for (const module of mine.modules) {
      const lines = (module.remember ?? '').split('\n').filter((line) => line.trim() !== '')
      expect(lines.length, module.id).toBeGreaterThanOrEqual(3)
      expect(lines.length, module.id).toBeLessThanOrEqual(5)
    }
  })
})

/** Every view as it is opened, brought up to date. */
function openViews(ws: Workspace): Workspace {
  return ws.views.reduce((made, view) => openView(made, view.id), ws)
}

describe('modules 14 to 16 after the model of modules 0 to 13', () => {
  // As the modules before them are meant to leave Bike Share (parts.ts), whatever they hold today.
  const start = [...START, ...[...Array(14).keys()].flatMap((m) => MODEL_BY_MODULE[m] ?? []).reduce<{ ws: Workspace; events: WorkspaceEvent[] }>(
    ({ ws, events }, solve) => {
      const made = solve(ws)
      return { ws: made.reduce(applyEvent, ws), events: [...events, ...made] }
    },
    { ws: START.reduce(applyEvent, emptyWorkspace()), events: [] },
  ).events]
  const course: Tutorial = { ...c4Tutorial, start, modules: c4Tutorial.modules.slice(14), checkpoints: [] }
  for (const walked of walkCourse(course)) {
    it(`module ${14 + walked.module}, step "${walked.step.id}" holds together, and begins drawn with no card on another`, () => {
      expect(stepProblems(walked)).toEqual([])
      expect(layoutProblems(walked.before)).toEqual([])
    })
  }
})

describe('modules 14 to 16 as the course plays them', () => {
  for (const one of walked.filter((step) => step.module >= 14)) {
    it(`module ${one.module}, step "${one.step.id}" begins drawn with no card on another`, () => {
      expect(layoutProblems(one.before)).toEqual([])
    })
  }
  it('ends the review and the learner’s own system drawn with no card on another', () => {
    expect(layoutProblems(after('review-content'))).toEqual([])
    expect(layoutProblems(after('own-containers'))).toEqual([])
  })
})
