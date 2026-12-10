import { createMcpHandler, isLegacyRequest, McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server'
import type { CallToolResult } from '@modelcontextprotocol/server'
import { agentTools } from '../src/lib/agentTools'
import type { AgentToolName } from '../src/lib/agentTools'
import type { AgentReply, AgentTool } from '../src/lib/agentProtocol'

/**
 * One request to /mcp of a tab that shares: MCP 2026-07-28 (stateless, `server/discover`), and the
 * 2025 revisions with their `initialize` as before, each answer as JSON (the SDK's own fallback
 * for them would answer in an event stream).
 */
export async function serveMcp(request: Request, forward: (tool: AgentTool) => Promise<AgentReply>): Promise<Response> {
  const call = async (tool: AgentTool): Promise<CallToolResult> => {
    const reply = await forward(tool)
    if ('error' in reply) return { isError: true, content: [{ type: 'text', text: reply.error }] }
    const { png_base64: png, ...metadata } = reply.value
    if (tool.name === 'export_diagram' && typeof png === 'string') {
      return { content: [{ type: 'image', data: png, mimeType: 'image/png' }], structuredContent: metadata }
    }
    return { content: [{ type: 'text', text: JSON.stringify(reply.value) }], structuredContent: reply.value }
  }

  const server = () => {
    const mcp = new McpServer({ name: 'Drillgram', version: '1.0.0' })
    for (const name of Object.keys(agentTools) as AgentToolName[]) {
      const { description, schema, effect } = agentTools[name]
      mcp.registerTool(name, {
        description,
        inputSchema: schema,
        annotations: {
          readOnlyHint: effect === 'read',
          destructiveHint: effect === 'edit',
          openWorldHint: false,
        },
      }, (args: unknown) => call({ name, args } as AgentTool))
    }
    return mcp
  }

  // A 2025 client's stream or end of a session; in 2026-07-28 neither is there (405).
  const modernMethod = request.method !== 'POST' && (request.headers.get('MCP-Protocol-Version') ?? '') >= '2026-07-28'
  if (!modernMethod && await isLegacyRequest(request)) {
    const legacy = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
    await server().connect(legacy)
    return legacy.handleRequest(request)
  }
  return createMcpHandler(server, { legacy: 'reject', onerror: () => {} }).fetch(request)
}

export function unpaired(): Response {
  return new Response('No active Drillgram tab matches this bearer token. Start sharing in Drillgram.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Bearer' },
  })
}
