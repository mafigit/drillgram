import { shallowRef } from 'vue'
import { ROOT_VIEW_ID, decisionCounts, eventView, inheritedChangeProblem } from '@drillgram/model'
import type { History, Size, Workspace } from '@drillgram/model'
import type { ArrangeRequest, ArrangeResponse, LayoutEngine } from 'tidy-layout'
import type { WorkspaceStore } from '../composables/useWorkspaceStore'
import type { IconCatalogue } from '../composables/useIconCatalogue'
import type { LabelSize, Routes } from '../scene/frames'
import { hiddenOf } from '../scene/reader'
import type { TagLens } from '../scene/reader'
import type { SceneInput } from '../scene/scene'
import type { CardText } from '../components/canvas/cardRoom'
import type { Landscapes } from '../lib/landscapes'
import type { CardRoom } from './boxes'
import type { Opened } from './places'
import type { Readers } from './readers'

// A session (#114): a workspace store, the view that is open in it and how the reader looks at
// it, with no component and no page. The editor is one; a session in memory is another
// (`openSession`), on which an agent's tools run with no tab (session/editor.ts).

export interface Session {
  store: WorkspaceStore
  /** The view asked for: the store opens it (`opened`); one that is not there is the Overview. */
  viewId: () => string
  /** Open another view: the editor's address, a session's own. */
  navigate: (viewId: string) => Promise<void>
  /** The reader's tags (J12): those focused on, hidden, and the perspective looked through. */
  lens: () => TagLens
  /** Sticky notes hidden (J69). */
  notesHidden: () => boolean
  /** Locked, or looking at the past (J66, J149): cards offer no change. */
  locked: () => boolean
}

/** What only a client has: how it measures, its layout engine, the routes it drew, other workspaces, icons. */
export interface Platform {
  /** The room a card's text needs (canvas/cardRoom.ts in the page). */
  cardRoom: CardRoom
  /** Whether a card's text shows whole in a size; none: when its room fits in it. */
  cardFits?: (card: CardText, size: Size) => boolean
  /** The size of a line's label. */
  labelSize: LabelSize
  /** The layout engine, once it has loaded. */
  engine: () => LayoutEngine | undefined
  /** The engine's arrange, off the page's thread where there is one; none: the engine's own, here. */
  arrange?: (request: ArrangeRequest, signal?: AbortSignal) => Promise<ArrangeResponse>
  /** Short lines before TALA's levels and rows when Arrange is not told (J131): the person's choice in the menu. */
  shortPaths?: () => boolean
  /** The routes the engine laid for the open view's lines and its lines to the frame; none: lines with one bend. */
  routes?: () => { routes: Routes; frameRoutes: Routes }
  /** Once those routes are where they stay; false where another view was opened meanwhile. None: they are there already. */
  linesLaid?: () => Promise<boolean>
  /** An icon's title in the icon library. */
  iconTitle?: (name: string) => string
  /** How wide an icon's picture is for its height; none said: a square. */
  iconRatio?: (name: string) => number | undefined
  /** The workspaces the user can open, but this one (J99). */
  otherWorkspaces?: () => Promise<{ id: string; name: string }[]>
  /** What those workspaces say now (J99). */
  readLandscapes?: (chosen: { workspace: string; name: string }[]) => Promise<Landscapes>
  /** How another tool's file is read: in the page's workers; none: in place (session/readers.ts). */
  readers?: Readers
  /** The custom icon sets of the workspace and its libraries (#104). */
  icons?: Pick<IconCatalogue, 'sets' | 'refresh' | 'picture' | 'details'>
}

/** A session of its own on a store: the Overview open, no tags or notes hidden. */
export function openSession(store: WorkspaceStore, viewId: string = ROOT_VIEW_ID): Session {
  const open = shallowRef(viewId)
  return {
    store,
    viewId: () => open.value,
    navigate: async (id) => {
      open.value = id
    },
    lens: () => ({ focus: [], hidden: [] }),
    notesHidden: () => false,
    locked: () => false,
  }
}

/** What each session opened last. */
const lastOpened = new WeakMap<Session, { stored: Workspace; asked: string; opened: Opened }>()

/**
 * The workspace with the session's view opened, and that view: the same object until one of them
 * changes, though opening adds to the view (a neighbour of its box, a line). A tool that waits asks
 * again to tell whether the diagram changed meanwhile.
 */
export function openedOf(session: Session): Opened {
  const stored = session.store.workspace.value
  const asked = session.viewId()
  const last = lastOpened.get(session)
  if (last?.stored === stored && last.asked === asked) return last.opened
  const workspace = session.store.opened(asked)
  const view = workspace.views.find((v) => v.id === asked) ?? workspace.views.find((v) => v.id === ROOT_VIEW_ID)!
  const opened = { workspace, view }
  lastOpened.set(session, { stored, asked, opened })
  return opened
}

/** What the open view's scene is made from (scene/scene.ts): the reader's lens, the platform's measures and routes. */
export function sceneInputOf(session: Session, platform: Platform, { workspace }: Opened): SceneInput {
  const lens = session.lens()
  const routes = platform.routes?.()
  return {
    reader: { hidden: hiddenOf(workspace, lens), notesHidden: session.notesHidden(), perspective: workspace.tags?.find((group) => group.id === lens.perspective) },
    labelSize: platform.labelSize,
    routes: routes?.routes ?? new Map(),
    frameRoutes: routes?.frameRoutes ?? new Map(),
    decisions: decisionCounts(workspace),
    iconTitle: platform.iconTitle ?? ((name) => name),
    iconRatio: platform.iconRatio,
    locked: session.locked(),
  }
}

/**
 * The store as an agent changes it (J7): each change logged as the agent's, and what a SysML part
 * has from its definition refused (J152), said in words. `refuse` holds every change back first
 * (the editor, while the person looks at the past); `after` hears of each with the history before it.
 */
export function agentStoreOf(store: WorkspaceStore, workspace: () => Workspace, hooks: { refuse?: () => void; after?: (was: History) => void } = {}): WorkspaceStore {
  const allowed = (event: Parameters<WorkspaceStore['dispatch']>[0]) => {
    hooks.refuse?.()
    const inherited = inheritedChangeProblem(workspace(), event)
    if (inherited !== undefined) throw new Error(inherited)
  }
  return {
    ...store,
    dispatch: (event) => {
      allowed(event)
      const was = store.history.value
      store.dispatch(event, 'agent')
      hooks.after?.(was)
    },
    dispatchSaved: (event) => {
      allowed(event)
      const was = store.history.value
      const saved = store.dispatchSaved(event, 'agent')
      hooks.after?.(was)
      return saved
    },
    restore: () => {
      hooks.refuse?.()
      store.restore()
    },
  }
}

/**
 * The view a move in the history goes to: that of the change undone going back, of the change
 * applied going forward; none where it stays or the view is no more.
 */
export function viewAfterTravel(store: Pick<WorkspaceStore, 'history' | 'opened'>, from: number, open: string): string | undefined {
  const history = store.history.value
  const now = history.cursor
  if (now === from) return undefined
  const entry = history.log[now < from ? now : now - 1]
  const target = entry && eventView(entry.event)
  if (target === undefined || target === open) return undefined
  return store.opened(target).views.some((v) => v.id === target) ? target : undefined
}
