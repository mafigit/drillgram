import { actionCheck, findObject, flowStyle, openView, sameName, stateCheck } from '@drillgram/model'
import type { Module, Plan, View, Workspace } from '@drillgram/model'
import { UNLOCK_FLOW, ensureBox, ensureLine, inside, show } from '../bikeShare'
import { nameOf, part, stepTexts } from '../lesson'
import { LOCK_GATEWAY, PLATFORM, RIDER_APP, RIDE_API, SMART_LOCK, TOPIC_TECHNOLOGY } from './m05'
import text from './m09.md?raw'

// Module 9 of the C4 course: one feature at runtime. The flow "Unlock a bike" inside Ride Platform,
// with its replies, drawn as a sequence and back. Each step's text is in m09.md; the flow's steps
// are `UNLOCK_FLOW` in bikeShare.ts.

const say = stepTexts(text)

/** Names of the flow that are right. */
const FLOW_NAMES = [UNLOCK_FLOW.name, 'Unlock bike', 'Unlocking a bike', 'Unlock the bike', 'Unlock']

/** The flow of Ride Platform that tells unlocking, by its name loosely. */
function unlockFlow(ws: Workspace): View | undefined {
  const platform = findObject(ws, PLATFORM)
  return platform && ws.views.find((v) => v.flow !== undefined && v.scope === platform.id && sameName(v.name ?? '', FLOW_NAMES))
}

const noFlow = 'There is no flow "Unlock a bike" in Ride Platform yet: start one with New flow'

/** Each step of a flow with the boxes it goes from and to, as it is read: a reply the other way round. */
function stepsOf(ws: Workspace, flow: View) {
  return (flow.flow?.steps ?? []).flatMap((step) => {
    const line = ws.model.connections.find((c) => c.id === step.connection)
    if (!line) return []
    return [{ step, from: step.reverse ? line.to : line.from, to: step.reverse ? line.from : line.to }]
  })
}

const idOf = (ws: Workspace, match: Parameters<typeof findObject>[1]) => findObject(ws, match)?.id

const told = stateCheck('story', 'Tell the unlock in five steps, from the Rider App to the Smart Lock', (ws) => {
  const flow = unlockFlow(ws)
  if (!flow) return noFlow
  const steps = stepsOf(ws, flow)
  const [app, api, gateway, lock] = [idOf(ws, RIDER_APP), idOf(ws, RIDE_API), idOf(ws, LOCK_GATEWAY), idOf(ws, SMART_LOCK)]
  const first = steps[0]
  if (!first || first.from !== app || first.to !== api) return 'Step 1 is the Rider App asking the Ride API to unlock the bike'
  const topic = steps.findIndex((s) => s.from === api && TOPIC_TECHNOLOGY.test(ws.model.objects.find((o) => o.id === s.to)?.technology ?? ''))
  if (topic < 0) return 'The unlock request does not go from the Ride API to lock-events yet'
  const opens = steps.findIndex((s) => s.from === gateway && s.to === lock && !s.step.reverse)
  if (opens < topic) return 'The flow does not reach the Smart Lock through the Lock Gateway yet'
  return undefined
})

const oneScope = stateCheck('one-scope', 'Only what takes part stands on the flow, all at the level of containers', (ws) => {
  const flow = unlockFlow(ws)
  if (!flow) return noFlow
  const ends = new Set(stepsOf(ws, flow).flatMap((s) => [s.from, s.to]))
  const cards = Object.keys(openView(ws, flow.id).views.find((v) => v.id === flow.id)?.positions ?? {})
  const idle = cards.find((id) => !ends.has(id))
  if (idle) return `${nameOf(ws, idle)} stands on the flow but takes part in no step: take it off`
  const deep = [...ends].map((id) => ws.model.objects.find((o) => o.id === id)).find((o) => o?.kind === 'component' || o?.kind === 'code')
  return deep && `${deep.name} is a part inside a container: this flow stays at the level of containers`
})

