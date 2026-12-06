import { C4_RULES, findObject, findObjects, isVagueLabel, ruleHints, sameName, stateCheck } from '@drillgram/model'
import type { Module, ObjectDetails, ObjectMatch, Plan, Point, Verdict, Workspace } from '@drillgram/model'
import { at, boxId, ensureBox, ensureLine, inside, matchOf, shownOn } from '../bikeShare'
import type { LineKey } from '../bikeShare'
import { inTurn, linesBetween, nameOf, part, partsOf, role, said, stepTexts, wordsLacking } from '../lesson'
import { systemContext } from '../parts'
import { pollingSeed } from '../seeds'
import text from './m05.md?raw'

// Module 5 of the C4 course: Ride Platform's containers. Each step's text is in m05.md; the boxes
// and lines come from bikeShare.ts, the fault of the locks from seeds.ts (`pollingSeed`).

const say = stepTexts(text)

// The boxes of the module, by their role and the names that are right for them.
export const PLATFORM = matchOf('ridePlatform')
export const RIDER_APP = role('riderApp', 'Mobile App', 'Rider Mobile App', 'Rider Application')
export const OPS_CONSOLE = role('opsConsole', 'Operations Console', 'Admin Console', 'Staff Console', 'Ops App', 'Back Office')
export const RIDE_API = role('rideApi', 'API', 'Backend API', 'Rides API', 'Ride Service')
export const RIDE_STORE = role('rideStore', 'Ride Database', 'Rides Store', 'Ride DB', 'Database', 'Ride Schema')
export const LOCK_GATEWAY = role('lockGateway', 'Gateway', 'Lock Service', 'Lock Bridge', 'Lock Hub')
export const SMART_LOCK = role('smartLock', 'Lock', 'Locks', 'Lock Firmware', 'Bike Lock')
const RIDER = role('rider', 'Riders')
const TECHNICIAN = role('fleetTechnician', 'Technician', 'Mechanic', 'Fleet Technicians')
const AGENT = role('supportAgent', 'Support', 'Agent', 'Customer Support', 'Support Agents')

/** A technology of a data store: a database, a schema. */
export const STORE_TECHNOLOGY = /sql|postgres|mysql|maria|mongo|database|schema|redis|sqlite|oracle|dynamo|cassandra/i
/** A technology of a topic or queue. */
export const TOPIC_TECHNOLOGY = /\btopic\b|\bqueue\b|kafka|amqp|nats|jms|pub\/?sub/i
/** Words of where things run, not of what runs: they belong on a deployment view. */
export const MACHINE = /load ?balanc|kubernetes|\bk8s\b|\bcluster\b|\bpods?\b|firewall|virtual machine|\bvms?\b|ingress|api gateway|\bcdn\b|\bdns\b|nginx|haproxy/i

/** The containers right inside Ride Platform. */
export const platformParts = (ws: Workspace) => partsOf(ws, findObject(ws, PLATFORM)?.id)

/** The Trip Archive: a container of Ride Platform called so, or one whose technology is a bucket of files. */
function tripArchive(ws: Workspace) {
  return platformParts(ws).find(
    (o) => o.kind === 'container' && (sameName(o.name, ['Trip Archive', 'Trips Archive', 'Ride Archive', 'Archive']) || /bucket|object storag|parquet|\bs3\b/i.test(o.technology ?? '')),
  )
}

/** The topic the unlock requests go through: a container of Ride Platform with a topic's technology or shape. */
function lockTopic(ws: Workspace) {
  return platformParts(ws).find((o) => o.kind === 'container' && (TOPIC_TECHNOLOGY.test(o.technology ?? '') || o.shape === 'queue' || sameName(o.name, 'lock-events')))
}

const found = (ws: Workspace, match: ObjectMatch) => findObject(ws, match)
const missing = (match: ObjectMatch) => `There is no ${typeof match.name === 'string' ? match.name : (match.name?.[0] ?? 'box')} yet`

/** A labelled line from one box to the other; with `protocol`, one that also says its technology. */
function line(ws: Workspace, from: string | undefined, to: string | undefined, protocol: boolean): Verdict {
  const there = ws.model.connections.find((c) => c.from === from && c.to === to)
  const [a, b] = [nameOf(ws, from), nameOf(ws, to)]
  if (!there) return `There is no line from ${a} to ${b} yet`
  if (!said(there.label) || isVagueLabel(there.label!)) return `The line from ${a} to ${b} does not say what it is for yet`
  if (protocol && !said(there.technology)) return `The line from ${a} to ${b} says no protocol yet`
  return undefined
}

