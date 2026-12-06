import { ROOT_VIEW_ID, findObjects, openView, solution } from '@drillgram/model'
import type { ElementKind, LineColour, ObjectDetails, Plan, Point, Size, Solution, WorkspaceEvent } from '@drillgram/model'
import { BOXES, clearOfFrames, ensureBox, inside, shownOn } from './bikeShare'
import type { BoxKey } from './bikeShare'

// The hand-made starting points of the C4 course (Tutorial 6/11): module 0's start, and the faults
// the fix steps of modules 1, 5, 6, 12 and 15 begin with. Each seed is a solution (changes worked
// out from the workspace as it is, plain `WorkspaceEvent`s): it makes what it needs of Bike Share
// when the learner has not, and puts its faults beside it. A module's fix step takes its seed from
// here as its `seed`. Every label and name is ours.

const at = (c: number, r: number): Point => ({ x: 40 + 340 * c, y: 40 + 300 * r })

/** A seed: its faults, then the cards its new parts grew a frame over moved clear. */
const seedOf = (build: (plan: Plan) => void): Solution => solution((plan) => {
  build(plan)
  clearOfFrames(plan)
})

/**
 * Module 0's start: the Overview in C4's notation, with one person on it who says nothing about
 * themselves yet, so the hints have something to point at.
 */
export const START: readonly WorkspaceEvent[] = [
  { type: 'viewNotationSet', view: ROOT_VIEW_ID, notation: 'c4' },
  { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: BOXES.rider.name, at: BOXES.rider.at },
]

/** A box a seed puts on a view, when there is none of its kind and name standing where it goes. */
function seedBox(plan: Plan, view: string, kind: ElementKind, name: string, place: Point, details: ObjectDetails = {}, parent?: string): string | undefined {
  const found = findObjects(plan.state, { kind, name }).find((o) => o.parent === parent)
  if (found) {
    if (!shownOn(plan.state, view, found.id)) plan.do({ type: 'objectPlaced', view, object: found.id, at: place })
    return found.id
  }
  const before = new Set(plan.state.model.objects.map((o) => o.id))
  const after = plan.do({ type: 'objectAdded', view, kind, name, details, at: place })
  const made = after.model.objects.find((o) => !before.has(o.id))?.id
  // Put where it is wanted when the model put it elsewhere, as it does when that place was taken.
  const put = made === undefined ? undefined : openView(plan.state, view).views.find((v) => v.id === view)?.positions[made]
  if (made !== undefined && put && (put.x !== place.x || put.y !== place.y)) plan.do({ type: 'objectsMoved', view, moves: [{ object: made, to: place }] })
  return made
}

/** A line a seed draws, when there is none between its ends that way round; its id. */
function seedLine(plan: Plan, view: string, from: string | undefined, to: string | undefined, label = '', technology?: string): string | undefined {
  if (from === undefined || to === undefined) return undefined
  const there = plan.state.model.connections.find((c) => c.from === from && c.to === to)
  if (there) return there.id
  for (const end of [from, to]) if (!shownOn(plan.state, view, end)) plan.do({ type: 'objectPlaced', view, object: end })
  plan.do({ type: 'connected', view, from, to, ...(label !== '' && { label }), ...(technology !== undefined && { technology }) })
  return plan.state.model.connections.find((c) => c.from === from && c.to === to)?.id
}

// Module 1: Bike Share as somebody drew it on a whiteboard. Plain boxes with names that say what
// they are made of, and lines that say nothing or next to nothing.

/** The boxes of the first sketch, where they stand on the Overview, and what each one really is. */
export const SKETCH = [
  { name: 'Staff', at: at(3, 0), becomes: ['fleetTechnician', 'supportAgent'] },
  { name: 'App', at: at(1, 1), becomes: ['riderApp'] },
  { name: 'Backend', at: at(2, 1), becomes: ['rideApi'] },
  { name: 'Admin', at: at(3, 1), becomes: ['opsConsole'] },
  { name: 'Locks', at: at(0, 2), becomes: ['smartLock'] },
  { name: 'DB', at: at(1, 2), becomes: ['rideStore'] },
  { name: 'Payments', at: at(3, 2), becomes: ['paymentProvider'] },
  { name: 'Texts', at: at(4, 2), becomes: ['pushSms'] },
] as const satisfies readonly { name: string; at: Point; becomes: readonly BoxKey[] }[]