const replied = stateCheck('replies', 'The lock answers, and the answer reaches the Rider App', (ws) => {
  const flow = unlockFlow(ws)
  if (!flow) return noFlow
  const steps = stepsOf(ws, flow)
  const [app, gateway, lock] = [idOf(ws, RIDER_APP), idOf(ws, LOCK_GATEWAY), idOf(ws, SMART_LOCK)]
  if (!steps.some((s) => s.step.reverse && s.from === lock && s.to === gateway)) return 'The Smart Lock does not answer the Lock Gateway yet: add a reply along their line'
  const last = steps.at(-1)
  return last?.step.reverse && last.to === app ? undefined : 'The flow does not end with a reply that reaches the Rider App yet'
})

const asSequence = stateCheck('sequence', 'Show the flow as a sequence', (ws) => {
  const flow = unlockFlow(ws)
  if (!flow) return noFlow
  return flowStyle(flow) === 'sequence' ? undefined : 'The flow is still drawn as a collaboration: pick Sequence under Flow style'
})

const switchedBack = actionCheck('switched-back', 'Switch it back to collaboration', (actions, ws) => {
  const flow = unlockFlow(ws)
  if (!flow) return noFlow
  const back = actions.some((event) => event.type === 'flowStyleSet' && event.view === flow.id && event.style === 'collaboration')
  return back && flowStyle(flow) === 'collaboration' ? undefined : 'The flow has not been switched back to Collaboration yet'
})

/** The flow, made with its cards where the example has them when it is not there; its id. */
function ensureFlow(plan: Plan): string | undefined {
  const platform = ensureBox(plan, 'ridePlatform')
  if (platform === undefined) return undefined
  if (!unlockFlow(plan.state)) plan.do({ type: 'flowAdded', view: inside(platform), name: UNLOCK_FLOW.name })
  const flow = unlockFlow(plan.state)
  if (!flow) return undefined
  for (const [key, place] of UNLOCK_FLOW.places) show(plan, flow.id, key, place)
  return flow.id
}

/**
 * The first `count` steps of `UNLOCK_FLOW`, in their order: a step that is there elsewhere moved
 * to its place, a missing one added there. Steps the learner added besides stay after them.
 */
function tell(plan: Plan, count: number): void {
  const flowId = ensureFlow(plan)
  if (flowId === undefined) return
  UNLOCK_FLOW.steps.slice(0, count).forEach((wanted, at) => {
    const connection = ensureLine(plan, wanted.line)
    if (connection === undefined) return
    const reverse = 'reverse' in wanted && wanted.reverse
    const now = plan.state.views.find((v) => v.id === flowId)?.flow?.steps ?? []
    const fits = (s: (typeof now)[number]) => s.connection === connection && (s.reverse === true) === reverse
    if (now[at] && fits(now[at]!)) return
    const later = now.findIndex((s, j) => j > at && fits(s))
    if (later >= 0) {
      plan.do({ type: 'flowStepMoved', view: flowId, step: now[later]!.id, position: at })
      return
    }
    plan.do({
      type: 'flowStepAdded',
      view: flowId,
      connection,
      text: wanted.text,
      ...('technology' in wanted && { technology: wanted.technology }),
      ...(reverse && { reverse: true }),
      position: at,
    })
  })
}

const style = (to: 'sequence' | 'collaboration') =>
  part((plan) => {
    const flow = unlockFlow(plan.state) ?? (tell(plan, UNLOCK_FLOW.steps.length), unlockFlow(plan.state))
    if (flow) plan.do({ type: 'flowStyleSet', view: flow.id, style: to })
  })

const toFlow = (ws: Workspace) => ({ view: unlockFlow(ws)?.id ?? '' })

