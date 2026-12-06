import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView, sameName, solution as plain } from '@drillgram/model'
import type { Plan, Solution, TagGroup, View, Workspace } from '@drillgram/model'
import { BOXES, DEVELOPMENT, LIVE, OWNER, PERSONAL_DATA, UNLOCK_FLOW, asDevice, at, boxId, clearOfFrames, deploy, ensureBox, ensureDecision, ensureLine, ensureNamedView, flowOf, frame, inside, show, shownOn } from './bikeShare'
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

/** Module 5: Ride Platform's containers, the locks getting their commands pushed by the Lock Gateway. */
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

/** Module 10, development: a workstation per developer with Docker and a lock simulator, a real phone and tablet, no payments. */
export const development = solution((plan) => {
  ensureNamedView(plan, DEVELOPMENT)
  boxes(plan, ['devWorkstation', 'testPhone', 'workshopTablet', 'docker', 'devPostgres', 'devBroker', 'lockSimulator'])
  deploy(plan, 'docker', 'rideApi', at(0, 0))
  deploy(plan, 'docker', 'lockGateway', at(2, 0))
  deploy(plan, 'devPostgres', 'rideStore')
  deploy(plan, 'devBroker', 'lockEvents')
  deploy(plan, 'testPhone', 'riderApp')
  deploy(plan, 'workshopTablet', 'opsConsole')
  lines(plan, ['simulatorAnswers'])
  ensureDecision(plan, 'lockSimulator')
})

/** Module 10, live: the cloud region, nodes inside nodes, a pod that runs 2 to 6 times, and the bikes as devices. */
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
  asDevice(plan, 'bike')
})

/** Module 11: Bike Share's landscape, in a frame for each organisation. */
export const landscape = solution((plan) => {
  boxes(plan, ['taxAdviser', 'finance', 'supportDesk', 'fleetManagement', 'bikeTelemetry'])
  lines(plan, ['agentAnswers', 'deskLooksUp', 'technicianFleet', 'fleetReadsTelemetry', 'platformBooks', 'adviserFiles', 'deskCallsApi', 'apiSendsTakings'])
  frame(plan, ROOT_VIEW_ID, ['fleetTechnician', 'supportAgent', 'fleetManagement', 'ridePlatform', 'finance', 'bikeTelemetry', 'supportDesk'], 'Bike Share', 'Organisation')
  frame(plan, ROOT_VIEW_ID, ['journeyPlanner'], 'City', 'Organisation')
  frame(plan, ROOT_VIEW_ID, ['paymentProvider', 'mapService', 'pushSms', 'taxAdviser'], 'Vendors', 'Organisations')
})

/** Which team owns each container (module 12). */
export const OWNERS: Readonly<Record<string, readonly BoxKey[]>> = {
  'Ride team': ['riderApp', 'opsConsole', 'rideApi', 'lockGateway', 'tripArchive', 'rideStore', 'lockEvents', 'smartLock'],
  'IoT team': ['telemetryApi', 'telemetryStore', 'bikeTelemetryTopic'],
  'Fleet team': ['fleetApi', 'fleetStore'],
}

/** Module 12: Bike Telemetry a system of its own with a topic, every container's owner, the lock a device drawn as one box. */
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

/** The names a tag group of where personal data is kept may have (module 14). */
export const PERSONAL_DATA_NAMES: readonly string[] = [PERSONAL_DATA.group, 'Personal', 'Privacy', 'Rider data', 'Data protection', 'PII', 'GDPR']

/** The tag group that says where personal data is kept, by its name loosely; none yet. */
export const personalDataGroup = (ws: Workspace): TagGroup | undefined => ws.tags?.find((g) => sameName(g.name, PERSONAL_DATA_NAMES))

/** Whether a box has a tag of a group. */
export function taggedIn(ws: Workspace, id: string, group: TagGroup | undefined): boolean {
  const tags = ws.model.objects.find((o) => o.id === id)?.tags ?? []
  return group?.tags.some((tag) => tags.includes(tag.id)) ?? false
}

