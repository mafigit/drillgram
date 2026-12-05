// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, composeDiagram, composeDrift, isGenericName, isVagueLabel, openView } from '@drillgram/model'
import type { Solution, Workspace } from '@drillgram/model'
import { BOXES, DEVELOPMENT, LIVE, LINES, OWNER, UNLOCK_FLOW, boxId, flowOf, inside, namedView } from '../c4/bikeShare'
import type { BoxKey } from '../c4/bikeShare'
import { COMPOSE_SERVICES, DEVELOPMENT_COMPOSE } from '../c4/compose'
import { MODEL_BY_MODULE, modelBefore } from '../c4/parts'
import { FLEET_FEATURES, POLLING_LINE, SCOOTER_CONTENT_FAULTS, SCOOTER_FAULTS, SKETCH, SKETCH_LINES, TELEMETRY_SEED, fleetFeaturesSeed, messageBusSeed, pollingSeed, scooterSeed, sketchSeed } from '../c4/seeds'
import { layoutProblems, openedViews } from './arranged'

// The example of the C4 course and its seeds (Tutorial 6/11): Bike Share's whole model as the
// modules build it, and the faults the fix steps start from. Every view of each is one the editor
// takes, and no card stands on another.

const played = (ws: Workspace, solve: Solution) => solve(ws).reduce(applyEvent, ws)
const object = (ws: Workspace, key: BoxKey) => ws.model.objects.find((o) => o.id === boxId(ws, key))
const named = (ws: Workspace, name: string, parent?: string) => ws.model.objects.find((o) => o.name === name && o.parent === parent)
const full = modelBefore(17)

