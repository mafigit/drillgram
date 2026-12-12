import type { Diagram } from './model'
import { d2Format } from './d2'
import { mermaidFormat } from './mermaid'
import { plantumlFormat } from './plantuml'
import { xmiFormat } from './xmi'
import { sysmlFormat } from '../sysml/format'

/** Writes a `Diagram` as one text format: an export. */
export interface DiagramWriter {
  id: string
  name: string
  fileExtension: string
  /** Validates first; throws `DiagramFormatError`. */
  serialize(diagram: Diagram): string
}

/** Converts a `Diagram` to and from one text format, in both directions. */
export interface DiagramFormat extends DiagramWriter {
  /** Throws `DiagramFormatError` with a 1-based `line`. */
  parse(text: string): Diagram
}

/** The formats read and written. */
export const diagramFormats: readonly DiagramFormat[] = [mermaidFormat, d2Format, xmiFormat, sysmlFormat]

/** Every format a diagram is written in: those read too (XMI since #37, SysML v2 since SysML 3/10), and those written only (PlantUML). */
export const diagramWriters: readonly DiagramWriter[] = [mermaidFormat, d2Format, plantumlFormat, xmiFormat, sysmlFormat]

/** A format that is read and written. */
export function getDiagramFormat(id: string): DiagramFormat {
  const format = diagramFormats.find((candidate) => candidate.id === id)
  if (!format) throw new Error(`Unknown diagram format: ${id}`)
  return format
}

/** A format a diagram is written in, whether it is read too or not. */
export function getDiagramWriter(id: string): DiagramWriter {
  const writer = diagramWriters.find((candidate) => candidate.id === id)
  if (!writer) throw new Error(`Unknown diagram format: ${id}`)
  return writer
}
