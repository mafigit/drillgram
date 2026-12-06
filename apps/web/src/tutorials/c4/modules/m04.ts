import { ROOT_VIEW_ID, endsInPreposition, findObject, isVagueLabel, stateCheck } from '@drillgram/model'
import type { Module, Plan, Workspace } from '@drillgram/model'
import { BOXES, LINES, boxId, ensureBox, ensureLine, inside } from '../bikeShare'
import type { BoxKey, LineKey } from '../bikeShare'
import { nameOf, part, partsOf, said, stepTexts, wordsLacking } from '../lesson'
import { tutorialKey } from '../../../export/viewKey'
import { SKETCHED_PARTS } from './m01'
import { contextOf } from './m03'
import { PLATFORM } from './m05'
import text from './m04.md?raw'

// Module 4 of the C4 course: boxes and arrows that explain themselves. Every container says its
// kind, technology and job; every arrow reads as a sentence from where the action starts; two
// opposite lines that both say "API" become one that says what happens; every entry of the key
// says what it means. Each step's text is in m04.md; its two faults are seeded here.

const say = stepTexts(text)

/** The lines of the System Context, as bikeShare.ts has them. */
const CONTEXT_LINES: readonly LineKey[] = ['riderRents', 'technicianChecks', 'agentLooksUp', 'platformCharges', 'platformMaps', 'platformNotifies', 'plannerReads']

/** The id of a box of the example. */
const idOf = boxId

/** The lines between Ride Platform and the boxes around it on the Overview. */
function contextLines(ws: Workspace) {
  const platform = findObject(ws, PLATFORM)
  if (!platform) return []
  const top = new Set(ws.model.objects.filter((o) => o.parent === undefined).map((o) => o.id))
  return ws.model.connections.filter((c) => (c.from === platform.id && top.has(c.to)) || (c.to === platform.id && top.has(c.from)))
}

/** The meanings Bike Share's key gives the entries of the System Context. */
const MEANINGS: Readonly<Record<string, string>> = {
  'kind:person': 'Somebody who uses the software on the view: a role, such as every rider, not one named person',
  'kind:softwareSystem': 'Software that gives its users something on its own, built and owned by one team',
  external: 'Built and run by another company or the city, and only used here',
  relationship: 'Read it from the box it starts at, through its label, to the box it points at',
  lifted: 'Stands for the lines of the parts inside, one level down',
}

// Checks.

const elementWords = stateCheck('element-words', 'Every container of Ride Platform says its technology and its job', (ws) => {
  const platform = findObject(ws, PLATFORM)
  if (!platform) return 'There is no software system Ride Platform yet'
  const parts = partsOf(ws, platform.id).filter((o) => o.kind === 'container')
  if (parts.length === 0) return 'Ride Platform has no containers yet'
  for (const part of parts) {
    const lacking = wordsLacking(part)
    if (lacking) return lacking
  }
  return undefined
})

const sentences = stateCheck('sentences', 'Every line of the System Context reads as a sentence that runs on into the box it points at', (ws) => {
  for (const line of contextLines(ws)) {
    const [from, to] = [nameOf(ws, line.from), nameOf(ws, line.to)]
    const label = (line.label ?? '').trim()
    if (label === '') return `The line from ${from} to ${to} says nothing yet`
    if (isVagueLabel(label)) return `"${label}" tells nothing: say what ${from} does with ${to}`
    if (!endsInPreposition(label)) return `"${label}" on the line from ${from} to ${to} does not run on into ${to}: end it on the small word that leads into ${to}`
  }
  return undefined
})

/** The two arrows the step turns round: from where the action starts to where it goes. */
const RIGHT_WAY: readonly [BoxKey, BoxKey][] = [
  ['ridePlatform', 'mapService'],
  ['journeyPlanner', 'ridePlatform'],
]

const directions = stateCheck('directions', 'Each arrow starts at the box that starts the action', (ws) => {
  for (const [start, end] of RIGHT_WAY) {
    const [from, to] = [idOf(ws, start), idOf(ws, end)]
    if (from === undefined || to === undefined) return `There is no ${BOXES[from === undefined ? start : end].name} on the Overview yet`
    if (!ws.model.connections.some((c) => c.from === from && c.to === to && said(c.label)) && !turnedRound(ws, from, to)) return `There is no line from ${nameOf(ws, from)} to ${nameOf(ws, to)} yet`
  }
  // Any line of the view turned round, though its label still reads as the old sentence.
  for (const key of CONTEXT_LINES) {
    const [from, to] = [idOf(ws, LINES[key].from), idOf(ws, LINES[key].to)]
    if (from !== undefined && to !== undefined && turnedRound(ws, from, to)) return `The arrow between ${nameOf(ws, from)} and ${nameOf(ws, to)} points the wrong way: ${nameOf(ws, from)} starts it`
  }
  return undefined
})

