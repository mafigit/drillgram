import { CARD, findObject, findObjects, openView, solution as plain, stateCheck } from '@drillgram/model'
import type { Connection, LineColour, Module, ObjectMatch, Plan, Solution, TutorialKeyEntry, Workspace } from '@drillgram/model'
import { tutorialKey } from '../../../export/viewKey'
import { OWNER, boxId, clearOfFrames, ensureBox, ensureLine, inside, lineId } from '../bikeShare'
import markdown from './m13.md?raw'
import { stepTexts } from '../lesson'

// Module 13 of the C4 course, notation in depth (Tutorial 9/11): a colour with one meaning in the
// key, a look at the view in greyscale and as colour-blind readers see it (a setting of the
// browser: a check of where the learner is, no change), even sizes, a code name explained, major
// versions only, one arrow per relationship, and a meaning for every entry of the key. It changes
// words and marks, not the model's boxes, save the code name of its own fault; its text is in m13.md.

const t = stepTexts(markdown)

const step = (build: (plan: Plan) => void): Solution =>
  plain((plan) => {
    build(plan)
    clearOfFrames(plan)
  })

const PLATFORM: ObjectMatch = { kind: 'softwareSystem', name: ['Ride Platform', 'Rides'], parent: 'top' }
const platformView = (ws: Workspace) => inside(boxId(ws, 'ridePlatform') ?? findObject(ws, PLATFORM)?.id ?? '')
const opened = (ws: Workspace, viewId: string) => openView(ws, viewId).views.find((v) => v.id === viewId)
const connection = (ws: Workspace, id: string | undefined): Connection | undefined => ws.model.connections.find((c) => c.id === id)
const objectOf = (ws: Workspace, id: string | undefined) => ws.model.objects.find((o) => o.id === id)

// One colour, one meaning.

/** The colour of the lines over the mobile network, and what the key says of it. */
export const MOBILE: { colour: LineColour; meaning: string } = { colour: 'orange', meaning: 'Over the mobile network' }
const mobileLines = (ws: Workspace) => [connection(ws, lineId(ws, 'gatewayCommands')), connection(ws, lineId(ws, 'lockReports'))]

const coloured = step((plan) => {
  ensureLine(plan, 'gatewayCommands')
  ensureLine(plan, 'lockReports')
  for (const line of mobileLines(plan.state)) if (line && line.colour === undefined) plan.do({ type: 'connectionColoured', connection: line.id, colour: MOBILE.colour })
  const colour = mobileLines(plan.state)[0]?.colour
  if (colour !== undefined && !plan.state.key?.meanings?.[`line-colour:${colour}`]) plan.do({ type: 'keyMeaningSet', entry: `line-colour:${colour}`, label: `Relationship, ${colour}`, meaning: MOBILE.meaning })
})

// The preview of colour vision: a setting of the browser.

const previewed = plain(() => {})

// Even sizes.

const resized = (ws: Workspace) => {
  const view = opened(ws, platformView(ws))
  return Object.entries(view?.sizes ?? {}).filter(([id, size]) => Object.hasOwn(view?.positions ?? {}, id) && (size.width !== CARD.width || size.height !== CARD.height))
}

/** Module 13's fault of sizes: the Ride API's card made larger than the others. */
export const bigCardSeed = step((plan) => {
  const api = ensureBox(plan, 'rideApi')
  const view = opened(plan.state, platformView(plan.state))
  if (api === undefined || !view) return
  const size = view.sizes?.[api]
  if (size?.width !== 300 || size.height !== 170) plan.do({ type: 'cardResized', view: view.id, object: api, size: { width: 300, height: 170 } })
})

const evened = step((plan) => {
  const view = platformView(plan.state)
  for (const [id] of resized(plan.state)) plan.do({ type: 'cardResized', view, object: id, size: { ...CARD } })
})

// The code name.

export const SPOKE = { name: 'Spoke', technology: 'Go', description: 'Works out each night which bikes to move between stations, so every station has bikes and free docks in the morning.' } as const

