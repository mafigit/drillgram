import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, connect, dependencyMatrix, emptyWorkspace, modelTree, openView } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import type { TagLens } from '../../scene/reader'
import { boxShownAt, matrixShown, modelViewsMenu, requirementsShown, treeShown } from '../modelViews'

const NO_LENS: TagLens = { focus: [], hidden: [] }
const ALL_CLOSED = { locked: false, lens: NO_LENS, tags: false, decisions: false }

/** A shop with two containers, connected, and a customer. */
function shop(): Workspace {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Shop')
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Customer', { description: 'Buys books' })
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'Shop')
  ws = openView(ws, 'inside-Shop')
  ws = addObject(ws, 'inside-Shop', 'container', 'API', { technology: 'Go' })
  ws = addObject(ws, 'inside-Shop', 'box', 'Ideas')
  return ws
}
const tree = (ws: Workspace, filter = '') => treeShown(modelTree(ws), ws.model.objects, filter)
const matrix = (ws: Workspace, hideEmpty = false) => matrixShown(ws, dependencyMatrix(ws), hideEmpty)

describe('"Model views" (J98)', () => {
  it('offers the matrix, the graph and the tree in dialogs, the tags and the decisions in panels, each in words', () => {
    const menu = modelViewsMenu(shop(), ALL_CLOSED)
    expect(menu).toEqual({
      title: 'Model views',
      about: 'Model views: the matrix, the graph and the tree of the model, tags, decisions',
      on: false,
      entries: [
        { key: 'matrix', says: 'Dependency matrix', opens: 'dialog' },
        { key: 'graph', says: 'Model graph', opens: 'dialog' },
        { key: 'tree', says: 'Model tree', opens: 'dialog' },
        { key: 'tags', says: 'Tags and perspectives', opens: 'panel', open: false, marked: false },
        { key: 'decisions', says: 'Decisions', opens: 'panel', open: false, marked: false },
      ],
    })
  })

  it('offers "Requirements" where SysML is in use, and "New sequence diagram" where UML is, last and apart, not while locked', () => {
    const ws = shop()
    const uml: Workspace = { ...ws, views: ws.views.map((view) => ({ ...view, notation: 'umlClass' as const })) }
    const sysml: Workspace = { ...ws, views: ws.views.map((view) => ({ ...view, notation: 'sysmlGeneral' as const })) }
    const keys = (of: Workspace, locked = false) => modelViewsMenu(of, { ...ALL_CLOSED, locked }).entries.map((entry) => entry.key)
    expect(keys(sysml)).toEqual(['matrix', 'graph', 'tree', 'requirements', 'tags', 'decisions'])
    expect(keys(uml)).toEqual(['matrix', 'graph', 'tree', 'tags', 'decisions', 'sequence'])
    expect(modelViewsMenu(uml, ALL_CLOSED).entries.at(-1)).toEqual({ key: 'sequence', says: 'New sequence diagram', opens: 'form', apart: true })
    expect(modelViewsMenu(uml, ALL_CLOSED).about).toBe('Model views: the matrix, the graph and the tree of the model, tags, decisions, a new sequence diagram')
    expect(keys(uml, true)).toEqual(['matrix', 'graph', 'tree', 'tags', 'decisions'])
  })

  it('says which panel is open, and marks the tags while one of them changes what is seen', () => {
    const ws: Workspace = { ...shop(), tags: [{ id: 'team', name: 'Team', tags: [] }] }
    const tags = (told: Partial<typeof ALL_CLOSED>) => {
      const menu = modelViewsMenu(ws, { ...ALL_CLOSED, ...told })
      const { open, marked } = menu.entries.find((entry) => entry.key === 'tags')!
      return { on: menu.on, open, marked }
    }
    expect(tags({ tags: true })).toEqual({ on: true, open: true, marked: true })
    expect(tags({ lens: { focus: ['red'], hidden: [] } })).toEqual({ on: true, open: false, marked: true })
    expect(tags({ lens: { ...NO_LENS, perspective: 'team' } })).toEqual({ on: true, open: false, marked: true })
    // A perspective of a group that is gone colours nothing.
    expect(tags({ lens: { ...NO_LENS, perspective: 'gone' } })).toEqual({ on: false, open: false, marked: false })
    expect(modelViewsMenu(ws, { ...ALL_CLOSED, decisions: true })).toMatchObject({ on: true })
  })
})

