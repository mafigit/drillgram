import { describe, expect, it } from 'vitest'
import { parseSysml } from '../index'
import { sysmlFormat } from '../../format'
import { SYSML_ROUND_TRIPS } from '../../testing/sysmlSamples'
import type { Diagram, DiagramElement } from '../../../diagram/model'
import type { SysmlElement } from '../../model'

// The names of an imported text that point to a box the workspace moved, renamed or gave a new short
// name (SysML 3/10, #95): each still finds its element where it now is, by the shortest name that
// does from where it is written, and a qualified one stays qualified. A name is found as SysML finds
// it, an inherited member of the same name too, which hides one further out.

const imported = (text: string): Diagram => sysmlFormat.parse(text)
const named = (diagram: Diagram, name: string): DiagramElement => {
  const found = diagram.elements.find((element) => element.name === name)
  if (found === undefined) throw new Error(`no ${name}`)
  return found
}
const edit = (diagram: Diagram, name: string, sysml: Partial<SysmlElement>): void => {
  const element = named(diagram, name)
  element.sysml = { ...element.sysml!, ...sysml }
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
/** The qualified name of what a reference written in an element resolves to. */
function resolved(text: string, owner: string, role = 'typing'): string | undefined {
  const document = parseSysml(text)
  const element = document.find(owner)
  const reference = element?.references.find((one) => one.role === role)
  return reference === undefined ? undefined : document.resolve(reference)?.qualifiedName
}

const MOVES = `package Vehicles {
    part def Vehicle {
        part engine : Engine;
    }
    part def Engine;
}
package Power {
    part def Battery;
    part def Pack {
        part cell : Battery;
    }
}
part def Bus :> Vehicles::Vehicle {
    part spare : Vehicles::Engine;
    part battery : Power::Battery;
}
`

describe('the names that point to a moved box', () => {
  it('are written anew where they no longer find it: the shortest name that does, a qualified one qualified', () => {
    const diagram = imported(MOVES)
    named(diagram, 'Engine').inside = named(diagram, 'Power').id
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(`package Vehicles {
    part def Vehicle {
        part engine : Power::Engine;
    }
}
package Power {
    part def Battery;
    part def Pack {
        part cell : Battery;
    }
    part def Engine;
}
part def Bus :> Vehicles::Vehicle {
    part spare : Power::Engine;
    part battery : Power::Battery;
}
`)
    expect(resolved(text, 'Vehicles::Vehicle::engine')).toBe('Power::Engine')
    expect(resolved(text, 'Bus::spare')).toBe('Power::Engine')
  })

  it('stay as written where they still find it, and a qualified one goes through the owners it now has', () => {
    const diagram = imported(MOVES)
    named(diagram, 'Engine').inside = named(diagram, 'Vehicle').id
    const text = sysmlFormat.serialize(diagram)
    // Inside Vehicle, `Engine` still finds it; from Bus, `Vehicles::Engine` no longer does.
    expect(text).toBe(MOVES.replace('    }\n    part def Engine;\n}', '        part def Engine;\n    }\n}').replace('Vehicles::Engine', 'Vehicles::Vehicle::Engine'))
    expect(resolved(text, 'Bus::spare')).toBe('Vehicles::Vehicle::Engine')
  })

  it('follow a box moved out of the package of a name that pointed to it, unqualified and qualified', () => {
    const diagram = imported(MOVES)
    named(diagram, 'Battery').inside = named(diagram, 'Vehicles').id
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('        part cell : Vehicles::Battery;')
    expect(text).toContain('    part battery : Vehicles::Battery;')
    expect(resolved(text, 'Power::Pack::cell')).toBe('Vehicles::Battery')
    expect(resolved(text, 'Bus::battery')).toBe('Vehicles::Battery')
  })

  it('follow a box moved with its owner', () => {
    const diagram = imported(MOVES)
    named(diagram, 'Vehicle').inside = named(diagram, 'Power').id
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('part def Bus :> Power::Vehicle {')
    expect(resolved(text, 'Bus', 'specialization')).toBe('Power::Vehicle')
    expect(resolved(text, 'Power::Vehicle::engine')).toBe('Vehicles::Engine')
    expect(text).toContain('        part engine : Vehicles::Engine;')
  })

  it('leave an unedited text byte for byte', () => {
    expect(sysmlFormat.serialize(imported(MOVES))).toBe(MOVES)
  })
})

describe('a short name changed on an imported box', () => {
  const SHORT = `package Vehicles {
    part def <'V1'> Vehicle {
        attribute <'m'> mass : Real;
    }
    part def Engine;
    part car : V1;
    requirement <'R1'> massLimit;
}
`

  it('is written, and the names that used the old one use the new one', () => {
    const diagram = imported(SHORT)
    edit(diagram, 'Vehicle', { shortName: 'V2' })
    edit(diagram, 'Engine', { shortName: 'E1' })
    edit(diagram, 'massLimit', { shortName: 'R2' })
    const text = sysmlFormat.serialize(diagram)
    expect(changed(SHORT, text)).toEqual([
      "-    part def <'V1'> Vehicle {",
      '-        attribute <\'m\'> mass : Real;',
      '-    }',
      '-    part def Engine;',
      '-    part car : V1;',
      "-    requirement <'R1'> massLimit;",
      "+    part def <'V2'> Vehicle {",
      '+        attribute <\'m\'> mass : Real;',
      '+    }',
      '+    part def <E1> Engine;',
      '+    part car : V2;',
      "+    requirement <'R2'> massLimit;",
    ])
    expect(resolved(text, 'Vehicles::car')).toBe('Vehicles::Vehicle')
  })

  it('is taken out, and a name that used it names the box by its name', () => {
    const diagram = imported(SHORT)
    edit(diagram, 'Vehicle', { shortName: undefined })
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('    part def Vehicle {\n')
    expect(text).toContain('    part car : Vehicle;\n')
  })

  it('is written on a row of a compartment', () => {
    const diagram = imported(SHORT)
    edit(diagram, 'Vehicle', { attributes: [{ name: 'mass', shortName: 'kg', type: 'Real' }] })
    expect(changed(SHORT, sysmlFormat.serialize(diagram))).toEqual(["-        attribute <'m'> mass : Real;", "+        attribute <'kg'> mass : Real;"])
    const none = imported(SHORT)
    edit(none, 'Vehicle', { attributes: [{ name: 'mass', type: 'Real' }] })
    expect(changed(SHORT, sysmlFormat.serialize(none))).toEqual(["-        attribute <'m'> mass : Real;", '+        attribute mass : Real;'])
  })
})

describe('a name hidden by an inherited member of the same name', () => {
  // A note of its own, which the model does not say: the text is kept, and edited.
  const HIDDEN = `// Inherited names.
package P {
    part def Motor;
    part def Base {
        part Engine;
    }
    part def Car :> Base {
        part e : Motor;
    }
}
`

  it('is looked for when an element is renamed: a name it would hide is qualified', () => {
    const diagram = imported(HIDDEN)
    named(diagram, 'Motor').name = 'Engine'
    const text = sysmlFormat.serialize(diagram)
    expect(changed(HIDDEN, text)).toEqual([
      '-    part def Motor;',
      '-    part def Base {',
      '-        part Engine;',
      '-    }',
      '-    part def Car :> Base {',
      '-        part e : Motor;',
      '+    part def Engine;',
      '+    part def Base {',
      '+        part Engine;',
      '+    }',
      '+    part def Car :> Base {',
      '+        part e : P::Engine;',
    ])
    expect(resolved(text, 'P::Car::e')).toBe('P::Engine')
  })

  it('is looked for when a drawn model names a box: an inherited member hides one further out', () => {
    const text = sysmlFormat.serialize({
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'p', kind: 'box', name: 'P', sysml: { metaclass: 'Package' } },
        { id: 'engine', kind: 'box', name: 'Engine', inside: 'p', sysml: { metaclass: 'PartDefinition' } },
        { id: 'base', kind: 'box', name: 'Base', inside: 'p', sysml: { metaclass: 'PartDefinition' } },
        { id: 'inherited', kind: 'box', name: 'Engine', inside: 'base', sysml: { metaclass: 'PartUsage' } },
        { id: 'car', kind: 'box', name: 'Car', inside: 'p', sysml: { metaclass: 'PartDefinition' } },
        { id: 'e', kind: 'box', name: 'e', inside: 'car', sysml: { metaclass: 'PartUsage' } },
        { id: 'bus', kind: 'box', name: 'Bus', inside: 'p', sysml: { metaclass: 'PartDefinition' } },
      ],
      relationships: [
        { from: 'car', to: 'base', sysml: { metaclass: 'Specialization' } },
        { from: 'e', to: 'engine', sysml: { metaclass: 'FeatureTyping' } },
        // Not hidden where nothing is inherited.
        { from: 'bus', to: 'engine', sysml: { metaclass: 'Specialization' } },
      ],
    })
    expect(text).toContain('        part e : P::Engine;')
    expect(text).toContain('    part def Bus :> Engine;')
    expect(resolved(text, 'P::Car::e')).toBe('P::Engine')
  })

  it('leaves a supertype of the standard library unresolved: nothing is hidden by it', () => {
    const diagram = imported(`// From the library.
package P {
    part def Motor;
    part def Car :> Parts::Part {
        part e : Motor;
    }
}
`)
    named(diagram, 'Motor').name = 'Engine'
    expect(sysmlFormat.serialize(diagram)).toContain('        part e : Engine;')
  })
})

