import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { parseSysml, readSysmlDiagram, SysmlTextEditor } from '../index'
import { sysmlFormat } from '../../format'
import { tidySysmlElement } from '../../model'
import { sysmlCompartmentsOf } from '../../features'
import { sysmlLineKeyword } from '../../requirements'
import { validateDiagram } from '../../../diagram/model'
import type { Diagram, DiagramElement, Relationship } from '../../../diagram/model'
import type { SysmlElement } from '../../model'

// Requirements read into boxes and lines and written back (SysML 5/10): a requirement and a
// constraint are boxes with their id, text, subject and constraints; satisfy, verify, derivation
// and refinement are lines; an imported text unedited comes back byte for byte, an edited one
// changed where it was edited. Our own small examples.

const SOURCE = `package Requirements {
    private import RequirementDerivation::*;
    part def Vehicle;
    part vehicle : Vehicle {
        part engine;
        verification {
            objective {
                verify massLimit;
            }
        }
    }
    requirement def <'R0'> MassLimit {
        doc /* The mass shall be at most the limit. */
        subject v : Vehicle;
        attribute limit : Real;
        require constraint { v.mass <= limit }
        assume constraint fuelled : Fuelled;
        require fullMass;
    }
    requirement <'R1'> massLimit : MassLimit {
        doc /* The vehicle shall weigh at most 2000 kg. */
        requirement <'R1.1'> fuelLimit;
    }
    requirement <'R2'> power;
    requirement fullMass {
        verify power;
    }
    constraint def Fuelled {
        doc /* Fuel in the tank. */
        fuel > 0
    }
    constraint lowMass : Fuelled;
    satisfy massLimit by vehicle;
    satisfy power by vehicle.engine;
    satisfy requirement extra : MassLimit by vehicle;
    #derivation connection {
        end #original ::> massLimit;
        end #derive ::> power;
        end #derive ::> fullMass;
    }
    #refinement dependency from power to massLimit;
    dependency from fullMass to power;
}
`

const byName = (diagram: Diagram, name: string): DiagramElement => {
  const found = diagram.elements.find((element) => element.name === name)
  if (found === undefined) throw new Error(`no ${name}`)
  return found
}
const sysmlOf = (diagram: Diagram, name: string) => {
  const { origin: _origin, unmapped: _unmapped, ...rest } = byName(diagram, name).sysml!
  return rest
}
/** The lines as `from to metaclass`. */
const lines = (diagram: Diagram) => {
  const name = (id: string) => diagram.elements.find((element) => element.id === id)?.name
  return diagram.relationships.map((line) => `${name(line.from)} ${name(line.to)} ${line.sysml?.metaclass ?? 'plain'}`)
}
/** The lines of a text that differ from another's, as `-old` and `+new`, in order. */
function changed(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return [...a.slice(start, a.length - end).map((line) => `-${line}`), ...b.slice(start, b.length - end).map((line) => `+${line}`)]
}
const imported = (text = SOURCE): Diagram => sysmlFormat.parse(text)
const edit = (diagram: Diagram, name: string, sysml: Partial<SysmlElement>): void => {
  const element = byName(diagram, name)
  element.sysml = { ...element.sysml!, ...sysml }
}
const idOf = (diagram: Diagram, name: string) => byName(diagram, name).id

