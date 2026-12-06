import { ROOT_VIEW_ID, ensureKind, isGenericName, isVagueLabel, openView, sameName, stateCheck } from '@drillgram/model'
import type { BoxKind, Module, ModelObject, Plan, Point, Workspace } from '@drillgram/model'
import { BOXES, LINES } from '../bikeShare'
import type { BoxKey } from '../bikeShare'
import { nameOf, part, said, stepTexts } from '../lesson'
import { POLLING_LINE, SKETCH, sketchSeed } from '../seeds'
import { OPS_CONSOLE, RIDER_APP, RIDE_API, RIDE_STORE, SMART_LOCK } from './m05'
import text from './m01.md?raw'

// Module 1 of the C4 course: why diagrams confuse. The learner mends the first sketch of Bike
// Share (`sketchSeed`) in the order the city's question leads through it: a label on every line,
// the kind of every box, a technology where it is a decision, then names from the domain. Each step's text
// is in m01.md. The boxes of the sketch keep their ids from here on: module 2 nests them in Ride
// Platform (`objectMovedInto`), so each is known by its name, the sketch's or the example's,
// whatever kind it is by then.

const say = stepTexts(text)

const names = (match: { name?: string | readonly string[] }): readonly string[] => (typeof match.name === 'string' ? [match.name] : (match.name ?? []))

/** The names that are right for each box the sketch becomes, loosely. */
export const NAMES = {
  rider: ['Rider', 'Riders', 'Customer'],
  fleetTechnician: ['Fleet Technician', 'Technician', 'Mechanic', 'Fleet Technicians', 'Fleet Staff'],
  supportAgent: ['Support Agent', 'Support', 'Agent', 'Customer Support', 'Support Agents', 'Support Staff'],
  riderApp: names(RIDER_APP),
  opsConsole: names(OPS_CONSOLE),
  rideApi: names(RIDE_API),
  rideStore: names(RIDE_STORE),
  smartLock: names(SMART_LOCK),
  paymentProvider: ['Payment Provider', 'Payments Provider', 'Payment Service', 'Payment Gateway', 'Card Payments'],
  pushSms: ['Push & SMS Service', 'Push and SMS Service', 'Push & SMS', 'Push and SMS', 'SMS Service', 'Messaging Service', 'Notification Service'],
} as const satisfies Partial<Record<BoxKey, readonly string[]>>

export type SketchKey = keyof typeof NAMES

/** Which box of the example a box of the sketch is, by its name then or now; none for any other box. */
export function sketchKey(object: ModelObject): SketchKey | undefined {
  const drawn = SKETCH.find((box) => sameName(object.name, box.name))
  if (drawn) return drawn.becomes[0]
  return (Object.keys(NAMES) as SketchKey[]).find((key) => sameName(object.name, NAMES[key]))
}

/** The box of the sketch that is a box of the example, wherever it stands now. */
export const sketchBox = (ws: Workspace, key: SketchKey): ModelObject | undefined => ws.model.objects.find((o) => sketchKey(o) === key)

/** The parts of Ride Platform the sketch drew as boxes of their own. */
export const SKETCHED_PARTS = ['riderApp', 'opsConsole', 'rideApi', 'rideStore', 'smartLock'] as const satisfies readonly SketchKey[]

/** What each box of the sketch is, as a kind of box. */
export const KINDS: Readonly<Partial<Record<SketchKey, BoxKind>>> = {
  fleetTechnician: { kind: 'person' },
  riderApp: { kind: 'container' },
  opsConsole: { kind: 'container' },
  rideApi: { kind: 'container' },
  rideStore: { kind: 'container', shape: 'cylinder' },
  smartLock: { kind: 'container' },
  paymentProvider: { kind: 'softwareSystem' },
  pushSms: { kind: 'softwareSystem' },
}

