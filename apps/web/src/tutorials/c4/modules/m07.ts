import { findObject, isVagueLabel, stateCheck } from '@drillgram/model'
import type { Module, ObjectMatch, Verdict, Workspace } from '@drillgram/model'
import { boxId, ensureBox, ensureLine, inside } from '../bikeShare'
import type { BoxKey, LineKey } from '../bikeShare'
import { inTurn, nameOf, part, partsOf, role, said, stepTexts, wordsLacking } from '../lesson'
import { RIDE_API } from './m05'
import text from './m07.md?raw'

// Module 7 of the C4 course: the components of the Ride API, each named as its Go package. Each step's
// text is in m07.md; the boxes and lines come from bikeShare.ts.

const say = stepTexts(text)

const HANDLERS = role('rideHandlers', 'Handlers', 'HTTP Handlers', 'API Handlers', 'Ride Controller', 'Controllers')
const UNLOCK = role('unlockService', 'Unlocking', 'Unlocker', 'Unlock')
const ACCOUNTS = role('accounts', 'Account Service', 'Rider Accounts', 'Accounts Service')
const PRICING = role('pricing', 'Pricing Service', 'Prices', 'Price Calculator')
const PAYMENT = role('paymentAdapter', 'Payments Adapter', 'Payment Client', 'Payment Gateway Adapter', 'Payments')
const NOTIFIER = role('notifier', 'Notification Adapter', 'Notifications', 'Notification Service')
const AUDIT = role('auditLog', 'Audit', 'Audit Trail', 'Audit Logger')

const missing = (match: ObjectMatch) => `There is no component ${typeof match.name === 'string' ? match.name : (match.name?.[0] ?? '')} in the Ride API yet`

/** The components of the boxes asked for, each with its words; why not. */
function components(ws: Workspace, matches: readonly ObjectMatch[]): Verdict {
  for (const match of matches) {
    const found = findObject(ws, match)
    if (!found) return missing(match)
    const lacking = wordsLacking(found)
    if (lacking) return lacking
  }
  return undefined
}

/** A labelled line from one component to another; why not. */
function calls(ws: Workspace, from: ObjectMatch, to: ObjectMatch): Verdict {
  const [a, b] = [findObject(ws, from), findObject(ws, to)]
  if (!a) return missing(from)
  if (!b) return missing(to)
  const line = ws.model.connections.find((c) => c.from === a.id && c.to === b.id)
  if (!line) return `There is no line from ${a.name} to ${b.name} yet`
  return said(line.label) && !isVagueLabel(line.label!) ? undefined : `The line from ${a.name} to ${b.name} does not say what it is for yet`
}

const first = (verdicts: readonly (() => Verdict)[]): Verdict => verdicts.reduce<Verdict>((why, next) => why ?? next(), undefined)

/** The lines between two components of one container that say a technology. */
const protocolsInside = (ws: Workspace) => {
  const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
  return ws.model.connections.filter((c) => {
    const [a, b] = [objects.get(c.from), objects.get(c.to)]
    return a?.kind === 'component' && b?.kind === 'component' && a.parent === b.parent && said(c.technology)
  })
}

const opened = stateCheck('opened', 'Open the Ride API', (ws, nav) => {
  const api = findObject(ws, RIDE_API)
  if (!api) return 'There is no container Ride API yet'
  return nav.view === inside(api.id) ? undefined : 'The Ride API is not open yet: open it from its card on the container view'
})

const coreParts = stateCheck('core', 'Add Ride Handlers, Unlock Service, Accounts and Pricing, each with its technology and job', (ws) => components(ws, [HANDLERS, UNLOCK, ACCOUNTS, PRICING]))

const adapters = stateCheck('adapters', 'Add the Payment Adapter, the Notifier and the Audit Log', (ws) => components(ws, [PAYMENT, NOTIFIER, AUDIT]))

const handsOn = stateCheck('in-process', 'Ride Handlers hands requests on to the other parts; three of them record in the Audit Log; none of these calls says a technology', (ws) =>
  first([
    ...[UNLOCK, ACCOUNTS, PRICING, PAYMENT, NOTIFIER].map((to) => () => calls(ws, HANDLERS, to)),
    ...[UNLOCK, ACCOUNTS, PAYMENT].map((from) => () => calls(ws, from, AUDIT)),
    () => {
      const line = protocolsInside(ws)[0]
      return line && `The line from ${nameOf(ws, line.from)} to ${nameOf(ws, line.to)} says ${line.technology}: a call inside one program takes no technology, so empty it`
    },
  ]),
)

const outward = stateCheck('outward', 'Every line of the Ride API on the container view goes on to one of its components, with its protocol', (ws) => {
  const api = findObject(ws, RIDE_API)
  if (!api) return 'There is no container Ride API yet'
  const parts = new Set(partsOf(ws, api.id).filter((o) => o.kind === 'component').map((o) => o.id))
  if (parts.size === 0) return 'The Ride API has no components yet'
  const neighbours = [...new Set(ws.model.connections.flatMap((c) => (c.from === api.id ? [c.to] : c.to === api.id ? [c.from] : [])))].filter((id) => !parts.has(id))
  for (const id of neighbours) {
    const lines = ws.model.connections.filter((c) => (c.from === id && parts.has(c.to)) || (c.to === id && parts.has(c.from)))
    if (lines.length === 0) return `${nameOf(ws, id)} talks to the Ride API, but to none of its components yet`
    const bare = lines.find((c) => !said(c.technology))
    if (bare) return `The line between ${nameOf(ws, bare.from)} and ${nameOf(ws, bare.to)} leaves the Ride API: give it its protocol`
  }
  return undefined
})

