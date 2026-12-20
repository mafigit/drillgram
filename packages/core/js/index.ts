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
}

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
  }
}
