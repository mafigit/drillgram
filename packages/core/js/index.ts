// The JavaScript side of the core (src/boundary.rs and src/wasm.rs are the other): requests and
// answers travel as JSON text through the WebAssembly module's memory, as the layout engine's do.
import type { Apart, BroughtNotice, CommentThread, GatheredSource, LogEntry, Point, Together, View, Workspace, WorkspaceEvent } from '@drillgram/model'
import type { ArrangeRequest, ArrangeResponse, RouteRequest, Routes, SnapPlace, SnapRequest } from '../../layout/js/index'
import type { ConstraintCheck, OclDocument, OclExpression, OclParsed, OclSyntaxError } from '@drillgram/model/ocl'
import { canvasCore, textRounds, widthsSoFar } from './canvasCore'
import { CoreError, crossingTo } from './crossing'
import type { CoreSource } from './crossing'
import { fullCanvas } from './fullCanvas'
import type { FullCanvasExports } from './fullCanvas'
import { togetherCore } from './together'
import type { TogetherExports } from './together'
import type { CanvasBox, CanvasFocus, CardDrag, CardPull, CardResized, CardStep, CardsDropped, CardsHeld, ConnectTarget, CoreCanvas, ItemDropped, ItemHeld, ItemPull, KeyAnswered, KeyOpen, KeyWhere, LineDropped, LineHeld, LinePull, LookStep, PressedKey, SameSizes, SeenAsked, SeenPlace, SelectionActs, SelectionDelete, SessionLook } from './canvas'
import type { CorePictures } from './pictures'

export { loadCanvasCore } from './canvasCore'
export { CoreError, loadSmallCore } from './crossing'
export type { CoreSource } from './crossing'
export type * from './canvas'
export type * from './pictures'

/** What the core says to an event. */
export type CoreAnswer =
  | { workspace: Workspace }
  /** The event changes nothing: the reference gives back the same workspace. */
  | { same: true }
  /** A kind of change the core does not apply yet. */
  | { unported: string }
  /** A field the core does not read yet. */
  | { odd: string }

/**
 * What entries or a saved history add up to. The states between the changes are not in it (a
 * thousand of a large workspace are more than a module holds): open or adopt it in `histories`
 * and go there.
 */
export interface CoreHistory {
  base: Workspace
  log: unknown[]
  cursor: number
  comments: unknown[]
  /** The workspace where the cursor is: `states[cursor]`. */
  workspace: Workspace
  /** `undoFloor`: the fewest changes undo leaves applied. */
  undoFloor: number
}

/** What the core makes of entries of a log, or of a saved history. */
export type HistoryAnswer =
  | { history: CoreHistory }
  /** A saved history the reference refuses (`parseHistory` throws). */
  | { refused: string }
  /** A change the core does not take, or a base it cannot tell about: it cannot say what follows. */
  | { unported: string }

/** An operation on a history the core keeps, as the model's functions of `log.ts` name them. */
export type HistoryOperation =
  | { op: 'change'; event: unknown; at: string; id: string; by?: string; who?: string }
  | { op: 'comment'; event: unknown; at: string; id: string }
  | { op: 'move'; position: number; id: string }
  | { op: 'restore'; id: string }
  | { op: 'replay'; entries: readonly unknown[] }

/**
 * What an operation did: `{}` it changed nothing, `{ entry }` it did, and wrote this entry (a
 * replay writes none); `unported` and `odd` leave the history as it was.
 */
export type OperationAnswer = { entry?: unknown } | { unported: string } | { odd: string }

/** What the editor shows of a history the core keeps. */
export interface HistoryView {
  cursor: number
  /** How many changes the log holds. */
  length: number
  /** The log from the entry asked for on. */
  log: unknown[]
  comments: unknown[]
  undoFloor: number
  /** The workspace where the editor is: `states[cursor]`. */
  workspace: Workspace
}

/**
 * Histories the core keeps in its own memory, by handle: only operations cross the boundary.
 * A handle stays until it is freed.
 */
export interface CoreHistories {
  /** `startHistory(base)`, the empty workspace without one. */
  open(base?: Workspace): number
  /** A history made without the core: its log applied again from its base. */
  adopt(history: { base: Workspace; log: readonly unknown[]; cursor: number; comments: readonly unknown[] }): number | { unported: string } | { odd: string }
  /** A copy to change, the one it came from kept. */
  fork(handle: number): number
  free(handle: number): void
  /** Changes the history in place. */
  apply(handle: number, operation: HistoryOperation): OperationAnswer
  /** What the editor shows of it, the log from its entry `from` on (all without). */
  view(handle: number, from?: number): HistoryView
  /** How many histories the core keeps. */
  kept(): number
}

/** What a change did, in words; `deleted`: of one that deletes something the person can see. */
export interface ChangeWords {
  says: string
  deleted?: string
}

/** Part of a list replaced: what stood from `from` up to `to` is now `put`. */
export interface Splice<T> {
  from: number
  to: number
  put: T[]
}

/** How a workspace came from the one shown before it: what is left out is as it was. */
export interface WorkspaceChange {
  objects?: Splice<Workspace['model']['objects'][number]>
  connections?: Splice<Workspace['model']['connections'][number]>
  views?: Splice<Workspace['views'][number]>
  /** The other fields that changed, whole. */
  set?: Partial<Workspace>
  /** The fields that are gone. */
  unset?: (keyof Workspace)[]
}

/** The history to show, as what changed since the one shown before; the first after an open: since nothing. */
export interface LogShown {
  /** Where the editor is in the log. */
  cursor: number
  /** The log: the `keep` changes after the first `drop` of the one before, then `put`. */
  log: { drop: number; keep: number; put: unknown[] }
  /** It begins from another workspace than what is kept of the log did: no state before is one of its. */
  anew?: true
  /** The comments, whole, when they changed. */
  comments?: unknown[]
  /** The workspace where the editor is, from the one shown before. */
  workspace: WorkspaceChange
}

/** What the user is to be told of the log (`Problem` of apps/web lib/workspaceLog.ts). */
export type LogProblem = 'offline' | 'signInEnded' | 'online' | 'conflict' | 'signedOut' | 'readOnly' | 'gone' | 'tooLarge' | 'takenBack' | 'takenBackWithMore'

/** What a log is held to, in bytes of UTF-8 as JSON (`LogLimits` of apps/web lib/largeChange.ts); without them, what the app is. */
export interface LogLimits {
  largest: number
  least: number
}

/** What a client has to do for a log, in the order given (docs/agents/core.md, "The log of a workspace"). */
export type LogOutput =
  /** The outbox: the first `keep` of the entries saved last, then `put`; they come after the entry numbered `after`. */
  | { do: 'save'; after: number; keep: number; put: unknown[] }
  | ({ do: 'show' } & LogShown)
  | { do: 'append'; request: number; after: number; entries: unknown[] }
  | { do: 'read'; request: number; after: number }
  | { do: 'clear'; request: number }
  | { do: 'wait'; wait: number; milliseconds: number }
  | { do: 'tell'; problem: LogProblem }
  /** An entry asked about (`confirm`) is in the server's log, or will never be. */
  | { do: 'saved'; id: string }
  | { do: 'declined'; id: string }
  /** Nothing waits to be written, or writing has stopped. */
  | { do: 'settled' }
  /** The look at what others wrote is over. */
  | { do: 'pulled' }
  /** Once all outputs are carried out: give `goOn`. `turns`: how many small tasks later the web app's own code went on. */
  | { do: 'goOn'; turns: number }
  /** The server's log holds what the core cannot apply: this log takes and writes nothing any more; what waits stays in the outbox. */
  | { do: 'unported'; why: string }

/** What a client gives a log. */
export type LogInput =
  | { do: 'change'; event: unknown; at: string; id: string; by?: string; confirm?: boolean }
  | { do: 'comment'; event: unknown; at: string; id: string }
  | { do: 'move'; position: number; id: string; confirm?: boolean }
  | { do: 'restore'; id: string }
  /** `ids`: one for where it began, one for each change and one for the place; `now` for when it says no time. */
  | { do: 'bring'; base: Workspace; log: readonly unknown[]; cursor: number; now: string; ids: readonly string[] }
  | { do: 'pull' }
  | { do: 'clear' }
  | { do: 'received'; head: number; entries: readonly unknown[] }
  | { do: 'tentative'; after: number; entries: readonly unknown[] }
  /** The answers to the requests, by their number, and a request that failed. */
  | { do: 'read'; request: number; head: number; entries: readonly unknown[] }
  | { do: 'appended'; request: number; ok: boolean; head: number }
  | { do: 'cleared'; request: number; head: number }
  | { do: 'failed'; request: number; status?: number; signInEnded?: boolean }
  | { do: 'waited'; wait: number }
  | { do: 'goOn' }

/** What an input gave: what to do, and what the log is about then. */
export interface LogAnswer {
  outputs: LogOutput[]
  /** Entries wait to be written, or are on their way. */
  writing: boolean
  /** It is looking what others wrote. */
  looking: boolean
  /** The change was not made: the reducer refuses it (`odd`), or the core does not take it. */
  odd?: string
  unported?: string
}

/** Nothing of `changed` where the core would not make the change (`odd`, `unported`), nor of `says` where it has no words for it. */
export interface TriedAnswer {
  changed?: boolean
  view?: View
  says?: string
  odd?: string
  unported?: string
}

/** Logs of workspaces the core keeps by handle (#120): state machines with no input or output of their own. */
export interface CoreLogs {
  /** A log opened with what the server's holds and what waited in the outbox (`waiting`). */
  open(start: { who?: string; head: number; entries: readonly unknown[]; waiting?: { after: number; entries: readonly unknown[] }; limits?: LogLimits }): (LogAnswer & { log: number; shown: LogShown }) | { unported: string }
  give(log: number, input: LogInput): LogAnswer
  /** The workspace after `at` changes of the history shown. */
  state(log: number, at: number): Workspace
  /** What the changes of the history shown did, in words, from the one at `from` up to `to`. */
  words(log: number, from: number, to: number): (ChangeWords | { unported: string })[]
  /**
   * What a change would do to the workspace shown, which stays as it is: with `view`, whether it
   * changes anything, and that view as it would be; with `words`, what it would be called.
   */
  tried(log: number, asked: { event: WorkspaceEvent; view?: string; words?: true }): TriedAnswer
  /** What opening these views, one after the other, adds to the workspace shown, which stays as it is. */
  opened(log: number, views: readonly string[]): { views?: Splice<View>; odd?: string; unported?: string }
  free(log: number): void
  /** How many logs the core keeps. */
  kept(): number
}

/** Those of the canvas build, which may take over a log that another core has (`WorkspaceLog.moveTo`). */
export interface CanvasLogs extends CoreLogs {
  /**
   * More of the server's log for one opened with none of it, a stretch at a time; `waiting`, what the
   * outbox held, with the last, among whose entries all after `waiting.after` are to be. The log is
   * then as `open` makes it of all at once.
   */
  fill(log: number, more: { head: number; entries: readonly unknown[]; waiting?: { after: number; entries: readonly unknown[] } }): LogAnswer | { unported: string }
}

/**
 * A step of a work the core cannot do itself (src/steps.rs): the client does it and gives what it
 * found, by the number of the work. Without `work` it is the last: what came of it.
 */
export type WorkStep = { do: string; work?: number } & Record<string, unknown>

/** What needs the client on the way: gone on with step by step. */
export interface CoreWorks {
  give(work: number, given: unknown): WorkStep
  /** Lets go of a work whose client could not do a step. */
  free(work: number): void
  /** How many works wait for their client. */
  kept(): number
}

/** Workspaces kept without a server (#120, src/keeping): js/keeping.ts is the client on top. */
export interface CoreKeeping {
  /** A request as of a server, answered from the client's database or a folder. `id`: a new one, used or not. */
  ask(request: { in: 'database' | 'folder'; method: string; path: string; body?: unknown; id: string }): WorkStep
  /** The workspace a new database starts with. */
  first(start: { now: number; id: string }): Record<string, unknown>
  /** What the text of an outbox holds; nothing for any other text. */
  outbox(text: string): { after: number; entries: unknown[] } | undefined
  /** What the file of a workspace of this name is called (`workspaceFileName`). */
  fileName(name: string): string
  /** The file of a workspace, written `at` (`writeWorkspaceFile`). */
  file(name: string, entries: readonly unknown[], at: string): string
  /** The workspaces of the database copied into a folder; `open`: the one that is open. */
  copy(start: { open?: string }): WorkStep
  /** The lists of Home (lib/homeLists.ts). */
  home(request: { op: string } & Record<string, unknown>): WorkStep
}

/** A STUN or TURN server, as the room names it. */
export type IceServer = { urls: string | string[]; username?: string; credential?: string }

/** What a room is opened as (#120, src/room). `now`: the client's clock, in milliseconds. */
export type RoomOpening =
  | { as: 'live'; now: number; role?: string }
  | { as: 'host'; now: number; room: string; secret: string; name: string; workspace: string }
  | { as: 'guest'; now: number; room: string; name: string; key: boolean }

/** What a client tells a room: what happened to a socket, a direct connection or a wait, and what its user does. */
export type RoomInput =
  | { do: 'dialled'; socket: number }
  | { do: 'heard'; socket: number; text: string }
  | { do: 'hungUp'; socket: number; code?: number }
  | { do: 'unsealed'; way: number; piece: number; text: string | null }
  | { do: 'signal'; way: number; data: unknown }
  | { do: 'connected' | 'noWay' | 'disconnected'; way: number }
  | { do: 'arrived'; way: number; text: string }
  | { do: 'waited'; wait: number }
  | { do: 'point'; at?: unknown }
  | { do: 'select'; selection?: unknown }
  | { do: 'entries'; after: number; entries: readonly unknown[] }
  | { do: 'moved'; head: number }
  | { do: 'answered'; request: number; data: unknown }
  | { do: 'refused'; request: number; status?: number }
  | { do: 'read'; request: number; after: number }
  | { do: 'append'; request: number; after: number; entries: readonly unknown[] }
  | { do: 'clear'; request: number }
  | { do: 'stop' }

/** What a room has its client do, in order. */
export type RoomOutput =
  | { do: 'dial'; socket: number; room?: string; within?: number; word: string; every: number }
  | { do: 'send'; socket: number; message: { type: string; to?: string; data?: unknown } & Record<string, unknown>; seal?: true }
  | { do: 'hangUp'; socket: number }
  | { do: 'unseal'; way: number; piece: number; data: string }
  | { do: 'connect'; way: number; offers: boolean; ice: IceServer[]; within: number }
  | { do: 'signalled'; way: number; data: unknown }
  | { do: 'say'; way: number; frames: string[] }
  | { do: 'disconnect'; way: number }
  | { do: 'wait'; wait: number; milliseconds: number }
  | { do: 'state'; state: 'off' | 'starting' | 'on' }
  | { do: 'people'; people: unknown[]; you: string }
  | { do: 'pointer' | 'selection'; from: string; at?: unknown }
  | { do: 'nobody' }
  | { do: 'entries'; after: number; entries: unknown[] }
  | { do: 'kept'; head: number; entries: unknown[] }
  | { do: 'role'; role?: string }
  | { do: 'entered' }
  | { do: 'read'; request: number; after: number }
  | { do: 'append'; request: number; after: number; entries: unknown[] }
  | { do: 'wrote' | 'moved' }
  | { do: 'joined'; workspace: string; you: string }
  | { do: 'answered'; request: number; data: unknown }
  | { do: 'refused'; request: number; status: number }
  | { do: 'failed' | 'ended' | 'odd' | 'unported'; why: string }
  | { do: 'gaveUp'; why: 'silent' | 'broke' }

