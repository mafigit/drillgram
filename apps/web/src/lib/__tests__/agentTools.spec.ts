import { describe, expect, it } from 'vitest'
import { agentTools } from '../agentTools'

// The MCP relay (worker/mcp.ts) checks an agent's input with these same schemas.
describe('add_box', () => {
  it('takes every kind of box, the infrastructure node of C4 among them (J82)', () => {
    for (const kind of ['box', 'person', 'softwareSystem', 'container', 'component', 'code', 'infrastructureNode']) {
      expect(agentTools.add_box.schema.safeParse({ name: 'Load Balancer', kind }).success, kind).toBe(true)
    }
    expect(agentTools.add_box.schema.safeParse({ name: 'Load Balancer', kind: 'infrastructure' }).success).toBe(false)
  })

  it('takes a network outline for an infrastructure node', () => {
    const parsed = agentTools.add_box.schema.parse({ name: 'Edge', kind: 'infrastructureNode', technology: 'pf', shape: 'firewall' })
    expect(parsed).toMatchObject({ kind: 'infrastructureNode', technology: 'pf', shape: 'firewall' })
  })
})