describe('requirements read into boxes', () => {
  it('makes a box of each requirement and constraint, with its id, text, subject, attributes and constraints', () => {
    const { diagram } = readSysmlDiagram(SOURCE)
    expect(() => validateDiagram(diagram)).not.toThrow()
    expect(diagram.elements.map((element) => [element.name, element.sysml?.metaclass, element.inside && diagram.elements.find((o) => o.id === element.inside)?.name])).toEqual([
      ['Requirements', 'Package', undefined],
      ['Vehicle', 'PartDefinition', 'Requirements'],
      ['vehicle', 'PartUsage', 'Requirements'],
      ['engine', 'PartUsage', 'vehicle'],
      ['MassLimit', 'RequirementDefinition', 'Requirements'],
      ['massLimit', 'RequirementUsage', 'Requirements'],
      ['fuelLimit', 'RequirementUsage', 'massLimit'],
      ['power', 'RequirementUsage', 'Requirements'],
      ['fullMass', 'RequirementUsage', 'Requirements'],
      ['Fuelled', 'ConstraintDefinition', 'Requirements'],
      ['lowMass', 'ConstraintUsage', 'Requirements'],
    ])
    expect(sysmlOf(diagram, 'MassLimit')).toEqual({
      metaclass: 'RequirementDefinition',
      shortName: 'R0',
      doc: 'The mass shall be at most the limit.',
      subject: { name: 'v', type: 'Vehicle' },
      attributes: [{ name: 'limit', type: 'Real' }],
      require: [{ expression: 'v.mass <= limit' }],
      assume: [{ name: 'fuelled', type: 'Fuelled' }],
    })
    // A require that names a requirement is no constraint of the box: a line to it (SysML 7/10), not text.
    expect(byName(diagram, 'MassLimit').sysml!.unmapped).toBeUndefined()
    expect(sysmlOf(diagram, 'massLimit')).toEqual({ metaclass: 'RequirementUsage', shortName: 'R1', type: 'MassLimit', doc: 'The vehicle shall weigh at most 2000 kg.' })
    expect(sysmlOf(diagram, 'Fuelled')).toEqual({ metaclass: 'ConstraintDefinition', doc: 'Fuel in the tank.', expression: 'fuel > 0' })
    expect(sysmlOf(diagram, 'lowMass')).toEqual({ metaclass: 'ConstraintUsage', type: 'Fuelled' })
  })

  it('makes lines of satisfy, verify, derivation and refinement, and keeps what it cannot draw as text', () => {
    const { diagram } = readSysmlDiagram(SOURCE)
    expect(lines(diagram)).toEqual([
      'vehicle massLimit Verify',
      'MassLimit fullMass Require',
      'fullMass power Verify',
      'vehicle massLimit Satisfy',
      'engine power Satisfy',
      'power massLimit Derivation',
      'fullMass massLimit Derivation',
      'power massLimit Refinement',
      'fullMass power Dependency',
    ])
    // A satisfy that declares a requirement of its own is no line, nor an import.
    expect(diagram.sysmlSource!.unmapped).toBeUndefined()
    expect(byName(diagram, 'Requirements').sysml!.unmapped).toEqual(['private import RequirementDerivation::*;', 'satisfy requirement extra : MassLimit by vehicle;'])
    expect(byName(diagram, 'vehicle').sysml!.unmapped).toBeUndefined()
  })
})

describe('requirements written back', () => {
  it('writes an imported text back unedited, byte for byte', () => {
    expect(sysmlFormat.serialize(imported())).toBe(SOURCE)
  })

  it('writes a satisfy drawn in the box that holds both ends, and takes one out where its line is gone', () => {
    const diagram = imported()
    diagram.relationships.push({ from: idOf(diagram, 'vehicle'), to: idOf(diagram, 'fullMass'), sysml: { metaclass: 'Satisfy' } })
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('    dependency from fullMass to power;\n    satisfy fullMass by vehicle;\n}\n')
    expect(changed(SOURCE, text)).toEqual(['+    satisfy fullMass by vehicle;'])

    const gone = imported()
    gone.relationships = gone.relationships.filter((line) => !(line.sysml?.metaclass === 'Satisfy' && line.to === idOf(gone, 'power')))
    expect(changed(SOURCE, sysmlFormat.serialize(gone))).toEqual(['-    satisfy power by vehicle.engine;'])
  })

  it('writes a verify in the box that verifies, a derivation and a refinement as SysML v2 writes them', () => {
    const diagram = imported()
    const [engine, power, fullMass, massLimit] = ['engine', 'power', 'fullMass', 'massLimit'].map((name) => idOf(diagram, name))
    diagram.relationships.push(
      { from: engine!, to: power!, sysml: { metaclass: 'Verify' } },
      { from: fullMass!, to: power!, sysml: { metaclass: 'Derivation' } },
      { from: fullMass!, to: massLimit!, sysml: { metaclass: 'Refinement' } },
    )
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('        part engine {\n            verification {\n                objective {\n                    verify power;\n                }\n            }\n        }\n')
    expect(text).toContain('    #RequirementDerivation::derivation connection {\n        end #RequirementDerivation::original ::> power;\n        end #RequirementDerivation::derive ::> fullMass;\n    }\n')
    expect(text).toContain('    #ModelingMetadata::refinement dependency from fullMass to massLimit;\n')
    // Read again, the lines are there.
    expect(lines(imported(text))).toEqual(expect.arrayContaining(['engine power Verify', 'fullMass power Derivation', 'fullMass massLimit Refinement']))
  })

  it('takes a derivation out when one of its lines is gone, and keeps the others as a statement of their own', () => {
    const diagram = imported()
    diagram.relationships = diagram.relationships.filter((line) => !(line.sysml?.metaclass === 'Derivation' && line.from === idOf(diagram, 'fullMass')))
    const text = sysmlFormat.serialize(diagram)
    expect(text).not.toContain('end #derive ::> fullMass;')
    expect(lines(imported(text)).filter((line) => line.endsWith('Derivation'))).toEqual(['power massLimit Derivation'])
  })

  it('edits a subject, the constraints and an expression in place', () => {
    const diagram = imported()
    edit(diagram, 'MassLimit', { subject: { name: 'car', type: 'Vehicle' }, require: [{ expression: 'car.mass <= limit' }], assume: [] })
    edit(diagram, 'Fuelled', { expression: 'fuel >= 1' })
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(
      SOURCE.replace('subject v : Vehicle;', 'subject car : Vehicle;')
        .replace('require constraint { v.mass <= limit }\n        assume constraint fuelled : Fuelled;\n', 'require constraint { car.mass <= limit }\n')
        .replace('        fuel > 0\n', '        fuel >= 1\n'),
    )
    expect(text).toContain('        subject car : Vehicle;\n        attribute limit : Real;\n        require constraint { car.mass <= limit }\n        require fullMass;\n')
    expect(text).toContain('    constraint def Fuelled {\n        doc /* Fuel in the tank. */\n        fuel >= 1\n    }\n')
    expect(text).not.toContain('assume constraint fuelled')
    const read = imported(text)
    expect(sysmlOf(read, 'MassLimit')).toMatchObject({ subject: { name: 'car', type: 'Vehicle' }, require: [{ expression: 'car.mass <= limit' }] })
    expect(sysmlOf(read, 'Fuelled')).toMatchObject({ expression: 'fuel >= 1' })
  })
})

