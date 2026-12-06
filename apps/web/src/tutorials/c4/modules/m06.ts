import { findObject, sameName, stateCheck } from '@drillgram/model'
import type { Module, ModelObject, Workspace } from '@drillgram/model'
import { BOXES, LINES, boxId, ensureBox, ensureLine, inside, lineId, matchOf } from '../bikeShare'
import { nameOf, part, partsOf, said, stepTexts, wordsLacking } from '../lesson'
import { FLEET_FEATURES, REPAIRS_LINE, fleetFeaturesSeed } from '../seeds'
import { STORE_TECHNOLOGY, TOPIC_TECHNOLOGY } from './m05'
import text from './m06.md?raw'

// Module 6 of the C4 course: is it one container? Two questions from c4model.com's definition (is
// it released on its own, does it run or keep data apart) merge the three features the fleet team
// drew as containers (`fleetFeaturesSeed`, seeds.ts) into one program, and add the store they keep
// their data in. Each step's text is in m06.md.

const say = stepTexts(text)

/** A container that keeps data: a database schema, files. */
const isStore = (object: ModelObject) => STORE_TECHNOLOGY.test(object.technology ?? '') || object.shape === 'cylinder' || object.shape === 'bucket'
/** A container that carries messages: a topic, a queue. */
const isTopic = (object: ModelObject) => TOPIC_TECHNOLOGY.test(object.technology ?? '') || object.shape === 'queue'
/** A container that is a program: one that neither keeps data nor carries messages. */
export const isProgram = (object: ModelObject) => object.kind === 'container' && !isStore(object) && !isTopic(object)

const FLEET = matchOf('fleetManagement')
const fleetParts = (ws: Workspace) => partsOf(ws, findObject(ws, FLEET)?.id).filter((o) => o.kind === 'container')

