// What the specs of the core's readers of an import share (imports.spec.ts, importsCompose.spec.ts,
// importsD2.spec.ts; src/import/, #119): a text read by the core and by the reference as the tool
// `import_diagram` calls it, `readDiagramText` of apps/web and `textReportText` of the model, held
// against each other on the whole answer in the order of its keys, and what was seen, counted.
// `IMPORT_COUNTS=1` prints the counts, from which the floors are set, `IMPORT_COUNTS=2` also every
// line of a report and every refusal.
import { readFile } from 'node:fs/promises'
import { DiagramFormatError, isDrawioText, isExcalidrawText, isPlantUmlText, textReportText } from '@drillgram/model'
import { expect } from 'vitest'
import { loadD2Reader, readDiagramText } from '../../../../apps/web/src/lib/pastedKind'
import { answerPlantUml } from '../../../../apps/web/src/lib/reading/plantuml'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'

let core: Core

/** The core and the reference's reader of D2, which the web app loads when it is needed. */
export async function loadReaders(): Promise<void> {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  await loadD2Reader()
}

/** What the package that reads YAML throws of its own, as errors of JavaScript's kind but in its words. */
const OF_YAML = /^(?:Unresolved alias|Excessive alias count)/

/** What the web app answers; `elsewhere` for what another reader takes that the core has not, `engine` where JavaScript itself throws, in its own words. */
export function byApp(format: string, text: string): { read: unknown } | { refused: string } | { elsewhere: true } | { engine: string } {
  // As runAgentTool asks, before it reads the text itself.
  if (isDrawioText(text)) return { elsewhere: true }
  if (format === 'plantuml' || isPlantUmlText(text)) {
    const answer = answerPlantUml(text)
    if (!('read' in answer)) return { refused: answer.error }
    return { read: { diagram: answer.read.diagram, from: 'PlantUML', left: answer.read.left, report: textReportText(answer.read) } }
  }
  if (isExcalidrawText(text)) return { elsewhere: true }
  try {
    const { read, from } = readDiagramText(format, text)
    return { read: { diagram: read.diagram, from, left: read.left.filter((said) => said !== undefined && said !== ''), report: textReportText(read) } }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    if (!(error instanceof DiagramFormatError) && error.constructor !== Error && !OF_YAML.test(error.message)) return { engine: `${error.name}: ${error.message}` }
    return { refused: error.message }
  }
}

/** Why the core leaves a text, for the tests written by hand. */
export function whyLeft(format: string, text: string): string {
  const answer = core.imports.read(format, text)
  return 'unported' in answer ? answer.unported : `answered: ${JSON.stringify(answer).slice(0, 200)}`
}

export const readByCore = (format: string, text: string) => core.imports.read(format, text)

export interface Tally {
  counts: Record<string, Record<'read' | 'refused' | 'unported', number>>
  left: Map<string, number>
  refusals: Map<string, number>
  unported: Map<string, number>
}
export const tally = (): Tally => ({ counts: {}, left: new Map(), refusals: new Map(), unported: new Map() })
const add = (to: Map<string, number>, what: string) => to.set(what, (to.get(what) ?? 0) + 1)

/**
 * Reads a text in both and compares the whole answer; `into` the tallies it is counted in, under
 * its kind, its lines and refusals as `shapeOf` has them.
 */
export function compared(format: string, text: string, what: string, kind: string, shapeOf: (said: string) => string, into: Tally[]): void {
  const ours = core.imports.read(format, text)
  const theirs = byApp(format, text)
  const fail = (why: string) => expect.fail(`${what} (${format}): ${why}\n${JSON.stringify(text.slice(0, 3000))}`)
  if ('unported' in ours) {
    for (const each of into) {
      ;(each.counts[kind] ??= { read: 0, refused: 0, unported: 0 }).unported++
      add(each.unported, 'elsewhere' in theirs ? `another reader's: ${ours.unported}` : ours.unported)
    }
    return
  }
  if ('elsewhere' in theirs) return fail(`the core answers what another reader takes: ${JSON.stringify(ours).slice(0, 300)}`)
  if ('engine' in theirs) return fail(`the core answers where JavaScript throws ${theirs.engine}: ${JSON.stringify(ours).slice(0, 300)}`)
  if (JSON.stringify(ours) !== JSON.stringify(theirs)) return fail(firstDifference(ours, theirs) ?? 'the order of keys')
  for (const each of into) {
    const count = (each.counts[kind] ??= { read: 0, refused: 0, unported: 0 })
    if ('refused' in ours) {
      count.refused++
      add(each.refusals, `${kind}: ${shapeOf(ours.refused)}`)
    } else {
      count.read++
      for (const said of ours.read.left) add(each.left, `${kind}: ${shapeOf(said)}`)
    }
  }
}

export function printed(what: string, of: Tally): void {
  if (!process.env.IMPORT_COUNTS) return
  const sorted = (from: Map<string, number>) => [...from].sort(([a], [b]) => (a < b ? -1 : 1)).map(([said, n]) => `  ${n}\t${said}`)
  console.log([what, JSON.stringify(of.counts), ...sorted(of.unported), ...(process.env.IMPORT_COUNTS === '2' ? [...sorted(of.left), ...sorted(of.refusals)] : [])].join('\n'))
}

/** At least so many texts read, at least so many refused, and at most so many left. */
export type Floors = [read: number, refused: number, unported: number]

/** Holds each kind above its floors: of texts read, of texts refused; and below its ceiling of texts the core leaves. */
export function expectFloors(of: Tally, floors: Partial<Record<string, Floors>>): void {
  // Of another number of rounds these are not the counts: that is for looking for differences.
  if (process.env.IMPORT_ROUNDS) return
  for (const [kind, [read, refused, unported]] of Object.entries(floors) as [string, Floors][]) {
    const count = of.counts[kind]!
    expect(count.read, `${kind} read`).toBeGreaterThanOrEqual(read)
    expect(count.refused, `${kind} refused`).toBeGreaterThanOrEqual(refused)
    expect(count.unported, `${kind} left`).toBeLessThanOrEqual(unported)
  }
}

/** What a tally holds of a kind, without the kind. */
export const saidOf = (from: Map<string, number>, kind: string) => [...from.keys()].filter((key) => key.startsWith(`${kind}: `)).map((key) => key.slice(kind.length + 2))

export function times<T>(n: number, make: (i: number) => T): T[] {
  return Array.from({ length: n }, (_, i) => make(i))
}

/** Prints how long both take for a large text, the best of five. */
export function timed(format: string, text: string, what: string): void {
  if (!process.env.IMPORT_COUNTS) return
  const took = (run: () => unknown) => Math.min(...times(5, () => ((from) => (run(), performance.now() - from))(performance.now())))
  console.log(`large ${what}, ${text.length} characters: the core ${took(() => core.imports.read(format, text)).toFixed(1)} ms, the reference ${took(() => byApp(format, text)).toFixed(1)} ms`)
}
