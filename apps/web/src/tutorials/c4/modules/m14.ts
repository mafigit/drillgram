import { ROOT_VIEW_ID, actionCheck, findObject, openView, sameName, solution, stateCheck } from '@drillgram/model'
import type { Module, Plan, View, Workspace } from '@drillgram/model'
import { BOXES, DECISIONS, OWNER, boxId, ensureBox, ensureDecision, inside, show, shownOn } from '../bikeShare'
import type { BoxKey } from '../bikeShare'
import { DEVELOPMENT_COMPOSE } from '../compose'
import { components } from '../parts'
import { stepTexts } from '../lesson'
import markdown from './m14.md?raw'

// Module 14 of the C4 course, working at scale (Tutorial 10/11): a model, not a drawing; feature
// views and a part left off with its note; a perspective of owners; the most used box worked out
// from the model; a decision record; Compare with Docker Compose; the ladder; what a coach reads.
// Its text is in m14.md, one `##` section per step.

const text = stepTexts(markdown)

/** The person's new name, and what else will do for it. */
const RIDER_CARE = ['Rider Care Agent', 'Rider Care']
const renamedPerson = (ws: Workspace) => findObject(ws, { kind: 'person', name: RIDER_CARE })
const supportAgent = (ws: Workspace) => findObject(ws, { kind: 'person', name: 'Support Agent' })

/** The names a feature view may have. */
const UNLOCKING = ['Unlocking', 'Unlock', 'Unlock a bike', 'Unlocking a bike']
const PAYING = ['Paying', 'Payment', 'Payments', 'Pay', 'Paying for a ride']

/** A view added inside the Ride API, by its name loosely. */
function featureView(ws: Workspace, names: readonly string[]): View | undefined {
  const api = boxId(ws, 'rideApi')
  return api === undefined ? undefined : ws.views.find((v) => v.scope === api && v.name !== undefined && !v.flow && !v.interaction && sameName(v.name, names))
}

/** Every view added inside the Ride API: the feature views. */
const featureViews = (ws: Workspace) => {
  const api = boxId(ws, 'rideApi')
  return ws.views.filter((v) => api !== undefined && v.scope === api && v.name !== undefined && !v.flow && !v.interaction)
}

const nameOf = (key: BoxKey) => BOXES[key].name

/** Why a view does not show each box, in words; nothing when it shows them all. */
function showing(ws: Workspace, view: View | undefined, viewName: string, keys: readonly BoxKey[]): string | undefined {
  if (!view) return `There is no view ${viewName} inside the Ride API yet`
  const missing = keys.find((key) => {
    const id = boxId(ws, key)
    return id === undefined || !shownOn(ws, view.id, id)
  })
  return missing === undefined ? undefined : `${nameOf(missing)} is not on ${view.name} yet`
}

/** A feature view of the Ride API, made when it is not there; its id. */
function ensureFeatureView(plan: Plan, names: readonly string[], copy: boolean): string | undefined {
  const api = ensureBox(plan, 'rideApi')
  if (api === undefined) return undefined
  if (!featureView(plan.state, names)) plan.do({ type: 'viewAdded', view: inside(api), name: names[0]!, copy })
  return featureView(plan.state, names)?.id
}

/** Leaves boxes off a view, those still on it. */
function leaveOff(plan: Plan, view: string, keys: readonly BoxKey[]): void {
  const off = keys.map((key) => boxId(plan.state, key)).filter((id): id is string => id !== undefined && shownOn(plan.state, view, id))
  if (off.length > 0) plan.do({ type: 'cardsLeftOff', view, objects: off })
}

const goTo = (names: readonly string[]) => (ws: Workspace) => {
  const view = featureView(ws, names)
  return view ? { view: view.id } : {}
}

/** The parts not about unlocking, which Unlocking leaves off. */
const NOT_UNLOCKING: readonly BoxKey[] = ['pricing', 'paymentAdapter', 'notifier']
const PAYING_PARTS: readonly BoxKey[] = ['rideHandlers', 'pricing', 'paymentAdapter', 'notifier']

