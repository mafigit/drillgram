import { describe, expect, it } from 'vitest'
import { emptyWorkspace } from '@drillgram/model'
import type { Quiz } from '@drillgram/model'
import { fixtureTutorial } from '../../tutorials/fixture/course'
import { quizForAgent, quizStatus } from '../agentTutorials'

// tutorial_status (Tutorial 3/11) shows an agent a quiz as the learner sees it, never its answer:
// a paired agent can coach, not cheat.
const quizzes = fixtureTutorial.modules.flatMap((module) => module.steps.flatMap((step) => (step.kind === 'quiz' ? [step.quiz] : [])))
const of = <T extends Quiz['type']>(type: T) => quizzes.find((quiz) => quiz.type === type) as Extract<Quiz, { type: T }>

/** Every explanation an option, card or item of a quiz has. */
const explanations = (quiz: Quiz): string[] =>
  quiz.type === 'choose' ? quiz.options.map((o) => o.why) : quiz.type === 'sort' ? quiz.cards.map((c) => c.why) : quiz.type === 'order' ? quiz.items.map((i) => i.why) : []

describe('a quiz as an agent reads it', () => {
  it('has every kind of quiz of the fixture course to try', () => {
    expect(quizzes.map((quiz) => quiz.type).sort()).toEqual(['choose', 'order', 'pick', 'sort'])
  })

  it.each(['choose', 'sort', 'order', 'pick'] as const)('gives the question of a %s quiz and none of its answers or explanations', (type) => {
    const quiz = of(type)
    const said = JSON.stringify(quizForAgent(quiz))
    expect(said).toContain(quiz.question)
    for (const why of explanations(quiz)) expect(said).not.toContain(why)
    expect(said).not.toMatch(/"(right|why|group)"/)
  })

  it('names the options of a choice, the groups and cards of a sort', () => {
    expect(quizForAgent(of('choose'))).toEqual({
      type: 'choose',
      question: of('choose').question,
      options: of('choose').options.map(({ id, text }) => ({ id, text })),
    })
    expect(quizForAgent(of('sort'))).toEqual({
      type: 'sort',
      question: of('sort').question,
      groups: of('sort').groups.map(({ id, name }) => ({ id, name })),
      cards: of('sort').cards.map(({ id, text }) => ({ id, text })),
    })
  })

  it('lists the items of an order quiz out of order, as the lesson shows them', () => {
    const quiz = of('order')
    const shown = (quizForAgent(quiz) as { items: { id: string }[] }).items.map((item) => item.id)
    expect([...shown].sort()).toEqual(quiz.items.map((item) => item.id).sort())
    expect(shown).not.toEqual(quiz.items.map((item) => item.id))
  })

  it('does not say which boxes a pick quiz wants', () => {
    const quiz = of('pick')
    expect(quizForAgent(quiz)).toEqual({ type: 'pick', question: quiz.question })
  })
})

describe('a quiz the learner answered, as an agent coaching them reads it (#57)', () => {
  const ws = emptyWorkspace()

  it('says whether a choice takes one answer or several, never which', () => {
    expect(quizStatus(of('choose'), undefined, ws)).toMatchObject({ answers: 'one', answered: false })
    const several = { ...of('choose'), options: of('choose').options.map((option) => ({ ...option, right: true })) }
    expect(quizStatus(several, undefined, ws)).toMatchObject({ answers: 'several' })
  })

  it('names the cards of a sort that are in the wrong group, without the group they belong in', () => {
    const quiz = of('sort')
    const [first, second] = quiz.cards
    // Both cards in the first card's group: the second is misplaced.
    const said = quizStatus(quiz, { type: 'sort', groups: { [first!.id]: first!.group, [second!.id]: first!.group } }, ws)
    expect(said).toMatchObject({ answered: true, right: false, misplaced: [second!.id] })
    expect(JSON.stringify(said)).not.toContain(second!.why)
    expect(JSON.stringify(said)).not.toMatch(/"group"/)
    expect(quizStatus(quiz, { type: 'sort', groups: { [first!.id]: first!.group, [second!.id]: second!.group } }, ws)).not.toHaveProperty('misplaced')
  })
})
