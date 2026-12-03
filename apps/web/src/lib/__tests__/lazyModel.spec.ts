import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addConstraint, addObject, emptyWorkspace } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { checkHints } from '../lazyModel'

// The hints, worked out in the hints' worker or on the page (J87): OCL's parser and evaluator are
// loaded for a workspace that has a constraint (UML 10/15), and only then (J72).

const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id

describe('the hints of a workspace', () => {
  it("say what OCL says of a constraint: its parser and evaluator come along", async () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Person', { uml: { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }] } })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'p1', { uml: { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: '-1' }] } })
    ws = addConstraint(ws, ROOT_VIEW_ID, idOf(ws, 'Person'), 'inv: self.age >= 0')
    const hints = await checkHints(ws)
    expect(hints).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'ocl.invariant', element: { kind: 'object', id: idOf(ws, 'p1') } })]))
  })

  it('are those of the other notations for a workspace without a constraint', async () => {
    const ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Order', { uml: { metaclass: 'Class', attributes: [{ name: 'id' }, { name: 'id' }] } })
    expect((await checkHints(ws)).map((hint) => hint.rule)).toEqual(['uml.duplicate-feature'])
  })
})
