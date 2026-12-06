import { boxesAround, findConnection, findObject, findObjects, isVagueLabel, openView, solution as plain, stateCheck } from '@drillgram/model'
import type { ModelObject, Module, ObjectMatch, Plan, Solution, Verdict, Workspace } from '@drillgram/model'
import { BOXES, OWNER, boxId, clearOfFrames, ensureBox, ensureLine, inside } from '../bikeShare'
import { TELEMETRY_SEED, messageBusSeed } from '../seeds'
import markdown from './m12.md?raw'
import { stepTexts } from '../lesson'

// Module 12 of the C4 course, from the lock to its readers (Tutorial 9/11), told as one
// battery reading followed from the lock to its readers: the Smart Lock drawn as a device that
// changes slowly; a topic in place of the hub every message went through, its readers subscribed;
// an owner for every container, which shows the IoT team's parts inside Ride Platform; those
// parts framed, then moved, topic and all, into a software system of their own; another system's
// card taken off our view; and a quiz that sorts four ways of grouping. Its fault is
// `messageBusSeed` of seeds.ts; its text is in m12.md.

const t = stepTexts(markdown)

const step = (build: (plan: Plan) => void): Solution =>
  plain((plan) => {
    build(plan)
    clearOfFrames(plan)
  })

const PLATFORM: ObjectMatch = { kind: 'softwareSystem', name: ['Ride Platform', 'Rides'], parent: 'top' }
export const TELEMETRY: ObjectMatch = { kind: 'softwareSystem', name: ['Bike Telemetry', 'Telemetry', 'Bike Telemetry System'], parent: 'top' }
const FLEET: ObjectMatch = { kind: 'softwareSystem', name: ['Fleet Management', 'Fleet', 'Fleet Manager'], parent: 'top' }
const API_NAMES = [TELEMETRY_SEED.api.name, 'Telemetry Service', 'Telemetry Backend']
const STORE_NAMES = [TELEMETRY_SEED.store.name, 'Telemetry Database', 'Telemetry DB', 'Readings Store']
const TOPIC_NAMES = [BOXES.bikeTelemetryTopic.name, 'bike telemetry', 'telemetry', 'readings', 'bike-readings', 'bike readings']
/** A technology that keeps data: a database, a schema, a store. */
const STORE = /postgres|sql|schema|database|\bdb\b|mongo|redis|store|dynamo|cassandra/i
/** A technology of a topic or a queue. */
const TOPIC = /topic|queue|stream|channel/i
/** A box that stands for the whole broker: every message through one hub. */
const HUB = /\bbus\b|broker|\bhub\b|middleware|\besb\b/i

const objectOf = (ws: Workspace, id: string | undefined) => ws.model.objects.find((o) => o.id === id)
/** A container of the IoT team by its names, wherever it stands now. */
const telemetryPart = (ws: Workspace, names: readonly string[]) => findObjects(ws, { kind: 'container', name: names })[0]
const partsOf = (ws: Workspace, id: string | undefined) => ws.model.objects.filter((o) => id !== undefined && o.parent === id)
/** The software system a box belongs to: the outermost box around it. */
const systemOf = (ws: Workspace, id: string) => boxesAround(ws, id)[0]
const isTopic = (o: ModelObject) => o.kind === 'container' && TOPIC.test(o.technology ?? '')
const hubs = (ws: Workspace) => ws.model.objects.filter((o) => o.kind === 'container' && HUB.test(`${o.name} ${o.technology ?? ''}`) && !TOPIC.test(o.technology ?? ''))

const SMART_LOCK: ObjectMatch = { kind: 'container', name: [BOXES.smartLock.name, 'Lock', 'Lock Firmware', 'Smart Lock Firmware'] }

/** The topic of the readings, wherever it stands: one the Smart Lock publishes to, else one by its name. */
function readingsTopic(ws: Workspace): ModelObject | undefined {
  const topics = ws.model.objects.filter(isTopic)
  const lock = findObject(ws, SMART_LOCK)
  return topics.find((o) => lock !== undefined && ws.model.connections.some((c) => c.from === lock.id && c.to === o.id)) ?? findObjects(ws, { kind: 'container', name: TOPIC_NAMES }).find(isTopic)
}

/** The IoT team's three containers, those of them there are. */
const iotParts = (ws: Workspace) => [telemetryPart(ws, API_NAMES), telemetryPart(ws, STORE_NAMES), readingsTopic(ws)].filter((o) => o !== undefined)

