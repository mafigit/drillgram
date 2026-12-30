import { computed, inject, provide, shallowRef } from 'vue'
import type { ComputedRef, InjectionKey, ShallowRef } from 'vue'
import { undoFloor } from '@drillgram/model'
import type { ChangeAuthor, ChangeWords, CommentEvent, CommentThread, History, LogEntry, Workspace, WorkspaceEvent } from '@drillgram/model'
import { liveSharing } from '../collab/live'
import type { LiveSharing } from '../collab/live'
import type { MemberRole } from '../collab/mesh'
import { hostSharingLater, linkSharing } from '../collab/sharingArriving'
import type { HostSharing, Sharing } from '../collab/shown'
import type { GuestUnsent } from '../collab/unsent'
import { api, ApiError, browserOnly } from '../lib/api'
import type { SpaceRef, WorkspaceInfo } from '../lib/api'
import { hearGit } from '../lib/browserDatabase'
import type { Brought } from '../lib/localWorkspace'
import { coreThere } from '../lib/core'
import { openCoreLog } from '../lib/coreLog'
import type { OnCanvas } from '../lib/onCanvas'
import { storedOutbox } from '../lib/outbox'
import type { TryOut } from '../lib/tried'
import { Unsent } from '../lib/unsent'
import { vouched } from '../lib/workspaceLog'
import type { LogDeps, LogServer, OpenLog, Problem, SentEntry } from '../lib/workspaceLog'
import { loadNotices } from './useBroughtNotices'
import { useWorkspaces } from './useWorkspaces'
import { useSession } from './useSession'

export interface WorkspaceStore {
  /** The workspace at the point of the change log the editor is at. */
  workspace: ComputedRef<Workspace>
  /** The change log and where the editor is in it. */
  history: ShallowRef<History>
  /**
   * What the changes of the history did, in words, from the one at `from` up to `to`: asked for the
   * changes that are shown or said, as a log may keep a thousand and be read by nobody.
   */
  words: (from: number, to: number) => ChangeWords[]
  /** What a change would do if it were made now, seen on a view: for where a card is to go, or whether a size is taken. Nothing is made. */
  tried: TryOut
  /** What a change would be called if it were made now: for the label of several made as one. */
  wouldSay: (event: WorkspaceEvent) => string
  /**
   * The workspace with these views opened, one after the other, as the editor shows them: made the
   * first time and brought up to date with the model (`openView`). No change of it, and the same
   * object where opening adds nothing.
   */
  opened: (...views: string[]) => Workspace
  /** The one way to change the workspace: the change is applied and logged with its time; `by`: an agent's (J7). */
  dispatch: (event: WorkspaceEvent, by?: ChangeAuthor) => void
  dispatchSaved: (event: WorkspaceEvent, by?: ChangeAuthor) => Promise<boolean>
  /** What people said about the diagrams (J17), resolved ones too: no change, out of reach of undo. */
  comments: ComputedRef<readonly CommentThread[]>
  /** Says something about a diagram: shown at once and written to the log, with its time. */
  comment: (event: CommentEvent) => void
  undo: () => void
  redo: () => void
  /** Go to the workspace as it was after this many changes. */
  goTo: (position: number) => void
  goToSaved: (position: number) => Promise<boolean>
  /** Restore the workspace as it is at the cursor (J149): the changes after it are dropped from the log for good. */
  restore: () => void
  canUndo: ComputedRef<boolean>
  canRedo: ComputedRef<boolean>
  /**
   * Start over: an empty workspace and an empty change log, on the server. This is no change
   * in the log and cannot be undone. Throws when the server does not do it.
   */
  clear: () => Promise<void>
  /** Bring a workspace that this browser kept from before the server, with its change log. */
  bring: (from: Brought) => void
  /** Takes what was written to the log elsewhere (a folder changed from outside, J71). */
  pull: () => Promise<void>
  /** The entries of the log the server does not have yet, in order (J64): none in the viewer. */
  unwritten?: () => readonly LogEntry[]
  /**
   * Working on the workspace with others (collab/): to share it, or the session this browser
   * is a guest of. None in the viewer.
   */
  sharing?: Sharing
  /**
   * Its log in the core's canvas build, for a canvas that takes its pictures and its session from
   * there (lib/onCanvas.ts, #119): where the build holds that, and the log is the core's.
   */
  canvas?: OnCanvas
  /** The viewer's (J80): diagrams of a file, looked at and never changed. */
  readOnly?: boolean
  /**
   * With a server, what the signed-in user may do in the workspace (J134): a viewer looks and
   * changes nothing, an owner also empties it. None without a server: the browser's own.
   */
  role?: MemberRole
  /** With a server, the space the workspace is in when it was opened: its library of icon sets is offered (#104). */
  space?: SpaceRef | null
  /** The workspace's name, where the store knows it (the viewer). */
  name?: string
}

