import { findObject, sameName, stateCheck } from '@drillgram/model'
import type { ModelObject, Module, Plan, Workspace } from '@drillgram/model'
import { at, boxId, ensureBox, ensureLine, inside } from '../bikeShare'
import { nameOf, part, partsOf, role, stepTexts } from '../lesson'
import text from './m08.md?raw'

// Module 8 of the C4 course: code. The tariffs inside Pricing as a UML class diagram, and a dump
// of twenty classes trimmed down to them. Each step's text is in m08.md.

const say = stepTexts(text)

const PRICING = role('pricing', 'Pricing Service', 'Prices', 'Price Calculator')
/** At most this many boxes tell the story of the tariffs. */
export const MAX_CODE_BOXES = 6

const pricingOf = (ws: Workspace) => findObject(ws, PRICING)
const isInterface = (o: ModelObject) => o.uml?.metaclass === 'Interface'
const isClass = (o: ModelObject) => o.uml?.metaclass === 'Class' || (o.kind === 'code' && !isInterface(o))
/** Code: a box of the kind or one drawn as a UML class or interface. */
const isCode = (o: ModelObject) => o.kind === 'code' || isInterface(o) || o.uml?.metaclass === 'Class'

/** The interface Tariff inside Pricing. */
function tariffOf(ws: Workspace) {
  const parts = partsOf(ws, pricingOf(ws)?.id).filter(isInterface)
  return parts.find((o) => sameName(o.name, ['Tariff', 'ITariff', 'Tariffs'])) ?? parts[0]
}

/** The classes inside Pricing that realise the interface. */
function realisersOf(ws: Workspace, tariff: ModelObject): ModelObject[] {
  const parts = new Map(partsOf(ws, tariff.parent).map((o) => [o.id, o]))
  return ws.model.connections
    .filter((c) => c.to === tariff.id && c.uml?.metaclass === 'Realization' && parts.has(c.from))
    .map((c) => parts.get(c.from)!)
    .filter(isClass)
}

const classView = stateCheck('class-view', 'Draw the inside of Pricing as a UML class diagram', (ws) => {
  const pricing = pricingOf(ws)
  if (!pricing) return 'There is no component Pricing yet'
  return ws.views.find((v) => v.id === inside(pricing.id))?.notation === 'umlClass' ? undefined : 'The view inside Pricing is not a UML class diagram yet: pick it under Notation'
})

const publicInterface = stateCheck('interface', 'Add the public interface Tariff inside Pricing, and code nowhere else', (ws) => {
  const pricing = pricingOf(ws)
  if (!pricing) return 'There is no component Pricing yet'
  const tariff = tariffOf(ws)
  if (!tariff) return 'There is no interface Tariff inside Pricing yet'
  if (tariff.uml?.visibility !== undefined && tariff.uml.visibility !== 'public') return `${tariff.name} is ${tariff.uml.visibility}: every tariff must answer to it, so make it public`
  if (!(tariff.uml?.operations ?? []).length) return `${tariff.name} has no operation yet: give it Price`
  const elsewhere = ws.model.objects.find((o) => isCode(o) && o.parent !== pricing.id)
  return elsewhere && `${elsewhere.name} is code outside Pricing: this view is about one component`
})

const realised = stateCheck('realise', 'Two classes realise Tariff', (ws) => {
  const tariff = tariffOf(ws)
  if (!tariff) return 'There is no interface Tariff inside Pricing yet'
  const realisers = realisersOf(ws, tariff)
  if (realisers.length >= 2) return undefined
  const classes = partsOf(ws, tariff.parent).filter((o) => isClass(o) && !realisers.includes(o))
  return classes.length + realisers.length < 2
    ? `Pricing has ${classes.length + realisers.length} of the two tariff classes yet`
    : `${classes.find((o) => !realisers.includes(o))?.name ?? 'A class'} has no Realization line to ${tariff.name} yet`
})

/** The boxes that tell the story: the interface and the classes that realise it. */
const story = (ws: Workspace): ModelObject[] => {
  const tariff = tariffOf(ws)
  return tariff ? [tariff, ...realisersOf(ws, tariff)] : []
}

