import { ROOT_VIEW_ID, findUsages, sysmlRequirements } from '@drillgram/model'
import type { DependencyMatrix, ModelObject, TreeLine, Workspace } from '@drillgram/model'
import { usesSysml } from '../lib/sysmlInUse'
import { usesUml } from '../lib/umlInUse'
import { KIND_LABEL, cardType } from '../scene/kinds'
import type { TagLens } from '../scene/reader'
import { connectionOffer } from './menus'

// "Model views" (J98): what its menu offers, and what the tree of the model, the dependency matrix (J88) and
// the grid of SysML's requirements say. The core says the same (`session_editor`,
// packages/core/src/session/model_views.rs), for the native apps. The graph is in modelGraph.ts.

export type ModelViewKey = 'matrix' | 'graph' | 'tree' | 'requirements' | 'tags' | 'decisions' | 'sequence'

/** An entry of the menu, in its words. */
export interface ModelViewEntry {
  key: ModelViewKey
  says: string
  /** What a press opens; one of a panel that is open closes it. */
  opens: 'dialog' | 'panel' | 'form'
  /** Of a panel: it is open. */
  open?: boolean
  /** Of a panel: a dot says that it is open, or that what is set in it changes what is seen. */
  marked?: boolean
  /** A line stands above it: it changes the workspace, the others look. */
  apart?: true
}

export interface ModelViewsMenu {
  title: string
  /** What the button's tooltip says. */
  about: string
  /** The button stands out: a panel is open, or what is set in one changes what is seen. */
  on: boolean
  entries: ModelViewEntry[]
}

/**
 * The menu "Model views". `tags`, `decisions`: their panel is open. SysML's requirements only where the
 * workspace uses SysML, "New sequence diagram" only where it uses UML (J117), and not while it is `locked`.
 */
export function modelViewsMenu(ws: Workspace, { locked, lens, tags, decisions }: { locked: boolean; lens: TagLens; tags: boolean; decisions: boolean }): ModelViewsMenu {
  const tagged = tags || lens.focus.length > 0 || lens.hidden.length > 0 || (ws.tags ?? []).some((group) => group.id === lens.perspective)
  const sequence = !locked && usesUml(ws)
  const dialog = (key: ModelViewKey, says: string): ModelViewEntry => ({ key, says, opens: 'dialog' })
  return {
    title: 'Model views',
    about: `Model views: the matrix, the graph and the tree of the model, tags, decisions${sequence ? ', a new sequence diagram' : ''}`,
    on: tagged || decisions,
    entries: [
      dialog('matrix', 'Dependency matrix'),
      dialog('graph', 'Model graph'),
      dialog('tree', 'Model tree'),
      ...(usesSysml(ws) ? [dialog('requirements', 'Requirements')] : []),
      { key: 'tags', says: 'Tags and perspectives', opens: 'panel', open: tags, marked: tagged },
      { key: 'decisions', says: 'Decisions', opens: 'panel', open: decisions, marked: decisions },
      ...(sequence ? [{ key: 'sequence', says: 'New sequence diagram', opens: 'form', apart: true } as const] : []),
    ],
  }
}

/** A line of the tree as it is drawn. */
export interface ShownLine {
  /** Its own among all lines: a box deployed in a node has one there too. */
  key: string
  id: string
  name: string
  /** Its kind and technology, as a card says them: "Container: Go". */
  type: string
  /** Deployed in the node above, not a part of it (J83). */
  deployed: boolean
  /** All of the line in words, for who cannot see it. */
  says: string
  /** Its tooltip: the box's description, else what it `says`. */
  about: string
  children: ShownLine[]
}

export interface TreeShown {
  title: string
  about: string
  filter: { says: string; placeholder: string }
  lines: ShownLine[]
  /** What is said where there are none. */
  none?: string
}

const typeOf = (object: ModelObject) => cardType({ kind: object.kind, external: object.external === true, technology: object.technology }) || KIND_LABEL[object.kind]

/** The model's tree (`modelTree`): of its lines those whose name or type has the word of the `filter`, or that hold one that does. */
export function treeShown(lines: readonly TreeLine[], objects: readonly ModelObject[], filter: string): TreeShown {
  const byId = new Map(objects.map((object) => [object.id, object]))
  const word = filter.trim().toLowerCase()
  const keep = (among: readonly TreeLine[], path: string): ShownLine[] =>
    among.flatMap((line) => {
      const object = byId.get(line.id)
      if (!object) return []
      const deployed = line.deployed === true
      const key = `${path}/${line.id}${deployed ? '@' : ''}`
      const children = keep(line.children, key)
      const type = typeOf(object)
      if (children.length === 0 && word !== '' && !`${object.name} ${type}`.toLowerCase().includes(word)) return []
      const says = `${object.name} [${type}]${deployed ? ', deployed' : ''}`
      return [{ key, id: line.id, name: object.name, type, deployed, says, about: object.description || says, children }]
    })
  const shown = keep(lines, '')
  return {
    title: 'Model tree',
    about: 'Every box as it stands in the others, and what is deployed in each node. Press one to open it on its diagram. Read-only.',
    filter: { says: 'Filter', placeholder: 'Filter by name, kind or technology' },
    lines: shown,
    ...(shown.length === 0 && { none: lines.length === 0 ? 'No boxes in the model yet.' : 'Nothing says that.' }),
  }
}

