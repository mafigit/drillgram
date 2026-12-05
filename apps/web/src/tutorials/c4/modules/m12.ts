import { boxesAround, findConnection, findObject, findObjects, isVagueLabel, openView, solution as plain, stateCheck } from '@drillgram/model'
import type { ModelObject, Module, ObjectMatch, Plan, Solution, Verdict, Workspace } from '@drillgram/model'
import { BOXES, OWNER, boxId, clearOfFrames, ensureBox, ensureLine, inside } from '../bikeShare'
import { TELEMETRY_SEED, messageBusSeed } from '../seeds'
import markdown from './m12.md?raw'
import { stepTexts, textFor } from './text'

// Module 12 of the C4 course, teams, services, queues and devices (Tutorial 9/11): the IoT team's
// containers framed, then moved into a software system of their own (ownership draws the line);
// one container per topic in place of a hub, its readers subscribed; an owner for every container;
// the Smart Lock as a device; layers as frames; and another team's container off our view. Its
// fault is `messageBusSeed` of seeds.ts; its text is in m12.md.

const text = stepTexts(markdown)
const t = (id: string) => textFor(text, id)

const step = (build: (plan: Plan) => void): Solution =>
  plain((plan) => {
    build(plan)
    clearOfFrames(plan)
  })

const PLATFORM: ObjectMatch = { kind: 'softwareSystem', name: ['Ride Platform', 'Rides'], parent: 'top' }
export const TELEMETRY: ObjectMatch = { kind: 'softwareSystem', name: ['Bike Telemetry', 'Telemetry', 'Bike Telemetry System'], parent: 'top' }
const API_NAMES = [TELEMETRY_SEED.api.name, 'Telemetry Service', 'Telemetry Backend']
const STORE_NAMES = [TELEMETRY_SEED.store.name, 'Telemetry Database', 'Telemetry DB', 'Readings Store']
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

// The frame.

/** The frames on Ride Platform's view, as it is drawn. */
const platformFrames = (ws: Workspace, platform: string) => openView(ws, inside(platform)).views.find((v) => v.id === inside(platform))?.groups ?? []

const framed = step((plan) => {
  const platform = boxId(plan.state, 'ridePlatform')
  if (platform === undefined) return
  const api = telemetryPart(plan.state, API_NAMES)
  const store = telemetryPart(plan.state, STORE_NAMES)
  if (!api || !store || api.parent !== platform || store.parent !== platform) return
  if (platformFrames(plan.state, platform).some((g) => g.members.includes(api.id) && g.members.includes(store.id))) return
  plan.do({ type: 'cardsGrouped', view: inside(platform), objects: [api.id, store.id], name: 'Telemetry', what: 'IoT team' })
})

// The move.

const moved = step((plan) => {
  const into = ensureBox(plan, 'bikeTelemetry')
  if (into === undefined) return
  for (const names of [API_NAMES, STORE_NAMES]) {
    const part = telemetryPart(plan.state, names)
    if (part && part.parent !== into) plan.do({ type: 'objectMovedInto', object: part.id, into })
  }
  const api = ensureBox(plan, 'telemetryApi')
  const store = ensureBox(plan, 'telemetryStore')
  ensureLine(plan, 'telemetryStores')
  // Moved in where the first free places were: to where the example has them, the store under the
  // API, so the topic that comes next stands beside them and no line runs round a card.
  const view = openView(plan.state, inside(into)).views.find((v) => v.id === inside(into))
  const moves = ([[store, BOXES.telemetryStore.at], [api, BOXES.telemetryApi.at]] as const).filter(
    ([id, to]) => id !== undefined && view?.positions[id] !== undefined && (view.positions[id]!.x !== to.x || view.positions[id]!.y !== to.y),
  )
  if (moves.length > 0) plan.do({ type: 'objectsMoved', view: inside(into), moves: moves.map(([id, to]) => ({ object: id!, to })) })
})

/** Why the IoT team's containers are not yet in a system of their own; nothing when they are. */
function notMoved(ws: Workspace): Verdict {
  const telemetry = findObject(ws, TELEMETRY)
  const platform = findObject(ws, PLATFORM)
  const left = partsOf(ws, platform?.id).find((o) => /telemetry/i.test(o.name))
  if (left) return `${left.name} is still inside Ride Platform`
  if (!telemetry) return 'There is no software system Bike Telemetry on the Overview'
  const parts = partsOf(ws, telemetry.id).filter((o) => o.kind === 'container')
  const store = parts.find((o) => STORE.test(o.technology ?? ''))
  const api = parts.find((o) => o !== store && !STORE.test(o.technology ?? '') && !TOPIC.test(o.technology ?? ''))
  if (!api || !store) return `${telemetry.name} does not hold the Telemetry API and its store yet`
  return findConnection(ws, { from: { name: api.name, parent: TELEMETRY }, to: { name: store.name, parent: TELEMETRY } })
    ? undefined
    : `${api.name} no longer keeps its readings in ${store.name}: move the boxes, so their lines go with them`
}

