import { ROOT_VIEW_ID, WorkspaceFileError, decisionCounts, readWorkspaceFile, writeDiagramFile, writeWorkspaceFile } from '@drillgram/model'
import type { LogEntry, View, Workspace } from '@drillgram/model'
import techIcons from 'virtual:tech-icons'
import { openCoreLog } from '../lib/coreLog'
import type { LabelSize } from '../scene/frames'
import { sceneOfParts, viewPartsOf } from '../scene/scene'
import type { SceneInput } from '../scene/scene'

// Drillgram drawn in Drillgram (J198): the C4 diagram of this repository, docs/diagram. One file is
// edited, drillgram.drillgram.json, a workspace the app and the iPad app import; `pnpm diagram`
// (scripts/own-diagram.mjs, page.ts here) writes the rest of that folder from it: viewer.json, the
// same diagrams for the viewer, and a picture of each in two themes for the README. No build of the
// app has any of this in it.

/** Where the diagram is on the web (.github/workflows/pages.yml). */
export const SITE = 'https://mafigit.github.io/drillgram/'
/** The address of a view on that site, by the id a view keeps when it is changed or named anew. */
export const linkTo = (view: string) => `${SITE}#/w/diagrams/view/${encodeURIComponent(view)}`

/** What the file that is edited holds, and how it is kept. */
export interface Source {
  name: string
  /** The day it was written, as the file says. */
  at: string
  workspace: Workspace
  /** The file as it is kept: the workspace of now as its one entry. */
  text: string
}

/** The core writes the fields of a box and of a view in an order of its own: these come first, always so, and git shows only what changed. */
const FIRST = ['id', 'kind', 'name', 'parent', 'scope', 'context', 'positions', 'connections', 'notation', 'around', 'leftOff', 'sizes']
const inOrder = <T extends object>(one: T): T => {
  const fields = new Map<string, unknown>(Object.entries(one))
  return Object.fromEntries([...new Set([...FIRST, ...fields.keys()])].filter((name) => fields.has(name)).map((name) => [name, fields.get(name)])) as T
}

/** The workspace a log is at, with every view opened, as the app shows it: by the core, on the client the app opens a workspace with. */
async function shownNow(entries: readonly LogEntry[]): Promise<Workspace> {
  const never = () => Promise.reject(new Error('An export is read and never written.'))
  const log = await openCoreLog({
    server: { read: async (after) => ({ head: entries.length, entries: entries.map((entry, i) => ({ seq: i + 1, entry })).slice(after) }), append: never, clear: never },
    outbox: { load: () => undefined, save: () => {} },
    onHistory: () => {},
    onProblem: (problem) => console.error('The export:', problem),
    newId: () => crypto.randomUUID(),
    wait: never,
  })
  const { states, cursor } = log.history
  const workspace = log.opened(...states[cursor]!.views.map((view) => view.id))
  return { ...workspace, model: { ...workspace.model, objects: workspace.model.objects.map(inOrder) }, views: workspace.views.map(inOrder) }
}

/**
 * The file that is edited, read, and as it is kept: an export of the app has every change with its
 * time and who made it, which is nobody's business here, and long. A line for each thing it says, so that
 * git shows what changed.
 */
export async function sourceOf(text: string): Promise<Source> {
  const { name, entries } = readWorkspaceFile(text)
  const workspace = await shownNow(entries)
  if (workspace.model.objects.length === 0) throw new WorkspaceFileError('This workspace is empty: there is no diagram in it.')
  const at = `${String((JSON.parse(text) as { exported?: unknown }).exported).slice(0, 10)}T00:00:00.000Z`
  const written = writeWorkspaceFile(name, [{ id: 'drillgram', type: 'change', at, event: { type: 'workspaceBrought', workspace } }], at)
  return { name, at, workspace, text: `${JSON.stringify(JSON.parse(written), null, 1)}\n` }
}

/**
 * The views there is a picture of, as the README has them: the context, then what is inside, level by level
 * down to the code, then where it runs. Not the Overview, which shows no more than the context does, nor the
 * inside of a deployment node: the node's card says what runs there.
 */
export function picturedViews(workspace: Workspace): View[] {
  const boxes = new Map(workspace.model.objects.map((object) => [object.id, object]))
  const depth = (view: View): number => {
    if (view.context !== undefined) return 0
    if (view.scope === undefined) return Infinity
    let deep = 1
    for (let id = boxes.get(view.scope)?.parent; id !== undefined; id = boxes.get(id)?.parent) deep++
    return deep
  }
  const pictured = workspace.views.filter((view) => view.id !== ROOT_VIEW_ID && boxes.get(view.scope ?? '')?.kind !== 'deploymentNode')
  return pictured.map((view) => ({ view, deep: depth(view) })).sort((a, b) => (a.deep === b.deep ? 0 : a.deep - b.deep)).map(({ view }) => view)
}

/** What the picture of a view is called: "context", "containers", "web-app", "web-app-saving-and-sharing", "on-cloudflare". */
export function pictureName(workspace: Workspace, id: string): string {
  const view = workspace.views.find((one) => one.id === id)
  if (view?.context !== undefined) return 'context'
  const scope = workspace.model.objects.find((object) => object.id === view?.scope)
  const words = [scope?.kind === 'softwareSystem' ? 'containers' : scope?.name, view?.name].filter((word) => word !== undefined).join(' ')
  if (words === '') throw new Error(`There is no picture of the view ${id}`)
  return words.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

/** The same diagrams for the viewer, which opens on the first of them. */
export const viewerFileOf = ({ name, at, workspace }: Source): string => writeDiagramFile({ name, view: picturedViews(workspace)[0]!.id, workspace }, at)

const iconTitles = new Map(techIcons.map((icon) => [icon.name, icon.title]))

/** What a view is drawn from, before its lines are laid, for a reader who hides nothing. */
export const inputOf = (workspace: Workspace, labelSize: LabelSize): SceneInput => ({
  reader: { hidden: new Set(), notesHidden: false },
  labelSize,
  routes: new Map(),
  frameRoutes: new Map(),
  decisions: decisionCounts(workspace),
  iconTitle: (name) => iconTitles.get(name) ?? name,
})

/** A view as it is drawn, its lines and its boxes, by their ids. */
export function drawnView(workspace: Workspace, id: string, input: SceneInput) {
  const parts = viewPartsOf(workspace, id, input)
  return { view: parts.view, lines: parts.lines, boxes: parts.boxes, scene: sceneOfParts(workspace, id, input, parts) }
}
