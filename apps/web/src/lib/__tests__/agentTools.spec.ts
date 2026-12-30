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

// Flows (J13): C4's dynamic diagram, as numbered steps along the relationships of the model.
describe('flow tools', () => {
  it('create a flow with a name, here or inside a box', () => {
    expect(agentTools.create_flow.schema.safeParse({ name: 'Place an order' }).success).toBe(true)
    expect(agentTools.create_flow.schema.safeParse({ name: 'Checkout', inside_box_id: 'Shop' }).success).toBe(true)
    expect(agentTools.create_flow.schema.safeParse({ name: ' ' }).success).toBe(false)
  })

  it('add a step along a relationship with a text, a technology, the way back and a place from 1', () => {
    const parsed = agentTools.add_flow_step.schema.parse({ relationship_id: 'c1', text: ' Submits the cart ', technology: 'HTTPS', reverse: true, position: 1 })
    expect(parsed).toEqual({ relationship_id: 'c1', text: 'Submits the cart', technology: 'HTTPS', reverse: true, position: 1 })
    expect(agentTools.add_flow_step.schema.safeParse({ relationship_id: 'c1', text: ' ' }).success).toBe(false)
    expect(agentTools.add_flow_step.schema.safeParse({ relationship_id: 'c1', text: 'Pays', position: 0 }).success).toBe(false)
  })

  it('change, move and delete a step by its id', () => {
    expect(agentTools.edit_flow_step.schema.safeParse({ step_id: 's1', text: 'Pays', technology: '', reverse: false }).success).toBe(true)
    expect(agentTools.edit_flow_step.schema.safeParse({ step_id: 's1', text: '' }).success).toBe(false)
    expect(agentTools.move_flow_step.schema.safeParse({ step_id: 's1', position: 2 }).success).toBe(true)
    expect(agentTools.move_flow_step.schema.safeParse({ step_id: 's1' }).success).toBe(false)
    expect(agentTools.delete_flow_step.schema.safeParse({ step_id: 's1' }).success).toBe(true)
  })

  it('tell the agent which only add and which change what is there', () => {
    expect(agentTools.create_flow.effect).toBe('add')
    expect(agentTools.add_flow_step.effect).toBe('add')
    for (const name of ['edit_flow_step', 'move_flow_step', 'delete_flow_step'] as const) expect(agentTools[name].effect).toBe('edit')
  })
})

// Hints (J87): what breaks the rules of the notation a diagram uses, for an agent to fix.
describe('check_diagram', () => {
  it('checks the workspace, or one view by its id, and changes nothing', () => {
    expect(agentTools.check_diagram.schema.parse({})).toEqual({})
    expect(agentTools.check_diagram.schema.parse({ view_id: 'inside-Shop' })).toEqual({ view_id: 'inside-Shop' })
    expect(agentTools.check_diagram.schema.safeParse({ view_id: '' }).success).toBe(false)
    expect(agentTools.check_diagram.effect).toBe('read')
  })
})

// What the panel of the hints does (J87): "Ignore here", and a rule set's switch.
describe('ignore_hint and switch_hints', () => {
  it('ignore a hint by its rule and the one element it is about, with the view of a hint about a place', () => {
    const { schema, effect } = agentTools.ignore_hint
    expect(schema.parse({ rule: 'c4.technology', box_id: 'API' })).toEqual({ rule: 'c4.technology', box_id: 'API' })
    expect(schema.safeParse({ rule: 'c4.relationship-label', relationship_id: 'r1', view_id: 'landscape' }).success).toBe(true)
    for (const args of [{ rule: 'c4.technology' }, { rule: 'c4.technology', box_id: 'API', relationship_id: 'r1' }, { box_id: 'API' }, { rule: '', box_id: 'API' }]) expect(schema.safeParse(args).success).toBe(false)
    expect(effect).toBe('edit')
  })

  it('switch a rule set on or off', () => {
    const { schema, effect } = agentTools.switch_hints
    expect(schema.parse({ rule_set: 'c4', on: false })).toEqual({ rule_set: 'c4', on: false })
    for (const args of [{ rule_set: 'c4' }, { on: true }, { rule_set: '', on: true }, { rule_set: 'c4', on: 'yes' }]) expect(schema.safeParse(args).success).toBe(false)
    expect(effect).toBe('edit')
  })
})

// J90: an agent loads any example of the catalogue by its id; without one, the bookshop.
describe('load_example', () => {
  it('takes the id of an example of the catalogue, or none', () => {
    expect(agentTools.load_example.schema.safeParse({}).success).toBe(true)
    for (const id of ['bookshop', 'aws-three-tier', 'aws-serverless', 'aws-data-lake', 'gcp-cloud-run', 'gcp-gke', 'gcp-analytics']) {
      expect(agentTools.load_example.schema.safeParse({ example: id }).success, id).toBe(true)
    }
    expect(agentTools.load_example.schema.safeParse({ example: 'azure' }).success).toBe(false)
  })

  it('names the examples in what it tells the agent', () => {
    expect(agentTools.load_example.description).toContain('aws-serverless')
    expect(agentTools.load_example.description).toContain('Microservices on GKE')
  })
})

describe('gather_workspaces, update_from_sources and compare_with_compose (J99, J100)', () => {
  it('gathers from workspaces by name or ID, updates from the sources, and compares a box with a Compose file', () => {
    expect(agentTools.gather_workspaces.schema.parse({ workspaces: [' Payments team '] })).toEqual({ workspaces: ['Payments team'] })
    expect(agentTools.gather_workspaces.schema.safeParse({ workspaces: [] }).success).toBe(false)
    expect(agentTools.update_from_sources.schema.parse({})).toEqual({})
    expect(agentTools.compare_with_compose.schema.parse({ box_id: 'Shop', text: 'services: {}' })).toEqual({ box_id: 'Shop', text: 'services: {}' })
    expect(agentTools.compare_with_compose.effect).toBe('read')
    expect(agentTools.import_diagram.schema.parse({ format: 'compose', text: 'services: {}' })).toMatchObject({ format: 'compose' })
  })
})

// The tutorials (Tutorial 3/11): an agent paired with a learner reads the lesson, checks a step,
// does it for them and jumps to a module, on the same course as the lesson beside the canvas.
describe('tutorial tools', () => {
  it('list, read and check without changing anything', () => {
    for (const name of ['list_tutorials', 'tutorial_status', 'check_tutorial_step'] as const) {
      expect(agentTools[name].schema.parse({})).toEqual({})
      expect(agentTools[name].effect).toBe('read')
    }
  })

  it('start a course by its id', () => {
    expect(agentTools.start_tutorial.schema.parse({ tutorial_id: 'fixture' })).toEqual({ tutorial_id: 'fixture' })
    expect(agentTools.start_tutorial.schema.safeParse({}).success).toBe(false)
    expect(agentTools.start_tutorial.effect).toBe('add')
  })

  it('solve the open step and load a module by its number, 0 the first', () => {
    expect(agentTools.solve_tutorial_step.schema.parse({})).toEqual({})
    expect(agentTools.load_tutorial_checkpoint.schema.parse({ module: 0 })).toEqual({ module: 0 })
    expect(agentTools.load_tutorial_checkpoint.schema.safeParse({ module: -1 }).success).toBe(false)
    expect(agentTools.load_tutorial_checkpoint.schema.safeParse({ module: 1.5 }).success).toBe(false)
    for (const name of ['solve_tutorial_step', 'load_tutorial_checkpoint'] as const) expect(agentTools[name].effect).toBe('edit')
  })
})
