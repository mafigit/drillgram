import { ROOT_VIEW_ID, contextViewOf, findObject, isVagueLabel, stateCheck } from '@drillgram/model'
import type { Module, ModelObject, Workspace } from '@drillgram/model'
import { BOXES, ensureBox, ensureLine } from '../bikeShare'
import type { BoxKey } from '../bikeShare'
import { part, said, stepTexts } from '../lesson'
import { systemContext } from '../parts'
import { NAMES } from './m01'
import { PLATFORM } from './m05'
import text from './m03.md?raw'

// Module 3 of the C4 course: the System Context of Ride Platform. Its view first (J95), then the
// people who use it and the systems of others it depends on, each line in business words. Each
// step's text is in m03.md. The module ends with the model parts.ts gives it (`systemContext`).

const say = stepTexts(text)

/** Every box inside a box, at any depth, and the box itself. */
function within(ws: Workspace, id: string): Set<string> {
  const found = new Set([id])
  for (let grew = true; grew; ) {
    grew = false
    for (const o of ws.model.objects) {
      if (o.parent === undefined || !found.has(o.parent) || found.has(o.id)) continue
      found.add(o.id)
      grew = true
    }
  }
  return found
}

/** The boxes at the other end of a line of Ride Platform or of its parts: what its System Context shows. */
export function neighbours(ws: Workspace): ModelObject[] {
  const platform = findObject(ws, PLATFORM)
  if (!platform) return []
  const ours = within(ws, platform.id)
  const ends = new Set(ws.model.connections.flatMap((c) => (ours.has(c.from) && !ours.has(c.to) ? [c.to] : ours.has(c.to) && !ours.has(c.from) ? [c.from] : [])))
  return ws.model.objects.filter((o) => ends.has(o.id))
}

/** A labelled line between a box and Ride Platform or one of its parts, either way round. */
function reaches(ws: Workspace, id: string): boolean {
  const platform = findObject(ws, PLATFORM)
  if (!platform) return false
  const ours = within(ws, platform.id)
  return ws.model.connections.some((c) => ((c.from === id && ours.has(c.to)) || (c.to === id && ours.has(c.from))) && said(c.label) && !isVagueLabel(c.label!))
}

/** The System Context view of Ride Platform, when it has one. */
export const contextOf = (ws: Workspace) => {
  const platform = findObject(ws, PLATFORM)
  return platform && contextViewOf(ws, platform.id)
}

const PEOPLE: readonly BoxKey[] = ['rider', 'fleetTechnician', 'supportAgent']
const OTHERS = {
  mapService: ['Map Service', 'Maps', 'Map Provider', 'Street Maps'],
  journeyPlanner: ['Journey Planner', 'City Journey Planner', 'Trip Planner', 'City Planner'],
} as const

// Checks.

const opened = stateCheck('context-open', 'Make the System Context view of Ride Platform and open it', (ws, nav) => {
  if (!findObject(ws, PLATFORM)) return 'There is no software system Ride Platform on the Overview yet'
  const view = contextOf(ws)
  if (!view) return 'Ride Platform has no System Context view yet: System Context is in the More actions of its card'
  return nav.view === view.id ? undefined : 'The System Context view is not open yet: its tab is beside the Overview'
})

const peopleDescribed = stateCheck('people-described', 'Each person says who they are', (ws) => {
  const quiet = ws.model.objects.find((o) => o.kind === 'person' && !said(o.description))
  return quiet && `${quiet.name} does not say who they are yet`
})

const peopleLines = stateCheck('people-lines', 'Each of the three people has a line to Ride Platform that says what they do with it', (ws) => {
  for (const key of PEOPLE) {
    const person = findObject(ws, { kind: 'person', name: NAMES[key as keyof typeof NAMES] })
    if (!person) return `There is no person ${BOXES[key].name} yet`
    if (!reaches(ws, person.id)) return `${person.name} has no line to Ride Platform that says what they do with it yet`
  }
  return undefined
})

const outsideExternal = stateCheck('outside-external', 'Each system of another company is marked external and says what it does', (ws) => {
  for (const other of neighbours(ws).filter((o) => o.kind === 'softwareSystem')) {
    if (other.external !== true) return `${other.name} belongs to another company, but is not marked external yet`
    if (!said(other.description)) return `${other.name} does not say what it does yet`
  }
  return undefined
})

