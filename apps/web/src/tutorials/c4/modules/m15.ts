import { CARD, ROOT_VIEW_ID, findObject, isGenericName, isVagueLabel, openView, sameName, solution, stateCheck } from '@drillgram/model'
import type { Connection, Module, ModelObject, Plan, Point, Verdict, Workspace } from '@drillgram/model'
import { inside, shownOn } from '../bikeShare'
import { scooterSeed } from '../seeds'
import { stepTexts } from '../lesson'
import markdown from './m15.md?raw'

// The C4 course's "Review like a reader" (Tutorial 10/11): Scooter Share's container
// diagram with the faults of `scooterSeed`, reviewed with our own checklist. Each fault of
// `SCOOTER_FAULTS` and `SCOOTER_CONTENT_FAULTS` has a check of its id, so the module is done only
// when every one is gone. Its boxes are found by their role, not by the names the learner gives
// them. Its text is in m15.md, one `##` section per step.

const text = stepTexts(markdown)

// Scooter Share's boxes, by their role.

const platformOf = (ws: Workspace) => findObject(ws, { kind: 'softwareSystem', name: 'Scooter Platform' })
const gatewayOf = (ws: Workspace) => findObject(ws, { kind: 'softwareSystem', name: 'Card Gateway' })
/** The boxes inside Scooter Platform. */
const partsOf = (ws: Workspace): ModelObject[] => {
  const platform = platformOf(ws)
  return platform ? ws.model.objects.filter((o) => o.parent === platform.id) : []
}
const containersOf = (ws: Workspace) => partsOf(ws).filter((o) => o.kind === 'container')
const lineOf = (ws: Workspace, from: ModelObject | undefined, to: ModelObject | undefined): Connection | undefined =>
  from && to ? ws.model.connections.find((c) => c.from === from.id && c.to === to.id) : undefined

/** The person who uses Scooter Platform: one with a line to a part of it, else the one called User. */
function personOf(ws: Workspace): ModelObject | undefined {
  const parts = new Set(partsOf(ws).map((o) => o.id))
  const connected = ws.model.connections.flatMap((c) => (parts.has(c.to) ? [c.from] : parts.has(c.from) ? [c.to] : []))
  return ws.model.objects.find((o) => o.kind === 'person' && connected.includes(o.id)) ?? findObject(ws, { kind: 'person', name: 'User' })
}
/** The container that takes the payments: the one with a line to the Card Gateway, else the one called Backend. */
function backendOf(ws: Workspace): ModelObject | undefined {
  const gateway = gatewayOf(ws)
  return containersOf(ws).find((o) => gateway && lineOf(ws, o, gateway)) ?? containersOf(ws).find((o) => sameName(o.name, 'Backend'))
}
const appOf = (ws: Workspace) => containersOf(ws).find((o) => sameName(o.name, 'Scooter App') || /react native/i.test(o.technology ?? ''))
/** The container that keeps the data: a database's technology or shape, else the one called Database. */
function databaseOf(ws: Workspace): ModelObject | undefined {
  const backend = backendOf(ws)
  const stores = containersOf(ws).filter((o) => o.id !== backend?.id && (o.shape === 'cylinder' || /postgres|mysql|sql|database|schema/i.test(o.technology ?? '')))
  return stores[0] ?? containersOf(ws).find((o) => sameName(o.name, 'Database'))
}
const fleetOf = (ws: Workspace) => containersOf(ws).find((o) => sameName(o.name, 'Fleet Service')) ?? containersOf(ws).find((o) => /spring/i.test(o.technology ?? ''))
const isQueue = (o: ModelObject) => o.kind === 'container' && (o.shape === 'queue' || /queue|amqp|rabbit|kafka|topic|\bmq\b|sqs/i.test(o.technology ?? ''))
const isClass = (o: ModelObject) => /\bclass\b/i.test(o.technology ?? '') || sameName(o.name, 'Ride Repository')
const isWeather = (o: ModelObject) => /weather/i.test(o.name)

/** A box of the review that is to be there, or why it is not. */
const missing = (what: string) => `There is no ${what} in Scooter Platform any more`

