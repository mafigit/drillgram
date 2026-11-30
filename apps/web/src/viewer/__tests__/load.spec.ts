import { describe, expect, it } from 'vitest'
import { emptyWorkspace, ROOT_VIEW_ID, writeDiagramFile } from '@drillgram/model'
import { loadDiagram, ViewerLoadError } from '../load'

const FILE = writeDiagramFile({ name: 'Shop', view: ROOT_VIEW_ID, workspace: emptyWorkspace() }, '2026-01-01T00:00:00.000Z')
const answering = (status: number, body = FILE) => (async (url: URL | RequestInfo) => ((asked.push(String(url)), new Response(body, { status })))) as typeof fetch
let asked: string[] = []

describe('the diagram the viewer shows', () => {
  it('is read from ?src=, beside the viewer', async () => {
    asked = []
    await expect(loadDiagram('https://example.org/docs/viewer.html?src=diagrams/shop.json#/w/x', answering(200))).resolves.toMatchObject({ name: 'Shop' })
    expect(asked).toEqual(['https://example.org/docs/diagrams/shop.json'])
  })

  it('says what is wrong: no file named, not there, unreachable, no diagram', async () => {
    await expect(loadDiagram('https://example.org/viewer.html', answering(200))).rejects.toThrow(/No diagram is named/)
    await expect(loadDiagram('https://example.org/viewer.html?src=a.json', answering(404))).rejects.toThrow(/could not be loaded: the site answered 404/)
    const deaf = (async () => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch
    await expect(loadDiagram('https://example.org/viewer.html?src=a.json', deaf)).rejects.toThrow(ViewerLoadError)
    await expect(loadDiagram('https://example.org/viewer.html?src=a.json', answering(200, '{"format":"other"}'))).rejects.toThrow(/not a diagram/)
  })
})
