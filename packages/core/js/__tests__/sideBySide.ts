// What the checks of two state machines side by side share (#120): how much of the reference ran,
// and the shortest schedule that still fails.
import { Session } from 'node:inspector/promises'

/** The fewest of the steps that still fail, by leaving out ever smaller runs of them. */
export async function shortest<Step>(steps: readonly Step[], fails: (steps: Step[]) => Promise<boolean>): Promise<Step[]> {
  let left = [...steps]
  for (let size = Math.ceil(left.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let at = 0; at < left.length; ) {
      const fewer = [...left.slice(0, at), ...left.slice(at + size)]
      if (await fails(fewer)) left = fewer
      else at += size
    }
  }
  return left
}

/** How often each block of the files of the reference ran, by the function it is in and how its code begins. */
export async function blocksOf(files: readonly string[], run: () => Promise<void>): Promise<Map<string, number>> {
  const session = new Session()
  session.connect()
  await session.post('Profiler.enable')
  await session.post('Debugger.enable')
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true })
  try {
    await run()
    const { result } = await session.post('Profiler.takePreciseCoverage')
    const blocks = new Map<string, number>()
    for (const file of files) {
      const script = result.find(({ url }) => url.endsWith(file))
      // Nothing of it ran: a check of its blocks finds none.
      if (!script) continue
      const { scriptSource } = await session.post('Debugger.getScriptSource', { scriptId: script.scriptId })
      for (const { functionName, ranges } of script.functions) {
        // What Vite puts there for an `export`.
        if (scriptSource.startsWith('() => { try { return', ranges[0]!.startOffset)) continue
        for (const { startOffset, endOffset, count } of ranges) {
          const code = scriptSource.slice(startOffset, Math.min(endOffset, startOffset + 90)).replace(/\s+/g, ' ')
          blocks.set(`${file.split('/').at(-1)} ${functionName}: ${code}`, count)
        }
      }
    }
    return blocks
  } finally {
    await session.post('Profiler.stopPreciseCoverage')
    session.disconnect()
  }
}

/** A browser's storage: some specs of apps/web want one. */
export class Stored {
  private items = new Map<string, string>()
  getItem(key: string): string | null {
    return this.items.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value)
  }
  removeItem(key: string): void {
    this.items.delete(key)
  }
  clear(): void {
    this.items.clear()
  }
}
export type Counts = Record<string, number>
export const counted = (counts: Counts, what: string, by = 1): void => void (counts[what] = (counts[what] ?? 0) + by)
/** The families of cases there were too few of. */
export const below = (counts: Counts, floors: Counts): [string, number, number][] =>
  Object.entries(floors).flatMap(([what, floor]) => ((counts[what] ?? 0) < floor ? [[what, counts[what] ?? 0, floor] as [string, number, number]] : []))
/** Counts and blocks as they are printed to set the floors from. */
export const printed = (title: string, counts: Counts, blocks?: Map<string, number>): void =>
  console.info(`${title}: ${JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 1)}${blocks ? `\n${[...blocks].map(([block, count]) => `${String(count).padStart(7)}  ${block}`).join('\n')}` : ''}`)
