// The JavaScript side of the core (src/wasm.rs is the other): requests and answers travel as JSON
// text through the WebAssembly module's memory, as the layout engine's do.
import type { GatheredSource, View, Workspace, WorkspaceEvent } from '@drillgram/model'
import type { ArrangeRequest, ArrangeResponse, RouteRequest, Routes, SnapPlace, SnapRequest } from '../../layout/js/index'
import type { ConstraintCheck, OclDocument, OclExpression, OclParsed, OclSyntaxError } from '@drillgram/model/ocl'
import { canvasRules } from './canvas'
import type { CanvasBox, CanvasFocus, CardDrag, CardPull, CardResized, CardStep, CardsDropped, CardsHeld, CoreCanvas, KeyAnswered, KeyOpen, KeyWhere, LookStep, PressedKey, SameSizes, SeenAsked, SeenPlace, SelectionActs, SelectionDelete, SessionLook } from './canvas'
import type { CorePictures } from './pictures'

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
export type LogProblem = 'offline' | 'signInEnded' | 'online' | 'conflict' | 'signedOut' | 'readOnly' | 'gone'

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
  open(start: { who?: string; head: number; entries: readonly unknown[]; waiting?: { after: number; entries: readonly unknown[] } }): (LogAnswer & { log: number; shown: LogShown }) | { unported: string }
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
  | { as: 'live'; now: number }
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
  | { do: 'read'; request: number; after: number }
  | { do: 'append'; request: number; after: number; entries: unknown[] }
  | { do: 'wrote' | 'moved' }
  | { do: 'joined'; workspace: string; you: string }
  | { do: 'answered'; request: number; data: unknown }
  | { do: 'refused'; request: number; status: number }
  | { do: 'failed' | 'ended' | 'odd' | 'unported'; why: string }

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

/** What the full build answers. */
export interface Core extends SmallCore {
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
   * as `displayListOf` is, `input.iconTitles` for the titles of its icons; `{unported}` likewise.
   */
  pictureOf(request: DisplayRequest, measure?: ClientMeasure): unknown
  /** Pictures the core keeps by handle (#119): what became of one after a change, by id, and the pieces of a part of it. */
  pictures: CorePictures
  /** A card's Markdown read, as blocks (`textBlocks`, apps/web lib/markdown.ts). */
  textBlocks(text: string): unknown[]
  /** A card's Markdown text as the plain lines a picture draws (`plainLines`, apps/web lib/markdown.ts). */
  plainLines(text: string): string[]
  /** Which details a box of a kind takes (`kindDetails`, #105); `{refused}` for what is no kind. */
  kindDetails(kind: string): KindDetails | { refused: string }
  /**
   * What "Delete" on cards of a view takes with it (`deletionImpact`) and its words (`impactText`),
   * `workspace` with the view opened; `{unported}` where the core does not take them off yet.
   */
  deletionImpact(request: { workspace: unknown; view: string; objects: readonly string[] }): { impact: DeletionImpact; text?: string } | { unported: string }
  /** A delete's impact in words, for `cards` cards (`impactText`); null where it takes nothing. */
  impactText(impact: DeletionImpact, cards: number): string | null
  /** Text measured, broken and cut with the core's fonts, and the room of cards (#116, slice 5). */
  text: CoreText
  /** Where cards go and lines run (#119): the layout engine, for a client with none of its own. */
  layout: CoreLayout
  /** OCL read, evaluated and checked (`@drillgram/model/ocl`, #119 slice 3d), to be compared on its own. */
  ocl: CoreOcl
  /** Sessions the core keeps by handle (#119): a history, the open view, the reader's lens, and the agent's tools run on them. */
  sessions: CoreSessions
  /** The canvas's pure rules (#119): fits, what a selection lights, labels far out, the bar over a card. */
  canvas: CoreCanvas<ClientMeasure>
  /** The steps of the courses, one at a time: what a lesson asks beside the agent's tools (#119). */
  courses: CoreCourses
  /** SysML v2's textual notation, read as the model's `sysml-text` entry reads it (#119). */
  sysml: CoreSysml
  /** Texts of other tools read as the import reads them (#119): Mermaid's, PlantUML's, D2, Docker Compose, Excalidraw's drawings and draw.io's diagrams so far. */
  imports: CoreImports
}