/** What each line of the sketch says once mended, by the boxes at its ends. */
const LABELS: Readonly<Record<string, string>> = {
  'rider>riderApp': LINES.riderUsesApp.label,
  'fleetTechnician>opsConsole': LINES.technicianUsesConsole.label,
  'riderApp>rideApi': LINES.appCallsApi.label,
  'opsConsole>rideApi': LINES.consoleCallsApi.label,
  'rideApi>rideStore': LINES.apiStores.label,
  'smartLock>rideApi': POLLING_LINE.label,
  'rideApi>paymentProvider': LINES.apiCharges.label,
  'rideApi>pushSms': LINES.apiNotifies.label,
}

/** Where the Support Agent stands on the Overview while the sketch is there; module 2 moves the card to its place. */
export const AGENT_AT: Point = { x: 1400, y: 40 }

/** Where a box's card stands on a view, as the view is opened. */
export const placeOn = (ws: Workspace, view: string, id: string): Point | undefined => openView(ws, view).views.find((v) => v.id === view)?.positions[id]

/** The persons who are not the Rider. */
const staff = (ws: Workspace) => ws.model.objects.filter((o) => o.kind === 'person' && sketchKey(o) !== 'rider')

// Checks.

const SKETCH_NAMES = SKETCH.map((box) => box.name)

/** How many more there are to do after the one a check names: nothing when it is the last. */
const andMore = (left: number, what: string) => (left > 1 ? ` (and ${left - 1} more ${what})` : '')

const domainNames = stateCheck('domain-names', "Call every box by what it is in Bike Share's world", (ws) => {
  const vague = ws.model.objects.filter((o) => sameName(o.name, SKETCH_NAMES) || isGenericName(o.name))
  const first = vague[0]
  if (!first) return undefined
  const more = andMore(vague.length, 'to rename')
  if (sameName(first.name, 'Staff')) return `"Staff" is a crowd, not a role: call it after the job, such as Fleet Technician${more}`
  return `"${first.name}" is a word from the whiteboard: say what the box is for Bike Share${more}`
})

const KIND_WORDS: Readonly<Partial<Record<BoxKind['kind'], string>>> = { box: 'a plain box', person: 'a person', softwareSystem: 'a software system', container: 'a container' }
const kindWord = (kind: BoxKind['kind']) => KIND_WORDS[kind] ?? `a ${kind}`

const rightKinds = stateCheck('right-kinds', 'Give every box its kind: person, software system or container', (ws) => {
  const wrong = ws.model.objects.flatMap((o) => {
    const key = sketchKey(o)
    const to = key === undefined ? undefined : KINDS[key]
    if (to) return o.kind === to.kind ? [] : [`${o.name} is ${kindWord(o.kind)}, but it is ${kindWord(to.kind)}: Change kind… in its More actions`]
    return o.kind === 'box' ? [`${o.name} is still a plain box: Change kind… in its More actions says what it is`] : []
  })
  return wrong[0] && `${wrong[0]}${andMore(wrong.length, 'to change')}`
})

const storeShape = stateCheck('store-shape', 'Draw the store of the sketch with the Database shape', (ws) => {
  const store = sketchBox(ws, 'rideStore')
  if (!store) return 'The box that keeps the data is not on the diagram'
  return store.shape === 'cylinder' ? undefined : `${store.name} keeps data, but its card is no cylinder: in its form, set Shape to Database`
})

const twoPeople = stateCheck('two-people', 'The staff do two jobs: draw them as two people', (ws) => {
  const people = staff(ws)
  if (people.length === 0) return 'There is nobody who works at Bike Share on the diagram yet'
  return people.length < 2 ? `${people[0]!.name} stands for two jobs: add a person for the other one, the Support Agent` : undefined
})

const linesSay = stateCheck('lines-say', 'Every line says what one box does with the other', (ws) => {
  const silent = ws.model.connections.filter((line) => !said(line.label) || isVagueLabel(line.label!))
  const line = silent[0]
  if (!line) return undefined
  const [from, to] = [nameOf(ws, line.from), nameOf(ws, line.to)]
  const more = andMore(silent.length, 'lines')
  return said(line.label) ? `"${line.label!.trim()}" tells nothing: say what ${from} does with ${to}${more}` : `The line from ${from} to ${to} says nothing yet${more}`
})

