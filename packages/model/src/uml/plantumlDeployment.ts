import type { Diagram, DiagramElement } from '../diagram/model'
import { CLASSIFIER_KEYWORD } from './model'
import type { UmlMetaclass } from './model'
import { isArtifact, isDeploymentTarget } from './deployment'
import { plantumlRelationship } from './plantumlClass'
import { plantumlName, plantumlNote, plantumlText } from './plantumlText'

// A UML deployment diagram in PlantUML (plantuml.com/deployment-diagram), written only
// (diagram/plantuml.ts): what a view with the notation "UML deployment diagram" is written as
// (J110).
//
// A node and an execution environment (and a C4 deployment node that is nothing in UML) is a
// `node`, an execution environment with «executionEnvironment»; an artifact an `artifact`; a
// component a `component`, a person an `actor`, any other box a `rectangle`; each with its
// stereotypes. The box the view is inside is the node around what stands in it: a `node` with its
// members in it, what is deployed there too. A manifestation and a deployment are dashed with an
// open arrow (`..>`) and their keyword, a communication path a plain line with what stands at its
// ends, as the class diagram writes a relationship. A box's description is a note under it.
//
// Not written: a node's technology and instance count (C4's), colours and line styles.

/** What PlantUML calls a box of a deployment diagram. */
function keyword(element: Pick<DiagramElement, 'kind' | 'uml'>): string {
  const metaclass = element.uml?.metaclass
  if (isDeploymentTarget(metaclass) || (metaclass === undefined && element.kind === 'deploymentNode')) return 'node'
  if (isArtifact(metaclass)) return 'artifact'
  if (element.kind === 'component') return 'component'
  if (element.kind === 'person') return 'actor'
  return 'rectangle'
}

/** The keywords after the name: what PlantUML's own keyword does not say («executionEnvironment»), then the stereotypes. */
function stereotypes(element: DiagramElement): string {
  const metaclass = element.uml?.metaclass as UmlMetaclass | undefined
  const own = metaclass === undefined || isArtifact(metaclass) ? undefined : CLASSIFIER_KEYWORD[metaclass]
  const names = [...(own ? [own] : []), ...(element.uml?.stereotypes ?? [])]
  return names.map((name) => ` <<${plantumlText(name).replace(/[<>]/g, '')}>>`).join('')
}

const declaration = (element: DiagramElement) => `${keyword(element)} ${plantumlName(element)}${stereotypes(element)}`

/** The lines of a UML deployment diagram in PlantUML, between `@startuml` (and its title) and `@enduml`. */
export function plantumlDeploymentDiagram(diagram: Diagram): string[] {
  const { boundary } = diagram
  const inside = new Set(boundary?.members ?? [])
  return [
    ...diagram.elements.filter((element) => !inside.has(element.id)).map(declaration),
    ...(boundary
      ? [`node ${plantumlName(boundary)} {`, ...diagram.elements.filter((element) => inside.has(element.id)).map((element) => `  ${declaration(element)}`), '}']
      : []),
    ...diagram.elements.flatMap(plantumlNote),
    ...diagram.relationships.map(plantumlRelationship),
  ]
}
