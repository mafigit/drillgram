import { ROOT_VIEW_ID, boxesAround, deploymentsOf, isDeploymentNode, isInfrastructureNode, sameName, solution as plain, stateCheck } from '@drillgram/model'
import type { Module, ModelObject, Plan, Solution, Verdict, View, Workspace } from '@drillgram/model'
import { BOXES, DECISIONS, DEVELOPMENT, DEVICE_NODE, LIVE, asDevice, at, boxId, clearOfFrames, deploy, ensureBox, ensureDecision, ensureLine, ensureNamedView } from '../bikeShare'
import type { BoxKey } from '../bikeShare'
import markdown from './m10.md?raw'
import { stepTexts } from '../lesson'

// Module 10 of the C4 course, where it runs (Tutorial 9/11): one deployment view per environment,
// nodes inside nodes, infrastructure nodes, instances, a count, an outside system placed whole as one
// instance, a device the key explains, and the decision behind the lock simulator. Its answer
// is `development` and `live` of parts.ts, split into steps; its text is in m10.md.

const t = stepTexts(markdown)

/** A step's changes, then the cards its new parts grew a frame over moved clear (as parts.ts). */
const step = (build: (plan: Plan) => void): Solution =>
  plain((plan) => {
    build(plan)
    clearOfFrames(plan)
  })
const boxes = (plan: Plan, keys: readonly BoxKey[]) => keys.forEach((key) => ensureBox(plan, key))

/** What an environment's view may be called, loosely. */
export const DEVELOPMENT_NAMES = [DEVELOPMENT, 'Dev', 'Local', 'Local development'] as const
export const LIVE_NAMES = [LIVE, 'Production', 'Prod'] as const

/** The containers each environment runs: the lock firmware only on bikes, so not in Development. */
export const RUNS_IN_DEVELOPMENT: readonly BoxKey[] = ['rideApi', 'lockGateway', 'rideStore', 'lockEvents', 'riderApp', 'opsConsole']
export const RUNS_IN_LIVE: readonly BoxKey[] = ['riderApp', 'opsConsole', 'rideApi', 'lockGateway', 'rideStore', 'lockEvents', 'tripArchive', 'smartLock']

/** A box and the boxes it stands in, itself first. */
function upFrom(ws: Workspace, id: string): ModelObject[] {
  const self = ws.model.objects.find((o) => o.id === id)
  return self ? [self, ...boxesAround(ws, id).reverse()] : []
}

/** The added view of the Overview for an environment, by any of its names. */
export function environmentView(ws: Workspace, names: readonly string[]): View | undefined {
  return ws.views.find((v) => v.scope === undefined && v.name !== undefined && !v.flow && v.context === undefined && v.interaction === undefined && sameName(v.name, names))
}

/**
 * The view of the environment a node belongs to: the added view its outermost deployment node
 * stands on (an infrastructure node belongs where the node around it does). None for a node on
 * no environment's view.
 */
export function environmentOfNode(ws: Workspace, nodeId: string): string | undefined {
  const chain = upFrom(ws, nodeId)
  const top = chain.at(-1)
  if (!top || !(isDeploymentNode(top) || isInfrastructureNode(top))) return undefined
  return ws.views.find((v) => v.scope === undefined && v.name !== undefined && !v.flow && Object.hasOwn(v.positions, top.id))?.id
}

/** The nodes of an environment, at any depth. */
export function nodesOf(ws: Workspace, viewId: string): ModelObject[] {
  return ws.model.objects.filter((o) => (isDeploymentNode(o) || isInfrastructureNode(o)) && environmentOfNode(ws, o.id) === viewId)
}

/** Whether a container or system runs in an environment: deployed in one of its nodes. */
export function runsIn(ws: Workspace, objectId: string, viewId: string): boolean {
  return deploymentsOf(ws, objectId).some((node) => environmentOfNode(ws, node) === viewId)
}

/** How many deployment nodes deep the deepest node of an environment stands. */
function depthOf(ws: Workspace, viewId: string): number {
  return Math.max(0, ...nodesOf(ws, viewId).filter(isDeploymentNode).map((node) => upFrom(ws, node.id).filter(isDeploymentNode).length))
}

/** The highest number a count of instances says: "2..6" is 6. */
const most = (count: string | undefined) => Math.max(0, ...(count ?? '').split(/[^0-9]+/).filter(Boolean).map(Number))

