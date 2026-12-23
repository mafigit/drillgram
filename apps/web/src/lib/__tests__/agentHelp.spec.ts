import { describe, expect, it, vi } from 'vitest'
import { answerAgentHelp } from '../../../worker/agentHelp'
import { AGENT_HELP_PATH, HELP_WAIT_MS, loadAgentHelp } from '../agentHelp'

// J7: a deployment may say in its own words how an agent reaches it (an MCP portal in front),
// and "Connect agent" shows those words in place of its own steps. The server reads them from
// DRILLGRAM_AGENT_HELP (internal/api/agent_test.go), the Worker from its variable AGENT_HELP.

const answered = (status: number, body: string, type = 'application/json') =>
  async () => new Response(body, { status, headers: { 'Content-Type': type } })

describe('the help to connect an agent', () => {
  it('is the deployment’s own when it has some', async () => {
    const help = 'Connect through the [MCP portal](https://portal.example.org).'
    expect(await loadAgentHelp(answered(200, JSON.stringify({ help })))).toBe(help)
  })

  it('is the app’s own when the deployment has none', async () => {
    expect(await loadAgentHelp(answered(200, '{"help":null}'))).toBeUndefined()
    expect(await loadAgentHelp(answered(200, '{"help":"  \\n "}'))).toBeUndefined()
  })

  it('is the app’s own when nobody answers as asked', async () => {
    // An older server, the app's page in place of an answer, a refusal, no network.
    expect(await loadAgentHelp(answered(404, '{"error":"There is no such address in the API."}'))).toBeUndefined()
    expect(await loadAgentHelp(answered(200, '<!doctype html><title>Drillgram</title>', 'text/html'))).toBeUndefined()
    expect(await loadAgentHelp(answered(200, '{"help":42}'))).toBeUndefined()
    expect(await loadAgentHelp(async () => { throw new TypeError('Failed to fetch') })).toBeUndefined()
  })

  it('is asked of the app’s own address', async () => {
    let asked: string | undefined
    await loadAgentHelp(async (input) => {
      asked = String(input)
      return new Response('{"help":null}')
    })
    expect(asked).toBe(AGENT_HELP_PATH)
  })

  it('is the app’s own when the answer does not come in time', async () => {
    // A fetch that waits until it is given up, as one to a server that never answers.
    const deaf = (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
    // The browser's own clock for it, run out by hand: the test need not sit the wait out.
    const wait = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(wait.signal)
    try {
      let help: string | undefined | 'none yet' = 'none yet'
      const asked = loadAgentHelp(deaf).then((answer) => (help = answer))
      expect(timeout).toHaveBeenCalledExactlyOnceWith(HELP_WAIT_MS)
      await Promise.resolve()
      expect(help).toBe('none yet')
      wait.abort(new DOMException('The operation timed out.', 'TimeoutError'))
      await asked
      expect(help).toBeUndefined()
    } finally {
      timeout.mockRestore()
    }
  })
})

describe('the Worker', () => {
  it('says the help of its variable AGENT_HELP, as the server does', async () => {
    const help = 'Your agent connects through **the portal**.'
    const told = answerAgentHelp({ AGENT_HELP: help })
    expect(told.status).toBe(200)
    expect(told.headers.get('Content-Type')).toMatch(/^application\/json/)
    expect(await told.json()).toEqual({ help })
  })

  it('says none when it has no help or an empty one', async () => {
    expect(await answerAgentHelp({}).json()).toEqual({ help: null })
    expect(await answerAgentHelp({ AGENT_HELP: '  ' }).json()).toEqual({ help: null })
  })
})
