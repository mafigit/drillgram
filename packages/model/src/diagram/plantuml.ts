import type { DiagramWriter } from './format'
import { DiagramFormatError, validateDiagram } from './model'
import type { Diagram } from './model'
import { NOTATION_LABEL } from '../uml/model'
import type { ViewNotation } from '../uml/model'
import { sysmlNamed } from '../sysml/plain'
import { plantumlClassDiagram } from '../uml/plantumlClass'
import { plantumlUseCaseDiagram } from '../uml/plantumlUseCase'
import { plantumlSequenceDiagram } from '../uml/plantumlSequence'
import { plantumlStateDiagram } from '../uml/plantumlState'
import { plantumlActivityDiagram } from '../uml/plantumlActivity'
import { plantumlCommunicationDiagram } from '../uml/plantumlCommunication'
import { plantumlComponentDiagram } from '../uml/plantumlComponent'
import { plantumlText } from '../uml/plantumlText'
import { plantumlDeploymentDiagram } from '../uml/plantumlDeployment'
import { plantumlPackageDiagram } from '../uml/plantumlPackage'
import { plantumlObjectDiagram } from '../uml/plantumlObject'
import { plantumlInteractionOverviewDiagram } from '../uml/plantumlInteractionOverview'
import { plantumlTimingDiagram } from '../uml/plantumlTiming'
import { firstStatement, startOf } from '../uml/plantumlReadLines'

// PlantUML (plantuml.com): a view drawn in a UML notation is written in that notation's PlantUML
// here, and the import reads PlantUML of any source (`plantumlRead.ts`). Each notation has its writer, which gives the lines between `@startuml`
// (with the diagram's title) and `@enduml`; the class diagram is the first.
//
// A new UML diagram (UML 3/15 and on) adds its notation to `VIEW_NOTATIONS` (uml/model.ts) and its
// writer here: a function in `uml/plantuml<Diagram>.ts` from the `Diagram` to its lines, using
// the helpers of `uml/plantumlText.ts`, and one line in `PLANTUML_WRITERS`. The export menu, the
// MCP tool `export_diagram` and the file's name follow by themselves.
//
// SysML v2 (SysML 1/10) is no UML notation: a view drawn as SysML's general view has no writer and
// is refused in words; its text is SysML's own (SysML 3/10, #95). A SysML box on a view in a UML
// notation is written as that notation writes a box that is no UML, its «keyword» before its name
// (`sysmlNamed`).

/** The lines of one notation's diagram, between `@startuml` (and its title) and `@enduml`. */
export type PlantUmlWriter = (diagram: Diagram) => string[]

/** The writer of each notation that PlantUML is written for. */
export const PLANTUML_WRITERS: Partial<Record<ViewNotation, PlantUmlWriter>> = {
  umlClass: plantumlClassDiagram,
  umlUseCase: plantumlUseCaseDiagram,
  umlSequence: plantumlSequenceDiagram,
  umlState: plantumlStateDiagram,
  umlActivity: plantumlActivityDiagram,
  umlCommunication: plantumlCommunicationDiagram,
  // UML 8/15 (J109): one writer for both, a composite structure is drawn in a component diagram.
  umlComponent: plantumlComponentDiagram,
  umlCompositeStructure: plantumlComponentDiagram,
  umlDeployment: plantumlDeploymentDiagram,
  umlPackage: plantumlPackageDiagram,
  umlObject: plantumlObjectDiagram,
  // UML 14/15 (J116): an activity whose steps are the interactions it names.
  umlInteractionOverview: plantumlInteractionOverviewDiagram,
  umlTiming: plantumlTimingDiagram,
}

/** Whether a view drawn in this notation is written in PlantUML. */
export function plantumlWrites(notation: ViewNotation | undefined): boolean {
  return notation !== undefined && PLANTUML_WRITERS[notation] !== undefined
}

function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  const { notation } = diagram
  const writer = notation === undefined ? undefined : PLANTUML_WRITERS[notation]
  if (!writer) {
    throw new DiagramFormatError(
      notation === undefined
        ? 'PlantUML is written for a view drawn in a UML notation, such as a UML class diagram: this view has none'
        : `PlantUML is not written for a ${NOTATION_LABEL[notation]} yet`,
    )
  }
  const title = diagram.title === undefined ? '' : plantumlText(diagram.title)
  // A SysML box (SysML 1/10) is written as the notation writes a box that is no UML, its «keyword» before its name.
  return ['@startuml', ...(title ? [`title ${title}`] : []), ...writer(sysmlNamed(diagram)), '@enduml'].join('\n') + '\n'
}

/** PlantUML, written for a view drawn in a UML notation; not read. */
export const plantumlFormat: DiagramWriter = {
  id: 'plantuml',
  name: 'PlantUML',
  fileExtension: 'puml',
  serialize,
}

/**
 * Whether a text is PlantUML: its first line that says something, after blank lines, comments and
 * a Markdown fence, opens a diagram (`@startuml`, or another of PlantUML's, which the import
 * refuses in words). The reader itself (`plantumlRead.ts`) runs in a worker of its own.
 */
export function isPlantUmlText(text: string): boolean {
  const lines = text.split(/\r?\n/)
  const first = firstStatement(lines)
  return first >= 0 && startOf(lines[first]!) !== undefined
}