/** Whether a line runs from `to` back to `from`, where the action starts at `from`. */
const turnedRound = (ws: Workspace, from: string, to: string) => ws.model.connections.some((c) => c.from === to && c.to === from)

const oneLine = stateCheck('one-line', 'One line between Ride Platform and the Payment Provider, which says what happens', (ws) => {
  const [platform, payment] = [idOf(ws, 'ridePlatform'), idOf(ws, 'paymentProvider')]
  if (platform === undefined || payment === undefined) return 'Ride Platform or the Payment Provider is not on the Overview'
  const between = ws.model.connections.filter((c) => (c.from === platform && c.to === payment) || (c.from === payment && c.to === platform))
  if (between.length === 0) return 'There is no line between Ride Platform and the Payment Provider'
  if (between.length > 1) return 'There are still two lines between Ride Platform and the Payment Provider: the answer comes back on the same line'
  const line = between[0]!
  if (line.from !== platform) return 'The line starts at the Payment Provider, but Ride Platform is the one that asks'
  const label = (line.label ?? '').trim()
  if (label === '' || isVagueLabel(label) || !endsInPreposition(label)) return `"${label}" does not say what Ride Platform does with the Payment Provider yet`
  return undefined
})

const keyMeanings = stateCheck('key-meanings', 'Every entry of the key of the System Context says what it means', (ws, nav, key) => {
  const view = contextOf(ws)
  if (!view) return 'Ride Platform has no System Context view yet'
  if (nav.view !== view.id) return 'Open the System Context of Ride Platform: its key is the one to explain'
  if (key.length === 0) return 'The key of the System Context lists nothing yet'
  const open = key.find((entry) => !said(ws.key?.meanings[entry.id]))
  return open && `"${open.words}" in the key does not say what it means yet: press it in the key`
})

// Seeds and solutions.

/** A line of the example, there and saying what it should: its label ends in a preposition. */
function sayLine(plan: Plan, key: LineKey): void {
  const id = ensureLine(plan, key)
  const line = plan.state.model.connections.find((c) => c.id === id)
  if (line && !endsInPreposition(line.label ?? '')) plan.do({ type: 'connectionLabelled', connection: line.id, label: LINES[key].label })
}

/** The line from one box to another, turned round: the one there taken away, one the other way drawn with its label. */
function turned(plan: Plan, from: string, to: string, label: string): void {
  const there = plan.state.model.connections.filter((c) => c.from === from && c.to === to).map((c) => c.id)
  if (there.length > 0) plan.do({ type: 'connectionsRemoved', connections: there })
  if (!plan.state.model.connections.some((c) => c.from === to && c.to === from)) plan.do({ type: 'connected', view: ROOT_VIEW_ID, from: to, to: from, label })
}

/** The fault of the first fix step: two arrows turned round, and a line that only says "uses". */
export const turnedSeed = part((plan) => {
  const [platform, map, planner, technician] = (['ridePlatform', 'mapService', 'journeyPlanner', 'fleetTechnician'] as const).map((key) => ensureBox(plan, key))
  if (platform === undefined || map === undefined || planner === undefined || technician === undefined) return
  turned(plan, platform, map, LINES.platformMaps.label)
  turned(plan, planner, platform, LINES.plannerReads.label)
  const says = plan.state.model.connections.find((c) => c.from === technician && c.to === platform)
  if (!says) plan.do({ type: 'connected', view: ROOT_VIEW_ID, from: technician, to: platform, label: 'uses' })
  else if (says.label !== 'uses') plan.do({ type: 'connectionLabelled', connection: says.id, label: 'uses' })
})

/** The fault of the second fix step: a call to the Payment Provider and its answer, two lines that both say "API". */
export const apiSeed = part((plan) => {
  const [platform, payment] = (['ridePlatform', 'paymentProvider'] as const).map((key) => ensureBox(plan, key))
  if (platform === undefined || payment === undefined) return
  const out = plan.state.model.connections.find((c) => c.from === platform && c.to === payment)
  if (!out) plan.do({ type: 'connected', view: ROOT_VIEW_ID, from: platform, to: payment, label: 'API' })
  else if (out.label !== 'API') plan.do({ type: 'connectionLabelled', connection: out.id, label: 'API' })
  if (!plan.state.model.connections.some((c) => c.from === payment && c.to === platform)) plan.do({ type: 'connected', view: ROOT_VIEW_ID, from: payment, to: platform, label: 'API' })
})

const toContext = (ws: Workspace) => ({ view: contextOf(ws)?.id ?? ROOT_VIEW_ID })