describe('a require that names a requirement', () => {
  it('is a line from the requirement that requires it, with «require» and its multiplicity; one with metadata is a row', () => {
    const text = `requirement def R {
    require r1;
    require r2 [0..*];
    require #goal r3;
}
requirement r1;
requirement r2;
requirement r3;
metadata def goal;
`
    const diagram = imported(text)
    expect(lines(diagram)).toEqual(['R r1 Require', 'R r2 Require'])
    expect(diagram.relationships[1]!.sysml).toEqual({ metaclass: 'Require', multiplicity: '0..*' })
    // `require #goal r3;` declares a constraint r3 with the metadata #goal (SysML 2.0's grammar): a row of R, as written.
    expect(sysmlOf(diagram, 'R')).toEqual({ metaclass: 'RequirementDefinition', require: [{ name: 'r3', written: 'require #goal r3;' }] })
    expect(byName(diagram, 'R').sysml!.unmapped).toBeUndefined()
    expect(sysmlCompartmentsOf(byName(diagram, 'R').sysml!)).toEqual([{ name: 'require constraints', rows: ['#goal r3'] }])
    expect(sysmlLineKeyword({ metaclass: 'Require' })).toBe('«require»')
    expect(sysmlLineKeyword({ metaclass: 'Require', multiplicity: '0..*' })).toBe('«require» [0..*]')
    expect(sysmlFormat.serialize(diagram)).toBe(text)
  })

  it('is taken out where its line is gone, and written in the requirement that requires where one is drawn', () => {
    const diagram = imported()
    diagram.relationships = diagram.relationships.filter((line) => line.sysml?.metaclass !== 'Require')
    diagram.relationships.push({ from: idOf(diagram, 'massLimit'), to: idOf(diagram, 'power'), sysml: { metaclass: 'Require' } })
    const text = sysmlFormat.serialize(diagram)
    expect(text).not.toContain('require fullMass;')
    expect(text).toContain("        requirement <'R1.1'> fuelLimit;\n        require power;\n    }\n")
    expect(lines(imported(text))).toContain('massLimit power Require')
  })

  it('is written fresh in the requirement that requires, and read back', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'a', kind: 'box', name: 'safe', sysml: { metaclass: 'RequirementUsage' } },
        { id: 'b', kind: 'box', name: 'braking', sysml: { metaclass: 'RequirementUsage' } },
      ],
      relationships: [{ from: 'a', to: 'b', sysml: { metaclass: 'Require' } }],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text).toBe('requirement safe {\n    require braking;\n}\n\nrequirement braking;\n')
    expect(lines(sysmlFormat.parse(text))).toEqual(['safe braking Require'])
  })
})

/** Requires and assumes that say more than a name (#103): a multiplicity, metadata, a redefinition; assumes that name what they assume. */
const ASSUMES = `package P {
    requirement def R {
        doc /* Safe. */
        assume r4;
        assume c1 [0..*];
        require c2 [0..*];
        assume #goal constraint payload;
        require constraint c5 :>> c;
        assume constraint { x > 0 }
    }
    requirement r4;
    constraint c1;
    constraint c2;
    constraint c;
    metadata def goal;
}
`