/** Whether a name looks like a code name: one word, capitalised, that says nothing of what the box does by itself. */
export const looksLikeCodeName = (name: string) => /^[A-Z][a-z]+$/.test(name.trim())

/** Module 13's fault of a code name: Spoke, a new container of Fleet Management that says nothing of itself. */
export const codeNameSeed = step((plan) => {
  const fleet = ensureBox(plan, 'fleetManagement')
  if (fleet === undefined || findObjects(plan.state, { kind: 'container', name: SPOKE.name }).length > 0) return
  plan.do({ type: 'objectAdded', view: inside(fleet), kind: 'container', name: SPOKE.name, details: { technology: SPOKE.technology }, at: { x: 380, y: 340 } })
})

const explained = step((plan) => {
  for (const box of plan.state.model.objects.filter((o) => ['container', 'component', 'softwareSystem'].includes(o.kind) && looksLikeCodeName(o.name) && (o.description ?? '').trim() === '')) {
    plan.do({ type: 'objectEdited', object: box.id, name: box.name, details: { description: box.name === SPOKE.name ? SPOKE.description : `${box.name}: what it does, in a sentence.` } })
  }
  // Fleet Management's containers have an owner since module 12: Spoke too.
  const spoke = findObjects(plan.state, { kind: 'container', name: SPOKE.name })[0]
  const group = plan.state.tags?.find((g) => g.name === OWNER)
  if (spoke && group && !group.tags.some((tag) => spoke.tags?.includes(tag.id))) plan.do({ type: 'objectTagged', object: spoke.id, group: OWNER, tag: 'Fleet team' })
})

// Major versions.

/** A technology that gives more than a major version: 3.5.13, 2.1. */
const MINOR = /\d+\.\d+/
export const EXACT_VERSIONS: readonly { key: 'opsConsole' | 'riderApp'; technology: string }[] = [
  { key: 'opsConsole', technology: 'Vue 3.5.13' },
  { key: 'riderApp', technology: 'Kotlin Multiplatform 2.1.20' },
]
const platformContainers = (ws: Workspace) => ws.model.objects.filter((o) => o.kind === 'container' && o.parent === (boxId(ws, 'ridePlatform') ?? findObject(ws, PLATFORM)?.id))

/** Module 13's fault of versions: two containers with their exact versions. */
export const versionsSeed = step((plan) => {
  for (const { key, technology } of EXACT_VERSIONS) {
    const id = ensureBox(plan, key)
    const box = objectOf(plan.state, id)
    if (box && box.technology !== technology) plan.do({ type: 'objectEdited', object: box.id, name: box.name, details: { technology } })
  }
})

/** A technology with its major version alone: Vue 3.5.13 is Vue 3. */
const majorOf = (technology: string) => technology.replace(/(\d+)(?:\.\d+)+/g, '$1')

/** The containers of the fault whose version is gone altogether ("Vue"), each with what it should say ("Vue 3"). */
const versionless = (ws: Workspace) =>
  EXACT_VERSIONS.map(({ key, technology }) => ({ box: objectOf(ws, boxId(ws, key)), major: majorOf(technology) })).filter(({ box }) => box !== undefined && !/\d/.test(box.technology ?? ''))

const majors = step((plan) => {
  for (const box of platformContainers(plan.state).filter((o) => MINOR.test(o.technology ?? ''))) {
    plan.do({ type: 'objectEdited', object: box.id, name: box.name, details: { technology: majorOf(box.technology!) } })
  }
  for (const { box, major } of versionless(plan.state)) plan.do({ type: 'objectEdited', object: box!.id, name: box!.name, details: { technology: major } })
})

// One arrow per relationship.

/** A label that only says the answer comes back. */
const REPLY = /answer|repl|respon|return/i
export const REPLY_LINE = { label: 'Answers the requests of', technology: 'HTTPS/JSON' } as const

