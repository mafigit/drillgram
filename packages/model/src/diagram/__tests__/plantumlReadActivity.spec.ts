import { FOUR_TIMES, growth } from '../../testing/work'
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { readPlantUml } from '../plantumlRead'
import { plantumlFormat } from '../plantuml'
import type { Diagram, DiagramElement, Relationship, UmlConnection } from '../../index'
import { OVERVIEW, SHIPPING } from '../../uml/testing/xmiDiagrams'
import { boxesOf, named } from './plantumlReadSummary'

// A PlantUML activity diagram in its new syntax (plantuml.com/activity-diagram-beta) read for the
// import, true to its input: its steps and control nodes, the flows between them with their guards
// and labels, its lanes and partitions as frames, its notes as sticky notes.

/** Each flow as `From -> To [guard] : label`, `(object)` for an object flow. */
function flowsOf(diagram: Diagram): string[] {
  const name = (id: string) => diagram.elements.find((element) => element.id === id)!.name
  return diagram.relationships.map((flow) => {
    const guard = flow.uml?.guard !== undefined ? ` [${flow.uml.guard}]` : ''
    const object = flow.uml?.metaclass === 'ObjectFlow' ? ' (object)' : ''
    return `${name(flow.from)} -> ${name(flow.to)}${guard}${object}${flow.label !== undefined ? ` : ${flow.label}` : ''}`
  })
}

/** Each frame as `Name: member, member`, with its parent. */
function framesOf(diagram: Diagram): string[] {
  const name = (id: string) => diagram.elements.find((element) => element.id === id)!.name
  const frames = diagram.frames ?? []
  return frames.map((frame) => `${frame.name}${frame.parent ? ` in ${frames.find((one) => one.id === frame.parent)!.name}` : ''}: ${frame.members.map(name).join(', ')}`)
}

describe('a PlantUML activity diagram read', () => {
  const { diagram, left } = readPlantUml(`@startuml
title Order handling
|#LightBlue|Customer|
start
:Place order;
|Shop|
#pink:Check stock;
note right: Counts the shelf
if (In stock?) then (yes)
  :Reserve items; <<procedure>>
elseif (Can reorder?) then (reorder)
  :Order from supplier;
else (no)
  :Apologise;
  end
endif
fork
  :Pack;
fork again
  :Send invoice;
  -[dashed]-> invoice;
  :Invoice; <<object>>
end fork
partition Delivery {
  while (Parcels left?) is (yes)
    :Ship parcel;
  endwhile (none)
}
repeat
  :Ask for review;
  backward :Wait a week;
repeat while (No answer?) is (yes) not (answered)
-[#red]-> done;
:Close order|
detach
@enduml
`)

  it('reads the steps and the control nodes each block makes', () => {
    expect(diagram).toMatchObject({ notation: 'umlActivity', title: 'Order handling' })
    expect(boxesOf(diagram)).toEqual([
      'Start InitialNode',
      'Place order Action',
      'Check stock Action',
      'Counts the shelf note on Check stock',
      'In stock? DecisionNode',
      'Reserve items CallBehaviorAction',
      'Can reorder? DecisionNode',
      'Order from supplier Action',
      'Apologise Action',
      'End FlowFinalNode',
      'Merge MergeNode',
      'Fork ForkNode',
      'Pack Action',
      'Send invoice Action',
      'Invoice ObjectNode',
      'Join JoinNode',
      'Parcels left? DecisionNode',
      'Ship parcel Action',
      'Merge MergeNode',
      'Ask for review Action',
      'Wait a week Action',
      'No answer? DecisionNode',
      'Close order Action',
    ])
    expect(named(diagram, 'Check stock').fill).toBe('pink')
  })

  it('reads the flows with their guards, labels, colours and the object a flow carries', () => {
    expect(flowsOf(diagram)).toEqual([
      'Start -> Place order',
      'Place order -> Check stock',
      'Check stock -> In stock?',
      'In stock? -> Reserve items [yes]',
      'In stock? -> Can reorder?',
      'Can reorder? -> Order from supplier [reorder]',
      'Can reorder? -> Apologise [no]',
      'Apologise -> End',
      'Reserve items -> Merge',
      'Order from supplier -> Merge',
      'Merge -> Fork',
      'Fork -> Pack',
      'Fork -> Send invoice',
      'Send invoice -> Invoice (object) : invoice',
      'Pack -> Join',
      'Invoice -> Join',
      'Join -> Parcels left?',
      'Parcels left? -> Ship parcel [yes]',
      'Ship parcel -> Parcels left?',
      'Parcels left? -> Merge [none]',
      'Merge -> Ask for review',
      'Ask for review -> No answer?',
      'No answer? -> Wait a week [yes]',
      'Wait a week -> Merge',
      'No answer? -> Close order [answered] : done',
    ])
    expect(diagram.relationships.at(-1)).toMatchObject({ colour: 'red' })
    expect(diagram.relationships.every((flow) => flow.uml?.metaclass === 'ControlFlow' || flow.uml?.metaclass === 'ObjectFlow')).toBe(true)
  })

  it('reads the lanes and the partition as frames around their nodes', () => {
    expect(framesOf(diagram)).toEqual([
      'Customer: Start, Place order',
      'Shop: Check stock, In stock?, Reserve items, Can reorder?, Order from supplier, Apologise, End, Merge, Fork, Pack, Send invoice, Invoice, Join, Merge, Ask for review, Wait a week, No answer?, Close order',
      'Delivery in Shop: Parcels left?, Ship parcel',
    ])
    expect(diagram.frames!.map((frame) => frame.style)).toEqual(['umlPartition', 'umlPartition', 'umlPartition'])
    expect(diagram.frames![0]!.colour).toBe('blue')
  })

  it('lists what it leaves out', () => {
    expect(left).toEqual(['1 shape of a step', '1 detach'])
  })

  it('reads a switch, a kill, a split and connectors', () => {
    const { diagram, left } = readPlantUml(`@startuml
start
switch (Size?)
case (small)
  :Small box;
case (large)
  :Large box;
  kill
endswitch
split
  :A;
split again
  :B;
end split
:C;
(1)
detach
(1)
:D;
@enduml
`)
    expect(boxesOf(diagram)).toEqual(['Start InitialNode', 'Size? DecisionNode', 'Small box Action', 'Large box Action', 'Kill FlowFinalNode', 'A Action', 'B Action', 'C Action', 'D Action'])
    expect(flowsOf(diagram)).toEqual([
      'Start -> Size?',
      'Size? -> Small box [small]',
      'Size? -> Large box [large]',
      'Large box -> Kill',
      'Small box -> A',
      'Small box -> B',
      'A -> C',
      'B -> C',
      'C -> D',
    ])
    expect(left).toEqual(['2 connectors, drawn as the flow they stand for', '1 detach'])
  })

  it('refuses a block that is not closed, and an else or an endif outside one, on their lines', () => {
    expect(() => readPlantUml('@startuml\nstart\nif (a) then (b)\n:x;\n@enduml')).toThrow(expect.objectContaining({ line: 3, message: 'This if is not closed with endif' }))
    expect(() => readPlantUml('@startuml\nstart\n:x;\nendif\n@enduml')).toThrow(expect.objectContaining({ line: 4 }))
    expect(() => readPlantUml('@startuml\nstart\n:x;\nfork again\n@enduml')).toThrow(expect.objectContaining({ line: 4 }))
  })
})

