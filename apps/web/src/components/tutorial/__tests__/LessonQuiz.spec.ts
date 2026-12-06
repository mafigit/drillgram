import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { emptyWorkspace, gradeQuiz } from '@drillgram/model'
import type { Quiz, QuizAnswer } from '@drillgram/model'
import LessonQuiz from '../LessonQuiz.vue'

// The quiz widgets of a lesson (Tutorial 2/11): choose, sort and order. Every answer says why,
// in words and with a sign, never in colour alone.

const choose: Quiz = {
  type: 'choose',
  question: 'Why is Ride Platform a software system?',
  options: [
    { id: 'owned', text: 'One team owns it', right: true, why: 'A software system is built and run by one team.' },
    { id: 'runs', text: 'It runs on its own', right: false, why: 'That is a container.' },
  ],
}
const sort: Quiz = {
  type: 'sort',
  question: 'Put each box with its kind.',
  groups: [
    { id: 'person', name: 'Person' },
    { id: 'system', name: 'Software system' },
  ],
  cards: [
    { id: 'rider', text: 'Rider', group: 'person', why: 'Somebody who rides.' },
    { id: 'platform', text: 'Ride Platform', group: 'system', why: 'What Bike Share runs.' },
  ],
}
const order: Quiz = {
  type: 'order',
  question: 'Put the steps of a ride in order.',
  items: [
    { id: 'find', text: 'Find a bike', why: 'First.' },
    { id: 'unlock', text: 'Unlock it', why: 'Second.' },
    { id: 'pay', text: 'Pay', why: 'Last.' },
  ],
}

/** The quiz, and what the learner answered when they pressed "Check answer", graded as the panel grades it. */
function quizOf(quiz: Quiz) {
  const wrapper = mount(LessonQuiz, { props: { quiz }, attachTo: document.body })
  const answered = async () => {
    const answers = wrapper.emitted('answer') as [QuizAnswer][] | undefined
    const answer = answers?.at(-1)?.[0]
    if (answer) await wrapper.setProps({ result: gradeQuiz(quiz, answer, emptyWorkspace()) })
    return answer
  }
  const button = (name: string) => wrapper.findAll('button').find((one) => (one.attributes('aria-label') ?? one.text()) === name)
  return { wrapper, answered, button }
}

