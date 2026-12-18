import { describe, expect, it } from 'vitest'
import { readPlantUml } from '../plantumlRead'
import { plantumlFormat } from '../plantuml'
import { TIMED } from '../../uml/testing/xmiDiagrams'
import { named } from './plantumlReadSummary'

// A PlantUML timing diagram (plantuml.com/timing-diagram) read for the import, true to its input:
// its robust, concise and binary lifelines, the states they enter at each time, the messages sent
// then, the constraints between two times.

describe('a PlantUML timing diagram read', () => {
  const { diagram, left } = readPlantUml(`@startuml
title Ordering
robust "Web Browser" as WB
concise "Web User" as WU #pink
binary "Enabled" as EN
clock "Clock" as clk with period 50
@0
WU is Idle
WB is Idle
EN is low
@100
WU is Waiting
WB is "Busy processing"
WU -> WB : URL
@+200
WB is Waiting
WB --> WU : page
@WB
@100 <-> @300 : {200 ms}
@WU
500 is Done
@500 <-> @500 : {t = 500}
highlight 100 to 300 #Gold : busy
note top of WU : a person
@enduml
`)

  it('reads the lifelines, a concise one as a value lifeline, and a note', () => {
    expect(diagram).toMatchObject({ notation: 'umlTiming', title: 'Ordering', relationships: [] })
    expect(diagram.interaction!.lifelines).toEqual([{ object: 'WB' }, { object: 'WU', timeline: 'value' }, { object: 'EN' }])
    expect(diagram.elements.map(({ id, name }) => `${id} ${name}`)).toEqual(['WB Web Browser', 'WU Web User', 'EN Enabled', 'note1 a person'])
    expect(named(diagram, 'Web User').fill).toBe('pink')
    expect(named(diagram, 'a person')).toMatchObject({ shape: 'stickyNote', attachedTo: 'WU' })
  })

  it('reads the states at each time, a time after the last one, the messages and the constraints', () => {
    expect(diagram.interaction!.stateChanges).toEqual([
      { id: 's1', lifeline: 'WU', at: 0, state: 'Idle' },
      { id: 's2', lifeline: 'WB', at: 0, state: 'Idle' },
      { id: 's3', lifeline: 'EN', at: 0, state: 'low' },
      { id: 's4', lifeline: 'WU', at: 100, state: 'Waiting' },
      { id: 's5', lifeline: 'WB', at: 100, state: 'Busy processing' },
      { id: 's6', lifeline: 'WB', at: 300, state: 'Waiting' },
      { id: 's7', lifeline: 'WU', at: 500, state: 'Done' },
    ])
    expect(diagram.interaction!.fragments).toEqual([
      { id: 'm1', kind: 'sync', from: 'WU', to: 'WB', text: 'URL', at: 100 },
      { id: 'm2', kind: 'reply', from: 'WB', to: 'WU', text: 'page', at: 300 },
    ])
    expect(diagram.interaction!.timeConstraints).toEqual([
      { id: 'c1', lifeline: 'WB', from: 100, to: 300, text: '{200 ms}' },
      { id: 'c2', lifeline: 'WU', from: 500, text: '{t = 500}' },
    ])
  })

  it('lists what it leaves out', () => {
    expect(left).toEqual(['1 clock', '1 highlight'])
  })

  it('refuses a state of a lifeline it does not have, on its line', () => {
    expect(() => readPlantUml('@startuml\nrobust "A" as a\n@0\nb is Up\n@enduml')).toThrow(expect.objectContaining({ line: 4 }))
  })
})

describe('a timing diagram the PlantUML export wrote, read back', () => {
  it('gives back its lifelines, the states, the messages at their times and the constraints', () => {
    const { diagram, left } = readPlantUml(plantumlFormat.serialize(TIMED))
    expect(diagram.elements.map(({ id, name }) => `${id} ${name}`)).toEqual(['customer Customer', 'shop Shop'])
    // What the export does not write: the kind of a message but a reply, the ref.
    expect(diagram.interaction).toEqual({
      lifelines: [{ object: 'customer' }, { object: 'shop', timeline: 'value' }],
      fragments: [
        { id: 'm1', kind: 'reply', from: 'shop', to: 'customer', text: 'ok', at: 2 },
        { id: 'm2', kind: 'sync', from: 'customer', to: 'shop', text: 'order()', at: 3 },
      ],
      stateChanges: TIMED.interaction!.stateChanges,
      timeConstraints: TIMED.interaction!.timeConstraints,
    })
    expect(left).toEqual([])
  })
})