describe('the names on cases, messages, allocations and views (SysML 7/10 and 8/10)', () => {
  const sample = (name: string) => SYSML_ROUND_TRIPS.find((one) => one.name === name)!.text
  /** Each name of a text that finds an element, by its owner, role and place, with what it finds. */
  const found = (text: string): Map<string, string> => {
    const document = parseSysml(text)
    const out = new Map<string, string>()
    for (const element of document.all()) {
      if (element.qualifiedName === undefined) continue
      element.references.forEach((reference, at) => {
        const target = document.resolveSteps(reference)[0]?.qualifiedName
        if (target !== undefined) out.set(`${element.qualifiedName}#${reference.role}#${at}`, target)
      })
    }
    return out
  }
  /** Whether every name that found an element before finds the same one after a box moved from `from` to `to`. */
  const follows = (before: string, after: string, from: string, to: string) => {
    const moved = (name: string) => (name === from || name.startsWith(`${from}::`) ? to + name.slice(from.length) : name)
    const now = found(after)
    return [...found(before)].filter(([key, target]) => {
      const [owner, ...rest] = key.split('#')
      return now.get([moved(owner!), ...rest].join('#')) !== moved(target)
    })
  }

  it("rewrite a view's expose, an allocation's ends and a chain's start to a moved box", () => {
    const text = sample('round-trip-allocations-and-views')
    const diagram = imported(text)
    named(diagram, 'engine').inside = named(diagram, 'Logical').id
    const out = sysmlFormat.serialize(diagram)
    expect(out).toContain('        expose Logical::engine;\n')
    expect(out).toContain('allocate Logical::torqueGenerator to Logical::engine {')
    expect(out).toContain('allocate Logical::torqueGenerator.regulator to Logical::engine.controller;')
    expect(follows(text, out, 'Vehicle::Physical::engine', 'Vehicle::Logical::engine')).toEqual([])
  })

  it("rewrite a case's subject, an actor's type and a message's payload to a moved definition", () => {
    const text = sample('round-trip-cases')
    for (const [box, into] of [['Driver', 'Vehicle'], ['StartCmd', 'Vehicle']] as const) {
      const diagram = imported(text)
      named(diagram, box).inside = named(diagram, into).id
      const out = sysmlFormat.serialize(diagram)
      expect(follows(text, out, `Driving::${box}`, `Driving::${into}::${box}`), box).toEqual([])
      if (box === 'Driver') expect(out).toContain('        actor driver : Vehicle::Driver;\n')
      else expect(out).toContain('        message start of Vehicle::StartCmd from driver.turnKey to car;\n')
    }
  })
})

