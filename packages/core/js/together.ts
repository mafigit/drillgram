// Two logs of one workspace that went apart, on the build of the core that has nothing else
// (src/together_wasm.rs): what a page loads once a workspace is kept in a repository. By itself here, so
// that nothing else comes with it.
import type { BroughtNotice } from '@drillgram/model'
import { crossingTo } from './crossing'
import type { CoreSource, Crossing } from './crossing'
import type { Core } from './index'

/** What that build answers, a part of `Core`. */
export type TogetherCore = Pick<Core, 'bringTogether' | 'broughtNotice' | 'logFile'>

/** The functions of its module. */
export interface TogetherExports {
  memory: WebAssembly.Memory
  alloc(length: number): number
  dealloc(pointer: number, length: number): void
  bring_together(pointer: number, length: number): bigint
  brought_notice(pointer: number, length: number): bigint
  log_file(pointer: number, length: number): bigint
}

export function togetherCore<Exports extends TogetherExports>({ core, ask, answered }: Crossing<Exports>): TogetherCore {
  return {
    bringTogether: (first, second, synced) => answered(ask(core.bring_together, { first, second, synced })),
    broughtNotice: (second, { leftOut, overwritten }, own) => answered<BroughtNotice | null>(ask(core.brought_notice, { second, leftOut, overwritten, ...(own && { own }) })) ?? undefined,
    logFile: {
      write: (name, entries) => answered(ask(core.log_file, { op: 'write', name, entries })),
      read: (text) => answered(ask(core.log_file, { op: 'read', text })),
    },
  }
}

/** Start it from its `.wasm` file (`@drillgram/core/together.wasm`), or from the full build's. */
export const loadTogether = async (source: CoreSource): Promise<TogetherCore> => togetherCore(await crossingTo<TogetherExports>(source))