export interface CoreImports {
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
   * diagram, where the text's layout places its boxes, and how many members it keeps as text; or
   * why not, in the words of the web app's worker (`sysmlProblemText`).
   */
  diagram(from: string | readonly { name: string; text: string }[], context?: readonly string[]): { read: { diagram: unknown; places: Record<string, unknown>; kept: number } } | { refused: string } | { unported: string }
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

/** The courses' steps in the core, without a session (src/tutorial/ask.rs). */
export interface CoreCourses {
  step(ask: StepAsk): StepSaid | { unported: string } | { wants: ToolWant[] }
}

/** The client's day as `dayOf` says it: its own calendar's. */
const today = (moment: Date) => `${moment.getFullYear()}-${String(moment.getMonth() + 1).padStart(2, '0')}-${String(moment.getDate()).padStart(2, '0')}`

/** Sessions the core keeps in its memory by handle, until freed (src/session/). */
export interface CoreSessions {
  /** A session on a history (the empty workspace's, or one made without the core, its log applied again), the Overview open. */
  open(start?: { base: Workspace } | { history: { base: Workspace; log: readonly unknown[]; cursor: number; comments: readonly unknown[] } }): number | { unported: string } | { odd: string }
  free(handle: number): void
  set(handle: number, settings: SessionSettings): void
  /** What it holds now, its log from the entry `from` on (all without). */
  state(handle: number, from?: number): SessionState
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
  /** Where the card of `event`, an `objectAdded` for the open view asked for nowhere in particular, goes so that it is seen (J124). */
  placeNew(handle: number, event: object, seen: SeenAsked, measure?: ClientMeasure): SeenPlace | { unported: string }
  /** What a key does: `keyPressed` of the canvas's rules, with what the session knows of the open view, its selection and its lock. */
  key(handle: number, press: PressedKey, where?: Omit<KeyWhere, 'card'> & { card?: string }, open?: KeyOpen): KeyAnswered | { unported: string }
  /**
   * Runs an agent's tool on it, as `runAgentTool` does: `at` the client's clock for a change it
   * makes (now, unsaid), `day` its day there (YYYY-MM-DD, the client's own: today, unsaid), `ids`
   * fresh ids for what a tool makes, a comment thread and its first comment (two of
   * `crypto.randomUUID`, unsaid); `measure` measures the runs no font of the core draws, in rounds.
   */
  tool(handle: number, name: string, args: unknown, options?: ToolOptions, measure?: ClientMeasure): ToolAnswer
  /**
   * An event of the editor's own, as DiagramEditor.vue dispatches it on the view open (#105:
   * `cardsRemoved`), recorded as a tool's change: `{changed}`, `{refused}` or `{unported}`.
   */
  event(handle: number, event: unknown, at: string): { changed: boolean } | { refused: string } | { unported: string }
  /**
   * The same for a client that answers later (its server, its storage, a worker): what the tool
   * wants beside its arguments is asked of `client` and given with the next ask, so that a tool
   * brings a workspace, a library or a picture across only where it reads it. The tool runs from
   * its start each time, on the session as it is then.
   */
  toolLater(handle: number, name: string, args: unknown, options: ToolOptions, measure: ClientMeasure | ClientMeasureLater, client?: ToolClient): Promise<Exclude<ToolAnswer, { needs: unknown } | { wants: unknown }>>
  /** The tools the core runs. */
  ported(): string[]
  /** How many sessions it keeps. */
  kept(): number
}

/** A box of the model a view can take, and where it stands: "Overview" or "Inside Web Shop › API" (apps/web session/offers.ts). */
export interface PlaceableOffer {
  id: string
  name: string
  kind: string
  where: string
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

/** How many times a layout asks the client for widths before it gives up. */
const TEXT_ROUNDS = 6
/** The most rounds a tool wants something of its client in: its lists, then what it chose from them. */
const WANT_ROUNDS = 4

/** A text without lone surrogates (half of a character, which JSON for the core cannot carry): each one U+FFFD, as a browser draws it. */
const wellFormed = (text: string) => text.replace(/\p{Cs}/gu, '\ufffd')

/** An ask whose texts are well formed. */
function wellFormedAsk(ask: TextAsk): TextAsk {
  if (ask.op !== 'cardRoom' && ask.op !== 'cardFits') return { ...ask, text: wellFormed(ask.text) }
  const { card } = ask
  return { ...ask, card: { ...card, name: wellFormed(card.name), ...(card.description !== undefined && { description: wellFormed(card.description) }), ...(card.technology !== undefined && { technology: wellFormed(card.technology) }) } }
}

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

export class CoreError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CoreError'
  }
}