const node = (id: string, name: string, metaclass: string, more: Partial<DiagramElement> = {}): DiagramElement => ({ id, kind: 'box', name, uml: { metaclass } as never, ...more })
const flow = (from: string, to: string, uml: Partial<UmlConnection> = {}, more: Partial<Relationship> = {}): Relationship => ({ from, to, uml: { metaclass: 'ControlFlow', ...uml }, ...more })

/** The order of J106 as the activity tests have it (uml/__tests__/plantumlActivity.spec.ts). */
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

describe('activities the PlantUML export wrote, read back', () => {
  it('gives back J106\'s order: its decision, its fork and join, the object flow, the lanes; the description written as a note', () => {
    const { diagram, left } = readPlantUml(plantumlFormat.serialize(ORDERS))
    expect(boxesOf(diagram)).toEqual([
      'Start InitialNode',
      'Check payment Action',
      'By the bank note on Check payment',
      'Paid? DecisionNode',
      'Fork ForkNode',
      'Pack items Action',
      'Send invoice CallBehaviorAction',
      'Join JoinNode',
      'Stop ActivityFinalNode',
      'End FlowFinalNode',
    ])
    expect(flowsOf(diagram)).toEqual([
      'Start -> Check payment',
      'Check payment -> Paid?',
      'Paid? -> Fork [paid]',
      'Fork -> Pack items',
      'Fork -> Send invoice',
      'Pack items -> Join',
      'Send invoice -> Join (object) : Invoice',
      'Join -> Stop',
      'Paid? -> End [else]',
    ])
    expect(framesOf(diagram)).toEqual(['Accounting: Start, Check payment, Paid?, Fork, Send invoice, Join, Stop, End', 'Warehouse: Pack items'])
    expect(left).toEqual([])
  })

  it('gives back the activity of the XMI tests: the flows out of an action as a fork, the decision with no else as a merge', () => {
    const { diagram } = readPlantUml(plantumlFormat.serialize(SHIPPING))
    expect(boxesOf(diagram)).toEqual(['Start InitialNode', 'Take order Action', 'Fork ForkNode', 'Paid? DecisionNode', 'Ship CallBehaviorAction', 'Parcel ObjectNode', 'Merge MergeNode', 'Stop ActivityFinalNode'])
    expect(flowsOf(diagram)).toEqual([
      'Start -> Take order',
      'Take order -> Fork',
      'Fork -> Paid?',
      'Paid? -> Ship [paid]',
      'Ship -> Parcel (object) : parcel',
      'Parcel -> Merge',
      'Paid? -> Merge',
      'Fork -> Stop : cancel',
    ])
    expect(framesOf(diagram)).toEqual(['Sales: Start, Take order, Fork, Paid?', 'Store: Ship, Parcel, Merge, Stop'])
  })

  it('gives back an interaction overview: a ref as an interaction use, an sd as an interaction', () => {
    const { diagram } = readPlantUml(plantumlFormat.serialize(OVERVIEW))
    expect(diagram.notation).toBe('umlInteractionOverview')
    expect(boxesOf(diagram)).toEqual(['Start InitialNode', 'Checkout InteractionUse', 'Refund Interaction', 'Stop ActivityFinalNode'])
    expect(flowsOf(diagram)).toEqual(['Start -> Checkout', 'Checkout -> Refund [returned]', 'Refund -> Stop'])
  })
})

