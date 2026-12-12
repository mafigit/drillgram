import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, checkWorkspace, connect, emptyWorkspace, validateWorkspace } from '../../index'
import type { SysmlConnection, SysmlElement, Workspace } from '../../index'

// The hints about behaviour (SysML 6/10, the rule set of SysML 9/10): a transition runs between
// states, a succession between actions (a state, a start, a done, a control node), a perform names
// an action. Said, never refused.

const L = ROOT_VIEW_ID
const box = (ws: Workspace, name: string, element: SysmlElement) => addObject(ws, L, 'box', name, { sysml: element })
const line = (ws: Workspace, from: string, to: string, sysml: SysmlConnection) => connect(ws, L, from, to, undefined, undefined, sysml)
const said = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.ruleSet === 'sysml' && hint.rule.startsWith('sysml.') && ['sysml.transition-end', 'sysml.succession-end', 'sysml.perform-action'].includes(hint.rule)).map((hint) => `${hint.rule}: ${hint.message}`)
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((object) => object.name === name)!.id

describe('the hints about behaviour', () => {
  it('say when a transition does not run between states', () => {
    let ws = emptyWorkspace()
    ws = box(ws, 'Off', { metaclass: 'StateUsage' })
    ws = box(ws, 'On', { metaclass: 'StateUsage' })
    ws = box(ws, 'ignite', { metaclass: 'ActionUsage' })
    ws = line(ws, idOf(ws, 'Off'), idOf(ws, 'On'), { metaclass: 'Transition', trigger: 'Go' })
    expect(said(ws)).toEqual([])
    ws = line(ws, idOf(ws, 'ignite'), idOf(ws, 'On'), { metaclass: 'Transition' })
    expect(said(ws)).toEqual(["sysml.transition-end: Transition 'ignite' to 'On' starts at Action 'ignite', which is no state: SysML's transition runs from a state to a state"])
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('say when a succession ends at no action, state, start, done or control node', () => {
    let ws = emptyWorkspace()
    ws = box(ws, 'start', { metaclass: 'StartNode' })
    ws = box(ws, 'fill', { metaclass: 'ActionUsage' })
    ws = box(ws, 'split', { metaclass: 'ForkNode' })
    ws = box(ws, 'Off', { metaclass: 'StateUsage' })
    ws = box(ws, 'done', { metaclass: 'DoneNode' })
    ws = box(ws, 'engine', { metaclass: 'PartUsage' })
    ws = line(ws, idOf(ws, 'start'), idOf(ws, 'fill'), { metaclass: 'Succession' })
    ws = line(ws, idOf(ws, 'fill'), idOf(ws, 'split'), { metaclass: 'Succession', guard: 'else' })
    ws = line(ws, idOf(ws, 'split'), idOf(ws, 'Off'), { metaclass: 'Succession' })
    ws = line(ws, idOf(ws, 'Off'), idOf(ws, 'done'), { metaclass: 'Succession' })
    expect(said(ws)).toEqual([])
    ws = line(ws, idOf(ws, 'fill'), idOf(ws, 'engine'), { metaclass: 'Succession' })
    expect(said(ws)).toEqual(["sysml.succession-end: Succession 'fill' to 'engine' ends at Part 'engine', which is no action: SysML's succession orders actions, states and the nodes of their flow"])
  })

  it('say when a perform names no action', () => {
    let ws = emptyWorkspace()
    ws = box(ws, 'steer', { metaclass: 'ActionUsage' })
    ws = box(ws, 'Park', { metaclass: 'ActionDefinition' })
    ws = box(ws, 'engine', { metaclass: 'PartUsage' })
    ws = box(ws, 'drive', { metaclass: 'PerformActionUsage', performs: 'steer' })
    ws = box(ws, 'park', { metaclass: 'PerformActionUsage', type: 'Park' })
    expect(said(ws)).toEqual([])
    ws = box(ws, 'idle', { metaclass: 'PerformActionUsage' })
    ws = box(ws, 'run', { metaclass: 'PerformActionUsage', performs: 'engine' })
    ws = box(ws, 'fly', { metaclass: 'PerformActionUsage', performs: 'wings' })
    expect(said(ws)).toEqual([
      "sysml.perform-action: Perform action 'idle' names no action: SysML's perform performs an action, named after \"perform\" or by its type",
      "sysml.perform-action: Perform action 'run' performs 'engine', which is Part 'engine', no action: SysML's perform performs an action",
      "sysml.perform-action: Perform action 'fly' performs 'wings', which is not found: nothing in the workspace has that name",
    ])
    expect(() => validateWorkspace(ws)).not.toThrow()
  })
})