describe("Bike Share's model, as the modules build it", () => {
  it('has every box and line of the example, each once and where it belongs', () => {
    for (const box of Object.values(BOXES) as { in?: string }[]) if (box.in !== undefined) expect(Object.keys(BOXES)).toContain(box.in)
    for (const key of Object.keys(BOXES) as BoxKey[]) expect(boxId(full, key), key).toBeDefined()
    for (const [key, line] of Object.entries(LINES)) {
      const [from, to] = [boxId(full, line.from), boxId(full, line.to)]
      expect(full.model.connections.filter((c) => c.from === from && c.to === to), key).toHaveLength(1)
    }
    const names = full.model.objects.map((o) => `${o.kind} ${o.name}`)
    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([])
  })

  it('puts every card of the example where the example says, on the view it is made on', () => {
    const ws = openedViews(full)
    const misplaced = (Object.keys(BOXES) as BoxKey[]).flatMap((key) => {
      const box: { in?: string; on?: string; at: { x: number; y: number } } = BOXES[key]
      const id = boxId(ws, key)!
      const home = box.in !== undefined ? inside(boxId(ws, box.in as BoxKey)!) : box.on !== undefined ? namedView(ws, box.on)!.id : ROOT_VIEW_ID
      const at = ws.views.find((v) => v.id === home)?.positions[id]
      return at?.x === box.at.x && at.y === box.at.y ? [] : [`${key} at ${JSON.stringify(at)}, not ${JSON.stringify(box.at)}`]
    })
    expect(misplaced).toEqual([])
  })

  it('draws every view of it with no card on another', () => {
    expect(layoutProblems(full)).toEqual([])
  })

  it('draws every module on the way with no card on another', () => {
    for (const module of Object.keys(MODEL_BY_MODULE).map(Number)) expect(layoutProblems(modelBefore(module + 1)), `after module ${module}`).toEqual([])
  })

  it('makes each box with its words: a description for all, a technology for containers, components, code and nodes', () => {
    for (const o of full.model.objects) {
      expect(o.description, o.name).toBeTruthy()
      if (['container', 'component', 'code', 'deploymentNode', 'infrastructureNode'].includes(o.kind)) expect(o.technology, o.name).toBeTruthy()
    }
    for (const c of full.model.connections) expect(isVagueLabel(c.label ?? '') || (c.label ?? '') === '', c.label).toBe(false)
  })

  it('has the System Context view of Ride Platform, a flow with a reply, and the tariffs as a UML class diagram', () => {
    const platform = boxId(full, 'ridePlatform')!
    expect(full.views.some((v) => v.context === platform)).toBe(true)
    const flow = flowOf(full, platform, UNLOCK_FLOW.name)?.flow
    expect(flow?.steps.map((s) => s.text)).toEqual(UNLOCK_FLOW.steps.map((s) => s.text))
    expect(flow?.steps.filter((s) => s.reverse)).toHaveLength(2)
    expect(full.views.find((v) => v.id === inside(boxId(full, 'pricing')!))?.notation).toBe('umlClass')
  })

  it('runs in Development and in Live, nodes three deep, a pod 2 to 6 times, the locks only on bikes', () => {
    expect(namedView(full, DEVELOPMENT)).toBeDefined()
    expect(namedView(full, LIVE)).toBeDefined()
    const depth = (key: BoxKey) => {
      let n = 0
      for (let at = object(full, key)?.parent; at !== undefined; at = full.model.objects.find((o) => o.id === at)?.parent) n++
      return n
    }
    expect(depth('rideApiPod')).toBe(2)
    expect(object(full, 'rideApiPod')?.instances).toBe('2..6')
    const deployedIn = (id: string) => full.views.filter((v) => v.deployed?.includes(id)).map((v) => full.model.objects.find((o) => o.id === v.scope)?.name)
    expect(deployedIn(boxId(full, 'smartLock')!)).toEqual(['Bike'])
    expect(deployedIn(boxId(full, 'rideApi')!)).toEqual(['Docker', 'Ride API Pod'])
    for (const key of ['dns', 'loadBalancer', 'lockSimulator'] as const) expect(object(full, key)?.kind).toBe('infrastructureNode')
    expect(full.decisions?.map((d) => d.title)).toEqual(['Use a lock simulator in development', 'Push open commands to the locks'])
  })

  it('leaves payments out of Development, draws the Bike as a device, and runs development on no laptop', () => {
    const deployedIn = (id: string) => full.views.filter((v) => v.deployed?.includes(id)).map((v) => full.model.objects.find((o) => o.id === v.scope)?.name)
    expect(deployedIn(boxId(full, 'paymentProvider')!)).toEqual(['Payment Network'])
    expect(object(full, 'bike')?.shape).toBe('device')
    const development = namedView(full, DEVELOPMENT)!
    const machines = full.model.objects.filter((o) => o.parent === undefined && Object.hasOwn(development.positions, o.id))
    expect(machines.map((o) => o.name)).toEqual(['Dev Workstation', 'Test Phone', 'Workshop Tablet'])
    for (const o of full.model.objects) expect(`${o.name} ${o.technology ?? ''}`, o.name).not.toMatch(/laptop|sandbox|emulator/i)
    // No line is drawn in a style of its own: the charge goes over no private link.
    expect(full.model.connections.filter((c) => c.line !== undefined).map((c) => c.label)).toEqual([])
  })

  it('stands in organisation frames on the Overview, with no line between two people', () => {
    const overview = openView(full, ROOT_VIEW_ID).views.find((v) => v.id === ROOT_VIEW_ID)!
    expect(overview.groups?.map((g) => g.name)).toEqual(['Bike Share', 'City', 'Vendors'])
    const framed = new Set(overview.groups?.flatMap((g) => g.members))
    const loose = full.model.objects.filter((o) => o.parent === undefined && Object.hasOwn(overview.positions, o.id) && !framed.has(o.id))
    expect(loose.map((o) => [o.name, o.external])).toEqual([['Rider', true]])
    const person = (id: string) => full.model.objects.find((o) => o.id === id)?.kind === 'person'
    expect(full.model.connections.filter((c) => person(c.from) && person(c.to)).map((c) => c.label)).toEqual([])
  })

  it("tags every container with the team that owns it, and draws the Smart Lock as a device", () => {
    const owner = full.tags?.find((g) => g.name === OWNER)
    const tagOf = (id: string) => owner?.tags.find((t) => full.model.objects.find((o) => o.id === id)?.tags?.includes(t.id))?.name
    for (const o of full.model.objects.filter((o) => o.kind === 'container')) expect(tagOf(o.id), o.name).toBeDefined()
    expect(object(full, 'smartLock')?.shape).toBe('device')
  })
})

/** Each seed, the module whose fix step it starts, and what a learner may have built by then. */
const SEEDS = [
  { module: 1, seed: sketchSeed },
  { module: 5, seed: pollingSeed },
  { module: 6, seed: fleetFeaturesSeed },
  { module: 12, seed: messageBusSeed },
  { module: 15, seed: scooterSeed },
] as const