describe('a long activity', () => {
  it('reads many steps of one text, each with an id of its own, and tries no suffix twice', () => {
    const steps = (count: number) => ['@startuml', 'start', ...Array.from({ length: count }, () => ':Stack a crate;'), 'stop', '@enduml'].join('\n')
    // An id tried one suffix after another took 1.2 s for 5,000 steps.
    expect(growth(400, steps, readPlantUml)).toBeLessThan(FOUR_TIMES)
    const { diagram } = readPlantUml(steps(1600))
    expect(new Set(diagram.elements.map((element) => element.id)).size).toBe(1602)
    expect(diagram.elements.slice(1, 4).map((element) => element.id)).toEqual(['Stack_a_crate', 'Stack_a_crate_2', 'Stack_a_crate_3'])
  })
})

describe('more of what PlantUML writes in an activity', () => {
  it('reads start; and stop; with their semicolons', () => {
    const { diagram } = readPlantUml('@startuml\nstart;\n:Knead;\nstop;\n@enduml\n')
    expect(flowsOf(diagram)).toEqual(['Start -> Knead', 'Knead -> Stop'])
  })

  it('reads a partition whose colour comes before its name, and a lane with an alias', () => {
    const partition = readPlantUml('@startuml\nstart\npartition #lightgreen "Morning work" {\n  :Knead;\n}\nstop\n@enduml\n').diagram
    expect(framesOf(partition)).toEqual(['Morning work: Knead'])
    expect(partition.frames![0]!.colour).toBe('green')
    const lanes = readPlantUml('@startuml\n|#palegreen|b| Baker\n|s| Seller\n|b|\nstart\n:Knead;\n|s|\n:Sell;\nstop\n@enduml\n').diagram
    expect(framesOf(lanes)).toEqual(['Baker: Start, Knead', 'Seller: Sell, Stop'])
  })

  it('reads an elseif with the guard of the branch before it, and one without then', () => {
    const labelled = readPlantUml('@startuml\nstart\nif (dough?) then (yes)\n  :Knead;\n(no) elseif (flour?) then (yes)\n  :Mix;\nelse (no)\n  :Buy;\nendif\nstop\n@enduml\n').diagram
    expect(flowsOf(labelled)).toContain('dough? -> flour? [no]')
    const bare = readPlantUml('@startuml\nstart\nif (dough?) then (yes)\n  :Knead;\nelseif (flour?)\n  :Mix;\nendif\nstop\n@enduml\n').diagram
    expect(flowsOf(bare)).toContain('flour? -> Mix')
  })

  it('reads a backward step in a while loop', () => {
    const { diagram } = readPlantUml('@startuml\nwhile (orders?) is (yes)\n  :Bake;\n  backward:Clean the tray;\nendwhile (no)\n@enduml\n')
    expect(flowsOf(diagram)).toEqual(['orders? -> Bake [yes]', 'Bake -> Clean the tray', 'Clean the tray -> orders?'])
  })

  it('reads a step over lines whose first line ends in a sign a step may end in', () => {
    const { diagram } = readPlantUml('@startuml\nstart\n:Read the <b>price</b>\nfrom the label;\n:Fetch https://example.org/\nthen compare;\n:Pack|\nstop\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Start InitialNode', 'Read the price from the label Action', 'Fetch https://example.org/ then compare Action', 'Pack Action', 'Stop ActivityFinalNode'])
  })
})

