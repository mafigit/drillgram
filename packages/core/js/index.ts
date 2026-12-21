// The JavaScript side of the core (src/wasm.rs is the other): requests and answers travel as JSON
// text through the WebAssembly module's memory, as the layout engine's do.
import type { Workspace, WorkspaceEvent } from '@drillgram/model'

/** What the core says to an event. */
export type CoreAnswer =
  | { workspace: Workspace }
  /** The event changes nothing: the reference gives back the same workspace. */
  | { same: true }
  /** A kind of change the core does not apply yet. */
  | { unported: string }
  /** A field the core does not read yet. */
  | { odd: string }

/** A history as the core gives it to be compared: every state of it too. */
export interface CoreHistory {
  base: Workspace
  log: unknown[]
  cursor: number
  comments: unknown[]
  states: Workspace[]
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

export interface Core {
  /** The workspace after an event. `request` may be the JSON text of `{ workspace, event }` already. */
  apply(request: { workspace: Workspace; event: WorkspaceEvent } | string): CoreAnswer
  /** A workspace read and written again: what the core keeps of it, as text. */
  roundtrip(workspace: Workspace | string): string
  /** The kinds of event the core applies. */
  ported(): string[]
  /** What entries of a log add up to (`replay`), from the history started at `base`, or the empty one. */
  replay(request: { base?: Workspace; entries: readonly unknown[] } | string): HistoryAnswer
  /** A saved history read, its log replayed (`parseHistory`). */
  parseHistory(text: string): HistoryAnswer
  /** What opens when a box is opened from a view (`drillDown`, #115). */
  drillDown(request: { workspace: unknown; view: string; box: string }): DrillAnswer
  /** The trail from the Overview down to a view (`breadcrumb`, #115). */
  breadcrumb(request: { workspace: unknown; view: string }): Crumb[]
  /** A workspace's file read (`readWorkspaceFile`, #115): its name and its entries since the last clear. */
  readWorkspaceFile(text: string): WorkspaceFileAnswer
  histories: CoreHistories
}

/** A drill-down: the workspace with the view opened and its id, nothing that opens, or what the core does not take. */
export type DrillAnswer = { workspace: unknown; viewId: string } | { none: true } | { unported: string }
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

interface CoreExports {
  memory: WebAssembly.Memory
  alloc(length: number): number
  dealloc(pointer: number, length: number): void
  apply(pointer: number, length: number): bigint
  roundtrip(pointer: number, length: number): bigint
  ported(pointer: number, length: number): bigint
  replay(pointer: number, length: number): bigint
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
}

/**
 * Start the core from its `.wasm` file: the bytes, or a `fetch` of it. In the web app:
 * `loadCore(fetch(new URL('@drillgram/core/core.wasm', import.meta.url)))`.
 */
export async function loadCore(source: BufferSource | Response | PromiseLike<Response>): Promise<Core> {
  const bytes = source instanceof ArrayBuffer || ArrayBuffer.isView(source) ? source : await (await source).arrayBuffer()
  const { instance } = await WebAssembly.instantiate(bytes as BufferSource)
  const core = instance.exports as unknown as CoreExports
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()

  function ask(call: (pointer: number, length: number) => bigint, request: unknown): string {
    const input = encoder.encode(typeof request === 'string' ? request : JSON.stringify(request))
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
    if (typeof answer === 'object' && answer !== null && 'error' in answer) throw new CoreError(answer.error)
    return answer as T
  }

  return {
    apply: (request) => answered<CoreAnswer>(ask(core.apply, request)),
    roundtrip: (workspace) => {
      const text = ask(core.roundtrip, workspace)
      answered<unknown>(text)
      return text
    },
    ported: () => answered<string[]>(ask(core.ported, '')),
    replay: (request) => answered<HistoryAnswer>(ask(core.replay, request)),
    parseHistory: (text) => answered<HistoryAnswer>(ask(core.parse_history, text)),
    drillDown: (request) => answered<DrillAnswer>(ask(core.drill_down, request)),
    breadcrumb: (request) => answered<Crumb[]>(ask(core.breadcrumb, request)),
    readWorkspaceFile: (text) => answered<WorkspaceFileAnswer>(ask(core.read_workspace_file, text)),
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
  }
}