/** Working together (#120, src/room): js/room.ts is the client on top. */
export interface CoreRooms {
  open(opening: RoomOpening): { room: number; outputs: RoomOutput[] }
  give(room: number, now: number, input: RoomInput): { outputs: RoomOutput[] }
  /** Of a room by account: this client's seat, and whom it talks to directly and through the room. */
  ways(room: number): { seat: string; direct: string[]; relayed: string[] }
  /** Lets go of a room; what it had open is the client's to close. */
  free(room: number): void
  /** How many rooms are open. */
  kept(): number
  /** The room for the handshake: somebody said something (`onMessage`, a work). */
  heard(told: { room: string; seats: readonly unknown[]; from: unknown; text: string }): WorkStep
  /** A rule that needs neither room nor step, by its `op`. */
  rule(asked: { op: string } & Record<string, unknown>): unknown
}

/**
 * The layout engine linked into the core (`packages/layout`): what its own module answers, to the
 * last bit; `{unported}` for more than the core asks it for (src/layout.rs says how much and why).
 */
export interface CoreLayout {
  snap(request: SnapRequest): SnapPlace | { unported: string }
  route(request: RouteRequest): Routes | { unported: string }
  arrange(request: ArrangeRequest): ArrangeResponse | { unported: string }
}

/**
 * What every build of the core answers, the small one too (`loadSmallCore`): events applied,
 * histories, a workspace's log, its files and the way between its views.
 */
export interface SmallCore {
  /** The workspace after an event. `request` may be the JSON text of `{ workspace, event }` already. */
  apply(request: { workspace: Workspace; event: WorkspaceEvent } | string): CoreAnswer
  /** A workspace read and written again: what the core keeps of it, as text. */
  roundtrip(workspace: Workspace | string): string
  /** The kinds of event the core applies. */
  ported(): string[]
  /** What entries of a log add up to (`replay`), from the history started at `base`, or the empty one. */
  replay(request: { base?: Workspace; entries: readonly unknown[] } | string): HistoryAnswer
  /**
   * What the workspace a log adds up to now gives a landscape (`landscapeOf`, J99): its people and
   * software systems, and what connects them. `workspace` and `name` are the ones it goes by there.
   */
  landscapeOf(request: { base?: Workspace; entries: readonly unknown[]; workspace: string; name: string } | string): { source: GatheredSource } | { unported: string }
  /** A saved history read, its log replayed (`parseHistory`). */
  parseHistory(text: string): HistoryAnswer
  /** What opens when a box is opened from a view (`drillDown`, #115). */
  drillDown(request: { workspace: unknown; view: string; box: string }): DrillAnswer
  /** The trail from the Overview down to a view (`breadcrumb`, #115). */
  breadcrumb(request: { workspace: unknown; view: string }): Crumb[]
  /** A workspace's file read (`readWorkspaceFile`, #115): its name and its entries since the last clear. */
  readWorkspaceFile(text: string): WorkspaceFileAnswer
  /**
   * What a change did, in words (`describeEvent`), and for one that deletes what the chip with its
   * Undo says (`deletedText`). `workspace`: the one it applied to; `request` may be its JSON text.
   */
  words(request: { workspace: Workspace; event: WorkspaceEvent } | string): ChangeWords | { unported: string }
  histories: CoreHistories
  /** The client of a workspace's log on the server (`WorkspaceLog`, #120); js/workspaceLog.ts is its class on top. */
  logs: CoreLogs
}

/**
 * What the canvas build answers (`loadCanvasCore`): what the small one does, and what a page needs
 * to draw a diagram and to edit on it, all in one core's memory.
 */
export interface CanvasCore extends SmallCore {
  /** Hears of it when the core breaks (a trap): at once, once, and it is asked nothing more. Gives what stops hearing. */
  onBroken(hear: () => void): () => void
  logs: CanvasLogs
  /** Pictures the core keeps by handle (#119): what became of one after a change, by id, and the pieces of a part of it. */
  pictures: Omit<CorePictures, 'hit'>
  /** What the core measures text in, for a client that measures what none of its fonts draws. */
  text: Pick<CoreText, 'roles'>
  /** Sessions the core keeps by handle (#119): a history, the open view, the reader's lens, the camera and the selection. */
  sessions: CanvasSessions
  /** The one of the canvas's pure rules a page asks: the others it has itself (`Core`). */
  canvas: Pick<CoreCanvas<ClientMeasure>, 'edgePan'>
}

/** What the full build answers. */
export interface Core extends CanvasCore {
  pictures: CorePictures
  /** Text measured, broken and cut with the core's fonts, and the room of cards (#116, slice 5). */
  text: CoreText
  /** The canvas's pure rules (#119): fits, what a selection lights, labels far out, the bar over a card. */
  canvas: CoreCanvas<ClientMeasure>
  /**
   * Two logs of one workspace that went apart, brought together, or the entry that does not fit and
   * why (`bringTogether` of `@drillgram/model`, which says what to hand in and what to do with the
   * answer); `{unported}` for a log with a change the core does not apply yet.
   */
  bringTogether(first: readonly LogEntry[], second: readonly LogEntry[], synced?: readonly LogEntry[]): Together | Apart | { unported: string }
  /** What a person is told of that, in words (`broughtNotice`); nothing where there is nothing to tell. `second`: the log handed in as that; `own`: the reader made it. */
  broughtNotice(second: readonly LogEntry[], together: Together, own?: boolean): BroughtNotice | undefined
  /**
   * A workspace's whole log as a file, version 2 (`writeLogFile`, `readLogFile` of `@drillgram/model`):
   * the same log is the same text, whichever client wrote it. Refused in the reference's words.
   */
  logFile: {
    write(name: string, entries: readonly LogEntry[]): { text: string } | { refused: string } | { unported: string }
    read(text: string): WorkspaceFileAnswer
  }
  /** Workspaces kept without a server (`browserServer`, `folderServer`, #120); js/keeping.ts has them on top. */
  keeping: CoreKeeping
  /** Working together: who is told what, and which way (`liveSharing`, `hostSharing`, `joinSharing`, the room; #120); js/room.ts has them on top. */
  rooms: CoreRooms
  /** The works that wait for their client's next step. */
  works: CoreWorks
  /** The outline of a box of a shape at a size (`boxShape`, apps/web shapes.ts, #116); nothing for a shape it does not know. */
  boxShape(shape: string, width: number, height: number): ShapeDrawing | undefined
  /**
   * What a view shows (`sceneOfView`, apps/web scene.ts, #116), the view opened first; `{unported}`
   * for a view the core does not draw yet. With `measure: 'core'` the core measures its labels
   * itself and asks `measure` for the runs no font of it draws, in rounds; without `measure` it
   * answers `{needs}` where it lacks widths, for the caller to ask again with `widths`.
   */
  sceneOfView(request: SceneRequest, measure?: ClientMeasure): unknown
  /** The lines a view shows (`linesOfView`, apps/web scene/lines.ts, #116), `workspace` with the view opened; throws for a view that is not there. */
  linesOfView(workspace: unknown, view: string, hidden: readonly string[]): ViewLine[]
  /**
   * How a view is drawn (`displayListOf`, apps/web scene/drawing.ts, #116 slice 6): the scene of the
   * view, as `sceneOfView` gives it, drawn with its text measured as `measure` says and the icons
   * the reader has pictures of; `{unported}` for what the core does not draw yet.
   */
  displayListOf(request: DisplayRequest, measure?: ClientMeasure): unknown
  /**
   * The view as a live canvas paints it (`pictureOfView`, apps/web scene/picture.ts, #119): the
   * items of what each thing of the view draws, with its id, its name and the room it takes; asked
   * as `displayListOf` is, `input.iconTitles` for the titles of its icons and `input.iconRatios` for
   * their proportions; `{unported}` likewise.
   */
  pictureOf(request: DisplayRequest, measure?: ClientMeasure): unknown
  /** A card's Markdown read, as blocks (`textBlocks`, apps/web lib/markdown.ts). */
  textBlocks(text: string): unknown[]
  /** A card's Markdown text as the plain lines a picture draws (`plainLines`, apps/web lib/markdown.ts). */
  plainLines(text: string): string[]
  /** Which details a box of a kind takes (`kindDetails`, #105); `{refused}` for what is no kind. */
  kindDetails(kind: string): KindDetails | { refused: string }
  /**
   * The model's graph laid out (J98; `forceLayout` of the model and `graphEdgeEnds`, apps/web export/graphSvg.ts):
   * `sessions.modelGraph` says what to ask. The middle of each node and the ends of each link's line on the outlines of
   * its boxes, `null` for a link to no node, both in the order asked. The same graph and `seed` give the same places.
   * It asks no session and takes long for a large model: not on the thread the canvas is on.
   */
  graphLayout(graph: GraphAsked): GraphLaid
  /**
   * The lines of a view laid (#112; apps/web lib/lineRouter.ts `layLines`): `sessions.linesAsked` says what to ask, and
   * `sessions.set` takes the answer as its platform's. Twice where they take the frame of the opened box further. A
   * line the engine finds no way for is not among them and runs with one bend. It asks no session and takes seconds
   * for a large diagram: not on the thread the canvas is on. `{unported}` beyond what the core asks the engine for.
   */
  linesLaid(asked: LinesAsked): LinesLaid | { unported: string }
  /**
   * What "Delete" on cards of a view takes with it (`deletionImpact`) and its words (`impactText`),
   * `workspace` with the view opened; `{unported}` where the core does not take them off yet.
   */
  deletionImpact(request: { workspace: unknown; view: string; objects: readonly string[] }): { impact: DeletionImpact; text?: string } | { unported: string }
  /** A delete's impact in words, for `cards` cards (`impactText`); null where it takes nothing. */
  impactText(impact: DeletionImpact, cards: number): string | null
  /** Where cards go and lines run (#119): the layout engine, for a client with none of its own. */
  layout: CoreLayout
  /** OCL read, evaluated and checked (`@drillgram/model/ocl`, #119 slice 3d), to be compared on its own. */
  ocl: CoreOcl
  /** Sessions the core keeps by handle (#119): a history, the open view, the reader's lens, and the agent's tools run on them. */
  sessions: CoreSessions
  /** The steps of the courses, one at a time: what a lesson asks beside the agent's tools (#119). */
  courses: CoreCourses
  /** SysML v2's textual notation, read as the model's `sysml-text` entry reads it (#119). */
  sysml: CoreSysml
  /** Texts of other tools read as the import reads them (#119): Mermaid's, PlantUML's, D2, Docker Compose, Excalidraw's drawings and draw.io's diagrams so far. */
  imports: CoreImports
  /** The catalogue of examples (J90), and the small picture of a workspace. */
  examples: CoreExamples
}

/** The small picture of a workspace's Overview (`Preview`, apps/web lib/previews.ts, J160): a box for each card (x, y, width, height), a line from middle to middle (x, y, x, y). */
export interface WorkspacePreview {
  width: number
  height: number
  boxes: [number, number, number, number][]
  lines: [number, number, number, number][]
}

/** That picture and the part of the plane it is drawn in; neither where nothing is on the Overview. */
export interface Pictured {
  preview?: WorkspacePreview
  frame?: { x: number; y: number; width: number; height: number }
}

/** An example as the catalogue shows it (`CatalogueExample`, apps/web lib/exampleCatalogue.ts). */
export interface ExampleOffered extends Pictured {
  /** What the tool `load_example` calls it. */
  id: string
  name: string
  /** What it shows, in a sentence; and in a few words. */
  about: string
  brief: string
  /** The one a change log keeps when it loads it (`exampleLoaded`). */
  edition: number
  /** The names of its views of the Overview, the first one first. */
  views: string[]
  /** Six of its icons at most, by their ids in the app's library. */
  icons: string[]
  /** What is written of its views, what its picture and its button are called. */
  says: { views: string; preview: string; add: string }
}

export interface CoreExamples {
  /** The catalogue in its order, a section for each kind of drawing (src/catalogue.rs). Builds every example. */
  catalogue(): { group: string; examples: ExampleOffered[] }[]
  /** The small picture of any workspace's Overview. */
  preview(workspace: Workspace): Pictured
}

/** A format "Import" offers (apps/web lib/importFormats.ts). */
export interface ImportFormatOffered {
  /** What the tools and `readAs` call it; `sysml` is brought in by the tool `import_sysml`, the others by `import_diagram`. */
  id: string
  name: string
  /** The menu's group. */
  group: string
  hint: string
  /** The endings of its files, each with its dot. */
  accept: string[]
  /** What stands in the empty field. */
  example: string
}

export interface CoreImports {
  /** The formats "Import" offers, in the order of the web's menu (J162; src/import/menu.rs, as the three below). */
  formats(): ImportFormatOffered[]
  /**
   * What becomes of files picked in the dialog of SysML v2, or of a folder's, by their paths (J150):
   * the places of those `read` as one model, in that order; the one that goes into the `field`, where
   * one is picked alone; or why there is nothing to read.
   */
  sysmlFiles(names: readonly string[], folder: boolean): { read: number[] } | { field: number } | { refused: string }
  /**
   * The format the dialog reads a text `as`, whichever was chosen, and that one's `name`, which the
   * report says ("Imported from PlantUML"). `refused`: the dialog says this at the field, for what the
   * text is; the tool is not asked then. Else the tool is, with `as`.
   */
  readAs(format: string, text: string): { as: string; name: string; refused?: string } | { unported: string }
  /** What the field says where SysML v2 did not come in (J153, J175), of what the tool `said` and the `text`; without one, of files. `name`: of a text named in place of the field (`shown`); `file`: the text is a named file's, which is what is to be mended. */
  sysmlRefused(said: string, text?: string, name?: string, file?: boolean): string
  /** Whether a text read for the field goes into it, or is named in its place with its size (J197): a `file` by its name and bytes on disk, else a paste. */
  shown(text: string, file?: { name: string; bytes: number }): { field: true } | { named: { says: string; list: string; name: string; size: string } }
  /** The most UTF-16 units `shown` puts into the field: a paste over the whole field is held against it before it is laid out. */
  fieldAtMost(): number
  /** What a refusal of a text named in place of the field says: its line by the text's name. */
  named(said: string, name: string): string
  /**
   * What the tool `import_diagram` makes of a text named as a format (`readDiagramText`, and
   * `readPlantUml` for a text named `plantuml` or that opens with `@start…`): the diagram as
   * `diagramImported` takes it, the language it was read as (a text named `d2` that is Mermaid's or
   * PlantUML's is read as that), each thing that is left out or read as something else, and what the
   * tool says of it (`textReportText`); or why not, in the reference's words. `{unported}` for a
   * language the core does not read yet, and where the reference's answer depends on its engine.
   *
   * A drawing of Excalidraw's or a diagram of draw.io's, named so or as any other format, answers the
   * same way (`readExcalidraw`, `readDrawio`): `from` is `Excalidraw` or `draw.io`, `report` the
   * words of its own report, and `left` its parts, which the reference counts by kind and says only
   * there. Pictures a file holds come in the diagram; what is given by an address is never asked for.
   */
  read(format: string, text: string): { read: { diagram: unknown; from: string; left: string[]; report: string } } | { refused: string } | { unported: string }
  /**
   * XMI read (`readXmiDiagram`), as the tool `import_diagram` reads the format `xmi`: an answer of its
   * own, the reference's `XmiRead` whole, for it says where the boxes stood and counts what it left
   * out, with the words of its report (`xmiReportText`). `interaction`: the file's interaction, for an
   * open sequence diagram. Where the file is no XML, the refusal opens with its line.
   */
  xmi(text: string, interaction: boolean): { read: XmiRead; words: string } | { refused: string } | { unported: string }
  /**
   * The text of the draw.io file a `.drawio.png` carries (`drawioOfPng`), for `read('drawio', …)`, or
   * why there is none. The PNG's bytes go across as they are: as text they would be a third larger.
   */
  drawioOfPng(png: Uint8Array): { read: string } | { refused: string } | { unported: string }
  /** An XML document as its tree (`parseXml` of `uml/xmiDom.ts`), as the readers of draw.io and XMI take it, or why it is none, with the line where the reference names one: to be compared on its own. */
  xml(text: string): { read: XmlElement } | { refused: string; line?: number } | { unported: string }
}

