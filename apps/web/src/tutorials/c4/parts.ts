import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, solution as plain } from '@drillgram/model'
import type { Plan, Solution, Workspace } from '@drillgram/model'
import { BOXES, DEVELOPMENT, LIVE, OWNER, UNLOCK_FLOW, at, boxId, clearOfFrames, deploy, ensureBox, ensureDecision, ensureLine, ensureNamedView, flowOf, frame, inside, show } from './bikeShare'
import type { BoxKey, LineKey } from './bikeShare'
import { START } from './seeds'

/** A part of the answer: its changes, then the cards its new parts grew a frame over moved clear. */
const solution = (build: (plan: Plan) => void): Solution => plain((plan) => {
  build(plan)
  clearOfFrames(plan)
})

// What each module of the C4 course adds to Bike Share's model, in the course's order: its
// answer, as solutions (Tutorial 6/11). A module's steps take their solutions from these, split as
// the steps need them; the boxes and lines themselves are in bikeShare.ts. Played one after the
// other from the course's start they give the whole model (`modelBefore`), which the tests check
// for valid views where no card stands on another.
//
// Not here: what a fix step's faults are (seeds.ts) and how a learner gets from them to the
// answer, which is each module's own (modules/).

const boxes = (plan: Plan, keys: readonly BoxKey[]) => keys.forEach((key) => ensureBox(plan, key))
const lines = (plan: Plan, keys: readonly LineKey[]) => keys.forEach((key) => ensureLine(plan, key))

/** Module 2, one vocabulary: the parts of the first sketch, each the kind of box it is, nested. */
export const nesting = solution((plan) => boxes(plan, ['ridePlatform', 'riderApp', 'opsConsole', 'rideApi', 'rideStore', 'smartLock', 'paymentProvider', 'pushSms']))

/** Module 3, the System Context: the people and the systems around Ride Platform, and its view. */
export const systemContext = solution((plan) => {
  boxes(plan, ['rider', 'fleetTechnician', 'supportAgent', 'ridePlatform', 'paymentProvider', 'mapService', 'pushSms', 'journeyPlanner'])
  lines(plan, ['riderRents', 'technicianChecks', 'agentLooksUp', 'platformCharges', 'platformMaps', 'platformNotifies', 'plannerReads'])
  const platform = boxId(plan.state, 'ridePlatform')
  if (platform !== undefined) plan.do({ type: 'contextViewAdded', object: platform })
})

/** Module 5: Ride Platform's containers, the locks speaking only to the Lock Gateway. */
export const containers = solution((plan) => {
  boxes(plan, ['riderApp', 'opsConsole', 'rideApi', 'lockGateway', 'tripArchive', 'rideStore', 'lockEvents', 'smartLock'])
  lines(plan, [
    'riderUsesApp', 'technicianUsesConsole', 'agentUsesConsole', 'appCallsApi', 'appDrawsMap', 'consoleCallsApi', 'apiStores', 'apiPublishes',
    'apiArchives', 'apiCharges', 'apiNotifies', 'plannerReadsApi', 'gatewaySubscribes', 'gatewayCommands', 'lockReports', 'gatewayRecords',
  ])
})

/** Module 6: Fleet Management's two containers, a program and its data. */
export const fleetContainers = solution((plan) => {
  boxes(plan, ['fleetManagement', 'fleetApi', 'fleetStore'])
  lines(plan, ['technicianPlans', 'fleetStores'])
})

/** Module 7: the Ride API's components. */
export const components = solution((plan) => {
  boxes(plan, ['rideHandlers', 'accounts', 'unlockService', 'pricing', 'paymentAdapter', 'auditLog', 'notifier'])
  lines(plan, [
    'handlersUnlock', 'handlersAccounts', 'handlersPrice', 'handlersPay', 'handlersNotify', 'unlockAudits', 'accountsAudit', 'paymentsAudit',
    'appCallsHandlers', 'consoleCallsHandlers', 'unlockPublishes', 'unlockStores', 'accountsRead', 'pricingReads', 'adapterCharges', 'notifierSends',
    'plannerReadsHandlers', 'handlersArchive',
  ])
})

