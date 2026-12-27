import { composeFormat, d2Format, DiagramFormatError, isDrawioText, isPlantUmlText, isExcalidrawText, isClassDiagram, isCommunicationFlowchart, isFlowchart, mermaidCommunicationFormat, mermaidKind, isSequenceDiagram, isStateDiagram, readFlowchart, readMermaidC4, readMermaidClass, readMermaidSequence, readMermaidState, tableOf, xmiFormat } from '@drillgram/model'
import type { Diagram, TextRead } from '@drillgram/model'
import type { FORMAT_NAMES } from './formatNames'

// What a text pasted into the import is, when it is not what the chosen format reads: said in
// words, instead of the parser's complaint about its first line.

/** Mermaid diagram kinds the import does not read, by the word a diagram of that kind starts with: what it is, with its article. */
const MERMAID_KINDS: Record<string, [article: 'a' | 'an', kind: string]> = tableOf({
  erDiagram: ['an', 'entity relationship diagram'],
  gantt: ['a', 'Gantt chart'],
  mindmap: ['a', 'mind map'],
  'architecture-beta': ['an', 'architecture diagram'],
  pie: ['a', 'pie chart'],
  journey: ['a', 'user journey'],
  gitGraph: ['a', 'Git graph'],
  timeline: ['a', 'timeline'],
  quadrantChart: ['a', 'quadrant chart'],
  'sankey-beta': ['a', 'Sankey diagram'],
  'xychart-beta': ['an', 'XY chart'],
  'block-beta': ['a', 'block diagram'],
  'packet-beta': ['a', 'packet diagram'],
  kanban: ['a', 'Kanban board'],
  zenuml: ['a', 'ZenUML diagram'],
  'radar-beta': ['a', 'radar chart'],
  'treemap-beta': ['a', 'treemap'],
  requirementDiagram: ['a', 'requirement diagram'],
})

/**
 * Why a pasted text is not read as the chosen format, when it plainly is something else: a
 * Mermaid diagram of a kind that is not read, or a Mermaid C4 diagram given as D2. (A flowchart,
 * a class diagram, a sequence diagram and a state diagram are read whatever was chosen: components/ImportMenu.vue.) `undefined` when the parser should try.
 */
export function notWhatWasChosen(format: string, text: string): string | undefined {
  // The word of its first statement, after a Markdown fence, a front matter, directives and comments.
  const word = mermaidKind(text)
  const known = MERMAID_KINDS[word]
  if (known) {
    const [article, kind] = known
    return `This is a Mermaid ${kind}. The import reads Mermaid flowcharts, class diagrams, sequence diagrams, state diagrams and C4 diagrams (C4Context, C4Container, C4Component, C4Dynamic, C4Deployment) and D2; ${article} ${kind} is not read yet.`
  }
  if (format === 'd2' && /^C4(Context|Container|Component|Dynamic|Deployment)$/.test(word)) {
    return 'This is a Mermaid C4 diagram, not D2: choose "Mermaid" in the import menu.'
  }
  return undefined
}

// SysML v2 text (J141): a member of a package or of the top of a file starts with these words, after
// its prefixes. Told by its first words alone, without the parser, which the page loads only for an
// import of SysML v2: a key of D2 or YAML (`part:`) is no SysML.
const SYSML_PREFIX = String.raw`(?:(?:public|private|protected|abstract|variation|individual|derived|constant|ref|in|out|inout|standard|library)\s+|#[\w']+\s+)*`
const SYSML_START = new RegExp(
  String.raw`^${SYSML_PREFIX}(?:package|import|alias|doc|comment|dependency|part|port|item|attribute|enum|occurrence|action|state|calc|constraint|requirement|concern|case|analysis|verification|use\s+case|view|viewpoint|rendering|metadata|connection|interface|allocation|flow)\b(?!\s*:(?!:))`,
)

/**
 * Whether a pasted text is SysML v2 (J141): its first words, after notes (`//`) and comments
 * (`/* … *\/`), start a member of a package, and it says `;` or `{` somewhere.
 */