/** The first of several verdicts that fails. */
const first = (...verdicts: (() => Verdict)[]): Verdict => {
  for (const verdict of verdicts) {
    const why = verdict()
    if (why !== undefined) return why
  }
  return undefined
}

/** A line between two boxes of the module, found by their roles. */
function lineOf(ws: Workspace, from: ObjectMatch, to: ObjectMatch, protocol: boolean): Verdict {
  const [a, b] = [found(ws, from), found(ws, to)]
  if (!a) return missing(from)
  if (!b) return missing(to)
  return line(ws, a.id, b.id, protocol)
}

/** A box found by its role, with a technology and a description. */
function withWords(ws: Workspace, match: ObjectMatch): Verdict {
  const box = found(ws, match)
  return box ? wordsLacking(box) : missing(match)
}

/** The containers of Ride Platform whose name one before them has, loosely: the copies. */
function copiesOf(ws: Workspace) {
  const parts = platformParts(ws).filter((o) => o.kind === 'container')
  return parts.filter((one, at) => parts.slice(0, at).some((other) => sameName(other.name, one.name)))
}

/** A container drawn twice in Ride Platform; why that is not done. */
function copied(ws: Workspace): Verdict {
  const copy = copiesOf(ws)[0]
  return copy && `There are two boxes called ${copy.name} in Ride Platform: one was there already, so delete the copy`
}

/** "Do it for me" of a step that asks for lines: the copies go first. */
const withoutCopies = (keys: readonly LineKey[]) =>
  part((plan) => {
    const copies = copiesOf(plan.state).map((o) => o.id)
    if (copies.length > 0) plan.do({ type: 'objectsRemoved', objects: copies })
    lines(plan, keys)
  })

// Checks.

const opened = stateCheck('opened', 'Open Ride Platform', (ws, nav) => {
  const platform = found(ws, PLATFORM)
  if (!platform) return 'There is no software system Ride Platform yet'
  return nav.view === inside(platform.id) ? undefined : 'Ride Platform is not open yet: open it from its card'
})

const peopleUseApps = stateCheck('people-use-apps', 'Connect each person to the app they use', (ws) =>
  first(
    () => copied(ws),
    () => lineOf(ws, RIDER, RIDER_APP, false),
    () => lineOf(ws, TECHNICIAN, OPS_CONSOLE, false),
    () => lineOf(ws, AGENT, OPS_CONSOLE, false),
  ),
)

const appsCallApi = stateCheck('apps-call-api', 'Both apps talk to the Ride API, with a protocol; all three say their technology and what they do', (ws) =>
  first(
    () => lineOf(ws, RIDER_APP, RIDE_API, true),
    () => lineOf(ws, OPS_CONSOLE, RIDE_API, true),
    () => withWords(ws, RIDER_APP),
    () => withWords(ws, OPS_CONSOLE),
    () => withWords(ws, RIDE_API),
  ),
)

const archiveInside = stateCheck('archive-inside', 'Add the Trip Archive inside Ride Platform; it and the Ride Store say their technology and what they hold', (ws) => {
  const archive = tripArchive(ws)
  if (!archive) return 'There is no Trip Archive in Ride Platform yet'
  return copied(ws) ?? wordsLacking(archive) ?? withWords(ws, RIDE_STORE)
})

const apiWritesData = stateCheck('api-writes-data', 'The Ride API writes to both, with a protocol', (ws) => {
  const api = found(ws, RIDE_API)
  if (!api) return missing(RIDE_API)
  return first(
    () => lineOf(ws, RIDE_API, RIDE_STORE, true),
    () => line(ws, api.id, tripArchive(ws)?.id, true),
  )
})