/** The connections from the box of a row to that of a column. */
export interface MatrixCell {
  /** The place of its column among those shown. */
  column: number
  to: string
  count: number
  says: string
  /** What a press lists: over the list, and each connection in words ("API to Database: Reads from [SQL]"), its tooltip too. */
  title: string
  lines: string[]
}

export interface MatrixShown {
  title: string
  about: string
  /** The switch over the matrix. */
  hides: string
  columns: { id: string; name: string }[]
  /** Each with the place of its `own` column, which is tinted, and its cells that are not empty, in the order of the columns. */
  rows: { id: string; name: string; own?: number; cells: MatrixCell[] }[]
  /** What is said in place of a matrix where the box has no boxes in it. */
  none?: string
}

/** A dependency matrix (`dependencyMatrix`) in words; `hideEmpty`: without the rows and the columns that have no cell. */
export function matrixShown(ws: Workspace, of: DependencyMatrix, hideEmpty: boolean): MatrixShown {
  const names = new Map(ws.model.objects.map((object) => [object.id, object.name]))
  const nameOf = (id: string) => names.get(id) ?? id
  const [from, to] = [new Set(of.cells.map((cell) => cell.from)), new Set(of.cells.map((cell) => cell.to))]
  const columns = of.boxes.filter((id) => !hideEmpty || to.has(id))
  const at = new Map(columns.map((id, i) => [id, i]))
  return {
    title: `Dependency matrix: ${of.scope === undefined ? 'Overview' : nameOf(of.scope)}`,
    about: "How many connections go from each box in a row to each box in a column, its parts' included. Read-only.",
    hides: 'Hide empty rows and columns',
    columns: columns.map((id) => ({ id, name: nameOf(id) })),
    rows: of.boxes
      .filter((id) => !hideEmpty || from.has(id))
      .map((id) => ({
        id,
        name: nameOf(id),
        ...(at.has(id) && { own: at.get(id)! }),
        cells: of.cells
          .filter((cell) => cell.from === id)
          .map((cell): MatrixCell => {
            const [count, ends] = [cell.connections.length, `from ${nameOf(id)} to ${nameOf(cell.to)}`]
            return {
              column: at.get(cell.to)!,
              to: cell.to,
              count,
              says: `${count} ${count === 1 ? 'connection' : 'connections'} ${ends}`,
              title: `Connections ${ends}`,
              lines: cell.connections.map((connection) => connectionOffer(connection, nameOf).says),
            }
          })
          .sort((a, b) => a.column - b.column),
      })),
    ...(of.boxes.length === 0 && { none: 'No boxes here yet.' }),
  }
}

/** A row of the grid of requirements, in the order of its columns. */
export interface RequirementShown {
  id: string
  /** How many requirements it is nested in: so far its name is indented. */
  depth: number
  shortName: string
  name: string
  text: string
  /** The names of what satisfies and what verifies it: "Engine, Gearbox". */
  satisfiedBy: string
  verifiedBy: string
  /** What a press on its name does. */
  about: string
}

export interface RequirementsShown {
  title: string
  about: string
  columns: string[]
  rows: RequirementShown[]
  /** What is said in place of a grid where there are none. */
  none?: string
}

const namesOf = (ends: readonly { name: string }[]) => ends.map((end) => end.name).join(', ')

/** Every requirement of the workspace (`sysmlRequirements`) as the grid shows it. */
export function requirementsShown(ws: Workspace): RequirementsShown {
  const rows = sysmlRequirements(ws).map(({ id, depth, shortName, name, text, satisfiedBy, verifiedBy }) => ({
    id,
    depth,
    shortName: shortName ?? '',
    name,
    text: text ?? '',
    satisfiedBy: namesOf(satisfiedBy),
    verifiedBy: namesOf(verifiedBy),
    about: `Show ${name} on its diagram`,
  }))
  return {
    title: 'Requirements',
    about: 'Every SysML requirement of the workspace with its id and text, and what satisfies and verifies it. Read-only.',
    columns: ['Id', 'Name', 'Text', 'Satisfied by', 'Verified by'],
    rows,
    ...(rows.length === 0 && { none: 'No requirements yet.' }),
  }
}

/**
 * Where a box pressed in the tree, the graph or the grid opens, its card selected: the first view it stands on
 * as itself (`findUsages`, J88), else the inside of the box it is in, or the Overview. `null` for no box.
 */
export function boxShownAt(ws: Workspace, id: string): { view: string; card: string } | null {
  const object = ws.model.objects.find((o) => o.id === id)
  if (!object) return null
  const at = findUsages(ws, id)?.views.find((use) => use.as === 'card')
  return { view: at?.view ?? (object.parent === undefined ? ROOT_VIEW_ID : `inside-${object.parent}`), card: id }
}
