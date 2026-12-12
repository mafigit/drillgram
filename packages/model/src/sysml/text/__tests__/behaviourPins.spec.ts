import { describe, expect, it } from 'vitest'
import { readSysmlDiagram } from '../index'
import { sysmlFormat } from '../../format'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, isPort, keptPorts, portSize, sysmlDiagramOfView, sysmlElementProblem, tidySysmlElement, validateDiagram } from '../../../index'
import type { Diagram, DiagramElement, Relationship, Workspace } from '../../../index'

// SysML 6/10's gaps (#98): an action's parameter is a pin, a box on its action's border as a port
// is on a part's, and a flow of items between parameters (`flow of Fuel from a.out to b.in`) runs
// to the pins themselves. A parameter drawn as a row of the compartment "parameters" stays one: the
// package at the end of the text says so (`DiagramRow`), as it says it of a port's row.

const BREW = `item def Water;
action def Brew {
    in item water : Water;
    out item coffee : Coffee;
    action heat {
        in item cold : Water;
        out item hot : Water;
    }
    action pour {
        in item hot : Water;
    }
    flow of Water from heat.hot to pour.hot;
}
`

/** A box's names from the top: `Brew::heat::hot`. */
function pathOf(diagram: Diagram, id: string): string {
  const byId = new Map(diagram.elements.map((element) => [element.id, element]))
  const names: string[] = []
  for (let at: DiagramElement | undefined = byId.get(id); at !== undefined; at = at.inside === undefined ? undefined : byId.get(at.inside)) names.unshift(at.name)
  return names.join('::')
}
const element = (diagram: Diagram, path: string) => {
  const found = diagram.elements.find((one) => pathOf(diagram, one.id) === path)
  if (found === undefined) throw new Error(`no ${path}`)
  return found
}
const linesOf = (diagram: Diagram) => diagram.relationships.map((line: Relationship) => `${line.sysml?.metaclass} ${pathOf(diagram, line.from)} -> ${pathOf(diagram, line.to)}`)

/** The text imported as the app does: one `diagramImported` event, the file's places on top and inside. */
function imported(text: string): Workspace {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((one) => one.inside === undefined).map((one) => one.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  return applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read.diagram, places: pick(true), inside: pick(false) })
}

