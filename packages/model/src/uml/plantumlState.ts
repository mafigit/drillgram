import type { Diagram, DiagramElement, Relationship } from '../diagram/model'
import { plantumlName, plantumlText } from './plantumlText'
import type { PseudostateKind } from './state'
import { isEnd, isStart, stateTree } from './stateTree'
import type { StateNode, StateRegion } from './stateTree'

// A UML state machine (J105) in PlantUML (plantuml.com/state-diagram), written only
// (diagram/plantuml.ts): what a view with the notation "UML state machine diagram" is written as.
//
// The same tree as Mermaid's (stateTree.ts): a state by its name and id with its description
// after a colon, a composite state as a block around its regions split by `--`, an initial
// pseudostate `[*]` at the start of a transition and a final state `[*]` at its end, each in its
// region. The other pseudostates have PlantUML's stereotypes; a terminate, for which PlantUML has
// none, is a state with the stereotype «terminate». A transition has its label after a colon.
//
// Not written: the names of the regions, the names of the initial and final states, colours and
// line styles.

const STEREOTYPE: Record<Exclude<PseudostateKind, 'initial'>, string> = {
  choice: 'choice',
  fork: 'fork',
  join: 'join',
  shallowHistory: 'history',
  deepHistory: 'history*',
  entryPoint: 'entryPoint',
  exitPoint: 'exitPoint',
  terminate: 'terminate',
}

function writeState({ element, regions }: StateNode, indent: string): string[] {
  if (regions.length > 0) {
    const body = regions.flatMap((region, at) => [...(at > 0 ? [`${indent}  --`] : []), ...writeRegion(region, `${indent}  `)])
    return [`${indent}state ${plantumlName(element)} {`, ...body, `${indent}}`]
  }
  const kind = element.uml?.metaclass === 'Pseudostate' ? element.uml.kind : undefined
  const stereotype = kind && kind !== 'initial' ? ` <<${STEREOTYPE[kind]}>>` : ''
  const description = element.description === undefined ? '' : plantumlText(element.description)
  return [`${indent}state ${plantumlName(element)}${stereotype}${description ? ` : ${description}` : ''}`]
}

function writeRegion(region: StateRegion, indent: string): string[] {
  const states = region.states.filter(({ element, regions }) => regions.length > 0 || !(isStart(element) || isEnd(element)))
  const here = new Map(region.states.map(({ element }) => [element.id, element]))
  return [...states.flatMap((state) => writeState(state, indent)), ...region.transitions.map((transition) => writeTransition(transition, here, indent))]
}

function writeTransition(transition: Relationship, here: Map<string, DiagramElement>, indent: string): string {
  const from = isStart(here.get(transition.from)) ? '[*]' : transition.from
  const to = isEnd(here.get(transition.to)) ? '[*]' : transition.to
  const label = transition.label === undefined ? '' : plantumlText(transition.label)
  return `${indent}${from} --> ${to}${label ? ` : ${label}` : ''}`
}

/** The lines of a state machine between `@startuml` (and its title) and `@enduml`. */
export function plantumlStateDiagram(diagram: Diagram): string[] {
  return writeRegion(stateTree(diagram), '')
}