export default {
  id: 'boxes-and-arrows',
  title: 'Boxes and arrows that explain themselves',
  steps: [
    { kind: 'read', id: 'arrows-question', title: 'Read by more than eyes', text: say('arrows-question') },
    {
      kind: 'fix',
      id: 'arrows-flip',
      title: 'Who sends the first message?',
      text: say('arrows-flip'),
      showMe: ['views'],
      hints: [
        'There is no turning a line round: delete it, then draw it again from the other end.',
        'The Journey Planner reads where bikes are free from Ride Platform, so its arrow starts at the Journey Planner.',
        'Ride Platform gets street maps and routes from the Map Service, so that arrow starts at Ride Platform.',
      ],
      seed: turnedSeed,
      checks: [sentences, directions],
      solve: part((plan) => {
        const [platform, map, planner] = (['ridePlatform', 'mapService', 'journeyPlanner'] as const).map((key) => idOf(plan.state, key))
        const wrong = plan.state.model.connections.filter((c) => (c.from === map && c.to === platform) || (c.from === platform && c.to === planner)).map((c) => c.id)
        if (wrong.length > 0) plan.do({ type: 'connectionsRemoved', connections: wrong })
        CONTEXT_LINES.forEach((key) => sayLine(plan, key))
      }),
      nav: toContext,
    },
    {
      kind: 'fix',
      id: 'arrows-merge',
      title: 'Two lines that say API',
      text: say('arrows-merge'),
      hints: [
        'Delete the line from the Payment Provider back to Ride Platform: the answer travels on the call.',
        'Label the other one: Ride Platform charges riders through the Payment Provider.',
      ],
      seed: apiSeed,
      checks: [oneLine],
      solve: part((plan) => {
        const [platform, payment] = [idOf(plan.state, 'ridePlatform'), idOf(plan.state, 'paymentProvider')]
        const back = plan.state.model.connections.filter((c) => c.from === payment && c.to === platform).map((c) => c.id)
        if (back.length > 0) plan.do({ type: 'connectionsRemoved', connections: back })
        sayLine(plan, 'platformCharges')
      }),
      nav: toContext,
    },
    {
      kind: 'do',
      id: 'arrows-key',
      title: 'What the key means',
      text: say('arrows-key'),
      showMe: ['key'],
      hints: ['Press an entry of the key: a field opens for its meaning; Enter keeps it.', 'External, for example: built and run by another company; Bike Share only uses it.'],
      checks: [keyMeanings],
      solve: part((plan) => {
        const view = contextOf(plan.state)
        if (!view) return
        for (const entry of tutorialKey(plan.state, { view: view.id })) {
          if (said(plan.state.key?.meanings[entry.id])) continue
          plan.do({ type: 'keyMeaningSet', entry: entry.id, label: entry.words, meaning: MEANINGS[entry.id] ?? `${entry.words}, as Bike Share draws it` })
        }
      }),
      nav: toContext,
    },
    {
      kind: 'do',
      id: 'arrows-elements',
      title: 'Name, kind, technology, job',
      text: say('arrows-elements'),
      hints: [
        'Open Ride Platform: select its card on the Overview and press Open.',
        'Select a container and press Edit: the description is a field of its form.',
        'Rider App: mobile app that finds a free bike, unlocks it and shows the ride.',
      ],
      checks: [elementWords],
      solve: part((plan) => SKETCHED_PARTS.forEach((key) => ensureBox(plan, key))),
      nav: (ws) => ({ view: inside(findObject(ws, PLATFORM)?.id ?? '') }),
    },
    {
      kind: 'quiz',
      id: 'arrows-label',
      title: 'Which label?',
      text: say('arrows-label'),
      quiz: {
        type: 'choose',
        question: 'Which label is best for the line from Ride Platform to the Push & SMS Service?',
        options: [
          { id: 'sends', text: 'Sends receipts and alerts through', right: true, why: 'Right. It says what happens, and from start to end it makes one sentence: Ride Platform sends receipts and alerts through the Push & SMS Service.' },
          { id: 'noun', text: 'Notifications', right: false, why: 'A noun names a topic, not what happens. Who sends them, to whom, and why?' },
          { id: 'uses', text: 'Uses', right: false, why: 'Every line means that one box uses another. The label is there to say how.' },
          { id: 'tech', text: 'HTTPS/JSON', right: false, why: 'That is how, not what: it belongs in the technology of the line, next to a label that says what it is for.' },
        ],
      },
    },
    { kind: 'read', id: 'arrows-skip', title: 'When fewer words will do', text: say('arrows-skip') },
  ],
  remember: [
    '- A box says its name, its kind and technology, and its job in one line.',
    '- An arrow starts where the first message comes from; with its label it reads as a true sentence.',
    '- One arrow for asking and answering; a second only when the other side starts something by itself.',
    '- No label says only uses, data or API, and every entry of the key says what it means.',
    '- In Drillgram, press an entry of the key to give it a meaning for the whole workspace.',
  ].join('\n'),
} satisfies Module
