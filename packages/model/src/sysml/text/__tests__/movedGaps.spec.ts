import { describe, expect, it } from 'vitest'
import { parseSysml } from '../index'
import { sysmlFormat } from '../../format'
import type { Diagram, DiagramElement } from '../../../diagram/model'
import type { Interaction } from '../../../uml/interaction'

// The names #95 writes anew where a box moved (exportNames.ts), in what the gaps after SysML 4/10,
// 5/10 and 7/10 keep: a line's item, type and chains, the frames of a requirement, and a message
// between event occurrences. Each still finds what it found, and reads back to the same parts.
// Each text starts with a comment, which the model does not say: an imported text, edited in place.
// A drawn model has no text whose names could be read again: its names are written as the model
// keeps them, a usage's type as much as a flow's item (as before).

const named = (diagram: Diagram, name: string): DiagramElement => {
  const found = diagram.elements.find((element) => element.name === name)
  if (found === undefined) throw new Error(`no ${name}`)
  return found
}
const moveInto = (diagram: Diagram, name: string, owner: string) => (named(diagram, name).inside = named(diagram, owner).id)
/** What every reference of an element resolves to, by its role: `payload Kinds::Fuel`. */
const found = (text: string, where: (element: { metaclass: string; text: string }) => boolean) => {
  const document = parseSysml(text)
  const element = document.all().find(where)!
  return element.references.map((reference) => `${reference.role} ${reference.text} -> ${document.resolve(reference)?.qualifiedName}`)
}

const LINES = `// Ours.
package Plant {
    item def Fuel;
    interface def FuelLine;
    port def FuelPort;
    package Kinds;
    part def Tank {
        port fuelOut : FuelPort;
    }
    part def Engine {
        port fuelIn : FuelPort;
    }
    part def Car {
        part tank : Tank;
        part engine : Engine;
        flow of Fuel from tank.fuelOut to engine.fuelIn;
        interface hose : FuelLine connect tank.fuelOut to engine.fuelIn;
    }
}
`

describe('the parts the gaps keep, where a box they name moved', () => {
  it("follows a flow's item and an interface's type into their new package; the chains stay", () => {
    const diagram = sysmlFormat.parse(LINES)
    moveInto(diagram, 'Fuel', 'Kinds')
    moveInto(diagram, 'FuelLine', 'Kinds')
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('        flow of Kinds::Fuel from tank.fuelOut to engine.fuelIn;\n')
    expect(text).toContain('        interface hose : Kinds::FuelLine connect tank.fuelOut to engine.fuelIn;\n')
    expect(found(text, (element) => element.metaclass === 'FlowUsage')).toContain('payload Kinds::Fuel -> Plant::Kinds::Fuel')
    const back = sysmlFormat.parse(text).relationships.map((line) => line.sysml)
    expect(back).toEqual([
      { metaclass: 'FlowUsage', sourceChain: 'tank.fuelOut', targetChain: 'engine.fuelIn', item: 'Kinds::Fuel' },
      { metaclass: 'InterfaceUsage', sourceChain: 'tank.fuelOut', targetChain: 'engine.fuelIn', type: 'Kinds::FuelLine' },
    ])
  })

  it('follows a frame of a requirement that moved away from the concern it frames', () => {
    const text = `// Ours.
package Safety {
    concern def Calm;
    concern calm : Calm;
    requirement quiet {
        frame calm;
    }
}
package Specs;
`
    const diagram = sysmlFormat.parse(text)
    moveInto(diagram, 'quiet', 'Specs')
    const written = sysmlFormat.serialize(diagram)
    expect(written).toContain('package Specs {\n    requirement quiet {\n        frame Safety::calm;\n    }\n}\n')
    expect(found(written, (element) => element.text.startsWith('frame'))).toEqual(['referenceSubsetting Safety::calm -> Safety::calm'])
    expect(named(sysmlFormat.parse(written), 'quiet').sysml?.frames).toEqual(['Safety::calm'])
  })

  it("keeps a message's event occurrences where its payload's definition moved", () => {
    const text = `// Ours.
package Night {
    item def Beep;
    package Signals;
    occurrence def Wake {
        part horn {
            event occurrence honk;
        }
        part sleeper {
            event occurrence wake;
        }
        message beep of Beep from horn.honk to sleeper.wake;
    }
}
`
    const diagram = sysmlFormat.parse(text)
    moveInto(diagram, 'Beep', 'Signals')
    const written = sysmlFormat.serialize(diagram)
    expect(written).toContain('        message beep of Signals::Beep from horn.honk to sleeper.wake;\n')
    const interaction: Interaction = Object.values(sysmlFormat.parse(written).referred!)[0]!.interaction
    expect(interaction.fragments).toEqual([expect.objectContaining({ text: 'beep of Signals::Beep', sysml: { fromEvent: 'honk', toEvent: 'wake' } })])
  })

  it('follows a requirement a require names into its new package', () => {
    const text = `// Ours.
package Specs {
    requirement safe {
        require braking;
    }
    requirement braking;
    package Brakes;
}
`
    const diagram = sysmlFormat.parse(text)
    moveInto(diagram, 'braking', 'Brakes')
    const written = sysmlFormat.serialize(diagram)
    expect(written).toContain('    requirement safe {\n        require Brakes::braking;\n    }\n')
    expect(found(written, (element) => /^require\s/.test(element.text))).toEqual(['referenceSubsetting Brakes::braking -> Specs::Brakes::braking'])
    const back = sysmlFormat.parse(written)
    expect(back.relationships.map((line) => [named(back, 'safe').id === line.from, named(back, 'braking').id === line.to, line.sysml?.metaclass])).toEqual([[true, true, 'Require']])
  })

  it("names a message's sequence by where its owner moved, so its kind stays", () => {
    const text = `// Ours.
package Night {
    package Plays;
    occurrence def Wake {
        part horn;
        part sleeper;
        message beep from horn to sleeper;
        then message grumble from sleeper to horn;
    }
}
package DiagramLayouts {
    doc /* Where each view draws its elements: qualified name, x, y, width and height. Not part of the model: delete this package to drop the layout. Its other metadata says what the diagram draws beyond SysML: the kind of a box, a line that is no relationship of SysML. */
    metadata def DiagramLayout {
        attribute viewName : ScalarValues::String;
        attribute boxes : Base::Anything[0..*] ordered nonunique;
    }
    metadata def DiagramMessage {
        attribute sequence : ScalarValues::String;
        attribute place : ScalarValues::Integer;
        attribute kind : ScalarValues::String;
    }
    metadata DiagramMessage {
        sequence = "Night::Wake";
        place = 2;
        kind = "reply";
    }
}
`
    const kinds = (diagram: Diagram) => Object.values(diagram.referred!)[0]!.interaction.fragments.map((message) => ('kind' in message ? message.kind : undefined))
    const diagram = sysmlFormat.parse(text)
    expect(kinds(diagram)).toEqual(['async', 'reply'])
    moveInto(diagram, 'Wake', 'Plays')
    const written = sysmlFormat.serialize(diagram)
    expect(written).toContain('        sequence = "Night::Plays::Wake";\n')
    expect(kinds(sysmlFormat.parse(written))).toEqual(['async', 'reply'])
  })
})