const nameOf = (ws: Workspace, key: BoxKey) => ws.model.objects.find((o) => o.id === boxId(ws, key))?.name
const missingIn = (ws: Workspace, viewId: string, keys: readonly BoxKey[]) =>
  keys.filter((key) => {
    const id = boxId(ws, key)
    return id === undefined || !runsIn(ws, id, viewId)
  })

/** A node of an environment by its name or its technology. */
const nodeLike = (ws: Workspace, viewId: string, pattern: RegExp) => nodesOf(ws, viewId).filter((o) => pattern.test(o.name) || pattern.test(o.technology ?? ''))

const SIMULATOR = /simulat|fake lock|mock lock/i
/** A node that passes messages on: the broker of an environment. */
const BROKER = /broker|mqtt|mosquitto/i

/**
 * Why Development has no lock simulator the step asks for; nothing when it has. It is a node (the
 * step asks for an infrastructure node; a deployment node that runs it is taken too) somewhere in
 * Development's nodes, and it talks to the broker. A container in its place is said to be the
 * wrong kind, with why, rather than not found.
 */
function simulatorWired(ws: Workspace, view: View): Verdict {
  const found = ws.model.objects.filter((o) => SIMULATOR.test(o.name) && (environmentOfNode(ws, o.id) === view.id || runsIn(ws, o.id, view.id)))
  if (found.length === 0) return 'Development has no lock simulator yet'
  const sim = found.find((o) => isInfrastructureNode(o) || isDeploymentNode(o))
  if (!sim) return `${found[0]!.name} is drawn as a ${found[0]!.kind === 'container' ? 'container' : 'box of another kind'}: no release of Ride Platform ships it, so change its kind to an infrastructure node (Change kind… in the card's More actions)`
  const brokers = new Set(nodeLike(ws, view.id, BROKER).map((o) => o.id))
  const talks = ws.model.connections.some((c) => (c.from === sim.id && brokers.has(c.to)) || (c.to === sim.id && brokers.has(c.from)))
  return talks ? undefined : `${sim.name} does not talk to the broker yet: connect them, saying what it does`
}

/** An environment's view, or why there is none. */
function inEnvironment(names: readonly string[], test: (ws: Workspace, view: View) => Verdict): (ws: Workspace) => Verdict {
  return (ws) => {
    const view = environmentView(ws, names)
    return view ? test(ws, view) : `There is no view "${names[0]}" on the Overview yet`
  }
}

// Development.

const devNodes = step((plan) => {
  ensureNamedView(plan, DEVELOPMENT)
  boxes(plan, ['devWorkstation', 'docker', 'testPhone', 'workshopTablet', 'devPostgres', 'devBroker'])
})

const devInstances = step((plan) => {
  deploy(plan, 'docker', 'rideApi', at(0, 0))
  deploy(plan, 'docker', 'lockGateway', at(2, 0))
  deploy(plan, 'devPostgres', 'rideStore')
  deploy(plan, 'devBroker', 'lockEvents')
  deploy(plan, 'testPhone', 'riderApp')
  deploy(plan, 'workshopTablet', 'opsConsole')
})

const simulator = step((plan) => {
  const sim = ensureBox(plan, 'lockSimulator')
  ensureLine(plan, 'simulatorAnswers')
  ensureDecision(plan, 'lockSimulator')
  // Recorded before the simulator was there, it is linked to nothing yet.
  const recorded = plan.state.decisions?.find((d) => d.title === DECISIONS.lockSimulator.title)
  if (sim !== undefined && recorded && !(recorded.boxes ?? []).includes(sim)) plan.do({ type: 'decisionLinked', number: recorded.number, boxes: [sim] })
})

// Live.

const liveNodes = step((plan) => {
  ensureNamedView(plan, LIVE)
  boxes(plan, ['ridersPhone', 'cloudRegion', 'bike', 'paymentNetwork', 'dns', 'loadBalancer', 'cdn', 'kubernetes', 'livePostgres', 'liveBroker', 'objectStorage', 'rideApiPod', 'lockGatewayPod'])
  ensureLine(plan, 'dnsPoints')
  ensureLine(plan, 'balancerForwards')
})

