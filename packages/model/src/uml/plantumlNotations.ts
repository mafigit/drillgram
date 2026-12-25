import type { ViewNotation } from './model'

// The notations PlantUML is written for (`PLANTUML_WRITERS`, diagram/plantuml.ts), apart from their writers: the
// export menu offers PlantUML by them, and the writers come only when a diagram is exported (J5).

const NOTATIONS = [
  'umlClass',
  'umlUseCase',
  'umlSequence',
  'umlState',
  'umlActivity',
  'umlCommunication',
  'umlComponent',
  'umlCompositeStructure',
  'umlDeployment',
  'umlPackage',
  'umlObject',
  'umlInteractionOverview',
  'umlTiming',
] as const satisfies readonly ViewNotation[]

export type PlantUmlNotation = (typeof NOTATIONS)[number]

/** Whether a view drawn in this notation is written in PlantUML. */
export function plantumlWrites(notation: ViewNotation | undefined): notation is PlantUmlNotation {
  return notation !== undefined && (NOTATIONS as readonly ViewNotation[]).includes(notation)
}
