import { DiagramFormatError, validateDiagram } from '../diagram/model'
import type { DiagramFormat } from '../diagram/format'
import type { Diagram } from '../diagram/model'

// SysML v2's textual notation as a format of diagrams (SysML 3/10), based on OMG SysML 2.0: `.sysml`.
// Writing it needs the parser (an imported text is edited, not written anew) and reading it does,
// so both live in `@drillgram/model/sysml-text`, which the page loads when it needs them (J72):
// importing that entry puts them in place here. The import's and the export's worker do so at
// their start, the model's tests in their setup.

let text: { write(diagram: Diagram): string; read(text: string): Diagram } | undefined

const loaded = () => {
  if (text === undefined) throw new DiagramFormatError('SysML v2 text is not loaded yet: import `@drillgram/model/sysml-text` first.')
  return text
}

/**
 * SysML v2 text of a view's boxes and lines: a drawn one written fresh, an imported one from its own
 * text, changed only where the workspace edited it; where each view draws its boxes in a package of
 * metadata at the end (docs/agents/sysml.md, "The export"). Read as the import reads it.
 */
export const sysmlFormat: DiagramFormat = {
  id: 'sysml',
  name: 'SysML v2',
  fileExtension: 'sysml',
  serialize: (diagram) => {
    validateDiagram(diagram)
    return loaded().write(diagram)
  },
  parse: (source) => loaded().read(source),
}

/** Put the writer and the reader of SysML v2 text in place: `sysml/text/index.ts` does, when it is imported. */
export function installSysmlText(implementation: { write(diagram: Diagram): string; read(text: string): Diagram }): void {
  text = implementation
}