/** The team that owns each of Bike Share's own software systems. */
const SYSTEM_OWNERS: Readonly<Partial<Record<BoxKey, string>>> = {
  ridePlatform: 'Ride team',
  fleetManagement: 'Fleet team',
  bikeTelemetry: 'IoT team',
  finance: 'Back-office team',
  supportDesk: 'Back-office team',
}

/** Whether a box has a tag of the group Owner. */
function owned(ws: Workspace, id: string): boolean {
  const group = ws.tags?.find((g) => sameName(g.name, OWNER))
  const tags = ws.model.objects.find((o) => o.id === id)?.tags ?? []
  return group?.tags.some((tag) => tags.includes(tag.id)) ?? false
}

/** How many lines end at each container of Ride Platform. */
function linesInto(ws: Workspace): Map<string, number> {
  const platform = boxId(ws, 'ridePlatform')
  const counts = new Map(ws.model.objects.filter((o) => o.kind === 'container' && o.parent === platform).map((o) => [o.id, 0]))
  for (const c of ws.model.connections) if (counts.has(c.to)) counts.set(c.to, counts.get(c.to)! + 1)
  return counts
}

/**
 * The development setup as the step shows it, to copy: the course's Compose file without its
 * comments and labels, which the comparison does not need, so that its lines fit the lesson.
 */
export const COMPOSE_TO_PASTE: string = DEVELOPMENT_COMPOSE.split('\n')
  .filter((line, at, all) => !line.trimStart().startsWith('#') && !/^\s+labels:\s*$/.test(line) && !/^\s+labels:\s*$/.test(all[at - 1] ?? ''))
  .join('\n')
  .trim()

/** Why the decision the step asks for is not there yet; nothing when it is. */
function gatewayDecision(ws: Workspace): string | undefined {
  const gateway = boxId(ws, 'lockGateway')
  const linked = ws.decisions?.filter((d) => gateway !== undefined && d.boxes?.includes(gateway)) ?? []
  if (linked.length === 0) return 'No decision is linked to the Lock Gateway yet'
  if (!linked.some((d) => (d.context ?? '').trim() !== '')) return 'Say what the situation was: the context of the decision'
  if (!linked.some((d) => (d.context ?? '').trim() !== '' && (d.decision ?? '').trim() !== '')) return 'Say what was decided'
  return undefined
}

