import { C4_RULES, ROOT_VIEW_ID, described, ensureConnection, ensureObject, hasObject, labelled, noHint, solution } from '@drillgram/model'
import type { Tutorial, WorkspaceEvent } from '@drillgram/model'
import checkpoints from './checkpoints.json'

// The fixture course (Tutorial 1/11): a few steps in two modules, made to try the tutorial
// engine on, in the course-integrity test and in the journeys of the lesson panel (J118, J119).
// A step to do, a quiz, a step to fix and a quiz of each other kind, about Bike Share, a made-up
// city bike-sharing company.

const rider: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' }

/** Ride Platform as the first step asks for it. */
const platform = { view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform', details: { description: 'Lets riders find, unlock and pay for a bike.' } } as const

export const fixtureTutorial: Tutorial = {
  id: 'fixture',
  name: 'Try the tutorials',
  about: 'A few short steps about Bike Share, to see how a tutorial works.',
  start: [rider],
  checkpoints,
  modules: [
    {
      id: 'first-box',
      title: 'A first box',
      steps: [
        {
          kind: 'do',
          id: 'add-platform',
          title: 'Add the platform',
          text: 'Bike Share runs one piece of software for its riders. Add a **software system** called *Ride Platform* to the Overview with [Add shape](#show:add-shape), and say in a sentence what it does.',
          touch: 'Bike Share runs one piece of software for its riders. Tap [Add shape](#show:add-shape) and add a **software system** called *Ride Platform*, then say in a sentence what it does.',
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
          text: 'Ride Platform is one box on the Overview, for now.',
          quiz: {
            type: 'choose',
            question: 'Why is Ride Platform a software system?',
            options: [
              { id: 'owned', text: 'It delivers something to its users, and one team owns it', right: true, why: 'Right: a software system is what gives its users something, built and run by one team.' },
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
          text: 'Somebody drew a line from the Rider to Ride Platform that only says "uses". Say what the Rider does with it, and describe the Rider.',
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
          text: 'One box on the Overview stands for people.',
          quiz: {
            type: 'pick',
            question: 'Pick the person on the canvas.',
            right: (ws) => ws.model.objects.filter((object) => object.kind === 'person').map((object) => object.id),
            why: (ws, id) => {
              const object = ws.model.objects.find((one) => one.id === id)
              return object?.kind === 'person' ? `Right: ${object.name} is a person, somebody who uses the platform.` : `${object?.name ?? 'This box'} is no person: it is software that people use.`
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
  ],
}