/** The lines of the first sketch, by the names of their ends: `''` none at all. */
export const SKETCH_LINES = [
  { from: 'Rider', to: 'App', label: '' },
  { from: 'Staff', to: 'Admin', label: '' },
  { from: 'App', to: 'Backend', label: 'uses' },
  { from: 'Admin', to: 'Backend', label: 'uses' },
  { from: 'Backend', to: 'DB', label: 'data' },
  { from: 'Locks', to: 'Backend', label: 'talks to' },
  { from: 'Backend', to: 'Payments', label: 'API' },
  { from: 'Backend', to: 'Texts', label: '' },
] as const

/** Module 1's fault: the first sketch, beside the Rider on the Overview. */
export const sketchSeed = seedOf((plan) => {
  const rider = findObjects(plan.state, { kind: 'person', name: BOXES.rider.name })[0]?.id ?? seedBox(plan, ROOT_VIEW_ID, 'person', BOXES.rider.name, BOXES.rider.at)
  const ids = new Map<string, string | undefined>([['Rider', rider]])
  for (const box of SKETCH) ids.set(box.name, seedBox(plan, ROOT_VIEW_ID, 'box', box.name, box.at))
  for (const line of SKETCH_LINES) seedLine(plan, ROOT_VIEW_ID, ids.get(line.from), ids.get(line.to), line.label)
})

// Module 5: every lock asks the Ride API, again and again, whether it should open. The System
// Context hides that inside Ride Platform; on the container view it is one line, and its
// technology gives the number away: HTTPS every two seconds, from each of 1500 bikes.

/** What the line from the Smart Lock to the Ride API says in module 5's fault. */
export const POLLING_LINE = { label: 'Polls for open commands at', technology: 'HTTPS, every 2 seconds' } as const

/** Module 5's fault: the Smart Lock asking the Ride API for its commands. */
export const pollingSeed = seedOf((plan) => {
  const platform = ensureBox(plan, 'ridePlatform')
  const lock = ensureBox(plan, 'smartLock')
  const api = ensureBox(plan, 'rideApi')
  if (platform === undefined || lock === undefined || api === undefined) return
  const there = plan.state.model.connections.find((c) => c.from === lock && c.to === api)
  if (there) {
    if (there.label !== POLLING_LINE.label || there.technology !== POLLING_LINE.technology) plan.do({ type: 'connectionLabelled', connection: there.id, ...POLLING_LINE })
    return
  }
  plan.do({ type: 'connected', view: inside(platform), from: lock, to: api, ...POLLING_LINE })
})

// Module 6: the fleet team drew each feature of their one Go program as a container of its own,
// and left out the schema all three keep their data in. Asked whether each is released and run on
// its own, the three are one container, and the schema they leave out is a second.

/** The boxes of module 6's fault, inside Fleet Management: three folders of one Go program. */
export const FLEET_FEATURES = [
  { name: 'Repairs', technology: 'Go', description: 'Plans repair jobs for broken bikes.', at: at(0, 0) },
  { name: 'Moves', technology: 'Go', description: 'Plans which bikes move between stations, and when.', at: at(1, 0) },
  { name: 'Parts', technology: 'Go', description: 'Counts the parts in stock and keeps them for repairs.', at: at(2, 0) },
] as const

/** What module 6's fault says on the line from Repairs to the Fleet Technician. */
export const REPAIRS_LINE = 'Plans repairs with'

/** Module 6's fault: Fleet Management with three containers that are one program, and no store. */
export const fleetFeaturesSeed = seedOf((plan) => {
  const fleet = ensureBox(plan, 'fleetManagement')
  const technician = ensureBox(plan, 'fleetTechnician')
  if (fleet === undefined) return
  const view = inside(fleet)
  const [repairs, moves, parts] = FLEET_FEATURES.map((box) => seedBox(plan, view, 'container', box.name, box.at, { technology: box.technology, description: box.description }, fleet))
  seedLine(plan, view, technician, repairs, REPAIRS_LINE, 'HTTPS')
  seedLine(plan, view, technician, moves, 'Plans moves with', 'HTTPS')
  seedLine(plan, view, repairs, parts, 'Keeps parts for a repair with', 'Go function call')
})