/** The names the payments squad's view of the Ride API may have (module 14). */
export const PAYING_NAMES: readonly string[] = ['Paying', 'Payment', 'Payments', 'Pay', 'Paying for a ride']
/** What a payment goes through, which the payments squad's view shows. */
export const PAYING_PARTS: readonly BoxKey[] = ['rideHandlers', 'pricing', 'paymentAdapter', 'auditLog', 'notifier']

/** The payments squad's view of the Ride API, by its name loosely; none yet. */
export function payingView(ws: Workspace): View | undefined {
  const api = boxId(ws, 'rideApi')
  return api === undefined ? undefined : ws.views.find((v) => v.scope === api && v.name !== undefined && !v.flow && !v.interaction && sameName(v.name, PAYING_NAMES))
}

/**
 * The cards on a view inside a box that reach only its frame now: a part of the box has a line to
 * them, but none of the parts on this view. A part left off takes such neighbours' lines with it,
 * and the editor draws them to the frame, in red.
 */
export function hangingOn(ws: Workspace, viewId: string, scope: string): string[] {
  const view = openView(ws, viewId).views.find((v) => v.id === viewId)
  if (!view) return []
  const placed = new Set(Object.keys(view.positions))
  const parts = new Set(ws.model.objects.filter((o) => o.parent === scope).map((o) => o.id))
  // An end as the view shows it: itself, or the box it stands in that has a card here.
  const shownAs = (id: string | undefined): string | undefined => {
    let at = id
    while (at !== undefined && !placed.has(at)) at = ws.model.objects.find((o) => o.id === at)?.parent
    return at
  }
  const partsReaching = (card: string) =>
    ws.model.connections.flatMap((c) => (parts.has(c.from) && shownAs(c.to) === card ? [c.from] : parts.has(c.to) && shownAs(c.from) === card ? [c.to] : []))
  return [...placed].filter((card) => {
    if (parts.has(card) || card === scope) return false
    const reaching = partsReaching(card)
    return reaching.length > 0 && !reaching.some((part) => placed.has(part))
  })
}

/** Module 14: where riders' personal data is kept, as tags of a group of its own (a perspective). */
export const personalData = solution((plan) => {
  for (const key of PERSONAL_DATA.boxes) {
    const id = ensureBox(plan, key)
    const group = personalDataGroup(plan.state)
    if (id !== undefined && !taggedIn(plan.state, id, group)) plan.do({ type: 'objectTagged', object: id, group: group?.name ?? PERSONAL_DATA.group, tag: PERSONAL_DATA.tag })
  }
})

/** Module 14: the payments squad's view of the Ride API, a copy of its first with Unlock Service left off, and what only it reached there. */
export const paying = solution((plan) => {
  const api = ensureBox(plan, 'rideApi')
  if (api === undefined) return
  if (!payingView(plan.state)) plan.do({ type: 'viewAdded', view: inside(api), name: PAYING_NAMES[0]!, copy: true })
  const view = payingView(plan.state)!.id
  for (const key of PAYING_PARTS) show(plan, view, key, BOXES[key].at)
  // Unlock Service is named in the view's note: a view built from empty shows it first, to leave it off.
  const unlock = ensureBox(plan, 'unlockService')
  const noted = () => openView(plan.state, view).views.find((v) => v.id === view)?.leftOff ?? []
  if (unlock !== undefined && !noted().includes(unlock)) {
    if (!shownOn(plan.state, view, unlock)) plan.do({ type: 'objectPlaced', view, object: unlock, at: BOXES.unlockService.at })
    plan.do({ type: 'cardsLeftOff', view, objects: [unlock] })
  }
  const hanging = hangingOn(plan.state, view, api)
  if (hanging.length > 0) plan.do({ type: 'cardsLeftOff', view, objects: hanging })
})

/** Module 14: why the locks get their commands pushed, as a decision record linked to the Lock Gateway. */
export const pushDecision = solution((plan) => {
  const gateway = boxId(plan.state, 'lockGateway')
  if (gateway !== undefined && plan.state.decisions?.some((d) => d.boxes?.includes(gateway))) return
  ensureDecision(plan, 'lockPush')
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
  14: [personalData, paying, pushDecision],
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

