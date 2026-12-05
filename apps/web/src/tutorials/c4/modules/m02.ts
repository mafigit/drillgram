import { ROOT_VIEW_ID, ensureKind, findObject, findObjects, stateCheck } from '@drillgram/model'
import type { ElementKind, Module, ModelObject, Plan, Point } from '@drillgram/model'
import { BOXES, at, clearOfFrames, ensureBox, inside } from '../bikeShare'
import { part, partsOf, role, said, stepTexts } from '../lesson'
import { KINDS, SKETCHED_PARTS, placeOn, sketchBox } from './m01'
import type { SketchKey } from './m01'
import { PLATFORM, RIDE_STORE, STORE_TECHNOLOGY } from './m05'
import text from './m02.md?raw'

// Module 2 of the C4 course: one vocabulary. The five abstractions and how they nest, sorted on
// cards, then the mended sketch nested: Ride Platform made, the five containers of the sketch moved
// into it (`objectMovedInto` keeps their ids and lines), and a data store with no components.
// Each step's text is in m02.md.

const say = stepTexts(text)

/** What kind of box each kind of box stands in. */
const PARENT_KIND: Partial<Record<ElementKind, ElementKind>> = { container: 'softwareSystem', component: 'container', code: 'component' }

const WORD: Partial<Record<ElementKind, string>> = { softwareSystem: 'a software system', container: 'a container', component: 'a component' }

/** The people and the systems of others on the Overview, and the places their cards go once the sketch's parts are nested. */
const OVERVIEW: readonly SketchKey[] = ['fleetTechnician', 'supportAgent', 'paymentProvider', 'pushSms']

/** Whether a container keeps data: its shape or its technology says so. */
export const isStore = (o: ModelObject) => o.kind === 'container' && (o.shape === 'cylinder' || STORE_TECHNOLOGY.test(o.technology ?? ''))

// Checks.

const platform = stateCheck('platform', 'Add Ride Platform to the Overview as a software system, and say what it does', (ws) => {
  const found = findObject(ws, PLATFORM)
  if (!found) return 'There is no software system Ride Platform on the Overview yet'
  return said(found.description) ? undefined : 'Ride Platform does not say what it does yet'
})

const nested = stateCheck('nested', 'Move the five containers of the sketch into Ride Platform', (ws) => {
  const into = findObject(ws, PLATFORM)
  if (!into) return 'There is no software system Ride Platform on the Overview yet'
  for (const key of SKETCHED_PARTS) {
    if (findObject(ws, role(key))) continue
    const drawn = sketchBox(ws, key)
    return drawn ? `${drawn.name} is not inside Ride Platform yet: Move into… in its More actions puts it there` : `There is no ${BOXES[key].name} in Ride Platform yet`
  }
  return undefined
})

const parents = stateCheck('parents', 'Each container stands in a software system, each component in a container', (ws) => {
  for (const object of ws.model.objects) {
    const wanted = PARENT_KIND[object.kind]
    if (wanted === undefined) continue
    const parent = ws.model.objects.find((o) => o.id === object.parent)
    if (parent?.kind !== wanted) return `${object.name} is ${WORD[object.kind]}, so it belongs inside ${WORD[wanted]}${parent ? `, not in ${parent.name}` : ''}`
  }
  return undefined
})

const noStoreParts = stateCheck('no-store-parts', 'A data store holds no components, nor any other part', (ws) => {
  for (const store of ws.model.objects.filter(isStore)) {
    const part = partsOf(ws, store.id)[0]
    if (part) return `${part.name} is ${WORD[part.kind] ?? 'a box'} inside ${store.name}, which only keeps data`
  }
  return undefined
})

// Seeds and solutions.

/** The tables of the Ride Store, as somebody drew them: components inside it. */
export const TABLES = [
  { name: 'Trips Table', at: at(0, 0) },
  { name: 'Riders Table', at: at(1, 0) },
] as const

/** The fault of the fix step: the Ride Store opened, and its tables drawn in it as components. */
export const tablesSeed = part((plan) => {
  const store = findObject(plan.state, RIDE_STORE)?.id ?? ensureBox(plan, 'rideStore')
  if (store === undefined) return
  for (const table of TABLES) {
    if (findObjects(plan.state, { kind: 'component', name: table.name }).some((o) => o.parent === store)) continue
    plan.do({ type: 'objectAdded', view: inside(store), kind: 'component', name: table.name, details: { technology: 'PostgreSQL table', description: 'One row for each one.' }, at: table.at })
  }
})