/** The issue's check: every line of the System Context goes on to a container of Ride Platform. */
const continues = stateCheck('continues', 'Every line of the System Context goes on to a container, and each line to another system says its protocol', (ws) => {
  const platform = found(ws, PLATFORM)
  if (!platform) return 'There is no software system Ride Platform yet'
  const parts = new Set(platformParts(ws).map((o) => o.id))
  const outside = [...new Set(ws.model.connections.flatMap((c) => (c.from === platform.id ? [c.to] : c.to === platform.id ? [c.from] : [])))].filter((id) => !parts.has(id))
  if (outside.length === 0) return 'Ride Platform has no lines to people or other systems yet: its System Context comes first'
  for (const id of outside) {
    const there = ws.model.connections.filter((c) => (c.from === id && parts.has(c.to)) || (c.to === id && parts.has(c.from)))
    if (there.length === 0) return `${nameOf(ws, id)} is connected to Ride Platform, but to none of its containers yet`
    const person = ws.model.objects.find((o) => o.id === id)?.kind === 'person'
    const bare = person ? undefined : there.find((c) => !said(c.technology))
    if (bare) return `The line from ${nameOf(ws, bare.from)} to ${nameOf(ws, bare.to)} says no protocol yet: every line to another system crosses a network`
  }
  return undefined
})

const noPolling = stateCheck('no-polling', 'The Smart Lock no longer asks the Ride API for its commands', (ws) => {
  const lock = found(ws, SMART_LOCK)
  const api = found(ws, RIDE_API)
  if (!lock) return missing(SMART_LOCK)
  if (!api) return missing(RIDE_API)
  const asking = linesBetween(ws, lock.id, api.id)[0]
  return asking ? `The Smart Lock still has a line to ${api.name}: asking every 2 seconds from 1500 bikes is 750 requests a second` : undefined
})

const gatewayBetween = stateCheck('gateway', 'The locks talk only to a Lock Gateway, both ways, and the gateway records their state', (ws) => {
  const gateway = found(ws, LOCK_GATEWAY)
  const lock = found(ws, SMART_LOCK)
  if (!gateway) return 'There is no Lock Gateway in Ride Platform yet'
  if (!lock) return missing(SMART_LOCK)
  const other = ws.model.connections.find((c) => (c.from === lock.id || c.to === lock.id) && c.from !== gateway.id && c.to !== gateway.id)
  if (other) return `${nameOf(ws, other.from === lock.id ? other.to : other.from)} still talks to the Smart Lock itself: only the Lock Gateway should`
  return first(
    () => wordsLacking(gateway),
    () => line(ws, gateway.id, lock.id, true),
    () => line(ws, lock.id, gateway.id, true),
    () => lineOf(ws, LOCK_GATEWAY, RIDE_STORE, true),
  )
})

const throughTopic = stateCheck('topic', 'Unlock requests go through the topic lock-events: the Ride API publishes, the gateway subscribes', (ws) => {
  const topic = lockTopic(ws)
  const api = found(ws, RIDE_API)
  const gateway = found(ws, LOCK_GATEWAY)
  if (!topic) return 'There is no topic for the unlock requests in Ride Platform yet'
  if (!api) return missing(RIDE_API)
  if (!gateway) return 'There is no Lock Gateway in Ride Platform yet'
  return first(
    () => wordsLacking(topic),
    () => line(ws, api.id, topic.id, true),
    () => line(ws, gateway.id, topic.id, true) && line(ws, topic.id, gateway.id, true),
  )
})

const noMachines = stateCheck('no-machines', 'No load balancer, cluster or server among the containers', (ws) => {
  const platform = found(ws, PLATFORM)
  if (!platform) return 'There is no software system Ride Platform yet'
  for (const part of partsOf(ws, platform.id)) {
    if (part.kind === 'deploymentNode' || part.kind === 'infrastructureNode') return `${part.name} is a node: it belongs on a deployment view`
    if (MACHINE.test(part.name) || MACHINE.test(part.technology ?? '')) return `${part.name} says where things run, not what runs: keep it for the deployment view`
  }
  const node = ruleHints(ws, C4_RULES, 'c4.deployment-only').find((hint) => hint.view === inside(platform.id))
  return node?.message
})

// Seeds and solutions.

/** The machines of the last fix step, as somebody added them to the container view. */
export const MACHINES = [
  { name: 'Load Balancer', technology: 'Managed load balancer', description: 'Spreads the requests of the apps over copies of the Ride API.', at: at(1, 0) },
  { name: 'Kubernetes Cluster', technology: 'Managed Kubernetes', description: 'Runs the Ride API and the Lock Gateway.', at: at(0, 1) },
] as const

