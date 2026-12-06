import { findObject, sameName, stateCheck } from '@drillgram/model'
import type { Connection, ModelObject, Module, ObjectMatch, Plan, Workspace } from '@drillgram/model'
import { BOXES, at, boxId, ensureBox, ensureLine, inside, shownOn } from '../bikeShare'
import type { BoxKey, LineKey } from '../bikeShare'
import { inTurn, part, partsOf, role, stepTexts } from '../lesson'
import text from './m08.md?raw'

// Module 8 of the C4 course: code. A student tariff is coming, and the developer who writes it
// needs to see what shape a tariff has. The module starts from what a tool drew of Pricing from
// the code (`dumpSeed`: twenty types, a UML class diagram), cuts it down to the three that answer
// that, adds the Realization lines Go never writes down, then the one operation every tariff
// promises. Each step's text is in m08.md.

const say = stepTexts(text)

const PRICING = role('pricing', 'Pricing Service', 'Prices', 'Price Calculator')
/** At most this many boxes tell the story of the tariffs. */
export const MAX_CODE_BOXES = 6

/** The three types the view is about, by their roles, with the other names that are right for them. */
const STORY = [
  ['tariff', ['ITariff', 'Tariffs', 'Tariff interface']],
  ['perMinuteTariff', ['PerMinute', 'Per Minute Tariff', 'MinuteTariff']],
  ['dayPassTariff', ['DayPass', 'Day Pass Tariff', 'DayPassTicket']],
] as const satisfies readonly (readonly [BoxKey, readonly string[]])[]

const [TARIFF, ...TARIFFS] = STORY

/** The operation every tariff answers, as Tariff names it. */
const PRICE = BOXES.tariff.uml.operations[0]

const pricingOf = (ws: Workspace) => findObject(ws, PRICING)
const isInterface = (o: ModelObject) => o.uml?.metaclass === 'Interface'
/** Code: a box of the kind or one drawn as a UML class or interface. */
const isCode = (o: ModelObject) => o.kind === 'code' || isInterface(o) || o.uml?.metaclass === 'Class'

/** A type of the story inside Pricing, by its name loosely, whatever kind it was drawn as. */
function typeOf(ws: Workspace, [key, names]: (typeof STORY)[number]): ModelObject | undefined {
  return partsOf(ws, pricingOf(ws)?.id).find((o) => sameName(o.name, [BOXES[key].name, ...names]))
}

/** The line from one box to another, if there is one. */
const lineFrom = (ws: Workspace, from: string, to: string): Connection | undefined => ws.model.connections.find((c) => c.from === from && c.to === to)

const isRealization = (line: Connection | undefined) => line?.uml?.metaclass === 'Realization'

const gone = (name: string, why: string) => `${name} is gone: Undo brings it back. ${why}`

// Checks.

const trimmed = stateCheck('trimmed', `Keep Tariff and the two tariffs, and at most ${MAX_CODE_BOXES} boxes in Pricing`, (ws) => {
  const pricing = pricingOf(ws)
  if (!pricing) return 'There is no component Pricing yet'
  if (!typeOf(ws, TARIFF)) return gone(BOXES.tariff.name, 'It is the promise every tariff keeps, so it stays.')
  for (const one of TARIFFS) if (!typeOf(ws, one)) return gone(BOXES[one[0]].name, 'The next developer copies the tariffs there are, so both stay.')
  const parts = partsOf(ws, pricing.id)
  return parts.length > MAX_CODE_BOXES ? `Pricing still shows ${parts.length} boxes: at most ${MAX_CODE_BOXES} tell the story of the tariffs` : undefined
})

const realised = stateCheck('realise', 'Both tariffs realise Tariff', (ws) => {
  const tariff = typeOf(ws, TARIFF)
  if (!tariff) return gone(BOXES.tariff.name, 'It is the promise every tariff keeps.')
  for (const one of TARIFFS) {
    const type = typeOf(ws, one)
    if (!type) return gone(BOXES[one[0]].name, 'Both tariffs belong on this view.')
    const line = lineFrom(ws, type.id, tariff.id)
    if (!line) return `There is no line from ${type.name} to ${tariff.name} yet`
    if (!isRealization(line)) return `The line from ${type.name} to ${tariff.name} is no Realization yet: in its form, open Style and pick Realization under UML relationship`
  }
  return undefined
})

const promised = stateCheck('promise', 'Tariff is public and names its one operation, Price; there is code nowhere but in Pricing', (ws) => {
  const pricing = pricingOf(ws)
  if (!pricing) return 'There is no component Pricing yet'
  const tariff = typeOf(ws, TARIFF)
  if (!tariff) return gone(BOXES.tariff.name, 'It is the promise every tariff keeps.')
  if (tariff.uml?.visibility !== undefined && tariff.uml.visibility !== 'public') return `${tariff.name} is ${tariff.uml.visibility}: the whole Ride API calls it, so make it public`
  if (!(tariff.uml?.operations ?? []).some((o) => sameName(o.name, PRICE.name))) return `${tariff.name} has no operation ${PRICE.name} yet: add it in the form of ${tariff.name}`
  const elsewhere = ws.model.objects.find((o) => isCode(o) && o.parent !== pricing.id)
  return elsewhere && `${elsewhere.name} is code outside Pricing: this view is about one component`
})

