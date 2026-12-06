import { actionCheck, openView, sameName, solution, stateCheck } from '@drillgram/model'
import type { Module, ModelObject, Workspace } from '@drillgram/model'
import { BOXES, DECISIONS, PERSONAL_DATA, boxId, ensureBox, inside, shownOn } from '../bikeShare'
import type { BoxKey } from '../bikeShare'
import { DEVELOPMENT_COMPOSE } from '../compose'
import { components, hangingOn, paying, payingView, personalData, personalDataGroup, pushDecision, taggedIn } from '../parts'
import { stepTexts } from '../lesson'
import markdown from './m14.md?raw'

// The C4 course's "Working at scale" (Tutorial 10/11), told as the questions of newcomers in the order
// they come when Bike Share opens in a second city: the container most others need, worked out from
// the model; a view for the payments squad with what it does not need left off and named in its
// note; a decision record; Compare with Docker Compose; where riders' personal data is kept, as a
// perspective; what a coach reads; a misleading name changed once; which answer fits which ask.
// Its text is in m14.md, one `##`
// section per step.

const text = stepTexts(markdown)

const nameOf = (key: BoxKey) => BOXES[key].name

/** The console's new name, and what else will do for it. */
const STAFF_CONSOLE = ['Staff Console', 'Staff Portal', 'Staff App', 'Staff Tool']
const containersOfPlatform = (ws: Workspace): ModelObject[] => {
  const platform = boxId(ws, 'ridePlatform')
  return ws.model.objects.filter((o) => o.kind === 'container' && o.parent === platform)
}
const renamedConsole = (ws: Workspace) => containersOfPlatform(ws).find((o) => sameName(o.name, STAFF_CONSOLE))
const opsConsole = (ws: Workspace) => containersOfPlatform(ws).find((o) => sameName(o.name, nameOf('opsConsole')))