/** A container a seed adds inside a box, at a place, unless one of its name is there; its id. */
function seedPart(plan: Plan, parent: string, name: string, details: ObjectDetails, place: Point): string | undefined {
  const view = inside(parent)
  const there = findObjects(plan.state, { kind: 'container', name }).find((o) => o.parent === parent)
  if (there) {
    if (!shownOn(plan.state, view, there.id)) plan.do({ type: 'objectPlaced', view, object: there.id, at: place })
    return there.id
  }
  const before = new Set(plan.state.model.objects.map((o) => o.id))
  plan.do({ type: 'objectAdded', view, kind: 'container', name, details, at: place })
  const made = plan.state.model.objects.find((o) => !before.has(o.id))?.id
  const put = made === undefined ? undefined : plan.state.views.find((v) => v.id === view)?.positions[made]
  if (made !== undefined && put && (put.x !== place.x || put.y !== place.y)) plan.do({ type: 'objectsMoved', view, moves: [{ object: made, to: place }] })
  return made
}

/** The fault of the last fix step: a load balancer and a cluster drawn as containers of Ride Platform. */
export const machinesSeed = part((plan) => {
  const platform = ensureBox(plan, 'ridePlatform')
  const app = ensureBox(plan, 'riderApp')
  const api = ensureBox(plan, 'rideApi')
  if (platform === undefined) return
  const [balancer, cluster] = MACHINES.map((m) => seedPart(plan, platform, m.name, { technology: m.technology, description: m.description }, m.at))
  const connect = (from: string | undefined, to: string | undefined, label: string, technology: string) => {
    if (from === undefined || to === undefined || plan.state.model.connections.some((c) => c.from === from && c.to === to)) return
    plan.do({ type: 'connected', view: inside(platform), from, to, label, technology })
  }
  connect(app, balancer, 'Sends its requests through', 'HTTPS')
  connect(balancer, api, 'Forwards requests to', 'HTTPS')
  connect(cluster, api, 'Runs copies of', 'Kubernetes API')
})

const lines = (plan: Plan, keys: readonly LineKey[]) => keys.forEach((key) => ensureLine(plan, key))