const trimmed = stateCheck('trimmed', `Keep at most ${MAX_CODE_BOXES} boxes in Pricing, Tariff and its two classes among them`, (ws) => {
  const parts = partsOf(ws, pricingOf(ws)?.id)
  if (parts.length > MAX_CODE_BOXES) return `Pricing still shows ${parts.length} boxes: at most ${MAX_CODE_BOXES} tell its story`
  const kept = story(ws)
  if (kept.length === 0) return 'The interface Tariff is gone: it is the story'
  return kept.length < 3 ? `Only ${kept.length - 1} of the two tariffs still realise ${nameOf(ws, kept[0]!.id)}` : undefined
})

/** The classes the IDE found in Pricing, besides the tariffs: where each card stands. */
export const DUMP = [
  ['PricingHandler', at(3, 0)], ['TariffRepository', at(4, 0)], ['TariffRow', at(3, 1)], ['TariffFactory', at(4, 1)],
  ['Money', at(0, 2)], ['Ride', at(1, 2)], ['Clock', at(2, 2)], ['Logger', at(3, 2)], ['Config', at(4, 2)],
  ['PriceCache', at(0, 3)], ['Metrics', at(1, 3)], ['RoundingMode', at(2, 3)], ['CurrencyFormatter', at(3, 3)], ['PricingError', at(4, 3)],
  ['DiscountCode', at(0, 4)], ['TaxTable', at(1, 4)], ['PriceRequest', at(2, 4)],
] as const

/** A class of the dump inside Pricing, unless one of its name is there; its id. */
function dumped(plan: Plan, pricing: string, name: string, place: { x: number; y: number }): string | undefined {
  const there = partsOf(plan.state, pricing).find((o) => o.name === name)
  if (there) return there.id
  const before = new Set(plan.state.model.objects.map((o) => o.id))
  plan.do({ type: 'objectAdded', view: inside(pricing), kind: 'code', name, details: { technology: 'Go struct', uml: { metaclass: 'Class' } }, at: place })
  const made = plan.state.model.objects.find((o) => !before.has(o.id))?.id
  const put = made === undefined ? undefined : plan.state.views.find((v) => v.id === inside(pricing))?.positions[made]
  if (made !== undefined && put && (put.x !== place.x || put.y !== place.y)) plan.do({ type: 'objectsMoved', view: inside(pricing), moves: [{ object: made, to: place }] })
  return made
}

/** The fault of the fix step: every class the IDE found in Pricing, twenty with the tariffs. */
export const dumpSeed = part((plan) => {
  ensureLine(plan, 'perMinuteIsTariff')
  ensureLine(plan, 'dayPassIsTariff')
  const pricing = boxId(plan.state, 'pricing')
  if (pricing === undefined) return
  const ids = new Map(DUMP.map(([name, place]) => [name, dumped(plan, pricing, name, place)]))
  const connect = (from: string | undefined, to: string | undefined, label: string) => {
    if (from === undefined || to === undefined || plan.state.model.connections.some((c) => c.from === from && c.to === to)) return
    plan.do({ type: 'connected', view: inside(pricing), from, to, label, uml: { metaclass: 'Dependency' } })
  }
  connect(ids.get('PricingHandler'), boxId(plan.state, 'tariff'), 'Prices rides with')
  connect(ids.get('TariffFactory'), boxId(plan.state, 'perMinuteTariff'), 'Makes')
  connect(ids.get('TariffFactory'), boxId(plan.state, 'dayPassTariff'), 'Makes')
  connect(ids.get('TariffRepository'), ids.get('TariffRow'), 'Loads')
  connect(ids.get('PriceCache'), ids.get('Money'), 'Keeps')
})

