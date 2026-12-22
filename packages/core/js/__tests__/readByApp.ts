// What the web app answers to a text given to the tool `import_diagram`, before the diagram is
// brought into the workspace (#119): the case `import_diagram` of apps/web/src/lib/agentEditor.ts,
// with the readers it asks (`session/imports.ts`, `lib/pastedKind.ts`), in its order. The answer
// the core's readers are held to, in every imports*.spec.ts but PlantUML's, which asks its reader alone.
import { DiagramFormatError, drawioReportText, excalidrawReportText, isDrawioText, isExcalidrawText, isPlantUmlText, readExcalidraw, textReportText } from '@drillgram/model'
import { readDrawio } from '@drillgram/model/drawio'
import { readDiagramText } from '../../../../apps/web/src/lib/pastedKind'
import { answerPlantUml } from '../../../../apps/web/src/lib/reading/plantuml'

/** What was read: `left`, each thing the report says was left out, in its words. */
export interface ReadByApp {
  diagram: unknown
  from: string
  left: string[]
  report: string
}

/** `elsewhere` for what a reader takes that the core does not have, `engine` where JavaScript itself throws, in its own words. */
export type ByApp = { read: ReadByApp } | { refused: string } | { elsewhere: true } | { engine: string }

/** The parts of a report that say something: the reference leaves out the others as it writes it. */
const given = (left: readonly (string | undefined)[]) => left.filter((said): said is string => said !== undefined && said !== '')

/** What the package that reads YAML throws of its own, as errors of JavaScript's kind but in its words. */
const OF_YAML = /^(?:Unresolved alias|Excessive alias count)/

export function byApp(format: string, text: string): ByApp {
  try {
    // Read by a function of its own, whose answer has another shape: imports.xmi.spec.ts.
    if (format === 'xmi') return { elsewhere: true }
    if (format === 'drawio' || isDrawioText(text)) {
      const read = readDrawio(text)
      return { read: drawn('draw.io', read.diagram, drawioReportText(read), read.left.pages) }
    }
    if (format === 'plantuml' || isPlantUmlText(text)) {
      const answer = answerPlantUml(text)
      if (!('read' in answer)) return { refused: answer.error }
      return { read: { diagram: answer.read.diagram, from: 'PlantUML', left: given(answer.read.left), report: textReportText(answer.read) } }
    }
    if (format === 'excalidraw' || isExcalidrawText(text)) {
      const read = readExcalidraw(text)
      return { read: drawn('Excalidraw', read.diagram, excalidrawReportText(read)) }
    }
    const { read, from } = readDiagramText(format, text)
    return { read: { diagram: read.diagram, from, left: given(read.left), report: textReportText(read) } }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    if (!(error instanceof DiagramFormatError) && error.constructor !== Error && !OF_YAML.test(error.message)) return { engine: `${error.name}: ${error.message}` }
    return { refused: error.message }
  }
}

/**
 * A drawing read: the reference counts what it leaves out by kind, and only its report says it in
 * words. They are taken apart where the report joins them: before a count. The names of other pages
 * of draw.io's, which may hold anything, are taken off first.
 */
function drawn(from: string, diagram: unknown, report: string, pages: readonly string[] = []): ReadByApp {
  const said = / Left out: ([^]*)\.$/.exec(report)?.[1]
  if (said === undefined) return { diagram, from, left: [], report }
  const named = pages.map((name) => `"${name}"`)
  const first = pages.length === 0 ? '' : `${pages.length} other page${pages.length === 1 ? '' : 's'} (${named.length < 2 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`})`
  if (!said.startsWith(first)) throw new Error(`the report does not start with its other pages: ${said.slice(0, 200)}`)
  const rest = said.slice(first.length).replace(/^(?:, | and )/, '')
  return { diagram, from, left: [...(first === '' ? [] : [first]), ...(rest === '' ? [] : rest.split(/, (?=\d)| and (?=\d)/))], report }
}