describe('LessonQuiz', () => {
  it('asks to choose one with radio buttons, and says why the choice is right or not', async () => {
    const { wrapper, answered, button } = quizOf(choose)
    expect(wrapper.findAll('input[type=radio]')).toHaveLength(2)
    expect(button('Check answer')!.attributes('disabled')).toBeDefined()
    await wrapper.findAll('input[type=radio]')[1]!.setValue(true)
    await button('Check answer')!.trigger('click')
    expect(await answered()).toEqual({ type: 'choose', chosen: ['runs'] })
    const said = wrapper.get('[aria-label="Feedback"]').text()
    expect(said).toContain('Not right')
    expect(said).toContain('That is a container.')
  })

  it('takes several choices with check boxes where several are right', () => {
    const { wrapper } = quizOf({ ...choose, options: choose.options.map((option) => ({ ...option, right: true })) })
    expect(wrapper.findAll('input[type=checkbox]')).toHaveLength(2)
  })

  it('sorts a card into a group by a tap on it and a tap on the group', async () => {
    const { wrapper, answered, button } = quizOf(sort)
    await button('Rider')!.trigger('click')
    expect(button('Rider')!.attributes('aria-pressed')).toBe('true')
    await button('Put Rider in Person')!.trigger('click')
    expect(wrapper.get('[role=group][aria-label="Person"]').text()).toContain('Rider')
    expect(button('Check answer')!.attributes('disabled')).toBeDefined()
    await button('Ride Platform')!.trigger('click')
    await button('Put Ride Platform in Person')!.trigger('click')
    await button('Check answer')!.trigger('click')
    expect(await answered()).toEqual({ type: 'sort', groups: { rider: 'person', platform: 'person' } })
    const said = wrapper.get('[aria-label="Feedback"]').findAll('li').map((item) => item.text())
    expect(said).toHaveLength(2)
    expect(said.filter((line) => line.includes('Not right'))).toEqual([expect.stringContaining('What Bike Share runs.')])
  })

  it('shows the items out of order, and puts them in order with buttons that move one up or down', async () => {
    const { wrapper, answered, button } = quizOf(order)
    const shown = () => wrapper.findAll('li').map((item) => item.find('span').text())
    expect(shown()).not.toEqual(['Find a bike', 'Unlock it', 'Pay'])
    expect([...shown()].sort()).toEqual(['Find a bike', 'Pay', 'Unlock it'])
    for (const [at, text] of ['Find a bike', 'Unlock it', 'Pay'].entries()) {
      while (shown().indexOf(text) > at) await button(`Move ${text} up`)!.trigger('click')
    }
    expect(shown()).toEqual(['Find a bike', 'Unlock it', 'Pay'])
    await button('Check answer')!.trigger('click')
    expect(await answered()).toEqual({ type: 'order', order: ['find', 'unlock', 'pay'] })
    expect(wrapper.get('[aria-label="Feedback"]').text()).not.toContain('Not right')
  })

  it('says whether one answer or several are asked for (#57)', () => {
    expect(quizOf(choose).wrapper.text()).toContain('Choose one.')
    const several: Quiz = { ...choose, options: choose.options.map((option) => ({ ...option, right: true })) }
    expect(quizOf(several).wrapper.text()).toContain('Choose every answer that fits.')
  })

  it('says a wrong choice of several still misses a right one, without naming it (#57)', async () => {
    const three: Quiz = {
      type: 'choose',
      question: 'Which are software systems?',
      options: [
        { id: 'platform', text: 'Ride Platform', right: true, why: 'Bike Share runs it.' },
        { id: 'payments', text: 'Payment Provider', right: true, why: 'Another company runs it.' },
        { id: 'rider', text: 'Rider', right: false, why: 'A person.' },
      ],
    }
    const { wrapper, answered, button } = quizOf(three)
    await wrapper.findAll('input[type=checkbox]')[0]!.setValue(true)
    await button('Check answer')!.trigger('click')
    await answered()
    const feedback = wrapper.get('[aria-label="Feedback"]').text()
    expect(feedback).toContain('1 right answer is not chosen yet.')
    expect(feedback).not.toContain('Payment Provider')
  })

  it('answers a wrong pick of a single choice with its own words, not those of a choice of several (#62)', async () => {
    const { wrapper, answered, button } = quizOf(choose)
    // "It runs on its own": not right.
    await wrapper.findAll('input[type=radio]')[1]!.setValue(true)
    await button('Check answer')!.trigger('click')
    await answered()
    const feedback = wrapper.get('[aria-label="Feedback"]').text()
    expect(feedback).toContain('Not right')
    expect(feedback).not.toContain('not chosen yet')
    expect(feedback).toContain('Choose another answer.')
  })

  it('counts the boxes found on the canvas in a pick of several (#57)', async () => {
    const pick: Quiz = { type: 'pick', question: 'Pick the outside systems.', right: () => ['a', 'b'], why: () => 'Outside.' }
    const wrapper = mount(LessonQuiz, { props: { quiz: pick, result: { right: false, said: [{ id: 'a', right: true, why: 'Outside.' }], missed: 1 } }, attachTo: document.body })
    expect(wrapper.text()).toContain('1 of 2 found')
    await wrapper.setProps({ result: { right: true, said: [{ id: 'a', right: true, why: 'Outside.' }, { id: 'b', right: true, why: 'Outside.' }], missed: 0 } })
    expect(wrapper.text()).toContain('2 of 2 found')
  })
})
