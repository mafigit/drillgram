import { DiagramFormatError, validateDiagram } from './model'
import type { Diagram } from './model'
import type { TextRead } from './importReport'
import { plantumlLines } from '../uml/plantumlReadLines'
import type { PumlText, Tally } from '../uml/plantumlReadLines'
import { readClassDiagram } from '../uml/plantumlReadClass'
import { readDescriptionDiagram } from '../uml/plantumlReadDescription'
import { readStateDiagram } from '../uml/plantumlReadState'
import { readSequenceDiagram } from '../uml/plantumlReadSequence'
import { readTimingDiagram } from '../uml/plantumlReadTiming'
import { readActivityDiagram } from '../uml/plantumlReadActivity'
import { plainDiagram, UnreadLine } from '../uml/plantumlReadParts'

export { isPlantUmlText } from './plantuml'
export type { TextRead } from './importReport'

// PlantUML (plantuml.com) read for the import, from any source, true to its input (#105): each of
// its UML diagrams into a diagram of Drillgram's, in the notation of its kind, with what the file
// says wherever Drillgram has a place for it, and what is left out said in words (`TextRead.left`).
// The entry of the package `@drillgram/model/plantuml`, which the app runs in a worker.
//
// PlantUML tells the kind of a diagram by what it says, not by a keyword: it tries each kind in turn
// and takes the first that reads every line. So does this reader, in PlantUML's order: a sequence
// diagram, a class diagram (with its objects and packages), a state diagram, a use case, component
// or deployment diagram, an activity (its new syntax), a timing diagram. A text no kind reads is
// refused with the error of the kind that read furthest, on its line. Each kind is read in a file of
// its own (`uml/plantumlRead<Kind>.ts`); what all have alike in `uml/plantumlReadLines.ts` (the
// lines, comments, the preprocessor, what only says how a diagram looks) and in
// `uml/plantumlReadParts.ts`, `plantumlReadLinks.ts`, `plantumlReadNotes.ts`.
//
// Refused in words: what is no PlantUML, its diagrams other than UML's (`@startmindmap`), C4-PlantUML
// (its `!include` of C4 and its macros: import such a diagram as Mermaid C4 or D2) and the old
// activity syntax (`(*) --> "First"`), the macros of the rest of PlantUML's standard library
// (Archimate, AWS). Where all kinds stop on one line the refusal names none of them.

/** A reader of one kind of diagram: its diagram and what it left out, or a `DiagramFormatError` with a line. */
type KindReader = (source: PumlText) => { diagram: Diagram; left: Tally }

/** The kinds, in the order PlantUML tries them. */
const READERS: KindReader[] = [readSequenceDiagram, readClassDiagram, readStateDiagram, readDescriptionDiagram, readActivityDiagram, readTimingDiagram]

/** Reads a PlantUML diagram for the import, with what it left out; throws `DiagramFormatError` with a 1-based `line`. */
export function readPlantUml(text: string): TextRead {
  const source = plantumlLines(text)
  if (source.lines.length === 0) throw new DiagramFormatError('This PlantUML diagram has nothing in it to read', source.start)
  const old = source.lines.find((line) => /\(\*(top)?\)/.test(line.text))
  if (old) throw new DiagramFormatError("PlantUML's old activity syntax ((*) and -->) is not read: write the activity in its new syntax (start, :action;, stop)", old.line)
  let furthest: DiagramFormatError | undefined
  let tied = false
  for (const read of READERS) {
    let result: { diagram: Diagram; left: Tally }
    try {
      result = read(source)
    } catch (error) {
      if (!(error instanceof DiagramFormatError)) throw error
      if (!furthest || (error.line ?? 0) > (furthest.line ?? 0)) {
        furthest = error
        tied = false
      } else if (error.line === furthest.line && error instanceof UnreadLine && furthest instanceof UnreadLine) tied = true
      continue
    }
    const diagram: Diagram = plainDiagram({ ...result.diagram, ...(source.title !== undefined && { title: source.title }) })
    // What a reader makes is valid: a diagram that is not is a fault of the reader, not of the file.
    try {
      validateDiagram(diagram)
    } catch (error) {
      throw new Error(`The PlantUML reader made a diagram that is not valid: ${(error as Error).message}`)
    }
    result.left.add(source.left)
    return { diagram, left: result.left.words() }
  }
  if (!furthest) throw new DiagramFormatError('This PlantUML diagram has nothing in it to read', source.start)
  // A file with a part of the standard library: the first of its macros a reader stopped at or before.
  if (source.library) {
    const macro = source.lines.find((line) => line.line <= (furthest!.line ?? 0) && /^[A-Za-z_]\w*\s*\(.*\)$/.test(line.text))
    if (macro) throw new DiagramFormatError(`PlantUML's standard library macros (Archimate, AWS, …) are not read: ${macro.text}`, macro.line)
  }
  // Kinds that all stopped on one line: none of them is the kind of the diagram more than another.
  if (tied && furthest instanceof UnreadLine) throw new DiagramFormatError(`Cannot read this line of a PlantUML diagram: ${furthest.said}`, furthest.line)
  throw furthest
}
