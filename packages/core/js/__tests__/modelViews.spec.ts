// "Model views" (J98) for a native editor (#105): what `session_editor` says of the menu, of the model's tree with
// its filter, of the dependency matrix (J88) and of the grid of SysML's requirements, and where a box pressed in
// one of them opens, against what the web's dialogs show (apps/web session/modelViews.ts), as JSON text. On
// workspaces of the corpus with more said of their boxes, and on seeded ones of C4, UML and SysML (worlds.ts).
// `MODEL_VIEWS_COUNTS=<file>` writes what was compared there, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { ROOT_VIEW_ID, addObject, dependencyMatrix, emptyWorkspace, modelTree, openView, placeObject } from '@drillgram/model'
import type { Connection, ModelObject, Workspace } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { boxShownAt, matrixShown, modelViewsMenu, requirementsShown, treeShown } from '../../../../apps/web/src/session/modelViews'
import type { ShownLine } from '../../../../apps/web/src/session/modelViews'
import { firstDifference } from '../canonical'
import { among, drawnFor, seeded } from './byName'
import type { Random } from './byName'
import { one, someOf, told, workspaces } from './exportWorlds'
import { core } from './sessionWorld'
import { worldOf } from './worlds'

type Counts = Record<string, number>
const same = (ours: unknown, theirs: unknown): string | undefined =>
  JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, JSON.parse(JSON.stringify(theirs))) ?? 'the order of keys')

/** Some of the boxes requirements, in each other and in other boxes, with lines that satisfy and verify them. */
function demanding(ws: Workspace, random: Random): Workspace {
  const object = (o: ModelObject): ModelObject => {
    if (o.uml || random() < 0.4) return o
    const said = { ...(random() < 0.6 && { shortName: one(random, ['R1', 'REQ-2', 'R 3', '']) }), ...(random() < 0.6 && { doc: one(random, ['The shop shall sell.', 'Two\nlines', '', 'Größe 🚲']) }) }
    return { ...o, sysml: { metaclass: one(random, ['RequirementDefinition', 'RequirementUsage', 'RequirementUsage', 'ConcernUsage']), ...said } } as ModelObject
  }
  const line = (c: Connection): Connection => (c.uml || random() < 0.4 ? c : ({ ...c, sysml: { metaclass: one(random, ['Satisfy', 'Satisfy', 'Verify', 'Dependency']) } } as Connection))
  return { ...ws, model: { ...ws.model, objects: ws.model.objects.map(object), connections: ws.model.connections.map(line) } }
}

/** Words to filter by: of a name, of a type, both, in another case, with room around, of nothing. */
function filters(random: Random, ws: Workspace, lines: readonly ShownLine[]): string[] {
  const all = (of: readonly ShownLine[]): ShownLine[] => of.flatMap((each) => [each, ...all(each.children)])
  const shown = all(lines)
  if (shown.length === 0) return ['', 'a']
  const { name, type } = one(random, shown)
  // Whole characters, as they are typed.
  const part = (text: string, from = Math.floor(random() * [...text].length)) => [...text].slice(from, from + 1 + Math.floor(random() * 6)).join('')
  return ['', one(random, [' ', 'container', 'BOX', '\u00a0system\ufeff', ws.model.objects[0]!.name, 'İ', 'no box says this']), one(random, [part(name), part(type).toUpperCase(), ` ${name} `, `${[...name].slice(-2).join('')} ${type.slice(0, 3)}`])]
}