export default {
  id: 'containers',
  title: 'Containers',
  steps: [
    { kind: 'read', id: 'containers-question', title: 'What is it made of?', text: say('containers-question') },
    {
      kind: 'do',
      id: 'containers-open',
      title: 'Open Ride Platform',
      text: say('containers-open'),
      hints: ['On the Overview, select the card of Ride Platform: Open is the first button over it.', 'The breadcrumb over the canvas then says Overview, then Ride Platform.'],
      showMe: ['breadcrumb'],
      checks: [opened],
      solve: part((plan) => void ensureBox(plan, 'ridePlatform')),
      nav: (ws) => ({ view: inside(boxId(ws, 'ridePlatform') ?? '') }),
    },
    {
      kind: 'do',
      id: 'containers-apps',
      title: 'The apps and the API',
      text: say('containers-apps'),
      hints: [
        'Nothing to add here: the three are inside Ride Platform. Only lines to draw and to mend.',
        'Drag from the edge of the Support Agent to the Ops Console to draw a line. A double-click on the label of a line opens its form, which takes a technology.',
        'A label reads as a sentence from one box to the other: Rider, finds and unlocks bikes with, Rider App.',
      ],
      checks: [peopleUseApps, appsCallApi],
      solve: withoutCopies(['riderUsesApp', 'technicianUsesConsole', 'agentUsesConsole', 'appCallsApi', 'consoleCallsApi']),
    },
    {
      kind: 'do',
      id: 'containers-data',
      title: 'Where the data lives',
      text: say('containers-data'),
      showMe: ['add-shape'],
      hints: ['For a data store, the description says what it holds: riders, bikes, stations and trips.', 'The archive is a container too: its technology is an object storage bucket of Parquet files.'],
      checks: [archiveInside, apiWritesData],
      solve: withoutCopies(['apiStores', 'apiArchives']),
    },
    {
      kind: 'do',
      id: 'containers-neighbours',
      title: 'The lines go on',
      text: say('containers-neighbours'),
      hints: [
        'Draw from the Rider App to the Map Service and from the Journey Planner to the Ride API. The lines from the Ride API to the Payment Provider and to Push & SMS are there already.',
        'A line to another system crosses a network: its technology is the protocol, HTTPS or HTTPS/JSON. Every one of the four needs it.',
      ],
      checks: [continues],
      solve: inTurn(systemContext, part((plan) => lines(plan, ['appDrawsMap', 'apiCharges', 'apiNotifies', 'plannerReadsApi']))),
    },
    {
      kind: 'fix',
      id: 'containers-polling',
      title: 'The locks keep asking',
      text: say('containers-polling'),
      hints: [
        'Delete the line from the Smart Lock to the Ride API: select it and press Delete.',
        'Add the Lock Gateway (Go, MQTT) and lock-events (MQTT topic) as containers, each with a line about its job.',
        'Lines: Ride API to lock-events, Lock Gateway to lock-events, Lock Gateway to the Smart Lock and back, Lock Gateway to the Ride Store. Each says its protocol: MQTT, or SQL to the store.',
      ],
      seed: pollingSeed,
      checks: [noPolling, gatewayBetween, throughTopic],
      solve: part((plan) => {
        const lock = ensureBox(plan, 'smartLock')
        const gateway = ensureBox(plan, 'lockGateway')
        const stray = plan.state.model.connections.filter((c) => (c.from === lock || c.to === lock) && c.from !== gateway && c.to !== gateway).map((c) => c.id)
        if (stray.length > 0) plan.do({ type: 'connectionsRemoved', connections: stray })
        lines(plan, ['apiPublishes', 'gatewaySubscribes', 'gatewayCommands', 'lockReports', 'gatewayRecords'])
      }),
    },
    {
      kind: 'quiz',
      id: 'containers-yours',
      title: 'Inside or outside?',
      text: say('containers-yours'),
      quiz: {
        type: 'choose',
        question: 'Why is the Ops Console a container of Ride Platform, while the Map Service is a system of its own?',
        options: [
          {
            id: 'paged',
            text: "When the Ops Console breaks, Bike Share's on-call engineer is paged and Bike Share's next release ships the fix; when the Map Service breaks, its makers fix it and Bike Share waits",
            right: true,
            why: 'Right. Ask who is paged and whose release ships the fix. Since the fork, every change to the Ops Console goes out with Bike Share\'s own releases. A fault in the maps is another company\'s to find and mend, on their schedule.',
          },
          {
            id: 'own-code',
            text: "The Ops Console holds more of Bike Share's own code",
            right: false,
            why: 'Perhaps not: most of its lines may still be the template\'s. Counting lines settles nothing; who ships the next change does.',
          },
          { id: 'price', text: 'The Map Service costs money for every map it draws', right: false, why: 'The Ops Console costs money too, in the time of the people who keep the fork. What a thing costs does not move it in or out.' },
          {
            id: 'borrowed',
            text: "Whatever began as somebody else's code is a system of its own",
            right: false,
            why: 'Then the Ops Console would be outside, and so would every app built on a framework. Once Bike Share keeps the fork and ships it, it is a part of Ride Platform.',
          },
        ],
      },
    },
    {
      kind: 'fix',
      id: 'containers-machines',
      title: 'Keep the machines off',
      text: say('containers-machines'),
      hints: ['Select the Load Balancer and the Kubernetes Cluster and delete them: their lines go with them.'],
      seed: machinesSeed,
      checks: [noMachines],
      solve: part((plan) => {
        const platform = boxId(plan.state, 'ridePlatform')
        if (platform === undefined) return
        const machines = partsOf(plan.state, platform).filter(
          (o) => o.kind === 'deploymentNode' || o.kind === 'infrastructureNode' || MACHINE.test(o.name) || MACHINE.test(o.technology ?? ''),
        )
        if (machines.length > 0) plan.do({ type: 'objectsRemoved', objects: machines.map((o) => o.id) })
        const nodes = ruleHints(plan.state, C4_RULES, 'c4.deployment-only').filter((hint) => hint.view === inside(platform)).map((hint) => hint.element.id)
        if (nodes.length > 0) plan.do({ type: 'cardsRemoved', view: inside(platform), objects: nodes })
      }),
    },
    { kind: 'read', id: 'containers-skip', title: 'When to skip it', text: say('containers-skip') },
  ],
  remember: [
    '- A container is a part of the system that runs, or keeps data: an app, a program on a server, a schema, a bucket, a topic. Docker plays no part in it.',
    '- Every container says its technology and its job; every line between two processes says how they talk.',
    '- Ask who is paged when it breaks and whose release ships the fix: your team means a container, even where the code began elsewhere; another company means a system of its own.',
    '- Load balancers, clusters and servers wait for the deployment view.',
    '- In Drillgram, opening a software system shows its container view, with its neighbours around the frame.',
  ].join('\n'),
} satisfies Module