/** Module 8: the tariffs inside Pricing, as a UML class diagram. */
export const code = solution((plan) => {
  boxes(plan, ['tariff', 'perMinuteTariff', 'dayPassTariff'])
  lines(plan, ['perMinuteIsTariff', 'dayPassIsTariff'])
  const pricing = boxId(plan.state, 'pricing')
  if (pricing !== undefined) plan.do({ type: 'viewNotationSet', view: inside(pricing), notation: 'umlClass' })
})

/** Module 9: the flow "Unlock a bike" inside Ride Platform, with its reply. */
export const unlockFlow = solution((plan) => {
  const platform = ensureBox(plan, 'ridePlatform')
  if (platform === undefined) return
  if (!flowOf(plan.state, platform, UNLOCK_FLOW.name)) plan.do({ type: 'flowAdded', view: inside(platform), name: UNLOCK_FLOW.name })
  const flow = flowOf(plan.state, platform, UNLOCK_FLOW.name)!
  for (const [key, place] of UNLOCK_FLOW.places) show(plan, flow.id, key, place)
  UNLOCK_FLOW.steps.forEach((step, at) => {
    const connection = ensureLine(plan, step.line)
    const now = flowOf(plan.state, platform, UNLOCK_FLOW.name)!.flow!.steps
    if (connection === undefined || now[at]?.connection === connection) return
    plan.do({
      type: 'flowStepAdded',
      view: flow.id,
      connection,
      text: step.text,
      ...('technology' in step && { technology: step.technology }),
      ...('reverse' in step && { reverse: step.reverse }),
    })
  })
})

/** Module 10, development: one machine with Docker, a lock simulator and the payment sandbox. */
export const development = solution((plan) => {
  ensureNamedView(plan, DEVELOPMENT)
  boxes(plan, ['developerMachine', 'paymentSandbox', 'docker', 'phoneEmulator', 'devBrowser', 'devPostgres', 'devBroker', 'lockSimulator'])
  deploy(plan, 'docker', 'rideApi', at(0, 0))
  deploy(plan, 'docker', 'lockGateway', at(2, 0))
  deploy(plan, 'devPostgres', 'rideStore')
  deploy(plan, 'devBroker', 'lockEvents')
  deploy(plan, 'phoneEmulator', 'riderApp')
  deploy(plan, 'devBrowser', 'opsConsole')
  deploy(plan, 'paymentSandbox', 'paymentProvider')
  lines(plan, ['simulatorAnswers'])
  ensureDecision(plan, 'lockSimulator')
})

/** Module 10, live: the cloud region, nodes inside nodes, a pod that runs 2 to 6 times, and the bikes. */
export const live = solution((plan) => {
  ensureNamedView(plan, LIVE)
  boxes(plan, ['ridersPhone', 'cloudRegion', 'bike', 'paymentNetwork', 'dns', 'loadBalancer', 'cdn', 'kubernetes', 'livePostgres', 'liveBroker', 'objectStorage', 'rideApiPod', 'lockGatewayPod'])
  deploy(plan, 'ridersPhone', 'riderApp')
  deploy(plan, 'cdn', 'opsConsole')
  deploy(plan, 'rideApiPod', 'rideApi')
  deploy(plan, 'lockGatewayPod', 'lockGateway')
  deploy(plan, 'livePostgres', 'rideStore')
  deploy(plan, 'liveBroker', 'lockEvents')
  deploy(plan, 'objectStorage', 'tripArchive')
  deploy(plan, 'bike', 'smartLock')
  deploy(plan, 'paymentNetwork', 'paymentProvider')
  lines(plan, ['dnsPoints', 'balancerForwards'])
})

/** Module 11: Bike Share's landscape, in a frame for each organisation, and a phone line between two people. */
export const landscape = solution((plan) => {
  boxes(plan, ['financeClerk', 'finance', 'supportDesk', 'fleetManagement', 'bikeTelemetry'])
  lines(plan, ['riderCallsSupport', 'agentAnswers', 'deskLooksUp', 'technicianFleet', 'fleetReadsTelemetry', 'platformBooks', 'clerkBooks', 'deskCallsApi', 'apiSendsTakings'])
  frame(plan, ROOT_VIEW_ID, ['fleetTechnician', 'supportAgent', 'financeClerk', 'fleetManagement', 'ridePlatform', 'finance', 'bikeTelemetry', 'supportDesk'], 'Bike Share', 'Organisation')
  frame(plan, ROOT_VIEW_ID, ['journeyPlanner'], 'City', 'Organisation')
  frame(plan, ROOT_VIEW_ID, ['paymentProvider', 'mapService', 'pushSms'], 'Vendors', 'Organisations')
})