const others = stateCheck('neighbours', 'Ride Platform gets maps from the Map Service, and the Journey Planner reads from it', (ws) => {
  for (const names of Object.values(OTHERS)) {
    const found = findObject(ws, { kind: 'softwareSystem', name: names, parent: 'top' })
    if (!found) return `There is no software system ${names[0]} yet`
    if (!reaches(ws, found.id)) return `${found.name} has no line to Ride Platform that says what it is for yet`
  }
  return undefined
})

const toContext = (ws: Workspace) => ({ view: contextOf(ws)?.id ?? ROOT_VIEW_ID })

export default {
  id: 'system-context',
  title: 'System context',
  steps: [
    { kind: 'read', id: 'context-question', title: 'Who uses it, and what it needs', text: say('context-question') },
    {
      kind: 'do',
      id: 'context-open',
      title: 'Its own view',
      text: say('context-open'),
      showMe: ['views'],
      hints: ['On the Overview, select the card of Ride Platform and open More actions: System Context is there.', 'A second press opens the same view again: each system has one.'],
      checks: [opened],
      solve: part((plan) => {
        const platform = ensureBox(plan, 'ridePlatform')
        if (platform !== undefined) plan.do({ type: 'contextViewAdded', object: platform })
      }),
      nav: toContext,
    },
    {
      kind: 'quiz',
      id: 'context-admin',
      title: 'Who belongs on it?',
      text: say('context-admin'),
      quiz: {
        type: 'choose',
        question: 'Which of these belong on the System Context of Ride Platform?',
        options: [
          { id: 'agent', text: 'The Support Agent, who looks up trips and gives refunds', right: true, why: 'Right. Part of the platform, the Ops Console, was built for staff like them.' },
          { id: 'technician', text: 'The Fleet Technician, who finds broken bikes in it', right: true, why: 'Right. They use the Ops Console every day: a user, with a line of their own.' },
          { id: 'logs', text: 'The engineer on call, who only reads the server logs', right: false, why: 'Nothing of Ride Platform was built for them; the logs belong to how it is run. Leave them off.' },
          { id: 'named', text: 'Each rider by name, so nobody is forgotten', right: false, why: 'Draw roles, not people: one Rider stands for every rider.' },
        ],
      },
    },
    {
      kind: 'do',
      id: 'context-people',
      title: 'The people',
      text: say('context-people'),
      hints: [
        "Describe a person in the form of their card: select it and press Edit.",
        'Draw a line from the Support Agent to Ride Platform by dragging from the edge of one card to the other.',
        'Support Agent: looks up trips and gives refunds in, Ride Platform.',
      ],
      checks: [peopleDescribed, peopleLines],
      solve: part((plan) => {
        for (const key of PEOPLE) ensureBox(plan, key)
        for (const line of ['riderRents', 'technicianChecks', 'agentLooksUp'] as const) ensureLine(plan, line)
      }),
      nav: toContext,
    },
    {
      kind: 'do',
      id: 'context-systems',
      title: 'The systems around it',
      text: say('context-systems'),
      showMe: ['add-shape'],
      hints: [
        'External is a switch in the form of a software system.',
        'Add the Map Service and the Journey Planner as software systems, both external, each with a sentence on what it does.',
        'Ride Platform gets street maps and routes from the Map Service; the Journey Planner reads where bikes are free from Ride Platform.',
      ],
      checks: [outsideExternal, others],
      solve: systemContext,
      nav: toContext,
    },
    { kind: 'read', id: 'context-title', title: 'Its title and its key', text: say('context-title'), showMe: ['key'] },
    { kind: 'read', id: 'context-skip', title: 'When to draw it', text: say('context-skip') },
  ],
  remember: [
    '- One system in the middle: who uses it, and which systems it works with. Nothing of its insides.',
    '- People are roles; staff count when part of the system was built for them.',
    "- Other companies' systems are marked external, bought and rented ones too.",
    '- Every line says in plain words what happens, read from where it starts.',
    "- In Drillgram, System Context in a card's More actions makes a view that fills and updates itself.",
  ].join('\n'),
} satisfies Module
