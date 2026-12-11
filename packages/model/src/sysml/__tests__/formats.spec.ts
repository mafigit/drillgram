import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, connect, d2Format, diagramOfView, emptyWorkspace, mermaidFormat, openView, plantumlFormat, setViewNotation, writableAsMermaid, xmiFormat } from '../../index'
import type { Diagram, Workspace } from '../../index'
// Reading XMI is an entry of its own (J72): importing it puts the reader in place for `xmiFormat.parse`.
import '../../xmiReadEntry'
import { readXmi, xmiProblems } from '../../uml/testing/xmiSchema'

// The text formats that are no SysML (SysML 1/10): Mermaid, D2 and PlantUML write a SysML box as a
// plain box, its «keyword» with its name, and a SysML line as a plain line; XMI is UML, so it
// leaves SysML's data out. SysML's own text is written by SysML 3/10 (#95). These say so, so that
// it does not change by accident.

/** Vehicle (abstract, with an attribute), the part engine, SportsCar specializing Vehicle and the port fuel on Vehicle's border. */
function vehicles(): Workspace {
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'sysmlGeneral')
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Vehicle', { sysml: { metaclass: 'PartDefinition', isAbstract: true, attributes: [{ name: 'mass', type: 'Real' }] } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'engine', { sysml: { metaclass: 'PartUsage', type: 'Engine' } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'SportsCar', { sysml: { metaclass: 'PartDefinition' } })
  ws = connect(ws, ROOT_VIEW_ID, 'SportsCar', 'Vehicle', undefined, undefined, { metaclass: 'Specialization' })
  ws = openView(ws, 'inside-Vehicle')
  ws = addObject(ws, 'inside-Vehicle', 'box', 'fuel', { sysml: { metaclass: 'PortUsage', type: 'FuelPort' } })
  return openView(ws, ROOT_VIEW_ID)
}

const overview = (): Diagram => diagramOfView(vehicles(), ROOT_VIEW_ID)

/** The diagram as a format that keeps no SysML gives it back: no `sysml`, and a port usage stuck on nothing. */
function withoutSysml(diagram: Diagram): Diagram {
  return {
    ...diagram,
    elements: diagram.elements.map(({ sysml, attachedTo, ...rest }) => ({ ...rest, ...(attachedTo !== undefined && sysml?.metaclass !== 'PortUsage' && { attachedTo }) })),
    relationships: diagram.relationships.map(({ sysml: _, ...rest }) => rest),
  }
}

describe('SysML in the formats that are not SysML', () => {
  it('is written by Mermaid as plain boxes, each its «keyword» before its name, and plain lines', () => {
    const text = mermaidFormat.serialize(writableAsMermaid(overview()))
    expect(text).toContain('System(Vehicle, "«abstract part def» Vehicle")')
    expect(text).toContain('System(engine, "«part» engine")')
    expect(text).toContain('System(fuel, "«port» fuel")')
    expect(text).toContain('Rel(SportsCar, Vehicle, "")')
    expect(text).not.toMatch(/sysml|Specialization|mass/i)
  })

  it('is written by D2 as plain boxes, the «keyword» over the name, and read back as plain boxes with their names', () => {
    const diagram = overview()
    const text = d2Format.serialize(diagram)
    expect(text).toContain('"Vehicle": "«abstract part def»\\nVehicle" {\n  # SysML PartDefinition\n')
    expect(text).toContain('"engine": "«part»\\nengine" {\n  # SysML PartUsage\n')
    expect(text).toContain('"SportsCar" -> "Vehicle"\n')
    expect(text).not.toMatch(/mass|Specialization/)
    expect(d2Format.parse(text)).toEqual(withoutSysml(diagram))
  })

  it('is written by PlantUML on a view in a UML notation as any box that is no UML, its «keyword» before its name; a SysML view is refused in words', () => {
    expect(() => plantumlFormat.serialize(overview())).toThrow('PlantUML is not written for a SysML general view yet')
    let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'umlClass')
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Vehicle', { sysml: { metaclass: 'PartDefinition' } })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Order', { uml: { metaclass: 'Class' }, sysml: { metaclass: 'PartDefinition' } })
    const text = plantumlFormat.serialize(diagramOfView(ws, ROOT_VIEW_ID))
    expect(text).toContain('class "«part def» Vehicle" as Vehicle\n')
    // A box that is UML too is written as UML, as the canvas draws it.
    expect(text).toContain('class Order\n')
  })

  it('is left out of XMI, which is UML: no SysML data, a port usage stuck on nothing, its layout a class diagram; read back as plain boxes', () => {
    const diagram = overview()
    const layout = { boxes: Object.fromEntries(diagram.elements.map((one, at) => [one.id, { x: at * 260, y: 40, width: 200, height: 100 }])), lines: [] }
    const text = xmiFormat.serialize({ ...diagram, layout })
    expect(xmiProblems(text)).toEqual([])
    // Only Drillgram's own extension says the view's notation; nothing else of SysML is written.
    expect(text.match(/sysml/gi)).toEqual(['sysml'])
    expect(text).toContain('notation="sysmlGeneral"')
    expect(text).not.toMatch(/PartDefinition|PortUsage|Specialization|mass/)
    expect(readXmi(text).root.children.map((child) => child.local)).toContain('UMLClassDiagram')
    expect(xmiFormat.parse(text)).toEqual(withoutSysml(diagram))
  })
})