/** Which team owns each container (module 12). */
export const OWNERS: Readonly<Record<string, readonly BoxKey[]>> = {
  'Ride team': ['riderApp', 'opsConsole', 'rideApi', 'lockGateway', 'tripArchive', 'rideStore', 'lockEvents', 'smartLock'],
  'IoT team': ['telemetryApi', 'telemetryStore', 'bikeTelemetryTopic'],
  'Fleet team': ['fleetApi', 'fleetStore'],
}

/** Module 12: Bike Telemetry a system of its own with a topic, every container's owner, the lock an opaque device. */
export const teams = solution((plan) => {
  boxes(plan, ['bikeTelemetry', 'telemetryApi', 'telemetryStore', 'bikeTelemetryTopic'])
  lines(plan, ['lockSendsReadings', 'telemetrySubscribes', 'apiSubscribesLowBattery', 'telemetryStores', 'fleetAsksTelemetry', 'unlockSubscribesLowBattery'])
  const lock = ensureBox(plan, 'smartLock')
  const shown = plan.state.model.objects.find((o) => o.id === lock)
  if (shown && shown.shape !== 'device') plan.do({ type: 'objectEdited', object: shown.id, name: shown.name, details: { shape: 'device' } })
  for (const [tag, keys] of Object.entries(OWNERS)) {
    for (const key of keys) {
      const id = ensureBox(plan, key)
      const object = plan.state.model.objects.find((o) => o.id === id)
      const group = plan.state.tags?.find((g) => g.name === OWNER)
      const has = group?.tags.find((t) => t.name === tag)
      if (id !== undefined && !(has && object?.tags?.includes(has.id))) plan.do({ type: 'objectTagged', object: id, group: OWNER, tag })
    }
  }
})

/** Module 14: the Ride API split by feature, the cross-cutting Audit Log left off, and the decision why the locks go through the gateway. */
export const atScale = solution((plan) => {
  const api = ensureBox(plan, 'rideApi')
  if (api === undefined) return
  const named = (name: string) => plan.state.views.find((v) => v.scope === api && v.name === name && !v.flow)
  if (!named('Unlocking')) plan.do({ type: 'viewAdded', view: inside(api), name: 'Unlocking', copy: true })
  const unlocking = named('Unlocking')!.id
  const off = (['pricing', 'paymentAdapter', 'notifier', 'auditLog'] as const).map((key) => boxId(plan.state, key)).filter((id): id is string => id !== undefined)
  plan.do({ type: 'cardsLeftOff', view: unlocking, objects: off })
  if (!named('Paying')) plan.do({ type: 'viewAdded', view: inside(api), name: 'Paying', copy: false })
  const paying = named('Paying')!.id
  for (const key of ['rideHandlers', 'pricing', 'paymentAdapter', 'notifier'] as const) show(plan, paying, key, BOXES[key].at)
  ensureDecision(plan, 'gatewayOnly')
})

/**
 * What each module adds to the model, by its number; a module that adds nothing to it has none
 * (module 1 mends the first sketch, 4 and 13 change words and the key, 15 reviews another
 * company's diagram, 16 starts an empty workspace).
 */
export const MODEL_BY_MODULE: Readonly<Record<number, readonly Solution[]>> = {
  2: [nesting],
  3: [systemContext],
  5: [containers],
  6: [fleetContainers],
  7: [components],
  8: [code],
  9: [unlockFlow],
  10: [development, live],
  11: [landscape],
  12: [teams],
  14: [atScale],
}

/** Each solution played on the workspace it makes. */
export function played(ws: Workspace, solutions: readonly Solution[]): Workspace {
  return solutions.reduce((made, solve) => solve(made).reduce(applyEvent, made), ws)
}

/** The course's start with the model of every module before `module` (17: all of it). */
export function modelBefore(module: number): Workspace {
  const start = START.reduce(applyEvent, emptyWorkspace())
  return Object.entries(MODEL_BY_MODULE)
    .filter(([m]) => Number(m) < module)
    .sort(([a], [b]) => Number(a) - Number(b))
    .reduce((ws, [, solutions]) => played(ws, solutions), start)
}