describe('a name further along a chain, where the box of a later step moved', () => {
  // A note of its own, which the model does not say: the text is kept, and edited.
  const CHAIN = `// Chains.
package P {
    part def Vehicle;
    part def Engine {
        port fuelIn;
    }
    part def Car :> Vehicle {
        part engine : Engine;
    }
    part def Chassis;
    part def Tank {
        port fuelOut;
    }
    part def Rig {
        part car : Car;
        part tank : Tank;
        connect tank.fuelOut to car.engine.fuelIn;
        attribute load = car.engine;
    }
}
`
  /** What each step of every name written in an element resolves to. */
  const steps = (text: string, owner: (element: { metaclass: string; qualifiedName?: string }) => boolean) => {
    const document = parseSysml(text)
    return document
      .all()
      .filter(owner)
      .flatMap((element) => element.references.map((reference) => `${reference.text} -> ${document.resolveSteps(reference).map((step) => step?.qualifiedName).join(' . ')}`))
  }

  it("where no way leads to the box: a connection's end and an expression are cut after the last step that still finds its element", () => {
    const diagram = imported(CHAIN)
    named(diagram, 'engine').inside = named(diagram, 'Chassis').id
    const text = sysmlFormat.serialize(diagram)
    // `Chassis::engine` is no feature accessible from Rig, which SysML refuses: the end is the car, as the line drawn.
    expect(text).toBe(
      CHAIN.replace('    part def Car :> Vehicle {\n        part engine : Engine;\n    }\n    part def Chassis;\n', '    part def Car :> Vehicle;\n    part def Chassis {\n        part engine : Engine;\n    }\n')
        .replace('car.engine.fuelIn', 'car')
        .replace('load = car.engine', 'load = car'),
    )
    expect(steps(text, (element) => element.metaclass === 'ConnectionUsage')).toEqual(['tank.fuelOut -> P::Rig::tank . P::Tank::fuelOut', 'car -> P::Rig::car'])
    expect(steps(text, (element) => element.qualifiedName === 'P::Rig::load')).toEqual(['car -> P::Rig::car'])
    // Read again, the connection runs where it ran: to the car.
    const line = (diagram: Diagram) => diagram.relationships.find((one) => one.sysml?.metaclass === 'ConnectionUsage')!
    const again = imported(text)
    expect(line(again).to).toBe(named(again, 'car').id)
    expect(line(diagram).to).toBe(named(diagram, 'car').id)
  })

  it("where no way leads to the box but it stands in a package: a connection's end starts anew at it, a feature of no type", () => {
    const diagram = imported(CHAIN.replace('    part def Chassis;\n', '    package Spares;\n'))
    named(diagram, 'engine').inside = named(diagram, 'Spares').id
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('        connect tank.fuelOut to Spares::engine.fuelIn;\n')
    expect(steps(text, (element) => element.metaclass === 'ConnectionUsage')[1]).toBe('Spares::engine.fuelIn -> P::Spares::engine . P::Engine::fuelIn')
  })

  it('goes on through the features of the step before where a way still leads to the box: moved into the type of one of them', () => {
    const text = CHAIN.replace('    part def Car :> Vehicle {\n', '    part def Powertrain;\n    part def Car :> Vehicle {\n        part powertrain : Powertrain;\n')
    const diagram = imported(text)
    named(diagram, 'engine').inside = named(diagram, 'Powertrain').id
    const out = sysmlFormat.serialize(diagram)
    expect(out).toContain('        connect tank.fuelOut to car.powertrain.engine.fuelIn;\n')
    expect(out).toContain('        attribute load = car.powertrain.engine;\n')
    expect(steps(out, (element) => element.metaclass === 'ConnectionUsage')[1]).toBe('car.powertrain.engine.fuelIn -> P::Rig::car . P::Car::powertrain . P::Powertrain::engine . P::Engine::fuelIn')
    expect(steps(out, (element) => element.qualifiedName === 'P::Rig::load')).toEqual(['car.powertrain.engine -> P::Rig::car . P::Car::powertrain . P::Powertrain::engine'])
  })

  it('stays as written where the step before still finds the box: moved into a type it inherits from', () => {
    const diagram = imported(CHAIN)
    named(diagram, 'engine').inside = named(diagram, 'Vehicle').id
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('        connect tank.fuelOut to car.engine.fuelIn;\n')
    expect(text).toContain('        attribute load = car.engine;\n')
    expect(steps(text, (element) => element.metaclass === 'ConnectionUsage')[1]).toBe('car.engine.fuelIn -> P::Rig::car . P::Vehicle::engine . P::Engine::fuelIn')
  })
})