export function isSysmlText(text: string): boolean {
  const start = text.replace(/^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/, '')
  return SYSML_START.test(start) && /[;{]/.test(start)
}

/** A Mermaid text without the Markdown round its fence. */
const unfencedMermaid = (source: string) => /```mermaid\s*\n([\s\S]*?)```/.exec(source)?.[1] ?? source

/** Whether a text is one of Mermaid's kinds that are read whatever was chosen: all it reads but C4. */
const isOtherMermaid = (source: string) =>
  isCommunicationFlowchart(unfencedMermaid(source)) || isFlowchart(source) || isClassDiagram(source) || isSequenceDiagram(source) || isStateDiagram(source)

/**
 * The format the import dialog reads a text as, which may be another than the one chosen: what a
 * text plainly is goes to its own import, asked in this order; XMI alone takes any text but
 * draw.io's. A text that is none of these is read as was chosen. The core says the same
 * (packages/core/src/import/menu.rs), for the native apps.
 */
export function readAs(format: keyof typeof FORMAT_NAMES, text: string): keyof typeof FORMAT_NAMES {
  if (format === 'sysml' || (format !== 'xmi' && isSysmlText(text))) return 'sysml'
  if (format === 'plantuml' || (format !== 'xmi' && isPlantUmlText(text))) return 'plantuml'
  if (format === 'drawio' || isDrawioText(text)) return 'drawio'
  if (format === 'excalidraw' || (format !== 'xmi' && isExcalidrawText(text))) return 'excalidraw'
  return format === 'd2' && isOtherMermaid(text) ? 'mermaid' : format
}

/**
 * Why SysML v2 did not come in, for the field: what the reader said, and that the text (none given:
 * the files) is to be mended; in plain words for a text that starts no SysML at all, not the
 * parser's, what it expected where (J175).
 */
export function sysmlRefused(said: string, text?: string): string {
  if (text !== undefined && !isSysmlText(text)) return 'This does not read as SysML v2: a model starts with a package or a definition, as "package Robots {" or "part def Arm;" do. Nothing was imported.'
  return `${said} Nothing was imported: mend the ${text === undefined ? 'file' : 'text'} and import it again.`
}

/** The reader of D2 written anywhere (J185, `@drillgram/model/d2-read`), once loaded: it is large and comes when it is needed. */
let d2Reader: typeof import('@drillgram/model/d2-read') | undefined

/** Load the reader of D2 written anywhere, in place for `readDiagramText`; until then D2 is read as the export writes it. */
export async function loadD2Reader(): Promise<void> {
  d2Reader ??= await import('@drillgram/model/d2-read')
}

/** Read the same text and Markdown fences from the import dialog and MCP. */
export function parseDiagramText(format: string, source: string): Diagram {
  return readDiagramText(format, source).read.diagram
}

/**
 * A text of the import read, with what its reader left out (`TextRead.left`, said in the report
 * "Imported from …" and the agent's answer alike, J185), and the language it was read as, which
 * may be another than the one chosen: a Mermaid flowchart is read whatever was chosen.
 */
export function readDiagramText(format: string, source: string): { read: TextRead; from: string } {
  // Nothing but space, or an empty Markdown fence: said so, rather than what its first line lacks.
  if (source.replace(/```[^\n]*/g, '').trim() === '') throw new Error('The text is empty: there is nothing to import.')
  // SysML v2 text is read by its own import, off the main thread (J141).
  if (format !== 'xmi' && isSysmlText(source)) throw new Error('This is SysML v2 text: import it as SysML v2.')
  // PlantUML (J187) is read by its own import, off the main thread.
  if (format === 'plantuml' || (format !== 'xmi' && isPlantUmlText(source))) throw new Error('This is PlantUML: import it as PlantUML.')
  // A draw.io diagram (J182) is read by its own import, off the main thread.
  if (format === 'drawio' || isDrawioText(source)) throw new Error('This is a draw.io diagram: import it as draw.io.')
  // An Excalidraw drawing (J180) is read by its own import, off the main thread.
  if (format === 'excalidraw' || (format !== 'xmi' && isExcalidrawText(source))) throw new Error('This is an Excalidraw drawing: import it as Excalidraw.')
  const problem = format === 'compose' || format === 'xmi' ? undefined : notWhatWasChosen(format, source)
  if (problem) throw new Error(problem)
  const unfenced = unfencedMermaid(source)
  /** What a reader that says nothing of what it leaves out read: it reads all it is given. */
  const whole = (diagram: Diagram): TextRead => ({ diagram, left: [] })
  try {
    // A Docker Compose file (J100): YAML, read as it is.
    if (format === 'compose') return { read: whole(composeFormat.parse(source)), from: 'Docker Compose' }
    // XMI (J114), without its report or layout: the editor reads those with bringXmi.
    if (format === 'xmi') return { read: whole(xmiFormat.parse(source)), from: 'XMI' }
    // A communication diagram as the export writes it (#44): its interaction, else boxes and lines.
    if (isCommunicationFlowchart(unfenced)) return { read: whole(mermaidCommunicationFormat.parse(unfenced)), from: 'Mermaid' }
    if (isFlowchart(source)) return { read: readFlowchart(unfenced), from: 'Mermaid' }
    if (isClassDiagram(source)) return { read: readMermaidClass(unfenced), from: 'Mermaid' }
    // A sequence diagram (J107): into the sequence diagram that is open.
    if (isSequenceDiagram(source)) return { read: readMermaidSequence(unfenced), from: 'Mermaid' }
    if (isStateDiagram(source)) return { read: readMermaidState(unfenced), from: 'Mermaid' }
    // Mermaid C4 as anyone writes it (J185): what the export writes reads as the export's reader reads it.
    return format === 'mermaid' ? { read: readMermaidC4(unfenced), from: 'Mermaid' } : { read: d2Reader ? d2Reader.readD2(source) : whole(d2Format.parse(source)), from: 'D2' }
  } catch (error) {
    if (error instanceof DiagramFormatError && error.line !== undefined) {
      throw new Error(`Line ${error.line}: ${error.message}`)
    }
    throw error
  }
}
