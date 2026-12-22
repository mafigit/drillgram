import { describe, expect, it } from 'vitest'
import { ELEMENT_KINDS } from '../model'
import { addObject, emptyWorkspace, kindDetails, ROOT_VIEW_ID } from '../workspace'

describe('kindDetails', () => {
  it('says which details each kind takes, as the form shows them', () => {
    expect(Object.fromEntries(ELEMENT_KINDS.map((kind) => [kind, kindDetails(kind)]))).toEqual({
      box: { technology: false, language: false, instances: false, external: false, shape: true },
      person: { technology: false, language: false, instances: false, external: true, shape: false },
      softwareSystem: { technology: false, language: false, instances: false, external: true, shape: true },
      container: { technology: true, language: false, instances: false, external: false, shape: true },
      component: { technology: true, language: false, instances: false, external: false, shape: true },
      code: { technology: false, language: true, instances: false, external: false, shape: false },
      infrastructureNode: { technology: true, language: false, instances: false, external: false, shape: true },
      deploymentNode: { technology: true, language: false, instances: true, external: false, shape: true },
    })
  })

  it('is what adding a box keeps of the details given', () => {
    for (const kind of ELEMENT_KINDS) {
      const ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, kind, 'Thing', { technology: 'Go', external: true, instances: '2' })
      const thing = ws.model.objects.at(-1)!
      const takes = kindDetails(kind)
      expect(thing.technology !== undefined, kind).toBe(takes.technology || takes.language)
      expect(thing.external === true, kind).toBe(takes.external)
      expect(thing.instances !== undefined, kind).toBe(takes.instances)
    }
  })
})