// The topic.

const topics = step((plan) => {
  for (const hub of plan.state.model.objects.filter((o) => o.kind === 'container' && HUB.test(`${o.name} ${o.technology ?? ''}`) && !TOPIC.test(o.technology ?? ''))) {
    plan.do({ type: 'objectsRemoved', objects: [hub.id] })
  }
  ensureBox(plan, 'bikeTelemetryTopic')
  for (const key of ['lockSendsReadings', 'telemetrySubscribes', 'apiSubscribesLowBattery'] as const) ensureLine(plan, key)
  if (boxId(plan.state, 'fleetApi') !== undefined) ensureLine(plan, 'fleetAsksTelemetry')
})

/** The topics of a system: its containers with the technology of a topic or a queue. */
const topicsOf = (ws: Workspace, system: string | undefined) => partsOf(ws, system).filter((o) => o.kind === 'container' && TOPIC.test(o.technology ?? ''))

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

/** The tag a box has in the group of owners, when it has one. */
export function ownerOf(ws: Workspace, id: string): string | undefined {
  const object = objectOf(ws, id)
  const groups = (ws.tags ?? []).filter((g) => /owner|team/i.test(g.name))
  return groups.flatMap((g) => g.tags).find((tag) => object?.tags?.includes(tag.id))?.name
}

const owners = step((plan) => {
  for (const { system, team } of TEAM_OF) {
    const id = boxId(plan.state, system)
    for (const part of partsOf(plan.state, id).filter((o) => o.kind === 'container')) {
      if (ownerOf(plan.state, part.id) === undefined) plan.do({ type: 'objectTagged', object: part.id, group: OWNER, tag: team })
    }
  }
})

/** The containers of Bike Share's own systems that should say who owns them. */
const ownedContainers = (ws: Workspace) =>
  [findObject(ws, PLATFORM), findObject(ws, TELEMETRY)].flatMap((system) => partsOf(ws, system?.id).filter((o) => o.kind === 'container'))

// The device.

const SMART_LOCK: ObjectMatch = { kind: 'container', name: [BOXES.smartLock.name, 'Lock', 'Lock Firmware', 'Smart Lock Firmware'] }

const device = step((plan) => {
  const lock = findObject(plan.state, SMART_LOCK)
  if (lock && lock.shape !== 'device') plan.do({ type: 'objectEdited', object: lock.id, name: lock.name, details: { shape: 'device' } })
})