/** What reading XMI gives (`XmiRead` of the model). */
export interface XmiRead {
  diagram: unknown
  /** Where the boxes on the diagram stood, by their ids in it; and those inside another box. */
  places: Record<string, XmiPlace>
  inside?: Record<string, XmiPlace>
  report: {
    flavour: string
    elements: number
    relationships: number
    messages?: number
    layout: 'umldi' | 'tool' | 'none'
    notes: { count: number; what: string; how: string }[]
  }
}
export interface XmiPlace {
  x: number
  y: number
  width?: number
  height?: number
}

/** An element of an XML document (`XmiElement`), without the way up. */
export interface XmlElement {
  ns: string
  local: string
  attributes: Record<string, string>
  children: XmlElement[]
  text: string
  id?: string
  type?: string
  idref?: string
}

/** Where a SysML text does not read (`SysmlSyntaxError`): line and column from 1, the offset from 0, in UTF-16 code units. */
export interface SysmlUnread {
  message: string
  line: number
  column: number
  offset: number
}

/** SysML v2 text in the core: read, its filters evaluated, a view's edit worked out. `{unported}` where the reference's answer depends on how deep its engine's stack goes. */
export interface CoreSysml {
  /**
   * `parseSysml`: the tree (a token `[kind, offset, text]`, a node `{kind, offset, end, children, element?}`),
   * printed again, and every element with what its names resolve to.
   */
  read(text: string, kerml?: boolean): { tree: unknown; printed: string; elements: unknown[] } | { refused: SysmlUnread } | { unported: string }
  /**
   * What filters say of every element of a text, a verdict each (kept or not, or why it is
   * undecided): those given apart (null for one that does not read) and those written in the text.
   */
  judge(text: string, filters: readonly string[], kerml?: boolean): { apart: ((boolean | string)[] | null)[]; own: (boolean | string)[][] } | { refused: SysmlUnread } | { unported: string }
  /**
   * Texts read for the import (`readSysmlDiagram`, or `readSysmlFiles` for a folder's files as one
   * model), the views' filters finding names in the workspace's other texts (`context`) too: the
   * diagram, where the text's layout places its boxes, how many members it keeps as text, and the
   * headers' lines it left out, in words; or why not, in the words of the web app's worker (`sysmlProblemText`).
   */
  diagram(from: string | readonly { name: string; text: string }[], context?: readonly string[]): { read: { diagram: unknown; places: Record<string, unknown>; kept: number; leftOut: string[] } } | { refused: string } | { unported: string }
  /** What an edit of a SysML view says (`sysmlViewChangeProblem`, `sysmlViewFiltered`), as the web app's worker answers it. */
  viewEdit(workspace: unknown, view: string, change: unknown): { problem?: { field: string; problem: string }; filtered?: { shown: string[]; undecided?: unknown[] } } | { unported: string }
}

/** What OCL gives of one expression: its value as the hints print it, and whether it is true, or why that is undecided (`oclTruth`). */
export type OclAnswer =
  | { value: string; truth: boolean }
  | { value: string; truth: 'undecided'; reason: string }
  /** It does not parse: where and why. */
  | { error: OclSyntaxError }
  /** The core does not work it out: deeper or longer than it goes (src/ocl/limits.rs). */
  | { unported: string }

/** One expression to evaluate with an object or a box of the workspace as `self`; `null` without one. */
export interface OclAsk {
  expression: string
  self?: string
}

/** OCL in the core, beside the reference's `parseOcl`, `parseOclExpression`, `checkConstraints` and `evaluateOcl`. */
export interface CoreOcl {
  parse(text: string): OclParsed<OclDocument> | { unported: string }
  parseExpression(text: string): OclParsed<OclExpression> | { unported: string }
  /** Every constraint of a workspace checked. */
  check(workspace: unknown): ConstraintCheck[] | { unported: string }
  /** Expressions evaluated in a world of a workspace: its objects (`instanceWorld`) or its boxes (`elementWorld`). */
  evaluate(workspace: unknown, world: 'instances' | 'elements', asks: readonly OclAsk[]): OclAnswer[]
}

/** How the reader looks at the tags (J12, apps/web scene/reader.ts `TagLens`): focused, hidden, the perspective's group. */
export interface SessionLens {
  focus: readonly string[]
  hidden: readonly string[]
  perspective?: string
}

/** A face of the page's fonts an SVG may carry (export/fonts.ts): its family, CSS name, weight, `unicode-range` and the client's URL of its file. */
export interface SvgFace {
  family: 'sans' | 'mono'
  name: string
  weight: number
  range: string
  url: string
}

/**
 * What only a client has, given to a session (#119): the routes its engine laid for the open view,
 * the titles of icons in its library, the pictures of icons and the faces of its fonts for SVG.
 * Each given replaces what was given before; one left out stays.
 */
export interface SessionPlatform {
  routes?: SceneRequestInput['routes']
  frameRoutes?: SceneRequestInput['frameRoutes']
  iconTitles?: Record<string, string>
  /** How wide the pictures of icons are for their height; one not in it is a square. */
  iconRatios?: Record<string, number>
  /** The pictures of icons, by name, as `data:` URLs; an icon without one is left out of an SVG. */
  icons?: Record<string, string>
  faces?: readonly SvgFace[]
}

/** What a session is set to; what is left out stays as it is. */
export interface SessionSettings {
  /** The view asked for; one that is not there is the Overview's. */
  view?: string
  lens?: SessionLens
  /** Sticky notes hidden (J69). */
  notesHidden?: boolean
  /** Locked, or looking at the past (J66, J149). */
  locked?: boolean
  /** The changes are a person's, not an agent's: a native editor's (#105). */
  person?: boolean
  /** What the workspace is called, which is the client's to know: its exports say it. Until it is told, the open view's title. */
  name?: string
  platform?: SessionPlatform
}

/** What a client shows around a session's open view (`session_shown`). */
export interface SessionShown extends SessionLook {
  /** The history's workspace with the view opened in it, as `drillDown` leaves it. */
  workspace: Workspace
  /** The view opened: the one asked for, or the Overview where that is not there. */
  view: string
  /** The diagram's type and scope (J93), "Container View: Online Shop". */
  title: string
  /** The view's short title, "Online Shop". */
  name: string
  /** The way from the Overview down to it: every box it is inside. */
  breadcrumb: Crumb[]
  lens: SessionLens
  notesHidden: boolean
  locked: boolean
  /** The boxes the reader's tags leave out, in the workspace's order. */
  hidden: string[]
}

/** What a session holds now: its view, its history's place, log and comments, the workspace where it is. */
export interface SessionState {
  view: string
  cursor: number
  length: number
  /** The log from the entry asked for on. */
  log: unknown[]
  comments: unknown[]
  undoFloor: number
  workspace: Workspace
}

/**
 * What a tool said (`runAgentTool` on a `sessionEditor`): its answer, or the words it threw
 * (`refused`); `unported` for a tool, or a case of one, the core does not run yet; `needs` the
 * widths of runs no font of the core draws, where no client was given to measure them; `wants`
 * what only the client has beside the workspace, to be given with the next ask (`ToolOptions`).
 * After `needs` and `wants` the session is as it was.
 */
export type ToolAnswer = ({ answer: Record<string, unknown> } | { refused: string }) & { tutorials?: TutorialsTold } | { unported: string } | { needs: [TextRole, string][] } | { wants: ToolWant[] }

/** A bookmark of a course as the client keeps it (`Bookmark`, apps/web tutorials/bookmark.ts). */
export type CourseBookmark = Record<string, unknown>

/** What only a client has of the courses, as it is when a tool of the tutorials is called. */
export interface ClientTutorials {
  /** The open workspace's id. */
  workspace: string
  /** The bookmark kept of each course, by its id. */
  bookmarks: Record<string, unknown>
  /** The panel open beside the canvas, when one is. */
  panel?: string
  /** The preview of colour vision, when there is one. */
  preview?: string
}

/**
 * What a tool of the tutorials leaves its client to do, with its answer and with a refusal: the
 * bookmark to keep, in the place of its course's one before; the view the session is at now; the
 * panel to open (`none`: close it); the preview to turn on (`none`: off); the diagram to show whole.
 */
export interface TutorialsTold {
  bookmark?: CourseBookmark
  view?: string
  panel?: string
  preview?: string
  fit?: boolean
}

/** What a tool wants of its client, one thing at a time: `toolLater` asks a `ToolClient` for it. */
export type ToolWant =
  /** The user's other workspaces (`gather_workspaces`): `workspaces`. */
  | { want: 'workspaces' }
  /** What these say now, their people and software systems (`landscapeOf`): `landscapes`. */
  | { want: 'landscapes'; chosen: { workspace: string; name: string }[] }
  /** The app's own icons: `appIcons`, asked for once, then kept by the core for every session. */
  | { want: 'appIcons' }
  /** The sets of custom icons in the client's libraries as they are now: `iconSets`. */
  | { want: 'iconSets' }
  /** The picture of an icon of a library: `iconPictures`, by its whole name. */
  | { want: 'iconPicture'; place: 'browser' | 'space'; prefix: string; name: string }
  /** The learner's way through the courses, and what is open: `tutorials`. */
  | { want: 'tutorials' }
  /** The course file (courses.ts): `courses`, asked for once, then kept by the core for every session. */
  | { want: 'courses' }
  /** Whether the user's own Arrange keeps lines short (J131), where `arrange_diagram` is not told: `shortPaths`. */
  | { want: 'shortPaths' }

/** An icon of the app's own library, in the order the library lists them. */
export interface AppIcon {
  name: string
  title: string
  set: string
  licence: string
}

/** The sets of a library of custom icons (`LibrarySet` of apps/web lib/iconLibrary.ts), with the names of their icons. */
export interface IconLibrarySets {
  place: 'browser' | 'space'
  sets: readonly { prefix: string; name: string; licence: string; author?: string; names: readonly string[] }[]
}

/**
 * What a client gives a tool besides its arguments: its clock, its day and fresh ids; and, where
 * the tool said it wants them, its other workspaces, what they say, its icons.
 */
export interface ToolOptions {
  at?: string
  day?: string
  ids?: readonly string[]
  workspaces?: readonly { id: string; name: string }[]
  /** `readLandscapes`: what the workspaces chosen say now, and the names of those that could not be read; `later`: for a change of a later version. */
  landscapes?: { sources: readonly unknown[]; unread: readonly string[]; later?: readonly string[] }
  /** The app's icons; the core keeps the ones given last. */
  appIcons?: readonly AppIcon[]
  /** The client's libraries, this browser's first; null where it has no custom icons at all. */
  iconSets?: readonly IconLibrarySets[] | null
  /** The pictures wanted, by the icon's whole name (`prefix:name`); null for one that is gone. */
  iconPictures?: Record<string, string | null>
  /** The learner's way through the courses; null where the client has no tutorials, as a guest. */
  tutorials?: ClientTutorials | null
  /** The course file (`courseFile` of courses.ts); the core keeps the one given last. */
  courses?: unknown
  /** Whether the user's own Arrange keeps lines short, their choice in the editor. */
  shortPaths?: boolean
}

type Now<T> = T | Promise<T>

/**
 * A client that is asked for what a tool wants, when it wants it. What it leaves out it does not
 * have, as an app without it: no other workspaces, none that can be read, no icons, no short lines.
 */
export interface ToolClient {
  otherWorkspaces?(): Now<NonNullable<ToolOptions['workspaces']>>
  readLandscapes?(chosen: { workspace: string; name: string }[]): Now<NonNullable<ToolOptions['landscapes']>>
  appIcons?(): Now<readonly AppIcon[]>
  iconSets?(): Now<readonly IconLibrarySets[]>
  iconPicture?(icon: { place: 'browser' | 'space'; prefix: string; name: string }): Now<string | undefined>
  /** Asked at every call of a tool of the tutorials, so that the core goes by what the client keeps. */
  tutorials?(): Now<ClientTutorials | undefined>
  /** The course file; without one no course can be taken. */
  courses?(): Now<unknown>
  shortPaths?(): Now<boolean>
}

/** A step of a course and the workspace to ask it about, for `CoreCourses.step`. */
export interface StepAsk {
  /** The course file, where the core is to keep one. */
  courses?: unknown
  course: string
  step: string
  workspace: unknown
  /** Where the learner is: the open view (the Overview, unsaid), the panel and the preview. */
  view?: string
  panel?: string
  preview?: string
  /** The entries of the key of the open view, for a check that reads them. */
  key?: readonly { id: string; words: string }[]
  /** What was done since the step began. */
  actions?: readonly unknown[]
  /** An answer of the learner's to grade. */
  answer?: unknown
}

/** What a step says of a workspace: of a step of work its checks (`why`: why one fails), "Do it for me", its faults and where it goes; of a quiz which boxes are right, what is said of each, and an answer graded. */
export interface StepSaid {
  checks?: { id: string; says: string; why: string | null }[]
  solve?: unknown
  seed?: unknown
  nav?: { view?: string; panel?: string; preview?: string }
  right?: string[]
  why?: Record<string, string>
  graded?: { right: boolean; said: { id: string; right: boolean; why: string }[]; missed?: number }
}

/** What only a client has of the courses, as they are offered: its bookmarks, by course, and its workspaces, where one that is not the learner's own has its `role`. */
export interface CoursesAsk {
  /** The course file, where the core is to keep one. */
  courses?: unknown
  bookmarks: unknown
  workspaces: readonly { id: string; name: string; role?: string }[]
}

