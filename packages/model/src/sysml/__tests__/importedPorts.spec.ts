import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, keptPorts, sysmlDiagramOfView, sysmlFormat } from '../../index'
import { readSysmlDiagram } from '../text/index'
import type { Workspace } from '../../index'

// A port of a port on the frame of the view inside its box (SysML 4/10, J109): imported as the app
// imports it, through the event `diagramImported`, it stays where the import put it, and the text
// comes back byte for byte. Found on the Release's PartTest (#98): the ports crept 40 px to the
// right on every change, and the export wrote a layout nobody had made.

const PUMP = `part def Pump {
    port inlet : ~Flow {
        port pressure;
        port temperature;
    }
}
port def Flow;
`

/** The text imported as the app does: one `diagramImported` event, the file's places on top and inside. */
function imported(text: string): Workspace {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  return applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read.diagram, places: pick(true), inside: pick(false) })
}

describe('ports of a port on a frame, imported', () => {
  it('stay where they are after every change: keeping the ports moves none of them', () => {
    const ws = imported(PUMP)
    expect(keptPorts(ws)).toBe(ws)
  })

  it('export byte for byte, unedited', () => {
    expect(sysmlFormat.serialize(sysmlDiagramOfView(imported(PUMP), ROOT_VIEW_ID))).toBe(PUMP)
  })
})