describe('an assume that names a requirement, and requires and assumes that say more', () => {
  it('are lines «assume» and «require» with their multiplicity, or rows written as they are', () => {
    const diagram = imported(ASSUMES)
    expect(lines(diagram)).toEqual(['R r4 Assume', 'R c1 Assume', 'R c2 Require'])
    expect(diagram.relationships.map((line) => line.sysml)).toEqual([{ metaclass: 'Assume' }, { metaclass: 'Assume', multiplicity: '0..*' }, { metaclass: 'Require', multiplicity: '0..*' }])
    expect(sysmlLineKeyword({ metaclass: 'Assume' })).toBe('«assume»')
    expect(sysmlOf(diagram, 'R')).toEqual({
      metaclass: 'RequirementDefinition',
      doc: 'Safe.',
      require: [{ name: 'c5', written: 'require constraint c5 :>> c;' }],
      assume: [{ name: 'payload', written: 'assume #goal constraint payload;' }, { expression: 'x > 0' }],
    })
    expect(byName(diagram, 'R').sysml!.unmapped).toBeUndefined()
    expect(sysmlCompartmentsOf(byName(diagram, 'R').sysml!)).toEqual([
      { name: 'doc', rows: ['Safe.'] },
      { name: 'require constraints', rows: ['c5 :>> c'] },
      { name: 'assume constraints', rows: ['#goal constraint payload', '{ x > 0 }'] },
    ])
    expect(sysmlFormat.serialize(diagram)).toBe(ASSUMES)
  })

  it('are written anew where they changed: a multiplicity, a line gone and one drawn, a row added beside those written', () => {
    const diagram = imported(ASSUMES)
    const [toR4, , toC2] = diagram.relationships
    toC2!.sysml = { metaclass: 'Require', multiplicity: '1' }
    diagram.relationships = diagram.relationships.filter((line) => line !== toR4)
    diagram.relationships.push({ from: idOf(diagram, 'R'), to: idOf(diagram, 'c'), sysml: { metaclass: 'Assume' } })
    const sysml = byName(diagram, 'R').sysml!
    edit(diagram, 'R', { assume: [...sysml.assume!, { expression: 'y > 0' }] })
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(
      // The assumes written anew after the last of them, the one written as it was among them; the lines new at the end.
      ASSUMES.replace('        assume r4;\n', '')
        .replace('        require c2 [0..*];\n', '')
        .replace('        assume #goal constraint payload;\n', '')
        .replace('        assume constraint { x > 0 }\n', '        assume #goal constraint payload;\n        assume constraint { x > 0 }\n        assume constraint { y > 0 }\n        require c2 [1];\n        assume c;\n'),
    )
    const read = imported(text)
    expect(lines(read)).toEqual(['R c1 Assume', 'R c2 Require', 'R c Assume'])
    expect(read.relationships[1]!.sysml).toEqual({ metaclass: 'Require', multiplicity: '1' })
    expect(sysmlOf(read, 'R').assume).toEqual([{ name: 'payload', written: 'assume #goal constraint payload;' }, { expression: 'x > 0' }, { expression: 'y > 0' }])
  })

  it('are written fresh in the requirement, and read back', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'a', kind: 'box', name: 'safe', sysml: { metaclass: 'RequirementUsage', require: [{ name: 'g', written: 'require #goal g;' }] } },
        { id: 'b', kind: 'box', name: 'braking', sysml: { metaclass: 'RequirementUsage' } },
        { id: 'c', kind: 'box', name: 'dry', sysml: { metaclass: 'ConstraintUsage' } },
      ],
      relationships: [
        { from: 'a', to: 'b', sysml: { metaclass: 'Require', multiplicity: '0..*' } },
        { from: 'a', to: 'c', sysml: { metaclass: 'Assume' } },
      ],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text).toBe('requirement safe {\n    require #goal g;\n    require braking [0..*];\n    assume dry;\n}\n\nrequirement braking;\n\nconstraint dry;\n')
    const read = sysmlFormat.parse(text)
    expect(lines(read)).toEqual(['safe braking Require', 'safe dry Assume'])
    expect(read.relationships.map((line) => line.sysml)).toEqual(drawn.relationships.map((line) => line.sysml))
    expect(read.elements[0]!.sysml!.require).toEqual([{ name: 'g', written: 'require #goal g;' }])
  })
})

describe('the expression at the end of a body, edited', () => {
  const edited = (text: string, expression: string | undefined) => {
    const document = parseSysml(text)
    const editor = new SysmlTextEditor(document)
    editor.setResult(document.elements[0]!.members.at(-1) ?? document.elements[0]!, expression)
    return editor.print()
  }
  const inPackage = (body: string) => `package P {\n${body}\n}\n`

  it('is replaced, given a body where it had none, and taken out', () => {
    expect(edited(inPackage('    constraint def C { x > 0 }'), 'y < 1')).toBe(inPackage('    constraint def C { y < 1 }'))
    expect(edited(inPackage('    constraint def C;'), 'y < 1')).toBe(inPackage('    constraint def C {\n        y < 1\n    }'))
    expect(edited(inPackage('    constraint def C {\n        doc /* D. */\n    }'), 'y < 1')).toBe(inPackage('    constraint def C {\n        doc /* D. */\n        y < 1\n    }'))
    expect(parseSysml(edited(inPackage('    constraint def C { x > 0 }'), undefined)).elements[0]!.members[0]!.text).toBe('constraint def C { }')
  })

  it('writes an expression of several lines with the indentation of the line it starts on', () => {
    // Its lines after the first are kept as deep below that line as they were: written there, they are that much deeper.
    expect(edited(inPackage('    constraint def C;'), 'a and\n    b')).toBe(inPackage('    constraint def C {\n        a and\n            b\n    }'))
    expect(edited(inPackage('    constraint def C { x > 0 }'), 'a and\n    b')).toBe(inPackage('    constraint def C { a and\n        b }'))
    expect(edited(inPackage('    constraint def C {\n        doc /* D. */\n    }'), 'a and\n    b')).toBe(inPackage('    constraint def C {\n        doc /* D. */\n        a and\n            b\n    }'))
  })
})

