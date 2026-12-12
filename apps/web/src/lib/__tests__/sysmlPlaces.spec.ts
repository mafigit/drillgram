import { describe, expect, it } from 'vitest'
import { readSysmlDiagram } from '@drillgram/model/sysml-text'
import { sysmlPortsHeight } from '@drillgram/model'
import { sysmlPlaces } from '../sysmlPlaces'
import type { SysmlArrange } from '../sysmlPlaces'

// Where the boxes of an imported SysML v2 text go (J141): the places of its layout annotation, and
// the rest of each view arranged by the layout engine, beside them.

const TEXT = `package Vehicles {
    part def Vehicle {
        port fuel : FuelPort;
        part engine : Engine;
        part wheel : Wheel;
    }
    part def Engine;
    part def SportsCar :> Vehicle;
    part def Wheel;
    port def FuelPort;
}
package Power {
    part def Battery;
}
`

/** A layout engine of the test's own: the cards in a row, 40 apart, in the order asked; what it was asked is noted. */
function rowEngine() {
  const asked: { cards: string[]; lines: string[] }[] = []
  const arrange: SysmlArrange = async (cards, lines) => {
    asked.push({ cards: cards.map((card) => card.id), lines: lines.map((line) => `${line.from}>${line.to}`) })
    let x = 0
    return cards.map((card) => {
      const at = { ...card, x, y: 0 }
      x += card.width + 40
      return at
    })
  }
  return { arrange, asked }
}

const size = () => ({ width: 200, height: 100 })

/** A part def with more ports than a card's side holds at its first size, beside one with one port. */
const PORTED = `package Office {
    part def Laptop {
        port powerIn : ~PowerPort;
        port hdmiOut : VideoPort;
        port usbA : UsbPort;
        port usbC : UsbPort;
        port headset : UsbPort;
    }
    part def Desk {
        port powerOut : PowerPort;
    }
    port def PowerPort;
    port def VideoPort;
    port def UsbPort;
}
`

const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe('the places of an imported SysML v2 text', () => {
  it('arranges each view with the layout engine, its cards and the lines between what is in them; ports stay on their boxes', async () => {
    const { diagram } = readSysmlDiagram(TEXT)
    const id = (name: string) => diagram.elements.find((element) => element.name === name)!.id
    const { arrange, asked } = rowEngine()
    const places = await sysmlPlaces(diagram, {}, size, arrange)
    expect(asked).toEqual([
      { cards: [id('Vehicles'), id('Power')], lines: [] },
      { cards: [id('Vehicle'), id('Engine'), id('SportsCar'), id('Wheel'), id('FuelPort')], lines: [`${id('SportsCar')}>${id('Vehicle')}`] },
      { cards: [id('engine'), id('wheel')], lines: [] },
    ])
    expect(Object.keys(places).sort()).toEqual(diagram.elements.filter((element) => element.name !== 'fuel').map((element) => element.id).sort())
    // A view of one card is not arranged: the card stands at the start.
    expect(places[id('Battery')]).toEqual({ x: 40, y: 40, width: 200, height: 100 })
    // Vehicle's port stands on its side below its name: the card is as tall as that needs.
    expect(places[id('Vehicle')]).toEqual({ x: 40, y: 40, width: 200, height: sysmlPortsHeight(1) })
  })

  it('keeps the places the file gives and arranges the rest beside them, on none of them', async () => {
    const { diagram } = readSysmlDiagram(TEXT)
    const id = (name: string) => diagram.elements.find((element) => element.name === name)!.id
    const { arrange, asked } = rowEngine()
    const given = { [id('Engine')]: { x: 100, y: 80, width: 300, height: 140 }, [id('Vehicle')]: { x: 500, y: 400, width: 220, height: 160 } }
    const places = await sysmlPlaces(diagram, given, size, arrange)
    expect(places[id('Engine')]).toEqual({ x: 100, y: 80, width: 300, height: 140 })
    expect(places[id('Vehicle')]).toEqual({ x: 500, y: 400, width: 220, height: 160 })
    expect(asked[1]).toEqual({ cards: [id('SportsCar'), id('Wheel'), id('FuelPort')], lines: [] })
    const level = ['Engine', 'Vehicle', 'SportsCar', 'Wheel', 'FuelPort'].map((name) => places[id(name)]!)
    for (const [at, a] of level.entries()) for (const b of level.slice(at + 1)) expect(overlap(a, b)).toBe(false)
  })

  it('gives a card the size it needs when the file gives a smaller one', async () => {
    const { diagram } = readSysmlDiagram('part def Engine;\npart def Wheel;\n')
    const id = (name: string) => diagram.elements.find((element) => element.name === name)!.id
    const places = await sysmlPlaces(diagram, { [id('Engine')]: { x: 0, y: 0, width: 50, height: 20 } }, size, rowEngine().arrange)
    expect(places[id('Engine')]).toEqual({ x: 0, y: 0, width: 200, height: 100 })
  })

  it('makes a card with ports as tall as they need on its sides, below its name', async () => {
    const { diagram } = readSysmlDiagram(PORTED)
    const id = (name: string) => diagram.elements.find((element) => element.name === name)!.id
    const places = await sysmlPlaces(diagram, {}, size, rowEngine().arrange)
    expect(places[id('Laptop')]!.height).toBe(sysmlPortsHeight(5))
    // A card the file places is as tall as its ports need too.
    const given = await sysmlPlaces(diagram, { [id('Laptop')]: { x: 0, y: 0, width: 240, height: 120 } }, size, rowEngine().arrange)
    expect(given[id('Laptop')]).toEqual({ x: 0, y: 0, width: 240, height: sysmlPortsHeight(5) })
  })

  it('keeps room beside a card for its ports\' names, outside it: the layout engine is asked with it, and the cards stand that far apart', async () => {
    const { diagram } = readSysmlDiagram(PORTED)
    const id = (name: string) => diagram.elements.find((element) => element.name === name)!.id
    const widths: Record<string, number> = {}
    const { arrange } = rowEngine()
    const places = await sysmlPlaces(diagram, {}, size, async (cards, lines) => {
      for (const card of cards) widths[card.id] = card.width
      return arrange(cards, lines)
    })
    // The longest name, "powerIn : ~PowerPort", on either side; the port defs have none.
    expect(widths[id('Laptop')]).toBeGreaterThan(200 + 2 * 100)
    expect(widths[id('PowerPort')]).toBe(200)
    const [laptop, desk] = [places[id('Laptop')]!, places[id('Desk')]!]
    expect(laptop.width).toBe(200)
    expect(desk.x - (laptop.x + laptop.width)).toBeGreaterThan(100)
  })
})
