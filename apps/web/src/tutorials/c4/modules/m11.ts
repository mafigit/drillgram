import { ROOT_VIEW_ID, boxesAround, findObject, findObjects, labelled, openView, solution as plain, stateCheck } from '@drillgram/model'
import type { ConnectionMatch, Module, ObjectMatch, Plan, Solution, Verdict, Workspace } from '@drillgram/model'
import { boxId, clearOfFrames, ensureBox, ensureLine, frame, inside } from '../bikeShare'
import type { BoxKey, LineKey } from '../bikeShare'
import markdown from './m11.md?raw'
import { stepTexts } from '../lesson'

// Module 11 of the C4 course, the landscape (Tutorial 9/11), told from Bike Share's yearly round of
// contracts: first Ride Platform opened from the Overview, then the people and systems of Bike
// Share on it, also those that never touch Ride Platform (a Tax Adviser of an outside firm among
// them), what the end of Finance's contract touches, worked out from the model, and a frame for
// each organisation last. Its answer is `landscape` of parts.ts, split into steps; its text is in
// m11.md.

const t = stepTexts(markdown)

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
const ADVISER = person(['Tax Adviser', 'Tax Advisor', 'Adviser', 'Advisor', 'Tax Accountant'])
const CITY = system(['Journey Planner', 'Journey Planning', 'Trip Planner'])
const VENDORS = [system(['Payment Provider', 'Payments']), system(['Map Service', 'Maps']), system(['Push & SMS Service', 'Push and SMS Service', 'Push & SMS', 'SMS Service'])]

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
  for (const key of ['taxAdviser', 'finance', 'supportDesk', 'fleetManagement', 'bikeTelemetry'] as const) ensureBox(plan, key)
})

const LANDSCAPE_LINES: readonly LineKey[] = ['agentAnswers', 'deskLooksUp', 'technicianFleet', 'fleetReadsTelemetry', 'platformBooks', 'adviserFiles', 'deskCallsApi', 'apiSendsTakings']
const lines = step((plan) => LANDSCAPE_LINES.forEach((key) => ensureLine(plan, key)))

const frames = step((plan) => {
  frame(plan, ROOT_VIEW_ID, ['fleetTechnician', 'supportAgent', 'fleetManagement', 'ridePlatform', 'finance', 'bikeTelemetry', 'supportDesk'], 'Bike Share', 'Organisation')
  frame(plan, ROOT_VIEW_ID, ['journeyPlanner'], 'City', 'Organisation')
  frame(plan, ROOT_VIEW_ID, ['paymentProvider', 'mapService', 'pushSms', 'taxAdviser'], 'Vendors', 'Organisations')
})

/** Why the Overview is not yet in organisation frames; nothing when it is. */
function unframed(ws: Workspace): Verdict {
  const view = overview(ws)
  const groups = view.groups ?? []
  if (groups.length === 0) return 'The Overview has no frames yet'
  const framed = new Set(groups.flatMap((g) => g.members))
  const loose = ws.model.objects.find((o) => o.parent === undefined && Object.hasOwn(view.positions, o.id) && o.kind !== 'box' && !framed.has(o.id) && o.external !== true)
  if (loose) return `${loose.name} stands in no organisation's frame`
  // The City and the vendors are external, yet the text gives each a frame of its own, apart from Bike Share's.
  const platform = findObject(ws, PLATFORM)
  for (const match of [CITY, ...VENDORS]) {
    const box = findObject(ws, match)
    if (!box) continue
    const own = groups.find((g) => g.members.includes(box.id))
    if (!own) return `${box.name} stands in no organisation's frame: ${match === CITY ? 'the City' : 'the vendors'} get a frame of their own`
    if (platform && own.members.includes(platform.id)) return `${box.name} is not Bike Share's: put it in a frame of its own organisation`
  }
  return undefined
}

/** Why the Tax Adviser is not yet with the vendors, external; nothing when they are. */
function adviserWithVendors(ws: Workspace): Verdict {
  const adviser = findObject(ws, ADVISER)
  if (!adviser) return 'There is no Tax Adviser on the Overview'
  const own = (overview(ws).groups ?? []).find((g) => g.members.includes(adviser.id))
  const vendors = VENDORS.map((match) => findObject(ws, match)?.id).filter((id) => id !== undefined)
  if (!own || !vendors.some((id) => own.members.includes(id))) return `${adviser.name} works for a supplier: put them in the frame of the vendors`
  return adviser.external === true ? undefined : `${adviser.name} is not Bike Share's staff: mark them external`
}

/** Finance on the Overview, whose contract the quiz lets run out. */
const finance = (ws: Workspace) => findObject(ws, system(namesOf('finance')))

