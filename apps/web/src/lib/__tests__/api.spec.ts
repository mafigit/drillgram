import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, failureText, SignInEnded } from '../api'

// A proxy in front of the server that signs people in (Envoy with SSO; J138) sends a request of
// a browser whose sign-in there ran out on to its sign-in, on another site.

/** What fetch gives for a redirect it was told not to follow (`redirect: 'manual'`). */
const redirected = () => new Response(null, { status: 200 })

describe('api', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('does not follow a redirect, and says that the sign-in in front ran out', async () => {
    const fetch = vi.fn(async () => {
      const answer = redirected()
      Object.defineProperty(answer, 'type', { value: 'opaqueredirect' })
      Object.defineProperty(answer, 'status', { value: 0 })
      return answer
    })
    vi.stubGlobal('fetch', fetch)

    const failure = await api.get('/workspaces').catch((thrown: unknown) => thrown)

    expect(fetch).toHaveBeenCalledWith('/api/workspaces', expect.objectContaining({ redirect: 'manual' }))
    expect(failure).toBeInstanceOf(SignInEnded)
    expect(failure).toMatchObject({ signInEnded: true })
    expect(failureText(failure)).toBe('Your sign-in has run out. Load the page again to sign in.')
  })

  it('still says what the server refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'No such workspace.' }), { status: 404 })))

    const failure = await api.get('/workspaces/nope').catch((thrown: unknown) => thrown)

    expect(failure).toBeInstanceOf(ApiError)
    expect(failureText(failure)).toBe('No such workspace.')
  })
})
