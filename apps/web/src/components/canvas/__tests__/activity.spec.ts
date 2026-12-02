import { describe, expect, it } from 'vitest'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES } from '../kinds'
import { ACTIVITY_NODE_LABEL, RAKE, activitySign } from '../activityNodes'
import { packLanes } from '../lanes'
import { emptyUmlForm, endsFormOf, relationshipKindOf, RELATIONSHIP_LABEL, umlOfForm, umlOfKind } from '../umlForm'
import { endMark, umlEnds } from '../umlEnds'
import { GROUP_STYLE } from '../groupStyles'
import { keyList } from '../../../export/key'

// UML 5/15 (J106): an activity on the canvas.

describe('the nodes of an activity in the shape picker and the form (J106)', () => {
  it('offers the nodes of an activity in a library of their own, opened for a view drawn as one', () => {
    expect(NOTATION_LIBRARY.umlActivity).toBe('UML activity')
    expect(SHAPE_LIBRARIES.find((library) => library.name === 'UML activity')?.shapes.map((shape) => [shape.label, shape.kind, shape.uml])).toEqual([
      ['Action', 'box', 'Action'],
      ['Call Behavior Action', 'box', 'CallBehaviorAction'],
      ['Object Node', 'box', 'ObjectNode'],
      ['Initial Node', 'box', 'InitialNode'],
      ['Activity Final Node', 'box', 'ActivityFinalNode'],
      ['Flow Final Node', 'box', 'FlowFinalNode'],
      ['Decision Node', 'box', 'DecisionNode'],
      ['Merge Node', 'box', 'MergeNode'],
      ['Fork Node', 'box', 'ForkNode'],
      ['Join Node', 'box', 'JoinNode'],
    ])
    expect(ACTIVITY_NODE_LABEL.CallBehaviorAction).toBe('Call Behavior Action')
  })

  it('keeps no compartments for a node of an activity: it has none', () => {
    const form = { ...emptyUmlForm('DecisionNode'), isAbstract: true, attributes: ['-id: UUID'], operations: ['place()'], literals: ['RED'], stereotypes: 'check' }
    expect(umlOfForm(form)).toEqual({ metaclass: 'DecisionNode', stereotypes: ['check'] })
  })
})

describe('the flows of an activity in the form of a line (J106)', () => {
  it('offers a control flow and an object flow, with a guard and whether it interrupts', () => {
    expect(RELATIONSHIP_LABEL.ControlFlow).toBe('Control flow')
    expect(RELATIONSHIP_LABEL.ObjectFlow).toBe('Object flow')
    expect(relationshipKindOf({ metaclass: 'ObjectFlow' })).toBe('ObjectFlow')
    const ends = { ...endsFormOf(undefined), guard: ' [paid] ', interrupting: true }
    expect(umlOfKind('ControlFlow', ends)).toEqual({ metaclass: 'ControlFlow', guard: 'paid', interrupting: true })
    // A flow has no multiplicities, roles or diamonds: what an association had goes.
    const association = { metaclass: 'Association' as const, source: { multiplicity: '1', aggregation: 'shared' as const } }
    expect(umlOfKind('ObjectFlow', endsFormOf(association), association)).toEqual({ metaclass: 'ObjectFlow' })
    expect(endsFormOf({ metaclass: 'ControlFlow', guard: 'else', interrupting: true })).toMatchObject({ guard: 'else', interrupting: true })
  })

  it('draws an open arrow at the target, the guard in brackets at the source, a lightning where it interrupts', () => {
    expect(endMark({ metaclass: 'ControlFlow' }, 'target')).toBe('arrow')
    expect(endMark({ metaclass: 'ObjectFlow' }, 'target')).toBe('arrow')
    expect(endMark({ metaclass: 'ControlFlow' }, 'source')).toBe('none')
    expect(endMark({ metaclass: 'ControlFlow', interrupting: true }, 'source')).toBe('lightning')
    // A line running down, out of a card at y = 0.
    const [source] = umlEnds({ metaclass: 'ControlFlow', guard: 'paid', interrupting: true }, [{ x: 50, y: 0 }, { x: 50, y: 100 }])
    expect(source!.mark).toBe('lightning')
    expect(source!.path).toMatch(/^M /)
    expect(source!.texts.map((text) => text.text)).toEqual(['[paid]'])
  })
})

describe('the signs of the control nodes (J106)', () => {
  it('draws each as UML does, in the box of its card', () => {
    expect(activitySign('InitialNode', 40, 40).map((part) => part.fill)).toEqual(['line'])
    expect(activitySign('ActivityFinalNode', 40, 40).map((part) => part.fill)).toEqual(['canvas', 'line'])
    expect(activitySign('FlowFinalNode', 40, 40).map((part) => part.fill)).toEqual(['canvas', 'none'])
    expect(activitySign('DecisionNode', 60, 60)).toEqual([{ d: 'M30 1L59 30L30 59L1 30Z', fill: 'canvas' }])
    expect(activitySign('MergeNode', 60, 60)).toEqual(activitySign('DecisionNode', 60, 60))
    expect(activitySign('ForkNode', 160, 20)).toEqual([{ d: 'M0 4H160V16H0Z', fill: 'line' }])
    expect(RAKE).toMatch(/^M/)
  })
})

describe('the lanes of an activity, side by side (J106)', () => {
  it('packs lanes laid out on their own next to each other, tops in a line, in their order', () => {
    const lanes = [
      { id: 'a', x: 300, y: 80, width: 200, height: 400 },
      { id: 'b', x: -40, y: 10, width: 260, height: 120 },
      { id: 'c', x: 0, y: 0, width: 100, height: 300 },
    ]
    expect(packLanes(lanes, 0)).toEqual([
      { id: 'a', x: 0, y: 0, width: 200, height: 400 },
      { id: 'b', x: 200, y: 0, width: 260, height: 120 },
      { id: 'c', x: 460, y: 0, width: 100, height: 300 },
    ])
    expect(packLanes(lanes, 20).map((lane) => lane.x)).toEqual([0, 220, 500])
    expect(packLanes([], 0)).toEqual([])
  })
})

describe('the key of an activity (J106)', () => {
  it('says each node, each flow, the guards and the frames of UML', () => {
    const entries = keyList({
      kinds: [],
      external: false,
      relationships: false,
      groupStyles: [GROUP_STYLE.umlPartition, GROUP_STYLE.umlInterruptibleRegion],
      activity: { nodes: ['Action', 'InitialNode', 'DecisionNode', 'MergeNode', 'ForkNode', 'FlowFinalNode'], flows: ['ControlFlow', 'ObjectFlow'], guards: true, interrupting: true },
    })
    expect(entries.map((entry) => [entry.id, entry.words])).toEqual([
      ['frame:uml:partition', 'Partition (UML)'],
      ['frame:uml:interruptible-region', 'Interruptible region (UML)'],
      ['uml:action', 'Action'],
      ['uml:initial-node', 'Initial node'],
      ['uml:decision-node', 'Decision or merge node'],
      ['uml:fork-node', 'Fork or join node'],
      ['uml:flow-final-node', 'Flow final node'],
      ['uml:control-flow', 'Control flow'],
      ['uml:object-flow', 'Object flow, dashed'],
      ['uml:guard', 'Guard, in brackets'],
      ['uml:interrupting', 'Interrupting edge'],
    ])
  })
})
