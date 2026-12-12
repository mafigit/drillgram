import { describe, expect, it } from 'vitest'
import { parseSysml, SysmlEditError, SysmlTextEditor } from '../index'
import { element, read } from './helpers'
import type { SysmlTextDocument } from '../index'

// Edits on a parsed SysML v2 text (SysML 3/10): each changes the text of what it touches, and
// every other character stays where it was.

const VEHICLES = `package Vehicles {
    // The thing itself.
    abstract part def Vehicle {
        attribute mass : Real;
        port fuelIn : FuelPort;
    }

    part def Engine; // runs on fuel

    part def Car :> Vehicle {
        part engine : Engine[1];
    }
}
`

function editor(text: string): [SysmlTextEditor, SysmlTextDocument] {
  const document = read(text)
  return [new SysmlTextEditor(document), document]
}

/** The text after the edits, which must read. */
function printed(edits: SysmlTextEditor): string {
  const text = edits.print()
  parseSysml(text)
  return text
}

describe('an editor without edits', () => {
  it('prints the text it was given, byte for byte', () => {
    for (const text of [VEHICLES, 'package P {\r\n\tpart a; // x\r\n}\r\n', '', '//* only */', "part def 'a\\'b' :> B, C :> D { }"]) {
      expect(new SysmlTextEditor(read(text)).print()).toBe(text)
    }
  })

  it('leaves the document it was made from as it was', () => {
    const [edits, document] = editor(VEHICLES)
    edits.rename(element(document, 'Vehicles::Car'), 'SportsCar')
    expect(document.print()).toBe(VEHICLES)
    expect(element(document, 'Vehicles::Car').name).toBe('Car')
  })
})

