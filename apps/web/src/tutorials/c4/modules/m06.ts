import { findObject, sameName, stateCheck } from '@drillgram/model'
import type { Module, ModelObject, Workspace } from '@drillgram/model'
import { BOXES, ensureBox, ensureLine, inside, matchOf } from '../bikeShare'
import { nameOf, part, partsOf, said, stepTexts, wordsLacking } from '../lesson'
import { BIKE_BACKEND, bikeBackendSeed } from '../seeds'
import { STORE_TECHNOLOGY } from './m05'
import text from './m06.md?raw'

// Module 6 of the C4 course: is it one container? The same-process test splits the "Bike backend"
// of Fleet Management (`bikeBackendSeed`, seeds.ts) into a program and its data. Each step's text
// is in m06.md.

const say = stepTexts(text)

/** A technology that names a program's language or framework. */
export const RUNTIME = /\b(go|golang|java|kotlin|scala|node|nodejs|deno|python|django|flask|ruby|rails|php|rust|elixir|spring|express)\b|\.net\b|c#/i
/** A technology that names a database server or a message broker: a process of its own. */
export const STORE_PRODUCT = /postgres|mysql|maria ?db|mongo|redis|oracle|sql server|mssql|cassandra|dynamo|elasticsearch|kafka|rabbitmq|mosquitto|couchdb|neo4j/i

/** Whether a box's technology names a program and a store that run in processes of their own. */
export const mixed = (object: ModelObject) => RUNTIME.test(object.technology ?? '') && STORE_PRODUCT.test(object.technology ?? '')
const isStore = (object: ModelObject) => !mixed(object) && (STORE_TECHNOLOGY.test(object.technology ?? '') || object.shape === 'cylinder')

const FLEET = matchOf('fleetManagement')
const fleetParts = (ws: Workspace) => partsOf(ws, findObject(ws, FLEET)?.id).filter((o) => o.kind === 'container')

const noMixed = stateCheck('no-mixed', 'No container names a program and a database in one', (ws) => {
  const both = ws.model.objects.find((o) => o.kind === 'container' && mixed(o))
  return both && `${both.name} says ${both.technology}: those never run in one process, so they are two containers`
})

const fleetSplit = stateCheck('fleet-split', 'Fleet Management holds a program and a store for its data, the program writing to the store with a protocol', (ws) => {
  if (!findObject(ws, FLEET)) return 'There is no software system Fleet Management yet'
  const parts = fleetParts(ws)
  const store = parts.find(isStore)
  const program = parts.find((o) => !mixed(o) && !isStore(o))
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
    { kind: 'read', id: 'one-container-test', title: 'One process, one container', text: say('one-container-test') },
    {
      kind: 'fix',
      id: 'one-container-split',
      title: 'Split the Bike backend',
      text: say('one-container-split'),
      touch: say('one-container-split').replace('double-click', 'double-tap'),
      hints: [
        'Edit the Bike backend: call it Fleet API, technology Go, and say that it plans repair jobs and moves.',
        'Add a container Fleet Store, technology PostgreSQL schema, for repair jobs, moves and parts in stock.',
        'Draw a line from the Fleet API to the Fleet Store that says what it keeps there, with SQL as its protocol.',
      ],
      seed: bikeBackendSeed,
      checks: [noMixed, fleetSplit],
      solve: part((plan) => {
        const fleet = ensureBox(plan, 'fleetManagement')
        if (fleet === undefined) return
        const parts = fleetParts(plan.state)
        const api = parts.find((o) => sameName(o.name, BOXES.fleetApi.name))
        const backend = api ?? parts.find((o) => sameName(o.name, BIKE_BACKEND.name)) ?? parts.find(mixed)
        if (backend && (backend !== api || mixed(backend))) {
          plan.do({ type: 'objectEdited', object: backend.id, name: api ? backend.name : BOXES.fleetApi.name, details: { technology: BOXES.fleetApi.technology, description: BOXES.fleetApi.description } })
        }
        ensureBox(plan, 'fleetStore')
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
        question: 'Which of these pass the same-process test as one container?',
        options: [
          { id: 'spa', text: 'The Ops Console with the styles and images it ships with', right: true, why: 'Right. The files load into the same browser tab as the app: one container.' },
          { id: 'library', text: 'The Ride API with the pricing library it imports', right: true, why: 'Right. A library runs inside the program that imports it; at most it is a component.' },
          { id: 'database', text: 'A Go program with the PostgreSQL it stores in', right: false, why: 'PostgreSQL is a server of its own, a separate process: the program and its schema are two containers.' },
          { id: 'broker', text: 'The Lock Gateway with the MQTT broker it connects to', right: false, why: 'The broker runs on its own, and the topics on it are containers of their own, such as lock-events.' },
        ],
      },
    },
    { kind: 'read', id: 'one-container-skip', title: 'When the test does not help', text: say('one-container-skip') },
  ],
  remember: [
    '- Ask of each container: can all it names run in one process? If not, it is two.',
    '- A database server is where schemas run; each schema with its own owner is a container.',
    '- Two schemas on one server are two containers; the shared server shows on the deployment view.',
    '- In Drillgram, edit a box to rename it: its lines stay, so splitting keeps the story.',
  ].join('\n'),
} satisfies Module