// Module 12: telemetry built inside Ride Platform by the IoT team, and every message through one
// hub box. The fix: a topic for the readings that each reader subscribes to, the IoT team's
// containers in a frame, then out to a software system of their own (`objectMovedInto` keeps
// their ids and lines).

/** The boxes of module 12's fault, inside Ride Platform: name, technology, words, card's place. */
export const TELEMETRY_SEED = {
  bus: { name: 'Message Bus', technology: 'MQTT broker', description: 'every message of the platform goes through here.', at: at(5, 3) },
  api: { name: BOXES.telemetryApi.name, technology: BOXES.telemetryApi.technology, description: BOXES.telemetryApi.description, at: at(5, 2) },
  store: { name: BOXES.telemetryStore.name, technology: BOXES.telemetryStore.technology, description: BOXES.telemetryStore.description, shape: 'cylinder', at: at(5, 1) },
} as const

/** Module 12's fault: Telemetry API and Telemetry Store inside Ride Platform, and a hub box between everybody. */
export const messageBusSeed = seedOf((plan) => {
  const platform = ensureBox(plan, 'ridePlatform')
  const lock = ensureBox(plan, 'smartLock')
  const rideApi = ensureBox(plan, 'rideApi')
  if (platform === undefined) return
  const view = inside(platform)
  const made = (box: (typeof TELEMETRY_SEED)[keyof typeof TELEMETRY_SEED]) =>
    seedBox(plan, view, 'container', box.name, box.at, { technology: box.technology, description: box.description, ...('shape' in box && { shape: box.shape }) }, platform)
  const bus = made(TELEMETRY_SEED.bus)
  const api = made(TELEMETRY_SEED.api)
  const store = made(TELEMETRY_SEED.store)
  seedLine(plan, view, lock, bus, 'Sends battery and position to', 'MQTT')
  seedLine(plan, view, bus, api, 'Pushes readings to', 'MQTT')
  seedLine(plan, view, bus, rideApi, 'Pushes low battery alerts to', 'MQTT')
  seedLine(plan, view, api, store, 'Keeps readings in', 'SQL')
})

// Module 15: Scooter Share, a made-up sister company, asks for a review of the container diagram
// of its Scooter Platform. It holds the faults below, and two that no checklist finds.

/** A fault of module 15's seed: an id for its check, and what is wrong in words. */
export interface SeededFault {
  id: string
  what: string
}

/** The notation faults of Scooter Share, which the review finds and mends. */
export const SCOOTER_FAULTS: readonly SeededFault[] = [
  { id: 'user-undescribed', what: 'The person "User" says nothing about who they are' },
  { id: 'card-gateway-not-external', what: 'Card Gateway belongs to another company but is not marked external' },
  { id: 'platform-undescribed', what: 'Scooter Platform has no description' },
  { id: 'backend-generic', what: 'A container is called "Backend": a name that says what it is made of, not what it does' },
  { id: 'backend-no-technology', what: 'Backend has no technology' },
  { id: 'database-generic', what: 'A container is called "Database"' },
  { id: 'queue-plain-box', what: '"Queue" is a plain box, not a C4 element' },
  { id: 'app-line-unlabelled', what: 'The line from User to Scooter App says nothing' },
  { id: 'uses-label', what: 'The line from Scooter App to Backend only says "uses"' },
  { id: 'store-line-no-technology', what: 'The line from Backend to Database has no technology' },
  { id: 'minor-versions', what: 'Fleet Service gives minor versions (Java 17.0.9, Spring Boot 3.2.1), which are soon wrong' },
  { id: 'red-line', what: 'The line from Fleet Service to Queue is red, and nothing says what red means' },
  { id: 'uneven-size', what: 'The card of Fleet Service is larger than the others, for no reason the key gives' },
]