/** The lines that only run back what an opposite line of the same technology implies. */
function replies(ws: Workspace): Connection[] {
  return ws.model.connections.filter(
    (line) => REPLY.test(line.label ?? '') && ws.model.connections.some((other) => other.from === line.to && other.to === line.from && (other.technology ?? '') === (line.technology ?? '')),
  )
}

/** Module 13's fault of arrows: a second line from the Ride API back to the Ops Console. */
export const replySeed = step((plan) => {
  const api = ensureBox(plan, 'rideApi')
  const consoleId = ensureBox(plan, 'opsConsole')
  const platform = boxId(plan.state, 'ridePlatform')
  if (api === undefined || consoleId === undefined || platform === undefined) return
  ensureLine(plan, 'consoleCallsApi')
  if (!plan.state.model.connections.some((c) => c.from === api && c.to === consoleId)) plan.do({ type: 'connected', view: inside(platform), from: api, to: consoleId, ...REPLY_LINE })
})

const oneArrow = step((plan) => {
  const gone = replies(plan.state).map((line) => line.id)
  if (gone.length > 0) plan.do({ type: 'connectionsRemoved', connections: gone })
})

// The key.

/** What the key of Ride Platform's view says each of its entries means, by the entry. */
const MEANINGS: Readonly<Record<string, string>> = {
  'kind:person': 'Somebody who uses the software on the view: a rider or a member of staff',
  'kind:softwareSystem': 'Software that one team builds and runs, or that another company runs for us',
  'kind:container': 'A part of a software system that runs on its own or keeps data',
  external: 'Run by another company or organisation, and only used here',
  relationship: 'One box does something with the other, read along the arrow',
  'line-colour:orange': MOBILE.meaning,
  'shape:container:device': 'A piece of hardware with our firmware in it',
  'shape:container:cylinder': 'Keeps data: a database schema',
  'shape:container:queue': 'A topic or a queue that carries messages',
  'shape:container:bucket': 'Files in object storage',
  decisions: 'Decisions recorded about the box',
  group: 'Cards that belong together',
}

/**
 * Entries the editor's key adds for marks of its own to those the workspace says (`viewKey`): a
 * line drawn one level up, a line to the frame. Their words are the editor's and explain them; the
 * step asks no meaning of them.
 */
const EDITOR_ENTRIES: readonly TutorialKeyEntry[] = [
  { id: 'lifted', words: 'Relationship of their parts, one level down' },
  { id: 'to-frame', words: 'Relationship of the box, not yet of a part' },
]

const meaningOf = (entry: TutorialKeyEntry) => MEANINGS[entry.id] ?? `${entry.words}, as Bike Share uses it`

/** Every entry of a key that has no meaning yet, but the editor's own. */
const EDITORS = new Set(EDITOR_ENTRIES.map((entry) => entry.id))
const unmeant = (ws: Workspace, key: readonly TutorialKeyEntry[]) => key.filter((entry) => !EDITORS.has(entry.id) && !(ws.key?.meanings?.[entry.id] ?? '').trim())