/** A requirement with stakeholders, concerns it frames and one of its own: rows of its compartments, also what says more (SysML 7/10). */
const CONCERNS = `package Safety {
    requirement def <'S1'> SafeVehicle {
        doc /* Safe to drive. */
        subject v : Vehicle;
        stakeholder se : 'Systems Engineer';
        stakeholder driver : Driver;
        frame 'system breakdown';
        frame Concerns::modularity[0..*];
        concern noise : Noise;
        stakeholder :>> owner;
        frame concern c1 {
            doc /* Its own. */
        }
        require constraint { v.safe }
    }
}
`

describe('the stakeholders and concerns of a requirement', () => {
  it('are read into rows of its compartments; one that says more keeps its member as written', () => {
    const diagram = imported(CONCERNS)
    expect(sysmlOf(diagram, 'SafeVehicle')).toMatchObject({
      stakeholders: [{ name: 'se', type: "'Systems Engineer'" }, { name: 'driver', type: 'Driver' }, { name: 'owner', written: 'stakeholder :>> owner;' }],
      frames: ["'system breakdown'", 'Concerns::modularity[0..*]', { name: 'c1', written: 'frame concern c1 {\n    doc /* Its own. */\n}' }],
      concerns: [{ name: 'noise', type: 'Noise' }],
    })
    expect(byName(diagram, 'SafeVehicle').sysml!.unmapped).toBeUndefined()
    // The card says what follows the keyword, a body as { … }.
    expect(sysmlCompartmentsOf(byName(diagram, 'SafeVehicle').sysml!).filter((one) => ['stakeholders', 'frames'].includes(one.name))).toEqual([
      { name: 'stakeholders', rows: ["se : 'Systems Engineer'", 'driver : Driver', ':>> owner'] },
      { name: 'frames', rows: ["'system breakdown'", 'Concerns::modularity[0..*]', 'concern c1 { … }'] },
    ])
    expect(sysmlFormat.serialize(diagram)).toBe(CONCERNS)
  })

  it('writes a row that says more as it was written, where its part is written anew', () => {
    const diagram = imported(CONCERNS)
    const sysml = byName(diagram, 'SafeVehicle').sysml!
    edit(diagram, 'SafeVehicle', { frames: [...sysml.frames!.slice(1)] })
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(CONCERNS.replace("        frame 'system breakdown';\n        frame Concerns::modularity[0..*];\n        concern noise : Noise;\n        stakeholder :>> owner;\n        frame concern c1 {\n            doc /* Its own. */\n        }\n", "        concern noise : Noise;\n        stakeholder :>> owner;\n        frame Concerns::modularity[0..*];\n        frame concern c1 {\n            doc /* Its own. */\n        }\n"))
    expect(sysmlOf(imported(text), 'SafeVehicle').frames).toEqual(sysml.frames!.slice(1))
  })

  it('are written back where they stood when edited, and read back the same', () => {
    const diagram = imported(CONCERNS)
    edit(diagram, 'SafeVehicle', { stakeholders: [{ name: 'se', type: "'Systems Engineer'" }, { name: 'owner', type: 'Owner' }], frames: undefined, concerns: [{ name: 'noise', type: 'Noise', multiplicity: '1' }] })
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(
      CONCERNS.replace("        stakeholder driver : Driver;\n        frame 'system breakdown';\n        frame Concerns::modularity[0..*];\n        concern noise : Noise;\n        stakeholder :>> owner;\n        frame concern c1 {\n            doc /* Its own. */\n        }\n", '        stakeholder owner : Owner;\n        concern noise : Noise[1];\n'),
    )
    expect(sysmlOf(imported(text), 'SafeVehicle')).toMatchObject({ stakeholders: [{ name: 'se' }, { name: 'owner', type: 'Owner' }], concerns: [{ name: 'noise', multiplicity: '1' }] })
    expect(sysmlOf(imported(text), 'SafeVehicle').frames).toBeUndefined()
  })

  it('are written fresh after the subject, and read back the same', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [{
        id: 'r', kind: 'box', name: 'quiet',
        sysml: { metaclass: 'RequirementUsage', subject: { name: 'v', type: 'Vehicle' }, stakeholders: [{ name: 'neighbour', type: 'Person' }], require: [{ expression: 'v.noise < 70' }], concerns: [{ name: 'sleep', type: 'Sleep' }], frames: ['noise', 'Comfort::calm'] },
      }],
      relationships: [],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text).toBe(`requirement quiet {
    subject v : Vehicle;
    stakeholder neighbour : Person;
    require constraint { v.noise < 70 }
    concern sleep : Sleep;
    frame noise;
    frame Comfort::calm;
}
`)
    expect(sysmlFormat.parse(text).elements.map((element) => element.sysml)).toEqual(drawn.elements.map((element) => element.sysml))
  })
})