const liveInstances = step((plan) => {
  deploy(plan, 'ridersPhone', 'riderApp')
  deploy(plan, 'cdn', 'opsConsole')
  deploy(plan, 'rideApiPod', 'rideApi')
  deploy(plan, 'lockGatewayPod', 'lockGateway')
  deploy(plan, 'livePostgres', 'rideStore')
  deploy(plan, 'liveBroker', 'lockEvents')
  deploy(plan, 'objectStorage', 'tripArchive')
  deploy(plan, 'bike', 'smartLock')
  deploy(plan, 'paymentNetwork', 'paymentProvider')
  asDevice(plan, 'bike')
  if (!(plan.state.key?.meanings?.[DEVICE_NODE.entry] ?? '').trim()) plan.do({ type: 'keyMeaningSet', entry: DEVICE_NODE.entry, label: DEVICE_NODE.label, meaning: DEVICE_NODE.meaning })
})

/** The parts of a box that run in a node of an environment: none when it is placed whole. */
const partsPlaced = (ws: Workspace, id: string) => ws.model.objects.filter((o) => o.parent === id && deploymentsOf(ws, o.id).length > 0)

/** The node of an environment that stands for the bikes. */
const bikeNode = (ws: Workspace, viewId: string) => nodeLike(ws, viewId, /\bbikes?\b/i).find(isDeploymentNode)

