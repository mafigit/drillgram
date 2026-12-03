import { describe, expect, it } from 'vitest'
import { xmiProblems } from '../testing/xmiSchema'

// The structural check knows UML's diagram interchange (#42, UML 2.5.1 Annex B, DI and DC of DD 1.1):
// a diagram of UMLDI at the root, what it shows, its shapes with their bounds, its edges between
// them with their waypoints; prefixes resolved to the namespaces OMG's files give.

const VALID = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101" xmlns:umldi="http://www.omg.org/spec/UML/20161101/UMLDI" xmlns:dc="http://www.omg.org/spec/DD/20131001/DC">
  <uml:Model xmi:id="m" name="Shop">
    <packagedElement xmi:type="uml:Class" xmi:id="A" name="A"/>
    <packagedElement xmi:type="uml:Class" xmi:id="B" name="B"/>
    <packagedElement xmi:type="uml:Usage" xmi:id="A.to.B" client="A" supplier="B"/>
    <packagedElement xmi:type="uml:Interaction" xmi:id="i" name="sd"/>
  </uml:Model>
  <umldi:UMLClassDiagram xmi:id="d" name="Shop" isFrame="false">
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="s.A" modelElement="A">
      <bounds xmi:type="dc:Bounds" x="40" y="40.5" width="200" height="100"/>
      <ownedElement xmi:type="umldi:UMLShape" xmi:id="s.B" modelElement="B">
        <bounds xmi:type="dc:Bounds" x="-1e2" y="0" width="0" height="10"/>
      </ownedElement>
    </ownedElement>
    <ownedElement xmi:type="umldi:UMLEdge" xmi:id="e" modelElement="A.to.B" source="s.A" target="s.B">
      <waypoint xmi:type="dc:Point" x="240" y="90"/>
      <waypoint xmi:type="dc:Point" x="300" y="90"/>
    </ownedElement>
  </umldi:UMLClassDiagram>
  <umldi:UMLInteractionDiagram xmi:id="sd" name="sd" kind="sequence" modelElement="i"/>
</xmi:XMI>
`

const broken = (from: string, to: string) => {
  expect(VALID).toContain(from)
  return xmiProblems(VALID.replace(from, to))
}

describe('the check of a layout in XMI (UMLDI)', () => {
  it('passes diagrams with shapes, nested shapes and edges', () => {
    expect(xmiProblems(VALID)).toEqual([])
  })

  it('finds a diagram UMLDI has not, or one in another namespace', () => {
    expect(broken('<umldi:UMLInteractionDiagram xmi:id="sd" name="sd" kind="sequence"', '<umldi:UMLSequenceDiagram xmi:id="sd" name="sd"')).toContain('UMLSequenceDiagram sd is no concrete diagram of UMLDI: UMLSequenceDiagram')
    expect(broken('xmlns:umldi="http://www.omg.org/spec/UML/20161101/UMLDI"', 'xmlns:umldi="http://www.omg.org/spec/UML/20131001/UMLDI"').join('\n')).toContain('in the namespace of no profile')
  })

  it('finds what a diagram shows that its kind does not take', () => {
    expect(broken('<umldi:UMLClassDiagram xmi:id="d" name="Shop"', '<umldi:UMLClassDiagram xmi:id="d" modelElement="A" name="Shop"')).toContain('UMLClassDiagram d: a UMLClassDiagram shows no modelElement (no_modelElement)')
    expect(broken(' kind="sequence" modelElement="i"', ' kind="sequence"')).toContain('UMLInteractionDiagram sd: a UMLInteractionDiagram shows exactly one Interaction as its modelElement, not 0')
    expect(broken(' kind="sequence" modelElement="i"', ' kind="sequence" modelElement="A"')).toContain('UMLInteractionDiagram sd: modelElement must be a Interaction, not a Class (A)')
    expect(broken('kind="sequence"', 'kind="table2"')).toContain('UMLInteractionDiagram sd: kind is none of sequence, communication, overview, timing, table: table2')
    expect(broken('isFrame="false"', 'isFrame="no"')).toContain('UMLClassDiagram d: isFrame is no Boolean: no')
    expect(broken('isFrame="false"', 'colour="red"')).toContain('a UMLClassDiagram has no property colour (UMLClassDiagram d)')
  })

  it('finds a shape or an edge that is none, and an element of the model that is not there', () => {
    expect(broken('xmi:type="umldi:UMLShape" xmi:id="s.A"', 'xmi:type="umldi:UMLLabel" xmi:id="s.A"').join('\n')).toContain('ownedElement must be a umldi:UMLShape or umldi:UMLEdge')
    expect(broken('xmi:type="umldi:UMLShape" xmi:id="s.A"', 'xmi:type="dc:UMLShape" xmi:id="s.A"').join('\n')).toContain('ownedElement must be a umldi:UMLShape or umldi:UMLEdge')
    expect(broken('modelElement="A">', 'modelElement="Z">')).toContain('ownedElement s.A: modelElement refers to no element of the model: Z')
    expect(broken(' xmi:id="s.A" modelElement="A"', ' modelElement="A"')).toContain('ownedElement has no xmi:id')
  })

  it("finds bounds that are no numbers, a size below zero, a second bounds, and a point that is no dc:Point", () => {
    expect(broken('y="40.5"', 'y="forty"')).toContain('ownedElement s.A: y is no Real: forty')
    expect(broken('width="200"', 'width="-1"')).toContain('ownedElement s.A: the width of its bounds is below zero (non_negative_size)')
    expect(broken('width="200" height="100"', 'height="100"')).toContain('ownedElement s.A: bounds has no width')
    expect(broken('<bounds xmi:type="dc:Bounds" x="40"', '<bounds xmi:type="dc:Bounds" x="1" y="1" width="1" height="1"/><bounds xmi:type="dc:Bounds" x="40"')).toContain('ownedElement s.A: bounds is given 2 times but holds one')
    expect(broken('<waypoint xmi:type="dc:Point" x="240"', '<waypoint xmi:type="dc:Bounds" x="240"').join('\n')).toContain('waypoint must be a dc:Point')
  })

  it('finds an edge without its two ends among the elements of a diagram', () => {
    expect(broken('source="s.A" ', '')).toContain('ownedElement e: source refers to 0 diagram elements, not one')
    expect(broken('target="s.B"', 'target="B"')).toContain('ownedElement e: target refers to no element of a diagram: B')
    expect(broken('target="s.B"', 'target="s.A s.B"')).toContain('ownedElement e: target refers to 2 diagram elements, not one')
  })
})