/** A line from one box to another, made on a view when there is none, labelled when it says nothing. */
function lineOn(plan: Plan, view: string, from: string | undefined, to: string | undefined, label: string, technology: string): void {
  if (from === undefined || to === undefined) return
  const found = plan.state.model.connections.find((c) => c.from === from && c.to === to)
  if (!found) plan.do({ type: 'connected', view, from, to, label, technology })
  else if ((found.label ?? '').trim() === '' || isVagueLabel(found.label ?? '')) plan.do({ type: 'connectionLabelled', connection: found.id, label })
}

// The device.

const device = step((plan) => {
  const lock = findObject(plan.state, SMART_LOCK)
  if (lock && lock.shape !== 'device') plan.do({ type: 'objectEdited', object: lock.id, name: lock.name, details: { shape: 'device' } })
})

// The topic.

const topics = step((plan) => {
  const platform = boxId(plan.state, 'ridePlatform')
  if (platform === undefined) return
  for (const hub of hubs(plan.state)) plan.do({ type: 'objectsRemoved', objects: [hub.id] })
  if (!readingsTopic(plan.state)) {
    const spec = BOXES.bikeTelemetryTopic
    plan.do({ type: 'objectAdded', view: inside(platform), kind: 'container', name: spec.name, details: { technology: spec.technology, description: spec.description, shape: spec.shape }, at: TELEMETRY_SEED.bus.at })
  }
  const topic = readingsTopic(plan.state)!
  const view = inside(topic.parent ?? platform)
  lineOn(plan, view, findObject(plan.state, SMART_LOCK)?.id, topic.id, 'Publishes battery and position to', 'MQTT')
  lineOn(plan, view, telemetryPart(plan.state, API_NAMES)?.id, topic.id, 'Subscribes to readings on', 'MQTT')
  lineOn(plan, view, boxId(plan.state, 'rideApi'), topic.id, 'Subscribes to low battery alerts on', 'MQTT')
})

/** Why a reader does not yet subscribe to the readings; nothing when it does. */
function subscribes(ws: Workspace, reader: ObjectMatch, name: string, topic: ModelObject): Verdict {
  const line = findConnection(ws, { from: reader, to: { name: topic.name, kind: 'container' } })
  if (!line) return `${name} does not subscribe to ${topic.name} yet: draw the arrow from ${name} to the topic`
  const label = (line.label ?? '').trim()
  return label === '' || isVagueLabel(label) || !/subscri|listen|consum|reads/i.test(label) ? `Say on the line that ${name} subscribes to ${topic.name}` : undefined
}

// The owners.

/** The team each system's containers belong to, by the system. */
const TEAM_OF: readonly { system: 'ridePlatform' | 'bikeTelemetry' | 'fleetManagement'; team: string }[] = [
  { system: 'ridePlatform', team: 'Ride team' },
  { system: 'bikeTelemetry', team: 'IoT team' },
  { system: 'fleetManagement', team: 'Fleet team' },
]
const IOT_TEAM = 'IoT team'

/** The tag a box has in the group of owners, when it has one. */
export function ownerOf(ws: Workspace, id: string): string | undefined {
  const object = objectOf(ws, id)
  const groups = (ws.tags ?? []).filter((g) => /owner|team/i.test(g.name))
  return groups.flatMap((g) => g.tags).find((tag) => object?.tags?.includes(tag.id))?.name
}

const owners = step((plan) => {
  const iot = new Set(iotParts(plan.state).map((o) => o.id))
  for (const { system, team } of TEAM_OF) {
    for (const part of partsOf(plan.state, boxId(plan.state, system)).filter((o) => o.kind === 'container')) {
      if (ownerOf(plan.state, part.id) === undefined) plan.do({ type: 'objectTagged', object: part.id, group: OWNER, tag: iot.has(part.id) ? IOT_TEAM : team })
    }
  }
})

/** The containers of Bike Share's own systems that should say who owns them. */
const ownedContainers = (ws: Workspace) => [PLATFORM, TELEMETRY, FLEET].flatMap((system) => partsOf(ws, findObject(ws, system)?.id).filter((o) => o.kind === 'container'))

/** Why the IoT team's parts do not yet say they share an owner apart from the Ride API's; nothing when they do. */
function iotOwned(ws: Workspace): Verdict {
  const parts = iotParts(ws)
  if (parts.length < 3) return 'The Telemetry API, its store or bike-telemetry is missing'
  const teams = new Set(parts.map((o) => ownerOf(ws, o.id)))
  if (teams.has(undefined)) return `${parts.find((o) => ownerOf(ws, o.id) === undefined)!.name} has no owner yet`
  if (teams.size > 1) return `${parts.map((o) => o.name).join(', ')} are one team's work: give them one owner`
  const ride = boxId(ws, 'rideApi')
  return ride !== undefined && ownerOf(ws, ride) === [...teams][0] ? 'The telemetry parts and the Ride API have one owner: telemetry is the IoT team\'s' : undefined
}

