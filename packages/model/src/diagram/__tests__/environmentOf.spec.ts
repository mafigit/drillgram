import { describe, it, expect } from 'vitest'
import { ROOT_VIEW_ID, addObject, addView, drillDown, emptyWorkspace, environmentOf } from '../workspace'
import type { Workspace } from '../workspace'

// `environmentOf` is exported for the tutorials (Tutorial 1/11): a check of a deployment step
// asks which environment a node belongs to, as the deployment views draw it (J91).

/** Bike Share's "Development" (`view-1`) with a laptop and Docker in it, and "Live" (`view-2`) with a cloud. */
function bikeShare(): Workspace {
  let ws = addView(emptyWorkspace(), ROOT_VIEW_ID, 'Development', false)
  ws = addObject(ws, 'view-1', 'deploymentNode', 'Developer Laptop')
  ws = drillDown(ws, 'view-1', 'DeveloperLaptop')!.workspace
  ws = addObject(ws, 'inside-DeveloperLaptop', 'deploymentNode', 'Docker')
  ws = addView(ws, ROOT_VIEW_ID, 'Live', false)
  ws = addObject(ws, 'view-2', 'deploymentNode', 'Cloud Region')
  return addObject(ws, ROOT_VIEW_ID, 'deploymentNode', 'Spare Server')
}

describe('environmentOf', () => {
  it('names the view the outermost node stands on, for that node and the nodes inside it', () => {
    const ws = bikeShare()
    expect(environmentOf(ws, 'DeveloperLaptop')).toBe('view:view-1')
    expect(environmentOf(ws, 'Docker')).toBe('view:view-1')
    expect(environmentOf(ws, 'CloudRegion')).toBe('view:view-2')
  })

  it('takes a node on no added view for an environment of its own', () => {
    const ws = bikeShare()
    // On the Overview, which is no added view: the first view with it is still a view.
    expect(environmentOf(ws, 'SpareServer')).toBe(`view:${ROOT_VIEW_ID}`)
    expect(environmentOf(ws, 'Nothing')).toBe('node:Nothing')
  })
})
