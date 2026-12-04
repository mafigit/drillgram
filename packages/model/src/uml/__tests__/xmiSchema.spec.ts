import { describe, expect, it } from 'vitest'
import { readXmi, xmiProblems } from '../testing/xmiSchema'

// The structural check that stands in for UML 2.5.1's XMI schema (issue #36): that it passes a
// file written by hand from the specifications, and finds each kind of mistake.

const VALID = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101" xmlns:Tags="urn:example:tags">
  <uml:Model xmi:id="m" name="Shop">
    <profileApplication xmi:type="uml:ProfileApplication" xmi:id="m.p">
      <appliedProfile xmi:idref="p"/>
    </profileApplication>
    <packagedElement xmi:type="uml:Class" xmi:id="A" name="A" isAbstract="true">
      <ownedComment xmi:type="uml:Comment" xmi:id="A.c" annotatedElement="A"><body>Says &lt;what&gt; &amp; why</body></ownedComment>
      <generalization xmi:type="uml:Generalization" xmi:id="A.g" general="B"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="A.x" name="x" visibility="private">
        <type href="http://www.omg.org/spec/UML/20161101/PrimitiveTypes.xmi#String"/>
        <lowerValue xmi:type="uml:LiteralInteger" xmi:id="A.x.l" value="0"/>
        <upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="A.x.u" value="*"/>
      </ownedAttribute>
      <ownedOperation xmi:type="uml:Operation" xmi:id="A.o" name="o" isQuery="true">
        <ownedParameter xmi:type="uml:Parameter" xmi:id="A.o.r" direction="return" type="B"/>
      </ownedOperation>
    </packagedElement>
    <packagedElement xmi:type="uml:Class" xmi:id="B" name="B"/>
    <packagedElement xmi:type="uml:Association" xmi:id="AB" memberEnd="AB.a AB.b" navigableOwnedEnd="AB.b">
      <ownedEnd xmi:type="uml:Property" xmi:id="AB.a" type="A" association="AB"/>
      <ownedEnd xmi:type="uml:Property" xmi:id="AB.b" type="B" association="AB" aggregation="composite"/>
    </packagedElement>
  </uml:Model>
  <uml:Profile xmi:id="p" name="Tags" URI="urn:example:tags">
    <metaclassReference xmi:type="uml:ElementImport" xmi:id="p.e">
      <importedElement xmi:type="uml:Class" href="http://www.omg.org/spec/UML/20161101/UML.xmi#Element"/>
    </metaclassReference>
    <packagedElement xmi:type="uml:Stereotype" xmi:id="p.s" name="Tagged">
      <ownedAttribute xmi:type="uml:Property" xmi:id="p.s.base" name="base_Element" association="p.x">
        <type xmi:type="uml:Class" href="http://www.omg.org/spec/UML/20161101/UML.xmi#Element"/>
      </ownedAttribute>
      <ownedAttribute xmi:type="uml:Property" xmi:id="p.s.on" name="on">
        <type href="http://www.omg.org/spec/UML/20161101/PrimitiveTypes.xmi#Boolean"/>
      </ownedAttribute>
    </packagedElement>
    <packagedElement xmi:type="uml:Extension" xmi:id="p.x" memberEnd="p.s.base p.x.end">
      <ownedEnd xmi:type="uml:ExtensionEnd" xmi:id="p.x.end" type="p.s" aggregation="composite" association="p.x"/>
    </packagedElement>
  </uml:Profile>
  <Tags:Tagged xmi:id="A.t" base_Element="A" on="true"/>
  <xmi:Extension extender="Example"><anything goes="here"/></xmi:Extension>