const technology = stateCheck('technology', 'Every container says what it is built with', (ws) => {
  const bare = ws.model.objects.find((o) => o.kind === 'container' && !said(o.technology))
  return bare && `${bare.name} says nothing of what it is built with yet`
})

// Solutions.

/** The boxes of the sketch called after their role in the domain. */
const renamed = part((plan) => {
  for (const box of SKETCH) {
    const drawn = plan.state.model.objects.find((o) => o.parent === undefined && sameName(o.name, box.name))
    if (drawn) plan.do({ type: 'objectRenamed', object: drawn.id, name: BOXES[box.becomes[0]].name })
  }
})

/** Each box of the sketch made the kind it is, and the second person the staff were. */
export const kinded = part((plan) => {
  for (const object of plan.state.model.objects) {
    const key = sketchKey(object)
    const to = key === undefined ? undefined : KINDS[key]
    if (to) ensureKind(plan, object.id, to)
  }
  if (staff(plan.state).length >= 2 || sketchBox(plan.state, 'supportAgent')) return
  addAt(plan, ROOT_VIEW_ID, 'person', BOXES.supportAgent.name, AGENT_AT)
})

/** A box added on a view at a place: moved there when the model put it elsewhere. */
function addAt(plan: Plan, view: string, kind: 'person', name: string, at: Point): void {
  const before = new Set(plan.state.model.objects.map((o) => o.id))
  plan.do({ type: 'objectAdded', view, kind, name, at })
  const made = plan.state.model.objects.find((o) => !before.has(o.id))?.id
  const put = made === undefined ? undefined : placeOn(plan.state, view, made)
  if (made !== undefined && put && (put.x !== at.x || put.y !== at.y)) plan.do({ type: 'objectsMoved', view, moves: [{ object: made, to: at }] })
}

/** Every line of the sketch says what it is for. */
const labelled = part((plan) => {
  const objects = new Map(plan.state.model.objects.map((o) => [o.id, o]))
  for (const line of plan.state.model.connections) {
    if (said(line.label) && !isVagueLabel(line.label!)) continue
    const [from, to] = [objects.get(line.from), objects.get(line.to)]
    const label = from && to ? LABELS[`${sketchKey(from)}>${sketchKey(to)}`] : undefined
    if (label) plan.do({ type: 'connectionLabelled', connection: line.id, label })
  }
})

/** Every container of the sketch says its technology. */
const built = part((plan) => {
  for (const object of plan.state.model.objects) {
    const key = sketchKey(object)
    const spec = key === undefined ? undefined : (BOXES[key] as { technology?: string })
    if (object.kind === 'container' && !said(object.technology) && spec?.technology) {
      plan.do({ type: 'objectEdited', object: object.id, name: object.name, details: { technology: spec.technology } })
    }
  }
})