describe('a name that finds a usage called by what it stands for (`perform Tasks::steer;`)', () => {
  const TASKS = `package Tasks {
    action steer { action turn; }
}
part car {
    perform Tasks::steer;
    attribute angle = steer.turn;
}
part van :> car {
    action other :>> steer;
}
`
  const GOALS = `requirement mass;
requirement car {
    require mass;
    requirement light :> mass;
}
`
  const lines = (diagram: Diagram) => {
    const names = new Map(diagram.elements.map((one) => [one.id, one.name]))
    return diagram.relationships.map((line) => `${names.get(line.from)} ${line.sysml?.metaclass} ${names.get(line.to)}`)
  }

  it('goes with it as what it stands for is renamed', () => {
    const diagram = imported(TASKS)
    named(diagram, 'steer').name = 'drive'
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(TASKS.replaceAll('steer', 'drive'))
    expect(lines(imported(text))).toEqual(lines(diagram))

    const goals = imported(GOALS)
    named(goals, 'mass').name = 'weight'
    expect(sysmlFormat.serialize(goals)).toBe(GOALS.replaceAll('mass', 'weight'))
  })

  it('stays as written where the statement it found is taken out and it finds the box itself', () => {
    const diagram = imported(GOALS)
    diagram.relationships = diagram.relationships.filter((line) => line.sysml?.metaclass !== 'Require')
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(GOALS.replace('    require mass;\n', ''))
    expect(lines(imported(text))).toEqual(['light Subsetting mass'])
  })

  it('is written anew where a perform added there would be found by it', () => {
    const diagram = imported('action steer;\npart car {\n    action again :> steer;\n}\n')
    diagram.elements.push({ id: 'p', kind: 'box', name: 'perform action', inside: named(diagram, 'car').id, sysml: { metaclass: 'PerformActionUsage', performs: 'steer' } })
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe('action steer;\npart car {\n    action again :> $::steer;\n    perform steer;\n}\n')
    expect(lines(imported(text))).toEqual(['again Subsetting steer'])
  })
})