const noProtocolInside = stateCheck('no-protocol-inside', 'No line between two components of one container says a protocol', (ws) => {
  const line = protocolsInside(ws)[0]
  return line && `The line from ${nameOf(ws, line.from)} to ${nameOf(ws, line.to)} says ${line.technology}, but it is a call inside one process`
})

/** The two in-process lines the fix step's colleague gave a protocol. */
export const PROTOCOLS_INSIDE: readonly (readonly [LineKey, string])[] = [
  ['handlersPrice', 'HTTPS/JSON'],
  ['unlockAudits', 'gRPC'],
]

/** The fault of the fix step: protocols on two lines inside the Ride API. */
export const protocolsSeed = part((plan) => {
  for (const [key, technology] of PROTOCOLS_INSIDE) {
    const id = ensureLine(plan, key)
    const line = plan.state.model.connections.find((c) => c.id === id)
    if (line && line.technology !== technology) plan.do({ type: 'connectionLabelled', connection: line.id, label: line.label ?? '', technology })
  }
})

const boxes = (keys: readonly BoxKey[]) => part((plan) => keys.forEach((key) => void ensureBox(plan, key)))
const lines = (keys: readonly LineKey[]) => part((plan) => keys.forEach((key) => void ensureLine(plan, key)))

/** The calls inside one program with their technology taken off. */
const plainCalls = part((plan) => {
  for (const line of protocolsInside(plan.state)) plan.do({ type: 'connectionLabelled', connection: line.id, label: line.label ?? '', technology: '' })
})

export default {
  id: 'components',
  title: 'Components',
  steps: [
    { kind: 'read', id: 'components-question', title: 'Inside one program', text: say('components-question') },
    {
      kind: 'do',
      id: 'components-core',
      title: 'The parts of the Ride API',
      text: say('components-core'),
      showMe: ['add-shape'],
      hints: ['Open Ride Platform, then select the Ride API on its container view and press Open.', 'Add shape offers Component in the C4 library; give each the technology Go package.'],
      checks: [opened, coreParts],
      solve: boxes(['rideHandlers', 'unlockService', 'accounts', 'pricing']),
      nav: (ws) => ({ view: inside(boxId(ws, 'rideApi') ?? '') }),
    },
    {
      kind: 'do',
      id: 'components-adapters',
      title: 'The parts at the edge, and calls inside',
      text: say('components-adapters'),
      showMe: ['add-shape'],
      hints: [
        'Add the three as components, Go packages like the others.',
        'Draw from Ride Handlers to each of the five other parts, and from Unlock Service, Accounts and the Payment Adapter to the Audit Log.',
        'Leave the technology of these lines empty: they are function calls.',
      ],
      checks: [adapters, handsOn],
      solve: inTurn(lines(['handlersUnlock', 'handlersAccounts', 'handlersPrice', 'handlersPay', 'handlersNotify', 'unlockAudits', 'accountsAudit', 'paymentsAudit']), plainCalls),
    },
    {
      kind: 'do',
      id: 'components-outward',
      title: 'Lines that leave',
      text: say('components-outward'),
      hints: [
        'The Rider App, the Ops Console and the Journey Planner call Ride Handlers; Ride Handlers also writes finished trips to the Trip Archive.',
        'Unlock Service publishes to lock-events and records rides in the Ride Store; Accounts and Pricing read the Ride Store too.',
        'The Payment Adapter charges through the Payment Provider; the Notifier sends through Push & SMS.',
      ],
      checks: [outward],
      solve: lines([
        'appCallsHandlers', 'consoleCallsHandlers', 'plannerReadsHandlers', 'handlersArchive', 'unlockPublishes', 'unlockStores', 'accountsRead', 'pricingReads', 'adapterCharges',
        'notifierSends',
      ]),
    },
    {
      kind: 'fix',
      id: 'components-protocols',
      title: 'No protocol inside',
      text: say('components-protocols'),
      hints: ['Open the form of each of the two lines and empty its technology; keep its label.'],
      seed: protocolsSeed,
      checks: [noProtocolInside],
      solve: plainCalls,
    },
    {
      kind: 'quiz',
      id: 'components-skip',
      title: 'When to skip it',
      text: say('components-skip'),
      quiz: {
        type: 'choose',
        question: 'Which container of Ride Platform is worth a component view?',
        options: [
          {
            id: 'api',
            text: 'Ride API',
            right: true,
            why: 'Right. Both questions come up here: newcomers ask where to start, and the card-payment audit asks which parts handle card numbers. Its code falls into groups with names, so the view has something true to show.',
          },
          {
            id: 'console',
            text: 'Ops Console',
            right: false,
            why: 'Its folders follow its screens one to one. A newcomer finds their way by opening a screen in the app; a component view would repeat its menu.',
          },
          {
            id: 'gateway',
            text: 'Lock Gateway',
            right: false,
            why: 'Nobody has a question about its inside: the one developer who works on it knows it, and everyone else only needs its lines on the container view.',
          },
          {
            id: 'rider-app',
            text: 'Rider App',
            right: false,
            why: 'Its code has no groups yet: one folder of screens that call each other directly. A view would draw an order the code does not have; tidy the code first.',
          },
        ],
      },
    },
  ],
  remember: [
    '- A component is a group of code with one job inside one container; its parts call each other within one process.',
    '- Open one container per view, and name each component as the code does, so a card leads to its folder.',
    '- Lines between components carry no protocol; lines that leave the container keep theirs.',
    '- Draw a component view where someone asks about a container\'s inside and its code has groups worth naming.',
    '- In Drillgram, open a container to draw its components; the lines around it come along.',
  ].join('\n'),
} satisfies Module
