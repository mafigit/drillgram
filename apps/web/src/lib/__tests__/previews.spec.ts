import { beforeEach, describe, expect, it } from 'vitest'
import { EXAMPLES, ROOT_VIEW_ID } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { keepPreview, PREVIEW_BOXES, previewOf, previewOfWorkspace } from '../previews'

const bookshop = () => EXAMPLES.find((example) => example.id === 'bookshop')!.build(EXAMPLES.find((example) => example.id === 'bookshop')!.edition)

describe('a preview of a workspace (J160)', () => {
  beforeEach(() => window.localStorage.clear())

  it("draws the Overview's cards and lines in a box of its own, from its top left corner", () => {
    const ws = bookshop()
    const root = ws.views.find((view) => view.id === ROOT_VIEW_ID)!
    const preview = previewOfWorkspace(ws)!
    expect(preview.boxes).toHaveLength(Object.keys(root.positions).length)
    expect(preview.lines.length).toBe(root.connections.length)
    expect(Math.min(...preview.boxes.map(([x]) => x))).toBe(0)
    expect(Math.min(...preview.boxes.map(([, y]) => y))).toBe(0)
    for (const [x, y, w, h] of preview.boxes) {
      expect(x + w).toBeLessThanOrEqual(preview.width)
      expect(y + h).toBeLessThanOrEqual(preview.height)
    }
  })

  it('has none for an empty Overview', () => {
    const empty: Workspace = { model: { objects: [], connections: [] }, views: [{ id: ROOT_VIEW_ID, positions: {}, connections: [] }] }
    expect(previewOfWorkspace(empty)).toBeUndefined()
  })

  it('draws a large Overview with a limited number of cards', () => {
    const ws: Workspace = {
      model: { objects: Array.from({ length: 300 }, (_, at) => ({ id: `o${at}`, kind: 'softwareSystem', name: `S${at}` })) as Workspace['model']['objects'], connections: [] },
      views: [{ id: ROOT_VIEW_ID, positions: Object.fromEntries(Array.from({ length: 300 }, (_, at) => [`o${at}`, { x: at * 10, y: 0 }])), connections: [] }],
    }
    expect(previewOfWorkspace(ws)!.boxes).toHaveLength(PREVIEW_BOXES)
  })

  it('is kept in this browser by workspace, and read back; a broken note reads as none', () => {
    const preview = previewOfWorkspace(bookshop())!
    keepPreview('w1', preview)
    expect(previewOf('w1')).toEqual(preview)
    expect(previewOf('w2')).toBeUndefined()
    window.localStorage.setItem('drillgram.previews', '{not json')
    expect(previewOf('w1')).toBeUndefined()
  })

  it('forgets a workspace when it has nothing to show any more', () => {
    keepPreview('w1', previewOfWorkspace(bookshop())!)
    keepPreview('w1', undefined)
    expect(previewOf('w1')).toBeUndefined()
  })
})
