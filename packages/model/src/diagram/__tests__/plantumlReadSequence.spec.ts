import { describe, expect, it } from 'vitest'
import { readPlantUml } from '../plantumlRead'
import { plantumlFormat } from '../plantuml'
import type { Diagram } from '../model'
import { addFragment, addMessage } from '../../uml/interaction'
import type { Interaction } from '../../uml/interaction'
import { PAYING } from '../../uml/testing/xmiDiagrams'
import { named } from './plantumlReadSummary'

// A PlantUML sequence diagram (plantuml.com/sequence-diagram) read for the import, true to its
// input: its participants as lifelines, its messages by their arrows, its groups as combined
// fragments, its refs, its notes as sticky notes.

const CHECKOUT = `@startuml
title Checkout
autonumber
actor Customer as C #Gold
participant "Web shop" as Web <<Service>>
boundary Api
control Orders
entity Order
database "Orders DB" as DB
collections Workers
queue Events
box "Back end" #LightBlue
participant Billing
end box
C -> Web : open cart
activate Web
Web -> Api ++ : checkout()
Api ->> Events : order placed
Api -> Orders : place(cart)
alt cart is valid
  Orders -> DB : insert
  DB --> Orders : id
  create Receipt
  Orders -> Receipt : new
else stock is short
  Orders -> Workers : reorder
  loop 3 times
    Workers -\\\\ Billing : poll
  end
end
Api <-- Orders : done
return ok
== Payment ==
...
|||
opt paid
  Billing -[#red]> Web : paid
end
group retries [up to 3]
  Web -> Billing : retry
end
ref over Web, Billing : Refund
ref over Api
  Audit trail
end ref
Web -> Order !! : drop
Web ->x Order : late
[-> Web : ping
Web ->] : pong
note left of C : A returning customer
note over Web, Api : Both log
Web -> Web : self check
Web -> Web
deactivate Web
@enduml
`