/** Why a line does not say what it is for; nothing when it does. */
function says(line: Connection | undefined, from: string, to: string): Verdict {
  if (!line) return `There is no line from ${from} to ${to}`
  const label = (line.label ?? '').trim()
  if (label === '') return `The line from ${from} to ${to} says nothing yet`
  return isVagueLabel(label) ? `"${label}" tells nothing: say what ${from} does with ${to}` : undefined
}

/** The size of a box's card inside Scooter Platform. */
function cardOf(ws: Workspace, id: string) {
  const platform = platformOf(ws)
  const view = platform && openView(ws, inside(platform.id)).views.find((v) => v.id === inside(platform.id))
  return view?.sizes?.[id] ?? CARD
}

/**
 * The red lines of Scooter Platform's parts. The key's meanings are the workspace's, which Bike
 * Share wrote, so none of them explains Scooter's red: the line is mended by drawing it plain.
 */
function redLines(ws: Workspace): Connection[] {
  const parts = new Set(partsOf(ws).map((o) => o.id))
  return ws.model.connections.filter((c) => c.colour === 'red' && (parts.has(c.from) || parts.has(c.to)))
}

/** A box's change of name and words, as one change; nothing when nothing changes. */
function edit(plan: Plan, object: ModelObject | undefined, name: string, details: { description?: string; technology?: string; external?: boolean }): void {
  if (!object) return
  const now = plan.state.model.objects.find((o) => o.id === object.id)!
  const lacking = Object.fromEntries(Object.entries(details).filter(([key, value]) => (now as unknown as Record<string, unknown>)[key] !== value))
  if (now.name === name && Object.keys(lacking).length === 0) return
  plan.do({ type: 'objectEdited', object: now.id, name, details: lacking })
}

/** A line labelled as it should be, keeping what it says that will do; drawn inside Scooter Platform when it is not there. */
function mendLine(plan: Plan, from: ModelObject | undefined, to: ModelObject | undefined, label: string, technology?: string): void {
  const platform = platformOf(plan.state)
  if (!from || !to || !platform) return
  const line = lineOf(plan.state, from, to)
  if (!line) {
    plan.do({ type: 'connected', view: inside(platform.id), from: from.id, to: to.id, label, ...(technology !== undefined && { technology }) })
    return
  }
  const labelOk = says(line, from.name, to.name) === undefined
  const technologyOk = technology === undefined || (line.technology ?? '').trim() !== ''
  if (!labelOk || !technologyOk) plan.do({ type: 'connectionLabelled', connection: line.id, label: labelOk ? line.label! : label, ...(!technologyOk && { technology }) })
}

/** Where a box goes on a view of Scooter Platform: the queue where Queue stood, Weather Service under the frame and on the Overview's row of Scooter Share. */
const MOVES_AT: Point = { x: 720, y: 640 }
const WEATHER_INSIDE: Point = { x: 380, y: 900 }
const WEATHER_OVERVIEW: Point = { x: 1400, y: 1640 }

const toPlatform = (ws: Workspace) => {
  const platform = platformOf(ws)
  return platform ? { view: inside(platform.id) } : {}
}

