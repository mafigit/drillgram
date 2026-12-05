import { C4_RULES, ROOT_VIEW_ID, described, ensureConnection, ensureObject, hasObject, labelled, noHint, solution } from '@drillgram/model'
import type { Tutorial, WorkspaceEvent } from '@drillgram/model'
import checkpoints from './checkpoints.json'

// The fixture course (Tutorial 1/11): three steps in two modules, made to try the tutorial
// engine on, in the course-integrity test and in J118. A step to do, a quiz and a step to fix,
// about Bike Share, a made-up city bike-sharing company.

const rider: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' }

/** Ride Platform as the first step asks for it. */
const platform = { view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform', details: { description: 'Lets riders find, unlock and pay for a bike.' } } as const

export const fixtureTutorial: Tutorial = {
  id: 'fixture',
  name: 'Try the tutorials',
  about: 'Three short steps about Bike Share, to see how a tutorial works.',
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
          text: 'Bike Share runs one piece of software for its riders. Add a **software system** called *Ride Platform* to the Overview, and say in a sentence what it does.',
          showMe: ['add-shape'],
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
      ],
    },
  ],
}
