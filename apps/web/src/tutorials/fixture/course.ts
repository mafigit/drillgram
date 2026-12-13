import { C4_RULES, ROOT_VIEW_ID, described, ensureConnection, ensureObject, hasObject, labelled, noHint, sameName, solution, stateCheck } from '@drillgram/model'
import type { Tutorial, Workspace, WorkspaceEvent } from '@drillgram/model'
import checkpoints from './checkpoints.json'

// The fixture course (Tutorial 1/11), offered as "How courses work": a few steps in three modules,
// each of a kind a course has, that say how a course is taken while they are done. The engine is
// tried on it too, in the course-integrity test and in the journeys of the lesson panel (J118, J119, J159).
// A step to do, a quiz, a step to fix and a quiz of each other kind, about Bike Share, a made-up
// city bike-sharing company.

const rider: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' }

/** A software system of the learner's own: any but Ride Platform. */
const ownSystem = (ws: Workspace) => ws.model.objects.find((o) => o.kind === 'softwareSystem' && !sameName(o.name, 'Ride Platform'))

/** Ride Platform as the first step asks for it. */
const platform = { view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform', details: { description: 'Lets riders find, unlock and pay for a bike.' } } as const

export const fixtureTutorial: Tutorial = {
  id: 'fixture',
  name: 'How courses work',
  about: 'Seven short steps on Bike Share: a step to do, one to fix, the kinds of quiz, and the help a course gives.',
  // Drawn in C4 from the start, as the C4 course is: C4's hints speak only of views drawn in C4 (J128).
  start: [{ type: 'viewNotationSet', view: ROOT_VIEW_ID, notation: 'c4' }, rider],
  checkpoints,
  // The Rider has no description from the start: the step to fix teaches the hint that says so.
  hintsFrom: 'mend-line',
  modules: [
    {
      id: 'first-box',
      title: 'A first box',
      steps: [
        {
          kind: 'do',
          id: 'add-platform',
          title: 'Add the platform',
          text: 'Bike Share runs one piece of software for its riders. Add a **software system** called *Ride Platform* to the Overview with [Add shape](#show:add-shape), and say in a sentence what it does. The checks below tick as you draw.',
          touch: 'Bike Share runs one piece of software for its riders. Tap [Add shape](#show:add-shape) and add a **software system** called *Ride Platform*, then say in a sentence what it does. The checks below tick as you draw.',
          showMe: ['add-shape'],
          hints: ['Add shape is in the bar at the foot of the canvas: pick Software System there.', "The description goes in the box's form: open it on the card and write one sentence."],
          checks: [
            hasObject('platform', 'Add the software system Ride Platform', { kind: 'softwareSystem', name: 'Ride Platform', parent: 'top' }),
            described('platform-described', 'Say what Ride Platform does', { kind: 'softwareSystem', name: 'Ride Platform' }),
          ],
          solve: solution((plan) => void ensureObject(plan, platform)),
        },
        {
          kind: 'quiz',
          id: 'platform-kind',
          title: 'What kind of box?',
          text: 'Ride Platform is one box on the Overview, for now. A quiz says why an answer is right or not, so a wrong one is worth a try.',
          quiz: {
            type: 'choose',
            question: 'Why is Ride Platform a software system?',
            options: [
              { id: 'owned', text: 'It delivers something to its users, and one team owns it', right: true, why: 'A software system is what gives its users something, built and run by one team.' },
              { id: 'runs', text: 'It is a program that runs on its own', right: false, why: 'A program that runs on its own is a container, a part of a software system.' },
              { id: 'code', text: 'It is a class in the code', right: false, why: 'A class is code, the closest level: far inside a software system.' },
            ],
          },
        },
      ],
      remember: 'A software system is what one team builds and runs to give its users something. It is the biggest box on the Overview.',
    },
    {
      id: 'who-uses-it',
      title: 'Who uses it',
      steps: [
        {
          kind: 'fix',
          id: 'mend-line',
          title: 'Mend the line',
          text: 'A step to fix starts with its faults in place. Somebody drew a line from the Rider to Ride Platform that only says "uses". Say what the Rider does with it, and describe the Rider.',
          hints: ["Open the line's form: double-click its label.", 'Describe the Rider in the form of its card.'],
          seed: solution((plan) => {
            const from = ensureObject(plan, { view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' })
            const to = ensureObject(plan, platform)
            if (from && to) plan.do({ type: 'connected', view: ROOT_VIEW_ID, from, to, label: 'uses' })
          }),
          checks: [
            labelled('line-says', 'Say what the Rider does with Ride Platform', { from: { name: 'Rider' }, to: { name: 'Ride Platform' } }),
            noHint('rider-described', 'Describe the Rider', C4_RULES, 'c4.description', { name: 'Rider' }),
          ],
          solve: solution((plan) => {
            const from = ensureObject(plan, { view: ROOT_VIEW_ID, kind: 'person', name: 'Rider', details: { description: 'Somebody who rents a bike for a ride.' } })
            const to = ensureObject(plan, platform)
            ensureConnection(plan, { view: ROOT_VIEW_ID, from, to, label: 'Finds and rents bikes with' })
          }),
        },
        {
          kind: 'quiz',
          id: 'sort-boxes',
          title: 'Sort the boxes',
          text: 'Every box on the Overview is of one kind.',
          quiz: {
            type: 'sort',
            question: 'Put each box with its kind.',
            groups: [
              { id: 'person', name: 'Person' },
              { id: 'system', name: 'Software system' },
            ],
            cards: [
              { id: 'rider', text: 'Rider', group: 'person', why: 'The Rider is somebody who uses the platform: a person.' },
              { id: 'platform', text: 'Ride Platform', group: 'system', why: 'Ride Platform is what Bike Share builds and runs: a software system.' },
            ],
          },
        },
        {
          kind: 'quiz',
          id: 'pick-person',
          title: 'Find the person',
          text: 'One box on the Overview stands for people. Some questions are answered on the canvas itself.',
          quiz: {
            type: 'pick',
            question: 'Pick the person on the canvas.',
            right: (ws) => ws.model.objects.filter((object) => object.kind === 'person').map((object) => object.id),
            why: (ws, id) => {
              const object = ws.model.objects.find((one) => one.id === id)
              return object?.kind === 'person' ? `${object.name} is a person, somebody who uses the platform.` : `${object?.name ?? 'This box'} is no person: it is software that people use.`
            },
          },
        },
        {
          kind: 'quiz',
          id: 'order-ride',
          title: 'A ride in order',
          text: 'A ride has a beginning and an end.',
          quiz: {
            type: 'order',
            question: 'Put the steps of a ride in order.',
            items: [
              { id: 'find', text: 'Find a bike on the map', why: 'A ride begins with finding a bike.' },
              { id: 'unlock', text: 'Unlock it', why: 'A bike that was found is unlocked next.' },
              { id: 'pay', text: 'Pay for the ride', why: 'Paying comes last, when the bike is back.' },
            ],
          },
        },
      ],
      remember: 'A line says what one box does with the other. A word such as "uses" tells the reader nothing.',
    },
    {
      id: 'own-diagram',
      title: 'A diagram of your own',
      // Done in a new, empty workspace: the course's workspace keeps its diagram.
      fresh: { name: 'How courses work: your diagram', start: [] },
      steps: [
        {
          kind: 'do',
          id: 'own-system',
          title: 'A system you know',
          text: 'This is a new workspace, empty, for a diagram of your own: the course keeps its own diagram where it was. Add a **software system** you know well, and say what it does.',
          // Any system but Bike Share's: in the course's workspace the step is not done.
          checks: [
            stateCheck('own-system', 'Add a software system of your own', (ws) => (ownSystem(ws) ? undefined : 'There is no software system of your own yet')),
            stateCheck('own-described', 'Say what it does', (ws) => {
              const system = ownSystem(ws)
              if (!system) return 'There is no software system of your own yet'
              return (system.description ?? '').trim() === '' ? `${system.name} has no description yet` : undefined
            }),
          ],
          solve: solution((plan) => void ensureObject(plan, { view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Book Club', details: { description: 'Lends books between neighbours.' } })),
        },
      ],
    },
  ],
}
