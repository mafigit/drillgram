import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import AccessTokens from '../AccessTokens.vue'

// "Access tokens" (J201): what the journey does not go through, a server that refuses or does not answer.

const server = vi.hoisted(() => ({ answers: {} as Record<string, (sent?: unknown) => unknown>, asked: [] as string[] }))
vi.mock('../../lib/api', async (original) => {
  const real = await original<typeof import('../../lib/api')>()
  const call = (method: string) => async (path: string, sent?: unknown) => {
    server.asked.push(`${method} ${path}`)
    return server.answers[`${method} ${path}`]!(sent)
  }
  return { ...real, api: { get: call('GET'), post: call('POST'), delete: call('DELETE') } }
})
const { ApiError } = await import('../../lib/api')

const laptop = { id: 't1', name: 'Laptop', mayChange: false, expiresAt: '2099-03-01T10:00:00Z', lastUsedAt: null }
let wrapper: VueWrapper | undefined
beforeEach(() => Object.assign(server, { answers: { 'GET /me/tokens': () => [laptop] }, asked: [] }))
afterEach(() => wrapper?.unmount())
async function shown() {
  wrapper = mount(AccessTokens, { attachTo: document.body })
  await flushPromises()
  return wrapper
}
const button = (at: VueWrapper, name: string) => at.findAll('button').find((one) => (one.attributes('aria-label') ?? one.text()) === name)!

describe('access tokens', () => {
  it('that do not come are said so, with a way to try again', async () => {
    server.answers['GET /me/tokens'] = () => Promise.reject(new TypeError('no line'))
    const at = await shown()
    expect(at.get('[role=alert]').text()).toContain('The server does not answer')
    expect(at.text()).not.toContain('You have no tokens.')
    server.answers['GET /me/tokens'] = () => [laptop]
    await button(at, 'Try again').trigger('click')
    await flushPromises()
    expect(at.find('[role=alert]').exists()).toBe(false)
    expect(at.get('li').text()).toContain('Ends 1 Mar 2099')
  })

  it('refused: the words are at the form, and what was typed stays', async () => {
    server.answers['POST /me/tokens'] = () => Promise.reject(new ApiError(409, 'You have 50 tokens already. Revoke one first.'))
    const at = await shown()
    await at.get('input').setValue('Desk')
    await at.get('form').trigger('submit')
    await flushPromises()
    expect(at.get('form [role=alert]').text()).toBe('You have 50 tokens already. Revoke one first.')
    expect(at.get('input').element.value).toBe('Desk')
    expect(at.findAll('li')).toHaveLength(1)
  })

  it('are made once a press, with the days as a number', async () => {
    let answer = (_: unknown) => {}
    const sent = vi.fn(() => new Promise((resolve) => (answer = resolve)))
    server.answers['POST /me/tokens'] = sent
    const at = await shown()
    await at.get('input').setValue(' Desk ')
    await at.get('input[type=number]').setValue('30')
    await at.get('form').trigger('submit')
    await at.get('form').trigger('submit')
    expect(button(at, 'Make token').attributes()).toMatchObject({ 'aria-busy': 'true', disabled: '' })
    answer({ ...laptop, id: 't2', name: 'Desk', token: 'drillgram_x' })
    await flushPromises()
    expect(sent.mock.calls).toEqual([[{ name: 'Desk', days: 30, mayChange: false }]])
    expect(at.findAll('li')).toHaveLength(2)
  })

  it('that may change are asked for, each by itself, and told apart', async () => {
    const sent = vi.fn(async (asked: unknown) => ({ ...laptop, ...(asked as object), id: 't2', token: 'drillgram_x' }))
    server.answers['POST /me/tokens'] = sent
    const at = await shown()
    expect(at.get('li').text()).toContain('Only reads')
    expect(at.text()).not.toContain('changes every workspace')
    await at.get('input').setValue('Desk')
    await at.get('select').setValue('change')
    expect(at.get('form').text()).toContain('changes every workspace that you can edit')
    await at.get('form').trigger('submit')
    await flushPromises()
    expect(sent.mock.calls).toEqual([[{ name: 'Desk', days: 90, mayChange: true }]])
    expect(at.get('li').text()).toContain('Reads and changes')
    // The next is not made so by itself.
    expect(at.get('select').element.value).toBe('read')
  })

  it('are revoked after a second press only, and stay where the server does not do it', async () => {
    server.answers['DELETE /me/tokens/t1'] = () => Promise.reject(new TypeError('no line'))
    const at = await shown()
    await button(at, 'Revoke Laptop').trigger('click')
    expect(server.asked).toEqual(['GET /me/tokens'])
    await button(at, 'Revoke').trigger('click')
    await flushPromises()
    expect(at.get('li [role=alert]').text()).toContain('The server does not answer')
    expect(at.findAll('li')).toHaveLength(1)
  })
})
