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

  it('sends no read once the page is being left, still sends a write, and reads again when the page is shown (J133)', async () => {
    const fetch = vi.fn(async () => new Response('[]', { status: 200 }))
    vi.stubGlobal('fetch', fetch)

    // WebKit refuses a request that starts while the page is being left, and says so in the
    // console as an error of the page, however the app takes the failure (J133 on CI).
    dispatchEvent(new Event('pagehide'))
    await expect(api.get('/workspaces')).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
    // A change is not cut off on its way: it still goes out (keepalive).
    await api.post('/workspaces/one/opened')
    expect(fetch).toHaveBeenCalledTimes(1)

    // Kept by the browser and shown again (the back button): it reads as ever.
    dispatchEvent(new Event('pageshow'))
    await api.get('/workspaces')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('still says what the server refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'No such workspace.' }), { status: 404 })))

    const failure = await api.get('/workspaces/nope').catch((thrown: unknown) => thrown)

    expect(failure).toBeInstanceOf(ApiError)
    expect(failureText(failure)).toBe('No such workspace.')
  })
})
