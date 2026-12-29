/**
 * What the open diagram is exported as. `viewer`: the diagrams as they are now, for the viewer (J80); `llm`: all
 * of them as Markdown (J135); `sysml`: the view's SysML v2 text (J142).
 */
export type ExportFormat = 'svg' | 'png' | 'mermaid' | 'd2' | 'plantuml' | 'xmi' | 'sysml' | 'viewer' | 'llm'

/** The file extension of each format, as its writer has it (a test holds them to be the same): the writers are not here yet. */
export const EXTENSION: Record<ExportFormat, string> = { svg: 'svg', png: 'png', mermaid: 'mmd', d2: 'd2', plantuml: 'puml', xmi: 'xmi', sysml: 'sysml', viewer: 'json', llm: 'md' }

/** A file name from a diagram's title: "Online Shop" gives "online-shop". */
export function fileName(title: string, format: ExportFormat): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `${slug || 'diagram'}.${EXTENSION[format]}`
}

/** The name of the file of a format: Markdown is of the whole workspace and named after it, every other after the view it is of. */
export const exportedAs = (format: ExportFormat, name: string, title: string): string => fileName(format === 'llm' ? name : title, format)