export default {
  id: 'notation-in-depth',
  title: 'Notation in depth',
  steps: [
    { kind: 'read', id: 'notation-question', title: 'Every mark says something', text: t('notation-question') },
    {
      kind: 'do',
      id: 'notation-colour',
      title: 'One colour, one meaning',
      text: t('notation-colour'),
      showMe: ['key'],
      hints: ["A line's colour is in its form: double-click its label.", "The key's entry for the colour takes a meaning: click it and write."],
      checks: [
        stateCheck('notation-orange', 'Colour the two lines over the mobile network alike, and no other line', (ws) => {
          const [commands, reports] = mobileLines(ws)
          if (!commands || !reports) return 'There are no lines between the Lock Gateway and the Smart Lock'
          if (commands.colour === undefined || commands.colour !== reports.colour) return 'Give both lines between the Lock Gateway and the Smart Lock one colour'
          const view = opened(ws, platformView(ws))
          const other = ws.model.connections.find((c) => c.colour === commands.colour && c.id !== commands.id && c.id !== reports.id && view?.connections.includes(c.id))
          return other ? `"${other.label}" is ${commands.colour} too: one colour, one meaning` : undefined
        }),
        stateCheck('notation-orange-key', 'Say in the key what the colour means', (ws) => {
          const colour = mobileLines(ws)[0]?.colour
          if (colour === undefined) return 'The lines over the mobile network have no colour yet'
          return ws.key?.meanings?.[`line-colour:${colour}`] ? undefined : `The key does not say yet what ${colour} means`
        }),
      ],
      solve: coloured,
      nav: (ws) => ({ view: platformView(ws) }),
    },
    {
      kind: 'do',
      id: 'notation-preview',
      title: 'Without colour',
      text: t('notation-preview'),
      showMe: ['theme'],
      touch: 'About one man in twelve does not see red and green apart, and many diagrams end up printed in grey. Check that orange still reads.\n\nTap [the menu "More"](#show:theme), then *Display*, and choose *Greyscale* under Colour vision; one of the colour-blind previews after it. The orange lines may fade into the rest: that is fine here, because their technology says *mobile network* too. Colour helps; the words carry it. WCAG 1.4.1 asks the same of the web.\n\nChoose *Full colour* again when you have looked.',
      checks: [
        stateCheck('notation-previewed', 'Look at the view in greyscale or as a colour-blind reader sees it', (_ws, nav) =>
          nav.preview !== undefined && nav.preview !== 'none' ? undefined : 'The canvas is still in full colour: choose a preview under Colour vision'),
      ],
      solve: previewed,
      nav: () => ({ preview: 'greyscale' }),
    },
    {
      kind: 'fix',
      id: 'notation-sizes',
      title: 'Even sizes',
      text: t('notation-sizes'),
      hints: ["Select the Ride API and drag the corner of its card until it lines up with the others' size."],
      seed: bigCardSeed,
      checks: [
        stateCheck('notation-even', 'Give every card on the view the same size', (ws) => {
          const [first] = resized(ws)
          return first ? `${objectOf(ws, first[0])?.name ?? 'A card'} is larger than the others, and the key does not say why` : undefined
        }),
      ],
      solve: evened,
      nav: (ws) => ({ view: platformView(ws) }),
    },
    {
      kind: 'fix',
      id: 'notation-codename',
      title: 'Explain the code name',
      text: t('notation-codename'),
      hints: ["Fleet Management is open already: Edit on Spoke's card opens its form, which has a field for its description."],
      seed: codeNameSeed,
      checks: [
        stateCheck('notation-code-name', 'Say what every box with a code name does', (ws) => {
          const bare = ws.model.objects.find((o) => ['container', 'component', 'softwareSystem'].includes(o.kind) && looksLikeCodeName(o.name) && (o.description ?? '').trim() === '')
          return bare ? `"${bare.name}" tells a stranger nothing: give it a description` : undefined
        }),
      ],
      solve: explained,
      nav: (ws) => ({ view: inside(boxId(ws, 'fleetManagement') ?? '') }),
    },
    {
      kind: 'fix',
      id: 'notation-versions',
      title: 'Major versions only',
      text: t('notation-versions'),
      hints: ['Edit the technology in the form of the Ops Console and of the Rider App.'],
      seed: versionsSeed,
      checks: [
        stateCheck('notation-majors', 'Give major versions: no more, and no less', (ws) => {
          const exact = platformContainers(ws).find((o) => MINOR.test(o.technology ?? ''))
          if (exact) return `${exact.name} says ${exact.technology}: keep the major version alone`
          const [gone] = versionless(ws)
          return gone ? `${gone.box!.name} says ${gone.box!.technology ?? 'nothing'}: keep its major version, ${gone.major}` : undefined
        }),
      ],
      solve: majors,
      nav: (ws) => ({ view: platformView(ws) }),
    },
    {
      kind: 'fix',
      id: 'notation-arrows',
      title: 'One arrow is enough',
      text: t('notation-arrows'),
      hints: ['Select the line from the Ride API to the Ops Console and press Delete.'],
      seed: replySeed,
      checks: [
        stateCheck('notation-one-arrow', 'Draw one arrow for a request and its answer', (ws) => {
          const [reply] = replies(ws)
          return reply ? `"${reply.label}" only says that an answer comes back: the line the other way implies it` : undefined
        }),
      ],
      solve: oneArrow,
    },
    {
      kind: 'quiz',
      id: 'notation-quiz',
      title: 'Rules that sound right',
      text: t('notation-quiz'),
      quiz: {
        type: 'choose',
        question: 'Which of these hold?',
        options: [
          { id: 'size-free', text: 'The size of a card is a matter of layout and means nothing', right: false, why: 'In Drillgram a large box is an opened one, with its parts inside; a stretched card sends readers looking for parts it does not have.' },
          { id: 'colour-alone', text: 'With a good key, colour alone may carry a meaning', right: false, why: 'Readers who do not tell the colours apart, and every grey print, lose it; let the words or a line style say it too.' },
          { id: 'orange-known', text: 'Everyone at Bike Share knows what orange means here, so the key may leave it out', right: false, why: "The Ops Console paints its warnings orange: a reader who knows the console takes the orange lines for trouble. The key says what this view means by it." },
          { id: 'two-lines', text: 'Two arrows between the same pair of boxes are always one too many', right: false, why: "The lock's reports reach the Lock Gateway unasked: a conversation of their own, which earns a line of its own." },
          { id: 'dashed', text: 'A dashed line may mean something, when the key says what and the words on the line say it too', right: true, why: 'A style with its meaning written down helps the eye, and the words still carry it when the dashes are lost.' },
          { id: 'workspace-key', text: 'A meaning in the key holds on every view of the workspace', right: true, why: 'Drillgram keeps one key for the workspace: orange means the mobile network wherever an orange line appears.' },
        ],
      },
    },
    {
      kind: 'do',
      id: 'notation-key',
      title: 'A meaning for every entry',
      text: t('notation-key'),
      showMe: ['key'],
      hints: ['Click an entry of the key to write its meaning; the key lists only what is on the open view.', 'An entry with a meaning already needs nothing more: only the empty ones are open.'],
      checks: [
        stateCheck('notation-key-meant', "Give every entry of the key of Ride Platform's view a meaning", (ws, nav, key) => {
          if (nav.view !== platformView(ws)) return "Open Ride Platform's view: its key is the one to explain"
          const open = unmeant(ws, key)
          return open.length > 0 ? `The key does not say yet what "${open[0]!.words}" means${open.length > 1 ? `, nor ${open.length - 1} more` : ''}` : undefined
        }),
      ],
      solve: plain((plan) => {
        // What the key of the open view lists, as the workspace says it.
        const view = opened(plan.state, platformView(plan.state))
        if (!view) return
        const shown = tutorialKey(plan.state, { view: view.id })
        for (const entry of unmeant(plan.state, shown)) {
          if (!(plan.state.key?.meanings?.[entry.id] ?? '').trim()) plan.do({ type: 'keyMeaningSet', entry: entry.id, label: entry.words, meaning: meaningOf(entry) })
        }
      }),
      nav: (ws) => ({ view: platformView(ws) }),
    },
    { kind: 'read', id: 'notation-skip', title: 'When to skip it', text: t('notation-skip') },
  ],
  remember: [
    'Every colour, shape, size and line style says something: give each one meaning, and write it in the key.',
    'Colour points at things but never carries a meaning alone; check the view in greyscale.',
    'Keep cards even, explain code names, keep major versions, and draw the way back only when it happens unasked.',
    "In Drillgram the key lists what is on the view and takes a meaning for each entry; the menu \"More\" previews colour vision, under Display.",
  ].join('\n'),
} satisfies Module