/** Names in a row: "A, B and C". */
const listed = (names: readonly string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

const oneProgram = stateCheck('one-program', 'What is released together is one container: Fleet Management runs one program', (ws) => {
  if (!findObject(ws, FLEET)) return 'There is no software system Fleet Management yet'
  const programs = fleetParts(ws).filter(isProgram)
  return programs.length > 1 ? `${listed(programs.map((o) => o.name))} are built and released as one program: make them one container` : undefined
})

const fleetSplit = stateCheck('fleet-split', 'Fleet Management holds a program and a store for its data, the program writing to the store with a protocol', (ws) => {
  if (!findObject(ws, FLEET)) return 'There is no software system Fleet Management yet'
  const parts = fleetParts(ws)
  const store = parts.find(isStore)
  const program = parts.find(isProgram)
  if (!store) return 'Fleet Management has no container for its data yet'
  if (!program) return 'Fleet Management has no container for its program yet'
  const missing = wordsLacking(program) ?? wordsLacking(store)
  if (missing) return missing
  const there = ws.model.connections.find((c) => c.from === program.id && c.to === store.id)
  const back = ws.model.connections.find((c) => c.from === store.id && c.to === program.id)
  if (!there && back) return `The line between ${program.name} and ${store.name} points the wrong way: ${program.name} is the one that keeps its data in ${store.name}, so delete it and draw it from the other end`
  if (!there || !said(there.label)) return `There is no labelled line from ${program.name} to ${store.name} yet`
  return said(there.technology) ? undefined : `The line from ${program.name} to ${nameOf(ws, store.id)} says no protocol yet`
})

export default {
  id: 'one-container',
  title: 'Is it one container?',
  steps: [
    { kind: 'read', id: 'one-container-rule', title: 'What makes a container', text: say('one-container-rule') },
    {
      kind: 'fix',
      id: 'one-container-split',
      title: 'Three boxes, one program',
      text: say('one-container-split'),
      hints: [
        'Fleet Management stands on the Overview. If the key hides its card, scroll the canvas until the card is clear, select it and press Open.',
        'Edit Repairs: call it Fleet API, keep Go as its technology, and say that it plans repair jobs and moves.',
        'Select Moves and Parts and delete them: their lines go with them.',
        'Add a container Fleet Store, technology PostgreSQL schema, and draw a line from the Fleet API to it with SQL as its protocol.',
      ],
      seed: fleetFeaturesSeed,
      checks: [oneProgram, fleetSplit],
      solve: part((plan) => {
        const fleet = ensureBox(plan, 'fleetManagement')
        if (fleet === undefined) return
        const programs = fleetParts(plan.state).filter(isProgram)
        const api = programs.find((o) => sameName(o.name, BOXES.fleetApi.name)) ?? programs.find((o) => sameName(o.name, FLEET_FEATURES[0].name)) ?? programs[0]
        if (api) {
          const spec = BOXES.fleetApi
          const name = sameName(api.name, spec.name) ? api.name : spec.name
          if (name !== api.name || api.technology !== spec.technology || api.description !== spec.description) {
            plan.do({ type: 'objectEdited', object: api.id, name, details: { technology: spec.technology, description: spec.description } })
          }
          const others = programs.filter((o) => o.id !== api.id).map((o) => o.id)
          if (others.length > 0) plan.do({ type: 'objectsRemoved', objects: others })
        }
        const store = ensureBox(plan, 'fleetStore')
        // A line drawn from the store to the program points the wrong way: it goes, and the right one comes.
        const program = boxId(plan.state, 'fleetApi')
        const back = plan.state.model.connections.filter((c) => c.from === store && c.to === program).map((c) => c.id)
        if (back.length > 0) plan.do({ type: 'connectionsRemoved', connections: back })
        // The merged program plans moves too, which the line from the fault's Repairs left out.
        const plans = plan.state.model.connections.find((c) => c.id === lineId(plan.state, 'technicianPlans'))
        if (plans?.label === REPAIRS_LINE) plan.do({ type: 'connectionLabelled', connection: plans.id, label: LINES.technicianPlans.label })
        ensureLine(plan, 'technicianPlans')
        ensureLine(plan, 'fleetStores')
      }),
      nav: (ws) => ({ view: inside(findObject(ws, FLEET)?.id ?? '') }),
    },
    {
      kind: 'quiz',
      id: 'one-container-data',
      title: 'Where the data stays',
      text: say('one-container-data'),
      quiz: {
        type: 'choose',
        question: 'The Fleet API keeps things in these places. Which of them get a container of their own on the view of Fleet Management?',
        options: [
          {
            id: 'store',
            text: 'The Fleet Store, a PostgreSQL schema of repair jobs, moves and parts',
            right: true,
            why: 'Right. Its data lives outside the program, the Fleet API reaches it over the network, and it is still there after every restart and every release.',
          },
          {
            id: 'photos',
            text: 'A bucket for the photos technicians take of damaged bikes, if the team adds one',
            right: true,
            why: 'Right. The photos outlast the program and live apart from it; the Ops Console could even show them without asking the Fleet API.',
          },
          {
            id: 'memory',
            text: "The list of today's moves that the Fleet API keeps in memory between requests",
            right: false,
            why: 'It lives inside the program and is gone when it restarts. That is how the Fleet API works inside, not a part of its own.',
          },
          {
            id: 'settings',
            text: 'The file of settings that ships inside the Fleet API\'s release',
            right: false,
            why: 'It is built and shipped with the program, so by the first question it is a piece of the Fleet API, not a part of its own.',
          },
          {
            id: 'catalogue',
            text: "The bike maker's parts catalogue, which the Fleet API looks up over HTTPS",
            right: false,
            why: 'It is data, and it outlasts every restart, but the bike maker keeps it and decides its shape. It is a system of its own, drawn outside Fleet Management with a line to it.',
          },
        ],
      },
    },
    {
      kind: 'quiz',
      id: 'one-container-which',
      title: 'One or two?',
      text: say('one-container-which'),
      quiz: {
        type: 'sort',
        question: 'Is each pair one container, or two?',
        groups: [
          { id: 'one', name: 'One container' },
          { id: 'two', name: 'Two containers' },
        ],
        cards: [
          { id: 'spa', text: 'The Ops Console and the styles and images it ships with', group: 'one', why: 'Built and released with the app, and loaded into its browser tab: one container.' },
          { id: 'library', text: 'The Ride API and the pricing library it imports', group: 'one', why: 'The library goes out inside the program that imports it. At most it is a component of the Ride API.' },
          { id: 'two-releases', text: 'The Rider App and the Ride API, which one team builds', group: 'two', why: 'One team, two releases: the app reaches phones through the app stores, the API reaches the servers. Who builds them does not merge them.' },
          {
            id: 'night-job',
            text: 'The Ride API and a nightly job, built from the same code, that closes rides left open',
            group: 'two',
            why: 'Shared code, yet the job is started by a timer and runs apart from the API, on a schedule of its own. Two containers, and the job says in its description when it runs.',
          },
          { id: 'fleet', text: 'The Fleet API and the Fleet Store it keeps its data in', group: 'two', why: 'One is a program, the other data that outlives it. Released together or not, they run apart.' },
        ],
      },
    },
    { kind: 'read', id: 'one-container-skip', title: 'When the questions do not help', text: say('one-container-skip') },
  ],
  remember: [
    '- A container is a part released on its own that runs or keeps data for the system; the definition is c4model.com\'s.',
    '- Folders of one program shipped in one release are one container, whatever their names.',
    '- Data that lives apart from the program and outlasts a restart is a container; a list in memory or a file shipped inside is part of the program.',
    '- Data another company keeps for you, like the bike maker\'s parts catalogue, is a system of its own, even when you read it every day.',
    '- In Drillgram, edit a box to rename it: its lines stay, so merging boxes keeps the story.',
  ].join('\n'),
} satisfies Module
