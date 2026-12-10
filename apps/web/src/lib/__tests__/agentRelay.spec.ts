// @vitest-environment node
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { serveMcp } from '../../../worker/mcp'
import type { AgentReply, AgentTool } from '../agentProtocol'
import { parseAgentTool } from '../agentTools'

// The relay of an agent's calls (J7) is the Worker in the app without a server and the server
// itself in the app with one (apps/server, internal/agent). The tab is the same for both, so
// both must answer alike: these are the Worker's answers to the cases the server's tests play
// too (apps/server/internal/api/testdata/mcp.json), and the list of tools the server offers is
// the Worker's (apps/server/internal/agent/tools.json).
//
// After a change to the tools (agentTools.ts), write the server's list anew:
//   DRILLGRAM_WRITE_AGENT_TOOLS=1 pnpm --filter @drillgram/web exec vitest run src/lib/__tests__/agentRelay.spec.ts

const SERVER = new URL('../../../../server/internal/', import.meta.url)
const TOOLS = new URL('agent/tools.json', SERVER)

type Case = {
  name: string
  request: { method: string; headers: Record<string, string>; body?: unknown; text?: string }
  tab?: { value: Record<string, unknown> } | { error: string }
  calls?: { name: string; args: unknown }[]
  response: { status: number; headers?: Record<string, string>; body?: unknown; partial?: boolean; text?: string; stream?: boolean; first?: string }
}
const { cases } = JSON.parse(readFileSync(new URL('api/testdata/mcp.json', SERVER), 'utf8')) as { cases: Case[] }

/** The Worker's answer to a request of a tab that shares, and the calls the tab was sent. */
async function worker(request: Case['request'], tab?: Case['tab']) {
  const calls: AgentTool[] = []
  const body = request.text ?? (request.body === undefined ? undefined : JSON.stringify(request.body))
  const answer = await serveMcp(new Request('http://localhost/mcp', { method: request.method, headers: request.headers, body }), async (tool) => {
    calls.push(tool)
    return { id: 'call', ...tab } as AgentReply
  })
  return { answer, calls }
}

/** The first event of a stream: what it sends up to the first blank line. */
async function firstEvent(answer: Response): Promise<string> {
  const reader = answer.body!.getReader()
  let text = ''
  while (!text.includes('\n\n')) {
    const { value, done } = await reader.read()
    if (done) break
    text += new TextDecoder().decode(value)
  }
  reader.releaseLock()
  return text.slice(0, text.indexOf('\n\n') + 2)
}

async function toolsOfTheWorker(): Promise<unknown[]> {
  const { answer } = await worker({
    method: 'POST',
    headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  })
  return ((await answer.json()) as { result: { tools: unknown[] } }).result.tools
}

describe('the relay of an agent', () => {
  it('offers on the server the tools the Worker offers', async () => {
    const tools = await toolsOfTheWorker()
    if (process.env.DRILLGRAM_WRITE_AGENT_TOOLS === '1') writeFileSync(TOOLS, `${JSON.stringify(tools, null, 2)}\n`)
    // Out of date: write it anew, as the comment at the top of this file says.
    expect(JSON.parse(readFileSync(TOOLS, 'utf8'))).toEqual(tools)
  })

  it.each(cases.map((one) => [one.name, one] as const))('answers as the server does: %s', async (_, one) => {
    const { answer, calls } = await worker(one.request, one.tab)
    expect(answer.status).toBe(one.response.status)
    for (const [name, value] of Object.entries(one.response.headers ?? {})) expect(answer.headers.get(name)).toBe(value)
    expect(calls).toEqual(one.calls ?? [])
    if (one.response.stream) {
      if (one.response.first !== undefined) expect(await firstEvent(answer)).toBe(one.response.first)
      return void (await answer.body?.cancel())
    }
    const text = await answer.text()
    if (one.response.text !== undefined) return expect(text).toBe(one.response.text)
    const want = JSON.parse(JSON.stringify(one.response.body).replace('"$catalogue"', JSON.stringify(await toolsOfTheWorker())))
    if (one.response.partial) expect(JSON.parse(text)).toMatchObject(want)
    else expect(JSON.parse(text)).toEqual(want)
  })

  // The server forwards a call as the agent sent it, and the tab checks it.
  const invalid: [string, unknown][] = [
    ['add_box', { name: ' ' }],
    ['add_box', { name: 'Shop', kind: 'castle', at: { x: 'left' } }],
    ['open_view', {}],
    ['move_boxes', { moves: [{ box_id: 'a', x: 1, y: 1 }, { box_id: 'a', x: 2, y: 2 }] }],
    ['set_relationship_color', { relationship_id: 'r', color: 'chartreuse' }],
    ['read_history', { limit: 0 }],
    ['group_boxes', { box_ids: ['a', 'a'] }],
    ['import_diagram', { format: 'mermaid' }],
  ]
  it.each(invalid)('says what is wrong with a call of %s as the Worker says it', async (name, args) => {
    const { answer, calls } = await worker({
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    })
    expect(calls).toEqual([])
    const { result } = (await answer.json()) as { result: { isError: boolean; content: { text: string }[] } }
    expect(result.isError).toBe(true)
    await expect(parseAgentTool({ name, args })).rejects.toMatchObject({ message: result.content[0]!.text })
    expect(result.content[0]!.text).toMatch(new RegExp(`^Input validation error: Invalid arguments for tool ${name}: `))
  })

  const valid: [string, unknown][] = [
    ['add_box', { name: '  Shop  ' }],
    ['create_view', { name: 'Deployment' }],
    ['read_history', {}],
    ['search_icons', { query: 'postgres' }],
    ['move_history', { action: 'go_to', position: 0 }],
    ['read_diagram', undefined],
  ]
  it.each(valid)('takes a call of %s as the Worker passes it on, and that call as it is', async (name, args) => {
    const { calls } = await worker({
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, ...(args === undefined ? {} : { arguments: args }) } },
    }, { value: {} })
    expect(calls).toHaveLength(1)
    expect(await parseAgentTool({ name, args })).toEqual(calls[0])
    // What the Worker checked already, the tab takes as it is.
    expect(await parseAgentTool(calls[0]!)).toEqual(calls[0])
  })

  it('says that a tool is not there as the Worker says it', async () => {
    await expect(parseAgentTool({ name: 'delete_everything', args: {} })).rejects.toThrow('Tool delete_everything not found')
  })
})