/** Hears what the change log has to say. `lost`: with `conflict`, `readOnly`, `takenBack` and `takenBackWithMore`, the changes that were dropped, in words; none where the log has them all. */
export type OnProblem = (problem: Problem, lost: string[]) => void

const STORE: InjectionKey<WorkspaceStore> = Symbol('workspace store')

/** The log of a workspace on the server, as the client of it talks to it (`LogServer`). */
export function serverLog(workspaceId: string): LogServer {
  const path = `/workspaces/${workspaceId}/log`
  return {
    async read(after) {
      const { head, entries } = await api.get<{ head: number; entries: SentEntry[] }>(`${path}?after=${after}`)
      return { head, entries: entries.map(vouched) }
    },
    async append(after, entries) {
      try {
        return { ok: true, head: (await api.post<{ head: number }>(path, { after, entries })).head }
      } catch (failure) {
        // The log has moved on: not an error, the answer says how far.
        if (failure instanceof ApiError && failure.status === 409 && typeof failure.data.head === 'number') return { ok: false, head: failure.data.head }
        throw failure
      }
    },
    clear: () => api.delete<{ head: number }>(path),
  }
}

/**
 * Opens a workspace: reads its change log from the server, which is the truth about it, and
 * writes every change of the editor to it. Throws when the workspace cannot be read, and
 * `CoreFailed` (lib/core.ts) when the core it opens on did not load or cannot read it.
 * `onRole`: with a server, the user's role in it changed while it is open; none: they are no
 * member any more.
 */
export async function openWorkspaceStore(workspaceId: string, onProblem: OnProblem, onRole: (role: MemberRole | undefined) => void = () => {}): Promise<WorkspaceStore> {
  return browserOnly ? openOwnStore(workspaceId, onProblem) : openLiveStore(workspaceId, onProblem, onRole)
}

/**
 * With a server, opening a workspace is being in it with everybody else who has it open (J134):
 * each browser writes its own changes to the log, and tells the others of them at once.
 */
async function openLiveStore(workspaceId: string, onProblem: OnProblem, onRole: (role: MemberRole | undefined) => void): Promise<WorkspaceStore> {
  const own = serverLog(workspaceId)
  let live: LiveSharing | undefined
  const told: LogServer = {
    ...own,
    append(after, entries) {
      live?.entries(after, entries)
      return own.append(after, entries)
    },
  }
  const [info, opened] = await Promise.all([api.get<WorkspaceInfo>(`/workspaces/${workspaceId}`), openLog(told, new Unsent(storedOutbox(workspaceId)), onProblem, signedInName())])
  live = liveSharing({
    workspace: workspaceId,
    role: info.role,
    onEntered: () => void opened.log.pull(),
    onEntries: (after, entries) => opened.log.tentative(after, entries),
    onKept: (head, entries) => {
      opened.log.received(head, entries.map(vouched))
      // What did not fit left a word in the log, and a notice (J199).
      if (entries.some((kept) => kept.git)) void loadNotices(workspaceId)
    },
    onRole,
  })
  return { ...storeOf(opened, live), role: info.role, space: info.space ?? null }
}

/** Stops hearing what git brings into the workspace that was open before. */
let deafToGit = () => {}

/** Without a server: the browser keeps the workspace, and shares it under a link (J19). */
async function openOwnStore(workspaceId: string, onProblem: OnProblem): Promise<WorkspaceStore> {
  const own = serverLog(workspaceId)

  // The browser can share the workspace: it is then the server of its log for its guests,
  // which it keeps itself, or reads from and writes to the server (in the app with one, as
  // the user who shares). What the host writes itself, the guests are told; what a guest
  // writes, the host's own editor takes.
  let sharing: HostSharing | undefined
  const told: LogServer = {
    read: own.read,
    async append(after, entries) {
      const answer = await own.append(after, entries)
      if (answer.ok) sharing?.moved(answer.head)
      return answer
    },
    async clear() {
      const answer = await own.clear()
      sharing?.moved(answer.head)
      return answer
    },
  }
  const opened = await openLog(told, new Unsent(storedOutbox(workspaceId)), onProblem)
  const { workspaces } = useWorkspaces()
  sharing = hostSharingLater({
    server: own,
    workspace: () => workspaces.value.find((known) => known.id === workspaceId)?.name ?? 'Workspace',
    pull: () => void opened.log.pull(),
  })
  // Kept in a repository (J200): what a sync brought is in the browser's log, and shows here and at the guests.
  deafToGit()
  deafToGit = hearGit((news) => {
    if (news.workspace !== workspaceId || !('brought' in news)) return
    void opened.log.pull()
    sharing?.moved(news.brought)
    void loadNotices(workspaceId)
  })
  return storeOf(opened, sharing)
}