// The frame.

/** The frames on Ride Platform's view, as it is drawn. */
const platformFrames = (ws: Workspace, platform: string) => openView(ws, inside(platform)).views.find((v) => v.id === inside(platform))?.groups ?? []

const framed = step((plan) => {
  const platform = boxId(plan.state, 'ridePlatform')
  if (platform === undefined) return
  const parts = iotParts(plan.state)
  if (parts.length < 3 || parts.some((o) => o.parent !== platform)) return
  if (platformFrames(plan.state, platform).some((g) => parts.every((o) => g.members.includes(o.id)))) return
  plan.do({ type: 'cardsGrouped', view: inside(platform), objects: parts.map((o) => o.id), name: 'Telemetry', what: 'IoT team' })
})

/** Why no frame on Ride Platform's view holds the IoT team's parts; nothing when one does. */
function framedTogether(ws: Workspace): Verdict {
  const platform = findObject(ws, PLATFORM)
  if (!platform) return 'There is no Ride Platform'
  const frames = platformFrames(ws, platform.id)
  if (frames.length === 0) return "Ride Platform's view has no frame yet"
  const members = (g: (typeof frames)[number]) => g.members.map((id) => objectOf(ws, id)).filter((o) => o?.kind === 'container') as ModelObject[]
  const holding = frames.find((g) => members(g).some((o) => STORE.test(o.technology ?? '')) && members(g).some((o) => !STORE.test(o.technology ?? '') && !isTopic(o) && !HUB.test(o.name)))
  if (!holding) return 'No frame holds both the Telemetry API and the Telemetry Store'
  const topic = readingsTopic(ws)
  return topic && !holding.members.includes(topic.id) ? `${topic.name} is the IoT team's too: put it in the frame` : undefined
}

// The move.

const moved = step((plan) => {
  const into = ensureBox(plan, 'bikeTelemetry')
  if (into === undefined) return
  // The topic first: the first free place inside is the one the example gives it.
  for (const part of [...iotParts(plan.state)].reverse()) if (part.parent !== into) plan.do({ type: 'objectMovedInto', object: part.id, into })
  const api = ensureBox(plan, 'telemetryApi')
  const store = ensureBox(plan, 'telemetryStore')
  const topic = ensureBox(plan, 'bikeTelemetryTopic')
  ensureLine(plan, 'telemetryStores')
  if (boxId(plan.state, 'fleetApi') !== undefined) ensureLine(plan, 'fleetAsksTelemetry')
  // Moved in where the first free places were: to where the example has them, so no line runs round a card.
  const view = openView(plan.state, inside(into)).views.find((v) => v.id === inside(into))
  const moves = ([[topic, BOXES.bikeTelemetryTopic.at], [store, BOXES.telemetryStore.at], [api, BOXES.telemetryApi.at]] as const).filter(
    ([id, to]) => id !== undefined && view?.positions[id] !== undefined && (view.positions[id]!.x !== to.x || view.positions[id]!.y !== to.y),
  )
  if (moves.length > 0) plan.do({ type: 'objectsMoved', view: inside(into), moves: moves.map(([id, to]) => ({ object: id!, to })) })
})

/** Why the IoT team's containers are not yet in a system of their own; nothing when they are. */
function notMoved(ws: Workspace): Verdict {
  const telemetry = findObject(ws, TELEMETRY)
  const platform = findObject(ws, PLATFORM)
  const iot = new Set(iotParts(ws).map((o) => o.id))
  const left = partsOf(ws, platform?.id).find((o) => iot.has(o.id) || /telemetry/i.test(o.name))
  if (left) return `${left.name} is still inside Ride Platform`
  if (!telemetry) return 'There is no software system Bike Telemetry on the Overview'
  const parts = partsOf(ws, telemetry.id).filter((o) => o.kind === 'container')
  const store = parts.find((o) => STORE.test(o.technology ?? ''))
  const api = parts.find((o) => o !== store && !STORE.test(o.technology ?? '') && !isTopic(o))
  if (!api || !store) return `${telemetry.name} does not hold the Telemetry API and its store yet`
  if (!parts.some(isTopic)) return `${telemetry.name} does not hold bike-telemetry yet: the topic goes with the team that owns it`
  return findConnection(ws, { from: { name: api.name, parent: TELEMETRY }, to: { name: store.name, parent: TELEMETRY } })
    ? undefined
    : `${api.name} no longer keeps its readings in ${store.name}: move the boxes, so their lines go with them`
}