describe('the seeds of the fix steps', () => {
  for (const { module, seed } of SEEDS) {
    describe(`of module ${module}`, () => {
      it('put their faults on the model of the course so far, with no card on another', () => {
        const before = modelBefore(module)
        const events = seed(before)
        expect(events.length).toBeGreaterThan(0)
        const after = events.reduce(applyEvent, before)
        expect(layoutProblems(after)).toEqual([])
        expect(seed(after), 'a second time').toEqual([])
      })

      it('make what they need from the start of the course, for a learner who built none of it', () => {
        const start = modelBefore(1)
        const after = played(start, seed)
        expect(layoutProblems(after)).toEqual([])
      })
    })
  }

  it('of module 1: the first sketch, plain boxes and lines that say nothing', () => {
    const ws = played(modelBefore(1), sketchSeed)
    const plain = ws.model.objects.filter((o) => o.kind === 'box')
    expect(plain.map((o) => o.name)).toEqual(SKETCH.map((box) => box.name))
    expect(ws.model.connections).toHaveLength(SKETCH_LINES.length)
    for (const c of ws.model.connections) expect(c.label === undefined || isVagueLabel(c.label), c.label).toBe(true)
    expect(plain.filter((o) => isGenericName(o.name)).length).toBeGreaterThanOrEqual(3)
    // The locks ask the Backend for their commands; no line of the sketch runs from a lock into the DB.
    const sketched: readonly { from: string; to: string }[] = SKETCH_LINES
    expect(sketched.some((line) => line.from === 'Locks' && line.to === 'Backend')).toBe(true)
    expect(sketched.some((line) => line.from === 'Locks' && line.to === 'DB')).toBe(false)
    // Every box of the sketch is a box of the example: what it becomes once it is mended.
    for (const box of SKETCH) for (const key of box.becomes) expect(BOXES[key]).toBeDefined()
  })

  it('of module 5: the Smart Lock asks the Ride API for its commands every two seconds, over HTTPS', () => {
    const ws = played(modelBefore(5), pollingSeed)
    const [lock, api] = [boxId(ws, 'smartLock'), boxId(ws, 'rideApi')]
    expect(ws.model.connections.find((c) => c.from === lock && c.to === api)).toMatchObject(POLLING_LINE)
    expect(POLLING_LINE.technology).toMatch(/https/i)
    expect(POLLING_LINE.technology).toMatch(/2 seconds/)
    expect(ws.model.connections.filter((c) => [c.from, c.to].includes(lock!) && [c.from, c.to].includes(boxId(ws, 'rideStore')!))).toEqual([])
  })

  it('of module 6: three features of one Go program drawn as three containers, and no store', () => {
    const ws = played(modelBefore(6), fleetFeaturesSeed)
    const fleet = boxId(ws, 'fleetManagement')
    const parts = ws.model.objects.filter((o) => o.parent === fleet)
    expect(parts.map((o) => [o.kind, o.name, o.technology])).toEqual(FLEET_FEATURES.map((box) => ['container', box.name, 'Go']))
    // A call between two of them never leaves the program: its technology says so.
    const ids = new Set(parts.map((o) => o.id))
    expect(ws.model.connections.some((c) => ids.has(c.from) && ids.has(c.to) && /function call/i.test(c.technology ?? ''))).toBe(true)
  })

  it('of module 12: Telemetry inside Ride Platform, and a hub box with every message', () => {
    const ws = played(modelBefore(12), messageBusSeed)
    const platform = boxId(ws, 'ridePlatform')
    for (const box of Object.values(TELEMETRY_SEED)) expect(named(ws, box.name, platform)?.kind, box.name).toBe('container')
    const view = openedViews(ws).views.find((v) => v.id === inside(platform!))!
    for (const box of Object.values(TELEMETRY_SEED)) expect(view.positions[named(ws, box.name, platform)!.id], box.name).toEqual(box.at)
    const bus = named(ws, TELEMETRY_SEED.bus.name, platform)!.id
    expect(ws.model.connections.filter((c) => c.from === bus || c.to === bus).length).toBeGreaterThanOrEqual(3)
  })

  it('of module 15: Scooter Share, with every fault it lists', () => {
    const ws = openedViews(played(modelBefore(15), scooterSeed))
    const box = (name: string) => ws.model.objects.find((o) => o.name === name)
    const line = (from: string, to: string) => ws.model.connections.find((c) => c.from === box(from)?.id && c.to === box(to)?.id)
    const platform = box('Scooter Platform')!
    const view = ws.views.find((v) => v.id === inside(platform.id))!
    const found: Record<string, boolean> = {
      'user-undescribed': box('User')?.kind === 'person' && box('User')?.description === undefined,
      'card-gateway-not-external': box('Card Gateway')?.external !== true,
      'platform-undescribed': platform.description === undefined,
      'backend-generic': isGenericName(box('Backend')!.name),
      'backend-no-technology': box('Backend')?.technology === undefined,
      'database-generic': isGenericName(box('Database')!.name),
      'queue-plain-box': box('Queue')?.kind === 'box',
      'app-line-unlabelled': line('User', 'Scooter App')?.label === undefined,
      'uses-label': isVagueLabel(line('Scooter App', 'Backend')?.label ?? ''),
      'store-line-no-technology': line('Backend', 'Database')?.technology === undefined,
      'minor-versions': /\d+\.\d+\.\d+/.test(box('Fleet Service')?.technology ?? ''),
      'red-line': line('Fleet Service', 'Queue')?.colour === 'red' && ws.key === undefined,
      'uneven-size': view.sizes?.[box('Fleet Service')!.id] !== undefined,
      'wrong-level': box('Ride Repository')?.kind === 'container' && /class/i.test(box('Ride Repository')?.technology ?? ''),
      'wrong-scope': box('Weather Feed')?.parent === platform.id,
    }
    for (const fault of [...SCOOTER_FAULTS, ...SCOOTER_CONTENT_FAULTS]) expect(found[fault.id], fault.what).toBe(true)
    expect(Object.keys(found)).toEqual([...SCOOTER_FAULTS, ...SCOOTER_CONTENT_FAULTS].map((fault) => fault.id))
    expect(SCOOTER_FAULTS.length).toBeGreaterThanOrEqual(12)
  })
})