describe('the header of an element', () => {
  it('renames an element, quoting a name that needs it', () => {
    const [edits, document] = editor(VEHICLES)
    edits.rename(element(document, 'Vehicles::Car'), 'Sports Car')
    edits.rename(element(document, 'Vehicles::Vehicle::mass'), 'weight')
    expect(printed(edits)).toBe(VEHICLES.replace('part def Car', "part def 'Sports Car'").replace('attribute mass', 'attribute weight'))
  })

  it('names an element that had a short name only, or no name', () => {
    const [edits, document] = editor("part def <'V1'>;\npart def A {\n    attribute :>> mass = 2;\n}\n")
    edits.rename(document.elements[0]!, 'Vehicle')
    edits.rename(document.elements[1]!.members[0]!, 'weight')
    expect(printed(edits)).toBe("part def <'V1'> Vehicle;\npart def A {\n    attribute weight :>> mass = 2;\n}\n")
  })

  it('refuses to name what has no place for a name', () => {
    const [edits, document] = editor('connect a to b;\n')
    expect(() => edits.rename(document.elements[0]!, 'c')).toThrow(SysmlEditError)
    expect(edits.print()).toBe('connect a to b;\n')
  })

  it('sets, changes and clears the type, keeping how it was written', () => {
    const [edits, document] = editor('part def A {\n    part e;\n    part f defined by F;\n    part g : G, H;\n    port p : P;\n}\n')
    const [e, f, g, p] = document.elements[0]!.members
    edits.setReferences(e!, 'typing', ['Engine'])
    edits.setReferences(f!, 'typing', ['Vehicles::Engine'])
    edits.setReferences(g!, 'typing', [])
    edits.setReferences(p!, 'typing', ['~FuelPort'])
    expect(printed(edits)).toBe('part def A {\n    part e : Engine;\n    part f defined by Vehicles::Engine;\n    part g;\n    port p : ~FuelPort;\n}\n')
  })

  it('puts a new type where SysML v2 writes it: after the name, before a multiplicity and the rest', () => {
    const [edits, document] = editor('part a[2] :> b;\npart :>> c = 1;\npart d {\n}\n')
    const [a, c, d] = document.elements
    edits.setReferences(a!, 'typing', ['A'])
    edits.setReferences(c!, 'typing', ['C'])
    edits.setReferences(d!, 'typing', ['D'])
    expect(printed(edits)).toBe('part a : A[2] :> b;\npart :>> c : C = 1;\npart d : D {\n}\n')
  })

  it('sets what a definition specializes and what a usage subsets and redefines', () => {
    const [edits, document] = editor('part def A :> B, C :> D;\npart def E;\npart x;\npart y :>> z;\n')
    const [a, e, x, y] = document.elements
    edits.setReferences(a!, 'specialization', ['B'])
    edits.setReferences(e!, 'specialization', ['A', "'Other One'"])
    edits.setReferences(x!, 'specialization', ['w'])
    edits.setReferences(x!, 'redefinition', ['v'])
    edits.setReferences(y!, 'redefinition', [])
    expect(printed(edits)).toBe("part def A :> B;\npart def E :> A, 'Other One';\npart x :> w :>> v;\npart y;\n")
  })

  it('changes nothing for the same names', () => {
    const text = 'part def A :> B, C;\npart x  :  T;\n'
    const [edits, document] = editor(text)
    edits.setReferences(document.elements[0]!, 'specialization', ['B', 'C'])
    edits.setReferences(document.elements[1]!, 'typing', ['T'])
    expect(edits.print()).toBe(text)
  })

  it('sets, changes and clears a multiplicity', () => {
    const [edits, document] = editor('part a : A;\npart b : B [0..*] ordered;\npart c[2];\npart d;\n')
    const [a, b, c, d] = document.elements
    edits.setMultiplicity(a!, '4')
    edits.setMultiplicity(b!, '[1..*]')
    edits.setMultiplicity(c!, undefined)
    edits.setMultiplicity(d!, '[*]')
    expect(printed(edits)).toBe('part a : A[4];\npart b : B [1..*] ordered;\npart c;\npart d[*];\n')
  })

  it('makes an element abstract and not, after its visibility', () => {
    const [edits, document] = editor('private part def A;\nabstract part def B;\npart def C;\n')
    const [a, b, c] = document.elements
    edits.setAbstract(a!, true)
    edits.setAbstract(b!, false)
    edits.setAbstract(c!, false)
    expect(printed(edits)).toBe('private abstract part def A;\npart def B;\npart def C;\n')
  })

  it('sets, changes and clears a direction, before abstract', () => {
    const [edits, document] = editor('part def A {\n    abstract port p;\n    out port q;\n    inout port r;\n}\n')
    const [p, q, r] = document.elements[0]!.members
    edits.setDirection(p!, 'in')
    edits.setDirection(q!, 'inout')
    edits.setDirection(r!, undefined)
    expect(printed(edits)).toBe('part def A {\n    in abstract port p;\n    inout port q;\n    port r;\n}\n')
  })

  it('sets, changes and clears a value', () => {
    const [edits, document] = editor('part def A {\n    attribute m : Real;\n    attribute n := 1;\n    attribute o = 2 { }\n}\n')
    const [m, n, o] = document.elements[0]!.members
    edits.setValue(m!, '1500 [kg]')
    edits.setValue(n!, 'n0 + 1')
    edits.setValue(o!, undefined)
    expect(printed(edits)).toBe('part def A {\n    attribute m : Real = 1500 [kg];\n    attribute n := n0 + 1;\n    attribute o { }\n}\n')
    const [more] = editor('attribute x = 1;\n')
    more.setValue({ node: more.members()[0]!.node }, '2', 'default')
    expect(printed(more)).toBe('attribute x default 2;\n')
  })

  it('refuses a header edit on what is not a definition or a usage', () => {
    const [edits, document] = editor('package P {\n    import ISQ::*;\n}\n')
    const [pkg] = document.elements
    expect(() => edits.setMultiplicity(pkg!.members[0]!, '[1]')).toThrow(SysmlEditError)
    expect(() => edits.setAbstract(pkg!, true)).toThrow(SysmlEditError)
    expect(() => edits.setReferences(pkg!, 'typing', ['T'])).toThrow(SysmlEditError)
    expect(edits.print()).toBe('package P {\n    import ISQ::*;\n}\n')
  })

  it('refuses text that does not read, and changes nothing', () => {
    const [edits, document] = editor('part a : A;\n')
    const a = document.elements[0]!
    expect(() => edits.setReferences(a, 'typing', ['not a name'])).toThrow(SysmlEditError)
    expect(() => edits.setValue(a, '1 +')).toThrow(SysmlEditError)
    expect(() => edits.setMultiplicity(a, '[1')).toThrow(SysmlEditError)
    expect(edits.print()).toBe('part a : A;\n')
  })
})

describe('documentation', () => {
  it('adds a doc as the first member, turning `;` into a body', () => {
    const [edits, document] = editor('package P {\n    part def A;\n    part def B {\n        part c;\n    }\n}\n')
    const [a, b] = document.elements[0]!.members
    edits.setDoc(a!, 'An A.')
    edits.setDoc(b!, 'A B.\nIt has a c.')
    expect(printed(edits)).toBe(
      'package P {\n    part def A {\n        doc /* An A. */\n    }\n    part def B {\n        doc /*\n         * A B.\n         * It has a c.\n         */\n        part c;\n    }\n}\n',
    )
    expect(edits.document().find('P::B')!.documentation).toEqual(['A B.\nIt has a c.'])
  })

  it('changes and takes out a doc', () => {
    const [edits, document] = editor('part def A {\n    doc /* old */\n    part b;\n}\npart def C {\n    doc /* gone */\n    part d;\n}\n')
    edits.setDoc(document.elements[0]!, 'new')
    edits.setDoc(document.elements[1]!, undefined)
    expect(printed(edits)).toBe('part def A {\n    doc /* new */\n    part b;\n}\npart def C {\n    part d;\n}\n')
  })
})