/** Concern defs, concerns and viewpoints with their stakeholders, concerns and frames; a concern written in a requirement stays a row of it. */
const VIEWPOINTS = `package Views {
    concern def <'C1'> Modularity {
        doc /* Parts can be swapped. */
        subject s : System;
        stakeholder se : 'Systems Engineer';
        stakeholder :>> owner;
    }
    concern modularity : Modularity {
        stakeholder driver : Driver;
    }
    viewpoint def StructureViewpoint {
        stakeholder se : 'Systems Engineer';
        frame modularity;
        frame concern cost {
            doc /* Cheap. */
        }
    }
    viewpoint structure : StructureViewpoint {
        frame modularity[0..1];
        require constraint { true }
    }
    requirement def R {
        concern noise : Noise;
    }
}
`

describe('the stakeholders, concerns and frames of a concern def, a concern and a viewpoint', () => {
  it('are rows of their boxes, as a requirement\'s are; a concern in a requirement stays a row of it', () => {
    const diagram = imported(VIEWPOINTS)
    expect(diagram.elements.map((element) => `${element.name} ${element.sysml?.metaclass}`)).toEqual([
      'Views Package', 'Modularity ConcernDefinition', 'modularity ConcernUsage', 'StructureViewpoint ViewpointDefinition', 'structure ViewpointUsage', 'R RequirementDefinition',
    ])
    expect(sysmlOf(diagram, 'Modularity')).toEqual({
      metaclass: 'ConcernDefinition',
      shortName: 'C1',
      doc: 'Parts can be swapped.',
      subject: { name: 's', type: 'System' },
      stakeholders: [{ name: 'se', type: "'Systems Engineer'" }, { name: 'owner', written: 'stakeholder :>> owner;' }],
    })
    expect(sysmlOf(diagram, 'modularity')).toEqual({ metaclass: 'ConcernUsage', type: 'Modularity', stakeholders: [{ name: 'driver', type: 'Driver' }] })
    expect(sysmlOf(diagram, 'StructureViewpoint')).toEqual({
      metaclass: 'ViewpointDefinition',
      stakeholders: [{ name: 'se', type: "'Systems Engineer'" }],
      frames: ['modularity', { name: 'cost', written: 'frame concern cost {\n    doc /* Cheap. */\n}' }],
    })
    expect(sysmlOf(diagram, 'structure')).toEqual({ metaclass: 'ViewpointUsage', type: 'StructureViewpoint', frames: ['modularity[0..1]'], require: [{ expression: 'true' }] })
    expect(sysmlOf(diagram, 'R')).toEqual({ metaclass: 'RequirementDefinition', concerns: [{ name: 'noise', type: 'Noise' }] })
    for (const element of diagram.elements) expect(element.sysml!.unmapped).toBeUndefined()
    expect(sysmlCompartmentsOf(byName(diagram, 'StructureViewpoint').sysml!)).toEqual([
      { name: 'stakeholders', rows: ["se : 'Systems Engineer'"] },
      { name: 'frames', rows: ['modularity', 'concern cost { … }'] },
    ])
    expect(sysmlFormat.serialize(diagram)).toBe(VIEWPOINTS)
  })

  it('are written back where they stood when edited, and read back the same', () => {
    const diagram = imported(VIEWPOINTS)
    edit(diagram, 'Modularity', { stakeholders: [{ name: 'se', type: "'Systems Engineer'" }, { name: 'buyer', type: 'Buyer' }] })
    edit(diagram, 'StructureViewpoint', { frames: ['modularity', 'cost'] })
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(
      VIEWPOINTS.replace('        stakeholder :>> owner;\n', '        stakeholder buyer : Buyer;\n').replace('        frame concern cost {\n            doc /* Cheap. */\n        }\n', '        frame cost;\n'),
    )
    expect(sysmlOf(imported(text), 'Modularity').stakeholders).toEqual([{ name: 'se', type: "'Systems Engineer'" }, { name: 'buyer', type: 'Buyer' }])
    expect(sysmlOf(imported(text), 'StructureViewpoint').frames).toEqual(['modularity', 'cost'])
  })

  it('are written fresh, and read back the same', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'c', kind: 'box', name: 'Noise', sysml: { metaclass: 'ConcernDefinition', stakeholders: [{ name: 'neighbour', type: 'Person' }] } },
        { id: 'v', kind: 'box', name: 'quiet', sysml: { metaclass: 'ViewpointUsage', shortName: 'V1', stakeholders: [{ name: 'driver', type: 'Driver' }], concerns: [{ name: 'sleep', type: 'Sleep' }], frames: ['noise'] } },
        { id: 'n', kind: 'box', name: 'noise', sysml: { metaclass: 'ConcernUsage', type: 'Noise' } },
      ],
      relationships: [],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text).toBe(`concern def Noise {
    stakeholder neighbour : Person;
}

viewpoint <V1> quiet {
    stakeholder driver : Driver;
    concern sleep : Sleep;
    frame noise;
}

concern noise : Noise;
`)
    expect(sysmlFormat.parse(text).elements.map((element) => element.sysml)).toEqual(drawn.elements.map((element) => element.sysml))
  })
})