/** Everything of a workspace, on a few of its views, in both. */
function compared(name: string, ws: Workspace, random: Random, counts: Counts) {
  const count = (what: string, by = 1) => (counts[what] = (counts[what] ?? 0) + by)
  const handle = core.sessions.open({ base: ws })
  if (typeof handle !== 'number') return count('unported')
  const agree = (what: string, ours: unknown, theirs: unknown) => {
    const difference = same(ours, theirs)
    if (difference) expect.fail(`${name}, ${what}: ${difference}`)
  }
  try {
    // Views there are, one a box has inside that was never opened, one that is not there.
    const inside = ws.model.objects.map((o) => `inside-${o.id}`)
    const groups = (ws.tags ?? []).flatMap((group) => [group.id, ...group.tags.map((tag) => tag.id)])
    for (const asked of new Set([ROOT_VIEW_ID, one(random, ws.views).id, ...(inside.length > 0 ? [one(random, inside)] : []), ...(random() < 0.1 ? ['gone'] : [])])) {
      const locked = random() < 0.3
      const lens = { focus: random() < 0.3 ? [one(random, [...groups, 'gone'])] : [], hidden: random() < 0.2 ? [one(random, [...groups, 'gone'])] : [], ...(random() < 0.4 && { perspective: one(random, [...groups, 'gone']) }) }
      core.sessions.set(handle, { view: asked, locked, lens })
      const now = openView(ws, asked)
      const view = now.views.find((v) => v.id === asked) ?? now.views.find((v) => v.id === ROOT_VIEW_ID)!

      const [tags, decisions] = [random() < 0.3, random() < 0.3]
      const menu = modelViewsMenu(now, { locked, lens, tags, decisions })
      const ours = core.sessions.modelViews(handle, { tags, decisions })
      if ('unported' in ours) return count('unported')
      agree('the menu', ours, menu)
      count('menus')
      for (const { key, marked, open } of menu.entries) {
        if (key === 'requirements' || key === 'sequence') count(key)
        if (marked && !open) count('tagged')
      }

      const lines = modelTree(now)
      const whole = treeShown(lines, now.model.objects, '')
      for (const filter of filters(random, now, whole.lines)) {
        const tree = treeShown(lines, now.model.objects, filter)
        agree(`the tree filtered by ${JSON.stringify(filter)}`, core.sessions.modelTree(handle, { filter }), tree)
        const text = JSON.stringify(tree)
        count('trees')
        count('lines', text.split('"key":').length - 1)
        count('deployed', text.split('"deployed":true').length - 1)
        if (tree.none === 'Nothing says that.') count('nothing')
        else if (filter.trim() !== '' && tree.lines.length > 0 && text.length < JSON.stringify(whole).length) count('filtered')
      }

      const of = dependencyMatrix(now, view.scope)
      for (const hideEmpty of [false, true]) {
        const matrix = matrixShown(now, of, hideEmpty)
        agree(`the matrix${hideEmpty ? ' without what is empty' : ''}`, core.sessions.dependencyMatrix(handle, { hideEmpty }), matrix)
        count('matrices')
        if (matrix.none) count('noBoxes')
        if (view.scope !== undefined) count('inside')
        count('cells', of.cells.length)
        count('many', of.cells.filter((cell) => cell.connections.length > 1).length)
        if (hideEmpty) count('hidden', of.boxes.length - matrix.rows.length + of.boxes.length - matrix.columns.length)
      }

      const grid = requirementsShown(now)
      agree('the requirements', core.sessions.requirements(handle), grid)
      count('requirementRows', grid.rows.length)
      count('nested', grid.rows.filter((row) => row.depth > 0).length)
      count('satisfied', grid.rows.filter((row) => row.satisfiedBy !== '').length)
      count('verified', grid.rows.filter((row) => row.verifiedBy !== '').length)

      for (const id of [...someOf(random, now.model.objects).slice(0, 4).map((o) => o.id), 'gone']) {
        const at = boxShownAt(now, id)
        agree(`where ${id} opens`, core.sessions.boxShownAt(handle, id), at)
        if (at) count(now.views.some((v) => v.id === at.view && v.positions[id]) ? 'onView' : 'notDrawn')
      }
    }
  } finally {
    core.sessions.free(handle)
  }
}

function expectFloors(what: string, counts: Counts, floors: Counts) {
  if (process.env['MODEL_VIEWS_COUNTS']) appendFileSync(process.env['MODEL_VIEWS_COUNTS'], `${what}: ${JSON.stringify(counts)}\n`)
  for (const [name, floor] of Object.entries(floors)) expect(counts[name] ?? 0, `${what}: ${name}`).toBeGreaterThanOrEqual(floor)
  expect(counts['unported'], what).toBeUndefined()
  expect(core.sessions.kept()).toBe(0)
}