describe('members', () => {
  it('adds a member after its siblings, indented like them', () => {
    const [edits, document] = editor('package P {\n  part def A {\n    part b;\n  }\n}\n')
    edits.addMember(element(document, 'P::A'), 'part c : C;')
    edits.addMember(element(document, 'P'), 'part def D {\n    part e;\n}')
    expect(printed(edits)).toBe('package P {\n  part def A {\n    part b;\n    part c : C;\n  }\n  part def D {\n      part e;\n  }\n}\n')
  })

  it('adds a member 4 spaces deeper than its owner when it has none, or a tab deeper in a file of tabs', () => {
    const [edits, document] = editor('package P {\n    part def A;\n    part def B { }\n    part def C {}\n}\n\tpart def T {\n\t}\n')
    edits.addMember(element(document, 'P::A'), 'part a;')
    edits.addMember(element(document, 'P::B'), 'part b;')
    edits.addMember(element(document, 'P::C'), 'part c;')
    edits.addMember(element(document, 'T'), 'part t;')
    expect(printed(edits)).toBe(
      'package P {\n    part def A {\n        part a;\n    }\n    part def B {\n        part b;\n    }\n    part def C {\n        part c;\n    }\n}\n\tpart def T {\n\t\tpart t;\n\t}\n',
    )
  })

  it('adds a member before another, above that one\'s notes', () => {
    const [edits, document] = editor('part def A {\n    part b;\n    // about c\n    part c;\n}\n')
    edits.addMember(element(document, 'A'), 'part x;', { before: element(document, 'A::c') })
    expect(printed(edits)).toBe('part def A {\n    part b;\n    part x;\n    // about c\n    part c;\n}\n')
  })

  it('adds members at the top of the file, a blank line apart, and to an empty file', () => {
    const [edits] = editor('package P;\n')
    edits.addMember(undefined, 'package Q;')
    expect(printed(edits)).toBe('package P;\n\npackage Q;\n')
    const [empty] = editor('')
    empty.addMember(undefined, 'package P;')
    expect(printed(empty)).toBe('package P;\n')
  })

  it('writes the line ends of the text', () => {
    const [edits, document] = editor('package P {\r\n    part a;\r\n}\r\n')
    edits.addMember(document.elements[0]!, 'part def B {\n    part c;\n}')
    expect(printed(edits)).toBe('package P {\r\n    part a;\r\n    part def B {\r\n        part c;\r\n    }\r\n}\r\n')
  })

  it('edits a member it added', () => {
    const [edits, document] = editor('package P {\n}\n')
    const added = edits.addMember(document.elements[0]!, 'part def A;')
    edits.rename(added, 'B')
    edits.addMember(added, 'part c;')
    expect(printed(edits)).toBe('package P {\n    part def B {\n        part c;\n    }\n}\n')
  })

  it('refuses a member that does not read, or that is not one element', () => {
    const [edits, document] = editor('package P;\n')
    expect(() => edits.addMember(document.elements[0]!, 'part def')).toThrow(SysmlEditError)
    expect(() => edits.addMember(document.elements[0]!, 'part a; part b;')).toThrow(SysmlEditError)
    expect(edits.print()).toBe('package P;\n')
  })

  it('takes a member out with its notes, leaving no more blank lines than were around it', () => {
    const [edits, document] = editor(VEHICLES)
    edits.removeMember(element(document, 'Vehicles::Engine'))
    edits.removeMember(element(document, 'Vehicles::Vehicle'))
    expect(printed(edits)).toBe('package Vehicles {\n    part def Car :> Vehicle {\n        part engine : Engine[1];\n    }\n}\n')
  })

  it('takes out the first, the last and the only member, and one on a line with others', () => {
    const [edits, document] = editor('part def A {\n\n    part a;\n\n    part b;\n}\npart def C {\n    part c;\n}\npart def D { part d; part e; }\npart def F {\n    part f; part g;\n}\n')
    edits.removeMember(element(document, 'A::a'))
    edits.removeMember(element(document, 'C::c'))
    edits.removeMember(element(document, 'D::d'))
    edits.removeMember(element(document, 'F::g'))
    // The only member gone, the body goes: `;` says the same.
    expect(printed(edits)).toBe('part def A {\n\n    part b;\n}\npart def C;\npart def D { part e; }\npart def F {\n    part f;\n}\n')
  })

  it('gives `;` back to an element whose last member goes, the one it was given too; a body that keeps something stays', () => {
    const [edits, document] = editor('part def A;\npart def B {\n    part c;\n}\nstate s parallel {\n    state t;\n}\npart def D {\n    // kept\n\n    part d;\n}\n')
    const added = edits.addMember(element(document, 'A'), 'part x;')
    expect(edits.print()).toBe('part def A {\n    part x;\n}\npart def B {\n    part c;\n}\nstate s parallel {\n    state t;\n}\npart def D {\n    // kept\n\n    part d;\n}\n')
    edits.removeMember(added)
    edits.removeMember(element(document, 'B::c'))
    // `parallel` takes a body: it stays.
    edits.removeMember(element(document, 's::t'))
    edits.removeMember(element(document, 'D::d'))
    expect(printed(edits)).toBe('part def A;\npart def B;\nstate s parallel {\n}\npart def D {\n    // kept\n}\n')
  })

  it("adds a member after the last without the spaces that end the line before that one, and takes it out again to the text as it was", () => {
    const text = 'package P {\n\tpart def A {\t\t\t\n\t\tattribute a;\n\t}\n}\n'
    const [edits, document] = editor(text)
    const added = edits.addMember(element(document, 'P::A'), 'port p;')
    expect(printed(edits)).toBe('package P {\n\tpart def A {\t\t\t\n\t\tattribute a;\n\t\tport p;\n\t}\n}\n')
    edits.removeMember(added)
    expect(printed(edits)).toBe(text)
  })

  it('takes out an element at the top of the file', () => {
    const [edits, document] = editor('package A;\n\npackage B;\n\npackage C;\n')
    edits.removeMember(document.elements[0]!)
    edits.removeMember(document.elements[2]!)
    expect(printed(edits)).toBe('package B;\n')
  })

  it('moves a member with its note into another owner, indented anew', () => {
    const [edits, document] = editor('package P {\n    part def A {\n        // the b\n        part b {\n            part c;\n        }\n    }\n}\npackage Q {\n}\n')
    edits.moveMember(element(document, 'P::A::b'), element(document, 'Q'))
    expect(printed(edits)).toBe('package P {\n    part def A;\n}\npackage Q {\n    // the b\n    part b {\n        part c;\n    }\n}\n')
  })

  it('moves a member before another and to the top of the file, and keeps it editable', () => {
    const [edits, document] = editor('package P {\n    part a;\n    part b;\n}\n')
    const b = element(document, 'P::b')
    edits.moveMember(b, element(document, 'P'), { before: element(document, 'P::a') })
    expect(printed(edits)).toBe('package P {\n    part b;\n    part a;\n}\n')
    edits.moveMember(b, undefined)
    edits.rename(b, 'c')
    expect(printed(edits)).toBe('package P {\n    part a;\n}\n\npart c;\n')
  })

  it('refuses to move a member into itself, and to edit one taken out', () => {
    const [edits, document] = editor('package P {\n    package Q;\n}\n')
    expect(() => edits.moveMember(element(document, 'P'), element(document, 'P::Q'))).toThrow(SysmlEditError)
    edits.removeMember(element(document, 'P::Q'))
    expect(() => edits.rename(element(document, 'P::Q'), 'R')).toThrow(SysmlEditError)
  })
})