export default {
  id: 'review',
  title: 'Review like a reader',
  steps: [
    { kind: 'read', id: 'review-checklist', title: 'A checklist for readers', text: text('review-checklist') },
    {
      kind: 'fix',
      id: 'review-boxes',
      title: 'The boxes',
      text: text('review-boxes'),
      showMe: ['hints'],
      hints: [
        'Open Scooter Platform from its card on the Overview, under the vendors.',
        'A name says what a box does for its users: *Rental API*, *Rental Store*. Backend and Database say only what they are made of.',
      ],
      seed: scooterSeed,
      checks: [
        stateCheck('user-undescribed', 'Describe the person who uses Scooter Platform', (ws) => {
          const person = personOf(ws)
          if (!person) return 'There is no person who uses Scooter Platform'
          return (person.description ?? '').trim() === '' ? `${person.name} says nothing about who they are` : undefined
        }),
        stateCheck('card-gateway-not-external', 'Mark Card Gateway external', (ws) => {
          const gateway = gatewayOf(ws)
          if (!gateway) return 'There is no Card Gateway'
          return gateway.external ? undefined : 'Card Gateway belongs to a bank, but is not marked external'
        }),
        stateCheck('platform-undescribed', 'Describe Scooter Platform', (ws) => {
          const platform = platformOf(ws)
          if (!platform) return 'There is no Scooter Platform'
          return (platform.description ?? '').trim() === '' ? 'Scooter Platform has no description yet' : undefined
        }),
        stateCheck('backend-generic', 'Name the Backend for what it does', (ws) => {
          const backend = backendOf(ws)
          if (!backend) return missing('container that takes the payments')
          return isGenericName(backend.name) ? `"${backend.name}" says what it is made of, not what it does` : undefined
        }),
        stateCheck('backend-no-technology', 'Give the Backend its technology', (ws) => {
          const backend = backendOf(ws)
          if (!backend) return missing('container that takes the payments')
          return (backend.technology ?? '').trim() === '' ? `${backend.name} has no technology yet` : undefined
        }),
        stateCheck('database-generic', 'Name the Database for what it keeps', (ws) => {
          const store = databaseOf(ws)
          if (!store) return missing('container that keeps the rides')
          return isGenericName(store.name) ? `"${store.name}" says what it is made of, not what it keeps` : undefined
        }),
      ],
      solve: solution((plan) => {
        edit(plan, personOf(plan.state), personOf(plan.state)?.name ?? '', { description: 'Rents an electric scooter for a short trip across town.' })
        edit(plan, platformOf(plan.state), 'Scooter Platform', { description: 'Lets riders find, unlock and pay for an electric scooter.' })
        edit(plan, gatewayOf(plan.state), 'Card Gateway', { external: true })
        const backend = backendOf(plan.state)
        if (backend) edit(plan, backend, isGenericName(backend.name) ? 'Rental API' : backend.name, (backend.technology ?? '').trim() === '' ? { technology: 'Go' } : {})
        const store = databaseOf(plan.state)
        if (store && isGenericName(store.name)) edit(plan, store, 'Rental Store', {})
      }),
      nav: toPlatform,
    },
    {
      kind: 'do',
      id: 'review-lines',
      title: 'The lines',
      text: text('review-lines'),
      hints: ["Open a line's form from its label; its technology is there too.", 'A label reads on to the box it points at: *Rents scooters through*.'],
      checks: [
        stateCheck('app-line-unlabelled', 'Say what the person does with Scooter App', (ws) => says(lineOf(ws, personOf(ws), appOf(ws)), personOf(ws)?.name ?? 'the person', 'Scooter App')),
        stateCheck('uses-label', 'Say what Scooter App asks of the Backend', (ws) => says(lineOf(ws, appOf(ws), backendOf(ws)), 'Scooter App', backendOf(ws)?.name ?? 'the Backend')),
        stateCheck('store-line-no-technology', 'Say how the Backend reaches its data', (ws) => {
          const [backend, store] = [backendOf(ws), databaseOf(ws)]
          const line = lineOf(ws, backend, store)
          if (!line) return `There is no line from ${backend?.name ?? 'the Backend'} to ${store?.name ?? 'its data'}`
          return (line.technology ?? '').trim() === '' ? `The line from ${backend!.name} to ${store!.name} has no technology` : undefined
        }),
      ],
      solve: solution((plan) => {
        mendLine(plan, personOf(plan.state), appOf(plan.state), 'Finds and unlocks scooters with')
        mendLine(plan, appOf(plan.state), backendOf(plan.state), 'Rents scooters and pays for rides through', 'HTTPS')
        mendLine(plan, backendOf(plan.state), databaseOf(plan.state), 'Reads and writes rides in', 'SQL')
      }),
      nav: toPlatform,
    },
    {
      kind: 'do',
      id: 'review-notation',
      title: 'The notation',
      text: text('review-notation'),
      hints: [
        'Add the queue as a container with the queue shape, then delete the plain box: its red line goes with it.',
        "A line's colour is under *Style* in its form: choose *No colour* to draw it plain.",
        "Drag a corner of Fleet Service's card until it is as large as its neighbours.",
      ],
      checks: [
        stateCheck('queue-plain-box', 'Replace the plain box Queue with a container', (ws) => {
          const plain = partsOf(ws).find((o) => o.kind === 'box')
          if (plain) return `"${plain.name}" is a plain box: a C4 diagram holds C4 elements only`
          const fleet = fleetOf(ws)
          const queue = containersOf(ws).find((o) => isQueue(o) && lineOf(ws, fleet, o))
          return queue ? undefined : 'Fleet Service publishes its moves to no queue yet'
        }),
        stateCheck('minor-versions', 'Keep major versions only', (ws) => {
          const stale = containersOf(ws).find((o) => /\d+\.\d+/.test(o.technology ?? ''))
          return stale ? `${stale.name} says "${stale.technology}"; a patch number is soon wrong, so keep the major version` : undefined
        }),
        stateCheck('red-line', 'Draw the red line plain', (ws) => {
          const red = redLines(ws)[0]
          if (!red) return undefined
          const name = (id: string) => ws.model.objects.find((o) => o.id === id)?.name
          return `The line from ${name(red.from)} to ${name(red.to)} is red, and nothing in Scooter's diagram says what red means`
        }),
        stateCheck('uneven-size', 'Bring Fleet Service to the size of its neighbours', (ws) => {
          const fleet = fleetOf(ws)
          if (!fleet) return missing('Fleet Service')
          const others = containersOf(ws).filter((o) => o.id !== fleet.id).map((o) => cardOf(ws, o.id))
          const [width, height] = [Math.max(CARD.width, ...others.map((s) => s.width)), Math.max(CARD.height, ...others.map((s) => s.height))]
          const size = cardOf(ws, fleet.id)
          return size.width > width * 1.1 || size.height > height * 1.1 ? `The card of ${fleet.name} is larger than the others, for no reason the key gives: readers will hunt for one` : undefined
        }),
      ],
      solve: solution((plan) => {
        const platform = platformOf(plan.state)
        if (!platform) return
        const view = inside(platform.id)
        const plain = partsOf(plan.state).filter((o) => o.kind === 'box')
        if (plain.length > 0) plan.do({ type: 'objectsRemoved', objects: plain.map((o) => o.id) })
        const fleet = fleetOf(plan.state)
        let queue = containersOf(plan.state).find(isQueue)
        if (!queue) {
          const before = new Set(plan.state.model.objects.map((o) => o.id))
          plan.do({ type: 'objectAdded', view, kind: 'container', name: 'Scooter Moves', details: { technology: 'RabbitMQ queue', shape: 'queue', description: 'Carries the moves of scooters to the night crew.' }, at: MOVES_AT })
          queue = plan.state.model.objects.find((o) => !before.has(o.id))
        }
        if (fleet && queue && !lineOf(plan.state, fleet, queue)) plan.do({ type: 'connected', view, from: fleet.id, to: queue.id, label: 'Publishes scooter moves to', technology: 'AMQP' })
        for (const object of containersOf(plan.state)) {
          const majors = (object.technology ?? '').replace(/(\d+)(\.\d+)+/g, '$1')
          if (majors !== (object.technology ?? '')) edit(plan, object, object.name, { technology: majors })
        }
        for (const line of redLines(plan.state)) plan.do({ type: 'connectionColoured', connection: line.id })
        const big = fleet && cardOf(plan.state, fleet.id)
        if (fleet && big && (big.width !== CARD.width || big.height !== CARD.height) && shownOn(plan.state, view, fleet.id)) {
          plan.do({ type: 'cardResized', view, object: fleet.id, size: { ...CARD } })
        }
      }),
      nav: toPlatform,
    },
    {
      kind: 'quiz',
      id: 'review-blind-spots',
      title: 'What a checklist cannot see',
      text: text('review-blind-spots'),
      quiz: {
        type: 'choose',
        question: 'Which two containers are wrong, though every check passes?',
        options: [
          { id: 'repository', text: 'Ride Repository [Java class]', right: true, why: 'Right: a class is code, inside the Backend. On a container diagram it is a box at the wrong level.' },
          { id: 'weather', text: 'Weather Feed', right: true, why: "Right: the forecasts come from the weather office's own system. Drawn inside Scooter Platform, it claims what Scooter Share neither builds nor runs." },
          { id: 'fleet', text: 'Fleet Service', right: false, why: 'Fleet Service is a program of its own that Scooter Share runs: a container, at the right level and in the right system.' },
          { id: 'app', text: 'Scooter App', right: false, why: 'The app runs on the riders’ phones, but Scooter Share builds and ships it: a container of Scooter Platform.' },
        ],
      },
    },
    {
      kind: 'do',
      id: 'review-content',
      title: 'Mend what no checklist sees',
      text: text('review-content'),
      hints: [
        'Delete Ride Repository; it belongs on a code diagram inside the Backend, if anywhere.',
        'Add the external software system on the Overview, then put it on the view of Scooter Platform and draw the line from the Backend.',
      ],
      checks: [
        stateCheck('wrong-level', 'Take the class off the container diagram', (ws) => {
          const code = containersOf(ws).find(isClass)
          return code ? `${code.name} is a class in the code, drawn as a container` : undefined
        }),
        stateCheck('wrong-scope', "Draw the weather office's system outside Scooter Platform", (ws) => {
          const inner = partsOf(ws).find(isWeather)
          if (inner) return `${inner.name} is the weather office's system, drawn inside Scooter Platform`
          const parts = new Set(partsOf(ws).map((o) => o.id))
          const outside = ws.model.objects.find(
            (o) => o.kind === 'softwareSystem' && o.external === true && isWeather(o) && ws.model.connections.some((c) => c.to === o.id && parts.has(c.from)),
          )
          if (outside) return undefined
          const system = ws.model.objects.find((o) => o.kind === 'softwareSystem' && o.external === true && isWeather(o))
          return system ? `No container of Scooter Platform has a line to ${system.name} yet: draw it from ${backendOf(ws)?.name ?? 'the one that asks for the forecast'}` : 'There is no external software system for the forecasts yet'
        }),
      ],
      solve: solution((plan) => {
        const platform = platformOf(plan.state)
        if (!platform) return
        const view = inside(platform.id)
        const wrong = partsOf(plan.state).filter((o) => (o.kind === 'container' && isClass(o)) || isWeather(o))
        if (wrong.length > 0) plan.do({ type: 'objectsRemoved', objects: wrong.map((o) => o.id) })
        let weather = plan.state.model.objects.find((o) => o.kind === 'softwareSystem' && isWeather(o))
        if (!weather) {
          const before = new Set(plan.state.model.objects.map((o) => o.id))
          plan.do({
            type: 'objectAdded',
            view: ROOT_VIEW_ID,
            kind: 'softwareSystem',
            name: 'Weather Service',
            details: { description: "The national weather office's forecasts, as a paid feed.", external: true },
            at: WEATHER_OVERVIEW,
          })
          weather = plan.state.model.objects.find((o) => !before.has(o.id))
        }
        if (!weather) return
        if (weather.external !== true) edit(plan, weather, weather.name, { external: true })
        const backend = backendOf(plan.state)
        if (backend && !plan.state.model.connections.some((c) => c.to === weather.id && partsOf(plan.state).some((o) => o.id === c.from))) {
          if (!shownOn(plan.state, view, weather.id)) plan.do({ type: 'objectPlaced', view, object: weather.id, at: WEATHER_INSIDE })
          plan.do({ type: 'connected', view, from: backend.id, to: weather.id, label: 'Gets the forecast from', technology: 'HTTPS/JSON' })
        }
      }),
      nav: toPlatform,
    },
  ],
  remember: [
    '- A review answers in the diagram what a reader would otherwise have to ask its author.',
    '- Most of the checklist the hints and the course check for you, box by box and line by line.',
    '- No checklist sees a box at the wrong level or in the wrong system: that takes a reader who knows how the system is built.',
  ].join('\n'),
} satisfies Module