/** The catalogue of courses (`CourseShown`, apps/web session/courseCards.ts); `card`: a course's About card, in Markdown. */
export interface CoursesShown {
  title: string
  about: string
  courses: {
    id: string
    name: string
    about: string
    mark?: string
    says?: string
    progress?: { at: number; about: string }
    buttons: { key: 'open' | 'review'; says: string; about: string; look: 'strong' | 'outline' | 'plain' }[]
    none?: string
    card?: string
  }[]
}

/** The courses' steps in the core, without a session (src/tutorial/ask.rs). */
export interface CoreCourses {
  step(ask: StepAsk): StepSaid | { unported: string } | { wants: ToolWant[] }
  /** The catalogue (J159, J166; apps/web session/courseCards.ts): what the card of each course says and offers. */
  cards(ask: CoursesAsk): CoursesShown | { unported: string } | { wants: ToolWant[] }
  /**
   * What the workspaces a course made say (J159, J161; `courseOfWorkspace`, apps/web tutorials/bookmark.ts), in the order
   * they are given: `says` on their row on Home, `goes` in the question before one is deleted.
   */
  places(ask: CoursesAsk): { id: string; says: string; goes: string }[] | { unported: string } | { wants: ToolWant[] }
  /**
   * What a press on a course does: it `opens` a workspace, its `bookmark` to be kept first, whole; or one is to be made
   * under a `name` with the `event` its one change, and the same asked again with that one as `made`. `review`: of the
   * button of that key. `paired`: an agent is paired with the workspace that is left. `null` for a course being written.
   */
  press(ask: CoursesAsk & { course: string; review?: boolean; paired?: boolean; made?: string }): { opens: string; bookmark: CourseBookmark } | { makes: { name: string; event: unknown } } | null | { unported: string } | { wants: ToolWant[] }
}

/** The client's day as `dayOf` says it: its own calendar's. */
const today = (moment: Date) => `${moment.getFullYear()}-${String(moment.getMonth() + 1).padStart(2, '0')}-${String(moment.getDate()).padStart(2, '0')}`

/** Sessions the core keeps in its memory by handle, until freed (src/session/): looked at, and worked on by hand. */
export interface CanvasSessions {
  /**
   * A session on a history (the empty workspace's, or one made without the core, its log applied
   * again) or on an open log of this core, the Overview open. One on a log shows what the log does,
   * whenever it is asked, until the log is let go of; what is done on it is given to the log by the
   * client (`noted`), and only then there for good. `lines`, in the full build: `export_diagram` lays the lines of an SVG
   * itself (J201), for a client without a layout engine; of a diagram too large for that it says so in a `note`.
   */
  open(start?: { base?: Workspace; notes?: boolean; lines?: boolean } | { entries: readonly unknown[]; notes?: boolean; lines?: boolean } | { log: number } | { history: { base: Workspace; log: readonly unknown[]; cursor: number; comments: readonly unknown[] } }): number | { unported: string } | { odd: string }
  free(handle: number): void
  set(handle: number, settings: SessionSettings): void
  /** What it holds now, its log from the entry `from` on (all without). */
  state(handle: number, from?: number): SessionState
  /** These cards selected on its open view, and no others: how it is looked at then. `{unported}` where the core does not open the view. */
  look(handle: number, step: Extract<LookStep, { do: 'select' }>): SessionLook | { unported: string }
  /**
   * The box a card is shown with while it is pulled at a corner or a side: never smaller than its
   * text, as it was (`last`) where a step would make it so. `null` where it cannot be resized: no
   * card of the view, a port, a locked diagram. `measure` as `tool`'s.
   */
  pull(handle: number, pull: CardPull, measure?: ClientMeasure): CanvasBox | null | { unported: string }
  /**
   * A card let go pulled to `box`: it lands on the grid, or keeps its size and says why. With `at`,
   * the client's clock, the change is made, size and place in one; without, it is only said.
   */
  resize(handle: number, card: string, box: CanvasBox, at?: string, measure?: ClientMeasure): CardResized | null | { unported: string }
  /**
   * The sizes of a card shown at `box` while it is resized that are those of cards nearby; `changed`:
   * the answer's at the step before. `null` where it cannot be resized.
   */
  sameSizes(handle: number, card: string, box: CanvasBox, changed?: SameSizes['changed']): SameSizes | null | { unported: string }
  /**
   * What is shown while cards are dragged: each step is worked out from where the drag began, none
   * from the one before. `null` where the card cannot be moved: none of the view, one a sequence
   * places, a locked diagram. `measure` as `tool`'s.
   */
  drag(handle: number, drag: CardDrag, measure?: ClientMeasure): CardsHeld | null | { unported: string }
  /**
   * The cards let go at `to`, or moved by a step. With `at`, the client's clock, the change is made,
   * one however many went along; without, it is only said.
   */
  drop(handle: number, drop: CardDrag | CardStep, at?: string, measure?: ClientMeasure): CardsDropped | null | { unported: string }
  /**
   * What is shown of a line while it is drawn from a card (src/session/connect.rs). A step costs what
   * is near the hand. `null` where no line starts: no card of the view, a locked diagram. `measure` as `tool`'s.
   */
  connect(handle: number, line: LinePull, measure?: ClientMeasure): LineHeld | null | { unported: string }
  /**
   * The line let go: as the last step asked, or on the card picked from "Connect to…" (`onto`). With `at`,
   * the client's clock, a connection is made; without, it is only said. What a flow or an interaction
   * then asks for, and the label of a connection, the client's forms have.
   */
  connected(handle: number, line: LinePull | { card: string; onto: string }, at?: string, measure?: ClientMeasure): LineDropped | null | { unported: string }
  /**
   * What is shown of a message of a sequence diagram, or of a message or a state change of a timing
   * diagram, while it is dragged (src/session/item_drag.rs). A step costs the same however many there
   * are. `null` where none can be: not on the open view, a locked diagram. `measure` as `tool`'s.
   */
  dragItem(handle: number, pull: ItemPull, measure?: ClientMeasure): ItemHeld | null | { unported: string }
  /** It is let go: with `at`, the client's clock, the change is made; without, it is only said. */
  dropItem(handle: number, pull: ItemPull, at?: string, measure?: ClientMeasure): ItemDropped | null | { unported: string }
  /**
   * An event of the editor's own, as DiagramEditor.vue dispatches it on the view open (#105:
   * `cardsRemoved`), recorded as a tool's change: `{changed}`, `{refused}` or `{unported}`.
   */
  event(handle: number, event: unknown, at: string): { changed: boolean } | { refused: string } | { unported: string }
  /** What was done on a session of a log since it was last asked, the oldest first, one for each of these ids; `left`: how much is still to be asked for. */
  noted(handle: number, ids: readonly string[]): { entries: LogEntry[]; left: number }
  /** How many sessions it keeps. */
  kept(): number
}

/**
 * What no page asks of a session, but a client without the web's code: how its open view is looked at,
 * what the selection says, what a key does. The full build's.
 */
export interface CanvasRest {
  /**
   * What a client shows around the open view, in one answer; throws where the core does not open
   * the view (none known of a workspace that is one).
   */
  shown(handle: number): SessionShown
  /**
   * Moves the camera of its open view, or changes what is selected on it (src/session/look.rs):
   * how it is looked at then. Neither is of the workspace, nor in its history. `measure` as `tool`'s,
   * for a fit, which shows the labels of the lines whole. `{unported}` where the core does not open the view.
   */
  look(handle: number, step: LookStep, measure?: ClientMeasure): SessionLook | { unported: string }
  /** What the selection keeps clear, lights and fades, the cards a perspective fades among `cards`; `played`: the step of a flow that plays, by its number. */
  focus(handle: number, played?: number): CanvasFocus | { unported: string }
  /** What an action on the selection is applied to; `card`: the card it is asked on. */
  acts(handle: number, card?: string): SelectionActs | { unported: string }
  /** The boxes of the model the open view can take, and where each stands ("Add existing object", J48), the Overview's first. */
  placeable(handle: number): PlaceableOffer[] | { unported: string }
  /**
   * What Delete does with the selection, or with these `cards`: nothing (`null`) where none can be
   * deleted. `left`: those of them to be left off the view were, this is the rest.
   */
  deletion(handle: number, cards?: readonly string[], left?: boolean): SelectionDelete | null | { unported: string }
  /** What Delete deletes, in the title of its button (`deletionTitle` of deletion.ts). */
  deletionTitle(handle: number): string | { unported: string }
  /** The cards "Connect to…" on a card lists, in the order they are drawn: every other one but the notes. `null` where the card has no "Connect to…": a note, and as `connect`. */
  connectTargets(handle: number, card: string, measure?: ClientMeasure): ConnectTarget[] | null | { unported: string }
  /** Where the card of `event`, an `objectAdded` for the open view asked for nowhere in particular, goes so that it is seen (J124). */
  placeNew(handle: number, event: object, seen: SeenAsked, measure?: ClientMeasure): SeenPlace | { unported: string }
  /** What a key does: `keyPressed` of the canvas's rules, with what the session knows of the open view, its selection and its lock. */
  key(handle: number, press: PressedKey, where?: Omit<KeyWhere, 'card'> & { card?: string }, open?: KeyOpen): KeyAnswered | { unported: string }
}

