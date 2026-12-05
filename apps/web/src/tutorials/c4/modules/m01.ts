import { ROOT_VIEW_ID, ensureKind, isGenericName, isVagueLabel, openView, sameName, stateCheck } from '@drillgram/model'
import type { BoxKind, Module, ModelObject, Plan, Point, Workspace } from '@drillgram/model'
import { BOXES, LINES } from '../bikeShare'
import type { BoxKey } from '../bikeShare'
import { nameOf, part, said, stepTexts } from '../lesson'
import { FIRMWARE_LINE, SKETCH, sketchSeed } from '../seeds'
import { OPS_CONSOLE, RIDER_APP, RIDE_API, RIDE_STORE, SMART_LOCK } from './m05'
import text from './m01.md?raw'

// Module 1 of the C4 course: why diagrams confuse. The learner mends the first sketch of Bike
// Share (`sketchSeed`): names from the domain, a kind for every box, a label on every line and a
// technology where it is a decision. Each step's text is in m01.md. The boxes of the sketch keep
// their ids from here on: module 2 nests them in Ride Platform (`objectMovedInto`), so each is
// known by its name, the sketch's or the example's, whatever kind it is by then.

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
  'rideApi>smartLock': 'Sends open commands to',
  'smartLock>rideStore': FIRMWARE_LINE.label,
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

const domainNames = stateCheck('domain-names', "Call every box by what it is in Bike Share's world", (ws) => {
  const vague = ws.model.objects.find((o) => sameName(o.name, SKETCH_NAMES) || isGenericName(o.name))
  if (!vague) return undefined
  if (sameName(vague.name, 'Staff')) return '"Staff" is a crowd, not a role: call it after the job, such as Fleet Technician'
  return `"${vague.name}" is a word from the whiteboard: say what the box is for Bike Share`
})

const noPlain = stateCheck('no-plain', 'Give every box its kind: person, software system or container', (ws) => {
  const plain = ws.model.objects.find((o) => o.kind === 'box')
  return plain && `${plain.name} is still a plain box: Change kind… in its More actions says what it is`
})

const twoPeople = stateCheck('two-people', 'The staff do two jobs: draw them as two people', (ws) => {
  const people = staff(ws)
  if (people.length === 0) return 'There is nobody who works at Bike Share on the diagram yet'
  return people.length < 2 ? `${people[0]!.name} stands for two jobs: add a person for the other one, the Support Agent` : undefined
})

