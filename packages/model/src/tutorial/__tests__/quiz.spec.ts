import { describe, it, expect } from 'vitest'
import { applyEvent } from '../../diagram/events'
import type { WorkspaceEvent } from '../../diagram/events'
import { ROOT_VIEW_ID, emptyWorkspace } from '../../diagram/workspace'
import { gradeQuiz, quizProblems } from '../quiz'
import type { Quiz } from '../types'

const apply = (events: WorkspaceEvent[]) => events.reduce(applyEvent, emptyWorkspace())

const choose: Quiz = {
  type: 'choose',
  question: 'What is Ride Platform?',
  options: [
    { id: 'system', text: 'A software system', right: true, why: 'It delivers value to riders and is owned by one team.' },
    { id: 'container', text: 'A container', right: false, why: 'A container is something that runs inside a system.' },
    { id: 'component', text: 'A component', right: false, why: 'A component lives inside a container.' },
  ],
}

const sort: Quiz = {
  type: 'sort',
  question: 'Sort these into people and software systems',
  groups: [
    { id: 'person', name: 'Person' },
    { id: 'system', name: 'Software system' },
  ],
  cards: [
    { id: 'rider', text: 'Rider', group: 'person', why: 'A rider is somebody who uses the platform.' },
    { id: 'payments', text: 'Payment Provider', group: 'system', why: 'It is software another company runs.' },
  ],
}

const order: Quiz = {
  type: 'order',
  question: 'From the widest view to the closest',
  items: [
    { id: 'context', text: 'System context', why: 'It shows the system among people and other systems.' },
    { id: 'containers', text: 'Containers', why: 'It opens the system.' },
    { id: 'components', text: 'Components', why: 'It opens one container.' },
  ],
}

const pick: Quiz = {
  type: 'pick',
  question: 'Pick the box that is outside what Bike Share owns',
  right: (ws) => ws.model.objects.filter((o) => o.external).map((o) => o.id),
  why: (ws, id) => (ws.model.objects.find((o) => o.id === id)?.external ? 'Another company runs it.' : 'Bike Share builds and runs this one.'),
}

