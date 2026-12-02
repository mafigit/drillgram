import type { Diagram, DiagramElement, Relationship } from '../diagram/model'

// A state machine (J105) as the text formats nest it: the regions, each with its states (a
// composite state with its own regions) and the transitions written in it. Mermaid's
// stateDiagram-v2 and PlantUML write the same tree, each in its words.

/** A region: its states in the diagram's order, and the transitions written in it. */
export interface StateRegion {
  /** The name of its frame; none for the diagram itself and the one region of a state. */
  name?: string
  states: StateNode[]
  transitions: Relationship[]
}

/** A state of a region, with its regions when it is a composite state. */
export interface StateNode {
  element: DiagramElement
  regions: StateRegion[]
}

/** Whether a vertex is written `[*]`: an initial pseudostate at the start of a line, a final state at its end. */
export const isStart = (element: DiagramElement | undefined) => element?.uml?.metaclass === 'Pseudostate' && element.uml.kind === 'initial'
export const isEnd = (element: DiagramElement | undefined) => element?.uml?.metaclass === 'FinalState'

const keyOf = (element: DiagramElement) => `${element.inside ?? ''}\u0000${element.region ?? ''}`

/**
 * The tree of a state machine. A transition is written in the region where its `[*]` stands, and
 * else in the innermost region that holds both its ends: inside a composite state when both are
 * in one of its regions, beside it when they are not.
 */
export function stateTree(diagram: Diagram): StateRegion {
  const byId = new Map(diagram.elements.map((element) => [element.id, element]))
  const top: StateRegion = { states: [], transitions: [] }
  const regions = new Map<string, StateRegion>([['\u0000', top]])
  const nodes = new Map(diagram.elements.map((element) => [element.id, { element, regions: [] } as StateNode]))
  const regionOf = (element: DiagramElement): StateRegion => {
    const key = keyOf(element)
    let region = regions.get(key)
    if (!region) {
      region = { ...(element.region !== undefined && { name: element.region }), states: [], transitions: [] }
      regions.set(key, region)
      nodes.get(element.inside!)?.regions.push(region)
    }
    return region
  }
  for (const element of diagram.elements) regionOf(element).states.push(nodes.get(element.id)!)
  /** The keys of the regions from the diagram down to the one an element stands in. */
  const way = (element: DiagramElement | undefined, seen = new Set<string>()): string[] => {
    if (!element || seen.has(element.id)) return ['\u0000']
    seen.add(element.id)
    return element.inside === undefined ? [keyOf(element)] : [...way(byId.get(element.inside), seen), keyOf(element)]
  }
  for (const relationship of diagram.relationships) {
    const [from, to] = [byId.get(relationship.from), byId.get(relationship.to)]
    let key: string
    if (isStart(from)) key = keyOf(from!)
    else if (isEnd(to)) key = keyOf(to!)
    else {
      const [a, b] = [way(from), way(to)]
      let shared = 0
      while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++
      key = shared === 0 ? '\u0000' : a[shared - 1]!
    }
    regions.get(key)!.transitions.push(relationship)
  }
  return top
}