describe('a parameter of an action', () => {
  it('is a pin: a part of an item or an attribute usage that the model takes for a port', () => {
    expect(tidySysmlElement({ metaclass: 'ItemUsage', direction: 'in', isParameter: true })).toEqual({ metaclass: 'ItemUsage', direction: 'in', isParameter: true })
    expect(tidySysmlElement({ metaclass: 'AttributeUsage', direction: 'out', isParameter: true })).toEqual({ metaclass: 'AttributeUsage', direction: 'out', isParameter: true })
    expect(tidySysmlElement({ metaclass: 'PartUsage', isParameter: true })).toEqual({ metaclass: 'PartUsage' })
    expect(sysmlElementProblem({ metaclass: 'PartUsage', isParameter: true })).toBe('only an attribute usage or an item usage is a parameter')
    expect(sysmlElementProblem({ metaclass: 'ItemUsage', isParameter: 'yes' })).toBe("its isParameter is not true")
    expect(isPort({ sysml: { metaclass: 'ItemUsage', isParameter: true } })).toBe(true)
    expect(isPort({ sysml: { metaclass: 'ItemUsage' } })).toBe(false)
    expect(portSize(undefined, { metaclass: 'ItemUsage', isParameter: true })).toEqual({ width: 24, height: 24 })
  })

  it('is imported as a pin inside its action, with its direction and type, and the flow runs between the pins', () => {
    const { diagram, kept } = readSysmlDiagram(BREW)
    expect(() => validateDiagram(diagram)).not.toThrow()
    expect(kept).toBe(0)
    expect(element(diagram, 'Brew').sysml?.parameters).toBeUndefined()
    expect(element(diagram, 'Brew::water').sysml).toMatchObject({ metaclass: 'ItemUsage', direction: 'in', type: 'Water', isParameter: true })
    expect(element(diagram, 'Brew::heat::hot').sysml).toMatchObject({ metaclass: 'ItemUsage', direction: 'out', type: 'Water', isParameter: true })
    expect(linesOf(diagram)).toEqual(['FlowUsage Brew::heat::hot -> Brew::pour::hot'])
    expect(diagram.relationships[0]!.sysml).toMatchObject({ sourceChain: 'heat.hot', targetChain: 'pour.hot', item: 'Water' })
    expect(sysmlFormat.serialize(sysmlFormat.parse(BREW))).toBe(BREW)
  })

  it('stands on its action’s border on every view, and the text comes back byte for byte through the app’s import', () => {
    const ws = imported(BREW)
    const root = ws.views.find((view) => view.id === ROOT_VIEW_ID)!
    const brew = ws.model.objects.find((object) => object.name === 'Brew')!
    const water = ws.model.objects.find((object) => object.name === 'water' && object.parent === brew.id)!
    expect(root.attached?.[water.id]).toBe(brew.id)
    expect(keptPorts(ws)).toBe(ws)
    expect(sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))).toBe(BREW)
  })

  it('is written where it was when renamed, and a new one after the last parameter', () => {
    const diagram = sysmlFormat.parse(BREW)
    element(diagram, 'Brew::coffee').name = 'espresso'
    diagram.elements.push({ id: 'p', kind: 'box', name: 'cup', inside: element(diagram, 'Brew').id, sysml: { metaclass: 'ItemUsage', direction: 'in', type: 'Cup', isParameter: true } })
    const text = sysmlFormat.serialize(diagram)
    expect(text.slice(0, text.indexOf('    action heat'))).toBe('item def Water;\naction def Brew {\n    in item water : Water;\n    out item espresso : Coffee;\n    in item cup : Cup;\n')
  })

  it('is written fresh as a directed item, a flow between pins by its chains, and reads back the same', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlActionFlow',
      elements: [
        { id: 'a', kind: 'box', name: 'Brew', sysml: { metaclass: 'ActionDefinition' } },
        { id: 'h', kind: 'box', name: 'heat', inside: 'a', sysml: { metaclass: 'ActionUsage' } },
        { id: 'ho', kind: 'box', name: 'hot', inside: 'h', sysml: { metaclass: 'ItemUsage', direction: 'out', type: 'Water', isParameter: true } },
        { id: 'p', kind: 'box', name: 'pour', inside: 'a', sysml: { metaclass: 'ActionUsage' } },
        { id: 'pi', kind: 'box', name: 'hot', inside: 'p', sysml: { metaclass: 'AttributeUsage', direction: 'in', isParameter: true } },
      ],
      relationships: [{ from: 'ho', to: 'pi', sysml: { metaclass: 'FlowUsage', item: 'Water' } }],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text.startsWith(`action def Brew {
    action heat {
        out item hot : Water;
    }
    action pour {
        in attribute hot;
    }
    flow of Water from heat.hot to pour.hot;
}
`)).toBe(true)
    const back = sysmlFormat.parse(text)
    expect(linesOf(back)).toEqual(['FlowUsage Brew::heat::hot -> Brew::pour::hot'])
    expect(element(back, 'Brew::pour::hot').sysml).toEqual({ metaclass: 'AttributeUsage', direction: 'in', isParameter: true })
  })

  it('drawn as a row of the compartment "parameters" stays a row: the package at the end says so', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlActionFlow',
      elements: [{ id: 'a', kind: 'box', name: 'Brew', sysml: { metaclass: 'ActionDefinition', parameters: [{ name: 'water', type: 'Water', direction: 'in' }] } }],
      relationships: [],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text).toContain('    in item water : Water;\n')
    expect(text).toMatch(/element = "Brew::water";\s*compartment = "parameters";/)
    const back = sysmlFormat.parse(text)
    expect(element(back, 'Brew').sysml?.parameters).toEqual([{ name: 'water', type: 'Water', direction: 'in' }])
    expect(back.elements).toHaveLength(1)
    expect(sysmlFormat.serialize(back)).toBe(text)
  })
})
