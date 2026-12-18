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

describe('more of what PlantUML writes in a timing diagram', () => {
  const changes = (text: string) => {
    const read = readPlantUml(text)
    return { changes: read.diagram.interaction!.stateChanges!.map(({ at, state }) => `${at} ${state}`), left: read.left, diagram: read.diagram }
  }

  it('moves times before 0 on so that none is, and says by how much', () => {
    const read = changes('@startuml\nrobust "Oven" as O\n@-10\nO is Cold\n@0\nO is Hot\n@enduml\n')
    expect(read.changes).toEqual(['0 Cold', '10 Hot'])
    expect(read.left).toEqual(['the times, moved on by 10 so that none is before 0'])
  })

  it('reads a time as periods of a clock, from an anchor, as a date and as a time of day', () => {
    expect(changes('@startuml\nclock "Tick" as T with period 10\nbinary "Lamp" as L\n@T*2\nL is high\n@enduml\n').changes).toEqual(['20 high'])
    expect(changes('@startuml\nconcise "Door" as D\n@3 as :opening\nD is Open\n@:opening+5\nD is Closed\n@enduml\n').changes).toEqual(['3 Open', '8 Closed'])
    const clock = changes('@startuml\nconcise "Bakery" as B\n@1:15:00\nB is Open\n@1:15:30\nB is Busy\n@enduml\n')
    expect(clock.changes).toEqual(['4500 Open', '4530 Busy'])
    expect(clock.left).toEqual(['2 dates and times of day, read as seconds'])
    const dated = changes('@startuml\nuse date format "YY-MM-dd"\nconcise "Bakery" as B\n@2026/01/02\nB is Open\n@2026/01/03\nB is Shut\n@enduml\n')
    expect(dated.changes).toEqual([`${Date.UTC(2026, 0, 2) / 1000} Open`, `${Date.UTC(2026, 0, 3) / 1000} Shut`])
  })

  it('reads an unknown state, a state between states, and a lifeline drawn compact', () => {
    const read = changes('@startuml\ncompact robust "Oven" as O\nconcise "Door" as D\n@0\nD is {-}\nO is {Cold,Hot}\n@10\nD is Open\nO is Hot\n@enduml\n')
    expect(read.changes).toEqual(['0 -', '0 Cold or Hot', '10 Open', '10 Hot'])
    expect(read.left).toEqual(['1 compact lifeline, drawn in full', '1 unknown state, drawn as a state named "-"', '1 state between states, drawn as one named by both'])
  })

  it('reads an analog signal and a rectangle as value lifelines', () => {
    const read = changes('@startuml\nanalog "Heat" between 0 and 100 as H\nrectangle "Tray" as T\n@0\nH is 20\nT is Empty\n@10\nH is 80\n@enduml\n')
    expect(read.changes).toEqual(['0 20', '0 Empty', '10 80'])
    expect(read.diagram.interaction!.lifelines).toEqual([
      { object: 'H', timeline: 'value' },
      { object: 'T', timeline: 'value' },
    ])
    expect(read.left).toEqual(['1 analog signal, drawn as a value lifeline'])
  })
})