/** The faults of Scooter Share no checklist finds: each looks right on its own. */
export const SCOOTER_CONTENT_FAULTS: readonly SeededFault[] = [
  { id: 'wrong-level', what: '"Ride Repository" is a class in the code, drawn as a container' },
  { id: 'wrong-scope', what: '"Weather Feed" is somebody else\'s system, drawn as a container of Scooter Platform' },
]

/** Where Scooter Share stands on the Overview: a row under Bike Share's vendors. */
const SCOOTER_ROW = 1640

/** Module 15's fault: Scooter Share's platform, its user and card gateway, and its containers. */
export const scooterSeed = seedOf((plan) => {
  const L = ROOT_VIEW_ID
  const user = seedBox(plan, L, 'person', 'User', { x: 380, y: SCOOTER_ROW })
  const platform = seedBox(plan, L, 'softwareSystem', 'Scooter Platform', { x: 720, y: SCOOTER_ROW })
  const gateway = seedBox(plan, L, 'softwareSystem', 'Card Gateway', { x: 1060, y: SCOOTER_ROW }, { description: 'Takes card payments for shops and apps.' })
  if (platform === undefined) return
  if (!plan.state.views.find((v) => v.id === L)?.groups?.some((g) => g.name === 'Scooter Share')) {
    plan.do({ type: 'cardsGrouped', view: L, objects: [platform], name: 'Scooter Share', what: 'Organisation' })
  }
  const view = inside(platform)
  const box = (kind: ElementKind, name: string, place: Point, details: ObjectDetails = {}) => seedBox(plan, view, kind, name, place, details, platform)
  const app = box('container', 'Scooter App', at(1, 0), { technology: 'React Native', description: 'Finds a scooter near the rider and unlocks it.' })
  const backend = box('container', 'Backend', at(1, 1), { description: 'Rents scooters out and takes the payments.' })
  const fleet = box('container', 'Fleet Service', at(2, 1), { technology: 'Java 17.0.9, Spring Boot 3.2.1', description: 'Knows where every scooter is and which ones are charged.' })
  const weather = box('container', 'Weather Feed', at(0, 1), { technology: 'HTTPS/JSON', description: 'Forecasts from the national weather office.' })
  const database = box('container', 'Database', at(0, 2), { technology: 'PostgreSQL', description: 'Riders, scooters and rides.', shape: 'cylinder' })
  const repository = box('container', 'Ride Repository', at(1, 2), { technology: 'Java class', description: 'Loads and saves rides.' })
  const queue = box('box', 'Queue', at(2, 2), { description: 'Moves of scooters, for the night crew.' })
  // The two from outside, above and under the frame, out of the way of the lines inside it.
  for (const [id, place] of [[user, { x: 380, y: -200 }], [gateway, { x: 40, y: 900 }]] as const) {
    if (id !== undefined && !shownOn(plan.state, view, id)) plan.do({ type: 'objectPlaced', view, object: id, at: place })
  }
  seedLine(plan, view, user, app)
  seedLine(plan, view, app, backend, 'uses', 'HTTPS')
  seedLine(plan, view, backend, database, 'Reads and writes rides in')
  seedLine(plan, view, backend, fleet, 'Asks for charged scooters at', 'gRPC')
  seedLine(plan, view, backend, gateway, 'Charges riders through', 'HTTPS/JSON')
  seedLine(plan, view, backend, repository, 'Saves rides with', 'Java method call')
  seedLine(plan, view, backend, weather, 'Gets the forecast from', 'HTTPS/JSON')
  const red = seedLine(plan, view, fleet, queue, 'Publishes scooter moves to', 'AMQP')
  const colour: LineColour = 'red'
  if (red !== undefined && plan.state.model.connections.find((c) => c.id === red)?.colour !== colour) plan.do({ type: 'connectionColoured', connection: red, colour })
  const big: Size = { width: 300, height: 170 }
  const card = plan.state.views.find((v) => v.id === view)?.sizes?.[fleet ?? '']
  if (fleet !== undefined && (card?.width !== big.width || card.height !== big.height)) plan.do({ type: 'cardResized', view, object: fleet, size: big })
})
