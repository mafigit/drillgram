import { ROOT_VIEW_ID, boxesAround, findConnection, findObject, isVagueLabel, labelled, openView, solution as plain, stateCheck } from '@drillgram/model'
import type { ConnectionMatch, Module, ObjectMatch, Plan, Solution, Verdict, Workspace } from '@drillgram/model'
import { boxId, clearOfFrames, ensureBox, ensureLine, frame, inside } from '../bikeShare'
import type { BoxKey, LineKey } from '../bikeShare'
import markdown from './m11.md?raw'
import { stepTexts, textFor } from './text'

// Module 11 of the C4 course, the landscape (Tutorial 9/11): Bike Share's people and systems on the
// Overview, also those that never touch Ride Platform, a line between two people, a frame for each
// organisation, a double-click into Ride Platform, and what retiring a system breaks, worked out
// from the model. Its answer is `landscape` of parts.ts, split into steps; its text is in m11.md.

const text = stepTexts(markdown)
const t = (id: string) => textFor(text, id)

const step = (build: (plan: Plan) => void): Solution =>
  plain((plan) => {
    build(plan)
    clearOfFrames(plan)
  })

/** Bike Share's other systems, as the landscape knows them: a few names each may go by. */
export const OTHER_SYSTEMS: readonly { key: BoxKey; names: readonly string[] }[] = [
  { key: 'bikeTelemetry', names: ['Bike Telemetry', 'Telemetry', 'Bike Telemetry System'] },
  { key: 'finance', names: ['Finance', 'Accounting', 'Finance System', 'ERP'] },
  { key: 'supportDesk', names: ['Support Desk', 'Help Desk', 'Helpdesk', 'Support'] },
  { key: 'fleetManagement', names: ['Fleet Management', 'Fleet', 'Fleet Manager'] },
]

const system = (names: readonly string[]): ObjectMatch => ({ kind: 'softwareSystem', name: names, parent: 'top' })
const person = (names: readonly string[]): ObjectMatch => ({ kind: 'person', name: names, parent: 'top' })
const namesOf = (key: BoxKey) => OTHER_SYSTEMS.find((one) => one.key === key)!.names
const PLATFORM = system(['Ride Platform', 'Rides'])
const AGENT = person(['Support Agent', 'Agent'])
const TECHNICIAN = person(['Fleet Technician', 'Technician'])
const CLERK = person(['Finance Clerk', 'Clerk', 'Accountant'])
const RIDER = person(['Rider'])

/** Both lines of a bullet of the step say what they are for. */
function bothLabelled(id: string, says: string, a: ConnectionMatch, b: ConnectionMatch): ReturnType<typeof stateCheck> {
  const first = labelled(`${id}-a`, says, a)
  const second = labelled(`${id}-b`, says, b)
  return stateCheck(id, says, (ws, nav, key) => first.test(ws, nav, key) ?? second.test(ws, nav, key))
}

/** The top box an object belongs to: itself on the Overview, else the box it stands in there. */
function topOf(ws: Workspace, id: string): string {
  return boxesAround(ws, id)[0]?.id ?? id
}

/** The boxes on the Overview that lose a line when a system goes, its parts' lines too: worked out from the model. */
export function losingALine(ws: Workspace, gone: string): string[] {
  const within = (id: string) => topOf(ws, id) === gone
  const found = new Set<string>()
  for (const line of ws.model.connections) {
    if (within(line.from) && !within(line.to)) found.add(topOf(ws, line.to))
    if (within(line.to) && !within(line.from)) found.add(topOf(ws, line.from))
  }
  return [...found]
}

/** The Overview as it is drawn: its cards and its frames. */
const overview = (ws: Workspace) => openView(ws, ROOT_VIEW_ID).views.find((v) => v.id === ROOT_VIEW_ID)!

const systems = step((plan) => {
  for (const key of ['financeClerk', 'finance', 'supportDesk', 'fleetManagement', 'bikeTelemetry'] as const) ensureBox(plan, key)
})

const LANDSCAPE_LINES: readonly LineKey[] = ['agentAnswers', 'deskLooksUp', 'technicianFleet', 'fleetReadsTelemetry', 'platformBooks', 'clerkBooks', 'deskCallsApi', 'apiSendsTakings']
const lines = step((plan) => LANDSCAPE_LINES.forEach((key) => ensureLine(plan, key)))

const phone = step((plan) => void ensureLine(plan, 'riderCallsSupport'))