describe('"Model views" in a session (J98, J88, #119)', () => {
  it('say what the web’s menu and dialogs say, on workspaces of the corpus', () => {
    const counts: Counts = {}
    for (const { file, name, ws } of workspaces(1)) {
      // Few hold a deployment: those are all taken, of the others a part.
      if (!name.includes('"deploymentNode"') && !among(name, 0.15)) continue
      const random = drawnFor(`model views ${name}`)
      compared(file, random() < 0.3 ? ws : demanding(told(ws, random), random), random, counts)
    }
    expectFloors('corpus', counts, CORPUS_FLOORS)
  }, 300_000)

  it('say what the web’s say on seeded workspaces of every notation', () => {
    const counts: Counts = {}
    const random = seeded(9888)
    for (let world = 0; world < 1_500; world++) {
      const ws = worldOf(random)
      compared(`world ${world}`, random() < 0.5 ? ws : demanding(told(ws, random), random), random, counts)
    }
    expectFloors('worlds', counts, WORLD_FLOORS)
  }, 300_000)

  it('say in words that an empty workspace has none, and refuse what is no box', () => {
    const handle = core.sessions.open({ base: emptyWorkspace() }) as number
    try {
      expect(core.sessions.modelTree(handle)).toMatchObject({ title: 'Model tree', lines: [], none: 'No boxes in the model yet.' })
      expect(core.sessions.dependencyMatrix(handle)).toMatchObject({ title: 'Dependency matrix: Overview', rows: [], none: 'No boxes here yet.' })
      expect(core.sessions.requirements(handle)).toMatchObject({ rows: [], none: 'No requirements yet.' })
      expect(core.sessions.modelViews(handle)).toMatchObject({ on: false, entries: [{ key: 'matrix' }, { key: 'graph' }, { key: 'tree' }, { key: 'tags', open: false }, { key: 'decisions', open: false }] })
      expect(core.sessions.boxShownAt(handle, undefined as never)).toEqual({ refused: 'This is asked with box, its id.' })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('list what is deployed in a node among its parts, as the model has them, without its own parts', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'deploymentNode', 'Server')
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Shop')
    ws = addObject(openView(ws, 'inside-Shop'), 'inside-Shop', 'container', 'API')
    ws = addObject(openView(ws, 'inside-Server'), 'inside-Server', 'deploymentNode', 'Docker')
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Bank')
    for (const object of ['Shop', 'API', 'Bank']) ws = placeObject(ws, 'inside-Server', object, { x: 0, y: 0 })
    const handle = core.sessions.open({ base: ws }) as number
    try {
      const ours = core.sessions.modelTree(handle)
      expect(same(ours, treeShown(modelTree(openView(ws, ROOT_VIEW_ID)), ws.model.objects, ''))).toBeUndefined()
      const [server] = (ours as { lines: ShownLine[] }).lines
      expect(server!.children.map((line) => line.key)).toEqual(['/Server/Shop@', '/Server/API@', '/Server/Docker', '/Server/Bank@'])
      expect(server!.children[0]).toMatchObject({ says: 'Shop [Software system], deployed', children: [] })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('open a box where it stands as itself, though another view was opened first', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Shop')
    ws = addObject(openView(ws, 'inside-Shop'), 'inside-Shop', 'container', 'API')
    const handle = core.sessions.open({ base: ws }) as number
    try {
      expect(core.sessions.boxShownAt(handle, 'API')).toEqual({ view: 'inside-Shop', card: 'API' })
      expect(core.sessions.boxShownAt(handle, 'Shop')).toEqual({ view: ROOT_VIEW_ID, card: 'Shop' })
    } finally {
      core.sessions.free(handle)
    }
  })
})

/** Half of what ran on 2026-12-30 (MODEL_VIEWS_COUNTS=<file> writes it there). */
const CORPUS_FLOORS: Counts = { menus: 2300, requirements: 1300, sequence: 940, trees: 7000, lines: 410_000, deployed: 34, matrices: 4600, cells: 1600, many: 80, hidden: 220_000, requirementRows: 65_000, nested: 5900, satisfied: 110, verified: 63, onView: 4100, tagged: 790, filtered: 2200, noBoxes: 1700, inside: 2200, nothing: 1100, notDrawn: 43 }
const WORLD_FLOORS: Counts = { menus: 2100, requirements: 1300, tagged: 720, trees: 6300, lines: 23_000, matrices: 4200, cells: 3100, many: 360, hidden: 5900, requirementRows: 1300, nested: 270, satisfied: 160, verified: 96, onView: 3100, notDrawn: 460, filtered: 2000, inside: 1800, nothing: 1000, noBoxes: 1200, sequence: 1100 }
