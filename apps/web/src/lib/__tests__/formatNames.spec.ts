import { expect, it } from 'vitest'
import { composeFormat, d2Format, drawioFormat, excalidrawFormat, mermaidFormat, plantumlFormat, sysmlFormat, xmiFormat } from '@drillgram/model'
import { FORMAT_NAMES } from '../formatNames'

// The import menu names the formats before their readers have come (J195): as the readers name themselves.
it('names each format as its reader does', () => {
  const readers = [mermaidFormat, d2Format, plantumlFormat, composeFormat, excalidrawFormat, drawioFormat, xmiFormat, sysmlFormat]
  expect(Object.values(FORMAT_NAMES)).toEqual(readers.map(({ id, name }) => ({ id, name })))
})