/** The sketch's containers moved into Ride Platform, each at its place there, and the Overview tidied around it. */
const nest = part((plan) => {
  const into = ensureBox(plan, 'ridePlatform')
  if (into === undefined) return
  for (const key of SKETCHED_PARTS) {
    const drawn = findObject(plan.state, role(key)) ?? sketchBox(plan.state, key)
    if (!drawn) {
      ensureBox(plan, key)
      continue
    }
    ensureKind(plan, drawn.id, KINDS[key]!)
    if (drawn.parent !== into) plan.do({ type: 'objectMovedInto', object: drawn.id, into })
  }
  // Each in its place once all are in, and the cards around the frame out of the way: a box moved
  // in takes the first free place among the parts. In rounds, as a card around the frame may stand
  // where a part goes until the parts in their places have grown the frame and moved it clear.
  for (let round = 0; round < 3; round++) {
    clearOfFrames(plan)
    moveTo(plan, inside(into), SKETCHED_PARTS.map((key) => [findObject(plan.state, role(key))?.id, BOXES[key].at]))
  }
  moveTo(plan, ROOT_VIEW_ID, OVERVIEW.map((key) => [sketchBox(plan.state, key)?.id, BOXES[key].at]))
})

/**
 * Cards moved to their places on a view, those that stand elsewhere there. A card is not moved onto
 * another, and one may stand where another goes until that one moves: so in rounds, while any moves.
 */
function moveTo(plan: Plan, view: string, places: readonly (readonly [string | undefined, Point])[]): void {
  const away = () => places.filter(([id, to]) => {
    const now = id === undefined ? undefined : placeOn(plan.state, view, id)
    return now !== undefined && (now.x !== to.x || now.y !== to.y)
  })
  for (let left = away(), before = Infinity; left.length > 0 && left.length < before; before = left.length, left = away()) {
    for (const [id, to] of left) plan.do({ type: 'objectsMoved', view, moves: [{ object: id!, to }] })
  }
}