/** How many lines end at each container of Ride Platform. */
function linesInto(ws: Workspace): Map<string, number> {
  const counts = new Map(containersOfPlatform(ws).map((o) => [o.id, 0]))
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

const NO_PAYING = 'There is no view Paying inside the Ride API yet'

/** The payments squad's view, or the Ride API's first while there is none: where the step is done. */
const toPaying = (ws: Workspace) => {
  const view = payingView(ws)
  const api = boxId(ws, 'rideApi')
  return view ? { view: view.id } : api !== undefined ? { view: inside(api) } : {}
}

export default {
  id: 'at-scale',
  title: 'Working at scale',
  steps: [
    {
      kind: 'quiz',
      id: 'scale-hub',
      title: 'What the most boxes need',
      text: text('scale-hub'),
      showMe: ['model-views'],
      quiz: {
        type: 'pick',
        question: "Pick the container of Ride Platform that the most lines point at, on Ride Platform's own view.",
        right: (ws) => {
          const counts = linesInto(ws)
          const most = Math.max(0, ...counts.values())
          return [...counts].filter(([, n]) => n === most && most > 0).map(([id]) => id)
        },
        why: (ws, id) => {
          const counts = linesInto(ws)
          const name = ws.model.objects.find((o) => o.id === id)?.name ?? 'This box'
          if (!counts.has(id)) return `${name} is not one of Ride Platform's containers: those are the cards inside its frame, on its own view.`
          const most = Math.max(...counts.values())
          const n = counts.get(id)!
          const lines = `${n} ${n === 1 ? 'line points' : 'lines point'} at ${name}`
          if (n === most) return `${lines}, more than at any other container. When it stops, the most boxes stop with it: watch it first, and warn the teams behind those lines before you change it.`
          const top = [...counts].filter(([, count]) => count === most).map(([at]) => ws.model.objects.find((o) => o.id === at)?.name)
          return `${lines}; ${top.join(' and ')} has ${most}. The matrix counts them for you, one row a box.`
        },
      },
    },
    {
      kind: 'do',
      id: 'scale-feature-view',
      title: 'A view for one question',
      text: text('scale-feature-view'),
      showMe: ['views'],
      hints: [
        'Open the Ride API from Ride Platform. In the view tabs, add a view and choose to copy the one that is open.',
        '*Leave off this view* is in the More actions of a selected card on an added view. Delete would take it out of the model.',
        'One card at a time: select it, then press Leave off this view in its More actions.',
      ],
      checks: [
        stateCheck('paying-view', 'Add a view Paying inside the Ride API', (ws) => (payingView(ws) ? undefined : NO_PAYING)),
        stateCheck('paying-note', 'Leave Unlock Service off Paying, so its note names it', (ws) => {
          const view = payingView(ws)
          if (!view) return NO_PAYING
          const unlock = boxId(ws, 'unlockService')
          if (unlock === undefined) return 'Unlock Service is gone from the model: undo, and leave it off instead of deleting it'
          if (openView(ws, view.id).views.find((v) => v.id === view.id)?.leftOff?.includes(unlock)) return undefined
          return shownOn(ws, view.id, unlock) ? `Unlock Service is still on ${view.name}` : `Unlock Service is not on ${view.name}, but its note does not name it: show it again and leave it off`
        }),
        stateCheck('paying-shows', 'Keep what a payment goes through on it', (ws) => {
          const view = payingView(ws)
          if (!view) return NO_PAYING
          for (const key of ['rideHandlers', 'pricing', 'paymentAdapter'] as const) {
            const id = boxId(ws, key)
            if (id === undefined) return `${nameOf(key)} is gone from the model: undo, and leave it on`
            if (!shownOn(ws, view.id, id)) return `${nameOf(key)} is not on ${view.name}, but a payment goes through it`
          }
          return undefined
        }),
        stateCheck('paying-hanging', 'Leave off what reaches only the frame', (ws) => {
          const view = payingView(ws)
          const api = boxId(ws, 'rideApi')
          if (!view || api === undefined) return NO_PAYING
          const hanging = hangingOn(ws, view.id, api)[0]
          const name = ws.model.objects.find((o) => o.id === hanging)?.name
          return hanging === undefined ? undefined : `${name} reaches only the frame of ${view.name}: no part on it uses ${name}, so leave it off too`
        }),
      ],
      solve: solution((plan) => {
        // The Ride API's components as an earlier module draws them: nothing changes where they are there.
        for (const event of components(plan.state)) plan.do(event)
        for (const event of paying(plan.state)) plan.do(event)
      }),
      nav: toPaying,
    },
    {
      kind: 'do',
      id: 'scale-adr',
      title: 'Write down why',
      text: text('scale-adr'),
      showMe: ['model-views'],
      hints: [
        'In the decision, the situation goes under Context and the choice under Decision; what follows from it goes under Consequences.',
        'Link it to the Lock Gateway in the decision itself, or from the card of the Lock Gateway.',
      ],
      checks: [stateCheck('gateway-adr', 'Record why the locks get their commands pushed, linked to the Lock Gateway', gatewayDecision)],
      solve: solution((plan) => {
        if (gatewayDecision(plan.state) === undefined) return
        const gateway = boxId(plan.state, 'lockGateway')
        const said = DECISIONS.lockPush
        const linked = plan.state.decisions?.find((d) => gateway !== undefined && d.boxes?.includes(gateway))
        if (!linked) {
          for (const event of pushDecision(plan.state)) plan.do(event)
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
          { id: 'lock-simulator', text: 'lock-simulator', right: false, why: "It plays the locks on each developer's workstation: an infrastructure node of Development, never a part of the live system." },
          { id: 'none', text: 'None of them', right: true, why: 'Right: each is in the model already, as a node of Development or as what runs on it. A drift is a question to answer, not a list to add.' },
        ],
      },
    },
    {
      kind: 'do',
      id: 'scale-perspective',
      title: 'One more fact on every card',
      text: text('scale-perspective'),
      showMe: ['model-views'],
      hints: [
        'Select Ride Store and open *Tags* in its More actions: type the group Personal data and the tag Kept here. Then Trip Archive.',
        'A perspective changes what you see, not the diagram: nobody else sees it, and it stays on until you turn it off.',
      ],
      checks: [
        stateCheck('personal-data', 'Tag Ride Store and Trip Archive in a group Personal data', (ws) => {
          const group = personalDataGroup(ws)
          if (!group) return 'There is no tag group Personal data yet'
          for (const key of PERSONAL_DATA.boxes) {
            const id = boxId(ws, key)
            if (id === undefined) return `There is no ${nameOf(key)} in Ride Platform any more`
            if (!taggedIn(ws, id, group)) return `${nameOf(key)} keeps riders' data, but has no tag of ${group.name} yet`
          }
          return undefined
        }),
      ],
      solve: personalData,
      nav: (ws) => {
        const platform = boxId(ws, 'ridePlatform')
        return platform === undefined ? { panel: 'tags' } : { view: inside(platform), panel: 'tags' }
      },
    },
    {
      kind: 'quiz',
      id: 'scale-coach',
      title: 'What a coach reads',
      text: text('scale-coach'),
      quiz: {
        type: 'choose',
        question: 'How does a coach agent know where riders’ personal data is kept?',
        options: [
          { id: 'tags', text: 'From the tags of the boxes, which it reads from the workspace', right: true, why: 'Right: a tag belongs to the box, so the coach finds it whatever view is open and whether the perspective is on or off.' },
          { id: 'perspective', text: 'Only while you look through the perspective Personal data', right: false, why: 'The perspective is a setting of your browser, for your eyes. The coach reads the tags themselves, with the perspective on or off.' },
          { id: 'names', text: 'From the names: a store keeps data', right: false, why: 'Trip Archive says nothing of riders in its name, and a store may keep no personal data at all. Only the tag says it.' },
        ],
      },
    },
    {
      kind: 'do',
      id: 'scale-rename',
      title: 'One box, every view',
      text: text('scale-rename'),
      hints: [
        "Double-click the console's name to type the new one, or change it in its form (Edit on its card).",
        'There is nothing to change on the other views: they show the same box.',
      ],
      checks: [
        stateCheck('renamed', 'Rename the Ops Console to Staff Console', (ws) => {
          const old = opsConsole(ws)
          if (!renamedConsole(ws)) return old ? 'The console is still called Ops Console' : 'There is no container Staff Console in Ride Platform yet'
          return old ? 'Ops Console is still there beside Staff Console: one console, one box' : undefined
        }),
        actionCheck('renamed-once', 'Rename the console you have; draw no new one', (actions, ws) => {
          if (actions.some((a) => a.type === 'objectAdded' && a.kind === 'container' && sameName(a.name, STAFF_CONSOLE))) {
            return 'A new container was drawn with the new name: undo it and rename the one there is, so that every view follows'
          }
          const renamed = renamedConsole(ws)
          const done = renamed && actions.some((a) => (a.type === 'objectRenamed' || a.type === 'objectEdited') && a.object === renamed.id && sameName(a.name, STAFF_CONSOLE))
          return done ? undefined : 'Not renamed yet'
        }),
      ],
      solve: solution((plan) => {
        if (renamedConsole(plan.state)) return
        const staff = opsConsole(plan.state)?.id ?? ensureBox(plan, 'opsConsole')
        if (staff !== undefined) plan.do({ type: 'objectRenamed', object: staff, name: STAFF_CONSOLE[0]! })
      }),
      nav: (ws) => {
        const platform = boxId(ws, 'ridePlatform')
        return platform === undefined ? {} : { view: inside(platform) }
      },
    },
    {
      kind: 'quiz',
      id: 'scale-asks',
      title: 'Which answer fits?',
      text: text('scale-asks'),
      quiz: {
        type: 'sort',
        question: 'Sort each ask to the answer that fits it, or to Not worth it yet.',
        groups: [
          { id: 'model', name: 'Ask the model' },
          { id: 'perspective', name: 'A perspective' },
          { id: 'view', name: 'A view for one question' },
          { id: 'decision', name: 'A decision record' },
          { id: 'not-yet', name: 'Not worth it yet' },
        ],
        cards: [
          { id: 'down', text: 'Before a broker upgrade, ops asks what stops while lock-events is down', group: 'model', why: 'Every line that points at lock-events is in the model already: the graph or the matrix shows them at once, with no view to draw.' },
          { id: 'internet', text: 'An auditor asks which boxes can be reached from the internet', group: 'perspective', why: 'One more fact about boxes you already draw: a tag group of its own, shown on the views you have through a perspective.' },
          { id: 'pricing', text: 'The pricing squad wants the Ride API with only what works out a price', group: 'view', why: 'One question that needs a few of the parts: a copy of the view, the rest left off and named in its note.' },
          { id: 'archive', text: 'A new developer asks why trips are archived once a day, not every hour', group: 'decision', why: 'A choice and its reasons, which no box or line can show: a decision record, linked to the Trip Archive.' },
          { id: 'owners', text: 'A team of two with one container asks for a perspective of owners', group: 'not-yet', why: 'Every box has the same owner: a tag that is the same on every card tells a reader nothing.' },
          { id: 'talk', text: 'A developer wants a view of Pricing alone for a talk tomorrow', group: 'not-yet', why: 'A question asked once: select Pricing on the view there is, or sketch it. A view kept for one talk is upkeep for nothing.' },
        ],
      },
    },
  ],
  remember: [
    '- Ask the model before you draw: the lines into a box show what needs it (*Model views*).',
    '- A view for one question leaves the rest off, and its note names what it left off.',
    '- What no view can show, what was tried and dropped, goes into a decision record.',
    '- A perspective adds one fact, such as where personal data is kept, to the views you have.',
    '- A box lives once in the model: change its name once, and every view follows.',
  ].join('\n'),
} satisfies Module