export default {
  id: 'where-it-runs',
  title: 'Where it runs',
  steps: [
    { kind: 'read', id: 'where-question', title: 'Where does it run?', text: t('where-question') },
    {
      kind: 'do',
      id: 'where-dev-nodes',
      title: 'A workstation per developer',
      text: t('where-dev-nodes'),
      showMe: ['views'],
      hints: [
        'The plus beside the view tabs adds a view of the Overview: name it Development and untick Start with the cards of this view.',
        'Add the Dev Workstation as a Deployment Node, select it and press Open in the bar over it (or the magnifier at the top left of its card), and add Docker there. Inside Docker go ride-db and broker; the Test Phone and the Workshop Tablet stand beside the workstation.',
      ],
      checks: [
        stateCheck('dev-view', 'Add a view Development to the Overview', inEnvironment(DEVELOPMENT_NAMES, () => undefined)),
        stateCheck('dev-depth', 'Nest the nodes three deep: machine, Docker, database server', inEnvironment(DEVELOPMENT_NAMES, (ws, view) => {
          const depth = depthOf(ws, view.id)
          return depth >= 3 ? undefined : depth === 0 ? 'Development has no deployment node yet' : `The nodes of Development stand ${depth} deep; a server inside Docker inside the machine is three`
        })),
      ],
      solve: devNodes,
      nav: (ws) => ({ view: environmentView(ws, DEVELOPMENT_NAMES)?.id ?? ROOT_VIEW_ID }),
    },
    {
      kind: 'do',
      id: 'where-dev-instances',
      title: 'Containers in their nodes',
      text: t('where-dev-instances'),
      showMe: ['add-existing'],
      hints: [
        'Open Docker with the magnifier at the top left of its card, then Add existing object and pick the Ride API. It is the same container, now an instance in Docker.',
        'The Rider App goes on the Test Phone, the Ops Console on the Workshop Tablet. The Payment Provider and the Smart Lock go nowhere in Development.',
      ],
      checks: [
        stateCheck('dev-placed', 'Place each container that runs in Development, and neither the firmware nor the payments there', inEnvironment(DEVELOPMENT_NAMES, (ws, view) => {
          const missing = missingIn(ws, view.id, RUNS_IN_DEVELOPMENT)
          if (missing.length > 0) return `${missing.map((key) => nameOf(ws, key) ?? BOXES[key].name).join(', ')} ${missing.length === 1 ? 'runs' : 'run'} in no node of Development yet`
          const lock = boxId(ws, 'smartLock')
          if (lock !== undefined && runsIn(ws, lock, view.id)) return 'The Smart Lock firmware runs on bikes, and no bike is part of Development'
          const provider = boxId(ws, 'paymentProvider')
          return provider !== undefined && runsIn(ws, provider, view.id) ? 'Development books every test ride as paid: the Payment Provider runs nowhere there' : undefined
        })),
      ],
      solve: devInstances,
    },
    {
      kind: 'do',
      id: 'where-simulator',
      title: 'A stand-in for the locks',
      text: t('where-simulator'),
      showMe: ['model-views'],
      hints: [
        'Open Docker, add the Lock Simulator with Add shape as an Infrastructure Node, and drag a line from it to the broker that says what it does.',
        'With the Lock Simulator selected, New decision in Decisions is about it from the start. Write the reasons in Context and the choice in Decision.',
      ],
      checks: [
        stateCheck('simulator', 'Add a lock simulator to Docker as an infrastructure node, talking to the broker', inEnvironment(DEVELOPMENT_NAMES, simulatorWired)),
        stateCheck('simulator-decision', 'Record why, in a decision linked to the simulator', (ws) => {
          const sims = new Set(ws.model.objects.filter((o) => SIMULATOR.test(o.name)).map((o) => o.id))
          const decision = (ws.decisions ?? []).find((d) => (d.boxes ?? []).some((id) => sims.has(id)))
          if (!decision) return 'No decision is linked to the lock simulator yet'
          return (decision.context ?? '').trim() === '' || (decision.decision ?? '').trim() === '' ? `"${decision.title}" says nothing yet of why or what was decided` : undefined
        }),
      ],
      solve: simulator,
      nav: () => ({ panel: 'decisions' }),
    },
    {
      kind: 'quiz',
      id: 'where-sort',
      title: 'Which environment?',
      text: t('where-sort'),
      quiz: {
        type: 'sort',
        question: 'Where does each one run?',
        groups: [
          { id: 'dev', name: 'Development only' },
          { id: 'live', name: 'Live only' },
          { id: 'both', name: 'Both' },
        ],
        cards: [
          { id: 'simulator', text: 'Lock Simulator', group: 'dev', why: 'It plays the locks for the tests of each workstation; in Live the real locks answer.' },
          { id: 'firmware', text: 'Smart Lock firmware', group: 'live', why: 'It runs inside the lock of a bike, and bikes are in Live alone.' },
          { id: 'api', text: 'Ride API', group: 'both', why: 'The same container runs in Docker on every workstation and in pods in the cloud.' },
          { id: 'provider', text: 'Payment Provider', group: 'live', why: 'Development books every test ride as paid; only Live charges cards, through the provider.' },
          { id: 'cdn', text: 'CDN', group: 'live', why: 'A developer opens the Ops Console from the dev server; the CDN serves its files to staff in Live.' },
          { id: 'store', text: 'Ride Store', group: 'both', why: 'The schema runs on postgres in Docker and on the managed database in Live: one container, two instances.' },
        ],
      },
    },
    {
      kind: 'do',
      id: 'where-live-nodes',
      title: 'The live nodes',
      text: t('where-live-nodes'),
      showMe: ['views'],
      hints: [
        'DNS and the Load Balancer are Infrastructure Nodes: you use them, you deploy nothing into them.',
        "A node's count goes in its form, as Instances: 2..6 for the Ride API Pod.",
      ],
      checks: [
        stateCheck('live-view', 'Add a view Live to the Overview', inEnvironment(LIVE_NAMES, () => undefined)),
        stateCheck('live-infrastructure', 'Draw DNS and the load balancer as infrastructure nodes that hold nothing', inEnvironment(LIVE_NAMES, (ws, view) => {
          for (const [what, pattern] of [['DNS', /\bdns\b/i], ['load balancer', /load ?balancer|\blb\b/i]] as const) {
            const found = nodeLike(ws, view.id, pattern)
            if (found.length === 0) return `Live has no ${what} yet`
            const wrong = found.find((o) => !isInfrastructureNode(o))
            if (wrong) return `${wrong.name} is a service you use, not a place you deploy to: make it an infrastructure node`
            const holding = found.find((o) => ws.model.objects.some((other) => other.parent === o.id))
            if (holding) return `${holding.name} holds something; an infrastructure node holds nothing`
          }
          return undefined
        })),
        stateCheck('live-count', 'Give a node that runs several times its count', inEnvironment(LIVE_NAMES, (ws, view) =>
          nodesOf(ws, view.id).some((o) => isDeploymentNode(o) && most(o.instances) > 1) ? undefined : 'No node of Live says it runs more than once')),
        stateCheck('live-depth', 'Nest the nodes three deep: region, cluster, pod', inEnvironment(LIVE_NAMES, (ws, view) => {
          const depth = depthOf(ws, view.id)
          return depth >= 3 ? undefined : `The nodes of Live stand ${depth} deep; a pod inside a cluster inside the region is three`
        })),
      ],
      solve: liveNodes,
      nav: (ws) => ({ view: environmentView(ws, LIVE_NAMES)?.id ?? ROOT_VIEW_ID }),
    },
    {
      kind: 'do',
      id: 'where-live-instances',
      title: 'Live instances and a device',
      text: t('where-live-instances'),
      showMe: ['add-existing', 'key'],
      hints: [
        'Open each node and add its container with Add existing object; the Smart Lock goes into the Bike.',
        'The Shape of the Bike is in its form, under the Network shapes: pick Device, then write what it means in the key of the Live view.',
      ],
      checks: [
        stateCheck('live-placed', 'Place each container that runs in Live, the firmware only on the bikes', inEnvironment(LIVE_NAMES, (ws, view) => {
          const missing = missingIn(ws, view.id, RUNS_IN_LIVE)
          if (missing.length > 0) return `${missing.map((key) => nameOf(ws, key) ?? BOXES[key].name).join(', ')} ${missing.length === 1 ? 'runs' : 'run'} in no node of Live yet`
          const provider = boxId(ws, 'paymentProvider')
          if (provider === undefined || !runsIn(ws, provider, view.id)) return 'The Payment Provider runs in no node of Live yet'
          const insides = partsPlaced(ws, provider)
          if (insides.length > 0) return `${insides[0]!.name} is a part of the Payment Provider: put the provider in whole, as one instance`
          const lock = boxId(ws, 'smartLock')!
          const elsewhere = deploymentsOf(ws, lock).map((node) => ws.model.objects.find((o) => o.id === node)!).find((node) => !/bike|lock/i.test(node.name))
          return elsewhere ? `The Smart Lock firmware runs on the bikes alone, not in ${elsewhere.name}` : undefined
        })),
        stateCheck('bike-device', 'Draw the Bike as a device, and say in the key what that shape means', inEnvironment(LIVE_NAMES, (ws, view) => {
          const bike = bikeNode(ws, view.id)
          if (!bike) return 'Live has no node for the bikes yet'
          if (bike.shape !== 'device') return `${bike.name} looks like every other node: give it the Device shape`
          return (ws.key?.meanings?.[`shape:${bike.kind}:device`] ?? '').trim() ? undefined : 'The key does not say yet what the Device shape means'
        })),
      ],
      solve: liveInstances,
    },
    {
      kind: 'quiz',
      id: 'where-traps',
      title: 'What goes on it?',
      text: t('where-traps'),
      quiz: {
        type: 'choose',
        question: 'Which of these are right for a deployment view?',
        options: [
          { id: 'one-env', text: 'One view per environment', right: true, why: 'A reader looks up one place at a time; Development and Live mixed on one view tell neither.' },
          { id: 'lb-node', text: 'A load balancer drawn as a deployment node with the Ride API inside it', right: false, why: 'Nothing is deployed into a load balancer: it is an infrastructure node, and the Ride API runs in its pods.' },
          { id: 'server-schema', text: 'The database server as the node, the schema as the container in it', right: true, why: 'The server is where it runs; the schema is what Bike Share deploys there.' },
          { id: 'their-servers', text: "The Payment Provider's own servers, drawn inside the Payment Network", right: false, why: 'Those machines are the provider\'s to change, and we could not keep them right; the provider goes in whole, as one instance that shows nothing of its inside.' },
          { id: 'components', text: 'The components of the Ride API, each in a pod', right: false, why: 'Components run inside their container; only containers and systems are placed in nodes.' },
        ],
      },
    },
    { kind: 'read', id: 'where-skip', title: 'When to skip it', text: t('where-skip') },
  ],
  remember: [
    'A deployment view shows one environment: nodes inside nodes, and the containers placed in them.',
    'Infrastructure nodes such as DNS or a load balancer are used, not deployed into: they hold nothing.',
    'An outside system goes in whole, as one instance whose inside is its owner\'s business; a count says how often a node runs.',
    'In Drillgram an added view of the Overview is an environment, and Add existing object puts the same container in a node as an instance.',
  ].join('\n'),
} satisfies Module