describe("module 12's team split", () => {
  /** The fix of module 12 as a learner can make it today: the IoT team's containers in a frame, then moved into a software system of their own. */
  function splitOff(ws: Workspace): Workspace {
    const platform = boxId(ws, 'ridePlatform')!
    const view = inside(platform)
    const api = named(ws, TELEMETRY_SEED.api.name, platform)!.id
    const store = named(ws, TELEMETRY_SEED.store.name, platform)!.id
    let made = applyEvent(ws, { type: 'cardsGrouped', view, objects: [api, store], name: 'Telemetry', what: 'IoT team' })
    if (boxId(made, 'bikeTelemetry') === undefined) {
      made = applyEvent(made, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: BOXES.bikeTelemetry.name, details: { description: BOXES.bikeTelemetry.description }, at: BOXES.bikeTelemetry.at })
    }
    const into = boxId(made, 'bikeTelemetry')!
    for (const id of [api, store]) made = applyEvent(made, { type: 'objectMovedInto', object: id, into })
    return made
  }

  for (const module of [11, 12]) {
    it(`moves Telemetry out of Ride Platform with its lines, ${module === 12 ? 'into the Bike Telemetry of the landscape' : 'into a software system made for it'}`, () => {
      const seeded = played(modelBefore(module), messageBusSeed)
      const lines = seeded.model.connections.filter((c) => [c.from, c.to].some((end) => ([TELEMETRY_SEED.api.name, TELEMETRY_SEED.store.name] as string[]).includes(seeded.model.objects.find((o) => o.id === end)!.name)))
      const ws = splitOff(seeded)
      const telemetry = boxId(ws, 'bikeTelemetry')
      expect(boxId(ws, 'telemetryApi')).toBe(named(seeded, TELEMETRY_SEED.api.name, boxId(seeded, 'ridePlatform'))!.id)
      expect(object(ws, 'telemetryStore')?.parent).toBe(telemetry)
      expect(ws.model.connections.filter((c) => lines.some((l) => l.id === c.id))).toEqual(lines)
      const frame = openView(ws, inside(boxId(ws, 'ridePlatform')!)).views.find((v) => v.id === inside(boxId(ws, 'ridePlatform')!))!.groups
      expect(frame ?? []).toEqual([])
      expect(layoutProblems(ws)).toEqual([])
    })
  }
})

describe("the development setup's compose file", () => {
  it('is the Docker node of the Development environment, service by service', () => {
    const diagram = composeDiagram(DEVELOPMENT_COMPOSE)
    expect(diagram.elements.map((e) => e.name)).toEqual(Object.keys(COMPOSE_SERVICES))
    const docker = boxId(full, 'docker')!
    const dockerView = full.views.find((v) => v.id === inside(docker))!
    for (const [service, key] of Object.entries(COMPOSE_SERVICES)) {
      const id = boxId(full, key)!
      expect(object(full, key)?.parent === docker || dockerView.deployed?.includes(id), service).toBe(true)
    }
    expect(diagram.elements.find((e) => e.name === 'ride-db')).toMatchObject({ technology: 'postgres:16', shape: 'cylinder' })
    expect(object(full, 'devPostgres')?.technology).toBe('postgres:16')
    expect(object(full, 'devBroker')?.technology).toBe('eclipse-mosquitto:2')
  })

  it('finds the Ride API and the Lock Gateway in Ride Platform, and lists what runs in development only as missing', () => {
    // ride-api is the Ride API and lock-gateway the Lock Gateway, written as a file writes names.
    // The database server, the broker and the simulator are no containers of Ride Platform: the
    // model has the schema and the topic they hold, and the simulator only in Development.
    const drift = composeDrift(full, boxId(full, 'ridePlatform')!, DEVELOPMENT_COMPOSE)
    expect(drift.map((entry) => entry.kind === 'missing' && entry.service)).toEqual(['ride-db', 'broker', 'lock-simulator'])
  })
})

describe("the course's start", () => {
  it('puts the Rider where the Rider stands in the whole model', () => {
    const place = (ws: Workspace) => ws.views.find((v) => v.id === ROOT_VIEW_ID)?.positions[boxId(ws, 'rider')!]
    expect(place(modelBefore(1))).toEqual(place(full))
  })
})
