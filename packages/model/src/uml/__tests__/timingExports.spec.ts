import { describe, expect, it } from 'vitest'
import { DiagramFormatError, d2Format, mermaidFormat, mermaidSequenceFormat, plantumlFormat, sequenceDiagramAsD2 } from '../../index'
import { TIMED } from '../testing/xmiDiagrams'

// Issue #38: neither Mermaid nor D2 has a timing diagram (J115). A timing view is not written as
// the sequence diagram of its interaction there: the export says so, and names the format that has one.

function refusal(write: () => unknown): string {
  try {
    write()
  } catch (error) {
    expect(error).toBeInstanceOf(DiagramFormatError)
    return (error as Error).message
  }
  throw new Error('expected a refusal')
}

describe('a timing diagram in Mermaid and D2 (issue #38)', () => {
  it('is refused by Mermaid in words that name PlantUML', () => {
    expect(refusal(() => mermaidSequenceFormat.serialize(TIMED))).toBe('Mermaid has no timing diagram: export it as PlantUML')
    expect(refusal(() => mermaidFormat.serialize(TIMED))).toBe('Mermaid has no timing diagram: export it as PlantUML')
  })

  it('is refused by D2 in words that name PlantUML', () => {
    expect(refusal(() => sequenceDiagramAsD2(TIMED))).toBe('D2 has no timing diagram: export it as PlantUML')
    expect(refusal(() => d2Format.serialize(TIMED))).toBe('D2 has no timing diagram: export it as PlantUML')
  })

  it('is still written by PlantUML, and its sequence diagram by Mermaid and D2', () => {
    expect(plantumlFormat.serialize(TIMED)).toContain('concise "Shop" as shop')
    const sequence = { ...TIMED, notation: 'umlSequence' as const }
    expect(mermaidSequenceFormat.serialize(sequence)).toContain('sequenceDiagram')
    expect(sequenceDiagramAsD2(sequence)).toContain('shape: sequence_diagram')
  })
})