// Another system's container on our view.

/** The cards on Ride Platform's view of containers and components of another system. */
function foreignCards(ws: Workspace): ModelObject[] {
  const platform = findObject(ws, PLATFORM)
  if (!platform) return []
  const view = openView(ws, inside(platform.id)).views.find((v) => v.id === inside(platform.id))
  const off = new Set(view?.leftOff ?? [])
  return Object.keys(view?.positions ?? {})
    .map((id) => objectOf(ws, id)!)
    .filter((o) => o !== undefined && !off.has(o.id) && (o.kind === 'container' || o.kind === 'component') && systemOf(ws, o.id)?.id !== platform.id)
}

/** Module 12's last fault: the Telemetry API put back on Ride Platform's view. */
export const peekSeed = step((plan) => {
  const platform = ensureBox(plan, 'ridePlatform')
  const api = telemetryPart(plan.state, API_NAMES)
  if (platform === undefined || !api || api.parent === platform) return
  const view = openView(plan.state, inside(platform)).views.find((v) => v.id === inside(platform))
  if (!Object.hasOwn(view?.positions ?? {}, api.id)) plan.do({ type: 'objectPlaced', view: inside(platform), object: api.id, at: { x: 1400, y: 640 } })
})

const unpeeked = step((plan) => {
  const platform = boxId(plan.state, 'ridePlatform')
  const foreign = foreignCards(plan.state).map((o) => o.id)
  if (platform !== undefined && foreign.length > 0) plan.do({ type: 'cardsLeftOff', view: inside(platform), objects: foreign })
})

