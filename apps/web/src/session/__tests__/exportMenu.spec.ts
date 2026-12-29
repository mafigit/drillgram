import { applyEvent, emptyWorkspace } from '@drillgram/model'
import type { ViewNotation, Workspace, WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { exportMenu } from '../exportMenu'

// What "Export" offers (J5, J80, J117, J135, J142), in which words and under which names.

const HOME = 'landscape'
const made = (events: WorkspaceEvent[], from: Workspace = emptyWorkspace()) => events.reduce(applyEvent, from)
const shop = made([
  { type: 'objectAdded', view: HOME, kind: 'softwareSystem', name: 'Online Shop', at: { x: 0, y: 0 } },
  { type: 'objectAdded', view: HOME, kind: 'person', name: 'Customer', at: { x: 400, y: 0 } },
])
const drawnIn = (notation: ViewNotation, ws = shop) => made([{ type: 'viewNotationSet', view: HOME, notation }], ws)
const offered = (ws: Workspace, view = HOME) => exportMenu(ws, view, 'Büro').formats.map(({ format }) => format)

describe('what "Export" offers', () => {
  it('is a picture, a text, the viewer’s file and Markdown on any view', () => {
    const menu = exportMenu(shop, HOME, 'Büro & Co.')
    expect(menu.formats.map(({ label, hint, file }) => [label, hint, file])).toEqual([
      ['PNG', 'Picture, twice the size', 'overview.png'],
      ['SVG', 'Drawing, sharp at any size', 'overview.svg'],
      ['Mermaid', 'C4 as text, for Markdown', 'overview.mmd'],
      ['D2', 'Diagram as code', 'overview.d2'],
      ['Viewer', 'Read-only, in a page of your own', 'overview.json'],
      ['LLM', 'All of it as Markdown, for AI', 'buro-co.md'],
    ])
    expect(menu).toMatchObject({ says: 'Export', ready: true, again: 'Try again.' })
  })

  it('is PlantUML too on a view it is written for, XMI on every one where UML is in use, SysML v2 where SysML is', () => {
    expect(offered(drawnIn('umlClass'))).toEqual(['png', 'svg', 'mermaid', 'd2', 'plantuml', 'viewer', 'xmi', 'llm'])
    expect(offered(drawnIn('umlProfile'))).not.toContain('plantuml')
    expect(offered(drawnIn('umlProfile'))).toContain('xmi')
    expect(offered(drawnIn('sysmlGeneral'))).toEqual(['png', 'svg', 'mermaid', 'd2', 'viewer', 'sysml', 'llm'])
  })

  it('is on a flow a sequence as text, and none of the three', () => {
    const flowing = made([{ type: 'flowAdded', view: HOME, name: 'Checkout' }], drawnIn('sysmlGeneral'))
    const flow = flowing.views.find((view) => view.flow)!.id
    expect(offered(flowing, flow)).toEqual(['png', 'svg', 'mermaid', 'd2', 'viewer', 'llm'])
    expect(exportMenu(flowing, flow).formats.flatMap(({ format, hint }) => (['mermaid', 'd2'].includes(format) ? [hint] : []))).toEqual(['Sequence, for Markdown', 'Sequence as code'])
  })

  it('waits for the lines with what says how they run, and says so where they went', () => {
    const { formats } = exportMenu(drawnIn('umlClass'), HOME)
    expect(formats.filter(({ lost }) => lost !== undefined).map(({ format }) => format)).toEqual(['png', 'svg', 'xmi'])
    expect(formats[0]!.lost).toBe('The PNG file was not made: another diagram was opened while the lines of this one were being laid. Export it again.')
    expect(formats[0]!.failed).toBe('The PNG file could not be made.')
  })

  it('is ready where a card is shown', () => {
    const ids = shop.model.objects.map((object) => object.id)
    expect(exportMenu(emptyWorkspace(), HOME).ready).toBe(false)
    expect(exportMenu(shop, HOME, undefined, { hidden: new Set(ids.slice(1)) }).ready).toBe(true)
    expect(exportMenu(shop, HOME, undefined, { hidden: new Set(ids) }).ready).toBe(false)
    const noted = made([{ type: 'objectAdded', view: HOME, kind: 'box', details: { shape: 'stickyNote' }, name: 'Note', at: { x: 0, y: 0 } }])
    expect(exportMenu(noted, HOME).ready).toBe(true)
    expect(exportMenu(noted, HOME, undefined, { notesHidden: true }).ready).toBe(false)
  })
})