describe('a PlantUML sequence diagram read', () => {
  const { diagram, left } = readPlantUml(CHECKOUT)

  it('reads the participants as lifelines, in their order, with their kinds, colours and stereotypes', () => {
    expect(diagram).toMatchObject({ notation: 'umlSequence', title: 'Checkout', relationships: [] })
    expect(diagram.interaction!.lifelines).toEqual(['C', 'Web', 'Api', 'Orders', 'Order', 'DB', 'Workers', 'Events', 'Billing', 'Receipt'].map((object) => ({ object })))
    expect(named(diagram, 'Customer')).toMatchObject({ id: 'C', kind: 'person', fill: 'yellow' })
    expect(named(diagram, 'Web shop')).toMatchObject({ id: 'Web', kind: 'box', uml: { metaclass: 'Class', stereotypes: ['Service'] } })
    expect(named(diagram, 'Api').uml).toEqual({ metaclass: 'Class', stereotypes: ['boundary'] })
    expect(named(diagram, 'Orders').uml).toEqual({ metaclass: 'Class', stereotypes: ['control'] })
    expect(named(diagram, 'Order').uml).toEqual({ metaclass: 'Class', stereotypes: ['entity'] })
    expect(named(diagram, 'Orders DB').shape).toBe('cylinder')
    expect(named(diagram, 'Workers').shape).toBe('processes')
    expect(named(diagram, 'Events').shape).toBe('queue')
    expect(named(diagram, 'Receipt')).toMatchObject({ kind: 'box' })
  })

  it('reads the messages by their arrows, a return as the reply to the call it ends, and the groups as combined fragments', () => {
    expect(diagram.interaction!.fragments).toEqual([
      { id: 'm1', kind: 'sync', from: 'C', to: 'Web', text: 'open cart' },
      { id: 'm2', kind: 'sync', from: 'Web', to: 'Api', text: 'checkout()' },
      { id: 'm3', kind: 'async', from: 'Api', to: 'Events', text: 'order placed' },
      { id: 'm4', kind: 'sync', from: 'Api', to: 'Orders', text: 'place(cart)' },
      {
        id: 'f1',
        operator: 'alt',
        operands: [
          {
            guard: 'cart is valid',
            fragments: [
              { id: 'm5', kind: 'sync', from: 'Orders', to: 'DB', text: 'insert' },
              { id: 'm6', kind: 'reply', from: 'DB', to: 'Orders', text: 'id' },
              { id: 'm7', kind: 'create', from: 'Orders', to: 'Receipt', text: 'new' },
            ],
          },
          {
            guard: 'stock is short',
            fragments: [
              { id: 'm8', kind: 'sync', from: 'Orders', to: 'Workers', text: 'reorder' },
              { id: 'f2', operator: 'loop', operands: [{ guard: '3 times', fragments: [{ id: 'm9', kind: 'async', from: 'Workers', to: 'Billing', text: 'poll' }] }] },
            ],
          },
        ],
      },
      { id: 'm10', kind: 'reply', from: 'Orders', to: 'Api', text: 'done' },
      { id: 'm11', kind: 'reply', from: 'Api', to: 'Web', text: 'ok' },
      { id: 'f3', operator: 'opt', operands: [{ guard: 'paid', fragments: [{ id: 'm12', kind: 'sync', from: 'Billing', to: 'Web', text: 'paid' }] }] },
      { id: 'm13', kind: 'sync', from: 'Web', to: 'Billing', text: 'retry' },
      { id: 'f4', operator: 'ref', operands: [], text: 'Refund', covers: ['Web', 'Billing'] },
      { id: 'f5', operator: 'ref', operands: [], text: 'Audit trail', covers: ['Api'] },
      { id: 'm14', kind: 'destroy', from: 'Web', to: 'Order', text: 'drop' },
      { id: 'm15', kind: 'sync', from: 'Web', to: 'Order', text: 'late' },
      { id: 'm16', kind: 'sync', from: 'Web', to: 'Web', text: 'self check' },
      { id: 'm17', kind: 'sync', from: 'Web', to: 'Web', text: 'message' },
    ])
  })

  it('reads the notes as sticky notes, stuck on the lifeline they are beside', () => {
    expect(named(diagram, 'A returning customer')).toMatchObject({ shape: 'stickyNote', attachedTo: 'C' })
    expect(named(diagram, 'Both log')).toMatchObject({ shape: 'stickyNote' })
    expect(named(diagram, 'Both log').attachedTo).toBeUndefined()
  })

  it('lists what it leaves out', () => {
    expect(left).toEqual([
      'the numbering of the messages',
      '1 participant box',
      '2 activations, drawn from the messages',
      '1 divider',
      '1 delay',
      '1 space',
      '1 message colour',
      '1 group',
      '1 line end Drillgram does not draw',
      '1 message from outside',
      '1 message to outside',
    ])
  })

  it('reads a destroy after the message that ends a lifeline, a create by its marks, and a message from right to left', () => {
    const { diagram, left } = readPlantUml(`@startuml
participant A
A -> B ** : make
B <- A : poke
A -> B : end
destroy B
destroy A
@enduml
`)
    expect(diagram.interaction!.fragments).toEqual([
      { id: 'm1', kind: 'create', from: 'A', to: 'B', text: 'make' },
      { id: 'm2', kind: 'sync', from: 'A', to: 'B', text: 'poke' },
      { id: 'm3', kind: 'destroy', from: 'A', to: 'B', text: 'end' },
    ])
    expect(left).toEqual(['1 destroy mark'])
  })

  it('refuses a group that is not closed, an else and an end outside one, on their lines', () => {
    expect(() => readPlantUml('@startuml\nA -> B : x\nalt ok\nA -> B : y\n@enduml')).toThrow(expect.objectContaining({ line: 3, message: 'This alt is not closed with end' }))
    expect(() => readPlantUml('@startuml\nA -> B : x\nelse\n@enduml')).toThrow(expect.objectContaining({ line: 3 }))
    expect(() => readPlantUml('@startuml\nA -> B : x\nend\n@enduml')).toThrow(expect.objectContaining({ line: 3 }))
  })
})