/** Expressions of several lines, two levels down: each line after the first 4 spaces deeper than the line it starts on. */
const NESTED = `package P {
    package Q {
        constraint def C {
            a and
                b
        }
        requirement R {
            require constraint { x and
                y }
        }
    }
}
`

describe('an expression of several lines', () => {
  it('is read with its lines after the first as deep as they are below the line it starts on', () => {
    const diagram = imported(NESTED)
    expect(sysmlOf(diagram, 'C')).toMatchObject({ expression: 'a and\n    b' })
    expect(sysmlOf(diagram, 'R')).toMatchObject({ require: [{ expression: 'x and\n    y' }] })
    expect(sysmlFormat.serialize(diagram)).toBe(NESTED)
  })

  it('is written fresh at its place, and reads back the same', () => {
    const diagram = imported(NESTED)
    delete diagram.sysmlSource
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(NESTED)
    // One level up: its lines go with it.
    const up = structuredClone(diagram)
    const q = up.elements.find((element) => element.name === 'Q')!
    for (const element of up.elements) if (element.inside === q.id) element.inside = q.inside
    up.elements = up.elements.filter((element) => element !== q)
    const moved = sysmlFormat.serialize(up)
    expect(moved).toContain('    constraint def C {\n        a and\n            b\n    }\n')
    expect(moved).toContain('        require constraint { x and\n            y }\n')
    expect(sysmlOf(sysmlFormat.parse(moved), 'C')).toMatchObject({ expression: 'a and\n    b' })
    expect(sysmlFormat.serialize(sysmlFormat.parse(moved))).toBe(moved)
  })

  it('is written anew where it changed in an imported text, indented there, and reads back the same', () => {
    const diagram = imported(NESTED)
    edit(diagram, 'C', { expression: 'a or\n    c' })
    edit(diagram, 'R', { require: [{ expression: 'x or\n    z' }] })
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(NESTED.replace('a and\n                b', 'a or\n                c').replace('x and\n                y', 'x or\n                z'))
    const read = imported(text)
    expect(sysmlOf(read, 'C')).toMatchObject({ expression: 'a or\n    c' })
    expect(sysmlOf(read, 'R')).toMatchObject({ require: [{ expression: 'x or\n    z' }] })
  })

  it('reads back the same from any requirement drawn nested, its expressions of several lines', () => {
    const expression = fc.constantFrom('x > 0', 'a and\n    b', 'a\n    and b\n        and c')
    const row = fc.record({ name: fc.constantFrom('c', 'full'), expression }, { requiredKeys: [] })
    const requirement = fc
      .record({
        metaclass: fc.constantFrom('RequirementDefinition' as const, 'RequirementUsage' as const, 'ConstraintDefinition' as const, 'ConstraintUsage' as const),
        require: fc.array(row, { maxLength: 2 }),
        expression,
      }, { requiredKeys: ['metaclass'] })
      .map((parts) => tidySysmlElement(parts) as SysmlElement)
    fc.assert(fc.property(fc.array(requirement, { minLength: 1, maxLength: 3 }), fc.integer({ min: 0, max: 2 }), (sysmls, depth) => {
      const packages: DiagramElement[] = Array.from({ length: depth }, (_, at) => ({ id: `p${at}`, kind: 'box', name: `P${at}`, ...(at > 0 && { inside: `p${at - 1}` }), sysml: { metaclass: 'Package' } }))
      const inside = depth === 0 ? {} : { inside: `p${depth - 1}` }
      const diagram: Diagram = { level: 'context', notation: 'sysmlGeneral', elements: [...packages, ...sysmls.map((sysml, at) => ({ id: `e${at + 1}`, kind: 'box' as const, name: `r${at}`, ...inside, sysml }))], relationships: [] as Relationship[] }
      const text = sysmlFormat.serialize(diagram)
      const read = sysmlFormat.parse(text)
      expect(read.elements.slice(depth).map((element) => element.sysml)).toEqual(sysmls)
      expect(sysmlFormat.serialize(read)).toBe(text)
    }))
  })
})

