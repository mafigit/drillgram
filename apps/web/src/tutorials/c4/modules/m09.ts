import { actionCheck, findObject, flowStyle, openView, sameName, stateCheck } from '@drillgram/model'
import type { Module, Plan, View, Workspace } from '@drillgram/model'
import { UNLOCK_FLOW, ensureBox, ensureLine, inside, show } from '../bikeShare'
import { nameOf, part, stepTexts } from '../lesson'
import { LOCK_GATEWAY, PLATFORM, RIDER_APP, RIDE_API, RIDE_STORE, SMART_LOCK, TOPIC_TECHNOLOGY } from './m05'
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

const told = stateCheck('story', 'Tell the unlock in five steps, in the order the text gives, from the Rider App to the Smart Lock', (ws) => {
  const flow = unlockFlow(ws)
  if (!flow) return noFlow
  const steps = stepsOf(ws, flow)
  const [app, api, store, gateway, lock] = [idOf(ws, RIDER_APP), idOf(ws, RIDE_API), idOf(ws, RIDE_STORE), idOf(ws, LOCK_GATEWAY), idOf(ws, SMART_LOCK)]
  const isTopic = (id: string) => TOPIC_TECHNOLOGY.test(ws.model.objects.find((o) => o.id === id)?.technology ?? '')
  // Each step as the text asks for it: between which boxes, read from where to where.
  const wanted: readonly [(s: (typeof steps)[number]) => boolean, string][] = [
    [(s) => s.from === app && s.to === api, 'the Rider App asking the Ride API to unlock the bike'],
    [(s) => s.from === api && s.to === store, 'the Ride API recording the start of the ride in the Ride Store'],
    [(s) => s.from === api && isTopic(s.to), 'the Ride API publishing the unlock request to lock-events'],
    [(s) => s.from === gateway && isTopic(s.to), 'the Lock Gateway taking the request from lock-events, along its line to the topic'],
    [(s) => s.from === gateway && s.to === lock, 'the Lock Gateway telling the Smart Lock to open'],
  ]
  for (const [at, [fits, says]] of wanted.entries()) {
    const step = steps[at]
    if (!step || step.step.reverse || !fits(step)) return `Step ${at + 1} is ${says}`
  }
  return undefined
})

const oneScope = stateCheck('one-scope', 'Only what takes part stands on the flow, all at the level of containers', (ws) => {
  const flow = unlockFlow(ws)
  if (!flow) return noFlow
  const steps = stepsOf(ws, flow)
  if (steps.length === 0) return 'The flow has no steps yet, so nothing on it takes part'
  const ends = new Set(steps.flatMap((s) => [s.from, s.to]))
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
  const answers = steps.filter((s) => s.from === lock && s.to === gateway)
  const reply = answers.find((s) => s.step.reverse) ?? answers[0]
  if (reply && !reply.step.reverse) return "The lock's answer goes along its own line, which reports that it is shut: the answer belongs on the line of the command, Sends open commands to, marked as a reply"
  if (!reply) return 'The Smart Lock does not answer the Lock Gateway yet: add a reply back along the line Sends open commands to'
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
      hints: ['Pick the line Sends open commands to again, from the Lock Gateway to the Smart Lock, and mark the step as a reply.', 'The last step goes back along the line Asks for bikes and starts rides through, from the Rider App to the Ride API.'],
      checks: [replied],
      solve: part((plan) => tell(plan, UNLOCK_FLOW.steps.length)),
      nav: toFlow,
    },
    {
      kind: 'do',
      id: 'runtime-sequence',
      title: 'Same story, other picture',
      text: say('runtime-sequence'),
      hints: ['Flow style sits beside the tabs while the flow is open: press Sequence.', 'If the list of steps covers the word Sequence, press its sign, just left of it.'],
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
          {
            id: 'end-ride',
            text: 'End a ride and charge for it',
            right: true,
            why: 'Right. It waits on the lock and then on the Payment Provider, and a charge that fails leaves a finished ride unpaid, which somebody has to follow up.',
          },
          { id: 'no-answer', text: 'A lock that does not answer', right: true, why: 'Right. Both reasons at once: the lock may never answer, and the ride already recorded and the bike already booked must be let go again.' },
          { id: 'email', text: "Change a rider's e-mail address", right: false, why: 'One request and one write, both Bike Share\'s own. Nothing waits on others, nothing needs undoing.' },
          { id: 'map', text: 'Show free bikes on the map', right: false, why: 'The tiles may come late from the Map Service, but nothing goes wrong that must be put right: the app just draws them later.' },
          { id: 'trips', text: 'List past trips', right: false, why: 'A single read of the Ride Store. If it fails, the rider asks again.' },
          { id: 'station', text: 'Add a station in the Ops Console', right: false, why: 'One form and one write, inside the platform.' },
          { id: 'planner', text: 'Let the Journey Planner read free bikes', right: false, why: 'Here the city waits on Bike Share, not the other way round, and a read leaves nothing to undo.' },
          { id: 'broken', text: 'Mark a bike as broken', right: false, why: 'One write from the Ops Console; if it fails, the technician presses again.' },
          { id: 'price', text: 'Show the price before a ride', right: false, why: 'The Ride API asks Pricing inside one program and answers. No one outside to wait for.' },
          { id: 'wording', text: 'Change the wording of the receipt', right: false, why: 'Nothing runs differently at all: the text changes, the steps do not.' },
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
        question: 'Support wants Unlock a bike to show that the Lock Gateway tries a command three times when the lock does not answer. What do you suggest?',
        options: [
          {
            id: 'say-it',
            text: 'Keep the boxes as they are, and say it in the text of step 5: the gateway tries up to three times',
            right: true,
            why: 'Right. The retry happens inside one step of this flow. Its words can say so, and the flow stays at the level of containers.',
          },
          {
            id: 'function',
            text: "Add the gateway's Go function that retries as a box between the Lock Gateway and the Smart Lock",
            right: false,
            why: 'A function is code, several levels further down. Beside containers, a reader can no longer tell which boxes are programs and which are lines of one.',
          },
          {
            id: 'store',
            text: 'Add a step from the Smart Lock to the Ride Store, since each try ends up recorded there',
            right: false,
            why: 'There is no such line: the lock talks to the Lock Gateway alone, and steps go only along lines of the model. Its tries reach the store through the gateway.',
          },
        ],
      },
    },
  ],
  remember: [
    '- A flow tells one feature as numbered steps along lines that are already in the model; an answer goes back along its line as a reply.',
    '- Only the boxes that take part stand on it, all at one level of zoom.',
    '- Sequence and collaboration hold the same steps; pick the one your readers follow.',
    '- Draw a flow where a feature waits on something outside your control, or must undo work when a step fails.',
    '- In Drillgram, New flow beside the tabs starts one; a step back along a line is a reply.',
  ].join('\n'),
} satisfies Module