</xmi:XMI>
`

const broken = (from: string, to: string) => {
  expect(VALID).toContain(from)
  return xmiProblems(VALID.replace(from, to))
}

describe('the check of an XMI file of UML 2.5.1', () => {
  it('passes a valid file, and reads its text and ids', () => {
    expect(xmiProblems(VALID)).toEqual([])
    const file = readXmi(VALID)
    expect(file.byId.get('A.c')?.children[0]?.text).toBe('Says <what> & why')
    expect(file.byId.get('AB')?.attributes.memberEnd).toBe('AB.a AB.b')
  })

  it('finds a file that is no XML, or no XMI', () => {
    expect(xmiProblems('<xmi:XMI>')[0]).toMatch(/not well-formed/)
    expect(broken('http://www.omg.org/spec/XMI/20131001', 'http://www.omg.org/spec/XMI/2.1')[0]).toMatch(/root is not xmi:XMI/)
  })

  it('finds a missing, doubled or malformed id', () => {
    expect(broken(' xmi:id="A.g"', '')).toContain('generalization has no xmi:id')
    expect(broken('xmi:id="A.g"', 'xmi:id="A"')).toContain('the xmi:id A is given twice')
    expect(broken('xmi:id="A.g"', 'xmi:id="1g"')).toContain('the xmi:id "1g" is no XML name')
  })

  it('finds an unknown property, metaclass or value', () => {
    expect(broken('isQuery="true"', 'isQuery="yes"')).toContain('ownedOperation A.o: isQuery is no Boolean: yes')
    expect(broken('visibility="private"', 'visibility="secret"')).toContain('ownedAttribute A.x: visibility is none of public, private, protected, package: secret')
    expect(broken('isAbstract="true"', 'abstract="true"')).toContain('a Class has no property abstract (packagedElement A)')
    expect(broken('uml:Generalization', 'uml:Generalisation')).toContain('generalization A.g is of no metaclass UML 2.5.1 has here: Generalisation')
    expect(broken('xmi:type="uml:LiteralUnlimitedNatural"', 'xmi:type="uml:Comment"')).toContain('ownedAttribute A.x: upperValue must be a ValueSpecification, not a Comment')
    expect(broken('value="*"', 'value="many"')).toContain('upperValue A.x.u: value is no UnlimitedNatural: many')
    expect(broken('xmi:type="uml:Class" xmi:id="B"', 'xmi:type="uml:Classifier" xmi:id="B"')).toContain('packagedElement B is of an abstract metaclass: Classifier')
    expect(broken('<generalization xmi:type="uml:Generalization"', '<generalization')).toContain('packagedElement A: generalization says no xmi:type')
  })

  it('finds a reference to nothing, or to the wrong kind of element', () => {
    expect(broken('general="B"', 'general="C"')).toContain('generalization A.g: general refers to an unknown id: C')
    expect(broken('general="B"', 'general="A.x"')).toContain('generalization A.g: general must be a Classifier, not a Property (A.x)')
    expect(broken('PrimitiveTypes.xmi#String', 'PrimitiveTypes.xmi#Text')).toContain('ownedAttribute A.x: type refers to no primitive type of UML: Text')
    expect(broken('UML.xmi#Element"/>\n    </metaclassReference>', 'UML.xmi#Thing"/>\n    </metaclassReference>')).toContain('metaclassReference p.e: importedElement refers to no metaclass of UML: Thing')
  })

  it('finds a single-valued property given twice', () => {
    expect(broken('direction="return" type="B"/>', 'direction="return" type="B"><type xmi:idref="A"/></ownedParameter>')).toContain('ownedParameter A.o.r: type is given 2 times but holds one')
  })

  it('finds an association with one end, or ends that are not its own', () => {
    expect(broken('memberEnd="AB.a AB.b"', 'memberEnd="AB.a"')).toEqual(expect.arrayContaining(['the association AB has 1 member ends, not two or more', 'the association AB owns an end that is no member end: AB.b']))
    expect(broken('type="B" association="AB"', 'type="B"')).toContain('the end AB.b of the association AB does not say it is its end')
    expect(broken('navigableOwnedEnd="AB.b"', 'navigableOwnedEnd="A.x"')).toContain('the association AB has a navigable owned end it does not own: A.x')
  })

  it('finds a stereotype that is not in an applied profile, unknown, or applied to nothing', () => {
    expect(broken('<appliedProfile xmi:idref="p"/>', '')).toContain('the profile Tags is not applied to a package')
    expect(broken('<Tags:Tagged xmi', '<Tags:Labelled xmi')).toContain('the profile Tags has no stereotype Labelled')
    expect(broken(' base_Element="A"', '')).toContain('Tagged A.t is applied to nothing (no base_)')
    expect(broken('base_Element="A"', 'base_Element="Z"')).toContain('Tagged: base_Element refers to an unknown id: Z')
    expect(broken('on="true"', 'on="1"')).toContain('Tagged: on is no Boolean: 1')
    expect(broken('on="true"', 'off="true"')).toContain('the stereotype Tagged has no tag off')
  })

  it('wants an extension to say whose it is', () => {
    expect(broken('extender="Example"', '')).toContain('an xmi:Extension says no extender')
  })
})
