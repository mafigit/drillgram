import { describe, expect, it } from 'vitest'
import { mermaidActivityFormat, plantumlFormat, plantumlWrites } from '../../index'
import type { Diagram, DiagramElement, Relationship, UmlConnection } from '../../index'

// UML 5/15 (J106): an activity written as PlantUML's activity diagram and as a Mermaid flowchart.
// The PlantUML text was checked once with PlantUML 1.2025.4 itself (no error, the lanes, the
// bullseye and the crossed circle drawn).

const node = (id: string, name: string, metaclass: string, more: Partial<DiagramElement> = {}): DiagramElement => ({ id, kind: 'box', name, uml: { metaclass } as never, ...more })
const flow = (from: string, to: string, uml: Partial<UmlConnection> = {}, more: Partial<Relationship> = {}): Relationship => ({ from, to, uml: { metaclass: 'ControlFlow', ...uml }, ...more })

/** The order of J106: a decision with two guarded branches, a fork and a join, two partitions. */
const ORDERS: Diagram = {
  level: 'context',
  title: 'Orders',
  notation: 'umlActivity',
  elements: [
    node('Start', 'Start', 'InitialNode'),
    node('Check', 'Check payment', 'Action', { description: 'By the bank' }),
    node('Paid', 'Paid?', 'DecisionNode'),
    node('Cancelled', 'Cancelled', 'FlowFinalNode'),
    node('Split', 'Split', 'ForkNode'),
    node('Pack', 'Pack items', 'Action'),
    node('Invoice', 'Send invoice', 'CallBehaviorAction'),
    node('Joined', 'Joined', 'JoinNode'),
    node('Done', 'Done', 'ActivityFinalNode'),
  ],
  relationships: [
    flow('Start', 'Check'),
    flow('Check', 'Paid'),
    flow('Paid', 'Split', { guard: 'paid' }),
    flow('Paid', 'Cancelled', { guard: 'else' }),
    flow('Split', 'Pack'),
    flow('Split', 'Invoice'),
    flow('Pack', 'Joined'),
    flow('Invoice', 'Joined', { metaclass: 'ObjectFlow' }, { label: 'Invoice' }),
    flow('Joined', 'Done'),
  ],
  frames: [
    { id: 'g1', name: 'Accounting', style: 'umlPartition', members: ['Check', 'Invoice'] },
    { id: 'g2', name: 'Warehouse', style: 'umlPartition', members: ['Pack'] },
  ],
}

describe('a UML activity in PlantUML (J106)', () => {
  it('is written for a view drawn as an activity', () => {
    expect(plantumlWrites('umlActivity')).toBe(true)
  })

  it('writes its lanes first, then the flow from the start, the decision and the fork as blocks', () => {
    expect(plantumlFormat.serialize(ORDERS)).toBe(`@startuml
title Orders
|Accounting|
|Warehouse|
|Accounting|
start
:Check payment;
note right: By the bank
if (Paid?) then ([paid])
  fork
    |Warehouse|
    :Pack items;
  fork again
    |Accounting|
    :Send invoice; <<procedure>>
    -[dashed]-> Invoice;
  end fork
  stop
else ([else])
  end
endif
@enduml
`)
  })

  it('writes a merge where the branches meet, a decision of three as a switch, and says what it cannot write', () => {
    const diagram: Diagram = {
      level: 'context',
      notation: 'umlActivity',
      elements: [
        node('Start', 'Start', 'InitialNode'),
        node('Size', 'Size?', 'DecisionNode'),
        node('S', 'Small box', 'Action'),
        node('M', 'Medium box', 'Action'),
        node('L', 'Large box', 'ObjectNode'),
        node('Merge', 'Merge', 'MergeNode'),
        node('Weigh', 'Weigh', 'Action'),
        node('Again', 'Again?', 'DecisionNode'),
        node('End', 'End', 'ActivityFinalNode'),
      ],
      relationships: [
        flow('Start', 'Size'),
        flow('Size', 'S', { guard: 'small' }),
        flow('Size', 'M', { guard: 'medium' }),
        flow('Size', 'L', { guard: 'large' }),
        flow('S', 'Merge'),
        flow('M', 'Merge'),
        flow('L', 'Merge'),
        flow('Merge', 'Weigh'),
        flow('Weigh', 'Again'),
        flow('Again', 'End', { guard: 'no' }),
        // Back to the start of the choice: a loop, which the structured diagram has no place for.
        flow('Again', 'Size', { guard: 'yes' }),
      ],
    }
    expect(plantumlFormat.serialize(diagram)).toBe(`@startuml
start
switch (Size?)
  case ([small])
    :Small box;
  case ([medium])
    :Medium box;
  case ([large])
    :Large box; <<object>>
endswitch
:Weigh;
if (Again?) then ([no])
  stop
else ([yes])
  ' then on to Size?
endif
@enduml
`)
  })

  it('writes a flow without a start from the node no flow comes to, and a lane-less diagram without lanes', () => {
    const diagram: Diagram = {
      level: 'context',
      notation: 'umlActivity',
      elements: [node('A', 'Take (order); now', 'Action'), node('B', 'Ship', 'Action'), node('C', 'Bill', 'Action')],
      relationships: [flow('A', 'B', { guard: 'ok' }, { label: 'parcel' }), flow('A', 'C')],
      frames: [{ id: 'g1', name: 'Region', style: 'umlInterruptibleRegion', members: ['B'] }],
    }
    expect(plantumlFormat.serialize(diagram)).toBe(`@startuml
:Take (order), now;
fork
  -> [ok] parcel;
  :Ship;
fork again
  :Bill;
end fork
@enduml
`)
  })
})

describe('a UML activity as a Mermaid flowchart (J106)', () => {
  it('writes each node in the shape UML gives it, each partition a subgraph, the guards on the arrows', () => {
    expect(mermaidActivityFormat.serialize(ORDERS)).toBe(`flowchart TD
  subgraph frame_g1 ["Accounting"]
    Check("Check payment")
    Invoice@{ shape: fr-rect, label: "Send invoice" }
  end
  subgraph frame_g2 ["Warehouse"]
    Pack("Pack items")
  end
  Start@{ shape: f-circ, label: "Start" }
  Paid@{ shape: diam, label: "Paid?" }
  Cancelled@{ shape: cross-circ, label: "Cancelled" }
  Split@{ shape: fork, label: "Split" }
  Joined@{ shape: join, label: "Joined" }
  Done@{ shape: fr-circ, label: "Done" }
  Start --> Check
  Check --> Paid
  Paid -->|"[paid]"| Split
  Paid -->|"[else]"| Cancelled
  Split --> Pack
  Split --> Invoice
  Pack --> Joined
  Invoice -.->|"Invoice"| Joined
  Joined --> Done
`)
  })

  it('renames a node Mermaid would take for a word of its own, and draws an interrupting flow thick', () => {
    const diagram: Diagram = {
      level: 'context',
      notation: 'umlActivity',
      elements: [node('end', 'The "end"', 'ObjectNode'), node('Stop', 'Stop', 'Action')],
      relationships: [flow('Stop', 'end', { interrupting: true, guard: 'now' })],
    }
    expect(mermaidActivityFormat.serialize(diagram)).toBe(`flowchart TD
  end_["The 'end'"]
  Stop("Stop")
  Stop ==>|"[now]"| end_
`)
  })
})