describe('a name written by a header the export rewrites, because its lines changed', () => {
  it('is read again in the text: a name kept in the header follows its box that moved', () => {
    const text = `// Headers.
package P {
    part def Vehicle;
    part def Base;
    package Q;
    part def Car :> Vehicle;
}
`
    const diagram = imported(text)
    named(diagram, 'Vehicle').inside = named(diagram, 'Q').id
    diagram.relationships.push({ from: named(diagram, 'Car').id, to: named(diagram, 'Base').id, sysml: { metaclass: 'Specialization' } })
    const out = sysmlFormat.serialize(diagram)
    expect(out).toContain('    part def Car :> Q::Vehicle, Base;\n')
    const document = parseSysml(out)
    expect(document.find('P::Car')!.references.map((reference) => document.resolve(reference)?.qualifiedName)).toEqual(['P::Q::Vehicle', 'P::Base'])
  })

  it('is read again in the text: a new name the diagram finds but the text does not (an alias of the text hides it) is qualified', () => {
    const text = `// Aliases.
package P {
    part def Vehicle;
    part def Truck;
    package R {
        alias Vehicle for P::Truck;
        part def Car;
    }
}
`
    const diagram = imported(text)
    diagram.relationships.push({ from: named(diagram, 'Car').id, to: named(diagram, 'Vehicle').id, sysml: { metaclass: 'Specialization' } })
    const out = sysmlFormat.serialize(diagram)
    expect(out).toContain('        part def Car :> P::Vehicle;\n')
    expect(resolved(out, 'P::R::Car', 'specialization')).toBe('P::Vehicle')
    // A box added with its line, in the same export.
    const added = imported(text)
    added.elements.push({ id: 'van', kind: 'box', name: 'Van', inside: named(added, 'R').id, sysml: { metaclass: 'PartDefinition' } })
    added.relationships.push({ from: 'van', to: named(added, 'Vehicle').id, sysml: { metaclass: 'Specialization' } })
    const written = sysmlFormat.serialize(added)
    expect(written).toContain('        part def Van :> P::Vehicle;\n')
    expect(resolved(written, 'P::R::Van', 'specialization')).toBe('P::Vehicle')
  })
})

describe('a name in a header written anew, two of whose steps are renamed', () => {
  it('has both new names, and stays as qualified as it was', () => {
    const diagram = imported(`action steer :>> steer::perform1::perform2::drive {
    action perform1 :>> perform1::perform2::drive {
        action perform2 :> steer::perform1 {
            action drive :> steer::perform1;
        }
    }
}
action start;
`)
    named(diagram, 'perform2').name = 'one'
    named(diagram, 'drive').name = 'two'
    diagram.relationships.push({ from: named(diagram, 'perform1').id, to: named(diagram, 'start').id, sysml: { metaclass: 'Redefinition' } })
    expect(sysmlFormat.serialize(diagram)).toContain('    action perform1 :>> perform1::one::two, start {\n')
  })

  it('has no old name left in a ring of headers, where no name is looked for again', () => {
    const box = (id: string, name: string, sysml?: SysmlElement, inside?: string): DiagramElement => ({ id, kind: 'box', name, ...(inside !== undefined && { inside }), ...(sysml && { sysml }) })
    const text = sysmlFormat.serialize({
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        box('steer', 'steer'),
        box('perform1', 'perform1', { metaclass: 'PerformActionUsage' }, 'steer'),
        box('perform2', 'entry', { metaclass: 'PerformActionUsage', origin: { source: 's1', path: [0, 0, 0] } }),
        box('drive', 'entry', { metaclass: 'ActionUsage', origin: { source: 's1', path: [0, 0, 0, 0] } }),
        box('start', 'start'),
      ],
      relationships: [
        { from: 'perform1', to: 'drive', sysml: { metaclass: 'Redefinition' } },
        { from: 'perform1', to: 'start', sysml: { metaclass: 'Redefinition' } },
      ],
      sysmlSource: { id: 's1', text: 'action steer :>> steer::perform1::perform2::drive {perform action perform1 :>> perform1::perform2::drive ::> $::steer {perform action perform2 :> steer::perform1 ::> steer {action drive :> steer::perform1 :>> steer::perform1;}}}' },
    })
    expect(text).not.toContain('perform1::perform2::drive')
  })
})