/** The functions of the small build's module (src/boundary.rs). */
interface SmallExports {
  memory: WebAssembly.Memory
  alloc(length: number): number
  dealloc(pointer: number, length: number): void
  apply(pointer: number, length: number): bigint
  roundtrip(pointer: number, length: number): bigint
  ported(pointer: number, length: number): bigint
  replay(pointer: number, length: number): bigint
  landscape_of(pointer: number, length: number): bigint
  parse_history(pointer: number, length: number): bigint
  drill_down(pointer: number, length: number): bigint
  breadcrumb(pointer: number, length: number): bigint
  read_workspace_file(pointer: number, length: number): bigint
  history_open(pointer: number, length: number): bigint
  history_adopt(pointer: number, length: number): bigint
  history_fork(pointer: number, length: number): bigint
  history_free(pointer: number, length: number): bigint
  history_do(pointer: number, length: number): bigint
  history_view(pointer: number, length: number): bigint
  history_kept(pointer: number, length: number): bigint
  log_open(pointer: number, length: number): bigint
  log_give(pointer: number, length: number): bigint
  log_state(pointer: number, length: number): bigint
  log_words(pointer: number, length: number): bigint
  log_try(pointer: number, length: number): bigint
  log_opened(pointer: number, length: number): bigint
  words(pointer: number, length: number): bigint
  log_free(pointer: number, length: number): bigint
  log_kept(pointer: number, length: number): bigint
}

/** The functions of the full build's module: those and src/wasm.rs's. */
interface CoreExports extends SmallExports {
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
  picture_keep(pointer: number, length: number): bigint
  picture_pieces(pointer: number, length: number): bigint
  picture_free(pointer: number, length: number): bigint
  picture_kept(pointer: number, length: number): bigint
  text_blocks(pointer: number, length: number): bigint
  plain_lines(pointer: number, length: number): bigint
  kind_details(pointer: number, length: number): bigint
  deletion_impact(pointer: number, length: number): bigint
  impact_text(pointer: number, length: number): bigint
  session_event(pointer: number, length: number): bigint
  text_layout(pointer: number, length: number): bigint
  text_roles(pointer: number, length: number): bigint
  session_open(pointer: number, length: number): bigint
  session_free(pointer: number, length: number): bigint
  session_set(pointer: number, length: number): bigint
  session_state(pointer: number, length: number): bigint
  session_shown(pointer: number, length: number): bigint
  session_tool(pointer: number, length: number): bigint
  session_look(pointer: number, length: number): bigint
  canvas_rule(pointer: number, length: number): bigint
  session_tools(pointer: number, length: number): bigint
  session_kept(pointer: number, length: number): bigint
  tutorial_step(pointer: number, length: number): bigint
  ocl(pointer: number, length: number): bigint
  sysml_read(pointer: number, length: number): bigint
  sysml_judge(pointer: number, length: number): bigint
  sysml_view_edit(pointer: number, length: number): bigint
  sysml_diagram(pointer: number, length: number): bigint
  import_read(pointer: number, length: number): bigint
  import_xmi(pointer: number, length: number): bigint
  import_drawio_png(pointer: number, length: number): bigint
  import_xml(pointer: number, length: number): bigint
  layout_snap(pointer: number, length: number): bigint
  layout_route(pointer: number, length: number): bigint
  layout_arrange(pointer: number, length: number): bigint
}