/**
 * Opens the workspace somebody else shares under a link, as their guest. Its log is the
 * host's: read and written through the connection to the host's browser, and nothing of it is
 * kept in this one. `key`: what the link has after its "#". `ended`: the session is over.
 * `unsent`: what the page holds of a session before that broke, which goes on now, if it is the
 * same person's; `dropped` is what was not theirs to pass on, in words.
 * Throws `JoinFailed`; and before anybody is joined `CoreFailed` where the core did not load, and
 * `PartNotLoaded` where what joins did not. `left`: nobody waits for it any more, and nobody is joined.
 */
export async function openSharedStore(
  room: string,
  key: string,
  name: string,
  onProblem: OnProblem,
  ended: (why: 'bye' | 'lost') => void,
  unsent: GuestUnsent,
  left: () => boolean,
): Promise<(WorkspaceStore & { sharing: Sharing; workspaceName: string; dropped: string[] }) | undefined> {
  const [{ joinSharing }] = await Promise.all([linkSharing(), coreThere()])
  if (left()) return undefined
  const sharing = await joinSharing(room, key, name, ended)
  try {
    const dropped = unsent.joined(name)
    // What is not written yet waits on the page alone: a guest who reloads joins again, and reads again.
    const opened = await openLog(sharing.server, unsent, onProblem)
    sharing.onMoved(() => void opened.log.pull())
    return { ...storeOf(opened, sharing), sharing, workspaceName: sharing.workspace, dropped }
  } catch (failure) {
    sharing.stop()
    throw failure
  }
}

type Opened = { log: OpenLog; history: ShallowRef<History> }

/** What the server calls the signed-in user (its live room and its log, #87): their name, else their address. */
function signedInName(): string | undefined {
  const user = useSession().user.value
  return user ? user.name || user.email : undefined
}

/** Reads a log and keeps the editor's history of it up to date; on the core (#119). `unsent`: what waits to be written to it. */
async function openLog(server: LogServer, unsent: Unsent, onProblem: OnProblem, who?: string): Promise<Opened> {
  // Made before the log calls back, filled when it is open.
  const history = shallowRef<History>()
  let open: OpenLog | undefined
  const deps: LogDeps<Problem> = {
    server: unsent.server(server),
    outbox: unsent.outbox(),
    who,
    onHistory: (next) => {
      history.value = next
      const log = open
      if (log) unsent.shown(next, (from, to) => log.words(from, to))
    },
    onProblem: (problem) => onProblem(problem, unsent.lost()),
    newId: () => crypto.randomUUID(),
    wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  }
  const log = await openCoreLog(deps)
  open = log
  history.value = log.history
  return { log, history: history as ShallowRef<History> }
}

function storeOf({ log, history: now }: Opened, sharing?: Sharing): WorkspaceStore {
  return {
    workspace: computed(() => now.value.states[now.value.cursor]!),
    history: now,
    words: (from, to) => log.words(from, to),
    tried: (event, view) => log.tried(event, view),
    wouldSay: (event) => log.wouldSay(event),
    // Read, so that what is computed from it follows the history.
    opened: (...views) => (now.value, log.opened(...views)),
    dispatch: (event, by) => log.dispatch(event, new Date().toISOString(), by),
    dispatchSaved: (event, by) => log.dispatchSaved(event, new Date().toISOString(), by),
    comments: computed(() => now.value.comments),
    comment: (event) => log.comment(event, new Date().toISOString()),
    // Never before where the workspace starts: an example it was made from (J175).
    undo: () => {
      if (now.value.cursor > undoFloor(now.value)) log.goTo(now.value.cursor - 1)
    },
    redo: () => log.goTo(now.value.cursor + 1),
    goTo: (position) => log.goTo(position),
    goToSaved: (position) => log.goToSaved(position),
    restore: () => log.restore(),
    canUndo: computed(() => now.value.cursor > undoFloor(now.value)),
    canRedo: computed(() => now.value.cursor < now.value.log.length),
    clear: () => log.clear(),
    bring: (from) => log.bring(from),
    pull: () => log.pull(),
    unwritten: () => log.unwritten(),
    ...(log.canvas && { canvas: log.canvas }),
    sharing,
  }
}

/** Gives the open workspace to the editor below (pages/WorkspacePage.vue). */
export function provideWorkspaceStore(store: WorkspaceStore): void {
  provide(STORE, store)
}

/** The open workspace, where the component stands in one: the top bar stands on pages without one too. */
export function useOpenWorkspaceStore(): WorkspaceStore | undefined {
  return inject(STORE, undefined)
}

/** The open workspace and its change log. */
export function useWorkspaceStore(): WorkspaceStore {
  const store = inject(STORE)
  if (!store) throw new Error('No workspace is open: the editor stands inside pages/WorkspacePage.vue')
  return store
}