/** Those, and the agent's tools on them. */
export interface CoreSessions extends CanvasSessions, CanvasRest {
  look: CanvasRest['look']
  /**
   * Runs an agent's tool on it, as `runAgentTool` does: `at` the client's clock for a change it
   * makes (now, unsaid), `day` its day there (YYYY-MM-DD, the client's own: today, unsaid), `ids`
   * fresh ids for what a tool makes, a comment thread and its first comment (two of
   * `crypto.randomUUID`, unsaid); `measure` measures the runs no font of the core draws, in rounds.
   */
  tool(handle: number, name: string, args: unknown, options?: ToolOptions, measure?: ClientMeasure): ToolAnswer
  /**
   * The same for a client that answers later (its server, its storage, a worker): what the tool
   * wants beside its arguments is asked of `client` and given with the next ask, so that a tool
   * brings a workspace, a library or a picture across only where it reads it. The tool runs from
   * its start each time, on the session as it is then.
   */
  toolLater(handle: number, name: string, args: unknown, options: ToolOptions, measure: ClientMeasure | ClientMeasureLater, client?: ToolClient): Promise<Exclude<ToolAnswer, { needs: unknown } | { wants: unknown }>>
  /** The tools the core runs. */
  ported(): string[]
  /** What "Notation" offers on the open view (apps/web session/menus.ts, `notationMenu`), for a native editor (src/session/editor.rs, #105); `null` on a flow, a sequence and a communication diagram. */
  notations(handle: number): NotationsOffered | null | { unported: string }
  /** The connections "Add step" offers on the open flow (`stepOffers`), and the rest, found by a word. */
  stepsOffered(handle: number): { along: { id: string; says: string }[]; elsewhere: { id: string; says: string }[] } | { unported: string }
  /** What the panel of the open interaction offers for its messages and fragments (J107, `interactionMenu`); `null` on a view of no interaction. */
  interactionOffered(handle: number): InteractionOffered | null | { unported: string }
  /** What the form of the open SysML view offers to pick from (J147, `sysmlViewMenu`); `null` on a view of no SysML data. */
  sysmlViewOffered(handle: number): SysmlViewOffered | null | { unported: string }
  /** What the catalogue of examples says on the open view (J90, apps/web session/bringMenus.ts, `examplesMenu`); the list is `examples.catalogue`. */
  examplesOffered(handle: number): ExamplesOffered | { unported: string }
  /**
   * What the dialog of "From other workspaces" shows (J99, `gatherMenu`); `null` where it is not
   * offered: off the Overview, and to a guest. `current`: the open workspace's id; `workspaces`: all
   * the user's, in the order they are listed.
   */
  gatherOffered(handle: number, asked: { guest: boolean; current: string; workspaces: readonly { id: string; name: string }[] }): GatherOffered | null | { refused: string } | { unported: string }
  /** What is said of workspaces that gave nothing, by their names (`gatherSaid`): a card each, and at the field where none was `read`. */
  gatherSaid(handle: number, asked: { read: number; unread: readonly string[]; later?: readonly string[]; broken?: readonly string[] }): { cards: string[]; problem?: string } | { refused: string } | { unported: string }
  /**
   * What "Move into…" shows for a box (J121, apps/web session/boxMenus.ts, `moveMenu`); `null` for a
   * sticky note and a port, which are not offered it. Picking a place is the tool `move_box_into`.
   */
  moveOffered(handle: number, box: string): MoveOffered | null | { refused: string } | { unported: string }
  /**
   * Where "Add port" and "Add constraint" are offered (J109, J113, J117; apps/web session/boxMenus.ts): on the card of a
   * `box` on the open view (`cardAdds`), or on the `frame` of the opened box (`frameAdds`); none while locked. The
   * form of a line says its own (`lineForm`).
   */
  addsOffered(handle: number, on: { box: string } | { frame: true }): { adds: AddOffered[] } | { refused: string } | { unported: string }
  /**
   * What "Add shape" offers on the open view (J53, J76, J89, J117; apps/web session/shapeMenus.ts, `shapeMenu`):
   * every library with its shapes, the one shown `first` and those with a tab. `asked`: the libraries this
   * reader picked before, and the app's icons where the core has not had them (`wants`): the clouds' libraries
   * are made of them. A shape's `add` is what the tool `add_box` takes, beside a name.
   */
  shapes(handle: number, asked?: ShapesPicked & AppIconsGiven): ShapesOffered | IconsWanted | { unported: string }
  /**
   * What the quick menu offers (J34; apps/web session/quickMenu.ts): on the empty canvas the shapes picked last and
   * "Add existing object", on a `card` what the bar over a selected card does, and Delete. No item: no menu opens.
   * It wants the app's icons where a shape of a cloud's library was picked and the core has not had them.
   */
  quickMenu(handle: number, asked?: QuickMenuAsked): { items: QuickMenuOffered[] } | IconsWanted | { refused: string } | { unported: string }
  /** The shapes a search finds in every library, in the order it shows them (`shapesFound`). */
  shapesFound(handle: number, query: string, asked?: AppIconsGiven): { shapes: (OfferedShape & { library: string })[] } | IconsWanted | { refused: string } | { unported: string }
  /** What "Change kind…" on a card offers for its box (J122, `kindMenu`), `null` for a sticky note and a port. A kind's `to` is what the tool `change_box_kind` takes, beside the box. */
  kindsOffered(handle: number, box: string, asked?: AppIconsGiven): KindsOffered | IconsWanted | null | { refused: string } | { unported: string }
  /**
   * What the icon picker of a card offers for its box (J36, J76, #104; apps/web session/iconMenu.ts, `iconMenu`),
   * `null` for a sticky note: the tabs, the first 72 icons found and its words. `asked`: what is typed, the tab
   * chosen, the custom sets of the client's libraries (the workspace's own are in it anyway), and the app's
   * icons where the core has not had them.
   */
  iconsOffered(handle: number, box: string, asked?: IconsAsked): IconsOffered | IconsWanted | null | { refused: string } | { unported: string }
  /**
   * What "Import icons…" says and allows (J183, #104; apps/web session/iconImport.ts, `workspaceIconImport`), the
   * icons going into the workspace: what came of the files, the set in the fields, what is wrong with it, and
   * what the tool `import_icons` takes once it can come in.
   */
  iconImport(handle: number, asked?: IconImportAsked): IconImportOffered | { refused: string } | { unported: string }
  /**
   * What the key asks where an entry's meaning is written (J92; apps/web session/keyMenu.ts, `keyMenu`): what C4
   * means by a kind, `about` by the ids `read_diagram` gives the key's entries, and what it `asks` for any other.
   * The same for every view and workspace.
   */
  keyAsked(handle: number): { about: Record<string, string>; asks: string } | { unported: string }
  /**
   * The panel of the hints (J87; apps/web session/hintMenu.ts, `hintsMenu`): every hint of the workspace and the rule
   * sets it uses, each with its words and, while the session is not locked, the `event` to give `event`: "Ignore here"
   * and the switch. What `check_diagram` finds, for a person.
   */
  hintsOffered(handle: number): HintsOffered | { refused: string } | { unported: string }
  /**
   * What the form of a table offers in a row of its columns (J56; apps/web session/columnMenu.ts, `columnsMenu`): the
   * keys, none first, and the types beside any typed. With the form's rows, `take`: what `add_box` and `edit_box` take
   * of them as `columns`. The same for every view and workspace.
   */
  columnsOffered(handle: number, asked?: { columns?: readonly ColumnTyped[] }): { keys: { key: string; sign: string }[]; types: string[]; take?: { name: string; type?: string; key?: string }[] } | { refused: string } | { unported: string }
  /**
   * Text pasted into the name of the row `at` (`columnsPasted`): the rows then and the one whose name gets the cursor;
   * `null` where the field takes the text itself, for one line or lines that hold no column.
   */
  columnsPasted(handle: number, asked: { text: string; at: number; columns: readonly ColumnTyped[] }): { columns: ColumnTyped[]; focus: number } | null | { refused: string } | { unported: string }
  /**
   * What a person's form of a box saves (apps/web session/boxes.ts, `addBoxEvent` and `editBoxEvent`): the `event` to
   * give `event`, with the room its card needs and its place; of `box`, else a new one of a `kind`, `at` where it is
   * wanted. It takes what the web's form keeps: more columns and longer names than the tools `add_box` and `edit_box`.
   * Without `at` and `middle` a new one has no place: `placeNew` puts it in sight. With the `form` of `boxForm` in place of `name` and
   * `details`, `missing` says what is to be filled in first, by the field. The form of "Add port" has `portOn`, that of
   * "Add constraint" `constraintOn`: the `event` then puts it there (`addPortEvent`, `addConstraintEvent`).
   */
  boxSaved(
    handle: number,
    form: ({ name: string; details: object } & ({ box: string } | ({ kind: string } & NewCardAt))) | (BoxFormOf & { form: FormHeld } & NewCardAt & BoxFormOn),
    measure?: ClientMeasure,
  ): { event: unknown } | { missing: Record<string, string> } | { refused: string } | { unported: string }
  /**
   * What "Add existing object" puts on the open view (J48; apps/web session/boxes.ts, `placeBoxEvent`): the `event` to give
   * `event` for a `box` of `placeable`. `middle`: the point the quick menu was opened at (J34); its card lies with its
   * middle there, or in the nearest free place. Without it the model gives it its usual place.
   */
  boxPlaced(handle: number, asked: { box: string; middle?: Point }): { event: unknown } | { refused: string } | { unported: string }
  /**
   * Text pasted into the row `at` of a field shown as `rows` (`rowsPasted`): the rows then and the one that gets the
   * cursor; `null` where the field takes the text itself, for one line.
   */
  rowsPasted(handle: number, asked: { text: string; at: number; rows: readonly string[] }): { rows: string[]; focus: number } | null | { refused: string } | { unported: string }
  /**
   * What the form of a box asks (J127; apps/web session/boxFormMenu.ts): of a `box` that is there, or a `new` one as
   * `add` in `shapes` says it. `form` holds what each field says, by its id: the client keeps it, and asks again with it
   * once a field that `asks` was `changed`. The whole of it goes to `boxSaved`.
   */
  boxForm(handle: number, asked: BoxFormOf & { form?: FormHeld; changed?: string } & BoxFormOn): BoxFormShown | { refused: string } | { unported: string }
  /**
   * What the form of a `line` asks (J2, J37, J89, J143; apps/web session/lineFormMenu.ts), with `form` what was typed into it
   * so far.
   */
  lineForm(handle: number, asked: { line: string; form?: FormHeld }): LineFormShown | { refused: string } | { unported: string }
  /**
   * What it saves: the `events` to give `event`, in their order, none where nothing was changed. With `changed`, the id
   * of a field that `asks: 'save'`, the change of that pick alone, and the form as it is then: what else was typed waits in it.
   */
  lineSaved(handle: number, asked: { line: string; form: FormHeld }): { events: unknown[] } | { refused: string } | { unported: string }
  lineSaved(handle: number, asked: { line: string; form: FormHeld; changed: string }): ({ events: unknown[] } & LineFormShown) | { refused: string } | { unported: string }
  /**
   * What "Model views" offers (J98; apps/web session/modelViews.ts, `modelViewsMenu`), each entry with what a press
   * `opens`: a dialog, a panel, or a form. `asked`: whether the panels of the tags and of the decisions are open.
   */
  modelViews(handle: number, asked?: { tags?: boolean; decisions?: boolean }): ModelViewsMenu | { unported: string }
  /**
   * The lesson of the course this workspace is for, as its panel shows it (`lessonShown`, apps/web session/lessonShown.ts), its
   * checks run now: ask again after every change and every press. `closed`: the button that presses `reopen` (J168), said
   * while its lesson is closed. `null`: this workspace has none. `quiz`: the draft of its quiz, without which it is as the bookmark keeps it. The session and the bookmark stay as they are.
   */
  lesson(handle: number, asked: LessonAsk, measure?: ClientMeasure): LessonShown | { closed: { key: 'reopen'; says: string; about: string } } | null | { refused: string } | { unported: string } | { wants: ToolWant[] }
  /**
   * What a press in the lesson does (`press`, apps/web composables/useLesson.ts), at the time `at`; the workspace is changed
   * where it says so. `null`: no lesson is open here. `begin` is asked as a workspace is opened and after a course pressed
   * leads here, `check` 150 ms after a change of the workspace, of the open view or of the panel beside it.
   */
  lessonPressed(handle: number, asked: LessonPressAsk, measure?: ClientMeasure): LessonPressed | null | { refused: string } | { unported: string } | { wants: ToolWant[] }
  /**
   * What a press in a quiz that is no answer yet makes of its draft (`quizPressed`, apps/web session/quizShown.ts): an option
   * chosen, a card held or put in a group, an item moved. `answer`: the one the bookmark keeps, where there is no draft yet.
   */
  quizPressed(handle: number, asked: { course: string; step: string; quiz?: QuizDraft; answer?: unknown; press: QuizPress; courses?: unknown }): { quiz: QuizDraft } | { refused: string } | { unported: string } | { wants: ToolWant[] }
  /**
   * The panel "Compare with Docker Compose" of a `box` (J100; apps/web session/composeCompared.ts): with a `text` what
   * differs, in lists, each line with what a press `shows` and the `event` its `fix` gives `event`; without one the title
   * alone. `null` for a box that is gone: the panel goes. Asked again after every change.
   */
  composeCompared(handle: number, asked: { box: string; text?: string }): ComposeShown | null | { unported: string }
  /** The model's tree (J98; `treeShown`): of its lines those whose name or type has the word of the `filter`, and what they are in. */
  modelTree(handle: number, asked?: { filter?: string }): TreeShown | { unported: string }
  /** The dependency matrix of the box that is open, or of the Overview (J88; `matrixShown`); `hideEmpty`: without the rows and the columns that have no cell. */
  dependencyMatrix(handle: number, asked?: { hideEmpty?: boolean }): MatrixShown | { unported: string }
  /** The grid of SysML's requirements (`requirementsShown`). */
  requirements(handle: number): RequirementsShown | { unported: string }
  /** The view a box pressed in one of them, or in the graph, opens on, its card selected (`boxShownAt`); `null` for no box. */
  boxShownAt(handle: number, box: string): { view: string; card: string } | null | { refused: string } | { unported: string }
  /**
   * The whole model as a graph (J98; apps/web session/modelGraph.ts, `graphDrawn`): each box with its size, what each edge
   * says, the key and what `graphLayout` is asked. The same for every view.
   */
  modelGraph(handle: number, measure?: ClientMeasure): GraphDrawn | { unported: string }
  /**
   * The file of the graph (J98; `graphFile`), named after the workspace: `svg` a drawing with its title and key, each box
   * with its middle at its place of `places`, by its id, one without a place left out; `png` that drawing for the client
   * to paint; `json` the nodes and edges for a graph database.
   */
  graphFile(handle: number, asked: { format: 'svg' | 'png' | 'json'; places?: Readonly<Record<string, Point>> }, measure?: ClientMeasure): { name: string; text: string } | { refused: string } | { unported: string }
  /**
   * What the layout engine is asked to lay the lines of the open view for (#112; apps/web scene/routes.ts
   * `routeRequestOfView`, scene/frameLines.ts), as the reader sees it; `null` where it has none to lay.
   */
  linesAsked(handle: number, measure?: ClientMeasure): LinesAsked | null | { unported: string }
  /**
   * The list of decisions (J101; apps/web session/decisionMenu.ts, `decisionsMenu`): each by its number, of one
   * `status`, `about` one box; what is said where there is none. What changes something is offered while the
   * session is not locked.
   */
  decisionsOffered(handle: number, asked?: { about?: string; status?: string }): DecisionsOffered | { unported: string }
  /** One decision opened, with what can be done to it (`decisionMenu`); `null` where it is gone. */
  decisionOffered(handle: number, number: number): DecisionOffered | null | { refused: string } | { unported: string }
  /**
   * The form of a decision (`decisionForm`), `null` while locked: of `number`, `null` where it is gone; else of a new one,
   * about `boxes` ("Record decision" on a card), those selected in the session, or the box the list is `about`. `day`: today.
   */
  decisionForm(handle: number, asked: { day: string; number?: number; boxes?: readonly string[]; about?: string }): DecisionFormOffered | null | { refused: string } | { unported: string }
  /** What a form saves (`decisionSaved`): the event to give `event`, and the decision that then opens; `null` while the title is blank. */
  decisionSaved(handle: number, asked: { day: string; written: DecisionWritten; number?: number; boxes?: readonly string[] }): { event: unknown; opens: number } | null | { refused: string } | { unported: string }
  /** The badges of the cards whose boxes have decisions (`decisionBadges`). */
  decisionBadges(handle: number): { badges: { box: string; count: number; says: string; about: string }[] } | { unported: string }
  /** Every decision as one Markdown document, and the file's name (`decisionsFile`). */
  decisionsFile(handle: number): { name: string; text: string } | { unported: string }
  /** What "Export" offers on the open view (J5; apps/web session/exportMenu.ts, `exportMenu`), as the reader sees it. */
  exportsOffered(handle: number): ExportsOffered | { unported: string }
  /** The file for the viewer (J15, J80; `writeDiagramFile`): the workspace as it is now, opening on the open view. `at`: when it is written. */
  viewerFile(handle: number, at: string): { name: string; text: string } | { refused: string } | { unported: string }
  /** The comments of the open diagram (J17, session/commentsHere.ts): the open threads, each where its pin is now, and the resolved. */
  comments(handle: number): { pins: (CommentThread & { place: Point })[]; resolved: CommentThread[] } | { unported: string }
  /** A person's comment, also on a locked workspace: a `CommentEvent` without its `view`, the open one; `card`: the id of the box it is placed on. */
  comment(handle: number, event: unknown, at: string): { changed: boolean } | { refused: string } | { unported: string }
  /** "Restore this version" (J149): the changes after the one viewed are dropped for good; nothing at the last, nor while locked. */
  restore(handle: number): { changed: boolean } | { unported: string }
}

/** An entry of "Import" in its group. */
export interface ImportEntryOffered {
  label: string
  hint: string
  group: string
}

/** What the catalogue of examples says; `here`: one fills the workspace, its Overview first, else it comes onto the open view, or why it cannot. */
export interface ExamplesOffered {
  entry: ImportEntryOffered
  title: string
  says: string
  here: boolean
  refused?: string
}

/** What the dialog of "From other workspaces" shows: those to tick, or what is needed where there is `none`; the sources, each with the name it has `now`; and its words. */
export interface GatherOffered {
  entry: ImportEntryOffered
  title: string
  says: string
  workspaces: { id: string; name: string; gathered: boolean }[]
  none?: { says: string; make: string }
  sources: { workspace: string; name: string; now: string }[]
  words: { workspaces: string; gathered: string; sources: string; update: string; gather: string; unlisted: string }
}

/** What "Move into…" shows: out to the `top` where the box stands in one, then every box it may go into, each with the boxes it stands in (`within`, the outermost first), what it is called (`says`) and its kind in words (`about`). */
export interface MoveOffered {
  title: string
  says: string
  top?: { name: string; says: string; about: string }
  places: { id: string; name: string; kind: string; within: string[]; says: string; about: string }[]
  words: { search: string; list: string; none: string }
}

/** What "Export" offers (apps/web session/exportMenu.ts, `ExportMenu`). */
export interface ExportsOffered {
  says: string
  /** A card is shown: without one there is nothing to export. */
  ready: boolean
  /** `lost`: the file waits until the lines are laid, and this is said where another diagram was opened meanwhile. */
  formats: { format: 'png' | 'svg' | 'mermaid' | 'd2' | 'plantuml' | 'viewer' | 'xmi' | 'sysml' | 'llm'; label: string; hint: string; file: string; failed: string; lost?: string }[]
  /** Behind `failed` where nobody says why. */
  again: string
}

/** Whose form it is: a box's by its id, or a new one's, as `add` in `shapes` has it. */
export type BoxFormOf = { box: string } | { new: { kind: string; shape?: string; technology?: string; icons?: readonly string[]; uml?: object; sysml?: object } }

/**
 * Where a new box goes whose form a thing on the diagram opened: a port (`uml: {metaclass: 'Port'}`) on the border of a
 * box, a constraint (`shape: 'stickyNote'`, `uml: {metaclass: 'Constraint'}`) on a box or a line, by their ids. Given to
 * `boxForm` too: what the thing needs is asked for whatever else the form is made.
 */
export type BoxFormOn = { portOn?: undefined; constraintOn?: undefined } | { portOn: string } | { constraintOn: { object: string } | { connection: string } }

/** What a card, a frame or a line offers to put on it, with what its press `opens`: given to `boxForm` as it is, and to `boxSaved` with the `form`. `about`: a tooltip. */
export interface AddOffered {
  key: 'port' | 'constraint'
  says: string
  about?: string
  opens: Extract<BoxFormOf, { new: unknown }> & ({ portOn: string } | { constraintOn: { object: string } | { connection: string } })
}

/** What the fields of a form say, by their ids; what it keeps for a field not shown now is in it too. */
export type FormHeld = Record<string, unknown>

