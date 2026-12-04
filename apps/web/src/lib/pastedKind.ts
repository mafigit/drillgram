import { composeFormat, d2Format, DiagramFormatError, flowchartFormat, isClassDiagram, isCommunicationFlowchart, isFlowchart, mermaidCommunicationFormat, isSequenceDiagram, isStateDiagram, mermaidClassFormat, mermaidFormat, mermaidSequenceFormat, mermaidStateFormat, xmiFormat } from '@drillgram/model'
import type { Diagram } from '@drillgram/model'

// What a text pasted into the import is, when it is not what the chosen format reads: said in
// words, instead of the parser's complaint about its first line.

/** Mermaid diagram kinds the import does not read, by the word a diagram of that kind starts with. */
const MERMAID_KINDS: Record<string, string> = {
  erDiagram: 'entity relationship diagram',
  gantt: 'Gantt chart',
  mindmap: 'mind map',
  'architecture-beta': 'architecture diagram',
}

/**
 * Why a pasted text is not read as the chosen format, when it plainly is something else: a
 * Mermaid diagram of a kind that is not read, or a Mermaid C4 diagram given as D2. (A flowchart,
 * a class diagram, a sequence diagram and a state diagram are read whatever was chosen: components/ImportMenu.vue.) `undefined` when the parser should try.
 */
export function notWhatWasChosen(format: string, text: string): string | undefined {
  // The first line that says something: not empty, not a comment, not a Markdown fence.
  const first = text.split('\n').map((line) => line.trim()).find((line) => line !== '' && !line.startsWith('%%') && !line.startsWith('```'))
  const word = first?.split(/[\s;]/)[0] ?? ''
  const kind = MERMAID_KINDS[word]
  if (kind) {
    return `This is a Mermaid ${kind}. The import reads Mermaid flowcharts, class diagrams, sequence diagrams, state diagrams and C4 diagrams (C4Context, C4Container, C4Component) and D2 as the export writes it; a ${kind} is not read yet.`
  }
  if (format === 'd2' && /^C4(Context|Container|Component|Dynamic|Deployment)$/.test(word)) {
    return 'This is a Mermaid C4 diagram, not D2: choose "Mermaid" in the import menu.'
  }
  return undefined
}

/** Read the same text and Markdown fences from the import dialog and MCP. */
export function parseDiagramText(format: string, source: string): Diagram {
  const problem = format === 'compose' || format === 'xmi' ? undefined : notWhatWasChosen(format, source)
  if (problem) throw new Error(problem)
  const unfenced = /```mermaid\s*\n([\s\S]*?)```/.exec(source)?.[1] ?? source
  try {
    // A Docker Compose file (J100): YAML, read as it is.
    if (format === 'compose') return composeFormat.parse(source)
    // XMI (J114), without its report or layout: the editor reads those with bringXmi.
    if (format === 'xmi') return xmiFormat.parse(source)
    // A communication diagram as the export writes it (#44): its interaction, else boxes and lines.
    if (isCommunicationFlowchart(unfenced)) return mermaidCommunicationFormat.parse(unfenced)
    if (isFlowchart(source)) return flowchartFormat.parse(unfenced)
    if (isClassDiagram(source)) return mermaidClassFormat.parse(unfenced)
    // A sequence diagram (J107): into the sequence diagram that is open.
    if (isSequenceDiagram(source)) return mermaidSequenceFormat.parse(unfenced)
    if (isStateDiagram(source)) return mermaidStateFormat.parse(unfenced)
    return format === 'mermaid' ? mermaidFormat.parse(unfenced) : d2Format.parse(source)
  } catch (error) {
    if (error instanceof DiagramFormatError && error.line !== undefined) {
      throw new Error(`Line ${error.line}: ${error.message}`)
    }
    throw error
  }
}