/** J107's interaction as the sequence tests have it (uml/__tests__/sequenceFormats.spec.ts). */
function checkout(): Interaction {
  let i: Interaction = { lifelines: [{ object: 'Customer' }, { object: 'Shop' }, { object: 'Order' }], fragments: [] }
  i = addMessage(i, { kind: 'sync', from: 'Customer', to: 'Shop', text: 'placeOrder()' })
  i = addMessage(i, { kind: 'create', from: 'Shop', to: 'Order', text: 'new' })
  i = addMessage(i, { kind: 'reply', from: 'Shop', to: 'Customer', text: 'confirmed' })
  i = addMessage(i, { kind: 'reply', from: 'Shop', to: 'Customer', text: 'refused' })
  return addFragment(i, 'alt', [
    { guard: 'paid', messages: ['m3'] },
    { guard: 'else', messages: ['m4'] },
  ])
}

describe('a sequence diagram the PlantUML export wrote, read back', () => {
  it('gives back J107\'s interaction whole: its lifelines, the call, the create, the alt with its replies', () => {
    const written: Diagram = {
      level: 'context',
      title: 'sd Checkout',
      elements: [
        { id: 'Customer', kind: 'person', name: 'Customer' },
        { id: 'Shop', kind: 'softwareSystem', name: 'Shop' },
        { id: 'Order', kind: 'container', name: 'Order' },
      ],
      relationships: [],
      notation: 'umlSequence',
      interaction: checkout(),
    }
    const { diagram, left } = readPlantUml(plantumlFormat.serialize(written))
    expect(diagram.interaction).toEqual(checkout())
    expect(diagram.elements.map(({ id, kind, name }) => ({ id, kind, name }))).toEqual([
      { id: 'Customer', kind: 'person', name: 'Customer' },
      { id: 'Shop', kind: 'box', name: 'Shop' },
      { id: 'Order', kind: 'box', name: 'Order' },
    ])
    expect(left).toEqual(['1 activation, drawn from the messages'])
  })

  it('gives back the interaction of the XMI tests: its messages, the alt, the destroy, the ref over its lifelines', () => {
    const { diagram } = readPlantUml(plantumlFormat.serialize(PAYING))
    expect(diagram.elements.map(({ id, name }) => `${id} ${name}`)).toEqual(['bank Bank', 'shop Shop', 'audit Audit'])
    // What the export does not write: the operation a message calls; a create to a lifeline that is already there.
    expect(diagram.interaction).toEqual({
      lifelines: [{ object: 'bank' }, { object: 'shop' }, { object: 'audit' }],
      fragments: [
        { id: 'm1', kind: 'sync', from: 'bank', to: 'shop', text: 'pay(5)' },
        {
          id: 'f1',
          operator: 'alt',
          operands: [
            { guard: 'enough', fragments: [{ id: 'm2', kind: 'reply', from: 'shop', to: 'bank', text: 'ok' }] },
            { guard: 'else', fragments: [{ id: 'm3', kind: 'async', from: 'shop', to: 'audit', text: 'log' }] },
          ],
        },
        { id: 'm4', kind: 'reply', from: 'shop', to: 'audit', text: 'new' },
        { id: 'm5', kind: 'destroy', from: 'shop', to: 'audit', text: 'end' },
        { id: 'f2', operator: 'ref', operands: [], text: 'Refund', covers: ['bank', 'shop'] },
      ],
    })
  })
})

