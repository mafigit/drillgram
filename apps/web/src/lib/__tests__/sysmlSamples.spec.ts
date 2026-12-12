import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validateDiagram } from '@drillgram/model'
import { parseSysml, printSysml, readSysmlDiagram, readSysmlLayout, sysmlFormat } from '@drillgram/model/sysml-text'
import { exportedSysmlSamples, rewrittenSysml, SYSML_ROUND_TRIPS, writtenSysmlSamples } from '../../../../../packages/model/src/sysml/testing/sysmlSamples'

// The SysML v2 texts of our own that the pilot implementation reads in the official examples check
// (SysML 10/10, deploy/sysml-check): written with the model's API, read in then rewritten with
// the text editor, and written by the export (SysML 3/10): a drawn diagram fresh, a round trip edited. Each reads with our parser, prints back byte for byte, imports, and keeps its
// layout; with DRILLGRAM_SYSML_SAMPLES set to a folder they are written there for the pilot.
// Here rather than in the model, whose types know no Node: it writes files.

const SAMPLES = [
  ...writtenSysmlSamples(),
  ...SYSML_ROUND_TRIPS.map((one) => ({ name: one.name, text: one.text })),
  ...SYSML_ROUND_TRIPS.map((one) => ({ name: `${one.name}-rewritten`, text: rewrittenSysml(one.text) })),
  ...exportedSysmlSamples(),
]

describe('the SysML v2 samples the pilot implementation reads (SysML 10/10)', () => {
  it.each(SAMPLES.map((one) => [one.name, one.text]))('%s reads, prints back and imports', (name, text) => {
    const document = parseSysml(text)
    expect(printSysml(document.root)).toBe(text)
    expect(() => validateDiagram(readSysmlDiagram(text).diagram)).not.toThrow()
    const folder = process.env.DRILLGRAM_SYSML_SAMPLES
    if (folder) {
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, `${name}.sysml`), text)
    }
  })

  it('gives each round trip back byte for byte when it is imported and exported unedited (SysML 3/10)', () => {
    for (const one of SYSML_ROUND_TRIPS) expect(sysmlFormat.serialize(sysmlFormat.parse(one.text)), one.name).toBe(one.text)
  })

  it('exports an edited round trip with the rename followed and the layout at the end (SysML 3/10)', () => {
    const exported = exportedSysmlSamples().find((one) => one.name === 'round-trip-vehicles-exported')!.text
    expect(exported).toContain("abstract part def 'Renamed Vehicle' {")
    expect(exported).toContain("part def SportsCar :> 'Renamed Vehicle';")
    expect(exported).toContain("part def 'Added By Export' :> 'Renamed Vehicle' {")
    expect(readSysmlLayout(parseSysml(exported))[0]!.view).toBe('Overview')
  })

  it('exports a moved box with the names that point to it following it (SysML 3/10, #95)', () => {
    const moved = exportedSysmlSamples().find((one) => one.name === 'round-trip-vehicles-moved')!.text
    expect(moved).toContain('        part engine : Power::Engine[0..1];')
    expect(moved).toContain('    dependency Needs from Power::Engine to Fuel;')
    expect(moved).toContain("    abstract part def <V> Vehicle {")
    expect(moved).toContain('        port charge : FuelPort;')
    const document = parseSysml(moved)
    expect(document.find('Power::Engine')?.metaclass).toBe('PartDefinition')
  })

  it('writes the layout of every named box on the view of its owner when it rewrites', () => {
    const text = SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-vehicles')!.text
    const layout = readSysmlLayout(parseSysml(rewrittenSysml(text)))
    expect(layout.map((view) => view.view)).toEqual(['Overview', 'Vehicles', 'Vehicles::Vehicle', 'Vehicles::car', 'Power'])
    expect(layout[0]!.boxes.map((box) => box.element)).toEqual(['Vehicles', 'Power'])
  })
})
