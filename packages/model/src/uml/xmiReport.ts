import type { Diagram } from '../diagram/model'

// What reading XMI (#37) gives besides the diagram: where its boxes stood and a report of what was
// read otherwise or skipped, in words for a person and an agent. Light: the page says the report
// while the reader itself (xmiRead.ts, fast-xml-parser) is loaded only for an import of XMI
// (`@drillgram/model/xmi-read`, xmiReadEntry.ts).

/**
 * Where a box stood in the file's diagram, by its id in the read diagram; its size too where the file
 * is Drillgram's own (#42), whose sizes are its cards'.
 */
export type XmiPlaces = Record<string, { x: number; y: number; width?: number; height?: number }>

/** What the import read otherwise than as written, or skipped: "1 InformationFlow skipped: not supported". */
export interface XmiNote {
  count: number
  /** What, in the singular: `InformationFlow`, `interaction`, `junction`. */
  what: string
  /** What happened to it: `skipped: not supported`, `read as a choice`. */
  how: string
}

export interface XmiReport {
  /** The tool that wrote it, as far as the file says: `Drillgram`, `Enterprise Architect`, `MagicDraw`, `XMI 2.1`. */
  flavour: string
  /** How many boxes and relationships were read. */
  elements: number
  relationships: number
  /** How many messages were read, of an interaction read for a sequence diagram (with those of the interactions its refs refer to). */
  messages?: number
  /** Where the places came from: UML's diagram interchange, the tool's own diagrams, or none (the editor arranges). */
  layout: 'umldi' | 'tool' | 'none'
  notes: XmiNote[]
}

export interface XmiRead {
  diagram: Diagram
  /** Where the boxes on the diagram stood. */
  places: XmiPlaces
  /**
   * Where the boxes inside another box (a package's classes) stood, as the file has them: on the
   * diagram of that box, or wherever the first diagram that shows them drew them. Another tool's file only.
   */
  inside?: XmiPlaces
  report: XmiReport
}

/** The report in words, for a person and an agent: "12 elements and 9 relationships read. 3 InformationFlows skipped: …". */
export function xmiReportText(report: XmiReport): string {
  const plural = (n: number, one: string) => `${n} ${n === 1 ? one : pluralOf(one)}`
  const head = `${plural(report.elements, 'element')} and ${plural(report.relationships, 'relationship')} read${report.layout === 'none' ? '' : ', laid out as in the file'}.`
  const messages = report.messages === undefined ? [] : [`${plural(report.messages, 'message')} read.`]
  return [head, ...messages, ...report.notes.map((note) => `${plural(note.count, note.what)} ${note.how}.`)].join(' ')
}

/** A word's plural as English makes it: `Classes`, `Dependencies`, `Gateways`, `ends`. */
function pluralOf(word: string): string {
  if (/[^aeiouAEIOU]y$/.test(word)) return `${word.slice(0, -1)}ies`
  if (/(s|x|z|ch|sh)$/.test(word)) return `${word}es`
  return `${word}s`
}

/** A tally of what was read otherwise or skipped, in the order first met. */
export class XmiNotes {
  private readonly counts = new Map<string, XmiNote>()
  add(what: string, how: string): void {
    const key = `${what}\n${how}`
    const found = this.counts.get(key)
    if (found) found.count++
    else this.counts.set(key, { count: 1, what, how })
  }
  get list(): XmiNote[] {
    return [...this.counts.values()]
  }
}