/** The bytes of a `.wasm` file, a `fetch` of it, or it compiled already: a page hands that to its workers. */
export type CoreSource = BufferSource | Response | PromiseLike<Response> | WebAssembly.Module

/** The way across to a core: its functions, and a request and its answer as text. */
interface Crossing<Exports> {
  core: Exports
  ask(call: (pointer: number, length: number) => bigint, request: unknown): string
  answered<T>(text: string): T
}

// `source` by what it is and not by its type: TypeScript takes everything for a compiled module.
async function instanceOf(source: unknown): Promise<WebAssembly.Instance> {
  if (source instanceof WebAssembly.Module) return WebAssembly.instantiate(source)
  const bytes = source instanceof ArrayBuffer || ArrayBuffer.isView(source) ? (source as BufferSource) : await ((await source) as Response).arrayBuffer()
  return (await WebAssembly.instantiate(bytes)).instance
}

async function crossingTo<Exports extends SmallExports>(source: CoreSource): Promise<Crossing<Exports>> {
  const core = (await instanceOf(source)).exports as unknown as Exports
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()

  function ask(call: (pointer: number, length: number) => bigint, request: unknown): string {
    const input = request instanceof Uint8Array ? request : encoder.encode(typeof request === 'string' ? request : JSON.stringify(request))
    const pointer = core.alloc(input.length)
    new Uint8Array(core.memory.buffer, pointer, input.length).set(input)
    const packed = BigInt.asUintN(64, call(pointer, input.length))
    core.dealloc(pointer, input.length)
    const answerPointer = Number(packed >> 32n)
    const answerLength = Number(packed & 0xffff_ffffn)
    // The memory may have grown during the call: look at its buffer only now.
    const text = decoder.decode(new Uint8Array(core.memory.buffer, answerPointer, answerLength))
    core.dealloc(answerPointer, answerLength)
    return text
  }

  function answered<T>(text: string): T {
    const answer = JSON.parse(text) as T | { error: string }
    // A text of an error is the core's own; where a text of OCL does not parse is an answer.
    if (typeof answer === 'object' && answer !== null && 'error' in answer && typeof answer.error === 'string') throw new CoreError(answer.error)
    return answer as T
  }

  return { core, ask, answered }
}

function smallCore({ core, ask, answered }: Crossing<SmallExports>): SmallCore {
  return {
    apply: (request) => answered<CoreAnswer>(ask(core.apply, request)),
    roundtrip: (workspace) => {
      const text = ask(core.roundtrip, workspace)
      answered<unknown>(text)
      return text
    },
    ported: () => answered<string[]>(ask(core.ported, '')),
    replay: (request) => answered<HistoryAnswer>(ask(core.replay, request)),
    landscapeOf: (request) => answered<{ source: GatheredSource } | { unported: string }>(ask(core.landscape_of, request)),
    parseHistory: (text) => answered<HistoryAnswer>(ask(core.parse_history, text)),
    drillDown: (request) => answered<DrillAnswer>(ask(core.drill_down, request)),
    breadcrumb: (request) => answered<Crumb[]>(ask(core.breadcrumb, request)),
    readWorkspaceFile: (text) => answered<WorkspaceFileAnswer>(ask(core.read_workspace_file, text)),
    words: (request) => answered<ChangeWords | { unported: string }>(ask(core.words, request)),
    histories: {
      open: (base) => answered<{ handle: number }>(ask(core.history_open, base === undefined ? {} : { base })).handle,
      adopt: (history) => {
        const answer = answered<{ handle: number } | { unported: string } | { odd: string }>(ask(core.history_adopt, history))
        return 'handle' in answer ? answer.handle : answer
      },
      fork: (handle) => answered<{ handle: number }>(ask(core.history_fork, { handle })).handle,
      free: (handle) => void answered<object>(ask(core.history_free, { handle })),
      apply: (handle, operation) => answered<OperationAnswer>(ask(core.history_do, { handle, ...operation })),
      view: (handle, from = 0) => answered<HistoryView>(ask(core.history_view, { handle, from })),
      kept: () => answered<{ kept: number }>(ask(core.history_kept, '')).kept,
    },
    logs: {
      open: (start) => answered(ask(core.log_open, start)),
      give: (log, input) => answered<LogAnswer>(ask(core.log_give, { log, input })),
      state: (log, at) => answered<Workspace>(ask(core.log_state, { log, at })),
      words: (log, from, to) => answered<(ChangeWords | { unported: string })[]>(ask(core.log_words, { log, from, to })),
      tried: (log, asked) => answered<TriedAnswer>(ask(core.log_try, { log, ...asked })),
      opened: (log, views) => answered<ReturnType<CoreLogs['opened']>>(ask(core.log_opened, { log, views })),
      free: (log) => void answered<object>(ask(core.log_free, { log })),
      kept: () => answered<{ kept: number }>(ask(core.log_kept, '')).kept,
    },
  }
}

