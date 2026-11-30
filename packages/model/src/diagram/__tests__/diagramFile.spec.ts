import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { bookshopExample } from '../examples'
import { applyEvent } from '../events'
import { emptyWorkspace, ROOT_VIEW_ID } from '../workspace'
import type { WorkspaceEvent } from '../events'
import { DiagramFileError, readDiagramFile, writeDiagramFile } from '../diagramFile'

const AT = '2026-01-01T09:00:00.000Z'

describe('a diagram for the viewer as a file', () => {
  it('holds the diagrams as they are, the name and the view to open, and reads back the same', () => {
    const workspace = bookshopExample()
    const view = workspace.views.find((v) => v.scope !== undefined)!.id
    const text = writeDiagramFile({ name: 'Bookshop', view, workspace }, AT)
    expect(JSON.parse(text)).toMatchObject({ format: 'drillgram-diagram', version: 1, name: 'Bookshop', view, exported: AT })
    expect(readDiagramFile(text)).toEqual({ name: 'Bookshop', view, workspace })
  })

  it('reads back what it wrote, for any workspace the editor makes', () => {
    const names = fc.constantFrom('Shop', 'Bank', 'Mail', 'A "quoted" name', 'Ünïcode')
    const event = names.map((name): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name }))
    fc.assert(
      fc.property(fc.array(event, { maxLength: 8 }), (events) => {
        const workspace = events.reduce(applyEvent, emptyWorkspace())
        expect(readDiagramFile(writeDiagramFile({ name: 'W', view: ROOT_VIEW_ID, workspace }, AT)).workspace).toEqual(workspace)
      }),
    )
  })

  it('opens on the Overview when the view it names is not there', () => {
    const text = JSON.stringify({ format: 'drillgram-diagram', version: 1, name: 'W', view: 'gone', workspace: emptyWorkspace() })
    expect(readDiagramFile(text).view).toBe(ROOT_VIEW_ID)
  })

  it('gives a name to a file without one', () => {
    const text = JSON.stringify({ format: 'drillgram-diagram', version: 1, name: '  ', workspace: emptyWorkspace() })
    expect(readDiagramFile(text).name).toBe('Diagrams')
  })

  it('refuses what is no diagram for the viewer, in words', () => {
    expect(() => readDiagramFile('not json')).toThrow(DiagramFileError)
    expect(() => readDiagramFile('{"format":"drillgram-workspace","version":1,"entries":[]}')).toThrow(/not a diagram/)
    expect(() => readDiagramFile(JSON.stringify({ format: 'drillgram-diagram', version: 2, workspace: emptyWorkspace() }))).toThrow(/newer version/)
    expect(() => readDiagramFile(JSON.stringify({ format: 'drillgram-diagram', version: 1, workspace: { model: {} } }))).toThrow(DiagramFileError)
  })
})