describe('a goto and its label in an activity', () => {
  it('reads a goto as a flow to the step after its label, back up the activity', () => {
    const { diagram, left } = readPlantUml('@startuml\nstart\nlabel again\n:Knead;\n:Taste;\ngoto again\n@enduml\n')
    expect(flowsOf(diagram)).toEqual(['Start -> Knead', 'Knead -> Taste', 'Taste -> Knead'])
    expect(left).toEqual([])
  })

  it('draws a goto to a label further down as PlantUML does: the flow goes on, the goto counted', () => {
    // PlantUML jumps only back to a label set above the goto; one further down draws nothing.
    const { diagram, left } = readPlantUml('@startuml\nstart\n:Weigh;\ngoto oven\n:Rest;\nlabel oven\n:Bake;\nstop\n@enduml\n')
    expect(flowsOf(diagram)).toEqual(['Start -> Weigh', 'Weigh -> Rest', 'Rest -> Bake', 'Bake -> Stop'])
    expect(left).toEqual(['1 goto to no label above it, drawn as PlantUML draws it: the flow goes on'])
  })

  it('reads a goto into another branch, to a label above it; the flow ends at the goto', () => {
    const across = readPlantUml('@startuml\nstart\nif (Fresh?) then (yes)\n  label serve\n  :Serve;\nelse (no)\n  :Toast;\n  goto serve\nendif\nstop\n@enduml\n').diagram
    expect(flowsOf(across)).toEqual(['Start -> Fresh?', 'Fresh? -> Serve [yes]', 'Fresh? -> Toast [no]', 'Serve -> Stop', 'Toast -> Serve'])
  })

  it('reads labels one after the other, and a label that only says go on to another', () => {
    const { diagram } = readPlantUml('@startuml\nstart\nlabel first\nlabel second\n:Knead;\n:Shape;\nlabel here\ngoto first\n:Proof;\ngoto here\n@enduml\n')
    expect(flowsOf(diagram)).toEqual(['Start -> Knead', 'Knead -> Shape', 'Shape -> Knead', 'Proof -> Knead'])
  })

  it('counts a goto to a label that is never set, the flow going on as PlantUML draws it, or set where no step follows it', () => {
    const { diagram, left } = readPlantUml('@startuml\nstart\n:Knead;\ngoto nowhere\n:Proof;\nlabel last\ngoto last\n@enduml\n')
    expect(flowsOf(diagram)).toEqual(['Start -> Knead', 'Knead -> Proof'])
    expect(left).toEqual(['1 goto to no label above it, drawn as PlantUML draws it: the flow goes on', '1 goto to no step'])
  })
})

describe('an activity written as a list', () => {
  it('reads each line after a dash as an action, one after the other, as PlantUML draws it', () => {
    const { diagram, left } = readPlantUml('@startuml\n- Open the shop\n-Sell bread\n- Count the till;\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Open the shop Action', 'Sell bread Action', 'Count the till; Action'])
    expect(flowsOf(diagram)).toEqual(['Open the shop -> Sell bread', 'Sell bread -> Count the till;'])
    expect(left).toEqual([])
  })

  it('reads list actions among the other statements, and a list by stars with its levels', () => {
    const mixed = readPlantUml('@startuml\nstart\n- Weigh\n:Knead|\n- Bake\nstop\n@enduml\n').diagram
    expect(flowsOf(mixed)).toEqual(['Start -> Weigh', 'Weigh -> Knead', 'Knead -> Bake', 'Bake -> Stop'])
    const stars = readPlantUml('@startuml\n* Fetch flour\n** Pick a sack\n** Pay\n* Bake\n@enduml\n')
    expect(flowsOf(stars.diagram)).toEqual(['Fetch flour -> Pick a sack', 'Pick a sack -> Pay', 'Pay -> Bake'])
    expect(stars.left).toEqual(['2 levels of actions in a list'])
  })

  it('reads any list of actions as that many actions in a row', () => {
    const word = fc.array(fc.stringMatching(/^[A-Za-z]{1,6}$/), { minLength: 1, maxLength: 3 }).map((words) => words.join(' '))
    fc.assert(
      fc.property(fc.array(word, { minLength: 1, maxLength: 8 }), fc.boolean(), (names, stars) => {
        const { diagram, left } = readPlantUml(`@startuml\n${names.map((name) => `${stars ? '*' : '-'} ${name}`).join('\n')}\n@enduml\n`)
        expect(diagram.elements.map((element) => [element.name, element.uml?.metaclass])).toEqual(names.map((name) => [name, 'Action']))
        expect(flowsOf(diagram)).toEqual(names.slice(1).map((name, i) => `${names[i]} -> ${name}`))
        expect(left).toEqual([])
      }),
    )
  })
})