describe('relationship statements', () => {
  it('adds and takes out statements written as text or described', () => {
    const [edits, document] = editor('package P {\n    satisfy R by x;\n    part a;\n}\n')
    edits.addMember(document.elements[0]!, 'connect a.p to b.q;')
    edits.addMember(document.elements[0]!, { kind: 'relationship', relationship: 'satisfy', source: 'b', target: 'R2' })
    edits.removeMember(document.elements[0]!.members[0]!)
    expect(printed(edits)).toBe('package P {\n    part a;\n    connect a.p to b.q;\n    satisfy R2 by b;\n}\n')
  })
})

describe('edits together', () => {
  it('compose: many edits, then one print', () => {
    const [edits, document] = editor(VEHICLES)
    const car = element(document, 'Vehicles::Car')
    edits.rename(car, 'SportsCar')
    edits.setAbstract(element(document, 'Vehicles::Vehicle'), false)
    edits.setReferences(element(document, 'Vehicles::Vehicle::mass'), 'typing', ['ISQ::MassValue'])
    edits.setValue(element(document, 'Vehicles::Vehicle::mass'), '1500 [kg]')
    edits.moveMember(element(document, 'Vehicles::Car::engine'), element(document, 'Vehicles::Vehicle'))
    edits.setDoc(car, 'Fast.')
    edits.removeMember(element(document, 'Vehicles::Vehicle::fuelIn'))
    expect(printed(edits)).toBe(`package Vehicles {
    // The thing itself.
    part def Vehicle {
        attribute mass : ISQ::MassValue = 1500 [kg];
        part engine : Engine[1];
    }

    part def Engine; // runs on fuel

    part def SportsCar :> Vehicle {
        doc /* Fast. */
    }
}
`)
  })
})