describe('the model as a tree (J98)', () => {
  it('has each box as it stands in the others, with what its card says it is', () => {
    const { lines, none, title } = tree(shop())
    expect({ title, none }).toEqual({ title: 'Model tree', none: undefined })
    expect(lines).toEqual([
      {
        key: '/Shop', id: 'Shop', name: 'Shop', type: 'Software system', deployed: false, says: 'Shop [Software system]', about: 'Shop [Software system]',
        children: [
          { key: '/Shop/API', id: 'API', name: 'API', type: 'Container: Go', deployed: false, says: 'API [Container: Go]', about: 'API [Container: Go]', children: [] },
          { key: '/Shop/Ideas', id: 'Ideas', name: 'Ideas', type: 'Box', deployed: false, says: 'Ideas [Box]', about: 'Ideas [Box]', children: [] },
        ],
      },
      { key: '/Customer', id: 'Customer', name: 'Customer', type: 'Person', deployed: false, says: 'Customer [Person]', about: 'Buys books', children: [] },
    ])
  })

  it('says of a box in a node that it is deployed there, as a line of its own', () => {
    const { lines } = treeShown([{ id: 'Shop', children: [{ id: 'API', deployed: true, children: [] }, { id: 'gone', children: [] }] }], shop().model.objects, '')
    expect(lines[0]!.children).toEqual([{ key: '/Shop/API@', id: 'API', name: 'API', type: 'Container: Go', deployed: true, says: 'API [Container: Go], deployed', about: 'API [Container: Go], deployed', children: [] }])
  })

  it('keeps what says the word, and the boxes that is in', () => {
    const names = (filter: string) => tree(shop(), filter).lines.map((line) => [line.name, ...line.children.map((child) => child.name)])
    expect(names('  CONTAINER: go ')).toEqual([['Shop', 'API']])
    expect(names('software')).toEqual([['Shop']])
    expect(names('customer person')).toEqual([['Customer']])
    expect(tree(shop(), 'nowhere')).toMatchObject({ lines: [], none: 'Nothing says that.' })
    expect(tree(emptyWorkspace())).toMatchObject({ lines: [], none: 'No boxes in the model yet.' })
  })
})

describe('the dependency matrix (J88)', () => {
  it('has the boxes as rows and as columns, and in a cell how many connections go from one to the other', () => {
    const ws = connect(shop(), ROOT_VIEW_ID, 'Customer', 'Shop')
    const { title, columns, rows, none } = matrix(ws)
    expect({ title, none }).toEqual({ title: 'Dependency matrix: Overview', none: undefined })
    expect(columns).toEqual([{ id: 'Shop', name: 'Shop' }, { id: 'Customer', name: 'Customer' }])
    expect(rows).toEqual([
      { id: 'Shop', name: 'Shop', own: 0, cells: [] },
      { id: 'Customer', name: 'Customer', own: 1, cells: [{ column: 0, to: 'Shop', count: 2, says: '2 connections from Customer to Shop', title: 'Connections from Customer to Shop', lines: ['Customer to Shop', 'Customer to Shop'] }] },
    ])
    expect(matrix(shop()).rows[1]!.cells[0]!.says).toBe('1 connection from Customer to Shop')
  })

  it('hides the rows and the columns that say nothing', () => {
    const { columns, rows } = matrix(shop(), true)
    expect(columns.map(({ id }) => id)).toEqual(['Shop'])
    // The box's own column is hidden: none to tint.
    expect(rows).toEqual([{ id: 'Customer', name: 'Customer', cells: [expect.objectContaining({ column: 0 }) as unknown] }])
  })

  it('is named after the box that is open, and says where there is none', () => {
    const ws = shop()
    expect(matrixShown(ws, dependencyMatrix(ws, 'Shop'), false)).toMatchObject({ title: 'Dependency matrix: Shop', columns: [{ id: 'API' }, { id: 'Ideas' }] })
    expect(matrix(emptyWorkspace())).toMatchObject({ rows: [], none: 'No boxes here yet.' })
  })
})

describe('the requirements of the workspace (J98)', () => {
  it('are a table: an owner before what is nested in it, with what satisfies and verifies each', () => {
    let ws = shop()
    const typed: Record<string, object> = { Shop: { metaclass: 'RequirementDefinition', shortName: 'R1', doc: 'It sells.' }, API: { metaclass: 'RequirementUsage' } }
    ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'Shop')
    const [first, second] = ws.model.connections
    ws = {
      ...ws,
      model: {
        ...ws.model,
        objects: ws.model.objects.map((o) => (typed[o.id] ? { ...o, sysml: typed[o.id] as never } : o)),
        connections: [{ ...first!, sysml: { metaclass: 'Satisfy' } }, { ...second!, sysml: { metaclass: 'Satisfy' } }, { ...first!, id: 'v', sysml: { metaclass: 'Verify' } }],
      },
    }
    expect(requirementsShown(ws)).toEqual({
      title: 'Requirements',
      about: 'Every SysML requirement of the workspace with its id and text, and what satisfies and verifies it. Read-only.',
      columns: ['Id', 'Name', 'Text', 'Satisfied by', 'Verified by'],
      rows: [
        { id: 'Shop', depth: 0, shortName: 'R1', name: 'Shop', text: 'It sells.', satisfiedBy: 'Customer, Customer', verifiedBy: 'Customer', about: 'Show Shop on its diagram' },
        { id: 'API', depth: 1, shortName: '', name: 'API', text: '', satisfiedBy: '', verifiedBy: '', about: 'Show API on its diagram' },
      ],
    })
    expect(requirementsShown(shop())).toMatchObject({ rows: [], none: 'No requirements yet.' })
  })
})

describe('where a box pressed in one of them opens (J98)', () => {
  it('is the first view it stands on as itself, else the inside of the box it is in', () => {
    const ws = shop()
    expect(boxShownAt(ws, 'API')).toEqual({ view: 'inside-Shop', card: 'API' })
    expect(boxShownAt(ws, 'Shop')).toEqual({ view: ROOT_VIEW_ID, card: 'Shop' })
    const off: Workspace = { ...ws, views: ws.views.map((view) => ({ ...view, positions: {} })) }
    expect(boxShownAt(off, 'API')).toEqual({ view: 'inside-Shop', card: 'API' })
    expect(boxShownAt(off, 'Shop')).toEqual({ view: ROOT_VIEW_ID, card: 'Shop' })
    expect(boxShownAt(ws, 'gone')).toBeNull()
  })
})
