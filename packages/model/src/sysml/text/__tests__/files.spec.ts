import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { readSysmlDiagram, readSysmlFiles, SysmlSyntaxError, sysmlProblemText } from '../index'
import { isSysmlFileName, sysmlFileOrder, sysmlSourceProblem } from '../../../index'

// A folder of SysML v2 files read as one model (J150): each file's packages are global, so a name of
// one file is found in another, as a tool that reads the folder finds it. Our own small examples.

const VEHICLE = 'private import Ports::*;\npart def Vehicle {\n    port fuel : FuelPort;\n}\n'
const SPORTS_CAR = 'part def SportsCar :> Vehicle;\n'
const PORTS = 'package Ports {\n    port def FuelPort;\n}\n'

describe('readSysmlFiles', () => {
  it('reads the files as one text, in the order of their names, a name of one file found in another', () => {
    const read = readSysmlFiles([
      { name: 'garage/ports/Ports.sysml', text: PORTS },
      { name: 'garage/cars/SportsCar.sysml', text: SPORTS_CAR },
      { name: 'garage/Vehicle.sysml', text: VEHICLE },
    ])
    const { elements, relationships, sysmlSource } = read.diagram
    expect(elements.map((element) => element.name)).toEqual(['Vehicle', 'fuel', 'SportsCar', 'Ports', 'FuelPort'])
    // The specialization runs to the part def of the other file: in one file alone it draws nothing.
    const id = (name: string) => elements.find((element) => element.name === name)!.id
    expect(relationships).toEqual([expect.objectContaining({ from: id('SportsCar'), to: id('Vehicle'), sysml: { metaclass: 'Specialization' } })])
    expect(readSysmlDiagram(SPORTS_CAR).diagram.relationships).toEqual([])
    // The text is the files one after the other; each file says where it starts in it.
    expect(sysmlSource!.text).toBe(VEHICLE + SPORTS_CAR + PORTS)
    expect(sysmlSource!.files).toEqual([
      { name: 'garage/Vehicle.sysml', start: 0 },
      { name: 'garage/cars/SportsCar.sysml', start: VEHICLE.length },
      { name: 'garage/ports/Ports.sysml', start: VEHICLE.length + SPORTS_CAR.length },
    ])
  })

  it('puts a line break between two files where the first ends without one', () => {
    const read = readSysmlFiles([{ name: 'a.sysml', text: 'part def A; // the first' }, { name: 'b.sysml', text: 'part def B;' }])
    expect(read.diagram.sysmlSource!.text).toBe('part def A; // the first\npart def B;')
    expect(read.diagram.sysmlSource!.files).toEqual([{ name: 'a.sysml', start: 0 }, { name: 'b.sysml', start: 25 }])
    expect(read.diagram.elements.map((element) => element.name)).toEqual(['A', 'B'])
  })

  it('names the file that does not read, with its line and column in that file', () => {
    const files = [{ name: 'a.sysml', text: PORTS }, { name: 'parts/b.sysml', text: 'package P {\n    part x : ;\n}\n' }]
    expect(() => readSysmlFiles(files)).toThrow(SysmlSyntaxError)
    try {
      readSysmlFiles(files)
    } catch (error) {
      expect(error).toMatchObject({ file: 'parts/b.sysml', line: 2, column: 14 })
      expect(sysmlProblemText(error as SysmlSyntaxError)).toMatch(/^parts\/b\.sysml, line 2, column 14: /)
    }
  })

  it('blames the file left open, not the last one, where the text together ends without its brace', () => {
    // Read together, the open package takes in the next file and the text ends in the last one.
    const files = [{ name: 'a.sysml', text: 'package A {\n    part def X;\n' }, { name: 'b.sysml', text: 'package B {\n    part def Y;\n}\n' }]
    try {
      readSysmlFiles(files)
      expect.unreachable()
    } catch (error) {
      expect(error).toMatchObject({ file: 'a.sysml' })
    }
  })

  it('refuses no files at all, in words', () => {
    expect(() => readSysmlFiles([])).toThrow('There is no .sysml file to import.')
  })

  it('reads one file as the text alone reads, but the file names it', () => {
    const alone = readSysmlDiagram(VEHICLE)
    const one = readSysmlFiles([{ name: 'Vehicle.sysml', text: VEHICLE }])
    expect(one.diagram.elements).toEqual(alone.diagram.elements)
    expect(one.diagram.sysmlSource).toEqual({ ...alone.diagram.sysmlSource, files: [{ name: 'Vehicle.sysml', start: 0 }] })
  })

  // Files that read alone, and one that does not, in any order: the error is the broken file's own,
  // where it says it alone, whatever comes before it or after it.
  it('says the broken file and its own line and column, among any files around it', () => {
    const good = fc.constantFrom(VEHICLE, SPORTS_CAR, PORTS, 'part def Z; // no break at the end', 'package Q {\n    /* a comment */\n    attribute def T;\n}\n')
    const bad = fc.constantFrom('part def A {\n', 'package P {\n    part x : ;\n}\n', 'part def B :> ;', '/* never closed', 'package R {\n    part def S {\n}\n')
    fc.assert(
      fc.property(fc.array(good, { maxLength: 4 }), bad, fc.nat(), (others, broken, at) => {
        const named: { name: string; text: string }[] = others.map((text, n) => ({ name: `f${n}.sysml`, text }))
        named.splice(at % (named.length + 1), 0, { name: 'broken.sysml', text: broken })
        let alone: SysmlSyntaxError | undefined
        try {
          readSysmlDiagram(broken)
        } catch (error) {
          alone = error as SysmlSyntaxError
        }
        try {
          readSysmlFiles(named)
        } catch (error) {
          expect(error).toMatchObject({ file: 'broken.sysml', line: alone!.line, column: alone!.column, message: alone!.message })
          return
        }
        expect.unreachable()
      }),
    )
  })
})