const bikeShare = apply([
  { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' },
  { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Payment Provider', details: { external: true } },
])

describe('grading a quiz', () => {
  it('says for each chosen option whether it is right and why', () => {
    expect(gradeQuiz(choose, { type: 'choose', chosen: ['system'] }, bikeShare)).toEqual({
      right: true,
      said: [{ id: 'system', right: true, why: 'It delivers value to riders and is owned by one team.' }],
      missed: 0,
    })
    expect(gradeQuiz(choose, { type: 'choose', chosen: ['container'] }, bikeShare)).toEqual({
      right: false,
      said: [{ id: 'container', right: false, why: 'A container is something that runs inside a system.' }],
      missed: 1,
    })
    // Only all the right ones, and nothing else, are the answer.
    expect(gradeQuiz(choose, { type: 'choose', chosen: ['system', 'component'] }, bikeShare).right).toBe(false)
    expect(gradeQuiz(choose, { type: 'choose', chosen: [] }, bikeShare).right).toBe(false)
  })

  it('says for each card whether it is in its group', () => {
    const graded = gradeQuiz(sort, { type: 'sort', groups: { rider: 'system', payments: 'system' } }, bikeShare)
    expect(graded.right).toBe(false)
    expect(graded.said).toEqual([
      { id: 'rider', right: false, why: 'A rider is somebody who uses the platform.' },
      { id: 'payments', right: true, why: 'It is software another company runs.' },
    ])
    expect(gradeQuiz(sort, { type: 'sort', groups: { rider: 'person', payments: 'system' } }, bikeShare).right).toBe(true)
    // A card put nowhere is not right.
    expect(gradeQuiz(sort, { type: 'sort', groups: { rider: 'person' } }, bikeShare).right).toBe(false)
  })

  it('says for each item whether it stands at its place', () => {
    const graded = gradeQuiz(order, { type: 'order', order: ['containers', 'context', 'components'] }, bikeShare)
    expect(graded.right).toBe(false)
    expect(graded.said.map((one) => [one.id, one.right])).toEqual([['containers', false], ['context', false], ['components', true]])
    expect(gradeQuiz(order, { type: 'order', order: ['context', 'containers', 'components'] }, bikeShare).right).toBe(true)
  })

  it('works out a pick on the canvas from the model', () => {
    expect(gradeQuiz(pick, { type: 'pick', picked: ['PaymentProvider'] }, bikeShare)).toEqual({
      right: true,
      said: [{ id: 'PaymentProvider', right: true, why: 'Another company runs it.' }],
      missed: 0,
    })
    expect(gradeQuiz(pick, { type: 'pick', picked: ['RidePlatform'] }, bikeShare)).toEqual({
      right: false,
      said: [{ id: 'RidePlatform', right: false, why: 'Bike Share builds and runs this one.' }],
      missed: 1,
    })
  })

  it('takes an answer of another kind of quiz as wrong', () => {
    expect(gradeQuiz(choose, { type: 'order', order: [] }, bikeShare)).toEqual({ right: false, said: [] })
  })
})

describe('what is wrong with a quiz', () => {
  it('finds nothing in a good one', () => {
    for (const quiz of [choose, sort, order]) expect(quizProblems(quiz, bikeShare)).toEqual([])
    expect(quizProblems(pick, bikeShare)).toEqual([])
  })

  it('finds an option without an explanation, no right option, ids twice and a group that is not there', () => {
    expect(quizProblems({ ...choose, options: [...choose.options, { id: 'code', text: 'Code', right: false, why: ' ' }] }, bikeShare)).toEqual([
      'Option "code" has no explanation',
    ])
    expect(quizProblems({ ...choose, options: choose.options.map((o) => ({ ...o, right: false })) }, bikeShare)).toEqual(['No option is right'])
    expect(quizProblems({ ...order, items: [order.items[0]!, order.items[0]!] }, bikeShare)).toEqual(['Option "context" is there twice'])
    expect(quizProblems({ ...sort, cards: [{ ...sort.cards[0]!, group: 'team' }, sort.cards[1]!] }, bikeShare)).toEqual(['Card "rider" belongs to the group "team", which is not there'])
  })

  it('finds a pick whose answer is not on the diagram, or a box without an explanation', () => {
    expect(quizProblems(pick, emptyWorkspace())).toEqual(['No box is the right one to pick'])
    expect(quizProblems({ ...pick, right: () => ['Nobody'] }, bikeShare)).toEqual(['The right pick "Nobody" is no box'])
    expect(quizProblems({ ...pick, why: () => '' }, bikeShare)).toEqual(['Picking "Ride Platform" has no explanation', 'Picking "Payment Provider" has no explanation'])
  })
})

describe('what an answer still misses (#57)', () => {
  const several: Quiz = {
    type: 'choose',
    question: 'Which are software systems?',
    options: [
      { id: 'platform', text: 'Ride Platform', right: true, why: 'Bike Share builds and runs it.' },
      { id: 'payments', text: 'Payment Provider', right: true, why: 'Another company builds and runs it.' },
      { id: 'rider', text: 'Rider', right: false, why: 'A person.' },
    ],
  }

  it('counts the right options not chosen, without naming them', () => {
    expect(gradeQuiz(several, { type: 'choose', chosen: ['platform'] }, bikeShare).missed).toBe(1)
    expect(gradeQuiz(several, { type: 'choose', chosen: ['platform', 'rider'] }, bikeShare).missed).toBe(1)
    expect(gradeQuiz(several, { type: 'choose', chosen: ['platform', 'payments'] }, bikeShare).missed).toBe(0)
  })

  it('counts the right boxes not picked yet', () => {
    const external = apply([
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Payment Provider', details: { external: true } },
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Map Service', details: { external: true } },
    ])
    expect(gradeQuiz(pick, { type: 'pick', picked: ['PaymentProvider'] }, external).missed).toBe(1)
    expect(gradeQuiz(pick, { type: 'pick', picked: ['PaymentProvider', 'MapService'] }, external).missed).toBe(0)
  })
})