const linesSay = stateCheck('lines-say', 'Every line says what one box does with the other', (ws) => {
  for (const line of ws.model.connections) {
    const [from, to] = [nameOf(ws, line.from), nameOf(ws, line.to)]
    if (!said(line.label)) return `The line from ${from} to ${to} says nothing yet`
    if (isVagueLabel(line.label!)) return `"${line.label!.trim()}" tells nothing: say what ${from} does with ${to}`
  }
  return undefined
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
    { kind: 'read', id: 'why-question', title: 'A picture nobody reads the same way', text: say('why-question') },
    {
      kind: 'fix',
      id: 'why-names',
      title: 'Names from the domain',
      text: say('why-names'),
      hints: [
        'Rename a box in its form: select its card and press Edit, or double-click its name.',
        'App is the Rider App, Backend the Ride API, Admin the Ops Console, DB the Ride Store, Locks the Smart Lock.',
        'Payments is the Payment Provider, Texts the Push & SMS Service, and Staff for now the Fleet Technician.',
      ],
      seed: sketchSeed,
      checks: [domainNames],
      solve: renamed,
    },
    {
      kind: 'do',
      id: 'why-kinds',
      title: 'What kind of thing',
      text: say('why-kinds'),
      showMe: ['add-shape'],
      hints: [
        'Select a card, open More actions and press Change kind…: its name, its lines and its place stay.',
        'Fleet Technician is a Person. Rider App, Ops Console, Ride API, Ride Store and Smart Lock are Containers. Payment Provider and Push & SMS Service are Software Systems.',
        'Add the Support Agent as a Person with Add shape, in the C4 library.',
      ],
      checks: [noPlain, twoPeople],
      solve: kinded,
    },
    {
      kind: 'do',
      id: 'why-lines',
      title: 'Lines that say something',
      text: say('why-lines'),
      hints: [
        "Double-click a line's label, or select the line, to open its form.",
        'Write what the box at the start does with the box at the end: Rider App, asks for bikes and starts rides through, Ride API.',
      ],
      checks: [linesSay],
      solve: labelled,
    },
    {
      kind: 'do',
      id: 'why-technology',
      title: 'Where technology is a decision',
      text: say('why-technology'),
      hints: [
        'The technology has a field of its own in the form of a container.',
        'Rider App: Kotlin Multiplatform. Ops Console: Vue. Ride API: Go. Ride Store: PostgreSQL schema. Smart Lock: Embedded C.',
      ],
      checks: [technology],
      solve: built,
    },
    {
      kind: 'quiz',
      id: 'why-decisions',
      title: 'Costly to change',
      text: say('why-decisions'),
      quiz: {
        type: 'sort',
        question: 'Sort each decision of Bike Share by what it decides.',
        groups: [
          { id: 'technology', name: 'Technology' },
          { id: 'elements', name: 'How it is split into parts' },
          { id: 'relationships', name: 'How the parts talk' },
        ],
        cards: [
          { id: 'go', text: 'The Ride API is written in Go', group: 'technology', why: 'A language is a technology choice. Changing it means writing the program again.' },
          { id: 'postgres', text: 'Rides are kept in PostgreSQL', group: 'technology', why: 'The kind of database is technology, and moving the data out of it later is slow and risky.' },
          { id: 'gateway', text: 'The locks get a program of their own instead of talking to the API', group: 'elements', why: 'This decides which parts exist and what each is responsible for: the split into elements.' },
          { id: 'pricing', text: 'Pricing becomes a module of its own inside the Ride API', group: 'elements', why: 'Where a responsibility lives inside a program is a split into elements too, one level down.' },
          { id: 'topic', text: 'Unlock requests go through a topic, not straight to the locks', group: 'relationships', why: 'This is about how two parts reach each other: one publishes, the other subscribes.' },
          { id: 'json', text: 'The apps send JSON over HTTPS to the API', group: 'relationships', why: 'A protocol and a data format belong to the line between two parts, not to either part.' },
        ],
      },
    },
    {
      kind: 'quiz',
      id: 'why-stand-alone',
      title: 'Without you in the room',
      text: say('why-stand-alone'),
      quiz: {
        type: 'choose',
        question: 'Which of these help the diagram make sense to someone who finds it alone?',
        options: [
          { id: 'labels', text: 'A label on every line that says what happens', right: true, why: 'Right. An unlabelled line only says that two boxes know each other; the reader has to guess why.' },
          { id: 'names', text: 'Boxes named after what they are for Bike Share', right: true, why: 'Right. App or DB could be anything; Ride Store says what is kept there.' },
          { id: 'presenter', text: 'A colleague who walks readers through it', right: false, why: 'Talking it through adds to a diagram, but the diagram travels without them: into a wiki, a chat, a slide.' },
          { id: 'uml', text: 'Shapes from a formal notation such as UML', right: false, why: 'Different shapes do not fix vague names and silent lines. The trouble is what is said, not how it is drawn.' },
        ],
      },
    },
    { kind: 'read', id: 'why-skip', title: 'When a sketch is enough', text: say('why-skip') },
  ],
  remember: [
    '- A reader without you guesses: name boxes from the domain and say on every line what happens.',
    '- Show the decisions that are costly to change: technology, the parts, and how they talk.',
    '- A plain box says nothing about what it is: give each one a kind.',
    "- In Drillgram, Change kind… turns a sketch's plain box into a C4 element and keeps its lines.",
  ].join('\n'),
} satisfies Module