export default {
  id: 'why-diagrams-confuse',
  title: 'Why diagrams confuse',
  steps: [
    { kind: 'read', id: 'why-question', title: 'A question the photo cannot answer', text: say('why-question') },
    {
      kind: 'fix',
      id: 'why-lines',
      title: 'Lines that tell what happens',
      text: say('why-lines'),
      hints: [
        "Double-click a line's label, or select the line, to open its form.",
        'Say what the box at the start does with the box at the end: App, asks for bikes and starts rides through, Backend.',
      ],
      seed: sketchSeed,
      checks: [linesSay],
      solve: labelled,
    },
    {
      kind: 'do',
      id: 'why-kinds',
      title: 'What sort of thing',
      text: say('why-kinds'),
      showMe: ['add-shape'],
      hints: [
        'Select a card, open More actions and press Change kind…: its name, its lines and its place stay.',
        'Staff is a Person. App, Admin, Backend, DB and Locks are Containers. Payments and Texts are Software Systems.',
        'The shape is a field of the form: select DB, press Edit and pick Database under Shape.',
        'Add the Support Agent as a Person with Add shape, in the C4 library.',
      ],
      checks: [rightKinds, storeShape, twoPeople],
      solve: kinded,
    },
    {
      kind: 'do',
      id: 'why-technology',
      title: 'What a change would cost',
      text: say('why-technology'),
      hints: [
        'The technology has a field of its own in the form of a container.',
        'App: Kotlin Multiplatform. Admin: Vue. Backend: Go. DB: PostgreSQL schema. Locks: Embedded C.',
      ],
      checks: [technology],
      solve: built,
    },
    {
      kind: 'do',
      id: 'why-names',
      title: 'Names from the domain',
      text: say('why-names'),
      hints: [
        'Rename a box in its form: select its card and press Edit, or double-click its name.',
        'App is the Rider App, Backend the Ride API, Admin the Ops Console, DB the Ride Store, Locks the Smart Lock.',
        'Payments is the Payment Provider, Texts the Push & SMS Service, and Staff for now the Fleet Technician.',
      ],
      checks: [domainNames],
      solve: renamed,
    },
    {
      kind: 'quiz',
      id: 'why-decisions',
      title: 'Costly to take back',
      text: say('why-decisions'),
      quiz: {
        type: 'sort',
        question: 'Sort each decision of Bike Share by what it would cost to take back.',
        groups: [
          { id: 'costly', name: 'Costly to take back: draw it' },
          { id: 'cheap', name: 'Cheap to change: leave it to the code' },
        ],
        cards: [
          { id: 'firmware', text: "The Smart Lock's firmware is written in Embedded C", group: 'costly', why: 'Changing it means new firmware for every lock in the streets, tested on real bikes first.' },
          { id: 'store', text: 'Riders, bikes and trips are kept in one PostgreSQL schema', group: 'costly', why: 'Moving years of rides to another store is slow and risky, and every program that reads them changes with it.' },
          { id: 'provider', text: 'Card payments go through a rented Payment Provider', group: 'costly', why: 'Another provider means a new contract, new code, and every rider entering their card again.' },
          { id: 'colour', text: 'The Ops Console shows broken bikes in orange', group: 'cheap', why: 'One line of styling, changed in minutes. Nobody needs a diagram to find it.' },
          { id: 'timeout', text: 'The Ride API gives up on a payment after 5 seconds', group: 'cheap', why: 'A setting, changed in an afternoon. Worth a comment in the code, not a box or a line.' },
          { id: 'folders', text: 'The Go code keeps one folder for each feature', group: 'cheap', why: "An editor moves files in a day, and nothing outside the program notices. That is the code's own business." },
        ],
      },
    },
    {
      kind: 'quiz',
      id: 'why-answers',
      title: 'Questions it answers alone',
      text: say('why-answers'),
      quiz: {
        type: 'choose',
        question: 'Which of these questions can a newcomer now answer from the mended sketch alone?',
        options: [
          { id: 'kept', text: 'Where are riders, bikes and trips kept?', right: true, why: "Right. The line from the Ride API says so, and the Ride Store's shape and technology say it is a PostgreSQL store." },
          { id: 'paid', text: "Do riders' card payments leave Bike Share, and to whom?", right: true, why: "Right. The Payment Provider is a software system of another company, and the Ride API's line says it charges riders through it: the city's question, answered in a minute." },
          { id: 'skills', text: "What must you know to change the lock's firmware?", right: true, why: 'Right. The Smart Lock says Embedded C, so you know whom to ask before you start.' },
          { id: 'price', text: 'How much does a ride cost?', right: false, why: "A price is a business rule, not a part or a line. It belongs in the product's documents, not on an architecture diagram." },
          { id: 'often', text: 'How often does each lock ask for its commands?', right: false, why: 'Not yet. The line says that the lock asks, not how often or over what. A later module writes that on the line.' },
        ],
      },
    },
    { kind: 'read', id: 'why-skip', title: 'When a sketch is enough', text: say('why-skip') },
  ],
  remember: [
    '- Mend a diagram by following a real question through it: what stands in its way comes first.',
    '- Lines tell what happens; kinds say what sort each box is; names come from the domain, not from what a box is made of.',
    '- Draw the decisions that are costly to take back (Booch); leave the cheap ones to the code.',
    '- Test a diagram with the questions a newcomer will ask, answered from the page alone.',
    "- In Drillgram, Change kind… turns a sketch's plain box into a C4 element and keeps its lines.",
  ].join('\n'),
} satisfies Module
