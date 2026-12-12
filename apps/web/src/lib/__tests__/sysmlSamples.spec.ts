import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validateDiagram } from '@drillgram/model'
import { parseSysml, printSysml, readSysmlDiagram, readSysmlLayout } from '@drillgram/model/sysml-text'
import { rewrittenSysml, SYSML_ROUND_TRIPS, writtenSysmlSamples } from '../../../../../packages/model/src/sysml/testing/sysmlSamples'

// The SysML v2 texts of our own that the pilot implementation reads in the official examples check
// (SysML 10/10, deploy/sysml-check): written with the model's API, and read in then rewritten with
// the text editor. Each reads with our parser, prints back byte for byte, imports, and keeps its
// layout; with DRILLGRAM_SYSML_SAMPLES set to a folder they are written there for the pilot.
// Here rather than in the model, whose types know no Node: it writes files.

const SAMPLES = [
  ...writtenSysmlSamples(),
  ...SYSML_ROUND_TRIPS.map((one) => ({ name: one.name, text: one.text })),
  ...SYSML_ROUND_TRIPS.map((one) => ({ name: `${one.name}-rewritten`, text: rewrittenSysml(one.text) })),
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

  it('writes the layout of every named box on the view of its owner when it rewrites', () => {
    const text = SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-vehicles')!.text
    const layout = readSysmlLayout(parseSysml(rewrittenSysml(text)))
    expect(layout.map((view) => view.view)).toEqual(['Overview', 'Vehicles', 'Vehicles::Vehicle', 'Vehicles::car', 'Power'])
    expect(layout[0]!.boxes.map((box) => box.element)).toEqual(['Vehicles', 'Power'])
  })
})