export default {
  id: 'teams-services-queues-devices',
  title: 'From the lock to its readers',
  steps: [
    { kind: 'read', id: 'teams-question', title: 'Follow one reading', text: t('teams-question') },
    {
      kind: 'do',
      id: 'teams-device',
      title: 'Where a reading starts',
      text: t('teams-device'),
      hints: ['Open the form of the Smart Lock on Ride Platform\'s view: Shape, Device.'],
      checks: [
        stateCheck('teams-device', 'Draw the Smart Lock as a device', (ws) => {
          const lock = findObject(ws, SMART_LOCK)
          if (!lock) return 'There is no Smart Lock'
          return lock.shape === 'device' ? undefined : `${lock.name} looks like any server-side container: give it the Device shape`
        }),
      ],
      solve: device,
      nav: (ws) => ({ view: inside(boxId(ws, 'ridePlatform') ?? '') }),
    },
    {
      kind: 'fix',
      id: 'teams-topics',
      title: 'Topics, not a hub',
      text: t('teams-topics'),
      hints: [
        "Add the container bike-telemetry on Ride Platform's view, with the technology MQTT topic.",
        'An arrow that subscribes points from the reader to the topic: from the Telemetry API to bike-telemetry, labelled as what it subscribes to.',
        'Delete the Message Bus last, once its readers have their own lines.',
      ],
      seed: messageBusSeed,
      checks: [
        stateCheck('teams-no-hub', 'Delete the hub that every message went through', (ws) => {
          const [hub] = hubs(ws)
          return hub ? `${hub.name} is still there: the topics on it are the containers, not the broker` : undefined
        }),
        stateCheck('teams-topic', 'Add a topic for the readings', (ws) =>
          readingsTopic(ws) ? undefined : 'There is no container for the readings with the technology of a topic yet'),
        stateCheck('teams-subscribe', 'Let the Smart Lock publish to it, and its readers subscribe', (ws) => {
          const topic = readingsTopic(ws)
          if (!topic) return 'There is no topic of the readings yet'
          if (!findConnection(ws, { from: SMART_LOCK, to: { name: topic.name, kind: 'container' } })) return `The Smart Lock does not publish to ${topic.name} yet`
          return subscribes(ws, { kind: 'container', name: API_NAMES }, 'the Telemetry API', topic) ?? subscribes(ws, { kind: 'container', name: [BOXES.rideApi.name] }, 'the Ride API', topic)
        }),
      ],
      solve: topics,
      nav: (ws) => ({ view: inside(boxId(ws, 'ridePlatform') ?? '') }),
    },
    {
      kind: 'do',
      id: 'teams-owner',
      title: 'Who owns it',
      text: t('teams-owner'),
      showMe: ['model-views'],
      hints: ['In a card\'s More actions, Tags: type the group Owner and the tag, such as IoT team. The next card offers the same group.'],
      checks: [
        stateCheck('teams-topic-owner', 'Tag both topics with the team that owns each', (ws) => {
          const topics = [PLATFORM, TELEMETRY].flatMap((system) => partsOf(ws, findObject(ws, system)?.id).filter(isTopic))
          const loose = topics.find((o) => ownerOf(ws, o.id) === undefined)
          return topics.length === 0 ? 'There is no topic yet' : loose ? `${loose.name} has no owner yet` : undefined
        }),
        stateCheck('teams-iot-owner', "Give the IoT team's three containers their owner", iotOwned),
        stateCheck('teams-all-owned', 'Tag every container with its owner', (ws) => {
          const loose = ownedContainers(ws).find((o) => ownerOf(ws, o.id) === undefined)
          return loose ? `${loose.name} has no owner yet` : undefined
        }),
      ],
      solve: owners,
    },
    {
      kind: 'do',
      id: 'teams-frame',
      title: 'Frame what belongs together',
      text: t('teams-frame'),
      hints: ['Select the three cards (Ctrl or Cmd and click), then press Group in the bar and name the frame Telemetry.'],
      checks: [stateCheck('teams-framed', "Put the IoT team's three containers in one frame", framedTogether)],
      solve: framed,
      nav: (ws) => ({ view: inside(boxId(ws, 'ridePlatform') ?? '') }),
    },
    {
      kind: 'do',
      id: 'teams-move',
      title: 'A system of its own',
      text: t('teams-move'),
      hints: ['The card\'s "More actions" holds Move into…; the list offers every box of the model the card can go into.'],
      checks: [stateCheck('teams-moved', 'Move the Telemetry API, its store and the topic into Bike Telemetry, with their lines', notMoved)],
      solve: moved,
      nav: (ws) => ({ view: inside(boxId(ws, 'bikeTelemetry') ?? '') }),
    },
    {
      kind: 'fix',
      id: 'teams-peek',
      title: "Another system's container",
      text: t('teams-peek'),
      hints: ['Select the Telemetry API on Ride Platform\'s view and press Delete: Drillgram offers to leave it off this view, and the box stays where it is.'],
      seed: peekSeed,
      checks: [
        stateCheck('teams-no-peeking', "Show no other system's containers on Ride Platform's view", (ws) => {
          const foreign = foreignCards(ws)[0]
          return foreign ? `${foreign.name} belongs to ${systemOf(ws, foreign.id)?.name ?? 'another system'}: take its card off Ride Platform's view` : undefined
        }),
      ],
      solve: unpeeked,
      nav: (ws) => ({ view: inside(boxId(ws, 'ridePlatform') ?? '') }),
    },
    {
      kind: 'quiz',
      id: 'teams-grouping',
      title: 'Four ways to group',
      text: t('teams-grouping'),
      quiz: {
        type: 'sort',
        question: 'What does each of these call for?',
        groups: [
          { id: 'frame', name: 'A frame' },
          { id: 'system', name: 'A software system' },
          { id: 'container', name: 'A container' },
          { id: 'tag', name: 'A tag' },
        ],
        cards: [
          { id: 'riding-paying', text: "The Ride API's components for riding, apart from those for paying", group: 'frame', why: 'They run in one process and ship together; a frame shows the split on the view, and a component leaves it with a drag.' },
          { id: 'rewrite', text: "The Ride API's components that this month's rewrite touches", group: 'frame', why: "They all stand on the Ride API's view, and the grouping ends with the rewrite: a frame shows it there, and goes again without a change to the model." },
          { id: 'iot-work', text: 'Everything the IoT team builds and changes on its own schedule', group: 'system', why: 'A team that changes its work without asking anybody else owns a system; its parts move into it, as telemetry did.' },
          { id: 'readings', text: 'The topic the bikes send their readings to', group: 'container', why: 'Bike Share names it and decides the shape of its messages; it stands apart from the broker it runs on.' },
          { id: 'personal-data', text: "Every container that keeps riders' personal data", group: 'tag', why: 'Those containers are spread over several systems; a tag marks each wherever it stands, without moving it.' },
          { id: 'owners', text: 'Which team owns each container', group: 'tag', why: 'Ownership crosses every view: a tag in the group Owner says it on each card, and a later module turns it into a perspective.' },
        ],
      },
    },
    { kind: 'read', id: 'teams-skip', title: 'When to skip it', text: t('teams-skip') },
  ],
  remember: [
    'What one team builds and changes on its own schedule is one software system; its parts move into it, lines and all.',
    'Each topic is a container of the system that owns it; the broker it runs on belongs on the deployment views.',
    'Group with a frame inside a box and a tag across boxes; the Device shape tells readers a box changes slowly.',
    "In Drillgram, Move into keeps a box's lines, a tag in the group Owner says whom to ask, and Leave off takes another system's card off your view.",
  ].join('\n'),
} satisfies Module