/**
 * Start the core from the small build's `.wasm` file (`@drillgram/core/small.wasm`), a fifth of the
 * full one, or from the full one's.
 */
export async function loadSmallCore(source: CoreSource): Promise<SmallCore> {
  return smallCore(await crossingTo<SmallExports>(source))
}

/**
 * Start the core from its `.wasm` file, the full build's (`@drillgram/core/core.wasm`): the bytes,
 * or a `fetch` of it.
 */
export async function loadCore(source: CoreSource): Promise<Core> {
  const crossing = await crossingTo<CoreExports>(source)
  const { core, ask, answered } = crossing

  // The rounds of src/text/ask.rs: ask; where the core needs widths of runs, measure them and ask again.
  type Laid = { answers: unknown[] } | { needs: [TextRole, string][] }
  const measuredRuns = (needs: [TextRole, string][], measured: readonly number[]) => needs.map(([role, run], i) => [role, run, measured[i]!] as const)
  const tooMany = () => new CoreError(`the core still needs widths after ${TEXT_ROUNDS} rounds`)
  function layout(given: readonly TextAsk[], measure: ClientMeasure): unknown[] {
    const asks = given.map(wellFormedAsk)
    let widths: (readonly [TextRole, string, number])[] = []
    for (let round = 0; round < TEXT_ROUNDS; round++) {
      const answer = answered<Laid>(ask(core.text_layout, { asks, widths }))
      if ('answers' in answer) return answer.answers
      widths = measuredRuns(answer.needs, measure(answer.needs))
    }
    throw tooMany()
  }
  async function layoutLater(given: readonly TextAsk[], measure: ClientMeasureLater): Promise<unknown[]> {
    const asks = given.map(wellFormedAsk)
    let widths: (readonly [TextRole, string, number])[] = []
    for (let round = 0; round < TEXT_ROUNDS; round++) {
      const answer = answered<Laid>(ask(core.text_layout, { asks, widths }))
      if ('answers' in answer) return answer.answers
      widths = measuredRuns(answer.needs, await measure(answer.needs))
    }
    throw tooMany()
  }

  // A scene or a display list the core measures, in the rounds of text_layout: where it needs widths
  // of runs and the caller gave a client, measure them and ask again; without one, its `{needs}`.
  function measuredRounds(asked: (pointer: number, length: number) => bigint, request: ClientWidthsGiven, measure?: ClientMeasure): unknown {
    let widths = request.widths ?? []
    let forget = request.forget
    for (let round = 0; round < TEXT_ROUNDS; round++) {
      const answer = answered<unknown>(ask(asked, { ...request, widths, ...(forget && { forget }) }))
      const needs = typeof answer === 'object' && answer !== null && 'needs' in answer ? (answer as { needs: [TextRole, string][] }).needs : undefined
      if (!needs || !measure) return answer
      widths = measuredRuns(needs, measure(needs))
      forget = undefined
    }
    throw tooMany()
  }

  // For what is seldom asked a width of the client: a client that measures none says so.
  const noClient: ClientMeasure = () => {
    throw new CoreError('a run no font of the core draws needs the width a client measured')
  }

  const text: CoreText = {
    roles: () => answered<RoleFont[]>(ask(core.text_roles, '')),
    layout,
    layoutLater,
    width: (role, said, measure) => layout([{ op: 'width', role, text: said }], measure)[0] as number,
    wrap: (role, said, width, most, measure) => layout([{ op: 'wrap', role, text: said, width, ...(most !== undefined && Number.isFinite(most) && { most }) }], measure)[0] as string[],
    truncate: (role, said, width, measure) => layout([{ op: 'truncate', role, text: said, width }], measure)[0] as string,
    cardRoom: (card, measure) => layout([{ op: 'cardRoom', card }], measure)[0] as CardRoomAnswer,
    cardFits: (card, size, measure) => layout([{ op: 'cardFits', card, size }], measure)[0] as CardFitsAnswer,
    runs: (role, said) =>
      layout([{ op: 'runs', role, text: said }], () => {
        throw new CoreError('runs need no widths')
      })[0] as TextRun[],
    forget: () => void answered<object>(ask(core.text_layout, { forget: true })),
  }

  // What every tool is given: the clock, the day and fresh ids, the client's own where it says none.
  const withClock = (options: ToolOptions) => ({ ...options, at: options.at ?? new Date().toISOString(), day: options.day ?? today(new Date()), ids: options.ids ?? [crypto.randomUUID(), crypto.randomUUID()] })

  return {
    text,
    ...smallCore(crossing),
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
    pictures: {
      keep: (request, measure) => measuredRounds(core.picture_keep, request, measure) as ReturnType<CorePictures['keep']>,
      pieces: (handle, which = {}, zoom) => answered(ask(core.picture_pieces, { handle, ...which, zoom })),
      free: (handle) => void answered<object>(ask(core.picture_free, { handle })),
      kept: () => answered<{ kept: number }>(ask(core.picture_kept, '')).kept,
    },
    ocl: {
      parse: (said) => answered(ask(core.ocl, { op: 'parse', text: said })),
      parseExpression: (said) => answered(ask(core.ocl, { op: 'expression', text: said })),
      check: (workspace) => answered(ask(core.ocl, { op: 'check', workspace })),
      evaluate: (workspace, world, asks) => answered(ask(core.ocl, { op: 'evaluate', workspace, world, asks })),
    },
    textBlocks: (said) => answered(ask(core.text_blocks, { text: said })),
    plainLines: (said) => answered<string[]>(ask(core.plain_lines, { text: said })),
    kindDetails: (kind) => answered<KindDetails | { refused: string }>(ask(core.kind_details, { kind })),
    deletionImpact: (request) => answered<{ impact: DeletionImpact; text?: string } | { unported: string }>(ask(core.deletion_impact, request)),
    impactText: (impact, cards) => answered<string | null>(ask(core.impact_text, { impact, cards })),
    sessions: {
      open: (start) => {
        const answer = answered<{ handle: number } | { unported: string } | { odd: string }>(ask(core.session_open, start ?? {}))
        return 'handle' in answer ? answer.handle : answer
      },
      free: (handle) => void answered<object>(ask(core.session_free, { handle })),
      set: (handle, settings) => void answered<object>(ask(core.session_set, { handle, ...settings })),
      event: (handle, event, at) => answered<{ changed: boolean } | { refused: string } | { unported: string }>(ask(core.session_event, { handle, event, at })),
      state: (handle, from = 0) => answered<SessionState>(ask(core.session_state, { handle, from })),
      shown: (handle) => {
        const answer = answered<SessionShown | { unported: string }>(ask(core.session_shown, { handle }))
        if ('unported' in answer) throw new CoreError(answer.unported)
        return answer
      },
      look: (handle, step, measure = noClient) => {
        const asked = { ...step, handle, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as SessionLook | { unported: string }
      },
      focus: (handle, played) => {
        const answer = answered<Record<'cards' | 'edges' | 'flowing', string[]> | { unported: string }>(ask(core.session_look, { handle, do: 'focus', played }))
        return 'unported' in answer ? answer : { cards: new Set(answer.cards), edges: new Set(answer.edges), flowing: new Set(answer.flowing) }
      },
      acts: (handle, card) => answered(ask(core.session_look, { handle, do: 'acts', card })),
      placeable: (handle) => answered(ask(core.session_look, { handle, do: 'placeable' })),
      deletion: (handle, cards, left) => answered(ask(core.session_look, { handle, do: 'deletion', cards, left })),
      deletionTitle: (handle) => answered(ask(core.session_look, { handle, do: 'deletionTitle' })),
      pull: (handle, pull, measure = noClient) => {
        const asked = { ...pull, handle, do: 'pull', widths: [] }
        return measuredRounds(core.session_look, asked, measure) as CanvasBox | null | { unported: string }
      },
      resize: (handle, card, box, at, measure = noClient) => {
        const asked = { handle, do: 'resize', card, box, at, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as CardResized | null | { unported: string }
      },
      sameSizes: (handle, card, box, changed) => answered(ask(core.session_look, { handle, do: 'sameSizes', card, box, changed })),
      drag: (handle, drag, measure = noClient) => {
        const asked = { ...drag, handle, do: 'drag', widths: [] }
        return measuredRounds(core.session_look, asked, measure) as CardsHeld | null | { unported: string }
      },
      drop: (handle, drop, at, measure = noClient) => {
        const asked = { ...drop, handle, do: 'drop', at, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as CardsDropped | null | { unported: string }
      },
      placeNew: (handle, event, seen, measure = noClient) => {
        const asked = { ...seen, handle, do: 'placeNew', event, widths: [] }
        return measuredRounds(core.session_look, asked, measure) as SeenPlace | { unported: string }
      },
      key: (handle, press, where = {}, open = {}) => answered(ask(core.session_look, { handle, do: 'key', press, where, open })),
      // The rounds of text_layout: a tool that draws asks for the widths it lacks, and is asked again.
      tool: (handle, name, args, options = {}, measure) => {
        const given = withClock(options)
        let widths: (readonly [TextRole, string, number])[] = []
        for (let round = 0; round < TEXT_ROUNDS; round++) {
          const answer = answered<ToolAnswer>(ask(core.session_tool, { handle, name, ...(args !== undefined && { arguments: args }), ...given, widths }))
          if (!('needs' in answer) || !measure) return answer
          widths = measuredRuns(answer.needs, measure(answer.needs))
        }
        throw tooMany()
      },
      toolLater: async (handle, name, args, options, measure, client = {}) => {
        const { appIcons, courses, ...given } = withClock(options)
        let icons = appIcons
        let file = courses
        let widths: (readonly [TextRole, string, number])[] = []
        for (let round = 0; round < TEXT_ROUNDS + WANT_ROUNDS; round++) {
          const answer = answered<ToolAnswer>(ask(core.session_tool, { handle, name, ...(args !== undefined && { arguments: args }), ...given, ...(icons && { appIcons: icons }), ...(file !== undefined && { courses: file }), widths }))
          // The core keeps the app's icons, the courses and the widths of a round: each goes across once.
          icons = undefined
          file = undefined
          widths = []
          if ('needs' in answer) widths = measuredRuns(answer.needs, await measure(answer.needs))
          else if (!('wants' in answer)) return answer
          else {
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
        throw new CoreError(`the tool ${name} still wants something of its client after ${TEXT_ROUNDS + WANT_ROUNDS} rounds`)
      },
      ported: () => answered<string[]>(ask(core.session_tools, '')),
      kept: () => answered<{ kept: number }>(ask(core.session_kept, '')).kept,
    },
    canvas: canvasRules<ClientMeasure>((rule) => answered(ask(core.canvas_rule, rule)), <T,>(rule: object, measure: ClientMeasure) => measuredRounds(core.canvas_rule, rule, measure) as T),
    courses: { step: (request) => answered(ask(core.tutorial_step, request)) },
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
      xmi: (said, interaction) => answered(ask(core.import_xmi, { text: said, interaction })),
      drawioOfPng: (png) => answered(ask(core.import_drawio_png, png)),
      xml: (said) => answered(ask(core.import_xml, said)),
    },
  }
}