/** One field of a form (apps/web session/boxFormMenu.ts, `FormField`). */
export interface FormField {
  id: string
  /** `lines`: a text over several lines, as it is; `rows`: a list of texts, a line each; `entries`: a list of things that say what `parts` ask, a text each by its id. */
  as: 'text' | 'lines' | 'markdown' | 'check' | 'choice' | 'rows' | 'columns' | 'entries'
  label: string
  /** What an empty field shows. */
  hint?: string
  title?: string
  /** Of `rows`, a list of texts, and of `entries`, what one is called. */
  row?: string
  /** Of `entries`, what each is asked. What else an entry says is given back with it. */
  parts?: FormField[]
  /** Of `entries`, the button that adds one, the `entry` it adds, and its part that gets the cursor. */
  adds?: { label: string; title: string; entry: Record<string, string>; focus: string }
  /** Of `entries`, the button that takes one away. */
  removes?: { label: string; title: string }
  /** The most characters it takes. */
  max?: number
  choices?: { value: string; label: string; group?: string }[]
  /** What is offered while a text is typed; any other is taken too. */
  suggests?: string[]
  /** What a press puts into it beside typing: all it says then, and the button in words and for who does not see it. */
  offers?: { value: string; label: string; title: string; says: string }[]
  /** The fields after one another that say the same stand together under its `label`; `says` is what they are together. */
  group?: { label: string; says: string }
  /** What is wrong with what it says now, to stand under it; it is saved all the same. */
  problem?: string
  /** The part of the form it waits in, folded until it is opened. */
  under?: string
  /** Another value makes another form: ask again, with what `changed`. `save`: it is saved at once so (`lineSaved`). */
  asks?: 'form' | 'save'
}

export interface LineFormShown {
  form: FormHeld
  fields: FormField[]
  /** The parts that are open at the start, or once a pick makes them appear. */
  open: string[]
  /** What it offers to put on the line: a constraint, where UML is in use at it. */
  adds: AddOffered[]
}

export interface BoxFormShown {
  title: string
  form: FormHeld
  fields: FormField[]
  /** What is another workspace's (J99): why, and the fields shown and not changed. */
  linked?: { says: string; fixed: string[] }
  /** Of what a part has from its definition (J172): nothing of it is changed here. Why, the words of what opens the `definition`, and its id. */
  inherited?: { says: string; opens: string; definition?: string }
  /** The parts that are open at the start, or once a pick makes them appear. */
  open: string[]
}

/** A column as a table's form holds it: a text each, `''` where nothing is said. */
export interface ColumnTyped {
  name: string
  type: string
  key: string
}

/** The panel of the hints (apps/web session/hintMenu.ts, `HintsMenu`). */
export interface HintsOffered {
  title: string
  says: string
  count: string
  ruleSets: { id: string; name: string; on: boolean; says: string; about: string; event?: object }[]
  hints: {
    ruleSet: string
    rule: string
    severity: 'info' | 'warning'
    element: { kind: 'object' | 'connection'; id: string }
    view?: string
    message: string
    go: string
    edit?: { says: string; about: string }
    ignore?: { says: string; about: string; event: object }
  }[]
  none?: string
}

/** The list of decisions (apps/web session/decisionMenu.ts, `DecisionsMenu`). */
export interface DecisionsOffered {
  title: string
  filters: { status?: string; says: string; picked: boolean }[]
  about?: { box: string; says: string; all: string; allSays: string }
  decisions: { number: number; adr: string; title: string; status: string; says: string }[]
  none?: string
  add?: { says: string }
  export: { says: string; about: string; ready: boolean }
  words: { filter: string; list: string }
}

/** One decision opened (`DecisionMenu`). */
export interface DecisionOffered {
  number: number
  adr: string
  title: string
  says: string
  status: string
  statusSays: string
  date: string
  statuses?: { status: string; says: string; picked: boolean; can: boolean }[]
  by?: { label: string; asks: string; choices: { number: number; says: string; picked: boolean }[] }
  supersededBy?: { number: number; says: string }
  supersedes: { number: number; says: string }[]
  sections: { heading: string; text?: string; none?: string }[]
  boxes: { id: string; name: string; says: string; unlink?: { says: string; about: string }; view?: string; nowhere?: string }[]
  connections: { id: string; says: string; unlink?: { says: string; about: string } }[]
  none?: string
  link?: { label: string; asks: string; boxes: { id: string; name: string }[]; connections: { id: string; says: string }[] }
  edit?: { says: string }
  remove?: { says: string }
  words: { back: string; about: string; boxes: string; connections: string }
}

/** What a person writes of a decision, its `date` a day; empty: today. */
export type DecisionWritten = Record<'title' | 'date' | 'context' | 'decision' | 'consequences', string>

/** The form of a decision (`DecisionForm`). */
export interface DecisionFormOffered {
  text: DecisionWritten
  boxes?: string[]
  about?: string
  fields: { field: keyof DecisionWritten; label: string; placeholder?: string }[]
  save: string
  cancel: string
}

/** The app's icons, given once: the core keeps them for every session. */
export interface AppIconsGiven {
  appIcons?: readonly AppIcon[]
}
export interface IconsWanted {
  wants: [{ want: 'appIcons' }]
}

/** The libraries of shapes a reader picked before, as the client keeps them. */
export interface ShapesPicked {
  /** The one picked last; without it the first of `recent`. */
  last?: string
  /** The latest first. */
  recent?: readonly string[]
  /** Those picked since "Add shape" was opened. */
  here?: readonly string[]
}

/** A shape of a library: shown as its `icon` of the app's library, else its outline `shape`, else the sign of its `kind`. */
export interface LibraryShape {
  kind: string
  label: string
  about: string
  technology?: string
  icon?: string
  /** What it is found by too, each a technology of its own: "trait". */
  variants?: { word: string; technology: string }[]
  uml?: string
  pseudostate?: string
  sysml?: string
  pin?: 'in' | 'out'
  shape?: string
}
/** A shape as "Add shape" offers it: what its button is called and what `add_box` takes for it. */
export type OfferedShape = LibraryShape & { says: string; add: Record<string, unknown> }

export interface QuickMenuAsked extends AppIconsGiven {
  /** The shapes this reader picked, the latest first, each by its library and label: the first six there still are, are offered. On a pick keep it, and after it the others offered. */
  recent?: readonly { library: string; label: string }[]
  /** The card it is opened on, by its id; none: the empty canvas. */
  card?: string
}

/** An entry of the quick menu. `key`: `open`, `edit`, `icons`, `connect` or `delete` on a card, `existing` or the number of a `shape` on the canvas. */
export interface QuickMenuOffered {
  key: string
  says: string
  shape?: LibraryShape & { library: string; add: Record<string, unknown> }
  disabled?: boolean
  destructive?: boolean
}

export interface ShapesOffered {
  libraries: { name: string; about: string; shapes: OfferedShape[] }[]
  first: string
  tabs: string[]
  words: { title: string; search: string; more: string; none: string }
}

export interface KindsOffered {
  title: string
  says: string
  /** `now`: what the box is, which picks nothing; `problem`: why it cannot become it, said when it is picked; `to`: what `change_box_kind` takes for it. */
  groups: { name: string; shapes: (LibraryShape & { says: string; now: boolean; problem?: string; to: Record<string, unknown> })[] }[]
  words: { search: string; list: string; now: string; none: string }
}

export interface IconsAsked extends AppIconsGiven {
  text?: string
  /** The key of a tab; none: all. */
  set?: string
  iconSets?: readonly IconLibrarySets[]
}

export interface IconsOffered {
  /** The first, all, has no key. */
  tabs: { set?: string; name: string }[]
  /** The tab shown; none: all, also where the one asked for is a custom set that is gone. */
  set?: string
  /** The custom set shown: whose it is and under which licence, and where it can be taken out of. */
  chosen?: { prefix: string; says: string; places: ('workspace' | 'browser' | 'space')[] }
  /** How many were found; `icons` are the first of them. */
  count: number
  /** `short`: its name under it; `said`: its whole name, set and licence; `to`: what `set_box_icons` takes as `icons` once it is pressed. */
  icons: { name: string; title: string; set: string; short: string; said: string; custom: boolean; attached: boolean; to: string[] }[]
  /** Said where not all are shown. */
  more?: string
  words: { title: string; search: string; hint: string; sets: string; import: string; loading: string; none: string; remove: { workspace: string; browser: string; space: string }; licences: string }
}

/** The fields of "Import icons…"; `prefix` is made of the name until it is typed (`prefixTyped`). */
export interface IconSetFields {
  name: string
  prefix: string
  prefixTyped: boolean
  licence: string
  author: string
}

export interface IconImportAsked {
  /** The files chosen, SVG or one Iconify set: each its name and its text. */
  files?: readonly { name: string; text: string }[]
  /** The fields as they stand; without them empty. */
  form?: IconSetFields
  /** The files were chosen just now: what a set says of itself fills the fields. */
  chosen?: boolean
}

export interface IconImportOffered {
  /** What the fields show now. */
  form: IconSetFields
  /** What came of the files, in a sentence; none before any is chosen. */
  ready?: string
  skipped: { name: string; reason: string }[]
  licences: string[]
  /** What is wrong with the set, once the fields are filled. */
  problem?: string
  /** What `import_icons` takes, once it can. */
  take?: { set: { prefix: string; name: string; licence: string; author?: string }; icons?: { name: string; svg: string }[]; iconify?: string }
  /** The tab of the icon picker that shows the set then. */
  tab?: string
  /** What stands between backticks is code. */
  words: { title: string; about: string; files: string; reading: string; skipped: string; name: string; prefix: string; licence: string; licences: string; author: string; authorHint: string; cleaned: string; cancel: string; import: string }
}

/** What "Notation" offers on a view: any shapes or as around it, C4, then a language's in a group, unfolded where it is `used`. */
export interface NotationsOffered {
  own?: string
  drawnIn?: string
  choices: { notation?: string; label: string; picked: boolean }[]
  groups: { title: string; used: boolean; choices: { notation?: string; label: string; picked: boolean }[]; sequence: { notation: string; label: string } }[]
}

/** What the panel of a sequence, communication or timing diagram offers. */
export interface InteractionOffered {
  /** The kinds of message, in order, in the panel's words. */
  kinds: { kind: string; label: string }[]
  /** The operations a message to each lifeline can call, by the lifeline's id; an empty list: the form asks for none. */
  operations: Record<string, string[]>
  /** The operators of a fragment, in order, each with what it says and what the form asks for with it. */
  operators: { operator: string; help: string; asks: 'operands' | 'operand' | 'interaction' }[]
  /** The other interactions, which a `ref` can name. */
  interactions: { id: string; name: string }[]
  /** The form asks when a message is sent: on a timing diagram. */
  timed: boolean
}

/** What the form of a SysML view offers: what it can be, each with why it waits, and the boxes it can be a view of (no `id`: the Overview). */
export interface SysmlViewOffered {
  metaclasses: { metaclass: string; label: string; picked: boolean; problem?: string }[]
  homes: { id?: string; name: string; picked: boolean }[]
}

/** A box of the model a view can take, and where it stands: "Overview" or "Inside Web Shop › API" (apps/web session/offers.ts). */
export interface PlaceableOffer {
  id: string
  name: string
  kind: string
  where: string
}

/** What `graphLayout` is asked: a node is 120 by 44 px and a link 80 px long where nothing is said. */
export interface GraphAsked {
  nodes: readonly { id: string; width?: number; height?: number }[]
  links: readonly { from: string; to: string; length?: number }[]
  seed?: number
}
export interface GraphLaid {
  places: Point[]
  lines: ({ x1: number; y1: number; x2: number; y2: number } | null)[]
}

type Boxed = Point & { width: number; height: number }
/** What the layout engine is asked to lay the lines of a view for (`RouteAsk` of apps/web scene/routes.ts), as plain data. */
export interface LinesAsked {
  /** The lines between cards: none where there is none. */
  lines?: {
    /** The cards and the names of frames in the way, and the lines with their labels' sizes: what is asked first. */
    request: { cards: ({ id: string } & Boxed)[]; connections: { from: string; to: string; label?: { width: number; height: number } }[] }
    /** The frames whose lines the labels keep off, and per line those that hold both its ends (`FrameLines`). */
    keepOff: { frames: Boxed[]; holding: number[][] }
    /** Per line whose it is, and the ports its ends are put back on. */
    drawn: { id: string; start?: Boxed; end?: Boxed }[]
    /** The frame of the opened box, which may go further round the lines than round its cards. */
    opened?: { cards: Boxed[]; around: number[]; within: number[]; name: number; named: boolean }
  }
  /** The lines between that frame and the cards outside it, laid once the others are. */
  toFrame?: { cards: Boxed[]; around: number[]; outside: ({ id: string } & Boxed)[]; lines: { key: string; other: string; inwards: boolean; label?: { width: number; height: number } }[] }
}

/** Lines as they run, by their ids and by their keys (`FrameLine`), each with the corner of its label. */
export interface LinesLaid {
  routes: Record<string, { route: Point[]; labelAt?: Point }>
  frameRoutes: Record<string, { route: Point[]; labelAt?: Point }>
}

/** What "Model views" offers (J98; apps/web session/modelViews.ts). */
export interface ModelViewsMenu {
  title: string
  about: string
  /** The button stands out: a panel is open, or what is set in one changes what is seen. */
  on: boolean
  /** `open`, `marked` of a panel: it is open, it has a dot. `apart`: a line stands above it. */
  entries: { key: 'matrix' | 'graph' | 'tree' | 'requirements' | 'tags' | 'decisions' | 'sequence'; says: string; opens: 'dialog' | 'panel' | 'form'; open?: boolean; marked?: boolean; apart?: true }[]
}

/** A line of the model's tree, and those under it: its `key` is its own among all, `says` all of it in words, `about` its tooltip. */
export interface ShownLine {
  key: string
  id: string
  name: string
  type: string
  /** Deployed in the node above, not a part of it. */
  deployed: boolean
  says: string
  about: string
  children: ShownLine[]
}
/** The model's tree as its dialog shows it; `none`: what is said where there are no lines. */
export interface TreeShown {
  title: string
  about: string
  filter: { says: string; placeholder: string }
  lines: ShownLine[]
  none?: string
}

/** The dependency matrix as its dialog shows it (J88). */
export interface MatrixShown {
  title: string
  about: string
  /** The switch over it. */
  hides: string
  columns: { id: string; name: string }[]
  /** Each with the place of its `own` column, which is tinted, and its cells that are not empty; a press on one lists its `lines` under its `title`. */
  rows: { id: string; name: string; own?: number; cells: { column: number; to: string; count: number; says: string; title: string; lines: string[] }[] }[]
  none?: string
}

/** The grid of requirements as its dialog shows it: `depth`, so far a name is indented; `about`, what a press on it does. */
export interface RequirementsShown {
  title: string
  about: string
  columns: string[]
  rows: { id: string; depth: number; shortName: string; name: string; text: string; satisfiedBy: string; verifiedBy: string; about: string }[]
  none?: string
}