// The fault of the fix step: what a tool drew of Pricing from its code.

/** The other types the tool found in Pricing, besides the tariffs: where each card stands. */
export const DUMP = [
  ['PricingHandler', at(3, 0)], ['TariffRepository', at(4, 0)], ['TariffRow', at(3, 1)], ['TariffFactory', at(4, 1)],
  ['Money', at(0, 2)], ['Ride', at(1, 2)], ['Clock', at(2, 2)], ['Logger', at(3, 2)], ['Config', at(4, 2)],
  ['PriceCache', at(0, 3)], ['Metrics', at(1, 3)], ['RoundingMode', at(2, 3)], ['CurrencyFormatter', at(3, 3)], ['PricingError', at(4, 3)],
  ['DiscountCode', at(0, 4)], ['TaxTable', at(1, 4)], ['PriceRequest', at(2, 4)],
] as const

/** A box the tool drew inside Pricing, unless one of its name is there: a type's name and words, no members. */
function drawn(plan: Plan, pricing: string, kind: 'code', name: string, details: { technology: string; description?: string; uml: { metaclass: 'Class' | 'Interface' } }, place: { x: number; y: number }, size?: { width: number; height: number }): string | undefined {
  const view = inside(pricing)
  const there = partsOf(plan.state, pricing).find((o) => o.name === name)
  if (there) {
    if (!shownOn(plan.state, view, there.id)) plan.do({ type: 'objectPlaced', view, object: there.id, at: place })
    return there.id
  }
  const before = new Set(plan.state.model.objects.map((o) => o.id))
  plan.do({ type: 'objectAdded', view, kind, name, details, at: place, ...(size && { size }) })
  const made = plan.state.model.objects.find((o) => !before.has(o.id))?.id
  const put = made === undefined ? undefined : plan.state.views.find((v) => v.id === view)?.positions[made]
  if (made !== undefined && put && (put.x !== place.x || put.y !== place.y)) plan.do({ type: 'objectsMoved', view, moves: [{ object: made, to: place }] })
  return made
}

/** A type of the story as the tool drew it: its name and its doc comment, none of its members. */
function drawnType(plan: Plan, pricing: string, key: BoxKey & (typeof STORY)[number][0]): string | undefined {
  const box = BOXES[key]
  return drawn(plan, pricing, 'code', box.name, { technology: box.technology, description: box.description, uml: { metaclass: box.uml.metaclass } }, box.at, box.size)
}

/** The fault of the fix step: every type the tool found in Pricing, twenty with the tariffs, as a class diagram. */
export const dumpSeed = part((plan) => {
  const pricing = ensureBox(plan, 'pricing')
  if (pricing === undefined) return
  for (const [key] of STORY) drawnType(plan, pricing, key)
  const ids = new Map(DUMP.map(([name, place]) => [name, drawn(plan, pricing, 'code', name, { technology: 'Go struct', uml: { metaclass: 'Class' } }, place)]))
  if (plan.state.views.find((v) => v.id === inside(pricing))?.notation !== 'umlClass') plan.do({ type: 'viewNotationSet', view: inside(pricing), notation: 'umlClass' })
  const connect = (from: string | undefined, to: string | undefined, label: string) => {
    if (from === undefined || to === undefined || lineFrom(plan.state, from, to)) return
    plan.do({ type: 'connected', view: inside(pricing), from, to, label, uml: { metaclass: 'Dependency' } })
  }
  connect(ids.get('PricingHandler'), boxId(plan.state, 'tariff'), 'Prices rides with')
  connect(ids.get('TariffFactory'), boxId(plan.state, 'perMinuteTariff'), 'Makes')
  connect(ids.get('TariffFactory'), boxId(plan.state, 'dayPassTariff'), 'Makes')
  connect(ids.get('TariffRepository'), ids.get('TariffRow'), 'Loads')
  connect(ids.get('PriceCache'), ids.get('Money'), 'Keeps')
})

// Solutions.

/** The dump cut down to the three types of the story; one that was deleted, drawn again as the tool drew it. */
const trim = part((plan) => {
  const pricing = boxId(plan.state, 'pricing')
  if (pricing === undefined) return
  const keep = new Set(STORY.map((one) => typeOf(plan.state, one)?.id))
  const rest = partsOf(plan.state, pricing).filter((o) => !keep.has(o.id)).map((o) => o.id)
  if (rest.length > 0) plan.do({ type: 'objectsRemoved', objects: rest })
  for (const one of STORY) if (!typeOf(plan.state, one)) drawnType(plan, pricing, one[0])
})

/** A line of the example drawn as a Realization, also when it is there as some other line. */
const realisation = (key: LineKey) =>
  part((plan) => {
    const id = ensureLine(plan, key)
    const line = plan.state.model.connections.find((c) => c.id === id)
    if (line && !isRealization(line)) plan.do({ type: 'connectionTyped', connection: line.id, uml: { ...line.uml, metaclass: 'Realization' } })
  })

