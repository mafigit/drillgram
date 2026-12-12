import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, SYSML_RULES, checkWorkspace, emptyWorkspace, importDiagram } from '../../index'
import { readSysmlDiagram } from '../text/index'
import type { Workspace } from '../../index'

// `sysml.flow-item`: what a flow carries (`flow of Fuel`) and the flow def it is typed by are names
// the model keeps as written (SysML 4/10). The hint says where such a name resolves to nothing in
// the workspace, where the type is no flow def, and where the item fits none of the items the port
// at an end declares (its port def's), where that can be told. Said, never refused.

/** A tank and an engine whose ports declare fuel; a cooler whose port declares nothing. */
const plant = (flows: string) => `package P {
    item def Fuel;
    item def Diesel :> Fuel;
    item def Water;
    flow def FuelFlow;
    part def Pump;
    port def FuelPort {
        out item fuel : Fuel;
    }
    port def Plain;
    part def Rig {
        part tank {
            out port fuelOut : FuelPort;
        }
        part engine {
            in port fuelIn : ~FuelPort;
        }
        part cooler {
            port coolant : Plain;
        }
${flows}
    }
}
`

const workspaceOf = (text: string): Workspace => importDiagram(emptyWorkspace(), ROOT_VIEW_ID, readSysmlDiagram(text).diagram)
const flowHints = (flows: string) => checkWorkspace(workspaceOf(plant(flows))).filter((hint) => hint.rule === 'sysml.flow-item').map((hint) => hint.message)

describe('the item and the type of a flow checked against the model', () => {
  it('is among the rules of SysML', () => {
    expect(SYSML_RULES.rules.length).toBeGreaterThan(0)
    expect(flowHints('        flow of Fule from tank.fuelOut to engine.fuelIn;')).toHaveLength(1)
  })

  it('says nothing of a flow whose item and type are found and fit its ports', () => {
    expect(flowHints(`        flow of Fuel from tank.fuelOut to engine.fuelIn;
        flow f : FuelFlow of fuel : Fuel from tank.fuelOut to engine.fuelIn;
        flow of Diesel from tank.fuelOut to engine.fuelIn;
        flow of Water from tank to engine;
        flow of Water from cooler.coolant to tank;
        flow of ISQ::MassValue from tank to engine;
        flow from tank.fuelOut to engine.fuelIn;
        connection hose connect tank.fuelOut to engine.fuelIn {
            flow of Fuel from source.self to target.self;
            message of Water from target to source;
        }`)).toEqual([])
  })

  it('says an item or a flow def that names nothing in the workspace', () => {
    expect(flowHints(`        flow of Fule from tank to engine;
        flow f : FuelFlo of Water from tank to engine;
        flow of w : Watr from tank to engine;`)).toEqual([
      "Flow 'tank' to 'engine' carries 'Fule', which is not found: nothing in the workspace has that name",
      "Flow 'tank' to 'engine' is typed by 'FuelFlo', which is not found: nothing in the workspace has that name",
      "Flow 'tank' to 'engine' carries 'Watr', which is not found: nothing in the workspace has that name",
    ])
  })

  it('says a flow typed by what is no flow def', () => {
    expect(flowHints('        flow f : Pump of Water from tank to engine;')).toEqual([
      "Flow 'tank' to 'engine' is typed by Part def 'Pump', which is no flow def: a flow is typed by a flow def",
    ])
  })

  it('says an item that fits none of the items a port at an end declares, at each such end', () => {
    expect(flowHints('        flow of Water from tank.fuelOut to engine.fuelIn;')).toEqual([
      "Flow 'fuelOut' to 'fuelIn' carries 'Water', which fits no item of Port 'fuelOut' : FuelPort, which declares 'fuel : Fuel'",
      "Flow 'fuelOut' to 'fuelIn' carries 'Water', which fits no item of Port 'fuelIn' : ~FuelPort, which declares 'fuel : Fuel'",
    ])
    // A port that declares no items, or an end past the port (its chain goes on), is not judged.
    expect(flowHints('        flow of Water from cooler.coolant to engine.fuelIn.fuel;')).toEqual([])
  })

  it('checks the flows and messages a connection carries the same way, each by its place on the line', () => {
    expect(flowHints(`        connection hose connect tank.fuelOut to engine.fuelIn {
            flow of Fuel from source.self to target.self;
            flow : Pump of Water from source.self to target.self;
            message of Pnig from target to source;
        }`)).toEqual([
      "Flow 2 on Connection 'fuelOut' to 'fuelIn' is typed by Part def 'Pump', which is no flow def: a flow is typed by a flow def",
      "Flow 2 on Connection 'fuelOut' to 'fuelIn' carries 'Water', which fits no item of Port 'fuelOut' : FuelPort, which declares 'fuel : Fuel'",
      "Flow 2 on Connection 'fuelOut' to 'fuelIn' carries 'Water', which fits no item of Port 'fuelIn' : ~FuelPort, which declares 'fuel : Fuel'",
      "Message 3 on Connection 'fuelOut' to 'fuelIn' carries 'Pnig', which is not found: nothing in the workspace has that name",
    ])
  })
})
