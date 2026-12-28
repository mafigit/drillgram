// The way across to a build of the core, and what every build answers (`SmallCore`): all a page needs
// that opens a workspace. By itself here, so that nothing else comes with it.
import type { GatheredSource, Workspace } from '@drillgram/model'
import type { ChangeWords, CoreAnswer, CoreLogs, Crumb, DrillAnswer, HistoryAnswer, HistoryView, LogAnswer, OperationAnswer, SmallCore, TriedAnswer, WorkspaceFileAnswer } from './index'

export class CoreError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CoreError'
  }
}

/** The functions of the small build's module (src/boundary.rs). */
export interface SmallExports {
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

/** The bytes of a `.wasm` file, a `fetch` of it, or it compiled already: a page hands that to its workers. */
export type CoreSource = BufferSource | Response | PromiseLike<Response> | WebAssembly.Module

/**
 * The way across to a core: its functions, and a request and its answer as text. A core that breaks
 * (a trap) may hold anything after it: whoever hears of it (`onBroken`) hears it at once and once,
 * and it is asked nothing more.
 */
export interface Crossing<Exports> {
  core: Exports
  ask(call: (pointer: number, length: number) => bigint, request: unknown): string
  answered<T>(text: string): T
  onBroken(hear: () => void): () => void
}

// `source` by what it is and not by its type: TypeScript takes everything for a compiled module.
async function instanceOf(source: unknown): Promise<WebAssembly.Instance> {
  if (source instanceof WebAssembly.Module) return WebAssembly.instantiate(source)
  const bytes = source instanceof ArrayBuffer || ArrayBuffer.isView(source) ? (source as BufferSource) : await ((await source) as Response).arrayBuffer()
  return (await WebAssembly.instantiate(bytes)).instance
}

export async function crossingTo<Exports extends Pick<SmallExports, 'memory' | 'alloc' | 'dealloc'>>(source: CoreSource): Promise<Crossing<Exports>> {
  const core = (await instanceOf(source)).exports as unknown as Exports
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()

  let broken = false
  const hearers = new Set<() => void>()
  function onBroken(hear: () => void): () => void {
    hearers.add(hear)
    return () => void hearers.delete(hear)
  }

  function ask(call: (pointer: number, length: number) => bigint, request: unknown): string {
    const input = request instanceof Uint8Array ? request : encoder.encode(typeof request === 'string' ? request : JSON.stringify(request))
    if (broken) throw new CoreError('the core broke before')
    try {
      return crossed(call, input)
    } catch (failure) {
      broken = true
      for (const hear of [...hearers]) hear()
      hearers.clear()
      throw failure
    }
  }

  function crossed(call: (pointer: number, length: number) => bigint, input: Uint8Array): string {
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

  return { core, ask, answered, onBroken }
}

export function smallCore({ core, ask, answered }: Crossing<SmallExports>): SmallCore {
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