const frames = step((plan) => {
  frame(plan, ROOT_VIEW_ID, ['fleetTechnician', 'supportAgent', 'financeClerk', 'fleetManagement', 'ridePlatform', 'finance', 'bikeTelemetry', 'supportDesk'], 'Bike Share', 'Organisation')
  frame(plan, ROOT_VIEW_ID, ['journeyPlanner'], 'City', 'Organisation')
  frame(plan, ROOT_VIEW_ID, ['paymentProvider', 'mapService', 'pushSms'], 'Vendors', 'Organisations')
})

/** Why the Overview is not yet in organisation frames; nothing when it is. */
function unframed(ws: Workspace): Verdict {
  const view = overview(ws)
  const groups = view.groups ?? []
  if (groups.length === 0) return 'The Overview has no frames yet'
  const framed = new Set(groups.flatMap((g) => g.members))
  const loose = ws.model.objects.find((o) => o.parent === undefined && Object.hasOwn(view.positions, o.id) && o.kind !== 'box' && !framed.has(o.id) && o.external !== true)
  return loose ? `${loose.name} stands in no organisation's frame` : undefined
}

export default {
  id: 'the-landscape',
  title: 'The landscape',
  steps: [
    { kind: 'read', id: 'landscape-question', title: 'All of Bike Share', text: t('landscape-question') },
    {
      kind: 'do',
      id: 'landscape-systems',
      title: 'The other systems',
      text: t('landscape-systems'),
      showMe: ['add-shape'],
      hints: [
        'Add each one on the Overview as a Software System, and write what it does in its form.',
        'The Finance Clerk is a Person: somebody, not software.',
      ],
      checks: [
        stateCheck('landscape-systems', "Add Bike Share's other systems to the Overview, each saying what it does", (ws) => {
          for (const { names } of OTHER_SYSTEMS) {
            const found = findObject(ws, system(names))
            if (!found) return `There is no software system "${names[0]}" on the Overview yet`
            if ((found.description ?? '').trim() === '') return `${found.name} does not say what it does yet`
          }
          return undefined
        }),
        stateCheck('landscape-clerk', 'Add the Finance Clerk', (ws) => {
          const found = findObject(ws, CLERK)
          if (!found) return 'There is no person "Finance Clerk" yet'
          return (found.description ?? '').trim() === '' ? `${found.name} does not say who they are yet` : undefined
        }),
      ],
      solve: systems,
      nav: () => ({ view: ROOT_VIEW_ID }),
    },
    {
      kind: 'do',
      id: 'landscape-lines',
      title: 'Who uses what',
      text: t('landscape-lines'),
      hints: ['Drag from the handle of a card to another card, then write what the first does with the second, ending in a word such as "in" or "from".'],
      checks: [
        bothLabelled('landscape-support', 'The Support Agent, the Support Desk and Ride Platform', { from: AGENT, to: system(namesOf('supportDesk')) }, { from: system(namesOf('supportDesk')), to: PLATFORM }),
        bothLabelled('landscape-fleet', 'The Fleet Technician, Fleet Management and Bike Telemetry', { from: TECHNICIAN, to: system(namesOf('fleetManagement')) }, { from: system(namesOf('fleetManagement')), to: system(namesOf('bikeTelemetry')) }),
        bothLabelled('landscape-finance', 'Ride Platform, Finance and the Finance Clerk', { from: PLATFORM, to: system(namesOf('finance')) }, { from: CLERK, to: system(namesOf('finance')) }),
      ],
      solve: lines,
      nav: () => ({ view: ROOT_VIEW_ID }),
    },
    {
      kind: 'do',
      id: 'landscape-phone',
      title: 'Two people on the phone',
      text: t('landscape-phone'),
      hints: ['Connect the Rider to the Support Agent like any two cards; the line form has a field for the technology.'],
      checks: [
        stateCheck('landscape-phone', 'Draw the phone call from the Rider to the Support Agent', (ws) => {
          const line = findConnection(ws, { from: RIDER, to: AGENT }) ?? findConnection(ws, { from: AGENT, to: RIDER })
          if (!line) return 'There is no line between the Rider and the Support Agent yet'
          const label = (line.label ?? '').trim()
          if (label === '' || isVagueLabel(label)) return 'Say what the Rider does with the Support Agent'
          return (line.technology ?? '').trim() === '' ? 'Say how they talk: give the line the technology Phone' : undefined
        }),
      ],
      solve: phone,
      nav: () => ({ view: ROOT_VIEW_ID }),
    },
    {
      kind: 'do',
      id: 'landscape-frames',
      title: 'A frame for each organisation',
      text: t('landscape-frames'),
      hints: [
        'Select the cards of one organisation (Ctrl or Cmd and click, or Shift and drag), then put them in a frame from the bar.',
        'The Rider is nobody\'s staff: mark the Rider external in the form, and leave the card outside every frame.',
      ],
      checks: [
        stateCheck('landscape-framed', 'Put every box in the frame of its organisation, or mark it external', unframed),
        stateCheck('landscape-own', "Put Ride Platform and Bike Share's other systems in one frame", (ws) => {
          const view = overview(ws)
          const platform = findObject(ws, PLATFORM)
          const others = OTHER_SYSTEMS.map(({ names }) => findObject(ws, system(names))).filter((o) => o !== undefined)
          if (!platform) return 'There is no Ride Platform on the Overview'
          const own = (view.groups ?? []).find((g) => g.members.includes(platform.id))
          if (!own) return 'Ride Platform stands in no frame yet'
          const apart = others.find((o) => !own.members.includes(o.id))
          return apart ? `${apart.name} is Bike Share's too: put it in the frame with Ride Platform` : undefined
        }),
      ],
      solve: frames,
      nav: () => ({ view: ROOT_VIEW_ID }),
    },
    {
      kind: 'quiz',
      id: 'landscape-impact',
      title: 'Retire the Support Desk',
      text: t('landscape-impact'),
      quiz: {
        type: 'pick',
        question: 'Bike Share retires the Support Desk. Pick every box on the Overview that loses a line.',
        right: (ws) => {
          const desk = findObject(ws, system(namesOf('supportDesk')))
          return desk ? losingALine(ws, desk.id) : []
        },
        why: (ws, id) => {
          const desk = findObject(ws, system(namesOf('supportDesk')))
          const name = ws.model.objects.find((o) => o.id === id)?.name ?? 'This box'
          if (desk?.id === id) return 'That is the Support Desk itself: it goes, it does not lose a line.'
          return desk && losingALine(ws, desk.id).includes(id)
            ? `${name} has a line to or from the Support Desk, or one of its parts does: it loses it.`
            : `${name} has no line to the Support Desk: retiring it changes nothing there.`
        },
      },
    },
    {
      kind: 'do',
      id: 'landscape-open',
      title: 'Open a system',
      text: t('landscape-open'),
      touch: 'A landscape is a map with doors. Open Ride Platform from its card on the Overview: the containers you drew earlier in the course are behind it, and [the breadcrumb](#show:breadcrumb) brings you back.',
      showMe: ['breadcrumb'],
      checks: [
        stateCheck('landscape-opened', 'Open Ride Platform from the Overview', (ws, nav) => {
          const platform = boxId(ws, 'ridePlatform')
          return platform !== undefined && nav.view === inside(platform) ? undefined : 'Ride Platform is not open yet'
        }),
      ],
      solve: plain(() => {}),
      nav: (ws) => ({ view: inside(boxId(ws, 'ridePlatform') ?? ''), trail: [ROOT_VIEW_ID, inside(boxId(ws, 'ridePlatform') ?? '')] }),
    },
    {
      kind: 'quiz',
      id: 'landscape-traps',
      title: 'What a landscape is',
      text: t('landscape-traps'),
      quiz: {
        type: 'choose',
        question: 'Which of these are true of a landscape view?',
        options: [
          { id: 'people-systems', text: 'It holds people and software systems, nothing smaller', right: true, why: 'Containers belong one level down, behind each system; the landscape is the map, not the inside.' },
          { id: 'containers', text: 'It is a context view with the containers added', right: false, why: 'Adding containers mixes levels; a landscape stays at people and systems and only adds more of them.' },
          { id: 'person-line', text: 'A line between two people is fine when it explains why one of them uses a system', right: true, why: 'The phone call explains why the Support Agent works in the Support Desk at all.' },
          { id: 'same-as-context', text: 'It holds the same boxes as the System Context of Ride Platform', right: false, why: 'A context view keeps only what touches its system; Bike Telemetry is on the landscape and not on it.' },
          { id: 'fifth-level', text: 'It is a fifth level of zoom, above the System Context', right: false, why: 'It sits beside the levels: every system on it still opens into its own context and containers.' },
        ],
      },
    },
    { kind: 'read', id: 'landscape-skip', title: 'When to skip it', text: t('landscape-skip') },
  ],
  remember: [
    'A landscape shows all the people and systems of one organisation or area, also those that never touch your system.',
    'It stays at people and systems; every system on it opens into its own views.',
    'Frames show which organisation owns what; a line between two people may explain a use.',
    "In Drillgram the Overview is the landscape, a frame groups an organisation's cards, and double-clicking a system opens it.",
  ].join('\n'),
} satisfies Module
