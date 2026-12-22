import { ROOT_VIEW_ID, isVagueLabel, solution, stateCheck } from '@drillgram/model'
import type { Connection, Module, ModelObject, Plan, Point, Verdict, Workspace } from '@drillgram/model'
import { clearOfFrames, inside, shownOn } from '../bikeShare'
import { stepTexts } from '../lesson'
import markdown from './m16.md?raw'

// The C4 course's "Your turn" (Tutorial 10/11): the learner's own system, in a new
// workspace of its own (`fresh`): the course's workspace keeps Bike Share. Its checks look at the
// shape of the diagram only (one system in focus, people, lines that say something, outside
// systems, containers), never at what it is about. "Do it for me" draws a made-up example to
// compare with: a city library's loans. Its text is in m16.md, one `##` section per step.

const text = stepTexts(markdown)

/** The system in focus: the one software system not marked external. */
const ownSystems = (ws: Workspace) => ws.model.objects.filter((o) => o.kind === 'softwareSystem' && o.parent === undefined && !o.external)
const focusOf = (ws: Workspace): ModelObject | undefined => (ownSystems(ws).length === 1 ? ownSystems(ws)[0] : undefined)
const people = (ws: Workspace) => ws.model.objects.filter((o) => o.kind === 'person')
const externals = (ws: Workspace) => ws.model.objects.filter((o) => o.kind === 'softwareSystem' && o.external === true)
const described = (o: ModelObject) => (o.description ?? '').trim() !== ''
const saysSomething = (c: Connection) => (c.label ?? '').trim() !== '' && !isVagueLabel(c.label ?? '')

/** Why there is no one system in focus; nothing when there is. */
function noFocus(ws: Workspace): Verdict {
  const own = ownSystems(ws)
  if (own.length === 0) return 'There is no software system yet: add the one this diagram is about'
  if (own.length > 1) return `${own.length} software systems are not marked external: one is in focus, mark the others external`
  return undefined
}

/** The containers of the system in focus. */
const containersOf = (ws: Workspace, focus: ModelObject): ModelObject[] => ws.model.objects.filter((o) => o.kind === 'container' && o.parent === focus.id)

/** Whether a line that says something runs between a box and one of the given containers. */
const reachesOne = (ws: Workspace, id: string, parts: ReadonlySet<string>) =>
  ws.model.connections.some((c) => saysSomething(c) && ((c.from === id && parts.has(c.to)) || (c.to === id && parts.has(c.from))))

/** The line between a box and the system in focus itself, which stops at its frame on the view inside it; none when there is none. */
const toTheFrame = (ws: Workspace, id: string, focus: ModelObject): Connection | undefined =>
  ws.model.connections.find((c) => (c.from === id && c.to === focus.id) || (c.to === id && c.from === focus.id))

/**
 * The people and outside systems whose line to the system in focus stops at its frame: the
 * editor draws such a line red there until one of them goes on to a container.
 */
function stoppingAtTheFrame(ws: Workspace, focus: ModelObject): ModelObject[] {
  const parts = new Set(containersOf(ws, focus).map((o) => o.id))
  return [...people(ws), ...externals(ws)].filter((o) => toTheFrame(ws, o.id, focus) && !reachesOne(ws, o.id, parts))
}

/** The lines between a box and the system in focus or anything inside it. */
function linesToFocus(ws: Workspace, id: string): Connection[] {
  const focus = focusOf(ws)
  if (!focus) return []
  const inFocus = (end: string) => end === focus.id || ws.model.objects.find((o) => o.id === end)?.parent === focus.id
  return ws.model.connections.filter((c) => (c.from === id && inFocus(c.to)) || (c.to === id && inFocus(c.from)))
}