export default {
  id: 'code',
  title: 'Code',
  steps: [
    { kind: 'read', id: 'code-question', title: 'The level under the components', text: say('code-question') },
    {
      kind: 'do',
      id: 'code-interface',
      title: 'The Tariff interface',
      text: say('code-interface'),
      touch: say('code-interface').replace('double-click', 'double-tap'),
      showMe: ['notation', 'add-shape'],
      hints: [
        'Open Ride Platform, then the Ride API, then Pricing.',
        'Notation is beside the view tabs; pick UML class diagram there.',
        'Add shape now opens the UML library: pick Interface, call it Tariff and give it the operation Price(ride: Ride): Money.',
      ],
      checks: [classView, publicInterface],
      solve: part((plan) => {
        ensureBox(plan, 'tariff')
        const pricing = boxId(plan.state, 'pricing')
        if (pricing !== undefined) plan.do({ type: 'viewNotationSet', view: inside(pricing), notation: 'umlClass' })
      }),
      nav: (ws) => ({ view: inside(boxId(ws, 'pricing') ?? '') }),
    },
    {
      kind: 'do',
      id: 'code-implementations',
      title: 'Two ways to charge',
      text: say('code-implementations'),
      showMe: ['add-shape'],
      hints: [
        'Add two classes: PerMinuteTariff with startFee and perMinute, DayPassTariff with validUntil. Each has the operation Price too.',
        'Draw a line from each class to Tariff, then pick Realization under UML relationship in the form of the line.',
      ],
      checks: [realised],
      solve: part((plan) => {
        ensureLine(plan, 'perMinuteIsTariff')
        ensureLine(plan, 'dayPassIsTariff')
      }),
    },
    {
      kind: 'fix',
      id: 'code-trim',
      title: 'Trim the dump',
      text: say('code-trim'),
      hints: ['Select every box but Tariff and its two classes, and delete them together.', 'Their lines go with them.'],
      seed: dumpSeed,
      checks: [trimmed],
      solve: part((plan) => {
        const pricing = pricingOf(plan.state)
        const parts = partsOf(plan.state, pricing?.id)
        if (parts.length <= MAX_CODE_BOXES) return
        const keep = new Set(story(plan.state).map((o) => o.id))
        const rest = parts.filter((o) => !keep.has(o.id)).map((o) => o.id)
        if (rest.length > 0) plan.do({ type: 'objectsRemoved', objects: rest })
      }),
    },
    {
      kind: 'quiz',
      id: 'code-when',
      title: 'Worth drawing?',
      text: say('code-when'),
      quiz: {
        type: 'choose',
        question: 'When does a view of the code earn its place?',
        options: [
          { id: 'pattern', text: 'It shows a pattern others should copy, like the tariffs', right: true, why: 'Right. The next tariff gets written the same way, and nobody has to find the pattern by reading every file.' },
          { id: 'tangle', text: 'It sums up one part that is big and hard to follow', right: true, why: 'Right. A few boxes that name the main pieces help where the files alone overwhelm.' },
          { id: 'every', text: 'Every component should have one', right: false, why: 'Most components are read faster in the editor than in a picture. Draw it for the few that need it.' },
          { id: 'complete', text: 'It lists every field and method, so nothing is missing', right: false, why: 'Then it is the dump you just trimmed. A view shows the members that tell its story and leaves the others out on purpose.' },
          { id: 'never', text: 'Never: C4 stops at components', right: false, why: 'Code is a level of C4: the boxes above are all made of it in the end. It is just rarely worth drawing.' },
        ],
      },
    },
    {
      kind: 'quiz',
      id: 'code-generated',
      title: 'Drawn or generated?',
      text: say('code-generated'),
      quiz: {
        type: 'choose',
        question: 'How should the team keep the tariff view up to date?',
        options: [
          { id: 'generate', text: 'Have the IDE draw it from the code, and hide the members that do not tell the story', right: true, why: 'Right. Drawn from the code, it cannot drift away from it; hiding members keeps it short.' },
          { id: 'by-hand', text: 'Draw it once by hand and keep it', right: false, why: 'A drawing made by hand is wrong the first time somebody renames a method, and nothing tells you so.' },
          { id: 'everything', text: 'Generate one view of every class of the Ride API', right: false, why: 'That is the dump again, only larger: nobody reads hundreds of boxes.' },
        ],
      },
    },
  ],
  remember: [
    '- Code is a level of its own, but rarely worth a picture: the code and the IDE answer most questions.',
    '- Draw it for one component: a pattern to copy, or a tangle to sum up.',
    '- Show what tells the story; leave the rest out on purpose.',
    '- Prefer a view drawn from the code over one drawn by hand.',
    '- In Drillgram, Notation turns a view into a UML class diagram; a Realization line says a class keeps the promise of an interface.',
  ].join('\n'),
} satisfies Module