export default {
  id: 'one-vocabulary',
  title: 'One vocabulary',
  steps: [
    { kind: 'read', id: 'vocab-question', title: 'A size for every box', text: say('vocab-question') },
    { kind: 'read', id: 'vocab-words', title: 'The five abstractions', text: say('vocab-words') },
    {
      kind: 'quiz',
      id: 'vocab-sort',
      title: 'Which word fits?',
      text: say('vocab-sort'),
      quiz: {
        type: 'sort',
        question: 'Sort each thing into the abstraction it is, or into none of them.',
        groups: [
          { id: 'person', name: 'Person' },
          { id: 'system', name: 'Software System' },
          { id: 'container', name: 'Container' },
          { id: 'component', name: 'Component' },
          { id: 'code', name: 'Code' },
          { id: 'none', name: 'Not a C4 element' },
        ],
        cards: [
          { id: 'technician', text: 'A Fleet Technician, who repairs bikes', group: 'person', why: 'Someone who uses the software: a person. The role, not one named technician.' },
          { id: 'planner', text: "The city's Journey Planner, run by another organisation", group: 'system', why: 'Software another team builds and owns, which delivers something on its own: a software system, outside ours.' },
          { id: 'finance', text: 'Finance, an accounting package Bike Share bought', group: 'system', why: 'Bought software is still a software system. Nobody at Bike Share builds it, but they use and run it.' },
          { id: 'cron', text: 'A cron script that closes trips left open each night', group: 'container', why: 'It has to run for the system to work, as a process of its own: a container, however small.' },
          { id: 'function', text: 'A function as a service that shrinks station photos', group: 'container', why: 'Each function that runs on its own is a container, even when a cloud company starts it for you.' },
          { id: 'cache', text: 'The Redis cache of free bikes near each station', group: 'container', why: 'The Ride API keeps data in it and reads it back: a store of its own, so a container, even though it could be filled again from the Ride Store.' },
          { id: 'schema', text: 'The Ride Store schema in PostgreSQL', group: 'container', why: 'The schema is the data store one program owns: a container.' },
          { id: 'app', text: 'The Rider App on a phone', group: 'container', why: 'An app that runs on a device is a container of the system it belongs to.' },
          { id: 'server', text: 'The PostgreSQL server the schema runs on', group: 'none', why: 'The server is where the schema runs. It shows up only on a deployment view, as a node, never among the five.' },
          { id: 'squad', text: 'The Payments squad', group: 'none', why: 'A team owns software; it is not software. Show it as an owner, never as a box of its own.' },
          { id: 'context', text: 'The Pricing bounded context', group: 'none', why: 'A bounded context, Eric Evans\'s term, divides the domain. It may match a system or a group of containers, but it is none of the five.' },
          { id: 'jar', text: 'ride-api.jar, the file the build makes', group: 'none', why: 'A JAR is how code is packed for shipping, not a part of the design. The program it holds is the container.' },
          { id: 'unlock', text: 'Unlock Service, behind one interface inside the Ride API', group: 'component', why: 'A group of code with a clear interface, inside one container and not run on its own: a component.' },
          { id: 'tariff', text: 'The Tariff interface in the Go code', group: 'code', why: 'An interface in the code itself is the closest level: code.' },
        ],
      },
    },
    {
      kind: 'do',
      id: 'vocab-platform',
      title: 'The system around them',
      text: say('vocab-platform'),
      showMe: ['add-shape'],
      hints: ['Add shape has Software System in the C4 library.', 'Its description: lets riders find, unlock, ride and pay for a bike.'],
      checks: [platform],
      solve: part((plan) => void ensureBox(plan, 'ridePlatform')),
    },
    {
      kind: 'do',
      id: 'vocab-nest',
      title: 'Build the nesting',
      text: say('vocab-nest'),
      hints: [
        'Select the Rider App, open More actions and press Move into…, then pick Ride Platform.',
        'Do the same for the Ops Console, the Ride API, the Ride Store and the Smart Lock.',
        'Select Ride Platform and press Open to see them inside it, with their lines.',
      ],
      checks: [nested, parents],
      solve: nest,
      nav: (ws) => ({ view: inside(findObject(ws, PLATFORM)?.id ?? '') }),
    },
    {
      kind: 'fix',
      id: 'vocab-store',
      title: 'A store has no components',
      text: say('vocab-store'),
      hints: ['Open the Ride Store from its card, select both tables and delete them.', 'Changing a table into another kind of box does not help: nothing belongs inside a store.'],
      seed: tablesSeed,
      checks: [noStoreParts],
      solve: part((plan) => {
        const stores = new Set(plan.state.model.objects.filter(isStore).map((o) => o.id))
        const extra = plan.state.model.objects.filter((o) => o.parent !== undefined && stores.has(o.parent))
        if (extra.length > 0) plan.do({ type: 'objectsRemoved', objects: extra.map((o) => o.id) })
      }),
      nav: (ws) => ({ view: inside(findObject(ws, RIDE_STORE)?.id ?? '') }),
    },
    {
      kind: 'quiz',
      id: 'vocab-levels',
      title: 'How deep to go',
      text: say('vocab-levels'),
      quiz: {
        type: 'choose',
        question: 'Which levels are worth drawing for Bike Share, and keeping up to date?',
        options: [
          { id: 'context', text: 'The System Context of Ride Platform', right: true, why: 'Right. It is cheap, changes seldom, and almost anyone can read it.' },
          { id: 'containers', text: 'The containers of Ride Platform', right: true, why: 'Right. This is where the technology and the split into programs show, which every developer needs.' },
          { id: 'code', text: 'A class diagram of every package', right: false, why: 'Code changes every day, so such a diagram is stale within a week. Draw code only where a pattern needs explaining, or have a tool make it.' },
          { id: 'all', text: 'All four levels, always', right: false, why: 'C4 does not ask for every level. Draw the ones whose value is worth their upkeep; most teams stop after containers.' },
        ],
      },
    },
  ],
  remember: [
    '- Person, software system, container, component, code: one word for each kind of thing, nested in that order.',
    '- A container runs or keeps data; a component is a part inside one, never run on its own.',
    '- Servers, teams, bounded contexts and JARs are none of the five.',
    '- In Drillgram, Move into… puts a box inside another and keeps its lines.',
  ].join('\n'),
} satisfies Module