/** What is open in the panel of a lesson (`LessonOpen`, apps/web session/lessonShown.ts): the client keeps it while the step is open. */
export interface LessonOpen {
  hints?: number
  gate?: boolean
  back?: boolean
  outline?: boolean
  jump?: number
  unfolded?: Readonly<Record<string, boolean>>
  ended?: boolean
  picking?: boolean
  solving?: boolean
  lit?: boolean
  going?: boolean
}
/** What the learner is at in a quiz (`QuizDraft`, apps/web session/quizShown.ts), kept by the client as it is given. */
export interface QuizDraft {
  chosen?: string[]
  groups?: Record<string, string>
  held?: string
  order?: string[]
  checked?: unknown
}
export type QuizPress = { choose: string } | { hold: string } | { put: string; card?: string } | { move: string; by: -1 | 1 }
export interface LessonAsk {
  tutorials: ClientTutorials
  /** The client's workspaces, where one that is not the learner's own has its `role`. */
  workspaces: readonly { id: string; name: string; role?: string }[]
  open?: LessonOpen
  quiz?: QuizDraft
  /** A finger: the texts for touch. */
  touch?: boolean
  /** The course file, where the core is to keep one. */
  courses?: unknown
}
/** A press in the lesson: a button by its key, or what it names (`LessonPress`, apps/web session/lessonShown.ts), and what the client asks itself. */
export type LessonPress =
  | 'clue' | 'show' | 'solve' | 'cancel' | 'jump' | 'anyway' | 'goBack' | 'stay' | 'back' | 'next' | 'finish' | 'review'
  | 'outline' | 'fold' | 'close' | 'reopen' | 'pairedAgain' | 'picking'
  | { jump: number } | { part: string; open: boolean } | { step: { module: number; index: number } } | { show: string } | { pick: string }
  /** "Check answer", of the `quiz` handed in. */
  | 'answer'
  | 'begin' | 'check'
export interface LessonPressAsk extends LessonAsk {
  press: LessonPress
  at: string
  /** An agent is paired with this workspace. */
  paired?: boolean
  /** The workspace that was made, where the same press said `makes`. */
  made?: string
}
/** What the client keeps and shows after a press: `open` and `quiz` in the place of those it handed in, and what `TutorialsTold` says. */
export interface LessonPressed extends TutorialsTold {
  open: LessonOpen
  quiz?: QuizDraft
  /** The lens' perspective goes: a module begins with none. */
  perspective?: 'none'
  /** The card to bring into sight, on the view it was put on. */
  reveal?: string
  /** The control to light, by its name. */
  lights?: string
  /** The lesson was closed: said for 8 s, with the button that presses `reopen`. */
  closed?: { says: string; button: string }
  /** The course goes on in another workspace: open it, its bookmark kept first; or make one of the event, then ask the same again with it as `made`. */
  goes?: { opens: string; bookmark: CourseBookmark } | { makes: { name: string; event: unknown; failed: string } }
}
export interface LessonButton {
  key: string
  says: string
  look: 'strong' | 'outline' | 'plain'
  off?: true
  busy?: true
}
export interface LessonQuestion {
  about: string
  says: string
  buttons: LessonButton[]
}
/** A lesson as its panel shows it (`LessonShown`, apps/web session/lessonShown.ts; docs/agents/core.md). */
export interface LessonShown {
  where: { module: string; title: string; step: string }
  brief: string
  passed: boolean
  /** The column is folded to its rail. */
  folded?: true
  progress: number
  /** The notation's hints are not explained yet: they are kept quiet. */
  hintsQuiet?: true
  outline?: { parts: { title: string; about: string; open: boolean; modules: { at: number; number: string; title: string; about: string; done: boolean; here?: string }[] }[]; asks?: LessonQuestion }
  end?: {
    done: boolean
    title: string
    says: string
    steps: string
    open?: { says: string; steps: { title: string; about: string; place: { module: number; index: number } }[]; more?: string }
    then?: string
    buttons: (LessonButton & { course?: string })[]
  }
  step?: {
    id: string
    kind: 'read' | 'do' | 'fix' | 'quiz'
    title: string
    pairAgain?: { says: string; button: string }
    text: string
    short: boolean
    checks: { id: string; pass: boolean; sign: string; says: string; why?: string }[]
    quiz?: QuizShown
    clues: string[]
    help: { about?: string; buttons: { key: 'clue' | 'show' | 'solve'; says: string; off: boolean; on?: boolean; lights?: string; busy?: true }[] }
    remember?: { title: string; text: string }
  }
  foot?: { asks: LessonQuestion } | { buttons: LessonButton[] }
  /** What the panel says at every step (`LESSON_WORDS`, apps/web session/lessonShown.ts). */
  words: LessonWords
}
export interface LessonWords {
  lesson: string
  close: { says: string; about: string }
  unfold: string
  fold: { says: string; about: string }
  outline: string
  done: string
  progress: string
  checks: string
  clues: string
  open: string
  cards: string
  order: string
  feedback: string
  more: string
  less: string
}
/** A quiz as it is shown (`QuizShown`, apps/web session/quizShown.ts). */
export interface QuizShown {
  type: 'choose' | 'sort' | 'order' | 'pick'
  question: string
  how?: string
  options?: { several: boolean; all: { id: string; text: string; chosen: boolean }[] }
  cards?: { id: string; text: string; held: boolean }[]
  asks?: string
  groups?: { id: string; name: string; cards: { id: string; text: string; held: boolean }[]; put?: { says: string; about: string } }[]
  items?: { id: string; text: string; up: { about: string; off: boolean }; down: { about: string; off: boolean } }[]
  pick?: { says: string; on: boolean; status?: string; found?: string }
  check?: { says: string; off: boolean }
  feedback?: { parts: { id: string; right: boolean; says: string; why: string }[]; last?: string }
}

/** The panel of a box compared with a Docker Compose file (J100; `ComposeCompared`, apps/web session/composeCompared.ts). */
export interface ComposeShown {
  title: string
  problem?: string
  none?: string
  lists: { title: string; entries: { key: string; says: string; technology?: string; about?: string; shows?: { view: string; card: string }; fix?: { key: 'add' | 'update'; says: string; about: string; event: unknown } }[] }[]
}

/**
 * Where a new card is wanted, in the diagram: `at` its corner, or `middle` the point pressed, as in the quick menu (J34): the
 * card, as large as its text needs, then lies with its middle there, on the grid, or in the nearest free place.
 */
export type NewCardAt = { at?: Point; middle?: never } | { at?: never; middle?: Point }

/** The model's graph as its dialog draws it (J98; `GraphDrawn`, apps/web session/modelGraph.ts). */
export interface GraphDrawn {
  /** Each box with its `type` as its card says it ("Container: Go") and its size. */
  nodes: { id: string; name: string; kind: string; technology?: string; description?: string; external?: true; parent?: string; type: string; width: number; height: number }[]
  /** Each edge with what it `says` ("Reads from [SQL]"), '' for none. */
  edges: { type: 'connection' | 'partOf' | 'deployedIn'; id?: string; from: string; to: string; label?: string; technology?: string; says: string }[]
  /** The kinds there are and the kinds of edge with how they are drawn. */
  key: { kinds: { kind: string; label: string }[]; edges: { type: string; label: string; width: number; dashes?: string }[] }
  /** What `graphLayout` is asked. */
  layout: GraphAsked
}

/** Which details a box of a kind takes beside its name and description (`KindDetails` of the model). */
export interface KindDetails {
  technology: boolean
  language: boolean
  instances: boolean
  external: boolean
  shape: boolean
}

/** What a delete takes with it (`DeletionImpact` of the model). */
export interface DeletionImpact {
  deleted: string[]
  parts: Partial<Record<string, number>>
  diagrams: number
  flows: { name: string; steps: number }[]
  connections: number
  steps: number
  views: number
}

/** A font the app writes in, by name (src/text/roles.rs). */
export type TextRole =
  | 'title'
  | 'name'
  | 'boundaryName'
  | 'reference'
  | 'groupName'
  | 'label'
  | 'small'
  | 'tag'
  | 'description'
  | 'keywords'
  | 'perspective'
  | 'decision'
  | 'inside'
  | 'operator'
  | 'constraint'
  | 'member'
  | 'badge'
  | 'type'
  | 'key'

/** A role's font: Geist (`sans`) or Geist Mono (`mono`), its weight, its size in pixels. */
export interface RoleFont {
  role: TextRole
  family: 'sans' | 'mono'
  weight: number
  size: number
}

/** A card's text, as `CardText` of apps/web canvas/cardRoom.ts. */
export interface CardText {
  name: string
  kind: string
  description?: string
  technology?: string
  external?: boolean
  icons: number
  shape?: string
  columns?: readonly { name: string }[]
  uml?: unknown
  sysml?: unknown
}

/** What the core is asked of text: a width, lines (`wrap`), a cut (`truncate`), the room of a card (`cardRoom`), whether its text shows whole at a size (`cardFits`). */
export type TextAsk =
  | { op: 'width'; role: TextRole; text: string }
  | { op: 'wrap'; role: TextRole; text: string; width: number; most?: number }
  | { op: 'truncate'; role: TextRole; text: string; width: number }
  | { op: 'cardRoom'; card: CardText }
  | { op: 'cardFits'; card: CardText; size: { width: number; height: number } }
  /** A text in runs, its blanks as canvas has them: which the core's fonts draw, which the client's. */
  | { op: 'runs'; role: TextRole; text: string }

/** A run of a text, and whether it is the client's to measure and draw. */
export interface TextRun {
  run: string
  client: boolean
}

/** The room a card needs, or what the core does not lay out yet. */
export type CardRoomAnswer = { width: number; height: number } | { unported: string }
/** Whether all of a card's text shows at a size, or what the core does not lay out yet. */
export type CardFitsAnswer = boolean | { unported: string }

/**
 * How a client measures the runs no font of the core draws (emoji, CJK, Arabic, …): each run in
 * its role's font, as it draws it, in one batch; the widths in pixels, in the order asked.
 */
export type ClientMeasure = (runs: readonly (readonly [TextRole, string])[]) => readonly number[]
/** The same, for a client that measures elsewhere (a page asked from a worker, a test's browser). */
export type ClientMeasureLater = (runs: readonly (readonly [TextRole, string])[]) => Promise<readonly number[]>

/** The core's text layout. Each call asks the client for widths at most a few times. */
export interface CoreText {
  roles(): RoleFont[]
  /** One answer per ask: a number, lines, a text, a card's room. */
  layout(asks: readonly TextAsk[], measure: ClientMeasure): unknown[]
  /** The same, the client's widths measured elsewhere. */
  layoutLater(asks: readonly TextAsk[], measure: ClientMeasureLater): Promise<unknown[]>
  width(role: TextRole, text: string, measure: ClientMeasure): number
  wrap(role: TextRole, text: string, width: number, most: number | undefined, measure: ClientMeasure): string[]
  truncate(role: TextRole, text: string, width: number, measure: ClientMeasure): string
  cardRoom(card: CardText, measure: ClientMeasure): CardRoomAnswer
  /** Whether all of a card's text shows at a size: no word wider than the card, no line cut, none under its edge (up to 480 px, longer text scrolls). */
  cardFits(card: CardText, size: { width: number; height: number }, measure: ClientMeasure): CardFitsAnswer
  /** A text in runs: which the core's fonts draw, which the client's. Needs no widths. */
  runs(role: TextRole, text: string): TextRun[]
  /** Forgets the widths the client gave (its fonts changed). */
  forget(): void
}

/** The most rounds a tool wants something of its client in: its lists, then what it chose from them. */
const WANT_ROUNDS = 4

/** A line a view shows (`ViewLine` of apps/web scene/lines.ts). */
export interface ViewLine {
  id: string
  from: string
  to: string
  label?: string
  colour?: string
  line?: string
  uml?: unknown
  sysml?: unknown
  lifted: boolean
}

/** How a box of a shape is drawn (`ShapeDrawing` of apps/web shapes.ts). */
export interface ShapeDrawing {
  outline: string
  lines: string[]
  inset: { top: number; right: number; bottom: number; left: number }
  look?: 'ground' | 'none' | 'solid' | 'note'
  filled?: string[]
  strong?: true
}

/** A drill-down: the workspace with the view opened and its id, nothing that opens, or what the core does not take. */
export type DrillAnswer = { workspace: unknown; viewId: string } | { none: true } | { unported: string }
/** What a platform works out for a scene (#116): what the reader hides and looks through, how a label is measured, the engine's routes, icon titles. */
export interface SceneRequestInput {
  hidden?: string[]
  notesHidden?: boolean
  perspective?: { id: string; name: string; tags: { id: string; name: string }[] }
  labelMeasure?: { perCharacter: number; height: number }
  routes?: Record<string, { route: { x: number; y: number }[]; labelAt?: { x: number; y: number } }>
  frameRoutes?: Record<string, { route: { x: number; y: number }[]; labelAt?: { x: number; y: number } }>
  iconTitles?: Record<string, string>
  /** How wide the pictures of icons are for their height; one not in it is a square. */
  iconRatios?: Record<string, number>
  locked?: boolean
}

/**
 * The widths a client measured of runs no font of the core draws, as `[role, run, px]`, and
 * whether the core is to forget those it kept first: given with a request the core measures
 * (`measure: 'core'`), kept with those `text_layout` was given (src/text/ask.rs).
 */
export interface ClientWidthsGiven {
  widths?: readonly (readonly [TextRole, string, number])[]
  forget?: boolean
}

/**
 * What `sceneOfView` is asked with: a view, what a platform works out, and how its labels are
 * measured: as `input.labelMeasure` says (the scene corpus's), or by the core (`'core'`, slice 6b
 * of #116: a label of the role `label`, boxed as apps/web labelSize.ts boxes it).
 */
export interface SceneRequest extends ClientWidthsGiven {
  workspace: unknown
  view: string
  input?: SceneRequestInput
  measure?: 'core'
}

/**
 * What `displayListOf` is asked with: a view as `sceneOfView` takes it, how wide a text is (the
 * scene corpus's `perEm` of its font's size a UTF-16 unit, 0.6 unsaid; or the core's own layout,
 * `'core'`, its labels too), and the icons the reader has pictures of.
 */
export interface DisplayRequest extends ClientWidthsGiven {
  workspace: unknown
  view: string
  input?: SceneRequestInput
  measure?: { perEm: number } | 'core'
  icons?: readonly string[]
}

/** A step of the breadcrumb. */
export interface Crumb {
  viewId: string
  label: string
}
/** A workspace's file read, refused in the reference's words, or not taken by the core. */
export type WorkspaceFileAnswer = { name: string; entries: unknown[] } | { refused: string } | { unported: string }

