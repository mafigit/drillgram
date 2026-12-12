import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, checkWorkspace, emptyWorkspace, importDiagram, moveInto, renameObject } from '../../index'
import { readSysmlDiagram } from '../text/index'
import type { Workspace } from '../../index'

// `sysml.connection-chain`: a connection's end, written as a chain (`car.engine.fuelIn`), whose
// later step no longer leads to the box of its name, which moved out of what the step before is.
// The SysML v2 text cuts that end after the last step that still finds its element (exportNames.ts);
// the hint says so on the line before it is exported. Said, never refused.

const CHAIN = `package P {
    part def Vehicle;
    part def Engine {
        port fuelIn;
    }
    part def Powertrain;
    part def Car :> Vehicle {
        part powertrain : Powertrain;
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
    }
}
`
const imported = (): Workspace => importDiagram(emptyWorkspace(), ROOT_VIEW_ID, readSysmlDiagram(CHAIN).diagram)
const id = (ws: Workspace, name: string) => ws.model.objects.find((object) => object.name === name)!.id
const moved = (into: string) => {
  const ws = imported()
  return moveInto(ws, id(ws, 'engine'), id(ws, into))
}
const chainHints = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.rule === 'sysml.connection-chain')

describe('a connection whose chain no longer leads to a box that moved', () => {
  it('gets a hint on its line, saying the text cuts its end', () => {
    const ws = moved('Chassis')
    const hints = chainHints(ws)
    const line = ws.model.connections.find((connection) => connection.sysml?.metaclass === 'ConnectionUsage')!
    expect(hints.map((hint) => [hint.severity, hint.element])).toEqual([['warning', { kind: 'connection', id: line.id }]])
    expect(hints[0]!.message).toBe(
      "Connection 'tank' to 'car' ends at car.engine.fuelIn, but Part 'engine' no longer stands in what Part 'car' is: it moved to Part def 'Chassis'. SysML v2 text cuts the end to car",
    )
  })

  it('gets none where it still leads there: unedited, moved into a supertype, or into the type of one of its features', () => {
    for (const ws of [imported(), moved('Vehicle'), moved('Powertrain')]) expect(chainHints(ws)).toEqual([])
  })

  it('gets none where the box was renamed: the text follows the rename', () => {
    const ws = imported()
    expect(chainHints(renameObject(ws, id(ws, 'engine'), 'motor'))).toEqual([])
  })
})
