import { findObject, sameName, stateCheck } from '@drillgram/model'
import type { Module, ModelObject, Workspace } from '@drillgram/model'
import { BOXES, LINES, ensureBox, ensureLine, inside, lineId, matchOf } from '../bikeShare'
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
        ensureBox(plan, 'fleetStore')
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
      id: 'one-container-server',
      title: 'Server or schema?',
      text: say('one-container-server'),
      quiz: {
        type: 'sort',
        question: 'Sort each thing by where it belongs in the model.',
        groups: [
          { id: 'container', name: 'A container' },
          { id: 'deployment', name: 'Where containers run' },
          { id: 'smaller', name: 'Too small for a box' },
        ],
        cards: [
          { id: 'ride-store', text: 'The ride schema: riders, bikes, stations, trips', group: 'container', why: 'A schema is data one program owns and reaches over the network: a container.' },
          { id: 'fleet-store', text: 'The fleet schema: repair jobs and moves', group: 'container', why: 'It belongs to the Fleet API alone, so it is a container of Fleet Management.' },
          { id: 'server', text: 'The PostgreSQL server both schemas live on', group: 'deployment', why: 'The server is the place the schemas run in: a deployment node, drawn on a deployment view.' },
          { id: 'managed', text: "The cloud company's managed database service", group: 'deployment', why: 'A managed service is where you put your schemas: deployment again, not a part of your design.' },
          { id: 'table', text: 'The table of trips', group: 'smaller', why: 'A table is a detail inside a schema. An entity diagram can show tables; the container view does not.' },
        ],
      },
    },
    {
      kind: 'quiz',
      id: 'one-container-shared',
      title: 'One server, two schemas',
      text: say('one-container-shared'),
      quiz: {
        type: 'choose',
        question: 'The Ride Store and the Fleet Store end up on one PostgreSQL server. How many containers is that?',
        options: [
          { id: 'two', text: 'Two: one schema for each team', right: true, why: 'Right. Each schema has its own owner and its own program. That they share a server is a fact about deployment.' },
          { id: 'one', text: 'One: it is a single database server', right: false, why: 'The server is where they run, which the deployment view shows. Drawn as one box, nobody could see which team owns which data.' },
          { id: 'three', text: 'Three: the server and both schemas', right: false, why: 'The server is not a container. It is a node on the deployment view that the two schemas are placed in.' },
        ],
      },
    },
    {
      kind: 'quiz',
      id: 'one-container-which',
      title: 'Which are one?',
      text: say('one-container-which'),
      quiz: {
        type: 'choose',
        question: 'Which of these are one container each, by the two questions?',
        options: [
          { id: 'spa', text: 'The Ops Console with the styles and images it ships with', right: true, why: 'Right. They are built and released with the app and load into its browser tab: one container.' },
          { id: 'library', text: 'The Ride API with the pricing library it imports', right: true, why: 'Right. The library ships inside the program that imports it; at most it is a component.' },
          { id: 'two-releases', text: 'The Rider App and the Ride API, which one team builds', right: false, why: 'One team, two releases: the app goes out through the app stores, the API to the servers. Two containers.' },
          { id: 'broker', text: 'The Lock Gateway with the MQTT broker it connects to', right: false, why: 'The broker runs on its own, and the topics on it are containers of their own, such as lock-events.' },
        ],
      },
    },
    { kind: 'read', id: 'one-container-skip', title: 'When the questions do not help', text: say('one-container-skip') },
  ],
  remember: [
    '- A container runs or keeps data for the system and is released on its own: c4model.com defines it so.',
    '- Features shipped in one release are one container, however many folders the code has.',
    '- A database server is where schemas run; each schema with its own owner is a container.',
    '- Two schemas on one server are two containers; the shared server shows on the deployment view.',
    '- In Drillgram, edit a box to rename it: its lines stay, so merging boxes keeps the story.',
  ].join('\n'),
} satisfies Module