/** A model of requirements drawn in the app. */
const DRAWN: Diagram = {
  level: 'context',
  notation: 'sysmlGeneral',
  elements: [
    { id: 'e1', kind: 'box', name: 'Specs', shape: 'folder', sysml: { metaclass: 'Package' } },
    { id: 'e2', kind: 'box', name: 'vehicle', inside: 'e1', sysml: { metaclass: 'PartUsage' } },
    { id: 'e3', kind: 'box', name: 'massLimit', inside: 'e1', sysml: { metaclass: 'RequirementUsage', shortName: 'R1', doc: 'Light.', subject: { name: 'v', type: 'Vehicle' }, require: [{ expression: 'v.mass <= 2000' }], assume: [{ name: 'full', type: 'Full' }] } },
    { id: 'e4', kind: 'box', name: 'fuelLimit', inside: 'e3', sysml: { metaclass: 'RequirementUsage', shortName: 'R1.1' } },
    { id: 'e5', kind: 'box', name: 'Full', inside: 'e1', sysml: { metaclass: 'ConstraintDefinition', expression: 'fuel > 0' } },
    { id: 'e6', kind: 'box', name: 'test', sysml: { metaclass: 'PartUsage' } },
  ],
  relationships: [
    { from: 'e2', to: 'e3', sysml: { metaclass: 'Satisfy' } },
    { from: 'e6', to: 'e3', sysml: { metaclass: 'Verify' } },
    { from: 'e4', to: 'e3', sysml: { metaclass: 'Derivation' } },
    { from: 'e4', to: 'e3', sysml: { metaclass: 'Refinement' } },
  ],
}

const DRAWN_TEXT = `package Specs {
    part vehicle;
    requirement <R1> massLimit {
        doc /* Light. */
        subject v : Vehicle;
        require constraint { v.mass <= 2000 }
        assume constraint full : Full;
        requirement <'R1.1'> fuelLimit;
    }
    constraint def Full {
        fuel > 0
    }
    satisfy massLimit by vehicle;
    #RequirementDerivation::derivation connection {
        end #RequirementDerivation::original ::> massLimit;
        end #RequirementDerivation::derive ::> massLimit.fuelLimit;
    }
    #ModelingMetadata::refinement dependency from massLimit::fuelLimit to massLimit;
}

part test {
    verification {
        objective {
            verify Specs::massLimit;
        }
    }
}
`

describe('requirements drawn and written fresh', () => {
  it('writes requirements, constraints and their lines, with library names that need no import', () => {
    expect(sysmlFormat.serialize(DRAWN)).toBe(DRAWN_TEXT)
  })

  it('reads the text back to the same model', () => {
    const read = sysmlFormat.parse(DRAWN_TEXT)
    expect(read.sysmlSource).toBeUndefined()
    expect(read.elements.map((element) => element.sysml)).toEqual(DRAWN.elements.map((element) => element.sysml))
    expect(lines(read).sort()).toEqual(lines(DRAWN).sort())
  })

  it('reads back any requirement drawn with its parts, the same', () => {
    const row = fc.record({ name: fc.constantFrom('c', 'full'), type: fc.constantFrom('C', 'ISQ::Mass'), expression: fc.constantFrom('x > 0', 'a.b == c', 'mass <= 2 [kg]') }, { requiredKeys: [] })
    const requirement = fc
      .record({
        metaclass: fc.constantFrom('RequirementDefinition' as const, 'RequirementUsage' as const, 'ConstraintDefinition' as const, 'ConstraintUsage' as const),
        shortName: fc.constantFrom('R1', 'R 2'),
        doc: fc.constantFrom('Light.', 'Two\nlines.'),
        subject: fc.record({ name: fc.constantFrom('v', 'car'), type: fc.constantFrom('Vehicle', 'Car') }, { requiredKeys: ['name'] }),
        require: fc.array(row, { maxLength: 2 }),
        assume: fc.array(row, { maxLength: 2 }),
        expression: fc.constantFrom('x > 0', 'a and b'),
        type: fc.constantFrom('R', 'C'),
      }, { requiredKeys: ['metaclass'] })
      .map((parts) => tidySysmlElement(parts) as SysmlElement)
    fc.assert(fc.property(fc.array(requirement, { minLength: 1, maxLength: 3 }), (sysmls) => {
      const diagram: Diagram = { level: 'context', notation: 'sysmlGeneral', elements: sysmls.map((sysml, at) => ({ id: `e${at + 1}`, kind: 'box', name: `r${at}`, sysml })), relationships: [] as Relationship[] }
      const read = sysmlFormat.parse(sysmlFormat.serialize(diagram))
      expect(read.elements.map((element) => element.sysml)).toEqual(sysmls)
    }))
  })
})