export default {
  id: 'the-landscape',
  title: 'The landscape',
  steps: [
    { kind: 'read', id: 'landscape-question', title: 'What a contract touches', text: t('landscape-question') },
    {
      kind: 'do',
      id: 'landscape-open',
      title: 'Open a system',
      text: t('landscape-open'),
      touch: 'See first that the Overview works as a map you can enter. Tap Ride Platform on the Overview, then *Open* in its menu: the containers you drew earlier in the course are behind it.\n\n[The breadcrumb](#show:breadcrumb) brings you back up.',
      showMe: ['open'],
      hints: ['Click Ride Platform once to select it, then the magnifier at the top left of its card. With the card selected, Enter does the same.'],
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
      kind: 'do',
      id: 'landscape-systems',
      title: 'The other systems',
      text: t('landscape-systems'),
      showMe: ['add-shape'],
      hints: [
        'Add each one on the Overview as a Software System, and write what it does in its form.',
        'The Tax Adviser is a Person: somebody, not software, whatever firm they work for.',
      ],
      checks: [
        stateCheck('landscape-systems', "Add Bike Share's other systems to the Overview, each saying what it does", (ws) => {
          for (const { names } of OTHER_SYSTEMS) {
            const found = findObjects(ws, system(names))
            if (found.length === 0) return `There is no software system "${names[0]}" on the Overview yet`
            const bare = found.find((o) => (o.description ?? '').trim() === '')
            if (bare) return `${bare.name} does not say what it does yet`
          }
          return undefined
        }),
        stateCheck('landscape-adviser', 'Add the Tax Adviser', (ws) => {
          const found = findObject(ws, ADVISER)
          if (!found) return 'There is no person "Tax Adviser" yet'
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
        bothLabelled('landscape-finance', 'Ride Platform, Finance and the Tax Adviser', { from: PLATFORM, to: system(namesOf('finance')) }, { from: ADVISER, to: system(namesOf('finance')) }),
      ],
      solve: lines,
      nav: () => ({ view: ROOT_VIEW_ID }),
    },
    {
      kind: 'quiz',
      id: 'landscape-impact',
      title: "Finance's contract ends",
      text: t('landscape-impact'),
      quiz: {
        type: 'pick',
        question: "Bike Share lets Finance's contract run out and moves to another package. Pick every box on the Overview that loses a line.",
        right: (ws) => {
          const gone = finance(ws)
          return gone ? losingALine(ws, gone.id) : []
        },
        why: (ws, id) => {
          const gone = finance(ws)
          const name = ws.model.objects.find((o) => o.id === id)?.name ?? 'This box'
          if (gone?.id === id) return 'That is Finance itself: it is replaced, it does not lose a line.'
          return gone && losingALine(ws, gone.id).includes(id)
            ? `${name} has a line to or from Finance, or one of its parts does: the new package must take it over.`
            : `${name} has no line to Finance: the change of package passes it by.`
        },
      },
    },
    {
      kind: 'do',
      id: 'landscape-frames',
      title: 'A frame for each organisation',
      text: t('landscape-frames'),
      hints: [
        'Select the cards of one organisation (Ctrl or Cmd and click, or Shift and drag), then press Group in the bar and name the frame.',
        'External is a switch in the form of a person or a system: the Tax Adviser and the Rider both have it on.',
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
        stateCheck('landscape-adviser-vendor', 'Put the Tax Adviser with the vendors, marked external', adviserWithVendors),
      ],
      solve: frames,
      nav: () => ({ view: ROOT_VIEW_ID }),
    },
    {
      kind: 'quiz',
      id: 'landscape-traps',
      title: 'What a landscape is',
      text: t('landscape-traps'),
      quiz: {
        type: 'choose',
        question: "Which of these are true of Bike Share's landscape?",
        options: [
          { id: 'keeps-adviser', text: 'The Tax Adviser belongs on it, though they never touch Ride Platform', right: true, why: "The landscape holds everybody and everything of the area; who touches Ride Platform is the context view's question." },
          { id: 'finance-store', text: "Finance's database belongs on it, so the January question is answered in full", right: false, why: 'A database is a container, a level down: it goes behind Finance, which opens. The landscape stays at people and systems.' },
          { id: 'context-larger', text: "It is Ride Platform's System Context, drawn larger", right: false, why: 'A context view puts one system in the middle and keeps its neighbours; the landscape has no middle, and keeps what never meets Ride Platform.' },
          { id: 'new-level', text: 'It is one more zoom level, above the System Context', right: false, why: 'It is a page on top of the levels, not a level: each system on it still opens into its own context and containers.' },
          { id: 'frames-people', text: 'A frame says whom a box belongs to, people included', right: true, why: 'The Support Agent stands in Bike Share\'s frame and the Tax Adviser in the vendors\': people belong to organisations as systems do.' },
        ],
      },
    },
    { kind: 'read', id: 'landscape-skip', title: 'When to skip it', text: t('landscape-skip') },
  ],
  remember: [
    'A landscape shows the people and systems of one organisation or area, also those that never touch your system.',
    'It stays at people and systems; every system on it opens into its own views.',
    'Frames say whom each box belongs to, people included; whoever belongs to none stays outside them.',
    "In Drillgram the Overview is the landscape, a frame groups an organisation's cards, and Open takes you into a system.",
  ].join('\n'),
} satisfies Module