/** The example "Do it for me" draws: a city library's loans, made up for Drillgram. */
export const EXAMPLE = {
  focus: { name: 'Loan Desk', description: 'Lets members of the city library borrow, renew and return books.', at: { x: 720, y: 340 } },
  people: [
    { name: 'Member', description: 'Borrows books with a library card.', at: { x: 380, y: 40 }, label: 'Borrows and renews books with' },
    { name: 'Librarian', description: 'Lends books at the counter and chases late ones.', at: { x: 1060, y: 40 }, label: 'Lends books and chases late ones with' },
  ],
  outside: { name: 'Mail Service', description: 'Sends e-mails for the city, as a service it rents.', at: { x: 720, y: 640 }, label: 'Sends reminders of books due through' },
  containers: [
    { name: 'Library Website', technology: 'TypeScript, Vue', description: 'Shows members their loans, and the counter staff everything lent.', at: { x: 40, y: 40 } },
    // Two columns apart: the label of the line between the website and the API lies on its line, in
    // the gap, not where the layout engine finds room above the people, which would take the frame there.
    { name: 'Loans API', technology: 'Kotlin, Spring Boot', description: 'Keeps the rules of lending: how long, how many, what it costs late.', at: { x: 720, y: 40 } },
    { name: 'Loans Store', technology: 'PostgreSQL schema', description: 'Members, books and loans.', at: { x: 720, y: 340 } },
  ],
  /** Where each line of the context goes on inside: the container it reaches, and how. */
  reaches: [
    { from: 'Member', to: 'Library Website', label: 'Borrows and renews books with', technology: 'HTTPS' },
    { from: 'Librarian', to: 'Library Website', label: 'Lends books and chases late ones with', technology: 'HTTPS' },
    { from: 'Loans API', to: 'Mail Service', label: 'Sends reminders of books due through', technology: 'SMTP' },
  ],
} as const

/** A box of the example, unless one of its kind and name is there; its id. */
function exampleBox(plan: Plan, view: string, kind: ModelObject['kind'], name: string, details: { description: string; technology?: string; external?: boolean }, at: Point): string | undefined {
  const found = plan.state.model.objects.find((o) => o.kind === kind && o.name === name)
  if (found) return found.id
  const before = new Set(plan.state.model.objects.map((o) => o.id))
  plan.do({ type: 'objectAdded', view, kind, name, details, at })
  return plan.state.model.objects.find((o) => !before.has(o.id))?.id
}

/** A line of the example, unless there is one between its ends; its ends are put on the view first. */
function exampleLine(plan: Plan, view: string, from: string | undefined, to: string | undefined, label: string, technology?: string): void {
  if (from === undefined || to === undefined || plan.state.model.connections.some((c) => c.from === from && c.to === to)) return
  for (const end of [from, to]) if (!shownOn(plan.state, view, end)) plan.do({ type: 'objectPlaced', view, object: end })
  plan.do({ type: 'connected', view, from, to, label, ...(technology !== undefined && { technology }) })
}

/** The system in focus, the learner's or the example's. */
function ensureFocus(plan: Plan): string | undefined {
  const focus = focusOf(plan.state)
  if (focus) return focus.id
  if (ownSystems(plan.state).length > 1) return undefined
  return exampleBox(plan, ROOT_VIEW_ID, 'softwareSystem', EXAMPLE.focus.name, { description: EXAMPLE.focus.description }, EXAMPLE.focus.at)
}