describe('the files of a folder', () => {
  it('takes .sysml files, none in a hidden folder', () => {
    expect(['a.sysml', 'm/B.SYSML', 'README.md', 'a.sysml.bak', '.git/x.sysml', 'm/.hidden.sysml', 'lib.kerml'].filter(isSysmlFileName)).toEqual(['a.sysml', 'm/B.SYSML'])
  })

  it('orders them by their names, as written, the same everywhere', () => {
    expect(['garage/ports/Ports.sysml', 'garage/cars/SportsCar.sysml', 'garage/Vehicle.sysml', 'garage/a.sysml'].sort(sysmlFileOrder)).toEqual([
      'garage/Vehicle.sysml',
      'garage/a.sysml',
      'garage/cars/SportsCar.sysml',
      'garage/ports/Ports.sysml',
    ])
  })

  it('keeps where each file starts as part of the text the workspace keeps, checked for its form', () => {
    const source = { id: 's1', text: 'part def A;\npart def B;\n' }
    expect(sysmlSourceProblem({ ...source, files: [{ name: 'a.sysml', start: 0 }, { name: 'b.sysml', start: 12 }] })).toBeUndefined()
    expect(sysmlSourceProblem({ ...source, files: 'a.sysml' })).toBe('the SysML text s1 has files that are no list of names and starts')
    expect(sysmlSourceProblem({ ...source, files: [{ name: '', start: 0 }] })).toBe('the SysML text s1 has files that are no list of names and starts')
    expect(sysmlSourceProblem({ ...source, files: [{ name: 'a.sysml', start: 1 }] })).toBe('the SysML text s1 has files that do not start at its start, one after the other, within it')
    expect(sysmlSourceProblem({ ...source, files: [{ name: 'a.sysml', start: 0 }, { name: 'b.sysml', start: 40 }] })).toBe('the SysML text s1 has files that do not start at its start, one after the other, within it')
    expect(sysmlSourceProblem({ ...source, files: [{ name: 'a.sysml', start: 0 }, { name: 'b.sysml', start: 12 }, { name: 'c.sysml', start: 5 }] })).toBe('the SysML text s1 has files that do not start at its start, one after the other, within it')
    // An empty file starts where the next one does.
    expect(sysmlSourceProblem({ ...source, files: [{ name: 'a.sysml', start: 0 }, { name: 'empty.sysml', start: 12 }, { name: 'b.sysml', start: 12 }] })).toBeUndefined()
  })
})
