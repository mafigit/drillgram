import { describe, expect, it } from 'vitest'
import { FORMAT_NAMES } from '../formatNames'
import { IMPORT_FORMATS } from '../importFormats'

// What "Import" offers of other tools (J162): the menu's list, which the core has as well, for the
// native apps (packages/core/js/__tests__/importRules.spec.ts holds the two to each other).
describe('the formats the import offers', () => {
  it('has every format there is once, in the menu’s order and by its reader’s name', () => {
    expect(IMPORT_FORMATS.map(({ id, name }) => ({ id, name }))).toEqual(Object.values(FORMAT_NAMES))
  })

  it('puts the texts first, then the drawings and the modelling languages (J117, J180)', () => {
    const inGroup = (group: string) => IMPORT_FORMATS.filter((format) => format.group === group).map((format) => format.id)
    expect(inGroup('Text')).toEqual(['mermaid', 'd2', 'plantuml', 'compose'])
    expect(inGroup('From other tools')).toEqual(['excalidraw', 'drawio', 'xmi', 'sysml'])
  })

  it('says of each what it is, how it looks and which files hold it', () => {
    for (const { id, hint, example, accept } of IMPORT_FORMATS) {
      expect(hint, id).not.toBe('')
      expect(example, id).not.toBe('')
      expect(accept.length, id).toBeGreaterThan(0)
      for (const ending of accept) expect(ending, id).toMatch(/^\.[a-z0-9]+$/)
    }
  })
})
