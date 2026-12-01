import { describe, it, expect } from 'vitest'
import { DiagramFormatError, validateDiagram } from '../model'
import type { Diagram } from '../model'
import { d2Format } from '../d2'
import { writableAsMermaid } from '../mermaid'
import { applyEvent } from '../events'
import {
  ROOT_VIEW_ID,
  addObject,
  connect,
  editObject,
  emptyWorkspace,
  parseWorkspace,
  serializeWorkspace,
  setConnectionLine,
  validateWorkspace,
} from '../workspace'
import type { Workspace } from '../workspace'

// Two of C4's notations (the book, ch 8 and ch 10): the instance count of a deployment node
// ("x1..10", J84), and the style of a relationship's line, solid, dashed or dotted (J85).

describe('the instances of a deployment node', () => {
  const node = (instances?: string) =>
    addObject(emptyWorkspace(), ROOT_VIEW_ID, 'deploymentNode', 'Backend container', { technology: 'Docker', ...(instances !== undefined && { instances }) })

  it('are said in a few characters, trimmed, on a deployment node only', () => {
    expect(node(' 1..10 ').model.objects[0]).toEqual({ id: 'Backendcontainer', kind: 'deploymentNode', name: 'Backend container', technology: 'Docker', instances: '1..10' })
    expect(node('').model.objects[0]).not.toHaveProperty('instances')
    const container = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'container', 'API', { instances: '3' })
    expect(container.model.objects[0]).not.toHaveProperty('instances')
    validateWorkspace(node('1..10'))
  })

  it('are changed and cleared like any detail', () => {
    const changed = editObject(node('1..10'), 'Backendcontainer', 'Backend container', { instances: '3' })
    expect(changed.model.objects[0]!.instances).toBe('3')
    expect(editObject(changed, 'Backendcontainer', 'Backend container', {}).model.objects[0]!.instances).toBe('3')
    expect(editObject(changed, 'Backendcontainer', 'Backend container', { instances: '' }).model.objects[0]).not.toHaveProperty('instances')
  })

  it('make a workspace the check refuses on another kind, or too long, or with a line break', () => {
    const ws = node('1..10')
    const withInstances = (kind: string, instances: unknown): Workspace => ({
      ...ws,
      model: { ...ws.model, objects: [{ ...ws.model.objects[0]!, kind: kind as never, instances: instances as string }] },
    })
    expect(() => validateWorkspace(withInstances('container', '3'))).toThrow(DiagramFormatError)
    expect(() => validateWorkspace(withInstances('deploymentNode', 'x'.repeat(21)))).toThrow(DiagramFormatError)
    expect(() => validateWorkspace(withInstances('deploymentNode', '1\n2'))).toThrow(DiagramFormatError)
    expect(() => validateWorkspace(withInstances('deploymentNode', 3))).toThrow(DiagramFormatError)
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('are written by D2 after the bracket of the kind and read back; Mermaid leaves them out', () => {
    const diagram: Diagram = {
      level: 'container',
      elements: [{ id: 'Backend', kind: 'deploymentNode', name: 'Backend container', technology: 'Docker', instances: '1..10' }],
      relationships: [],
    }
    validateDiagram(diagram)
    const text = d2Format.serialize(diagram)
    expect(text).toContain('"Backend": "Backend container\\n[Deployment Node: Docker] x1..10"')
    expect(d2Format.parse(text).elements).toEqual(diagram.elements)
    expect(writableAsMermaid(diagram).elements[0]).not.toHaveProperty('instances')
    expect(() => validateDiagram({ ...diagram, elements: [{ ...diagram.elements[0]!, kind: 'container' }] })).toThrow(DiagramFormatError)
  })
})

describe('the line of a connection', () => {
  const connected = () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Shop')
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Billing')
    return connect(ws, ROOT_VIEW_ID, 'Shop', 'Billing', 'Sends events to')
  }

  it('is solid without a style, dashed or dotted with one', () => {
    const dashed = setConnectionLine(connected(), 'c1', 'dashed')
    expect(dashed.model.connections[0]).toEqual({ id: 'c1', from: 'Shop', to: 'Billing', label: 'Sends events to', line: 'dashed' })
    expect(setConnectionLine(dashed, 'c1', undefined).model.connections[0]).not.toHaveProperty('line')
    expect(setConnectionLine(dashed, 'c1', 'wavy' as never)).toBe(dashed)
    expect(setConnectionLine(dashed, 'c9', 'dotted')).toBe(dashed)
    validateWorkspace(dashed)
    expect(parseWorkspace(serializeWorkspace(dashed))).toEqual(dashed)
  })

  it('is changed by an event, once however often it is applied', () => {
    const event = { type: 'connectionLined', connection: 'c1', line: 'dotted' } as const
    const once = applyEvent(connected(), event)
    expect(once.model.connections[0]!.line).toBe('dotted')
    expect(applyEvent(once, event)).toEqual(once)
    expect(applyEvent(once, { type: 'connectionLined', connection: 'c1' }).model.connections[0]).not.toHaveProperty('line')
  })

  it('is written by D2 as the stroke dash, and read back by the length of the dash', () => {
    const diagram: Diagram = {
      level: 'context',
      elements: [
        { id: 'Shop', kind: 'softwareSystem', name: 'Shop' },
        { id: 'Billing', kind: 'softwareSystem', name: 'Billing' },
      ],
      relationships: [
        { from: 'Shop', to: 'Billing', label: 'Sends events to', line: 'dashed' },
        { from: 'Billing', to: 'Shop', label: 'Reports to', line: 'dotted', colour: 'blue' },
      ],
    }
    validateDiagram(diagram)
    const text = d2Format.serialize(diagram)
    expect(text).toContain('"Sends events to" {style.stroke-dash: 5}')
    expect(text).toMatch(/"Reports to" \{style\.stroke: "#[0-9a-f]{6}"; style\.stroke-dash: 2\}/)
    expect(d2Format.parse(text).relationships).toEqual(diagram.relationships)
    expect(() => validateDiagram({ ...diagram, relationships: [{ from: 'Shop', to: 'Billing', line: 'wavy' as never }] })).toThrow(DiagramFormatError)
  })
})
