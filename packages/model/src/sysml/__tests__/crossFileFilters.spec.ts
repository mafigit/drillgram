import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addView, applyEvent, emptyWorkspace, importDiagram, sysmlDiagramOfView, sysmlFormat, validateWorkspace } from '../../index'
import { readSysmlDiagram } from '../text/index'
import { sysmlViewFiltered } from '../text/viewFiltered'
import { sysmlContextOf } from '../views'
import type { View, Workspace } from '../../index'

// #103: a filter's names found through the other SysML texts of the workspace, as their imports
// find them: a metadata def, what specializes it, its defaults, and a view def of another file.

/** Our own library: metadata defs and a view def, in a file of their own. */
const LIB = `package Lib {
    private import ScalarValues::*;
    metadata def Hazard {
        attribute level : Integer = 3;
    }
    metadata def Brake :> Hazard;
    view def HazardView {
        filter @Hazard;
    }
}
`

/** Our own model, which imports the library. */
const CAR = `package Car {
    private import Lib::*;
    part abs {
        @Brake;
    }
    part radio;
    view brakes {
        expose Car::*;
        filter @Hazard;
    }
    view high {
        expose Car::*;
        filter Hazard::level >= 2;
    }
    view typed : HazardView {
        expose Car::*;
    }
    view plain {
        expose Car::*;
    }
}
`

/** A text imported onto a view, as the app does, with the other texts of the workspace as its context. */
function importOnto(ws: Workspace, view: string, text: string): Workspace {
  const read = readSysmlDiagram(text, { context: (ws.sysmlSources ?? []).map((source) => source.text) })
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  return importDiagram(ws, view, read.diagram, pick(true), pick(false))
}

const viewNamed = (ws: Workspace, name: string): View => ws.views.find((view) => view.name === name)!
const nameOf = (ws: Workspace) => (id: string) => ws.model.objects.find((object) => object.id === id)!.name
const cards = (ws: Workspace, name: string) => Object.keys(viewNamed(ws, name).positions).map(nameOf(ws))

/** The library on the Overview, the model on a view of its own. */
function workspace(): { ws: Workspace; carView: string } {
  let ws = importOnto(emptyWorkspace(), ROOT_VIEW_ID, LIB)
  ws = addView(ws, ROOT_VIEW_ID, 'Car model', false)
  const carView = ws.views.at(-1)!.id
  return { ws: importOnto(ws, carView, CAR), carView }
}

describe('a filter’s names across the texts of the workspace', () => {
  it('reads a view’s filters alone in the file: a metadata def of another file by its last name only', () => {
    const read = readSysmlDiagram(CAR)
    const brakes = read.diagram.sysmlViews!.find((view) => view.name === 'brakes')!
    expect(brakes.exposes).toEqual([])
  })

  it('finds them through the imports of the file in the other texts: what specializes a metadata def, its default, a view def', () => {
    const { ws } = workspace()
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(cards(ws, 'brakes')).toEqual(['abs'])
    expect(cards(ws, 'high')).toEqual(['abs'])
    expect(cards(ws, 'typed')).toEqual(['abs'])
    expect(cards(ws, 'plain')).toEqual(['abs', 'radio'])
  })

  it('writes each text back byte for byte while nothing was edited', () => {
    const { ws, carView } = workspace()
    expect(sysmlFormat.serialize(sysmlDiagramOfView(ws, carView))).toBe(CAR)
    expect(sysmlContextOf(ws, ws.sysmlSources![1]!.id)).toEqual([LIB])
  })

  it('applies a filter edited in a form through the other texts too', () => {
    const { ws } = workspace()
    const view = viewNamed(ws, 'plain').id
    const change = { filters: ['@Hazard'] }
    const filtered = sysmlViewFiltered(ws, view, change)
    expect(filtered?.shown.map(nameOf(ws))).toEqual(['abs'])
    const after = applyEvent(ws, { type: 'viewSysmlSet', view, sysml: change, ...(filtered !== undefined && { filtered }) })
    expect(cards(after, 'plain')).toEqual(['abs'])
  })
})