/** The functions of the full build's module: those and src/wasm/full.rs's. */
interface CoreExports extends FullCanvasExports, TogetherExports {
  keep_ask(pointer: number, length: number): bigint
  keep_rule(pointer: number, length: number): bigint
  keep_copy(pointer: number, length: number): bigint
  home_ask(pointer: number, length: number): bigint
  room_open(pointer: number, length: number): bigint
  room_give(pointer: number, length: number): bigint
  room_ways(pointer: number, length: number): bigint
  room_free(pointer: number, length: number): bigint
  room_kept(pointer: number, length: number): bigint
  room_heard(pointer: number, length: number): bigint
  room_rule(pointer: number, length: number): bigint
  work_give(pointer: number, length: number): bigint
  work_free(pointer: number, length: number): bigint
  work_kept(pointer: number, length: number): bigint
  box_shape(pointer: number, length: number): bigint
  scene_of_view(pointer: number, length: number): bigint
  lines_of_view(pointer: number, length: number): bigint
  display_list(pointer: number, length: number): bigint
  picture(pointer: number, length: number): bigint
  text_blocks(pointer: number, length: number): bigint
  plain_lines(pointer: number, length: number): bigint
  kind_details(pointer: number, length: number): bigint
  graph_layout(pointer: number, length: number): bigint
  lines_laid(pointer: number, length: number): bigint
  deletion_impact(pointer: number, length: number): bigint
  impact_text(pointer: number, length: number): bigint
  session_tool(pointer: number, length: number): bigint
  session_tools(pointer: number, length: number): bigint
  session_editor(pointer: number, length: number): bigint
  tutorial_step(pointer: number, length: number): bigint
  ocl(pointer: number, length: number): bigint
  sysml_read(pointer: number, length: number): bigint
  sysml_judge(pointer: number, length: number): bigint
  sysml_view_edit(pointer: number, length: number): bigint
  sysml_diagram(pointer: number, length: number): bigint
  import_read(pointer: number, length: number): bigint
  import_rule(pointer: number, length: number): bigint
  example_rule(pointer: number, length: number): bigint
  import_xmi(pointer: number, length: number): bigint
  import_drawio_png(pointer: number, length: number): bigint
  import_xml(pointer: number, length: number): bigint
  layout_snap(pointer: number, length: number): bigint
  layout_route(pointer: number, length: number): bigint
  layout_arrange(pointer: number, length: number): bigint
}

/**
 * Start the core from its `.wasm` file, the full build's (`@drillgram/core/core.wasm`): the bytes,
 * or a `fetch` of it.
 */
export async function loadCore(source: CoreSource): Promise<Core> {
  const crossing = await crossingTo<CoreExports>(source)
  const { core, ask, answered } = crossing
  const canvas = canvasCore(crossing)
  const rest = fullCanvas(crossing)
  const { measuredRounds } = textRounds(crossing)

  // What every tool is given: the clock, the day and fresh ids, the client's own where it says none.
  const withClock = (options: ToolOptions) => ({ ...options, at: options.at ?? new Date().toISOString(), day: options.day ?? today(new Date()), ids: options.ids ?? [crypto.randomUUID(), crypto.randomUUID()] })

  return {
    ...canvas,
    text: rest.text,
    pictures: { ...canvas.pictures, hit: rest.hit },
    canvas: rest.canvas,
    ...togetherCore(crossing),
    keeping: {
      ask: (request) => answered<WorkStep>(ask(core.keep_ask, request)),
      first: (start) => answered(ask(core.keep_rule, { op: 'first', ...start })),
      outbox: (said) => answered<{ after: number; entries: unknown[] } | null>(ask(core.keep_rule, { op: 'outbox', text: said })) ?? undefined,
      fileName: (name) => answered<string>(ask(core.keep_rule, { op: 'fileName', name })),
      file: (name, entries, at) => answered<string>(ask(core.keep_rule, { op: 'file', name, entries, at })),
      copy: (start) => answered<WorkStep>(ask(core.keep_copy, start)),
      home: (request) => answered<WorkStep>(ask(core.home_ask, request)),
    },
    rooms: {
      open: (opening) => answered(ask(core.room_open, opening)),
      give: (room, now, input) => answered(ask(core.room_give, { room, now, input })),
      ways: (room) => answered(ask(core.room_ways, { room })),
      free: (room) => void answered<object>(ask(core.room_free, { room })),
      kept: () => answered<{ kept: number }>(ask(core.room_kept, '')).kept,
      heard: (told) => answered<WorkStep>(ask(core.room_heard, told)),
      rule: (asked) => answered(ask(core.room_rule, asked)),
    },
    works: {
      give: (work, given) => answered<WorkStep>(ask(core.work_give, { work, given })),
      free: (work) => void answered<object>(ask(core.work_free, { work })),
      kept: () => answered<{ kept: number }>(ask(core.work_kept, '')).kept,
    },
    boxShape: (shape, width, height) => answered<ShapeDrawing | null>(ask(core.box_shape, { shape, width, height })) ?? undefined,
    sceneOfView: (request, measure) => measuredRounds(core.scene_of_view, request, measure),
    linesOfView: (workspace, view, hidden) => answered<ViewLine[]>(ask(core.lines_of_view, { workspace, view, hidden })),
    displayListOf: (request, measure) => measuredRounds(core.display_list, request, measure),
    pictureOf: (request, measure) => measuredRounds(core.picture, request, measure),
    ocl: {
      parse: (said) => answered(ask(core.ocl, { op: 'parse', text: said })),
      parseExpression: (said) => answered(ask(core.ocl, { op: 'expression', text: said })),
      check: (workspace) => answered(ask(core.ocl, { op: 'check', workspace })),
      evaluate: (workspace, world, asks) => answered(ask(core.ocl, { op: 'evaluate', workspace, world, asks })),
    },
    textBlocks: (said) => answered(ask(core.text_blocks, { text: said })),
    plainLines: (said) => answered<string[]>(ask(core.plain_lines, { text: said })),
    kindDetails: (kind) => answered<KindDetails | { refused: string }>(ask(core.kind_details, { kind })),
    graphLayout: (graph) => answered(ask(core.graph_layout, graph)),
    linesLaid: (asked) => answered(ask(core.lines_laid, asked)),
    deletionImpact: (request) => answered<{ impact: DeletionImpact; text?: string } | { unported: string }>(ask(core.deletion_impact, request)),
    impactText: (impact, cards) => answered<string | null>(ask(core.impact_text, { impact, cards })),
    sessions: {
      ...canvas.sessions,
      ...rest.sessions,
      // The rounds of text_layout: a tool that draws asks for the widths it lacks, and is asked again.
      tool: (handle, name, args, options = {}, measure) => {
        const given = withClock(options)
        const so = widthsSoFar()
        for (;;) {
          const answer = answered<ToolAnswer>(ask(core.session_tool, { handle, name, ...(args !== undefined && { arguments: args }), ...given, widths: so.widths }))
          if (!('needs' in answer) || !measure) return answer
          const needs = so.lacking(answer.needs)
          so.take(needs, measure(needs))
        }
      },
      toolLater: async (handle, name, args, options, measure, client = {}) => {
        const { appIcons, courses, ...given } = withClock(options)
        let icons = appIcons
        let file = courses
        const so = widthsSoFar()
        for (let wanted = 0; wanted <= WANT_ROUNDS; ) {
          const answer = answered<ToolAnswer>(ask(core.session_tool, { handle, name, ...(args !== undefined && { arguments: args }), ...given, ...(icons && { appIcons: icons }), ...(file !== undefined && { courses: file }), widths: so.widths }))
          // The core keeps the app's icons and the courses: each goes across once.
          icons = undefined
          file = undefined
          if ('needs' in answer) {
            const needs = so.lacking(answer.needs)
            so.take(needs, await measure(needs))
          } else if (!('wants' in answer)) return answer
          else {
            wanted++
            for (const one of answer.wants) {
              if (one.want === 'workspaces') given.workspaces = (await client.otherWorkspaces?.()) ?? []
              else if (one.want === 'landscapes') given.landscapes = (await client.readLandscapes?.(one.chosen)) ?? { sources: [], unread: one.chosen.map((chosen) => chosen.name) }
              else if (one.want === 'appIcons') icons = (await client.appIcons?.()) ?? []
              else if (one.want === 'tutorials') given.tutorials = (await client.tutorials?.()) ?? null
              // Without the file no tool of the courses goes on: said by the rounds that run out.
              else if (one.want === 'courses') file = await client.courses?.()
              else if (one.want === 'iconSets') given.iconSets = (await client.iconSets?.()) ?? null
              else if (one.want === 'shortPaths') given.shortPaths = (await client.shortPaths?.()) ?? false
              else given.iconPictures = { ...given.iconPictures, [`${one.prefix}:${one.name}`]: (await client.iconPicture?.(one)) ?? null }
            }
          }
        }
        throw new CoreError(`the tool ${name} still wants something of its client after ${WANT_ROUNDS} rounds`)
      },
      ported: () => answered<string[]>(ask(core.session_tools, '')),
      notations: (handle) => answered(ask(core.session_editor, { handle, do: 'notations' })),
      stepsOffered: (handle) => answered(ask(core.session_editor, { handle, do: 'steps' })),
      interactionOffered: (handle) => answered(ask(core.session_editor, { handle, do: 'interaction' })),
      sysmlViewOffered: (handle) => answered(ask(core.session_editor, { handle, do: 'sysmlView' })),
      examplesOffered: (handle) => answered(ask(core.session_editor, { handle, do: 'examples' })),
      gatherOffered: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'gather' })),
      gatherSaid: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'gatherSaid' })),
      moveOffered: (handle, box) => answered(ask(core.session_editor, { handle, do: 'moveInto', box })),
      addsOffered: (handle, on) => answered(ask(core.session_editor, { handle, do: 'adds', ...on })),
      shapes: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'shapes' })),
      quickMenu: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'quickMenu' })),
      shapesFound: (handle, query, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'shapesFound', query })),
      kindsOffered: (handle, box, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'kinds', box })),
      iconsOffered: (handle, box, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'icons', box })),
      iconImport: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'importIcons' })),
      keyAsked: (handle) => answered(ask(core.session_editor, { handle, do: 'key' })),
      hintsOffered: (handle) => answered(ask(core.session_editor, { handle, do: 'hints' })),
      columnsOffered: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'columns' })),
      columnsPasted: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'columnsPasted' })),
      boxSaved: (handle, form, measure) => measuredRounds(core.session_editor, { ...form, handle, do: 'boxSaved', widths: [] } as object, measure) as { event: unknown } | { missing: Record<string, string> } | { refused: string } | { unported: string },
      boxPlaced: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'boxPlaced' })),
      rowsPasted: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'rowsPasted' })),
      boxForm: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'boxForm' })),
      lineForm: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'lineForm' })),
      lineSaved: (handle: number, asked: object) => answered(ask(core.session_editor, { ...asked, handle, do: 'lineSaved' })),
      modelViews: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'modelViews' })),
      lesson: (handle, asked, measure) => measuredRounds(core.session_editor, { ...asked, handle, do: 'lesson', widths: [] } as object, measure) as ReturnType<CoreSessions['lesson']>,
      lessonPressed: (handle, asked, measure) => measuredRounds(core.session_editor, { ...asked, handle, do: 'lessonPressed', widths: [] } as object, measure) as ReturnType<CoreSessions['lessonPressed']>,
      quizPressed: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'quizPressed' })),
      composeCompared: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'composeCompared' })),
      modelTree: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'modelTree' })),
      dependencyMatrix: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'dependencyMatrix' })),
      requirements: (handle) => answered(ask(core.session_editor, { handle, do: 'requirements' })),
      boxShownAt: (handle, box) => answered(ask(core.session_editor, { handle, do: 'boxShownAt', box })),
      modelGraph: (handle, measure) => measuredRounds(core.session_editor, { handle, do: 'modelGraph', widths: [] } as object, measure) as GraphDrawn | { unported: string },
      graphFile: (handle, asked, measure) => measuredRounds(core.session_editor, { ...asked, handle, do: 'graphFile', widths: [] } as object, measure) as { name: string; text: string } | { refused: string } | { unported: string },
      linesAsked: (handle, measure) => measuredRounds(core.session_editor, { handle, do: 'linesAsked', widths: [] } as object, measure) as LinesAsked | null | { unported: string },
      decisionsOffered: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'decisions' })),
      decisionOffered: (handle, number) => answered(ask(core.session_editor, { handle, do: 'decision', number })),
      decisionForm: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'decisionForm' })),
      decisionSaved: (handle, asked) => answered(ask(core.session_editor, { ...asked, handle, do: 'decisionSaved' })),
      decisionBadges: (handle) => answered(ask(core.session_editor, { handle, do: 'decisionBadges' })),
      decisionsFile: (handle) => answered(ask(core.session_editor, { handle, do: 'decisionsFile' })),
      exportsOffered: (handle) => answered(ask(core.session_editor, { handle, do: 'exports' })),
      viewerFile: (handle, at) => answered(ask(core.session_editor, { handle, do: 'viewerFile', at })),
      comments: (handle) => answered(ask(core.session_editor, { handle, do: 'comments' })),
      comment: (handle, event, at) => answered(ask(core.session_editor, { handle, do: 'comment', event, at })),
      restore: (handle) => answered(ask(core.session_editor, { handle, do: 'restore' })),
    },
    courses: {
      step: (request) => answered(ask(core.tutorial_step, request)),
      cards: (request) => answered(ask(core.tutorial_step, { ...request, do: 'cards' })),
      places: (request) => answered(ask(core.tutorial_step, { ...request, do: 'places' })),
      press: (request) => answered(ask(core.tutorial_step, { ...request, do: 'press' })),
    },
    layout: {
      snap: (request) => answered(ask(core.layout_snap, request)),
      route: (request) => answered(ask(core.layout_route, request)),
      arrange: (request) => answered(ask(core.layout_arrange, request)),
    },
    sysml: {
      read: (said, kerml = false) => answered(ask(core.sysml_read, { text: said, kerml })),
      judge: (said, filters, kerml = false) => answered(ask(core.sysml_judge, { text: said, kerml, filters })),
      diagram: (from, context = []) => answered(ask(core.sysml_diagram, typeof from === 'string' ? { text: from, context } : { files: from, context })),
      viewEdit: (workspace, view, change) => answered(ask(core.sysml_view_edit, { workspace, view, change })),
    },
    imports: {
      read: (format, said) => answered(ask(core.import_read, { format, text: said })),
      formats: () => answered<{ formats: ImportFormatOffered[] }>(ask(core.import_rule, { do: 'formats' })).formats,
      sysmlFiles: (names, folder) => answered(ask(core.import_rule, { do: 'sysmlFiles', names, folder })),
      readAs: (format, said) => answered(ask(core.import_rule, { do: 'readAs', format, text: said })),
      sysmlRefused: (said, of, name, file) => answered<{ says: string }>(ask(core.import_rule, { do: 'sysmlRefused', said, text: of, name, file })).says,
      shown: (said, file) => answered(ask(core.import_rule, { do: 'shown', text: said, ...file })),
      fieldAtMost: () => answered<{ units: number }>(ask(core.import_rule, { do: 'fieldAtMost' })).units,
      named: (said, name) => answered<{ says: string }>(ask(core.import_rule, { do: 'named', said, name })).says,
      xmi: (said, interaction) => answered(ask(core.import_xmi, { text: said, interaction })),
      drawioOfPng: (png) => answered(ask(core.import_drawio_png, png)),
      xml: (said) => answered(ask(core.import_xml, said)),
    },
    examples: {
      catalogue: () => answered<{ groups: { group: string; examples: ExampleOffered[] }[] }>(ask(core.example_rule, { do: 'catalogue' })).groups,
      preview: (workspace) => answered<Pictured>(ask(core.example_rule, { do: 'preview', workspace })),
    },
  }
}