export default {
  id: 'your-turn',
  title: 'Your turn',
  fresh: { name: 'The C4 model: your system', start: [{ type: 'viewNotationSet', view: ROOT_VIEW_ID, notation: 'c4' }] },
  steps: [
    { kind: 'read', id: 'own-start', title: 'A system of your own', text: text('own-start'), showMe: ['hints'] },
    {
      kind: 'do',
      id: 'own-focus',
      title: 'The system in focus',
      text: text('own-focus'),
      showMe: ['add-shape'],
      hints: ['Add shape, then Software System from the C4 shapes.', "The description goes in the box's form: one sentence on what it does for its users."],
      checks: [
        stateCheck('one-focus', 'Add one software system, the one in focus', noFocus),
        stateCheck('focus-described', 'Say what it does', (ws) => {
          const focus = focusOf(ws)
          if (!focus) return noFocus(ws)
          return described(focus) ? undefined : `${focus.name} has no description yet`
        }),
      ],
      solve: solution((plan) => {
        const id = ensureFocus(plan)
        const focus = plan.state.model.objects.find((o) => o.id === id)
        if (focus && !described(focus)) plan.do({ type: 'objectEdited', object: focus.id, name: focus.name, details: { description: EXAMPLE.focus.description } })
      }),
    },
    {
      kind: 'do',
      id: 'own-people',
      title: 'Who uses it',
      text: text('own-people'),
      hints: ['A person is a role: *Member*, *Librarian*, not *Anna*.', 'Draw a line from the person to the system; its label reads on to the system, as in *Borrows books with*.'],
      checks: [
        stateCheck('people', 'Add the people who use it', (ws) => (people(ws).length > 0 ? undefined : 'There is no person yet')),
        stateCheck('people-described', 'Describe each person', (ws) => {
          if (people(ws).length === 0) return 'There is no person yet'
          const bare = people(ws).find((o) => !described(o))
          return bare ? `${bare.name} says nothing about who they are` : undefined
        }),
        stateCheck('people-lines', 'Draw a line from each person to your system that says what they do', (ws) => {
          if (people(ws).length === 0) return 'There is no person yet'
          if (!focusOf(ws)) return noFocus(ws)
          for (const person of people(ws)) {
            const lines = linesToFocus(ws, person.id)
            if (lines.length === 0) return `${person.name} has no line to ${focusOf(ws)!.name}`
            if (!lines.some(saysSomething)) return `The line from ${person.name} does not say what they do`
          }
          return undefined
        }),
      ],
      solve: solution((plan) => {
        const focus = ensureFocus(plan)
        if (focus === undefined) return
        if (people(plan.state).length === 0) {
          for (const person of EXAMPLE.people) exampleBox(plan, ROOT_VIEW_ID, 'person', person.name, { description: person.description }, person.at)
        }
        for (const person of people(plan.state)) {
          if (!described(person)) plan.do({ type: 'objectEdited', object: person.id, name: person.name, details: { description: 'Uses the system in focus.' } })
          const lines = linesToFocus(plan.state, person.id)
          const label = EXAMPLE.people.find((one) => one.name === person.name)?.label ?? 'Does their work with'
          if (lines.length === 0) exampleLine(plan, ROOT_VIEW_ID, person.id, focus, label)
          else if (!lines.some(saysSomething)) plan.do({ type: 'connectionLabelled', connection: lines[0]!.id, label })
        }
      }),
    },
    {
      kind: 'do',
      id: 'own-outside',
      title: 'Its neighbours',
      text: text('own-outside'),
      hints: ["Mark a system external in its form: it is somebody else's.", 'A line between two systems says what one does with the other: *Sends reminders through*.'],
      checks: [
        stateCheck('outside-system', 'Add an external system your system talks to, with a line that says what for', (ws) => {
          if (!focusOf(ws)) return noFocus(ws)
          const linked = externals(ws).filter((o) => linesToFocus(ws, o.id).length > 0)
          if (linked.length === 0) return externals(ws).length === 0 ? 'There is no external system yet' : `No external system has a line to ${focusOf(ws)!.name} yet`
          return linked.some((o) => linesToFocus(ws, o.id).some(saysSomething)) ? undefined : 'The line to the external system does not say what it is for'
        }),
        stateCheck('outside-described', 'Describe each external system', (ws) => {
          if (externals(ws).length === 0) return 'There is no external system yet'
          const bare = externals(ws).find((o) => !described(o))
          return bare ? `${bare.name} has no description yet` : undefined
        }),
      ],
      solve: solution((plan) => {
        const focus = ensureFocus(plan)
        if (focus === undefined) return
        if (!externals(plan.state).some((o) => linesToFocus(plan.state, o.id).length > 0)) {
          const outside = externals(plan.state)[0]?.id ?? exampleBox(plan, ROOT_VIEW_ID, 'softwareSystem', EXAMPLE.outside.name, { description: EXAMPLE.outside.description, external: true }, EXAMPLE.outside.at)
          exampleLine(plan, ROOT_VIEW_ID, focus, outside, EXAMPLE.outside.label)
        }
        for (const system of externals(plan.state)) {
          if (!described(system)) plan.do({ type: 'objectEdited', object: system.id, name: system.name, details: { description: 'A system of another team or company.' } })
          const lines = linesToFocus(plan.state, system.id)
          if (lines.length > 0 && !lines.some(saysSomething)) plan.do({ type: 'connectionLabelled', connection: lines[0]!.id, label: EXAMPLE.outside.label })
        }
      }),
    },
    {
      kind: 'do',
      id: 'own-containers',
      title: 'Its containers',
      text: text('own-containers'),
      hints: [
        "Double-click your system's card to open it; containers go inside.",
        'A database server is not a container; the schema your system keeps on it is.',
      ],
      checks: [
        stateCheck('containers', 'Add at least two containers inside your system', (ws) => {
          const focus = focusOf(ws)
          if (!focus) return noFocus(ws)
          const count = ws.model.objects.filter((o) => o.kind === 'container' && o.parent === focus.id).length
          return count >= 2 ? undefined : count === 0 ? `${focus.name} has no containers yet` : `${focus.name} has one container: a system of one container is rare, look again`
        }),
        stateCheck('containers-worded', 'Give each container a technology and a description', (ws) => {
          const focus = focusOf(ws)
          if (!focus) return noFocus(ws)
          const parts = ws.model.objects.filter((o) => o.kind === 'container' && o.parent === focus.id)
          if (parts.length === 0) return `${focus.name} has no containers yet`
          const bare = parts.find((o) => (o.technology ?? '').trim() === '' || !described(o))
          return bare ? `${bare.name} needs ${(bare.technology ?? '').trim() === '' ? 'a technology' : 'a description'}` : undefined
        }),
        stateCheck('containers-lines', 'Let each line from a person or a neighbour go on to a container', (ws) => {
          const focus = focusOf(ws)
          if (!focus) return noFocus(ws)
          const parts = new Set(containersOf(ws, focus).map((o) => o.id))
          if (parts.size === 0) return `${focus.name} has no containers yet`
          const stops = stoppingAtTheFrame(ws, focus)[0]
          if (stops) return `The line between ${stops.name} and ${focus.name} stops at the frame, drawn red there: draw it on to the container it really reaches`
          const around = [...people(ws), ...externals(ws)]
          return around.some((o) => reachesOne(ws, o.id, parts)) ? undefined : 'No line from a person or an outside system reaches a container yet'
        }),
      ],
      solve: solution((plan) => {
        const focus = ensureFocus(plan)
        if (focus === undefined) return
        const view = inside(focus)
        const parts = () => plan.state.model.objects.filter((o) => o.kind === 'container' && o.parent === focus)
        if (parts().length < 2) {
          for (const box of EXAMPLE.containers) exampleBox(plan, view, 'container', box.name, { description: box.description, technology: box.technology }, box.at)
        }
        for (const part of parts()) {
          const lacking = {
            ...((part.technology ?? '').trim() === '' && { technology: 'Say its technology' }),
            ...(!described(part) && { description: 'Say what it does' }),
          }
          if (Object.keys(lacking).length > 0) plan.do({ type: 'objectEdited', object: part.id, name: part.name, details: lacking })
        }
        const [web, api, store] = EXAMPLE.containers.map((box) => parts().find((o) => o.name === box.name)?.id)
        exampleLine(plan, view, web, api, 'Asks for loans and renewals at', 'HTTPS/JSON')
        exampleLine(plan, view, api, store, 'Reads and writes loans in', 'SQL')
        // The example's lines of the context go on to the container each reaches.
        const idOf = (name: string) => plan.state.model.objects.find((o) => o.name === name)?.id
        for (const line of EXAMPLE.reaches) exampleLine(plan, view, idOf(line.from), idOf(line.to), line.label, line.technology)
        // A learner's own: each line of the context that still stops at the frame goes on to the first container, the way it runs.
        const focusBox = plan.state.model.objects.find((o) => o.id === focus)!
        const ids = new Set(parts().map((o) => o.id))
        for (const box of stoppingAtTheFrame(plan.state, focusBox)) {
          const line = toTheFrame(plan.state, box.id, focusBox)!
          const label = saysSomething(line) ? line.label! : 'Does their work with'
          // A line to a container that says nothing yet gets the words; else a new one goes to the first container.
          const silent = plan.state.model.connections.find((c) => (c.from === box.id && ids.has(c.to)) || (c.to === box.id && ids.has(c.from)))
          const first = parts()[0]
          if (silent) plan.do({ type: 'connectionLabelled', connection: silent.id, label })
          else if (first && line.from === box.id) exampleLine(plan, view, box.id, first.id, label, 'HTTPS')
          else if (first) exampleLine(plan, view, first.id, box.id, label, 'HTTPS')
        }
        // And one line at least, when no person or outside system has a line to the system yet.
        const around = [...people(plan.state), ...externals(plan.state)]
        const someone = around.find((o) => o.kind === 'person') ?? around[0]
        if (!around.some((o) => reachesOne(plan.state, o.id, ids)) && someone && parts()[0]) exampleLine(plan, view, someone.id, parts()[0]!.id, 'Does their work with', 'HTTPS')
        clearOfFrames(plan)
      }),
      nav: (ws) => {
        const focus = focusOf(ws)
        return focus ? { view: inside(focus.id) } : {}
      },
    },
    { kind: 'read', id: 'own-end', title: 'Where to go from here', text: text('own-end'), showMe: ['workspace'] },
  ],
  remember: [
    '- Context first, containers next; deeper only where it pays for itself.',
    '- The hints are a checklist that never tires; keep them open as you draw.',
    '- What the diagram says is yours to judge: answer the next question about your system with it open, and add what it lacked.',
  ].join('\n'),
} satisfies Module