// Another team's container on our view.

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
  title: 'Teams, services, queues, devices',
  steps: [
    { kind: 'read', id: 'teams-question', title: 'Where a system ends', text: t('teams-question') },
    {
      kind: 'fix',
      id: 'teams-frame',
      title: 'Frame what belongs together',
      text: t('teams-frame'),
      hints: ['Select both cards (Ctrl or Cmd and click), then make a frame from the bar and name it Telemetry.'],
      seed: messageBusSeed,
      checks: [
        stateCheck('teams-framed', 'Put the Telemetry API and its store in one frame', (ws) => {
          const platform = findObject(ws, PLATFORM)
          if (!platform) return 'There is no Ride Platform'
          const frames = platformFrames(ws, platform.id)
          const holds = frames.find((g) => {
            const members = g.members.map((id) => objectOf(ws, id)).filter((o) => o?.kind === 'container')
            return members.some((o) => STORE.test(o!.technology ?? '')) && members.some((o) => !STORE.test(o!.technology ?? '') && !HUB.test(o!.name) && !TOPIC.test(o!.technology ?? ''))
          })
          return holds ? undefined : frames.length === 0 ? "Ride Platform's view has no frame yet" : 'No frame holds both the Telemetry API and the Telemetry Store'
        }),
      ],
      solve: framed,
      nav: (ws) => ({ view: inside(boxId(ws, 'ridePlatform') ?? '') }),
    },
    {
      kind: 'do',
      id: 'teams-move',
      title: 'A system of its own',
      text: t('teams-move'),
      hints: ['The card\'s "More actions" holds Move into…; the list offers every box of the model the card can go into.'],
      checks: [stateCheck('teams-moved', 'Move the Telemetry API and its store into Bike Telemetry, with their lines', notMoved)],
      solve: moved,
      nav: (ws) => ({ view: inside(boxId(ws, 'bikeTelemetry') ?? '') }),
    },
    {
      kind: 'do',
      id: 'teams-topics',
      title: 'Topics, not a hub',
      text: t('teams-topics'),
      hints: [
        'Open Bike Telemetry and add the container bike-telemetry with the technology MQTT topic.',
        'An arrow that subscribes points from the reader to the topic: from the Telemetry API to bike-telemetry, labelled as what it subscribes to.',
        'Delete the Message Bus last, once its readers have their own lines.',
      ],
      checks: [
        stateCheck('teams-no-hub', 'Delete the hub that every message went through', (ws) => {
          const hub = ws.model.objects.find((o) => o.kind === 'container' && HUB.test(`${o.name} ${o.technology ?? ''}`) && !TOPIC.test(o.technology ?? ''))
          return hub ? `${hub.name} is still there: the topics on it are the containers, not the broker` : undefined
        }),
        stateCheck('teams-topic', 'Add the topic of the readings to Bike Telemetry', (ws) => {
          const telemetry = findObject(ws, TELEMETRY)
          return topicsOf(ws, telemetry?.id).length > 0 ? undefined : 'Bike Telemetry has no container with the technology of a topic yet'
        }),
        stateCheck('teams-subscribe', 'Let the Smart Lock publish to it, and its readers subscribe', (ws) => {
          const topic = topicsOf(ws, findObject(ws, TELEMETRY)?.id)[0]
          if (!topic) return 'There is no topic of the readings yet'
          if (!findConnection(ws, { from: SMART_LOCK, to: { name: topic.name, kind: 'container' } })) return `The Smart Lock does not publish to ${topic.name} yet`
          return subscribes(ws, { kind: 'container', name: API_NAMES }, 'the Telemetry API', topic) ?? subscribes(ws, { kind: 'container', name: [BOXES.rideApi.name] }, 'the Ride API', topic)
        }),
      ],
      solve: topics,
    },
    {
      kind: 'do',
      id: 'teams-owner',
      title: 'Who owns it',
      text: t('teams-owner'),
      showMe: ['model-views'],
      hints: ['On a card, Tags: type the group Owner and the tag, such as IoT team. The next card offers the same group.'],
      checks: [
        stateCheck('teams-topic-owner', 'Tag the topic with the team that owns it', (ws) => {
          const topics = [findObject(ws, PLATFORM), findObject(ws, TELEMETRY)].flatMap((system) => topicsOf(ws, system?.id))
          const loose = topics.find((o) => ownerOf(ws, o.id) === undefined)
          return topics.length === 0 ? 'There is no topic yet' : loose ? `${loose.name} has no owner yet` : undefined
        }),
        stateCheck('teams-all-owned', 'Tag every container with its owner', (ws) => {
          const loose = ownedContainers(ws).find((o) => ownerOf(ws, o.id) === undefined)
          return loose ? `${loose.name} has no owner yet` : undefined
        }),
      ],
      solve: owners,
    },
    {
      kind: 'do',
      id: 'teams-device',
      title: 'A device',
      text: t('teams-device'),
      hints: ['Open the form of the Smart Lock: Shape, Device.'],
      checks: [
        stateCheck('teams-device', 'Draw the Smart Lock as a device', (ws) => {
          const lock = findObject(ws, SMART_LOCK)
          if (!lock) return 'There is no Smart Lock'
          return lock.shape === 'device' ? undefined : `${lock.name} still looks like software: give it the Device shape`
        }),
      ],
      solve: device,
      nav: (ws) => ({ view: inside(boxId(ws, 'ridePlatform') ?? '') }),
    },
    {
      kind: 'quiz',
      id: 'teams-layers',
      title: 'A level for layers?',
      text: t('teams-layers'),
      quiz: {
        type: 'choose',
        question: "The Ride API's developers want a level for its layers, between container and component. What do you draw?",
        options: [
          { id: 'frames', text: 'A frame for each layer around its components, on the Ride API\'s view', right: true, why: 'A layer groups components; a frame groups cards. The lines across layers stay visible, tangles and all.' },
          { id: 'level', text: 'A new kind of box, Layer, inside the Ride API', right: false, why: 'A level nobody defines exactly slides back into boxes and lines that mean anything; four levels are enough.' },
          { id: 'containers', text: 'Each layer as a container', right: false, why: 'A container runs on its own; the layers of the Ride API run in one process, so they are not containers.' },
          { id: 'flat', text: 'A neat stack of three layer boxes with one arrow down', right: false, why: 'It looks tidy because it hides which components really call which.' },
        ],
      },
    },
    {
      kind: 'fix',
      id: 'teams-peek',
      title: "Another team's container",
      text: t('teams-peek'),
      hints: ['Select the Telemetry API on Ride Platform\'s view and press Delete: Drillgram offers to leave it off this view, and the box stays where it is.'],
      seed: peekSeed,
      checks: [
        stateCheck('teams-no-peeking', "Show no other team's containers on Ride Platform's view", (ws) => {
          const foreign = foreignCards(ws)[0]
          return foreign ? `${foreign.name} belongs to ${systemOf(ws, foreign.id)?.name ?? 'another system'}: take its card off Ride Platform's view` : undefined
        }),
      ],
      solve: unpeeked,
      nav: (ws) => ({ view: inside(boxId(ws, 'ridePlatform') ?? '') }),
    },
  ],
  remember: [
    'Ownership draws the line: what one team builds and runs is one software system.',
    'Each topic or queue is a container of the system that owns it; a hub box hides who depends on whom.',
    'Layers, modules and bounded contexts are frames, not new levels; a device is one opaque box.',
    "In Drillgram, Move into keeps a box's lines, tags show owners, and the Device shape marks hardware.",
  ].join('\n'),
} satisfies Module