export default {
  id: 'at-scale',
  title: 'Working at scale',
  steps: [
    {
      kind: 'do',
      id: 'scale-rename',
      title: 'A model, not a drawing',
      text: text('scale-rename'),
      hints: [
        "Open the person's form on the Overview and change the name there.",
        'There is nothing to change on the other views: they show the same box.',
      ],
      checks: [
        stateCheck('renamed', 'Rename Support Agent to Rider Care Agent', (ws) => {
          const old = supportAgent(ws)
          if (!renamedPerson(ws)) return old ? 'The person is still called Support Agent' : 'There is no person Rider Care Agent yet'
          return old ? 'Support Agent is still there beside Rider Care Agent: one person, one box' : undefined
        }),
        actionCheck('renamed-once', 'Rename the person you have; draw no new one', (actions, ws) => {
          if (actions.some((a) => a.type === 'objectAdded' && a.kind === 'person' && sameName(a.name, RIDER_CARE))) {
            return 'A new person was drawn with the new name: undo it and rename the one there is, so that every view follows'
          }
          const person = renamedPerson(ws)
          const renamed = person && actions.some((a) => (a.type === 'objectRenamed' || a.type === 'objectEdited') && a.object === person.id && sameName(a.name, RIDER_CARE))
          return renamed ? undefined : 'Not renamed yet'
        }),
      ],
      solve: solution((plan) => {
        if (renamedPerson(plan.state)) return
        const agent = supportAgent(plan.state)?.id ?? ensureBox(plan, 'supportAgent')
        if (agent !== undefined) plan.do({ type: 'objectRenamed', object: agent, name: RIDER_CARE[0]! })
      }),
    },
    {
      kind: 'do',
      id: 'scale-split-unlock',
      title: 'A view for one feature',
      text: text('scale-split-unlock'),
      showMe: ['views'],
      hints: [
        'Open the Ride API from Ride Platform. In the view tabs, add a view and choose to copy the one that is open.',
        '*Leave off this view* is in the More actions of a selected card on an added view.',
      ],
      checks: [
        stateCheck('unlocking-view', 'Add a view Unlocking inside the Ride API', (ws) => (featureView(ws, UNLOCKING) ? undefined : 'There is no view Unlocking inside the Ride API yet')),
        stateCheck('unlocking-shows', 'Keep Ride Handlers and Unlock Service on it', (ws) => showing(ws, featureView(ws, UNLOCKING), 'Unlocking', ['rideHandlers', 'unlockService'])),
        stateCheck('unlocking-leaves', 'Leave Pricing, Payment Adapter and Notifier off it', (ws) => {
          const view = featureView(ws, UNLOCKING)
          if (!view) return 'There is no view Unlocking inside the Ride API yet'
          for (const key of NOT_UNLOCKING) {
            const id = boxId(ws, key)
            if (id === undefined) return `${nameOf(key)} is gone from the model: undo, and leave it off instead of deleting it`
            if (shownOn(ws, view.id, id)) return `${nameOf(key)} is still on Unlocking`
          }
          return undefined
        }),
      ],
      solve: solution((plan) => {
        // The Ride API's components as module 7 draws them: nothing changes where they are there.
        for (const event of components(plan.state)) plan.do(event)
        const view = ensureFeatureView(plan, UNLOCKING, true)
        if (view === undefined) return
        for (const key of ['rideHandlers', 'unlockService'] as const) show(plan, view, key, BOXES[key].at)
        leaveOff(plan, view, NOT_UNLOCKING)
      }),
      nav: goTo(UNLOCKING),
    },
    {
      kind: 'do',
      id: 'scale-audit-off',
      title: 'Leave off what crosses everything',
      text: text('scale-audit-off'),
      hints: ['Select Audit Log on Unlocking and press *Leave off this view* in its More actions. Delete would take it out of the model.'],
      checks: [
        stateCheck('audit-left-off', 'Leave Audit Log off Unlocking, with the note', (ws) => {
          const view = featureView(ws, UNLOCKING)
          if (!view) return 'There is no view Unlocking inside the Ride API yet'
          const audit = boxId(ws, 'auditLog')
          if (audit === undefined) return 'Audit Log is gone from the model: undo, and leave it off instead of deleting it'
          const opened = openView(ws, view.id).views.find((v) => v.id === view.id)
          if (opened?.leftOff?.includes(audit)) return undefined
          return shownOn(ws, view.id, audit) ? 'Audit Log is still on Unlocking' : 'Audit Log is not on Unlocking, but its note does not name it: show it again and leave it off'
        }),
      ],
      solve: solution((plan) => {
        const view = featureView(plan.state, UNLOCKING)
        if (view) leaveOff(plan, view.id, ['auditLog'])
      }),
      nav: goTo(UNLOCKING),
    },
    {
      kind: 'do',
      id: 'scale-split-pay',
      title: 'A second feature',
      text: text('scale-split-pay'),
      showMe: ['views'],
      hints: ['Add the view inside the Ride API without copying; then put each card on it from the list of what the box holds.'],
      checks: [
        stateCheck('paying-view', 'Add a view Paying inside the Ride API', (ws) => (featureView(ws, PAYING) ? undefined : 'There is no view Paying inside the Ride API yet')),
        stateCheck('paying-shows', 'Put Ride Handlers, Pricing, Payment Adapter and Notifier on it', (ws) => showing(ws, featureView(ws, PAYING), 'Paying', PAYING_PARTS)),
        stateCheck('split-covers', 'Show every component but Audit Log on a feature view', (ws) => {
          const api = boxId(ws, 'rideApi')
          const views = featureViews(ws)
          if (!ws.model.objects.some((o) => o.parent === api && o.kind === 'component')) return 'The Ride API has no components yet'
          const left = ws.model.objects.find((o) => o.parent === api && o.kind === 'component' && !sameName(o.name, nameOf('auditLog')) && !views.some((v) => shownOn(ws, v.id, o.id)))
          return left ? `${left.name} is on no feature view yet` : undefined
        }),
      ],
      solve: solution((plan) => {
        const view = ensureFeatureView(plan, PAYING, false)
        if (view !== undefined) for (const key of PAYING_PARTS) show(plan, view, key, BOXES[key].at)
      }),
      nav: goTo(PAYING),
    },
    {
      kind: 'do',
      id: 'scale-owners',
      title: 'Who owns what',
      text: text('scale-owners'),
      showMe: ['model-views'],
      hints: [
        'Select a system on the Overview and press *Tags* on its card: choose the group Owner and the team.',
        'The perspective is a setting of this browser: it changes what you see, not the diagram.',
      ],
      checks: [
        stateCheck('systems-owned', "Give each of Bike Share's software systems its team", (ws) => {
          const unowned = ws.model.objects.find((o) => o.kind === 'softwareSystem' && !o.external && !owned(ws, o.id))
          return unowned ? `${unowned.name} has no owner yet` : undefined
        }),
      ],
      solve: solution((plan) => {
        for (const [key, team] of Object.entries(SYSTEM_OWNERS) as [BoxKey, string][]) {
          const id = boxId(plan.state, key)
          if (id !== undefined && !owned(plan.state, id)) plan.do({ type: 'objectTagged', object: id, group: OWNER, tag: team })
        }
      }),
      nav: () => ({ view: ROOT_VIEW_ID, panel: 'tags' }),
    },
    {
      kind: 'quiz',
      id: 'scale-hub',
      title: 'The most used container',
      text: text('scale-hub'),
      showMe: ['model-views'],
      quiz: {
        type: 'pick',
        question: 'Open Ride Platform and pick the container that the most lines point at.',
        right: (ws) => {
          const counts = linesInto(ws)
          const most = Math.max(0, ...counts.values())
          return [...counts].filter(([, n]) => n === most && most > 0).map(([id]) => id)
        },
        why: (ws, id) => {
          const counts = linesInto(ws)
          const object = ws.model.objects.find((o) => o.id === id)
          const name = object?.name ?? 'This box'
          if (!counts.has(id)) return `${name} is not a container of Ride Platform: open Ride Platform and pick among its containers.`
          const most = Math.max(...counts.values())
          const n = counts.get(id)!
          const lines = `${n} ${n === 1 ? 'line points' : 'lines point'} at ${name}`
          if (n === most) return `${lines}, more than at any other container: a change there reaches the most boxes.`
          const top = [...counts].filter(([, count]) => count === most).map(([at]) => ws.model.objects.find((o) => o.id === at)?.name)
          return `${lines}; ${top.join(' and ')} has ${most}. The matrix counts them for you.`
        },
      },
    },
    {
      kind: 'do',
      id: 'scale-adr',
      title: 'Write down why',
      text: text('scale-adr'),
      showMe: ['model-views'],
      hints: [
        'In the decision, say the situation under Context and the choice under Decision; what follows from it goes under Consequences.',
        'Link it to the Lock Gateway in the decision itself, or from the card of the Lock Gateway.',
      ],
      checks: [stateCheck('gateway-adr', 'Record why the locks get their commands pushed, linked to the Lock Gateway', gatewayDecision)],
      solve: solution((plan) => {
        if (gatewayDecision(plan.state) === undefined) return
        const gateway = boxId(plan.state, 'lockGateway')
        const said = DECISIONS.lockPush
        const linked = plan.state.decisions?.find((d) => gateway !== undefined && d.boxes?.includes(gateway))
        if (!linked) {
          ensureDecision(plan, 'lockPush')
          const titled = plan.state.decisions?.find((d) => d.title === said.title)
          const id = ensureBox(plan, 'lockGateway')
          if (titled && id !== undefined && !titled.boxes?.includes(id)) plan.do({ type: 'decisionLinked', number: titled.number, boxes: [id] })
          return
        }
        plan.do({
          type: 'decisionEdited',
          number: linked.number,
          ...((linked.context ?? '').trim() === '' && { context: said.context }),
          ...((linked.decision ?? '').trim() === '' && { decision: said.decision }),
        })
      }),
      nav: () => ({ panel: 'decisions' }),
    },
    {
      kind: 'quiz',
      id: 'scale-compose',
      title: 'Compare with what runs',
      text: `${text('scale-compose')}\n\n\`\`\`yaml\n${COMPOSE_TO_PASTE}\n\`\`\``,
      quiz: {
        type: 'choose',
        question: 'The comparison finds the Ride API and the Lock Gateway, and lists ride-db, broker and lock-simulator as not in the model. Which of them should become containers of Ride Platform?',
        options: [
          { id: 'ride-db', text: 'ride-db', right: false, why: 'It is the database server. The container is the Ride Store, the schema on it; the server is a deployment node of Development.' },
          { id: 'broker', text: 'broker', right: false, why: 'The broker runs the topics. The container is lock-events, the topic Bike Share owns; the broker belongs on the deployment views.' },
          { id: 'lock-simulator', text: 'lock-simulator', right: false, why: 'It plays the locks on each developer\'s workstation: an infrastructure node of Development, never a part of the live system.' },
          { id: 'none', text: 'None of them', right: true, why: 'Right: each is in the model already, as a node of Development or as what runs on it. A drift is a question to answer, not a list to add.' },
        ],
      },
    },
    {
      kind: 'quiz',
      id: 'scale-ladder',
      title: 'How far along is Bike Share?',
      text: text('scale-ladder'),
      quiz: {
        type: 'choose',
        question: 'Which rung does Bike Share stand on after this module?',
        options: [
          { id: 'two', text: 'The second', right: false, why: 'Bike Share has more than a notation with a key: its views are drawn at agreed levels, from one model.' },
          { id: 'three', text: 'The third', right: false, why: 'Its diagrams are more than drawings at agreed levels: each box is defined once, and every view is drawn from that model.' },
          { id: 'four', text: 'The fourth', right: true, why: 'Right: one model, each box once, every view drawn from it, all kept by hand. The Compose comparison checks one corner, but nothing is made from the code.' },
          { id: 'five', text: 'The fifth', right: false, why: 'Nothing of the model is made from the code or from what runs, and its landscape is one team\'s drawing, not gathered from many.' },
        ],
      },
    },
    {
      kind: 'quiz',
      id: 'scale-coach',
      title: 'What a coach reads',
      text: text('scale-coach'),
      quiz: {
        type: 'choose',
        question: 'Why does a coach agent read the model rather than a screenshot of the view?',
        options: [
          { id: 'model', text: 'The text names every box once, with its kind, words and lines, and stays true after a rename', right: true, why: 'Right: the model says what each box is, which a picture only suggests, and it is the one place every change goes.' },
          { id: 'size', text: 'A screenshot is too large to send', right: false, why: 'Size is not the point. A picture of any size leaves the agent guessing what a box is and what a view leaves off.' },
          { id: 'images', text: 'An agent cannot take pictures over MCP', right: false, why: 'It can. A picture still hides the kinds of the boxes, the parts left off and the views that are not on the screen.' },
        ],
      },
    },
  ],
  remember: [
    '- Each box is defined once in the model: a rename reaches every view.',
    '- Split a crowded view by feature, and leave a part that crosses everything off with its note (*Leave off this view*).',
    '- A perspective adds one fact, such as the owner, to the views you have (*Tags and perspectives*).',
    '- The why goes into a decision record (*Decisions*); the drift against a Compose file is a question, not a list to add.',
    '- A view that stays tangled is feedback on the design.',
  ].join('\n'),
} satisfies Module
