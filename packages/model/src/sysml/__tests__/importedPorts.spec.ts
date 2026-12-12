import { describe, expect, it } from 'vitest'
import { PORT_SIZE, ROOT_VIEW_ID, SYSML_PORTS_TOP, applyEvent, cardSize, emptyWorkspace, keptPorts, portNameOutside, portSide, portsAround, sysmlDiagramOfView, sysmlFormat, sysmlPortsHeight } from '../../index'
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

const LAPTOP = `part def Laptop {
    attribute mass : Real;
    port powerIn : ~PowerPort;
    port hdmiOut : VideoPort;
    port usbA : UsbPort;
    port usbC : UsbPort;
    port headset : UsbPort;
}
port def PowerPort;
port def VideoPort;
port def UsbPort;
`

describe('the ports of a SysML card a file places nowhere', () => {
  const ws = imported(LAPTOP)
  const view = ws.views.find((one) => one.id === ROOT_VIEW_ID)!
  const id = (name: string) => ws.model.objects.find((object) => object.name === name)!.id
  const card = { ...view.positions[id('Laptop')]!, ...cardSize(view, id('Laptop')) }
  const ports = ['powerIn', 'hdmiOut', 'usbA', 'usbC', 'headset'].map((name) => ({ name, at: view.positions[id(name)]!, size: cardSize(view, id(name)) }))

  it('stand on its left and right sides, the right first, below its name: its top and bottom are its name\'s and its open button\'s', () => {
    const sides = ports.map(({ at, size }) => portSide(card, { ...at, ...size }))
    expect(sides).toEqual(['right', 'left', 'right', 'left', 'right'])
    for (const { at } of ports) expect(at.y).toBeGreaterThanOrEqual(card.y + SYSML_PORTS_TOP - PORT_SIZE.height / 2)
  })

  it('stand apart on a card as tall as they need, each whole on it', () => {
    const tall = { x: 0, y: 0, width: 200, height: sysmlPortsHeight(5) }
    const wanted = ['a', 'b', 'c', 'd', 'e'].map((one) => ({ id: one, size: PORT_SIZE, sides: ['right', 'left'] as const }))
    const placed = [...portsAround(tall, wanted, {}, SYSML_PORTS_TOP).values()]
    const right = placed.filter((at) => at.x > 100).map((at) => at.y)
    expect(right).toHaveLength(3)
    for (const [at, y] of right.entries()) if (at > 0) expect(y - right[at - 1]!).toBeGreaterThanOrEqual(PORT_SIZE.height)
    for (const at of placed) expect(at.y + PORT_SIZE.height).toBeLessThanOrEqual(tall.height)
  })

  it('say their names outside; a UML port says it inside', () => {
    expect(portNameOutside({ sysml: { metaclass: 'PortUsage' } })).toBe(true)
    expect(portNameOutside({ uml: { metaclass: 'Port' } })).toBe(false)
    expect(portNameOutside({ uml: { metaclass: 'Port' }, sysml: { metaclass: 'PortUsage' } })).toBe(false)
  })

  it('need room on the card: a step for each two, below its name', () => {
    expect(sysmlPortsHeight(0)).toBe(0)
    expect(sysmlPortsHeight(5)).toBe(sysmlPortsHeight(6))
    expect(sysmlPortsHeight(6) - sysmlPortsHeight(4)).toBeGreaterThanOrEqual(PORT_SIZE.height)
  })
})