/** Tariff with its one operation, and public. */
const promise = part((plan) => {
  const tariff = typeOf(plan.state, TARIFF)
  if (!tariff) return
  const operations = tariff.uml?.operations ?? []
  const has = operations.some((o) => sameName(o.name, PRICE.name))
  const hidden = tariff.uml?.visibility !== undefined && tariff.uml.visibility !== 'public'
  if (has && !hidden) return
  const { visibility: _, ...uml } = tariff.uml ?? { metaclass: 'Interface' as const }
  plan.do({ type: 'objectEdited', object: tariff.id, name: tariff.name, details: { uml: { ...uml, metaclass: 'Interface', operations: has ? operations : [...operations, PRICE] } } })
})

const toPricing = (ws: Workspace) => ({ view: inside(boxId(ws, 'pricing') ?? '') })

export default {
  id: 'code',
  title: 'Code',
  steps: [
    { kind: 'read', id: 'code-question', title: 'A tariff for students', text: say('code-question') },
    {
      kind: 'fix',
      id: 'code-dump',
      title: 'What the tool drew',
      text: say('code-dump'),
      hints: [
        'Pricing is open already; if you left it, open Ride Platform, then the Ride API, then Pricing.',
        'Zoom in to read the names: twenty cards are small at first.',
        'Click one box inside the frame of Pricing, then hold Ctrl (Cmd on a Mac) and click each other one there but Tariff, PerMinuteTariff and DayPassTariff. Press Delete: their lines go with them. Ride Handlers and the Ride Store, outside the frame, stay.',
      ],
      seed: dumpSeed,
      checks: [trimmed],
      solve: trim,
      nav: toPricing,
    },
    {
      kind: 'do',
      id: 'code-realise',
      title: 'The line Go leaves out',
      text: say('code-realise'),
      hints: [
        'Drag from the edge of PerMinuteTariff to Tariff, and from DayPassTariff to Tariff.',
        'Double-click a line to open its form. Under Style, UML relationship says Not UML at first: pick Realization there.',
      ],
      checks: [realised],
      solve: inTurn(realisation('perMinuteIsTariff'), realisation('dayPassIsTariff')),
      nav: toPricing,
    },
    {
      kind: 'do',
      id: 'code-promise',
      title: 'What a tariff promises',
      text: say('code-promise'),
      hints: ['Double-click Tariff to open its form: operations have a row each.', 'Under Operations, write the operation as one line: +Price(ride: Ride): Money. The plus sign makes it public.'],
      checks: [promised],
      solve: promise,
      nav: toPricing,
    },
    {
      kind: 'quiz',
      id: 'code-when',
      title: 'Worth drawing?',
      text: say('code-when'),
      quiz: {
        type: 'choose',
        question: 'When else is a small view of the code worth its upkeep?',
        options: [
          {
            id: 'unsaid',
            text: 'Someone must add to a part whose shape the code does not state plainly',
            right: true,
            why: 'Right. That was the tariffs: in Go nothing names the types that keep a promise, so a picture says what the files leave unsaid.',
          },
          {
            id: 'handover',
            text: 'A part moves to another team, and they all ask how its pieces fit together',
            right: true,
            why: 'Right. The same question from many people at once: one small view answers it for all of them, and the old team can still check it.',
          },
          { id: 'every', text: 'Every component should have one, so the model is complete', right: false, why: 'The code is the complete record already. A picture of every component doubles the upkeep and tells nobody anything new.' },
          { id: 'bug', text: 'A bug in one function needs explaining', right: false, why: 'One function is read faster than it is drawn. A comment beside it, or the bug report, explains it better and stays with it.' },
        ],
      },
    },
    {
      kind: 'quiz',
      id: 'code-upkeep',
      title: 'Keeping it true',
      text: say('code-upkeep'),
      quiz: {
        type: 'choose',
        question: 'How does the team keep the tariff view true?',
        options: [
          {
            id: 'same-change',
            text: 'Whoever adds or changes a tariff mends the view in the same change, and the review asks for it',
            right: true,
            why: 'Right. Three boxes and two lines are quick to keep, and the change that would make the view wrong is the one that mends it.',
          },
          { id: 'nightly', text: 'Let the tool draw it again every night', right: false, why: 'It would draw all twenty types again and none of the Realization lines, which Go never writes down: the two things this view is for.' },
          { id: 'leave', text: 'Leave it as it is: tariffs rarely change', right: false, why: 'One is being added next month. A view without the student tariff tells its reader that there are only two.' },
        ],
      },
    },
  ],
  remember: [
    '- Code is the level under the components; draw it only for a question the code answers badly.',
    '- Start from what a tool draws, cut it down to the question, then add what the code leaves unsaid.',
    '- Go writes down nowhere which types keep an interface\'s promise: a Realization line says it.',
    '- A small view of code stays true when the change that alters the code also mends the view.',
    '- In Drillgram, a view inside a component can be a UML class diagram; a line\'s UML relationship is under Style in its form.',
  ].join('\n'),
} satisfies Module