export default {
  id: 'runtime',
  title: 'One feature at runtime',
  steps: [
    { kind: 'read', id: 'runtime-question', title: 'What happens, in order', text: say('runtime-question') },
    {
      kind: 'do',
      id: 'runtime-flow',
      title: 'Unlock a bike',
      text: say('runtime-flow'),
      showMe: ['new-flow'],
      hints: [
        'New flow is beside the view tabs of Ride Platform.',
        'Each step picks a line from the list Along, then gets its own text and technology.',
        'Step 4 goes along the line from the Lock Gateway to lock-events.',
      ],
      checks: [told, oneScope],
      solve: part((plan) => tell(plan, 5)),
      nav: toFlow,
    },
    {
      kind: 'do',
      id: 'runtime-reply',
      title: 'The answer comes back',
      text: say('runtime-reply'),
      hints: ['Pick the line between the Lock Gateway and the Smart Lock again, and mark the step as a reply.', 'The last step goes back along the line from the Rider App to the Ride API.'],
      checks: [replied],
      solve: part((plan) => tell(plan, UNLOCK_FLOW.steps.length)),
      nav: toFlow,
    },
    {
      kind: 'do',
      id: 'runtime-sequence',
      title: 'Same story, other picture',
      text: say('runtime-sequence'),
      hints: ['Flow style sits beside the tabs while the flow is open: press Sequence.'],
      checks: [asSequence],
      solve: style('sequence'),
      nav: toFlow,
    },
    {
      kind: 'do',
      id: 'runtime-back',
      title: 'And back',
      text: say('runtime-back'),
      hints: ['Press Collaboration under Flow style.'],
      checks: [switchedBack],
      solve: style('collaboration'),
      nav: toFlow,
    },
    {
      kind: 'quiz',
      id: 'runtime-which',
      title: 'Which features need a flow?',
      text: say('runtime-which'),
      quiz: {
        type: 'choose',
        question: 'Pick the two features of Bike Share that deserve a flow of their own.',
        options: [
          { id: 'end-ride', text: 'End a ride and charge for it', right: true, why: 'Right. The lock reports, Pricing works out the cost, the Payment Provider charges, a receipt goes out and the trip is archived: many parts, and money at stake.' },
          { id: 'no-answer', text: 'A lock that does not answer', right: true, why: 'Right. A timeout, a retry and a refund across several containers: the kind of path people get wrong and argue about.' },
          { id: 'email', text: "Change a rider's e-mail address", right: false, why: 'One request and one write. The container view already tells it.' },
          { id: 'map', text: 'Show free bikes on the map', right: false, why: 'The app asks once and the API reads the store once: nothing a flow would add.' },
          { id: 'trips', text: 'List past trips', right: false, why: 'A single read. A flow would only repeat two lines of the container view.' },
          { id: 'station', text: 'Add a station in the Ops Console', right: false, why: 'One form and one write.' },
          { id: 'planner', text: 'Let the Journey Planner read free bikes', right: false, why: 'One call from outside, and its line on the container view says what it is for.' },
          { id: 'broken', text: 'Mark a bike as broken', right: false, why: 'One write from the Ops Console, nothing that runs in an order worth telling.' },
          { id: 'price', text: 'Show the price before a ride', right: false, why: 'The Ride API asks Pricing and answers: two parts, one step.' },
          { id: 'wording', text: 'Change the wording of the receipt', right: false, why: 'No runtime story at all: the text changes, the steps do not.' },
        ],
      },
    },
    {
      kind: 'quiz',
      id: 'runtime-scope',
      title: 'One scope per flow',
      text: say('runtime-scope'),
      quiz: {
        type: 'choose',
        question: 'A teammate wants Unlock a bike to show the parts inside the Ride API and inside the Lock Gateway too. What do you suggest?',
        options: [
          { id: 'second', text: 'Keep this flow at the containers, and draw a second flow inside the Ride API if its parts matter', right: true, why: 'Right. Each flow stays at one level and can be read on its own.' },
          { id: 'mix', text: 'Put the components of both containers on this flow', right: false, why: 'Then one flow reaches into two programs at once and goes stale whenever either team moves its code around.' },
          { id: 'context', text: 'Put every container of the platform on it, for context', right: false, why: 'A flow shows only what takes part. The container view is already there for the rest.' },
        ],
      },
    },
  ],
  remember: [
    '- A flow tells one feature as numbered steps along lines that are already in the model.',
    '- Only what takes part stands on it, and it keeps to one scope.',
    '- Sequence and collaboration say the same; pick the one your readers follow.',
    '- Draw flows for the few features that are tricky or copied, not one per story.',
    '- In Drillgram, New flow beside the tabs starts one; a step back along a line is a reply.',
  ].join('\n'),
} satisfies Module