describe('more of what PlantUML writes in a sequence diagram', () => {
  const texts = (diagram: Diagram): string[] =>
    diagram.interaction!.fragments.flatMap((fragment) => ('kind' in fragment ? [`${nameOf(diagram, fragment.from)} -> ${nameOf(diagram, fragment.to)} : ${fragment.text}`] : []))
  const nameOf = (diagram: Diagram, id: string) => diagram.elements.find((element) => element.id === id)!.name

  it('closes a box with endbox and a group with end group, and reads an else in a group', () => {
    const boxed = readPlantUml('@startuml\nparticipant Baker\nbox Bakery\nparticipant Till\nendbox\nBaker -> Till : pay\n@enduml\n')
    expect(texts(boxed.diagram)).toEqual(['Baker -> Till : pay'])
    const grouped = readPlantUml('@startuml\nBaker -> Till : pay\ngroup Payment\nTill -> Bank : charge\nelse Cash\nTill -> Till : count\nend group\n@enduml\n')
    expect(texts(grouped.diagram)).toEqual(['Baker -> Till : pay', 'Till -> Bank : charge', 'Till -> Till : count'])
    expect(grouped.left).toEqual(['1 group', '1 branch of a group'])
  })

  it('reads a coloured arrow that points back, and a receiver named with its alias on the line', () => {
    const back = readPlantUml('@startuml\nBaker <[#blue]- Till : receipt\n@enduml\n')
    expect(texts(back.diagram)).toEqual(['Till -> Baker : receipt'])
    expect(back.left).toEqual(['1 message colour'])
    const aliased = readPlantUml('@startuml\n"Baker" -> "Cash\\nregister" as Till : pay\nTill -> Baker : receipt\n@enduml\n')
    expect(aliased.diagram.elements.map((element) => element.name)).toEqual(['Baker', 'Cash register'])
    expect(texts(aliased.diagram)).toEqual(['Baker -> Cash register : pay', 'Cash register -> Baker : receipt'])
  })

  it('reads a message with no sender or no receiver as one from or to outside', () => {
    const { diagram, left } = readPlantUml('@startuml\n-> Till : wake\nTill -> Bank : charge\nBank ->\n@enduml\n')
    expect(texts(diagram)).toEqual(['Till -> Bank : charge'])
    expect(left).toEqual(['1 message from outside', '1 message to outside'])
  })

  it('takes a link to a web page off a participant and counts it, and keeps the label of one in a text', () => {
    const { diagram, left } = readPlantUml('@startuml\nparticipant Till [[https://example.org/till]]\nBaker -> Till : see [[https://example.org/help the help]]\n@enduml\n')
    expect(texts(diagram)).toEqual(['Baker -> Till : see the help'])
    expect(left).toEqual(['2 links to web pages'])
  })

  it('reads a message sent with the one before, and a slanted one, as drawn after it and straight', () => {
    const { diagram, left } = readPlantUml('@startuml\n!pragma teoz true\nBaker -> Till : pay\n& Till -> Bank : charge\nBank ->(10) Till : done\n@enduml\n')
    expect(texts(diagram)).toEqual(['Baker -> Till : pay', 'Till -> Bank : charge', 'Bank -> Till : done'])
    expect(left).toEqual(['1 preprocessor line', '1 message sent with the one before, drawn after it', '1 slanted message, drawn straight'])
  })
})

describe('a return with no activation open', () => {
  it('turns back the last message, a reply too, as PlantUML does', () => {
    const { diagram } = readPlantUml('@startuml\nWaiter -> Cook : order\nactivate Cook\nreturn plate\nreturn thanks\n@enduml\n')
    expect(diagram.interaction!.fragments).toEqual([
      { id: 'm1', kind: 'sync', from: 'Waiter', to: 'Cook', text: 'order' },
      { id: 'm2', kind: 'reply', from: 'Cook', to: 'Waiter', text: 'plate' },
      { id: 'm3', kind: 'reply', from: 'Waiter', to: 'Cook', text: 'thanks' },
    ])
  })

  it('refuses a return with no message before it, in the words PlantUML says it in', () => {
    expect(() => readPlantUml('@startuml\nparticipant Waiter\nreturn served\n@enduml\n')).toThrow(expect.objectContaining({ line: 3, message: 'Nowhere to return to: this return has no message before it' }))
    expect(() => readPlantUml('@startuml\nreturn served\n@enduml\n')).toThrow(expect.objectContaining({ line: 2, message: 'Nowhere to return to: this return has no message before it' }))
  })
})
